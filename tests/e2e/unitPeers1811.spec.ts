import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

async function openUnit(page: Page, id: number, width = 1280, theme: 'light' | 'dark' = 'light') {
  await page.setViewportSize({ width, height: width <= 430 ? 844 : 900 });
  await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);
  await page.goto(`./#/unit/${id}`);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await expect(page.locator('#unit h1')).toBeVisible();
}

async function expectNoPageOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
}

async function expectPeerHeadersContained(page: Page) {
  const result = await page.locator('#unit-peers').evaluate((root) => {
    const wrap = root.querySelector<HTMLElement>('.upeers-table-wrap');
    const violations: string[] = [];
    const overlapViolations: string[] = [];
    const heads = Array.from(root.querySelectorAll<HTMLElement>('th.upeers-unit-head'));
    heads.forEach((head, columnIndex) => {
      const headRect = head.getBoundingClientRect();
      const nextRect = heads[columnIndex + 1]?.getBoundingClientRect();
      head.querySelectorAll<HTMLElement>('.upeers-head-meta, .upeers-civs').forEach((element) => {
        const rect = element.getBoundingClientRect();
        if (rect.left < headRect.left - 1 || rect.right > headRect.right + 1) {
          violations.push(`${columnIndex}:${element.className}:${Math.round(rect.right - headRect.right)}`);
        }
        if (nextRect && rect.right > nextRect.left + 1) {
          overlapViolations.push(`${columnIndex}:${element.className}:${Math.round(rect.right - nextRect.left)}`);
        }
      });
    });
    return {
      wrapContained: wrap ? wrap.scrollWidth <= wrap.clientWidth + 1 : false,
      violations,
      overlapViolations,
    };
  });
  expect(result.wrapContained).toBe(true);
  expect(result.violations).toEqual([]);
  expect(result.overlapViolations).toEqual([]);
}

async function expectReadableMetrics(page: Page) {
  const result = await page.locator('#unit-peers').evaluate((root) => {
    const interactive = Array.from(root.querySelectorAll<HTMLElement>('a, button'));
    const sizes = interactive.map((el) => {
      const rect = el.getBoundingClientRect();
      return { width: rect.width, height: rect.height };
    });
    const texts = Array.from(root.querySelectorAll<HTMLElement>('*')).filter((el) => (el.textContent ?? '').trim() && el.children.length === 0);
    const minFont = Math.min(...texts.map((el) => parseFloat(getComputedStyle(el).fontSize)));
    const nowrapBad = Array.from(root.querySelectorAll<HTMLElement>('.num, .nw')).filter((el) => {
      const style = getComputedStyle(el);
      return el.getBoundingClientRect().height > parseFloat(style.lineHeight) * 1.8 + 2;
    }).length;
    return {
      interactive: interactive.length,
      minWidth: Math.min(...sizes.map((item) => item.width)),
      minHeight: Math.min(...sizes.map((item) => item.height)),
      minFont,
      nowrapBad,
    };
  });
  expect(result.interactive).toBeGreaterThan(0);
  expect(result.minWidth).toBeGreaterThanOrEqual(44);
  expect(result.minHeight).toBeGreaterThanOrEqual(44);
  expect(result.minFont).toBeGreaterThanOrEqual(12);
  expect(result.nowrapBad).toBe(0);
}

async function expectPeerHeads(page: Page, names: readonly string[]) {
  const heads = page.locator('#unit-peers .upeers-unit-head');
  await expect(heads).toHaveCount(names.length);
  for (const [index, name] of names.entries()) await expect(heads.nth(index)).toContainText(name);
}

async function expectRowValues(page: Page, key: string, label: string, values: readonly string[]) {
  const row = page.locator(`#unit-peers [data-metric="${key}"]`);
  await expect(row.locator('th')).toHaveText(label);
  const cellValues = row.locator('td .upeers-value');
  await expect(cellValues).toHaveCount(values.length);
  for (const [index, value] of values.entries()) await expect(cellValues.nth(index)).toHaveText(value);
}

async function expectPkState(page: Page, selectedIndex: number, opponent: string, href: string, summary?: string) {
  const radios = page.locator('#unit-peers .upeers-opponent');
  await expect(radios.nth(selectedIndex)).toHaveAttribute('aria-checked', 'true');
  await expect(radios.nth(selectedIndex)).toHaveClass(/is-selected/);
  const states = await radios.evaluateAll((els) =>
    els.map((el) => ({ checked: el.getAttribute('aria-checked'), tabIndex: (el as HTMLElement).tabIndex })),
  );
  expect(states.length).toBeGreaterThan(0);
  expect(states).toEqual(states.map((_, index) => ({ checked: index === selectedIndex ? 'true' : 'false', tabIndex: index === selectedIndex ? 0 : -1 })));
  const cta = page.locator('[data-t="peers-duel-cta"]');
  await expect(cta).toHaveAttribute('href', href);
  await expect(cta).toContainText(`与${opponent}进单位 PK`);
  if (summary) await expect(page.locator('#unit-peers .upeers-pk-summary')).toHaveText(summary);
}

async function expectDarkSelectedBorder(page: Page) {
  const probe = await page.locator('#unit-peers .upeers-opponent.is-selected').evaluate((el) => {
    const tokenProbe = document.createElement('span');
    tokenProbe.style.color = 'var(--color-accent-border)';
    tokenProbe.style.position = 'absolute';
    tokenProbe.style.visibility = 'hidden';
    document.body.appendChild(tokenProbe);
    const tokenColor = getComputedStyle(tokenProbe).color;
    tokenProbe.remove();
    const style = getComputedStyle(el);
    return { borderColor: style.borderColor, tokenColor, borderWidth: style.borderTopWidth };
  });
  expect(probe.borderColor).toBe(probe.tokenColor);
  expect(probe.borderWidth).toBe('1px');
}

test('Issue 1811 长弓兵四列内容、一键 PK 与对手切换闭环', async ({ page }) => {
  await openUnit(page, 8);
  const section = page.locator('#unit-peers');
  await expect(section).toBeVisible();
  await expect(section.locator('h2')).toHaveText('同类实战对照');
  await expect(section.locator('.upeers-unit-head')).toHaveCount(4);
  await expect(section.locator('.upeers-unit-head').nth(0)).toContainText('长弓兵');
  await expect(section.locator('.upeers-unit-head').nth(1)).toContainText('弩手');
  await expect(section.locator('.upeers-unit-head').nth(2)).toContainText('精锐长弓兵');
  await expect(section.locator('.upeers-unit-head').nth(3)).toContainText('诸葛弩');
  await expect(section.locator('tbody tr')).toHaveCount(7);
  await expect(section.locator('[data-metric="cost"]')).toContainText('35');
  await expect(section.locator('[data-metric="cost"] img')).toHaveCount(8);
  await expect(section.locator('[data-metric="attack"]')).toContainText('含副弹丸，共 3 支');
  await expect(section.locator('.upeers-unit-head').nth(0)).toContainText('独特 · 不列颠');
  await expect(section.locator('.upeers-footnotes')).toContainText('目录基础值未计文明被动与科技，不代表等资源实战结果。');
  await expect(page.locator('.ud-jump button').filter({ hasText: '同类对照' })).toHaveCount(1);

  const cta = page.locator('[data-t="peers-duel-cta"]');
  await expect(cta).toHaveAttribute('href', '#/duel?a=8.Britons.3.c&b=24.Britons.3.c&m=r&bud=3000');
  await expect(section.locator('.upeers-pk-summary')).toContainText('不列颠 长弓兵');
  await page.getByRole('radio', { name: /精锐长弓兵/ }).click();
  await expect(cta).toHaveAttribute('href', '#/duel?a=8.Britons.4.f&b=530.Britons.4.f&m=r&bud=3000');
  await expect(section.locator('.upeers-pk-summary')).toContainText('精锐长弓兵');
  await cta.click();
  await expect(page).toHaveURL(/#\/duel\?a=8\.Britons\.4\.f&b=530\.Britons\.4\.f&m=r&bud=3000/);
  await expect(page.locator('#duel')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#unit-peers')).toBeVisible();
  await expectNoPageOverflow(page);
  await expectReadableMetrics(page);
});

test('Issue 1811 近战多形态混合攻击行、机制变化与默认标杆闭环', async ({ page }) => {
  const cases = [
    {
      id: 1738,
      heads: ['战车（近战）', '战车', '骑士', '黑光铠骑兵'],
      attack: ['近战 10', '穿刺 5', '近战 10', '近战 11'],
      sub: '射程 4 · 命中 80%',
      interval: ['2 秒', '2 秒', '1.8 秒', '1.8 秒'],
      bonus: '对长矛兵 +1',
      opponent: '骑士',
      summary: '孟加拉 战车（近战） 对 亚美尼亚 骑士 · 城堡满科技 · 等资源 3000',
      href: '#/duel?a=1738.Bengalis.3.c&b=38.Armenians.3.c&m=r&bud=3000',
    },
    {
      id: 1740,
      heads: ['精锐战车（近战）', '精锐战车', '游侠', '重装黑光铠骑兵'],
      attack: ['近战 12', '穿刺 6', '近战 14', '近战 12'],
      sub: '射程 4 · 命中 90%',
      interval: ['2 秒', '2 秒', '1.9 秒', '1.8 秒'],
      bonus: '对长矛兵 +2',
      opponent: '游侠',
      summary: '孟加拉 精锐战车（近战） 对 勃艮第 游侠 · 帝王满科技 · 等资源 3000',
      href: '#/duel?a=1740.Bengalis.4.f&b=569.Burgundians.4.f&m=r&bud=3000',
    },
  ] as const;
  for (const item of cases) {
    await openUnit(page, item.id);
    const section = page.locator('#unit-peers');
    await expect(section.locator('.upeers-subtitle')).toHaveText('主力重骑兵 · 目录基础值并排比较');
    await expectPeerHeads(page, item.heads);
    await expectRowValues(page, 'attack', '攻击力', item.attack);
    const attackRow = section.locator('[data-metric="attack"]');
    await expect(attackRow.locator('td').nth(1)).toHaveAttribute('data-changed', 'true');
    await expect(attackRow.locator('td').nth(1).locator('.upeers-subvalue')).toHaveText(item.sub);
    await expect(attackRow.locator('td').nth(1).locator('.upeers-changed-label')).toHaveText('变化');
    await expect(section.locator('[data-metric="range"]')).toHaveCount(0);
    await expect(section.locator('[data-metric="accuracy"]')).toHaveCount(0);
    await expectRowValues(page, 'interval', '攻击间隔', item.interval);
    await expectRowValues(page, 'mechanics', '加成与机制', ['溅射 0.5', item.bonus, '—', item.id === 1738 ? '—' : '对步兵 +1']);
    const mechanicsRow = section.locator('[data-metric="mechanics"]');
    await expect(mechanicsRow.locator('td').nth(1)).toHaveAttribute('data-changed', 'true');
    await expectPkState(page, 1, item.opponent, item.href, item.summary);
  }
});

test('Issue 1811 保加利亚下马步兵纯近战零误伤、造价归属与默认标杆', async ({ page }) => {
  const cases = [
    {
      id: 1252,
      heads: ['保加利亚骑兵（下马）', '保加利亚骑兵', '长剑士', '奥布奇战锤兵'],
      attack: ['12', '12', '9', '8'],
      changed: 3,
      opponent: '长剑士',
      summary: '保加利亚 保加利亚骑兵（下马） 对 保加利亚 长剑士 · 城堡满科技 · 等资源 3000',
      href: '#/duel?a=1252.Bulgarians.3.c&b=77.Bulgarians.3.c&m=r&bud=3000',
    },
    {
      id: 1253,
      heads: ['精锐保加利亚骑兵（下马）', '精锐保加利亚骑兵', '冠军剑士', '罗马军'],
      attack: ['13', '14', '14', '12'],
      changed: 4,
      opponent: '冠军剑士',
      summary: '保加利亚 精锐保加利亚骑兵（下马） 对 亚美尼亚 冠军剑士 · 帝王满科技 · 等资源 3000',
      href: '#/duel?a=1253.Bulgarians.4.f&b=567.Armenians.4.f&m=r&bud=3000',
    },
  ] as const;
  for (const item of cases) {
    await openUnit(page, item.id);
    const section = page.locator('#unit-peers');
    await expect(section.locator('.upeers-subtitle')).toHaveText('常规剑士线 · 目录基础值并排比较');
    await expectPeerHeads(page, item.heads);
    await expectRowValues(page, 'attack', '近战攻击', item.attack);
    await expect(section.locator('[data-changed="true"]')).toHaveCount(item.changed);
    await expect(section.locator('[data-metric="cost"] td').nth(0).locator('.upeers-subvalue')).toHaveText('归属原单位');
    await expect(section.locator('[data-t="peers-dismount-note"]')).toHaveText('阵亡单向生成，不可重新上马；训练建筑与造价归属骑乘原单位。');
    await expectPkState(page, 1, item.opponent, item.href, item.summary);
  }
});

test('Issue 1811 蜀战车掩护形态表格保持攻城模板且默认弩炮', async ({ page }) => {
  await openUnit(page, 1980);
  const section = page.locator('#unit-peers');
  await expect(section.locator('.upeers-subtitle')).toHaveText('弩炮与反群移动炮台 · 目录基础值并排比较');
  await expectPeerHeads(page, ['战车（掩护）', '战车', '弩炮', '胡斯派战车']);
  await expectRowValues(page, 'attack', '攻击力', ['穿刺 8 ×9', '穿刺 8 ×5', '穿刺 11', '穿刺 10']);
  await expect(section.locator('[data-metric="attack"] td').nth(0).locator('.upeers-subvalue')).toHaveText('掩护散射');
  await expect(section.locator('[data-metric="attack"] td').nth(1)).toHaveAttribute('data-changed', 'true');
  await expect(section.locator('[data-metric="special"] td').nth(0)).toHaveText('—');
  await expect(section.locator('[data-metric="special"] td').nth(1)).toHaveAttribute('data-changed', 'true');
  await expect(section.locator('[data-metric="special"] td').nth(1)).toContainText('直线穿透');
  await expect(section.locator('[data-changed="true"]')).toHaveCount(2);
  await expectPkState(
    page,
    1,
    '弩炮',
    '#/duel?a=1980.Shu.3.c&b=279.Armenians.3.c&m=r&bud=3000',
    '蜀 战车（掩护） 对 亚美尼亚 弩炮 · 城堡满科技 · 等资源 3000',
  );
});

test('Issue 1811 roving tabindex、键盘回切另一形态与路由切换重置默认标杆', async ({ page }) => {
  await openUnit(page, 1738);
  const radios = page.locator('#unit-peers .upeers-opponent');
  await expect(radios).toHaveCount(3);
  expect(await radios.evaluateAll((els) => els.map((el) => el.getAttribute('tabindex')))).toEqual(['-1', '0', '-1']);
  await expectPkState(
    page,
    1,
    '骑士',
    '#/duel?a=1738.Bengalis.3.c&b=38.Armenians.3.c&m=r&bud=3000',
    '孟加拉 战车（近战） 对 亚美尼亚 骑士 · 城堡满科技 · 等资源 3000',
  );

  await page.locator('#unit-peers .upeers-head-link').last().focus();
  await page.keyboard.press('Tab');
  await expect(radios.nth(1)).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(radios.nth(0)).toBeFocused();
  expect(await radios.evaluateAll((els) => els.map((el) => el.getAttribute('tabindex')))).toEqual(['0', '-1', '-1']);
  await expectPkState(
    page,
    0,
    '战车',
    '#/duel?a=1738.Bengalis.3.c&b=1759.Bengalis.3.c&m=r&bud=3000',
    '孟加拉 战车（近战） 对 孟加拉 战车 · 城堡满科技 · 等资源 3000',
  );

  await page.locator('#unit-peers .upeers-head-link').first().click();
  await expect(page).toHaveURL(/#\/unit\/1759/);
  await expectPkState(
    page,
    1,
    '骑射手',
    '#/duel?a=1759.Bengalis.3.c&b=39.Armenians.3.c&m=r&bud=3000',
    '孟加拉 战车 对 亚美尼亚 骑射手 · 城堡满科技 · 等资源 3000',
  );
});

test('Issue 1811 萨瓦尔与爆破兵非多形态默认首项零回归', async ({ page }) => {
  await openUnit(page, 1813);
  await expectPkState(page, 0, '游侠', '#/duel?a=1813.Persians.4.f&b=569.Burgundians.4.f&m=r&bud=3000');

  await openUnit(page, 440);
  await expectPkState(page, 0, '火焰骆驼', '#/duel?a=440.Armenians.4.f&b=1263.Tatars.4.f&m=1');
});

test('Issue 1811 翼骑兵辨名双向承接且相关区无旧链接', async ({ page }) => {
  const reason = '通用单位 Hussar 的官方名就叫「翼骑兵」，和波兰翼骑兵只差两个字';
  await openUnit(page, 441);
  await expect(page.locator('#unit h1 .civnote')).toHaveText('柏柏尔等 30 个文明');
  await expect(page.locator('#unit-related [data-t="conf-link"]')).toHaveCount(0);
  const notice = page.locator('[data-t="peers-confusable"]');
  await expect(notice).toContainText('别和 波兰翼骑兵（Winged Hussar）混淆');
  await expect(notice).toContainText(reason);
  await expect(page.locator('[data-t="peers-confusable-link"]')).toHaveAttribute('href', '#/unit/1707');
  await page.locator('[data-t="peers-confusable-link"]').click();
  await expect(page).toHaveURL(/#\/unit\/1707/);
  await expect(page.locator('#unit h1 .civnote')).toHaveText('立陶宛等 2 个文明');
  await expect(page.locator('[data-t="peers-confusable"]')).toContainText('别和 翼骑兵（Hussar）混淆');
  await expect(page.locator('[data-t="peers-confusable-link"]')).toHaveAttribute('href', '#/unit/441');
});

test('Issue 1811 宗教诚实态与牧师战士手动入口', async ({ page }) => {
  await openUnit(page, 125);
  await expect(page.locator('#unit-peers tbody tr')).toHaveCount(6);
  await expect(page.locator('#unit-peers')).toContainText('无普通攻击');
  await expect(page.locator('[data-t="peers-duel-unavailable"]')).toContainText('当前单位无普通攻击，单位 PK 模型无法计算招降胜负。');
  await expect(page.locator('[data-t="peers-duel-cta"]')).toHaveCount(0);

  await openUnit(page, 1811);
  await expect(page.locator('[data-t="peers-duel-unavailable"]')).toContainText('牧师战士具备近战攻击');
  await expect(page.locator('[data-t="peers-duel-manual"]')).toHaveAttribute('href', '#/duel?a=1811.Armenians.3.c');
});

test('Issue 1811 免费召唤替算提示与排除项零渲染', async ({ page }) => {
  await openUnit(page, 1260);
  await expect(page.locator('#unit-peers')).toContainText('免费召唤（无训练价）');
  await expect(page.locator('[data-t="peers-free-summon-note"]')).toContainText('城堡训练的精锐钦察');
  await expect(page.locator('[data-t="peers-duel-cta"]')).toHaveAttribute('href', '#/duel?a=1233.Cumans.4.f&b=474.Cumans.4.f&m=r&bud=3000');

  await openUnit(page, 83);
  await expect(page.locator('#unit-peers')).toHaveCount(0);
  await expect(page.locator('.ud-jump button').filter({ hasText: '同类对照' })).toHaveCount(0);
  expect(await page.evaluate(() => document.getElementById('unit-peers'))).toBeNull();
});

test('Issue 1811 跨代标杆、通用单文明表头与巨型投石机脚注', async ({ page }) => {
  await openUnit(page, 46);
  const anchorHead = page.locator('#unit-peers .upeers-unit-head').nth(1);
  await expect(anchorHead).toContainText('跨代标杆');
  await expect(anchorHead.locator('.upeers-role-badge')).toHaveCount(0);
  await expect(anchorHead.locator('.upeers-cross-badge')).toHaveCount(1);
  await expect(anchorHead.locator('.upeers-cross-badge')).toContainText('跨代标杆');
  await expect(anchorHead.locator('.upeers-age')).toHaveClass(/is-cross-age/);

  await openUnit(page, 440);
  const peerCrossHead = page.locator('#unit-peers .upeers-unit-head').filter({ has: page.locator('.upeers-cross-badge') });
  await expect(peerCrossHead).toHaveCount(1);
  await expect(peerCrossHead.locator('.upeers-role-badge')).toHaveText('同类竞品');
  await expect(peerCrossHead.locator('.upeers-cross-badge')).toHaveCount(1);
  await expect(peerCrossHead.locator('.upeers-cross-badge')).toContainText('跨代');
  await expect(peerCrossHead.locator('.upeers-cross-badge')).not.toContainText('标杆');
  await expect(peerCrossHead.locator('.upeers-age')).toHaveClass(/is-cross-age/);

  await openUnit(page, 1786);
  await expect(page.locator('#unit-peers .upeers-unit-head').nth(0)).toContainText('通用 · 西西里');

  await openUnit(page, 331);
  await expect(page.locator('#unit-peers .upeers-footnotes')).toContainText('巨型投石机目录护甲与移速为打包态记录，攻击与射程为展开态记录。');
});

test('Issue 1811 R1 960：区域文明摘要列内换行且桌面无裁切横滚', async ({ page }) => {
  for (const id of [873, 1759]) {
    await openUnit(page, id, 960);
    await page.setViewportSize({ width: 960, height: 800 });
    await expectNoPageOverflow(page);
    await expectPeerHeadersContained(page);
  }
});

for (const width of [1280, 960, 390, 360] as const)
  for (const theme of ['light', 'dark'] as const)
    test(`Issue 1811 ${width} ${theme}：1738/1252/1759 顺序覆查对比度、溢出、字号、触控、折行与暗色描边`, async ({ page }) => {
      for (const id of [1738, 1252, 1759] as const) {
        await openUnit(page, id, width, theme);
        await expectNoPageOverflow(page);
        await expectReadableMetrics(page);
        if (theme === 'dark') await expectDarkSelectedBorder(page);
        const axe = await new AxeBuilder({ page }).include('#unit-peers').withTags(['wcag2a', 'wcag2aa']).analyze();
        expect(axe.violations, JSON.stringify(axe.violations)).toEqual([]);
      }
    });

for (const width of [390, 360] as const)
  test(`Issue 1811 ${width}：表内局部横滚与左侧指标列吸顶`, async ({ page }) => {
    await openUnit(page, 1759, width);
    const wrap = page.locator('.upeers-table-wrap');
    await expect(wrap).toBeVisible();
    const before = await wrap.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth }));
    expect(before.sw).toBeGreaterThan(before.cw);
    await wrap.evaluate((el) => {
      el.scrollLeft = 220;
    });
    expect(await wrap.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    const sticky = await wrap.evaluate((el) => {
      const metric = el.querySelector('th.upeers-metric-cell');
      if (!metric) return null;
      return { wrapLeft: el.getBoundingClientRect().left, metricLeft: metric.getBoundingClientRect().left };
    });
    expect(sticky).not.toBeNull();
    expect(Math.abs(sticky!.metricLeft - sticky!.wrapLeft)).toBeLessThanOrEqual(2);
    await expectNoPageOverflow(page);
  });
