// Nothing is fetched from a provider the owner has not approved. Every fetch goes through
// gatedFetcher, and a rule that cannot be read allows nothing.
import { type CrmClient, createRecord, listRecords, updateRecord } from 'src/discovery/crm';
import { type Fetcher, SourceError } from 'src/discovery/http/fetcher';
import { providerByKey, providerForHost, PROVIDERS } from 'src/discovery/registry';
import { addGreenhousePay } from 'src/discovery/sources/greenhouse';
import { cleanLine } from 'src/discovery/text';
import { type RegistryEntry, REVIEW_STATUSES, type ReviewInput, type ReviewStatus } from 'src/discovery/types';

export type SourceRule = {
  id: string;
  providerKey: string;
  reviewStatus: ReviewStatus;
  reviewedOn?: string | null;
  reviewNote?: string | null;
  isOn?: boolean | null;
  deletedAt?: string | null;
};

const FIELDS = { providerKey: true, reviewStatus: true, reviewedOn: true, reviewNote: true, isOn: true, deletedAt: true };
const WHERE = 'under Sources in the sidebar';

// Deleted rules are left out: a deleted approval approves nothing.
export const readRules = (client: CrmClient): Promise<SourceRule[]> => listRecords(client, 'sourceRules', FIELDS, {});

// A real calendar day, no later than tomorrow: the owner's day can be ahead of the server's.
const reviewDay = (value: unknown, now: Date): string | undefined => {
  const day = typeof value === 'string' ? value.slice(0, 10) : '';
  const time = /^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.parse(`${day}T00:00:00Z`) : Number.NaN;

  if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== day) return undefined;

  return day <= new Date(now.getTime() + 86_400_000).toISOString().slice(0, 10) ? day : undefined;
};

export const blockedReason = (rules: SourceRule[], key: string, now: Date): string | undefined => {
  const provider = providerByKey(key);

  if (!provider?.connector) return `${provider?.name ?? key} is opened by hand. Knitting does not fetch it.`;

  const rule = rules.find((entry) => entry.providerKey === key && !entry.deletedAt);

  if (!rule || rule.reviewStatus === 'UNREVIEWED') return `${provider.name} is not reviewed yet. Review it ${WHERE}.`;
  if (rule.reviewStatus !== 'APPROVED') return `${provider.name} is not approved. Change that ${WHERE}.`;
  if (!reviewDay(rule.reviewedOn, now)) return `The review of ${provider.name} has no valid date. Review it again ${WHERE}.`;

  return rule.isOn === true ? undefined : `${provider.name} is switched off ${WHERE}.`;
};

export const gatedFetcher = (fetcher: Fetcher, rules: SourceRule[], key: string, now: Date): Fetcher => ({
  get: async (url, options) => {
    const refuse = (reason: string | undefined) => {
      if (reason) throw new SourceError('not approved', reason);
    };

    refuse(blockedReason(rules, key, now));

    return fetcher.get(url, {
      ...options,
      // A careers page, or a redirect, must not reach a provider that is not approved itself.
      allow: (next) => {
        const owner = providerForHost(next.hostname);

        if (owner && owner.key !== key) refuse(blockedReason(rules, owner.key, now));
      },
    });
  },
});

// Greenhouse pay is a request of its own, made when jobs are imported.
export const gatedPay =
  (client: CrmClient, fetcher: Fetcher, now: () => Date) =>
  async (jobs: Parameters<typeof addGreenhousePay>[1]) => {
    // Rules that cannot be read allow nothing: the jobs are saved without pay.
    const rules = await readRules(client).catch(() => []);

    await addGreenhousePay(gatedFetcher(fetcher, rules, 'GREENHOUSE', now()), jobs);
  };

export const listRegistry = async (client: CrmClient, now: Date): Promise<RegistryEntry[]> => {
  const rules = await readRules(client);
  const saved = await listRecords(
    client,
    'discoverySources',
    { kind: true, lastRunAt: true, lastState: true, lastMessage: true, runOnSchedule: true, isEnabled: true },
    {},
  );

  return PROVIDERS.map((provider): RegistryEntry => {
    const rule = rules.find((entry) => entry.providerKey === provider.key);
    const records = saved
      .filter((record) => record.kind === provider.key)
      .sort((a, b) => String(b.lastRunAt ?? '').localeCompare(String(a.lastRunAt ?? '')));
    const blocked = blockedReason(rules, provider.key, now);

    return {
      ...provider,
      reviewStatus: rule?.reviewStatus ?? (provider.connector ? 'UNREVIEWED' : 'MANUAL_ONLY'),
      reviewedOn: rule?.reviewedOn?.slice(0, 10) || undefined,
      reviewNote: rule?.reviewNote || undefined,
      isOn: provider.connector && rule?.isOn === true,
      blocked,
      lastRunAt: records[0]?.lastRunAt ?? undefined,
      lastError: records.find((record) => record.lastState === 'FAILED')?.lastMessage ?? undefined,
      paused: blocked ? records.filter((record) => record.runOnSchedule === true && record.isEnabled !== false).length : 0,
    };
  });
};

// Deleted ones too: a rule the owner deleted is not silently made again.
const findRule = async (client: CrmClient, key: string): Promise<SourceRule | undefined> =>
  (await listRecords(client, 'sourceRules', FIELDS)).find((entry) => entry.providerKey === key);

const RESTORE_FIRST = 'This rule was deleted. Restore it from the CRM’s deleted records first.';

export const recordReview = async (client: CrmClient, input: ReviewInput, now: Date): Promise<{ recordId: string }> => {
  const provider = providerByKey(input?.providerKey);

  if (!provider) throw new Error('Knitting does not know this source.');

  const { reviewStatus } = input;

  if (!REVIEW_STATUSES.includes(reviewStatus)) throw new Error('Choose what you decided.');
  if (reviewStatus === 'APPROVED' && !provider.connector) {
    throw new Error(`Knitting has no way to read ${provider.name}, so it cannot be approved.`);
  }

  const reviewedOn = reviewStatus === 'UNREVIEWED' ? undefined : reviewDay(input.reviewedOn, now);

  if (!reviewedOn && (input.reviewedOn || !['UNREVIEWED', 'DISABLED'].includes(reviewStatus))) {
    throw new Error('Give the day you checked, as 2026-12-08, not in the future.');
  }

  const reviewNote = cleanLine(input.reviewNote, 500);

  if (reviewStatus === 'APPROVED' && provider.verdict === 'Not allowed' && !reviewNote) {
    throw new Error(`The terms of ${provider.name} were read as not allowing this. Write why you may use it.`);
  }

  const data = {
    reviewStatus,
    reviewedOn: reviewedOn ?? null,
    reviewNote,
    isOn: reviewStatus === 'APPROVED',
  };
  const existing = await findRule(client, provider.key);

  if (existing?.deletedAt) throw new Error(RESTORE_FIRST);

  if (existing) {
    await updateRecord(client, 'sourceRule', existing.id, data);

    return { recordId: existing.id };
  }

  return { recordId: await createRecord(client, 'sourceRule', { name: provider.name, providerKey: provider.key, ...data }) };
};

export const setSourceOn = async (
  client: CrmClient,
  { providerKey, on }: { providerKey: string; on: boolean },
): Promise<{ recordId: string }> => {
  const existing = await findRule(client, providerKey);

  if (existing?.deletedAt) throw new Error(RESTORE_FIRST);
  if (!existing || (on === true && existing.reviewStatus !== 'APPROVED')) throw new Error('Approve this source first.');

  await updateRecord(client, 'sourceRule', existing.id, { isOn: on === true });

  return { recordId: existing.id };
};
