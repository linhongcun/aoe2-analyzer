import { readFileSync } from 'node:fs';
import { encodeMixedDuel, mixedDataVersion, type MixedDuelInput } from '../../src/domain/mixedDuelParams';
import { MIXED_RULE } from '../../src/domain/mixedFight';
import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, test } from './fixtures';

const DATA_SOURCES = JSON.parse(readFileSync(new URL('../../data/sources/data_sources.json', import.meta.url), 'utf8'));
const CURRENT_DATA = mixedDataVersion(DATA_SOURCES);

function mixUrl(a: MixedDuelInput['a'], b: MixedDuelInput['b'], extra?: { friendlyFire?: false; seed?: number }): string {
  return `/duel?${encodeMixedDuel({ rule: MIXED_RULE, data: CURRENT_DATA, a, b, ...extra }).toString()}`;
}

test('AC-1 & AC-4: 混编默认真实友伤反转、按需统计卡、ff=0 即时重算/10局收起/刷新复现与一键恢复', async ({ page, openHash }) => {
  const slavUrl = mixUrl(
    { civ: 'Slavs', age: '4', techs: ['47', '67', '68', '74', '75', '76', '77', '215', '377', '513', '602', '875'], rows: [{ uid: '567', qty: '30' }, { uid: '588', qty: '3' }] },
    { civ: 'Franks', age: '4', techs: ['39', '67', '68', '75', '80', '81', '82'], rows: [{ uid: '569', qty: '30' }] },
  );
  await openHash(slavUrl, { ready: '[data-testid="mixed-result"]', viewport: { width: 1280, height: 900 } });

  // 默认省略 ff，B 胜反转，开关与按需友伤统计卡可见
  expect(hashParams(page).has('ff')).toBe(false);
  await expect(page.locator('#mix-result-title')).toContainText('B 方 · 法兰克获胜');
  await expect(page.locator('[data-t="duel-ff-toggle"]')).toBeVisible();
  await expect(page.locator('[data-t="duel-ff-status"]')).toHaveText('默认开启');
  await expect(page.locator('[data-t="duel-ff-summary"]')).toBeVisible();
  await expect(page.locator('[data-t="duel-ff-src-a-1"]')).toContainText('A2 重型投石车');
  await expect(page.locator('[data-t="mix-ff-note-a"]')).toContainText('友军误杀');
  await expect(page.locator('[data-t="mixed-splash-note"]').first()).toContainText('2D 仿真按弹道实际落点半径 1.5 格结算');

  // 原纯近战/满命中场景为确定态；直接切换关闭友伤，不进 stale 灰态、立即翻回 A 胜并写 ff=0
  await page.locator('[data-t="duel-ff-opt-off"]').click();
  await expect(page.locator('#mix-result-title')).toContainText('A 方 · 斯拉夫获胜');
  expect(hashParams(page).get('ff')).toBe('0');
  await expect(page.locator('[data-t="duel-ff-off-banner"]')).toBeVisible();
  await expect(page.locator('[data-t="duel-ff-summary"]')).toHaveCount(0);
  await expect(page.locator('[data-t="replay-multi-panel"]')).toHaveCount(0);

  // 刷新页面稳定复现 ff=0，随后点「恢复真实友伤」清 ff 恢复 B 胜
  await page.reload();
  await expect(page.locator('[data-testid="mixed-result"]')).toBeVisible();
  expect(hashParams(page).get('ff')).toBe('0');
  await expect(page.locator('#mix-result-title')).toContainText('A 方 · 斯拉夫获胜');
  await page.locator('[data-t="duel-ff-restore"]').click();
  await expect(page.locator('#mix-result-title')).toContainText('B 方 · 法兰克获胜');
  expect(hashParams(page).has('ff')).toBe(false);

  // B 方增加 10 名火枪手后存在真实弹道波动：10 局面板在切 ff=0 时立即自动收起
  const stochasticUrl = mixUrl(
    { civ: 'Slavs', age: '4', techs: ['47', '67', '68', '74', '75', '76', '77', '215', '377', '513', '602', '875'], rows: [{ uid: '567', qty: '30' }, { uid: '588', qty: '3' }] },
    {
      civ: 'Franks',
      age: '4',
      techs: ['39', '67', '68', '75', '80', '81', '82'],
      rows: [
        { uid: '569', qty: '30' },
        { uid: '5', qty: '10' },
      ],
    },
  );
  await openHash(stochasticUrl, { ready: '[data-t="replay-multi-run"]' });
  await page.locator('[data-t="replay-multi-run"]').click();
  await expect(page.locator('[data-t="replay-multi-panel"]')).toBeVisible({ timeout: 20000 });
  await page.locator('[data-t="duel-ff-opt-off"]').click();
  await expect(page.locator('[data-t="replay-multi-panel"]')).toHaveCount(0);
});

test('issue 2147: 混编与单兵群战尾流在途溅射友伤开/关对照与战损一致', async ({ page, openHash }) => {
  const celtMixUrl = mixUrl(
    {
      civ: 'Celts',
      age: '4',
      techs: ['67', '74', '602', '68', '76', '5', '47', '75', '77', '377'],
      rows: [
        { uid: '359', qty: '4' },
        { uid: '588', qty: '1' },
      ],
    },
    { civ: 'Franks', age: '4', techs: ['67', '81', '39', '68', '82', '75', '80'], rows: [{ uid: '569', qty: '1' }] },
  );
  await openHash(celtMixUrl, { ready: '[data-testid="mixed-result"]', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="duel-ff-summary"]')).toBeVisible();
  await expect(page.locator('[data-t="duel-ff-dmg-a"]')).toContainText('210');
  await expect(page.locator('[data-t="duel-ff-kills-a"]')).toContainText('4');
  await expect(page.locator('[data-t="mix-ff-note-a"]')).toContainText('4');
  await expect(page.locator('[data-t="duel-final-lost-a"]')).toContainText('240');

  await page.locator('[data-t="duel-ff-opt-off"]').click();
  await expect(page.locator('[data-t="duel-ff-summary"]')).toHaveCount(0);
  await expect(page.locator('[data-t="duel-ff-off-banner"]')).toBeVisible();
  await expect(page.locator('[data-t="duel-final-lost-a"]')).toHaveText('0');

  await openHash('/duel?a=588.Ethiopians.4.f&b=567.Franks.4.f&m=n&na=6&nb=10', { ready: '#duel-res', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="duel-ff-summary"]')).toBeVisible();
  await expect(page.locator('[data-t="duel-ff-dmg-a"]')).toContainText('70');
  await expect(page.locator('[data-t="duel-ff-kills-a"]')).toContainText('1');
  await expect(page.locator('[data-t="duel-final-lost-a"]')).toContainText('295');

  await page.locator('[data-t="duel-ff-opt-off"]').click();
  await expect(page.locator('[data-t="duel-ff-summary"]')).toHaveCount(0);
  await expect(page.locator('[data-t="duel-final-lost-a"]')).toHaveText('0');
});

test('AC-2 & AC-4: 单兵群战重投/战狼号 bal=0 友伤、对敌累计输出与 A/B 互换/脏参静默清洗', async ({ page, openHash }) => {
  await openHash('/duel?a=588.Slavs.4.f&b=569.Franks.4.f&m=n&na=16&nb=16', { ready: '#duel-res', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#duel-res .duel-win')).toContainText('B · 游侠 获胜');
  await expect(page.locator('[data-t="duel-ff-summary"]')).toBeVisible();
  await expect(page.locator('[data-t="duel-contact-boundary"]')).toContainText('对敌累计输出');
  await expect(page.locator('[data-t="contact-splash-a"]')).toContainText('含友军误伤');

  // 切 ff=0 -> A 胜 -> 互换保留 ff=0 -> 切 1v1 静默清 ff
  await page.locator('[data-t="duel-ff-opt-off"]').click();
  await expect(page.locator('#duel-res .duel-win')).toContainText('A · 重型投石车 获胜');
  expect(hashParams(page).get('ff')).toBe('0');
  await page.getByRole('button', { name: '互换 A、B 双方' }).click();
  expect(hashParams(page).get('ff')).toBe('0');
  await page.locator('#duel [role="radiogroup"][aria-label="模式"] button[data-mode="1"]').click();
  await expect(page.locator('[data-t="duel-ff-toggle"]')).toHaveCount(0);
  expect(hashParams(page).has('ff')).toBe(false);

  // 脏参 ff=abc 与 ff=1 静默清洗且零 role="alert"
  await openHash('/duel?a=588.Slavs.4.f&b=569.Franks.4.f&m=n&na=16&nb=16&ff=abc', { ready: '#duel-res' });
  expect(hashParams(page).has('ff')).toBe(false);
  await expect(page.locator('#duel [role="alert"]')).toHaveCount(0);

  // 不列颠战狼号巨型投石机（331, bal=0）友伤实算 + 保留命中率提升行
  const wwUrl = mixUrl(
    { civ: 'Britons', age: '4', techs: ['461', '377', '74', '76', '77', '67', '68', '75'], rows: [{ uid: '359', qty: '20' }, { uid: '331', qty: '6' }] },
    { civ: 'Franks', age: '4', techs: ['39', '67', '68', '75', '80', '81', '82'], rows: [{ uid: '569', qty: '20' }] },
  );
  await openHash(wwUrl, { ready: '[data-testid="mixed-result"]' });
  await expect(page.locator('[data-t="duel-ff-toggle"]')).toBeVisible();
  await expect(page.locator('[data-t="duel-ff-summary"]')).toBeVisible();
  await expect(page.locator('[data-t="duel-ff-src-a-1"]')).toContainText('A2 巨型投石机');
  await expect(page.locator('[data-t="mixed-acc-boost-note"]')).toContainText('由 92% 提到 100%');
});

test('AC-3 & AC-5: 女真 -50% 实算披露、掷弹兵 1911 隔离、无溅射零噪音、0 友伤静默与超 120 人降级', async ({ page, openHash }) => {
  // 女真 20 长戟 + 6 手推炮 + 10 掷弹兵 vs 20 游侠
  const jurUrl = mixUrl(
    { civ: 'Jurchens', age: '4', techs: ['67', '68', '75', '74', '76', '377'], rows: [{ uid: '359', qty: '20' }, { uid: '36', qty: '6' }, { uid: '1911', qty: '10' }] },
    { civ: 'Franks', age: '4', techs: ['39', '67', '68', '75', '80', '81', '82'], rows: [{ uid: '569', qty: '20' }] },
  );
  await openHash(jurUrl, { ready: '[data-testid="mixed-result"]', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="duel-ff-status"]')).toContainText('默认开启 · 含女真 -50%');
  await expect(page.locator('[data-t="duel-ff-jurchen-a"]')).toContainText('女真减免 -50% 已生效');
  await expect(page.locator('[data-t="duel-ff-jurchen-note-a"]')).toContainText('村民、僧侣等非军事单位仍受 100%');
  await expect(page.locator('[data-t="pk-unmodeled"]')).toContainText('掷弹兵');

  // 展开女真长戟兵明细，核对行内常驻文明加成局部追加文案
  const rowDetails = page.locator('details.mix-row-stats').first();
  await rowDetails.locator('> summary').click();
  await expect(rowDetails).toContainText('受友军误伤伤害 -50%（2D 仿真生效）');

  // 纯女真 20 长戟 + 15 掷弹兵（无已建模溅射单位）：隐藏友伤开关并保留未建模黄卡
  const grenOnlyUrl = mixUrl(
    { civ: 'Jurchens', age: '4', techs: [], rows: [{ uid: '359', qty: '20' }, { uid: '1911', qty: '15' }] },
    { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '20' }] },
  );
  await openHash(grenOnlyUrl, { ready: '[data-testid="mixed-result"]' });
  await expect(page.locator('[data-t="duel-ff-toggle"]')).toHaveCount(0);
  await expect(page.locator('[data-t="pk-unmodeled"]')).toContainText('掷弹兵');

  // 无溅射 17 游侠 vs 27 长戟隐藏开关；纯远程 5 重投 vs 30 劲弩保留开关但隐藏统计卡；超 120 人降级态
  await openHash('/duel?a=569.Franks.4.c&b=359.Bulgarians.4.c&m=n&na=17&nb=27', { ready: '#duel-res' });
  await expect(page.locator('[data-t="duel-ff-toggle"]')).toHaveCount(0);
  await openHash('/duel?a=588.Celts.4.f&b=492.Britons.4.f&m=n&na=5&nb=30', { ready: '#duel-res' });
  await expect(page.locator('[data-t="duel-ff-toggle"]')).toBeVisible();
  await expect(page.locator('[data-t="duel-ff-summary"]')).toHaveCount(0);
  await openHash('/duel?a=588.Slavs.4.f&b=569.Franks.4.f&m=n&na=130&nb=130', { ready: '#duel-res' });
  await expect(page.locator('[data-t="duel-ff-status"]')).toHaveText('超 2D 上限 · 解析暂不计');
  await expect(page.locator('[data-t="replay-fallback"]')).toContainText('不计高地、阵型地形、友伤与 2D 专属机制');
});

test('AC-5: 1280/390/360px × 浅深双主题零溢出、数字不折行、44×44 热区与 Axe WCAG AA 0 违规', async ({ page, openHash }) => {
  const slavUrl = mixUrl(
    { civ: 'Slavs', age: '4', techs: ['47', '67', '68', '74', '75', '76', '77', '215', '377', '513', '602', '875'], rows: [{ uid: '567', qty: '30' }, { uid: '588', qty: '3' }] },
    { civ: 'Franks', age: '4', techs: ['39', '67', '68', '75', '80', '81', '82'], rows: [{ uid: '569', qty: '30' }] },
  );
  await openHash(slavUrl, { ready: '[data-t="duel-ff-summary"]', viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expectAxeClean(page, { include: '#duel', tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'], label: '2022 ff-on light 1280' });

  await applyTheme(page, 'dark');
  await expectAxeClean(page, { include: '#duel', tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'], label: '2022 ff-on dark 1280' });

  // 切关闭态测琥珀横幅与恢复按钮
  await page.locator('[data-t="duel-ff-opt-off"]').click();
  await expect(page.locator('[data-t="duel-ff-off-banner"]')).toBeVisible();
  await expectAxeClean(page, { include: '#duel', tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'], label: '2022 ff-off dark 1280' });
  await applyTheme(page, 'light');
  await expectAxeClean(page, { include: '#duel', tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'], label: '2022 ff-off light 1280' });

  for (const width of [360, 390, 1280] as const) {
    await page.setViewportSize({ width, height: 844 });
    await expectNoHorizontalOverflow(page, `2022 width ${width} overflow`);
    await expectNoWrappedNums(page, '#duel', `2022 width ${width} wrapped nums`);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  const smallBtns = await page.locator('[data-t="duel-ff-toggle"] button, [data-t="duel-ff-off-banner"] button').evaluateAll((els) =>
    els
      .map((el) => ({ text: el.textContent?.trim() ?? '', rect: el.getBoundingClientRect() }))
      .filter((x) => x.rect.width > 0 && x.rect.height > 0 && (x.rect.height < 43.5 || x.rect.width < 43.5)),
  );
  expect(smallBtns).toEqual([]);

  // 390px 竖排紧凑高度守卫（防 flex-basis 在 flex-direction: column 下撑出 ~200px 空白）
  const toggleBox = await page.locator('[data-t="duel-ff-toggle"]').boundingBox();
  const bannerBox = await page.locator('[data-t="duel-ff-off-banner"]').boundingBox();
  expect(toggleBox?.height ?? 999).toBeLessThanOrEqual(220);
  expect(bannerBox?.height ?? 999).toBeLessThanOrEqual(220);
});
