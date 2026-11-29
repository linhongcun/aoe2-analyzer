/**
 * Issue 1494：单位各文明满科技对照已建模护甲类（龙脉 574）与克制伤害加成 E2E 验证。
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

function trackErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  return errors;
}

async function open(page: Page, hash: string, width: number, height: number, theme: 'light' | 'dark' = 'light') {
  await page.setViewportSize({ width, height });
  if (!page.url().startsWith('http')) {
    await page.goto(`./#${hash}`);
  }
  await page.evaluate((mode) => {
    window.localStorage.setItem('aoe2-theme', mode);
    document.documentElement.setAttribute('data-theme', mode);
  }, theme);
  await page.goto('about:blank');
  await page.goto(`./#${hash}`);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await expect(page.locator('#unit h1')).toBeVisible();
  await expect(page.locator('#unit-civ-rank .ucr-notes')).toBeVisible();
}

async function expandAllRows(sec: Locator) {
  const more = sec.locator('.ucr-more-btn');
  if (await more.count()) await more.click();
}

async function expectLayoutAndA11y(page: Page, sec: Locator, label: string, checkTouch = false) {
  const audit = await page.evaluate(
    ({ checkTouchTargets }) => {
      const root = document.getElementById('unit-civ-rank');
      if (!root) return null;
      const scrollW = document.documentElement.scrollWidth;
      const innerW = window.innerWidth;

      const wrappedNums: string[] = [];
      for (const el of root.querySelectorAll<HTMLElement>('.num.nw')) {
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        const tops = new Set(
          Array.from(el.getClientRects())
            .filter((r) => r.width > 0)
            .map((r) => Math.round(r.top)),
        );
        if (tops.size > 1) wrappedNums.push((el.textContent ?? '').trim());
      }

      const badSegs: string[] = [];
      for (const tag of root.querySelectorAll<HTMLElement>('.ucr-tag.is-modeled')) {
        const tagRect = tag.getBoundingClientRect();
        if (tagRect.width === 0 || tagRect.height === 0) continue;
        const td = tag.closest('td');
        const tdRight = td ? td.getBoundingClientRect().right : tagRect.right;
        if (tagRect.right > tdRight + 0.5) badSegs.push(`tag-overflow:${(tag.textContent ?? '').trim()}`);
        for (const seg of tag.querySelectorAll<HTMLElement>(':scope > .nw')) {
          const text = (seg.textContent ?? '').trim();
          if (text.startsWith('·') || text.startsWith('、')) badSegs.push(`leading-punct:${text}`);
          const rects = Array.from(seg.getClientRects()).filter((r) => r.width > 0);
          const tops = new Set(rects.map((r) => Math.round(r.top)));
          if (tops.size > 1) badSegs.push(`seg-wrap:${text}`);
          const sr = seg.getBoundingClientRect();
          if (sr.right > tagRect.right + 0.5) badSegs.push(`seg-overflow:${text}`);
        }
      }

      const smallTargets: string[] = [];
      if (checkTouchTargets) {
        for (const btn of root.querySelectorAll<HTMLElement>('.ucr-sel-btn, .ucr-exp-btn, .ucr-ms-dir, #ucr-sort-select, .ucr-dl-sim')) {
          const r = btn.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) continue;
          if (r.width < 43.5 || r.height < 43.5) smallTargets.push(`${btn.className}:${Math.round(r.width)}x${Math.round(r.height)}`);
        }
      }

      return { scrollW, innerW, wrappedNums, badSegs, smallTargets };
    },
    { checkTouchTargets: checkTouch },
  );

  expect(audit, `${label} section found`).not.toBeNull();
  expect(audit!.scrollW, `${label} 横向溢出`).toBeLessThanOrEqual(audit!.innerW);
  expect(audit!.wrappedNums, `${label} .num.nw 折行`).toEqual([]);
  expect(audit!.badSegs, `${label} .ucr-tag.is-modeled 分段越界/折行/行首标点`).toEqual([]);
  if (checkTouch) expect(audit!.smallTargets, `${label} 触控区 < 44px`).toEqual([]);

  const axe = (await new AxeBuilder({ page }).include('#unit-civ-rank').withRules(['color-contrast']).analyze()).violations;
  expect(axe, `${label} color-contrast 违规`).toEqual([]);
}

test('Issue 1494 桌面 1280（浅/深双主题）：330/329 龙脉、567/1134/542/283 五类标签与注脚顺序、569/875 反例隔离', async ({ page }) => {
  test.setTimeout(60000);
  const errors = trackErrors(page);

  // 1. 330 重装骆驼兵（浅色）：龙脉 574 + 瞿折罗 +39.9% + 印度斯坦 +2 + 双条件注脚 + 11 列零变动
  await open(page, '/unit/330?civ=Ethiopians', 1280, 900, 'light');
  const s330 = page.locator('#unit-civ-rank');
  await expandAllRows(s330);
  const eth330 = s330.locator('tr[data-civ="Ethiopians"]');
  const ethTag = eth330.locator('[data-t="ucr-modeled-tag"]');
  await expect(ethTag).toHaveText('骑乘减伤 +3 · 龙脉');
  await expect(ethTag).toHaveAttribute('title', '龙脉：护甲类别「骑乘减伤」+3（受带此攻击的骑乘单位命中时伤害 -3，已计入模拟器与单位 PK）');
  await expect(eth330.locator('td.ucr-num-cell').nth(0)).toHaveText('120');
  await expect(eth330.locator('td.ucr-num-cell').nth(1)).toHaveText('11');
  await expect(s330.locator('tr[data-civ="Gurjaras"] [data-t="ucr-modeled-tag"]')).toHaveText('克制伤害 +39.9%');
  await expect(s330.locator('tr[data-civ="Hindustanis"] [data-t="ucr-modeled-tag"]')).toHaveText('对标准建筑 +2');
  await expect(s330.locator('tr[data-civ="Persians"] [data-t="ucr-modeled-tag"]')).toHaveCount(0);
  await expect(s330.locator('[data-t="ucr-modeled-note"]')).toBeVisible();
  await expect(s330.locator('[data-t="ucr-armc-note"]')).toContainText('「骑乘减伤」基础护甲为 -3');
  await expectLayoutAndA11y(page, s330, '330@1280-light');

  // 2. 329 骆驼兵切城堡时代：瞿折罗 +33.2% + 埃塞俄比亚龙脉 + armc 注脚保留
  await open(page, '/unit/329', 1280, 900, 'light');
  const s329 = page.locator('#unit-civ-rank');
  await s329.getByRole('radio', { name: '城堡时代' }).click();
  await expandAllRows(s329);
  await expect(s329.locator('tr[data-civ="Gurjaras"] [data-t="ucr-modeled-tag"]')).toHaveText('克制伤害 +33.2%');
  await expect(s329.locator('tr[data-civ="Ethiopians"] [data-t="ucr-modeled-tag"]')).toHaveText('骑乘减伤 +3 · 龙脉');
  await expect(s329.locator('[data-t="ucr-armc-note"]')).toBeVisible();

  // 3. 567 冠军剑士（浅色）：维京/哥特/达罗毗荼实底绿/契丹绿灰并存/西西里 BDR/斯拉夫灰底/法兰克零标签
  await open(page, '/unit/567', 1280, 900, 'light');
  const s567 = page.locator('#unit-civ-rank');
  await expandAllRows(s567);
  await expect(s567.locator('tr[data-civ="Vikings"] [data-t="ucr-modeled-tag"]')).toHaveText('对骑兵 +5、对骆驼 +4 · 酋长');
  await expect(s567.locator('tr[data-civ="Goths"] [data-t="ucr-modeled-tag"]')).toHaveText('对标准建筑 +3');
  await expect(s567.locator('tr[data-civ="Dravidians"] [data-t="ucr-modeled-tag"]')).toHaveText('无视护甲 · 乌兹钢（已计入）');
  const khi567 = s567.locator('tr[data-civ="Khitans"]');
  await expect(khi567.locator('[data-t="ucr-modeled-tag"]')).toHaveText('对弓手 +2');
  await expect(khi567.locator('.ucr-tag.is-mech')).toHaveText('未计入：近战伤害反弹 · 札甲');
  const khiOrderOk = await khi567.locator('.ucr-civ-tags').evaluate((el) => {
    const kids = Array.from(el.children);
    const mIdx = kids.findIndex((c) => c.getAttribute('data-t') === 'ucr-modeled-tag');
    const uIdx = kids.findIndex((c) => c.classList.contains('is-mech'));
    return mIdx >= 0 && uIdx > mIdx;
  });
  expect(khiOrderOk).toBe(true);
  await expect(s567.locator('tr[data-civ="Sicilians"] [data-t="ucr-bdr-tag"]')).toHaveText('额外伤害减免 -40%（已计入）');
  await expect(s567.locator('tr[data-civ="Slavs"] [data-t="ucr-modeled-tag"]')).toHaveCount(0);
  await expect(s567.locator('tr[data-civ="Franks"] [data-t="ucr-modeled-tag"]')).toHaveCount(0);
  await expect(s567.locator('[data-t="ucr-modeled-note"]')).toBeVisible();
  await expect(s567.locator('[data-t="ucr-armc-note"]')).toHaveCount(0);

  // 4. 1134 精锐象兵（深色）：孟加拉双实底绿标签（BDR + 对掷矛手 +2）且无灰底额外伤害减免；缅甸曼尼普尔马
  await open(page, '/unit/1134', 1280, 900, 'dark');
  const s1134 = page.locator('#unit-civ-rank');
  const ben1134 = s1134.locator('tr[data-civ="Bengalis"]');
  await expect(ben1134.locator('[data-t="ucr-bdr-tag"]')).toHaveText('额外伤害减免 -25%（已计入）');
  await expect(ben1134.locator('[data-t="ucr-modeled-tag"]')).toHaveText('对掷矛手 +2');
  await expect(ben1134.locator('.ucr-tag.is-mech')).toHaveCount(0);
  await expect(s1134.locator('tr[data-civ="Burmese"] [data-t="ucr-modeled-tag"]')).toHaveText('对弓手 +4 · 曼尼普尔马');
  await expectLayoutAndA11y(page, s1134, '1134@1280-dark');

  // 5. 542 重型弩炮（浅色）：中国 3 类子集 + 丹麦单目标
  await open(page, '/unit/542', 1280, 900, 'light');
  const s542 = page.locator('#unit-civ-rank');
  await expandAllRows(s542);
  // issue 1697 起：兼有常规面板命中的火箭术改在独特科技明细内披露，不再重复出绿标签；纯机制的丹麦来源仍保留原标签。
  await expect(s542.locator('tr[data-civ="Chinese"] [data-t="ucr-modeled-tag"]')).toHaveCount(0);
  await expect(s542.locator('tr[data-civ="Chinese"] [data-t="ucr-utech-btn"]')).toContainText('火箭术');
  await expect(s542.locator('tr[data-civ="Danes"] [data-t="ucr-modeled-tag"]')).toHaveText('对所有建筑 +40% · 北方人之怒');

  // 6. 283 重装骑士（深色选中 + 按文明排序）：五类标签同表 + 注脚严格顺序 miss → filter → bdr → modeled → relic(last)
  await open(page, '/unit/283', 1280, 900, 'dark');
  const s283 = page.locator('#unit-civ-rank');
  await expandAllRows(s283);
  await s283.locator('tr[data-civ="Sicilians"] .ucr-sel-btn').click();
  await s283.locator('tr[data-civ="Persians"] .ucr-sel-btn').click();
  await s283.locator('button.ucr-sort.is-civ').click();
  await expect(s283.locator('tr[data-civ="Burgundians"] .ucr-tag.is-early')).toBeVisible();
  await expect(s283.locator('tr[data-civ="Lithuanians"] [data-t="ucr-relic-tag"]')).toBeVisible();
  await expect(s283.locator('tr[data-civ="Persians"] [data-t="ucr-modeled-tag"]')).toHaveText('对弓手 +2');
  await expect(s283.locator('tr[data-civ="Varangians"] [data-t="ucr-modeled-tag"]')).toHaveText('对步兵 +1');
  const noteOrder = await s283.locator('.ucr-notes > li').evaluateAll((els) => ({
    miss: els.findIndex((e) => (e.textContent ?? '').startsWith('「缺」')),
    filter: els.findIndex((e) => e.getAttribute('data-t') === 'ucr-tech-filter-note'),
    bdr: els.findIndex((e) => e.getAttribute('data-t') === 'ucr-bdr-note'),
    modeled: els.findIndex((e) => e.getAttribute('data-t') === 'ucr-modeled-note'),
    relic: els.findIndex((e) => e.getAttribute('data-t') === 'ucr-relic-note'),
    last: els.at(-1)?.getAttribute('data-t'),
  }));
  expect(noteOrder.miss).toBeGreaterThanOrEqual(0);
  expect(noteOrder.filter).toBe(noteOrder.miss + 1);
  expect(noteOrder.filter).toBeLessThan(noteOrder.bdr);
  expect(noteOrder.bdr).toBeLessThan(noteOrder.modeled);
  expect(noteOrder.modeled).toBeLessThan(noteOrder.relic);
  expect(noteOrder.last).toBe('ucr-relic-note');
  await expectLayoutAndA11y(page, s283, '283@1280-dark-selected-sorted');

  // 7. 反例隔离：569 游侠（无 modeled 标签/注脚）与 875 精锐骑象射手（瞿折罗零新增标签）
  await open(page, '/unit/569', 1280, 900, 'light');
  await expect(page.locator('#unit-civ-rank [data-t="ucr-modeled-tag"]')).toHaveCount(0);
  await expect(page.locator('#unit-civ-rank [data-t="ucr-modeled-note"]')).toHaveCount(0);
  await expect(page.locator('#unit-civ-rank [data-t="ucr-armc-note"]')).toHaveCount(0);

  await open(page, '/unit/875', 1280, 900, 'light');
  await expect(page.locator('#unit-civ-rank tr[data-civ="Gurjaras"] [data-t="ucr-modeled-tag"]')).toHaveCount(0);
  await expect(page.locator('#unit-civ-rank tr[data-civ="Bengalis"] [data-t="ucr-bdr-tag"]')).toHaveText('额外伤害减免 -25%（已计入）');

  expect(errors).toEqual([]);
});

test('Issue 1494 窄屏 390 深色（474 日本正负成对）与 360 浅色（330 龙脉选中展开、440 丹麦最坏长标签）：零溢出、零折行、44×44 触控与 Axe 0 违规', async ({
  page,
}) => {
  test.setTimeout(60000);
  const errors = trackErrors(page);

  // 1. 390px 深色：474 重装骑射手，日本正负成对标签 + 手风琴 .ucr-detail-mech
  await open(page, '/unit/474', 390, 844, 'dark');
  const s474 = page.locator('#unit-civ-rank');
  await s474.locator('#ucr-search').fill('日本');
  const jp474 = s474.locator('tr[data-civ="Japanese"]');
  await expect(jp474.locator('[data-t="ucr-modeled-tag"]')).toHaveText('对弓手 +2、对掷矛手 -2');
  await jp474.locator('.ucr-exp-btn').click();
  const jpDetail = s474.locator('tr[data-civ-detail="Japanese"]');
  await expect(jpDetail.locator('[data-t="ucr-detail-mech"]')).toBeVisible();
  await expect(jpDetail.locator('[data-t="ucr-detail-mech"]')).toContainText('对弓手 +2、对掷矛手 -2');
  await expectLayoutAndA11y(page, s474, '474@390-dark', true);

  // 2. 360px 浅色：330 重装骆驼兵，选中 A/B + 展开埃塞俄比亚手风琴明细 + armc 注脚
  await open(page, '/unit/330?civ=Ethiopians', 360, 800, 'light');
  const s330 = page.locator('#unit-civ-rank');
  await expandAllRows(s330);
  await s330.locator('tr[data-civ="Ethiopians"] .ucr-sel-btn').click();
  await s330.locator('tr[data-civ="Gurjaras"] .ucr-sel-btn').click();
  await s330.locator('tr[data-civ="Ethiopians"] .ucr-exp-btn').click();
  const ethDetail = s330.locator('tr[data-civ-detail="Ethiopians"]');
  await expect(ethDetail.locator('[data-t="ucr-detail-mech"]')).toContainText('护甲类别「骑乘减伤」+3');
  await expect(s330.locator('[data-t="ucr-armc-note"]')).toBeVisible();
  await expectLayoutAndA11y(page, s330, '330@360-light-expanded', true);

  // 3. 360px 浅色：440 爆破兵，丹麦 3 类含斜杠最坏长标签分段不溢出 + 展开明细
  await open(page, '/unit/440', 360, 800, 'light');
  const s440 = page.locator('#unit-civ-rank');
  await s440.locator('#ucr-search').fill('丹麦');
  const dane440 = s440.locator('tr[data-civ="Danes"]');
  await expect(dane440.locator('[data-t="ucr-modeled-tag"]')).toHaveText('对城堡、所有建筑、城墙/城门 +40% · 北方人之怒');
  await dane440.locator('.ucr-exp-btn').click();
  await expect(s440.locator('tr[data-civ-detail="Danes"] [data-t="ucr-detail-mech"]')).toContainText('北方人之怒：对城堡、所有建筑、城墙/城门克制伤害 +40%');
  await expectLayoutAndA11y(page, s440, '440@360-light-expanded', true);

  expect(errors).toEqual([]);
});
