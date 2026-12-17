import { expect, type Page } from './fixtures';

export interface StepsOverlapGeom {
  readonly scrollY: number;
  readonly svgTop: number;
  readonly panelBottom: number;
  readonly detailsBottom: number;
  readonly chartTop: number;
  readonly panelMarginBottom: number;
  readonly panelPaddingBottom: number;
}

export async function readStepsOverlapGeom(page: Page): Promise<StepsOverlapGeom> {
  return page.evaluate(() => {
    const panel = document.querySelector<HTMLElement>('#sbx-panel-steps')!;
    const details = panel.querySelector<HTMLElement>('.tl-extra-controls')!;
    const chart = document.querySelector('[data-testid="timeline-chart"]')?.closest('.tl-card') ?? null;
    const svg = document.querySelector('svg.tlc-svg');
    const panelRect = panel.getBoundingClientRect();
    const detailsRect = details.getBoundingClientRect();
    const chartRect = chart?.getBoundingClientRect() ?? null;
    const style = getComputedStyle(panel);
    return {
      scrollY: window.scrollY,
      svgTop: svg?.getBoundingClientRect().top ?? panelRect.top,
      panelBottom: panelRect.bottom,
      detailsBottom: detailsRect.bottom,
      chartTop: chartRect?.top ?? Number.POSITIVE_INFINITY,
      panelMarginBottom: parseFloat(style.marginBottom),
      panelPaddingBottom: parseFloat(style.paddingBottom),
    };
  });
}

export function expectStepsOverlapClean(g: StepsOverlapGeom, label: string): void {
  expect(g.panelMarginBottom, `${label} 步骤页 marginBottom 非负`).toBeGreaterThanOrEqual(0);
  expect(g.panelBottom, `${label} 步骤页底部不压盖曲线卡`).toBeLessThanOrEqual(g.chartTop + 0.011);
  expect(g.detailsBottom, `${label} 底部折叠块不压盖曲线卡`).toBeLessThanOrEqual(g.chartTop + 0.011);
  expect(g.detailsBottom, `${label} 底部折叠块不溢出步骤页面板`).toBeLessThanOrEqual(g.panelBottom + 0.011);
}
