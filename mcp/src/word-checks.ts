// The fixed word checks on a draft, copied from app/src/ai/draft-checks.ts without the claim checks
// (claim-checks.ts). A blocker means the draft is not saved. A warning is saved with the draft's
// evidence, where the owner reads it before approving.
//
// This is not Knitting's sentence-by-sentence fact check: that is a Claude pass that runs only in
// the app. Over MCP the saved draft says "Fact check: not run for this text."
import { type Fact } from './facts.ts';

export type Evidence = { text: string };

const LINK = /\b(?:https?:\/\/|www\.|mailto:|ftp:\/\/|javascript:|data:)[^\s<>()[\]"'“”]*/gi;
const TLD = '(?:com|net|org|io|dev|ai|co|in|app|xyz|example|ru|cn|link|click|top|info|biz|me|ly|gg|sh|to|site|online|page)';
const HOST = `(?<![@\\w.-])(?:[a-z0-9-]+\\.)+${TLD}(?![\\w-])`;
const HOST_WITH_PATH = new RegExp(`${HOST}/[^\\s<>()\\["'“”]*`, 'gi');
// A bare address with any ending, in any alphabet, or an IPv4 address.
const ANY_HOST =
  /(?<![@\p{L}\p{M}\p{N}_.-])(?:[\p{L}\p{M}\p{N}-]+\.)+(?:xn--[a-z0-9-]+|\p{L}[\p{L}\p{M}]+)(?![\p{L}\p{M}\p{N}_-])/giu;
const IPV4 = /(?<![\p{L}\p{N}.])(?:\d{1,3}\.){3}\d{1,3}(?!\.?\d)/gu;
const TECHNOLOGY_NAMES = new Set([
  'asp.net', 'vb.net', 'ado.net', 'socket.io', 'node.js', 'next.js', 'nuxt.js', 'vue.js', 'react.js', 'express.js',
  'nest.js', 'd3.js', 'chart.js', 'three.js',
]);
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
    .filter((link) => !TECHNOLOGY_NAMES.has(link.split('/')[0] ?? ''));

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export type DraftChecks = { blockers: string[]; warnings: string[] };

export const checkDraft = ({
  subject,
  body,
  facts,
  evidence,
  unapprovedSkills,
  companyDomain,
  earlierContact = false,
}: {
  subject: string;
  body: string;
  // The approved facts the draft may rely on.
  facts: Fact[];
  evidence: Evidence[];
  unapprovedSkills: string[];
  companyDomain?: string;
  // True when an email to them is on record, so mentioning it is not invented.
  earlierContact?: boolean;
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
    blockers.push(`it had a link that is in none of your approved facts (${(strangeLinks[0] ?? '').slice(0, 80)})`);
  }

  const allowedAddresses = new Set(matches(approved, EMAIL).map((address) => address.toLowerCase()));

  if (matches(text, EMAIL).some((address) => !allowedAddresses.has(address.toLowerCase()))) {
    blockers.push('it had an email address that is in none of your approved facts');
  }

  const hostsIn = (value: string) => [...matches(value, ANY_HOST), ...matches(value, IPV4)].map(normalise);
  const approvedHosts = new Set(hostsIn(approved));
  const companyHost = normalise(companyDomain ?? '').split(/[/?#]/)[0] ?? '';
  const hosts = [...new Set(hostsIn(text.replace(LINK, ' ').replace(EMAIL, ' ')))].filter(
    (host) =>
      !TECHNOLOGY_NAMES.has(host) &&
      !approvedHosts.has(host) &&
      !(companyHost && (host === companyHost || host.endsWith(`.${companyHost}`))),
  );

  if (hosts.length > 0) warnings.push(`It names a web address you did not supply: ${hosts.slice(0, 3).join(', ')}.`);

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

  if (!earlierContact && FAMILIARITY.test(text)) warnings.push('It suggests earlier contact or a referral. Remove that unless it is true.');
  if (/\[[^\]\n]{1,40}\]|\{\{/.test(text)) warnings.push('It still has a placeholder in brackets.');

  return { blockers, warnings };
};
