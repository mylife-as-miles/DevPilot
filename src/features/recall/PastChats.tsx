import type { PastChat } from '@shared/recall';
import { openSession } from '@/state/actions';
import { useStore } from '@/state/store';
import '@/features/checks/checks.css';
import './recall.css';

/** Earlier chats by their titles; one that is still there opens. */
export function PastChats({ chats }: { chats: readonly PastChat[] }) {
  const there = useStore((s) => chats.map((c) => (s.sessions[c.id] ? '1' : '0')).join(''));
  return (
    <ul className="rcl-chats">
      {chats.map((c, i) => (
        <li key={c.id}>
          {there[i] === '1' ? (
            <button type="button" className="chk-open rcl-chat" onClick={() => openSession(c.id)}>
              {c.title}
            </button>
          ) : (
            <span className="rcl-gone">{c.title}</span>
          )}
        </li>
      ))}
    </ul>
  );
}
