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
    await expect(page.locator('#unit-core .ud-portrait-ages.agep-inline')).toBeVisible();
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
    await page.locator('#unit-core [data-age="3"]').click();
    await expect(page).toHaveURL(/#\/unit\/8\/Britons\/3\//);
    await expect(page.locator('[data-t="unit-core-status"]')).toContainText('已切至城堡时代，自动移出高时代科技');

    await openAt(page, '/unit/77?civ=Byzantines', 'light');
    await page.locator('#unit-core [data-age="4"]').click();
    await expect(presetBtn(page, '文明加成')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('[data-t="unit-core-status"]')).toContainText('已切至帝王时代（文明加成 · 0 项手选科技）');
    // P2-1：文明加成切帝王后回基础属性，视觉时代回到自然时代城堡，点锻造与视觉时代一致
    await presetBtn(page, '基础属性').click();
    await expect(page.locator('#unit-core [data-age="3"]')).toHaveAttribute('aria-checked', 'true');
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

    // 三宽 × 双主题：零横向溢出、SVG text >= 12px、热区 >= 44×44、.nw 零折行与 Axe WCAG 2A/2AA
    for (const [width, height] of [
      [1280, 800],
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
        const smallBtns = await page.locator('#unit-core button').evaluateAll((els) =>
          els
            .filter((el) => {
              const r = el.getBoundingClientRect();
              const s = getComputedStyle(el);
              return r.width > 0 && r.height > 0 && s.display !== 'none' && (r.width < 43.5 || r.height < 43.5);
            })
            .map((el) => el.textContent?.trim()),
        );
        expect(smallBtns, `${width}/${theme} targets`).toEqual([]);
        const axe = await new AxeBuilder({ page }).include('#unit-core').withTags(['wcag2a', 'wcag2aa']).analyze();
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
