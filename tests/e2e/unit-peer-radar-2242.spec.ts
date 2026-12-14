/** 单位详情同类雷达、双形态武器切换、深链还原、分享图在途作废与双宽双主题端到端验收测试。 */
import AxeBuilder from '@axe-core/playwright';
import { applyTheme, expect, expectNoHorizontalOverflow, expectNoWrappedNums, pickCiv, test, type Page } from './fixtures';

const axeTags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const modeBtn = (page: Page, name: '基础属性' | '文明加成' | '帝王满科技') =>
  page.locator('#unit-core [role="radiogroup"][aria-label="属性视图模式"]').getByRole('radio', { name, exact: true });

async function expectUnitCleanAxe(page: Page, label: string): Promise<void> {
  const result = await new AxeBuilder({ page }).include('#unit').withTags(axeTags).analyze();
  const unexpected = result.violations
    .filter((v) => v.id !== 'label-content-name-mismatch')
    .map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(' ')).slice(0, 6) }));
  expect(unexpected, `${label} Axe 零违规`).toEqual([]);
}

test('骑士端到端路径：切文明三档、城堡锻造 +0.56、样本弹层、选 PK 对手不改样本、升重装骑士与工具链接', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  await openHash('/unit/38', { ready: '[data-t="unit-radar-svg"]', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('.page-share')).toHaveCount(0);
  await expect(page.locator('section.share-image')).toHaveCount(1);
  await expect(page.locator('#unit [data-hero-stat="civs"] .num')).toHaveText('41/56');
  await expect(page.locator('#unit [data-hero-stat="tiers"] .num')).toHaveText('3 阶');

  await pickCiv(page, '#unitciv', 'Franks');
  await expect(page.locator('#unit-core [data-stat="hp"] .ud-stat-val .num')).toHaveText('100');
  await expect(page.locator('[data-t="unit-core-dps"] .ud-dps-val .num')).toHaveText('5.56');

  await modeBtn(page, '文明加成').click();
  await expect(page.locator('#unit-core [data-stat="hp"] .ud-stat-val .num')).toHaveText('120');
  await expect(page.locator('[data-t="unit-core-dps"] .ud-dps-val .num')).toHaveText('5.56');

  await modeBtn(page, '帝王满科技').click();
  await expect(page.locator('#unit-core [data-stat="hp"] .ud-stat-val .num')).toHaveText('120');
  await expect(page.locator('[data-t="unit-core-dps"] .ud-dps-val .num')).toHaveText('7.78');
  await expect(page.locator('[data-t="unit-aside-production"]')).toHaveAttribute(
    'href',
    /#\/production\?civ=Franks&age=4&walk=3&farm=1&techs=&rows=38%3A101%3A1/,
  );
  await expect(page.locator('[data-t="unit-aside-train-total"]')).toHaveAttribute(
    'href',
    /#\/production\?mode=train-total&civ=Franks&age=4&units=38%3A/,
  );
  await expect(page.locator('[data-t="unit-aside-garrison"]')).toHaveAttribute(
    'href',
    /#\/building\/82\?tab=garrison&gv=2&civ=Franks&age=3/,
  );

  // 城堡仅锻造：裸 DPS 6.11，较基础 +0.56
  await openHash('/unit/38/Franks/3/67', { ready: '[data-t="unit-radar-svg"]' });
  await expect(page.locator('[data-t="unit-core-dps"] .ud-dps-val .num')).toHaveText('6.11');
  await expect(page.locator('[data-t="unit-core-dps"] .ud-peer-self-line')).toContainText('+0.56');

  // 点格打开样本弹层并关闭回焦
  const dpsBtn = page.locator('#unit-core button[data-stat="dps"]');
  await dpsBtn.click();
  const modal = page.locator('[data-t="unit-peer-sample-modal"]');
  await expect(modal).toBeVisible();
  await expect(modal).toContainText('裸 DPS · 数值与样本');
  await expect(modal).toContainText('+0.56');
  await page.keyboard.press('Escape');
  await expect(modal).toHaveCount(0);
  await expect(dpsBtn).toBeFocused();

  // 切换 PK 对手不改变雷达顶点与样本分母
  const beforeRadar = await page.locator('[data-t="radar-current-path"]').first().getAttribute('d');
  const beforeMean = await page.locator('[data-t="radar-mean-path"]').first().getAttribute('d');
  const lithRadio = page.locator('#unit-peers .upeers-opponent', { hasText: '烈堤司' });
  await lithRadio.click();
  await expect(lithRadio).toHaveAttribute('aria-checked', 'true');
  expect(await page.locator('[data-t="radar-current-path"]').first().getAttribute('d')).toBe(beforeRadar);
  expect(await page.locator('[data-t="radar-mean-path"]').first().getAttribute('d')).toBe(beforeMean);

  // 升重装骑士保留法兰克与配置（重装骑士自然时代为帝王时代）
  await page.locator('#unit-obtain a.ud-node', { hasText: '重装骑士' }).click();
  await expect(page).toHaveURL(/#\/unit\/283\/Franks\/4\/67/);
  await expect(page.locator('#unit h1')).toContainText('重装骑士');
});

test('孟加拉战车四形态切换与蜀战车/保加利亚骑兵回归', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  await openHash('/unit/1759', { ready: '[data-t="unit-radar-svg"]', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="unit-core-dps"] .ud-dps-val .num')).toHaveText('2.50');

  await modeBtn(page, '帝王满科技').click();
  await expect(page.locator('[data-t="unit-core-dps"] .ud-dps-val .num')).toHaveText('5.40');
  await expect(page.locator('[data-t="peers-duel-cta"]')).toContainText('骑射手');

  await page.locator('[data-weapon="melee"]').click();
  await expect(page).toHaveURL(/#\/unit\/1738\/Bengalis\/4\//);
  await expect(page.locator('[data-t="unit-core-dps"] .ud-dps-val .num')).toHaveText('8.40');
  await expect(page.locator('[data-t="peers-duel-cta"]')).toContainText('骑士');

  await page.locator('#unit-core .eseg').getByRole('radio', { name: '精锐', exact: true }).click();
  await expect(page).toHaveURL(/#\/unit\/1740\/Bengalis\/4\//);
  await expect(page.locator('[data-t="unit-core-dps"] .ud-dps-val .num')).toHaveText('9.60');
  await expect(page.locator('[data-t="peers-duel-cta"]')).toContainText('游侠');

  await page.locator('[data-weapon="ranged"]').click();
  await expect(page).toHaveURL(/#\/unit\/1761\/Bengalis\/4\//);
  await expect(page.locator('[data-t="unit-core-dps"] .ud-dps-val .num')).toHaveText('6.00');
  await expect(page.locator('[data-t="peers-duel-cta"]')).toContainText('重装骑射手');

  // 刷新重开近战满科技深链仍为 8.40
  await openHash('/unit/1738/Bengalis/4/39,67,68,75,199,200,201,211,212,219,435,833', { ready: '[data-t="unit-radar-svg"]' });
  await expect(page.locator('[data-t="unit-core-dps"] .ud-dps-val .num')).toHaveText('8.40');

  // 蜀战车掩护切换 & 保加利亚骑兵别名单向下马
  await openHash('/unit/1962', { ready: '[data-t="unit-form-archetype-switch"]' });
  await page.locator('[data-t="unit-form-archetype-switch"] a', { hasText: '掩护' }).click();
  await expect(page).toHaveURL(/#\/unit\/1980/);
  await openHash('/unit/1254', { ready: '[data-t="unit-form-archetype-switch"]' });
  await expect(page.locator('[data-t="unit-form-archetype-switch"]')).toContainText('不能重新上马');
});

test('精锐掷斧兵真零穿甲落图心、马里峰值 8 复算与不可训练文明拦截', async ({ page, openHash }) => {
  await openHash('/unit/531?civ=Franks', { ready: '[data-t="unit-radar-svg"]', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#unit-core [data-stat="pa"] .ud-stat-val .num')).toHaveText('0');
  const paCircle = page.locator('[data-t="unit-radar-svg"] circle[data-radar-vertex="pa"]');
  await expect(paCircle).toHaveAttribute('cx', '120');
  await expect(paCircle).toHaveAttribute('cy', '112');
  await expect(paCircle).toHaveAttribute('data-radar-zero', 'true');

  // 满科技深链穿甲 4，展开冠军剑士核对马里峰值 8 与 -7.83% 无提示
  await openHash('/unit/531/Franks/4/67,68,74,75,76,77,215,602', { ready: '[data-t="unit-radar-svg"]' });
  await expect(page.locator('#unit-core [data-stat="pa"] .ud-stat-val .num')).toHaveText('4');
  await expect(page.locator('#unit-core [data-stat="pa"] .ud-peer-pct')).toHaveText('\u22127.83%');
  await page.locator('#unit-core button[data-stat="pa"]').click();
  const modal = page.locator('[data-t="unit-peer-sample-modal"]');
  await expect(modal).toContainText('4.3397');
  await expect(modal).toContainText('马里');
  await modal.locator('[data-sample-unit="567"] summary').click();
  await expect(modal.locator('[data-sample-unit="567"]')).toContainText('马里');
  await page.keyboard.press('Escape');

  // 不可训练文明拦截
  await openHash('/unit/531?civ=Aztecs', { ready: '[data-t="unit-core-cannot-train"]' });
  await expect(page.locator('[data-t="unit-core-cannot-train"]')).toContainText('阿兹特克无法训练精锐掷斧兵');
  await expect(page.locator('[data-t="unit-core-civ-fix"]')).toContainText('切回法兰克');
  await expect(page.locator('[data-t="unit-core-civ-clear"]')).toBeVisible();
});

test('特殊边界、空满科技集往返模拟器、未知文明清洗与 ShareImage 在途失效', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  // 1258 攻城锤负甲 5->0 环绕开折线
  await openHash('/unit/1258', { ready: '[data-t="unit-radar-svg"]', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="radar-current-path"]')).toHaveCount(1);
  await expect(page.locator('[data-t="radar-current-path"]')).toHaveAttribute('data-closed', 'false');

  // 440 爆破兵孤立单顶点 hp 存在圆点
  await openHash('/unit/440', { ready: '[data-t="unit-radar-svg"]' });
  await expect(page.locator('[data-t="unit-radar-svg"] circle[data-radar-vertex="hp"]')).toHaveCount(1);

  // 528 重型爆破船双线不对称
  await openHash('/unit/528', { ready: '[data-t="unit-radar-svg"]' });
  await expect(page.locator('[data-t="radar-mean-path"]')).toHaveAttribute('data-closed', 'true');
  await expect(page.locator('[data-t="radar-current-path"]')).toHaveAttribute('data-closed', 'false');

  // 83 村民无同类表
  await openHash('/unit/83', { ready: '[data-t="unit-radar-no-table"]' });
  await expect(page.locator('[data-t="unit-radar-svg"]')).toHaveCount(0);

  // 548 空满科技集进出模拟器无损还原
  await openHash('/unit/548/Armenians/4/?preset=full', { ready: '[data-t="unit-radar-svg"]' });
  await expect(modeBtn(page, '帝王满科技')).toHaveAttribute('aria-checked', 'true');
  await page.locator('[data-t="unit-aside-sim"]').click();
  await expect(page).toHaveURL(/#\/unit\/548\/Armenians\/4\/\?tab=sim$/);
  await page.getByRole('button', { name: '返回概览', exact: true }).click();
  await expect(page).toHaveURL(/#\/unit\/548\/Armenians\/4\/\?preset=full$/);
  await expect(modeBtn(page, '帝王满科技')).toHaveAttribute('aria-checked', 'true');

  // 未知文明字符串 fail-closed 清理
  await openHash('/unit/38/UnknownCiv/4/67', { ready: '[data-t="unit-radar-svg"]' });
  await expect(page).toHaveURL(/#\/unit\/38$/);
  await openHash('/unit/531?civ=NotACiv&from=units', { ready: '[data-t="unit-radar-svg"]' });
  await expect(page).toHaveURL(/#\/unit\/531\?from=units$/);

  // ShareImage：配置变更清旧图且切回 A 不复活 + 在途绘图延迟取消
  await openHash('/unit/38?civ=Franks', { ready: '[data-t="unit-share-card"]' });
  const share = page.locator('[data-t="unit-share-card"]');
  await share.getByRole('button', { name: '生成分享图', exact: true }).click();
  await expect(share.locator('.share-preview img')).toBeVisible();
  await modeBtn(page, '帝王满科技').click();
  await expect(share.locator('.share-preview')).toHaveCount(0);
  await modeBtn(page, '基础属性').click();
  await expect(share.locator('.share-preview')).toHaveCount(0);

  // 注入延迟 image.decode 验证在途作废与按钮解锁
  await page.evaluate(() => {
    const win = window as unknown as { __resolveDecode?: () => void };
    Image.prototype.decode = function decodeDelayed() {
      return new Promise<void>((resolve) => {
        win.__resolveDecode = resolve;
      });
    };
  });
  const genBtn = share.getByRole('button', { name: /生成分享图|生成中…/ });
  await genBtn.click();
  await expect(genBtn).toBeDisabled();
  await modeBtn(page, '帝王满科技').click();
  await expect(genBtn).toBeEnabled();
  await page.evaluate(() => {
    const win = window as unknown as { __resolveDecode?: () => void };
    win.__resolveDecode?.();
  });
  await page.waitForTimeout(100);
  await expect(share.locator('.share-preview')).toHaveCount(0);
});

test('双宽双主题布局（360/390/930/1280）、移动端章节菜单与 Axe 零违规', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  // 930px 单列画像先行（覆盖共享壳 901px 双栏）
  await openHash('/unit/38?civ=Franks', { ready: '[data-t="unit-radar-svg"]', viewport: { width: 930, height: 900 } });
  const layout930 = await page.evaluate(() => {
    const main = document.querySelector('#unit .ds-main')!.getBoundingClientRect();
    const aside = document.querySelector('#unit .ds-aside')!.getBoundingClientRect();
    return { mainBottom: main.bottom, asideTop: aside.top };
  });
  expect(layout930.asideTop).toBeGreaterThanOrEqual(layout930.mainBottom - 1);

  for (const width of [360, 390, 1280] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash('/unit/1759', { ready: '[data-t="unit-radar-svg"]', viewport: { width, height: 844 }, theme });
      await applyTheme(page, theme);
      await expectNoHorizontalOverflow(page, `${width}px ${theme}`);
      await expectNoWrappedNums(page, '#unit', `${width}px ${theme}`);
      await expectUnitCleanAxe(page, `${width}px ${theme}`);
    }
  }

  // 390px 移动端章节菜单与文明选择器互斥
  await openHash('/unit/38', { ready: '[data-t="unit-chapter-mobile-toggle"]', viewport: { width: 390, height: 844 }, theme: 'light' });
  const toggle = page.locator('[data-t="unit-chapter-mobile-toggle"]');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await page.locator('#unitciv').click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
});
