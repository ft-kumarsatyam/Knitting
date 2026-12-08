// Funding news from RSS. Only the headline, link, date and a short snippet are kept.
// Written from the RSS 2.0 format; never run against the live feeds.
import { type Fetcher, SourceError } from 'src/discovery/http/fetcher';
import {
  cleanLine,
  decodeEntities,
  htmlToText,
  MAX_PAGE_CHARACTERS,
  toIsoDate,
  truncate,
  xmlElements,
} from 'src/discovery/text';
import { type Candidate, type FeedKind } from 'src/discovery/types';
import { webLink } from 'src/discovery/urls';

export const FEEDS: Record<FeedKind, { name: string; url: string }> = {
  ENTRACKR: { name: 'Entrackr', url: 'https://entrackr.com/rss' },
  INC42: { name: 'Inc42', url: 'https://inc42.com/feed/' },
  TECHCRUNCH: { name: 'TechCrunch', url: 'https://techcrunch.com/category/venture/feed/' },
};

const SNIPPET_LENGTH = 200;

export type FeedItem = { title: string; link: string; publishedAt?: string; snippet: string };

const MAX_ITEMS = 200;

export const tag = (item: string, name: string) => {
  const found = xmlElements(item, name).next().value ?? '';
  const trimmed = found.trim();

  return trimmed.startsWith('<![CDATA[') && trimmed.endsWith(']]>') ? trimmed.slice(9, -3) : decodeEntities(found);
};

// "The post <title> appeared first on <site>." is added by some publishing software.
const withoutFooter = (text: string) => {
  const start = text.indexOf('The post ');

  return start >= 0 && text.indexOf(' appeared first on ', start + 9) >= 0 ? text.slice(0, start) : text;
};

export const parseRss = (body: string, source: string): FeedItem[] => {
  if (body.length > MAX_PAGE_CHARACTERS) {
    throw new SourceError('too large', `The ${source} feed is too large to read.`);
  }

  if (!/<(rss|rdf:RDF)\b/i.test(body)) {
    throw new SourceError('unreadable', `${source} did not answer with a news feed.`);
  }

  const found: FeedItem[] = [];
  let seen = 0;

  for (const item of xmlElements(body, 'item')) {
    if (++seen > MAX_ITEMS) break;

    const title = cleanLine(htmlToText(tag(item, 'title')));
    const link = webLink(tag(item, 'link').trim());

    if (!title || !link) continue;

    const snippet = withoutFooter(htmlToText(tag(item, 'description')));

    found.push({ title, link, publishedAt: toIsoDate(tag(item, 'pubDate').trim()), snippet: cleanLine(snippet, SNIPPET_LENGTH) });
  }

  return found;
};

const VERB = /\s(raises|raised|bags|bagged|secures|secured|closes|closed|lands|nets|netted|gets|snags)\b/i;
const NOT_DONE = /\b(in talks|to raise|looking to|may raise|set to|eyes|plans to|likely to)\b/i;
const ABOUT_AN_INVESTOR_FUND = /\b(maiden|debut) fund\b|\bfund (i{1,3}|iv|v)\b|\bfund$|\d\s?(mn|m|bn|b|cr|million|billion|crore)\s+(new |second |third )?fund\b/i;
const MONEY = /(?:US\$|\$|USD\s?|INR\s?|Rs\.?\s?|₹|€|£)\s?\d+(?:[.,]\d+)*(?:\s?(?:thousand|million|billion|crore|lakh|Mn|Bn|Cr|K|M|B)\b)?/gi;
// A sentence about earlier money says nothing about this raise.
const ABOUT_THE_PAST = /\b(last|previous(ly)?|earlier|prior|total|to date|so far|since|ago|before|in (19|20)\d\d)\b/i;
const ROUND = /\b(pre[\s-]?series[\s-][a-h]\d?|series[\s-][a-h]\d?\+?|pre[\s-]?seed|seed(?![\s-](company|producer|bank|maker))|bridge round|angel round|debt)(?![\w])/i;

const FUNDING_WORD = '(?:funding|round|seed|pre-?seed|series[\\s-][a-h]|investment|capital)';

// The money, or the word for it, has to follow the verb closely: "raises prices" and
// "raises questions about funding" are not funding stories.
export const isFundingHeadline = (title: string) => {
  const verb = VERB.exec(title);

  if (!verb || NOT_DONE.test(title) || ABOUT_AN_INVESTOR_FUND.test(title)) return false;

  const tail = title.slice(verb.index + verb[0].length);
  const moneyNext = new RegExp(`^\\s+(?:(?:about|around|over|nearly|undisclosed|a|an)\\s+)?(?:${MONEY.source})`, 'i');
  const wordNext = new RegExp(`^(?:\\s+\\S+){0,2}?\\s+${FUNDING_WORD}\\b`, 'i');
  const both = new RegExp(MONEY.source, 'i').test(tail) && new RegExp(`\\b${FUNDING_WORD}\\b`, 'i').test(title);

  return moneyNext.test(tail) || wordNext.test(tail) || both;
};

// The money raised, not a valuation.
const amountIn = (text: string): string | undefined => {
  for (const found of text.matchAll(MONEY)) {
    const before = text.slice(Math.max(0, found.index - 24), found.index);
    const after = text.slice(found.index + found[0].length, found.index + found[0].length + 24);
    const isValuation = /valu(ation|ed)\s+(of|at)\s*$/i.test(before) || /^\+?\s*(post-money |pre-money )?valuation/i.test(after);

    if (!isValuation) return found[0].trim();
  }

  return undefined;
};

const roundIn = (text: string): string | undefined => {
  const found = ROUND.exec(text)?.[1];

  if (!found) return undefined;

  const series = /series[\s-]([a-h]\d?\+?)/i.exec(found);

  if (series) return `${/^pre/i.test(found) ? 'Pre-Series' : 'Series'} ${series[1].toUpperCase()}`;
  if (/^pre/i.test(found)) return 'Pre-seed';

  const word = found.split(' ')[0].toLowerCase();

  return word[0].toUpperCase() + word.slice(1);
};

const DESCRIPTOR = /^.*\b(startup|platform|company|firm|brand|maker|marketplace|app|player|unicorn|provider|developer)\s+/i;
const NOT_A_NAME = /^(how|why|what|the|this|these|after|before|meet|india|indian|startup|startups|fintech|saas|edtech|healthtech|exclusive|backed|here|from|as|an?)$/i;

// Only a plainly named subject is accepted; anything else is left for the owner to fill in.
export const companyFromHeadline = (title: string): string | undefined => {
  const verb = VERB.exec(title);

  if (!verb) return undefined;

  let subject = title.slice(0, verb.index).trim();

  if (/\b(startups|companies|firms)\b/i.test(subject)) return undefined;

  subject = subject.split(/[:|]/).at(-1)!.split(',')[0].trim();
  subject = subject.replace(/^.*-backed\s+/i, '').replace(DESCRIPTOR, '').trim();

  const words = subject.split(/\s+/);
  const isNameWord = (word: string) => word === '&' || /^([\p{Lu}\p{N}]|\p{Ll}\p{Lu})[\p{L}\p{M}\p{N}.&'’+-]*$/u.test(word);

  if (subject === '' || words.length > 4 || !words.every(isNameWord) || NOT_A_NAME.test(words[0])) return undefined;

  return subject;
};

export const fundingCandidates = (kind: FeedKind, items: FeedItem[], now: Date): Candidate[] =>
  items
    .filter((item) => isFundingHeadline(item.title))
    .map(({ title, link, publishedAt, snippet }): Candidate => {
      const verb = VERB.exec(title)!;
      const headlineTail = title.slice(verb.index);
      // The snippet is only used for the sentence that reports the raise itself.
      const sentence =
        snippet.split(/(?<=[.!?])\s/).find((part) => VERB.test(` ${part}`) && !ABOUT_THE_PAST.test(part)) ?? '';
      const name = companyFromHeadline(title);

      return {
        key: `${kind.toLowerCase()}:${link}`,
        origin: kind,
        provenance: {
          sourceUrl: link,
          retrievedAt: now.toISOString(),
          evidence: truncate(`${FEEDS[kind].name} headline: "${title}"${snippet ? ` ${snippet}` : ''}`, 300),
        },
        company: name ? { name } : undefined,
        funding: {
          headline: title,
          amount: amountIn(headlineTail) ?? amountIn(sentence),
          round: roundIn(headlineTail) ?? roundIn(sentence),
          announcedOn: publishedAt,
        },
      };
    });

export const fetchFunding = async (
  fetcher: Fetcher,
  kind: FeedKind,
  now: Date,
): Promise<{ candidates: Candidate[]; items: number }> => {
  const { body } = await fetcher.get(FEEDS[kind].url, { accept: 'application/rss+xml, application/xml' });
  const items = parseRss(body, FEEDS[kind].name);

  return { candidates: fundingCandidates(kind, items, now), items: items.length };
};
