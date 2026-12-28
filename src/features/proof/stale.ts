import { changedAt } from '@shared/proof';
import type { TimelineItem } from '@shared/protocol';
import { changedSince, type ItemsRevision } from '@/state/revision';

/**
 * How many files the agent changed after a proof was shown. A chat's changing steps are kept beside
 * its items, once for all its cards, and follow it write by write: a write costs the ids it
 * changed, never the chat (`tests/proof-stale.test.ts`).
 */

type Items = Record<string, TimelineItem>;
interface Edit {
  at: number;
  paths: readonly string[];
}
interface Book {
  rev: number;
  edits: Map<string, Edit>;
  /** Answers by the time asked for, until the next change of `edits`. */
  answers: Map<number, readonly string[]>;
}

const books = new WeakMap<object, Book>();

function read(book: Book, id: string, it: TimelineItem | undefined) {
  const at = it?.type === 'tool' ? changedAt(it) : undefined;
  const had = book.edits.get(id);
  // One still under way has changed nothing yet as far as anyone knows.
  if (it?.type !== 'tool' || at === undefined || at === Infinity) {
    if (had && book.edits.delete(id)) book.answers.clear();
    return;
  }
  const paths = it.result?.diff?.length ? it.result.diff.map((d) => d.path) : it.detail.path ? [it.detail.path] : [];
  if (had && had.at === at && had.paths.length === paths.length && had.paths.every((p, i) => p === paths[i])) return;
  book.edits.set(id, { at, paths });
  book.answers.clear();
}

/** The files changed after `at`; an empty name stands for a shell command that did not say which. */
export function changedAfter(d: ItemsRevision & { items: Items }, at: number): readonly string[] {
  let book = books.get(d.items);
  const ids = book ? changedSince(d, book.rev) : null;
  if (!book) books.set(d.items, (book = { rev: d.rev, edits: new Map(), answers: new Map() }));
  if (ids) for (const id of ids) read(book, id, d.items[id]);
  else {
    for (const id of book.edits.keys()) if (!d.items[id]) read(book, id, undefined);
    for (const id in d.items) read(book, id, d.items[id]);
  }
  book.rev = d.rev;
  let files = book.answers.get(at);
  if (!files) {
    const names = new Set<string>();
    for (const e of book.edits.values()) if (e.at > at) for (const p of e.paths.length ? e.paths : ['']) names.add(p);
    book.answers.set(at, (files = [...names]));
  }
  return files;
}

/** The card's line, or none. */
export function staleWords(files: readonly string[]): string | undefined {
  const n = files.filter(Boolean).length;
  return n ? `Files changed since: ${n}` : files.length ? 'Files changed since' : undefined;
}
