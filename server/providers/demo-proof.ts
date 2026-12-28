import http from 'node:http';
import type { Scenario } from './demo-scenarios';
import { ownToolId, type OwnToolName } from './own-tools';

/**
 * The Demo agent showing proof of a change ("prove it", "proof"): it edits a made-up packing list,
 * opens that page in the Browser tab (served from memory on a free port of 127.0.0.1), records
 * itself working it, runs its made-up test and shows two claims. The tools are Devpilot's own, so
 * pictures, recording and results are taken as they are for a real agent. More words, more states:
 * "failed" (the test fails and one claim has nothing), "stale" (files change after the proof),
 * "refused" (it first names a command it never ran).
 *
 * The page answers the dev build's frame as the portal does (demo-portal.ts says why).
 */

const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Packing list</title>
<style>
* { box-sizing: border-box; }
body { margin: 0; font: 16px/1.5 system-ui, sans-serif; color: #1d2430; background: #f3f1ec; }
main { max-width: 620px; margin: 0 auto; padding: 48px 24px; }
h1 { margin: 0; font-size: 30px; letter-spacing: -0.02em; }
#left { margin: 4px 0 24px; color: #6d6a62; }
form { display: flex; gap: 10px; margin-bottom: 18px; }
input[type=text] { flex: 1; min-width: 0; height: 44px; padding: 0 14px; font: inherit; border: 1px solid #cfcac0; border-radius: 10px; background: #fff; }
button { height: 44px; padding: 0 20px; font: inherit; font-weight: 600; border: 0; border-radius: 10px; background: #27496d; color: #fff; }
ul { margin: 0; padding: 0; list-style: none; border: 1px solid #ddd8ce; border-radius: 12px; background: #fff; overflow: hidden; }
li + li { border-top: 1px solid #ece8df; }
label { display: flex; align-items: center; gap: 12px; padding: 13px 16px; }
li.new { background: #eaf1f8; }
li.packed span { color: #9a968c; text-decoration: line-through; }
input[type=checkbox] { width: 18px; height: 18px; accent-color: #27496d; }
</style>
</head>
<body>
<main>
  <h1>Packing list</h1>
  <p id="left"></p>
  <form id="add"><input type="text" id="what" aria-label="What to pack" placeholder="What to pack"><button type="submit" id="go">Add</button></form>
  <ul id="list"></ul>
</main>
<script>
const $ = (id) => document.getElementById(id);
const row = (text, packed) => {
  const li = document.createElement('li'), label = document.createElement('label'), box = document.createElement('input'), span = document.createElement('span');
  box.type = 'checkbox'; box.checked = !!packed; span.textContent = text;
  label.append(box, span); li.append(label);
  box.addEventListener('change', count);
  return li;
};
const count = () => {
  let left = 0;
  for (const li of $('list').children) { const on = li.querySelector('input').checked; li.classList.toggle('packed', on); left += on ? 0 : 1; }
  $('left').textContent = left + ' left to pack';
};
for (const [t, p] of [['Passport', 1], ['Rain jacket', 0], ['Phone charger', 0], ['Hiking boots', 1]]) $('list').append(row(t, p));
$('add').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = $('what').value.trim();
  if (!text) return;
  for (const li of $('list').children) li.classList.remove('new');
  const li = row(text, 0); li.className = 'new';
  $('list').prepend(li);
  $('what').value = ''; $('what').focus();
  count();
});
count();
// Devpilot's dev-build frame only (see the header of server/providers/demo-portal.ts).
addEventListener('message', async (e) => {
  if (e.source !== parent || parent === window || !e.data || typeof e.data.sable !== 'string') return;
  const reply = (m) => parent.postMessage(Object.assign({ sableDevPage: 1, href: location.href, title: document.title }, m), e.origin);
  if (e.data.sable === 'hello') return reply({ hello: 1 });
  if (e.data.sable !== 'run') return;
  try { reply({ id: e.data.id, ok: 1, value: await (0, eval)(e.data.script) }); }
  catch (err) { reply({ id: e.data.id, error: String((err && err.message) || err) }); }
});
</script>
</body>
</html>
`;

const QUIET_MS = 15 * 60_000;
let serving: Promise<string> | undefined;

/** The page's address: one server per bridge, closed after a quiet quarter hour, never keeping the process alive. */
function page(): Promise<string> {
  return (serving ??= new Promise<string>((resolve, reject) => {
    const server = http.createServer((req, res) => {
      quiet.refresh();
      const ok = req.method === 'GET' && new URL(req.url ?? '/', 'http://x').pathname === '/';
      res.writeHead(ok ? 200 : 404, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(ok ? PAGE : undefined);
    });
    const quiet = setTimeout(() => {
      serving = undefined;
      server.close();
      server.closeAllConnections?.();
    }, QUIET_MS);
    quiet.unref();
    server.once('error', (err) => {
      serving = undefined;
      reject(err);
    });
    server.listen(0, '127.0.0.1', () => {
      const at = server.address();
      resolve(`http://127.0.0.1:${typeof at === 'object' && at ? at.port : 0}/`);
    });
    server.unref();
  }));
}

const BEFORE = `export function add(list, text) {
  list.push({ text, packed: false });
  return list;
}
`;
const AFTER = `export function add(list, text) {
  const item = { text: text.trim(), packed: false };
  return item.text ? [item, ...list] : list;
}
`;

const FLOW = `flowchart LR
  F[Field] -->|Enter| A[add]
  A -->|empty| F
  A -->|new item| L[Top of the list]
  L --> C[Left to pack]`;

const RUN = 'npm test -- list';

export const proof: Scenario = async ({ s, prompt, own }) => {
  const failed = /\bfail/i.test(prompt);
  const words: Record<OwnToolName, string> = { show_proof: 'Proof', record_proof: 'Record the Browser tab', propose_check: 'Propose a check', propose_brief: 'Propose a brief', recall_chats: 'Look through earlier chats', propose_skill: 'Propose a skill' };
  /** One of Devpilot's own tools, through the path a real agent's call takes. */
  const call = async (name: OwnToolName, input: Record<string, unknown>) => {
    const id = await s.tool({ name: ownToolId({ name }), kind: name === 'show_proof' ? 'proof' : 'browser', title: input.action === 'stop' ? 'Stop recording' : words[name], detail: {}, input });
    s.start(id);
    const r = (await own?.(name, input, id)) ?? { ok: false, text: 'Devpilot has no such tool here.' };
    s.complete(id, { text: r.text, ...(r.ok ? {} : { isError: true }) }, r.ok ? 'done' : 'error');
    return r;
  };

  await s.say('I will make a new item go to the top of the packing list, then show you that it does.');
  await s.think('The list appends. Put the new item first, leave empty text alone, then check it in the page.');
  await s.edit('src/list.js', BEFORE, AFTER, { description: 'New items first' });

  const opened = await s.browser('open', { url: await page() });
  const recording = opened.ok && (await call('record_proof', { action: 'start' })).ok;
  if (opened.ok) {
    for (const what of ['Head torch', 'Water bottle']) {
      await s.browser('type', { selector: '#what', text: what });
      await s.browser('click', { selector: '#go' });
      await s.sleep(500);
    }
    await s.browser('click', { selector: '#list li:nth-child(2) input' });
    await s.sleep(700);
  }
  const recorded = recording && (await call('record_proof', { action: 'stop' })).ok;

  await s.bash(RUN, {
    description: 'Run the list tests',
    readonly: true,
    exitCode: failed ? 1 : 0,
    lines: [
      '> packing-list@1.4.0 test',
      '> vitest run list',
      '',
      ' ✓ tests/list.test.js (6 tests) 11ms',
      ...(failed ? [' ✗ tests/list-empty.test.js (2 tests | 1 failed) 8ms', "   → expected [ { text: '' } ] to deeply equal []", '', ' Test Files  1 failed | 1 passed (2)', '      Tests  1 failed | 7 passed (8)'] : ['', ' Test Files  1 passed (1)', '      Tests  6 passed (6)']),
      '   Duration  412ms',
    ],
  });

  // A command it never ran: Devpilot does not take its word for it.
  if (/refuse|lie\b/i.test(prompt)) await call('show_proof', { claims: [{ say: 'Everything passes', evidence: [{ kind: 'command', command: 'npm run test:all' }] }] });

  const seen = opened.ok ? [{ kind: 'picture', caption: 'Two items added, one of them packed' }, ...(recorded ? [{ kind: 'recording', caption: 'Adding both and ticking one off' }] : [])] : [];
  const shown = await call('show_proof', {
    claims: [
      { say: 'A new item goes to the top of the packing list, and the field is ready for the next one.', evidence: seen },
      {
        say: failed ? 'The list tests pass, but for empty text.' : 'Empty text adds nothing, and the list tests pass.',
        evidence: [{ kind: 'command', command: RUN }, ...(failed ? [] : [{ kind: 'diagram', mermaid: FLOW, caption: 'What happens on Enter.' }])],
      },
      ...(failed ? [{ say: 'The list is kept after a reload.', evidence: [] }] : []),
    ],
  });

  if (/stale|chang/i.test(prompt)) {
    await s.edit('src/list.js', AFTER, AFTER.replace('text.trim()', 'text.trim().slice(0, 80)'), { description: 'Bound the text' });
    await s.edit('src/count.js', 'export const left = (l) => l.length;\n', 'export const left = (l) => l.filter((i) => !i.packed).length;\n', { description: 'Count what is not packed' });
  }
  await s.say(shown.ok ? (failed ? 'New items go to the top now. One test still fails: empty text is added as an item. I would fix that next.' : 'New items go to the top of the list now. The card above shows it in the page and in the tests.') : `The change is made, but I could not show it: ${shown.text}`);
  s.finish();
};
