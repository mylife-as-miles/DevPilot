import { memo } from 'react';
import type { CheckHit } from '@shared/project-checks';
import { joinPath } from '@/features/rail/util';
import { openFileLink } from '@/lib/file-links';
import { useMayCall } from '@/lib/remote';
import { PathLabel } from '@/ui';
import { projectRoot } from './checks-store';
import { morePlaces } from './words';
import './checks.css';

/** Lines of the project that break a check: each file opens as any file link in the conversation does, its line as it stands. */
export const Places = memo(function Places({ hits, cwd, more = 0 }: { hits: CheckHit[]; cwd: string; more?: number }) {
  // A paired browser opens no files of the computer (as its other links): the place alone.
  const opens = useMayCall('fs.resolve');
  return (
    <ul className="chk-places">
      {hits.map((h, i) => {
        const at = (
          <>
            <PathLabel path={h.path} />
            <span className="chk-place-no num">:{h.line}</span>
          </>
        );
        return (
          <li key={i} className="chk-place">
            {opens ? (
              <button type="button" className="chk-place-file" aria-label={`Open ${h.path}, line ${h.line}`} onClick={(e) => void projectRoot(cwd).then((root) => openFileLink(e, joinPath(root, h.path), cwd))}>
                {at}
              </button>
            ) : (
              <span className="chk-place-file">{at}</span>
            )}
            <code className="chk-place-line" title={h.text}>
              {h.text}
            </code>
          </li>
        );
      })}
      {more > 0 && <li className="chk-more">{morePlaces(more)}</li>}
    </ul>
  );
});
