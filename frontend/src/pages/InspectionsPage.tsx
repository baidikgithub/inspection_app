import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect } from 'react';
import { InspectionForm } from '../components/InspectionForm';
import { InspectionList } from '../components/InspectionList';
import { StatsBar } from '../components/StatsBar';
import { db } from '../db';
import type { Route } from '../hooks/useRoute';
import { api } from '../sync/instance';
import * as repo from '../sync/repository';
import type { LocalInspection } from '../types';

export type RunAction = (fn: () => Promise<unknown>, message?: string) => Promise<boolean>;

interface Props {
  items: LocalInspection[];
  selectedId: string | null;
  offline: boolean;
  run: RunAction;
  navigate: (route: Route, opts?: { replace?: boolean }) => void;
}

/** Page 1: list of inspections, with the selected one open for editing. */
export function InspectionsPage({ items, selectedId, offline, run, navigate }: Props) {
  const selected = useLiveQuery(() => (selectedId ? db.inspections.get(selectedId) : undefined), [selectedId]);
  const close = () => navigate({ page: 'inspections', id: null });
  const id = selectedId ?? '';

  // A record can disappear (deleted here or on the server, or a stale link): close it.
  useEffect(() => {
    if (!selectedId) return;
    db.inspections.get(selectedId).then((r) => {
      if (!r || r.deleted) navigate({ page: 'inspections', id: null }, { replace: true });
    });
  }, [selectedId, selected, navigate]);

  const open = selected && !selected.deleted ? selected : null;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Inspections</h1>
          <p>All site inspections on this device. Changes sync automatically when you're online.</p>
        </div>
      </div>
      <StatsBar items={items} />
      <div className="layout">
        <InspectionList items={items} selectedId={selectedId} onSelect={(i) => navigate({ page: 'inspections', id: i })} />

        {open ? (
          <InspectionForm
            record={open}
            onSave={(fields) => run(() => repo.updateInspection(db, id, fields), offline ? "Saved on this device. It will sync when you're back online." : 'Saved. Syncing now…')}
            onDelete={() =>
              run(async () => {
                await repo.deleteInspection(db, id);
                close();
              }, offline ? 'Deleted on this device. It will sync when you are back online.' : 'Deleted.')
            }
            onKeepMine={() => run(() => repo.resolveKeepMine(db, id), 'Keeping your version. Syncing…')}
            onUseServer={() => run(() => repo.resolveUseServer(db, id), "Using the server's version.")}
            onRetry={() => run(() => repo.retryFailed(db, id), 'Trying again…')}
            onDiscard={() => run(() => repo.discardLocalChanges(db, id), 'Your changes were discarded.')}
            onOfficeEdit={
              offline ? undefined : () => run(() => api.officeEdit(id), 'A colleague "edited" this on the server. Change it here and save to see a conflict.')
            }
            onClose={close}
          />
        ) : (
          <section className="panel panel--placeholder">
            <div className="placeholder">
              <p className="placeholder__title">No inspection selected</p>
              <p>Select an inspection from the list to view or edit it.</p>
            </div>
          </section>
        )}
      </div>
    </>
  );
}
