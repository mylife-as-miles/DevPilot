import { memo, useRef, useState, type CSSProperties } from 'react';
import type { ToolItem } from '@shared/protocol';
import { commandTitle, proven, type CommandEvidence, type DiagramEvidence, type PictureEvidence, type Proof, type ProofClaim, type ProofEvidence, type RecordingEvidence } from '@shared/proof';
import { Collapse } from '@/components/Collapse';
import { CopyButton } from '@/components/CopyButton';
import { ImageView } from '@/components/ImageView';
import { LazyTip } from '@/components/LazyTip';
import { MermaidBlock } from '@/features/genui/blocks';
import { Icon } from '@/icons';
import { formatDuration } from '@/lib/format';
import { useMayCall } from '@/lib/remote';
import { useStore } from '@/state/store';
import '@/features/timeline/until.css';
import { usePicture } from './pictures';
import { shape } from './play';
import { Player } from './Player';
import { changedAfter, staleWords } from './stale';
import './proof.css';

type Shot = PictureEvidence | RecordingEvidence;
const isShot = (e: ProofEvidence): e is Shot => e.kind === 'picture' || e.kind === 'recording';

/**
 * What the agent shows for its work, where it showed it (`shared/proof.ts`): each claim, then what
 * Devpilot recorded for it. A claim with nothing recorded says so, and so does a card whose files
 * changed afterwards.
 */
export const ProofCard = memo(function ProofCard({ item, sessionId }: { item: ToolItem; sessionId: string }) {
  const proof = item.proof!;
  return (
    <section className="proof" aria-label="Proof">
      <header className="proof-head">
        <Icon name="proof" size={15} />
        <h3 className="proof-title">Proof</h3>
        <Stale sessionId={sessionId} at={proof.at} />
      </header>
      {proof.claims.map((c, i) => (
        <Claim key={i} claim={c} sessionId={sessionId} />
      ))}
    </section>
  );
});

const NONE: readonly string[] = [];

function Stale({ sessionId, at }: { sessionId: string; at: number }) {
  const files = useStore((s) => (s.data[sessionId] ? changedAfter(s.data[sessionId], at) : NONE));
  const words = staleWords(files);
  if (!words) return null;
  const names = files.filter(Boolean).map((f) => f.split(/[\\/]/).pop());
  const line = <span className="proof-warn num">{words}</span>;
  return names.length ? <LazyTip label={names.slice(0, 6).join(', ') + (names.length > 6 ? ` and ${names.length - 6} more` : '')}>{line}</LazyTip> : line;
}

function Claim({ claim, sessionId }: { claim: ProofClaim; sessionId: string }) {
  const shots = claim.evidence.filter(isShot);
  const commands = claim.evidence.filter((e) => e.kind === 'command');
  const diagrams = claim.evidence.filter((e) => e.kind === 'diagram');
  return (
    <div className="proof-claim">
      <div className="proof-say">
        <p>{claim.say}</p>
        {!proven(claim) && <span className="proof-warn">No proof</span>}
      </div>
      {shots.length > 0 && (
        <div className="proof-shots" data-n={Math.min(shots.length, 3)}>
          {shots.map((e, i) => (
            <ShotFigure key={i} evidence={e} sessionId={sessionId} say={claim.say} />
          ))}
        </div>
      )}
      {commands.length > 0 && (
        <div className="proof-commands">
          {commands.map((e, i) => (
            <CommandRow key={i} evidence={e} />
          ))}
        </div>
      )}
      {diagrams.map((e, i) => (
        <Drawing key={i} evidence={e} />
      ))}
    </div>
  );
}

function ShotFigure({ evidence: e, sessionId, say }: { evidence: Shot; sessionId: string; say: string }) {
  const ref = useRef<HTMLElement>(null);
  const here = useMayCall('proof.image');
  const label = e.caption || say;
  const ar = shape(e.width, e.height);
  return (
    <figure className="proof-figure" ref={ref} data-tall={ar < 0.8 || undefined} style={{ '--ar': ar } as CSSProperties}>
      {here ? <ShotView of={ref} evidence={e} sessionId={sessionId} label={label} /> : <div className="proof-shot proof-gone">Shown on the desktop</div>}
      {(e.caption || (e.kind === 'picture' && e.fresh)) && (
        <figcaption className="proof-caption">
          {e.caption}
          {e.kind === 'picture' && e.fresh && <span>{e.caption ? ' ' : ''}Taken from a fresh load of the page.</span>}
        </figcaption>
      )}
    </figure>
  );
}

function ShotView({ of, evidence: e, sessionId, label }: { of: React.RefObject<HTMLElement | null>; evidence: Shot; sessionId: string; label: string }) {
  const data = usePicture(of, sessionId, e.id);
  if (e.kind === 'recording') return <Player sessionId={sessionId} evidence={e} poster={data} label={label} />;
  if (data === null) return <div className="proof-shot proof-gone">Picture no longer kept</div>;
  // Its place is held at its size from the first frame.
  if (!data) return <div className="proof-shot" />;
  return (
    <ImageView src={data} alt={label} className="proof-shot">
      <img src={data} alt="" draggable={false} decoding="async" />
    </ImageView>
  );
}

/** A command the chat ran, as one step-sized row: its result as it came back, the output behind it. */
function CommandRow({ evidence: e }: { evidence: CommandEvidence }) {
  const [open, setOpen] = useState(false);
  const failed = !!(e.failed || e.failing || e.exitCode);
  const more = !!e.output;
  return (
    <div className="tool ck proof-command" data-status={failed ? 'error' : 'done'} data-open={open || undefined}>
      <button type="button" className="row-btn tool-row" aria-expanded={more ? open : undefined} data-static={!more || undefined} tabIndex={more ? undefined : -1} onClick={() => more && setOpen(!open)}>
        <span className="tool-icon">
          <Icon name={failed ? 'x-circle' : e.exitCode === null ? 'terminal' : 'check-circle'} size={14} />
        </span>
        <span className="tool-title">{commandTitle(e.command)}</span>
        {e.caption && <span className="tool-sub truncate">{e.caption}</span>}
        <span className="tool-meta">
          {!!e.failing && <span className="num tool-fail">{e.failing} failing</span>}
          {!!e.passing && <span className="num t-add">{e.passing} passed</span>}
          {!e.failing && (e.exitCode ? <span className="num tool-fail">exit {e.exitCode}</span> : failed ? <span className="tool-fail">Failed</span> : e.exitCode === null ? <span>No exit code</span> : !e.passing && <span className="num t-add">exit 0</span>)}
          {e.ms !== undefined && e.ms >= 100 && <span className="num">{formatDuration(e.ms)}</span>}
        </span>
        {more && <Icon name="caret-right" size={10} className="row-caret" />}
      </button>
      {more && (
        <Collapse open={open}>
          <div className="tool-details">
            <div className="term" data-failed={failed || undefined}>
              <div className="term-cmd">
                <span className="term-ps" aria-hidden>
                  $
                </span>
                <code className="term-line">{e.command}</code>
                <span className="term-side">
                  {!!e.exitCode && <span className="tool-exit">exit {e.exitCode}</span>}
                  <CopyButton text={e.output!} label="Copy output" size={13} className="cb-btn term-copy" />
                </span>
              </div>
              <div className="term-out ck-out vscroll">
                <pre>{e.output}</pre>
              </div>
            </div>
          </div>
        </Collapse>
      )}
    </div>
  );
}

function Drawing({ evidence: e }: { evidence: DiagramEvidence }) {
  return (
    <figure className="proof-drawing">
      <MermaidBlock code={e.mermaid} streaming={false} />
      <figcaption className="proof-caption">
        {e.caption}
        <span>{e.caption ? ' ' : ''}Drawn by the agent.</span>
      </figcaption>
    </figure>
  );
}

/** A rough height for a card not built yet: its lines, a row of pictures, a row per command. */
export function proofHeight(proof: Proof): number {
  let h = 46;
  for (const c of proof.claims) {
    const shots = c.evidence.filter(isShot);
    h += 24 + 20 * Math.max(1, Math.ceil(c.say.length / 88));
    if (shots.length) h += (shots.some((s) => s.width < s.height * 0.8) ? 310 : shots.length === 1 ? 250 : 210 * Math.ceil(shots.length / 2)) + (shots.some((s) => s.kind === 'recording') ? 32 : 0) + (shots.some((s) => s.caption) ? 24 : 0);
    for (const e of c.evidence) h += e.kind === 'command' ? 27 : e.kind === 'diagram' ? 280 : 0;
  }
  return h;
}
