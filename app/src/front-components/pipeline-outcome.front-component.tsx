import { defineFrontComponent } from 'twenty-sdk/define';
import { useRecordId } from 'twenty-sdk/front-component';

import { fetchEntryOutcome } from 'src/components/outcome-model';
import { OutcomeWidget } from 'src/components/outcome-widget';
import { PIPELINE_OUTCOME_COMPONENT_ID } from 'src/components/screen-ids';

const PipelineOutcome = () => <OutcomeWidget recordId={useRecordId()} read={fetchEntryOutcome} onEntryPage />;

export default defineFrontComponent({
  universalIdentifier: PIPELINE_OUTCOME_COMPONENT_ID,
  name: 'knitting-pipeline-outcome',
  description: 'The outcome recorded on this pipeline entry and what to do after an opt out or bounce. Read only.',
  component: PipelineOutcome,
});
