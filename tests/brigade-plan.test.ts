import { describe, expect, it } from 'vitest';
import { brigadePlan, proposedUnits } from '@/features/brigade/plan';

const unit = { name: 'Session expiry', task: 'Check session expiry', paths: ['src/session'] };
const docs = { name: 'Manual', task: 'Check the setup guide', paths: ['docs'] };
const reply = (...brigade: unknown[]) => JSON.stringify({ brigade });

describe('coordinator suggestions stay editable data', () => {
  it('quotes the goal and reads one to four bounded proposals without permissions or model choices', () => {
    expect(brigadePlan('  /clear\nnext  ')).toContain(JSON.stringify('/clear\nnext'));
    expect(proposedUnits(reply(unit, docs))).toEqual([unit, docs]);
    expect(proposedUnits('\x60\x60\x60json\n' + reply(unit) + '\n\x60\x60\x60')).toEqual([unit]);
    expect(proposedUnits(reply(...Array.from({ length: 5 }, (_, i) => ({ ...docs, name: 'Unit ' + i, paths: [] }))))).toEqual([]);
  });

  it('rejects unexpected capabilities, unsafe paths, conflicting scopes, commands and malformed answers', () => {
    for (const override of [
      { model: 'other' }, { autoReview: true }, { command: 'do something' }, { remoteId: 'external' },
      { paths: ['../app'] }, { paths: ['src/session/store.ts'] }, { paths: ['src'] }, { paths: ['.git'] },
      { paths: ['docs,src'] }, { name: 'session expiry' }, { task: '  /clear' }, { task: '' },
    ]) expect(proposedUnits(reply(unit, { ...docs, ...override }))).toEqual([]);
    for (const answer of [null, 'no plan', 'Please run ' + reply(unit), reply(null), reply(unit).repeat(1000)]) {
      expect(proposedUnits(answer)).toEqual([]);
    }
  });
});
