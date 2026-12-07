import { type CSSProperties, type ReactNode } from 'react';

import { type OverviewData, type OverviewItem } from 'src/utils/fetch-overview';

// Host theme variables (knitting/DESIGN.md), with light-mode fallbacks.
const color = {
  text: 'var(--t-font-color-primary, #333)',
  secondary: 'var(--t-font-color-secondary, #666)',
  tertiary: 'var(--t-font-color-tertiary, #818181)',
  line: 'var(--t-border-color-light, #f1f1f1)',
  outline: 'var(--t-border-color-medium, #ebebeb)',
  surface: 'var(--t-background-secondary, #fcfcfc)',
  accent: 'var(--t-color-blue, #1961ed)',
};

const radius = 'var(--t-border-radius-md, 8px)';

const page: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 24,
  boxSizing: 'border-box',
  width: '100%',
  maxWidth: 1040,
  padding: '24px 32px',
  color: color.text,
  fontFamily: 'var(--t-font-family, Inter, sans-serif)',
  fontSize: 13,
};

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section aria-label={title}>
    <h2 style={{ margin: '0 0 8px', fontSize: 16, fontWeight: 600, color: color.text }}>{title}</h2>
    {children}
  </section>
);

const Note = ({ children }: { children: ReactNode }) => (
  <p style={{ margin: 0, lineHeight: '32px', color: color.tertiary }}>{children}</p>
);

type OpenList = (objectNamePlural: string) => void;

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
        height: 32,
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
      <Row key={item.label} label={item.label} value={item.count} onClick={() => onOpen(item.objectNamePlural)} />
    ))}
  </ul>
);

export const OverviewView = ({
  data,
  onOpen,
  senderUrl,
}: {
  data: OverviewData;
  onOpen: OpenList;
  senderUrl?: string;
}) => (
  <div style={page}>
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
            style={{ color: color.accent, fontWeight: 500 }}
          >
            Open approvals <span aria-hidden="true">↗</span>
          </a>
        </>
      )}
    </p>

    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 32 }}>
      <div style={{ flex: '2 1 360px', minWidth: 0 }}>
        <Section title="Needs your attention">
          {data.attention.length === 0 ? (
            <Note>Nothing is waiting for you.</Note>
          ) : (
            <Rows items={data.attention} onOpen={onOpen} />
          )}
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
              <li
                key={stage.label}
                style={{ padding: '8px 12px', border: `1px solid ${color.outline}`, borderRadius: radius }}
              >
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
        </>
      )}
    </Section>
  </div>
);
