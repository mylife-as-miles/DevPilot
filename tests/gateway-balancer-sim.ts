import { Balancer, type Ask, type Route } from '../server/services/gateway/balancer';

/**
 * A made-up day of coding agents on three keys of three organizations, to compare ways of balancing: no
 * provider is asked, the numbers are the providers' published rules and a made-up load, not a
 * measurement. Twelve chats of eighty steps each (a step sends the whole conversation again, about
 * 20,000 tokens at first and 1,500 more each time, some seconds apart, with a pause for the person now
 * and then). The cache is per key, holds five minutes from its last use, costs 1.25 times the
 * input price to write and 0.1 to read; a key takes `LIMIT` uncached input tokens a minute, refilled
 * all the time (Anthropic's rule: what is read from the cache does not count).
 */
export function simulate(how: 'turns' | 'balancer', LIMIT = 400_000) {
  let now = 1_000_000_000_000;
  let seed = 7;
  const random = () => (seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647;
  const routes: Route[] = ['a', 'b', 'c'].map(id => ({ id, server: 'gw' }));
  const balancer = new Balancer(() => now, random);
  const buckets = new Map(routes.map(r => [r.id, { left: LIMIT, at: now }]));
  const cache = new Map<string, { tokens: number; until: number }>();
  const lastUsed = new Map<string, number>();
  const cooling = new Map<string, number>();
  const byKey: Record<string, number> = { a: 0, b: 0, c: 0 };
  let cost = 0, requests = 0, limited = 0, uncached = 0;

  interface Chat { id: string; step: number; at: number }
  const chats: Chat[] = Array.from({ length: 12 }, (_, i) => ({ id: `chat${i}`, step: 0, at: now + i * 20_000 }));

  /** One attempt at a key: undefined when it was served, else how long the key says to wait. */
  const attempt = (chat: Chat, key: string, tokens: number): number | undefined => {
    const bucket = buckets.get(key)!;
    bucket.left = Math.min(LIMIT, bucket.left + ((now - bucket.at) / 60_000) * LIMIT);
    bucket.at = now;
    const c = cache.get(`${chat.id}/${key}`);
    const read = c && c.until > now ? c.tokens : 0;
    const fresh = tokens - read;
    if (fresh > bucket.left) {
      limited++;
      return Math.ceil(((fresh - bucket.left) / LIMIT) * 60_000);
    }
    bucket.left -= fresh;
    uncached += fresh;
    cost += fresh * 1.25 + read * 0.1;
    cache.set(`${chat.id}/${key}`, { tokens, until: now + 5 * 60_000 });
    byKey[key]++;
    return undefined;
  };

  while (chats.some(c => c.step < 80)) {
    const chat = chats.filter(c => c.step < 80).sort((a, b) => a.at - b.at)[0];
    now = Math.max(now, chat.at);
    const tokens = 20_000 + chat.step * 1_500;
    let served = false;
    let retry = 0;
    if (how === 'turns') {
      // As it was: the key used longest ago, a limited one resting.
      const order = routes.map(r => r.id).filter(k => (cooling.get(k) ?? 0) <= now).sort((a, b) => (lastUsed.get(a) ?? 0) - (lastUsed.get(b) ?? 0));
      for (const key of order) {
        lastUsed.set(key, now);
        const wait = attempt(chat, key, tokens);
        if (wait === undefined) { served = true; break; }
        cooling.set(key, now + Math.max(1_000, wait));
      }
      retry = Math.max(1_000, Math.min(...routes.map(r => (cooling.get(r.id) ?? 0))) - now);
    } else {
      const ask: Ask = { target: 'gw', conversation: chat.id, model: 'm', tokens };
      const tried = new Set<string>();
      for (;;) {
        const pick = balancer.pick(ask, routes, tried);
        if (!pick?.route) { retry = Math.max(50, (pick?.until ?? now + 1_000) - now); break; }
        const flight = balancer.begin(ask, pick.route);
        const wait = attempt(chat, pick.route.id, tokens);
        const b = buckets.get(pick.route.id)!;
        balancer.learn(pick.route, 'm', { 'anthropic-ratelimit-input-tokens-limit': String(LIMIT), 'anthropic-ratelimit-input-tokens-remaining': String(Math.round(b.left / 1000) * 1000), 'anthropic-ratelimit-input-tokens-reset': new Date(now + ((LIMIT - b.left) / LIMIT) * 60_000 + 1).toISOString() });
        if (wait === undefined) { flight.answered(); flight.end('ok'); served = true; break; }
        flight.end({ kind: 'limit', ms: wait });
        tried.add(pick.route.id);
      }
    }
    if (served) {
      requests++;
      chat.step++;
      // A tool runs for some seconds; now and then the person reads for a few minutes.
      chat.at = now + (chat.step % 20 === 0 ? 120_000 + random() * 360_000 : 4_000 + random() * 16_000);
    } else chat.at = now + retry;
  }
  return { cost: Math.round(cost), uncached: Math.round(uncached), requests, limited, byKey, minutes: Math.round((now - 1_000_000_000_000) / 60_000) };
}
