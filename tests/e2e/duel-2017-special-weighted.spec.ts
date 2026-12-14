import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { mixedDataVersion } from '../../src/domain/mixedDuelParams';
import { MIXED_RULE } from '../../src/domain/mixedFight';
import { applyTheme, expect, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, test, type Page } from './fixtures';

const DATA_SOURCES = JSON.parse(readFileSync(new URL('../../data/sources/data_sources.json', import.meta.url), 'utf8'));
const CURRENT_DATA = mixedDataVersion(DATA_SOURCES);

async function expectCanvasNonEmpty(page: Page, scope = '[data-t="battle-replay"]') {
  const canvas = page.locator(`${scope} [data-t="replay-stage-canvas"]`).first();
  await expect(canvas).toBeVisible();
  const hasPixels = await canvas.evaluate((el) => {
    const c = el as HTMLCanvasElement;
    const ctx = c.getContext('2d');
    if (!ctx || c.width === 0 || c.height === 0) return false;
    const data = ctx.getImageData(0, 0, Math.min(c.width, 96), Math.min(c.height, 96)).data;
    return data.some((v, i) => i % 4 === 3 && v > 0);
  });
  expect(hasPixels).toBe(true);
}

async function expectAxeZero(page: Page, label: string) {
  const res = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(res.violations, `${label} Axe violations`).toEqual([]);
}

test('加权性价比配兵（issue 2017 AC-1/AC-4）：三选切换、URL 分享复现、一键降至 2D 上限、双口径交换比与混编沿用', async ({
  page,
  context,
  openHash,
}) => {
  // 法兰克游侠(569) vs 拜占庭长戟兵(359)，m=r 6000 切入「加权性价比」（超 120 上限）
  await openHash('/duel?a=569.Franks.4.f.&b=359.Byzantines.4.f.&m=r&bud=6000', {
    ready: '#duel-res',
    viewport: { width: 1280, height: 900 },
  });

  // 顶层主模式仍严守 4 项
  await expect(page.locator('.duel-mode-group [role="radio"]')).toHaveCount(4);

  // 等资源下三选子控件切换至「加权性价比」
  const subGroup = page.locator('.rc-seg .seg');
  await expect(subGroup.getByRole('radio')).toHaveCount(3);
  await subGroup.getByRole('radio', { name: '加权性价比', exact: true }).click();

  await expect(page.locator('[data-t="weighted-budget-bar"]')).toBeVisible();
  expect(hashParams(page.url()).get('m')).toBe('w');
  expect(hashParams(page.url()).get('bud')).toBe('6000');

  // 拜占庭长戟兵 6000 加权预算超 120 上限：显示「超 2D 上限」胶囊 + 「一键降至 2D 上限（5172）」主按钮
  await expect(page.locator('[data-t="weighted-cap-pill"]')).toContainText('超 2D 上限（每侧 ≤ 120）');
  const fitBtn = page.locator('[data-t="weighted-fit-2d-btn"]');
  await expect(fitBtn).toContainText('一键降至 2D 上限（5172）');
  await fitBtn.click();

  // 一键降至 2D 上限后立即进入 2D 精算规模内，且展示双口径交换比与实时「已损加权资源」
  await expect(page.locator('[data-t="weighted-cap-pill"]')).toContainText('2D 精算规模内（每侧 ≤ 120）');
  await expect(page.locator('[data-t="pk-trade-value"]')).toBeVisible();
  await expect(page.locator('[data-t="pk-trade-raw-ratio"]')).toContainText('原始 1:1:1');
  await expect(page.locator('[data-t="battle-replay"]')).toContainText('已损加权资源');
  await expectCanvasNonEmpty(page);

  // 分享 URL 在新标签页可 100% 复现 m=w 与加权预算
  const fitBud = hashParams(page.url()).get('bud');
  expect(fitBud).toBe('5172');
  const tab = await context.newPage();
  await tab.goto(page.url());
  await expect(tab.locator('[data-t="weighted-budget-bar"]')).toBeVisible();
  await expect(tab.locator('[data-t="weighted-cap-pill"]')).toContainText('2D 精算规模内');
  expect(hashParams(tab.url()).get('m')).toBe('w');
  expect(hashParams(tab.url()).get('bud')).toBe(fitBud);
  await tab.close();

  // 从 m=w 切入混编保留加权折算人数（120 而非默认 10v10）
  await page.getByRole('radio', { name: '混编', exact: true }).click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible();
  const ma = JSON.parse(hashParams(page.url()).get('ma') ?? '{}') as { rows?: { uid: string; qty: string }[] };
  const mb = JSON.parse(hashParams(page.url()).get('mb') ?? '{}') as { rows?: { uid: string; qty: string }[] };
  expect(ma.rows?.[0]?.uid).toBe('569');
  expect(Number(mb.rows?.[0]?.qty)).toBe(120);
});

test('首批 7 类特色机制 2D 实算绿卡、零黄卡误报、Canvas 图例/事件节点与超限降级恢复（issue 2017 AC-2/AC-3）', async ({ page, openHash }) => {
  // 1. 保加利亚骑兵（下马二阶段）vs 勃艮第精锐马上轻装兵（蓄力攻击）
  await openHash('/duel?a=1225.Bulgarians.4.f.&b=1657.Burgundians.4.f.&m=n&na=8&nb=10', {
    ready: '#duel-res',
    viewport: { width: 1280, height: 900 },
  });
  const green1 = page.locator('[data-t="pk-modeled-card"]');
  await expect(green1).toBeVisible();
  await expect(green1).toContainText('阵亡下马二阶段');
  await expect(green1).toContainText('蓄力增伤攻击');
  await expect(page.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);
  await expectCanvasNonEmpty(page);
  await expect(page.locator('[data-t="replay-legend-dismount"]')).toBeVisible();
  await expect(page.locator('[data-t="replay-legend-charge-attack"]')).toBeVisible();
  await page.locator('[data-t="replay-marker-more"]').click();
  await expect(page.locator('[data-t="replay-marker-dialog-first-dismount"]').first()).toBeVisible();
  await expect(page.locator('[data-t="replay-marker-dialog-first-charge-hit"]').first()).toBeVisible();
  await page.keyboard.press('Escape');

  // 2. 波兰奥布奇（撕裂护甲）vs 维京精锐狂战士（战斗回血）
  await openHash('/duel?a=1701.Poles.4.f.&b=692.Vikings.4.f.&m=n&na=8&nb=8', { ready: '#duel-res' });
  await expect(page.locator('[data-t="pk-modeled-card"]')).toContainText('撕裂护甲');
  await expect(page.locator('[data-t="pk-modeled-card"]')).toContainText('战斗生命回复');
  await expect(page.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);

  // 3. 精锐豹勇士（击杀成长）vs 中国诸葛弩（独立副弹丸）
  await openHash('/duel?a=726.Aztecs.4.f.&b=73.Chinese.4.f.&m=n&na=8&nb=12', { ready: '#duel-res' });
  await expect(page.locator('[data-t="pk-modeled-card"]')).toContainText('击杀攻击成长');
  await expect(page.locator('[data-t="pk-modeled-card"]')).toContainText('独立副弹丸');
  await expect(page.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);

  // 4. 瞿折罗施里瓦姆沙骑手（躲箭盾）vs 不列颠劲弩手
  await openHash('/duel?a=1753.Gurjaras.4.f.&b=492.Britons.4.f.&m=n&na=8&nb=12', { ready: '#duel-res' });
  await expect(page.locator('[data-t="pk-modeled-card"]')).toContainText('充能躲箭盾');
  await expect(page.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);
  await page.locator('[data-t="replay-marker-more"]').click();
  await expect(page.locator('[data-t="replay-marker-dialog-first-shield-break"]').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-t="replay-legend-dodge-shield"]')).toBeVisible();

  // 5. 混编波希米亚：胡斯派战车 + 火枪手 vs 凯尔特重型弩炮 → 后排远程减伤 50% + 独立副弹丸同时进入绿卡
  const qMix = new URLSearchParams({
    m: 'mix',
    rule: MIXED_RULE,
    data: CURRENT_DATA,
    ma: JSON.stringify({
      civ: 'Bohemians',
      age: '4',
      techs: [],
      rows: [
        { uid: '1706', qty: '6' },
        { uid: '5', qty: '12' },
      ],
    }),
    mb: JSON.stringify({
      civ: 'Celts',
      age: '4',
      techs: [],
      rows: [{ uid: '542', qty: '12' }],
    }),
  });
  await openHash(`/duel?${qMix}`, { ready: '[data-testid="mixed-duel"]' });
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible();
  const mixGreen = page.getByTestId('mixed-result').locator('[data-t="pk-modeled-card"]');
  await expect(mixGreen).toBeVisible();
  await expect(mixGreen).toContainText('后排远程减伤 50%');
  await expect(mixGreen).toContainText('独立副弹丸');
  await expect(page.getByTestId('mixed-result').locator('[data-t="pk-unmodeled"]')).toHaveCount(0);

  // 6. 130 vs 130 超 2D 上限降级：绿卡自动撤下，黄卡完整恢复并带「2D 可实算 · 降级未计入」徽标
  await openHash('/duel?a=1225.Bulgarians.4.f.&b=1655.Burgundians.4.f.&m=n&na=130&nb=130', { ready: '#duel-res' });
  await expect(page.locator('[data-t="pk-modeled-card"]')).toHaveCount(0);
  const yellowFallback = page.locator('[data-t="pk-unmodeled"]');
  await expect(yellowFallback).toBeVisible();
  await expect(yellowFallback).toContainText('当前降级口径未计入以下特色机制');
  await expect(yellowFallback.locator('[data-t="pk-unmodeled-recoverable-badge"]').first()).toHaveText('2D 可实算 · 降级未计入');

  // 7. 与范围外机制共存：吴国精锐火焰弓箭手(1970，充能多箭齐射入绿卡 + 固有溅射伤害留黄卡) vs 保加利亚骑兵(1225，下马)
  await openHash('/duel?a=1970.Wu.4.f.&b=1225.Bulgarians.4.f.&m=n&na=10&nb=10', { ready: '#duel-res' });
  await expect(page.locator('[data-t="pk-modeled-card"]')).toContainText('阵亡下马二阶段');
  await expect(page.locator('[data-t="pk-modeled-card"]')).toContainText('充能多箭齐射');
  await expect(page.locator('[data-t="pk-unmodeled"]')).toContainText('固有溅射伤害');
  await expect(page.locator('[data-t="pk-unmodeled"]')).not.toContainText('充能多箭齐射');
});

test('多宽度（1280 / 390 / 360）× 浅深双主题零溢出、数字不折行与 Axe WCAG AA 零违规', async ({ page, openHash }) => {
  // 场景 A：加权性价比 2D 精算态（含双口径交换比、快捷条、7 类机制绿卡与回放）
  await openHash('/duel?a=1225.Bulgarians.4.f.&b=1655.Burgundians.4.f.&m=w&bud=2000', {
    ready: '#duel-res',
    viewport: { width: 1280, height: 900 },
    theme: 'light',
  });
  await expect(page.locator('[data-t="pk-modeled-card"]')).toBeVisible();
  await expect(page.locator('[data-t="weighted-budget-bar"]')).toBeVisible();

  for (const theme of ['light', 'dark'] as const) {
    await applyTheme(page, theme);
    for (const width of [1280, 390, 360] as const) {
      await page.setViewportSize({ width, height: 900 });
      await expectNoHorizontalOverflow(page, `m=w ${theme} ${width}px overflow`);
      await expectNoWrappedNums(page, 'main', `m=w ${theme} ${width}px wrapped nums`);
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    await expectAxeZero(page, `m=w ${theme} 1280px`);
    await page.setViewportSize({ width: 360, height: 900 });
    await expectAxeZero(page, `m=w ${theme} 360px`);
  }

  // 场景 B：130 vs 130 超限降级黄卡浅/深双主题 Axe 0 违规（显式守卫确为降级黄卡而非 2D 绿卡）
  await openHash('/duel?a=1225.Bulgarians.4.f.&b=1655.Burgundians.4.f.&m=n&na=130&nb=130', {
    ready: '#duel-res',
    viewport: { width: 1280, height: 900 },
    theme: 'light',
  });
  await expect(page.locator('[data-t="pk-unmodeled"]')).toBeVisible();
  await expect(page.locator('[data-t="pk-modeled-card"]')).toHaveCount(0);
  for (const theme of ['light', 'dark'] as const) {
    await applyTheme(page, theme);
    await expectAxeZero(page, `fallback ${theme} 1280px`);
  }
});
