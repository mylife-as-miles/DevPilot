/**
 * The words of the page that come in lists. Everything here is what Devpilot does today, from the
 * README and the release notes in CLAUDE.md; nothing is a quote, a customer or a number we did not measure.
 */

export interface Feature {
  title: string;
  text: string;
  scene: string;
  seed: number;
  mock: string;
}

export const FEATURES: Feature[] = [
  { title: 'A navigator for long chats', text: 'Every message you sent, gathered into runs along the edge. Rest on it, or press Ctrl+G, to jump.', scene: 'dusk', seed: 3, mock: 'nav' },
  { title: '/until it passes', text: 'Name a check: tests, a build, a linter. The agent keeps going until it passes, within rounds and a budget.', scene: 'noon', seed: 8, mock: 'until' },
  { title: 'Race two agents', text: '/race gives one task to both, each in its own copy of the repository. Keep the better one with a click.', scene: 'amber', seed: 15, mock: 'race' },
  { title: 'Lanes', text: 'A second chat in the same folder gets its own worktree and branch, and you see whether it lands cleanly.', scene: 'mist', seed: 6, mock: 'lanes' },
  { title: 'The triage deck', text: 'Every permission and question waiting across all your chats, as one stack of cards you answer by key.', scene: 'indigo', seed: 11, mock: 'deck' },
  { title: 'Before and after', text: 'A local page is captured before and after a turn that edits files, with the changes marked.', scene: 'dawn', seed: 19, mock: 'ba' },
  { title: 'Review comments', text: 'Comment on lines of a diff, then send them all to the agent as one review.', scene: 'dusk', seed: 27, mock: 'review' },
  { title: 'Spare quota', text: '/spare holds a message until an account has weekly quota that would otherwise expire unused.', scene: 'noon', seed: 30, mock: 'spare' },
];

export interface LogEntry {
  v: string;
  title: string;
  text: string;
  icon: string;
}

export const CHANGELOG: LogEntry[] = [
  { v: '0.2.72', title: 'Built ahead', icon: 'bolt', text: 'Rest the pointer on a chat and its view is built before you click. A warm switch went from 302 to 207 ms.' },
  { v: '0.2.70', title: 'Your iPad, over Tailscale', icon: 'globe', text: 'The web client loads over a tailnet, and every way it can fail ends in a state you can act on.' },
  { v: '0.2.67', title: 'While you were away', icon: 'history', text: 'Come back after a long night to one card: what finished, what changed, what waits on you.' },
  { v: '0.2.67', title: 'Stop all chats', icon: 'stop', text: 'One command stops every running turn and its background work, and each chat can resume later.' },
  { v: '0.2.62', title: 'Reports wake the chat', icon: 'bell', text: 'A sub-agent’s report or a finished build wakes a chat at rest, so long runs never wait for you.' },
  { v: '0.2.61', title: 'A window that sheds in order', icon: 'panel', text: 'Narrow the window and the side panel, then the sidebar, step aside before the conversation gives way.' },
  { v: '0.2.56', title: 'After this turn', icon: 'loop', text: 'Pick another account or agent while work runs, and the move happens the moment the chat rests.' },
  { v: '0.2.55', title: 'Codex sub-agents in view', icon: 'stack', text: 'A Codex sub-agent’s own steps stand under its spawn, and the Agents tab says what it does now.' },
  { v: '0.2.53', title: 'Use a reset', icon: 'flag', text: 'A limit card that uses a reset carries the refused turn on, on the same account.' },
  { v: '0.2.49', title: 'Stop one agent', icon: 'x', text: 'Stop exactly one sub-agent from the Agents tab while the rest of the turn runs on.' },
  { v: '0.2.48', title: 'Sending is instant', icon: 'arrowUp', text: 'Your message stands in place from the press, with the agent already starting under it.' },
  { v: '0.2.47', title: 'Durable writes', icon: 'file', text: 'After a power cut zeroed a profile, every file Devpilot replaces is synced, kept in copies and recovered.' },
  { v: '0.2.45', title: 'Queued or steered', icon: 'chat', text: 'A message sent mid-turn is queued or steered into the turn, nothing in between.' },
  { v: '0.2.41', title: 'Tracked work', icon: 'terminal', text: 'Builds and test runs an agent starts outside its own tools show as work, with their last log line.' },
  { v: '0.2.38', title: 'One copy of a chat', icon: 'copy', text: 'Moving a chat to another account moves its transcript instead of copying it six times.' },
  { v: '0.2.30', title: 'Long chats, held light', icon: 'compass', text: 'A 1.3 GB conversation is held in about 160 MB. Old steps stay on disk until you open them.' },
];

export interface QA {
  q: string;
  a: string;
}

export const FAQ: QA[] = [
  {
    q: 'What is Devpilot?',
    a: 'A desktop app for working with coding agents. It runs the Claude Code and Codex CLIs you already have installed and signed in, and OpenCode where you have it, and gives them one place to work: a conversation you can follow, answers that can hold charts, a side panel with your changes, files, a browser and a terminal, and a phone app.',
  },
  {
    q: 'Is it another AI agent?',
    a: 'No. Devpilot has no model or account of its own. Your agents do the work; Devpilot shows it, keeps the chats, and moves between agents and accounts when you ask.',
  },
  {
    q: 'Do I pay for AI through Devpilot?',
    a: 'No. Your agents run on the plans you already have with Anthropic or OpenAI, or on OpenCode’s free models and the providers you signed it in to. Devpilot adds no markup and sells no credits.',
  },
  {
    q: 'What does it cost?',
    a: 'Nothing. Devpilot is free and open source under the MIT license, and there is no account to create.',
  },
  {
    q: 'Which systems does it run on?',
    a: 'Windows 10 and 11, and Linux as an AppImage. A macOS build exists and is experimental: it is written and checked without a Mac, so the first files will come with a later release.',
  },
  {
    q: 'Is it stable?',
    a: 'Not yet. This is a preview. The Windows installer is unsigned, so SmartScreen warns on first run (choose More info, then Run anyway), and it has not been tested on Windows yet. Checksums are on the release page.',
  },
  {
    q: 'Does my code go anywhere?',
    a: 'Devpilot has no server. Your agents talk to their providers as they do in a terminal. The phone talks to your computer directly over your home network or Tailscale, and Devpilot never opens a file that holds a sign-in.',
  },
  {
    q: 'Can I use several accounts?',
    a: 'Yes. Add as many Claude Code or Codex accounts as you use. The sidebar shows how much of each plan window is used, and when a turn hits a limit, Devpilot continues the same conversation on the next account.',
  },
  {
    q: 'Is there a phone app?',
    a: 'An Android app pairs by QR code. It shows your chats, their live progress and everything that waits on you, and it notifies you when a turn finishes or needs you. It is built from the repository for now (npm run apk in mobile/).',
  },
  {
    q: 'What do I need?',
    a: 'Claude Code or the Codex CLI, installed and signed in; OpenCode is optional. For the phone app, Android 7 or newer.',
  },
];

export interface Tile {
  label: string;
  /** 8 rows of 8 pixels: '#' on, '.' off. */
  px: string[];
  colors: [string, string];
}

export const TILES: Tile[] = [
  { label: 'Phone remote', colors: ['#7aa7ff', '#b28dff'], px: ['..####..', '.#....#.', '.#.##.#.', '.#....#.', '.#....#.', '.#....#.', '.#..#.#.', '..####..'] },
  { label: 'Several accounts', colors: ['#ff9b6b', '#ff6f91'], px: ['.##..##.', '#..##..#', '#..##..#', '.##..##.', '........', '###..###', '#.#..#.#', '###..###'] },
  { label: 'Limits in view', colors: ['#6fcf8e', '#3fb5c9'], px: ['........', '#######.', '........', '#####...', '........', '########', '........', '###.....'] },
  { label: 'Widgets in answers', colors: ['#ffc26b', '#ff8f6b'], px: ['........', '......#.', '......#.', '...#..#.', '...#..#.', '#..#..#.', '#..#..#.', '########'] },
  { label: 'Race two agents', colors: ['#b28dff', '#ff6fb5'], px: ['#.......', '##......', '#.###...', '#....##.', '#.......', '##......', '#.####..', '#......#'] },
  { label: 'Lanes', colors: ['#3fb5c9', '#7aa7ff'], px: ['.#......', '.#......', '.#...#..', '.#..#...', '.###....', '.#......', '.#......', '.#......'] },
  { label: '/until it passes', colors: ['#6fcf8e', '#c3e86b'], px: ['..####..', '.#....#.', '#......#', '#.....##', '#....#.#', '.#..#..#', '..##....', '........'] },
  { label: 'Review comments', colors: ['#ff8f6b', '#ffc26b'], px: ['########', '#......#', '#.####.#', '#......#', '#.##...#', '#......#', '########', '.##.....'] },
  { label: 'Project memory', colors: ['#7aa7ff', '#6fcf8e'], px: ['.######.', '#......#', '.######.', '#......#', '.######.', '#......#', '.######.', '........'] },
  { label: 'Customize the look', colors: ['#ff6f91', '#b28dff'], px: ['..####..', '.#....#.', '#.#..#.#', '#......#', '#.##...#', '#....###', '.#..##..', '..##....'] },
];
