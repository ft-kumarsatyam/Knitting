import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import application from 'src/application.config';
import { OverviewView } from 'src/components/overview-view';
import {
  describeDraft,
  type DraftRecord,
  fetchDraft,
  REVIEW_AND_SEND_TEXT,
  SENDER_STATUS_DISPLAY,
} from 'src/components/review-and-send';
import { ReviewAndSendError, ReviewAndSendLoading, ReviewAndSendView } from 'src/components/review-and-send-view';
import { DEFAULT_SENDER_URL, parseSenderUrl, SENDER_URL_VARIABLE, senderReviewUrl } from 'src/components/sender-url';
import {
  FIELD_IDS,
  OBJECT_IDS,
  REVIEW_AND_SEND_COMPONENT_ID,
  SENDER_URL_VARIABLE_ID,
  VIEW_IDS,
} from 'src/constants/universal-identifiers';
import reviewAndSend from 'src/front-components/review-and-send.front-component';
import outreachMessage from 'src/objects/outreach-message.object';
import draftRecordPage from 'src/page-layouts/draft-record.page-layout';
import draftRecordFields from 'src/views/draft-record-fields.view';
import needsCheck from 'src/views/drafts-needs-check.view';
import replied from 'src/views/drafts-replied.view';
import sent from 'src/views/drafts-sent.view';
import waiting from 'src/views/drafts-waiting.view';
import allDrafts from 'src/views/outreach-messages.view';

const SENDER = parseSenderUrl(DEFAULT_SENDER_URL);

const draft = (overrides: Partial<DraftRecord> = {}): DraftRecord => ({
  id: '0b6f8e44-2d0c-4a8e-9b51-7f3f3c1d9a10',
  subject: 'Backend role at Northwind Labs',
  body: 'Hi Asha,\n\nA short note.',
  senderStatus: 'DRAFT',
  ...overrides,
});

const render = (element: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(element);

const senderStatusOptions = (outreachMessage.config.fields.find((field) => field.name === 'senderStatus') as any)
  .options as { value: string; label: string; color: string }[];

describe('SENDER_URL setting', () => {
  it('is a plain workspace setting that defaults to the sender on 127.0.0.1', () => {
    const variable = (application.config as any).applicationVariables[SENDER_URL_VARIABLE];

    expect(application.success).toBe(true);
    expect(variable.universalIdentifier).toBe(SENDER_URL_VARIABLE_ID);
    expect(variable.isSecret).toBe(false);
    expect(variable.value).toBe('http://127.0.0.1:3100');
  });

  it('accepts http and https addresses and drops a trailing slash', () => {
    expect(parseSenderUrl('http://127.0.0.1:3100/')).toEqual({ kind: 'ok', url: 'http://127.0.0.1:3100' });
    expect(parseSenderUrl(' https://sender.example/base/ ')).toEqual({ kind: 'ok', url: 'https://sender.example/base' });
  });

  it('treats empty, non-web and query-carrying values as not usable', () => {
    expect(parseSenderUrl(undefined)).toEqual({ kind: 'missing' });
    expect(parseSenderUrl('   ')).toEqual({ kind: 'missing' });
    expect(parseSenderUrl('127.0.0.1:3100').kind).toBe('invalid');
    expect(parseSenderUrl('javascript:alert(1)').kind).toBe('invalid');
    expect(parseSenderUrl('http://127.0.0.1:3100/?x=1').kind).toBe('invalid');
  });

  it('opens the draft through the sender open route with the id encoded', () => {
    expect(senderReviewUrl('http://127.0.0.1:3100', 'a b&c')).toBe('http://127.0.0.1:3100/open?crm=a%20b%26c');
  });
});

describe('sender status labels', () => {
  it('use the same words as the sender for every state', () => {
    expect(senderStatusOptions.map(({ value, label }) => [value, label])).toEqual(
      senderStatusOptions.map(({ value }) => [value, SENDER_STATUS_DISPLAY[value].word]),
    );
    expect(Object.keys(SENDER_STATUS_DISPLAY).sort()).toEqual(senderStatusOptions.map(({ value }) => value).sort());
  });

  it('keep blue for the accent and colour failures red and the unknown result orange', () => {
    const colourOf = (value: string) => senderStatusOptions.find((option) => option.value === value)?.color;

    expect(senderStatusOptions.some(({ color }) => color === 'blue')).toBe(false);
    expect(colourOf('FAILED')).toBe('red');
    expect(colourOf('BOUNCED')).toBe('red');
    expect(colourOf('UNKNOWN')).toBe('orange');
    expect(colourOf('SENT')).toBe('green');
  });
});

describe('Review and send model', () => {
  it('says a draft has not been opened in the sender and links to it', () => {
    const model = describeDraft(draft(), SENDER);

    expect(model.status).toBeUndefined();
    expect(model.callout).toBeUndefined();
    expect(model.blockers).toEqual([]);
    expect(model.reviewUrl).toBe('http://127.0.0.1:3100/open?crm=0b6f8e44-2d0c-4a8e-9b51-7f3f3c1d9a10');
  });

  it('treats a missing status like a draft', () => {
    expect(describeDraft(draft({ senderStatus: null }), SENDER).status).toBeUndefined();
  });

  it('shows the copied status word', () => {
    expect(describeDraft(draft({ senderStatus: 'PENDING_APPROVAL' }), SENDER).status?.word).toBe('Waiting for approval');
    expect(describeDraft(draft({ senderStatus: 'FAILED' }), SENDER).status?.word).toBe('Not sent');
  });

  it('warns that editing withdraws an approval', () => {
    const model = describeDraft(draft({ senderStatus: 'APPROVED' }), SENDER);

    expect(model.callout?.title).toBe('Approved in the sender.');
    expect(model.reviewUrl).toBeDefined();
  });

  it('tells the owner to check Gmail when the result is unknown', () => {
    const model = describeDraft(draft({ senderStatus: 'UNKNOWN' }), SENDER);

    expect(model.status?.word).toBe('Result unknown');
    expect(model.callout?.text).toBe('Open the sender and check Gmail before doing anything else.');
  });

  it('hides the link until there is a subject and a body', () => {
    for (const overrides of [{ subject: '' }, { body: '  \n ' }, { subject: null }]) {
      const model = describeDraft(draft(overrides), SENDER);

      expect(model.reviewUrl).toBeUndefined();
      expect(model.blockers).toEqual([REVIEW_AND_SEND_TEXT.needsContent]);
    }
  });

  it('hides the link when the sender address is missing or wrong', () => {
    expect(describeDraft(draft(), parseSenderUrl('')).blockers).toEqual([REVIEW_AND_SEND_TEXT.missingSenderUrl]);
    expect(describeDraft(draft(), parseSenderUrl('')).reviewUrl).toBeUndefined();

    const invalid = describeDraft(draft(), parseSenderUrl('not a url'));

    expect(invalid.reviewUrl).toBeUndefined();
    expect(invalid.blockers[0]).toContain('“not a url”');
  });

  it('shows status words it does not know as they are', () => {
    expect(describeDraft(draft({ senderStatus: 'ARCHIVED' }), SENDER).status?.word).toBe('ARCHIVED');
  });
});

describe('Review and send screen', () => {
  it('renders loading and error states', () => {
    expect(render(createElement(ReviewAndSendLoading))).toContain('Loading…');

    const error = render(createElement(ReviewAndSendError, { message: 'Network down', onRetry: () => {} }));

    expect(error).toContain('role="alert"');
    expect(error).toContain('Could not load the sender status: Network down');
    expect(error).toContain('<button type="button"');
    expect(error).toContain('Try again');
  });

  it('renders the link as a real anchor that opens a new tab safely', () => {
    const html = render(createElement(ReviewAndSendView, { model: describeDraft(draft(), SENDER) }));

    expect(html).toContain('Not opened in the sender yet.');
    expect(html).toContain('href="http://127.0.0.1:3100/open?crm=0b6f8e44-2d0c-4a8e-9b51-7f3f3c1d9a10"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('aria-label="Review in the sender (opens in a new tab)"');
    expect(html).toContain(REVIEW_AND_SEND_TEXT.footnote);
    expect(html).toContain(REVIEW_AND_SEND_TEXT.inKnitting);
    expect(html).not.toContain('outline:none');
  });

  it('puts the status word in text and hides the glyph from screen readers', () => {
    const html = render(createElement(ReviewAndSendView, { model: describeDraft(draft({ senderStatus: 'UNKNOWN' }), SENDER) }));

    expect(html).toContain('The send result is unknown.');
    expect(html).toMatch(/<span aria-hidden="true"[^>]*>⚠︎<\/span>Sender status: <span[^>]*>Result unknown<\/span>/);
    expect(html).toContain('Copy from the sender.');
  });

  it('shows no link when blocked', () => {
    const html = render(createElement(ReviewAndSendView, { model: describeDraft(draft({ body: '' }), parseSenderUrl('')) }));

    expect(html).not.toContain('<a ');
    expect(html).toContain(REVIEW_AND_SEND_TEXT.needsContent);
    expect(html).toContain(REVIEW_AND_SEND_TEXT.missingSenderUrl);
  });
});

describe('fetchDraft', () => {
  it('reads only the fields the widget needs', async () => {
    const client = { query: vi.fn(async () => ({ outreachMessage: { ...draft(), subject: undefined } })) };
    const result = await fetchDraft(client as any, 'id-1');

    expect(result).toEqual({ ...draft(), subject: null });
    expect(client.query).toHaveBeenCalledWith({
      outreachMessage: {
        __args: { filter: { id: { eq: 'id-1' } } },
        id: true,
        subject: true,
        body: true,
        senderStatus: true,
      },
    });
  });

  it('returns nothing for a missing record', async () => {
    expect(await fetchDraft({ query: async () => ({ outreachMessage: null }) } as any, 'id-1')).toBeUndefined();
  });
});

describe('draft record page', () => {
  const tabs = (draftRecordPage.config as any).tabs;

  it('passes the SDK validation', () => {
    for (const definition of [draftRecordPage, draftRecordFields, reviewAndSend]) {
      expect(definition.errors).toEqual([]);
      expect(definition.success).toBe(true);
    }
  });

  it('puts Review and send above the fields on the Home tab and keeps the native tabs', () => {
    const page = draftRecordPage.config as any;
    const home = tabs[0];

    expect(page.type).toBe('RECORD_PAGE');
    expect(page.objectUniversalIdentifier).toBe(OBJECT_IDS.outreachMessage);
    expect(tabs.map((tab: any) => tab.title)).toEqual(['Home', 'Timeline', 'Tasks', 'Notes', 'Files']);
    expect(home.widgets.map((widget: any) => [widget.title, widget.position.index])).toEqual([
      ['Review and send', 0],
      ['Outcome', 1],
      ['Draft', 2],
      ['Fact check', 3],
      ['Reply helper', 4],
      ['Fields', 5],
    ]);
    expect(home.widgets[0].configuration.frontComponentUniversalIdentifier).toBe(REVIEW_AND_SEND_COMPONENT_ID);
    expect(home.widgets[5].configuration.viewUniversalIdentifier).toBe(VIEW_IDS['draft-record-fields']);
    expect((reviewAndSend.config as any).universalIdentifier).toBe(REVIEW_AND_SEND_COMPONENT_ID);
  });

  it('shows every draft field except the subject, which is the record title', () => {
    const shown = (draftRecordFields.config.fields ?? []).map((field) => field.fieldMetadataUniversalIdentifier);
    const expected = Object.entries(FIELD_IDS.outreachMessage)
      .filter(([name]) => name !== 'subject')
      .map(([, id]) => id);

    expect(shown.sort()).toEqual(expected.sort());
  });
});

describe('Drafts views', () => {
  const views = [allDrafts, waiting, sent, replied, needsCheck];
  const filterValues = (view: any) => view.config.filters?.[0]?.value;

  it('pass the SDK validation and keep the column order of DESIGN_SPEC 2.5', () => {
    const ID = FIELD_IDS.outreachMessage;

    for (const view of views) {
      expect(view.errors).toEqual([]);
      expect(view.success).toBe(true);
      expect((view.config.fields ?? []).map((field) => field.fieldMetadataUniversalIdentifier)).toEqual([
        ID.subject, ID.contactMethod, ID.pipelineEntry, ID.senderStatus, ID.draftVersion, ID.sentAt,
      ]);
    }
  });

  it('are named and filtered as in the spec', () => {
    expect(views.map((view) => [view.config.name, filterValues(view)])).toEqual([
      ['All drafts', undefined],
      ['Waiting in the sender', ['PENDING_APPROVAL', 'APPROVED']],
      ['Sent', ['SENT', 'REPLIED', 'BOUNCED']],
      ['Replied', ['REPLIED']],
      ['Needs a check', ['UNKNOWN', 'FAILED']],
    ]);

    const known = senderStatusOptions.map(({ value }) => value);

    for (const view of views.slice(1)) {
      expect(view.config.filters?.[0]?.fieldMetadataUniversalIdentifier).toBe(FIELD_IDS.outreachMessage.senderStatus);
      for (const value of filterValues(view)) {
        expect(known).toContain(value);
      }
    }
  });

  it('reuse no identifier', () => {
    const ids = [draftRecordPage, draftRecordFields, ...views].flatMap((definition: any) => {
      const config = definition.config;

      return [
        config.universalIdentifier,
        ...(config.fields ?? []).map((field: any) => field.universalIdentifier),
        ...(config.filters ?? []).map((filter: any) => filter.universalIdentifier),
        ...(config.sorts ?? []).map((sort: any) => sort.universalIdentifier),
        ...(config.tabs ?? []).flatMap((tab: any) => [
          tab.universalIdentifier,
          ...tab.widgets.map((widget: any) => widget.universalIdentifier),
        ]),
      ];
    });

    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('overview banner', () => {
  const data = { attention: [], records: [], stages: [] };

  it('says where sending happens and links to the approvals queue', () => {
    const html = render(createElement(OverviewView, { data, onOpen: () => {}, senderUrl: 'http://127.0.0.1:3100' }));

    expect(html).toContain('Sending happens only in the Knitting sender.');
    expect(html).toContain('Nothing on this page can send email.');
    expect(html).toContain('href="http://127.0.0.1:3100"');
    expect(html).not.toContain('not built yet');
  });

  it('leaves the link out when the sender address is not set', () => {
    expect(render(createElement(OverviewView, { data, onOpen: () => {} }))).not.toContain('<a ');
  });
});
