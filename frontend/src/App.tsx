import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { AppFooter } from './components/AppFooter';
import { AppHeader } from './components/AppHeader';
import { DevPanel } from './components/DevPanel';
import { Sidebar } from './components/Sidebar';
import { StatusBanner } from './components/StatusBanner';
import { db } from './db';
import { useRoute } from './hooks/useRoute';
import { useSyncStatus } from './hooks/useSync';
import { CreateInspectionPage } from './pages/CreateInspectionPage';
import { InspectionsPage } from './pages/InspectionsPage';
import { engine } from './sync/instance';

export default function App() {
  const status = useSyncStatus();
  const [route, navigate] = useRoute();
  const [toast, setToast] = useState<string | null>(null);
  const [demoOpen, setDemoOpen] = useState(false);

  const items = useLiveQuery(() => db.inspections.orderBy('updated_at').reverse().filter((i) => !i.deleted).toArray(), []) ?? [];

  useEffect(() => {
    void engine.start();
    return () => engine.stop();
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const offline = status.connectivity === 'offline';

  /** Run a local action; returns true if it succeeded. */
  const run = async (fn: () => Promise<unknown>, message?: string): Promise<boolean> => {
    try {
      await fn();
      if (message) setToast(message);
      engine.notifyLocalChange();
      return true;
    } catch (e) {
      setToast(e instanceof Error ? e.message : 'Something went wrong.');
      return false;
    }
  };

  return (
    <div className="app">
      <AppHeader />
      <StatusBanner />

      <div className="shell">
        <Sidebar route={route} total={items.length} onNavigate={(r) => navigate(r)} />
        <main className="main">
          {route.page === 'new' ? (
            <CreateInspectionPage offline={offline} run={run} />
          ) : (
            <InspectionsPage items={items} selectedId={route.id} offline={offline} run={run} navigate={navigate} />
          )}
        </main>
      </div>

      <AppFooter demoOpen={demoOpen} onToggleDemo={() => setDemoOpen((v) => !v)} />
      {demoOpen && <DevPanel onClose={() => setDemoOpen(false)} />}
      {toast && (
        <div className="toast" role="alert">
          {toast}
        </div>
      )}
    </div>
  );
}
