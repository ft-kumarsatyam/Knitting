import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

import { describe, expect, it } from 'vitest';

// The uncovered-button check in src/web/static/frame.js, run against a small fake page and a fake
// IntersectionObserver v2 (docs/SINGLE_SCREEN_DESIGN.md, review finding M1). The real browser check is
// manual; this pins down what the script decides from what the browser reports.
//
// M1: a CRM page could crop the frame (a small overflow:hidden box, the frame shifted up) so that only
// the button showed. The button then counts as fully visible, so the button alone is not enough: the
// recipient and subject it acts on must be visible too.

const SCRIPT = readFileSync(new URL('../../src/web/static/frame.js', import.meta.url), 'utf8');

type Listener = (event: Record<string, unknown>) => void;

class FakeElement {
  attributes = new Map<string, string>();
  listeners = new Map<string, Listener[]>();
  disabled = false;
  value = '';
  textContent = '';
  form: FakeElement | null = null;
  children = new Map<string, FakeElement>();

  id: string;

  constructor(id = '') {
    this.id = id;
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  querySelector(selector: string): FakeElement | null {
    return this.children.get(selector) ?? null;
  }

  addEventListener(type: string, listener: Listener): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
}

type Entry = { target: FakeElement; isVisible: boolean; intersectionRatio: number };

/** One guarded form on a fake page; `needs` are the ids listed in data-guard-needs. */
const setUp = (options: { needs?: string[]; present?: string[] } = {}) => {
  let now = 1000;
  let timers: { at: number; fn: () => void; id: number }[] = [];
  let nextId = 1;
  const observers: { callback: (entries: Entry[]) => void; targets: FakeElement[] }[] = [];

  const form = new FakeElement('form');
  const button = new FakeElement('button');
  const mark = new FakeElement('mark');
  const note = new FakeElement('note');
  const noteText = new FakeElement('note-text');
  button.form = form;
  button.disabled = true;
  form.children.set('input[name="frame_guard"]', mark);
  form.children.set('[data-guard-note]', note);
  note.children.set('[data-guard-text]', noteText);

  if (options.needs) button.setAttribute('data-guard-needs', options.needs.join(' '));
  const byId = new Map<string, FakeElement>();

  for (const id of options.present ?? options.needs ?? []) byId.set(id, new FakeElement(id));

  const window: Record<string, unknown> = {};

  function IntersectionObserver(this: unknown, callback: (entries: Entry[]) => void) {
    const record = { callback, targets: [] as FakeElement[] };
    observers.push(record);

    return { observe: (target: FakeElement) => record.targets.push(target), disconnect: () => {} };
  }
  function IntersectionObserverEntry() {}
  IntersectionObserverEntry.prototype.isVisible = false;

  Object.assign(window, {
    window,
    IntersectionObserver,
    IntersectionObserverEntry,
    location: { origin: 'http://127.0.0.1:3100' },
    performance: { now: () => now },
    setTimeout: (fn: () => void, ms: number) => {
      const id = nextId++;
      timers.push({ at: now + ms, fn, id });

      return id;
    },
    clearTimeout: (id: number) => {
      timers = timers.filter((timer) => timer.id !== id);
    },
    addEventListener: () => {},
    open: () => null,
    document: {
      querySelectorAll: (selector: string) => (selector === 'button[data-guard]' ? [button] : []),
      querySelector: () => null,
      getElementById: (id: string) => byId.get(id) ?? null,
    },
  });

  runInNewContext(SCRIPT, window);

  const advance = (ms: number) => {
    const until = now + ms;

    for (;;) {
      const due = timers.filter((timer) => timer.at <= until).sort((a, b) => a.at - b.at)[0];

      if (!due) break;
      timers = timers.filter((timer) => timer !== due);
      now = due.at;
      due.fn();
    }

    now = until;
  };

  /** The browser reports these elements (true: fully visible and uncovered). */
  const report = (states: [FakeElement, boolean][]) => {
    for (const observer of observers) {
      const entries = states
        .filter(([target]) => observer.targets.includes(target))
        .map(([target, visible]) => ({ target, isVisible: visible, intersectionRatio: visible ? 1 : 0.4 }));

      if (entries.length) observer.callback(entries);
    }
  };

  const submit = () => {
    let prevented = false;
    const event = { submitter: button, preventDefault: () => (prevented = true) };

    for (const listener of form.listeners.get('submit') ?? []) listener(event);

    return { prevented, mark: mark.value };
  };

  const observed = () => observers.flatMap((observer) => observer.targets);

  return { button, byId, note, advance, report, submit, observed };
};

describe('frame.js: a button with nothing it depends on (regression)', () => {
  it('turns on after 0.8 seconds fully visible, and off again at once when covered', () => {
    const page = setUp();

    page.report([[page.button, true]]);
    page.advance(500);
    expect(page.button.disabled).toBe(true);

    page.advance(400);
    expect(page.button.disabled).toBe(false);

    page.report([[page.button, false]]);
    expect(page.button.disabled).toBe(true);
  });
});

describe('frame.js: the recipient and subject must be visible with the button (M1)', () => {
  it('observes every element named in data-guard-needs, not only the button', () => {
    const page = setUp({ needs: ['approve-to', 'approve-subject'] });

    expect(page.observed()).toEqual(expect.arrayContaining([page.button, page.byId.get('approve-to'), page.byId.get('approve-subject')]));
  });

  it('stays off when only the button shows (the frame cropped to the button)', () => {
    const page = setUp({ needs: ['approve-to', 'approve-subject'] });

    page.report([
      [page.button, true],
      [page.byId.get('approve-to')!, false],
      [page.byId.get('approve-subject')!, false],
    ]);
    page.advance(3000);

    expect(page.button.disabled).toBe(true);
    expect(page.submit()).toEqual({ prevented: true, mark: '' });
  });

  it('stays off while the browser has not reported the recipient at all', () => {
    const page = setUp({ needs: ['approve-to', 'approve-subject'] });

    page.report([
      [page.button, true],
      [page.byId.get('approve-subject')!, true],
    ]);
    page.advance(3000);

    expect(page.button.disabled).toBe(true);
  });

  it('turns on once button, recipient and subject have all been visible for 0.8 seconds', () => {
    const page = setUp({ needs: ['approve-to', 'approve-subject'] });

    page.report([
      [page.button, true],
      [page.byId.get('approve-to')!, true],
      [page.byId.get('approve-subject')!, true],
    ]);
    page.advance(900);

    expect(page.button.disabled).toBe(false);
    expect(page.submit()).toEqual({ prevented: false, mark: 'visible' });
  });

  it('turns off the moment the subject is covered, and the 0.8 seconds start again', () => {
    const page = setUp({ needs: ['approve-to', 'approve-subject'] });
    const subject = page.byId.get('approve-subject')!;

    page.report([
      [page.button, true],
      [page.byId.get('approve-to')!, true],
      [subject, true],
    ]);
    page.advance(900);
    page.report([[subject, false]]);
    expect(page.button.disabled).toBe(true);

    page.report([[subject, true]]);
    page.advance(500);
    expect(page.button.disabled).toBe(true);
    page.advance(400);
    expect(page.button.disabled).toBe(false);
  });

  it('fails closed when a named element is missing from the page', () => {
    const page = setUp({ needs: ['approve-to', 'approve-subject'], present: ['approve-subject'] });

    page.report([
      [page.button, true],
      [page.byId.get('approve-subject')!, true],
    ]);
    page.advance(3000);

    expect(page.button.disabled).toBe(true);
  });
});
