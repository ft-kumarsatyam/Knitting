// The morning shortlist page: start a run, watch it, and see what it did and cost.
import { type ShortlistItem, type ShortlistRun } from 'src/ai/shortlist';
import { MAX_SHORTLIST_SIZE } from 'src/ai/shortlist-settings';
import {
  Button,
  Callout,
  color,
  List,
  ListRow,
  Meta,
  Note,
  PageHeader,
  pageStyle,
  Section,
  Small,
  type StatusDisplay,
  StatusTag,
  TextField,
} from 'src/components/ui';

const ITEM: Record<string, StatusDisplay> = {
  DRAFTED: { word: 'Draft to review', glyph: '✎', tone: 'turquoise' },
  SKIPPED: { word: 'Skipped', glyph: '⊘', tone: 'gray' },
  FAILED: { word: 'Failed', glyph: '✕', tone: 'red' },
  RESEARCH: { word: 'To research', glyph: '…', tone: 'gray' },
  DRAFT: { word: 'To draft', glyph: '…', tone: 'gray' },
  CHECK: { word: 'To fact check', glyph: '…', tone: 'gray' },
};

const STATE = { RUNNING: 'Not finished', DONE: 'Finished', STOPPED: 'Stopped' };

export type ShortlistViewProps = {
  size: number;
  scheduled: boolean;
  count: string;
  busy: boolean;
  run?: ShortlistRun;
  blocked?: string;
  error?: string;
  spend?: string;
  onCount: (count: string) => void;
  onStart: () => void;
  onContinue: () => void;
  onStop: () => void;
  onOpenDraft: (draftId: string) => void;
};

const Item = ({ item, onOpenDraft }: { item: ShortlistItem; onOpenDraft: (draftId: string) => void }) => (
  <ListRow
    title={item.job ? `${item.company} · ${item.job}` : item.company}
    status={<StatusTag status={ITEM[item.outcome ?? item.step]} />}
    action={
      item.draftId && (
        <Button small onClick={() => onOpenDraft(item.draftId!)} ariaLabel={`Open draft: ${item.company}`}>
          Open draft
        </Button>
      )
    }
  >
    <Meta parts={[`To ${item.contact}`, item.score !== undefined && `lead score ${item.score}`, item.note]} />
    {item.why && <Meta parts={[item.why]} />}
  </ListRow>
);

export const ShortlistView = (props: ShortlistViewProps) => {
  const { run, busy, blocked } = props;
  const running = run?.state === 'RUNNING';

  return (
    <div style={pageStyle}>
      <PageHeader title="Morning shortlist" subtitle="New jobs ranked, researched and drafted for you to review" />
      <Callout>
        {`The morning schedule is ${props.scheduled ? 'on' : 'off'}. Change it and the number (now ${props.size}) in Settings, Apps, Knitting. Nothing is approved or sent: each result is a draft you review. The sender's suppression list is not visible here and is enforced when you approve and send.`}
      </Callout>

      {!running && (
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 8 }}>
          <div style={{ width: 200 }}>
            <TextField
              id="knitting-shortlist-count"
              label={`Most drafts (1 to ${MAX_SHORTLIST_SIZE})`}
              inputMode="numeric"
              value={props.count}
              onChange={props.onCount}
            />
          </div>
          <Button variant="accent" onClick={props.onStart} disabled={busy || Boolean(blocked)}>
            Make shortlist
          </Button>
        </div>
      )}
      {running && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <Button variant="accent" onClick={props.onContinue} disabled={busy || Boolean(blocked)}>
            Continue
          </Button>
          <Button onClick={props.onStop}>Stop</Button>
        </div>
      )}
      {busy && <Note role="status">Working. Each company takes up to a few minutes. Keep this page open.</Note>}
      {blocked && <Small>{blocked}</Small>}
      {props.error && (
        <p role="alert" style={{ margin: 0, color: color.danger }}>
          {props.error}
        </p>
      )}

      <Section title="Last run">
        {!run ? (
          <Note>No run yet.</Note>
        ) : (
          <>
            <Meta
              parts={[
                STATE[run.state],
                run.startedBy === 'SCHEDULE' ? 'started by the schedule' : 'started by you',
                run.startedAt.slice(0, 10),
                `estimated cost $${run.costUsd.toFixed(2)}`,
              ]}
            />
            {run.note && <p style={{ margin: 0 }}>{run.note}</p>}
            {run.items.length > 0 && (
              <List label="Companies in this run">
                {run.items.map((item) => (
                  <Item key={item.companyId} item={item} onOpenDraft={props.onOpenDraft} />
                ))}
              </List>
            )}
            {run.remarks.map((remark) => (
              <Small key={remark}>{remark}</Small>
            ))}
          </>
        )}
      </Section>
      {props.spend && <Small>{props.spend}</Small>}
    </div>
  );
};
