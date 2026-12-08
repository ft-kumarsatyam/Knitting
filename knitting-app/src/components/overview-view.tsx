import { type ReactNode } from 'react';

import { formatDate, runCounts, type RunRecord, runStatus } from 'src/components/discover-model';
import { type OverviewExtras } from 'src/components/overview-extras';
import { color, ErrorMessage, Meta, pageStyle, radius, Section, SkeletonRows, Small, StatusTag } from 'src/components/ui';
import { type ListFilter, type OverviewData, type OverviewItem } from 'src/utils/fetch-overview';

const Note = ({ children }: { children: ReactNode }) => (
  <p style={{ margin: 0, lineHeight: '32px', color: color.tertiary }}>{children}</p>
);

type OpenList = (objectNamePlural: string, listFilter?: ListFilter) => void;

const Row = ({ label, value, onClick }: { label: string; value?: number; onClick: () => void }) => (
  <li style={{ borderBottom: `1px solid ${color.line}` }}>
    <button
      type="button"
      onClick={onClick}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        width: '100%',
        minHeight: 32,
        padding: '0 4px',
        border: 0,
        background: 'none',
        cursor: 'pointer',
        font: 'inherit',
        color: 'inherit',
        textAlign: 'left',
      }}
    >
      <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {label}
      </span>
      {value !== undefined && (
        <span style={{ color: color.secondary, fontVariantNumeric: 'tabular-nums' }}>{value}</span>
      )}
      <span aria-hidden="true" style={{ color: color.tertiary }}>
        ›
      </span>
    </button>
  </li>
);

const Rows = ({ items, onOpen }: { items: OverviewItem[]; onOpen: OpenList }) => (
  <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
    {items.map((item) => (
      <Row key={item.label} label={item.label} value={item.count} onClick={() => onOpen(item.objectNamePlural, item.listFilter)} />
    ))}
  </ul>
);

// M2 rows sit after the M1 ones; a zero count is hidden like the others.
export const extraAttention = (extras?: OverviewExtras): OverviewItem[] =>
  extras
    ? ([
        {
          label: 'New jobs this week',
          count: extras.newJobs,
          objectNamePlural: 'jobOpenings',
          listFilter: { filter: { firstSeenAt: { IS_AFTER: extras.newJobsSince }, listingState: { IS: ['ACTIVE', 'UNKNOWN'] } } },
        },
        {
          label: 'Sources whose last run failed',
          count: extras.failedSources,
          objectNamePlural: 'discoverySources',
          listFilter: { filter: { lastState: { IS: ['FAILED'] } } },
        },
      ] as OverviewItem[]).filter((item) => item.count > 0)
    : [];

const RunRows = ({ runs, onOpenRun }: { runs: RunRecord[]; onOpenRun: (run: RunRecord) => void }) => (
  <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
    {runs.map((run) => (
      <li key={run.id} style={{ borderBottom: `1px solid ${color.line}` }}>
        <button
          type="button"
          onClick={() => onOpenRun(run)}
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            columnGap: 8,
            rowGap: 2,
            width: '100%',
            minHeight: 32,
            padding: '6px 4px',
            border: 0,
            background: 'none',
            cursor: 'pointer',
            font: 'inherit',
            color: 'inherit',
            textAlign: 'left',
          }}
        >
          <span style={{ flex: '1 1 160px', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {run.name || 'Run'}
          </span>
          <StatusTag status={runStatus(run)} />
          <span style={{ flex: '1 1 100%' }}>
            <Meta parts={[formatDate(run.startedAt), ...runCounts(run).slice(0, 2)]} />
          </span>
        </button>
      </li>
    ))}
  </ul>
);

export type OverviewExtrasState = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; data: OverviewExtras };

export const OverviewView = ({
  data,
  onOpen,
  senderUrl,
  extras,
  onOpenRun,
  onRetryExtras,
}: {
  data: OverviewData;
  onOpen: OpenList;
  senderUrl?: string;
  extras?: OverviewExtrasState;
  onOpenRun?: (run: RunRecord) => void;
  onRetryExtras?: () => void;
}) => {
  const attention = [...data.attention, ...extraAttention(extras?.kind === 'ready' ? extras.data : undefined)];

  return (
    <div style={pageStyle}>
      <header>
        <h1 style={{ margin: 0, fontSize: 28, fontWeight: 600, lineHeight: '36px' }}>Today</h1>
        <p style={{ margin: 0, color: color.tertiary }}>What is waiting in your job search.</p>
      </header>

      <p
        style={{
          margin: 0,
          padding: '8px 12px',
          border: `1px solid ${color.outline}`,
          borderRadius: radius,
          background: color.surface,
          color: color.secondary,
        }}
      >
        <strong style={{ fontWeight: 600, color: color.text }}>Sending happens only in the Knitting sender.</strong>{' '}
        Nothing on this page can send email.
        {senderUrl && (
          <>
            {' '}
            <a
              href={senderUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Open approvals (opens in a new tab)"
              style={{ color: color.link, fontWeight: 500 }}
            >
              Open approvals <span aria-hidden="true">↗</span>
            </a>
          </>
        )}
      </p>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 32 }}>
        <div style={{ flex: '2 1 360px', minWidth: 0 }}>
          <Section title="Needs your attention">
            {attention.length === 0 ? <Note>Nothing is waiting for you.</Note> : <Rows items={attention} onOpen={onOpen} />}
          </Section>
        </div>
        <div style={{ flex: '1 1 240px', minWidth: 0 }}>
          <Section title="Records">
            <Rows items={data.records} onOpen={onOpen} />
          </Section>
        </div>
      </div>

      <Section title="Pipeline">
        {data.stages.length === 0 ? (
          <Note>No one is in the pipeline yet.</Note>
        ) : (
          <>
            <ul
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(124px, 1fr))',
                gap: 8,
                margin: '0 0 4px',
                padding: 0,
                listStyle: 'none',
              }}
            >
              {data.stages.map((stage) => (
                <li key={stage.label} style={{ padding: '8px 12px', border: `1px solid ${color.outline}`, borderRadius: radius }}>
                  <div
                    style={{
                      fontSize: 16,
                      fontWeight: 600,
                      fontVariantNumeric: 'tabular-nums',
                      color: stage.count === 0 ? color.tertiary : color.text,
                    }}
                  >
                    {stage.count}
                  </div>
                  <div style={{ fontSize: 12, color: color.tertiary }}>{stage.label}</div>
                </li>
              ))}
            </ul>
            <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
              <Row label="Open pipeline" onClick={() => onOpen('campaignContacts')} />
            </ul>
            <Small style={{ marginTop: 4 }}>Moving a card never sends email.</Small>
          </>
        )}
      </Section>

      {extras && (
        <Section title="Latest discovery runs">
          {extras.kind === 'loading' && <SkeletonRows rows={2} label="Loading discovery runs" />}
          {extras.kind === 'error' && <ErrorMessage message={`Could not load discovery runs: ${extras.message}`} onRetry={onRetryExtras} />}
          {extras.kind === 'ready' &&
            (extras.data.recentRuns.length === 0 ? (
              <Note>No discovery runs yet. Open Discover in the sidebar to find companies and jobs.</Note>
            ) : (
              <>
                <RunRows runs={extras.data.recentRuns} onOpenRun={onOpenRun ?? (() => onOpen('discoveryRuns'))} />
                <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
                  <Row label="All discovery runs" onClick={() => onOpen('discoveryRuns')} />
                </ul>
              </>
            ))}
        </Section>
      )}
    </div>
  );
};

const OverviewHeader = () => (
  <header>
    <h1 style={{ margin: 0, fontSize: 28, fontWeight: 600, lineHeight: '36px' }}>Today</h1>
    <p style={{ margin: 0, color: color.tertiary }}>What is waiting in your job search.</p>
  </header>
);

export const OverviewLoading = () => (
  <div style={pageStyle}>
    <OverviewHeader />
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 32 }}>
      <div style={{ flex: '2 1 360px', minWidth: 0 }}>
        <SkeletonRows rows={3} label="Loading the overview" />
      </div>
      <div style={{ flex: '1 1 240px', minWidth: 0 }}>
        <SkeletonRows rows={3} label="Loading record counts" />
      </div>
    </div>
  </div>
);

export const OverviewError = ({ message, onRetry }: { message: string; onRetry: () => void }) => (
  <div style={pageStyle}>
    <OverviewHeader />
    <ErrorMessage message={`Could not load the overview: ${message}`} onRetry={onRetry} />
  </div>
);
