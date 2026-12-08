import { useCallback, useEffect, useMemo, useState } from 'react';
import { RestApiClient } from 'twenty-client-sdk/rest';
import { defineFrontComponent } from 'twenty-sdk/define';

import { errorText } from 'src/components/discover-model';
import { type Loadable } from 'src/components/discover-view';
import { SOURCES_COMPONENT_ID } from 'src/components/screen-ids';
import { localDay, newReviewForm } from 'src/components/sources-model';
import { SourcesView, type SourcesViewProps } from 'src/components/sources-view';
import { createDiscoveryApi, type RegistryEntry } from 'src/discovery/api';

const Sources = () => {
  const api = useMemo(() => createDiscoveryApi(new RestApiClient()), []);
  const [sources, setSources] = useState<Loadable<RegistryEntry[]>>({ kind: 'loading' });
  const [busy, setBusy] = useState<string>();
  const [failure, setFailure] = useState<SourcesViewProps['failure']>();
  const [editing, setEditing] = useState<SourcesViewProps['editing']>();

  const refresh = useCallback(
    () =>
      api.listRegistry().then(
        (data) => setSources({ kind: 'ready', data }),
        (reason) => setSources({ kind: 'error', message: errorText(reason) }),
      ),
    [api],
  );

  useEffect(() => {
    refresh();
  }, [refresh]);

  const save = (entry: RegistryEntry, change: () => Promise<unknown>) => {
    setBusy(entry.key);
    setFailure(undefined);
    change()
      .then(
        () => {
          setEditing(undefined);

          return refresh();
        },
        (reason) => setFailure({ key: entry.key, message: errorText(reason) }),
      )
      .finally(() => setBusy(undefined));
  };

  return (
    <SourcesView
      sources={sources}
      busy={busy}
      failure={failure}
      editing={editing}
      onRetry={() => {
        setSources({ kind: 'loading' });
        refresh();
      }}
      onApprove={(entry) =>
        save(entry, () =>
          api.recordReview({
            providerKey: entry.key,
            reviewStatus: 'APPROVED',
            reviewedOn: localDay(new Date()),
            reviewNote: entry.reviewNote,
          }),
        )
      }
      onSetOn={(entry, on) => save(entry, () => api.setSourceOn(entry.key, on))}
      onEdit={(entry) => {
        setFailure(undefined);
        setEditing({ key: entry.key, form: newReviewForm(entry, localDay(new Date())) });
      }}
      onChange={(form) => editing && setEditing({ ...editing, form })}
      onSave={(entry) =>
        editing &&
        save(entry, () =>
          api.recordReview({
            providerKey: entry.key,
            ...editing.form,
            reviewedOn: editing.form.reviewStatus === 'UNREVIEWED' ? undefined : editing.form.reviewedOn.trim(),
          }),
        )
      }
      onCancel={() => setEditing(undefined)}
    />
  );
};

export default defineFrontComponent({
  universalIdentifier: SOURCES_COMPONENT_ID,
  name: 'knitting-sources',
  description: 'Which sources the owner has reviewed, and what Knitting may read',
  component: Sources,
});
