import { type CSSProperties, type ReactNode } from 'react';

import { REVIEW_AND_SEND_TEXT, type ReviewAndSendModel } from 'src/components/review-and-send';

// Host theme variables (knitting/DESIGN.md), with light-mode fallbacks, as in overview-view.tsx.
const color = {
  text: 'var(--t-font-color-primary, #333)',
  secondary: 'var(--t-font-color-secondary, #666)',
  tertiary: 'var(--t-font-color-tertiary, #818181)',
  outline: 'var(--t-border-color-medium, #ebebeb)',
  surface: 'var(--t-background-secondary, #fcfcfc)',
  accent: 'var(--t-color-blue, #1961ed)',
  onAccent: 'var(--t-font-color-on-accent, #fff)',
};

const radius = 'var(--t-border-radius-md, 8px)';

const frame: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  gap: 12,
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

const small: CSSProperties = { margin: 0, fontSize: 12, lineHeight: '16px', color: color.tertiary };

export const ReviewAndSendMessage = ({ children, alert }: { children: ReactNode; alert?: boolean }) => (
  <div role={alert ? 'alert' : undefined} style={frame}>
    {children}
  </div>
);

export const ReviewAndSendLoading = () => (
  <ReviewAndSendMessage>
    <p style={{ ...line, color: color.secondary }}>Loading…</p>
  </ReviewAndSendMessage>
);

export const ReviewAndSendError = ({ message, onRetry }: { message: string; onRetry: () => void }) => (
  <ReviewAndSendMessage alert>
    <p style={{ ...line, color: color.secondary }}>Could not load the sender status: {message}</p>
    <button
      type="button"
      onClick={onRetry}
      style={{
        height: 32,
        padding: '0 12px',
        border: `1px solid ${color.outline}`,
        borderRadius: radius,
        background: 'none',
        color: color.secondary,
        font: 'inherit',
        cursor: 'pointer',
      }}
    >
      Try again
    </button>
  </ReviewAndSendMessage>
);

const Callout = ({ title, text }: { title: string; text?: string }) => (
  <p
    style={{
      ...line,
      boxSizing: 'border-box',
      width: '100%',
      padding: '8px 12px',
      border: `1px solid ${color.outline}`,
      borderRadius: radius,
      background: color.surface,
      color: color.secondary,
    }}
  >
    <strong style={{ fontWeight: 600, color: color.text }}>{title}</strong>
    {text ? ` ${text}` : null}
  </p>
);

export const ReviewAndSendView = ({ model }: { model: ReviewAndSendModel }) => (
  <section aria-label="Review and send" style={frame}>
    {model.callout && <Callout title={model.callout.title} text={model.callout.text} />}

    <div>
      {model.status ? (
        <>
          <p style={line}>
            <span aria-hidden="true" style={{ display: 'inline-block', width: 16, color: color.secondary }}>
              {model.status.glyph}
            </span>
            Sender status: <span style={{ fontWeight: 500 }}>{model.status.word}</span>
          </p>
          <p style={small}>{REVIEW_AND_SEND_TEXT.copy}</p>
        </>
      ) : (
        <p style={{ ...line, color: color.secondary }}>{REVIEW_AND_SEND_TEXT.notOpened}</p>
      )}
    </div>

    {model.blockers.map((blocker) => (
      <p key={blocker} style={{ ...line, color: color.secondary }}>
        {blocker}
      </p>
    ))}

    {model.reviewUrl && (
      <a
        href={model.reviewUrl}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`${REVIEW_AND_SEND_TEXT.link} (opens in a new tab)`}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 4,
          height: 32,
          padding: '0 12px',
          borderRadius: radius,
          background: color.accent,
          color: color.onAccent,
          fontWeight: 500,
          textDecoration: 'none',
          whiteSpace: 'nowrap',
        }}
      >
        {REVIEW_AND_SEND_TEXT.link}
        <span aria-hidden="true">↗</span>
      </a>
    )}

    {model.reviewUrl && <p style={small}>{REVIEW_AND_SEND_TEXT.inKnitting}</p>}
    <p style={small}>{REVIEW_AND_SEND_TEXT.footnote}</p>
  </section>
);
