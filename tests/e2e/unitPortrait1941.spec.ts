import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

async function openAt(page: Page, hash: string, theme: 'light' | 'dark' = 'light') {
  if (!page.url().startsWith('http')) await page.goto('./#/');
  await page.evaluate((mode) => {
    window.localStorage.setItem('aoe2-theme', mode);
    document.documentElement.setAttribute('data-theme', mode);
  }, theme);
  await page.goto(`./#${hash}`);
  await expect(page.locator('#unit h1')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

async function pickTopCiv(page: Page, en: string) {
  await page.locator('#unitciv').click();
  await page.locator('.cp-panel .cp-q').fill(en);
  await page.locator(`.cp-panel [role="option"][data-civ="${en}"]`).click();
  await expect(page.locator('#unitciv')).toHaveAttribute('data-value', en);
}

function presetBtn(page: Page, name: '基础属性' | '文明加成' | '帝王满科技') {
  return page.locator('#unit-core [role="radiogroup"][aria-label="属性视图模式"]').getByRole('radio', { name, exact: true });
}

test.describe('issue 1941 单位详情页实时战力画像', () => {
  test('AC1 & AC2：长剑士锻造闭环、切日本双源 DPS、鼓风炉跨文明校验、重置与未编码切代无死锁', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openAt(page, '/unit/77?civ=Byzantines', 'light');
    await expect(page.locator('#unit-core h2')).toHaveText('实时战力画像');
    await expect(page.locator('#unitciv')).toHaveCount(1);
    await expect(page.locator('#unit-core-civ')).toHaveCount(0);

    await presetBtn(page, '文明加成').click();
    await expect(page.locator('[data-t="unit-core-dps"] .ud-dps-val .num')).toHaveText('4.50');
    await expect(page.locator('#unit-core [data-stat="atk"] .ud-stat-val .num')).toHaveText('9');
    await expect(page.locator('#unit-core [data-stat="rof"] .ud-stat-val .num')).toHaveText('2.00 秒');
    await expect(page.locator('#unit-core [data-stat="los"] .ud-core-delta')).toHaveText('通用升时代 +2');

    // 点选锻造（67）-> 静默同步 URL、不展开底部模拟器、读数与雷达轮廓更新
    await expect(page.locator('[data-t="unit-core-config"] .ud-portrait-ages.agep-inline')).toBeVisible();
    await expect(page.locator('[data-core-tech="67"]')).toHaveAttribute('title', /^锻造（/);
    await page.locator('[data-core-tech="67"]').click();
    await expect(page).toHaveURL(/#\/unit\/77\/Byzantines\/3\/67$/);
    await expect(page.locator('#sim')).toHaveCount(0);
    await expect(page.locator('[data-t="unit-core-mode-pill"]')).toContainText('自选配置 · 已选 1 项');
    await expect(page.locator('#unit-core [data-stat="atk"] .ud-stat-val .num')).toHaveText('10');
    await expect(page.locator('#unit-core [data-stat="atk"] .ud-core-delta')).toHaveText('科技 +1');
    await expect(page.locator('[data-t="unit-core-dps"] .ud-dps-val .num')).toHaveText('5.00');
    await expect(page.locator('[data-t="unit-core-dps"] .ud-core-delta')).toHaveText('科技 +0.50');
    await expect(page.locator('[data-t="unit-core-sources"]')).toContainText('锻造');
    const basePts = await page.locator('[data-radar-layer="base"]').getAttribute('points');
    const curPts = await page.locator('[data-radar-layer="current"]').getAttribute('points');
    expect(curPts).not.toBe(basePts);

    // 取消锻造回到 0 科技值
    await page.locator('[data-core-tech="67"]').click();
    await expect(page).toHaveURL(/#\/unit\/77\/Byzantines\/3\/$/);
    await expect(page.locator('#unit-core [data-stat="atk"] .ud-stat-val .num')).toHaveText('9');
    await expect(page.locator('[data-t="unit-core-dps"] .ud-dps-val .num')).toHaveText('4.50');

    // 重新勾选锻造，通过页顶 #unitciv 切日本 -> 攻击保留科技 +1，间隔文明被动 -0.50 秒，裸 DPS 6.67 双源守恒
    await page.locator('[data-core-tech="67"]').click();
    await pickTopCiv(page, 'Japanese');
    await expect(page).toHaveURL(/#\/unit\/77\/Japanese\/3\/67$/);
    await expect(page.locator('#unit-core [data-stat="atk"] .ud-stat-val .num')).toHaveText('10');
    await expect(page.locator('#unit-core [data-stat="atk"] .ud-core-delta')).toHaveText('科技 +1');
    await expect(page.locator('#unit-core [data-stat="rof"] .ud-stat-val .num')).toHaveText('1.50 秒');
    await expect(page.locator('#unit-core [data-stat="rof"] .ud-core-delta')).toHaveText('文明被动 -0.50 秒');
    await expect(page.locator('[data-t="unit-core-dps"] .ud-dps-val .num')).toHaveText('6.67');
    const dpsPills = page.locator('[data-t="unit-core-dps"] .ud-core-delta');
    await expect(dpsPills).toHaveCount(2);
    await expect(dpsPills.nth(0)).toHaveText('文明被动 +1.50');
    await expect(dpsPills.nth(1)).toHaveText('科技 +0.67');

    // 勾选鼓风炉（75）自动升代帝王并补齐前置 67/68，URL 升序写回
    await page.locator('[data-core-tech="75"]').click();
    await expect(page).toHaveURL(/#\/unit\/77\/Japanese\/4\/67,68,75$/);
    await expect(page.locator('[data-t="unit-core-status"]')).toContainText('鼓风炉');
    await expect(page.locator('[data-t="unit-core-status"]')).toContainText('铸铁');

    // 切回拜占庭：保留 67/68，移出 75 并播报；再切回日本不补回 75
    await pickTopCiv(page, 'Byzantines');
    await expect(page).toHaveURL(/#\/unit\/77\/Byzantines\/4\/67,68$/);
    await expect(page.locator('[data-t="unit-core-status"]')).toContainText('已切换至拜占庭，移出不适用科技：鼓风炉');
    await pickTopCiv(page, 'Japanese');
    await expect(page).toHaveURL(/#\/unit\/77\/Japanese\/4\/67,68$/);
    await expect(page.locator('[data-core-tech="75"]')).toHaveAttribute('aria-pressed', 'false');

    // 重置回到自然时代城堡 0 科技态
    await page.locator('[data-t="unit-core-reset"]').click();
    await expect(page).toHaveURL(/#\/unit\/77\/Japanese\/3\/$/);
    await expect(page.locator('[data-t="unit-core-status"]')).toContainText('已重置为日本城堡时代（0 项手选科技）');

    // 未编码 full-tech 切城堡退出死锁并移出帝王科技；未编码 base 切帝王进入文明加成
    await openAt(page, '/unit/8', 'light');
    await presetBtn(page, '帝王满科技').click();
    await page.locator('[data-t="unit-core-config"] [data-age="3"]').click();
    await expect(page).toHaveURL(/#\/unit\/8\/Britons\/3\//);
    await expect(page.locator('[data-t="unit-core-status"]')).toContainText('已切至城堡时代，自动移出高时代科技');

    await openAt(page, '/unit/77?civ=Byzantines', 'light');
    await page.locator('[data-t="unit-core-config"] [data-age="4"]').click();
    await expect(presetBtn(page, '文明加成')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('[data-t="unit-core-status"]')).toContainText('已切至帝王时代（文明加成 · 0 项手选科技）');
    // P2-1：文明加成切帝王后回基础属性，视觉时代回到自然时代城堡，点锻造与视觉时代一致
    await presetBtn(page, '基础属性').click();
    await expect(page.locator('[data-t="unit-core-config"] [data-age="3"]')).toHaveAttribute('aria-checked', 'true');
    await page.locator('[data-core-tech="67"]').click();
    await expect(page).toHaveURL(/#\/unit\/77\/Byzantines\/3\/67$/);
  });

  test('AC4：六类代表兵种、超限/负护甲夹紧与下马子形态 1252 刷新还原', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    // A 类：不列颠步弓手 4（真实 0 护甲）
    await openAt(page, '/unit/4?civ=Britons', 'light');
    await presetBtn(page, '文明加成').click();
    await expect(page.locator('[data-t="unit-radar-svg"]')).toHaveAttribute('data-axes', '6');
    await expect(page.locator('[data-t="unit-radar"]')).toHaveAttribute('data-archetype', 'ranged-combat');
    await expect(page.locator('#unit-core [data-stat="ma"] .ud-stat-val .num')).toHaveText('0');
    await expect(page.locator('#unit-core [data-stat="pa"] .ud-stat-val .num')).toHaveText('0');

    // B 类：法兰克骑士 38（6 轴含视野）
    await openAt(page, '/unit/38?civ=Franks', 'light');
    await presetBtn(page, '文明加成').click();
    await expect(page.locator('[data-t="unit-radar"]')).toHaveAttribute('data-archetype', 'melee-combat');
    await expect(page.locator('#unit-core [data-stat="hp"] .ud-core-delta')).toHaveText('文明被动 +20');

    // 轻型投石车 280（最大 7 / 最小射程 3）
    await openAt(page, '/unit/280?civ=Byzantines', 'light');
    await expect(page.locator('[data-t="unit-core-dps"] .ud-dps-val .num')).toHaveText('6.67');
    await expect(page.locator('#unit-core [data-stat="rng"] .ud-stat-sub')).toContainText('最小射程 3');

    // 多弹道：中国诸葛弩 73 + 扳指 437
    await openAt(page, '/unit/73', 'light');
    await expect(page.locator('[data-t="unit-core-dps"]')).toContainText('按单发主攻击 ÷ 间隔，不含额外弹道');
    await page.locator('[data-core-tech="437"]').click();
    await expect(page.locator('[data-t="unit-core-dps"] .ud-dps-val .num')).toHaveText('3.33');
    await expect(page.locator('[data-t="unit-core-dps"] .ud-core-delta')).toHaveText('科技 +0.66');
    await expect(page.locator('.ud-core-extended')).toContainText('准确度 100%');

    // D 类：拜占庭僧侣 125（无攻屏蔽 1.60s + 圣洁/狂热移速 0.8）
    await openAt(page, '/unit/125?civ=Byzantines', 'light');
    await expect(page.locator('[data-t="unit-radar"]')).toHaveAttribute('data-archetype', 'caster');
    await expect(page.locator('[data-t="unit-core-dps"]')).toContainText('无普通攻击');
    await expect(page.locator('#unit-core [data-stat="rof"]')).toContainText('不适用：无普通攻击');
    await page.locator('[data-core-tech="231"]').click();
    await page.locator('[data-core-tech="252"]').click();
    await expect(page.locator('#unit-core [data-stat="hp"] .ud-stat-val .num')).toHaveText('45');
    await expect(page.locator('#unit-core [data-stat="spd"] .ud-stat-val .num')).toHaveText('0.8');

    // C 类：自爆爆破兵 440
    await openAt(page, '/unit/440?civ=Byzantines', 'light');
    await expect(page.locator('[data-t="unit-radar"]')).toHaveAttribute('data-archetype', 'suicide');
    await expect(page.locator('#unit-core [data-stat="atk"] .ud-stat-lab')).toContainText('单次攻击');
    await expect(page.locator('[data-t="unit-core-dps"]')).toContainText('爆炸单位，无攻击间隔');

    // E 类：运输船 545 & 攻城塔 1105（5 轴 + 负近甲 -2 + 超限穿甲 100 + 攻城技师不跳 6 轴）
    await openAt(page, '/unit/545?civ=Byzantines', 'light');
    await expect(page.locator('[data-t="unit-radar-svg"]')).toHaveAttribute('data-axes', '5');
    await openAt(page, '/unit/1105?civ=Danes', 'light');
    await expect(page.locator('[data-t="unit-radar-svg"]')).toHaveAttribute('data-axes', '5');
    await expect(page.locator('[data-t="stat-clamp-ma"]')).toHaveText('负护甲（实值 -2）');
    await expect(page.locator('[data-t="stat-clamp-pa"]')).toHaveText('超标尺上限（实值 100）');
    await page.locator('[data-core-tech="377"]').click();
    await expect(page.locator('[data-t="unit-radar-svg"]')).toHaveAttribute('data-axes', '5');
    await expect(page.locator('#unit-core [data-stat="rng"] .ud-stat-val .num')).toHaveText('1');

    // 巨投 331（超标尺上限 + 战狼号 461 机制胶囊）
    await openAt(page, '/unit/331?civ=Britons', 'light');
    await expect(page.locator('[data-t="unit-core-dps-clamp"]')).toContainText('超标尺上限');
    await page.locator('[data-core-tech="461"]').click();
    await expect(page.locator('.ud-core-unmodeled')).toContainText('战狼号');

    // 下马子形态 1252：自动锁定保加利亚，勾锻造写路径且刷新后完整还原（零 canTrain 误拦）
    await openAt(page, '/unit/1252', 'light');
    await page.locator('[data-core-tech="67"]').click();
    await expect(page).toHaveURL(/#\/unit\/1252\/Bulgarians\/3\/67$/);
    await expect(page.locator('#unit-core [data-stat="atk"] .ud-core-delta')).toHaveText('科技 +1');
    await page.reload();
    await expect(page.locator('[data-t="unit-core-mode-pill"]')).toContainText('自选配置 · 已选 1 项');
    await expect(page.locator('[data-core-tech="67"]')).toHaveAttribute('aria-pressed', 'true');
  });

  test('AC5：URL 刷新还原、展开底部模拟器不覆盖且不重推历史、返回概览双向同步', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openAt(page, '/unit/77/Byzantines/3/67', 'light');
    await expect(page.locator('#sim')).toHaveCount(0);
    await expect(page.locator('[data-core-tech="67"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-t="unit-core-dps"] .ud-dps-val .num')).toHaveText('5.00');

    await page.reload();
    await expect(page.locator('[data-core-tech="67"]')).toHaveAttribute('aria-pressed', 'true');

    // 展开底部模拟器继承 67，绝不被归零覆盖
    await page.locator('[data-t="unit-core-open-sim"]').click();
    await expect(page).toHaveURL(/#\/unit\/77\/Byzantines\/3\/67\?tab=sim$/);
    await expect(page.locator('#sim')).toBeVisible();
    await expect(page.locator('#sim input[type="checkbox"]:checked')).toHaveCount(1);
    const histLen = await page.evaluate(() => history.length);
    await page.locator('[data-t="unit-core-open-sim"]').click();
    expect(await page.evaluate(() => history.length)).toBe(histLen);

    // 在底部改选护甲科技并切日本，返回概览顶部立即同步
    await page.locator('#sim label.simt', { hasText: '铸铁' }).locator('input').click();
    await page.locator('#simciv').click();
    await page.locator('.cp-panel .cp-q').fill('Japanese');
    await page.locator('.cp-panel [role="option"][data-civ="Japanese"]').click();
    await page.getByRole('button', { name: '返回概览', exact: true }).click();
    await expect(page.locator('#sim')).toHaveCount(0);
    await expect(page).toHaveURL(/#\/unit\/77\/Japanese\/3\/67,68$/);
    await expect(page.locator('[data-t="unit-core-civ-badge"]')).toContainText('日本');
    await expect(page.locator('[data-core-tech="68"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#unit-core [data-stat="atk"] .ud-stat-val .num')).toHaveText('11');
  });

  test('AC6 & AC7：360 吸顶摘要同屏、390 首屏红线、键盘自选预设无 -1 错跳、双主题零溢出与 Axe', async ({ page }) => {
    // 360×800 吸顶实时变化摘要条与锻造按钮同屏共现
    await page.setViewportSize({ width: 360, height: 800 });
    await openAt(page, '/unit/77?civ=Byzantines', 'light');
    const forging = page.locator('[data-core-tech="67"]');
    await forging.scrollIntoViewIfNeeded();
    await forging.click();
    const summary = page.locator('[data-t="unit-core-live-summary"]');
    await expect(summary).toBeVisible();
    await expect(summary).toContainText('4.50');
    await expect(summary).toContainText('5.00');
    await expect(summary).toContainText('10');
    const sumBox = (await summary.boundingBox())!;
    const btnBox = (await forging.boundingBox())!;
    expect(sumBox.y).toBeGreaterThanOrEqual(0);
    expect(sumBox.y + sumBox.height).toBeLessThanOrEqual(800);
    expect(btnBox.y).toBeGreaterThanOrEqual(sumBox.y + sumBox.height - 2);
    expect(btnBox.y + btnBox.height).toBeLessThanOrEqual(800);

    // 390×844 /unit/11 首屏红线
    await page.setViewportSize({ width: 390, height: 844 });
    await openAt(page, '/unit/11', 'light');
    for (const key of ['hp', 'atk']) {
      const bottom = await page.locator(`#unit-core [data-stat="${key}"]`).evaluate((el) => el.getBoundingClientRect().bottom);
      expect(bottom, key).toBeLessThanOrEqual(844);
    }

    // 键盘在自选态对三预设组 ArrowRight -> 文明加成，再自定义回退后 ArrowLeft -> 帝王满科技（零 -1 错跳）
    await page.setViewportSize({ width: 1280, height: 800 });
    await openAt(page, '/unit/77/Byzantines/3/67', 'light');
    await expect(presetBtn(page, '基础属性')).toHaveAttribute('tabindex', '0');
    await expect(presetBtn(page, '基础属性')).toHaveAttribute('aria-checked', 'false');
    await presetBtn(page, '基础属性').focus();
    await page.keyboard.press('ArrowRight');
    await expect(presetBtn(page, '文明加成')).toBeFocused();
    await expect(presetBtn(page, '文明加成')).toHaveAttribute('aria-checked', 'true');

    await openAt(page, '/unit/77/Byzantines/3/67', 'light');
    await presetBtn(page, '基础属性').focus();
    await page.keyboard.press('ArrowLeft');
    await expect(presetBtn(page, '帝王满科技')).toBeFocused();
    await expect(presetBtn(page, '帝王满科技')).toHaveAttribute('aria-checked', 'true');

    // 四宽 × 双主题：零横向溢出、SVG text >= 12px、热区 >= 44×44、.nw 零折行与 Axe WCAG 2A/2AA（覆盖 #unit-core 与 aside.ds-aside）
    for (const [width, height] of [
      [1280, 800],
      [960, 800],
      [390, 844],
      [360, 800],
    ] as const) {
      for (const theme of ['light', 'dark'] as const) {
        await page.setViewportSize({ width, height });
        await openAt(page, '/unit/77/Japanese/3/67', theme);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${width}/${theme}`).toBe(true);
        const minSvgFont = await page
          .locator('#unit-core .ud-radar-svg text')
          .evaluateAll((els) => Math.min(...els.map((el) => Number.parseFloat(getComputedStyle(el).fontSize))));
        expect(minSvgFont, `${width}/${theme} svg text`).toBeGreaterThanOrEqual(12);
        const smallTargets = await page.locator('#unit-core button, aside.ds-aside button, aside.ds-aside a').evaluateAll((els) =>
          els
            .filter((el) => {
              const r = el.getBoundingClientRect();
              const s = getComputedStyle(el);
              return r.width > 0 && r.height > 0 && s.display !== 'none' && s.visibility !== 'hidden' && (r.width < 43.5 || r.height < 43.5);
            })
            .map((el) => el.textContent?.trim()),
        );
        expect(smallTargets, `${width}/${theme} targets`).toEqual([]);
        const wrappedNw = await page.locator('#unit-core .nw, aside.ds-aside .nw').evaluateAll((els) =>
          els
            .filter((el) => {
              const rects = [...el.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
              if (!rects.length) return false;
              const tops = rects.map((r) => r.top);
              return Math.max(...tops) - Math.min(...tops) > 6;
            })
            .map((el) => el.textContent?.trim()),
        );
        expect(wrappedNw, `${width}/${theme} .nw`).toEqual([]);
        const axe = await new AxeBuilder({ page }).include('#unit-core').include('aside.ds-aside').withTags(['wcag2a', 'wcag2aa']).analyze();
        expect(axe.violations, `${width}/${theme} axe`).toEqual([]);
      }
    }

    // 无文明引导卡按钮（独立 data-t 不撞车）与不可训练 fail-closed
    await page.setViewportSize({ width: 1280, height: 800 });
    await openAt(page, '/unit/38', 'light');
    await expect(page.locator('[data-t="unit-core-config-civ-guide"]')).toBeVisible();
    await openAt(page, '/unit/38?civ=Aztecs', 'light');
    await expect(page.locator('[data-t="unit-core-cannot-train"]')).toBeVisible();
    await expect(page.locator('[data-t="unit-core-config-blocked"]')).toBeVisible();
    await expect(page.locator('[data-core-tech]')).toHaveCount(0);
  });
});

test.describe('issue 1956 交互配置迁入右侧边栏双卡与窄屏摘要瘦身', () => {
  test('1280/960 双卡与全宽左栏、多科技底卡无强吸顶完整可达、同类文明页吸顶无回归', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await openAt(page, '/unit/5?civ=Byzantines', 'light');
    await expect(page.locator('#unit-core [data-t="unit-core-config"]')).toHaveCount(0);
    await expect(page.locator('aside.ds-aside [data-t="unit-core-config"]')).toBeVisible();
    await expect(page.locator('aside.ds-aside [data-t="unit-aside"]')).toBeVisible();
    await expect(page.locator('aside.ds-aside .ds-aside-sticky')).toHaveCount(0);
    await expect(page.locator('[data-t="unit-core-config-civ"], [data-t="unit-core-change-civ"]')).toHaveCount(0);
    await expect(page.locator('#unitciv')).toHaveCount(1);
    await expect(page.locator('#unit-core-civ')).toHaveCount(0);
    await expect(page.locator('[data-t="unit-core-live-summary"]')).toBeHidden();

    const geom1280 = await page.evaluate(() => {
      const main = document.querySelector('.ds-main')!.getBoundingClientRect();
      const core = document.getElementById('unit-core')!.getBoundingClientRect();
      const cfg = document.querySelector('aside.ds-aside [data-t="unit-core-config"]')!.getBoundingClientRect();
      const cost = document.querySelector('aside.ds-aside [data-t="unit-aside"]')!.getBoundingClientRect();
      const rof = document.querySelector('#unit-core [data-stat="rof"]')!.getBoundingClientRect();
      const delay = document.querySelector('#unit-core [data-stat="attack-delay"]')!.getBoundingClientRect();
      const tiles = ['hp', 'atk', 'ma', 'pa', 'spd', 'rng', 'los'].map((k) => document.querySelector(`#unit-core [data-stat="${k}"]`)!.getBoundingClientRect());
      return {
        fullMainWidth: Math.abs(core.width - main.width) <= 2,
        asideAboveCost: cfg.bottom <= cost.top + 1,
        cfgRightOfCore: cfg.left >= core.right - 1,
        timingSideBySide: delay.left >= rof.right && Math.abs(delay.top - rof.top) <= 2,
        row1Aligned: tiles.slice(0, 4).every((r) => Math.abs(r.top - tiles[0]!.top) <= 2),
        row2Aligned: tiles.slice(4).every((r) => Math.abs(r.top - tiles[4]!.top) <= 2 && r.top >= tiles[0]!.bottom),
      };
    });
    expect(geom1280).toEqual({
      fullMainWidth: true,
      asideAboveCost: true,
      cfgRightOfCore: true,
      timingSideBySide: true,
      row1Aligned: true,
      row2Aligned: true,
    });

    // 960×800 中屏恢复左右同屏（雷达在属性条上方 + 右栏交互配置平齐 + 隐藏摘要条）
    await page.setViewportSize({ width: 960, height: 800 });
    await expect(page.locator('[data-t="unit-core-live-summary"]')).toBeHidden();
    const geom960 = await page.evaluate(() => {
      const core = document.getElementById('unit-core')!.getBoundingClientRect();
      const radar = document.querySelector('#unit-core .ud-radar-stage')!.getBoundingClientRect();
      const bars = document.querySelector('#unit-core .ud-stat-bars')!.getBoundingClientRect();
      const cfg = document.querySelector('aside.ds-aside [data-t="unit-core-config"]')!.getBoundingClientRect();
      return { radarAboveBars: bars.top >= radar.bottom - 1, cfgRightOfCore: cfg.left >= core.right - 1 };
    });
    expect(geom960).toEqual({ radarAboveBars: true, cfgRightOfCore: true });

    // 多科技底卡（蒙古突骑 10 科技 + 哥特长剑士含折扣卡）在 1280×800 下完整滚动可达
    await page.setViewportSize({ width: 1280, height: 800 });
    for (const route of ['/unit/11', '/unit/77?civ=Goths']) {
      await openAt(page, route, 'light');
      await expect(page.locator('aside.ds-aside .ds-aside-sticky')).toHaveCount(0);
      for (const cta of ['[data-t="unit-aside-sim"]', '[data-t="unit-aside-production"]']) {
        const el = page.locator(cta);
        await el.scrollIntoViewIfNeeded();
        await expect(el).toBeInViewport({ ratio: 1 });
      }
    }
    await expect(page.locator('.ud-discount-scope')).toHaveText('仅含文明被动折扣，不含交互配置与模拟器科技改价。');

    // 同类页面 #/civ/Byzantines 右栏吸顶无回归
    await page.goto('./#/civ/Byzantines');
    await expect(page.locator('aside.ds-aside .ds-aside-sticky')).toHaveCount(1);
    const civSticky = await page.locator('aside.ds-aside .ds-aside-sticky').evaluate((el) => getComputedStyle(el).position);
    expect(civSticky).toBe('sticky');
  });

  test('390/360 摘要条瘦身 <= 150px 与滚入造价卡自然退出、跨文明清状态、未编码右栏模拟器带参及不可训练就近切换', async ({ page }) => {
    // 390×844 蒙古突骑箭羽 & 满科技摘要条 <= 150px、溢出尾标与滚入造价卡自动退场
    await page.setViewportSize({ width: 390, height: 844 });
    await openAt(page, '/unit/11/Mongols/3/199', 'light');
    const summary = page.locator('[data-t="unit-core-live-summary"]');
    await expect(summary).toBeVisible();
    const fletchBox = (await summary.boundingBox())!;
    expect(fletchBox.height).toBeLessThanOrEqual(150);

    // 滚入下方造价卡时摘要条留在配置区外，不遮挡造价卡片
    const costCard = page.locator('[data-t="catalog-cost"]');
    await costCard.scrollIntoViewIfNeeded();
    const overlap = await page.evaluate(() => {
      const s = document.querySelector('[data-t="unit-core-live-summary"]')!.getBoundingClientRect();
      const c = document.querySelector('[data-t="unit-aside"]')!.getBoundingClientRect();
      return s.bottom > c.top + 1;
    });
    expect(overlap).toBe(false);

    await openAt(page, '/unit/11', 'light');
    await presetBtn(page, '帝王满科技').click();
    await expect(page.locator('[data-t="unit-core-sum-more"]')).toContainText('等');
    expect((await summary.boundingBox())!.height).toBeLessThanOrEqual(150);

    // 360×800 最极端三源 DPS 女真斥候满科技摘要条 <= 150px
    await page.setViewportSize({ width: 360, height: 800 });
    await openAt(page, '/unit/448?civ=Jurchens', 'light');
    await presetBtn(page, '帝王满科技').click();
    await expect(summary).toBeVisible();
    expect((await summary.boundingBox())!.height).toBeLessThanOrEqual(150);

    // 跨文明切入不可训练态清 localStatus 且不渲染摘要条；多文明 / 单文明停用卡就近按钮与回焦
    await page.setViewportSize({ width: 1280, height: 800 });
    await openAt(page, '/unit/5/Byzantines/4/211', 'light');
    await page.locator('[data-core-tech="211"]').click();
    await page.locator('[data-core-tech="211"]').click();
    await expect(page.locator('[data-t="unit-core-status"]')).toContainText('已勾选「射手软甲」');
    await page.goto('./#/unit/5?civ=Aztecs');
    await expect(page.locator('[data-t="unit-core-config-blocked"]')).toContainText('当前文明无法训练火枪手，实时配置已停用；请先切换可训练文明。');
    await expect(page.locator('[data-t="unit-core-status"]')).toHaveText('');
    await expect(page.locator('[data-t="unit-core-live-summary"]')).toHaveCount(0);

    const cfgFix = page.locator('[data-t="unit-core-config-civ-fix"]');
    await expect(cfgFix).toHaveText('切换可用文明');
    await cfgFix.click();
    await expect(page.locator('#unitciv')).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(cfgFix).toBeFocused();
    await cfgFix.click();
    await page.locator('.cp-panel .cp-q').fill('Byzantines');
    await page.locator('.cp-panel [role="option"][data-civ="Byzantines"]').click();
    await expect(page).toHaveURL(/#\/unit\/5\?civ=Byzantines$/);
    await expect(page.locator('#unit-core-title')).toBeFocused();

    // 单文明错参停用卡一键切回并回焦 #unit-core-title
    await openAt(page, '/unit/8?civ=Franks', 'light');
    await expect(page.locator('[data-t="unit-core-config-blocked"]')).toContainText('当前文明无法训练长弓兵，实时配置已停用；可一键切回不列颠。');
    await expect(cfgFix).toHaveText('切回不列颠');
    await cfgFix.click();
    await expect(page).toHaveURL(/#\/unit\/8\?civ=Britons$/);
    await expect(page.locator('#unit-core-title')).toBeFocused();

    // 未编码满科技态点击右栏主按钮「打开科技模拟器」同步带参进入 #unit-sim，且左栏尾注使用方位中性文案
    await openAt(page, '/unit/77?civ=Byzantines', 'light');
    await presetBtn(page, '帝王满科技').click();
    await expect(page.locator('[data-t="unit-core-footer"]')).toContainText('造价卡维持目录与文明被动基准');
    const asideSim = page.locator('[data-t="unit-aside-sim"]');
    await expect(asideSim).toHaveAttribute('href', /#\/unit\/77\/Byzantines\/4\/.+\?tab=sim$/);
    await asideSim.click();
    await expect(page).toHaveURL(/#\/unit\/77\/Byzantines\/4\/.+\?tab=sim$/);
    await expect(page.locator('#sim')).toBeVisible();
    await expect(page.locator('#simage')).toHaveAttribute('data-value', '4');
    await expect(page.locator('#sim input[type="checkbox"]:checked')).toHaveCount(8);
  });

  test('invalidCombatProjection 退化为右栏单卡并恢复 .ds-aside-sticky', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    let mutated = false;
    await page.route('**/*.js', async (route) => {
      const response = await route.fetch();
      const text = await response.text();
      if (!mutated && text.includes('Knight') && /(?:"id"|id):38,/.test(text)) {
        const next = text.replace(/((?:"id"|id):38,(?:"en"|en):"Knight",[\s\S]*?(?:"atks"|atks):)\[\[[^\]]*\](?:,\[[^\]]*\])*\]/, '$1"broken"');
        if (next !== text) {
          mutated = true;
          return route.fulfill({ response, body: next });
        }
      }
      return route.fulfill({ response, body: text });
    });
    await page.goto('./#/unit/38?civ=Franks');
    await expect(page.locator('[data-t="unit-core-invalid"]')).toBeVisible();
    expect(mutated).toBe(true);
    await expect(page.locator('[data-t="unit-core-config"]')).toHaveCount(0);
    await expect(page.locator('[data-t="unit-core-live-summary"]')).toHaveCount(0);
    await expect(page.locator('aside.ds-aside .ds-aside-sticky')).toHaveCount(1);
    await expect(page.locator('aside.ds-aside [data-t="unit-aside"]')).toBeVisible();
    const pos = await page.locator('aside.ds-aside .ds-aside-sticky').evaluate((el) => getComputedStyle(el).position);
    expect(pos).toBe('sticky');
  });
});
