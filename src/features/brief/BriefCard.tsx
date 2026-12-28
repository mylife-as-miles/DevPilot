import { memo, useState, type ReactNode } from 'react';
import { readingWords, type BriefCard as Card } from '@shared/brief';
import type { ToolItem } from '@shared/protocol';
import { Collapse } from '@/components/Collapse';
import { Command } from '@/features/checks/Command';
import { Icon } from '@/icons';
import { useMayCall } from '@/lib/remote';
import { openSession } from '@/state/actions';
import { focusComposer } from '@/state/hooks';
import { useStore } from '@/state/store';
import { PathLabel, titleIfCut } from '@/ui';
import { decideBrief } from './make-brief';
import { answeredWords, moreWords } from './words';
import '@/features/checks/checks.css';
import './brief.css';

/**
 * A task the agent wrote down (`propose_brief`), where it wrote it. Nothing runs until the person
 * starts it; answered, it is one line that opens to what it was.
 */
export const BriefCard = memo(function BriefCard({ item, sessionId }: { item: ToolItem; sessionId: string }) {
  const card = item.brief!;
  const { brief } = card;
  const decides = useMayCall('brief.decide');
  // A chat with a folder of its own has no project to open a second chat in.
  const alone = useStore((s) => !!s.sessions[sessionId]?.chat);
  const there = useStore((s) => !!card.chat && card.chat !== sessionId && !!s.sessions[card.chat]);
  // The answer stands from the press: a refusal brings the card back.
  const [given, setGiven] = useState<Pick<Card, 'state' | 'chat'>>();
  const [open, setOpen] = useState(false);
  const now = card.state === 'waiting' ? given : card;

  const answer = async (start: 'here' | 'new' | null) => {
    setGiven({ state: start ? 'started' : 'declined', ...(start === 'here' ? { chat: sessionId } : start ? { chat: 'new' } : {}) });
    const why = await decideBrief(sessionId, item.id, start);
    if (why) {
      setGiven(undefined);
      useStore.getState().toast(why, 'error');
    } else if (start !== 'new') focusComposer();
  };

  return (
    <div className="brf">
      <Collapse open={!!now}>
        <div className="tool" data-status={now?.state === 'started' ? 'done' : 'cancelled'}>
          <div className="brf-row">
            <button type="button" className="row-btn tool-row" aria-expanded={open} onClick={() => setOpen(!open)}>
              <span className="tool-icon">
                <Icon name="file-text" size={14} />
              </span>
              <span className="tool-title">{answeredWords(now ?? card, sessionId)}</span>
              <span className="tool-sub truncate">{brief.title}</span>
              <Icon name="caret-right" size={10} className="row-caret" />
            </button>
            {there && (
              <button type="button" className="chk-open brf-go" onClick={() => openSession(card.chat!)}>
                Open the chat
              </button>
            )}
          </div>
          <Collapse open={open}>
            <div className="tool-details">
              <BriefFacts card={card} />
              {card.file && (
                <dl className="brf-facts brf-kept">
                  <Fact label="Kept in">
                    <PathLabel path={card.file} />
                  </Fact>
                </dl>
              )}
            </div>
          </Collapse>
        </div>
      </Collapse>
      <Collapse open={!now}>
        <section className="chk-card" data-spot aria-label={`Brief: ${brief.title}`}>
          <h3 className="chk-card-title">
            <Icon name="file-text" size={16} className="chk-card-mark" />
            <span>{brief.title}</span>
          </h3>
          <BriefFacts card={card} fresh />
          {decides ? (
            <div className="chk-card-foot">
              <button type="button" className="btn btn-ghost chk-card-no" onClick={() => void answer(null)}>
                Not now
              </button>
              {/* Plain keys, not the view's ivory one: nothing waits for this answer. */}
              <button type="button" className={alone ? 'btn' : 'btn btn-ghost'} onClick={() => void answer('here')}>
                Start here
              </button>
              {!alone && (
                <button type="button" className="btn" onClick={() => void answer('new')}>
                  Start in a new chat
                </button>
              )}
            </div>
          ) : (
            <p className="chk-card-note brf-allow">Start it at the desktop.</p>
          )}
        </section>
      </Collapse>
    </div>
  );
});

/** The brief as its chat will read it: the plan in sight, its notes a click away. */
function BriefFacts({ card, fresh }: { card: Card; fresh?: boolean }) {
  const { brief, known = [] } = card;
  const [open, setOpen] = useState(false);
  const more = moreWords(brief, known);
  return (
    <div className="chk-facts">
      <p className="brf-goal">{brief.goal}</p>
      <dl className="brf-facts">
        {brief.read.length > 0 && (
          <Fact label="Read" aside={readingWords(brief.read)}>
            <ul>
              {brief.read.map((f) => (
                <li key={f.path} className="brf-file">
                  <PathLabel path={f.path} />
                  {f.why && <span className="brf-why" onPointerEnter={titleIfCut}>{f.why}</span>}
                </li>
              ))}
            </ul>
          </Fact>
        )}
        <Fact label="Steps">
          <ol>
            {brief.steps.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
        </Fact>
        <Fact label="Result">{brief.result}</Fact>
      </dl>
      {brief.check && <Command run={brief.check} />}
      {brief.check && fresh && <p className="chk-card-note">Starting it lets this command run on this computer after each turn, until it passes or its rounds run out.</p>}
      {more && (
        <div>
          <button type="button" className="chk-today" aria-expanded={open} onClick={() => setOpen(!open)}>
            {more}
            <Icon name="caret-right" size={10} className="row-caret" />
          </button>
          <Collapse open={open}>
            <dl className="brf-facts brf-notes">
              <Notes label="Know" list={brief.know} />
              <Notes label="Skip" list={brief.skip} />
              <Notes label="Memory" list={known.map((k) => (k.kind === 'failure' ? `Failed before: ${k.text}` : k.text))} />
            </dl>
          </Collapse>
        </div>
      )}
    </div>
  );
}

function Notes({ label, list }: { label: string; list: string[] }) {
  if (!list.length) return null;
  return (
    <Fact label={label}>
      <ul>
        {list.map((s, i) => (
          <li key={i}>{s}</li>
        ))}
      </ul>
    </Fact>
  );
}

function Fact({ label, aside, children }: { label: string; aside?: string; children: ReactNode }) {
  return (
    <div className="brf-fact">
      <dt>{label}</dt>
      <dd>
        {children}
        {aside && <span className="brf-aside num">{aside}</span>}
      </dd>
    </div>
  );
}
