import type { ProviderId, ToolResult } from './protocol';

const TITLES = {
  search_project_memory: 'Search project memory',
  remember_project_memory: 'Save project memory',
  remember_project_decision: 'Save a project decision',
  get_project_context: 'Read project context',
  get_memory_evidence: 'Read memory evidence',
  search_code_symbols: 'Search code symbols',
  get_code_file: 'Read code file relationships',
  get_code_symbol: 'Read a code symbol',
  get_code_impact: 'Explore code impact',
  get_code_history: 'Read code history',
  get_active_task: 'Read the active task',
  save_task_checkpoint: 'Save a task checkpoint',
  get_handover_context: 'Read handover context',
  find_previous_failures: 'Find previous failures',
  get_failure_experience: 'Inspect engineering experience',
  record_failure_observation: 'Record a failure observation',
  record_failure_attempt: 'Record a resolution attempt',
} as const;

const MCP_PREFIX = 'mcp__sable__';

export function projectMemoryToolTitle(name: unknown, provider: ProviderId): string | undefined {
  if (typeof name !== 'string') return;
  const tool = provider === 'codex' ? name : provider === 'claude' && name.startsWith(MCP_PREFIX) ? name.slice(MCP_PREFIX.length) : '';
  return Object.hasOwn(TITLES, tool) ? TITLES[tool as keyof typeof TITLES] : undefined;
}

export function projectMemoryToolResult(isError: boolean): ToolResult {
  return isError
    ? { isError: true, text: 'Project knowledge operation failed.' }
    : { text: 'See the Context panel for details.' };
}
