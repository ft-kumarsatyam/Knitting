import { CoreApiClient } from 'twenty-client-sdk/core';

import { type ContactMethodValues, getContactMethodCorrections } from 'src/utils/check-contact-method';

type ContactMethodEvent = {
  recordId: string;
  properties: { after?: ContactMethodValues };
};

export const applyContactMethodCorrections = async (event: ContactMethodEvent) => {
  const data = getContactMethodCorrections(event.properties.after ?? {});

  if (Object.keys(data).length === 0) {
    return { corrected: false };
  }

  await new CoreApiClient().mutation({
    updateContactMethod: { __args: { id: event.recordId, data }, id: true },
  } as any);

  return { corrected: true };
};
