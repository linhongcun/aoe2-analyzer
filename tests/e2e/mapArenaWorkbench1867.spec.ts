import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { pickCiv } from './helpers/civPicker';

async function assertNoSvgLabelOverlaps(page: Page) {
  const overlaps = await page.evaluate(() => {
    const nodes = Array.from(document.querySelectorAll('[data-topo-label]'));
    const rects = nodes.map((el) => ({ id: el.getAttribute('data-topo-label') ?? '', rect: el.getBoundingClientRect() }));
    const hits: string[] = [];
    for (let i = 0; i < rects.length; i += 1) {
      for (let j = i + 1; j < rects.length; j += 1) {
        const a = rects[i]!.rect;
        const b = rects[j]!.rect;
        const sep = a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1;
        if (!sep) hits.push(`${rects[i]!.id}<>${rects[j]!.id}`);
      }
    }
    return hits;
  });
  expect(overlaps).toEqual([]);
}

async function assertWorkbenchLayoutHealth(page: Page) {
  const result = await page.evaluate(() => {
    const overflow = document.documentElement.scrollWidth > window.innerWidth;
    const wrappedNw: string[] = [];
    for (const el of document.querySelectorAll('.map-wb .nw')) {
      const style = getComputedStyle(el);
      const rects = Array.from(el.getClientRects()).filter((r) => r.width > 0 && r.height > 0);
      const rows = new Set(rects.map((r) => Math.round(r.top / 4)));
      if (style.whiteSpace !== 'nowrap' || rows.size > 1) {
        wrappedNw.push(`${(el.textContent ?? '').trim()}(ws=${style.whiteSpace},rows=${rows.size})`);
      }
    }
    const tinyControls: string[] = [];
    for (const el of document.querySelectorAll('.map-wb button, .map-wb select, .map-wb input, .map-wb a, .map-wb summary')) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && r.height < 43.5) {
        tinyControls.push(`${el.tagName}:${(el.textContent ?? '').trim()}:${r.height.toFixed(1)}`);
      }
    }
    const tinyText: string[] = [];
    for (const el of document.querySelectorAll('.map-wb p, .map-wb span, .map-wb td, .map-wb th, .map-wb dt, .map-wb dd, .map-wb button, .map-wb a')) {
      if (!el.textContent?.trim()) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const fs = parseFloat(getComputedStyle(el).fontSize);
      if (Number.isFinite(fs) && fs < 11.9) tinyText.push(`${(el.textContent ?? '').trim().slice(0, 16)}:${fs}`);
    }
    return { overflow, wrappedNw, tinyControls, tinyText };
  });
  expect(result.overflow, 'horizontal overflow').toBe(false);
  expect(result.wrappedNw, 'wrapped .nw elements').toEqual([]);
  expect(result.tinyControls, 'controls shorter than 44px').toEqual([]);
  expect(result.tinyText, 'text smaller than 12px').toEqual([]);
}

test('#1867 @1280 竞技场工作台主路径、三档联动、三工具精准复算与零坏链', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/maps?map=arena');

  const wb = page.getByTestId('map-physical-workbench');
  await expect(wb).toBeVisible();
  await expect(page.locator('.map-guide article')).toHaveCount(1);
  await expect(page.locator('#map-details .map-overview img')).toBeVisible();
  await expect(page.locator('#map-details .map-detail-provenance')).not.toHaveAttribute('open');
  await expect(page.getByTestId('map-wb-pending-badge')).toBeVisible();
  await expect(page.getByTestId('map-topology-svg')).toBeVisible();
  await assertNoSvgLabelOverlaps(page);

  // 西班牙 + 城堡 + 箭羽/锥子箭 + 偏近/典型/偏远联动
  await pickCiv(page, '#map-wb-civ', 'Spanish');
  await wb.getByRole('button', { name: /箭羽/ }).click();
  await wb.getByRole('button', { name: /锥子箭/ }).click();
  await expect(page.getByTestId('map-range-effective-summary')).toContainText('10 格');
  await expect(page.locator('[data-target-id="mainGold"]')).toContainText('0 格');

  await wb.getByRole('group', { name: '随机生成档位' }).getByRole('button', { name: '偏近' }).click();
  await expect(page.locator('[data-topo-label="ruler"]')).toContainText('34 格');
  await expect(page.locator('[data-target-id="mainGold"]')).toContainText('+1 格');
  await assertNoSvgLabelOverlaps(page);

  await wb.getByRole('group', { name: '随机生成档位' }).getByRole('button', { name: '偏远' }).click();
  await expect(page.locator('[data-topo-label="ruler"]')).toContainText('42 格');
  await expect(page.locator('[data-target-id="mainGold"]')).toContainText('-1 格');
  await assertNoSvgLabelOverlaps(page);

  // 断言全 DOM 无 440/280/1904 攻城坏链，也无 /civ/ 或 /builds?bo=
  await expect(page.locator('a[href*="unit=440"], a[href*="unit=280"], a[href*="unit=1904"]')).toHaveCount(0);
  await expect(page.locator('#map-details a[href^="#/civ/"], #map-details a[href^="#/builds?bo="]')).toHaveCount(0);
  await expect(page.locator('[data-breach-unit="280"]')).toContainText('主弹与副弹的伤害结算尚未对齐');

  // 西班牙 8 农拍堡深链跳往 #/construction 复现 46.15 秒 / 111.41 木
  const consHref = await page
    .getByTestId('map-ledger-forward')
    .getByRole('link', { name: /施工计算器/ })
    .getAttribute('href');
  expect(consHref).toBeTruthy();
  await page.goto(`./${consHref}`);
  await expect(page.locator('main')).toContainText('46.15');
  await expect(page.locator('main')).toContainText('111.41');
  await expect(page.getByRole('alert')).toHaveCount(0);

  // 库曼封建：自动降建筑与清科技播报、哥特/库曼特例、2 冲车 1080 HP / 20 秒
  await page.goto('./#/maps?map=arena&civ=Cumans&age=3&rtech=199,200');
  await expect(wb).toBeVisible();
  await wb.getByRole('radiogroup', { name: '时代' }).getByRole('radio', { name: '封建' }).click();
  await expect(page.getByTestId('map-wb-status-notice')).toContainText('瞭望箭塔');
  await expect(page.getByTestId('map-wb-civ-notices')).toContainText('不可补建');
  const siegeHref = await page
    .getByTestId('map-ledger-breach')
    .getByRole('link', { name: /复算石墙/ })
    .getAttribute('href');
  expect(siegeHref).toBeTruthy();
  await page.goto(`./${siegeHref}`);
  await expect(page.getByTestId('siege-result')).toContainText('1080');
  await expect(page.getByTestId('siege-result')).toContainText('20');

  // 勃艮第 3 圣物 20 分钟 + 对手匈奴 -> 无神论提醒 + #/relic-income 复现 1,800 / 1,200
  await page.goto('./#/maps?map=arena&civ=Burgundians&opp=Huns&age=4&relics=3&rmin=20');
  await expect(page.getByTestId('map-relic-huns-warning')).toBeVisible();
  await expect(page.getByTestId('map-relic-income-total')).toContainText('1,800 黄金');
  await expect(page.getByTestId('map-relic-income-total')).toContainText('1,200 食物');
  const relicHref = await page
    .getByTestId('map-ledger-relic')
    .getByRole('link', { name: /圣物收益计算器/ })
    .getAttribute('href');
  expect(relicHref).toBeTruthy();
  await page.goto(`./${relicHref}`);
  await expect(page.locator('main')).toContainText('1,800');
  await expect(page.locator('main')).toContainText('1,200');
  await expect(page.getByRole('alert')).toHaveCount(0);

  // 封建非库曼降级无 #/siege 链
  await page.goto('./#/maps?map=arena&civ=Sicilians&opp=Goths&age=2');
  await expect(page.getByTestId('map-breach-empty-feudal')).toBeVisible();
  await expect(page.getByTestId('map-ledger-breach').locator('a[href^="#/siege"]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('#1867 脏 rtech=201 直点复制闭环、82 图零冷载分包与 390px 返回目录焦点零回归', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  // 1. 未建模普通地图（黑森林）零请求工作台与 relicIncome 数据分包（R2 P2-2）
  const unmodeledJs: string[] = [];
  page.on('request', (req) => {
    if (req.url().endsWith('.js')) unmodeledJs.push(req.url());
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/maps?map=black-forest');
  await page.waitForLoadState('networkidle');
  await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'black-forest');
  await expect(page.getByTestId('map-physical-workbench')).toHaveCount(0);
  expect(unmodeledJs.some((u) => u.includes('MapPhysicalWorkbench') || u.includes('relicIncome'))).toBe(false);

  // 2. 打开含脏 rtech=201 链接不改控件直接点复制分析链接 -> 输出规范化的 rtech=199,200（R2 P2-1）
  await page.evaluate(() => {
    let copiedText = '';
    let failCopy = false;
    (window as unknown as { __copiedLink?: () => string; __setFailCopy?: (v: boolean) => void }).__copiedLink = () => copiedText;
    (window as unknown as { __setFailCopy?: (v: boolean) => void }).__setFailCopy = (v: boolean) => {
      failCopy = v;
    };
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          if (failCopy) throw new Error('denied');
          copiedText = text;
        },
      },
    });
  });
  await page.goto('./#/maps?map=arena&civ=Franks&age=4&rtech=199,200,201');
  await expect(page.getByTestId('map-range-effective-summary')).toContainText('10 格');
  await page.getByRole('button', { name: '复制分析链接' }).click();
  await expect(page.getByRole('button', { name: '已复制分析链接' })).toBeVisible();
  const copied = await page.evaluate(() => (window as unknown as { __copiedLink?: () => string }).__copiedLink?.() ?? '');
  const hashQuery = copied.split('?')[1] ?? '';
  const parsed = new URLSearchParams(hashQuery);
  expect(parsed.get('map')).toBe('arena');
  expect(parsed.get('age')).toBe('4');
  expect(parsed.get('rtech')).toBe('199,200');
  expect(parsed.has('civ')).toBe(false);

  // 剪贴板失败兜底：展示只读完整链接输入框
  await page.evaluate(() => (window as unknown as { __setFailCopy?: (v: boolean) => void }).__setFailCopy?.(true));
  await page.getByRole('button', { name: /复制分析链接/ }).click();
  await expect(page.getByRole('textbox', { name: '完整分析链接' })).toHaveValue(/rtech=199%2C200/);

  // 3. 390px 外部带参竞技场点击「返回目录」替换为洁净 #/maps、焦点回「竞技场 Arena」，切未建模黑森林写洁净参数且零工作台
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./#/maps?map=arena&civ=Spanish&age=3&seed=min');
  await expect(page.getByTestId('map-physical-workbench')).toBeVisible();
  await page.getByRole('button', { name: '返回目录', exact: true }).click();
  await expect(page).toHaveURL(/#\/maps$/);
  await expect(page.getByRole('button', { name: '竞技场 Arena', exact: true })).toBeFocused();
  await page.getByRole('button', { name: '黑森林 Black Forest', exact: true }).click();
  await expect(page).toHaveURL(/#\/maps\?map=black-forest$/);
  await expect(page.getByTestId('map-physical-workbench')).toHaveCount(0);
  expect(errors).toEqual([]);
});

const LAYOUT_CASES: readonly {
  readonly label: string;
  readonly width: number;
  readonly height: number;
  readonly theme: 'light' | 'dark';
  readonly query: string;
}[] = [
  { label: '1280-light', width: 1280, height: 900, theme: 'light', query: '?map=arena&civ=Spanish&rtech=199,200' },
  { label: '1280-dark', width: 1280, height: 900, theme: 'dark', query: '?map=arena&civ=Sicilians&opp=Goths&age=2&seed=min' },
  { label: '768-light', width: 768, height: 1024, theme: 'light', query: '?map=arena&civ=Burgundians&opp=Huns&age=4&relics=3&rmin=20&rtech=199,200,201' },
  { label: '390-dark', width: 390, height: 844, theme: 'dark', query: '?map=arena&civ=Bengalis&opp=Mayans&age=3&rtech=199,200' },
  { label: '360-light', width: 360, height: 800, theme: 'light', query: '?map=arena&civ=Cumans&opp=Chinese&age=2&seed=max&pos=defense' },
];

for (const c of LAYOUT_CASES) {
  test(`#1867 排版与无障碍守卫 ${c.label}`, async ({ page }) => {
    await page.setViewportSize({ width: c.width, height: c.height });
    await page.addInitScript((t) => localStorage.setItem('aoe2-theme', t), c.theme);
    await page.goto(`./#/maps${c.query}`);
    await expect(page.getByTestId('map-physical-workbench')).toBeVisible();
    await expect(page.getByTestId('map-relic-income-total')).toBeVisible();
    await assertWorkbenchLayoutHealth(page);
    await assertNoSvgLabelOverlaps(page);
    if (c.width === 1280) {
      const axe = await new AxeBuilder({ page }).include('#map-details').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(axe.violations, c.label).toEqual([]);
    }
  });
}
