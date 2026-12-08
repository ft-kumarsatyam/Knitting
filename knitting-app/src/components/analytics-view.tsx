import { type ReactNode } from 'react';

import {
  type AnalyticsData,
  budgetStanding,
  formatCount,
  formatUsd,
  isEmpty,
  MAX_LISTED,
  PERIOD_OPTIONS,
  type PeriodKey,
  replyCount,
  replyRateText,
  shareText,
} from 'src/components/analytics-model';
import { type AiSettings } from 'src/ai/settings';
import { OUTCOME_DISPLAY, OUTCOME_VALUES } from 'src/components/outcome-model';
import { color, ErrorMessage, ExternalLink, Note, pageStyle, radius, Section, SkeletonRows, Small, StatusTag, visuallyHidden } from 'src/components/ui';

export const ANALYTICS_TEXT = {
  title: 'Analytics',
  subtitle: 'Counts recorded in Knitting. Nothing here is a target or a guess; estimates say so.',
  empty: 'Nothing to measure yet. Numbers appear after your first discovery run or sent email.',
  error: (message: string) => `Could not load analytics: ${message}`,
  copy: 'copy from the sender',
  outcomesNote:
    'All time: Knitting does not store when an outcome was recorded, so this section does not follow the period. Outcomes are the ones you set on pipeline entries.',
  noCost: 'Knitting does not record what each provider charges, so cost per valid address is not shown.',
  aiNote: 'As recorded in Knitting. The real bill is in the Anthropic Console.',
};

const compact = (value: number) =>
  value >= 1_000_000 ? `${(value / 1_000_000).toFixed(1)}M` : value >= 10_000 ? `${Math.round(value / 1_000)}K` : formatCount(value);

// Two or three exclusive options (DESIGN.md SegmentedControl), built from plain buttons.
export const PeriodControl = ({ value, onChange }: { value: PeriodKey; onChange: (value: PeriodKey) => void }) => (
  <div
    role="group"
    aria-label="Period"
    style={{ display: 'inline-flex', flexWrap: 'wrap', padding: 2, gap: 2, border: `1px solid ${color.outline}`, borderRadius: radius, background: color.surface }}
  >
    {PERIOD_OPTIONS.map((option) => {
      const selected = option.value === value;

      return (
        <button
          key={option.value}
          type="button"
          aria-pressed={selected}
          onClick={() => onChange(option.value)}
          style={{
            height: 28,
            padding: '0 10px',
            border: selected ? `1px solid ${color.outline}` : '1px solid transparent',
            borderRadius: 'var(--t-border-radius-sm, 4px)',
            background: selected ? color.page : 'none',
            color: selected ? color.text : color.secondary,
            font: 'inherit',
            fontWeight: selected ? 600 : 500,
            cursor: 'pointer',
          }}
        >
          {option.label}
          {/* The renderer may drop aria-pressed, so the choice is also said in words. */}
          {selected && <span style={visuallyHidden}>, shown</span>}
        </button>
      );
    })}
  </div>
);

type Cell = ReactNode;

const LONG_WORD = /[^\s-]{16,}|\S{24,}/;

const cellStyle = { padding: '8px 6px 8px 2px', borderBottom: `1px solid ${color.line}`, verticalAlign: 'top' } as const;

// Settings-style table: first column primary, the rest secondary and right aligned. Cells wrap so it fits a narrow
// screen between words. Only a name with a very long unbroken part (a file name) may break anywhere, because that also
// lets its column shrink to a few letters. The frame still scrolls if that is not enough.
export const DataTable = ({ label, columns, rows, empty }: { label: string; columns: string[]; rows: Cell[][]; empty?: string }) => (
  <div role="region" aria-label={label} tabIndex={0} style={{ overflowX: 'auto', maxWidth: '100%' }}>
    <table style={{ width: '100%', borderCollapse: 'collapse', fontVariantNumeric: 'tabular-nums' }}>
      <thead>
        <tr>
          {columns.map((column, at) => (
            <th
              key={column}
              scope="col"
              style={{
                ...cellStyle,
                textAlign: at === 0 ? 'left' : 'right',
                fontSize: 12,
                fontWeight: 500,
                color: color.tertiary,
                overflowWrap: 'normal',
              }}
            >
              {column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 ? (
          <tr>
            <td colSpan={columns.length} style={{ ...cellStyle, color: color.tertiary }}>
              {empty}
            </td>
          </tr>
        ) : (
          rows.map((row, rowAt) => (
            <tr key={rowAt}>
              {row.map((cell, at) =>
                at === 0 ? (
                  <th key={at} scope="row" style={{ ...cellStyle, textAlign: 'left', fontWeight: 400, color: color.text, overflowWrap: typeof cell === 'string' && LONG_WORD.test(cell) ? 'anywhere' : 'break-word' }}>
                    {cell}
                  </th>
                ) : (
                  <td key={at} style={{ ...cellStyle, textAlign: 'right', color: color.secondary, overflowWrap: 'normal' }}>
                    {cell}
                  </td>
                ),
              )}
            </tr>
          ))
        )}
      </tbody>
    </table>
  </div>
);

const Quiet = ({ children }: { children: ReactNode }) => <span style={{ color: color.tertiary }}>{children}</span>;

const Header = ({ period, onPeriod }: { period: PeriodKey; onPeriod: (value: PeriodKey) => void }) => (
  <header style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 }}>
    <div style={{ minWidth: 0 }}>
      <h1 style={{ margin: 0, fontSize: 24, fontWeight: 600, lineHeight: '32px' }}>{ANALYTICS_TEXT.title}</h1>
      <p style={{ margin: 0, color: color.tertiary }}>{ANALYTICS_TEXT.subtitle}</p>
    </div>
    <PeriodControl value={period} onChange={onPeriod} />
  </header>
);

export type AnalyticsViewProps = {
  data: AnalyticsData;
  periodKey: PeriodKey;
  onPeriod: (value: PeriodKey) => void;
  senderUrl?: string;
  senderUrlProblem?: string;
  aiSettings: AiSettings;
};

export const AnalyticsView = ({ data, periodKey, onPeriod, senderUrl, senderUrlProblem, aiSettings }: AnalyticsViewProps) => {
  if (isEmpty(data)) {
    return (
      <div style={pageStyle}>
        <Header period={periodKey} onPeriod={onPeriod} />
        <Note role="status">{ANALYTICS_TEXT.empty}</Note>
      </div>
    );
  }

  const { period, funnel, sources, outreach, runs, ai, standing } = data;
  const inPeriod = `in ${period.label}`;
  const replies = replyCount(standing.outcomes);
  const budget = budgetStanding(standing.aiMonthUsd, aiSettings);

  return (
    <div style={pageStyle}>
      <Header period={periodKey} onPeriod={onPeriod} />

      <Section title="Outreach" description={`Emails sent ${inPeriod}, as the sender wrote them back to Knitting.`}>
        <DataTable
          label="Outreach"
          columns={['Measure', 'Count']}
          rows={[
            [<>Sent <Quiet>· {ANALYTICS_TEXT.copy}</Quiet></>, formatCount(outreach.sent)],
            [<>Marked replied in the sender <Quiet>· copy</Quiet></>, formatCount(outreach.markedReplied)],
            [<>Marked bounced in the sender <Quiet>· copy</Quiet></>, formatCount(outreach.markedBounced)],
          ]}
        />
      </Section>

      <Section title="Monthly limit">
        <p style={{ margin: 0 }}>
          <strong style={{ fontWeight: 600 }}>{formatCount(standing.sentThisMonth)}</strong> sent in {standing.thisMonth}{' '}
          <Quiet>(copy from the sender)</Quiet>.
        </p>
        <p style={{ margin: 0, color: color.secondary }}>
          The sender’s own count is the one that limits sending, at 400 a month. It can be higher than this copy, for example while a send
          result is unknown.
        </p>
        {senderUrl ? (
          <p style={{ margin: 0 }}>
            <ExternalLink href={`${senderUrl}/controls`} label="Open sending controls in the sender">
              Open sending controls
            </ExternalLink>
          </p>
        ) : (
          senderUrlProblem && <Small>{senderUrlProblem}</Small>
        )}
      </Section>

      <Section title="Replies and interviews" description={ANALYTICS_TEXT.outcomesNote}>
        <DataTable
          label="Replies and interviews"
          columns={['Outcome', 'People']}
          rows={[
            ['Replies of any kind', formatCount(replies)],
            ['Reply rate', replyRateText(replies, standing.sentAllTime)],
            ...OUTCOME_VALUES.map((value) => [OUTCOME_DISPLAY[value].word, formatCount(standing.outcomes[value])]),
          ]}
        />
        <Small>
          Replies are positive and neutral replies, rejections, referrals and interviews. The rate compares them with the{' '}
          {formatCount(standing.sentAllTime)} emails the sender recorded as sent. A share is shown only from 20 emails.
          {standing.outcomesTruncated && ` Only the first ${formatCount(MAX_LISTED)} pipeline entries with an outcome were counted.`}
        </Small>
      </Section>

      <Section title="From discovery to valid contact" description={`Records added ${inPeriod}.`}>
        <DataTable
          label="From discovery to valid contact"
          columns={['Step', 'Count']}
          rows={[
            ['Companies added', formatCount(funnel.companies)],
            ['People added', formatCount(funnel.people)],
            ['Email addresses found', formatCount(funnel.addresses)],
            [<>Marked Valid <Quiet>· of addresses found</Quiet></>, funnel.addresses === 0 ? '0' : shareText(funnel.valid, funnel.addresses)],
            ['Drafts written', formatCount(funnel.drafts)],
            [<>Drafts sent <Quiet>· of drafts written</Quiet></>, funnel.drafts === 0 ? '0' : shareText(funnel.draftsSent, funnel.drafts)],
          ]}
        />
        <Small>
          Shares compare the same records and appear only from 20. The sender checks every address again before it sends.
        </Small>
      </Section>

      <Section title="Source quality" description={`Email addresses added ${inPeriod}, by where they came from.`}>
        <DataTable
          label="Source quality"
          columns={['Source', 'Found', 'Valid', 'Invalid or risky', 'Not checked or unknown']}
          empty={`No email addresses were added ${inPeriod}.`}
          rows={sources.rows.map((row) => [
            row.label,
            formatCount(row.found),
            shareText(row.valid, row.found),
            formatCount(row.invalidOrRisky),
            formatCount(row.unchecked),
          ])}
        />
        <Small>
          {sources.truncated && `Only the first ${formatCount(MAX_LISTED)} of ${formatCount(sources.total)} addresses are in this table. `}
          {ANALYTICS_TEXT.noCost}
        </Small>
      </Section>

      <Section title="Discovery runs" description={`Runs started ${inPeriod}, grouped by the sources they used.`}>
        <DataTable
          label="Discovery runs"
          columns={['Sources', 'Runs', 'Found', 'New', 'Duplicates', 'Errors']}
          empty={`No discovery runs ${inPeriod}.`}
          rows={runs.rows.map((row) => [
            row.name,
            row.failed > 0 ? `${formatCount(row.runs)} (${formatCount(row.failed)} failed)` : formatCount(row.runs),
            formatCount(row.found),
            formatCount(row.added),
            formatCount(row.duplicates),
            formatCount(row.errors),
          ])}
        />
        {runs.truncated && <Small>{`Only the first ${formatCount(MAX_LISTED)} of ${formatCount(runs.total)} runs are in this table.`}</Small>}
      </Section>

      <Section title="AI cost" description={ANALYTICS_TEXT.aiNote}>
        <p style={{ margin: 0 }}>
          {inPeriod[0].toUpperCase() + inPeriod.slice(1)}: {compact(ai.tokens)} tokens · {formatUsd(ai.costUsd)} estimated{' '}
          <Quiet>
            · {formatCount(ai.tasks)} {ai.tasks === 1 ? 'task' : 'tasks'}
          </Quiet>
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 4 }}>
          <span>
            Spent in {standing.thisMonth}: {formatUsd(standing.aiMonthUsd)} <Quiet>(estimate)</Quiet>
          </span>
          <StatusTag status={budget} />
        </div>
        <Small>
          {budget.line}
          {ai.unknownCost > 0 &&
            ` · ${formatCount(ai.unknownCost)} ${ai.unknownCost === 1 ? 'task is' : 'tasks are'} running or of unknown cost; the most each could cost is counted.`}
          {ai.truncated && ` Only the first ${formatCount(MAX_LISTED)} tasks in the period were added up.`}
        </Small>
      </Section>
    </div>
  );
};

export const AnalyticsLoading = ({ periodKey, onPeriod }: { periodKey: PeriodKey; onPeriod: (value: PeriodKey) => void }) => (
  <div style={pageStyle}>
    <Header period={periodKey} onPeriod={onPeriod} />
    <SkeletonRows rows={3} label="Loading analytics" />
    <SkeletonRows rows={4} label="Loading analytics tables" />
  </div>
);

export const AnalyticsError = ({
  message,
  onRetry,
  periodKey,
  onPeriod,
}: {
  message: string;
  onRetry: () => void;
  periodKey: PeriodKey;
  onPeriod: (value: PeriodKey) => void;
}) => (
  <div style={pageStyle}>
    <Header period={periodKey} onPeriod={onPeriod} />
    <ErrorMessage message={ANALYTICS_TEXT.error(message)} onRetry={onRetry} />
  </div>
);
