// Quiet threads and follow-ups. Listing costs nothing; a follow-up is written only when the owner
// asks for that one, and it is an ordinary draft. Nothing here or elsewhere sends it.
import { readAll, readOne } from 'src/ai/crm';
import { createDraft, type DraftResult, isEditable } from 'src/ai/draft';
import { line } from 'src/ai/evidence';
import { mailboxBlocker } from 'src/ai/recipient';
import { FOLLOW_UP_PROMPT_VERSION, FOLLOW_UP_SYSTEM } from 'src/ai/prompts';
import { type AiContext, requireAi } from 'src/ai/run-task';
import { type CrmClient } from 'src/discovery/crm';

export const QUIET_AFTER_DAYS = 7;
// The first email and one follow-up.
const MOST_EMAILS = 2;

export type QuietThread = {
  contactMethodId: string;
  contact: string;
  subject: string;
  sentAt: string;
  daysQuiet: number;
  sentCount: number;
  draftId?: string;
  // Why no follow-up is offered.
  blocker?: string;
};

const MESSAGE = { subject: true, body: true, senderStatus: true, sentAt: true, contactMethodId: true, pipelineEntryId: true };

const find = async (client: CrmClient, now: Date) => {
  const sent = (await readAll(client, 'outreachMessages', MESSAGE, { senderStatus: { in: ['SENT', 'REPLIED', 'BOUNCED'] } })).filter(
    (message) => message.contactMethodId && message.sentAt,
  );
  const found: (QuietThread & { body: string; lastId: string })[] = [];

  for (const contactMethodId of new Set<string>(sent.map((message) => message.contactMethodId))) {
    const method = await readOne(client, 'contactMethod', contactMethodId, { name: true, personId: true });

    if (!method?.personId) continue;

    const methods = await readAll(client, 'contactMethods', { name: true }, { personId: { eq: method.personId } });
    const all = (
      await readAll(client, 'outreachMessages', MESSAGE, { contactMethodId: { in: methods.map((entry) => entry.id) } })
    ).sort((a, b) => String(b.sentAt ?? '').localeCompare(String(a.sentAt ?? '')));
    const gone = all.filter((message) => message.sentAt);
    const last = gone[0];

    if (!last || last.contactMethodId !== contactMethodId) continue;
    if (all.some((message) => ['REPLIED', 'BOUNCED'].includes(message.senderStatus))) continue;

    const daysQuiet = Math.floor((now.getTime() - Date.parse(last.sentAt)) / 86_400_000);

    if (daysQuiet < QUIET_AFTER_DAYS) continue;

    const entries = await readAll(client, 'campaignContacts', { stage: true, outcome: true }, { personId: { eq: method.personId } });
    const linked = all.map((message) => message.pipelineEntryId).filter(Boolean);

    if (linked.length) {
      entries.push(...(await readAll(client, 'campaignContacts', { stage: true, outcome: true }, { id: { in: linked } })));
    }

    const person = await readOne(client, 'person', method.personId, {
      name: { firstName: true, lastName: true },
      contactStatus: true,
    });

    // An answer, an opt out or a closed matter: nothing to chase.
    if (
      !person ||
      person.contactStatus === 'DO_NOT_CONTACT' ||
      entries.some((entry) => entry.stage === 'SUPPRESSED' || !['NONE', 'NO_RESPONSE', null, undefined].includes(entry.outcome)) ||
      (await mailboxBlocker(client, contactMethodId, method.name))
    ) {
      continue;
    }

    const waiting = all.find((message) => !message.sentAt && isEditable(message));

    // It may have gone out: another email now could be the second copy.
    const unsure = all.some((message) => ['SENDING', 'UNKNOWN'].includes(message.senderStatus));

    found.push({
      contactMethodId,
      contact: line([person.name?.firstName, person.name?.lastName].filter(Boolean).join(' '), 150) || 'Name not recorded',
      subject: line(last.subject),
      sentAt: last.sentAt,
      daysQuiet,
      sentCount: gone.length,
      body: last.body ?? '',
      lastId: last.id,
      draftId: waiting?.id,
      blocker: waiting
        ? 'There is already a draft to this person.'
        : unsure
          ? 'An email to this person may or may not have gone out. Check Gmail first.'
          : gone.length >= MOST_EMAILS
            ? 'You already followed up. Leave it there.'
            : undefined,
    });
  }

  return found.sort((a, b) => a.daysQuiet - b.daysQuiet);
};

export const quietThreads = async (client: CrmClient, now: Date): Promise<QuietThread[]> =>
  (await find(client, now)).map(({ body: _body, lastId: _lastId, ...thread }) => thread);

export const draftFollowUp = async (
  context: AiContext,
  { contactMethodId }: { contactMethodId: string },
): Promise<DraftResult> => {
  requireAi(context);

  const thread = (await find(context.client, context.now())).find((entry) => entry.contactMethodId === contactMethodId);

  if (!thread) throw new Error('This thread is not waiting for a follow-up.');
  if (thread.blocker) throw new Error(thread.blocker);

  return createDraft(
    context,
    { contactMethodId },
    {
      system: FOLLOW_UP_SYSTEM,
      promptVersion: FOLLOW_UP_PROMPT_VERSION,
      purpose: 'follow up on the earlier email, which has had no answer',
      earlierId: thread.lastId,
      subject: thread.subject,
      earlierBody: thread.body,
    },
  );
};
