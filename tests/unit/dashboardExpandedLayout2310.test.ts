import { readFileSync } from 'node:fs';
import postcss from 'postcss';
import { describe, expect, it } from 'vitest';
import { dashboardOverviewFullSlots } from '../../src/features/dashboard/components/DashboardRankBar';

const stylesheetPath = 'src/features/dashboard/dashboard-rank.css';
const stylesheet = readFileSync(stylesheetPath, 'utf8');

describe('dashboard expanded overview slot planning', () => {
  it('keeps collapsed grids untouched when no card is active', () => {
    expect(dashboardOverviewFullSlots(3, null)).toEqual([false, false, false]);
    expect(dashboardOverviewFullSlots(4, -1)).toEqual([false, false, false, false]);
  });

  it('places unexpanded overview cards in source order without holes or stretching', () => {
    expect(dashboardOverviewFullSlots(3, 0)).toEqual([true, false, false]);
    expect(dashboardOverviewFullSlots(3, 1)).toEqual([true, true, true]);
    expect(dashboardOverviewFullSlots(3, 2)).toEqual([false, false, true]);
    expect(dashboardOverviewFullSlots(4, 0)).toEqual([true, false, false, true]);
    expect(dashboardOverviewFullSlots(4, 1)).toEqual([true, true, false, false]);
    expect(dashboardOverviewFullSlots(4, 2)).toEqual([false, false, true, true]);
    expect(dashboardOverviewFullSlots(4, 3)).toEqual([false, false, true, true]);
    expect(dashboardOverviewFullSlots(1, 0)).toEqual([true]);
  });
});

describe('dashboard expanded rank stylesheet contract', () => {
  it('parses as valid CSS and stays scoped to the dashboard', () => {
    const root = postcss.parse(stylesheet, { from: stylesheetPath });
    const selectors: string[] = [];
    root.walkRules((rule) => {
      selectors.push(...rule.selectors.map((selector) => selector.trim()));
    });
    expect(selectors.length).toBeGreaterThan(0);
    for (const selector of selectors) expect(selector.startsWith('#dashboard'), selector).toBe(true);
  });

  it('locks full-row two-column reading, sticky context and sticky table header geometry', () => {
    for (const required of [
      'position: sticky',
      'top: var(--nav-h)',
      'grid-column: 1 / -1',
      'grid-template-columns: repeat(2, minmax(0, 1fr))',
      'column-gap: var(--space-6)',
      'align-items: start',
      'overflow: clip',
      'border-collapse: separate',
      'top: calc(var(--nav-h) + var(--dash-rank-h, 64px))',
      '@media (max-width: 720px)',
      'max-width: 12em',
      'grid-template-columns: 40px minmax(0, 1fr) 60px 44px',
      'grid-template-columns: minmax(0, 1fr) minmax(0, 1.55fr) minmax(0, 1.72fr) 4em',
      'grid-template-columns: minmax(0, 1.12fr) minmax(0, 1fr) minmax(0, 2.15fr) 6em',
    ])
      expect(stylesheet, required).toContain(required);
  });

  it('keeps nested evidence table headers out of the sticky main-header contract', () => {
    const root = postcss.parse(stylesheet, { from: stylesheetPath });
    const stickyHeaderSelectors: string[] = [];
    root.walkRules((rule) => {
      const sticky = rule.nodes?.some((node) => node.type === 'decl' && node.prop === 'position' && node.value === 'sticky');
      if (sticky && rule.selector.includes('thead')) stickyHeaderSelectors.push(rule.selector);
    });
    expect(stickyHeaderSelectors.length).toBeGreaterThan(0);
    for (const selector of stickyHeaderSelectors) expect(selector).toContain('[data-dash-sticky-table] > table > thead > tr > th');
  });

  it('pins dashboard card spacing against lazy detail-style reordering', () => {
    const shell = readFileSync('src/features/dashboard/dashboard-shell.css', 'utf8');
    expect(shell).toContain('#dashboard .dash-subcard.ds-card');
    expect(shell).toContain('#dashboard .nogold-eco-col.ds-grid.ds-card');
  });

  it('is loaded once by the dashboard page shell', () => {
    expect(readFileSync('src/features/dashboard/DashboardPage.tsx', 'utf8')).toContain("import './dashboard-rank.css';");
  });
});
