import { useSyncExternalStore } from 'react';
import type { GatewayInfo, GatewayState } from '@shared/gateway';
import type { RpcMethods } from '@shared/protocol';
import { bridge } from '@/lib/bridge';
import { useStore } from '@/state/store';

/**
 * Gateways as the bridge keeps them (`gateway.*`, `server/services/gateway/`), for Settings › Gateways
 * and the account rows. Read once the bridge is open (again after a reconnect); every change arrives as
 * `gateway.updated`. Never a secret: keys go to the bridge once and never come back.
 */

let state: GatewayState | null = null;
const listeners = new Set<() => void>();

function set(next: GatewayState) {
  state = next;
  for (const l of listeners) l();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

/** The gateways, or null until the bridge answered once. */
export function useGateways(): GatewayState | null {
  return useSyncExternalStore(subscribe, () => state);
}

function refresh() {
  // An older bridge has none: nothing to show.
  void bridge.call('gateway.state', {}).then(set, () => {});
}

bridge.on((e) => {
  if (e.type === 'gateway.updated') set(e.state);
});
bridge.onStatus((s) => s === 'open' && refresh());
if (bridge.status === 'open') refresh();

const fail = (err: unknown) => useStore.getState().toast((err as Error)?.message ?? String(err), 'error');

/** Puts one gateway's new state in place at once (the bridge's event settles it). */
function put(gw: GatewayInfo) {
  if (!state) return;
  const has = state.gateways.some((g) => g.id === gw.id);
  set({ ...state, gateways: has ? state.gateways.map((g) => (g.id === gw.id ? gw : g)) : [...state.gateways, gw] });
}

/** Adds a gateway; throws the bridge's words for the form to show. */
export async function addGateway(params: RpcMethods['gateway.add']['params']): Promise<GatewayInfo> {
  const gw = await bridge.call('gateway.add', params);
  put(gw);
  return gw;
}

/** Makes several gateways one; throws the bridge's words for the form to show. */
export async function addGatewayGroup(params: RpcMethods['gateway.addGroup']['params']): Promise<void> {
  put(await bridge.call('gateway.addGroup', params));
}

export async function updateGateway(id: string, patch: RpcMethods['gateway.update']['params']['patch']): Promise<boolean> {
  try {
    put(await bridge.call('gateway.update', { id, patch }));
    return true;
  } catch (err) {
    fail(err);
    return false;
  }
}

export async function checkGateway(id: string): Promise<void> {
  try {
    put(await bridge.call('gateway.probe', { id }));
  } catch (err) {
    fail(err);
  }
}

export async function removeGateway(id: string): Promise<boolean> {
  try {
    set(await bridge.call('gateway.remove', { id }));
    return true;
  } catch (err) {
    fail(err);
    return false;
  }
}

/** Adds a key; throws the bridge's words for the form to show. */
export async function addGatewayKey(id: string, secret: string, label: string, authorized: boolean): Promise<void> {
  put(await bridge.call('gateway.addKey', { id, secret, label, authorized }));
}

export async function updateGatewayKey(id: string, keyId: string, patch: RpcMethods['gateway.updateKey']['params']['patch']): Promise<void> {
  try {
    put(await bridge.call('gateway.updateKey', { id, keyId, patch }));
  } catch (err) {
    fail(err);
  }
}

export async function removeGatewayKey(id: string, keyId: string): Promise<void> {
  try {
    put(await bridge.call('gateway.removeKey', { id, keyId }));
  } catch (err) {
    fail(err);
  }
}

/** Opens a page in the person's own browser (the shell hands new windows to it). */
export const openOutside = (url: string) => void window.open(url, '_blank', 'noopener,noreferrer');

/** Sign in with ChatGPT: a new ChatGPT plan, or the one named again; OpenAI's page opens in the browser and `gateway.updated` brings the rest. */
export async function signInChatGpt(id?: string): Promise<void> {
  try {
    const { gateway, url } = await bridge.call('gateway.chatgptSignIn', id ? { id } : {});
    put(gateway);
    openOutside(url);
  } catch (err) {
    fail(err);
  }
}

export async function cancelChatGpt(id: string): Promise<void> {
  try {
    set(await bridge.call('gateway.chatgptCancel', { id }));
  } catch (err) {
    fail(err);
  }
}

export async function signOutChatGpt(id: string): Promise<void> {
  try {
    set(await bridge.call('gateway.chatgptSignOut', { id }));
  } catch (err) {
    fail(err);
  }
}

export async function welcomeChatGpt(id: string): Promise<void> {
  try {
    put(await bridge.call('gateway.chatgptWelcome', { id }));
  } catch (err) {
    fail(err);
  }
}

/** A gateway account for an agent: shows up with the agent's other accounts. */
export async function addGatewayAccount(provider: 'claude' | 'codex', gatewayId: string): Promise<boolean> {
  try {
    // The bridge's provider.updated brings the account to every list.
    const info = await bridge.call('account.addGateway', { provider, gatewayId });
    useStore.getState().toast(`Added ${info.account.label} to ${info.name}`, 'success');
    return true;
  } catch (err) {
    fail(err);
    return false;
  }
}
