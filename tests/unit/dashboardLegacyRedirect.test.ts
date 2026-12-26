/** Unit tests for single-hop lossless legacy dashboard redirects (issue 2643). */
import { describe, expect, it } from 'vitest';
import { resolveLegacyDashboardRedirect } from '../../src/domain/dashboardLegacyRedirect';
import { resolveBoardQuery } from '../../src/domain/dashboardUrl';

describe('resolveLegacyDashboardRedirect (issue 2643)', () => {
  it('routes default and top-level legacy tabs cleanly', () => {
    expect(resolveLegacyDashboardRedirect('')).toMatchObject({ pathname: '/dashboards/civ-model', search: '', hash: '', invalidNotice: false });
    expect(resolveLegacyDashboardRedirect('?tab=windows&span=24&scope=all')).toMatchObject({
      pathname: '/dashboards/civ-model', search: '?span=24&scope=all', invalidNotice: false,
    });
    expect(resolveLegacyDashboardRedirect('?tab=nogold&age=3&sort=noneAvg')).toMatchObject({
      pathname: '/dashboards/civ-model', search: '?sub=nogold&age=3&sort=noneAvg', invalidNotice: false,
    });
    expect(resolveLegacyDashboardRedirect('?tab=ceilings')).toMatchObject({ pathname: '/dashboards/ceilings', search: '', invalidNotice: false });
    expect(resolveLegacyDashboardRedirect('?tab=early&age=2&kind=unit')).toMatchObject({
      pathname: '/dashboards/early-unlocks', search: '?age=2&kind=unit', invalidNotice: false,
    });
    expect(resolveLegacyDashboardRedirect('?tab=economy')).toMatchObject({ pathname: '/dashboards/gathering', search: '', invalidNotice: false });
    expect(resolveLegacyDashboardRedirect('?tab=combat')).toMatchObject({ pathname: '/dashboards/breakpoints', search: '', invalidNotice: false });
    expect(resolveLegacyDashboardRedirect('?view=combat&use=vision')).toMatchObject({
      pathname: '/dashboards/team-bonuses', search: '?use=vision', invalidNotice: false,
    });
  });

  it('gives explicit valid sub strict precedence over cross-board legacy anchors', () => {
    expect(resolveLegacyDashboardRedirect('?tab=ceilings&sub=dominance&da=3&metric=hp', '#thresholds-early')).toMatchObject({
      pathname: '/dashboards/ceilings',
      sub: 'dominance',
      search: '?sub=dominance&da=3&metric=hp',
      hash: '',
      invalidNotice: true,
    });
    expect(resolveLegacyDashboardRedirect('?tab=economy&sub=physical', '#dash-econ-payoff')).toMatchObject({
      pathname: '/dashboards/gathering',
      sub: 'physical',
      search: '',
      hash: '',
      invalidNotice: true,
    });
  });

  it('rejects bogus, empty, or duplicated sub with generic notice and invalidKeys', () => {
    for (const q of ['?tab=economy&sub=bogus&farms=24', '?tab=economy&sub=&farms=24', '?tab=economy&sub=physical&sub=physical&farms=24']) {
      const res = resolveLegacyDashboardRedirect(q);
      expect(res.pathname, q).toBe('/dashboards/gathering');
      expect(res.invalidNotice, q).toBe(true);
      expect(res.invalidKeys, q).toContain('sub');
    }
    const subWithTech = resolveLegacyDashboardRedirect('?tab=economy&sub=bogus&tech=203');
    expect(subWithTech).toMatchObject({
      pathname: '/dashboards/gathering',
      sub: 'physical',
      search: '',
      hash: '',
      invalidNotice: true,
    });
    expect(subWithTech.invalidKeys).toEqual(['sub', 'tech']);
    expect(resolveBoardQuery(subWithTech.slug, subWithTech.search, subWithTech.hash).needsReplace).toBe(false);
  });

  it('handles cross-board legacy anchors, bare #dash-naval, and naval/land anchor conflicts', () => {
    expect(resolveLegacyDashboardRedirect('', '#dash-scissors')).toMatchObject({
      pathname: '/dashboards/civ-model', search: '?sub=nogold', hash: '#dash-scissors', invalidNotice: false,
    });
    expect(resolveLegacyDashboardRedirect('?tab=ceilings', '#thresholds-early')).toMatchObject({
      pathname: '/dashboards/early-unlocks', search: '', hash: '#thresholds-early', invalidNotice: false,
    });
    expect(resolveLegacyDashboardRedirect('', '#dash-naval')).toMatchObject({
      pathname: '/dashboards/civ-model', search: '?theater=naval', hash: '#dash-naval', invalidNotice: false,
    });
    expect(resolveLegacyDashboardRedirect('?tab=windows', '#dash-naval')).toMatchObject({
      pathname: '/dashboards/civ-model', search: '?theater=naval', hash: '#dash-naval', invalidNotice: false,
    });
    for (const landHash of ['#dash-polarization', '#dash-age-windows', '#dash-windows-eco-cliff']) {
      expect(resolveLegacyDashboardRedirect('?theater=naval', landHash), landHash).toMatchObject({
        pathname: '/dashboards/civ-model', search: '?theater=naval', hash: '', invalidNotice: true,
      });
    }
    for (const [q, expectedSearch] of [
      ['?tab=windows&span=24', '?span=24'],
      ['?tab=windows&scope=all', '?scope=all'],
    ] as const) {
      const res = resolveLegacyDashboardRedirect(q, '#dash-naval');
      expect(res, q).toMatchObject({
        pathname: '/dashboards/civ-model',
        sub: 'windows',
        search: expectedSearch,
        hash: '',
        invalidNotice: true,
      });
      const boardRes = resolveBoardQuery(res.slug, res.search, res.hash);
      expect(boardRes.needsReplace, `${q} idempotent`).toBe(false);
      expect(boardRes.theater, `${q} stays land`).toBe('land');
    }
    const bareNaval = resolveLegacyDashboardRedirect('?tab=windows', '#dash-naval');
    expect(resolveBoardQuery(bareNaval.slug, bareNaval.search, bareNaval.hash).needsReplace).toBe(false);
  });

  it('routes farm to eco-benchmarks, preserves hc on invalid farms=99, rejects query focus=, and passes state focusSection', () => {
    expect(resolveLegacyDashboardRedirect('?tab=economy&farm=2&tech=203&order=slow')).toMatchObject({
      pathname: '/dashboards/eco-benchmarks',
      sub: 'payoff',
      search: '?tech=203&order=slow',
      invalidNotice: true,
      invalidKeys: ['farm'],
    });
    expect(resolveLegacyDashboardRedirect('?tab=economy&farms=99&hc=1')).toMatchObject({
      pathname: '/dashboards/gathering',
      sub: 'physical',
      search: '?hc=1',
      invalidNotice: true,
      invalidKeys: ['farms'],
    });
    expect(resolveLegacyDashboardRedirect('?tab=economy&focus=dash-econ-a2')).toMatchObject({
      pathname: '/dashboards/gathering',
      invalidNotice: true,
      invalidKeys: ['focus'],
    });
    expect(resolveLegacyDashboardRedirect('?tab=economy', '', { focusSection: 'dash-econ-a2' })).toMatchObject({
      pathname: '/dashboards/gold-and-cost',
      sub: 'resources',
      search: '?sub=resources',
      focusSection: 'dash-econ-a2',
      invalidNotice: false,
    });
  });

  it('handles invalid or duplicated tab/view gracefully', () => {
    expect(resolveLegacyDashboardRedirect('?tab=bogus&age=3')).toMatchObject({
      pathname: '/dashboards/civ-model', search: '', invalidNotice: true,
    });
    expect(resolveLegacyDashboardRedirect('?tab=nogold&tab=ceilings')).toMatchObject({
      pathname: '/dashboards/civ-model', search: '', invalidNotice: true,
    });
    expect(resolveLegacyDashboardRedirect('?view=nogold&view=combat')).toMatchObject({
      pathname: '/dashboards/civ-model', search: '', invalidNotice: true,
    });
  });
});
