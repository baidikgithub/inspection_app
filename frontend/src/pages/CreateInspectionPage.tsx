import { SiteIllustration } from '../components/Illustrations';
import { InspectionForm } from '../components/InspectionForm';
import { db } from '../db';
import * as repo from '../sync/repository';
import type { RunAction } from './InspectionsPage';

interface Props {
  offline: boolean;
  run: RunAction;
}

/** Page 2: create inspections one after another. The form clears after each save. */
export function CreateInspectionPage({ offline, run }: Props) {
  const noop = async () => {};

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Create inspection</h1>
        </div>
      </div>

      <div className="create">
        <div className="create__form">
          <InspectionForm
            record={null}
            title="Inspection details"
            showClose={false}
            onSave={(fields) =>
              run(
                () => repo.createInspection(db, fields),
                offline ? "Inspection saved on this device. It will sync when you're back online." : 'Inspection saved. Ready for the next one.',
              )
            }
            onDelete={noop}
            onKeepMine={noop}
            onUseServer={noop}
            onRetry={noop}
            onDiscard={noop}
            onClose={noop}
          />
        </div>
        <aside className="create__art" aria-hidden>
          <SiteIllustration />
        </aside>
      </div>
    </>
  );
}
