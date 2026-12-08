import { type JobFit } from 'src/ai/scoring/job-fit';
import { Button, color, Note, Small } from 'src/components/ui';

export const JobFitView = ({ fit, onRefresh }: { fit: JobFit; onRefresh: () => void }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, width: '100%', minWidth: 0, color: color.text, fontSize: 13, lineHeight: '20px', overflowWrap: 'anywhere' }}>
    {fit.assessedPoints === 0 ? (
      <Note>Not enough is known to score this job yet.</Note>
    ) : (
      <p style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>
        {fit.score} of 100
        <span style={{ fontWeight: 400, color: color.tertiary }}> · {fit.assessedPoints} of 100 points could be checked</span>
      </p>
    )}
    <ul aria-label="Score parts" style={{ margin: 0, padding: 0, listStyle: 'none' }}>
      {fit.components.map((part) => (
        <li key={part.key} style={{ padding: '4px 0', borderBottom: `1px solid ${color.line}` }}>
          <strong style={{ fontWeight: 500 }}>
            {part.label}: {part.status === 'unknown' ? 'unknown' : `${part.points} of ${part.max}`}
          </strong>
          <div style={{ color: color.secondary }}>{part.explanation}</div>
        </li>
      ))}
    </ul>
    <p style={{ margin: 0 }}>Missing required skills: {fit.missingRequired.join(', ') || 'none found'}</p>
    <p style={{ margin: 0 }}>Missing preferred skills: {fit.missingPreferred.join(', ') || 'none found'}</p>
    {fit.notShownInWork.length > 0 && <p style={{ margin: 0 }}>Approved but not shown in your work: {fit.notShownInWork.join(', ')}</p>}
    <Small>
      Knitting’s own estimate ({fit.rulesVersion}), not an employer’s ATS score. Only facts marked Approved for outreach count.
    </Small>
    <div>
      <Button small onClick={onRefresh}>
        Score again
      </Button>
    </div>
  </div>
);
