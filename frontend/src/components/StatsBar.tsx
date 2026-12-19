import type { LocalInspection } from '../types';

export function StatsBar({ items }: { items: LocalInspection[] }) {
  const count = (fn: (i: LocalInspection) => boolean) => items.filter(fn).length;
  const stats = [
    { label: 'Total', value: items.length, tone: 'neutral' },
    { label: 'Passed', value: count((i) => i.status === 'passed'), tone: 'ok' },
    { label: 'Failed', value: count((i) => i.status === 'failed'), tone: 'error' },
    { label: 'Follow-up', value: count((i) => i.status === 'needs_followup'), tone: 'warn' },
    { label: 'Not synced', value: count((i) => i.sync_state !== 'synced'), tone: 'brand' },
  ];
  return (
    <div className="stats">
      {stats.map((s) => (
        <div key={s.label} className={`stat stat--${s.tone}`}>
          <span className="stat__value">{s.value}</span>
          <span className="stat__label">{s.label}</span>
        </div>
      ))}
    </div>
  );
}
