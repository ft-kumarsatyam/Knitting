import { randomUUID } from 'node:crypto';

import type { CrmClient, CrmSenderStatus } from '../crm/types.ts';
import { pgCode, withTx, type Actor, type Db, type Tx } from '../db/pool.ts';
import { isSingleAddress, messageIdFor, type OutgoingAttachment, type OutgoingEmail } from '../gmail/mime.ts';
import { STOPPED_BEFORE_GMAIL_DETAIL, type GmailResult, type GmailSender } from '../gmail/types.ts';
import { addressProblemText, evidenceOf, recordAddressProblem } from './address-proof.ts';
import { AttachmentRefused, checkUpload, looksLikePdf, PDF_CONTENT_TYPE, sha256Hex, type AttachmentRef } from './attachment.ts';
import { kolkataDayKey, kolkataMonthKey, type Clock } from './clock.ts';
import { contentHash, normalizeAddress } from './content-hash.ts';
import { SenderError } from './errors.ts';
import type { Logger } from './logger.ts';
import { recipientOutcomeText, type BlockingOutcome, type OutcomeMatch } from './recipient-outcome.ts';
import { buildSnapshot, recipientOf, withAttachment, withRecipientOutcome, type Snapshot } from './snapshot.ts';
import { MONTHLY_CAP, type MessageStatus } from './states.ts';

export type SenderDeps = {
  db: Db;
  crm: CrmClient;
  gmail: GmailSender;
  clock: Clock;
  /** The mailbox the sender sends from. Part of the content hash. */
  fromAddress: string;
  gmailTimeoutMs: number;
  logger: Logger;
  /** Test seam: runs after the reservation commits and before Gmail is called. */
  hooks?: { afterReserve?: (messageId: string) => Promise<void> };
};

export type MessageRecord = {
  id: string;
  crmMessageId: string;
  status: MessageStatus;
  fromAddress: string;
  toAddress: string;
  subject: string;
  body: string;
  contactMethodId: string;
  draftVersion: number;
  contentHash: string;
  /** The PDF attached in the sender, part of the content hash (bytes in message_attachment). */
  attachment: (AttachmentRef & { id: string }) | null;
  contactVerification: string;
  contactSource: string | null;
  contactVerificationProvider: string | null;
  contactVerifiedAt: Date | null;
  contactVerifiedAddress: string | null;
  contactVerificationReason: string | null;
  /** M3: an opt-out or bounce on a CRM pipeline entry for this recipient, as of the last fresh read. */
  recipientOutcome: BlockingOutcome | null;
  recipientOutcomeEntryId: string | null;
  recipientOutcomeMatch: OutcomeMatch | null;
  pipelineEntryId: string | null;
  personName: string | null;
  factsUsed: string | null;
  evidence: string | null;
  promptVersion: string | null;
  model: string | null;
  gmailMessageId: string | null;
  gmailThreadId: string | null;
  sentAt: Date | null;
  resultCode: string | null;
  resultDetail: string | null;
  crmSyncedStatus: MessageStatus | null;
  crmSyncAttempts: number;
  crmSyncError: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type ApprovalRecord = {
  id: string;
  contentHash: string;
  approvedBy: string;
  approvedAt: Date;
  approvedSubject: string | null;
  approvedBody: string | null;
  /** The file the owner approved (null: none). */
  approvedAttachmentFilename: string | null;
  approvedAttachmentSha256: string | null;
  voidedAt: Date | null;
  voidReason: string | null;
};

export type ReservationRecord = {
  idempotencyKey: string;
  monthKey: string;
  dayKey: string;
  state: 'open' | 'unknown' | 'accepted' | 'released';
  createdAt: Date;
  closedAt: Date | null;
};

export type BlockReason =
  | 'kill_switch'
  | 'not_approved'
  | 'approval_changed'
  | 'content_changed'
  /** The stored attachment bytes do not hash to the approved file (only possible if the database rules were bypassed). */
  | 'attachment_mismatch'
  | 'contact_not_valid'
  /** M3: an opt-out or bounce is recorded on a CRM pipeline entry for this recipient. */
  | 'recipient_outcome'
  | 'suppressed'
  | 'monthly_cap'
  | 'daily_limit'
  | 'crm_unreachable'
  | 'draft_missing'
  | 'gmail_not_ready'
  | 'key_reused'
  | 'stopping';

export type SendOutcome =
  | { result: 'sent'; gmailMessageId: string; gmailThreadId: string }
  | { result: 'failed'; code: string; detail: string }
  | { result: 'unknown'; code: string; detail: string }
  | { result: 'blocked'; reason: BlockReason }
  | { result: 'duplicate'; status: MessageStatus };

export type HistoryEvent = { at: Date; actor: Actor; action: string; details: Record<string, unknown> };

export type SuppressionReason = 'opt_out' | 'complaint' | 'bounce' | 'manual';

export type QuotaSummary = {
  monthKey: string;
  dayKey: string;
  cap: number;
  accepted: number;
  reserved: number;
  remaining: number;
  dailyLimit: number;
  todayUsed: number;
  todayRemaining: number;
};

export type SenderSettings = { sendingEnabled: boolean; dailyLimit: number; sendingChangedAt: Date | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IDEMPOTENCY_KEY = /^[A-Za-z0-9-]{8,100}$/;
const CRM_ID = /^[A-Za-z0-9-]{1,100}$/;
const LIVE_RESERVATION = "('open', 'unknown', 'accepted')";
export const DAILY_LIMIT_MAX = 20;
const SUPPRESSION_REASONS: SuppressionReason[] = ['opt_out', 'complaint', 'bounce', 'manual'];

const MESSAGE_COLUMNS = `
  id, crm_message_id, status, from_address, to_address, subject, body, contact_method_id, draft_version,
  content_hash, contact_verification, contact_source, contact_verification_provider, contact_verified_at,
  contact_verified_address, contact_verification_reason, recipient_outcome, recipient_outcome_entry_id, recipient_outcome_match, pipeline_entry_id, person_name, facts_used, evidence, prompt_version, model, gmail_message_id, gmail_thread_id, sent_at, result_code, result_detail, crm_synced_status,
  crm_sync_attempts, crm_sync_error, created_at, updated_at,
  attachment_id, attachment_filename, attachment_size, attachment_sha256`;

const toMessage = (row: Record<string, any>): MessageRecord => ({
  id: row.id,
  crmMessageId: row.crm_message_id,
  status: row.status,
  fromAddress: row.from_address,
  toAddress: row.to_address,
  subject: row.subject,
  body: row.body,
  contactMethodId: row.contact_method_id,
  draftVersion: row.draft_version,
  contentHash: row.content_hash,
  attachment: row.attachment_id
    ? { id: row.attachment_id, filename: row.attachment_filename, size: row.attachment_size, sha256: row.attachment_sha256 }
    : null,
  contactVerification: row.contact_verification,
  contactSource: row.contact_source,
  contactVerificationProvider: row.contact_verification_provider,
  contactVerifiedAt: row.contact_verified_at,
  contactVerifiedAddress: row.contact_verified_address,
  contactVerificationReason: row.contact_verification_reason,
  recipientOutcome: row.recipient_outcome,
  recipientOutcomeEntryId: row.recipient_outcome_entry_id,
  recipientOutcomeMatch: row.recipient_outcome_match,
  pipelineEntryId: row.pipeline_entry_id,
  personName: row.person_name,
  factsUsed: row.facts_used,
  evidence: row.evidence,
  promptVersion: row.prompt_version,
  model: row.model,
  gmailMessageId: row.gmail_message_id,
  gmailThreadId: row.gmail_thread_id,
  sentAt: row.sent_at,
  resultCode: row.result_code,
  resultDetail: row.result_detail,
  crmSyncedStatus: row.crm_synced_status,
  crmSyncAttempts: row.crm_sync_attempts,
  crmSyncError: row.crm_sync_error,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const toApproval = (row: Record<string, any>): ApprovalRecord => ({
  id: row.id,
  contentHash: row.content_hash,
  approvedBy: row.approved_by,
  approvedAt: row.approved_at,
  approvedSubject: row.approved_subject,
  approvedBody: row.approved_body,
  approvedAttachmentFilename: row.approved_attachment_filename ?? null,
  approvedAttachmentSha256: row.approved_attachment_sha256 ?? null,
  voidedAt: row.voided_at,
  voidReason: row.void_reason,
});

const setActor = (tx: Tx, actor: Actor) => tx.query("SELECT set_config('knitting.actor', $1, true)", [actor]);

const audit = (
  tx: Tx | Db,
  actor: Actor,
  action: string,
  messageId: string | null,
  details: Record<string, unknown> = {},
) =>
  tx.query('INSERT INTO audit_event (actor, action, message_id, details) VALUES ($1, $2, $3, $4)', [
    actor,
    action,
    messageId,
    JSON.stringify(details),
  ]);

/** The file part of the content hash, from a message record. */
const fileOf = (message: MessageRecord): AttachmentRef | null =>
  message.attachment ? { filename: message.attachment.filename, size: message.attachment.size, sha256: message.attachment.sha256 } : null;

/** The attachment may be added, replaced or removed only before sending. Changing it while approved withdraws the approval. */
const ATTACHMENT_CHANGEABLE: MessageStatus[] = ['draft', 'pending_approval', 'approved'];

export type AttachmentChange = {
  message: MessageRecord;
  /** The message was approved; the change withdrew the approval. */
  withdrawn: boolean;
  /** null: nothing changed (remove with no file attached). */
  action: 'added' | 'replaced' | 'removed' | null;
  previous: AttachmentRef | null;
};

const assertUuid = (id: string): void => {
  if (!UUID.test(id)) throw new SenderError('not_found', 'Email not found.');
};

const SNAPSHOT_ASSIGNMENTS = `
  from_address = $2, to_address = $3, subject = $4, body = $5, contact_method_id = $6, draft_version = $7,
  content_hash = $8, contact_verification = $9, pipeline_entry_id = $10, person_name = $11, facts_used = $12,
  evidence = $13, prompt_version = $14, model = $15, contact_verification_provider = $16, contact_verified_at = $17,
  contact_verification_reason = $18, contact_source = $19, contact_verified_address = $20,
  recipient_outcome = $21, recipient_outcome_entry_id = $22, recipient_outcome_match = $23`;

const snapshotParams = (s: Snapshot) => [
  s.fromAddress,
  s.toAddress,
  s.subject,
  s.body,
  s.contactMethodId,
  s.draftVersion,
  s.contentHash,
  s.contactVerification,
  s.pipelineEntryId,
  s.personName,
  s.factsUsed,
  s.evidence,
  s.promptVersion,
  s.model,
  s.contactVerificationProvider,
  s.contactVerifiedAt,
  s.contactVerificationReason,
  s.contactSource,
  s.contactVerifiedAddress,
  s.recipientOutcome,
  s.recipientOutcomeEntryId,
  s.recipientOutcomeMatch,
];

/**
 * The recipient checks only: the verification record (CONTRACT 3a fields plus the display reason) and
 * the CRM opt-out or bounce (M3). Not content: may change while approved.
 */
const VERIFICATION_ASSIGNMENTS = `
  contact_verification = $2, contact_source = $3, contact_verification_provider = $4, contact_verified_at = $5,
  contact_verified_address = $6, contact_verification_reason = $7,
  recipient_outcome = $8, recipient_outcome_entry_id = $9, recipient_outcome_match = $10`;

const verificationParams = (s: Snapshot) => [
  s.contactVerification,
  s.contactSource,
  s.contactVerificationProvider,
  s.contactVerifiedAt,
  s.contactVerifiedAddress,
  s.contactVerificationReason,
  s.recipientOutcome,
  s.recipientOutcomeEntryId,
  s.recipientOutcomeMatch,
];

/**
 * Every rule about approval, quota, suppression, the kill switch and sending.
 * The HTTP layer only calls these methods; nothing else changes sender state.
 */
export class SenderService {
  readonly #deps: SenderDeps;
  /** Set when the process is stopping: no new reservation is made after this. */
  #stopping = false;
  /** Every send() still running, with its message id. */
  readonly #inFlight = new Map<Promise<SendOutcome>, string>();
  /** One entry per Gmail call still waiting for an answer; calling it gives up waiting (the send becomes unknown). */
  readonly #gmailWaits = new Map<string, () => void>();
  /** Sends whose reservation committed and that have not called Gmail yet. */
  readonly #reservedNotCalled = new Set<string>();
  /** Set by interruptGmailWaits(): from then on no send calls Gmail, even one reserved before stop began. */
  #interrupted = false;

  constructor(deps: SenderDeps) {
    this.#deps = deps;
  }

  get testMode(): boolean {
    return this.#deps.gmail.kind === 'fake';
  }

  get fromAddress(): string {
    return this.#deps.fromAddress;
  }

  get gmailTimeoutMs(): number {
    return this.#deps.gmailTimeoutMs;
  }

  // ------------------------------------------------------------------ reading

  async getMessage(id: string): Promise<MessageRecord> {
    assertUuid(id);
    const { rows } = await this.#deps.db.query(`SELECT ${MESSAGE_COLUMNS} FROM message WHERE id = $1`, [id]);

    if (!rows[0]) throw new SenderError('not_found', 'Email not found.');

    return toMessage(rows[0]);
  }

  async findByCrmId(crmMessageId: string): Promise<MessageRecord | null> {
    const { rows } = await this.#deps.db.query(`SELECT ${MESSAGE_COLUMNS} FROM message WHERE crm_message_id = $1`, [
      crmMessageId,
    ]);

    return rows[0] ? toMessage(rows[0]) : null;
  }

  async listMessages(): Promise<MessageRecord[]> {
    const { rows } = await this.#deps.db.query(
      `SELECT ${MESSAGE_COLUMNS} FROM message ORDER BY updated_at DESC LIMIT 500`,
    );

    return rows.map(toMessage);
  }

  /** Earlier emails to the same person (for the "Earlier contact" warning), matched on sender.address_key. */
  async earlierMessagesTo(address: string, excludeId: string): Promise<MessageRecord[]> {
    const { rows } = await this.#deps.db.query(
      `SELECT ${MESSAGE_COLUMNS} FROM message
        WHERE address_key(to_address) = address_key($1) AND id <> $2 AND status IN ('sent', 'unknown', 'bounced', 'replied', 'sending')
        ORDER BY created_at DESC`,
      [normalizeAddress(address), excludeId],
    );

    return rows.map(toMessage);
  }

  async activeApproval(messageId: string): Promise<ApprovalRecord | null> {
    const { rows } = await this.#deps.db.query(
      'SELECT * FROM approval WHERE message_id = $1 AND voided_at IS NULL',
      [messageId],
    );

    return rows[0] ? toApproval(rows[0]) : null;
  }

  /** The most recent approval, voided or not (sent messages keep theirs). */
  async latestApproval(messageId: string): Promise<ApprovalRecord | null> {
    const { rows } = await this.#deps.db.query(
      'SELECT * FROM approval WHERE message_id = $1 ORDER BY approved_at DESC LIMIT 1',
      [messageId],
    );

    return rows[0] ? toApproval(rows[0]) : null;
  }

  async lastVoidedApproval(messageId: string): Promise<ApprovalRecord | null> {
    const { rows } = await this.#deps.db.query(
      'SELECT * FROM approval WHERE message_id = $1 AND voided_at IS NOT NULL ORDER BY voided_at DESC LIMIT 1',
      [messageId],
    );

    return rows[0] ? toApproval(rows[0]) : null;
  }

  async reservationFor(messageId: string): Promise<ReservationRecord | null> {
    const { rows } = await this.#deps.db.query(
      `SELECT idempotency_key, month_key, to_char(day_key, 'YYYY-MM-DD') AS day_key, state, created_at, closed_at
         FROM send_reservation WHERE message_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [messageId],
    );
    const row = rows[0];

    return row
      ? {
          idempotencyKey: row.idempotency_key,
          monthKey: row.month_key,
          dayKey: row.day_key,
          state: row.state,
          createdAt: row.created_at,
          closedAt: row.closed_at,
        }
      : null;
  }

  async history(messageId: string): Promise<HistoryEvent[]> {
    const { rows } = await this.#deps.db.query(
      'SELECT at, actor, action, details FROM audit_event WHERE message_id = $1 ORDER BY id',
      [messageId],
    );

    return rows.map((row) => ({ at: row.at, actor: row.actor, action: row.action, details: row.details }));
  }

  async recentActivity(limit = 50): Promise<(HistoryEvent & { messageId: string | null })[]> {
    const { rows } = await this.#deps.db.query(
      'SELECT at, actor, action, message_id, details FROM audit_event ORDER BY id DESC LIMIT $1',
      [limit],
    );

    return rows.map((row) => ({
      at: row.at,
      actor: row.actor,
      action: row.action,
      messageId: row.message_id,
      details: row.details,
    }));
  }

  async settings(): Promise<SenderSettings> {
    const { rows } = await this.#deps.db.query('SELECT sending_enabled, daily_limit, sending_changed_at FROM settings');

    return {
      sendingEnabled: rows[0].sending_enabled,
      dailyLimit: rows[0].daily_limit,
      sendingChangedAt: rows[0].sending_changed_at,
    };
  }

  async quotaSummary(): Promise<QuotaSummary> {
    const now = this.#deps.clock();
    const monthKey = kolkataMonthKey(now);
    const dayKey = kolkataDayKey(now);
    const [quota, today, settings] = await Promise.all([
      this.#deps.db.query('SELECT accepted, reserved FROM monthly_quota WHERE month_key = $1', [monthKey]),
      this.#deps.db.query(
        `SELECT count(*)::int AS n FROM send_reservation WHERE day_key = $1 AND state IN ${LIVE_RESERVATION}`,
        [dayKey],
      ),
      this.settings(),
    ]);
    const accepted = quota.rows[0]?.accepted ?? 0;
    const reserved = quota.rows[0]?.reserved ?? 0;
    const todayUsed = today.rows[0].n;

    return {
      monthKey,
      dayKey,
      cap: MONTHLY_CAP,
      accepted,
      reserved,
      remaining: Math.max(0, MONTHLY_CAP - accepted - reserved),
      dailyLimit: settings.dailyLimit,
      todayUsed,
      todayRemaining: Math.max(0, settings.dailyLimit - todayUsed),
    };
  }

  async isSuppressed(email: string): Promise<boolean> {
    return (await this.suppressionFor(email)) !== null;
  }

  /** The list entry covering this address or any variant of it (sender.address_key). `email` is the address as listed. */
  async suppressionFor(email: string): Promise<{ email: string; reason: SuppressionReason; source: string; createdAt: Date } | null> {
    const { rows } = await this.#deps.db.query(
      'SELECT email, reason, source, created_at FROM suppression WHERE address_key(email) = address_key($1)',
      [normalizeAddress(email)],
    );

    return rows[0] ? { email: rows[0].email, reason: rows[0].reason, source: rows[0].source, createdAt: rows[0].created_at } : null;
  }

  async listSuppression(): Promise<{ email: string; reason: SuppressionReason; source: string; note: string | null; createdAt: Date }[]> {
    const { rows } = await this.#deps.db.query(
      'SELECT email, reason, source, note, created_at FROM suppression ORDER BY created_at DESC LIMIT 500',
    );

    return rows.map((row) => ({ email: row.email, reason: row.reason, source: row.source, note: row.note, createdAt: row.created_at }));
  }

  gmailReadiness() {
    return this.#deps.gmail.readiness();
  }

  /** Drafts in the CRM, for the queue. Throws CrmUnavailableError when unreachable. */
  listCrmDrafts() {
    return this.#deps.crm.listDrafts();
  }

  /** Audit events that are not about one message (sign-in, Gmail connect). Never pass secrets. */
  async recordEvent(actor: Actor, action: string, details: Record<string, unknown> = {}): Promise<void> {
    await audit(this.#deps.db, actor, action, null, details);
  }

  // ------------------------------------------------------------------ review and approval

  /** draft -> pending_approval when the owner opens it. Re-opening refreshes the snapshot. */
  async openForReview(crmMessageId: string, owner: string): Promise<MessageRecord> {
    if (!CRM_ID.test(crmMessageId)) throw new SenderError('invalid_input', 'That is not a draft id.');

    let draft;

    try {
      draft = await this.#deps.crm.getDraft(crmMessageId);
    } catch (error) {
      this.#deps.logger.warn('crm read failed', { error: (error as Error).message });
      throw new SenderError('crm_unreachable', 'Could not reach Knitting.');
    }

    if (!draft) throw new SenderError('not_found', 'Email not found.');

    let snapshot = buildSnapshot(draft, this.#deps.fromAddress);

    // M3: opt-outs and bounces recorded on CRM pipeline entries, on the same fresh read. Unreadable means unreachable.
    try {
      snapshot = withRecipientOutcome(snapshot, await this.#deps.crm.blockingOutcomes(recipientOf(draft, snapshot)));
    } catch (error) {
      this.#deps.logger.warn('crm pipeline outcome read failed', { error: (error as Error).message });
      throw new SenderError('crm_unreachable', 'Could not reach Knitting.');
    }

    for (let attempt = 0; ; attempt++) {
      try {
        return await withTx(this.#deps.db, 'owner', (tx) => this.#upsertSnapshot(tx, crmMessageId, snapshot, owner));
      } catch (error) {
        // Two first opens at once: the second sees the first one's row on retry.
        if (pgCode(error) === '23505' && attempt === 0) continue;
        throw error;
      }
    }
  }

  async #upsertSnapshot(tx: Tx, crmMessageId: string, fromCrm: Snapshot, owner: string): Promise<MessageRecord> {
    const { rows } = await tx.query(`SELECT ${MESSAGE_COLUMNS} FROM message WHERE crm_message_id = $1 FOR UPDATE`, [
      crmMessageId,
    ]);
    const existing = rows[0] ? toMessage(rows[0]) : null;
    // The file is the sender's own: compare the CRM's text together with the file this message has now.
    const snapshot = existing ? withAttachment(fromCrm, fileOf(existing)) : fromCrm;

    if (!existing) {
      const inserted = await tx.query(
        `INSERT INTO message (crm_message_id, from_address, to_address, subject, body, contact_method_id, draft_version,
                              content_hash, contact_verification, pipeline_entry_id, person_name, facts_used, evidence,
                              prompt_version, model, contact_verification_provider, contact_verified_at,
                              contact_verification_reason, contact_source, contact_verified_address,
                              recipient_outcome, recipient_outcome_entry_id, recipient_outcome_match)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23) RETURNING id`,
        [crmMessageId, ...snapshotParams(snapshot)],
      );
      const id = inserted.rows[0].id;
      await tx.query("UPDATE message SET status = 'pending_approval' WHERE id = $1", [id]);
      await audit(tx, 'owner', 'message.opened', id, { by: owner, draftVersion: snapshot.draftVersion });

      return this.#reload(tx, id);
    }

    const changed = existing.contentHash !== snapshot.contentHash;

    if (existing.status === 'draft' || existing.status === 'pending_approval') {
      await tx.query(`UPDATE message SET ${SNAPSHOT_ASSIGNMENTS} WHERE id = $1`, [existing.id, ...snapshotParams(snapshot)]);

      if (existing.status === 'draft') await tx.query("UPDATE message SET status = 'pending_approval' WHERE id = $1", [existing.id]);
      if (changed) await audit(tx, 'owner', 'message.refreshed', existing.id, { draftVersion: snapshot.draftVersion });
    } else if (existing.status === 'approved' && changed) {
      await setActor(tx, 'system');
      await tx.query(`UPDATE message SET status = 'pending_approval', ${SNAPSHOT_ASSIGNMENTS} WHERE id = $1`, [
        existing.id,
        ...snapshotParams(snapshot),
      ]);
      await audit(tx, 'system', 'approval.voided', existing.id, { reason: 'content_changed', draftVersion: snapshot.draftVersion });
    } else {
      // Later states keep their content. Only display fields refresh.
      // The verification record follows the same rule as the state: refreshed while approved, frozen after.
      await tx.query('UPDATE message SET person_name = $2, facts_used = $3, evidence = $4, prompt_version = $5, model = $6 WHERE id = $1', [
        existing.id,
        snapshot.personName,
        snapshot.factsUsed,
        snapshot.evidence,
        snapshot.promptVersion,
        snapshot.model,
      ]);

      if (existing.status === 'approved') {
        await tx.query(`UPDATE message SET ${VERIFICATION_ASSIGNMENTS} WHERE id = $1`, [existing.id, ...verificationParams(snapshot)]);
      }
    }

    return this.#reload(tx, existing.id);
  }

  async #reload(tx: Tx, id: string): Promise<MessageRecord> {
    const { rows } = await tx.query(`SELECT ${MESSAGE_COLUMNS} FROM message WHERE id = $1`, [id]);

    return toMessage(rows[0]);
  }

  async #lock(tx: Tx, id: string): Promise<MessageRecord> {
    assertUuid(id);
    const { rows } = await tx.query(`SELECT ${MESSAGE_COLUMNS} FROM message WHERE id = $1 FOR UPDATE`, [id]);

    if (!rows[0]) throw new SenderError('not_found', 'Email not found.');

    return toMessage(rows[0]);
  }

  /**
   * pending_approval -> approved, bound to the hash the owner was shown. Reads the CRM
   * again first (CONTRACT 3a): unreachable approves nothing, changed text is a hash
   * mismatch, and an address that is not proven is refused.
   */
  async approve(messageId: string, shownHash: string, owner: string): Promise<MessageRecord> {
    const before = await this.getMessage(messageId);

    if (before.status !== 'pending_approval') {
      throw new SenderError('invalid_state', 'Only an email waiting for approval can be approved.');
    }

    // Stores the fresh read, so the page shows the reason when approval is refused below.
    await this.openForReview(before.crmMessageId, owner);

    return withTx(this.#deps.db, 'owner', async (tx) => {
      const message = await this.#lock(tx, messageId);

      if (message.status !== 'pending_approval') {
        throw new SenderError('invalid_state', 'Only an email waiting for approval can be approved.');
      }

      if (message.contentHash !== shownHash) {
        throw new SenderError('hash_mismatch', 'The draft changed while you were reading. Nothing was approved.');
      }

      if (message.subject.trim() === '' || message.body.trim() === '') {
        throw new SenderError('invalid_draft', 'Add a subject and body in Knitting first.');
      }

      const problem = recordAddressProblem(message);

      if (problem) {
        throw new SenderError('address_not_proven', `${addressProblemText(problem, evidenceOf(message), message.toAddress)} Nothing was approved.`);
      }

      // M3, on the CRM read just stored by openForReview.
      if (message.recipientOutcome) {
        throw new SenderError(
          'recipient_outcome',
          `${recipientOutcomeText(message.recipientOutcome, message.recipientOutcomeMatch ?? 'address')} Nothing was approved.`,
        );
      }

      // The content hash covers the file; the approval also names it, and the database checks it is the current one.
      await tx.query(
        `INSERT INTO approval (message_id, content_hash, approved_by, approved_at, approved_subject, approved_body,
                               approved_attachment_filename, approved_attachment_sha256)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          message.id,
          message.contentHash,
          owner,
          this.#deps.clock(),
          message.subject,
          message.body,
          message.attachment?.filename ?? null,
          message.attachment?.sha256 ?? null,
        ],
      );
      await tx.query("UPDATE message SET status = 'approved' WHERE id = $1", [message.id]);
      await audit(tx, 'owner', 'message.approved', message.id, {
        by: owner,
        draftVersion: message.draftVersion,
        contentHash: message.contentHash,
        ...(message.attachment ? { attachment: fileOf(message) } : {}),
      });

      return this.#reload(tx, message.id);
    });
  }

  async reject(messageId: string, owner: string, options: { contentHash?: string; reason?: string } = {}): Promise<MessageRecord> {
    const reason = (options.reason ?? '').trim().slice(0, 1000);

    return this.#ownerTransition(messageId, ['pending_approval'], 'rejected', options.contentHash, 'message.rejected', {
      by: owner,
      ...(reason ? { reason } : {}),
    });
  }

  async cancel(messageId: string, owner: string, options: { contentHash?: string } = {}): Promise<MessageRecord> {
    return this.#ownerTransition(
      messageId,
      ['draft', 'pending_approval', 'approved'],
      'cancelled',
      options.contentHash,
      'message.cancelled',
      { by: owner },
    );
  }

  async #ownerTransition(
    messageId: string,
    from: MessageStatus[],
    to: MessageStatus,
    expectedHash: string | undefined,
    action: string,
    details: Record<string, unknown>,
  ): Promise<MessageRecord> {
    return withTx(this.#deps.db, 'owner', async (tx) => {
      const message = await this.#lock(tx, messageId);

      if (!from.includes(message.status)) throw new SenderError('invalid_state', `This email can no longer be ${to}.`);
      if (expectedHash !== undefined && expectedHash !== message.contentHash) {
        throw new SenderError('hash_mismatch', 'The draft changed while you were reading. Nothing was changed.');
      }

      await tx.query('UPDATE message SET status = $2 WHERE id = $1', [message.id, to]);
      await audit(tx, 'owner', action, message.id, details);

      return this.#reload(tx, message.id);
    });
  }

  // ------------------------------------------------------------------ attachment (blueprint 11.2, 11.3)

  /**
   * Attaches one PDF (replacing any file already attached), owner only. The file must pass every upload
   * check (core/attachment.ts). Its name, size and SHA-256 become part of the content hash, so an approval
   * given before is withdrawn. `contentHash` is the hash the page showed; a different one changes nothing.
   */
  async attachFile(
    messageId: string,
    upload: { filename: string; content: Buffer },
    owner: string,
    options: { contentHash?: string } = {},
  ): Promise<AttachmentChange> {
    assertUuid(messageId);
    const check = checkUpload(upload);

    if (!check.ok) throw new AttachmentRefused(check.problem);

    return this.#changeAttachment(messageId, owner, options.contentHash, { ref: check.ref, content: upload.content });
  }

  /** Removes the attached file, owner only. Withdraws an approval like any other change of file. */
  async removeAttachment(messageId: string, owner: string, options: { contentHash?: string } = {}): Promise<AttachmentChange> {
    return this.#changeAttachment(messageId, owner, options.contentHash, null);
  }

  /** The current file's bytes for the owner to open, checked against its stored hash. Null when none. */
  async attachmentContent(messageId: string): Promise<(AttachmentRef & { content: Buffer }) | null> {
    assertUuid(messageId);
    const { rows } = await this.#deps.db.query(
      `SELECT a.filename, a.size_bytes, a.content_sha256, a.content
         FROM message m JOIN message_attachment a ON a.id = m.attachment_id AND a.message_id = m.id
        WHERE m.id = $1`,
      [messageId],
    );
    const row = rows[0];

    if (!row) return null;
    if (sha256Hex(row.content) !== row.content_sha256) throw new Error('stored attachment does not match its hash');

    return { filename: row.filename, size: row.size_bytes, sha256: row.content_sha256, content: row.content };
  }

  async #changeAttachment(
    messageId: string,
    owner: string,
    expectedHash: string | undefined,
    next: { ref: AttachmentRef; content: Buffer } | null,
  ): Promise<AttachmentChange> {
    return withTx(this.#deps.db, 'owner', async (tx) => {
      const message = await this.#lock(tx, messageId);

      if (!ATTACHMENT_CHANGEABLE.includes(message.status)) {
        throw new SenderError('invalid_state', 'The attachment can only change before the email is sent. Nothing was changed.');
      }
      if (expectedHash !== undefined && expectedHash !== message.contentHash) {
        throw new SenderError('hash_mismatch', 'The draft changed while you were reading. Nothing was changed.');
      }

      const previous = fileOf(message);

      if (!next && !previous) return { message, withdrawn: false, action: null, previous: null };

      const withdrawn = message.status === 'approved';
      const ref = next?.ref ?? null;
      const id = next ? randomUUID() : null;
      const hash = contentHash({
        from: message.fromAddress,
        to: message.toAddress,
        subject: message.subject,
        body: message.body,
        contactMethodId: message.contactMethodId,
        draftVersion: message.draftVersion,
        attachment: ref,
      });

      // approved -> pending_approval is the system's transition (CONTRACT 5); the new hash voids the approval (trigger).
      if (withdrawn) await setActor(tx, 'system');
      await tx.query(
        `UPDATE message SET status = $2, content_hash = $3,
                attachment_id = $4, attachment_filename = $5, attachment_size = $6, attachment_sha256 = $7
          WHERE id = $1`,
        [message.id, withdrawn ? 'pending_approval' : message.status, hash, id, ref?.filename ?? null, ref?.size ?? null, ref?.sha256 ?? null],
      );
      if (withdrawn) await setActor(tx, 'owner');

      // The message now points at the new file; the reference is checked at commit.
      if (next) {
        await tx.query(
          `INSERT INTO message_attachment (id, message_id, filename, size_bytes, content_sha256, content, added_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [id, message.id, next.ref.filename, next.ref.size, next.ref.sha256, next.content, owner],
        );
      }

      // A replaced or removed file is not kept; the audit keeps its name, size and hash.
      if (message.attachment) await tx.query('DELETE FROM message_attachment WHERE id = $1', [message.attachment.id]);

      const action = !next ? 'removed' : previous ? 'replaced' : 'added';
      await audit(tx, 'owner', `attachment.${action}`, message.id, {
        by: owner,
        ...(ref ? { file: ref } : {}),
        ...(previous ? { previous } : {}),
      });

      if (withdrawn) await audit(tx, 'system', 'approval.voided', message.id, { reason: 'attachment_changed' });

      return { message: await this.#reload(tx, message.id), withdrawn, action, previous };
    });
  }

  // ------------------------------------------------------------------ sending

  /**
   * approved -> sending -> sent | failed | unknown. Every check is repeated here.
   * `expected` is the approval id and hash the confirmation page showed.
   */
  async send(
    messageId: string,
    idempotencyKey: string,
    owner: string,
    expected?: { approvalId: string; contentHash: string },
  ): Promise<SendOutcome> {
    const running = this.#send(messageId, idempotencyKey, owner, expected);
    this.#inFlight.set(running, messageId);

    try {
      return await running;
    } finally {
      this.#inFlight.delete(running);
    }
  }

  // ------------------------------------------------------------------ stopping (T10)

  /** From now on send() refuses before reserving anything. Sends already past their reservation carry on. */
  beginStop(): void {
    this.#stopping = true;
  }

  /** Message ids of sends still running. */
  inFlightSends(): string[] {
    return [...new Set(this.#inFlight.values())];
  }

  /** True when every running send finished within `ms`. */
  async waitForSends(ms: number): Promise<boolean> {
    if (this.#inFlight.size === 0) return true;

    let timer: NodeJS.Timeout | undefined;
    const settled = Promise.allSettled([...this.#inFlight.keys()]).then(() => true);
    const late = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), ms);
    });

    try {
      return (await Promise.race([settled, late])) && this.#inFlight.size === 0;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Stops waiting for Gmail on every send still waiting. Gmail may already have the
   * message, so each becomes `unknown` (code `stopped`), keeps its reservation and is
   * never retried. A send whose reservation committed (even just before stop began) but
   * that has not called Gmail yet never calls it: it also becomes `unknown` (code
   * `stopped`), with a detail saying Gmail was not asked. Returns their message ids.
   */
  interruptGmailWaits(): string[] {
    this.#interrupted = true;
    const ids = [...new Set([...this.#gmailWaits.keys(), ...this.#reservedNotCalled])];

    for (const giveUp of this.#gmailWaits.values()) giveUp();

    return ids;
  }

  async #send(
    messageId: string,
    idempotencyKey: string,
    owner: string,
    expected?: { approvalId: string; contentHash: string },
  ): Promise<SendOutcome> {
    if (!IDEMPOTENCY_KEY.test(idempotencyKey)) throw new SenderError('invalid_input', 'Malformed send key.');

    const replay = await this.#replay(messageId, idempotencyKey);

    if (replay) return replay;

    const message = await this.getMessage(messageId);
    const block = (reason: BlockReason, details: Record<string, unknown> = {}) => this.#blocked(message.id, reason, owner, details);

    if (message.status !== 'approved') return block('not_approved');
    if (this.#stopping) return block('stopping');

    if (expected) {
      const approval = await this.activeApproval(message.id);

      if (!approval || approval.id !== expected.approvalId || approval.contentHash !== expected.contentHash) {
        return block('approval_changed');
      }
    }

    const readiness = await this.#deps.gmail.readiness();

    if (!readiness.ready || normalizeAddress(readiness.fromAddress) !== normalizeAddress(message.fromAddress)) {
      return block('gmail_not_ready');
    }

    // Read the CRM again. Unreachable means no send.
    let draft;

    try {
      draft = await this.#deps.crm.getDraft(message.crmMessageId);
    } catch (error) {
      this.#deps.logger.warn('crm read failed at send', { error: (error as Error).message });
      return block('crm_unreachable');
    }

    if (!draft) return block('draft_missing');

    let fresh: Snapshot | null;

    try {
      fresh = buildSnapshot(draft, this.#deps.fromAddress, fileOf(message));
    } catch {
      fresh = null;
    }

    if (!fresh || fresh.contentHash !== message.contentHash) {
      await this.#voidApproval(message.id, fresh, 'content_changed');
      return block('content_changed');
    }

    // CONTRACT 3a on the fresh read.
    const problem = recordAddressProblem(fresh);

    if (problem) {
      await this.#voidApproval(message.id, fresh, 'contact_not_valid', { problem });
      return block('contact_not_valid', { problem });
    }

    // M3: an opt-out or bounce recorded on a CRM pipeline entry for this recipient. Unreadable means no send.
    try {
      fresh = withRecipientOutcome(fresh, await this.#deps.crm.blockingOutcomes(recipientOf(draft, fresh)));
    } catch (error) {
      this.#deps.logger.warn('crm pipeline outcome read failed at send', { error: (error as Error).message });
      return block('crm_unreachable');
    }

    if (fresh.recipientOutcome) {
      const details = { outcome: fresh.recipientOutcome, match: fresh.recipientOutcomeMatch };
      await this.#voidApproval(message.id, fresh, 'recipient_outcome', details);
      return block('recipient_outcome', details);
    }

    let reserved: { outcome: SendOutcome } | { email: OutgoingEmail };

    try {
      reserved = await withTx(this.#deps.db, 'owner', (tx) => this.#reserve(tx, message.id, idempotencyKey, owner, fresh, expected));
    } catch (error) {
      if (pgCode(error) === '23505') {
        return (await this.#replay(messageId, idempotencyKey)) ?? block('not_approved');
      }

      throw error;
    }

    if ('outcome' in reserved) {
      if (reserved.outcome.result === 'blocked') await this.#auditBlocked(message.id, reserved.outcome.reason, owner);

      return reserved.outcome;
    }

    this.#reservedNotCalled.add(message.id);
    let result: GmailResult;

    try {
      await this.#deps.hooks?.afterReserve?.(message.id);
      result = this.#interrupted ? this.#notCalled(message.id) : await this.#callGmailOnce(message.id, reserved.email);
    } finally {
      this.#reservedNotCalled.delete(message.id);
    }

    return this.#finish(message.id, result);
  }

  async #replay(messageId: string, idempotencyKey: string): Promise<SendOutcome | null> {
    const { rows } = await this.#deps.db.query(
      'SELECT r.message_id, m.status FROM send_reservation r JOIN message m ON m.id = r.message_id WHERE r.idempotency_key = $1',
      [idempotencyKey],
    );

    if (!rows[0]) return null;
    if (rows[0].message_id !== messageId) return { result: 'blocked', reason: 'key_reused' };

    return { result: 'duplicate', status: rows[0].status };
  }

  async #blocked(messageId: string, reason: BlockReason, owner: string, details: Record<string, unknown> = {}): Promise<SendOutcome> {
    await this.#auditBlocked(messageId, reason, owner, details);

    return { result: 'blocked', reason };
  }

  #auditBlocked(messageId: string, reason: BlockReason, owner: string, details: Record<string, unknown> = {}) {
    return audit(this.#deps.db, 'owner', 'send.blocked', messageId, { by: owner, reason, ...details });
  }

  /** approved -> pending_approval (system). Stores the new snapshot when it is representable. */
  async #voidApproval(messageId: string, fresh: Snapshot | null, reason: string, details: Record<string, unknown> = {}): Promise<void> {
    await withTx(this.#deps.db, 'system', async (tx) => {
      const message = await this.#lock(tx, messageId);

      if (message.status !== 'approved') return;

      if (fresh) {
        // The stored hash must cover the file this row has now.
        await tx.query(`UPDATE message SET status = 'pending_approval', ${SNAPSHOT_ASSIGNMENTS} WHERE id = $1`, [
          messageId,
          ...snapshotParams(withAttachment(fresh, fileOf(message))),
        ]);
      } else {
        await tx.query("UPDATE message SET status = 'pending_approval' WHERE id = $1", [messageId]);
      }

      await audit(tx, 'system', 'approval.voided', messageId, { reason, ...details });
    });
  }

  /** CONTRACT section 6: one transaction, month row locked. */
  async #reserve(
    tx: Tx,
    messageId: string,
    idempotencyKey: string,
    owner: string,
    fresh: Snapshot,
    expected?: { approvalId: string; contentHash: string },
  ): Promise<{ outcome: SendOutcome } | { email: OutgoingEmail }> {
    const blocked = (reason: BlockReason) => ({ outcome: { result: 'blocked', reason } as SendOutcome });
    const message = await this.#lock(tx, messageId);

    if (message.status !== 'approved') return blocked('not_approved');
    // CONTRACT 3a once more, against the locked row's recipient: the fresh read is for this exact address.
    if (fresh.contentHash !== message.contentHash) return blocked('content_changed');
    if (recordAddressProblem({ ...fresh, toAddress: message.toAddress })) return blocked('contact_not_valid');
    if (fresh.recipientOutcome) return blocked('recipient_outcome');
    // The process is stopping: reserving now would only turn into an avoidable `unknown`.
    if (this.#stopping) return blocked('stopping');

    // 1. kill switch (shared lock: turning it off waits for in-flight reservations, then wins)
    const settings = (await tx.query('SELECT sending_enabled, daily_limit FROM settings WHERE id = 1 FOR SHARE')).rows[0];

    if (!settings?.sending_enabled) return blocked('kill_switch');

    // 2. approval exists and its hash matches
    const approval = (
      await tx.query('SELECT id, content_hash, approved_attachment_sha256 FROM approval WHERE message_id = $1 AND voided_at IS NULL', [messageId])
    ).rows[0];

    if (!approval || approval.content_hash !== message.contentHash) return blocked('not_approved');

    // The stored hash must still describe the stored content (the row could only differ if the database rules were bypassed).
    const recomputed = contentHash({
      from: message.fromAddress,
      to: message.toAddress,
      subject: message.subject,
      body: message.body,
      contactMethodId: message.contactMethodId,
      draftVersion: message.draftVersion,
      attachment: fileOf(message),
    });

    if (recomputed !== message.contentHash || recomputed !== approval.content_hash) {
      this.#deps.logger.error('stored content does not match its hash; refusing to send', { messageId });

      return blocked('content_changed');
    }
    if (expected && (approval.id !== expected.approvalId || approval.content_hash !== expected.contentHash)) {
      return blocked('approval_changed');
    }

    // 2b. the attachment (blueprint 11.3 check 5): the approval names this file, and the stored bytes,
    // read in this transaction, hash to it. Only these bytes go to Gmail.
    const attachment = await this.#approvedAttachment(tx, message, approval.approved_attachment_sha256 ?? null);

    if (attachment === 'mismatch') return blocked('attachment_mismatch');

    // 3. recipient not suppressed
    // Matched on sender.address_key: +tags and Gmail dots do not get around the list.
    if ((await tx.query('SELECT 1 FROM suppression WHERE address_key(email) = address_key($1)', [message.toAddress])).rowCount) {
      return blocked('suppressed');
    }

    // 4. monthly cap, Asia/Kolkata month, row locked
    const now = this.#deps.clock();
    const monthKey = kolkataMonthKey(now);
    const dayKey = kolkataDayKey(now);
    await tx.query('INSERT INTO monthly_quota (month_key) VALUES ($1) ON CONFLICT (month_key) DO NOTHING', [monthKey]);
    const quota = (await tx.query('SELECT accepted, reserved FROM monthly_quota WHERE month_key = $1 FOR UPDATE', [monthKey])).rows[0];

    if (quota.accepted + quota.reserved >= MONTHLY_CAP) return blocked('monthly_cap');

    // 5. daily pacing, Asia/Kolkata day (serialised by the month row lock)
    const today = (
      await tx.query(`SELECT count(*)::int AS n FROM send_reservation WHERE day_key = $1 AND state IN ${LIVE_RESERVATION}`, [dayKey])
    ).rows[0].n;

    if (today >= settings.daily_limit) return blocked('daily_limit');

    // 6. reservation (unique per message and per key); the reservation_keep_quota trigger adds reserved + 1
    await tx.query(
      `INSERT INTO send_reservation (idempotency_key, message_id, month_key, day_key, created_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [idempotencyKey, messageId, monthKey, dayKey, now],
    );
    // Keep the verification record this send was checked against.
    await tx.query(`UPDATE message SET status = 'sending', ${VERIFICATION_ASSIGNMENTS} WHERE id = $1`, [messageId, ...verificationParams(fresh)]);
    await audit(tx, 'owner', 'send.reserved', messageId, { by: owner, monthKey, dayKey, idempotencyKey });

    const thread = await this.#threadOf(tx, message);

    return {
      email: {
        from: message.fromAddress,
        to: message.toAddress,
        subject: message.subject,
        body: message.body,
        idempotencyKey,
        rfcMessageId: messageIdFor(idempotencyKey, message.fromAddress),
        ...(thread ? { inReplyTo: thread.inReplyTo, threadId: thread.threadId } : {}),
        ...(attachment ? { attachment } : {}),
      },
    };
  }

  /**
   * Earlier mail to the same recipient that this one continues: sent, in a Gmail thread, with exactly the
   * same subject (Gmail only threads on a matching subject). Their Message-IDs are the ones this sender
   * gave them, rebuilt from the send key. Nothing found means a new conversation; this never blocks a send.
   */
  async #threadOf(tx: Tx, message: MessageRecord): Promise<{ inReplyTo: string[]; threadId: string } | null> {
    const { rows } = await tx.query(
      `SELECT m.from_address, m.gmail_thread_id, r.idempotency_key
         FROM message m JOIN send_reservation r ON r.message_id = m.id
        WHERE address_key(m.to_address) = address_key($1) AND m.id <> $2 AND m.status = 'sent'
          AND m.subject = $3 AND coalesce(m.gmail_thread_id, '') <> '' AND m.sent_at IS NOT NULL
        ORDER BY m.sent_at ASC LIMIT 10`,
      [message.toAddress, message.id, message.subject],
    );

    if (rows.length === 0) return null;

    return {
      inReplyTo: rows.map((row) => messageIdFor(row.idempotency_key, row.from_address)),
      threadId: rows[rows.length - 1].gmail_thread_id,
    };
  }

  /**
   * The approved file's bytes, read inside the send transaction and hashed again; null when the message
   * has no file; 'mismatch' when anything differs from what was approved. The message row is locked, and
   * the database refuses any change of file while it is approved, so nothing can swap it before commit.
   */
  async #approvedAttachment(tx: Tx, message: MessageRecord, approvedSha256: string | null): Promise<OutgoingAttachment | null | 'mismatch'> {
    const file = message.attachment;
    const refuse = (why: string) => {
      this.#deps.logger.error('the stored attachment does not match the approved file; refusing to send', { messageId: message.id, why });

      return 'mismatch' as const;
    };

    if ((file?.sha256 ?? null) !== approvedSha256) return refuse('approval names another file');
    if (!file) return null;

    const row = (
      await tx.query('SELECT filename, size_bytes, content_sha256, content FROM message_attachment WHERE id = $1 AND message_id = $2', [file.id, message.id])
    ).rows[0];
    const bytes: Buffer | undefined = row?.content;

    if (!row || !Buffer.isBuffer(bytes)) return refuse('stored file missing');
    if (bytes.length !== file.size || row.filename !== file.filename || row.content_sha256 !== file.sha256) return refuse('stored details differ');
    if (sha256Hex(bytes) !== file.sha256) return refuse('stored bytes changed');
    if (!looksLikePdf(bytes)) return refuse('stored bytes are not a PDF');

    return { filename: row.filename, contentType: PDF_CONTENT_TYPE, content: bytes };
  }

  /**
   * Stop interrupted this send after its reservation and before Gmail was called. Recorded as
   * `unknown` (the contract's state for an interrupted send), keeping its reservation; the owner
   * marks it, and the detail says Gmail was never asked.
   */
  #notCalled(messageId: string): GmailResult {
    this.#deps.logger.warn('stopped before Gmail was called: marked unknown, not sent, never retried', { messageId });

    return { kind: 'ambiguous', code: 'stopped', detail: STOPPED_BEFORE_GMAIL_DETAIL };
  }

  /** Exactly one call. A timeout, an exception or a stop while waiting is ambiguous: it may have been sent. */
  async #callGmailOnce(messageId: string, email: OutgoingEmail): Promise<GmailResult> {
    const controller = new AbortController();
    const seconds = this.#deps.gmailTimeoutMs / 1000;
    const timedOut: GmailResult = { kind: 'ambiguous', code: 'timeout', detail: `the request timed out after ${seconds} seconds` };
    const stopped: GmailResult = { kind: 'ambiguous', code: 'stopped', detail: 'the sender was stopped before Gmail answered' };
    let gaveUp: GmailResult | null = null;
    let timer: NodeJS.Timeout | undefined;
    const giveUp = new Promise<GmailResult>((resolve) => {
      const stop = (result: GmailResult) => {
        if (gaveUp) return;
        gaveUp = result;
        controller.abort();
        resolve(result);
      };
      timer = setTimeout(() => stop(timedOut), this.#deps.gmailTimeoutMs);
      this.#gmailWaits.set(messageId, () => stop(stopped));
    });

    try {
      return await Promise.race([this.#deps.gmail.send(email, controller.signal), giveUp]);
    } catch (error) {
      if (gaveUp) return gaveUp;

      this.#deps.logger.warn('gmail call failed', { error: (error as Error).message });

      return { kind: 'ambiguous', code: 'connection_dropped', detail: 'the connection dropped' };
    } finally {
      clearTimeout(timer);
      this.#gmailWaits.delete(messageId);
    }
  }

  async #finish(messageId: string, result: GmailResult): Promise<SendOutcome> {
    try {
      return await withTx(this.#deps.db, 'system', async (tx) => {
        await this.#lock(tx, messageId);
        const reservation = (
          await tx.query("SELECT id FROM send_reservation WHERE message_id = $1 AND state = 'open' FOR UPDATE", [messageId])
        ).rows[0];
        const now = this.#deps.clock();

        // Start-up recovery already made it `unknown` (another process restarted while Gmail was being called).
        // Keep what Gmail said; the owner still decides, with the Gmail id to check against Sent.
        if (!reservation) return this.#recordLateResult(tx, messageId, result);

        if (result.kind === 'accepted') {
          await tx.query("UPDATE send_reservation SET state = 'accepted', closed_at = $2, provider_result = $3 WHERE id = $1", [
            reservation.id,
            now,
            result.messageId,
          ]);
          await tx.query(
            "UPDATE message SET status = 'sent', gmail_message_id = $2, gmail_thread_id = $3, sent_at = $4, result_code = NULL, result_detail = NULL WHERE id = $1",
            [messageId, result.messageId, result.threadId, now],
          );
          await audit(tx, 'system', 'send.accepted', messageId, { gmailMessageId: result.messageId, test: this.testMode });

          return { result: 'sent', gmailMessageId: result.messageId, gmailThreadId: result.threadId } as const;
        }

        if (result.kind === 'refused') {
          await tx.query("UPDATE send_reservation SET state = 'released', closed_at = $2, provider_result = $3 WHERE id = $1", [
            reservation.id,
            now,
            result.code,
          ]);
          await tx.query("UPDATE message SET status = 'failed', result_code = $2, result_detail = $3 WHERE id = $1", [
            messageId,
            result.code,
            result.detail,
          ]);
          await audit(tx, 'system', 'send.refused', messageId, { code: result.code, detail: result.detail });

          return { result: 'failed', code: result.code, detail: result.detail } as const;
        }

        // Ambiguous: keep the reservation; it counts against the cap until the owner decides.
        await tx.query("UPDATE send_reservation SET state = 'unknown', provider_result = $2 WHERE id = $1", [reservation.id, result.code]);
        await tx.query("UPDATE message SET status = 'unknown', result_code = $2, result_detail = $3 WHERE id = $1", [
          messageId,
          result.code,
          result.detail,
        ]);
        await audit(tx, 'system', 'send.unknown', messageId, { code: result.code, detail: result.detail });

        return { result: 'unknown', code: result.code, detail: result.detail } as const;
      });
    } catch (error) {
      // The message stays `sending`; start-up recovery turns it into `unknown`.
      // Log what Gmail said so an accepted message id is not lost even when it cannot be saved.
      this.#deps.logger.error('could not record the Gmail result', {
        messageId,
        gmailResult: result.kind,
        ...(result.kind === 'accepted' ? { gmailMessageId: result.messageId, gmailThreadId: result.threadId } : { reason: result.code }),
        error: (error as Error).message,
      });

      return { result: 'unknown', code: 'not_recorded', detail: 'the result could not be saved; restart the sender' };
    }
  }

  async #recordLateResult(tx: Tx, messageId: string, result: GmailResult): Promise<SendOutcome> {
    const message = await this.#lock(tx, messageId);
    let detail: string;

    if (result.kind === 'accepted') {
      detail = `Gmail accepted it (message id ${result.messageId}) after a restart had already marked it unknown`;

      if (message.status === 'unknown') {
        await tx.query(
          "UPDATE message SET gmail_message_id = $2, gmail_thread_id = $3, result_code = 'late_result', result_detail = $4 WHERE id = $1",
          [messageId, result.messageId, result.threadId, detail],
        );
      }
    } else {
      detail =
        result.kind === 'refused'
          ? `Gmail refused it (${result.code}: ${result.detail}) after a restart had already marked it unknown`
          : `Gmail gave no clear answer (${result.code}) after a restart had already marked it unknown`;

      if (message.status === 'unknown') {
        await tx.query("UPDATE message SET result_code = 'late_result', result_detail = $2 WHERE id = $1", [messageId, detail]);
      }
    }

    await audit(tx, 'system', 'send.late_result', messageId, {
      kind: result.kind,
      ...(result.kind === 'accepted' ? { gmailMessageId: result.messageId, gmailThreadId: result.threadId } : { code: result.code }),
      status: message.status,
    });
    this.#deps.logger.warn('Gmail answered after the send was marked unknown', { messageId, kind: result.kind });

    return { result: 'unknown', code: 'late_result', detail };
  }

  /** On start-up every `sending` message becomes `unknown`. Its reservation is kept. */
  async recoverInterruptedSends(): Promise<number> {
    const restartedAt = this.#deps.clock();

    return withTx(this.#deps.db, 'system', async (tx) => {
      const { rows } = await tx.query("SELECT id FROM message WHERE status = 'sending' ORDER BY id FOR UPDATE");

      for (const { id } of rows) {
        await tx.query("UPDATE send_reservation SET state = 'unknown', provider_result = 'restart' WHERE message_id = $1 AND state = 'open'", [id]);
        await tx.query("UPDATE message SET status = 'unknown', result_code = 'restart', result_detail = $2 WHERE id = $1", [
          id,
          restartedAt.toISOString(),
        ]);
        await audit(tx, 'system', 'send.recovered_unknown', id, { code: 'restart', restartedAt: restartedAt.toISOString() });
      }

      return rows.length;
    });
  }

  /** unknown -> sent | failed, owner only, after checking the Sent folder. */
  async resolveUnknown(
    messageId: string,
    outcome: 'sent' | 'failed',
    owner: string,
    options: { note?: string } = {},
  ): Promise<MessageRecord> {
    const note = (options.note ?? '').trim();

    if (note.length > 500 || /[\r\n]/.test(note)) throw new SenderError('invalid_input', 'The note must be one short line.');

    return withTx(this.#deps.db, 'owner', async (tx) => {
      const message = await this.#lock(tx, messageId);

      if (message.status !== 'unknown') throw new SenderError('invalid_state', 'Only an email with an unknown result can be resolved.');

      // Gmail answered with a message id (after a restart had already marked it unknown): it was accepted.
      if (outcome === 'failed' && message.gmailMessageId) {
        throw new SenderError(
          'invalid_state',
          `Gmail accepted this email (message id ${message.gmailMessageId}), so it cannot be marked as not sent. Find it in Gmail Sent and mark it as sent.`,
        );
      }

      const reservation = (
        await tx.query("SELECT id, created_at FROM send_reservation WHERE message_id = $1 AND state = 'unknown' FOR UPDATE", [messageId])
      ).rows[0];
      const now = this.#deps.clock();

      if (outcome === 'sent') {
        await tx.query("UPDATE send_reservation SET state = 'accepted', closed_at = $2, provider_result = 'owner' WHERE id = $1", [reservation.id, now]);
        await tx.query("UPDATE message SET status = 'sent', sent_at = $2 WHERE id = $1", [messageId, reservation.created_at]);
      } else {
        await tx.query("UPDATE send_reservation SET state = 'released', closed_at = $2, provider_result = 'owner' WHERE id = $1", [reservation.id, now]);
        await tx.query(
          "UPDATE message SET status = 'failed', result_code = 'owner_marked_not_sent', result_detail = NULL WHERE id = $1",
          [messageId],
        );
      }

      await audit(tx, 'owner', outcome === 'sent' ? 'send.resolved_sent' : 'send.resolved_failed', messageId, {
        by: owner,
        ...(note ? { note } : {}),
      });

      return this.#reload(tx, messageId);
    });
  }

  /** sent -> bounced | replied, recorded by hand. A bounce suppresses the address unless told not to. */
  async recordOutcome(
    messageId: string,
    outcome: 'bounced' | 'replied',
    owner: string,
    options: { suppress?: boolean; on?: string } = {},
  ): Promise<MessageRecord> {
    const on = options.on && /^\d{4}-\d{2}-\d{2}$/.test(options.on) ? options.on : undefined;

    return withTx(this.#deps.db, 'owner', async (tx) => {
      const message = await this.#lock(tx, messageId);

      if (message.status !== 'sent') throw new SenderError('invalid_state', 'Only a sent email can get a reply or bounce.');

      await tx.query('UPDATE message SET status = $2 WHERE id = $1', [messageId, outcome]);
      await audit(tx, 'owner', outcome === 'bounced' ? 'outcome.bounced' : 'outcome.replied', messageId, {
        by: owner,
        ...(on ? { on } : {}),
      });

      if (outcome === 'bounced' && options.suppress !== false) {
        const added = await tx.query(
          // ON CONFLICT without a target: an entry for any variant of the address already covers it.
          "INSERT INTO suppression (email, reason, source) VALUES ($1, 'bounce', $2) ON CONFLICT DO NOTHING",
          [message.toAddress, `message:${messageId}`],
        );

        if (added.rowCount) await audit(tx, 'owner', 'suppression.added', messageId, { by: owner, reason: 'bounce' });
      }

      return this.#reload(tx, messageId);
    });
  }

  // ------------------------------------------------------------------ controls

  async setSendingEnabled(enabled: boolean, owner: string): Promise<void> {
    await withTx(this.#deps.db, 'owner', async (tx) => {
      await tx.query('UPDATE settings SET sending_enabled = $1, sending_changed_at = $2, updated_at = now() WHERE id = 1', [
        enabled,
        this.#deps.clock(),
      ]);
      await audit(tx, 'owner', 'settings.sending_enabled', null, { by: owner, enabled });
    });
  }

  async setDailyLimit(limit: number, owner: string): Promise<void> {
    if (!Number.isInteger(limit) || limit < 1 || limit > DAILY_LIMIT_MAX) {
      throw new SenderError('invalid_input', `Enter a whole number from 1 to ${DAILY_LIMIT_MAX}.`);
    }

    await withTx(this.#deps.db, 'owner', async (tx) => {
      const before = (await tx.query('SELECT daily_limit FROM settings WHERE id = 1 FOR UPDATE')).rows[0].daily_limit;
      await tx.query('UPDATE settings SET daily_limit = $1, updated_at = now() WHERE id = 1', [limit]);
      await audit(tx, 'owner', 'settings.daily_limit', null, { by: owner, from: before, to: limit });
    });
  }

  async addSuppression(email: string, reason: SuppressionReason, owner: string, note?: string): Promise<void> {
    const address = normalizeAddress(email);

    if (!isSingleAddress(address)) throw new SenderError('invalid_input', 'Enter one email address.');
    if (!SUPPRESSION_REASONS.includes(reason)) throw new SenderError('invalid_input', 'Choose a reason.');

    await withTx(this.#deps.db, 'owner', async (tx) => {
      const added = await tx.query(
        "INSERT INTO suppression (email, reason, source, note) VALUES ($1, $2, 'owner', $3) ON CONFLICT DO NOTHING",
        [address, reason, note?.trim().slice(0, 500) || null],
      );

      if (added.rowCount) await audit(tx, 'owner', 'suppression.added', null, { by: owner, reason });
    });
  }

  /**
   * Removes the list entry covering this address (or a variant of it) and audits which entry
   * it was: the address as listed, its reason, source and when it was added. Returns that
   * entry, or null when nothing was listed (nothing is removed or audited).
   */
  async removeSuppression(
    email: string,
    owner: string,
    why: string,
  ): Promise<{ email: string; reason: SuppressionReason; source: string; createdAt: Date } | null> {
    const reason = why.trim();

    if (!reason) throw new SenderError('invalid_input', 'Give a reason for removing the address.');

    return withTx(this.#deps.db, 'owner', async (tx) => {
      const { rows } = await tx.query(
        'DELETE FROM suppression WHERE address_key(email) = address_key($1) RETURNING email, reason, source, created_at',
        [normalizeAddress(email)],
      );
      const removed = rows[0];

      if (!removed) return null;

      await audit(tx, 'owner', 'suppression.removed', null, {
        by: owner,
        reason: reason.slice(0, 500),
        email: removed.email,
        listedReason: removed.reason,
        listedSource: removed.source,
        listedAt: removed.created_at.toISOString(),
      });

      return { email: removed.email, reason: removed.reason, source: removed.source, createdAt: removed.created_at };
    });
  }

  // ------------------------------------------------------------------ CRM write-back

  /** Copies status to the CRM. Failures are retried with backoff and never change the sender's record. */
  async syncCrm(limit = 50): Promise<{ synced: number; failed: number }> {
    const now = this.#deps.clock();
    const { rows } = await this.#deps.db.query(
      `SELECT ${MESSAGE_COLUMNS}, crm_sync_next_at FROM message
        WHERE crm_synced_status IS DISTINCT FROM status AND (crm_sync_next_at IS NULL OR crm_sync_next_at <= $1)
        ORDER BY updated_at LIMIT $2`,
      [now, limit],
    );
    let synced = 0;
    let failed = 0;

    for (const row of rows) {
      const message = toMessage(row);

      try {
        await this.#deps.crm.writeStatus(message.crmMessageId, {
          senderStatus: message.status.toUpperCase() as CrmSenderStatus,
          sentAt: message.sentAt ? message.sentAt.toISOString() : null,
          gmailMessageId: message.gmailMessageId,
          gmailThreadId: message.gmailThreadId,
        });
        await this.#deps.db.query(
          `UPDATE message SET crm_synced_status = $2, crm_sync_attempts = 0, crm_sync_next_at = NULL, crm_sync_error = NULL
            WHERE id = $1`,
          [message.id, message.status],
        );
        synced += 1;
      } catch (error) {
        const attempts = message.crmSyncAttempts + 1;
        const delayMs = Math.min(30_000 * 2 ** (attempts - 1), 60 * 60 * 1000);
        await this.#deps.db.query(
          'UPDATE message SET crm_sync_attempts = $2, crm_sync_next_at = $3, crm_sync_error = $4 WHERE id = $1',
          [message.id, attempts, new Date(now.getTime() + delayMs), String((error as Error).message).slice(0, 300)],
        );
        failed += 1;
      }
    }

    return { synced, failed };
  }
}
