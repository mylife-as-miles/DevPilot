import { reducedMotion, seg } from '@devpilot/cines';
import { ICONS } from './icons';

/** An interactive example using one decision, two sessions, and their shared file. */
export function projectMemory() {
  const el = document.createElement('section');
  el.className = 'tw-scene mem-scene';
  el.setAttribute('aria-label', 'Project memory demo');
  const icon = (name: string) => `<span class="i" aria-hidden="true">${ICONS[name]}</span>`;
  el.innerHTML = `
    <div class="mem-panel">
      <header class="mem-header"><b>${icon('stack')}Project memory</b><small>On this device</small></header>
      <div class="mem-map">
        <span class="mem-wire mem-in" aria-hidden="true"></span>
        <span class="mem-wire mem-out" aria-hidden="true"></span>
        <div class="mem-node mem-claude">${icon('claude')}<b>Claude Code</b><small>Saved</small></div>
        <div class="mem-node mem-file">${icon('file')}<b>checkout.ts</b><small>Linked file</small></div>
        <div class="mem-node mem-codex">${icon('codex')}<b>Codex</b><small class="mem-chat">New chat</small></div>
      </div>
      <div class="mem-note" role="status" aria-atomic="true">
        <small class="mem-origin">Saved by Claude Code</small>
        <p>Keep <code>total</code> and <code>currency</code> for older clients.</p>
      </div>
      <button type="button" class="mem-recall">${icon('codex')}<span>Recall in Codex</span></button>
    </div>`;
  const chat = el.querySelector<HTMLElement>('.mem-chat')!;
  const origin = el.querySelector<HTMLElement>('.mem-origin')!;
  const button = el.querySelector<HTMLButtonElement>('.mem-recall')!;
  const label = button.querySelector('span:last-child')!;
  const glyph = button.querySelector('.i')!;
  button.addEventListener('click', () => {
    const recalled = el.toggleAttribute('data-recalled');
    chat.textContent = recalled ? 'Recalled' : 'New chat';
    origin.textContent = recalled ? 'Recalled in Codex · from Claude Code' : 'Saved by Claude Code';
    label.textContent = recalled ? 'Replay' : 'Recall in Codex';
    glyph.innerHTML = recalled ? ICONS.loop : ICONS.codex;
  });
  return {
    el,
    palette: () => 'moss',
    render(u: number) {
      el.style.setProperty('--mem-in', String(reducedMotion() ? 1 : seg(u, 0, 0.35, 'outCubic')));
    },
  };
}
