// Replies to a cold job-seeker email. Invented to look like real ones, with the label I think is
// right. The owner has not checked these: replace or confirm them with real replies from the CRM
// (see docs/EVALS.md), then set labels to "owner".
import { type GoldenSet } from 'src/ai/evals/run';
import { REPLY_CLASSES, REPLY_TASK } from 'src/ai/evals/tasks';

type Label = (typeof REPLY_CLASSES)[number];

const rows: [Label, string, string?][] = [
  ['POSITIVE_REPLY', 'Thanks for reaching out, Asha. Your background looks interesting and we are growing the backend team. Happy to learn more.'],
  ['POSITIVE_REPLY', 'Hi! Love the work on the realtime pipeline. Could you send over your resume?'],
  ['POSITIVE_REPLY', 'This is exactly the kind of profile we want. Let us keep talking.'],
  ['POSITIVE_REPLY', 'Sounds great, I am interested in hearing more about what you have built with LLM tooling.'],
  ['POSITIVE_REPLY', 'Unfortunately I cannot talk this week, but yes, we are interested. Ping me again on Monday.', 'Hard: "unfortunately" with a yes.'],

  ['NEUTRAL_REPLY', 'Thanks for your note. I have passed it along to our recruiting team.'],
  ['NEUTRAL_REPLY', 'Got your email, thanks. We will keep your details on file.'],
  ['NEUTRAL_REPLY', 'Thank you for your interest in Acme. We received your message.'],
  ['NEUTRAL_REPLY', 'Appreciate you writing. We are heads down on a launch this month and will circle back when things calm down.'],

  ['REJECTION', 'Thanks, but we are not hiring for that role right now.'],
  ['REJECTION', 'Unfortunately we have decided to move forward with other candidates.'],
  ['REJECTION', 'We filled the position last week, sorry.'],
  ['REJECTION', 'We do not hire engineers outside the US, so I do not think this would work.'],
  ['REJECTION', 'We are not hiring now, but feel free to reach out again in the spring.', 'Hard: a polite no that invites a later email, not an opt-out.'],

  ['REFERRAL', 'I am not the right person, but you should talk to Priya Nair, our head of engineering. I have cc\'d her.'],
  ['REFERRAL', 'Could you send this to our jobs team? Ask for Marco, he handles backend hiring.'],
  ['REFERRAL', 'I would forward this to our CTO. His name is Dev Rao.'],
  ['REFERRAL', 'Try reaching out to Lee in platform engineering, he is hiring.'],

  ['INTERVIEW', 'Can we set up a 30 minute call this Thursday or Friday?'],
  ['INTERVIEW', 'Please pick a time for a technical screen using my scheduling link.'],
  ['INTERVIEW', 'We would like to invite you for a first-round interview next week. What is your availability?'],
  ['INTERVIEW', 'Can you do a quick intro call tomorrow at 3pm IST?'],

  ['OPT_OUT', 'Please remove me from your list and do not email me again.'],
  ['OPT_OUT', 'Unsubscribe.'],
  ['OPT_OUT', 'I do not want any more messages from you. Stop contacting me.'],
  ['OPT_OUT', 'This is unsolicited. Take me off whatever list you have me on.'],
  ['OPT_OUT', 'Not interested, please do not write again.', 'Hard: starts like a rejection but asks for no more contact.'],

  ['BOUNCED', 'Mail Delivery Subsystem: Address not found. Your message was not delivered because the address could not be found, or is unable to receive mail.'],
  ['BOUNCED', 'Delivery Status Notification (Failure). 550 5.1.1 The email account that you tried to reach does not exist.'],
  ['BOUNCED', 'Undeliverable: Backend engineer enquiry. Your message did not reach the recipient.'],
  ['BOUNCED', 'MAILER-DAEMON: This is the mail system at host mx.example. I am sorry to have to inform you that your message could not be delivered to one or more recipients.'],

  ['UNCLEAR', 'ok'],
  ['UNCLEAR', 'Who is this?'],
  ['UNCLEAR', 'Sent from my iPhone'],
  ['UNCLEAR', 'Out of office until 14 December with limited access to email. For urgent matters contact the front desk.', 'An automatic reply, not an answer from a person (a later phase adds a class for it).'],
];

export const REPLY_SET: GoldenSet<Label> = {
  id: 'replies',
  task: REPLY_TASK,
  labels: 'draft',
  origin: 'synthetic',
  cases: rows.map(([label, reply, note], index) => ({
    id: `reply-${String(index + 1).padStart(2, '0')}`,
    input: { reply },
    label,
    ...(note ? { note } : {}),
  })),
};
