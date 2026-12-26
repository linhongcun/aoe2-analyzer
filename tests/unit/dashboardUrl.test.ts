import { describe, expect, it } from 'vitest';
import {
  DASHBOARD_RESERVED_LABELS,
  DASHBOARD_VIEW_KEYS,
  DASHBOARD_VIEW_PARAMS,
  dashboardAnchorTarget,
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

describe('dashboardUrl whitelist, sub-tabs and canonical serialization (issue 2622)', () => {
  it('uses windows as the omitted default and serializes non-default tabs and sub-tabs', () => {
    expect(resolveDashboardQuery('', VIEWS)).toMatchObject({ tab: 'windows', theater: 'land', search: '', needsReplace: false, invalidNotice: false });
    expect(dashboardTabSearch('windows')).toBe('');
    expect(dashboardTabSearch('ceilings')).toBe('?tab=ceilings');
    expect(dashboardTabSearch('economy', 'resources')).toBe('?tab=economy');
    expect(dashboardTabSearch('economy', 'physical')).toBe('?tab=economy&sub=physical');
    expect(dashboardTabSearch('combat', 'team-bonuses')).toBe('?tab=combat&sub=team-bonuses');
    expect(dashboardTabSearch('ceilings', 'dominance')).toBe('?tab=ceilings&sub=dominance');
  });

  it('cleans an explicit default tab/sub and keeps valid land windows params', () => {
    expect(resolveDashboardQuery('?tab=windows&span=24&scope=all', VIEWS)).toMatchObject({
      tab: 'windows', theater: 'land', search: '?span=24&scope=all', needsReplace: true, invalidNotice: false,
    });
    expect(resolveDashboardQuery('?tab=economy&sub=resources&age=3', VIEWS)).toMatchObject({
      tab: 'economy', sub: 'resources', search: '?tab=economy&age=3', needsReplace: true, invalidNotice: false,
    });
    expect(resolveDashboardQuery('?tab=windows&sub=resources', VIEWS)).toMatchObject({
      tab: 'windows', search: '', needsReplace: true, invalidNotice: true, invalidKeys: ['sub'],
    });
  });

  it('normalizes legacy single valid ?view= silently and rejects invalid/repeated view', () => {
    expect(resolveDashboardQuery('?view=combat', VIEWS)).toMatchObject({
      tab: 'combat', sub: 'breakpoints', search: '?tab=combat', needsReplace: true, invalidNotice: false,
    });
    expect(resolveDashboardQuery('?view=bogus', VIEWS)).toMatchObject({
      tab: 'windows', search: '', needsReplace: true, invalidNotice: true,
    });
    expect(resolveDashboardQuery('?view=combat&view=economy', VIEWS)).toMatchObject({
      tab: 'windows', search: '', needsReplace: true, invalidNotice: true,
    });
  });

  it('keeps old naval links and drops cross-view/conflicting windows parameters', () => {
    expect(resolveDashboardQuery('?theater=naval&age=4', VIEWS)).toMatchObject({
      tab: 'windows', theater: 'naval', search: '?theater=naval', needsReplace: true, invalidNotice: false,
    });
    const result = resolveDashboardQuery('?theater=naval&age=3&span=24&sort=drop', VIEWS);
    expect([result.tab, result.search, result.invalidNotice, result.needsReplace]).toEqual(['windows', '?theater=naval&age=3', true, true]);
  });

  it('drops duplicated keys and invalid tabs/subs without guessing', () => {
    const dup = resolveDashboardQuery('?tab=nogold&age=3&age=4&sort=noneAvg', VIEWS);
    expect([dup.search, dup.invalidNotice]).toEqual(['?tab=nogold&sort=noneAvg', true]);
    expect(resolveDashboardQuery('?tab=bogus&age=3', VIEWS)).toMatchObject({ tab: 'windows', search: '', invalidNotice: true, fallbackTab: 'bogus' });
    expect(resolveDashboardQuery('?tab=nogold&tab=nogold', VIEWS)).toMatchObject({ tab: 'windows', search: '', invalidNotice: true });
    expect(resolveDashboardQuery('?tab=economy&sub=bogus&farms=24', VIEWS)).toMatchObject({
      tab: 'economy', sub: 'resources', search: '?tab=economy', invalidNotice: true,
    });
    expect(resolveDashboardQuery('?tab=economy&sub=&farms=24', VIEWS)).toMatchObject({
      tab: 'economy', sub: 'resources', search: '?tab=economy', invalidNotice: true,
    });
    expect(resolveDashboardQuery('?tab=economy&sub=physical&sub=physical&farms=24', VIEWS)).toMatchObject({
      tab: 'economy', sub: 'resources', search: '?tab=economy', invalidNotice: true,
    });
  });

  it('auto-infers sub-tab from exclusive legacy params and prunes cross-sub mixing by earliest section', () => {
    expect(resolveDashboardQuery('?tab=economy&farms=24&hc=1', VIEWS)).toMatchObject({
      tab: 'economy', sub: 'physical', search: '?tab=economy&sub=physical&farms=24&hc=1', needsReplace: true, invalidNotice: false,
    });
    expect(resolveDashboardQuery('?tab=economy&farms=36&hc=0', VIEWS)).toMatchObject({
      tab: 'economy', sub: 'physical', search: '?tab=economy&sub=physical', needsReplace: true, invalidNotice: false,
    });
    expect(resolveDashboardQuery('?tab=economy&farms=99&hc=1', VIEWS)).toMatchObject({
      tab: 'economy', sub: 'physical', search: '?tab=economy&sub=physical&hc=1', invalidNotice: true, invalidKeys: ['farms'],
    });
    expect(resolveDashboardQuery('?tab=economy&tech=203&farms=24', VIEWS)).toMatchObject({
      tab: 'economy', sub: 'payoff', search: '?tab=economy&sub=payoff&tech=203', invalidNotice: true, invalidKeys: ['farms'],
    });
    expect(resolveDashboardQuery('?tab=economy&farm=2', VIEWS)).toMatchObject({
      tab: 'economy', sub: 'payoff', search: '?tab=economy&sub=payoff', invalidNotice: true, invalidKeys: ['farm'],
    });
    expect(resolveDashboardQuery('?tab=combat&use=vision', VIEWS)).toMatchObject({
      tab: 'combat', sub: 'team-bonuses', search: '?tab=combat&sub=team-bonuses&use=vision', needsReplace: true, invalidNotice: false,
    });
    expect(resolveDashboardQuery('?tab=ceilings&da=3&metric=hp', VIEWS)).toMatchObject({
      tab: 'ceilings', sub: 'dominance', search: '?tab=ceilings&sub=dominance&da=3&metric=hp', needsReplace: true, invalidNotice: false,
    });
    expect(resolveDashboardQuery('?tab=ceilings&dc=building&metric=dps&civ=NotACiv', VIEWS)).toMatchObject({
      tab: 'ceilings', sub: 'dominance', search: '?tab=ceilings&sub=dominance&dc=building', invalidNotice: true,
    });
  });

  it('validates pure value normalization separately from route sub-tab pruning', () => {
    expect(normalizeDashboardParams('ceilings', '?dc=bogus&metric=food').invalidKeys).toEqual(['dc', 'metric']);
    expect(normalizeDashboardParams('early', '?age=all&kind=tech').params).toEqual({ kind: 'tech' });
    expect(normalizeDashboardParams('economy', '?age=3&cost=single&tech=202&order=slow&knight=villagers&res=Gold').params).toEqual({
      age: '3', cost: 'single', order: 'slow', knight: 'villagers', res: 'Gold',
    });
    expect(normalizeDashboardParams('combat', '?age=0&effect=crossed&armor=all&use=vision&q=水图&water=1&limited=1').params).toEqual({
      effect: 'crossed', armor: 'all', use: 'vision', q: '水图', water: '1', limited: '1',
    });
    expect(normalizeDashboardParams('combat', '?q=&water=0').invalidKeys).toEqual(['q', 'water']);
    expect(normalizeDashboardParams('combat', { q: 'x'.repeat(81) }).invalidKeys).toEqual(['q']);
  });

  it('maps legacy and sub-block anchors and prevents conflicting anchors from stealing explicit choice', () => {
    expect(dashboardAnchorView('#dash-scissors')).toBe('nogold');
    expect(resolveDashboardQuery('?theater=naval', VIEWS, '#dash-scissors')).toMatchObject({
      tab: 'nogold', search: '?tab=nogold', anchorId: 'dash-scissors', invalidNotice: true, needsReplace: true,
    });
    expect(dashboardAnchorTarget('#dash-econ-farm')).toEqual({ tab: 'economy', sub: 'physical', anchorId: 'dash-econ-farm' });
    expect(dashboardAnchorTarget('#dash-econ-woodline')).toEqual({ tab: 'economy', sub: 'physical', anchorId: 'dash-econ-woodline' });
    expect(dashboardAnchorTarget('#dash-econ-a2')).toEqual({ tab: 'economy', sub: 'resources', anchorId: 'dash-econ-a2' });
    expect(dashboardAnchorTarget('#dash-econ-passive-gold')).toEqual({ tab: 'economy', sub: 'relic', anchorId: 'dash-econ-passive-gold' });
    expect(dashboardAnchorTarget('#dash-econ-three-relics')).toEqual({ tab: 'economy', sub: 'relic', anchorId: 'dash-econ-three-relics' });
    expect(dashboardAnchorTarget('#dash-combat-counters')).toEqual({ tab: 'combat', sub: 'mechanisms', anchorId: 'dash-combat-counters' });
    expect(dashboardAnchorTarget('#dash-combat-negative-armor')).toEqual({ tab: 'combat', sub: 'mechanisms', anchorId: 'dash-combat-negative-armor' });
    expect(dashboardAnchorTarget('#dash-combat-special')).toEqual({ tab: 'combat', sub: 'mechanisms', anchorId: 'dash-combat-special' });
    expect(dashboardAnchorTarget('#thresholds-range')).toEqual({ tab: 'ceilings', sub: 'range', anchorId: 'thresholds-range' });
    expect(dashboardAnchorTarget('#thresholds-dominance')).toEqual({ tab: 'ceilings', sub: 'dominance', anchorId: 'thresholds-dominance' });

    expect(resolveDashboardQuery('?tab=economy', VIEWS, '#dash-econ-woodline')).toMatchObject({
      tab: 'economy', sub: 'physical', search: '?tab=economy&sub=physical', anchorId: 'dash-econ-woodline', invalidNotice: false,
    });
    const conflict = resolveDashboardQuery('?tab=economy&sub=physical', VIEWS, '#dash-econ-payoff');
    expect(conflict.sub).toBe('physical');
    expect(conflict.anchorId).toBeUndefined();
  });

  it('preserves active sub-tab and omits restored defaults in updateDashboardViewSearch', () => {
    const nogold = VIEWS.find((item) => item.key === 'nogold')!;
    expect(updateDashboardViewSearch(nogold, '?tab=nogold&age=3&sort=noneAvg', { sort: 'drop' })).toBe('?tab=nogold&age=3');
    expect(updateDashboardViewSearch(nogold, '?tab=nogold&age=3', { age: undefined, sort: 'noneMilPeak' })).toBe('?tab=nogold&sort=noneMilPeak');
    const econ = VIEWS.find((item) => item.key === 'economy')!;
    expect(updateDashboardViewSearch(econ, '?tab=economy&sub=physical&farms=24&hc=1', { farms: '36' })).toBe('?tab=economy&sub=physical&hc=1');
    expect(updateDashboardViewSearch(econ, '?tab=economy&farms=24&hc=1', { farms: '36' })).toBe('?tab=economy&sub=physical&hc=1');
    expect(updateDashboardViewSearch(econ, '?tab=economy&sub=physical&farms=24', { farms: '36' })).toBe('?tab=economy&sub=physical');
  });

  it('handles duplicate hc and wrong-tab farms/hc cleanly', () => {
    expect(resolveDashboardQuery('?tab=economy&farms=12&hc=0&hc=1', VIEWS)).toMatchObject({
      tab: 'economy', sub: 'physical', search: '?tab=economy&sub=physical&farms=12', invalidNotice: true, invalidKeys: ['hc'],
    });
    expect(resolveDashboardQuery('?tab=combat&farms=24&hc=1', VIEWS)).toMatchObject({
      tab: 'combat', sub: 'breakpoints', search: '?tab=combat', invalidNotice: true, invalidKeys: ['farms', 'hc'],
    });
  });
});
