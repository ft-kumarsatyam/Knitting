// Turns service data into view models. No rules are decided here: everything shown
// as a check is repeated by SenderService.send.
import { addressProblemShort, recordAddressProblemText } from '../core/address-proof.ts';
import { fileSizeText } from '../core/attachment.ts';
import type { Clock } from '../core/clock.ts';
import type { ResumeListing } from '../core/resume-folder.ts';
import { recipientOutcomeShort, recipientOutcomeText, type BlockingOutcome, type OutcomeMatch } from '../core/recipient-outcome.ts';
import type {
  ApprovalRecord,
  BlockReason,
  HistoryEvent,
  MessageRecord,
  QuotaSummary,
  SenderService,
  SenderSettings,
} from '../core/service.ts';
import { STOPPED_BEFORE_GMAIL_DETAIL, type GmailReadiness } from '../gmail/types.ts';
import {
  countHidden,
  extractLinks,
  istDate,
  istDateTime,
  istTime,
  istTimeSeconds,
  monthLabel,
  nextMonthStart,
  SUPPRESSION_WORDS,
  verificationWord,
  wordCount,
} from '../web/format.ts';
import type { Banner, Shell } from '../web/views/layout.ts';
import type { QueueModel, QueueRow } from '../web/views/queue.ts';
import type { AttachmentView, Check, ReviewModel, Step2, UnknownInfo } from '../web/views/review.ts';

export type CrmState = { reachable: true; readAt: Date } | { reachable: false; problem: 'unreachable' | 'missing' | 'invalid'; text: string } | null;

export type PageContext = {
  service: SenderService;
  clock: Clock;
  crmPublicUrl: string;
  fakeOutboxPath: string;
  gmailReadiness: () => Promise<GmailReadiness>;
};

export const shellFor = async (
  ctx: PageContext,
  csrf: string,
  title: string,
  current: Shell['current'],
  crumbs: Shell['crumbs'],
  frame: { embedded: boolean; path: string; shown?: string } = { embedded: false, path: '/' },
): Promise<Shell> => {
  const [settings, quota, messages] = await Promise.all([
    ctx.service.settings(),
    ctx.service.quotaSummary(),
    ctx.service.listMessages(),
  ]);

  return {
    title,
    current,
    crumbs,
    csrf,
    crmUrl: ctx.crmPublicUrl,
    embedded: frame.embedded,
    path: frame.path,
    shown: frame.shown,
    needsOwnerCount: messages.filter((m) => ['unknown', 'approved', 'pending_approval'].includes(m.status)).length,
    strip: {
      sendingEnabled: settings.sendingEnabled,
      monthRemaining: quota.remaining,
      todayRemaining: quota.todayRemaining,
      testMode: ctx.service.testMode,
      unknownCount: messages.filter((m) => m.status === 'unknown').length,
    },
  };
};

export const blockerText = (
  reason: BlockReason,
  extra: {
    verification?: string;
    suppression?: string;
    monthKey?: string;
    addressText?: string;
    problem?: string;
    outcome?: BlockingOutcome;
    match?: OutcomeMatch;
  } = {},
): string => {
  switch (reason) {
    case 'kill_switch':
      return 'Sending is off. Turn it on in Sending controls.';
    case 'gmail_not_ready':
      return 'Gmail is not connected.';
    case 'contact_not_valid':
      if (extra.addressText) return extra.addressText;
      if (extra.problem && extra.problem !== 'not_valid') return `The address cannot be sent to: ${addressProblemShort(extra.problem)}.`;

      return `The address is ${verificationWord(extra.verification ?? 'UNKNOWN').word}, not Valid. Verify it in Knitting first.`;
    case 'recipient_outcome':
      return extra.outcome
        ? recipientOutcomeText(extra.outcome, extra.match ?? 'address')
        : 'An opt-out or bounce is recorded on a pipeline entry for this recipient in Knitting.';
    case 'suppressed':
      return `The address is on the suppression list (${SUPPRESSION_WORDS[extra.suppression ?? ''] ?? 'listed'}).`;
    case 'monthly_cap':
      return `This month's limit is reached. Sending resumes on ${nextMonthStart(extra.monthKey ?? '2000-01')}.`;
    case 'daily_limit':
      return "Today's limit is reached. Sending resumes tomorrow at 00:00 IST. You can change the daily limit in Sending controls.";
    case 'crm_unreachable':
      return 'Knitting could not be read, so the draft cannot be compared with your approval.';
    case 'content_changed':
      return 'the draft changed in Knitting after you approved it';
    case 'attachment_mismatch':
      return 'The stored attachment does not match the file you approved. Remove or replace it, then approve again.';
    case 'approval_changed':
      return 'the approval changed since this page loaded';
    case 'draft_missing':
      return 'The draft was not found in Knitting.';
    case 'key_reused':
      return 'This send form was already used for another email.';
    case 'not_approved':
      return 'This email is not approved.';
    case 'stopping':
      return 'The sender is stopping. Nothing was sent. Start it again to send.';
  }
};

const historyText = (event: HistoryEvent, testMode: boolean): string => {
  const d = event.details as Record<string, any>;

  switch (event.action) {
    case 'message.opened':
      return `Opened for review (version ${d.draftVersion})`;
    case 'message.refreshed':
      return `Draft updated from Knitting (version ${d.draftVersion})`;
    case 'message.approved':
      return d.attachment ? `Approved version ${d.draftVersion} with ${d.attachment.filename}` : `Approved version ${d.draftVersion}`;
    case 'approval.voided':
      return d.reason === 'contact_not_valid'
        ? `Approval withdrawn: ${addressProblemShort(d.problem)}`
        : d.reason === 'recipient_outcome'
          ? `Approval withdrawn: ${recipientOutcomeShort(d.outcome)}`
          : d.reason === 'attachment_changed'
            ? 'Approval withdrawn: the attachment changed'
            : 'Approval withdrawn: draft changed in Knitting';
    case 'attachment.added':
      return `Attached ${d.file?.filename} (${fileSizeText(d.file?.size ?? 0)}, SHA-256 ${String(d.file?.sha256 ?? '').slice(0, 12)}…)`;
    case 'attachment.replaced':
      return `Replaced ${d.previous?.filename} with ${d.file?.filename} (${fileSizeText(d.file?.size ?? 0)}, SHA-256 ${String(d.file?.sha256 ?? '').slice(0, 12)}…)`;
    case 'attachment.removed':
      return `Removed the attachment ${d.previous?.filename}`;
    case 'approval.voided_by_restore':
      return 'Approval withdrawn: restored from a backup';
    case 'message.rejected':
      return d.reason ? `Rejected: ${d.reason}` : 'Rejected';
    case 'message.cancelled':
      return 'Cancelled';
    case 'send.reserved':
      return 'Send requested · checks passed';
    case 'send.blocked':
      return `Send blocked: ${blockerText(d.reason, { problem: d.problem, outcome: d.outcome, match: d.match })}`;
    case 'send.accepted':
      return d.test ?? testMode ? 'Accepted by the fake Gmail' : 'Gmail accepted';
    case 'send.refused':
      return `Gmail refused: ${d.detail}`;
    case 'send.unknown':
      return `Result unknown: ${d.detail}`;
    case 'send.recovered_unknown':
      return 'Result unknown: the sender stopped while sending';
    case 'send.late_result':
      return d.kind === 'accepted'
        ? `Gmail accepted it after the restart (message id ${d.gmailMessageId}); check Sent and mark it`
        : `Gmail answered after the restart (${d.kind}: ${d.code}); check Sent and mark it`;
    case 'send.resolved_sent':
      return 'Marked as sent by you';
    case 'send.resolved_failed':
      return 'Marked as not sent by you';
    case 'outcome.replied':
      return 'Reply recorded';
    case 'outcome.bounced':
      return 'Bounce recorded';
    case 'suppression.added':
      return 'Address added to suppression list';
    default:
      return event.action;
  }
};

/** "Checked by Hunter, 10 Mar 2026" from the CRM contact method, or "No verification record". */
export const verificationNote = (m: MessageRecord): string => {
  if (!m.contactVerificationProvider && !m.contactVerifiedAt) return 'No verification record';

  const by = `Checked by ${m.contactVerificationProvider ?? 'an unnamed check'}`;
  const when = m.contactVerifiedAt ? `, ${istDate(m.contactVerifiedAt)}` : '';
  const why = m.contactVerificationReason ? ` (${m.contactVerificationReason})` : '';

  return `${by}${when}${why}`;
};

export const unknownReason = (message: MessageRecord): string => {
  switch (message.resultCode) {
    case 'restart':
      return `the sender stopped while sending and restarted at ${message.resultDetail ? istTime(new Date(message.resultDetail)) : 'start-up'}`;
    case 'connection_dropped':
      return 'the connection dropped';
    default:
      return message.resultDetail ?? 'no clear answer';
  }
};

const failedText = (message: MessageRecord): string =>
  message.resultCode === 'owner_marked_not_sent'
    ? 'Not sent. You marked it as not sent. It does not count against your limit.'
    : `Not sent. Gmail refused it: ${message.resultDetail ?? message.resultCode ?? 'no reason given'}. It does not count against your limit.`;

/** Everything the review page and the send confirmation share. */
export type ReviewData = {
  message: MessageRecord;
  crm: CrmState;
  settings: SenderSettings;
  quota: QuotaSummary;
  gmail: GmailReadiness;
  suppression: { email: string; reason: string; createdAt: Date } | null;
  latestApproval: ApprovalRecord | null;
  lastVoided: ApprovalRecord | null;
  earlier: MessageRecord[];
  history: HistoryEvent[];
};

export const loadReviewData = async (ctx: PageContext, message: MessageRecord, crm: CrmState): Promise<ReviewData> => {
  const s = ctx.service;
  const [settings, quota, gmail, suppression, latestApproval, lastVoided, earlier, history] = await Promise.all([
    s.settings(),
    s.quotaSummary(),
    ctx.gmailReadiness(),
    s.suppressionFor(message.toAddress),
    s.latestApproval(message.id),
    s.lastVoidedApproval(message.id),
    s.earlierMessagesTo(message.toAddress, message.id),
    s.history(message.id),
  ]);

  return { message, crm, settings, quota, gmail, suppression, latestApproval, lastVoided, earlier, history };
};

/** M3: the opt-out or bounce found on the last CRM read, as one paragraph, or null. */
export const recipientOutcomeNote = (m: MessageRecord): string | null =>
  m.recipientOutcome ? recipientOutcomeText(m.recipientOutcome, m.recipientOutcomeMatch ?? 'address') : null;

const pipelineEntryUrl = (ctx: PageContext, entryId: string) =>
  `${ctx.crmPublicUrl.replace(/\/$/, '')}/object/campaignContact/${encodeURIComponent(entryId)}`;

/** Checks in DESIGN_SPEC 1.3.1 order, plus the send blockers (1.5.2) they imply. */
export const buildChecks = (ctx: PageContext, d: ReviewData): { checks: Check[]; blockers: string[]; warnings: string[] } => {
  const m = d.message;
  const checks: Check[] = [];
  const blockers: string[] = [];
  const warnings: string[] = [];
  const block = (check: Check, reason: BlockReason, extra = {}) => {
    checks.push(check);
    blockers.push(blockerText(reason, extra));
  };

  if (d.settings.sendingEnabled) checks.push({ label: 'Sending switch', result: 'ok', text: 'Sending is on' });
  else block({ label: 'Sending switch', result: 'blocked', text: 'Sending is off.', link: { href: '/controls', label: 'Turn it on in Sending controls.' } }, 'kill_switch');

  if (ctx.service.testMode) checks.push({ label: 'Gmail', result: 'ok', text: 'Fake Gmail (test mode)' });
  else if (d.gmail.ready) checks.push({ label: 'Gmail', result: 'ok', text: `Connected as ${d.gmail.fromAddress} · send only` });
  else block({ label: 'Gmail', result: 'blocked', text: 'Gmail is not connected.' }, 'gmail_not_ready');

  // CONTRACT 3a, on the copy refreshed from Knitting when this page loaded. Send checks it again on a fresh read.
  const addressText = recordAddressProblemText(m);

  if (!addressText) {
    checks.push({
      label: 'Recipient verified',
      result: 'ok',
      text: `Valid · ${m.contactVerificationProvider}${m.contactVerifiedAt ? `, ${istDate(m.contactVerifiedAt)}` : ''} · this exact address was checked`,
    });
  } else {
    block({ label: 'Recipient verified', result: 'blocked', text: addressText }, 'contact_not_valid', { addressText });
  }

  // M3, on the same read. Send reads it again.
  const outcomeText = recipientOutcomeNote(m);

  if (outcomeText) {
    block(
      {
        label: 'Opt-out or bounce in Knitting',
        result: 'blocked',
        text: outcomeText,
        ...(m.recipientOutcomeEntryId ? { link: { href: pipelineEntryUrl(ctx, m.recipientOutcomeEntryId), label: 'Open the pipeline entry in Knitting.' } } : {}),
      },
      'recipient_outcome',
      { outcome: m.recipientOutcome ?? undefined, match: m.recipientOutcomeMatch ?? undefined },
    );
  } else if (d.crm?.reachable) {
    checks.push({ label: 'Opt-out or bounce in Knitting', result: 'ok', text: 'No opt-out or bounce recorded for this person or address' });
  } else if (['draft', 'pending_approval', 'approved'].includes(m.status)) {
    checks.push({ label: 'Opt-out or bounce in Knitting', result: 'not_checked', text: 'Not checked: Knitting could not be read' });
  }

  if (!d.suppression) checks.push({ label: 'Suppression', result: 'ok', text: 'Not on the suppression list' });
  else
    block(
      {
        label: 'Suppression',
        result: 'blocked',
        text: `On the suppression list: ${SUPPRESSION_WORDS[d.suppression.reason] ?? d.suppression.reason}, ${istDate(d.suppression.createdAt)}.${
          d.suppression.email === m.toAddress ? '' : ` Listed as ${d.suppression.email} (same person: +tags and Gmail dots are ignored).`
        }`,
      },
      'suppressed',
      { suppression: d.suppression.reason },
    );

  if (m.attachment) {
    checks.push({
      label: 'Attachment',
      result: 'ok',
      text: `${m.attachment.filename} · ${fileSizeText(m.attachment.size)} · stored in the sender; its SHA-256 is part of the approval and is checked again at Send`,
    });
  }

  if (m.status === 'approved' && d.crm?.reachable) {
    checks.push({ label: 'Content matches approval', result: 'ok', text: 'Approved version matches Knitting' });
  } else if (m.status === 'pending_approval' && d.lastVoided?.voidReason === 'content changed') {
    checks.push({
      label: 'Content matches approval',
      result: 'blocked',
      text: lastVoidWasAttachment(d.history) ? 'The attachment changed after you approved it. Approve again.' : 'Changed in Knitting after you approved it. Approve again.',
    });
  } else if (m.status === 'pending_approval') {
    checks.push({ label: 'Content matches approval', result: 'not_checked', text: 'Not approved yet' });
  }

  if (d.crm?.reachable) checks.push({ label: 'Knitting reachable', result: 'ok', text: `Read from Knitting at ${istTime(d.crm.readAt)}` });
  else if (d.crm) {
    block({ label: 'Knitting reachable', result: 'blocked', text: d.crm.text }, 'crm_unreachable');
  }

  const q = d.quota;

  if (q.remaining > 0) checks.push({ label: 'Monthly limit', result: 'ok', text: `${q.remaining} of 400 left in ${monthLabel(q.monthKey)}` });
  else
    block(
      { label: 'Monthly limit', result: 'blocked', text: `Limit reached. Sending resumes on ${nextMonthStart(q.monthKey)} at 00:00 IST.` },
      'monthly_cap',
      { monthKey: q.monthKey },
    );

  if (q.todayRemaining > 0) checks.push({ label: 'Daily pace', result: 'ok', text: `${q.todayRemaining} of ${q.dailyLimit} left today` });
  else block({ label: 'Daily pace', result: 'blocked', text: "Today's limit reached. Sending resumes tomorrow at 00:00 IST." }, 'daily_limit');

  if (d.earlier.length === 0) checks.push({ label: 'Earlier contact', result: 'ok', text: 'No earlier email to this person or address' });
  else {
    const lines = d.earlier
      .slice(0, 3)
      .map((e) => `Emailed before: “${e.subject}” on ${istDate(e.sentAt ?? e.createdAt)} (${e.status}).`);
    const text = lines.join(' ') + (d.earlier.length > 3 ? ` +${d.earlier.length - 3} more` : '');
    checks.push({ label: 'Earlier contact', result: 'warning', text });
    warnings.push(text);
  }

  const hidden = countHidden(m.subject) + countHidden(m.body);

  if (hidden === 0) checks.push({ label: 'Hidden characters', result: 'ok', text: 'No hidden characters' });
  else {
    const text = `${hidden} hidden characters, marked in the text.`;
    checks.push({ label: 'Hidden characters', result: 'warning', text });
    warnings.push(text);
  }

  return { checks, blockers, warnings };
};

/** The last withdrawal was the owner's own change of file (not a Knitting edit). */
const lastVoidWasAttachment = (history: HistoryEvent[]): boolean =>
  (history.filter((e) => e.action === 'approval.voided').at(-1)?.details as { reason?: string } | undefined)?.reason === 'attachment_changed';

/** The file as the review page and the send confirmation show it. */
export const attachmentView = (m: MessageRecord): AttachmentView | null =>
  m.attachment ? { filename: m.attachment.filename, sizeText: fileSizeText(m.attachment.size), sha256: m.attachment.sha256, href: `/messages/${m.id}/attachment` } : null;

const eventAt = (history: HistoryEvent[], action: string): Date | null => history.filter((e) => e.action === action).at(-1)?.at ?? null;

export const reviewModel = (ctx: PageContext, shell: Shell, d: ReviewData, notice: string | null, resume: ResumeListing | null = null): ReviewModel => {
  const m = d.message;
  const now = ctx.clock();
  const { checks, blockers } = buildChecks(ctx, d);
  const approvedLine = d.latestApproval
    ? `Approved by you on ${istDate(d.latestApproval.approvedAt)} at ${istTime(d.latestApproval.approvedAt)} IST · version ${m.draftVersion}`
    : 'Approved';
  const banners: Banner[] = [];

  if (ctx.service.testMode) banners.push({ tone: 'neutral', title: 'Test mode.', text: 'Emails go to a fake Gmail and never leave this computer.' });

  if (m.status === 'pending_approval' && d.lastVoided?.voidReason === 'content changed') {
    banners.push(
      lastVoidWasAttachment(d.history)
        ? {
            tone: 'warning',
            title: 'The attachment changed after you approved it.',
            text: 'Your approval was withdrawn. Open the file to check it, then approve again.',
          }
        : {
            tone: 'warning',
            title: 'This draft changed after you approved it.',
            text: 'Your approval was withdrawn. Read the new version and approve again.',
          },
    );
  }

  if (d.crm && !d.crm.reachable) {
    banners.push({
      tone: 'warning',
      title: d.crm.problem === 'unreachable' ? 'Could not reach Knitting.' : 'Knitting returned a draft the sender cannot use.',
      text:
        d.crm.problem === 'unreachable'
          ? `Showing the copy saved at ${istTime(m.updatedAt)}. Approving and sending are unavailable until Knitting can be read.`
          : d.crm.text,
    });
  }

  if (!d.settings.sendingEnabled) banners.push({ tone: 'neutral', title: 'Sending is off.', text: 'Nothing can be sent, even approved emails.' });
  if (!ctx.service.testMode && !d.gmail.ready) {
    banners.push({ tone: 'neutral', title: 'Gmail is not connected.', text: 'Connecting a mailbox is an owner task. See OWNER_TASKS.md.' });
  }

  let step1: ReviewModel['step1'];

  switch (m.status) {
    case 'draft':
    case 'pending_approval':
      step1 = {
        text: 'Read the email, then approve this exact version.',
        approve: true,
        approveDisabledReason:
          m.subject.trim() === '' || m.body.trim() === ''
            ? 'Add a subject and body in Knitting first.'
            : d.crm && !d.crm.reachable
              ? 'Knitting must be reachable to approve.'
              : (recordAddressProblemText(m) ?? recipientOutcomeNote(m)),
      };
      break;
    case 'rejected': {
      const event = d.history.filter((e) => e.action === 'message.rejected').at(-1);
      const reason = (event?.details as { reason?: string } | undefined)?.reason;
      step1 = { text: `Rejected by you on ${istDate(event?.at ?? m.updatedAt)}.${reason ? ` Reason: ${reason}` : ''}`, approve: false, approveDisabledReason: null };
      break;
    }
    case 'cancelled':
      step1 = { text: `Cancelled by you on ${istDate(eventAt(d.history, 'message.cancelled') ?? m.updatedAt)}. It will not be sent.`, approve: false, approveDisabledReason: null };
      break;
    default:
      step1 = { text: `✓ ${approvedLine}`, approve: false, approveDisabledReason: null };
  }

  let step2: Step2;
  const sentAt = m.sentAt ?? m.updatedAt;

  switch (m.status) {
    case 'draft':
    case 'pending_approval':
      step2 = { kind: 'approve_first' };
      break;
    case 'approved':
      step2 = { kind: 'send', enabled: blockers.length === 0, blockers };
      break;
    case 'sending':
      step2 = { kind: 'text', text: 'Sending… Do not press Send again.', reload: true };
      break;
    case 'sent':
      step2 = {
        kind: 'text',
        text: ctx.service.testMode
          ? `Accepted by the fake Gmail on ${istDate(sentAt)} at ${istTime(sentAt)} IST. No real email was sent.`
          : `Sent on ${istDate(sentAt)} at ${istTime(sentAt)} IST. Gmail accepted it.`,
      };
      break;
    case 'failed':
      step2 = { kind: 'text', text: failedText(m) };
      break;
    case 'unknown':
      step2 = { kind: 'unknown' };
      break;
    case 'bounced':
      step2 = { kind: 'text', text: `Sent on ${istDate(sentAt)}. Bounce recorded on ${istDate(eventAt(d.history, 'outcome.bounced') ?? m.updatedAt)}.` };
      break;
    case 'replied':
      step2 = { kind: 'text', text: `Sent on ${istDate(sentAt)}. Reply recorded on ${istDate(eventAt(d.history, 'outcome.replied') ?? m.updatedAt)}.` };
      break;
    default:
      step2 = { kind: 'hidden' };
  }

  let unknown: UnknownInfo | null = null;

  if (m.status === 'unknown') {
    const attempt = eventAt(d.history, 'send.reserved') ?? m.updatedAt;
    const minutes = Math.max(0, Math.floor((now.getTime() - attempt.getTime()) / 60_000));
    const windowEnd = new Date(attempt.getTime() + 15 * 60_000);
    unknown = {
      attemptAt: `${istDate(attempt)} at ${istTime(attempt)} IST`,
      reason: unknownReason(m),
      gmailNotAsked: m.resultCode === 'stopped' && m.resultDetail === STOPPED_BEFORE_GMAIL_DETAIL,
      from: m.fromAddress,
      to: m.toAddress,
      subject: m.subject,
      windowText: `between ${istTime(attempt)} and ${istTime(windowEnd)} IST`,
      minutes,
      waitUntil: minutes < 15 ? istTime(windowEnd) : null,
      gmailMessageId: m.gmailMessageId,
      gmailLink: ctx.service.testMode
        ? null
        : `https://mail.google.com/mail/?authuser=${encodeURIComponent(m.fromAddress)}#search/${encodeURIComponent(`in:sent to:${m.toAddress}`)}`,
      fakeLogPath: ctx.service.testMode ? ctx.fakeOutboxPath : null,
    };
  }

  const technical: [string, string][] = [
    ['Content hash', m.contentHash],
    ['Draft version', String(m.draftVersion)],
    ...(d.latestApproval && !d.latestApproval.voidedAt ? [['Approved hash', d.latestApproval.contentHash] as [string, string]] : []),
    ...(m.attachment ? [['Attachment SHA-256', m.attachment.sha256] as [string, string]] : []),
    ...(d.latestApproval?.approvedAttachmentSha256 && !d.latestApproval.voidedAt
      ? [['Approved attachment SHA-256', d.latestApproval.approvedAttachmentSha256] as [string, string]]
      : []),
    ['Knitting record', m.crmMessageId],
    ...(m.promptVersion ? [['Prompt version', m.promptVersion] as [string, string]] : []),
    ...(m.model ? [['Model', m.model] as [string, string]] : []),
    ...(m.gmailMessageId ? [['Gmail message ID', m.gmailMessageId] as [string, string]] : []),
    ...(m.gmailThreadId ? [['Gmail thread ID', m.gmailThreadId] as [string, string]] : []),
  ];

  const history = d.history.map((event) => ({
    at: istDateTime(event.at),
    actor: event.actor === 'owner' ? 'You' : 'Sender',
    text: historyText(event, ctx.service.testMode),
  }));

  if (m.crmSyncError) history.push({ at: istDateTime(m.updatedAt), actor: 'Sender', text: 'Status copy to Knitting failed, retrying' });

  return {
    shell,
    notice,
    banners,
    id: m.id,
    title: m.personName ?? m.toAddress,
    subtitle: [m.personName ? m.toAddress : '', `Version ${m.draftVersion}`].filter(Boolean),
    status: m.status,
    from: ctx.service.testMode ? `${m.fromAddress} (test mode)` : m.fromAddress,
    to: m.toAddress,
    verification: m.contactVerification,
    verificationNote: verificationNote(m),
    subject: m.subject,
    body: m.body,
    links: extractLinks(m.body),
    words: wordCount(m.body),
    editUrl: `${ctx.crmPublicUrl.replace(/\/$/, '')}/object/outreachMessage/${encodeURIComponent(m.crmMessageId)}`,
    contentHash: m.contentHash,
    attachment: attachmentView(m),
    attachmentForm: ['draft', 'pending_approval', 'approved'].includes(m.status) ? { withdraws: m.status === 'approved' } : null,
    resumePicker: resume
      ? {
          unreadable: resume.unreadable,
          options: resume.files.map((file) => ({ name: file.name, label: `${file.name} · ${fileSizeText(file.size)} · ${istDateTime(file.modified)}` })),
        }
      : null,
    step1,
    step2,
    checks,
    checkedAt: istTimeSeconds(now),
    limits: {
      monthLabel: monthLabel(d.quota.monthKey),
      used: d.quota.accepted + d.quota.reserved,
      left: d.quota.remaining,
      waiting: d.quota.reserved,
      todayUsed: d.quota.todayUsed,
      pace: d.quota.dailyLimit,
      todayLeft: d.quota.todayRemaining,
      nextMonth: nextMonthStart(d.quota.monthKey),
    },
    more: {
      reject: m.status === 'pending_approval',
      cancel: m.status === 'pending_approval' || m.status === 'approved',
      reply: m.status === 'sent',
      bounce: m.status === 'sent',
    },
    unknown,
    approvedVersion:
      m.status === 'pending_approval' && d.lastVoided?.approvedSubject != null
        ? { subject: d.lastVoided.approvedSubject, body: d.lastVoided.approvedBody ?? '' }
        : null,
    factsUsed: m.factsUsed,
    evidence: m.evidence,
    history,
    technical,
  };
};

export const queueModel = (
  ctx: PageContext,
  shell: Shell,
  messages: MessageRecord[],
  crmDrafts: { id: string; subject: string; to: string; verification: string; personName: string | null }[] | null,
): QueueModel => {
  const now = ctx.clock().getTime();
  const row = (m: MessageRecord): QueueRow => ({
    href: `/messages/${m.id}`,
    status: m.status,
    recipient: m.personName ?? m.toAddress,
    address: m.toAddress,
    subject: m.subject,
    verification: m.contactVerification,
    updated: ['unknown', 'sending'].includes(m.status) ? istDateTime(m.updatedAt) : istDate(m.updatedAt),
  });
  const byOldest = (a: MessageRecord, b: MessageRecord) => a.updatedAt.getTime() - b.updatedAt.getTime();
  const known = new Set(messages.map((m) => m.crmMessageId));
  const unopened: QueueRow[] = (crmDrafts ?? [])
    .filter((draft) => !known.has(draft.id))
    .map((draft) => ({
      href: `/review?crm=${encodeURIComponent(draft.id)}`,
      status: 'draft' as const,
      recipient: draft.personName ?? draft.to,
      address: draft.to,
      subject: draft.subject,
      verification: draft.verification,
      updated: 'Not opened yet',
    }));

  return {
    shell,
    crmDraftsUrl: `${ctx.crmPublicUrl.replace(/\/$/, '')}/objects/outreachMessages`,
    banners: [
      ...(ctx.service.testMode ? [{ tone: 'neutral' as const, title: 'Test mode.', text: 'Emails go to a fake Gmail and never leave this computer.' }] : []),
      ...(crmDrafts === null
        ? [
            {
              tone: 'warning' as const,
              title: `Could not reach Knitting at ${istTime(ctx.clock())}, so new drafts may be missing.`,
              text: 'Emails already in the sender are listed below.',
            },
          ]
        : []),
    ],
    sections: [
      { id: 'unknown', title: 'Check Gmail first', rows: messages.filter((m) => m.status === 'unknown').sort(byOldest).map(row) },
      { id: 'approved', title: 'Approved, not sent', rows: messages.filter((m) => m.status === 'approved' || m.status === 'sending').sort(byOldest).map(row) },
      {
        id: 'waiting',
        title: 'Waiting for review',
        rows: [...messages.filter((m) => m.status === 'pending_approval' || m.status === 'draft').sort(byOldest).map(row), ...unopened],
      },
      {
        id: 'finished',
        title: 'Finished in the last 7 days',
        rows: messages
          .filter((m) => ['sent', 'failed', 'rejected', 'cancelled', 'bounced', 'replied'].includes(m.status))
          .filter((m) => now - m.updatedAt.getTime() < 7 * 24 * 60 * 60 * 1000)
          .map(row),
      },
    ],
  };
};
