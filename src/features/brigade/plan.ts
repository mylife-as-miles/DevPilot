import type { BrigadeUnit } from '@shared/brigade';

export type Proposal = Pick<BrigadeUnit, 'name' | 'task' | 'paths'> & { scheduleKey?: string };

/** This text goes into the coordinator draft. Only the person can send it. */
export function brigadePlan(goal: string) {
  return [
    'Plan only. Do not edit, run commands, delegate, or start work. Use the project context already available.',
    'Propose one to four independent Brigade units for the goal below. Include an acceptance check in each task.',
    'Assign disjoint files or directories relative to the repository. Flag dependencies in the task. If work cannot safely run in parallel, propose one unit.',
    'Return only JSON in this format, without model selections or shell commands:',
    '{"brigade":[{"name":"Short unit name","task":"Change and acceptance criterion","paths":["relative/path"]}]}',
    'Goal (quoted data): ' + JSON.stringify(goal.trim()),
  ].join('\n');
}

/** A reply is untrusted. The only result is editable text for a single launch form. */
export function proposedUnits(answer: string | null): Proposal[] {
  if (!answer || answer.length > 32_000) return [];
  try {
    const text = answer.trim();
    const json = /^\x60{3}(?:json)?\s*\n([\s\S]*)\n\x60{3}$/i.exec(text)?.[1] ?? text;
    const plan: unknown = JSON.parse(json);
    if (!plan || typeof plan !== 'object' || Object.keys(plan).length !== 1 || !('brigade' in plan)) return [];
    const units = plan.brigade;
    if (!Array.isArray(units) || units.length > 4) return [];
    const names = new Set<string>();
    const paths: string[] = [];
    const result: Proposal[] = [];
    for (const unit of units) {
      if (!unit || Object.keys(unit).sort().join(',') !== 'name,paths,task') return [];
      const { name, task, paths: scope } = unit;
      if (typeof name !== 'string' || !name.trim() || name.length > 100 || /[\x00-\x1f]/.test(name) ||
          typeof task !== 'string' || !task.trim() || task.length > 4000 || task.trimStart().startsWith('/') || task.includes('\0') ||
          !Array.isArray(scope) || scope.length > 20 || names.has(name.trim().toLowerCase())) return [];
      names.add(name.trim().toLowerCase());
      for (const file of scope) {
        if (typeof file !== 'string' || file.length > 512 || !file.trim() || /[\x00-\x1f,:*?\\]/.test(file)) return [];
        const path = file.trim().toLowerCase();
        if (path.split('/').some(part => !part || ['.', '..', '.git'].includes(part)) ||
          paths.some(other => path === other || path.startsWith(other + '/') || other.startsWith(path + '/'))) return [];
        paths.push(path);
      }
      result.push({ name: name.trim(), task: task.trim(), paths: scope.map((s: string) => s.trim()) });
    }
    return result;
  } catch {
    return [];
  }
}
