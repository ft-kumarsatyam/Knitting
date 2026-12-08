import { defineFrontComponent } from 'twenty-sdk/define';
import { getApplicationVariable } from 'twenty-sdk/front-component';

import { describeApprovalsHeader } from 'src/components/approvals-header';
import { ApprovalsHeaderView } from 'src/components/approvals-header-view';
import { APPROVALS_HEADER_COMPONENT_ID } from 'src/components/screen-ids';
import { parseSenderUrl, SENDER_EMBED_URL, SENDER_URL_VARIABLE } from 'src/components/sender-url';

// Reads only an app setting, so there is no loading or network state. The frame below has the native skeleton.
const ApprovalsHeader = () => (
  <ApprovalsHeaderView model={describeApprovalsHeader(parseSenderUrl(getApplicationVariable(SENDER_URL_VARIABLE)), SENDER_EMBED_URL)} />
);

export default defineFrontComponent({
  universalIdentifier: APPROVALS_HEADER_COMPONENT_ID,
  name: 'knitting-approvals-header',
  description: 'The line above the framed Knitting sender on the Approvals page, with the link to its own tab',
  component: ApprovalsHeader,
});
