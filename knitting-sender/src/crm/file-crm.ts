import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { CrmUnavailableError, type CrmClient, type CrmDraft, type CrmStatusUpdate } from './types.ts';

type FileShape = { outreachMessages: (CrmDraft & { sentAt?: string | null; gmailMessageId?: string | null; gmailThreadId?: string | null })[] };

/**
 * A fake CRM kept in a JSON file, for the local demo. Edit the file by hand to
 * simulate a CRM edit after approval. Re-read on every call.
 */
export class FileCrm implements CrmClient {
  readonly kind = 'file' as const;
  readonly #path: string;

  constructor(path: string) {
    this.#path = path;
  }

  get path(): string {
    return this.#path;
  }

  #read(): FileShape {
    if (!existsSync(this.#path)) return { outreachMessages: [] };

    try {
      const parsed = JSON.parse(readFileSync(this.#path, 'utf8')) as FileShape;

      if (!Array.isArray(parsed.outreachMessages)) throw new Error('outreachMessages must be a list');

      return parsed;
    } catch (error) {
      throw new CrmUnavailableError(`The fake CRM file could not be read: ${(error as Error).message}`);
    }
  }

  #write(data: FileShape): void {
    mkdirSync(dirname(this.#path), { recursive: true });
    const temporary = `${this.#path}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
    renameSync(temporary, this.#path);
  }

  async listDrafts(): Promise<CrmDraft[]> {
    return this.#read().outreachMessages;
  }

  async getDraft(id: string): Promise<CrmDraft | null> {
    return this.#read().outreachMessages.find((draft) => draft.id === id) ?? null;
  }

  async writeStatus(id: string, update: CrmStatusUpdate): Promise<void> {
    const data = this.#read();
    const draft = data.outreachMessages.find((item) => item.id === id);

    if (!draft) throw new CrmUnavailableError(`No outreach message ${id} in the fake CRM file.`);

    Object.assign(draft, update);
    this.#write(data);
  }

  /** Used by the demo seed script. */
  seed(drafts: CrmDraft[]): void {
    this.#write({ outreachMessages: drafts });
  }
}
