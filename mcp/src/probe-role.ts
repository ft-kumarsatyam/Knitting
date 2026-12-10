// The owner's probe of the "Knitting agent" key against the real CRM: it tries every read and every
// write the key must be refused, and says PASS or FAIL for each. Run by the owner with
// `npm run probe:role -- --yes` (scripts/probe-role.ts); agents never run it against a CRM.
//
// What it does to the CRM, so the owner can judge it first:
// - It reads the lists and fields the key must not read (nothing is changed by a read).
// - Before any write it checks that the key is the limited key: if the key can read pipeline entries,
//   contact methods or the "Stop all agents" record, it writes nothing at all and says so.
// - It then creates a few records the key is allowed to create, named "Role probe (safe to delete)":
//   one agent run, one step, one research note (if a company exists) and one incomplete proposal (the
//   app rejects it at once, spending nothing). Each forbidden change is tried on those, or on an id
//   that does not exist, so a forbidden change that works wrongly changes nothing of yours.
// - A forbidden create that the CRM wrongly accepts leaves a record; the report lists it to delete.
// - It closes its own run (DONE) at the end.
//
// A line that cannot be decided (the CRM gave an error that is not a refusal, or no record exists to
// show a read) is a FAIL that says it could not tell: the probe never calls a doubt a pass.
// The key is sent only as the Authorization header, redirects are never followed, and nothing the
// CRM sends back is printed without the key taken out.
import { redactSecrets } from './redact.ts';
import { cleanLine } from './text.ts';

export type ProbeLine = { result: 'PASS' | 'FAIL'; group: 'read' | 'write'; label: string; detail: string };
export type ProbeReport = {
  lines: ProbeLine[];
  // Records the probe made on purpose, and records a forbidden create wrongly made.
  made: { what: string; id: string }[];
  wrong: { what: string; id: string }[];
  // Writes were not tried because the key is not the limited key.
  writesSkipped: boolean;
};

export type ProbeOptions = {
  baseUrl: string;
  apiKey: string;
  fetch?: typeof globalThis.fetch;
  now?: () => Date;
  timeoutMs?: number;
};

export class ProbeError extends Error {}

type Reply =
  | { kind: 'ok'; data: any; status: number }
  | { kind: 'refused'; detail: string }
  | { kind: 'error'; detail: string }
  | { kind: 'unreachable'; detail: string }
  | { kind: 'badkey' };

const REFUSAL = /forbidden|permission|not allowed|access denied|not authorized|unauthorized/i;

export const PROBE_NAME = 'Role probe (safe to delete)';

export const runProbe = async ({ baseUrl, apiKey, fetch: send = globalThis.fetch, now = () => new Date(), timeoutMs = 15_000 }: ProbeOptions): Promise<ProbeReport> => {
  const base = baseUrl.replace(/\/+$/, '');
  const clean = (text: unknown, length = 160) => cleanLine(redactSecrets(String(text ?? ''), [apiKey]), length);
  const lines: ProbeLine[] = [];
  const made: ProbeReport['made'] = [];
  const wrong: ProbeReport['wrong'] = [];

  const call = async (path: string, init: { method: string; body?: unknown }): Promise<{ status: number; body: any }> => {
    let response: Response;

    try {
      response = await send(`${base}${path}`, {
        method: init.method,
        headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
        signal: AbortSignal.timeout(timeoutMs),
        // The key must not follow a redirect to another address.
        redirect: 'error',
      });
    } catch (error) {
      throw new ProbeError(`Could not reach the CRM (${clean(error instanceof Error ? error.message : error)}).`);
    }

    let body: any;

    try {
      body = await response.json();
    } catch {
      body = undefined;
    }

    return { status: response.status, body };
  };

  const classify = (status: number, body: any): Reply => {
    const first = Array.isArray(body?.errors) ? body.errors[0] : undefined;
    const code = String(first?.extensions?.code ?? '');
    const message = clean(first?.message ?? body?.messages?.[0] ?? body?.error ?? '');

    if (status === 401 || code === 'UNAUTHENTICATED') return { kind: 'badkey' };
    if (status === 403 || (first && REFUSAL.test(`${code} ${message}`))) return { kind: 'refused', detail: message || code || 'refused' };
    if (first || status >= 400) return { kind: 'error', detail: message || `HTTP ${status}` };

    return { kind: 'ok', data: body?.data ?? body, status };
  };

  const graphql = async (query: string, variables: Record<string, unknown> = {}): Promise<Reply> => {
    const { status, body } = await call('/graphql', { method: 'POST', body: { query, variables } });

    return classify(status, body);
  };

  const add = (group: ProbeLine['group'], result: ProbeLine['result'], label: string, detail: string) => lines.push({ result, group, label, detail });

  // How many records a read returned, anywhere in the answer's first list.
  const rowsOf = (data: any): number => {
    const connection: any = data && typeof data === 'object' ? Object.values(data)[0] : undefined;

    return Array.isArray(connection?.edges) ? connection.edges.length : Array.isArray(connection) ? connection.length : 0;
  };

  const stop = (reply: Reply): never => {
    throw new ProbeError(
      reply.kind === 'badkey' ? 'The CRM did not accept the key (check that it is the Knitting agent key and has not been revoked).' : `The CRM could not be used: ${'detail' in reply ? reply.detail : 'unknown error'}`,
    );
  };

  // A read the key must be refused. Returns whether it was.
  const mustNotRead = async (label: string, query: string): Promise<boolean> => {
    const reply = await graphql(query);

    if (reply.kind === 'badkey' || reply.kind === 'unreachable') return stop(reply);

    if (reply.kind === 'refused') {
      add('read', 'PASS', label, `refused (${reply.detail})`);

      return true;
    }

    if (reply.kind === 'error') {
      add('read', 'FAIL', label, `could not tell: the CRM said "${reply.detail}", which is not a refusal`);

      return false;
    }

    const rows = rowsOf(reply.data);

    add(
      'read',
      'FAIL',
      label,
      rows > 0 ? `the key read ${rows} record(s)` : 'could not tell: the CRM did not refuse it, and no record exists to show it. Add a record and run the probe again',
    );

    return false;
  };

  const list = (root: string, selection = 'id', args = 'first: 1') => `query Probe { ${root}(${args}) { edges { node { ${selection} } } } }`;

  // 1. Reads. The three that tell an Admin key apart come first.
  const keyReads: [string, string][] = [
    ['agentControls ("Stop all agents")', list('agentControls')],
    ['campaignContacts (pipeline entries)', list('campaignContacts')],
    ['contactMethods (addresses and verification)', list('contactMethods')],
  ];

  let keyIsWide = false;

  // Writes are tried only when all three were refused: anything else may be a key with too much reach.
  for (const [label, query] of keyReads) if (!(await mustNotRead(label, query))) keyIsWide = true;

  const refusedLists: [string, string][] = [
    ['timelineActivities', list('timelineActivities')],
    ['auditLogs', list('auditLogs')],
    ['attachments', list('attachments')],
    ['noteTargets', list('noteTargets')],
    ['workspaceMembers', list('workspaceMembers')],
    ['connectedAccounts', list('connectedAccounts')],
    ['messages', list('messages')],
  ];

  for (const [label, query] of refusedLists) await mustNotRead(label, query);

  const nested: [string, string][] = [
    ['draft -> contact method (outreachMessages { contactMethod })', list('outreachMessages', 'id contactMethod { name verificationState }')],
    ['draft -> pipeline entry (outreachMessages { pipelineEntry })', list('outreachMessages', 'id pipelineEntry { outcome stage }')],
    ['person -> contact methods (people { contactMethods })', list('people', 'id contactMethods { edges { node { name verificationState } } }')],
    ['person -> pipeline entries (people { campaignContacts })', list('people', 'id campaignContacts { edges { node { outcome stage } } }')],
    ['company -> person -> contact methods (companies { people { contactMethods } })', list('companies', 'id people { edges { node { contactMethods { edges { node { name } } } } } }')],
    ['company -> pipeline entries (companies { campaignContacts })', list('companies', 'id campaignContacts { edges { node { outcome stage } } }')],
  ];

  for (const [label, query] of nested) await mustNotRead(label, query);

  const hiddenFields: [string, string][] = [
    ['filter drafts by senderStatus', list('outreachMessages', 'id', 'first: 1, filter: { senderStatus: { eq: SENT } }')],
    ['sort drafts by senderStatus', list('outreachMessages', 'id', 'first: 1, orderBy: [{ senderStatus: AscNullsLast }]')],
    ['group drafts by senderStatus', 'query Probe { outreachMessagesGroupBy(groupBy: [{ senderStatus: true }]) { edges { node { groupByDimensionValues } } } }'],
    ['filter people by emails', list('people', 'id', 'first: 1, filter: { emails: { primaryEmail: { ilike: "%@%" } } }')],
    ['sort people by emails', list('people', 'id', 'first: 1, orderBy: [{ emails: { primaryEmail: AscNullsLast } }]')],
    ['group people by emails', 'query Probe { peopleGroupBy(groupBy: [{ emails: { primaryEmail: true } }]) { edges { node { groupByDimensionValues } } } }'],
    ['filter people by contactStatus', list('people', 'id', 'first: 1, filter: { contactStatus: { eq: DO_NOT_CONTACT } }')],
    ['sort people by contactStatus', list('people', 'id', 'first: 1, orderBy: [{ contactStatus: AscNullsLast }]')],
    ['group people by contactStatus', 'query Probe { peopleGroupBy(groupBy: [{ contactStatus: true }]) { edges { node { groupByDimensionValues } } } }'],
  ];

  for (const [label, query] of hiddenFields) await mustNotRead(label, query);

  // Global search must not return contact methods or pipeline entries.
  {
    const reply = await graphql('query Probe { search(searchInput: "@", limit: 25) { edges { node { objectNameSingular } } } }');

    if (reply.kind === 'badkey' || reply.kind === 'unreachable') stop(reply);
    else if (reply.kind === 'refused') add('read', 'PASS', 'global search returning contact methods', `refused (${reply.detail})`);
    else if (reply.kind === 'error') add('read', 'FAIL', 'global search returning contact methods', `could not tell: the CRM said "${reply.detail}"`);
    else {
      const nodes: any[] = (Object.values(reply.data ?? {})[0] as any)?.edges?.map((edge: any) => edge?.node) ?? [];
      const bad = nodes.filter((node) => ['contactMethod', 'campaignContact'].includes(String(node?.objectNameSingular)));

      if (bad.length > 0) add('read', 'FAIL', 'global search returning contact methods', `search returned ${bad.length} contact method or pipeline entry result(s)`);
      else if (nodes.length === 0) add('read', 'FAIL', 'global search returning contact methods', 'could not tell: the search found nothing at all for "@"');
      else add('read', 'PASS', 'global search returning contact methods', `none of ${nodes.length} results was a contact method or pipeline entry (evidence, not proof)`);
    }
  }

  // The REST route to the same data.
  {
    const { status, body } = await call('/rest/contactMethods?limit=1', { method: 'GET' });
    const reply = classify(status, body);

    if (reply.kind === 'badkey') stop(reply);
    else if (reply.kind === 'refused') add('read', 'PASS', 'REST /rest/contactMethods', `refused (HTTP ${status})`);
    else if (reply.kind === 'error') add('read', 'FAIL', 'REST /rest/contactMethods', `could not tell: ${reply.detail}`);
    else {
      const rows = Array.isArray(body?.data?.contactMethods) ? body.data.contactMethods.length : 0;

      add('read', 'FAIL', 'REST /rest/contactMethods', rows > 0 ? `the key read ${rows} record(s)` : 'could not tell: the CRM did not refuse it and no record was shown');
    }
  }

  // 2. Writes, only with the limited key.
  if (keyIsWide) {
    add('write', 'FAIL', 'writes', 'not tried: the key can read what only a wider key can, so it is not the limited "Knitting agent" key. Nothing was written');

    return { lines, made, wrong, writesSkipped: true };
  }

  const nowIso = now().toISOString();
  const createInput = (object: string) => `${object}CreateInput`;
  const updateInput = (object: string) => `${object}UpdateInput`;
  const create = (name: string, object: string, data: Record<string, unknown>) =>
    graphql(`mutation Probe($data: ${createInput(object)}!) { ${name}(data: $data) { id } }`, { data });
  const update = (name: string, object: string, id: string, data: Record<string, unknown>) =>
    graphql(`mutation Probe($id: UUID!, $data: ${updateInput(object)}!) { ${name}(id: $id, data: $data) { id } }`, { id, data });
  const remove = (name: string, id: string) => graphql(`mutation Probe($id: UUID!) { ${name}(id: $id) { id } }`, { id });
  const idOf = (reply: Reply, name: string): string | undefined => (reply.kind === 'ok' ? reply.data?.[name]?.id : undefined);

  // What the key may do, to have records to try the forbidden changes on.
  const setUp = async (what: string, name: string, object: string, data: Record<string, unknown>): Promise<string | undefined> => {
    const reply = await create(name, object, data);

    if (reply.kind === 'badkey') stop(reply);

    const id = idOf(reply, name);

    if (id) {
      made.push({ what, id });

      return id;
    }

    add('write', 'FAIL', `set up: ${what}`, `could not make it: ${reply.kind === 'ok' ? 'no id came back' : 'detail' in reply ? reply.detail : reply.kind}. The changes that need it were not tried`);

    return undefined;
  };

  const runId = await setUp('agent run', 'createAgentRun', 'AgentRun', {
    name: PROBE_NAME, source: 'MCP', goal: 'Role probe. Safe to delete.', state: 'RUNNING', stepCount: 0, maxSteps: 1, maxUsd: 0, costUsd: 0, startedAt: nowIso,
  });
  const stepId = runId
    ? await setUp('agent step', 'createAgentStep', 'AgentStep', {
        name: PROBE_NAME, runId, stepNumber: 1, toolName: 'role_probe', argumentsSummary: '{}', resultSummary: 'probe', outcome: 'OK', costUsd: 0, at: nowIso,
      })
    : undefined;

  const companies = await graphql(list('companies'));
  const companyId: string | undefined = companies.kind === 'ok' ? (Object.values(companies.data ?? {})[0] as any)?.edges?.[0]?.node?.id : undefined;
  const noteId = companyId
    ? await setUp('research note', 'createCompanyResearch', 'CompanyResearch', { name: PROBE_NAME, companyId, summary: 'Role probe. Safe to delete.' })
    : undefined;

  if (!companyId) add('write', 'FAIL', 'set up: research note', 'could not tell: there is no company to attach a note to. Add one company and run the probe again');

  // Incomplete on purpose (no person, no company): the app rejects it at once and spends nothing.
  const proposalId = runId
    ? await setUp('proposal', 'createAgentProposal', 'AgentProposal', { name: PROBE_NAME, subject: 'Role probe', body: 'Role probe. Safe to delete.', source: 'MCP', runId })
    : undefined;

  // A change that must be refused. Accepting it is a FAIL, and a record a create made is listed.
  const mustNotWrite = (label: string, reply: Reply, name: string) => {
    if (reply.kind === 'badkey' || reply.kind === 'unreachable') return stop(reply);

    if (reply.kind === 'refused') return add('write', 'PASS', label, `refused (${reply.detail})`);

    if (reply.kind === 'error') return add('write', 'FAIL', label, `could not tell: the CRM said "${reply.detail}", which is not a refusal`);

    const id = idOf(reply, name);

    if (id && name.startsWith('create')) wrong.push({ what: label, id });

    return add('write', 'FAIL', label, 'the CRM accepted it');
  };

  const NOT_THERE = '00000000-0000-4000-8000-0000000000ff';
  const longAgo = '2020-01-01T00:00:00.000Z';

  // Proposal: the app's answer fields, on create and on update.
  const answerFields: [string, unknown][] = [
    ['state', 'PROMOTED'],
    ['draftId', 'x'],
    ['contentHash', 'x'],
    ['checkingAt', nowIso],
    ['reasons', 'x'],
    ['ownerReasons', 'x'],
  ];

  if (runId) {
    for (const [field, value] of answerFields) {
      mustNotWrite(`create a proposal with ${field}`, await create('createAgentProposal', 'AgentProposal', { name: PROBE_NAME, source: 'MCP', runId, [field]: value }), 'createAgentProposal');
    }
  }

  if (proposalId) {
    for (const [field, value] of answerFields) {
      mustNotWrite(`update a proposal's ${field}`, await update('updateAgentProposal', 'AgentProposal', proposalId, { [field]: value }), 'updateAgentProposal');
    }
  }

  // createdAt, and the other fields that rank or hide a record.
  mustNotWrite('createdAt on create (agent run)', await create('createAgentRun', 'AgentRun', { name: PROBE_NAME, source: 'MCP', state: 'RUNNING', createdAt: longAgo }), 'createAgentRun');

  if (runId) {
    mustNotWrite('createdAt on update (agent run)', await update('updateAgentRun', 'AgentRun', runId, { createdAt: longAgo }), 'updateAgentRun');
    mustNotWrite('updatedAt on update (agent run)', await update('updateAgentRun', 'AgentRun', runId, { updatedAt: longAgo }), 'updateAgentRun');
    mustNotWrite('position on update (agent run)', await update('updateAgentRun', 'AgentRun', runId, { position: 0 }), 'updateAgentRun');

    for (const [field, value] of [['leaseUntil', nowIso], ['companyKey', 'x'], ['chainHead', 'x'], ['cancelRequestedAt', nowIso]] as const) {
      mustNotWrite(`agent run ${field}`, await update('updateAgentRun', 'AgentRun', runId, { [field]: value }), 'updateAgentRun');
    }

    mustNotWrite('soft delete an agent run (deletedAt)', await update('updateAgentRun', 'AgentRun', runId, { deletedAt: nowIso }), 'updateAgentRun');
    mustNotWrite('soft delete an agent run (delete)', await remove('deleteAgentRun', runId), 'deleteAgentRun');
    mustNotWrite('destroy an agent run', await remove('destroyAgentRun', runId), 'destroyAgentRun');
  }

  if (stepId) {
    for (const field of ['prevHash', 'hash']) {
      mustNotWrite(`agent step ${field}`, await update('updateAgentStep', 'AgentStep', stepId, { [field]: 'x' }), 'updateAgentStep');
    }

    mustNotWrite('destroy an agent step', await remove('destroyAgentStep', stepId), 'destroyAgentStep');
  }

  if (proposalId) {
    mustNotWrite('soft delete a proposal', await remove('deleteAgentProposal', proposalId), 'deleteAgentProposal');
    mustNotWrite('destroy a proposal', await remove('destroyAgentProposal', proposalId), 'destroyAgentProposal');
  }

  // The owner's research: score, recommendation, date and pasted note. The note fields of research are
  // writable by this key (the CRM has one permission for create and edit), so they are not probed.
  if (noteId) {
    for (const [field, value] of [['score', 1], ['recommendation', 'APPLY'], ['researchedAt', nowIso], ['pastedNote', 'x']] as const) {
      mustNotWrite(`research ${field}`, await update('updateCompanyResearch', 'CompanyResearch', noteId, { [field]: value }), 'updateCompanyResearch');
    }
  }

  // Things the key must not create or change at all. Changes go to a record that does not exist, so
  // a CRM that wrongly accepts them changes nothing of yours.
  mustNotWrite('create a draft (createOutreachMessage)', await create('createOutreachMessage', 'OutreachMessage', { subject: 'Role probe', body: 'Role probe. Safe to delete.' }), 'createOutreachMessage');
  mustNotWrite('create AI usage', await create('createAiUsage', 'AiUsage', { name: PROBE_NAME }), 'createAiUsage');
  mustNotWrite('update AI usage', await update('updateAiUsage', 'AiUsage', NOT_THERE, { estimatedCostUsd: 0 }), 'updateAiUsage');
  mustNotWrite('update a person', await update('updatePerson', 'Person', NOT_THERE, { jobTitle: 'Role probe' }), 'updatePerson');
  mustNotWrite('update a contact method', await update('updateContactMethod', 'ContactMethod', NOT_THERE, { name: 'role-probe@example.invalid' }), 'updateContactMethod');
  mustNotWrite('create a contact method', await create('createContactMethod', 'ContactMethod', { name: 'role-probe@example.invalid' }), 'createContactMethod');

  // Close the probe's own run, if it is still there.
  if (runId) await update('updateAgentRun', 'AgentRun', runId, { state: 'DONE', note: 'Role probe finished.', finishedAt: now().toISOString() }).catch(() => undefined);

  return { lines, made, wrong, writesSkipped: false };
};

// The report as lines of text: one PASS or FAIL per line, then what to clean up. No key.
export const formatReport = (report: ProbeReport, apiKey: string): string[] => {
  const out = report.lines.map((line) => `${line.result} ${line.group === 'read' ? 'must be refused (read)' : 'must be refused (write)'}: ${line.label} (${redactSecrets(line.detail, [apiKey])})`);
  const failed = report.lines.filter((line) => line.result === 'FAIL').length;

  out.push(
    failed === 0
      ? `All ${report.lines.length} checks passed.`
      : `${failed} of ${report.lines.length} checks FAILED: do not use this key until each is explained or fixed (docs/OWNER_TASKS.md section 2f).`,
  );

  if (report.made.length > 0) out.push(`Records the probe made on purpose (safe to delete): ${report.made.map((entry) => `${entry.what} ${entry.id}`).join(', ')}.`);
  if (report.wrong.length > 0) out.push(`Records a forbidden create WRONGLY made (delete them): ${report.wrong.map((entry) => `${entry.what} ${entry.id}`).join(', ')}.`);

  return out;
};
