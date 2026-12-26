import { open, stat } from 'node:fs/promises';
import type { NoticeItem, TimelineItem, ToolItem, UserItem } from '../../shared/protocol';
import { syntheticOf, userItemText } from '../../shared/synthetic';
import { FieldScan, valueOf, type Fields } from '../services/search';
import { sessionTail } from './session-json';

/**
 * A chat as `recall_chats` tells it: what the person wrote, what the agent said, its steps by their
 * titles, and where the person stepped in (stopped the agent, refused a step, sent a message while it
 * worked). Read from memory, or from the chat's files the way search reads them (`FieldScan`: in pieces,
 * without opening the chat, installing anything or holding a picture or an output).
 */

export interface Moment {
  ts: number;
  who: 'user' | 'agent' | 'step' | 'stop';
  text: string;
  /** How the person stepped in: `stopped` the agent just before this message, `refused` this step, wrote `while` it worked. */
  mark?: 'stopped' | 'refused' | 'while';
  /** What the person said as they refused the step. */
  said?: string;
  /** The step did not work out. */
  failed?: true;
}

export const PAST = {
  /** A message is kept up to this. */
  text: 12_000,
  title: 200,
  chunk: 1024 * 1024,
  /** A chat larger than this on disk is not read (its pictures alone can fill gigabytes). */
  file: 1024 * 1024 * 1024,
};

/** What is read of an item, in bytes; anything else is skipped unread. */
const WANT = new Map<string, number>([
  ['id', 512], ['type', 64], ['ts', 64], ['parentId', 512], ['until', 4096], ['text', 256 * 1024], ['variant', 64],
  ['status', 64], ['state', 64], ['kind', 64], ['title', 1024], ['steered', 16], ['result', 0],
]);
/** A step's result says something only where the person refused it, and then it can hold the whole edit they refused. */
const REFUSED_RESULT = 1024 * 1024;

/** Collects a chat's moments in their order. */
export class Moments {
  readonly list: Moment[] = [];
  private stopped = false;

  add(it: TimelineItem | null | undefined) {
    if (!it || typeof it !== 'object' || it.parentId) return;
    const ts = typeof it.ts === 'number' ? it.ts : 0;
    if (it.type === 'user') return this.user(it, ts);
    if (it.type === 'text') {
      const text = cut(it.text, PAST.text);
      if (text) this.list.push({ ts, who: 'agent', text });
    } else if (it.type === 'tool') this.step(it, ts);
    else if (it.type === 'notice' && it.variant === 'interrupted') {
      this.stopped = true;
      this.list.push({ ts, who: 'stop', text: '' });
    }
  }

  private user(it: UserItem, ts: number) {
    if (it.until || it.state === 'queued' || syntheticOf(it)) return;
    const text = cut(userItemText(it), PAST.text);
    if (!text) return;
    const mark = this.stopped ? 'stopped' : it.steered ? 'while' : undefined;
    this.stopped = false;
    this.list.push({ ts, who: 'user', text, ...(mark ? { mark } : {}) });
  }

  private step(it: ToolItem, ts: number) {
    const text = cut(it.title, PAST.title);
    if (!text) return;
    const answer = typeof it.result?.text === 'string' ? it.result.text : '';
    // A rule or a mode of the agent denies too, and says so in its own words: that was not the person.
    const refused = it.status === 'denied' && (!answer.trim() || /\bThe user (?:declined|wants to keep planning)\b/.test(answer.slice(0, 200)));
    const said = refused ? /\band said: ([^]+)$/.exec(answer)?.[1] : undefined;
    this.list.push({ ts, who: 'step', text, ...(refused ? { mark: 'refused' } : it.status === 'error' || it.status === 'denied' ? { failed: true } : {}), ...(said ? { said: cut(said, 600) } : {}) });
  }
}

function cut(text: unknown, max: number): string {
  if (typeof text !== 'string') return '';
  const t = text.trim();
  return t.length > max ? t.slice(0, max) : t;
}

export function momentsOf(items: Iterable<TimelineItem>): Moment[] {
  const m = new Moments();
  for (const it of items) m.add(it);
  return m.list;
}

/** An item from the fields kept of it: enough of one for `Moments`. */
function itemOf(f: Fields): TimelineItem | null {
  const type = valueOf(f.type);
  if (type !== 'user' && type !== 'text' && type !== 'tool' && type !== 'notice') return null;
  const o: Record<string, unknown> = {};
  for (const k of WANT.keys()) {
    const v = valueOf(f[k]);
    if (v !== undefined && v !== null) o[k] = v;
  }
  if (typeof o.text !== 'string') o.text = '';
  return o as unknown as UserItem | NoticeItem | ToolItem;
}

/** The files as they stand now: what was read of them holds while this stays the same. Undefined when they cannot be looked at. */
export async function pastKey(base: string, tail: string): Promise<string | undefined> {
  const of = (file: string) => stat(file).then((s) => `${s.size}:${s.mtimeMs}`, (err: NodeJS.ErrnoException) => (err.code === 'ENOENT' ? '-' : undefined));
  const [a, b] = await Promise.all([of(base), of(tail)]);
  return a && b ? `${a}|${b}` : undefined;
}

/**
 * A chat's moments from its files, or null when they could not be read whole (damaged, locked, too large,
 * or `signal`). Newer rows stand in the tail, which also replaces some of the base (`sessionTail`).
 */
export async function readPast(base: string, tail: string, signal?: AbortSignal): Promise<Moment[] | null> {
  const want = (field: string, item: Fields | null) => (field === 'result' && valueOf(item?.status) === 'denied' ? REFUSED_RESULT : (WANT.get(field) ?? 0));
  const scan = async (file: string, onItem: (f: Fields, n: number) => void, onOver?: (f: Fields) => void) => {
    const fh = await open(file, 'r');
    try {
      const { size, mtimeMs } = await fh.stat();
      if (size > PAST.file) throw new Error('Too large');
      const s = new FieldScan(true, onItem, onOver, want);
      const buf = Buffer.allocUnsafe(Math.min(PAST.chunk, Math.max(1, size)));
      for (let at = 0; at < size; ) {
        if (signal?.aborted) throw new Error('Stopped');
        const { bytesRead } = await fh.read(buf, 0, buf.length, at);
        if (!bytesRead) throw new Error('Incomplete');
        at += bytesRead;
        s.push(buf, 0, bytesRead);
      }
      s.end();
      if (!s.closed || s.broken || !s.hasItems) throw new Error('Damaged');
      return { s, mtimeMs };
    } finally {
      await fh.close().catch(() => {});
    }
  };
  const number = (raw: string | undefined) => {
    const v: unknown = raw === undefined ? undefined : JSON.parse(raw);
    return typeof v === 'number' ? v : undefined;
  };
  try {
    const newer: (TimelineItem | null)[] = [];
    const over = new Map<string, TimelineItem | null>();
    const end = await scan(tail, (f) => newer.push(itemOf(f)), (f) => {
      const id = valueOf(f.id);
      if (typeof id === 'string') over.set(id, itemOf(f));
    }).catch((err: NodeJS.ErrnoException) => {
      if (err.code === 'ENOENT') return null;
      throw err;
    });
    const older: { id: string; item: TimelineItem | null }[] = [];
    const { s, mtimeMs } = await scan(base, (f) => older.push({ id: String(valueOf(f.id) ?? ''), item: itemOf(f) }));
    const merge = end && sessionTail(number(s.root.gen), mtimeMs, { baseGen: number(end.s.root.baseGen), from: number(end.s.root.from) }, older.length, over);
    const m = new Moments();
    for (const row of merge ? older.slice(0, merge.from) : older) m.add(merge ? merge.item(row.id, row.item) : row.item);
    if (merge) for (const it of newer) m.add(it);
    return m.list;
  } catch (err) {
    // A chat with no file yet has said nothing.
    return (err as NodeJS.ErrnoException).code === 'ENOENT' ? [] : null;
  }
}
