import { CHATGPT_PLAN, type GatewayInfo, type GatewaySource } from '../../../shared/gateway';

/**
 * Where a gateway comes from, and what makes it ready to take requests. Every part of Devpilot that
 * needs a gateway's address asks its source's driver (`GatewayService.prepare`), never the stored URL
 * directly, so a second kind of source plugs in here without changing the relay, the accounts or the
 * agents:
 *
 *   - `external` (built): a gateway the person runs or uses. Ready is its stored address.
 *   - `managed` (planned, "Gateway + run CLIProxyAPI"): Devpilot starts a CLIProxyAPI binary the person
 *     installed, on 127.0.0.1 and a port of its own, with a config file Devpilot writes (its client key a
 *     random one of the run, its own sign-ins and upstream keys in its own folder, never read by Devpilot),
 *     and stops it when no chat needs it. `ensure` starts it and waits for its `/v1/models`; `release`
 *     stops it once no account or OpenCode needs it. The binary is looked up as `findProgram` looks up
 *     git (absolute PATH entries outside project folders), never downloaded by Devpilot.
 *
 * Nothing in a source ever signs in to a model provider for the person.
 */
export interface GatewaySourceDriver {
  readonly kind: GatewaySource['kind'];
  /** Ready for requests: resolves with the root to send them to. */
  ensure(gw: GatewayInfo): Promise<string>;
  /** Nothing needs the gateway any more (a managed source stops its process). */
  release?(gw: GatewayInfo): Promise<void>;
}

export const externalSource: GatewaySourceDriver = {
  kind: 'external',
  ensure: async gw => gw.url,
};

/** A ChatGPT plan (`chatgpt.ts`): always OpenAI's Responses API; the sign-in is the service's. */
export const chatgptSource: GatewaySourceDriver = {
  kind: 'chatgpt',
  ensure: async () => CHATGPT_PLAN.root,
};

/** A group (`shared/gateway.ts` `groupOf`): it has no address, its gateways have; the relay picks one for each request. */
export const groupSource: GatewaySourceDriver = {
  kind: 'group',
  ensure: async () => '',
};

const DRIVERS: Record<GatewaySource['kind'], GatewaySourceDriver> = {
  external: externalSource,
  chatgpt: chatgptSource,
  group: groupSource,
};

export function sourceDriver(source: GatewaySource): GatewaySourceDriver {
  return DRIVERS[source.kind] ?? externalSource;
}
