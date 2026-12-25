import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { App } from '../../app';
import type { ProviderId } from '../../../shared/protocol';
import {
  GATEWAY_BILLING,
  GATEWAY_KINDS,
  GATEWAY_PRESETS,
  GATEWAY_PROTOCOLS,
  gatewayAddress,
  helperModel,
  keyHint,
  keyOrder,
  protocolFor,
  subscriptionOnlyAllows,
  usableModels,
  type GatewayAuthStyle,
  type GatewayBilling,
  type GatewayInfo,
  type GatewayKeyInfo,
  type GatewayKind,
  type GatewayProtocol,
  type GatewayState,
} from '../../../shared/gateway';
import { writeDurableSync } from '../../util/durable';
import type { GatewayLaunch, GatewayLink } from '../../providers/types';
import { GatewaySecrets, type SecretHost } from './secrets';
import { GatewayRelay, type RelayTarget } from './relay';
import { foundProtocols, probeGateway } from './probe';
import { sourceDriver } from './sources';

export { GatewaySecrets, type SecretHost } from './secrets';

/**
 * Gateways (`shared/gateway.ts`): the person's list in `<home>/gateways/gateways.json` (written durably,
 * no secret in it), their keys in the system's secure store (`secrets.ts`), the relay agents talk to
 * (`relay.ts`), and the probe that reads what each gateway speaks and serves (`probe.ts`). Every method
 * is the desktop's own: none is on the phone's or a browser's allowlist.
 *
 * Nothing here ever moves a chat, picks a model or changes who pays: a gateway is used only by an
 * account the person made for it, with a model the person picked from its list. What a gateway does
 * that the person did not ask for (another model served, a key refused) is said, never hidden.
 */

interface GatewayFile {
  v: 1;
  gateways: GatewayInfo[];
}

/** A key's state of this run: when it was last used and how long it rests (never written). */
interface KeyRun {
  lastUsedAt?: number;
  coolUntil?: number;
}

const MAX_GATEWAYS = 32;
const MAX_KEYS = 16;
const COOL_MS = 60_000;

const word = (v: unknown, max = 80) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '');

export class GatewayService {
  private gateways: GatewayInfo[] = [];
  private readonly file: string;
  readonly secrets: GatewaySecrets;
  readonly relay: GatewayRelay;
  private readonly runs = new Map<string, KeyRun>();
  private readonly probing = new Map<string, Promise<GatewayInfo>>();
  private emitTimer?: NodeJS.Timeout;

  constructor(
    private readonly dir: string,
    private readonly opts: {
      emit(state: GatewayState): void;
      toast?(level: 'info' | 'error', text: string): void;
      subscriptionOnly(): boolean;
      log(...args: unknown[]): void;
      secretHost?: SecretHost;
      fetch?: typeof fetch;
    },
  ) {
    this.file = path.join(dir, 'gateways', 'gateways.json');
    this.secrets = new GatewaySecrets(dir, opts.secretHost);
    this.relay = new GatewayRelay({ resolve: id => this.target(id) });
    this.gateways = this.read();
    this.secrets.prune(new Set(this.gateways.flatMap(g => g.keys.map(k => k.id))));
    if (this.gateways.length) void this.relay.start().catch(err => this.opts.log('[gateway] relay could not start:', (err as Error).message));
  }

  setSecretHost(host: SecretHost | undefined) {
    this.secrets.setHost(host);
    this.emitSoon();
  }

  state(): GatewayState {
    return { gateways: this.gateways.map(g => this.view(g)), secrets: this.secrets.kind(), subscriptionOnly: this.opts.subscriptionOnly() };
  }

  get(id: string): GatewayInfo | undefined {
    return this.gateways.find(g => g.id === id);
  }

  list(): readonly GatewayInfo[] {
    return this.gateways;
  }

  /** What the window is shown of a gateway: everything but secrets (which are never in a GatewayInfo), with the keys' run state. */
  private view(g: GatewayInfo): GatewayInfo {
    const now = Date.now();
    return {
      ...g,
      keys: g.keys.map(k => {
        const run = this.runs.get(k.id);
        const cooling = run?.coolUntil && run.coolUntil > now ? { state: 'cooling' as const, until: run.coolUntil } : {};
        return { ...k, ...(run?.lastUsedAt ? { lastUsedAt: run.lastUsedAt } : {}), ...(k.state === 'cooling' ? { state: 'ok' as const } : {}), ...cooling };
      }),
    };
  }

  // ── changes ──

  async add(input: { kind?: unknown; name?: unknown; url?: unknown; authStyle?: unknown; billing?: unknown; plainOk?: unknown; key?: unknown; keyLabel?: unknown; keyAuthorized?: unknown }): Promise<GatewayInfo> {
    if (this.gateways.length >= MAX_GATEWAYS) throw new Error(`Devpilot keeps at most ${MAX_GATEWAYS} gateways.`);
    const kind: GatewayKind = GATEWAY_KINDS.includes(input.kind as GatewayKind) ? (input.kind as GatewayKind) : 'custom';
    const preset = GATEWAY_PRESETS[kind];
    const address = gatewayAddress(typeof input.url === 'string' && input.url.trim() ? input.url : preset.url);
    if (!address.ok) throw new Error(address.error);
    if (address.plain && input.plainOk !== true) throw new Error('This address is plain http on your own network: anyone on that network can read what goes to it, keys included. Confirm that you accept this, or use https.');
    const billing = GATEWAY_BILLING.includes(input.billing as GatewayBilling) ? (input.billing as GatewayBilling) : undefined;
    if (!billing) throw new Error('Say who pays for what this gateway serves.');
    const authStyle: GatewayAuthStyle = ['bearer', 'x-api-key', 'none'].includes(input.authStyle as string) ? (input.authStyle as GatewayAuthStyle) : preset.authStyle;
    const taken = new Set(this.gateways.map(g => g.name.toLowerCase()));
    let name = word(input.name, 60) || preset.name;
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${word(input.name, 56) || preset.name} ${n}`;
    const gw: GatewayInfo = {
      id: randomUUID().replace(/-/g, '').slice(0, 10),
      name,
      kind,
      url: address.root,
      source: { kind: 'external' },
      billing,
      authStyle,
      protocols: [],
      keys: [],
      scope: address.scope,
      ...(address.plain ? { plainOk: true } : {}),
      createdAt: Date.now(),
    };
    const secret = typeof input.key === 'string' ? input.key.trim() : '';
    if (secret) {
      if (input.keyAuthorized !== true) throw new Error('Confirm that you may use this key with Devpilot.');
      gw.keys.push(this.newKey(secret, word(input.keyLabel, 40) || 'Key 1'));
    }
    this.gateways.push(gw);
    this.save();
    await this.relay.start();
    return this.probe(gw.id);
  }

  update(id: string, patch: Record<string, unknown>): GatewayInfo {
    const gw = this.need(id);
    if (typeof patch.name === 'string') {
      const name = word(patch.name, 60);
      if (!name) throw new Error('A gateway needs a name.');
      if (this.gateways.some(g => g !== gw && g.name.toLowerCase() === name.toLowerCase())) throw new Error(`Another gateway is named ${name}.`);
      gw.name = name;
    }
    if (typeof patch.url === 'string') {
      const address = gatewayAddress(patch.url);
      if (!address.ok) throw new Error(address.error);
      if (address.plain && patch.plainOk !== true && !(gw.plainOk && address.root === gw.url)) throw new Error('This address is plain http on your own network: confirm that you accept this, or use https.');
      if (address.root !== gw.url) {
        gw.url = address.root;
        gw.scope = address.scope;
        // Another address may be another server: nothing the last one said holds for it.
        gw.probe = undefined;
        if (!gw.protocolsChosen) gw.protocols = [];
        for (const k of gw.keys) if (k.state === 'refused') k.state = 'unread';
      }
      gw.plainOk = address.plain ? true : undefined;
    }
    if (GATEWAY_BILLING.includes(patch.billing as GatewayBilling)) gw.billing = patch.billing as GatewayBilling;
    if (['bearer', 'x-api-key', 'none'].includes(patch.authStyle as string)) gw.authStyle = patch.authStyle as GatewayAuthStyle;
    if (Array.isArray(patch.protocols)) {
      gw.protocols = GATEWAY_PROTOCOLS.filter(p => (patch.protocols as unknown[]).includes(p));
      gw.protocolsChosen = true;
    }
    if (patch.protocols === null) {
      gw.protocolsChosen = undefined;
      gw.protocols = gw.probe ? foundProtocols(gw.probe) : [];
    }
    if (Array.isArray(patch.enabledModels)) gw.enabledModels = [...new Set(patch.enabledModels.filter((m): m is string => typeof m === 'string' && !!m.trim()).map(m => m.trim().slice(0, 200)))].slice(0, 500);
    if (patch.enabledModels === null) gw.enabledModels = undefined;
    if (typeof patch.helperModel === 'string') gw.helperModel = patch.helperModel.trim().slice(0, 200) || undefined;
    if (patch.helperModel === null) gw.helperModel = undefined;
    if (typeof patch.opencode === 'boolean') gw.opencode = patch.opencode || undefined;
    this.save();
    return this.view(gw);
  }

  /** Removes a gateway, its keys and its relay token. Refused while an account runs through it. */
  remove(id: string, inUse: number) {
    const gw = this.need(id);
    if (inUse) throw new Error(`Remove the ${inUse === 1 ? 'account that uses' : `${inUse} accounts that use`} ${gw.name} first.`);
    for (const k of gw.keys) {
      this.secrets.remove(k.id);
      this.runs.delete(k.id);
    }
    this.relay.forget(id);
    this.gateways = this.gateways.filter(g => g !== gw);
    this.save();
    if (!this.gateways.length) void this.relay.close();
  }

  addKey(id: string, input: { secret?: unknown; label?: unknown; authorized?: unknown }): GatewayInfo {
    const gw = this.need(id);
    if (input.authorized !== true) throw new Error('Confirm that you may use this key with Devpilot.');
    const secret = typeof input.secret === 'string' ? input.secret.trim() : '';
    if (!secret) throw new Error('Paste the key.');
    if (gw.keys.length >= MAX_KEYS) throw new Error(`A gateway keeps at most ${MAX_KEYS} keys.`);
    gw.keys.push(this.newKey(secret, word(input.label, 40) || `Key ${gw.keys.length + 1}`));
    this.save();
    return this.view(gw);
  }

  updateKey(id: string, keyId: string, patch: { label?: unknown; enabled?: unknown; authorized?: unknown; secret?: unknown }): GatewayInfo {
    const gw = this.need(id);
    const key = gw.keys.find(k => k.id === keyId);
    if (!key) throw new Error('That key was removed.');
    if (typeof patch.label === 'string' && word(patch.label, 40)) key.label = word(patch.label, 40);
    if (typeof patch.enabled === 'boolean') key.enabled = patch.enabled;
    if (patch.authorized === false) key.authorized = false;
    if (patch.authorized === true) key.authorized = true;
    if (typeof patch.secret === 'string' && patch.secret.trim()) {
      this.secrets.put(key.id, patch.secret);
      key.hint = keyHint(patch.secret.trim());
      key.state = 'unread';
      this.runs.delete(key.id);
    }
    this.save();
    return this.view(gw);
  }

  removeKey(id: string, keyId: string): GatewayInfo {
    const gw = this.need(id);
    gw.keys = gw.keys.filter(k => k.id !== keyId);
    this.secrets.remove(keyId);
    this.runs.delete(keyId);
    this.save();
    return this.view(gw);
  }

  /** Reads what the gateway speaks and serves (spends nothing: `probe.ts`), with its first usable key. */
  probe(id: string): Promise<GatewayInfo> {
    const running = this.probing.get(id);
    if (running) return running;
    const run = (async () => {
      const gw = this.need(id);
      const root = await sourceDriver(gw.source).ensure(gw);
      const key = this.usableKeys(gw)[0];
      const probe = await probeGateway({ root, kind: gw.kind, authStyle: gw.authStyle, key: key?.secret, fetch: this.opts.fetch });
      const now = this.get(id);
      if (!now) throw new Error('This gateway was removed.');
      now.probe = probe;
      if (!now.protocolsChosen) now.protocols = foundProtocols(probe);
      if (key) {
        const k = now.keys.find(x => x.id === key.id);
        if (k) k.state = probe.modelsAnswer === 'auth' || Object.values(probe.protocols).includes('auth') ? 'refused' : probe.reached ? 'ok' : k.state;
      }
      this.save();
      return this.view(now);
    })().finally(() => this.probing.delete(id));
    this.probing.set(id, run);
    return run;
  }

  // ── what agents get ──

  /**
   * The link a gateway account's provider instance holds: resolved at every use, so an edit in
   * Settings reaches the next process the agent starts, and a removed gateway fails in words.
   */
  link(gatewayId: string): GatewayLink {
    return {
      id: gatewayId,
      info: () => this.get(gatewayId),
      ready: () => this.relay.start().then(() => undefined),
      launch: (agent: ProviderId) => this.launch(gatewayId, agent),
    };
  }

  launch(gatewayId: string, agent: ProviderId): GatewayLaunch {
    const gw = this.get(gatewayId);
    if (!gw) throw new Error('The gateway of this account was removed in Settings › Gateways.');
    const protocol = protocolFor(gw, agent);
    if (!protocol) {
      const speaks = agent === 'codex' ? 'OpenAI Responses' : agent === 'claude' ? 'Anthropic Messages' : 'Chat Completions, OpenAI Responses or Anthropic Messages';
      throw new Error(`${gw.name} does not speak ${speaks}, which this agent needs. Check it again in Settings › Gateways.`);
    }
    const models = usableModels(gw);
    return {
      id: gw.id,
      name: gw.name,
      billing: gw.billing,
      protocol,
      base: this.relay.base(gw.id),
      token: this.relay.token(gw.id),
      models,
      ...(helperModel(gw) ? { helper: helperModel(gw) } : {}),
    };
  }

  /** The gateways OpenCode lists the models of (those the person turned on for it, that speak something OpenCode does). */
  forOpenCode(): GatewayLaunch[] {
    if (!this.relay.boundPort) return [];
    const out: GatewayLaunch[] = [];
    for (const gw of this.gateways) {
      if (!gw.opencode) continue;
      try {
        const l = this.launch(gw.id, 'opencode');
        if (l.models.length) out.push(l);
      } catch {
        // Says so in Settings, where the switch is.
      }
    }
    return out;
  }

  /** Subscription Only: may automatic work (a title, a delegated task) run on this gateway? */
  automaticAllowed(gatewayId: string): boolean {
    const gw = this.get(gatewayId);
    if (!gw) return false;
    return !this.opts.subscriptionOnly() || subscriptionOnlyAllows(gw.billing);
  }

  async dispose() {
    clearTimeout(this.emitTimer);
    await this.relay.close();
  }

  // ── the relay's side ──

  private usableKeys(gw: GatewayInfo): { id: string; secret: string }[] {
    if (gw.authStyle === 'none') return [];
    const now = Date.now();
    const keys = gw.keys.map(k => {
      const run = this.runs.get(k.id);
      return { ...k, lastUsedAt: run?.lastUsedAt, ...(run?.coolUntil && run.coolUntil > now ? { state: 'cooling' as const, until: run.coolUntil } : k.state === 'cooling' ? { state: 'ok' as const } : {}) };
    });
    const out: { id: string; secret: string }[] = [];
    for (const k of keyOrder(keys, now)) {
      const secret = this.secrets.get(k.id);
      if (secret) out.push({ id: k.id, secret });
    }
    return out;
  }

  private target(gatewayId: string): RelayTarget | undefined {
    const gw = this.get(gatewayId);
    if (!gw) return undefined;
    return {
      root: gw.url,
      authStyle: gw.authStyle,
      keys: () => this.usableKeys(gw),
      models: () => {
        const offered = usableModels(gw);
        return offered.length ? new Set(offered.map(m => m.id)) : undefined;
      },
      used: (keyId, outcome, retryAfterMs) => {
        const run = this.runs.get(keyId) ?? {};
        run.lastUsedAt = Date.now();
        if (outcome === 'cooling') run.coolUntil = Date.now() + Math.min(Math.max(retryAfterMs ?? COOL_MS, 1000), 15 * 60_000);
        this.runs.set(keyId, run);
        const key = gw.keys.find(k => k.id === keyId);
        if (key && outcome === 'refused' && key.state !== 'refused') {
          key.state = 'refused';
          this.save();
          this.opts.toast?.('error', `${gw.name} refused the key ${key.label}. Devpilot uses its other keys until you edit it.`);
        } else if (key && outcome === 'ok' && key.state !== 'ok') {
          key.state = 'ok';
          this.save();
        } else this.emitSoon();
      },
      served: (asked, served) => {
        this.opts.toast?.('info', `${gw.name} answered a request for ${asked} with ${served}. Devpilot did not change the model; the gateway did.`);
        this.opts.log('[gateway] served another model than asked');
      },
      unreachable: () => this.emitSoon(),
    };
  }

  private newKey(secret: string, label: string): GatewayKeyInfo {
    const id = `k${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    this.secrets.put(id, secret);
    return { id, label, authorized: true, enabled: true, state: 'unread', ...(keyHint(secret) ? { hint: keyHint(secret) } : {}) };
  }

  private need(id: string): GatewayInfo {
    const gw = typeof id === 'string' ? this.get(id) : undefined;
    if (!gw) throw new Error('That gateway was removed.');
    return gw;
  }

  private read(): GatewayInfo[] {
    if (!existsSync(this.file)) return [];
    try {
      const json = JSON.parse(readFileSync(this.file, 'utf8')) as GatewayFile;
      if (json?.v !== 1 || !Array.isArray(json.gateways)) return [];
      return json.gateways.filter(g => g && typeof g.id === 'string' && typeof g.url === 'string' && gatewayAddress(g.url).ok).map(g => ({
        ...g,
        source: g.source?.kind === 'external' ? g.source : { kind: 'external' as const },
        keys: Array.isArray(g.keys) ? g.keys.filter(k => k && typeof k.id === 'string') : [],
        protocols: Array.isArray(g.protocols) ? GATEWAY_PROTOCOLS.filter(p => g.protocols.includes(p)) : [],
      }));
    } catch (err) {
      this.opts.log('[gateway] could not read the gateways file:', (err as Error).message);
      return [];
    }
  }

  private save() {
    mkdirSync(path.dirname(this.file), { recursive: true });
    const body: GatewayFile = { v: 1, gateways: this.gateways.map(g => ({ ...g, keys: g.keys.map(({ lastUsedAt: _l, until: _u, ...k }) => ({ ...k, ...(k.state === 'cooling' ? { state: 'ok' as const } : {}) })) })) };
    writeDurableSync(this.file, JSON.stringify(body, null, 1), { mode: 0o600 });
    this.emitSoon(0);
  }

  private emitSoon(ms = 250) {
    if (this.emitTimer && ms > 0) return;
    clearTimeout(this.emitTimer);
    this.emitTimer = setTimeout(() => {
      this.emitTimer = undefined;
      this.opts.emit(this.state());
    }, ms);
    this.emitTimer.unref?.();
  }
}

const services = new WeakMap<App, GatewayService>();

/** The app's gateways (one service per app; made on first use). */
export function gatewaysOf(app: App): GatewayService {
  let s = services.get(app);
  if (!s) {
    s = new GatewayService(app.store.dir, {
      emit: state => app.emit({ type: 'gateway.updated', state }),
      toast: (level, text) => app.emit({ type: 'toast', level, text }),
      subscriptionOnly: () => !!app.store.state.settings.subscriptionOnly,
      log: (...args) => app.log(...args),
    });
    services.set(app, s);
    const made = s;
    app.onDispose(() => made.dispose());
  }
  return s;
}

/** The desktop shell's secure store (`electron/main.ts`); a bridge without one keeps keys in memory only. */
export function setGatewaySecretHost(app: App, host?: SecretHost) {
  gatewaysOf(app).setSecretHost(host);
}

const str = (v: unknown, what: string) => {
  if (typeof v !== 'string' || !v) throw new Error(`Missing ${what}`);
  return v;
};

export function registerGateway(app: App) {
  const gw = () => gatewaysOf(app);
  // Made at start so the relay listens before any gateway account's agent starts.
  gw();
  app.register('gateway.state', () => gw().state());
  app.register('gateway.add', params => gw().add(params));
  app.register('gateway.update', ({ id, patch }) => {
    const info = gw().update(str(id, 'id'), patch && typeof patch === 'object' ? (patch as Record<string, unknown>) : {});
    app.gatewayChanged(info.id);
    return info;
  });
  app.register('gateway.remove', ({ id }) => {
    gw().remove(str(id, 'id'), app.gatewayAccounts(str(id, 'id')).length);
    return gw().state();
  });
  app.register('gateway.probe', async ({ id }) => {
    const info = await gw().probe(str(id, 'id'));
    // The accounts on it list its models from now on.
    app.gatewayChanged(info.id);
    return info;
  });
  app.register('gateway.addKey', ({ id, secret, label, authorized }) => gw().addKey(str(id, 'id'), { secret, label, authorized }));
  app.register('gateway.updateKey', ({ id, keyId, patch }) => gw().updateKey(str(id, 'id'), str(keyId, 'key'), patch && typeof patch === 'object' ? patch : {}));
  app.register('gateway.removeKey', ({ id, keyId }) => gw().removeKey(str(id, 'id'), str(keyId, 'key')));
}
