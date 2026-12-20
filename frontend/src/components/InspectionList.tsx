import { EmptyIllustration } from './Illustrations';
import { useMemo, useState } from 'react';
import { SYNC_BADGES, relativeTime } from '../sync/messages';
import { STATUS_LABELS, type InspectionStatus, type LocalInspection } from '../types';

interface Props {
  items: LocalInspection[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}

export function InspectionList({ items, selectedId, onSelect }: Props) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<InspectionStatus | 'all'>('all');

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter(
      (it) =>
        (filter === 'all' || it.status === filter) &&
        (!q || it.site_name.toLowerCase().includes(q) || it.inspector.toLowerCase().includes(q) || it.notes.toLowerCase().includes(q)),
    );
  }, [items, query, filter]);

  return (
    <section className="panel">
      <div className="panel__head">
        <h2>
          Inspections <span className="count">{visible.length}</span>
        </h2>
      </div>

      <div className="toolbar">
        <input className="search" type="search" placeholder="Search site, inspector or notes…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search inspections" />
        <select value={filter} onChange={(e) => setFilter(e.target.value as InspectionStatus | 'all')} aria-label="Filter by result">
          <option value="all">All results</option>
          {Object.entries(STATUS_LABELS).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </div>

      {items.length === 0 ? (
        <div className="empty">
          <EmptyIllustration />
          <p className="empty__title">No inspections yet</p>
          <p>Inspections you create will appear here.</p>
        </div>
      ) : visible.length === 0 ? (
        <div className="empty">
          <p className="empty__title">No matches</p>
          <p>Try a different search or filter.</p>
        </div>
      ) : (
        <ul className="rows">
          {visible.map((it, i) => {
            const badge = SYNC_BADGES[it.sync_state];
            return (
              <li key={it.id} className="rows__item" style={{ '--i': Math.min(i, 12) } as React.CSSProperties}>
                <button className={`row ${it.id === selectedId ? 'is-selected' : ''}`} onClick={() => onSelect(it.id)}>
                  <span className={`row__bar row__bar--${it.status}`} aria-hidden />
                  <span className="row__main">
                    <span className="row__title">{it.site_name}</span>
                    <span className="row__meta">
                      {it.inspector || 'Unassigned'} · {relativeTime(Date.parse(it.updated_at))}
                    </span>
                  </span>
                  <span className="row__badges">
                    <span className={`tag tag--${it.status}`}>{STATUS_LABELS[it.status]}</span>
                    <span className={`sync sync--${badge.tone}`} title={badge.label}>
                      <span className="sync__dot" aria-hidden />
                      {badge.label}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
