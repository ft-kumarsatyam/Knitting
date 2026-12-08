// A prompt or schema may only change together with its version, so every record says which
// wording produced it. After a deliberate change: bump the version and record the new value.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import {
  DRAFT_PROMPT_VERSION,
  DRAFT_SCHEMA,
  DRAFT_SYSTEM,
  FACT_CHECK_PROMPT_VERSION,
  FACT_CHECK_SCHEMA,
  FACT_CHECK_SYSTEM,
  TRIAGE_PROMPT_VERSION,
  TRIAGE_SCHEMA,
  TRIAGE_SYSTEM,
  REPLY_PROMPT_VERSION,
  REPLY_SCHEMA,
  REPLY_SYSTEM,
  FOLLOW_UP_PROMPT_VERSION,
  FOLLOW_UP_SYSTEM,
  INTERVIEW_PROMPT_VERSION,
  INTERVIEW_SCHEMA,
  INTERVIEW_SYSTEM,
  RESEARCH_PROMPT_VERSION,
  RESEARCH_SCHEMA,
  RESEARCH_SYSTEM,
} from 'src/ai/prompts';

const fingerprint = (system: string, schema: object) =>
  createHash('sha256').update(system + JSON.stringify(schema)).digest('hex').slice(0, 16);

describe('prompt versions', () => {
  it('match the wording they were recorded with', () => {
    expect({
      [RESEARCH_PROMPT_VERSION]: fingerprint(RESEARCH_SYSTEM, RESEARCH_SCHEMA),
      [DRAFT_PROMPT_VERSION]: fingerprint(DRAFT_SYSTEM, DRAFT_SCHEMA),
      [FACT_CHECK_PROMPT_VERSION]: fingerprint(FACT_CHECK_SYSTEM, FACT_CHECK_SCHEMA),
      [TRIAGE_PROMPT_VERSION]: fingerprint(TRIAGE_SYSTEM, TRIAGE_SCHEMA),
      [REPLY_PROMPT_VERSION]: fingerprint(REPLY_SYSTEM, REPLY_SCHEMA),
      [FOLLOW_UP_PROMPT_VERSION]: fingerprint(FOLLOW_UP_SYSTEM, DRAFT_SCHEMA),
      [INTERVIEW_PROMPT_VERSION]: fingerprint(INTERVIEW_SYSTEM, INTERVIEW_SCHEMA),
    }).toEqual({ 'research-v2': 'b6d8160deb163b12', 'draft-v2': '64f6521547161387', 'factcheck-v1': '34b1e1bc61ac2ab2', 'triage-v1': 'a6cfcde33555399a', 'reply-v1': 'd5a24579352e13b3', 'followup-v1': 'ad62d0e2b40ce894', 'interview-v1': 'a959837ad0bbca5e' });
  });
});
