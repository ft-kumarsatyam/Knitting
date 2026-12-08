// The follow-ups page and the interview briefing tab.
import { type QuietThread } from 'src/ai/followup';
import { Button, color, List, ListRow, Meta, Note, PageHeader, pageStyle, Small } from 'src/components/ui';

const Problem = ({ text }: { text?: string }) =>
  text ? (
    <p role="alert" style={{ margin: 0, color: color.danger }}>
      {text}
    </p>
  ) : null;

export const FollowUpsView = ({
  threads,
  busy,
  blocked,
  error,
  spend,
  onDraft,
  onOpenDraft,
}: {
  threads: QuietThread[];
  // The contact method being drafted for.
  busy?: string;
  blocked?: string;
  error?: string;
  spend?: string;
  onDraft: (contactMethodId: string) => void;
  onOpenDraft: (draftId: string) => void;
}) => (
  <div style={pageStyle}>
    <PageHeader title="Follow-ups" subtitle="Emails with no answer after a week" />
    <Small>
      A follow-up is written only when you ask, as a draft you review and send yourself. Nothing is ever sent automatically. Check Gmail for
      a reply first: Knitting does not read your mail.
    </Small>
    {blocked && <Small>{blocked}</Small>}
    <Problem text={error} />
    {threads.length === 0 ? (
      <Note>No quiet threads.</Note>
    ) : (
      <List label="Quiet threads">
        {threads.map((thread) => (
          <ListRow
            key={thread.contactMethodId}
            title={`${thread.contact} · ${thread.subject}`}
            action={
              thread.draftId ? (
                <Button small onClick={() => onOpenDraft(thread.draftId!)} ariaLabel={`Open draft to ${thread.contact}`}>
                  Open draft
                </Button>
              ) : (
                !thread.blocker && (
                  <Button
                    small
                    onClick={() => onDraft(thread.contactMethodId)}
                    disabled={Boolean(busy) || Boolean(blocked)}
                    ariaLabel={`Draft follow-up to ${thread.contact}`}
                  >
                    {busy === thread.contactMethodId ? 'Drafting…' : 'Draft follow-up'}
                  </Button>
                )
              )
            }
          >
            <Meta parts={[`sent ${thread.sentAt.slice(0, 10)}`, `${thread.daysQuiet} days quiet`, thread.blocker]} />
          </ListRow>
        ))}
      </List>
    )}
    {spend && <Small>{spend}</Small>}
  </div>
);

export const InterviewView = ({
  briefing,
  briefedAt,
  busy,
  blocked,
  error,
  spend,
  onBrief,
}: {
  briefing?: string;
  briefedAt?: string;
  busy: boolean;
  blocked?: string;
  error?: string;
  spend?: string;
  onBrief: () => void;
}) => (
  <section
    aria-label="Interview briefing"
    style={{ display: 'flex', flexDirection: 'column', gap: 8, width: '100%', minWidth: 0, fontSize: 13, color: color.text, overflowWrap: 'anywhere' }}
  >
    <div>
      <Button onClick={onBrief} disabled={busy || Boolean(blocked)}>
        {busy ? 'Preparing…' : briefing ? 'Make a new briefing' : 'Make interview briefing'}
      </Button>
    </div>
    <Small>Built from this company's research sources and your approved facts.</Small>
    {blocked && <Small>{blocked}</Small>}
    <Problem text={error} />
    {briefing ? <div style={{ whiteSpace: 'pre-wrap', lineHeight: '20px' }}>{briefing}</div> : <Note>No briefing yet.</Note>}
    {briefedAt && <Small>{`Made ${briefedAt.slice(0, 10)}`}</Small>}
    {spend && <Small>{spend}</Small>}
  </section>
);
