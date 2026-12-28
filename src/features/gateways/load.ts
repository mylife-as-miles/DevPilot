import type { GatewayInfo, GatewayKeyInfo, GatewayLoad } from '@shared/gateway';
import { groupBlocked } from '@shared/gateway';
import { clockTime } from '@/lib/clock';

/**
 * How a key or a group's gateway does right now, in a few words (`GatewayLoad`, what the balancer
 * knows). Red only where the person has something to do; a limit passes by itself.
 */
export interface LoadWords {
  text: string;
  level?: 'error';
}

const chats = (n: number) => `${n} ${n === 1 ? 'chat' : 'chats'}`;

export function loadWords(load: GatewayLoad | undefined, now = Date.now(), at: (t: number) => string = clockTime): LoadWords {
  const rest = load?.rest && load.rest.until > now ? load.rest : undefined;
  if (rest?.why === 'spent') return { text: 'No credit left', level: 'error' };
  if (rest?.why === 'down') return { text: 'Not answering', level: 'error' };
  if (rest?.why === 'denied') return { text: rest.model ? `No access to ${rest.model}` : 'No access' };
  if (rest) return { text: `At its limit until ${at(rest.until)}` };
  if (!load) return { text: '' };
  // As every limit in Devpilot reads: the share used.
  return { text: [load.chats ? chats(load.chats) : '', load.room !== undefined ? `${Math.round((1 - load.room) * 100)}% used` : ''].filter(Boolean).join(' · ') };
}

export function keyWords(k: GatewayKeyInfo, now = Date.now(), at?: (t: number) => string): LoadWords {
  if (k.state === 'refused') return { text: 'Refused', level: 'error' };
  if (!k.authorized) return { text: 'Not confirmed' };
  if (!k.enabled) return { text: '' };
  const words = loadWords(k.load, now, at);
  return k.sameOrgAs ? { ...words, text: [words.text, `Shares limits with ${k.sameOrgAs}`].filter(Boolean).join(' · ') } : words;
}

/** When the first of these rests ends, for the words to be read again then; nothing while none rests. */
export function nextRestEnd(loads: readonly (GatewayLoad | undefined)[], now = Date.now()): number | undefined {
  const ends = loads.map((l) => l?.rest?.until ?? 0).filter((t) => t > now);
  return ends.length ? Math.min(...ends) : undefined;
}

/** Whether there are two gateways that could be one account: billed alike, and neither a plan nor a group. */
export function canGroup(gateways: readonly GatewayInfo[]): boolean {
  const fit = gateways.filter((g) => !groupBlocked(g));
  return fit.some((g, i) => fit.some((x, j) => j > i && x.billing === g.billing));
}

/** The list with one of its entries a place earlier. */
export function moveUp<T>(list: readonly T[], item: T): T[] {
  const i = list.indexOf(item);
  if (i < 1) return [...list];
  const out = [...list];
  [out[i - 1], out[i]] = [out[i], out[i - 1]];
  return out;
}
