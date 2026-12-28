import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../shared/protocol';
import { ClaudeProvider } from '../server/providers/claude';
import { CodexProvider } from '../server/providers/codex';
import { OpenCodeProvider } from '../server/providers/opencode';
import { AcpClient } from '../server/providers/opencode-acp';
import { opencodeInstructions, THINKING_PROMPT, withInstructions } from '../server/providers/thinking';
import type { ProviderContext } from '../server/providers/types';

/** Every agent thinks in the seven ways when it plans or decides (server/providers/thinking.ts): by itself, in every kind of chat. */

const dirs: string[] = [];
const temp = () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'thinking-'));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const ctx = (over: Partial<ProviderContext> = {}) => ({ emit: () => {}, log: () => {}, settings: () => ({ ...DEFAULT_SETTINGS }), ...over }) as ProviderContext;

describe('the instruction', () => {
  it('names all seven, and when to use them', () => {
    expect(THINKING_PROMPT).toMatch(/^Whenever you plan something or decide/);
    for (const way of ['First principles', 'Inversion', 'Second order', 'Cross-industry', 'Counterfactual', 'Radical', 'Systems']) expect(THINKING_PROMPT).toContain(`${way}: `);
  });

  it('keeps the method out of the reply, and rules in force', () => {
    expect(THINKING_PROMPT).toContain('never name or list the ways');
    expect(THINKING_PROMPT).toContain('Questioning a rule is not breaking it');
    // In every request of every chat.
    expect(THINKING_PROMPT.length).toBeLessThan(1_500);
  });
});

describe('who gets it', () => {
  const chats = [
    { id: 'chat-1' },
    // A task handed to another agent, a check that only reads, a plan: all of them decide.
    { id: 'sub-1' },
    { id: 'chat-2', options: { readOnly: true } },
    { id: 'chat-3', mode: 'plan' },
  ];

  it('every Claude Code chat, once', () => {
    const p = new ClaudeProvider(ctx());
    for (const c of chats) {
      const opts = p.agentOptions({ cwd: process.cwd(), model: '', mode: 'default', ...c }, {});
      expect((opts.systemPrompt as { append: string }).append.split(THINKING_PROMPT)).toHaveLength(2);
    }
  });

  it('every Codex chat, once, after what the person configured', async () => {
    const p = new CodexProvider(ctx());
    (p as unknown as { client: () => Promise<unknown> }).client = async () => ({ request: async () => ({ config: { developer_instructions: 'Mine.' } }) });
    for (const c of chats) {
      const text = await p.developerInstructions('C:/proj', c);
      expect(text.startsWith('Mine.\n\n')).toBe(true);
      expect(text.split(THINKING_PROMPT)).toHaveLength(2);
    }
  });

  it('OpenCode, as a file among its instructions', async () => {
    vi.stubEnv('OPENCODE_CONFIG_CONTENT', '');
    const dir = temp();
    const started = vi.spyOn(AcpClient, 'start').mockRejectedValue(new Error('not here'));
    await expect(new OpenCodeProvider(ctx({ dataDir: () => dir })).client()).rejects.toThrow('not here');
    const file = path.join(dir, 'opencode-instructions.md');
    expect(JSON.parse(started.mock.calls[0][0].env!.OPENCODE_CONFIG_CONTENT!)).toEqual({ instructions: [file] });
    expect(readFileSync(file, 'utf8')).toBe(`${THINKING_PROMPT}\n`);

    // With a gateway turned on for it, both stand in the one config.
    const launch = { id: 'gw1', name: 'Mine', base: 'http://127.0.0.1:1/g/gw1', token: 't', protocol: 'chat', models: [] };
    await expect(new OpenCodeProvider(ctx({ dataDir: () => dir, gateways: () => [launch] as never })).client()).rejects.toThrow('not here');
    const env = started.mock.calls[1][0].env!;
    expect(JSON.parse(env.OPENCODE_CONFIG_CONTENT!)).toMatchObject({ instructions: [file], provider: { 'devpilot-gw1': { name: 'Mine' } } });
    expect(env.DEVPILOT_GATEWAY_GW1).toBe('t');
  });

  it('OpenCode starts all the same where the file cannot be written', async () => {
    vi.stubEnv('OPENCODE_CONFIG_CONTENT', '');
    const notDir = path.join(temp(), 'a-file');
    writeFileSync(notDir, '');
    const started = vi.spyOn(AcpClient, 'start').mockRejectedValue(new Error('not here'));
    await expect(new OpenCodeProvider(ctx({ dataDir: () => notDir })).client()).rejects.toThrow('not here');
    expect(started.mock.calls[0][0].env).toBeUndefined();
  });
});

describe('the file for OpenCode', () => {
  it('is written once, and again when Devpilot says it differently', async () => {
    const dir = temp();
    const file = (await opencodeInstructions(dir))!;
    const { ino, mtimeMs } = statSync(file);
    await opencodeInstructions(dir);
    expect(statSync(file)).toMatchObject({ ino, mtimeMs });
    writeFileSync(file, 'An older one.\n');
    await opencodeInstructions(dir);
    expect(readFileSync(file, 'utf8')).toBe(`${THINKING_PROMPT}\n`);
  });

  it('joins the person\'s own inline config and never replaces it', () => {
    expect(JSON.parse(withInstructions('/d/f.md', JSON.stringify({ theme: 'x', instructions: ['mine.md'] }))!)).toEqual({ theme: 'x', instructions: ['mine.md', '/d/f.md'] });
    // What cannot be read here stays: OpenCode takes comments in one.
    for (const own of ['{ "theme": "x", // mine\n }', '[]', '{"instructions":"mine.md"}']) expect(withInstructions('/d/f.md', own)).toBe(own);
  });
});
