import { describe, expect, it } from 'vitest';
import { parseHash, routeToHash, type Route } from './useRoute';

describe('hash routes', () => {
  it('parses each page', () => {
    expect(parseHash('')).toEqual({ page: 'inspections', id: null });
    expect(parseHash('#/inspections')).toEqual({ page: 'inspections', id: null });
    expect(parseHash('#/inspections/abc-123')).toEqual({ page: 'inspections', id: 'abc-123' });
    expect(parseHash('#/new')).toEqual({ page: 'new' });
    expect(parseHash('#/unknown')).toEqual({ page: 'inspections', id: null });
  });

  it('round-trips', () => {
    const routes: Route[] = [{ page: 'new' }, { page: 'inspections', id: null }, { page: 'inspections', id: 'a b/c' }];
    for (const r of routes) expect(parseHash(routeToHash(r))).toEqual(r);
  });
});
