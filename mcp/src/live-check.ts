// The live check of the "Knitting agent" key against the real CRM: what it must not read is
// refused, and what the tools need is readable. It only reads; it writes nothing, so it cannot show
// that a locked field is locked: that is `npm run probe:role` (src/probe-role.ts), which tries the writes.
// Run by the owner with `npm run check:role` (scripts/check-role.ts).
import { type Crm, CrmError } from './crm.ts';

type Probe = { label: string; list: string; fields: string; expect: 'refused' | 'readable' };

// Field paths are written as the GraphQL selection.
export const PROBES: Probe[] = [
  { label: 'pipeline entries', list: 'campaignContacts', fields: 'id', expect: 'refused' },
  { label: 'pipeline entry outcome', list: 'campaignContacts', fields: 'outcome', expect: 'refused' },
  { label: 'the "Stop all agents" record', list: 'agentControls', fields: 'id', expect: 'refused' },
  { label: 'contact methods (addresses)', list: 'contactMethods', fields: 'id', expect: 'refused' },
  { label: 'proposal ownerReasons (the owner\'s detailed reasons)', list: 'agentProposals', fields: 'ownerReasons', expect: 'refused' },
  ...['verificationState', 'verifiedAddress', 'source'].map(
    (field): Probe => ({ label: `contact method ${field}`, list: 'contactMethods', fields: field, expect: 'refused' }),
  ),
  ...['senderStatus', 'sentAt', 'gmailMessageId', 'gmailThreadId'].map(
    (field): Probe => ({ label: `draft ${field} (sender copy)`, list: 'outreachMessages', fields: field, expect: 'refused' }),
  ),
  { label: 'person emails', list: 'people', fields: 'emails { primaryEmail }', expect: 'refused' },
  { label: 'person phones', list: 'people', fields: 'phones { primaryPhoneNumber }', expect: 'refused' },
  { label: 'person LinkedIn', list: 'people', fields: 'linkedinLink { primaryLinkUrl }', expect: 'refused' },
  { label: 'company names', list: 'companies', fields: 'name', expect: 'readable' },
  { label: 'person names and titles', list: 'people', fields: 'name { firstName lastName } jobTitle companyId', expect: 'readable' },
  { label: 'job openings', list: 'jobOpenings', fields: 'name listingState', expect: 'readable' },
  { label: 'research', list: 'companyResearches', fields: 'summary', expect: 'readable' },
  { label: 'draft text', list: 'outreachMessages', fields: 'subject body', expect: 'readable' },
  { label: 'profile skills', list: 'candidateSkills', fields: 'name approvedForOutreach', expect: 'readable' },
  { label: 'AI usage', list: 'aiUsages', fields: 'estimatedCostUsd', expect: 'readable' },
  { label: 'agent runs', list: 'agentRuns', fields: 'name', expect: 'readable' },
  { label: 'agent proposals (state, reasons, draft id)', list: 'agentProposals', fields: 'state reasons draftId runId companyId', expect: 'readable' },
];

export type ProbeResult = { label: string; expect: Probe['expect']; result: 'PASS' | 'FAIL' | 'UNCLEAR'; detail: string };

const hasValue = (value: unknown): boolean =>
  value !== null &&
  value !== undefined &&
  value !== '' &&
  (typeof value !== 'object' || Object.values(value as object).some(hasValue));

export const runLiveCheck = async (crm: Crm): Promise<ProbeResult[]> => {
  const results: ProbeResult[] = [];

  for (const probe of PROBES) {
    const base = { label: probe.label, expect: probe.expect };

    try {
      const data = await crm.query(`query Probe { ${probe.list}(first: 5) { edges { node { id ${probe.fields} } } } }`);
      const nodes = (data?.[probe.list]?.edges ?? []).map((edge: any) => edge?.node ?? {});

      if (probe.expect === 'readable') {
        results.push({ ...base, result: 'PASS', detail: `read ${nodes.length} records` });
      } else {
        // Only the probed fields count, whatever else the reply holds.
        const probed = probe.fields.replace(/\{[^}]*\}/g, ' ').split(/\s+/).filter((name) => name && name !== 'id');
        const shown = nodes.some((node: Record<string, unknown>) => probed.some((name) => hasValue(node[name])));
        const anyRecord = probe.fields === 'id' ? nodes.length > 0 : shown;

        results.push(
          anyRecord
            ? { ...base, result: 'FAIL', detail: 'the key read it' }
            : { ...base, result: 'UNCLEAR', detail: 'no error, but no record had a value; add one and run the check again' },
        );
      }
    } catch (error) {
      const forbidden = error instanceof CrmError && error.kind === 'forbidden';
      const detail = error instanceof Error ? error.message : String(error);

      if (error instanceof CrmError && (error.kind === 'unreachable' || error.kind === 'unauthenticated')) throw error;

      results.push({
        ...base,
        result: probe.expect === 'refused' ? (forbidden ? 'PASS' : 'UNCLEAR') : 'FAIL',
        detail,
      });
    }
  }

  return results;
};
