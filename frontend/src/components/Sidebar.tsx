import type { Route } from '../hooks/useRoute';
import { useQueueCounts } from '../hooks/useSync';

interface Props {
  route: Route;
  total: number;
  onNavigate: (route: Route) => void;
}

const ListIcon = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M9 6h11M9 12h11M9 18h11" />
    <path d="M4 6h.01M4 12h.01M4 18h.01" strokeWidth="3" />
  </svg>
);

const PlusIcon = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
    <rect x="3.5" y="3.5" width="17" height="17" rx="3" />
    <path d="M12 8v8M8 12h8" />
  </svg>
);

export function Sidebar({ route, total, onNavigate }: Props) {
  const counts = useQueueCounts();
  const attention = counts.conflicts + counts.failed;

  const items = [
    { key: 'inspections', label: 'Inspections', icon: <ListIcon />, to: { page: 'inspections', id: null } as Route, badge: total },
    { key: 'new', label: 'Create inspection', icon: <PlusIcon />, to: { page: 'new' } as Route, badge: null },
  ];

  return (
    <nav className="sidebar" aria-label="Main">
      <p className="sidebar__heading">Menu</p>
      <ul className="sidebar__nav">
        {items.map((it) => {
          const active = route.page === it.key;
          return (
            <li key={it.key}>
              <a
                href={it.key === 'new' ? '#/new' : '#/inspections'}
                className={`navlink ${active ? 'is-active' : ''}`}
                aria-current={active ? 'page' : undefined}
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate(it.to);
                }}
              >
                {it.icon}
                <span className="navlink__label">{it.label}</span>
                {it.badge !== null && <span className="navlink__badge">{it.badge}</span>}
              </a>
            </li>
          );
        })}
      </ul>

      <div className="sidebar__foot">
        <p className="sidebar__heading">Sync queue</p>
        <dl className="sidebar__stats">
          <div>
            <dt>Waiting to sync</dt>
            <dd>{counts.pending}</dd>
          </div>
          <div className={attention > 0 ? 'is-alert' : ''}>
            <dt>Need attention</dt>
            <dd>{attention}</dd>
          </div>
        </dl>
      </div>
    </nav>
  );
}
