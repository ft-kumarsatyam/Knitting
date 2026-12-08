// Settings screens: plain forms, no scripts. A stored key is never written back into a page.
import { kolkataMonthKey } from '../core/clock.ts';
import { istDateTime, monthLabel } from '../web/format.ts';
import { html, type SafeHtml } from '../web/html.ts';
import { ADAPTERS, adapterFor } from './registry.ts';
import type { monthReport } from './router.ts';
import type { Choice, Provider, ProviderForm } from './store.ts';
import { CAPABILITIES, type Adapter, type Capability } from './types.ts';

export const rupees = (paise: number): string => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

const hidden = (csrf: string) => html`<input type="hidden" name="csrf" value="${csrf}">`;
const errorBox = (error?: string) => (error ? html`<div class="callout warning" role="alert"><span class="title">${error}</span></div>` : '');

const page = (title: string, body: SafeHtml, csrf?: string): string =>
  html`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · Knitting Settings</title><link rel="stylesheet" href="/static/settings.css"></head><body>
<header class="topbar"><a href="/"><strong>Knitting</strong> · Integrations &amp; Providers</a>
${csrf ? html`<form method="post" action="/logout">${hidden(csrf)}<button class="link" type="submit">Sign out</button></form>` : ''}</header>
<main class="settings-page">${body}</main></body></html>`.value;

export const loginView = (csrf: string, error?: string): string =>
  page(
    'Sign in',
    html`<h1 class="page">Sign in to Settings</h1>${errorBox(error)}
<form method="post" action="/login" class="card">${hidden(csrf)}
<div class="field"><label for="password">Password</label><input id="password" name="password" type="password" required autocomplete="current-password"></div>
<button class="button accent" type="submit">Sign in</button></form>`,
  );

const status = (provider: Provider): SafeHtml => html`
<span class="tag ${provider.enabled ? 'green' : ''}">${provider.enabled ? '● On' : '○ Off'}</span>
<span class="tag">${provider.paid ? 'Paid' : 'Free'}</span>
${provider.testOk === null ? html`<span class="tag">Not tested</span>` : provider.testOk ? html`<span class="tag green">✓ Connected</span>` : html`<span class="tag orange">! Failed</span>`}`;

type Report = Awaited<ReturnType<typeof monthReport>>;

export const homeView = (model: {
  csrf: string;
  providers: Provider[];
  choices: Partial<Record<Capability, Choice>>;
  report: Report;
  notice?: string;
  error?: string;
}): string => {
  const { csrf, providers, report, choices } = model;
  const { settings } = report;
  const fees = providers.reduce((total, provider) => total + provider.monthlyFeePaise, 0);
  const options = (capability: Capability, selected: string | null | undefined) => {
    const able = providers.filter((provider) => adapterFor(provider.adapter)?.capabilities.includes(capability));

    return html`<option value="">None</option>${able.map(
      (provider) => html`<option value="${provider.id}" ${provider.id === selected ? 'selected' : ''}>${provider.name}${provider.enabled ? '' : ' (off)'}</option>`,
    )}`;
  };
  const sections = [...new Set(ADAPTERS.map((adapter) => adapter.section))];

  return page(
    'Providers',
    html`${model.notice ? html`<div class="notice" role="status">${model.notice}</div>` : ''}${errorBox(model.error)}
<section class="card"><h2>${monthLabel(kolkataMonthKey(report.since))} spending</h2>
<p><strong>${rupees(report.spentPaise)}</strong> of ${rupees(settings.capPaise)} used by calls (estimate).
${fees > 0 ? html`Fixed subscriptions you entered: ${rupees(fees)} more.` : ''}</p>
<progress max="${settings.capPaise || 1}" value="${Math.min(report.spentPaise, settings.capPaise)}">${rupees(report.spentPaise)}</progress>
${report.alert ? html`<div class="callout warning" role="alert"><span class="title">Usage alert: ${settings.alertPercent}% of the cap is reached.</span></div>` : ''}
<form method="post" action="/settings" class="row">${hidden(csrf)}
<div class="field"><label for="cap">Hard cap (₹ per month)</label><input id="cap" name="capInr" inputmode="decimal" value="${settings.capPaise / 100}"></div>
<div class="field"><label for="alert">Alert at (%)</label><input id="alert" name="alertPercent" inputmode="numeric" value="${settings.alertPercent}"></div>
<div class="field"><label for="rate">Rupees per dollar</label><input id="rate" name="inrPerUsd" inputmode="decimal" value="${settings.inrPerUsd}"></div>
<div class="field"><label for="tax">Tax (%)</label><input id="tax" name="taxPercent" inputmode="decimal" value="${settings.taxPercent}"></div>
<button class="button" type="submit">Save limits</button></form></section>

<section class="card"><h2>Which provider does what</h2>
${(Object.keys(CAPABILITIES) as Capability[]).map(
  (capability) => html`<form method="post" action="/choices" class="row">${hidden(csrf)}<input type="hidden" name="capability" value="${capability}">
<span class="capability">${CAPABILITIES[capability]}</span>
<div class="field"><label>Primary<select name="primary">${options(capability, choices[capability]?.primaryId)}</select></label></div>
<div class="field"><label>Fallback<select name="fallback">${options(capability, choices[capability]?.fallbackId)}</select></label></div>
<button class="button" type="submit">Save</button></form>`,
)}
<p class="small tertiary">A fallback runs only when the primary certainly did nothing, and only if you switched it on.</p></section>

${sections.map(
  (section) => html`<section class="card"><h2>${section}</h2>
${providers.filter((provider) => adapterFor(provider.adapter)?.section === section).map((provider) => {
  const used = report.usage.get(provider.id);

  return html`<article class="provider"><div><a href="/providers/${provider.id}"><strong>${provider.name}</strong></a>
<span class="tertiary">${adapterFor(provider.adapter)!.label}</span> ${status(provider)}
<p class="small tertiary">This month: ${used?.calls ?? 0}${provider.monthlyCalls === null ? '' : ` of ${provider.monthlyCalls}`} calls, ${rupees(used?.paise ?? 0)}${provider.monthlyCapPaise === null ? '' : ` of ${rupees(provider.monthlyCapPaise)}`}.
${provider.testMessage ? html` ${provider.testMessage}` : ''}</p></div></article>`;
})}
<p class="add">Add: ${ADAPTERS.filter((adapter) => adapter.section === section).map((adapter) => html`<a class="button" href="/add/${adapter.key}">${adapter.label}</a> `)}</p></section>`,
)}

<section class="card"><h2>Errors and refusals this month</h2>
${report.problems.length === 0
  ? html`<p class="tertiary">None.</p>`
  : html`<table><thead><tr><th>When</th><th>Provider</th><th>Problem</th></tr></thead><tbody>${report.problems.map(
      (problem) => html`<tr><td>${istDateTime(problem.at)}</td><td>${problem.provider}</td><td>${problem.message ?? problem.kind}</td></tr>`,
    )}</tbody></table>`}</section>`,
    csrf,
  );
};

const inputs = (adapter: Adapter, values: ProviderForm, saved: boolean) => html`
<div class="field"><label for="name">Name</label><input id="name" name="name" required maxlength="60" value="${values.name}"></div>
<div class="field"><label for="secret">${adapter.secret.label}</label>
<input id="secret" name="secret" type="password" autocomplete="off" ${adapter.secret.required && !saved ? 'required' : ''}>
<p class="small tertiary">${saved ? 'A key is saved. Leave empty to keep it.' : 'Stored encrypted and never shown again.'} You can also write env:PROVIDER_NAME to read it from the server.</p></div>
${adapter.fields.map(
  (field) => html`<div class="field"><label for="f-${field.name}">${field.label}</label>
<input id="f-${field.name}" name="f.${field.name}" ${field.required ? 'required' : ''} ${field.type === 'number' ? 'inputmode="decimal"' : ''} value="${values.fields[field.name] ?? ''}">
${field.help ? html`<p class="small tertiary">${field.help}</p>` : ''}</div>`,
)}
<div class="field"><label for="cap">Monthly spending cap for this provider (₹, optional)</label><input id="cap" name="monthlyCapInr" inputmode="decimal" value="${values.monthlyCapInr}"></div>
<div class="field"><label for="calls">Monthly call limit, for example your plan's allowance (optional)</label><input id="calls" name="monthlyCalls" inputmode="numeric" value="${values.monthlyCalls}"></div>
<div class="field"><label for="fee">Subscription fee you pay (₹ per month, optional, for the record)</label><input id="fee" name="monthlyFeeInr" inputmode="decimal" value="${values.monthlyFeeInr}"></div>
<p><label><input type="checkbox" name="paid" value="yes" ${values.paid ? 'checked' : ''}> Using this costs money</label></p>`;

export const addView = (csrf: string, adapter: Adapter, values: ProviderForm, error?: string): string =>
  page(
    `Add ${adapter.label}`,
    html`<h1 class="page">Add ${adapter.label}</h1>${errorBox(error)}
<form method="post" action="/add/${adapter.key}" class="card">${hidden(csrf)}${inputs(adapter, values, false)}
<button class="button accent" type="submit">Save (stays off until you switch it on)</button> <a href="/">Cancel</a></form>`,
    csrf,
  );

export const editView = (csrf: string, provider: Provider, values: ProviderForm, message: { notice?: string; error?: string } = {}): string => {
  const adapter = adapterFor(provider.adapter)!;
  const action = `/providers/${provider.id}`;

  return page(
    provider.name,
    html`<h1 class="page">${provider.name}</h1><p>${status(provider)}</p>
${message.notice ? html`<div class="notice" role="status">${message.notice}</div>` : ''}${errorBox(message.error)}
<section class="card"><h2>Connection</h2>
<p>${provider.testedAt ? html`${provider.testMessage} <span class="tertiary">(${istDateTime(provider.testedAt)})</span>` : 'Not tested since the last change.'}</p>
<form method="post" action="${action}/test">${hidden(csrf)}<button class="button" type="submit">Test connection</button></form>
${provider.enabled
  ? html`<form method="post" action="${action}/disable">${hidden(csrf)}<button class="button" type="submit">Switch off</button></form>`
  : html`<form method="post" action="${action}/enable">${hidden(csrf)}
${provider.paid ? html`<p><label><input type="checkbox" name="approve" value="yes" required> I approve using this paid provider.</label></p>` : ''}
<button class="button accent" type="submit">Switch on</button></form>`}</section>

<form method="post" action="${action}" class="card"><h2>Configuration</h2>${hidden(csrf)}${inputs(adapter, values, provider.secret !== null)}
${adapter.fields.some((field) => field.type === 'url')
  ? html`<div class="field"><label for="password">Your password (only when changing the address)</label><input id="password" name="password" type="password" autocomplete="current-password"></div>`
  : ''}
<button class="button accent" type="submit">Save changes</button></form>

<form method="post" action="${action}/remove" class="card"><h2>Remove</h2>${hidden(csrf)}
<p><label><input type="checkbox" required> Delete this provider and its saved key. Its usage this month stays counted.</label></p>
<button class="button danger" type="submit">Remove provider</button></form>`,
    csrf,
  );
};
