import { type CSSProperties } from 'react';

import { APPROVALS_HEADER_TEXT, type ApprovalsHeaderModel } from 'src/components/approvals-header';
import { color, radius } from 'src/components/ui';

const frame: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  boxSizing: 'border-box',
  width: '100%',
  minWidth: 0,
  padding: '4px 0',
  color: color.text,
  fontFamily: 'var(--t-font-family, Inter, sans-serif)',
  fontSize: 13,
  lineHeight: '20px',
  overflowWrap: 'anywhere',
};

const line: CSSProperties = { margin: 0 };

export const ApprovalsHeaderView = ({ model }: { model: ApprovalsHeaderModel }) => (
  <section aria-label="About approvals" style={frame}>
    {model.warning && (
      <p
        role="alert"
        style={{
          ...line,
          padding: '8px 12px',
          border: `1px solid ${color.outline}`,
          borderRadius: radius,
          background: color.surface,
          color: color.secondary,
        }}
      >
        <span aria-hidden="true">⚠︎ </span>
        {model.warning}
      </p>
    )}
    <p style={line}>{APPROVALS_HEADER_TEXT.lead}</p>
    <p style={{ ...line, fontSize: 12, color: color.tertiary }}>
      {APPROVALS_HEADER_TEXT.notLoading}{' '}
      {model.ownTabUrl && (
        <a href={model.ownTabUrl} target="_blank" rel="noopener noreferrer" style={{ color: color.accent }}>
          {APPROVALS_HEADER_TEXT.ownTab} <span aria-hidden="true">↗</span>
        </a>
      )}
    </p>
  </section>
);
