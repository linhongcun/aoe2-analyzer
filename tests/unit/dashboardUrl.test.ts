import { describe, expect, it } from 'vitest';
import {
  DASHBOARD_RESERVED_LABELS,
  DASHBOARD_VIEW_KEYS,
  DASHBOARD_VIEW_PARAMS,
  dashboardAnchorView,
  dashboardTabSearch,
  normalizeDashboardParams,
  resolveDashboardQuery,
  updateDashboardViewSearch,
  type DashboardViewMeta,
} from '../../src/domain/dashboardUrl';

const VIEWS: readonly DashboardViewMeta[] = DASHBOARD_VIEW_KEYS.map((key) => ({
  key,
  label: DASHBOARD_RESERVED_LABELS[key],
  shortDesc: key,
  ownedParams: DASHBOARD_VIEW_PARAMS[key],
}));

describe('dashboardUrl whitelist and canonical serialization', () => {
  it('uses windows as the omitted default and serializes non-default tabs', () => {
    expect(resolveDashboardQuery('', VIEWS)).toMatchObject({ tab: 'windows', theater: 'land', search: '', needsReplace: false, invalidNotice: false });
    expect(dashboardTabSearch('windows')).toBe('');
    expect(dashboardTabSearch('ceilings')).toBe('?tab=ceilings');
  });

  it('cleans an explicit default tab and keeps valid land windows params', () => {
    const result = resolveDashboardQuery('?tab=windows&span=24&scope=all', VIEWS);
    expect(result).toMatchObject({ tab: 'windows', theater: 'land', search: '?span=24&scope=all', needsReplace: true, invalidNotice: false });
  });

  it('keeps old naval links and canonicalizes the naval default age away', () => {
    const result = resolveDashboardQuery('?theater=naval&age=4', VIEWS);
    expect(result).toMatchObject({ tab: 'windows', theater: 'naval', search: '?theater=naval', needsReplace: true, invalidNotice: false });
  });

  it('drops cross-view and conflicting windows parameters while preserving valid owned values', () => {
    const result = resolveDashboardQuery('?theater=naval&age=3&span=24&sort=drop', VIEWS);
    expect(result.tab).toBe('windows');
    expect(result.search).toBe('?theater=naval&age=3');
    expect(result.invalidNotice).toBe(true);
    expect(result.needsReplace).toBe(true);
  });

  it('drops duplicated keys as a whole parameter instead of choosing one value', () => {
    const result = resolveDashboardQuery('?tab=nogold&age=3&age=4&sort=noneAvg', VIEWS);
    expect(result.search).toBe('?tab=nogold&sort=noneAvg');
    expect(result.invalidNotice).toBe(true);
  });

  it('falls back to the default view for an invalid or repeated tab and reports the invalid token', () => {
    expect(resolveDashboardQuery('?tab=bogus&age=3', VIEWS)).toMatchObject({ tab: 'windows', search: '', invalidNotice: true, fallbackTab: 'bogus' });
    expect(resolveDashboardQuery('?tab=nogold&tab=nogold', VIEWS)).toMatchObject({ tab: 'windows', search: '', invalidNotice: true });
  });

  it('normalizes ceilings metric against the effective category and validates civilization keys', () => {
    expect(resolveDashboardQuery('?tab=ceilings&dc=naval&metric=hp&civ=Vikings', VIEWS).search).toBe('?tab=ceilings&dc=naval&metric=hp&civ=Vikings');
    const invalid = resolveDashboardQuery('?tab=ceilings&dc=building&metric=dps&civ=NotACiv', VIEWS);
    expect(invalid.search).toBe('?tab=ceilings&dc=building');
    expect(invalid.invalidNotice).toBe(true);
    const fallback = normalizeDashboardParams('ceilings', '?dc=bogus&metric=food');
    expect(fallback.params.metric).toBeUndefined();
    expect(fallback.invalidKeys).toEqual(['dc', 'metric']);
  });

  it('keeps only non-default early, economy and combat state', () => {
    expect(normalizeDashboardParams('early', '?age=all&kind=tech').params).toEqual({ kind: 'tech' });
    expect(normalizeDashboardParams('economy', '?age=3&cost=single&tech=202&order=slow&knight=villagers&res=Gold').params).toEqual({
      age: '3',
      cost: 'single',
      order: 'slow',
      knight: 'villagers',
      res: 'Gold',
    });
    expect(normalizeDashboardParams('combat', '?age=0&effect=crossed&armor=all&use=vision&q=水图&water=1&limited=1').params).toEqual({
      effect: 'crossed',
      armor: 'all',
      use: 'vision',
      q: '水图',
      water: '1',
      limited: '1',
    });
  });

  it('rejects empty and overlong search terms plus boolean values other than explicit on', () => {
    expect(normalizeDashboardParams('combat', '?q=&water=0').invalidKeys).toEqual(['q', 'water']);
    expect(normalizeDashboardParams('combat', { q: 'x'.repeat(81) }).invalidKeys).toEqual(['q']);
  });

  it('follows legacy anchors without leaking source-view parameters into the target view', () => {
    expect(dashboardAnchorView('#dash-scissors')).toBe('nogold');
    const result = resolveDashboardQuery('?theater=naval', VIEWS, '#dash-scissors');
    expect(result).toMatchObject({ tab: 'nogold', search: '?tab=nogold', anchorId: 'dash-scissors', invalidNotice: true, needsReplace: true });
  });

  it('merges user updates and omits restored defaults in updateDashboardViewSearch', () => {
    const view = VIEWS.find((item) => item.key === 'nogold')!;
    expect(updateDashboardViewSearch(view, '?tab=nogold&age=3&sort=noneAvg', { sort: 'drop' })).toBe('?tab=nogold&age=3');
    expect(updateDashboardViewSearch(view, '?tab=nogold&age=3', { age: undefined, sort: 'noneMilPeak' })).toBe('?tab=nogold&sort=noneMilPeak');
  });

  it('supports economy physical farms and hc params, omits defaults, rejects invalid or duplicate keys, and routes anchor', () => {
    expect(dashboardAnchorView('#dash-econ-physical')).toBe('economy');
    expect(normalizeDashboardParams('economy', '?farms=36&hc=0').params).toEqual({});
    expect(normalizeDashboardParams('economy', '?farms=24&hc=1').params).toEqual({ farms: '24', hc: '1' });

    const invalidFarms = resolveDashboardQuery('?tab=economy&farms=99&hc=1', VIEWS);
    expect(invalidFarms.search).toBe('?tab=economy&hc=1');
    expect(invalidFarms.invalidNotice).toBe(true);
    expect(invalidFarms.invalidKeys).toEqual(['farms']);

    const dupHc = resolveDashboardQuery('?tab=economy&farms=12&hc=0&hc=1', VIEWS);
    expect(dupHc.search).toBe('?tab=economy&farms=12');
    expect(dupHc.invalidNotice).toBe(true);
    expect(dupHc.invalidKeys).toEqual(['hc']);

    const wrongTab = resolveDashboardQuery('?tab=combat&farms=24&hc=1', VIEWS);
    expect(wrongTab.search).toBe('?tab=combat');
    expect(wrongTab.invalidNotice).toBe(true);
    expect(wrongTab.invalidKeys).toEqual(['farms', 'hc']);

    const econView = VIEWS.find((item) => item.key === 'economy')!;
    expect(updateDashboardViewSearch(econView, '?tab=economy&farms=24&hc=1', { farms: '36' })).toBe('?tab=economy&hc=1');
  });
});
