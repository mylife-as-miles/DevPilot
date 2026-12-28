import { memo, useState } from 'react';
import type { ToolItem } from '@shared/protocol';
import type { PastChat } from '@shared/recall';
import { CodeBlock } from '@/components/CodeBlock';
import { Collapse } from '@/components/Collapse';
import { Icon } from '@/icons';
import { PastChats } from './PastChats';

/** An agent looked through earlier chats (`recall_chats`): which ones, and what it was given of them. */
export const RecallStep = memo(function RecallStep({ item, past }: { item: ToolItem; past: PastChat[] }) {
  const [open, setOpen] = useState(false);
  const text = item.result?.text;
  // The title of a chat that was read names it already.
  const one = past.length === 1 && item.title.includes(past[0].title);
  return (
    <div className="tool" data-status={item.status}>
      <button type="button" className="row-btn tool-row" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="tool-icon">
          <Icon name="history" size={14} />
        </span>
        <span className="tool-title">{item.title}</span>
        {!one && <span className="tool-sub truncate">{past.length === 1 ? past[0].title : `in ${past.length} chats`}</span>}
        <Icon name="caret-right" size={10} className="row-caret" />
      </button>
      <Collapse open={open}>
        <div className="tool-details detail-stack">
          <PastChats chats={past} />
          {text && <CodeBlock code={text} title="What the agent was given" wrap maxHeight={280} />}
        </div>
      </Collapse>
    </div>
  );
});
