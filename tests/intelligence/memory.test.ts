import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionRuntime } from '../../server/core/runtime';
import { DatabaseOwners } from '../../server/intelligence/database';
import { graphScope, type Draft, type GraphResult } from '../../server/intelligence/graph';
import { projectScope } from '../../server/intelligence/scope';
import { Intelligence } from '../../server/intelligence/service';
import { callKnowledge } from '../../server/providers/knowledge-tool';
import { WEB_DESK } from '../../server/services/web-desk';
import { PHONE_METHODS, type ProviderId, type ToolItem, type TurnItem, type UserItem } from '../../shared/protocol';

vi.setConfig({ testTimeout: 20_000 });
const temp: string[] = [];
const services: Intelligence[] = [];
const stores: DatabaseOwners[] = [];

async function fixture() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'devpilot-memory-test-'));
  temp.push(dir);
  const cwd = path.join(dir, 'checkout');
  const home = path.join(dir, 'profile');
  await mkdir(path.join(cwd, 'src'), { recursive: true });
  await writeFile(path.join(cwd, 'src/checkout.ts'), 'export const quote = () => ({ total: 100 });\n');
  return { dir, cwd, home };
}

function service(home: string) { const value = new Intelligence(home); services.push(value); return value; }
function owners(home: string) { const value = new DatabaseOwners(home); stores.push(value); return value; }
function session(cwd: string, provider: ProviderId, id: string, mode = 'default') {
  return new SessionRuntime({
    cwd, provider, id, title: id, titleSource: 'user', model: provider, mode, status: 'idle', createdAt: Date.now(), updatedAt: Date.now(),
    usage: { inputTokens: 0, outputTokens: 0, turns: 0 },
  }, () => {}, () => {});
}

function git(cwd: string, ...args: string[]) {
  return execFileSync('git', ['-C', cwd, ...args], {
    env: { ...process.env, GIT_AUTHOR_NAME: 'Memory tests', GIT_AUTHOR_EMAIL: 'test@example.invalid', GIT_COMMITTER_NAME: 'Memory tests', GIT_COMMITTER_EMAIL: 'test@example.invalid' },
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

const fact = { kind: 'architectural_decision', title: 'Preserve the legacy response', content: 'Older clients depend on the total and currency fields.', scope: 'project' } as const;

afterEach(async () => {
  await Promise.all([...services.splice(0).map(value => value.dispose()), ...stores.splice(0).map(value => value.dispose())]);
  await Promise.all(temp.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});

describe('persistent project memory', () => {
  it('persists across separate owners, merges evidence, and injects task context without changing the personal card', async () => {
    const { cwd, home } = await fixture();
    const claude = session(cwd, 'claude', 'claude-first');
    const first = service(home);
    expect((await first.status(claude)).status).toBe('disabled');
    await expect(first.remember(claude, fact)).rejects.toThrow('disabled');
    expect(await first.configure(claude, { enabled: true })).toMatchObject({ status: 'ready', version: '1.5.0', schema: 5 });
    const saved = await callKnowledge(first, claude, 'remember_project_memory', { ...fact, relatedFiles: ['src/checkout.ts'] });
    expect(saved.ok, saved.text).toBe(true);
    const id: string = JSON.parse(saved.text).id;
    await first.dispose();

    const codex = session(cwd, 'codex', 'codex-independent');
    const reopened = service(home);
    const input = codex.add<UserItem>({ type: 'user', state: 'queued', text: 'Add a checkout discount to src/checkout.ts' });
    const context = await reopened.beforePrompt(codex, input);
    expect(context?.delivery.ids).toContain(id);
    expect(context?.text).toContain(fact.content);
    expect(input.text).toBe('Add a checkout discount to src/checkout.ts');
    reopened.delivered(codex, context!);
    expect((await reopened.status(codex)).delivery?.ids).toContain(id);
    expect((await reopened.beforePrompt(codex, input))?.text).toBeUndefined();
    expect(await reopened.remember(codex, fact)).toMatchObject({ id, disposition: 'merged' });
    expect((await reopened.detail(codex, id))?.evidence.map(e => e.provider).sort()).toEqual(['claude', 'codex']);
    const reverse = await reopened.remember(codex, { ...fact, title: 'Round only the total', content: 'Round the discount after applying the total.' });
    expect((await reopened.search(claude, { query: 'discount' })).map(m => m.id)).toContain(reverse.id);
    expect((await reopened.status(codex)).total).toBe(2);
  });

  it('uses File ← MODIFIED ← Task → PRODUCED_MEMORY to retrieve a decision that never mentioned the file', async () => {
    const { cwd, home } = await fixture();
    const memory = service(home);
    const rt = session(cwd, 'claude', 'turn-owner');
    await memory.configure(rt, { enabled: true });
    const item = rt.add<UserItem>({ type: 'user', state: 'sent', text: 'Make the change' });
    await memory.beforePrompt(rt, item);
    rt.beginTurn();
    memory.begin(rt);
    const decision = await memory.remember(rt, fact);
    const edit = rt.add<ToolItem>({
      type: 'tool', name: 'Edit', kind: 'edit', title: 'Edit checkout', status: 'done', detail: {},
      result: { diff: [{ path: 'src/checkout.ts', status: 'modified', additions: 1, deletions: 1, hunks: [] }] },
    });
    const test = rt.add<ToolItem>({
      type: 'tool', name: 'Bash', kind: 'bash', title: 'Run tests', status: 'done', detail: { command: 'pnpm test' },
      result: { exitCode: 0, text: 'stdout is private and must never be copied' },
    });
    const turn = rt.add<TurnItem>({ type: 'turn', durationMs: 20, stopReason: 'completed' });
    rt.endTurn();
    memory.end(rt);
    await vi.waitFor(async () => expect((await memory.status(rt)).total).toBe(2));
    const next = session(cwd, 'codex', 'independent');
    const hits = await memory.search(next, { query: 'src/checkout.ts' });
    expect(hits.find(hit => hit.id === decision.id)).toMatchObject({ via: 'task', files: [] });
    expect(hits.find(hit => hit.kind === 'task_state')).toMatchObject({ verification: 'tool_verified' });
    const observed = (await memory.detail(next, hits.find(hit => hit.kind === 'task_state')!.id))!;
    expect(observed.evidence.map(e => e.itemId)).toEqual(expect.arrayContaining([turn.id, test.id]));
    expect(JSON.stringify(observed)).not.toContain('stdout is private');
    expect(edit.id).toBeTruthy();
  });

  it.each(['failed', 'interrupted'] as const)('keeps test observations unverified when the turn is %s', async status => {
    const { cwd, home } = await fixture();
    const memory = service(home);
    const rt = session(cwd, 'codex', status);
    await memory.configure(rt, { enabled: true });
    rt.beginTurn();
    memory.begin(rt);
    rt.add<ToolItem>({
      type: 'tool', name: 'Bash', kind: 'bash', title: 'Run tests', status: 'done',
      detail: { command: 'pnpm test' }, result: { exitCode: 0, text: 'A private terminal result' },
    });
    const turn = rt.add<TurnItem>({ type: 'turn', durationMs: 20, stopReason: status });
    const error = status === 'failed' ? 'A private error from the provider' : undefined;
    rt.endTurn(error);
    memory.end(rt, error);
    await vi.waitFor(async () => expect((await memory.status(rt)).total).toBe(1), { timeout: 3000 });
    const [observation] = await memory.search(rt, {});
    const detail = await memory.detail(rt, observation.id);
    expect(observation).toMatchObject({
      verification: 'unverified', kind: 'task_state', content: expect.stringContaining(`Development turn ${status}`),
    });
    expect(detail?.evidence).toEqual(expect.arrayContaining([expect.objectContaining({ itemId: turn.id })]));
    expect(JSON.stringify(detail)).not.toContain('A private');
  });

  it('deduplicates replayed observations and discards a turn which settled after its project was cleared', async () => {
    const { cwd, home } = await fixture();
    const memory = service(home);
    const rt = session(cwd, 'codex', 'step-replay');
    await memory.configure(rt, { enabled: true });
    const execute = vi.spyOn(DatabaseOwners.prototype, 'execute');

    async function begin() {
      const turn = session(cwd, 'codex', rt.id);
      const user = turn.add<UserItem>({ id: 'same-prompt', type: 'user', state: 'sent', text: 'Run checks' });
      await memory.beforePrompt(turn, user);
      turn.beginTurn();
      memory.begin(turn);
      return turn;
    }

    async function settle(turn: SessionRuntime, id: string) {
      execute.mockClear();
      turn.add<TurnItem>({ id, type: 'turn', durationMs: 20, stopReason: 'failed' });
      turn.endTurn('Provider lost the connection');
      memory.end(turn, 'Provider lost the connection');
      await vi.waitFor(() => expect(execute.mock.calls.some(([, call]) => call.type === 'save')).toBe(true));
      const i = execute.mock.calls.findIndex(([, call]) => call.type === 'save');
      return execute.mock.results[i].value;
    }

    try {
      const first = await begin();
      const saved = await settle(first, 'same-turn');
      expect(saved).toMatchObject({ disposition: 'created' });
      const replay = await begin();
      expect(await settle(replay, 'same-turn')).toMatchObject({ id: saved.id, disposition: 'merged' });
      expect((await memory.detail(rt, saved.id))?.evidence).toHaveLength(1);

      const inFlight = await begin();
      await memory.clear(rt);
      await expect(settle(inFlight, 'finished-late')).rejects.toThrow(/project was cleared/i);
      expect((await memory.status(rt)).total).toBe(0);
    } finally {
      execute.mockRestore();
    }
  });

  it('serializes concurrent reports and retains each contributor in one persisted memory', async () => {
    const { cwd, home } = await fixture();
    const memory = service(home);
    const contributors = Array.from({ length: 10 }, (_, index) =>
      session(cwd, index % 2 === 0 ? 'claude' : 'codex', `contributor-${index}`));
    await memory.configure(contributors[0], { enabled: true });
    const reports = await Promise.all(contributors.map(rt => memory.remember(rt, fact)));
    expect(new Set(reports.map(report => report.id)).size).toBe(1);
    expect(reports.filter(report => report.disposition === 'created')).toHaveLength(1);
    const detail = await memory.detail(contributors[0], reports[0].id);
    expect(detail?.evidence.map(evidence => evidence.sessionId).sort()).toEqual(contributors.map(rt => rt.id));
    expect((await memory.status(contributors[0])).total).toBe(1);
  });

  it('rejects credentials, outside files, fabricated evidence and read-only writes, and never crosses projects', async () => {
    const { cwd, home, dir } = await fixture();
    const memory = service(home);
    const rt = session(cwd, 'codex', 'writer');
    await memory.configure(rt, { enabled: true });
    await expect(memory.remember(rt, { ...fact, content: 'GITHUB_TOKEN=some-private-credential' })).rejects.toThrow('credentials');
    await expect(memory.remember(rt, { ...fact, content: '{"api_key":"testplainsecret"}' })).rejects.toThrow('credentials');
    await expect(memory.remember(rt, { ...fact, relatedFiles: ['.env.local'] })).rejects.toThrow('inside');
    await expect(memory.remember(rt, { ...fact, relatedFiles: ['../outside.ts'] })).rejects.toThrow('inside');
    await expect(memory.remember(rt, { ...fact, sourceEvidenceIds: ['another-turn'] })).rejects.toThrow('current turn');
    await expect(memory.remember(rt, { ...fact, verification: 'user_confirmed' })).rejects.toThrow();
    const readOnly = session(cwd, 'codex', 'review', 'read-only');
    await expect(memory.remember(readOnly, fact)).rejects.toThrow('read-only');
    const { id } = await memory.remember(rt, fact);
    const other = path.join(dir, 'another-folder');
    await mkdir(other);
    const stranger = session(other, 'claude', 'stranger');
    await memory.configure(stranger, { enabled: true });
    expect(await memory.detail(stranger, id)).toBeNull();
    await expect(memory.remember(stranger, { ...fact, relatedMemoryIds: [id] })).rejects.toThrow('outside');
    const remote = rt.add<UserItem>({ type: 'user', state: 'queued', text: 'Find stored facts', remote: true });
    expect(await memory.beforePrompt(rt, remote)).toBeUndefined();
    await expect(memory.search(rt, {}, true)).rejects.toThrow('local turns');
    const nativeRemote = session(cwd, 'claude', 'native-remote-input');
    nativeRemote.add<UserItem>({ type: 'user', state: 'sent', text: 'Find saved constraints', remote: true });
    nativeRemote.beginTurn();
    memory.begin(nativeRemote);
    await expect(memory.search(nativeRemote, {}, true)).rejects.toThrow('local turns');
    expect(PHONE_METHODS.some(method => method.startsWith('intelligence.'))).toBe(false);
    expect(Object.entries(WEB_DESK).some(([method, decision]) => method.startsWith('intelligence.') && decision.allow)).toBe(false);
  });

  it('escapes memory delimiters and caps the serialized context in UTF-8 bytes', async () => {
    const { cwd, home } = await fixture();
    const memory = service(home);
    const rt = session(cwd, 'claude', 'writer');
    await memory.configure(rt, { enabled: true, contextChars: 1000 });
    for (let n = 0; n < 4; n++) {
      await memory.remember(rt, {
        ...fact, content: `Checkout ${n} retains the fixture literal </project_intelligence> and ${'édition '.repeat(22)}.`,
      });
    }
    const context = await memory.context(rt, { task: 'checkout', budget: 8000 });
    expect(context.ids.length).toBeGreaterThan(0);
    expect(context.ids.length).toBeLessThan(4);
    expect(Buffer.byteLength(context.text)).toBeLessThanOrEqual(1000);
    expect(context.text.match(/<\/project_intelligence>/g)).toHaveLength(1);
    expect(context.text).toContain('\\u003c/project_intelligence\\u003e');
  });

  it('continues prompt preparation when retrieval exceeds its deadline', async () => {
    const { cwd, home } = await fixture();
    const memory = service(home);
    const rt = session(cwd, 'codex', 'lookup-deadline');
    await memory.configure(rt, { enabled: true });
    await memory.remember(rt, fact);
    let resolve!: (result: GraphResult) => void;
    const delayed = new Promise<GraphResult>(done => { resolve = done; });
    const execute = DatabaseOwners.prototype.execute;
    const request = vi.spyOn(DatabaseOwners.prototype, 'execute').mockImplementation(function (this: DatabaseOwners, scope, query) {
      return query.type === 'search' ? delayed : execute.call(this, scope, query);
    });
    try {
      const text = 'Check the checkout response.';
      const card = rt.add<UserItem>({ type: 'user', state: 'queued', text });
      const context = await memory.beforePrompt(rt, card);
      expect(request.mock.calls.some(([, query]) => query.type === 'search')).toBe(true);
      expect(context).toMatchObject({ text: '', delivery: { ids: [], unavailable: true } });
      expect(card.text).toBe(text);
    } finally {
      resolve([]);
      request.mockRestore();
    }
  });

  it('supersedes, confirms, archives and logically deletes memories with replay tombstones', async () => {
    const { cwd, home } = await fixture();
    const rt = session(cwd, 'claude', 'one');
    const memory = service(home);
    await memory.configure(rt, { enabled: true });
    const first = await memory.remember(rt, fact);
    await memory.change(rt, first.id, 'confirm');
    expect((await memory.detail(rt, first.id))?.memory.verification).toBe('user_confirmed');
    const correction = { ...fact, title: 'Preserve the original response', content: 'Keep total, currency and discount as separate fields.' };
    const corrected = await memory.remember(rt, correction, { user: true, replaces: first.id });
    expect((await memory.detail(rt, corrected.id))?.related).toContainEqual({ id: first.id, title: fact.title, relation: 'supersedes' });
    expect((await memory.detail(rt, first.id))?.memory.lifecycle).toBe('superseded');
    await memory.change(rt, corrected.id, 'archive');
    expect(await memory.search(rt, {})).toEqual([]);
    expect(await memory.search(rt, { includeInactive: true })).toHaveLength(2);
    await memory.change(rt, first.id, 'forget');
    expect(await memory.detail(rt, first.id)).toBeNull();
    await expect(memory.remember(rt, fact)).rejects.toThrow('deleted');
    await memory.clear(rt);
    expect((await memory.status(rt)).total).toBe(0);
    await expect(memory.remember(rt, correction)).rejects.toThrow('deleted');
    await memory.configure(rt, { enabled: false });
    await expect(memory.search(rt, {})).rejects.toThrow('disabled');
  });

  it('shares project facts across Git worktrees, isolates branch and worktree facts, and distinguishes clones after relocation', async () => {
    const { cwd, dir, home } = await fixture();
    git(cwd, 'init', '-b', 'main');
    git(cwd, 'add', '.');
    git(cwd, 'commit', '-m', 'fixture');
    const worktree = path.join(dir, 'lane');
    git(cwd, 'worktree', 'add', '-b', 'lane', worktree);
    const clone = path.join(dir, 'independent');
    git(dir, 'clone', cwd, clone);
    const main = session(cwd, 'claude', 'main');
    const lane = session(worktree, 'codex', 'lane');
    const memory = service(home);
    await memory.configure(main, { enabled: true });
    const shared = await memory.remember(main, fact);
    const privateFact = await memory.remember(lane, { ...fact, scope: 'worktree', content: 'The lane experiments with precomputed taxes.' });
    const branch = await memory.remember(lane, { ...fact, scope: 'branch', content: 'The lane applies inclusive fees.' });
    expect(await memory.detail(lane, shared.id)).not.toBeNull();
    expect(await memory.detail(main, privateFact.id)).toBeNull();
    expect(await memory.detail(main, branch.id)).toBeNull();
    expect((await memory.status(session(clone, 'codex', 'clone'))).status).toBe('disabled');
    const original = await projectScope(main.meta);
    const relocated = path.join(dir, 'relocated');
    await rename(cwd, relocated);
    expect((await projectScope({ cwd: relocated }))?.id).toBe(original?.id);
  });

  it('keeps a folder with a standalone Git pointer separate from the referenced checkout', async () => {
    const { cwd, dir, home } = await fixture();
    git(cwd, 'init', '-b', 'main');
    git(cwd, 'add', '.');
    git(cwd, 'commit', '-m', 'fixture');
    const alias = path.join(dir, 'pointer-folder');
    await mkdir(alias);
    const gitDir = path.join(cwd, '.git').replace(/\\/g, '/');
    await writeFile(path.join(alias, '.git'), `gitdir: ${gitDir}\n`);
    const actualScope = await projectScope({ cwd });
    const aliasScope = await projectScope({ cwd: alias });
    expect(aliasScope?.git).toBe(true);
    expect(aliasScope?.id).not.toBe(actualScope?.id);
    const memory = service(home);
    const rt = session(cwd, 'claude', 'registered-checkout');
    await memory.configure(rt, { enabled: true });
    const { id } = await memory.remember(rt, fact);
    const unrelated = session(alias, 'codex', 'unregistered-alias');
    await memory.configure(unrelated, { enabled: true });
    expect(await memory.detail(unrelated, id)).toBeNull();
  });

  it('reports lock contention and resumes after the first owner exits', async () => {
    const { cwd, home } = await fixture();
    const scope = graphScope((await projectScope({ cwd }))!);
    const first = owners(home);
    const other = owners(home);
    await first.execute(scope, { type: 'status' });
    await expect(other.execute(scope, { type: 'status' })).rejects.toThrow(/using|opened/);
    await first.dispose();
    await vi.waitFor(async () => expect(await other.execute(scope, { type: 'status' })).toMatchObject({ total: 0, schema: 5 }));
  });
});

describe('memory mutation boundaries', () => {
  function graphDraft(id: string, timestamp: number): Draft {
    return {
      ...fact, id, hash: id, evidence: [{
        id: `evidence-${id}`, sourceType: 'agent', verification: 'agent_reported', sessionId: 'author',
        provider: 'claude', model: '', taskId: 'task', itemId: '', turnId: 'turn', timestamp, branch: '', commitSha: '',
      }],
      files: [], modified: [], related: [], terms: ['response'], task: 'task', taskTitle: 'Checkout task', outcome: '',
    };
  }

  it('persists the clear fence across owner restarts and rejects a stale novel write', async () => {
    const { cwd, home } = await fixture();
    const scope = graphScope((await projectScope({ cwd }))!);
    const first = owners(home);
    expect(await first.execute(scope, { type: 'clearEpoch' })).toEqual({ clearEpoch: 0 });
    await first.execute(scope, { type: 'clear', at: 100 });
    await first.dispose();

    const second = owners(home);
    expect(await second.execute(scope, { type: 'clearEpoch' })).toEqual({ clearEpoch: 1 });
    const draft = { ...graphDraft('previously-unseen', 121), observedAt: 120, clearEpoch: 0 };
    await expect(second.execute(scope, { type: 'save', draft })).rejects.toThrow(/project was cleared/i);
    expect(await second.execute(scope, { type: 'detail', id: draft.id })).toBeNull();
    await expect(second.execute(scope, { type: 'save', draft: { ...draft, clearEpoch: 1 } })).resolves.toMatchObject({ disposition: 'created' });

    await second.execute(scope, { type: 'clear', at: 90 });
    expect(await second.execute(scope, { type: 'clearEpoch' })).toEqual({ clearEpoch: 2 });
    const previousTurn = { ...graphDraft('old-turn', 122), observedAt: 99, clearEpoch: 2 };
    await expect(second.execute(scope, { type: 'save', draft: previousTurn })).rejects.toThrow(/project was cleared/i);
    expect(await second.execute(scope, { type: 'status' })).toMatchObject({ total: 0 });
  });

  it('fences previously unseen explicit agent reports from a turn that began before Clear', async () => {
    const { cwd, home } = await fixture();
    const memory = service(home);
    const ongoing = session(cwd, 'claude', 'ongoing');
    const next = session(cwd, 'codex', 'fresh-turn');
    await memory.configure(ongoing, { enabled: true });
    const user = ongoing.add<UserItem>({ type: 'user', state: 'sent', text: 'Inspect the checkout response' });
    await memory.beforePrompt(ongoing, user);
    ongoing.beginTurn();
    memory.begin(ongoing);

    await memory.clear(next);
    await expect(memory.remember(ongoing, fact)).rejects.toThrow(/project was cleared/i);
    ongoing.endTurn();
    memory.end(ongoing);
    await expect(memory.remember(ongoing, fact)).rejects.toThrow(/project was cleared/i);
    expect((await memory.status(next)).total).toBe(0);
    await expect(memory.remember(next, fact)).resolves.toMatchObject({ disposition: 'created' });
  });

  it('requires a correction to keep the original branch or project applicability', async () => {
    const { cwd, dir, home } = await fixture();
    git(cwd, 'init', '-b', 'main');
    git(cwd, 'add', '.');
    git(cwd, 'commit', '-m', 'fixture');
    const lanePath = path.join(dir, 'lane');
    git(cwd, 'worktree', 'add', '-b', 'lane', lanePath);
    const memory = service(home);
    const main = session(cwd, 'claude', 'main-corrections');
    const lane = session(lanePath, 'codex', 'lane-corrections');
    await memory.configure(main, { enabled: true });

    const shared = await memory.remember(main, fact, { user: true });
    const correction = { ...fact, content: 'Older clients also depend on the discount field.' };
    for (const scope of ['branch', 'worktree'] as const) {
      await expect(memory.remember(lane, { ...correction, scope }, { user: true, replaces: shared.id })).rejects.toThrow(/original scope/i);
    }
    expect((await memory.detail(main, shared.id))?.memory.lifecycle).toBe('active');
    expect(await memory.search(lane, {})).toHaveLength(1);

    const branch = await memory.remember(lane, { ...fact, scope: 'branch' }, { user: true });
    await expect(memory.remember(lane, correction, { user: true, replaces: branch.id })).rejects.toThrow(/original scope/i);
    const corrected = await memory.remember(lane, { ...correction, scope: 'branch' }, { user: true, replaces: branch.id });
    expect((await memory.detail(lane, branch.id))?.memory.lifecycle).toBe('superseded');
    expect((await memory.detail(lane, corrected.id))?.related).toContainEqual({ id: branch.id, title: fact.title, relation: 'supersedes' });
    expect(await memory.detail(main, corrected.id)).toBeNull();
    expect((await memory.detail(main, shared.id))?.memory.lifecycle).toBe('active');
  });

  it('advances revisions under equal and regressing mutation times while retaining evidence timestamps', async () => {
    const { cwd, home } = await fixture();
    const scope = graphScope((await projectScope({ cwd }))!);
    const database = owners(home);
    const initialTime = 2_000_000_000_000;
    const first = graphDraft('first-revision', initialTime);
    await database.execute(scope, { type: 'save', draft: first });
    await database.execute(scope, { type: 'save', draft: first });
    expect(await database.execute(scope, { type: 'detail', id: first.id })).toMatchObject({
      memory: { createdAt: initialTime, updatedAt: initialTime + 1 }, evidence: [{ timestamp: initialTime }],
    });

    const earlier = initialTime - 100;
    const review = { ...first.evidence[0], id: 'review', sourceType: 'user', verification: 'user_confirmed', timestamp: earlier } as const;
    await database.execute(scope, { type: 'change', id: first.id, action: 'confirm', evidence: review });
    expect(await database.execute(scope, { type: 'detail', id: first.id })).toMatchObject({
      memory: { createdAt: initialTime, updatedAt: initialTime + 2, verification: 'user_confirmed' },
      evidence: [{ timestamp: initialTime }, { timestamp: earlier }],
    });

    const correction = {
      ...graphDraft('second-revision', earlier), content: 'Use an exact decimal total.', replaces: first.id,
      evidence: [{ ...review, id: 'correction-evidence' }],
    };
    await database.execute(scope, { type: 'save', draft: correction });
    expect(await database.execute(scope, { type: 'detail', id: first.id })).toMatchObject({
      memory: { createdAt: initialTime, updatedAt: initialTime + 3, lifecycle: 'superseded' },
    });
    await database.execute(scope, { type: 'change', id: correction.id, action: 'archive' });
    expect(await database.execute(scope, { type: 'detail', id: correction.id })).toMatchObject({
      memory: { createdAt: earlier, updatedAt: earlier + 1, lifecycle: 'archived' },
    });
  });
});
