import { expect, test, type Locator, type Page } from '@playwright/test';
import dataSources from '../../data/sources/data_sources.json' with { type: 'json' };
import { encodeMixedDuel, mixedDataVersion, type MixedSideInput } from '../../src/domain/mixedDuelParams';
import { MIXED_RULE } from '../../src/domain/mixedFight';

const DATA_VERSION = mixedDataVersion(dataSources);

function mixUrl(a: MixedSideInput, b: MixedSideInput): string {
  return './#/duel?' + encodeMixedDuel({ rule: MIXED_RULE, data: DATA_VERSION, a, b });
}

async function assertNoNwWrap(scope: Locator, label: string) {
  const wrapped = await scope.locator('.nw').evaluateAll((els) =>
    els
      .filter((el) => {
        const style = getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden') return false;
        const rects = [...el.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
        return new Set(rects.map((r) => Math.round(r.top))).size > 1;
      })
      .map((el) => el.textContent?.trim()),
  );
  expect(wrapped, `.nw wrapped on ${label}`).toEqual([]);
}

async function assertMinTapHeight(locator: Locator, label: string) {
  const count = await locator.count();
  expect(count, `${label} should exist`).toBeGreaterThan(0);
  for (let i = 0; i < count; i++) {
    const el = locator.nth(i);
    if (!(await el.isVisible())) continue;
    const box = await el.boundingBox();
    expect(box, `${label}[${i}] box`).not.toBeNull();
    expect(box!.height, `${label}[${i}] height >= 44`).toBeGreaterThanOrEqual(44);
  }
}

function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  return errors;
}

test('Issue 1456 单位详情子形态解锁模拟器、满科技数值、切档保留 tab 与关联模块', async ({ page }) => {
  const errors = trackErrors(page);

  // 1) 1740 孟加拉精锐战车（近战）：模拟器解锁、满科技数值、无 bt 行、UnitBlast、12 项 RelatedTechs、切档保留 ?tab=sim
  await page.goto('./#/unit/1740?tab=sim');
  await expect(page.locator('#unit h1')).toContainText('精锐战车（近战）');
  await expect(page.locator('#unit [data-t="unit-aside"]')).toContainText('训练造价');
  await expect(page.locator('#unit [data-t="unit-aside"]')).toContainText('归属原单位，不单独进入持续生产');
  await expect(page.locator('[data-trait="blast"]')).toBeVisible();
  await expect(page.locator('#unit-related a[href="#/tech/833"]')).toHaveText('派');
  await expect(page.locator('#unit-related')).toContainText('以上仅列作用于当前形态的已编码数值科技');

  const banner = page.locator('[data-t="sim-form-banner"]');
  await expect(banner).toContainText('当前模拟：精锐战车（近战）');
  await expect(banner).toContainText('主动切换 · 近战模式');
  await expect(page.locator('[data-t="sim-form-cost-note"]')).toContainText('无独立训练造价');
  await expect(page.locator('#sim .simtab tr', { hasText: '训练时间' })).toHaveCount(0);

  await page.locator('#sim .bar').getByRole('button', { name: '满科技', exact: true }).click();
  await expect(page.locator('#sim .simtab')).toContainText('135');
  await expect(page.locator('#sim .simtab')).toContainText('16');
  await expect(page.locator('#sim .simtab')).toContainText('1.67');

  // 重载 URL 完整还原满科技模拟态
  const shareUrl = page.url();
  await page.reload();
  await expect(page.locator('#sim .simtab')).toContainText('135');
  expect(page.url()).toBe(shareUrl);

  // 模拟态切普通/精锐档位保留 ?tab=sim
  await page.getByRole('radio', { name: '普通', exact: true }).click();
  await expect(page).toHaveURL(/#\/unit\/1738\?(?:.*&)?tab=sim/);
  await expect(page.locator('#sim')).toBeVisible();

  // .sim-form-banner 切回主形态模拟
  await page.locator('[data-t="sim-form-back"]').click();
  await expect(page).toHaveURL(/#\/unit\/1759\?tab=sim/);

  // 2) 1980 蜀战车（掩护）：AccuracyBoundaryNote + 模拟器满科技
  await page.goto('./#/unit/1980?tab=sim');
  await expect(page.locator('[data-accuracy="panel"]')).toBeVisible();
  await expect(page.locator('[data-t="sim-form-banner"]')).toContainText('主动切换 · 掩护模式');
  await page.locator('#sim .bar').getByRole('button', { name: '满科技', exact: true }).click();
  await expect(page.locator('#sim .simtab')).toContainText('65');
  await expect(page.locator('#sim .simtab')).toContainText('6.5');

  // 3) 1253 保加利亚精锐骑兵（下马）：UnitAgeChanges 追踪术 3 -> 5 + 模拟器满科技 50 HP / 17 攻 / 2.4s
  await page.goto('./#/unit/1253?tab=sim');
  const ageBox = page.locator('.ud-age-changes');
  await expect(ageBox).toContainText('视野');
  await expect(ageBox.locator('[data-age-before]')).toHaveText('3');
  await expect(ageBox.locator('[data-age-after]')).toHaveText('5');
  await expect(page.locator('[data-t="sim-form-banner"]')).toContainText('阵亡单向触发 · 下马步兵');
  await page.locator('#sim .bar').getByRole('button', { name: '满科技', exact: true }).click();
  await expect(page.locator('#sim .simtab')).toContainText('50');
  await expect(page.locator('#sim .simtab')).toContainText('17');
  await expect(page.locator('#sim .simtab')).toContainText('2.4');

  expect(errors, errors.join('\n')).toEqual([]);
});

test('Issue 1456 #/simulator 工作台支持 3 类多形态原地切换与子形态造价归属，普通单位无形态切换', async ({ page }) => {
  const errors = trackErrors(page);
  const cases: readonly [number, string, string, string][] = [
    [1225, 'Bulgarians', '下马步兵', '骑乘原单位'],
    [1759, 'Bengalis', '近战模式', '原单位'],
    [1962, 'Shu', '掩护模式', '原单位'],
  ];
  for (const [id, civ, subLabel, originLabel] of cases) {
    await page.goto(`./#/simulator?u=${id}&civ=${civ}&age=4&techs=`);
    await expect(page.locator('#simwork .simtab')).toBeVisible();
    const formGroup = page.getByRole('radiogroup', { name: '单位形态', exact: true });
    await expect(formGroup).toBeVisible();
    await formGroup.getByRole('radio', { name: subLabel, exact: true }).click();
    await expect(formGroup.getByRole('radio', { name: subLabel, exact: true })).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('[data-t="sim-form-cost-note"]')).toContainText(`无独立训练造价 · 造价归属${originLabel}`);
  }
  await page.goto('./#/simulator?u=93&civ=Franks&age=4&techs=');
  await expect(page.locator('#simwork .simtab')).toBeVisible();
  await expect(page.getByRole('radiogroup', { name: '单位形态', exact: true })).toHaveCount(0);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('Issue 1456 #/duel 1v1 / m=r / m=t、切档、不可用文明、键盘切换、对照折叠与后退还原', async ({ page }) => {
  const errors = trackErrors(page);

  // 1) 1v1：1980（含弩箭匣 1069）vs 1253
  await page.goto('./#/duel?a=1980.Shu.4.39-81-82-80-47-377-1069.&b=1253.Bulgarians.4.f.&m=1');
  await expect(page.locator('#duel-a h2')).toContainText('战车（掩护）');
  await expect(page.locator('[data-t="duel-cost-origin-a"]')).toHaveText('原单位造价');
  await expect(page.locator('[data-t="pk-assume-hit-stat-a"]')).toContainText('按每击命中估算');
  await expect(page.locator('#duel-b h2')).toContainText('精锐保加利亚骑兵（下马）');
  await expect(page.locator('[data-t="pk-unmodeled"]')).toContainText('多弹丸 / 副弹丸');
  await expect(page.locator('[data-t="pk-unmodeled"]')).toContainText('额外弹矢 · 弩箭匣');
  await expect(page.locator('[data-t="pk-unmodeled"]')).toContainText('可切换形态');
  await expect(page.locator('[data-t="pk-unmodeled"]')).not.toContainText('直线穿透');
  await expect(page.locator('[data-t="pk-unmodeled"]')).toContainText('单形态下马阶段');

  // 键盘方向键切换 B 方形态 radiogroup，且焦点停留在目标单选按钮上不跳焦
  const bGroup = page.getByRole('radiogroup', { name: 'B 方形态' });
  const bSubRadio = bGroup.getByRole('radio', { name: '下马步兵' });
  await bSubRadio.focus();
  await page.keyboard.press('ArrowLeft');
  const bMainRadio = bGroup.getByRole('radio', { name: '骑乘形态' });
  await expect(bMainRadio).toHaveAttribute('aria-checked', 'true');
  await expect(bMainRadio).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(bSubRadio).toHaveAttribute('aria-checked', 'true');
  await expect(bSubRadio).toBeFocused();

  // 普通 <-> 精锐切档保持子形态（1253 -> 1252）
  const bTier = page.locator('#duel-b').getByRole('radiogroup', { name: '普通/精锐' });
  await bTier.getByRole('radio', { name: '普通' }).click();
  await expect(page).toHaveURL(/b=1252\.Bulgarians/);
  await expect(page.locator('#duel-b h2')).toContainText('保加利亚骑兵（下马）');

  // 展开各时代强弱变化
  const ageDetails = page.locator('[data-t="age-comparison"]');
  await ageDetails.locator('summary').click();
  await expect(ageDetails).toContainText('战车（掩护）');
  await expect(ageDetails).toContainText('保加利亚骑兵（下马）');

  // 升级前后对比（1740 vs 359 1v1 保存与原单位训练费用标签）
  await page.goto('./#/duel?a=1740.Bengalis.4.f.&b=359.Japanese.4.f.&m=1');
  const upgDetails = page.locator('[data-t="upgrade-comparison"]');
  await upgDetails.locator('summary').click();
  await upgDetails.getByRole('button', { name: '保存为升级前' }).click();
  await expect(upgDetails).toContainText('原单位训练费用（基础价）：');

  // 2) 等资源 m=r：1740 vs 359（普通对照无形态块）+ 卡脚映射 owner.id=1761
  await page.goto('./#/duel?a=1740.Bengalis.4.f.&b=359.Japanese.4.f.&m=r&bud=3000');
  await expect(page.locator('#duel-a [data-t="duel-form-block"]')).toBeVisible();
  await expect(page.locator('#duel-b [data-t="duel-form-block"]')).toHaveCount(0);
  await expect(page.locator('[data-t="pk-cost-a"] .pk-budget .note')).toContainText('按原单位「精锐战车」训练价计算');
  const aTransfer = page.locator('#duel-a .duel-transfer-link');
  await expect(aTransfer).toContainText('算 A 方原单位训练总价');
  await expect(aTransfer).toHaveAttribute('href', /1761/);

  // 3) 等采集时间 m=t：RealCost 展示 [data-t="rc-form-origin"]
  await page.goto('./#/duel?a=1740.Bengalis.4.f.&b=359.Japanese.4.f.&m=t');
  await expect(page.locator('#duel-a [data-t="rc-form-origin"]')).toContainText('按原单位「精锐战车」训练价计算');

  // 浏览器后退还原上一 URL 形态
  await page.goBack();
  await expect(page).toHaveURL(/a=1740\.Bengalis.*m=r/);

  // 4) 不可用文明 DuelUnavailSide：1740 + Franks
  await page.goto('./#/duel?a=1740.Franks.4.f.&b=359.Japanese.4.f.&m=1');
  await expect(page.locator('[data-t="pk-unavail-a"]')).toContainText('造不了');

  expect(errors, errors.join('\n')).toEqual([]);
});

test('Issue 1456 #/duel?m=mix 同源双形态共存、13 项科技并集、带入阻断、退出不锁死与切形态不适用科技', async ({ page }) => {
  const errors = trackErrors(page);
  const dualUrl = mixUrl(
    {
      civ: 'Bengalis',
      age: '4',
      techs: [],
      rows: [
        { uid: '1740', qty: '10' },
        { uid: '1761', qty: '10' },
      ],
    },
    { civ: 'Japanese', age: '4', techs: [], rows: [{ uid: '359', qty: '30' }] },
  );
  await page.goto(dualUrl);
  await expect(page.locator('[data-testid="mixed-duel"]')).toBeVisible();

  const sideA = page.locator('.mix-side.side-a');
  // 共用科技区点击满科技后自动取 1740 + 1761 并集 13 项数值科技
  await sideA.locator('.mix-presets').getByRole('button', { name: '满科技', exact: true }).click();
  await expect(sideA.locator('.mix-techs summary')).toContainText('数值科技 13 项');

  // 训练带入卡进入禁用说明态，文案逐字匹配
  await expect(sideA).toContainText('暂不能带入 A 方');
  await expect(sideA).toContainText('本方同时包含「精锐战车」的多种形态（近战模式与远程模式），暂不自动合并带入训练总价；请按实际训练总数在持续生产页核对。');

  // 首行 1740 切回单兵种 1v1 不锁死
  await page.getByRole('radio', { name: '1v1', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: '确认，仅保留各第一行' }).click();
  await expect(page).toHaveURL(/#\/duel\?m=1&a=1740\.Bengalis/);

  // 切形态保留不适用科技并呈现「移除此科技」：从 1761 勾选化学(47) 切到 1740
  const chemUrl = mixUrl(
    { civ: 'Bengalis', age: '4', techs: ['47'], rows: [{ uid: '1761', qty: '10' }] },
    { civ: 'Japanese', age: '4', techs: [], rows: [{ uid: '359', qty: '10' }] },
  );
  await page.goto(chemUrl);
  const row0Form = page.getByRole('radiogroup', { name: 'A 方第 1 行形态' });
  await row0Form.getByRole('radio', { name: '近战模式' }).click();
  await sideA.locator('.mix-techs summary').click();
  await expect(sideA).toContainText('无效或不再适用的科技：47');
  await sideA.getByRole('button', { name: '移除此科技' }).click();
  await expect(sideA).not.toContainText('无效或不再适用的科技：47');

  expect(errors, errors.join('\n')).toEqual([]);
});

for (const [width, height] of [
  [1280, 800],
  [390, 844],
  [360, 760],
] as const) {
  for (const theme of ['light', 'dark'] as const) {
    test(`Issue 1456 三宽双主题不溢出、.nw 不折行与触控高度 >= 44px（${width}×${height} ${theme}）`, async ({ page }) => {
      const errors = trackErrors(page);
      await page.setViewportSize({ width, height });
      await page.addInitScript((t) => localStorage.setItem('aoe2-theme', t), theme);

      // 1) #/unit/1740?tab=sim
      await page.goto('./#/unit/1740?tab=sim');
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expect(page.locator('[data-t="sim-form-banner"]')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `unit1740 ${width}-${theme}`).toBe(true);
      await assertNoNwWrap(page.locator('#unit-sim'), `unit1740 ${width}-${theme}`);
      await assertMinTapHeight(page.locator('[data-t="sim-form-back"]'), `sim-form-back ${width}-${theme}`);

      // 2) #/duel 等资源 1740 vs 359
      await page.goto('./#/duel?a=1740.Bengalis.4.f.&b=359.Japanese.4.f.&m=r&bud=3000');
      await expect(page.locator('#duel-a [data-t="duel-form-block"]')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `duel-r ${width}-${theme}`).toBe(true);
      await assertNoNwWrap(page.locator('#duel-a'), `duel-r ${width}-${theme}`);
      await assertMinTapHeight(page.locator('#duel-a [data-t="duel-form-block"] [role="radio"]'), `duel-radio ${width}-${theme}`);

      // 3) #/duel?m=mix 同源双形态
      const dualMix = mixUrl(
        {
          civ: 'Bengalis',
          age: '4',
          techs: [],
          rows: [
            { uid: '1740', qty: '10' },
            { uid: '1761', qty: '10' },
          ],
        },
        { civ: 'Japanese', age: '4', techs: [], rows: [{ uid: '359', qty: '30' }] },
      );
      await page.goto(dualMix);
      await expect(page.locator('.mix-side.side-a .mix-form-row').first()).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `duel-mix ${width}-${theme}`).toBe(true);
      await assertNoNwWrap(page.locator('.mix-side.side-a .mix-form-row').first(), `duel-mix ${width}-${theme}`);
      await assertMinTapHeight(page.locator('.mix-side.side-a .mix-form-row [role="radio"]').first(), `mix-radio ${width}-${theme}`);

      expect(errors, errors.join('\n')).toEqual([]);
    });
  }
}
