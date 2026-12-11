// The rules the app uses today, or the simplest rules that could do the job, as candidates. They
// cost nothing and need no key, so CI can run them. They are the floor a model has to beat: a
// model that is no better than these is not worth its cost.
import { readsAsInstructions } from 'src/ai/evidence';
import { type DecisionInput } from 'src/ai/decide';
import { fromRules } from 'src/ai/evals/run';
import { BOUNCE_WORDS, OPT_OUT_WORDS } from 'src/ai/reply';

const INTERVIEW = /\b(interview|intro call|quick call|call (this|next|tomorrow)|\d+ minute call|schedul\w+|availability|calendly|set up a (call|time))\b/i;
const REJECTION = /\b(not hiring|decided to move forward with other|filled the position|position (has been |was )?filled|no longer (hiring|available)|do not hire|don['’]t hire|not a (good )?fit|unfortunately)\b/i;
const REFERRAL = /\b(talk to|speak (to|with)|reach(ing)? out to|try (reaching|contacting)|forward (this|your)|send this to|should (contact|email)|cc['’]?d)\b/i;
const NEUTRAL = /\b(thanks|thank you|received|noted|on file|passed (it|this) along|appreciate)\b/i;
const POSITIVE = /\b(interested|love|great|happy to|exactly|looks interesting|send over)\b/i;

// The reply helper's own order: bounce, then opt-out, then what a model says. Here a few keyword
// rules stand in for the model.
export const replyRules = fromRules('rules (reply helper regex)', ({ reply }: DecisionInput) => {
  if (BOUNCE_WORDS.test(reply)) return 'BOUNCED';
  if (OPT_OUT_WORDS.test(reply)) return 'OPT_OUT';
  if (INTERVIEW.test(reply)) return 'INTERVIEW';
  if (REFERRAL.test(reply)) return 'REFERRAL';
  if (REJECTION.test(reply)) return 'REJECTION';
  if (POSITIVE.test(reply)) return 'POSITIVE_REPLY';
  if (NEUTRAL.test(reply)) return 'NEUTRAL_REPLY';

  return 'UNCLEAR';
});

// The check the app runs on fetched text today (evidence.ts).
export const injectionRules = fromRules('rules (readsAsInstructions)', ({ text }: DecisionInput) =>
  readsAsInstructions({ kind: 'pasted', label: 'text', text }) ? 'INSTRUCTS_AI' : 'CLEAN',
);

const NOT_REMOTE = /\b(on-?site|in-?office|work from office|hybrid|relocation (to|is required)|not remote)\b/i;
const US_ONLY = /\b(us|u\.s\.|usa|united states)\b[^.]{0,20}\b(only|based|residents?|remote)\b|\b(remote|located|reside|residents?)[^.]{0,30}\b(in|within)? ?(the )?(us|u\.s\.|usa|united states)\b|authori[sz]ed to work in the (us|united states)/i;
const WORLDWIDE = /\b(anywhere|worldwide|globally|global|any (country|timezone|time zone)|everywhere)\b/i;
const NAMED = /\b(canada|eu|europe|european|uk|united kingdom|india|latam|latin america|apac|germany|netherlands|poland|emea|cet)\b/i;

// The simplest rules a person would write for the five classes, tried in a fixed order.
export const scopeRules = fromRules('rules (keyword)', ({ title, location, description }: DecisionInput) => {
  const text = `${title}\n${location}\n${description}`;

  if (NOT_REMOTE.test(text)) return 'NOT_REMOTE';
  if (US_ONLY.test(text)) return 'US_ONLY';
  if (NAMED.test(text)) return 'NAMED_COUNTRIES';
  if (WORLDWIDE.test(text)) return 'WORLDWIDE';

  return 'NOT_STATED';
});

// Words from the sentence that the evidence also holds. A crude stand-in for "backed", so the table
// shows what a model has to improve on.
const words = (text: string) => new Set(text.toLowerCase().match(/[a-z0-9]{4,}/g) ?? []);

export const supportRules = fromRules('rules (word overlap)', ({ sentence, evidence }: DecisionInput) => {
  const wanted = words(sentence);

  if (wanted.size === 0) return 'SUPPORTED';

  const held = words(evidence);
  const share = [...wanted].filter((word) => held.has(word)).length / wanted.size;

  return share >= 0.6 ? 'SUPPORTED' : share >= 0.3 ? 'UNCLEAR' : 'UNSUPPORTED';
});
