import { z } from 'zod';
import type { AppSettings, SessionMeta, ToolDetail, ToolKind } from '../../shared/protocol';
import { BRIEF_TOOL_SPEC } from './brief-tool';
import { CHECK_TOOL_SPEC } from './check-tool';
import { PROOF_TOOLS } from './proof-tool';
import { RECALL_TOOLS } from './recall-tool';
import { WIDGET_SERVER } from './widget-tool';

/**
 * Devpilot's own tools whose call becomes a card in the conversation: `propose_check` (a check for
 * the project, for the person to decide on), `show_proof` and `record_proof` (what the agent shows
 * for its work), `propose_brief` (a task written down, for the person to start), `propose_skill` (a way
 * of working, for the person to add), and `recall_chats` (the project's earlier chats). One registry, so a
 * tool is described once and both agents get it the same way: Claude Code from the in-process MCP
 * server (`claude-widget.ts`), Codex as a dynamic tool (`codex.ts`). A call runs through `ProviderContext.ownTool`, whose handlers the services register
 * on the app (`App.handleOwnTool`). OpenCode gets none of Devpilot's tools.
 */

export type OwnToolName = 'propose_check' | 'show_proof' | 'record_proof' | 'propose_brief' | 'recall_chats' | 'propose_skill';

export interface OwnTool {
  name: OwnToolName;
  /** For people, in the agent's own tool list. */
  title: string;
  /** All the guidance the agent gets: it is in every request, so it is short. */
  description: string;
  shape: Record<string, z.ZodType>;
  readOnly: boolean;
  /** Kept behind the agent's tool search (Claude Code finds it by these words); absent: always in the prompt. */
  hint?: string;
  offered: (settings: AppSettings | undefined) => boolean;
  /** The step's row for a call, also while it is still being written (`input` may be partial or not an object). */
  describe: (input: unknown) => { kind: ToolKind; title: string; detail: ToolDetail };
}

/** Where Codex keeps those that wait behind its tool search: it takes a deferred tool only inside a namespace. */
export const OWN_NAMESPACE = 'devpilot';
export const OWN_NAMESPACE_DESCRIPTION = 'Devpilot: record the page as proof (record_proof), write a brief for a task when the user asks for one (propose_brief), look through earlier chats (recall_chats), propose a skill (propose_skill).';

export const OWN_TOOLS: readonly OwnTool[] = [CHECK_TOOL_SPEC, ...PROOF_TOOLS, BRIEF_TOOL_SPEC, ...RECALL_TOOLS];

/** The tool's full name inside Claude Code. */
export const ownToolId = (tool: Pick<OwnTool, 'name'>) => `mcp__${WIDGET_SERVER}__${tool.name}`;

/** By their exact names only: another server's tool may end the same. */
export const ownToolByName = (name: string | undefined) => OWN_TOOLS.find((t) => t.name === name);
/** A Codex call of one, in Devpilot's namespace or outside any (a thread keeps the place a tool had when it began); never one of another namespace. */
export const ownToolOfCall = (name: unknown, namespace: string | null | undefined) =>
  typeof name !== 'string' || (namespace && namespace !== OWN_NAMESPACE) ? undefined : ownToolByName(name);
export const ownToolById = (id: string | undefined) => OWN_TOOLS.find((t) => ownToolId(t) === id);

/** What a chat's own agent gets: never a sub-agent, a read-only check, or a warm process with no chat asked for. */
export function ownToolsFor(settings: AppSettings | undefined, meta?: Partial<Pick<SessionMeta, 'options' | 'custom'>> & { id?: string }): readonly OwnTool[] {
  if (!meta || meta.id?.startsWith('sub-') || meta.options?.readOnly || meta.custom) return [];
  return OWN_TOOLS.filter((t) => t.offered(settings));
}

/** JSON Schema of the input (Codex; Claude Code's server takes the zod shape). */
export function ownToolSchema(tool: OwnTool): Record<string, unknown> {
  const { $schema: _schema, ...schema } = z.toJSONSchema(z.strictObject(tool.shape), { target: 'draft-07' }) as Record<string, unknown>;
  return schema;
}
