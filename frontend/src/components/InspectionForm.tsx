import { useEffect, useRef, useState } from 'react';
import { SYNC_BADGES } from '../sync/messages';
import { STATUS_LABELS, type InspectionFields, type InspectionStatus, type LocalInspection } from '../types';
import { ConflictPanel } from './ConflictPanel';

const EMPTY: InspectionFields = { site_name: '', inspector: '', status: 'pending', notes: '' };

interface Props {
  record: LocalInspection | null; // null = creating a new one
  /** Resolves true when saved. */
  onSave: (fields: InspectionFields) => Promise<boolean>;
  onDelete: () => Promise<unknown>;
  onKeepMine: () => Promise<unknown>;
  onUseServer: () => Promise<unknown>;
  onRetry: () => Promise<unknown>;
  onDiscard: () => Promise<unknown>;
  onOfficeEdit?: () => Promise<unknown>;
  onClose: () => void;
  /** Panel title (defaults depend on create/edit). */
  title?: string;
  /** Show the ✕ button in the panel header (default true). */
  showClose?: boolean;
}

export function InspectionForm(p: Props) {
  const { record } = p;
  const [form, setForm] = useState<InspectionFields>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const siteRef = useRef<HTMLInputElement>(null);

  // Reload the form when another record is selected, or when sync updates this one.
  useEffect(() => {
    setForm(record ? { site_name: record.site_name, inspector: record.inspector, status: record.status, notes: record.notes } : EMPTY);
    setError(null);
  }, [record?.id, record?.version, record?.sync_state]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = <K extends keyof InspectionFields>(k: K, v: InspectionFields[K]) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.site_name.trim()) {
      setError('Please enter the site name.');
      return;
    }
    const saved = await p.onSave({ ...form, site_name: form.site_name.trim(), inspector: form.inspector.trim() });
    if (saved && !record) {
      // New inspection saved: clear the form for the next one.
      setForm(EMPTY);
      setError(null);
      siteRef.current?.focus();
    }
  };

  const badge = record ? SYNC_BADGES[record.sync_state] : null;

  return (
    <section className="panel">
      <div className="panel__head">
        <div className="panel__title">
          <h2>{p.title ?? (record ? 'Inspection details' : 'New inspection')}</h2>
          {record && badge && (
            <span className={`sync sync--${badge.tone}`}>
              <span className="sync__dot" aria-hidden />
              {badge.label}
            </span>
          )}
        </div>
        {p.showClose !== false && (
          <button className="icon-btn" onClick={p.onClose} aria-label="Close" title="Close">
            ✕
          </button>
        )}
        {!record && <span className="panel__hint">Fields marked * are required</span>}
      </div>

      <div className="panel__body">
        {record?.sync_state === 'conflict' && (
          <ConflictPanel record={record} onKeepMine={() => void p.onKeepMine()} onUseServer={() => void p.onUseServer()} />
        )}

        {record?.sync_state === 'error' && (
          <div className="notice notice--error">
            <h3>This change couldn't be saved to the server</h3>
            <p>{record.sync_message} Your data is still on this device. Fix it and try again, or discard your changes.</p>
            <div className="actions">
              <button className="btn btn--primary btn--sm" onClick={() => void p.onRetry()}>
                Try again
              </button>
              <button className="btn btn--sm" onClick={() => void p.onDiscard()}>
                Discard my changes
              </button>
            </div>
          </div>
        )}

        <form onSubmit={submit} className="form">
          <label className="field field--full">
            <span>
              Site name <em>*</em>
            </span>
            <input ref={siteRef} value={form.site_name} onChange={(e) => set('site_name', e.target.value)} maxLength={200} placeholder="e.g. Pump Station 4" />
          </label>
          <label className="field">
            <span>Inspector</span>
            <input value={form.inspector} onChange={(e) => set('inspector', e.target.value)} maxLength={100} placeholder="Your name" />
          </label>
          <label className="field">
            <span>Result</span>
            <select value={form.status} onChange={(e) => set('status', e.target.value as InspectionStatus)}>
              {Object.entries(STATUS_LABELS).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label className="field field--full">
            <span>Notes</span>
            <textarea value={form.notes} onChange={(e) => set('notes', e.target.value)} rows={6} maxLength={5000} placeholder="Observations, defects, measurements…" />
          </label>
          {error && <p className="field-error field--full">{error}</p>}

          <div className="form__footer field--full">
            {record && (
              <button
                type="button"
                className="btn btn--danger"
                onClick={() => {
                  if (confirm('Delete this inspection?')) void p.onDelete();
                }}
              >
                Delete
              </button>
            )}
            <span className="spacer" />
            {record ? (
              <button type="button" className="btn" onClick={p.onClose}>
                Cancel
              </button>
            ) : (
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setForm(EMPTY);
                  setError(null);
                  siteRef.current?.focus();
                }}
              >
                Clear
              </button>
            )}
            <button type="submit" className="btn btn--primary">
              {record ? 'Save changes' : 'Save inspection'}
            </button>
          </div>
        </form>
      </div>

      {record && (
        <div className="panel__foot">
          <span>Server version: {record.version === 0 ? 'not on the server yet' : `v${record.version}`}</span>
          {p.onOfficeEdit && record.version > 0 && (
            <button className="linklike" onClick={() => void p.onOfficeEdit!()} title="Demo: change this record on the server as if a colleague did">
              Simulate an office edit
            </button>
          )}
        </div>
      )}
    </section>
  );
}
