import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { pickCiv } from './helpers/civPicker';
import { pickUnitOption } from './helpers/unitOptionPicker';

const EMOJI = /\p{Extended_Pictographic}/u;

function hashParams(url: string): URLSearchParams {
  const hash = new URL(url).hash;
  const query = hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : '';
  return new URLSearchParams(query);
}

async function expectMetrics(page: Page, hits: string, game: string, real: string) {
  await expect(page.getByTestId('siege-hits')).toHaveText(hits);
  await expect(page.getByTestId('siege-game-seconds')).toHaveText(game);
  await expect(page.getByTestId('siege-real-seconds')).toHaveText(real);
}

async function expectSingleLine(locator: Locator, label: string) {
  const lines = await locator.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return new Set([...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0).map((r) => Math.round(r.top))).size;
  });
  expect(lines, label).toBeLessThanOrEqual(1);
}

test.describe('Issue 1873: 攻城拆建筑（#/siege）升级全链路验收', () => {
  test('AC-1 & R1 回归：攻守时代分离、aage=4 切回 3 无回弹、帝王兵切城堡兵自动复位 aage 且裁空提示保留', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('./#/siege?unit=1744&n=1&bldg=82&civ=Gurjaras&techs=67%2C68&bage=4');
    await expectMetrics(page, '43', '126', '74.1');
    await expect(page.getByTestId('siege-shot-damage')).toHaveText('111.9');
    expect(hashParams(page.url()).get('aage')).toBeNull();
    expect(hashParams(page.url()).get('bage')).toBe('4');

    // 切攻方帝王：aage=4 -> 117.9 / 41 击 / 120s / 70.6s
    const aageBox = page.getByTestId('siege-attacker-age');
    await aageBox.getByRole('button', { name: '帝王', exact: true }).click();
    await expectMetrics(page, '41', '120', '70.6');
    await expect(page.getByTestId('siege-shot-damage')).toHaveText('117.9');
    expect(hashParams(page.url()).get('aage')).toBe('4');
    await expect(page.getByTestId('siege-conditions')).toContainText('攻方：瞿折罗 · 帝王（城堡兵形）');
    await expect(page.getByTestId('siege-cost-tech-note')).toContainText('刹帝利仅降低单兵训练价与提升同预算可造数');

    // R1 P1-3 回归：帝王兵 36 切回城堡兵 1744 自动复位 aage=3（不滞留 &aage=4）
    await page.goto('./#/siege?unit=36&n=1&bldg=82');
    await expect(page.getByTestId('siege-attacker-age-lock')).toHaveText('仅限帝王时代');
    await pickUnitOption(page, '#siege-unit', '1744');
    await expect(aageBox.getByRole('button', { name: '城堡', exact: true })).toHaveAttribute('aria-pressed', 'true');
    expect(hashParams(page.url()).get('aage')).toBeNull();

    // R1 P1-4 回归：丹麦 1258 从 aage=4（[377, 1483]）切回 aage=3 裁空时仍渲染 siege-techs-trimmed（实际计入：无。）
    await page.goto('./#/siege?unit=1258&n=4&bldg=82&civ=Danes&techs=377%2C1483&aage=4');
    await expect(aageBox.getByRole('button', { name: '帝王', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await aageBox.getByRole('button', { name: '城堡', exact: true }).click();
    await expect(aageBox.getByRole('button', { name: '城堡', exact: true })).toHaveAttribute('aria-pressed', 'true');
    expect(hashParams(page.url()).get('aage')).toBeNull();
    expect(hashParams(page.url()).get('techs')).toBeNull();
    await expect(page.getByTestId('siege-techs-trimmed')).toHaveText('已自动移出当前攻方时代或文明不适用的科技。实际计入：无。');

    expect(errors).toEqual([]);
  });

  test('AC-2 & AC-3：波斯堡垒 7、女真 996 自愈假设、石墙防混淆、不可建保留对照表、榴弹炮 1709 与 #/unit/1709 入口', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });

    await page.setViewportSize({ width: 1280, height: 900 });

    // 波希米亚榴弹炮 1709（3 台 + 377 vs 通用 [50,51] 城堡 = 6 击 / 32.5s / 19.1s）
    await page.goto('./#/siege?unit=1709&n=3&bldg=82&civ=Bohemians&armor=50%2C51&techs=377');
    await expectMetrics(page, '6', '32.5', '19.1');
    await expect(page.locator('.siege-civ-note')).toContainText('榴弹炮为波希米亚独有帝王升级');

    // 波斯守方城堡 + 围墙 + 堡垒（1 榴弹炮 = 254.5 / 28 击 / 175.5s）
    await page.getByLabel('数量', { exact: true }).fill('1');
    await pickCiv(page, '#siege-defender-civ', 'Persians');
    const defTechs = page.getByTestId('siege-defender-techs');
    await expect(defTechs).toContainText('城堡科技');
    await defTechs.getByRole('checkbox', { name: /围墙/ }).check();
    await defTechs.getByRole('checkbox', { name: /堡垒/ }).check();
    await expectMetrics(page, '28', '175.5', '103.2');
    await expect(page.getByTestId('siege-shot-damage')).toHaveText('254.5');
    await expect(page.getByTestId('siege-bdr-note')).toContainText('波斯堡垒生效');

    // R1 P1-4 回归：波斯城堡 [50,51,379,7] 切石墙 117 裁空时渲染 siege-armor-trimmed 且绝无围墙选项
    await page.getByLabel('目标建筑', { exact: true }).selectOption('117');
    await expect(defTechs.getByRole('checkbox', { name: /围墙/ })).toHaveCount(0);
    await expect(defTechs).toContainText('石墙不适用石工术、建筑学，且「围墙」为城堡／城楼生命科技，不作用于石墙建筑。');
    await expect(page.getByTestId('siege-armor-trimmed')).toHaveText('已自动移出当前守方或建筑不适用的防御科技。实际计入：无。');

    // 不可建停算（库曼 + 石墙）：显示 unbuildable 且保留 SiegeCompareTable 可点选其余建筑
    await pickCiv(page, '#siege-defender-civ', 'Cumans');
    await expect(page.getByTestId('siege-unverified')).toHaveAttribute('data-state', 'unbuildable');
    await expect(page.getByTestId('siege-unverified')).toContainText('该守方文明无法建造此建筑');
    await expect(page.getByTestId('siege-compare')).toBeVisible();
    await expect(page.getByTestId('siege-compare').getByRole('row', { name: /石墙/ })).toContainText('该守方不可建造');

    // 非波希米亚不可训练 1709
    await pickCiv(page, '#siege-civ', 'Franks');
    await expect(page.getByTestId('siege-unverified')).toHaveAttribute('data-state', 'untrainable');

    // 女真 996 强化堡垒：1 台魏牵引抛石机含化学 = 42 轮 / 451s / 265.3s + 连续自愈假设条
    await page.goto('./#/siege?unit=1942&n=1&bldg=82&civ=Wei&dciv=Jurchens&armor=50%2C51%2C379%2C996&techs=47');
    await expectMetrics(page, '42', '451', '265.3');
    await expect(page.getByTestId('siege-regen-interval')).toHaveText('+91.67 HP');
    await expect(page.getByTestId('siege-regen-note')).toContainText('自愈假设：按连续自愈 500 HP/游戏分');
    await expect(page.getByTestId('siege-regen-note')).toContainText('关闭强化堡垒为 28 轮 · 297 秒');

    // #/unit/1709 自动开放「算拆建筑」入口
    await page.goto('./#/unit/1709');
    const entry = page.getByTestId('unit-siege-entry');
    await expect(entry).toBeVisible();
    await entry.click();
    await expect(page).toHaveURL(/#\/siege\?unit=1709/);

    expect(errors).toEqual([]);
  });

  test('AC-4 & AC-5：同预算 1600 横向对照、1439 到 1440 断点、点行原子同步含 835 与分享复现、非法草稿与空筛选', async ({ page, context }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('./#/siege?unit=36&n=4&bldg=82&armor=50%2C51');
    const budgetSec = page.getByTestId('siege-budget-compare');
    await expect(budgetSec).toBeVisible();

    // 默认 1600：意大利 & 达罗毗荼手推炮 39s 并列
    const itRow = budgetSec.locator('[data-testid="sbg-row"][data-unit-id="36"][data-rep-civ="Italians"]');
    const drRow = budgetSec.locator('[data-testid="sbg-row"][data-unit-id="36"][data-rep-civ="Dravidians"]');
    await expect(itRow).toContainText('39 秒');
    await expect(itRow).toContainText('并列');
    await expect(drRow).toContainText('39 秒');
    await expect(drRow).toContainText('并列');

    // 1439 -> 1440 断点跳变（3 台 52 秒 -> 4 台 39 秒）
    const budgetInput = page.getByLabel('训练预算', { exact: true });
    await budgetInput.fill('1439');
    await expect(itRow).toContainText('52 秒');
    await budgetInput.fill('1440');
    await expect(itRow).toContainText('39 秒');
    await budgetSec.getByRole('button', { name: '1600', exact: true }).click();
    expect(hashParams(page.url()).get('budget')).toBeNull();

    // 非法预算草稿 150：仅暂停下方对照重算，不阻断上方主面板；点快捷档恢复
    await budgetInput.fill('150');
    await expect(page.getByTestId('sbg-budget-error')).toBeVisible();
    await expect(page.getByTestId('sbg-paused')).toBeVisible();
    await expect(page.getByTestId('siege-result')).toBeVisible();
    await budgetSec.getByRole('button', { name: '1600', exact: true }).click();
    await expect(page.getByTestId('sbg-budget-error')).toHaveCount(0);

    // 点「瞿折罗 8 头攻城象」行：原子同步主面板含 835 刹帝利（6 轮 / 15s / 8.8s）且新标签复现
    const gurjRow = budgetSec.locator('[data-testid="sbg-row"][data-unit-id="1746"][data-rep-civ="Gurjaras"]');
    await gurjRow.getByRole('button').click();
    await expectMetrics(page, '6', '15', '8.8');
    expect(hashParams(page.url()).get('unit')).toBe('1746');
    expect(hashParams(page.url()).get('n')).toBe('8');
    expect(hashParams(page.url()).get('civ')).toBe('Gurjaras');
    expect(hashParams(page.url()).get('techs')).toBe('67,68,835');
    await expect(page.getByTestId('sbg-status')).toContainText('已载入主面板');

    const reopened = await context.newPage();
    await reopened.goto(`./${new URL(page.url()).hash}`);
    await expectMetrics(reopened, '6', '15', '8.8');
    await expect(reopened.getByTestId('siege-attacker-techs').getByRole('checkbox', { name: /刹帝利/ })).toBeChecked();
    await reopened.close();

    // 城堡视图：280 轻型投石车置底未核实区；全表零 440
    await budgetSec.getByTestId('sbg-era-view').getByRole('button', { name: '城堡时代', exact: true }).click();
    await expect(page.getByTestId('sbg-zone-unverified')).toContainText('轻型投石车');
    await expect(budgetSec.locator('[data-unit-id="440"]')).toHaveCount(0);

    // 不列颠帝王 onlyCurrentCiv && castleFreeOnly -> sbg-empty-filter
    await budgetSec
      .getByTestId('sbg-era-view')
      .getByRole('button', { name: /帝王主力/ })
      .click();
    await pickCiv(page, '#siege-civ', 'Britons');
    await page.getByTestId('sbg-only-civ').click();
    await page.getByTestId('sbg-castle-free').click();
    await expect(page.getByTestId('sbg-empty-filter')).toBeVisible();
    await expect(page.getByTestId('sbg-zone-untrainable')).toBeVisible();

    // 440 旧链回退 1258
    await page.goto('./#/siege?unit=440&n=1&bldg=117');
    await expect(page.locator('#siege-unit')).toHaveAttribute('data-value', '1258');

    expect(errors).toEqual([]);
  });

  for (const [width, theme, query] of [
    [1280, 'light', './#/siege?unit=1709&n=3&bldg=82&civ=Bohemians&armor=50%2C51&techs=377'],
    [1280, 'dark', './#/siege?unit=1942&n=1&bldg=82&civ=Wei&dciv=Jurchens&armor=50%2C51%2C379%2C996&techs=47'],
    [768, 'light', './#/siege?unit=36&n=1&bldg=82&civ=Bohemians&dciv=Persians&armor=50%2C51%2C379%2C7&techs=377'],
    [390, 'dark', './#/siege?unit=1746&n=8&bldg=82&civ=Gurjaras&armor=50%2C51&techs=67%2C68%2C835'],
    [360, 'light', './#/siege?unit=1744&n=1&bldg=82&civ=Gurjaras&techs=67%2C68&aage=4&bage=4'],
    [360, 'dark', './#/siege?unit=1709&n=1&bldg=82&civ=Bohemians&dciv=Persians&armor=50%2C51%2C379%2C7&techs=377'],
  ] as const) {
    test(`AC-6：布局/数字不折行/热区 >=44/无障碍 @${width} ${theme}`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
      });

      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);
      await page.goto(query);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const root = page.getByTestId('siege-page');
      await expect(page.getByTestId('siege-result')).toBeVisible();
      await expect(page.getByTestId('siege-budget-compare')).toBeVisible();

      // 720 断点验证：>720 显示表格，<=720 显示卡片
      if (width > 720) {
        await expect(page.getByTestId('sbg-table')).toBeVisible();
        await expect(page.getByTestId('sbg-cards')).toBeHidden();
      } else {
        await expect(page.getByTestId('sbg-cards')).toBeVisible();
        await expect(page.getByTestId('sbg-table')).toBeHidden();
      }

      // 零横向溢出
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

      // 零 emoji，全部 SVG 为 Lucide
      expect(await root.innerText()).not.toMatch(EMOJI);
      const icons = root.locator('svg');
      const iconCount = await icons.count();
      expect(iconCount).toBeGreaterThan(0);
      for (let i = 0; i < iconCount; i++) await expect(icons.nth(i)).toHaveClass(/lucide/);

      // 所有可见 .num:not(input) 与 .nw 单行不折行
      for (const sel of ['.num:not(input)', '.nw'] as const) {
        const nodes = root.locator(`${sel}:visible`);
        const count = await nodes.count();
        expect(count).toBeGreaterThan(0);
        for (let i = 0; i < count; i++) await expectSingleLine(nodes.nth(i), `${sel}[${i}]`);
      }

      // 同预算工具栏按钮高度 >= 44px
      const sbgBtns = await page
        .getByTestId('siege-budget-compare')
        .locator('.sbg-toolbar button:visible')
        .evaluateAll((els) => els.map((el) => ({ text: (el.textContent ?? '').trim(), h: el.getBoundingClientRect().height })));
      for (const b of sbgBtns) expect(b.h, b.text).toBeGreaterThanOrEqual(44);

      const violations = (await new AxeBuilder({ page }).include('[data-testid="siege-page"]').withTags(['wcag2a', 'wcag2aa']).analyze()).violations;
      expect(violations).toEqual([]);
      expect(errors).toEqual([]);
    });
  }

  test('R2 回归（P1-1）：740px 过渡宽正常显示非空 6 列表、720px 无缝切换默认折叠前 5 卡并可展开全部 27 卡，无空白断层', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });

    await page.setViewportSize({ width: 740, height: 900 });
    await page.goto('./#/siege?unit=36&n=4&bldg=82&armor=50%2C51');
    await expect(page.getByTestId('siege-budget-compare')).toBeVisible();
    const table = page.getByTestId('sbg-table');
    await expect(table).toBeVisible();
    await expect(table.locator('[data-testid="sbg-row"]')).toHaveCount(27);
    await expect(page.getByTestId('sbg-cards')).toHaveCount(0);
    await expect(page.getByTestId('sbg-fold-toggle')).toHaveCount(0);
    const tableBox = await table.boundingBox();
    expect(tableBox?.height ?? 0).toBeGreaterThan(200);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    // 缩至 720px：立即切换为默认折叠前 5 张单列卡片，点击展开后显示全部 27 张
    await page.setViewportSize({ width: 720, height: 900 });
    const cards = page.getByTestId('sbg-cards');
    await expect(cards).toBeVisible();
    await expect(cards.locator('[data-testid="sbg-card"]')).toHaveCount(5);
    await expect(page.getByTestId('sbg-table')).toHaveCount(0);
    const toggle = page.getByTestId('sbg-fold-toggle');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await toggle.click();
    await expect(cards.locator('[data-testid="sbg-card"]')).toHaveCount(27);
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const cardsBox = await cards.boundingBox();
    expect(cardsBox?.height ?? 0).toBeGreaterThan(200);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    expect(errors).toEqual([]);
  });

  test('R2 回归（P1-2 & P2-3）：360px 下女真 500 HP/分、8.33 HP/秒、波斯 25% 与石墙 1800 HP 严格单行不折行', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });

    const expectStrictSingleLineToken = async (locator: Locator, label: string) => {
      await expect(locator, label).toBeVisible();
      const rectCount = await locator.evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0).length;
      });
      expect(rectCount, `${label} clientRects`).toBe(1);
      await expectSingleLine(locator, label);
    };

    await page.setViewportSize({ width: 360, height: 900 });

    // 女真强化堡垒 996：预算目标胶囊 500 HP/分 + 守方独科说明 500 HP 与 8.33 HP/秒
    await page.goto('./#/siege?unit=1942&n=1&bldg=82&civ=Wei&dciv=Jurchens&armor=50%2C51%2C379%2C996&techs=47');
    await expect(page.getByTestId('siege-budget-compare')).toBeVisible();
    await expectStrictSingleLineToken(page.getByTestId('sbg-target-pill').locator('.num.nw', { hasText: '500 HP/分' }), 'sbg-target-pill 500 HP/分');
    await expectStrictSingleLineToken(page.getByTestId('siege-defender-techs').locator('.num.nw', { hasText: '500 HP' }).first(), 'defender-techs 500 HP');
    await expectStrictSingleLineToken(page.getByTestId('siege-defender-techs').locator('.num.nw', { hasText: '8.33 HP/秒' }), 'defender-techs 8.33 HP/秒');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const violations = (await new AxeBuilder({ page }).include('[data-testid="siege-page"]').withTags(['wcag2a', 'wcag2aa']).analyze()).violations;
    expect(violations).toEqual([]);

    // 波斯堡垒 7：预算目标胶囊与守方独科说明 25%
    await page.goto('./#/siege?unit=1709&n=1&bldg=82&civ=Bohemians&dciv=Persians&armor=50%2C51%2C379%2C7&techs=377');
    await expect(page.getByTestId('siege-budget-compare')).toBeVisible();
    await expectStrictSingleLineToken(page.getByTestId('sbg-target-pill').locator('.num.nw', { hasText: '25%' }), 'sbg-target-pill 25%');
    await expectStrictSingleLineToken(page.getByTestId('siege-defender-techs').locator('.num.nw', { hasText: '25%' }), 'defender-techs 25%');

    // 中国长城 462 + 石墙 117：+30% 与跨时代说明 1080 HP / 1800 HP
    await page.goto('./#/siege?unit=1258&n=1&bldg=117&dciv=Chinese&armor=462');
    await expectStrictSingleLineToken(page.getByTestId('siege-defender-techs').locator('.num.nw', { hasText: '+30%' }), 'defender-techs +30%');
    await expectStrictSingleLineToken(page.getByTestId('siege-target-age-note').locator('.num.nw', { hasText: '1080 HP' }), 'target-age-note 1080 HP');
    await expectStrictSingleLineToken(page.getByTestId('siege-target-age-note').locator('.num.nw', { hasText: '1800 HP' }), 'target-age-note 1800 HP');

    expect(errors).toEqual([]);
  });
});
