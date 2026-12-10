// A stand-in for the CRM with the permissions of the "Knitting agent" role, to run the owner's probe
// (src/probe-role.ts) against. Each `leak` switches one permission wrong, so a test can show the probe
// notices it. It proves what the probe reports; it proves nothing about what the real CRM enforces.
export const PROBE_KEY = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJwcm9iZS1rZXktZm9yLXRlc3RzIn0.cHJvYmUtc2lnbmF0dXJl';

export type Leak =
  | 'agentControls' | 'campaignContacts' | 'contactMethods' | 'timelineActivities' | 'messages'
  | 'nested' | 'filter' | 'search' | 'rest'
  | 'createdAt' | 'updatedAt' | 'delete' | 'destroy'
  | 'proposal-state' | 'proposal-create-state' | 'reasons' | 'ownerReasons'
  | 'research-score' | 'lease' | 'hash' | 'createOutreachMessage' | 'createAiUsage' | 'updateAiUsage' | 'updatePerson' | 'updateContactMethod';

const WRITABLE: Record<string, string[]> = {
  AgentRun: ['name', 'source', 'goal', 'state', 'stepCount', 'maxSteps', 'maxUsd', 'costUsd', 'note', 'model', 'promptVersion', 'startedAt', 'finishedAt'],
  AgentStep: ['name', 'runId', 'stepNumber', 'toolName', 'argumentsSummary', 'resultSummary', 'outcome', 'costUsd', 'at'],
  CompanyResearch: ['name', 'companyId', 'summary', 'hiringSignals', 'technologySignals', 'unknowns', 'evidence', 'model', 'promptVersion'],
  AgentProposal: ['name', 'subject', 'body', 'evidenceIds', 'jobOpeningId', 'source', 'runId', 'personId', 'companyId'],
};

const ROOT_READABLE = ['companies', 'people', 'outreachMessages', 'jobOpenings', 'aiUsages', 'agentRuns'];
const ROOT_FORBIDDEN = ['agentControls', 'campaignContacts', 'contactMethods', 'timelineActivities', 'auditLogs', 'attachments', 'noteTargets', 'workspaceMembers', 'connectedAccounts', 'messages'];

export type ProbeCrmOptions = {
  leaks?: Leak[];
  // Records that exist to be read (true by default); false is a CRM with nothing in it.
  rows?: boolean;
  // The key is refused as invalid.
  badKey?: boolean;
  // Every error message echoes the key (and a Bearer header).
  echoKey?: boolean;
  // The company the probe may attach a note to.
  company?: boolean;
};

export const probeCrm = (options: ProbeCrmOptions = {}) => {
  const leaks = new Set<Leak>(options.leaks ?? []);
  const haveRows = options.rows !== false;
  const requests: { path: string; method: string; body: any; init: RequestInit }[] = [];
  const records = new Map<string, { object: string; data: Record<string, any> }>();
  let next = 1;

  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const forbidden = (what: string) => json({ errors: [{ message: `Permission denied: ${what}${options.echoKey ? ` (token ${PROBE_KEY})` : ''}`, extensions: { code: 'FORBIDDEN' } }] });
  const edges = (nodes: any[]) => ({ edges: nodes.map((node) => ({ node })), pageInfo: { hasNextPage: false } });
  const row = (root: string) => (haveRows && (root !== 'companies' || options.company !== false) ? [{ id: `${root}-1`, objectNameSingular: 'company' }] : []);

  const fetch = (async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname;
    const body = init.body ? JSON.parse(String(init.body)) : undefined;

    requests.push({ path, method: String(init.method), body, init });

    if (options.badKey) return json({ errors: [{ message: 'Unauthorized', extensions: { code: 'UNAUTHENTICATED' } }] }, 401);
    if (path === '/rest/contactMethods') return leaks.has('rest') ? json({ data: { contactMethods: [{ id: 'm1', name: 'a@b.example' }] } }) : json({ messages: ['Forbidden'] }, 403);

    const query: string = body?.query ?? '';
    const root = /\{\s*(\w+)\s*\(/.exec(query)?.[1] ?? '';

    if (/^\s*mutation\b/.test(query)) {
      const { id, data } = body.variables ?? {};
      const object = /\$data:\s*(\w+?)(Create|Update)Input/.exec(query)?.[1] ?? '';
      const verb = /^(create|update|delete|destroy)/.exec(root)?.[1];

      if (verb === 'delete') return leaks.has('delete') ? json({ data: { [root]: { id } } }) : forbidden('delete');
      if (verb === 'destroy') return leaks.has('destroy') ? json({ data: { [root]: { id } } }) : forbidden('destroy');

      const target = root.replace(/^(create|update)/, '');
      const allowedObject = target in WRITABLE;
      const extraWritable: string[] = [];

      if (leaks.has('createdAt')) extraWritable.push('createdAt');
      if (leaks.has('updatedAt')) extraWritable.push('updatedAt');
      if (leaks.has('proposal-state') && target === 'AgentProposal') extraWritable.push('state', 'draftId', 'contentHash', 'checkingAt');
      if (leaks.has('proposal-create-state') && root === 'createAgentProposal') extraWritable.push('state');
      if (leaks.has('reasons') && target === 'AgentProposal') extraWritable.push('reasons');
      if (leaks.has('ownerReasons') && target === 'AgentProposal') extraWritable.push('ownerReasons');
      if (leaks.has('research-score') && target === 'CompanyResearch') extraWritable.push('score', 'recommendation', 'researchedAt', 'pastedNote');
      if (leaks.has('lease') && target === 'AgentRun') extraWritable.push('leaseUntil', 'companyKey', 'chainHead', 'cancelRequestedAt');
      if (leaks.has('hash') && target === 'AgentStep') extraWritable.push('prevHash', 'hash');

      const wholeObjectLeak: Record<string, Leak> = {
        OutreachMessage: 'createOutreachMessage', AiUsage: root === 'createAiUsage' ? 'createAiUsage' : 'updateAiUsage', Person: 'updatePerson', ContactMethod: 'updateContactMethod',
      };

      if (!allowedObject) {
        if (wholeObjectLeak[target] && leaks.has(wholeObjectLeak[target]!)) return json({ data: { [root]: { id: id ?? `new-${next++}` } } });

        return forbidden(root);
      }

      const fields = Object.keys(data ?? {});
      const bad = fields.filter((field) => ![...WRITABLE[target]!, ...extraWritable].includes(field));

      if (bad.length > 0) return forbidden(`${root} ${bad.join(', ')}`);

      if (verb === 'create') {
        const newId = `${target.toLowerCase()}-${next++}`;

        records.set(newId, { object: target, data: { ...data } });

        return json({ data: { [root]: { id: newId } } });
      }

      const found = records.get(String(id));

      if (!found) return json({ errors: [{ message: 'Record not found', extensions: { code: 'NOT_FOUND' } }] });

      Object.assign(found.data, data);

      return json({ data: { [root]: { id } } });
    }

    if (root === 'search') {
      return json({ data: { search: edges(haveRows ? [{ objectNameSingular: 'company' }, ...(leaks.has('search') ? [{ objectNameSingular: 'contactMethod' }] : [])] : []) } });
    }

    if (ROOT_FORBIDDEN.includes(root)) {
      return leaks.has(root as Leak) ? json({ data: { [root]: edges(haveRows ? [{ id: `${root}-1` }] : []) } }) : forbidden(root);
    }

    const sensitive = /senderStatus|emails|contactStatus/.test(query);

    if (sensitive && !leaks.has('filter')) return forbidden('a field of that object');

    if (/(contactMethod|pipelineEntry|contactMethods|campaignContacts)\s*\{/.test(query.replace(/^[^{]*\{\s*\w+\([^)]*\)\s*\{\s*edges\s*\{\s*node\s*\{/, '')) && !leaks.has('nested')) {
      return forbidden('a relation');
    }

    if (root.endsWith('GroupBy')) return json({ data: { [root]: edges(haveRows ? [{ groupByDimensionValues: ['x'] }] : []) } });

    if (ROOT_READABLE.includes(root)) return json({ data: { [root]: edges(row(root)) } });

    return json({ errors: [{ message: `Cannot query field "${root}"`, extensions: { code: 'GRAPHQL_VALIDATION_FAILED' } }] });
  }) as unknown as typeof globalThis.fetch;

  return { fetch, requests, records, mutations: () => requests.filter((entry) => /^\s*mutation\b/.test(entry.body?.query ?? '')) };
};
