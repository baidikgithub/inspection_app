import { useCallback, useEffect, useState } from 'react';

/**
 * Minimal hash router: no library, works offline and with any static host.
 *   #/inspections        list
 *   #/inspections/<id>   list with a record open
 *   #/new                create page
 */
export type Route = { page: 'inspections'; id: string | null } | { page: 'new' };

export function parseHash(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (parts[0] === 'new') return { page: 'new' };
  return { page: 'inspections', id: parts[0] === 'inspections' && parts[1] ? decodeURIComponent(parts[1]) : null };
}

export function routeToHash(route: Route): string {
  if (route.page === 'new') return '#/new';
  return route.id ? `#/inspections/${encodeURIComponent(route.id)}` : '#/inspections';
}

export function useRoute(): [Route, (route: Route, opts?: { replace?: boolean }) => void] {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash));

  useEffect(() => {
    const onChange = () => setRoute(parseHash(window.location.hash));
    window.addEventListener('hashchange', onChange);
    if (!window.location.hash) window.history.replaceState(null, '', routeToHash({ page: 'inspections', id: null }));
    return () => window.removeEventListener('hashchange', onChange);
  }, []);

  const navigate = useCallback((next: Route, opts?: { replace?: boolean }) => {
    const hash = routeToHash(next);
    if (opts?.replace) {
      window.history.replaceState(null, '', hash);
      setRoute(next);
    } else if (window.location.hash !== hash) {
      window.location.hash = hash; // fires hashchange -> setRoute
    }
  }, []);

  return [route, navigate];
}
