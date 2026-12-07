import { describe, expect, it } from 'vitest';

import { buildProjectSeed, buildSkillSeed, PROFILE_SEED } from 'src/seed/candidate-seed';

describe('candidate seed', () => {
  const skills = buildSkillSeed('profile-id');

  it('never claims a proficiency the owner has not confirmed', () => {
    expect(new Set(skills.map((skill) => skill.level))).toEqual(
      new Set(['NEEDS_CONFIRMATION', 'LEARNING']),
    );
    expect(skills.some((skill) => 'yearsUsed' in skill)).toBe(false);
  });

  it('approves no fact for outreach', () => {
    expect(skills.some((skill) => skill.approvedForOutreach)).toBe(false);
    expect(PROFILE_SEED.approvedForOutreach).toBe(false);
    expect(buildProjectSeed('profile-id').approvedForOutreach).toBe(false);
  });

  it('has unique skill names', () => {
    expect(new Set(skills.map((skill) => skill.name)).size).toBe(skills.length);
  });
});
