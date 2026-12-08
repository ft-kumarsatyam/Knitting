// Checks on what Claude wrote, whatever it was told or tricked into. A blocked draft is not saved.
// A warning is saved with the draft's evidence, where the owner reads it before approving.
import { type Evidence } from 'src/ai/evidence';
import { type Fact } from 'src/ai/facts';

const LINK = /\b(?:https?:\/\/|www\.|mailto:|ftp:\/\/|javascript:|data:)[^\s<>()[\]"'“”]*/gi;
const TLD = '(?:com|net|org|io|dev|ai|co|in|app|xyz|example|ru|cn|link|click|top|info|biz|me|ly|gg|sh|to|site|online|page)';
const HOST = `(?<![@\\w.-])(?:[a-z0-9-]+\\.)+${TLD}(?![\\w-])`;
const HOST_WITH_PATH = new RegExp(`${HOST}/[^\\s<>()\\["'“”]*`, 'gi');
const BARE_HOST = new RegExp(`${HOST}(?!/)`, 'gi');
const TECHNOLOGY_NAMES = new Set(['asp.net', 'vb.net', 'ado.net', 'socket.io']);
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const NUMBER = /(?<![A-Za-z\d])\d+(?:[.,]\d+)*(?!\d)(?![ -]?min)/gi;
const FAMILIARITY =
  /\b(as (we )?(discussed|mentioned)|following up|great (to )?(chat|chatting|meeting|speaking)|(nice|good|great) (meeting|talking|to reconnect)|referred me|suggested (that )?i (reach|write|contact)|our (last )?(conversation|call|chat))\b/i;

const normalise = (link: string) =>
  link
    .toLowerCase()
    .replace(/[.,;:!?]+$/, '')
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/+$/, '');

const matches = (text: string, pattern: RegExp) => text.match(pattern) ?? [];

const linksIn = (text: string) =>
  [...matches(text, LINK), ...matches(text.replace(LINK, ' '), HOST_WITH_PATH)]
    .map(normalise)
    .filter((link) => !TECHNOLOGY_NAMES.has(link.split('/')[0]));

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export type DraftChecks = { blockers: string[]; warnings: string[] };

export const checkDraft = ({
  subject,
  body,
  facts,
  evidence,
  unapprovedSkills,
  companyDomain,
}: {
  subject: string;
  body: string;
  // The facts that were in the prompt: approved, and not removed by the owner.
  facts: Fact[];
  evidence: Evidence[];
  unapprovedSkills: string[];
  companyDomain?: string;
}): DraftChecks => {
  const blockers: string[] = [];
  const warnings: string[] = [];
  const text = `${subject}\n${body}`;
  const approved = facts.map((fact) => fact.text).join('\n');
  const supplied = `${approved}\n${evidence.map((item) => item.text).join('\n')}`;

  if (!subject.trim() || !body.trim()) blockers.push('the subject or body was empty');
  if (subject.length > 200 || body.length > 4000) blockers.push('it was far too long');
  if (/^\s*(re|fwd?|aw)\s*:/i.test(subject)) blockers.push('the subject pretended to be a reply or a forward');

  const allowedLinks = new Set(linksIn(approved));
  const strangeLinks = linksIn(text).filter((link) => !allowedLinks.has(link));

  if (strangeLinks.length > 0) {
    blockers.push(`it had a link that is in none of your approved facts (${strangeLinks[0].slice(0, 80)})`);
  }

  const allowedAddresses = new Set(matches(approved, EMAIL).map((address) => address.toLowerCase()));

  if (matches(text, EMAIL).some((address) => !allowedAddresses.has(address.toLowerCase()))) {
    blockers.push('it had an email address that is in none of your approved facts');
  }

  const hosts = matches(text.replace(LINK, ' ').replace(EMAIL, ' '), BARE_HOST)
    .map(normalise)
    .filter(
      (host) =>
        !TECHNOLOGY_NAMES.has(host) &&
        !approved.toLowerCase().includes(host) &&
        !(companyDomain ?? '').toLowerCase().includes(host),
    );

  if (hosts.length > 0) warnings.push(`It names a web address you did not supply: ${hosts[0]}.`);

  const knownNumbers = new Set(matches(supplied, NUMBER));
  const newNumbers = [...new Set(matches(text.replace(LINK, ' '), NUMBER))].filter((number) => !knownNumbers.has(number));

  if (newNumbers.length > 0) {
    warnings.push(`Check these numbers, which are in no fact or evidence: ${newNumbers.slice(0, 5).join(', ')}.`);
  }

  const named = unapprovedSkills.filter((skill) =>
    new RegExp(`(?<![A-Za-z0-9])${escape(skill)}(?![A-Za-z0-9+#])`, 'i').test(text),
  );

  if (named.length > 0) {
    warnings.push(`It mentions skills you have not approved or removed: ${named.slice(0, 5).join(', ')}. Check what it claims.`);
  }

  if (FAMILIARITY.test(text)) warnings.push('It suggests earlier contact or a referral. Remove that unless it is true.');
  if (/\[[^\]\n]{1,40}\]|\{\{/.test(text)) warnings.push('It still has a placeholder in brackets.');

  return { blockers, warnings };
};
