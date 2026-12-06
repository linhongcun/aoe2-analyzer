import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { pickCiv } from './helpers/civPicker';

const hashQuery = (page: Page) => new URLSearchParams(new URL(page.url()).hash.split('?')[1] ?? '');

async function assertContainerHealth(page: Page, rootSelector: string) {
  const result = await page.evaluate((sel) => {
    const overflow = document.documentElement.scrollWidth > window.innerWidth;
    const root = document.querySelector(sel);
    const wrappedNw: string[] = [];
    const tinyControls: string[] = [];
    const tinyText: string[] = [];
    if (root) {
      for (const el of root.querySelectorAll('.nw')) {
        const style = getComputedStyle(el);
        const rects = Array.from(el.getClientRects()).filter((r) => r.width > 0 && r.height > 0);
        const rows = new Set(rects.map((r) => Math.round(r.top / 4)));
        if (style.whiteSpace !== 'nowrap' || rows.size > 1) {
          wrappedNw.push(`${(el.textContent ?? '').trim()}(rows=${rows.size})`);
        }
      }
      for (const el of root.querySelectorAll('button, a, select, input')) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && r.height < 43.5) {
          tinyControls.push(`${el.tagName}:${(el.textContent ?? '').trim()}:${r.height.toFixed(1)}`);
        }
      }
      for (const el of root.querySelectorAll('p, span, li, dt, dd, button, a, strong')) {
        if (!el.textContent?.trim()) continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        const fs = parseFloat(getComputedStyle(el).fontSize);
        if (Number.isFinite(fs) && fs < 11.9) tinyText.push(`${(el.textContent ?? '').trim().slice(0, 16)}:${fs}`);
      }
    }
    return { overflow, hasRoot: Boolean(root), wrappedNw, tinyControls, tinyText };
  }, rootSelector);

  expect(result.hasRoot, `missing root ${rootSelector}`).toBe(true);
  expect(result.overflow, `horizontal overflow at ${rootSelector}`).toBe(false);
  expect(result.wrappedNw, `wrapped .nw in ${rootSelector}`).toEqual([]);
  expect(result.tinyControls, `controls < 44px in ${rootSelector}`).toEqual([]);
  expect(result.tinyText, `text < 12px in ${rootSelector}`).toEqual([]);
}

test('issue 1868 @1280 竞技场 5 类实算战术卡联动、代表正反例、三工具复算、卡 4 跨页衔接与 PR 1884 P2 收口', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/maps?map=arena');

  const wb = page.getByTestId('map-physical-workbench');
  const tactics = page.getByTestId('map-arena-tactics');
  await expect(wb).toBeVisible({ timeout: 15000 });
  await expect(tactics).toBeVisible();
  await expect(page.locator('.map-guide article')).toHaveCount(1);
  await expect(tactics.locator('[data-tactics-card]')).toHaveCount(5);

  // PR 1884 P2-3：三分区账本字段文案修正
  await expect(page.getByTestId('map-zone-ledger')).toContainText('距 TC 请求半径');
  await expect(page.getByTestId('map-zone-ledger')).not.toContainText('距中心距 TC');

  // 西班牙城堡态：卡 1 施工链接合规、同步栏刷新
  await pickCiv(page, '#map-wb-civ', 'Spanish');
  await expect(page.getByTestId('map-arena-tactics-sync')).toContainText('西班牙');
  const castleCard = tactics.locator('[data-tactics-card="castleDrop"]');
  await expect(castleCard).toContainText('在施工计算器复算施工段');
  const consHref = await castleCard.getByRole('link', { name: /在施工计算器复算施工段/ }).getAttribute('href');
  expect(consHref).toContain('/construction?');
  expect(consHref).not.toContain('map=');

  // 库曼封建 vs 哥特：卡 1 封建降级 + 卡 2 1080 HP & 1258 冲车 + 卡 3 哥特/库曼红警拦截围圣物
  await pickCiv(page, '#map-wb-civ', 'Cumans');
  await pickCiv(page, '#map-wb-opp', 'Goths');
  await wb.getByRole('radiogroup', { name: '时代' }).getByRole('radio', { name: '封建' }).click();
  await expect(castleCard).toContainText('当前为封建时代，城堡尚未解锁');
  await expect(castleCard.getByRole('link', { name: /施工计算器/ })).toHaveCount(0);

  const breachCard = tactics.locator('[data-tactics-card="wallBreach"]');
  await expect(breachCard).toContainText('1,080 HP');
  await expect(breachCard.locator('[data-tactics-breach-unit="1258"]')).toBeVisible();

  const relicCard = tactics.locator('[data-tactics-card="relicControl"]');
  await expect(relicCard).toContainText('已拦截「石墙围圣物」');

  // 一键切至城堡时代
  await castleCard.getByRole('button', { name: '切至城堡时代推演拍堡' }).click();
  await expect(castleCard).toContainText('拍堡石料占墙内主石');

  // 立陶宛帝王 vs 匈奴：+4 封顶不含 1707 + 无神论 + 圣物链接
  await pickCiv(page, '#map-wb-civ', 'Lithuanians');
  await pickCiv(page, '#map-wb-opp', 'Huns');
  await wb.getByRole('radiogroup', { name: '时代' }).getByRole('radio', { name: '帝王' }).click();
  await expect(relicCard).toContainText('1707');
  await expect(relicCard).toContainText('无神论');
  const relicHref = await relicCard.getByRole('link', { name: /在圣物收益计算器复算/ }).getAttribute('href');
  expect(relicHref).toContain('/relic-income?');

  // 高棉城堡：卡 5 城堡即可切树 + 1120 且零 /siege 链接
  await pickCiv(page, '#map-wb-civ', 'Khmer');
  await wb.getByRole('radiogroup', { name: '时代' }).getByRole('radio', { name: '城堡' }).click();
  const cutCard = tactics.locator('[data-tactics-card="backForestCut"]');
  await expect(cutCard).toContainText('高棉城堡即可切树');
  await expect(cutCard.locator('[data-tactics-cut-unit="1120"]')).toBeVisible();
  await expect(cutCard.locator('a[href*="/siege"]')).toHaveCount(0);

  // 卡 4 主按钮携带 map=arena + Khmer 进入 #/builds 表单态（不强行自动求解）
  const boomCard = tactics.locator('[data-tactics-card="insideBoom"]');
  await boomCard.getByRole('link', { name: /带竞技场条件进入自定义规划/ }).click();
  await expect.poll(() => hashQuery(page).get('mode')).toBe('custom');
  await expect.poll(() => hashQuery(page).get('map')).toBe('arena');
  await expect.poll(() => hashQuery(page).get('civ')).toBe('Khmer');
  await expect(page.getByTestId('build-map-env-bar')).toContainText('1v1 物理模型');
  await expect(page.locator('.cbo-form')).toContainText('竞技场 1v1 墙内自然食物');
  await expect(page.locator('.cbo-result')).toHaveCount(0);

  // 验证下游施工与圣物链接均可 0 alert 打开
  await page.goto(`./#${consHref}`);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.goto(`./#${relicHref}`);
  await expect(page.getByRole('alert')).toHaveCount(0);

  expect(errors).toEqual([]);
});

test('issue 1868 #/builds 竞技场预设继承、墙内矿四态与 +60m 外推、收藏持久化与收藏对照零陈旧缓存', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/builds?mode=custom&civ=Spanish&map=arena');

  // R1 P1-3：在竞技场下点击孟加拉拍堡示例，必须保留 map=arena 并展示墙内矿消耗卡 + 外推
  await page.locator('[data-preset="bengalis-ratha"]').click();
  await expect(page.getByRole('heading', { name: /孟加拉 · 城堡自定义开局/ })).toBeVisible({ timeout: 20000 });
  await expect.poll(() => hashQuery(page).get('map')).toBe('arena');

  const mineCard = page.getByTestId('build-mine-depletion-card');
  await expect(mineCard).toBeVisible();
  await expect(mineCard).toContainText('按 RMS 名义毛量估算');
  await expect(mineCard).toContainText('观察窗后稳态外推（至多 +60 分钟）');

  // 切布局档位到偏近 -> 实时同步 URL 与矿卡徽标
  await page.getByTestId('build-map-env-bar').getByRole('radio', { name: '偏近' }).click();
  await expect.poll(() => hashQuery(page).get('tier')).toBe('min');
  await expect(mineCard).toContainText('竞技场 1v1 · 偏近档位');

  // 保存本地收藏并切到收藏对照
  await page.getByRole('button', { name: '保存方案' }).first().click();
  await page.locator('#cbo-save-input').fill('孟加拉 竞技场拍堡');
  await page.getByRole('button', { name: '确认保存' }).click();
  await page.getByRole('tab', { name: /收藏对照/ }).click();

  await expect(page.locator('.cbo-saved-card')).toContainText('竞技场 1v1 · 偏近');
  await page.locator('#cbo-cmp-slot-a').selectOption('current');
  await page.locator('#cbo-cmp-slot-b').selectOption('template:fast-castle-knights');
  await expect(page.locator('.cbo-cmp-cond')).toContainText('地图环境（竞技场 1v1 · 偏近 vs 通用标准陆图）');
  await expect(page.locator('.cbo-cmp-table')).toContainText('墙内安全矿上限核对');
  await expect(page.locator('.cbo-cmp-table')).toContainText('不适用（无墙内上限）');

  // R1 P1-3：在收藏对照 Tab 下切换顶部地图环境为通用标准陆图，Slot A 必须实时重算而非读旧 bundle.result
  await page.getByTestId('build-map-env-bar').getByRole('radio', { name: '通用标准陆图' }).click();
  await expect(page.locator('.cbo-cmp-table')).not.toContainText('墙内安全矿上限核对');

  // 载入竞技场收藏应切回自定义规划并还原 map=arena&tier=min
  await page.locator('.cbo-saved-card').getByRole('button', { name: '载入' }).click();
  await expect.poll(() => hashQuery(page).get('map')).toBe('arena');
  await expect.poll(() => hashQuery(page).get('tier')).toBe('min');
  await expect(page.getByTestId('build-mine-depletion-card')).toBeVisible({ timeout: 20000 });
});

test('issue 1868 无水体模板阻断与双纠偏、未建模地图横幅防瞬闪、坏参清理与首帧海军清理', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });

  // 目录页竞技场下 hybrid-fish-18 显红色警示，其余照常
  await page.goto('./#/builds?map=arena');
  const fishCard = page.locator('#bo-hybrid-fish-18');
  await expect(fishCard).toContainText('无水体不适用');
  await expect(fishCard).toContainText('查看冲突说明');

  // 冲突时间线阻断 + 隐藏分享/图表/步骤 + 一键切回通用恢复
  await page.goto('./#/builds?bo=hybrid-fish-18&map=arena');
  const conflict = page.getByTestId('build-map-conflict-card');
  await expect(conflict).toBeVisible();
  await expect(conflict).toHaveAttribute('role', 'alert');
  await expect(page.getByRole('list', { name: '时间线' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /分享/ })).toHaveCount(0);
  await conflict.getByRole('button', { name: '切回通用标准陆图继续模拟' }).click();
  await expect.poll(() => hashQuery(page).get('map')).toBeNull();
  await expect(page.getByRole('list', { name: '时间线' })).toBeVisible();

  // 一键改为竞技场适用速城模板
  await page.goto('./#/builds?bo=hybrid-fish-18&map=arena');
  await page.getByTestId('build-map-conflict-card').getByRole('button', { name: '改为竞技场适用速城模板' }).click();
  await expect.poll(() => hashQuery(page).get('bo')).toBe('fast-castle-boom');
  await expect.poll(() => hashQuery(page).get('map')).toBe('arena');
  await expect(page.getByTestId('build-mine-depletion-card')).toBeVisible();
  await expect(page.getByTestId('build-mine-depletion-card')).toContainText('经典模板按已模拟时间线实采核算');

  // R1 P2-5：map=arabia 自动求解后未建模横幅持续可见不瞬闪
  await page.goto('./#/builds?mode=custom&map=arabia&v=1&civ=Bengalis&bld=82:1&prod=83:109:1,1759:82:1');
  await expect(page.getByRole('heading', { name: /孟加拉 · 城堡自定义开局/ })).toBeVisible({ timeout: 20000 });
  await expect(page.getByTestId('build-map-env-bar')).toContainText('「阿拉伯半岛」暂未建立 1v1 物理模型');

  // R1 P2-7：map=invalid 清理 URL 并提示
  await page.goto('./#/builds?map=invalid');
  await expect.poll(() => hashQuery(page).get('map')).toBeNull();
  await expect(page.getByTestId('build-map-env-bar')).toContainText('链接中的地图参数无效');

  // R1 P2-8：无水体竞技场自定义链接携带海军产兵首帧清理并提示
  await page.goto('./#/builds?mode=custom&map=arena&prod=83:109:1,539:45:1');
  await expect(page.locator('.cbo-banner')).toContainText('当前地图不含可建船坞水体');
});

test('issue 1895 AC1/AC3 卡 5 高棉封建降级与 1120/1122 微标精修、非高棉对照及卡 1 石料小数对齐', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/maps?map=arena&civ=Khmer&age=2');
  const wb = page.getByTestId('map-physical-workbench');
  const tactics = page.getByTestId('map-arena-tactics');
  await expect(tactics).toBeVisible({ timeout: 15000 });
  await expect(page.locator('.map-guide article')).toHaveCount(1);

  // AC1：高棉封建态卡 5 顶栏警示胶囊、降级横幅、按钮落点与 1120/1122 微标
  const cutCard = tactics.locator('[data-tactics-card="backForestCut"]');
  const cutPill = cutCard.locator('.map-tactic-head .map-wb-pill');
  await expect(cutPill).toHaveText('须升至城堡时代解锁');
  await expect(cutPill).toHaveClass(/map-wb-pill-warn/);
  const degrade = cutCard.locator('.map-tactic-degrade');
  await expect(degrade).toContainText('须升至城堡时代解锁');
  await expect(degrade).toContainText('城堡/帝王时代可用切树路线');
  const unit1120 = cutCard.locator('[data-tactics-cut-unit="1120"]');
  await expect(unit1120).toContainText('重弩战象切树');
  await expect(unit1120).toContainText('城堡解锁');
  await expect(unit1120).toContainText('城堡预览');
  const unit1122 = cutCard.locator('[data-tactics-cut-unit="1122"]');
  await expect(unit1122).toContainText('重弩战象切树');
  await expect(unit1122).toContainText('帝王解锁');
  await expect(unit1122).toContainText('帝王预览');
  await expect(unit1122).not.toContainText('高棉城堡即可切树');

  // 点击切时代按钮落至城堡（age 为 null 或 '3'，非 '4'）
  await cutCard.getByRole('button', { name: '切至城堡时代查看切树' }).click();
  await expect.poll(() => hashQuery(page).get('age')).not.toBe('4');
  expect(['3', null]).toContain(hashQuery(page).get('age'));
  await expect(cutPill).toHaveText('高棉城堡即可切树');
  await expect(cutPill).toHaveClass(/map-wb-pill-good/);
  await expect(degrade).toHaveCount(0);
  await expect(unit1120).not.toContainText('当前时代未解锁');
  for (const id of ['1122', '550', '331']) {
    await expect(cutCard.locator(`[data-tactics-cut-unit="${id}"]`)).toContainText('帝王预览');
  }

  // 切至帝王 age=4：全部 4 行均无未解锁后缀
  await wb.getByRole('radiogroup', { name: '时代' }).getByRole('radio', { name: '帝王' }).click();
  for (const id of ['1120', '1122', '550', '331']) {
    await expect(cutCard.locator(`[data-tactics-cut-unit="${id}"]`)).not.toContainText('当前时代未解锁');
  }

  // 非高棉对照：法兰克封建态仍指向帝王且点击落 age=4
  await pickCiv(page, '#map-wb-civ', 'Franks');
  await wb.getByRole('radiogroup', { name: '时代' }).getByRole('radio', { name: '封建' }).click();
  await expect(cutPill).toHaveText('须升至帝王时代解锁');
  await expect(degrade).toContainText('须升至帝王时代解锁');
  await cutCard.getByRole('button', { name: '切至帝王时代查看切树' }).click();
  await expect.poll(() => hashQuery(page).get('age')).toBe('4');

  // AC3：卡 1 石料 KPI 小数精度对齐（法兰克/印加 .5 与大不列颠整数对照）
  const castleCard = tactics.locator('[data-tactics-card="castleDrop"]');
  await expect(castleCard).toContainText('487.5 / 1,750 石');
  await expect(castleCard.locator('.map-tactic-notes')).toContainText('487.5 石');

  await wb.getByRole('radiogroup', { name: '时代' }).getByRole('radio', { name: '城堡' }).click();
  await expect(castleCard).toContainText('552.5 / 1,750 石');
  await expect(castleCard.locator('.map-tactic-notes')).toContainText('552.5 石');

  await pickCiv(page, '#map-wb-civ', 'Incas');
  await expect(castleCard).toContainText('552.5 / 1,750 石');
  await expect(castleCard.locator('.map-tactic-notes')).toContainText('552.5 石');
  await wb.getByRole('radiogroup', { name: '时代' }).getByRole('radio', { name: '帝王' }).click();
  await expect(castleCard).toContainText('552.5 / 1,750 石');
  await expect(castleCard.locator('.map-tactic-notes')).toContainText('552.5 石');

  await pickCiv(page, '#map-wb-civ', 'Britons');
  await wb.getByRole('radiogroup', { name: '时代' }).getByRole('radio', { name: '城堡' }).click();
  await expect(castleCard).toContainText('650 / 1,750 石');
  await expect(castleCard).not.toContainText('650.0');
});

test('issue 1895 AC2/AC4 经典时间线桌面地图控件等高对齐（不误改走路预设）与坏 map 自定义自动求解提示锁存', async ({ page }) => {
  // AC2：1280px 与 768px 桌面等高（>=44px 且高度差 <=1px），走路预设仍 <40px
  for (const width of [1280, 768]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('./#/builds?bo=fast-castle-boom&map=arena');
    await expect(page.locator('.tl-map-ctl select')).toBeVisible({ timeout: 15000 });
    const metrics = await page.evaluate(() => {
      const sel = document.querySelector('.tl-map-ctl select')!.getBoundingClientRect();
      const mapBtns = Array.from(document.querySelectorAll('.tl-map-ctl .tl-seg button')).map((el) => {
        const r = el.getBoundingClientRect();
        return { w: r.width, h: r.height };
      });
      const walkBtns = Array.from(document.querySelectorAll('.tl-inline-settings .tl-seg button')).map((el) => el.getBoundingClientRect().height);
      return { selH: sel.height, mapBtns, walkBtns };
    });
    expect(metrics.selH, `width=${width} select`).toBeGreaterThanOrEqual(44);
    expect(metrics.mapBtns).toHaveLength(3);
    for (const b of metrics.mapBtns) {
      expect(b.h, `width=${width} mapBtn h`).toBeGreaterThanOrEqual(44);
      expect(b.w, `width=${width} mapBtn w`).toBeGreaterThanOrEqual(44);
      expect(Math.abs(b.h - metrics.selH), `width=${width} height diff`).toBeLessThanOrEqual(1);
    }
    expect(metrics.walkBtns).toHaveLength(3);
    for (const h of metrics.walkBtns) expect(h, `width=${width} walkBtn`).toBeLessThan(40);
  }

  // AC2：390px / 360px 移动端抽屉内按钮 >=44px 且零溢出
  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('./#/builds?bo=fast-castle-boom&map=arena');
    await page.locator('.tl-setbtn').click();
    await expect(page.locator('.tl-sheet')).toBeVisible();
    const mob = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth > window.innerWidth,
      heights: Array.from(document.querySelectorAll('.tl-sheet .tl-seg button')).map((el) => el.getBoundingClientRect().height),
    }));
    expect(mob.overflow, `width=${width} overflow`).toBe(false);
    expect(mob.heights.length).toBeGreaterThanOrEqual(6);
    for (const h of mob.heights) expect(h, `width=${width} sheet seg`).toBeGreaterThanOrEqual(44);
    await page.keyboard.press('Escape');
    await expect(page.locator('.tl-sheet')).toHaveCount(0);
  }

  // AC4：坏 map=invalid + 自定义自动求解链接在求解完成后持续锁存提示，主动选图即清空
  await page.setViewportSize({ width: 1280, height: 900 });
  const badCustomUrl = './#/builds?mode=custom&v=1&civ=Bengalis&bld=82%3A1&prod=83%3A109%3A1%2C1759%3A82%3A1&map=invalid';
  await page.goto(badCustomUrl);
  await expect(page.locator('.cbo-result')).toBeVisible({ timeout: 20000 });
  await expect.poll(() => hashQuery(page).get('map')).toBeNull();
  const status = page.getByTestId('build-map-env-status');
  await expect(status).toBeVisible();
  await expect(status).toContainText('链接中的地图参数无效，已回退为「通用标准陆图」并清理地址参数。');
  await page.getByTestId('build-map-env-bar').getByRole('radio', { name: '通用标准陆图' }).click();
  await expect(status).toHaveCount(0);

  await page.goto('./#/');
  await page.goto(badCustomUrl);
  await expect(page.locator('.cbo-result')).toBeVisible({ timeout: 20000 });
  await expect(status).toBeVisible();
  await page
    .getByTestId('build-map-env-bar')
    .getByRole('radio', { name: /竞技场/ })
    .click();
  await expect(status).toHaveCount(0);

  // 对照：经典时间线 map=invalid 仍正常清理且不崩
  await page.goto('./#/builds?bo=fast-castle-boom&map=invalid');
  await expect.poll(() => hashQuery(page).get('map')).toBeNull();
  await expect(page.getByRole('list', { name: '时间线' })).toBeVisible();
});

test('issue 1868/1895 AC8 1280/768/390/360 四宽双主题零溢出、数字不折行、44px 触控与 Axe WCAG AA 0 违规', async ({ page }) => {
  // 1. 地图页 5 类战术卡四宽（含高棉封建 360px 暗色压测）+ 浅/深色 + Axe
  for (const [width, theme, url] of [
    [1280, 'light', './#/maps?map=arena&civ=Khmer&age=2'],
    [768, 'light', './#/maps?map=arena&civ=Franks&age=4'],
    [390, 'dark', './#/maps?map=arena'],
    [360, 'dark', './#/maps?map=arena&civ=Khmer&age=2'],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(url);
    await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
    await expect(page.getByTestId('map-arena-tactics')).toBeVisible({ timeout: 15000 });
    await assertContainerHealth(page, '[data-testid="map-arena-tactics"]');
    if (width === 1280 || width === 360) {
      const axe = await new AxeBuilder({ page }).include('[data-testid="map-arena-tactics"]').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(axe.violations, `axe maps ${width}/${theme}`).toEqual([]);
    }
  }

  // 2. #/builds 地图条与墙内矿枯竭卡四宽 + 浅/深色 + Axe
  for (const [width, theme] of [
    [1280, 'light'],
    [768, 'light'],
    [390, 'dark'],
    [360, 'light'],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('./#/builds?mode=custom&v=1&civ=Bengalis&map=arena&bld=82:1&prod=83:109:1,1759:82:1');
    await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
    await expect(page.getByTestId('build-mine-depletion-card')).toBeVisible({ timeout: 20000 });
    await assertContainerHealth(page, '[data-testid="build-map-env-bar"]');
    await assertContainerHealth(page, '[data-testid="build-mine-depletion-card"]');
    if (width === 1280 || width === 390) {
      const axe = await new AxeBuilder({ page })
        .include('[data-testid="build-map-env-bar"]')
        .include('[data-testid="build-mine-depletion-card"]')
        .withTags(['wcag2a', 'wcag2aa'])
        .analyze();
      expect(axe.violations, `axe builds ${width}/${theme}`).toEqual([]);
    }
  }
});
