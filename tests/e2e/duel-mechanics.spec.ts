import { expect, expectNoHorizontalOverflow, test, type Page } from './fixtures';

async function openDetails(page: Page, selector: string) {
  const el = page.locator(selector);
  await expect(el).toBeVisible();
  if (!(await el.evaluate((n) => (n as HTMLDetailsElement).open))) await el.locator('> summary').click();
  return el;
}

test('无视护甲与目标抵抗（#1366）：烈堤司、复合弓、乌兹钢开关与冲车抵抗', async ({ page, openHash }) => {
  await openHash('/duel?a=1236.Lithuanians.4.f.&b=554.Teutons.4.f.&m=1', { ready: '#duel-res', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="ignore-armor-note-a"]')).toHaveText('A · 精锐烈堤司无视护甲：每击不扣精锐条顿骑士的近战护甲（13）。');
  await expect(page.locator('#duel-res table.duel-tab tbody tr').first().locator('td').nth(1)).toHaveText('18');
  const bd = await openDetails(page, '[data-t="damage-breakdown"]');
  await expect(bd.locator('section[aria-label="A 伤害拆解"] [data-t="damage-total-A"]')).toHaveText('18');

  // 18 vs 26：0 圣物 vs &ra=4 胜负反转
  await openHash('/duel?a=1236.Lithuanians.4.f.&b=554.Teutons.4.f.&m=n&na=18&nb=26', { ready: '#duel-res' });
  await expect(page.locator('#duel-res h2')).toContainText('B · 精锐条顿骑士 获胜');
  await openHash('/duel?a=1236.Lithuanians.4.f.&b=554.Teutons.4.f.&m=n&na=18&nb=26&ra=4', { ready: '#duel-res' });
  await expect(page.locator('#duel-res h2')).toContainText('A · 精锐烈堤司 获胜');

  // 乌兹钢开关切换伤害 18 <-> 5；中型冲车抵抗照常扣甲（16）
  await openHash('/duel?a=567.Dravidians.4.f.&b=554.Teutons.4.f.&m=1', { ready: '#duel-res' });
  await expect(page.locator('#duel-res table.duel-tab tbody tr').first().locator('td').nth(1)).toHaveText('18');
  await openDetails(page, '#duel-a details.duel-tech');
  await page.locator('#duel-a details.duel-tech label', { hasText: '乌兹钢' }).locator('input[type="checkbox"]').uncheck();
  await expect(page.locator('#duel-res table.duel-tab tbody tr').first().locator('td').nth(1)).toHaveText('5');

  await openHash('/duel?a=1236.Lithuanians.4.f.&b=422.Teutons.4.f.&m=1', { ready: '#duel-res' });
  await expect(page.locator('[data-t="ignore-armor-note-a"]')).toContainText('中型冲车抵抗无视护甲');
  await expect(page.locator('#duel-res table.duel-tab tbody tr').first().locator('td').nth(1)).toHaveText('16');
});

test('额外伤害减免（#1500）：孟加拉象兵 -25%、西西里重骑 -40% 与无视护甲共存容器', async ({ page, openHash }) => {
  await openHash('/duel?a=1134.Bengalis.4.f.&b=207.Hindustanis.4.f.&m=r&bud=3000', { ready: '#duel-res', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#duel-res h2.duel-win')).toContainText('B · 帝王骆驼兵 获胜');
  await expect(page.locator('[data-t="bdr-note-a"]')).toHaveText('A · 精锐象兵额外伤害减免 -25%：受帝王骆驼兵的骑兵额外伤害由 18 降至 13.5。');
  await expect(page.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);

  await openHash('/duel?a=283.Sicilians.4.f.&b=359.Japanese.4.f.&m=r&bud=3000', { ready: '#duel-res' });
  await expect(page.locator('[data-t="bdr-note-a"]')).toHaveText('A · 重装骑士额外伤害减免 -40%：受长戟兵的骑兵额外伤害由 32 降至 19.2。');
  const bd = await openDetails(page, '[data-t="damage-breakdown"]');
  await expect(bd.locator('section[aria-label="B 伤害拆解"] [data-t="damage-total-B"]')).toHaveText('23.2');

  // 与无视护甲同场共存
  await openHash('/duel?a=359.Dravidians.4.f.&b=283.Sicilians.4.f.&m=1', { ready: '#duel-res' });
  await expect(page.locator('#duel-res .duel-mech-notes [data-t="ignore-armor-note-a"]')).toBeVisible();
  await expect(page.locator('#duel-res .duel-mech-notes [data-t="bdr-note-b"]')).toBeVisible();
});

test('近战践踏（#1879）与远程溅射/直线穿透（#1902）：皇家卫队、瓦兰吉、扭绞机、弩炮、飞轮刃、烟火与延后隔离', async ({ page, openHash }) => {
  // 斯拉夫皇家卫队开关翻转胜负 + 瓦兰吉文德尔传承
  await openHash('/duel?a=567.Slavs.4.f.&b=567.Italians.4.f.&m=n&na=30&nb=32', { ready: '#duel-res', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#duel-res h2.duel-win')).toContainText('A · 冠军剑士 获胜');
  await expect(page.locator('[data-t="trample-note-a"]')).toContainText('来自皇家卫队');
  await openDetails(page, '#duel-a details.duel-tech');
  await page
    .locator('#duel-a label.simt')
    .filter({ has: page.getByRole('link', { name: '皇家卫队', exact: true }) })
    .locator('input')
    .uncheck();
  await expect(page.locator('#duel-res h2.duel-win')).toContainText('B · 冠军剑士 获胜');

  await openHash('/duel?a=283.Varangians.4.f.&b=569.Spanish.4.f.&m=n&na=20&nb=20', { ready: '#duel-res' });
  await expect(page.locator('[data-t="trample-note-a"]')).toContainText('来自文德尔传承');

  // 埃塞手推炮扭绞机（2D 弹道物理下 7 vs 30 为扭绞机反转临界）、凯尔特重投、不列颠战狼、罗马重弩、瞿折罗飞轮刃、意大利烟火之术
  await openHash('/duel?a=36.Ethiopians.4.f&b=492.Britons.4.f&m=n&na=7&nb=30', { ready: '#duel-res' });
  await expect(page.locator('[data-t="splash-note-a"]')).toContainText('半径 0.95 格');
  await expect(page.locator('#duel-res h2.duel-win')).toContainText('A · 手推炮 获胜');
  await openDetails(page, '#duel-a details.duel-tech');
  await page
    .locator('#duel-a label.simt')
    .filter({ has: page.getByRole('link', { name: '扭绞机', exact: true }) })
    .locator('input')
    .uncheck();
  await expect(page.locator('#duel-res h2.duel-win')).toContainText('B · 劲弩手 获胜');

  await openHash('/duel?a=588.Celts.4.f&b=492.Britons.4.f&m=n&na=5&nb=30', { ready: '#duel-res' });
  await expect(page.locator('[data-t="splash-note-a"]')).toContainText('半径 1.5 格');

  await openHash('/duel?a=331.Britons.4.f&b=492.Britons.4.f&m=n&na=5&nb=30', { ready: '#duel-res' });
  await expect(page.locator('[data-t="splash-note-a"]')).toContainText('来自战狼号');
  await expect(page.locator('[data-t="acc-boost-note-a"]')).toContainText('由 92% 提到 100%');

  await openHash('/duel?a=542.Romans.4.f&b=492.Britons.4.f&m=n&na=15&nb=30', { ready: '#duel-res' });
  await expect(page.locator('[data-t="pass-note-a"]')).toContainText('副伤按 50% 结算');

  await openHash('/duel?a=1743.Gurjaras.4.f&b=359.Japanese.4.f&m=n&na=20&nb=30', { ready: '#duel-res' });
  await expect(page.locator('[data-t="pass-note-a"]')).toContainText('副伤按 100% 结算');

  await openHash('/duel?a=5.Italians.4.f&b=359.Japanese.4.f&m=n&na=20&nb=30', { ready: '#duel-res' });
  await expect(page.locator('[data-t="pass-note-a"]')).toContainText('来自烟火之术');
  await expect(page.locator('[data-t="acc-boost-note-a"]')).toContainText('由 75% 提到 90%');

  // 延后隔离：火箭推车 1907 vs 女真掷弹兵 1911 仍走未建模黄卡；1v1 不触发副伤
  await openHash('/duel?a=1907.Koreans.4.f&b=1911.Jurchens.4.f&m=n&na=10&nb=20', { ready: '#duel-res' });
  await expect(page.locator('[data-t="pk-unmodeled-item"][data-side="a"] .pk-unm-pill')).toHaveText(['多弹丸 / 副弹丸', '额外弹矢 · 神机箭', '固有溅射伤害']);
  await openHash('/duel?a=542.Romans.4.f&b=492.Britons.4.f&m=1', { ready: '#duel-res' });
  await expect(page.locator('[data-t="pass-note-a"]')).toContainText('1v1 仅单一目标（副目标数为 0）');
});

test('海战多弹丸（#1654）、0% 准确度按每击命中（#1322）与未建模提示/蔷琵对照卡', async ({ page, openHash }) => {
  // 大帆船 3 发同型多弹丸 vs 快速喷火船（含虹吸管未建模胶囊）
  await openHash('/duel?a=2628.Spanish.4.f.&b=532.Spanish.4.f.&m=n&na=10&nb=10', { ready: '#duel-res', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="pk-proj-stat-a"]')).toHaveText('每轮 ×3');
  await expect(page.locator('#duel-res h2.duel-win')).toContainText('A · 大帆船 获胜');
  await expect(page.locator('[data-t="pk-unmodeled-item"][data-side="b"] .pk-unm-pill')).toHaveText(['充能远程攻击 · 虹吸管']);
  const bd = await openDetails(page, '[data-t="damage-breakdown"]');
  await expect(bd.locator('[data-t="damage-multi-proj-A"]')).toHaveText('单发 6 × 3 发 ');
  await expect(bd.locator('[data-t="damage-total-A"]')).toHaveText('18');

  // 5 火艨艟（准确度 0% 按每击命中估算）vs 5 箭船
  await openHash('/duel?a=1103.Britons.2..&b=539.Britons.2..&m=n&na=5&nb=5', { ready: '#duel-res' });
  await expect(page.locator('#duel-res .duel-win')).toContainText('A · 火艨艟 获胜');
  await expect(page.locator('#duel-res [data-t="pk-assume-hit"]')).toContainText('A 方火艨艟 · 按每击命中估算');

  // 蔷琵原生参考卡入口 + 零溢出
  await openHash('/duel?a=2552.Muisca.3.f.&b=38.Franks.3.f.&m=1', { ready: '#duel-res' });
  await expect(page.locator('[data-champi-preset]').first()).toBeVisible();
  await expectNoHorizontalOverflow(page);
});
