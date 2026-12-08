// The reply helper beside a sent email. It suggests; the owner records and answers.
import { type ReplyOutcome, type ReplyResult } from 'src/ai/reply';
import { OUTCOME_DISPLAY } from 'src/components/outcome-model';
import { Button, Callout, color, ExternalLink, Small, StatusTag, TextAreaField } from 'src/components/ui';

const status = (outcome: ReplyOutcome) =>
  outcome === 'UNCLEAR' ? { word: 'Unclear', glyph: '?', tone: 'gray' as const } : OUTCOME_DISPLAY[outcome];

export type ReplyViewProps = {
  sent: boolean;
  text: string;
  busy: boolean;
  result?: ReplyResult;
  blocked?: string;
  error?: string;
  suppressionLink?: string;
  onText: (text: string) => void;
  onRead: () => void;
  onOpenEntry?: () => void;
};

export const ReplyView = (props: ReplyViewProps) => {
  const { result, busy, blocked } = props;

  if (!props.sent) return <Small>Use the reply helper after the email is sent.</Small>;

  const stop = result?.outcome === 'OPT_OUT' || result?.outcome === 'BOUNCED';

  return (
    <section
      aria-label="Reply helper"
      style={{ display: 'flex', flexDirection: 'column', gap: 8, width: '100%', minWidth: 0, fontSize: 13, color: color.text, overflowWrap: 'anywhere' }}
    >
      <TextAreaField
        id="knitting-reply-text"
        label="Their reply"
        placeholder="Paste the reply here"
        rows={6}
        value={props.text}
        onChange={props.onText}
        description="Sent to Claude to be read. Knitting does not keep it."
      />
      <div>
        <Button onClick={props.onRead} disabled={busy || !props.text.trim() || Boolean(blocked)}>
          {busy ? 'Reading…' : 'Suggest outcome and answer'}
        </Button>
      </div>
      {blocked && <Small>{blocked}</Small>}
      {props.error && (
        <p role="alert" style={{ margin: 0, color: color.danger }}>
          {props.error}
        </p>
      )}

      {result && (
        <div role="status" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
            <span>Suggested outcome:</span>
            <StatusTag status={status(result.outcome)} />
          </div>
          {result.reason && <Small>{result.reason}</Small>}
          <Small>
            {result.outcome === 'UNCLEAR'
              ? 'Nothing was recorded. Decide the outcome yourself.'
              : `Nothing was recorded. If you agree, set Outcome to ${status(result.outcome).word} on the pipeline entry.`}
          </Small>
          {result.entryId && props.onOpenEntry ? (
            <div>
              <Button onClick={props.onOpenEntry}>Open pipeline entry</Button>
            </div>
          ) : (
            <Small>This draft has no pipeline entry. Choose one in its fields to record an outcome.</Small>
          )}
          {stop && (
            <Callout tone="warning" title="Do not write to this address again.">
              Add it to the suppression list in the sender. Knitting cannot do that for you.{' '}
              {props.suppressionLink && <ExternalLink href={props.suppressionLink}>Open the suppression list</ExternalLink>}
            </Callout>
          )}
          {result.warnings.map((warning) => (
            <Callout key={warning} tone="warning">
              {warning}
            </Callout>
          ))}
          {result.answer && (
            <>
              <TextAreaField id="knitting-reply-answer" label="Suggested answer" rows={8} value={result.answer} onChange={() => {}} />
              <Small>Copy it into Gmail and edit it there. The sender cannot reply inside a thread.</Small>
              {result.toDecide.map((item) => (
                <Small key={item}>{`For you to decide: ${item}`}</Small>
              ))}
            </>
          )}
          <Small>{`Estimated cost $${result.costUsd.toFixed(2)}. Claude can misread a reply.`}</Small>
        </div>
      )}
    </section>
  );
};
