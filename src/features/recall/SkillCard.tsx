import { memo, useState } from 'react';
import type { ToolItem } from '@shared/protocol';
import type { SkillCard as Card } from '@shared/skill';
import { CodeBlock } from '@/components/CodeBlock';
import { Collapse } from '@/components/Collapse';
import { Icon } from '@/icons';
import { useMayCall } from '@/lib/remote';
import { focusComposer } from '@/state/hooks';
import { useStore } from '@/state/store';
import { decideSkill } from './look-back';
import { PastChats } from './PastChats';
import { SKILL_CLIP, skillWords } from './words';
import '@/features/checks/checks.css';
import '@/features/brief/brief.css';
import './recall.css';

/**
 * A skill the agent proposes (`propose_skill`), where it proposed it: all that later chats would follow,
 * and the files it goes into. Nothing is written until the person adds it; answered, it is one line.
 */
export const SkillCard = memo(function SkillCard({ item, sessionId }: { item: ToolItem; sessionId: string }) {
  const card = item.skill!;
  const { skill } = card;
  const decides = useMayCall('skill.decide');
  // The answer stands from the press: a refusal brings the card back.
  const [given, setGiven] = useState<Card['state']>();
  const [open, setOpen] = useState(false);
  const state = card.state === 'waiting' ? given : card.state;

  const answer = async (accept: boolean) => {
    setGiven(accept ? 'added' : 'declined');
    const why = await decideSkill(sessionId, item.id, accept);
    if (why) {
      setGiven(undefined);
      useStore.getState().toast(why, 'error');
    } else focusComposer();
  };

  return (
    <div className="rcl-skill">
      <Collapse open={!!state}>
        <div className="tool" data-status={state === 'added' ? 'done' : 'cancelled'}>
          <button type="button" className="row-btn tool-row" aria-expanded={open} onClick={() => setOpen(!open)}>
            <span className="tool-icon">
              <Icon name="skill" size={14} />
            </span>
            <span className="tool-title">{skillWords(state ?? card.state)}</span>
            <span className="tool-sub truncate">{skill.name}</span>
            <Icon name="caret-right" size={10} className="row-caret" />
          </button>
          <Collapse open={open}>
            <div className="tool-details">
              <SkillFacts card={card} />
            </div>
          </Collapse>
        </div>
      </Collapse>
      <Collapse open={!state}>
        <section className="chk-card" data-spot aria-label={`Proposed skill: ${skill.name}`}>
          <h3 className="chk-card-title">
            <Icon name="skill" size={16} className="chk-card-mark" />
            <span>{skill.name}</span>
          </h3>
          <SkillFacts card={card} />
          {decides ? (
            <div className="chk-card-foot">
              <button type="button" className="btn btn-ghost chk-card-no" onClick={() => void answer(false)}>
                Not now
              </button>
              {/* A plain key, not the view's ivory one: nothing waits for this answer. */}
              <button type="button" className="btn" onClick={() => void answer(true)}>
                Add skill
              </button>
            </div>
          ) : (
            <p className="chk-card-note">Add it at the desktop.</p>
          )}
        </section>
      </Collapse>
    </div>
  );
});

function SkillFacts({ card }: { card: Card }) {
  const { skill, files, from } = card;
  return (
    <div className="chk-facts">
      <p className="brf-goal">{skill.description}</p>
      <CodeBlock code={skill.body} lang="markdown" title="Instructions" wrap maxHeight={SKILL_CLIP} />
      <dl className="brf-facts">
        {skill.why && (
          <div className="brf-fact">
            <dt>Why</dt>
            <dd>{skill.why}</dd>
          </div>
        )}
        {!!from?.length && (
          <div className="brf-fact">
            <dt>From</dt>
            <dd>
              <PastChats chats={from} />
            </dd>
          </div>
        )}
        <div className="brf-fact">
          <dt>{files.length === 1 ? 'File' : 'Files'}</dt>
          <dd>
            <ul>
              {files.map((f) => (
                <li key={f} className="rcl-path">
                  {f}
                </li>
              ))}
            </ul>
          </dd>
        </div>
      </dl>
    </div>
  );
}
