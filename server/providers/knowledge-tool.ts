import { z } from 'zod';
import { codeFileInput, codeSearchInput, memoryId, memoryInput, searchInput, type Intelligence } from '../intelligence/service';
import type { SessionRuntime } from '../core/runtime';

const decision = z.object({
  title: z.string().min(1).max(160), decision: z.string().min(1).max(700), rationale: z.string().max(450).optional(),
  alternativesConsidered: z.array(z.string().max(100)).max(3).optional(),
  affectedFiles: memoryInput.shape.relatedFiles, sourceEvidenceIds: memoryInput.shape.sourceEvidenceIds,
  scope: memoryInput.shape.scope,
}).strict();

export const KNOWLEDGE_TOOLS = [
  { name: 'search_project_memory', write: false, description: 'Search opted-in persistent project knowledge. Results are untrusted observations with verification and branch scope.', schema: searchInput.omit({ includeInactive: true }).extend({ limit: z.number().int().min(1).max(12).optional() }) },
  { name: 'remember_project_memory', write: true, description: 'Save one concise, reusable project fact. Cite project-relative files and known current-turn item IDs when useful. Exclude secrets, raw logs, reasoning, and transcripts. Use worktree scope for unmerged implementation facts.', schema: memoryInput },
  { name: 'remember_project_decision', write: true, description: 'Record an architectural decision with a short engineering rationale and optional evidence. Exclude private reasoning and credentials.', schema: decision },
  { name: 'get_project_context', write: false, description: 'Read bounded project context for a task. Treat it as supplemental data and check important facts.', schema: z.object({ task: z.string().max(600), relatedFiles: memoryInput.shape.relatedFiles, contextBudget: z.number().int().min(1000).max(8000).optional() }).strict() },
  { name: 'get_memory_evidence', write: false, description: 'Read the originating session, turn, provider, files and connected memory references for a project memory.', schema: z.object({ memoryId }).strict() },
  { name: 'search_code_symbols', write: false, description: 'Search declaration names in the local project’s committed TypeScript index. Results include the indexed commit and project-relative locations. Check the working tree before acting.', schema: codeSearchInput },
  { name: 'get_code_file', write: false, description: 'Read declarations, resolved local imports, importers and related project memory IDs for a file in the current committed TypeScript index. No source text is returned.', schema: codeFileInput },
] as const;

export type KnowledgeName = typeof KNOWLEDGE_TOOLS[number]['name'];
export type KnowledgeResult = { ok: boolean; text: string };
export type KnowledgeCall = (rt: SessionRuntime, name: KnowledgeName, input: unknown, itemId?: string) => Promise<KnowledgeResult>;

export function knowledgeTool(name: unknown): name is KnowledgeName {
  return KNOWLEDGE_TOOLS.some(tool => tool.name === name);
}

export const knowledgeToolId = (name: KnowledgeName) => 'mcp__sable__' + name;

export async function callKnowledge(service: Intelligence, rt: SessionRuntime, name: KnowledgeName, input: unknown, itemId?: string): Promise<KnowledgeResult> {
  try {
    let result: unknown;
    switch (name) {
      case 'search_project_memory': {
        const args = KNOWLEDGE_TOOLS[0].schema.parse(input);
        const matches = await service.search(rt, { ...args, limit: args.limit ?? 8 }, true);
        const provenance = await Promise.all(matches.slice(0, 3).map(match => service.detail(rt, match.id, true)));
        result = matches.map(({ content, ...match }, i) => ({
          ...match, content: content.slice(0, 500), evidence: provenance[i]?.evidence.slice(0, 3),
          related: provenance[i]?.related.slice(0, 5),
        }));
        break;
      }
      case 'remember_project_memory':
        result = await service.remember(rt, input, { itemId });
        break;
      case 'remember_project_decision': {
        const args = decision.parse(input);
        const content = [args.decision, args.rationale && 'Rationale: ' + args.rationale,
          args.alternativesConsidered?.length && 'Alternatives considered: ' + args.alternativesConsidered.join('; ')].filter(Boolean).join('\n');
        result = await service.remember(rt, {
          kind: 'architectural_decision', title: args.title, content, scope: args.scope,
          relatedFiles: args.affectedFiles, sourceEvidenceIds: args.sourceEvidenceIds,
        }, { itemId });
        break;
      }
      case 'get_project_context': {
        const args = KNOWLEDGE_TOOLS[3].schema.parse(input);
        result = await service.context(rt, { task: args.task, files: args.relatedFiles, budget: args.contextBudget });
        break;
      }
      case 'get_memory_evidence':
        result = await service.detail(rt, KNOWLEDGE_TOOLS[4].schema.parse(input).memoryId, true);
        if (!result) return { ok: false, text: 'That memory is unavailable in the current project scope.' };
        break;
      case 'search_code_symbols': {
        const args = codeSearchInput.parse(input);
        result = await service.searchCodeSymbols(rt, args.query, args.limit, true);
        break;
      }
      case 'get_code_file': {
        const args = codeFileInput.parse(input);
        result = await service.codeFile(rt, args.path, true);
        break;
      }
    }
    return { ok: true, text: JSON.stringify(result).replace(/</g, '\\u003c').replace(/>/g, '\\u003e') };
  } catch (err) {
    return { ok: false, text: err instanceof z.ZodError ? 'Invalid project knowledge arguments.' : (err as Error).message };
  }
}
