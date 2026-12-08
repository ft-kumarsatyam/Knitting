import { type CSSProperties } from 'react';

import { OUTCOME_TEXT, type OutcomeModel, type SuppressionNotice } from 'src/components/outcome-model';
import { Button, color, ErrorMessage, ExternalLink, radius, SkeletonRows, Small, StatusTag } from 'src/components/ui';

const frame: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  gap: 8,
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

const Notice = ({ notice }: { notice: SuppressionNotice }) => (
  <div
    role="alert"
    style={{
      display: 'flex',
      flexDirection: 'column',
      gap: 6,
      boxSizing: 'border-box',
      width: '100%',
      padding: '8px 12px',
      border: '1px solid var(--t-tag-background-red, #fbeceb)',
      borderRadius: radius,
      background: color.surface,
      color: color.secondary,
    }}
  >
    <strong style={{ fontWeight: 600, color: color.text }}>
      <span aria-hidden="true" style={{ color: 'var(--t-tag-text-red, #c03a35)' }}>
        {'⚠︎ '}
      </span>
      {notice.title}
    </strong>
    {notice.addresses.length > 0 ? (
      <ul aria-label="Addresses to add" style={{ margin: 0, padding: 0, listStyle: 'none' }}>
        {notice.addresses.map((address) => (
          <li key={address} style={{ fontFamily: 'var(--t-code-font-family, ui-monospace, monospace)', fontSize: 12, color: color.text }}>
            {address}
          </li>
        ))}
      </ul>
    ) : (
      <p style={{ margin: 0 }}>No email address is linked here. Add the person’s address that you emailed.</p>
    )}
    <p style={{ margin: 0 }}>{notice.text}</p>
    {notice.senderBounced && notice.reasonWord === 'Bounce' && (
      <p style={{ margin: 0 }}>
        The sender also recorded this bounce. It adds the address when a bounce is recorded unless that box was unticked, so check that it
        is on the list.
      </p>
    )}
    {notice.link ? (
      <ExternalLink href={notice.link} label="Open the suppression list in the sender">
        Open the suppression list
      </ExternalLink>
    ) : (
      <p style={{ margin: 0 }}>{notice.linkProblem}</p>
    )}
  </div>
);

export const OutcomeView = ({ model, onOpenEntry }: { model: OutcomeModel; onOpenEntry?: () => void }) => (
  <div style={frame}>
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
      <span style={{ fontWeight: 500 }}>Outcome</span>
      <StatusTag status={model.status} />
    </div>
    {model.notice && <Notice notice={model.notice} />}
    <p style={{ margin: 0, color: color.secondary }}>{model.hint}</p>
    {onOpenEntry && model.entryId && (
      <Button onClick={onOpenEntry} ariaLabel={`${model.actionLabel} on the pipeline entry`}>
        {model.actionLabel}
      </Button>
    )}
    <Small>{OUTCOME_TEXT.footnote}</Small>
  </div>
);

export const OutcomeLoading = () => (
  <div style={frame}>
    <SkeletonRows rows={1} label="Loading the outcome" />
  </div>
);

export const OutcomeError = ({ message, onRetry }: { message: string; onRetry: () => void }) => (
  <div style={frame}>
    <ErrorMessage message={`Could not load the outcome: ${message}`} onRetry={onRetry} />
  </div>
);

export const OutcomeMissing = () => (
  <div style={frame}>
    <p style={{ margin: 0, color: color.secondary }}>{OUTCOME_TEXT.notFound}</p>
  </div>
);
