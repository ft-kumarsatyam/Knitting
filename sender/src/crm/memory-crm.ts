import { randomUUID } from 'node:crypto';

import type { RecipientOutcome } from '../core/recipient-outcome.ts';
import { matchRecipientOutcomes, type RecipientRef } from './recipient-outcomes.ts';
import { CrmUnavailableError, type CrmClient, type CrmDraft, type CrmStatusUpdate } from './types.ts';

export type MemoryDraftInput = {
  id?: string;
  to?: string;
  subject?: string;
  body?: string;
  draftVersion?: number;
  verificationState?: string;
  /** Defaults (only for a VALID contact) make the address pass CONTRACT 3a; pass null to leave one out. */
  source?: string | null;
  verificationProvider?: string | null;
  verifiedAt?: string | null;
  verifiedAddress?: string | null;
  verificationReason?: string | null;
  methodType?: string;
  contactMethodId?: string;
  factsUsed?: string | null;
  evidence?: string | null;
  /** The person of the contact method. */
  personId?: string | null;
  pipelineEntryId?: string | null;
};

export type MemoryPipelineEntry = { id: string; personId: string | null; outcome: string };

/** In-memory CRM for tests and demos. */
export class MemoryCrm implements CrmClient {
  readonly kind = 'memory' as const;
  readonly drafts = new Map<string, CrmDraft>();
  readonly writes: { id: string; update: CrmStatusUpdate }[] = [];
  /** Pipeline entries (only their outcome and person matter to the sender). */
  readonly pipelineEntries = new Map<string, MemoryPipelineEntry>();
  /** Contact methods that have no draft here (drafts' own contact methods count too). */
  readonly contactMethods: { id: string; address: string; personId: string | null }[] = [];
  /** Earlier emails that have no draft here: a contact method and the pipeline entry it was sent for. */
  readonly earlierMessages: { contactMethodId: string; pipelineEntryId: string | null }[] = [];
  unreachable = false;
  failWrites = false;
  /** Drafts can be read but pipeline entries cannot (for example a key without the new permission). */
  outcomesUnreachable = false;

  constructor(drafts: CrmDraft[] = []) {
    for (const draft of drafts) this.drafts.set(draft.id, structuredClone(draft));
  }

  add(input: MemoryDraftInput = {}): CrmDraft {
    const id = input.id ?? randomUUID();
    const to = input.to ?? `person-${id.slice(0, 8)}@example.test`;
    const verificationState = input.verificationState ?? 'VALID';
    const checked = verificationState === 'VALID';
    // A VALID contact gets a full check record by default; any field given (even null) wins.
    const pick = <K extends keyof MemoryDraftInput>(field: K, fallback: string | null) =>
      field in input ? (input[field] as string | null) : checked ? fallback : null;
    const draft: CrmDraft = {
      id,
      subject: input.subject ?? 'Backend role at your team',
      body: input.body ?? 'Hello,\n\nI saw the opening and would like to talk.\n\nThanks',
      draftVersion: input.draftVersion ?? 1,
      contactMethod: {
        id: input.contactMethodId ?? `cm-${id}`,
        value: to,
        methodType: input.methodType ?? 'EMAIL',
        verificationState,
        source: pick('source', 'PUBLIC_PAGE'),
        verificationProvider: pick('verificationProvider', 'Test check'),
        verifiedAt: pick('verifiedAt', '2026-03-01T05:00:00.000Z'),
        verifiedAddress: pick('verifiedAddress', to.trim().toLowerCase()),
        verificationReason: input.verificationReason ?? null,
        personId: input.personId ?? null,
      },
      pipelineEntryId: input.pipelineEntryId ?? null,
      factsUsed: input.factsUsed ?? null,
      evidence: input.evidence ?? null,
      promptVersion: null,
      model: null,
      senderStatus: null,
    };

    this.drafts.set(id, draft);

    return draft;
  }

  /** Simulates an edit made in the CRM. */
  edit(id: string, change: (draft: CrmDraft) => void): void {
    const draft = this.drafts.get(id);

    if (!draft) throw new Error(`No draft ${id}`);

    change(draft);
  }

  addPipelineEntry(input: { id?: string; personId?: string | null; outcome: string }): MemoryPipelineEntry {
    const entry = { id: input.id ?? randomUUID(), personId: input.personId ?? null, outcome: input.outcome };
    this.pipelineEntries.set(entry.id, entry);

    return entry;
  }

  /** Simulates the owner changing the Outcome of a pipeline entry in the CRM. */
  setOutcome(entryId: string, outcome: string): void {
    const entry = this.pipelineEntries.get(entryId);

    if (!entry) throw new Error(`No pipeline entry ${entryId}`);

    entry.outcome = outcome;
  }

  addContactMethod(input: { id?: string; address: string; personId?: string | null }): { id: string } {
    const method = { id: input.id ?? randomUUID(), address: input.address, personId: input.personId ?? null };
    this.contactMethods.push(method);

    return { id: method.id };
  }

  addEarlierMessage(input: { contactMethodId: string; pipelineEntryId: string | null }): void {
    this.earlierMessages.push({ ...input });
  }

  clearOutcomes(): void {
    this.pipelineEntries.clear();
    this.contactMethods.length = 0;
    this.earlierMessages.length = 0;
    this.outcomesUnreachable = false;
  }

  async blockingOutcomes(recipient: RecipientRef): Promise<RecipientOutcome[]> {
    if (this.unreachable || this.outcomesUnreachable) throw new CrmUnavailableError();

    const drafts = [...this.drafts.values()];

    return matchRecipientOutcomes(recipient, {
      contactMethods: [
        ...drafts.flatMap((draft) =>
          draft.contactMethod ? [{ id: draft.contactMethod.id, address: draft.contactMethod.value, personId: draft.contactMethod.personId ?? null }] : [],
        ),
        ...this.contactMethods,
      ],
      messages: [
        ...drafts.flatMap((draft) => (draft.contactMethod ? [{ contactMethodId: draft.contactMethod.id, pipelineEntryId: draft.pipelineEntryId }] : [])),
        ...this.earlierMessages,
      ],
      entries: [...this.pipelineEntries.values()],
    });
  }

  async listDrafts(): Promise<CrmDraft[]> {
    if (this.unreachable) throw new CrmUnavailableError();

    return [...this.drafts.values()].map((draft) => structuredClone(draft));
  }

  async getDraft(id: string): Promise<CrmDraft | null> {
    if (this.unreachable) throw new CrmUnavailableError();

    const draft = this.drafts.get(id);

    return draft ? structuredClone(draft) : null;
  }

  async writeStatus(id: string, update: CrmStatusUpdate): Promise<void> {
    if (this.unreachable || this.failWrites) throw new CrmUnavailableError();

    const draft = this.drafts.get(id);

    if (draft) draft.senderStatus = update.senderStatus;

    this.writes.push({ id, update: { ...update } });
  }
}
