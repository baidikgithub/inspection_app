import { describeAuthor } from '../identity';
import { STATUS_LABELS, type InspectionFields, type InspectionStatus, type LocalInspection } from '../types';

const FIELDS: { key: keyof InspectionFields; label: string }[] = [
  { key: 'site_name', label: 'Site' },
  { key: 'inspector', label: 'Inspector' },
  { key: 'status', label: 'Result' },
  { key: 'notes', label: 'Notes' },
];

const show = (key: keyof InspectionFields, v: string) => (key === 'status' ? STATUS_LABELS[v as InspectionStatus] : v || '—');

interface Props {
  record: LocalInspection;
  onKeepMine: () => void;
  onUseServer: () => void;
}

/** Side-by-side comparison so the inspector can make an informed choice. */
export function ConflictPanel({ record, onKeepMine, onUseServer }: Props) {
  const server = record.conflict_server;
  const serverGone = !server || server.deleted;
  const mineDeleted = record.deleted;
  const who = server ? describeAuthor(server.updated_by_name, server.updated_by) : 'someone else';

  return (
    <div className="notice notice--warn">
      <h3>This inspection was changed by {who}</h3>
      <p>{record.sync_message} Choose which version to keep. Nothing is lost until you decide.</p>

      {serverGone ? (
        <p>
          <strong>It was deleted on the server.</strong> "Keep mine" saves your copy as a new inspection.
        </p>
      ) : mineDeleted ? (
        <p>
          <strong>You deleted it on this device,</strong> but it was edited on the server
          {` by ${who}`}.
        </p>
      ) : (
        <table className="diff">
          <thead>
            <tr>
              <th></th>
              <th>Your version</th>
              <th>Server version ({who})</th>
            </tr>
          </thead>
          <tbody>
            {FIELDS.map(({ key, label }) => {
              const differs = record[key] !== server[key];
              return (
                <tr key={key} className={differs ? 'diff--changed' : ''}>
                  <th>{label}</th>
                  <td>{show(key, record[key])}</td>
                  <td>{show(key, server[key])}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      <div className="actions">
        <button className="btn btn--primary btn--sm" onClick={onKeepMine}>
          {mineDeleted ? 'Delete anyway' : serverGone ? 'Keep mine as new' : 'Keep mine'}
        </button>
        <button className="btn btn--sm" onClick={onUseServer}>
          {serverGone ? 'Accept deletion' : "Use server's version"}
        </button>
      </div>
    </div>
  );
}
