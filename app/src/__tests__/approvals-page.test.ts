import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { APPROVALS_HEADER_TEXT, describeApprovalsHeader } from 'src/components/approvals-header';
import { ApprovalsHeaderView } from 'src/components/approvals-header-view';
import { APPROVALS_HEADER_COMPONENT_ID, APPROVALS_PAGE_ID } from 'src/components/screen-ids';
import { DEFAULT_SENDER_URL, parseSenderUrl, SENDER_EMBED_URL } from 'src/components/sender-url';
import approvalsHeader from 'src/front-components/approvals-header.front-component';
import approvalsNav from 'src/navigation-menu-items/approvals.navigation-menu-item';
import approvalsPage from 'src/page-layouts/approvals.page-layout';

// docs/SINGLE_SCREEN_DESIGN.md: the sender's pages shown inside one CRM page, in a frame.
// The CRM only shows the frame; it never approves, sends or changes sending settings itself.

const render = (element: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(element);

describe('Approvals page in the CRM', () => {
  it('passes SDK validation', () => {
    for (const definition of [approvalsPage, approvalsHeader, approvalsNav]) {
      expect(definition.errors).toEqual([]);
      expect(definition.success).toBe(true);
    }
  });

  it('is a standalone page: a short header, then the sender in an IFRAME widget filling the page', () => {
    const page = approvalsPage.config as any;
    const [header, frame] = page.tabs[0].widgets;

    expect(page.universalIdentifier).toBe(APPROVALS_PAGE_ID);
    expect(page.type).toBe('STANDALONE_PAGE');
    expect(header.type).toBe('FRONT_COMPONENT');
    expect(header.configuration.frontComponentUniversalIdentifier).toBe(APPROVALS_HEADER_COMPONENT_ID);
    expect(frame.type).toBe('IFRAME');
    expect(frame.configuration).toEqual({ configurationType: 'IFRAME', url: SENDER_EMBED_URL });
    expect(frame.position).toEqual({ layoutMode: 'VERTICAL_LIST', index: 1, heightBehavior: 'TAB_VIEWPORT' });
  });

  it('frames the sender on 127.0.0.1, never localhost (cookies are not separated by port), at its /embed entry', () => {
    const url = new URL(SENDER_EMBED_URL);

    expect(url.hostname).toBe('127.0.0.1');
    expect(url.pathname).toBe('/embed');
    expect(SENDER_EMBED_URL).toBe(`${DEFAULT_SENDER_URL}/embed`);
  });

  it('adds "Approvals" to the sidebar right after Overview', async () => {
    const nav = approvalsNav.config as any;

    expect(nav.type).toBe('PAGE_LAYOUT');
    expect(nav.name).toBe('Approvals');
    expect(nav.icon).toBe('IconChecklist');
    expect(nav.pageLayoutUniversalIdentifier).toBe(APPROVALS_PAGE_ID);

    const folder = fileURLToPath(new URL('../navigation-menu-items', import.meta.url));
    const items = await Promise.all(
      readdirSync(folder).map(async (file) => (await import(/* @vite-ignore */ `../navigation-menu-items/${file}`)).default.config as any),
    );
    const overview = items.find((item) => item.name === 'Overview');

    expect(nav.position).toBeGreaterThan(overview.position);
    expect(nav.position).toBeLessThan(0); // the CRM's own Companies item sits at 0
  });

  it('reuses no identifier', () => {
    const page = approvalsPage.config as any;
    const ids = [
      page.universalIdentifier,
      ...page.tabs.flatMap((tab: any) => [tab.universalIdentifier, ...tab.widgets.map((widget: any) => widget.universalIdentifier)]),
      (approvalsHeader.config as any).universalIdentifier,
      (approvalsNav.config as any).universalIdentifier,
    ];

    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('Approvals header (the front component above the frame)', () => {
  it('says approving happens in the sender below, with its own sign-in, and links to its own tab', () => {
    const model = describeApprovalsHeader(parseSenderUrl(DEFAULT_SENDER_URL), SENDER_EMBED_URL);
    const html = render(createElement(ApprovalsHeaderView, { model }));

    expect(model.ownTabUrl).toBe(DEFAULT_SENDER_URL);
    expect(model.warning).toBeUndefined();
    expect(html).toContain(APPROVALS_HEADER_TEXT.lead);
    expect(html).toContain(APPROVALS_HEADER_TEXT.notLoading);
    expect(html).toContain(`href="${DEFAULT_SENDER_URL}"`);
    expect(html).toContain('target="_blank"');
    expect(html).not.toMatch(/<form|<button|method=/i);
  });

  it('warns when the sender address setting and the framed address differ', () => {
    const model = describeApprovalsHeader(parseSenderUrl('https://sender.example.com'), SENDER_EMBED_URL);

    expect(model.warning).toBe(APPROVALS_HEADER_TEXT.mismatch('http://127.0.0.1:3100', 'https://sender.example.com'));
    expect(render(createElement(ApprovalsHeaderView, { model }))).toContain('role="alert"');
  });

  it('explains a missing or invalid sender address and shows no link', () => {
    for (const [raw, text] of [
      ['', APPROVALS_HEADER_TEXT.missing],
      ['not a url', APPROVALS_HEADER_TEXT.invalid('not a url')],
    ] as const) {
      const model = describeApprovalsHeader(parseSenderUrl(raw), SENDER_EMBED_URL);

      expect(model.ownTabUrl).toBeUndefined();
      expect(model.warning).toBe(text);
    }
  });

  it('never calls the sender from CRM code: the header and page only link and frame', () => {
    for (const file of ['../components/approvals-header.ts', '../components/approvals-header-view.tsx', '../front-components/approvals-header.front-component.tsx', '../page-layouts/approvals.page-layout.ts']) {
      const source = readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf8');

      expect(source).not.toMatch(/fetch\(|XMLHttpRequest|method:\s*['"]POST/);
    }
  });
});
