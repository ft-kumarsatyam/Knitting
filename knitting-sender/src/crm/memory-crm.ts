import { randomUUID } from 'node:crypto';

import { CrmUnavailableError, type CrmClient, type CrmDraft, type CrmStatusUpdate } from './types.ts';

export type MemoryDraftInput = {
  id?: string;
  to?: string;
  subject?: string;
  body?: string;
  draftVersion?: number;
  verificationState?: string;
  verificationProvider?: string | null;
  verifiedAt?: string | null;
  verificationReason?: string | null;
  methodType?: string;
  contactMethodId?: string;
  factsUsed?: string | null;
  evidence?: string | null;
};

/** In-memory CRM for tests and demos. */
export class MemoryCrm implements CrmClient {
  readonly kind = 'memory' as const;
  readonly drafts = new Map<string, CrmDraft>();
  readonly writes: { id: string; update: CrmStatusUpdate }[] = [];
  unreachable = false;
  failWrites = false;

  constructor(drafts: CrmDraft[] = []) {
    for (const draft of drafts) this.drafts.set(draft.id, structuredClone(draft));
  }

  add(input: MemoryDraftInput = {}): CrmDraft {
    const id = input.id ?? randomUUID();
    const draft: CrmDraft = {
      id,
      subject: input.subject ?? 'Backend role at your team',
      body: input.body ?? 'Hello,\n\nI saw the opening and would like to talk.\n\nThanks',
      draftVersion: input.draftVersion ?? 1,
      contactMethod: {
        id: input.contactMethodId ?? `cm-${id}`,
        value: input.to ?? `person-${id.slice(0, 8)}@example.test`,
        methodType: input.methodType ?? 'EMAIL',
        verificationState: input.verificationState ?? 'VALID',
        verificationProvider: input.verificationProvider ?? null,
        verifiedAt: input.verifiedAt ?? null,
        verificationReason: input.verificationReason ?? null,
      },
      pipelineEntryId: null,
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
