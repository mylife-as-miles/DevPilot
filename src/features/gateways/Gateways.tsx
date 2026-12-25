import { useEffect, useMemo, useReducer, useState, type FormEvent } from 'react';
import {
  BILLING_NAMES,
  CHATGPT_PLAN,
  GATEWAY_BILLING,
  GATEWAY_KINDS,
  GATEWAY_PRESETS,
  GATEWAY_PROTOCOLS,
  PROTOCOL_NAMES,
  SCOPE_WORDS,
  gatewayAddress,
  groupBlocked,
  helperModel,
  modelBlocked,
  modelLabel,
  protocolFor,
  usableModels,
  type GatewayBilling,
  type GatewayInfo,
  type GatewayKind,
  type GatewayLoad,
  type GatewayModel,
  type GatewayProtocol,
} from '@shared/gateway';
import type { ProviderId } from '@shared/protocol';
import { Icon } from '@/icons';
import { setSettings } from '@/state/actions';
import { useStore } from '@/state/store';
import { cx, IconButton, Menu, MenuContent, MenuItem, MenuTrigger, Segmented, Spinner, Switch } from '@/ui';
import { Check } from '@/features/settings/parts';
import { canGroup, keyWords, loadWords, moveUp, nextRestEnd } from './load';
import {
  addGateway,
  addGatewayAccount,
  addGatewayGroup,
  addGatewayKey,
  cancelChatGpt,
  checkGateway,
  removeGateway,
  openOutside,
  removeGatewayKey,
  signInChatGpt,
  signOutChatGpt,
  updateGateway,
  updateGatewayKey,
  useGateways,
  welcomeChatGpt,
} from './store';
import './gateways.css';

/**
 * Settings › Gateways: endpoints the person runs or uses (CLIProxyAPI, LiteLLM, OpenRouter, Ollama, LM
 * Studio, any compatible server), each with what it speaks and serves, its keys, who pays for it, and
 * the accounts Claude Code and Codex run through it. Several of them, billed alike, can be one: a group,
 * whose requests go to whichever has room. The one sign-in here is OpenAI's own "Sign in with
 * ChatGPT" for a ChatGPT plan, which Codex then runs on; no other provider is signed in to.
 */
export function Gateways() {
  const state = useGateways();
  const subscriptionOnly = useStore((s) => !!s.settings.subscriptionOnly);
  const [adding, setAdding] = useState<'gateway' | 'group' | null>(null);
  const plan = state?.gateways.some((g) => g.source.kind === 'chatgpt');
  if (!state) return <div className="set-stack"><div className="gtw-wait"><Spinner /></div></div>;
  return (
    <div className="set-stack">
      <div className="card set-card" data-spot>
        <label className="set-row">
          <span className="set-row-text">
            <span className="set-row-label">Subscription Only</span>
            <span className="set-row-help">Nothing automatic runs on a separately billed source: no credits at a limit, and no title, delegated task or move on a gateway billed per use.</span>
          </span>
          <span className="set-row-control">
            <Switch checked={subscriptionOnly} onChange={(v) => void setSettings({ subscriptionOnly: v })} label="Subscription Only" />
          </span>
        </label>
      </div>
      {state.secrets === 'memory' && state.gateways.some((g) => g.keys.length || g.source.kind === 'chatgpt') && (
        <p className="gtw-note">This build has no secure store: keys and sign-ins are kept until Devpilot closes.</p>
      )}
      <section className="set-group">
        <div className="set-group-head">
          <span className="set-group-title">
            Gateways
            {state.gateways.length > 0 && <span className="set-group-count num">{state.gateways.length}</span>}
          </span>
          {!adding && (
            <span className="set-group-aside gtw-adds">
              {!plan && (
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => void signInChatGpt()}>
                  Sign in with ChatGPT
                </button>
              )}
              {canGroup(state.gateways) && (
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setAdding('group')}>
                  Group gateways
                </button>
              )}
              <button type="button" className="btn btn-sm" onClick={() => setAdding('gateway')}>
                <Icon name="plus" size={14} />
                Add gateway
              </button>
            </span>
          )}
        </div>
        <div className="gtw-list">
          {adding === 'gateway' && <AddGateway onDone={() => setAdding(null)} />}
          {adding === 'group' && <AddGroup gateways={state.gateways} onDone={() => setAdding(null)} />}
          {state.gateways.map((g) => (
            <GatewayCard key={g.id} gw={g} all={state.gateways} />
          ))}
          {!state.gateways.length && !adding && <p className="gtw-empty">No gateways yet.</p>}
        </div>
      </section>
    </div>
  );
}

// ── adding ──

function AddGateway({ onDone }: { onDone: () => void }) {
  const [kind, setKind] = useState<GatewayKind>('cliproxyapi');
  const preset = GATEWAY_PRESETS[kind];
  const [url, setUrl] = useState(preset.url);
  const [billing, setBilling] = useState<GatewayBilling | null>(null);
  const [key, setKey] = useState('');
  const [authorized, setAuthorized] = useState(false);
  const [plainOk, setPlainOk] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const address = useMemo(() => (url.trim() ? gatewayAddress(url) : undefined), [url]);
  const pick = (k: GatewayKind) => {
    setKind(k);
    setUrl(GATEWAY_PRESETS[k].url);
    setError('');
  };
  const ready = !!address?.ok && !!billing && (!key.trim() || authorized) && (!address.plain || plainOk) && !busy;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready || !billing) return;
    setBusy(true);
    setError('');
    try {
      await addGateway({ kind, url, billing, plainOk: address?.ok && address.plain ? plainOk : undefined, ...(key.trim() ? { key: key.trim(), keyAuthorized: authorized } : {}) });
      onDone();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="card gtw-card gtw-add" data-spot onSubmit={submit}>
      <div className="gtw-kinds" role="radiogroup" aria-label="Kind">
        {GATEWAY_KINDS.map((k) => (
          <button key={k} type="button" role="radio" aria-checked={k === kind} className="chip gtw-kind" data-on={k === kind || undefined} onClick={() => pick(k)}>
            {GATEWAY_PRESETS[k].name}
          </button>
        ))}
      </div>
      <label className="gtw-field">
        <span className="gtw-field-label">Address</span>
        <input className="field" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://gateway.example.com" spellCheck={false} autoComplete="off" aria-invalid={address && !address.ok ? true : undefined} />
        <span className="gtw-field-note" data-tone={address && !address.ok ? 'error' : undefined}>
          {address ? (address.ok ? SCOPE_WORDS[address.scope] : address.error) : ' '}
        </span>
      </label>
      {address?.ok && address.plain && (
        <button type="button" role="checkbox" aria-checked={plainOk} className="gtw-confirm" onClick={() => setPlainOk(!plainOk)}>
          <Check on={plainOk} />
          <span>Plain http on my own network: anyone on it can read what goes there, keys included.</span>
        </button>
      )}
      <div className="gtw-field">
        <span className="gtw-field-label">Who pays</span>
        <BillingPicker value={billing} onChange={setBilling} />
      </div>
      {preset.authStyle !== 'none' && (
        <label className="gtw-field">
          <span className="gtw-field-label">Key{preset.needsKey ? '' : ' (if it asks for one)'}</span>
          <input className="field" type="password" value={key} onChange={(e) => setKey(e.target.value)} spellCheck={false} autoComplete="off" />
        </label>
      )}
      {key.trim() && (
        <button type="button" role="checkbox" aria-checked={authorized} className="gtw-confirm" onClick={() => setAuthorized(!authorized)}>
          <Check on={authorized} />
          <span>I may use this key with Devpilot.</span>
        </button>
      )}
      {error && <p className="gtw-error" role="alert">{error}</p>}
      <div className="gtw-actions">
        <button type="button" className="btn" onClick={onDone}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary" disabled={!ready}>
          {busy ? 'Checking…' : 'Add'}
        </button>
      </div>
    </form>
  );
}

/** The gateways a group may have, each with why not where it may not. */
function MemberPicks({ gateways, picked, onPick }: { gateways: GatewayInfo[]; picked: string[]; onPick: (ids: string[]) => void }) {
  const billing = gateways.find((g) => picked.includes(g.id))?.billing;
  return (
    <div className="gtw-members">
      {gateways
        .filter((g) => g.source.kind !== 'group')
        .map((g) => {
          const on = picked.includes(g.id);
          const blocked = on ? undefined : groupBlocked(g, billing);
          return (
            <button key={g.id} type="button" role="checkbox" aria-checked={on} disabled={!!blocked} className={cx('gtw-model', blocked && 'gtw-model-off')} onClick={() => onPick(on ? picked.filter((x) => x !== g.id) : [...picked, g.id])}>
              <Check on={on} />
              <span className="gtw-model-name truncate">{g.name}</span>
              <span className="gtw-model-caps">{blocked ?? BILLING_NAMES[g.billing]}</span>
            </button>
          );
        })}
    </div>
  );
}

function AddGroup({ gateways, onDone }: { gateways: GatewayInfo[]; onDone: () => void }) {
  const [name, setName] = useState('');
  const [members, setMembers] = useState<string[]>([]);
  const [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await addGatewayGroup({ name, members });
      onDone();
    } catch (err) {
      setError((err as Error).message);
    }
  };
  return (
    <form className="card gtw-card gtw-add" data-spot onSubmit={submit}>
      <label className="gtw-field">
        <span className="gtw-field-label">Name</span>
        <input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="Group" />
      </label>
      <div className="gtw-field gtw-field-wide">
        <span className="gtw-field-label">Gateways that bill the same way</span>
        <MemberPicks gateways={gateways} picked={members} onPick={setMembers} />
      </div>
      {error && <p className="gtw-error" role="alert">{error}</p>}
      <div className="gtw-actions">
        <button type="button" className="btn" onClick={onDone}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary" disabled={members.length < 2}>
          Group
        </button>
      </div>
    </form>
  );
}

function BillingPicker({ value, onChange }: { value: GatewayBilling | null; onChange: (b: GatewayBilling) => void }) {
  return (
    <Menu>
      <MenuTrigger asChild>
        <button type="button" className="btn gtw-pick" data-empty={!value || undefined}>
          {value ? BILLING_NAMES[value] : 'Choose'}
          <Icon name="caret-down" size={12} />
        </button>
      </MenuTrigger>
      <MenuContent align="start">
        {GATEWAY_BILLING.map((b) => (
          <MenuItem key={b} checked={b === value} onSelect={() => onChange(b)}>
            {BILLING_NAMES[b]}
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  );
}

// ── one gateway ──

/** The state of a gateway in a word, and its level for the mark. */
function stateOf(gw: GatewayInfo): { word: string; level?: 'warn' | 'error' } {
  if (gw.source.kind === 'group') {
    const loads = Object.values(gw.loads ?? {});
    const down = loads.filter((l) => l.rest?.why === 'down').length;
    if (!loads.length || down === loads.length || gw.probe?.reached === false) return { word: 'Not reached', level: 'error' };
    if (!gw.probe) return { word: 'Not checked' };
    if (!gw.protocols.length) return { word: 'No protocol in common', level: 'warn' };
    return { word: down ? `${loads.length - down} of ${loads.length} connected` : 'Connected' };
  }
  const c = gw.chatgpt;
  if (gw.source.kind === 'chatgpt' && c?.state !== 'in') return c?.state === 'signing-in' ? { word: 'Signing in' } : { word: 'Not signed in', level: 'error' };
  if (c?.noPlan) return { word: 'No plan usage', level: 'error' };
  const p = gw.probe;
  if (!p) return { word: 'Not checked' };
  if (!p.reached) return { word: 'Not reached', level: 'error' };
  if (p.modelsAnswer === 'auth' || Object.values(p.protocols).includes('auth')) return { word: gw.keys.length ? 'Key refused' : 'Asks for a key', level: 'error' };
  if (!gw.protocols.length) return { word: 'No protocol', level: 'warn' };
  return { word: 'Connected' };
}

function GatewayCard({ gw, all }: { gw: GatewayInfo; all: GatewayInfo[] }) {
  const [open, setOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const state = stateOf(gw);
  const chatgpt = gw.source.kind === 'chatgpt';
  const group = gw.source.kind === 'group' ? gw.source.members : undefined;
  const signedIn = gw.chatgpt?.state === 'in';
  const problem = chatgpt ? (gw.chatgpt?.problem ?? (signedIn ? gw.probe?.problem : undefined)) : gw.probe?.problem;
  const check = async () => {
    setChecking(true);
    await checkGateway(gw.id);
    setChecking(false);
  };
  return (
    <div className="card gtw-card" data-spot data-open={open || undefined}>
      <div className="gtw-head">
        <button type="button" className="gtw-head-main" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon name="caret-right" size={12} className="gtw-caret" />
          <span className="gtw-name truncate">{gw.name}</span>
          <span className="gtw-url truncate">{chatgpt ? (gw.chatgpt?.email ?? '') : group ? group.map((id) => all.find((g) => g.id === id)?.name).filter(Boolean).join(', ') : gw.url}</span>
        </button>
        <span className="gtw-state" data-level={state.level}>
          {state.word}
        </span>
        {(!chatgpt || signedIn) && <IconButton icon="refresh" label="Check again" onClick={() => void check()} disabled={checking} />}
        <Menu>
          <MenuTrigger asChild>
            <IconButton icon="dots" label={`More for ${gw.name}`} />
          </MenuTrigger>
          <MenuContent align="end">
            {chatgpt && signedIn && (
              <>
                <MenuItem icon="external" onSelect={() => openOutside(CHATGPT_PLAN.usage)}>
                  Manage usage
                </MenuItem>
                <MenuItem icon="sign-out" onSelect={() => void signOutChatGpt(gw.id)}>
                  Sign out
                </MenuItem>
              </>
            )}
            <MenuItem icon="trash" tone="danger" onSelect={() => void removeGateway(gw.id)}>
              {group ? 'Remove group' : 'Remove gateway'}
            </MenuItem>
          </MenuContent>
        </Menu>
      </div>
      {problem && <p className="gtw-problem">{problem}</p>}
      {chatgpt && <ChatGptPlan gw={gw} />}
      {open && <GatewayDetail gw={gw} all={all} />}
    </div>
  );
}

/** What a ChatGPT plan asks of the person: signing in, or, once, that they know what pays. */
function ChatGptPlan({ gw }: { gw: GatewayInfo }) {
  const c = gw.chatgpt;
  if (c?.state === 'signing-in')
    return (
      <div className="gtw-plan">
        <p className="gtw-plan-words">Finish signing in in your browser.</p>
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => void cancelChatGpt(gw.id)}>
          Cancel
        </button>
        {c.url && (
          <a className="btn btn-sm" href={c.url} target="_blank" rel="noreferrer">
            Open the page again
          </a>
        )}
      </div>
    );
  if (c?.state !== 'in' || c.noPlan)
    return (
      <div className="gtw-plan">
        <p className="gtw-plan-words">Codex runs on your ChatGPT plan once you sign in.</p>
        <button type="button" className="btn btn-sm" onClick={() => void signInChatGpt(gw.id)}>
          Sign in with ChatGPT
        </button>
      </div>
    );
  if (c.welcomed) return null;
  return (
    <div className="gtw-plan" role="status">
      <p className="gtw-plan-words">
        <strong>You're using your ChatGPT plan</strong>
        <span>Codex chats on this account count toward its limits. ChatGPT shows the usage and lets you cap it for Devpilot.</span>
      </p>
      <a className="btn btn-sm btn-ghost" href={CHATGPT_PLAN.usage} target="_blank" rel="noreferrer">
        Manage usage
      </a>
      <button type="button" className="btn btn-sm" onClick={() => void welcomeChatGpt(gw.id)}>
        Got it
      </button>
    </div>
  );
}

function GatewayDetail({ gw, all }: { gw: GatewayInfo; all: GatewayInfo[] }) {
  // A ChatGPT plan has one protocol, one payer and no keys: only its agent and its models are the person's to set.
  if (gw.source.kind === 'chatgpt')
    return (
      <div className="gtw-detail">
        <Agents gw={gw} />
        <Models gw={gw} />
      </div>
    );
  if (gw.source.kind === 'group')
    return (
      <div className="gtw-detail">
        <Members gw={gw} all={all} />
        <Agents gw={gw} />
        <Models gw={gw} />
      </div>
    );
  return (
    <div className="gtw-detail">
      <div className="set-row">
        <span className="set-row-text">
          <span className="set-row-label">Who pays</span>
        </span>
        <span className="set-row-control">
          <BillingPicker value={gw.billing} onChange={(b) => void updateGateway(gw.id, { billing: b })} />
        </span>
      </div>
      <Protocols gw={gw} />
      <Agents gw={gw} />
      <Keys gw={gw} />
      <Models gw={gw} />
    </div>
  );
}

function Protocols({ gw }: { gw: GatewayInfo }) {
  const toggle = (p: GatewayProtocol, on: boolean) => {
    const next = GATEWAY_PROTOCOLS.filter((x) => (x === p ? on : gw.protocols.includes(x)));
    void updateGateway(gw.id, { protocols: next });
  };
  const found = (p: GatewayProtocol) => {
    const a = gw.probe?.protocols[p];
    return a === 'yes' ? 'Found' : a === 'no' ? 'Not found' : a === 'auth' ? 'Refused the key' : 'Not known';
  };
  return (
    <div className="gtw-block">
      <div className="gtw-block-head">
        <span className="gtw-block-title">Protocols</span>
        {gw.protocolsChosen && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void updateGateway(gw.id, { protocols: null })}>
            As found
          </button>
        )}
      </div>
      {GATEWAY_PROTOCOLS.map((p) => (
        <label key={p} className="gtw-line">
          <span className="gtw-line-name">{PROTOCOL_NAMES[p]}</span>
          <span className="gtw-line-aside">{found(p)}</span>
          <Switch checked={gw.protocols.includes(p)} onChange={(v) => toggle(p, v)} label={PROTOCOL_NAMES[p]} />
        </label>
      ))}
    </div>
  );
}

const ACCOUNT_AGENTS: { id: 'claude' | 'codex'; name: string; needs: string }[] = [
  { id: 'claude', name: 'Claude Code', needs: 'Needs Anthropic Messages' },
  { id: 'codex', name: 'Codex', needs: 'Needs OpenAI Responses' },
];

function Agents({ gw }: { gw: GatewayInfo }) {
  const providers = useStore((s) => s.providers);
  const count = (id: ProviderId) => (providers[id]?.accounts ?? []).filter((a) => a.gateway?.id === gw.id).length;
  const chatgpt = gw.source.kind === 'chatgpt';
  const opencode = !!providers.opencode?.installed && !chatgpt;
  const ready = !chatgpt || (gw.chatgpt?.state === 'in' && !gw.chatgpt.noPlan);
  return (
    <div className="gtw-block">
      <div className="gtw-block-head">
        <span className="gtw-block-title">Agents</span>
      </div>
      {ACCOUNT_AGENTS.filter((a) => !chatgpt || a.id === 'codex').map((a) => {
        const can = !!protocolFor(gw, a.id);
        const n = count(a.id);
        const installed = !!providers[a.id]?.installed;
        return (
          <div key={a.id} className="gtw-line">
            <span className="gtw-line-name">{a.name}</span>
            <span className="gtw-line-aside">{!installed ? 'Not installed' : !can ? a.needs : n ? `${n} ${n === 1 ? 'account' : 'accounts'}` : ''}</span>
            <button type="button" className="btn btn-sm" disabled={!can || !installed || !ready} onClick={() => void addGatewayAccount(a.id, gw.id)}>
              Add account
            </button>
          </div>
        );
      })}
      {opencode && (
        <label className="gtw-line">
          <span className="gtw-line-name">Use in OpenCode</span>
          <span className="gtw-line-aside">{gw.opencode ? 'From its next start' : ''}</span>
          <Switch checked={!!gw.opencode} onChange={(v) => void updateGateway(gw.id, { opencode: v })} label={`Use ${gw.name} in OpenCode`} />
        </label>
      )}
    </div>
  );
}

/** Draws again when the first of these rests ends: nothing else says so when no request comes. */
function useRestEnds(loads: (GatewayLoad | undefined)[]) {
  const [, again] = useReducer((n: number) => n + 1, 0);
  const next = nextRestEnd(loads);
  useEffect(() => {
    if (!next) return;
    const timer = setTimeout(again, Math.min(next - Date.now(), 24 * 3_600_000) + 50);
    return () => clearTimeout(timer);
  }, [next]);
}

/** Where a new chat goes when there are several keys, or gateways, for it; where it went, it stays. */
function Placement({ gw }: { gw: GatewayInfo }) {
  return (
    <div className="gtw-line">
      <span className="gtw-line-name">New chats go</span>
      <span className="gtw-line-aside" />
      <Segmented
        id={`gtw-place-${gw.id}`}
        value={gw.balance ?? 'spread'}
        onChange={(v) => void updateGateway(gw.id, { balance: v })}
        options={[
          { value: 'spread', label: 'Where there is room' },
          { value: 'order', label: 'In order' },
        ]}
      />
    </div>
  );
}

function Members({ gw, all }: { gw: GatewayInfo; all: GatewayInfo[] }) {
  const [editing, setEditing] = useState(false);
  const ids = gw.source.kind === 'group' ? gw.source.members : [];
  const members = ids.map((id) => all.find((g) => g.id === id)).filter((g): g is GatewayInfo => !!g);
  useRestEnds(Object.values(gw.loads ?? {}));
  return (
    <div className="gtw-block">
      <div className="gtw-block-head">
        <span className="gtw-block-title">Gateways</span>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(!editing)}>
          {editing ? 'Done' : 'Change'}
        </button>
      </div>
      {editing ? (
        <MemberPicks gateways={all} picked={ids} onPick={(next) => void updateGateway(gw.id, { members: next })} />
      ) : (
        members.map((m, i) => {
          const words = loadWords(gw.loads?.[m.id]);
          return (
            <div key={m.id} className="gtw-line">
              <span className="gtw-line-name">{m.name}</span>
              <span className="gtw-line-aside num" data-level={words.level}>
                {words.text}
              </span>
              {gw.balance === 'order' && <IconButton icon="arrow-up" label={`Move ${m.name} up`} disabled={!i} onClick={() => void updateGateway(gw.id, { members: moveUp(ids, m.id) })} />}
            </div>
          );
        })
      )}
      <Placement gw={gw} />
    </div>
  );
}

function Keys({ gw }: { gw: GatewayInfo }) {
  const [adding, setAdding] = useState(false);
  useRestEnds(gw.keys.map((k) => k.load));
  if (gw.authStyle === 'none') return null;
  const several = gw.keys.length > 1;
  return (
    <div className="gtw-block">
      <div className="gtw-block-head">
        <span className="gtw-block-title">Keys</span>
        {!adding && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAdding(true)}>
            <Icon name="plus" size={14} />
            Add key
          </button>
        )}
      </div>
      {gw.keys.map((k, i) => {
        const words = keyWords(k);
        return (
          <div key={k.id} className="gtw-line">
            <span className="gtw-line-name">
              {k.label}
              {k.hint && <span className="gtw-hint num">•••• {k.hint}</span>}
            </span>
            <span className="gtw-line-aside num" data-level={words.level}>
              {words.text}
            </span>
            {several && gw.balance === 'order' && <IconButton icon="arrow-up" label={`Move ${k.label} up`} disabled={!i} onClick={() => void updateGateway(gw.id, { keyOrder: moveUp(gw.keys.map((x) => x.id), k.id) })} />}
            <Switch checked={k.enabled} onChange={(v) => void updateGatewayKey(gw.id, k.id, { enabled: v })} label={`Use ${k.label}`} />
            <IconButton icon="trash" label={`Remove ${k.label}`} onClick={() => void removeGatewayKey(gw.id, k.id)} />
          </div>
        );
      })}
      {several && <Placement gw={gw} />}
      {!gw.keys.length && !adding && <p className="gtw-quiet">No key yet.</p>}
      {adding && <AddKey gw={gw} onDone={() => setAdding(false)} />}
    </div>
  );
}

function AddKey({ gw, onDone }: { gw: GatewayInfo; onDone: () => void }) {
  const [secret, setSecret] = useState('');
  const [label, setLabel] = useState('');
  const [authorized, setAuthorized] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await addGatewayKey(gw.id, secret, label, authorized);
      onDone();
    } catch (err) {
      setError((err as Error).message);
    }
  };
  return (
    <form className="gtw-addkey" onSubmit={submit}>
      <div className="gtw-addkey-fields">
        <input className="field" type="password" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder="Key" aria-label="Key" spellCheck={false} autoComplete="off" />
        <input className="field" value={label} onChange={(e) => setLabel(e.target.value)} placeholder={`Key ${gw.keys.length + 1}`} aria-label="Name" />
      </div>
      <button type="button" role="checkbox" aria-checked={authorized} className="gtw-confirm" onClick={() => setAuthorized(!authorized)}>
        <Check on={authorized} />
        <span>I may use this key with Devpilot.</span>
      </button>
      {error && <p className="gtw-error" role="alert">{error}</p>}
      <div className="gtw-actions">
        <button type="button" className="btn btn-sm" onClick={onDone}>
          Cancel
        </button>
        <button type="submit" className="btn btn-sm btn-primary" disabled={!secret.trim() || !authorized}>
          Add key
        </button>
      </div>
    </form>
  );
}

const tokens = (n: number) => (n >= 1_000_000 ? `${Math.round(n / 100_000) / 10}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));

/** What is known of a model, in a few quiet words; nothing for what is not known. */
function capabilityWords(m: GatewayModel): string {
  return [m.tools ? 'Tools' : '', m.vision ? 'Vision' : '', m.reasoning ? 'Reasoning' : '', m.context ? tokens(m.context) : ''].filter(Boolean).join(' · ');
}

function Models({ gw }: { gw: GatewayInfo }) {
  const listed = gw.probe?.models ?? [];
  const offered = usableModels(gw);
  const on = new Set(offered.map((m) => m.id));
  const helper = helperModel(gw);
  const [filter, setFilter] = useState('');
  const shown = listed.filter((m) => !filter || m.id.toLowerCase().includes(filter.toLowerCase()) || m.name?.toLowerCase().includes(filter.toLowerCase()));
  const toggle = (id: string, v: boolean) => {
    const usable = listed.filter((m) => !modelBlocked(m)).map((m) => m.id);
    const now = gw.enabledModels ?? usable;
    void updateGateway(gw.id, { enabledModels: v ? [...new Set([...now, id])] : now.filter((x) => x !== id) });
  };
  if (!listed.length) return null;
  return (
    <div className="gtw-block">
      <div className="gtw-block-head">
        <span className="gtw-block-title">
          Models <span className="set-group-count num">{offered.length}</span>
        </span>
        {gw.enabledModels && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void updateGateway(gw.id, { enabledModels: null })}>
            All that use tools
          </button>
        )}
      </div>
      {offered.length > 0 && gw.source.kind !== 'chatgpt' && (
        <div className="gtw-line">
          <span className="gtw-line-name">Small tasks and model aliases</span>
          <span className="gtw-line-aside" />
          <Menu>
            <MenuTrigger asChild>
              <button type="button" className="btn btn-sm gtw-pick">
                <span className="truncate">{offered.find((m) => m.id === helper) ? modelLabel(offered.find((m) => m.id === helper)!) : helper}</span>
                <Icon name="caret-down" size={12} />
              </button>
            </MenuTrigger>
            <MenuContent align="end" className="gtw-model-menu">
              {offered.map((m) => (
                <MenuItem key={m.id} checked={m.id === helper} onSelect={() => void updateGateway(gw.id, { helperModel: m.id })}>
                  {modelLabel(m)}
                </MenuItem>
              ))}
            </MenuContent>
          </Menu>
        </div>
      )}
      {listed.length > 8 && <input className="field gtw-filter" type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter models" aria-label="Filter models" />}
      <div className="gtw-models">
        {shown.map((m) => {
          const blocked = modelBlocked(m);
          const checked = on.has(m.id);
          return (
            <button key={m.id} type="button" role="checkbox" aria-checked={checked} disabled={!!blocked} className={cx('gtw-model', blocked && 'gtw-model-off')} onClick={() => toggle(m.id, !checked)}>
              <Check on={checked} />
              <span className="gtw-model-name truncate" title={m.id}>
                {modelLabel(m)}
              </span>
              <span className="gtw-model-caps">{blocked ?? capabilityWords(m)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
