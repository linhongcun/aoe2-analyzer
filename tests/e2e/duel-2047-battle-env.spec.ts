import { readFileSync } from 'node:fs';
import { encodeMixedDuel, mixedDataVersion, type MixedDuelInput } from '../../src/domain/mixedDuelParams';
import { MIXED_RULE } from '../../src/domain/mixedFight';
import { SIM2D_MAX_PER_SIDE } from '../../src/domain/sim2d/types';
import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, test } from './fixtures';

const DATA_SOURCES = JSON.parse(readFileSync(new URL('../../data/sources/data_sources.json', import.meta.url), 'utf8'));
const CURRENT_DATA = mixedDataVersion(DATA_SOURCES);

function mixUrl(
  a: MixedDuelInput['a'],
  b: MixedDuelInput['b'],
  extra?: { elevation?: 'a' | 'b'; terrainFormation?: 'staggered' | 'chokepoint'; friendlyFire?: false; seed?: number },
): string {
  return `/duel?${encodeMixedDuel({ rule: MIXED_RULE, data: CURRENT_DATA, a, b, ...extra }).toString()}`;
}

test('AC-1 & AC-4: 默认平地零冗余说明、1v1 隐藏阵型地形与静态表平地基线标注、脏参静默清洗', async ({ page, openHash }) => {
  await openHash('/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=1', { ready: '#duel-res', viewport: { width: 1280, height: 900 } });

  // 默认平地：无 el/tf 参数、无状态胶囊、无底部说明行、无结果环境卡，1v1 隐藏阵型与地形
  expect(hashParams(page).has('el')).toBe(false);
  expect(hashParams(page).has('tf')).toBe(false);
  await expect(page.locator('[data-t="duel-env-bar"]')).toBeVisible();
  await expect(page.locator('[data-t="duel-env-el-group"]')).toBeVisible();
  await expect(page.locator('[data-t="duel-env-tf-group"]')).toHaveCount(0);
  await expect(page.locator('[data-t="duel-env-status"]')).toHaveCount(0);
  await expect(page.locator('[data-t="duel-env-summary"]')).toHaveCount(0);
  await expect(page.locator('[data-t="duel-env-result-banner"]')).toContainText('当前为平地 · 标准开阔（默认）');
  await expect(page.locator('[data-t="duel-env-edit"]')).toBeVisible();

  // 1v1 切 A 占高地 -> 写入 el=a、显示结果环境提示卡、静态表出现平地基线标注
  await page.locator('[data-t="duel-env-el-a"]').click();
  expect(hashParams(page).get('el')).toBe('a');
  expect(hashParams(page).has('tf')).toBe(false);
  await expect(page.locator('[data-t="duel-env-status"]')).toHaveText('已生效 · 链接保留');
  await expect(page.locator('[data-t="duel-env-result-banner"]')).toContainText('本场战场环境：A 占高地');
  await expect(page.locator('[data-t="duel-tab-note"]')).toContainText('仍为平地基线');

  // 1v1 URL 带入 tf=c 与脏参 -> 静默剥离 tf，零 role="alert"
  await openHash('/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=1&el=a&tf=c', { ready: '#duel-res' });
  expect(hashParams(page).get('el')).toBe('a');
  expect(hashParams(page).has('tf')).toBe(false);
  await expect(page.locator('#duel [role="alert"]')).toHaveCount(0);

  // 单兵非法/重复/默认值静默清洗
  await openHash('/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=n&na=10&nb=10&el=foo&tf=open', { ready: '#duel-res' });
  expect(hashParams(page).has('el')).toBe(false);
  expect(hashParams(page).has('tf')).toBe(false);
  await expect(page.locator('#duel [role="alert"]')).toHaveCount(0);
  await openHash('/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=n&na=10&nb=10&el=a&el=b&tf=s&tf=c', { ready: '#duel-res' });
  expect(hashParams(page).has('el')).toBe(false);
  expect(hashParams(page).has('tf')).toBe(false);
});

test('AC-2 & AC-1: 鞑靼 +50% 与格鲁吉亚 -40% 高地实算、结果被动提示卡与点击互换翻转 el=a/b', async ({ page, openHash }) => {
  // 鞑靼 20 重装骑射手占高地 vs 不列颠 20 劲弩手
  await openHash('/duel?a=474.Tatars.4.f&b=492.Britons.4.f&m=n&na=20&nb=20&el=a', { ready: '#duel-res', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="duel-env-status"]')).toContainText('鞑靼高地 +50%');
  await expect(page.locator('[data-t="duel-env-summary"]')).toContainText('×1.50');
  await expect(page.locator('[data-t="duel-env-result-banner"]')).toContainText('鞑靼高地被动');
  await expect(page.locator('[data-t="duel-env-res-high-pill"]')).toContainText('×1.50');
  await expect(page.locator('#duel-res .duel-win')).toContainText('A · 重装骑射手 获胜');
  await expect(page.locator('[data-t="replay-legend-elevation"]')).toContainText('A 占高地坡区');

  // 点击互换：el=a -> el=b，鞑靼变 B 方占高地并镜像 B 胜
  await page.getByRole('button', { name: '互换 A、B 双方' }).click();
  expect(hashParams(page).get('el')).toBe('b');
  await expect(page.locator('[data-t="duel-env-status"]')).toContainText('鞑靼高地 +50%');
  await expect(page.locator('#duel-res .duel-win')).toContainText('B · 重装骑射手 获胜');
  await expect(page.locator('[data-t="replay-legend-elevation"]')).toContainText('B 占高地坡区');

  // 格鲁吉亚 20 精锐莫纳斯帕占高地 vs 法兰克 22 游侠：平地负 -> 高地反杀（issue 2045 接入莫纳斯帕编队加攻后仍保持平地 B 胜 -> 高地 A 胜）
  await openHash('/duel?a=1805.Georgians.4.f&b=569.Franks.4.f&m=n&na=20&nb=22', { ready: '#duel-res' });
  await expect(page.locator('#duel-res .duel-win')).toContainText('B · 游侠 获胜');
  await page.locator('[data-t="duel-env-el-a"]').click();
  expect(hashParams(page).get('el')).toBe('a');
  await expect(page.locator('[data-t="duel-env-status"]')).toContainText('格鲁吉亚高地 -40% 承伤');
  await expect(page.locator('[data-t="duel-env-res-low-pill"]')).toContainText('×0.60');
  await expect(page.locator('#duel-res .duel-win')).toContainText('A · 精锐莫纳斯帕 获胜');
});

test('AC-3 & AC-5: 散阵与窄口 2D Canvas、动态图例/aria-label、10 局均值参照、分享图与混编同源', async ({ page, openHash }) => {
  // 1. 散阵：凯尔特 10 重投 vs 不列颠 41 劲弩
  await openHash('/duel?a=588.Celts.4.f&b=492.Britons.4.f&m=w&bud=3000&tf=s', { ready: '#duel-res', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="duel-env-summary"]')).toContainText('散阵 2.0× 错排抗溅射');
  await expect(page.locator('[data-t="replay-legend-staggered"]')).toContainText('散阵 2.0× 错排');
  const stageCanvas = page.locator('[data-t="replay-stage-canvas"]');
  await expect(stageCanvas).toHaveAttribute('aria-label', /散阵 2\.0×/);
  const hasPixels = await stageCanvas.evaluate((el) => {
    const c = el as HTMLCanvasElement;
    return c.width > 0 && c.height > 0 && c.toDataURL('image/png').length > 1000;
  });
  expect(hasPixels).toBe(true);

  // 10 局均值参照面板带当前环境胶囊与底部环境说明
  await page.locator('[data-t="replay-multi-run"]').click();
  await expect(page.locator('[data-t="replay-multi-panel"]')).toBeVisible({ timeout: 25000 });
  await expect(page.locator('[data-t="replay-multi-env"]')).toContainText('环境：散阵');
  await expect(page.locator('.br-multi-note')).toContainText('散阵 2.0×');

  // 切窄口隘口 -> 旧 10 局均值自动收起、更新图例与分享图链接
  await page.locator('[data-t="duel-env-tf-chokepoint"]').click();
  expect(hashParams(page).get('tf')).toBe('c');
  await expect(page.locator('[data-t="replay-multi-panel"]')).toHaveCount(0);
  await expect(page.locator('[data-t="replay-legend-chokepoint"]')).toContainText('窄口 4.0 格壁面');
  await page.getByRole('button', { name: '生成分享图' }).click();
  const sharePreview = page.locator('.share-preview');
  await expect(sharePreview).toBeVisible();
  await expect(sharePreview.locator('a[href*="tf=c"]')).toBeVisible();

  // 2. 混编模式：高地 + 窄口即时重算、脏参清洗、快照与行内高地被动局部披露、单兵<->混编透传
  const mixChoke = mixUrl(
    { civ: 'Tatars', age: '4', techs: ['93', '199', '200', '201', '211', '212', '219', '435', '436', '437'], rows: [{ uid: '474', qty: '15' }] },
    { civ: 'Georgians', age: '4', techs: ['67', '68', '75', '80', '81', '82', '435'], rows: [{ uid: '1805', qty: '15' }] },
    { elevation: 'a', terrainFormation: 'chokepoint' },
  );
  await openHash(mixChoke, { ready: '[data-testid="mixed-result"]', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('.mix-eyebrow')).toContainText('混编结果 · 2D 逐单位仿真（A 占高地 · 窄口隘口）');
  await expect(page.locator('[data-t="duel-env-result-banner"]')).toContainText('鞑靼高地被动');

  // 混编已有结果下直接切换 B 占高地 -> 即时重算不进 stale 灰态，切换为格鲁吉亚高地被动
  await page.locator('[data-t="duel-env-el-b"]').click();
  expect(hashParams(page).get('el')).toBe('b');
  await expect(page.locator('[data-testid="mixed-result"]')).toBeVisible();
  await expect(page.locator('[data-t="duel-env-status"]')).toContainText('格鲁吉亚高地 -40% 承伤');

  // 展开本次输入与版本快照 & 鞑靼/格鲁吉亚行详情
  const snap = page.locator('details.mix-input-snapshot');
  await snap.locator('> summary').click();
  await expect(snap.locator('[data-t="mix-snapshot-env"]')).toContainText('B 占高地');
  await expect(snap.locator('[data-t="mix-snapshot-env"]')).toContainText('窄口 4.0 格');
  const firstRowDetails = page.locator('details.mix-row-stats').first();
  await firstRowDetails.locator('> summary').click();
  await expect(firstRowDetails).toContainText('高地攻击额外 +25% 伤害');

  // 混编脏参 el=foo&tf=open 静默清洗无报错
  await openHash(`${mixChoke}&el=foo&tf=open`, { ready: '[data-testid="mixed-result"]' });
  expect(hashParams(page).has('el')).toBe(false);
  expect(hashParams(page).has('tf')).toBe(false);
  await expect(page.locator('#duel [role="alert"]')).toHaveCount(0);

  // BreakEven 当前对阵同档去重；改开 14 vs 10 仍保留 el/tf/be 且不标旧
  await openHash('/duel?a=359.Japanese.4.f&b=569.Franks.4.f&m=n&na=15&nb=10&el=a&tf=c', { ready: '#duel-res' });
  await expect(page.locator('[data-t="be-entry"]')).toContainText('保留当前战场环境');
  await page.locator('[data-t="be-entry"] button').click();
  await expect(page.locator('#duel-be')).toBeVisible({ timeout: 20000 });
  await expect(page.locator('#duel-be .be-tab > [data-n="15"]')).toContainText('2D A 胜', { timeout: 15_000 });
  await expect(page.locator('#duel-be .be-tab > [data-n="15"] .bx-op')).toHaveText('当前对阵');
  await expect(page.locator('[data-t="be-primary-current"]')).toContainText('当前对阵 15 vs 10');
  await expect(page.locator('[data-t="be-open-primary"]')).toHaveCount(0);
  await page.locator('#duel-be .be-tab > [data-n="14"] .bx-row-open').click();
  expect(hashParams(page).get('el')).toBe('a');
  expect(hashParams(page).get('tf')).toBe('c');
  expect(hashParams(page).get('be')).toBe('1');
  expect(hashParams(page).get('na')).toBe('14');
  await expect(page.locator('#duel-be .be-tab > [data-n="14"] .bx-op')).toHaveText('当前对阵');
  await expect(page.locator('[data-t="be-stale"]')).toHaveCount(0);
});

test('AC-4: 超 SIM2D_MAX_PER_SIDE 解析回落与 1v1 静态回落诚实披露并保留参数', async ({ page, openHash }) => {
  const overN = SIM2D_MAX_PER_SIDE + 5;
  await openHash(`/duel?a=588.Slavs.4.f&b=569.Franks.4.f&m=n&na=${overN}&nb=${overN}&el=a&tf=c`, {
    ready: '#duel-res',
    viewport: { width: 1280, height: 900 },
  });
  expect(hashParams(page).get('el')).toBe('a');
  expect(hashParams(page).get('tf')).toBe('c');
  await expect(page.locator('[data-t="duel-env-status"]')).toHaveText('超 2D 上限 · 解析暂不计');
  await expect(page.locator('[data-t="duel-env-summary"]')).toContainText(`降至 ${SIM2D_MAX_PER_SIDE} 以内`);
  await expect(page.locator('[data-t="replay-fallback"]')).toContainText('不计高地、阵型地形、友伤与 2D 专属机制');
  await expect(page.locator('[data-t="replay-fallback-env"]')).toContainText('A 占高地 · 窄口隘口');

  // 1v1 爆破兵（440）静态回落诚实披露
  await openHash('/duel?a=440.Franks.4.f&b=569.Franks.4.f&m=1&el=a', { ready: '#duel-res' });
  expect(hashParams(page).get('el')).toBe('a');
  await expect(page.locator('[data-t="duel-env-status"]')).toContainText('静态对照 · 暂不计高地');
  await expect(page.locator('[data-t="replay-fallback-env"]')).toContainText('静态对照回落口径下暂不计入');
});

test('AC-6: 360/390/1280px × 浅深双主题零溢出、数字不折行、44×44 热区、键盘方向键与 Axe 0 违规', async ({ page, openHash }) => {
  await openHash('/duel?a=474.Tatars.4.f&b=588.Celts.4.f&m=n&na=20&nb=6&el=a&tf=c', {
    ready: '[data-t="duel-env-result-banner"]',
    viewport: { width: 1280, height: 900 },
    theme: 'light',
  });

  // 键盘方向键切换分段单选控件
  const elABtn = page.locator('[data-t="duel-env-el-a"]');
  await elABtn.focus();
  await page.keyboard.press('ArrowRight');
  expect(hashParams(page).get('el')).toBe('b');
  await page.keyboard.press('ArrowLeft');
  expect(hashParams(page).get('el')).toBe('a');

  // 双主题 Axe WCAG 2.0/2.1 A/AA 扫描
  await expectAxeClean(page, { include: '#duel', tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'], label: '2047 env light 1280' });
  await applyTheme(page, 'dark');
  await expectAxeClean(page, { include: '#duel', tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'], label: '2047 env dark 1280' });

  for (const theme of ['light', 'dark'] as const) {
    await applyTheme(page, theme);
    for (const width of [360, 390, 1280] as const) {
      await page.setViewportSize({ width, height: 844 });
      await expectNoHorizontalOverflow(page, `2047 ${theme} ${width} overflow`);
      await expectNoWrappedNums(page, '#duel', `2047 ${theme} ${width} wrapped nums`);
    }
  }

  // 390px 触控区 >= 44x44 & 紧凑高度守卫
  await page.setViewportSize({ width: 390, height: 844 });
  const smallBtns = await page
    .locator('[data-t="duel-env-bar"] button')
    .evaluateAll((els) =>
      els
        .map((el) => ({ text: el.textContent?.trim() ?? '', rect: el.getBoundingClientRect() }))
        .filter((x) => x.rect.width > 0 && x.rect.height > 0 && (x.rect.height < 43.5 || x.rect.width < 43.5)),
    );
  expect(smallBtns).toEqual([]);
  const barBox = await page.locator('[data-t="duel-env-bar"]').boundingBox();
  expect(barBox?.height ?? 999).toBeLessThanOrEqual(230);
});
