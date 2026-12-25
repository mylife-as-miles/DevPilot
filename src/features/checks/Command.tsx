import { Fragment } from 'react';

/** A command in full, as it would run: it wraps between its words, so a flag is never read in two halves. */
export function Command({ run }: { run: string }) {
  return (
    <pre className="chk-run vscroll">
      <span className="chk-run-ps">$ </span>
      {run.split(/(\s+)/).map((part, i) => (i % 2 ? <Fragment key={i}>{part}</Fragment> : <span key={i} className="chk-glob">{part}</span>))}
    </pre>
  );
}
