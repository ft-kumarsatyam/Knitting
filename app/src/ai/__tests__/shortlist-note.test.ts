import { describe, expect, it } from 'vitest';

import { finishedNote } from 'src/ai/shortlist';

describe('the finished shortlist note', () => {
  it('uses the singular for one draft', () => {
    expect(finishedNote(1)).toBe('Finished: 1 draft waiting for your review.');
    expect(finishedNote(0)).toBe('Finished: 0 drafts waiting for your review.');
    expect(finishedNote(3)).toBe('Finished: 3 drafts waiting for your review.');
  });
});
