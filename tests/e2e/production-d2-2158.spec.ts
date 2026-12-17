import AxeBuilder from '@axe-core/playwright';
import {
  applyTheme,
  expect,
  expectNoHorizontalOverflow,
  expectNoWrappedNums,
  expectUnobscured44Targets,
  hashParams,
  openHash as openHashInPage,
  test,
  watchPageErrors,
  type Page,
} from './fixtures';

const WIDTHS = [360, 390, 720, 721, 900, 901, 1100, 1101, 1280, 1440] as const;
const AXE_WIDTHS = new Set<number>([390, 720, 901, 1280]);
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const NAV_NAMES = ['持续生产', '训练总价', '跨文明训练对照', '阵容新增费用'];

type ArmyCostHashInput = {
  civ: string;
  age?: string;
  rows: { unit: number; qty: string }[];
  done?: string[];
  targets?: string[];
};

function armyCostHash({ civ, age = '4', rows, done = [], targets = [] }: ArmyCostHashInput) {
  return (
    '/production?' +
    new URLSearchParams({
      mode: 'army-cost',
      acv: '1',
      acdata: '188329',
      civ,
      age,
      acunits: JSON.stringify(rows),
      acdone: JSON.stringify(done),
      actargets: JSON.stringify(targets),
    }).toString()
  );
}

const GOTHS_ROWS = [
  { unit: 761, qty: '1' },
  { unit: 359, qty: '1' },
  { unit: 36, qty: '1' },
];
const GOTHS_SUPPLY_ROWS = [
  { building: 12, count: '2', confirmed: true },
  { building: 12, count: '3', confirmed: true },
  { building: 49, count: '1', confirmed: true },
];

function gothsArmyCostHash() {
  return armyCostHash({ civ: 'Goths', rows: GOTHS_ROWS });
}

function gothsArmySupplyHash() {
  const asSource = gothsArmyCostHash().slice('/production?'.length);
  const asPlan = { stance: 'plan', planned: [16, 47], walk: 3, farm: 1, rows: GOTHS_SUPPLY_ROWS };
  return '/production?' + new URLSearchParams({ mode: 'army-supply', asv: '1', asSource, asPlan: JSON.stringify(asPlan) }).toString();
}

async function computedTokenColor(page: Page, token: string): Promise<string> {
  return page.evaluate((name) => {
    const probe = document.createElement('div');
    probe.style.backgroundColor = `var(${name})`;
    probe.style.display = 'none';
    document.body.append(probe);
    const value = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return value;
  }, token);
}

async function navGeometry(page: Page) {
  return page.locator('header.prod-head nav.team-sections .community-tool-entry').evaluateAll((items) =>
    items.map((item) => {
      const rect = item.getBoundingClientRect();
      return {
        text: (item.textContent ?? '').trim(),
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
      };
    }),
  );
}

async function expectProductionTargetSizes(page: Page, label: string): Promise<void> {
  const small = await page.evaluate(() => {
    return [
      ...document.querySelectorAll<HTMLElement>(
        'main .pane button, main .pane a, main .pane input, main .pane select, main .pane textarea, main .pane summary',
      ),
    ]
      .filter((el) => {
        const rect = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        const passiveReadonly = (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) && el.readOnly;
        return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden' && !passiveReadonly;
      })
      .map((el) => {
        const labelled = el instanceof HTMLInputElement && ['checkbox', 'radio'].includes(el.type) ? el.closest('label') : null;
        const target = labelled ?? el;
        const rect = target.getBoundingClientRect();
        return {
          text: (el.textContent ?? el.getAttribute('aria-label') ?? '').trim().replace(/\s+/g, ' ').slice(0, 56),
          tag: el.tagName,
          width: rect.width,
          height: rect.height,
        };
      })
      .filter((row) => row.width < 43.9 || row.height < 43.9);
  });
  expect(small, label).toEqual([]);
}

async function expectMinimumFontSizes(page: Page, label: string): Promise<void> {
  const small = await page.evaluate(() => {
    const root = document.querySelector('main .pane');
    if (!root) return [{ text: 'missing main .pane', fontSize: 0 }];
    const out: { text: string; fontSize: number }[] = [];
    const seen = new Set<string>();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = (node.textContent ?? '').trim();
      if (!text) continue;
      const el = node.parentElement;
      if (!el) continue;
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      if (!(el as HTMLElement).offsetParent && style.position !== 'fixed') continue;
      const fontSize = Number.parseFloat(style.fontSize);
      const key = `${text}\n${fontSize}`;
      if (fontSize < 12 && !seen.has(key)) {
        seen.add(key);
        out.push({ text: text.replace(/\s+/g, ' ').slice(0, 56), fontSize });
      }
    }
    return out;
  });
  expect(small, label).toEqual([]);
}

async function expectCrumbAndFeedbackHitArea(page: Page, width: number, label: string): Promise<void> {
  const home = page.locator('header.prod-head nav.crumbs a').first();
  await expect(home, `${label} 首页面包屑可见`).toBeVisible();
  const feedback = page.locator('header.prod-head .crumbs-row > a.fbbtn[href]');
  if (width <= 600) await expect(feedback, `${label} 窄屏反馈入口隐藏分支`).toBeHidden();
  else await expect(feedback, `${label} 反馈入口可见分支`).toBeVisible();
  await expectUnobscured44Targets(
    page.locator('header.prod-head nav.crumbs a:visible, header.prod-head .crumbs-row > a.fbbtn[href]:visible'),
    `${label} 面包屑与反馈连续命中区`,
  );
}

async function expectDemandStepperHitArea(page: Page, label: string): Promise<void> {
  const scope = 'section.production-page[data-testid="production-page"] .production-row .qty-stepper';
  await expectUnobscured44Targets(page.locator(`${scope} > .qty-stepper-btn:visible:not(:disabled)`), `${label} 生产需求步进按钮连续命中区`);
  const blockedInputs = await page.locator(`${scope} > input.qty-stepper-input:visible`).evaluateAll((inputs) =>
    inputs.flatMap((input, index) => {
      input.scrollIntoView({ block: 'center', inline: 'center' });
      const rect = input.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return rect.width >= 44 && hit === input ? [] : [{ index, aria: input.getAttribute('aria-label'), width: rect.width, centerHit: hit === input }];
    }),
  );
  expect(blockedInputs, `${label} 生产需求步进输入保持可命中`).toEqual([]);
}

async function expectProductionAxe(page: Page, label: string): Promise<void> {
  const result = await new AxeBuilder({ page }).include('main .pane').withTags(AXE_TAGS).analyze();
  const violations = result.violations.flatMap((violation) =>
    violation.nodes.map((node) => ({ id: violation.id, target: node.target.join(' ') })),
  );
  expect(violations, label).toEqual([]);
}

async function confirmSupplyRow(page: Page, index: number, building: string, count: string) {
  await page.getByRole('checkbox', { name: `第 ${index} 行 确认形态` }).check();
  await page.getByRole('combobox', { name: `第 ${index} 行 专用生产建筑` }).selectOption(building);
  await page.getByRole('textbox', { name: `第 ${index} 行 建筑座数` }).fill(count);
}

const MATRIX_STATES: { name: string; route: string; ready: string; readyText?: string; axeBaseline: string[] }[] = [
  {
    name: '持续生产默认',
    route: '/production',
    ready: '[data-testid="production-total"]',
    axeBaseline: ['#production-civ', '#production-unit-0'],
  },
  {
    name: '持续生产三条需求',
    route: '/production?civ=Portuguese&age=4&walk=3&farm=1&techs=&rows=83%3A109%3A1%2C38%3A101%3A2%2C4%3A87%3A2',
    ready: '[data-testid="production-total"]',
    axeBaseline: ['#production-civ', '#production-unit-0', '#production-unit-1', '#production-unit-2'],
  },
  {
    name: '持续生产多元供给开启',
    route: '/production?civ=Burgundians&age=3&walk=3&farm=1&techs=&rows=38%3A101%3A2%2C83%3A109%3A1&sup=1&relics=4',
    ready: '[data-testid="production-total"]',
    readyText: '圣物抵扣',
    axeBaseline: ['#production-civ', '#production-unit-0', '#production-unit-1'],
  },
  {
    name: '持续生产无法计算',
    route: '/production?civ=invalid',
    ready: '[data-testid="production-page"]',
    axeBaseline: ['#production-civ', '#production-unit-0'],
  },
  {
    name: '训练总价',
    route: '/production?mode=train-total&civ=Chinese&age=4&units=83:2',
    ready: '[data-testid="train-total-result"]',
    axeBaseline: ['#train-total-civ', '#train-total-unit-0'],
  },
  {
    name: '跨文明训练对照',
    route: '/production?mode=train-compare&v=1&unit=38&age=3&n=10&civs=Franks,Huns',
    ready: '[data-testid="train-compare-row"]',
    axeBaseline: [],
  },
  {
    name: '阵容新增费用',
    route: armyCostHash({ civ: 'Britons', age: '2', rows: [{ unit: 4, qty: '10' }] }),
    ready: '#army-result-title',
    axeBaseline: ['#army-civ'],
  },
  {
    name: '阵容补给',
    route: gothsArmySupplyHash(),
    ready: '[data-testid="production-total"]',
    axeBaseline: [],
  },
];

async function expectResponsiveState(page: Page, stateName: string, width: number, theme: 'light' | 'dark'): Promise<void> {
  const label = `${stateName} ${width}px ${theme}`;
  await expectNoHorizontalOverflow(page, `${label} 零横溢`);
  await expectNoWrappedNums(page, 'main', `${label} 数字不折行`);
  await expectMinimumFontSizes(page, `${label} 字号不低于 12px`);
  await expectProductionTargetSizes(page, `${label} 44×44 实际热区`);
  await expectCrumbAndFeedbackHitArea(page, width, label);
  await expectDemandStepperHitArea(page, label);
  await expectUnobscured44Targets(
    page.locator(
      'header.prod-head nav.team-sections .community-tool-entry:visible, header.prod-head .tool-head-actions .btn:visible, header.prod-head .tool-head-actions .calc-dock-jump:visible',
    ),
    `${label} 页头与导航连续命中区`,
  );
  if (AXE_WIDTHS.has(width)) await expectProductionAxe(page, `${label} Axe`);
}

test('issue 2158 E2E-1：四个直达入口 H1 文案不变、英文眉题移除，1280/390 字号为 40/30', async ({ page, openHash }) => {
  const cases = [
    { route: '/production', ready: '[data-testid="production-total"]', title: '持续生产' },
    { route: '/production?mode=train-total', ready: '[data-testid="train-total-empty"]', title: '训练总价' },
    {
      route: '/production?mode=train-compare&v=1&unit=38&age=3&n=10&civs=Franks,Huns',
      ready: '[data-testid="train-compare-row"]',
      title: '跨文明训练对照',
    },
    { route: '/production?mode=army-cost&civ=Britons&age=2', ready: '[data-testid="army-cost-page"]', title: '阵容新增费用' },
  ];
  for (const item of cases) {
    await openHash(item.route, { ready: item.ready, viewport: { width: 1280, height: 900 }, waitFonts: true });
    const h1 = page.getByRole('heading', { level: 1, name: item.title, exact: true });
    await expect(h1).toBeVisible();
    await expect(page.locator('header.tool-head.prod-head .ds-kicker')).toHaveCount(0);
    await expect(page.locator('header.tool-head.prod-head')).toHaveCount(1);
    expect(await h1.evaluate((el) => getComputedStyle(el).fontSize), `${item.title} 1280 H1`).toBe('40px');
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await h1.evaluate((el) => getComputedStyle(el).fontSize), `${item.title} 390 H1`).toBe('30px');
  }

  await openHash('/production', { ready: '[data-testid="production-total"]', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('header.prod-head .tool-head-desc')).toHaveText('按专用生产建筑座数，估算每分钟资源用量和所需村民。');
  await expect(page.locator('header.prod-head .tool-head-desc .ds-kicker')).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: '面包屑' }).getByRole('link', { name: '首页', exact: true })).toBeVisible();
  await expect(page.getByRole('navigation', { name: '面包屑' }).getByText('生产与费用', { exact: true })).toBeVisible();
  await expect(page.locator('header.prod-head .fbbtn')).toBeVisible();
});

test('issue 2158 E2E-2：模式导航 390 两两同行且四等分、1280 四项同排 56px，选中色与焦点环按令牌', async ({ page, openHash }) => {
  await openHash('/production', { ready: '[data-testid="production-total"]', viewport: { width: 1280, height: 900 }, waitFonts: true });
  const nav = page.getByRole('navigation', { name: '生产模式' });
  const entries = nav.locator('.community-tool-entry');
  await expect(entries).toHaveCount(4);
  await expect(entries).toHaveText(NAV_NAMES);
  await expect(entries.nth(0)).toHaveAttribute('aria-current', 'page');

  const desktop = await navGeometry(page);
  expect(Math.max(...desktop.map((item) => item.y)) - Math.min(...desktop.map((item) => item.y)), '1280 四项同排').toBeLessThanOrEqual(1);
  expect(
    desktop.map((item) => Math.round(item.height)),
    '1280 四项高 56',
  ).toEqual([56, 56, 56, 56]);
  const selectedBg = await entries.nth(0).evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(selectedBg, '1280 浅色选中实底').toBe(await computedTokenColor(page, '--color-selected'));
  expect(await entries.nth(0).evaluate((el) => getComputedStyle(el).color), '1280 浅色选中文字').toBe(await computedTokenColor(page, '--color-on-selected'));

  const copyButton = page.getByRole('button', { name: '复制方案链接', exact: true });
  expect(await copyButton.evaluate((el) => getComputedStyle(el).height), '复制按钮高 44').toBe('44px');
  expect(await copyButton.evaluate((el) => getComputedStyle(el).borderTopLeftRadius), '复制按钮胶囊').toBe('999px');

  await entries.nth(1).focus();
  const focusStyle = await entries.nth(1).evaluate((el) => {
    const style = getComputedStyle(el);
    return { width: style.outlineWidth, color: style.outlineColor };
  });
  expect(focusStyle.width, '模式导航焦点环宽度').toBe('2px');
  expect(focusStyle.color, '模式导航焦点环颜色').toBe(await computedTokenColor(page, '--color-focus'));

  await applyTheme(page, 'dark');
  expect(await entries.nth(0).evaluate((el) => getComputedStyle(el).backgroundColor), '1280 深色选中实底').toBe(
    await computedTokenColor(page, '--color-selected'),
  );

  await applyTheme(page, 'light');
  await page.setViewportSize({ width: 390, height: 844 });
  const mobile = await navGeometry(page);
  expect(Math.abs(mobile[0]!.y - mobile[1]!.y), '390 第一行两项同排').toBeLessThanOrEqual(1);
  expect(Math.abs(mobile[2]!.y - mobile[3]!.y), '390 第二行两项同排').toBeLessThanOrEqual(1);
  expect(mobile[2]!.y, '390 第二行垂直位置更低').toBeGreaterThan(mobile[0]!.y + 20);
  expect(Math.max(...mobile.map((item) => item.width)) - Math.min(...mobile.map((item) => item.width)), '390 四项等宽差不超过 1px').toBeLessThanOrEqual(1);
  for (const item of mobile) expect(Math.round(item.height), `390 ${item.text} 高不低于 52`).toBeGreaterThanOrEqual(52);
});

test('issue 2158 E2E-3：持续生产摘要结构、默认合计 5、勃艮第样本合计 30 与多元供给默认折叠', async ({ page, openHash }) => {
  await openHash('/production', { ready: '[data-testid="production-total"]', viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.getByTestId('production-total')).toHaveText('合计 5 人');
  await expect(page.getByTestId('production-resource-Food')).toContainText('5 人');
  await expect(page.getByTestId('production-resource-Food')).toContainText('理论 4.23 人');
  await expect(page.getByTestId('production-resource-Food')).toContainText('开销 120 / 分钟');
  await expect(page.getByTestId('production-resource-Food')).toContainText('每村民 28.38 / 分钟');
  await expect(page.locator('.production-dist-legend, .production-dist-bar')).toHaveCount(0);
  for (const key of ['Wood', 'Gold', 'Stone']) await expect(page.getByTestId(`production-resource-${key}`)).toHaveCount(0);
  const rates = page.getByTestId('production-rates');
  const urlBeforeToggle = page.url();
  await expect(rates).not.toHaveAttribute('open', '');
  await expect(rates.locator('summary')).toContainText('木材、黄金、石料');
  await rates.locator('summary').click();
  await expect(rates).toHaveAttribute('open', '');
  await expect(page.getByTestId('production-rate-Wood')).toContainText('每村民 18.1 / 分钟');
  await expect(page.getByTestId('production-rate-Gold')).toContainText('每村民 17.74 / 分钟');
  await expect(page.getByTestId('production-rate-Stone')).toContainText('每村民 17.01 / 分钟');
  await expect(rates.locator('.production-rates-list')).not.toContainText('理论');
  await expect(rates.locator('.production-rates-list')).not.toContainText('开销');
  await rates.locator('summary').click();
  expect(page.url()).toBe(urlBeforeToggle);
  await expect(page.locator('#production-supply-toggle')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#production-supply-body')).toHaveCount(0);
  const summary = page.locator('.production-summary');
  expect(await summary.evaluate((el) => getComputedStyle(el).backgroundColor), '摘要白卡浅色').toBe(await computedTokenColor(page, '--color-surface'));
  expect(
    await summary
      .locator('.production-section-title')
      .first()
      .evaluate((el) => getComputedStyle(el).backgroundColor),
    '摘要标题随卡底',
  ).toBe(await computedTokenColor(page, '--color-surface'));
  expect(
    await page
      .getByTestId('production-resource-Food')
      .locator('strong')
      .evaluate((el) => getComputedStyle(el).fontSize),
    '桌面摘要人数 21px',
  ).toBe('21px');
  await page.locator('#production-supply-toggle').click();
  await expect(page.locator('#production-supply-toggle')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('checkbox', { name: '启用多元供给与文明采集修正' })).toBeVisible();
  await openHash('/production?civ=Burgundians&age=3&walk=3&farm=1&techs=&rows=38%3A101%3A2%2C83%3A109%3A1', {
    ready: '[data-testid="production-total"]',
    viewport: { width: 390, height: 844 },
    theme: 'dark',
    waitFonts: true,
  });
  await expect(page.getByTestId('production-total')).toHaveText('合计 30 人');
  await expect(page.getByTestId('production-resource-Food')).toContainText('13 人');
  await expect(page.getByTestId('production-resource-Gold')).toContainText('17 人');
  expect(
    await page
      .getByTestId('production-resource-Food')
      .locator('strong')
      .evaluate((el) => getComputedStyle(el).fontSize),
    '390 摘要人数 18px',
  ).toBe('18px');
  expect(await summary.evaluate((el) => getComputedStyle(el).backgroundColor), '摘要白卡深色').toBe(await computedTokenColor(page, '--color-surface'));

  await openHash('/production', { ready: '[data-testid="production-total"]', viewport: { width: 720, height: 900 }, waitFonts: true });
  const cardTitles = page.locator(
    'section.production-page[data-testid="production-page"] .production-demands > .production-section-title > h2, section.production-page[data-testid="production-page"] .production-techs > h2',
  );
  await expect(cardTitles).toHaveText(['生产需求 1 / 12 行', '已研究科技']);
  const titleMetrics = async () =>
    cardTitles.evaluateAll((titles) =>
      titles.map((title) => {
        const style = getComputedStyle(title);
        return { fontSize: style.fontSize, height: title.getBoundingClientRect().height };
      }),
    );
  const at720 = await titleMetrics();
  expect(
    at720.map((item) => item.fontSize),
    '720 生产需求与已研究科技标题 18px',
  ).toEqual(['18px', '18px']);
  await page.setViewportSize({ width: 721, height: 900 });
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const at721 = await titleMetrics();
  expect(
    at721.map((item) => item.fontSize),
    '721 生产需求与已研究科技标题保持桌面 20px',
  ).toEqual(['20px', '20px']);
  for (const [index, item] of at720.entries()) {
    expect(item.height, `720/721 标题 ${index + 1} 计算高度对照`).toBeLessThan(at721[index]!.height);
  }
});

test('issue 2158 E2E-4：复制地址、页底三个工具链接、跨模式透传与错误复制禁用逐字保持', async ({ page, context, openHash }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openHash('/production', { ready: '[data-testid="production-total"]', viewport: { width: 1280, height: 900 } });
  await page.getByRole('button', { name: '复制方案链接', exact: true }).click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  const expectedQuery = 'civ=Franks&age=3&walk=3&farm=1&techs=&rows=83%3A109%3A1';
  const expected = await page.evaluate((query) => {
    const url = new URL(window.location.href);
    url.hash = '/production?' + query;
    return url.href;
  }, expectedQuery);
  expect(copied, '默认复制地址逐字一致').toBe(expected);
  const related = await page.locator('.tool-foot .tool-related-link').evaluateAll((links) => links.map((link) => link.getAttribute('href')));
  expect(related, '页底三个工具链接逐字一致').toEqual(['#/market', '#/eco-payoff?civ=Franks&age=3', '#/relic-income']);
  await openHash('/production?civ=Britons&age=2&walk=5&farm=2&techs=202&rows=4:87:2', {
    ready: '[data-testid="production-total"]',
    viewport: { width: 1280, height: 900 },
  });
  const modeNav = page.getByRole('navigation', { name: '生产模式' });
  await modeNav.getByRole('link', { name: '跨文明训练对照', exact: true }).click();
  await expect(page.getByTestId('train-compare-row').first()).toBeVisible();
  await modeNav.getByRole('link', { name: '持续生产', exact: true }).click();
  await expect(page.getByTestId('production-total')).toBeVisible();
  expect(hashParams(page).get('civ')).toBe('Britons');
  expect(hashParams(page).get('age')).toBe('2');
  expect(hashParams(page).get('walk')).toBe('5');
  expect(hashParams(page).get('farm')).toBe('2');
  expect(hashParams(page).get('techs')).toBe('202');
  expect(hashParams(page).get('rows')).toBe('4:87:2');
  await openHash('/production?civ=invalid', { ready: '[data-testid="production-page"]', viewport: { width: 1280, height: 900 } });
  await expect(page.getByText('请先修正链接错误，再复制方案。', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '复制方案链接', exact: true })).toBeDisabled();
});

test('issue 2158 E2E-5：哥特阵容补给独立路径、实际人数与资源格、面包屑和原账本返回均保持', async ({ page, openHash }) => {
  const ledgerHash = gothsArmyCostHash();
  const ledgerQuery = ledgerHash.slice('/production?'.length);
  await openHash(ledgerHash, { ready: '[data-testid="army-cost-page"]', viewport: { width: 1280, height: 900 } });
  await page.getByRole('link', { name: '用这些兵种规划持续生产' }).click();
  await expect(page.getByTestId('army-supply-page')).toBeVisible();
  const crumbs = page.getByRole('navigation', { name: '面包屑' });
  await expect(crumbs.getByRole('link', { name: '首页', exact: true })).toBeVisible();
  await expect(crumbs.getByText('生产与费用', { exact: true })).toBeVisible();
  await expect(page.getByRole('navigation', { name: '生产模式' }).getByRole('link', { name: '持续生产', exact: true })).toHaveAttribute('aria-current', 'page');
  const supplyH1 = page.getByRole('heading', { level: 1, name: '持续生产', exact: true });
  await expect(supplyH1).toBeVisible();
  await expect(page.locator('header.tool-head.prod-head')).toHaveCount(1);
  await expect(page.locator('header.tool-head.prod-head .ds-kicker')).toHaveCount(0);
  expect(await supplyH1.evaluate((el) => getComputedStyle(el).fontSize), '阵容补给 1280 H1').toBe('40px');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await supplyH1.evaluate((el) => getComputedStyle(el).fontSize), '阵容补给 390 H1').toBe('30px');
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(page.getByTestId('production-total')).toHaveCount(0);
  expect(hashParams(page).get('mode')).toBe('army-supply');
  expect(hashParams(page).get('asSource')).toBe(ledgerQuery);
  await page.getByRole('radio', { name: '按所选计划研究完成后估算' }).check();
  await page.getByRole('checkbox', { name: '纳入无政府' }).check();
  await page.getByRole('checkbox', { name: '纳入化学' }).check();
  await confirmSupplyRow(page, 1, '12', '2');
  await confirmSupplyRow(page, 2, '12', '3');
  await confirmSupplyRow(page, 3, '49', '1');
  await expect(page.getByTestId('production-total')).toHaveText('合计 76 人');
  await expect(page.getByTestId('production-resource-Food')).toContainText('26 人');
  await expect(page.getByTestId('production-resource-Food')).toContainText('理论 25.39 人');
  await expect(page.getByTestId('production-resource-Food')).toContainText('开销 713.05 / 分钟');
  await expect(page.getByTestId('production-resource-Wood')).toContainText('23 人');
  await expect(page.getByTestId('production-resource-Wood')).toContainText('理论 22.81 人');
  await expect(page.getByTestId('production-resource-Gold')).toContainText('27 人');
  await expect(page.getByTestId('production-resource-Gold')).toContainText('理论 26.01 人');
  await expect(page.getByTestId('production-resource-Stone')).toHaveCount(0);
  await expect(page.locator('.production-dist-bar')).toHaveCount(0);
  const supplyRates = page.getByTestId('production-rates');
  await expect(supplyRates).not.toHaveAttribute('open', '');
  await supplyRates.locator('summary').click();
  await expect(page.getByTestId('production-rate-Stone')).toContainText('每村民 17.01 / 分钟');
  await expect(page.getByTestId('army-supply-rate')).toHaveText(['9 名 / 分钟', '9.82 名 / 分钟', '1.07 名 / 分钟']);
  await page.getByRole('link', { name: '返回原阵容账本', exact: true }).click();
  await expect(page.getByTestId('army-cost-page')).toBeVisible();
  await expect(page.getByText('原兵种、数量和研究状态未更改。')).toBeVisible();
  expect(hashParams(page).toString(), '返回后的原阵容账本查询逐字一致').toBe(ledgerQuery);
});

test('issue 2158 E2E-6：八种可读关键状态 × 十档宽度 × 浅深主题零横溢、字号、热区、数字折行与 64 组 Axe', async ({ page, openHash }) => {
  test.setTimeout(480_000);
  for (const state of MATRIX_STATES) {
    for (const width of WIDTHS) {
      await openHash(state.route, { ready: state.ready, viewport: { width, height: 960 }, theme: 'light', waitFonts: true });
      if (state.readyText) await expect(page.getByText(state.readyText).first()).toBeVisible();
      await expectResponsiveState(page, state.name, width, 'light');
      await applyTheme(page, 'dark');
      await expectResponsiveState(page, state.name, width, 'dark');
    }
  }
});

test('issue 2158 E2E-7：懒加载中状态保持、读取失败态十档宽度双主题、8 组 Axe 与零控制台错误', async ({ browser }) => {
  test.setTimeout(300_000);
  const treesChunk = /\/assets\/trees-[^/]+\.js$/;
  const loadingContext = await browser.newContext({ viewport: { width: 1280, height: 960 } });
  const loadingPage = await loadingContext.newPage();
  const assertLoadingNoErrors = watchPageErrors(loadingPage);
  let releaseTrees!: () => void;
  const holdTrees = new Promise<void>((resolve) => (releaseTrees = resolve));
  let heldTreesRequests = 0;
  await loadingPage.route(treesChunk, async (route) => {
    heldTreesRequests += 1;
    await holdTrees;
    await route.continue();
  });
  await loadingPage.goto('./#/production', { waitUntil: 'domcontentloaded' });
  await expect(loadingPage.getByText('正在加载文明、单位与生产资料。', { exact: true })).toBeVisible();
  await expect(loadingPage.getByRole('heading', { level: 1, name: '持续生产', exact: true })).toBeVisible();
  await expect(loadingPage.locator('header.tool-head.prod-head .ds-kicker')).toHaveCount(0);
  await expect(loadingPage.getByRole('navigation', { name: '生产模式' }).getByRole('link', { name: '持续生产', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  expect(heldTreesRequests, '必须实际拦截 trees 懒加载分包').toBe(1);
  releaseTrees();
  await expect(loadingPage.getByTestId('production-total')).toBeVisible();
  assertLoadingNoErrors();
  await loadingContext.close();
  for (const width of WIDTHS) {
    const context = await browser.newContext({ viewport: { width, height: 960 } });
    const isolated = await context.newPage();
    const assertNoErrors = watchPageErrors(isolated);
    await isolated.route(treesChunk, (route) =>
      route.fulfill({ status: 200, contentType: 'text/javascript', body: 'throw new Error("simulated trees chunk failure")' }),
    );
    await openHashInPage(isolated, '/production', { ready: 'main [role="alert"]', viewport: { width, height: 960 }, theme: 'light', waitFonts: true });
    await expect(isolated.getByText('生产资料加载失败，请刷新页面重试。', { exact: true })).toBeVisible();
    await expect(isolated.getByRole('button', { name: '刷新重试', exact: true })).toBeVisible();
    await expectResponsiveState(isolated, '读取失败', width, 'light');
    await applyTheme(isolated, 'dark');
    await expectResponsiveState(isolated, '读取失败', width, 'dark');
    assertNoErrors();
    await context.close();
  }
});
