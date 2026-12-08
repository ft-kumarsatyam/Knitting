import { useCallback, useEffect, useState } from 'react';
import { CoreApiClient } from 'twenty-client-sdk/core';
import { defineFrontComponent } from 'twenty-sdk/define';
import { useRecordId } from 'twenty-sdk/front-component';

import { type JobFit } from 'src/ai/scoring/job-fit';
import { fetchJobFit } from 'src/components/job-fit-model';
import { JobFitView } from 'src/components/job-fit-view';
import { JOB_FIT_COMPONENT_ID } from 'src/components/screen-ids';
import { ErrorMessage, Note, SkeletonRows } from 'src/components/ui';

const JobFitPanel = () => {
  const jobId = useRecordId();
  const [state, setState] = useState<{ fit?: JobFit; error?: string; loading?: boolean }>({ loading: true });

  const load = useCallback(() => {
    if (!jobId) return;

    setState({ loading: true });
    fetchJobFit(new CoreApiClient(), jobId).then(
      (fit) => setState({ fit }),
      (reason) => setState({ error: reason instanceof Error ? reason.message : String(reason) }),
    );
  }, [jobId]);

  useEffect(() => {
    load();
  }, [load]);

  if (state.loading) return <SkeletonRows label="Scoring this job" />;
  if (state.error) return <ErrorMessage message={`Could not score this job: ${state.error}`} onRetry={load} />;
  if (!state.fit) return <Note>This job was not found.</Note>;

  return <JobFitView fit={state.fit} onRefresh={load} />;
};

export default defineFrontComponent({
  universalIdentifier: JOB_FIT_COMPONENT_ID,
  name: 'knitting-job-fit',
  description: 'How well your approved facts fit this job, part by part. Read only.',
  component: JobFitPanel,
});
