// Pages and feeds are untrusted. Each input here repeats an opening that never closes, which
// took quadratic time with pattern matching: seconds at this size, minutes at the fetch limit.
import { describe, expect, it } from 'vitest';

import { parseCareersPage } from 'src/discovery/sources/careers-page';
import { parseRss } from 'src/discovery/sources/funding-feed';
import { htmlToText } from 'src/discovery/text';
import { hostOf } from 'src/discovery/urls';

const NOW = new Date('2026-12-08T04:00:00.000Z');
const context = { companyName: 'Acme', now: NOW };
const careers = (html: string) => parseCareersPage(html, 'https://acme.example/careers', context);
const feed = (items: string) => parseRss(`<rss><channel>${items}</channel></rss>`, 'Feed');
const item = (inside: string) => feed(`<item><title>A</title><link>https://a.example/1</link>${inside}</item>`);

const LIMIT_MS = 250;

const within = (run: () => unknown) => {
  const started = performance.now();

  run();
  expect(performance.now() - started).toBeLessThan(LIMIT_MS);
};

describe('hostile pages and feeds are read in linear time', () => {
  it.each<[string, () => unknown]>([
    ['script tags that never end their tag', () => careers('<script '.repeat(20_000))],
    ['structured data blocks that never close', () => careers('<script type="application/ld+json">'.repeat(8000))],
    ['scripts that never close', () => htmlToText('<script>'.repeat(20_000))],
    ['style tags that never end their tag', () => htmlToText('<style '.repeat(20_000))],
    ['comments that never close', () => htmlToText('<!--'.repeat(45_000))],
    ['comments that never close, on a careers page', () => careers('<!--'.repeat(45_000))],
    ['items that never close', () => feed('<item>'.repeat(30_000))],
    ['titles that never close', () => item('<description>'.repeat(14_000))],
    ['a feed footer that never finishes', () => item(`<description>${'The post '.repeat(20_000)}</description>`)],
    ['CDATA closings followed by space', () => item(`<description><![CDATA[${']]>'.repeat(5000)}${' '.repeat(60_000)}x</description>`)],
    ['a host name made of dots', () => hostOf(`https://a${'.'.repeat(100_000)}a.example/`)],
  ])('%s', (_name, run) => {
    within(run);
  });

  it('refuses a page or feed too large to parse', () => {
    expect(() => careers('x'.repeat(3_000_001))).toThrow('too large');
    expect(() => feed('x'.repeat(3_000_001))).toThrow('too large');
  });

  it('reads at most 200,000 characters of one description', () => {
    expect(htmlToText(`${'a'.repeat(200_000)}<p>beyond</p>`)).not.toContain('beyond');
  });
});

describe('what the one-pass reading keeps', () => {
  it('drops scripts, styles and comments, and everything after one that never closes', () => {
    expect(htmlToText('a<script>x</script >b<STYLE media="all">y</style>c<!-- z -->d').replace(/\s+/g, '')).toBe('abcd');
    expect(htmlToText('a<script>x').trim()).toBe('a');
    expect(htmlToText('a<!-- x').trim()).toBe('a');
    expect(htmlToText('<scripted>kept</scripted>').trim()).toBe('kept');
  });

  it('reads structured data whatever the order of the attributes', () => {
    const posting = '{"@type":"JobPosting","title":"Engineer"}';
    const html = `<script>var s = "<script type='application/ld+json'>";</script>
      <SCRIPT id="a" type = 'application/ld+json' data-x="1">${posting}</SCRIPT>`;

    expect(careers(html).map(({ job }) => job!.title)).toEqual(['Engineer']);
  });

  it('is not misled by a script opening inside a comment', () => {
    const html = '<!-- <script> --><script type="application/ld+json">{"@type":"JobPosting","title":"Engineer"}</script>';

    expect(careers(html).map(({ job }) => job!.title)).toEqual(['Engineer']);
  });

  it('reads feed items with CDATA, attributes, self-closing tags and the publisher footer', () => {
    const [first] = item(
      '<description /><description type="html"><![CDATA[<p>Short.</p> The post A appeared first on B.]]></description>',
    );

    expect(first).toMatchObject({ title: 'A', link: 'https://a.example/1', snippet: 'Short.' });
  });
});
