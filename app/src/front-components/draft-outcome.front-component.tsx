import { defineFrontComponent } from 'twenty-sdk/define';
import { useRecordId } from 'twenty-sdk/front-component';

import { fetchDraftOutcome } from 'src/components/outcome-model';
import { OutcomeWidget } from 'src/components/outcome-widget';
import { DRAFT_OUTCOME_COMPONENT_ID } from 'src/components/screen-ids';

const DraftOutcome = () => <OutcomeWidget recordId={useRecordId()} read={fetchDraftOutcome} onEntryPage={false} />;

export default defineFrontComponent({
  universalIdentifier: DRAFT_OUTCOME_COMPONENT_ID,
  name: 'knitting-draft-outcome',
  description: 'The outcome recorded on this draft’s pipeline entry and what to do after an opt out or bounce. Read only.',
  component: DraftOutcome,
});
