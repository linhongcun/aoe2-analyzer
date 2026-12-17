import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, expectTouchTargets, test, type Page } from './fixtures';

const DESKTOP = { width: 1280, height: 900 };
const MOBILE = { width: 390, height: 844 };
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] as const;

async function expectNoDuelLink(page: Parameters<typeof expectNoHorizontalOverflow>[0]) {
  await expect(page.locator('#fm-duel')).toBeDisabled();
  expect(await page.locator('#fm-duel').getAttribute('href')).toBeNull();
}

async function expectQuickKindCardsNoOverflow(page: Page, label: string) {
  const metrics = await page.locator('.fm-quick-kind-card').evaluateAll((cards) => {
    const rows = cards.map((card) => {
      const element = card as HTMLElement;
      const rect = card.getBoundingClientRect();
      const text = card.querySelector('.fm-quick-kind-copy b')?.getBoundingClientRect();
      return {
        id: card.getAttribute('data-testid') ?? '',
        clientWidth: element.clientWidth,
        scrollWidth: element.scrollWidth,
        clientHeight: element.clientHeight,
        width: rect.width,
        height: rect.height,
        left: rect.left,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom,
        labelRight: text?.right ?? rect.left,
      };
    });
    const overlaps: string[] = [];
    for (let i = 0; i < rows.length; i += 1) {
      for (let j = i + 1; j < rows.length; j += 1) {
        const a = rows[i]!;
        const b = rows[j]!;
        const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (overlapX > 1 && overlapY > 1) overlaps.push(`${a.id} × ${b.id}`);
      }
    }
    return { rows, overlaps };
  });

  expect(metrics.rows, `${label} 六枚敌情大类按钮`).toHaveLength(6);
  expect(metrics.overlaps, `${label} 敌情按钮零撞叠`).toEqual([]);
  for (const row of metrics.rows) {
    expect(row.scrollWidth, `${label} ${row.id} 内容不溢出按钮`).toBeLessThanOrEqual(row.clientWidth);
    expect(row.labelRight, `${label} ${row.id} 文案右缘留有呼吸内距`).toBeLessThanOrEqual(row.right - 2 + 0.01);
    expect(row.width, `${label} ${row.id} 触控宽`).toBeGreaterThanOrEqual(44);
    expect(row.height, `${label} ${row.id} 触控高`).toBeGreaterThanOrEqual(44);
  }
}

async function expectAgeStepTopsNoOverflow(page: Page, label: string) {
  const rows = await page.locator('.fm-age-step-top').evaluateAll((tops) =>
    tops.map((top, index) => {
      const element = top as HTMLElement;
      return { index, clientWidth: element.clientWidth, scrollWidth: element.scrollWidth };
    }),
  );
  expect(rows, `${label} 三格时代步骤条`).toHaveLength(3);
  for (const row of rows) {
    expect(row.scrollWidth, `${label} 时代 ${row.index + 1} 顶行零溢边`).toBeLessThanOrEqual(row.clientWidth);
  }
}

async function expectEnemyBarUsesTwoRows(page: Page, label: string) {
  const areas = await page.locator('.fm-enemy-bar-main').evaluate((el) => getComputedStyle(el).gridTemplateAreas);
  expect(areas, `${label} 敌情条使用双行布局`).toContain('quick quick');
}

async function expectSingleVisibleRouteTitle(page: Page, title: string, anchorId: string) {
  await expect(page.locator('.fm-roster-route-name')).toHaveText(title);
  const counts = await page.evaluate(
    ({ title: expectedTitle, anchorId: expectedAnchorId }) => {
      const exact = [...document.querySelectorAll('h3, p')].filter((el) => el.textContent?.trim() === expectedTitle);
      const anchor = document.getElementById(expectedAnchorId);
      return {
        rosterCount: exact.filter((el) => el.classList.contains('fm-roster-route-name')).length,
        nonAnchorCount: exact.filter((el) => !el.classList.contains('fm-route-anchor-heading')).length,
        anchorClass: anchor?.className ?? '',
      };
    },
    { title, anchorId },
  );
  expect(counts.rosterCount, `${title} 在配兵卡呈现一次`).toBe(1);
  expect(counts.nonAnchorCount, `${title} 可见标题总数`).toBe(1);
  expect(counts.anchorClass, `${title} 锚点标题保持视觉隐藏`).toContain('fm-route-anchor-heading');
  expect(counts.anchorClass, `${title} 不再渲染可见面板标题`).not.toContain('fm-route-title-visible');

  const anchor = page.locator(`#${anchorId}`);
  await expect(anchor).toBeVisible();
  await anchor.focus();
  await expect(anchor).toBeFocused();
  const box = await anchor.boundingBox();
  expect(box?.width ?? 0, `${title} 锚点可定位宽`).toBeGreaterThan(0);
  expect(box?.height ?? 0, `${title} 锚点可定位高`).toBeGreaterThan(0);
}

test('唯一选代入口：顶栏无旧时代控件、真切代播报重置且一次后退恢复', async ({ page, openHash }) => {
  await openHash('/formations?civ=Franks&age=4&route=franks-paladin-skirmisher&kind=rush&n=36&pick=6', {
    ready: '#formation-franks-paladin-skirmisher',
    viewport: DESKTOP,
    theme: 'light',
  });

  await expect(page.getByTestId('formations-age-picker')).toHaveCount(0);
  await expect(page.locator('.formation-tri-age-path, [data-testid^="fm-tri-preview-"], .formation-age-badge')).toHaveCount(0);
  await expect(page.locator('[data-testid="fm-age-stepper"]')).toHaveCount(1);
  await expect(page.locator('[aria-current="step"]')).toHaveCount(1);
  await expect(page.getByTestId('fm-tri-age-4')).toHaveAttribute('aria-current', 'step');
  for (const age of [2, 3, 4] as const) {
    const box = await page.getByTestId(`fm-tri-age-${age}`).boundingBox();
    expect(box?.width ?? 0, `时代 ${age} 宽`).toBeGreaterThanOrEqual(44);
    expect(box?.height ?? 0, `时代 ${age} 高`).toBeGreaterThanOrEqual(44);
  }

  const before = new URL(page.url()).hash;
  await page.getByTestId('fm-tri-age-3').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Franks&age=3$/);
  await expect(page.getByTestId('fm-switch-notice')).toHaveText('已切换到城堡时代。已重置路线、对手、调整、研究、人数和生产建筑。');
  await expect(page.getByTestId('fm-switch-notice')).toHaveAttribute('role', 'status');
  await expect(page.getByTestId('fm-tri-age-3')).toHaveAttribute('aria-current', 'step');
  await expectNoDuelLink(page);

  await page.goBack();
  await expect(page).toHaveURL(new RegExp(before.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  await expect(page.getByTestId('fm-tri-age-4')).toHaveAttribute('aria-current', 'step');
  await expect(page.locator('[data-testid^="fm-tri-preview-"]')).toHaveCount(0);
  await expect(page.locator('ul[role="status"], ol[role="status"]')).toHaveCount(0);
});

test('帝王三档整卡入口：无嵌套控件，缺档诚实禁用且仍可聚焦', async ({ page, openHash }) => {
  await openHash('/formations?civ=Franks&age=4&route=franks-throwing-axeman-light-cav', {
    ready: '[data-testid="fm-tier-card-balanced"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  const cards = page.locator('[data-testid^="fm-tier-card-"]');
  await expect(cards).toHaveCount(3);
  for (const id of ['high', 'balanced', 'low'] as const) {
    const card = page.getByTestId(`fm-tier-card-${id}`);
    await expect(card).toBeVisible();
    expect(await card.evaluate((el) => el.tagName)).toBe('BUTTON');
    await expect(card).toHaveAttribute('aria-pressed', id === 'balanced' ? 'true' : 'false');
    await expect(card.locator('button, a, input')).toHaveCount(0);
  }
  await expect(page.getByTestId('fm-tier-gold-high')).toContainText('1,500 金');
  await expect(page.getByTestId('fm-tier-gold-balanced')).toContainText('375 金');
  await expect(page.getByTestId('fm-tier-card-low')).toContainText('长戟兵＋轻型骑兵');
  await expect(page.getByTestId('fm-tier-card-low')).not.toHaveAttribute('aria-disabled', 'true');
  await page.getByTestId('fm-tier-card-low').click();
  await expect(page).toHaveURL(/route=franks-halberdier-light-cavalry-zero-gold/);
  await expect(page.getByTestId('fm-tier-card-low')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('0 金');

  await openHash('/formations?civ=Byzantines&age=4&route=byzantines-cataphract', {
    ready: '[data-testid="fm-tier-card-high"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expect(page.getByTestId('fm-tier-card-high')).toContainText('暂未收录');
  await expect(page.getByTestId('fm-tier-card-high')).toHaveAttribute('aria-disabled', 'true');
  const beforeHighClick = new URL(page.url()).hash;
  await page.getByTestId('fm-tier-card-high').click({ force: true });
  await expect(page).toHaveURL(new RegExp(beforeHighClick.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  await expect(page.getByTestId('fm-tier-card-high')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('fm-tier-card-balanced')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('fm-tier-card-high').focus();
  await expect(page.getByTestId('fm-tier-card-high')).toBeFocused();

  await openHash('/formations?civ=Incas&age=4&route=incas-halberdier-slinger-zero-gold', {
    ready: '[data-testid="fm-tier-card-low"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expect(page.locator('[data-testid^="fm-tier-card-"]')).toHaveCount(3);
  await expect(page.getByTestId('fm-tier-card-high')).not.toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByTestId('fm-tier-card-balanced')).not.toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByTestId('fm-tier-card-low')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('fm-tier-card-low')).toContainText('0 金');
  await expect(page.getByTestId('fm-gold-tiers-panel')).toContainText('免金仅指训练补兵不耗金');

  await openHash('/formations?civ=Muisca&age=4&route=muisca-arbalester-temple-champi', {
    ready: '[data-testid="fm-tier-card-high"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expect(page.getByTestId('fm-tier-card-high')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('fm-tier-card-balanced')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('fm-tier-card-balanced')).not.toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByTestId('fm-tier-card-low')).not.toHaveAttribute('aria-disabled', 'true');

  await openHash('/formations?civ=Gurjaras&age=4&route=gurjaras-camel-elephant-archer', {
    ready: '[data-testid="fm-tier-card-high"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expect(page.getByTestId('fm-tier-card-high')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('fm-tier-card-balanced')).not.toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByTestId('fm-tier-card-low')).toHaveAttribute('aria-disabled', 'true');
});

test('成型费用只有核价出口，持续生产独立在行动区；核费明细关闭严格 0px', async ({ page, openHash }) => {
  await openHash('/formations?civ=Franks&age=4&route=franks-paladin-skirmisher', {
    ready: '[data-testid="fm-batch-cost-card"]',
    viewport: DESKTOP,
    theme: 'light',
  });

  await expect(page.getByTestId('fm-batch-cost-card').locator('[class*="sharebar"]')).toHaveCount(0);
  await expect(page.getByTestId('fm-batch-cost-card').locator('text=用金占比')).toHaveCount(0);
  const trainTotal = page.getByTestId('fm-train-total-link');
  await expect(trainTotal).toBeVisible();
  expect(await trainTotal.getAttribute('href')).toContain('mode=train-total');
  await expect(page.getByTestId('fm-production-confirm')).toBeVisible();
  expect(await page.locator('#fm-production-confirm').getAttribute('data-production-href')).toContain('rows=');

  await page.getByTestId('fm-total-input').fill('1');
  const copyButton = page.getByTestId('formation-copy-link');
  await expect(copyButton).toBeDisabled();
  const copyHintId = await copyButton.getAttribute('aria-describedby');
  expect(copyHintId).toBeTruthy();
  await expect(page.locator(`[id="${copyHintId}"]`)).toHaveText('当前存在冲突或越界参数，请先更正后再复制链接');
  await page.getByTestId('fm-fix-total').click();
  await expect(copyButton).toBeEnabled();

  const details = page.getByTestId('fm-batch-cost-details');
  const toggle = page.getByTestId('fm-batch-cost-toggle');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(details).toBeHidden();
  const closed = await details.evaluate((el) => ({ height: el.getBoundingClientRect().height, display: getComputedStyle(el).display }));
  expect(closed).toEqual({ height: 0, display: 'none' });

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(details).toBeVisible();
  expect((await details.boundingBox())?.height ?? 0).toBeGreaterThan(44);
  await toggle.click();
  await expect(details).toBeHidden();
  expect(await details.evaluate((el) => el.getBoundingClientRect().height)).toBe(0);
});

test('PK 提示单处呈现、未知敌情禁用且无空对手链接，巨投排除只写一次', async ({ page, openHash }) => {
  await openHash('/formations?civ=Franks&age=4', { ready: '#formation-franks-paladin-skirmisher', viewport: DESKTOP, theme: 'light' });
  await expectNoDuelLink(page);
  await expect(page.getByTestId('fm-empty-duel-hint')).toHaveText('尚未确认对手主力，请先填写敌情。');
  await expect(page.getByText('尚未确认对手主力，请先填写敌情。')).toHaveCount(1);

  await openHash('/formations?civ=Saxons&route=saxons-retainer-tower&kind=rush&eg=1', {
    ready: '#fm-duel',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expect(page.getByTestId('fm-trebuchet-note')).toHaveCount(1);
  await expect(page.getByTestId('fm-trebuchet-note')).toHaveText('原队 30 名，巨型投石机 2 名不支持 PK。只送 28 名野战单位，不补足。核费与生产仍保留巨投。');
  await expect(page.getByText(/巨型投石机 2 名不支持 PK/)).toHaveCount(1);
  const href = await page.locator('#fm-duel').getAttribute('href');
  expect(href).toBeTruthy();
  expect(decodeURIComponent(href!)).not.toContain('"uid":"331"');
});

test('敌情类别不预填具体主力，差量提案内联且研究依据只有一处', async ({ page, openHash }) => {
  await openHash('/formations?civ=Britons&age=2', { ready: '#formation-britons-archer-progression', viewport: DESKTOP, theme: 'light' });
  await page.getByTestId('fm-quick-kind-rush').click();
  await expect(page).toHaveURL(/kind=rush/);
  await expect(page.getByTestId('fm-enemy-summary')).toContainText('仅知大类');
  await expect(page.getByTestId('fm-enemy-summary')).not.toContainText('法兰克');
  await expectNoDuelLink(page);
  await expect(page.getByTestId('fm-advice-diff')).toBeVisible();
  await expect(page.getByTestId('fm-advice-diff').locator('.fm-diff-chip')).toHaveCount(1);
  await expect(page.getByTestId('fm-use-example')).toBeVisible();

  await expect(page.locator('[data-testid="formation-readiness"]')).toHaveCount(1);
  await expect(page.getByTestId('fm-cost-notes-toggle')).toHaveAttribute('aria-controls', /cost-notes/);
  await page.getByTestId('fm-cost-notes-toggle').click();
  await expect(page.getByTestId('fm-cost-notes-body')).toBeVisible();
  await expect(page.getByTestId('fm-cost-notes-body')).toContainText('各训一批');
  await expect(page.getByTestId('fm-cost-notes-body')).toContainText('满产每分钟');
  await expect(page.getByTestId('fm-cost-notes-body')).toContainText('克制关系与实算按当前内置战斗模型估算');
  await expect(page.getByTestId('fm-cost-notes-body').getByRole('link', { name: '查看科技树', exact: true })).toBeVisible();
  await expect(page.locator('ul[role="status"], ol[role="status"]')).toHaveCount(0);
});

test('敌情快捷按钮全宽零溢出零撞叠，901px 时代计数零溢边', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  await openHash('/formations?civ=Franks&age=4', {
    ready: '.fm-quick-kind-card',
    viewport: { width: 901, height: 800 },
    theme: 'dark',
    waitFonts: true,
  });
  await expect(page.getByTestId('fm-enemy-bar')).toHaveClass(/is-empty/);
  await expect(page.getByTestId('fm-tri-age-4').locator('.fm-age-step-count')).toHaveText('共 4 条');

  for (const width of [901, 960, 1040, 1101, 1280, 1440] as const) {
    await page.setViewportSize({ width, height: 800 });
    await page.waitForTimeout(60);
    const label = `默认敌情 ${width}px`;
    await expectQuickKindCardsNoOverflow(page, label);
    await expectAgeStepTopsNoOverflow(page, label);
    if (width <= 1100) await expectEnemyBarUsesTwoRows(page, label);
  }

  for (const width of [360, 390] as const) {
    await page.setViewportSize({ width, height: 844 });
    await page.waitForTimeout(60);
    await expectQuickKindCardsNoOverflow(page, `窄屏默认敌情 ${width}px`);
  }

  await openHash('/formations?civ=Franks&age=4&kind=infantry', {
    ready: '.fm-quick-kind-card',
    viewport: { width: 1101, height: 800 },
    theme: 'dark',
    waitFonts: true,
  });
  await expect(page.getByTestId('fm-enemy-bar')).toHaveClass(/has-intel/);
  for (const width of [1101, 1280, 1440] as const) {
    await page.setViewportSize({ width, height: 800 });
    await page.waitForTimeout(60);
    const label = `已报敌情 ${width}px`;
    await expectQuickKindCardsNoOverflow(page, label);
    await expectEnemyBarUsesTwoRows(page, label);
  }
});

test('单正式路线与候选路线标题只可见一次，隐藏锚点仍可聚焦定位', async ({ page, openHash }) => {
  await openHash('/formations?civ=Franks&age=2', {
    ready: '#formation-franks-feudal-scouts',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expectSingleVisibleRouteTitle(page, '封建斥候袭扰', 'formation-franks-feudal-scouts');

  await openHash('/formations?civ=Franks&age=3', {
    ready: '#formation-franks-castle-knights',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expectSingleVisibleRouteTitle(page, '城堡骑士压迫', 'formation-franks-castle-knights');

  await openHash('/formations?civ=Incas&age=4&route=incas-champi-candidate', {
    ready: '#formation-incas-champi-candidate',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expectSingleVisibleRouteTitle(page, '精锐蔷琵战士', 'formation-incas-champi-candidate');
});

test('双宽双主题响应式显著压缩、零横溢零折行、44×44 热区与 WCAG 2.1 零违规', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  for (const viewport of [DESKTOP, MOBILE, { width: 360, height: 800 }, { width: 901, height: 900 }] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash('/formations?civ=Franks&age=4&route=franks-paladin-skirmisher', {
        ready: '#formation-franks-paladin-skirmisher',
        viewport,
        theme,
        waitFonts: true,
      });
      await applyTheme(page, theme);
      const label = `${viewport.width}px ${theme}`;
      await expectNoHorizontalOverflow(page, `${label} 无横溢`);
      await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${label} 数字不折行`);
      await expect(page.locator('ul[role="status"], ol[role="status"]')).toHaveCount(0);
      if (viewport.width === 390) {
        const tabStrip = page.locator('[role="tablist"]');
        const tabMetrics = await tabStrip.evaluate((el) => ({
          clientWidth: el.clientWidth,
          scrollWidth: el.scrollWidth,
          tops: [...new Set([...el.querySelectorAll('[role="tab"]')].map((tab) => Math.round(tab.getBoundingClientRect().top)))],
        }));
        expect(tabMetrics.tops, `${label} 路线页签保持单行`).toHaveLength(1);
        expect(tabMetrics.scrollWidth, `${label} 路线页签条内局部横滚`).toBeGreaterThan(tabMetrics.clientWidth);
      }
      await expectAxeClean(page, { include: '[data-testid="formations-page"]', tags: [...AXE_TAGS], label: `${label} Axe` });
      await expectTouchTargets(page, '[data-testid="formations-page"]', `${label} 44×44 热区`);
      const height = await page.evaluate(() => document.body.scrollHeight);
      if (viewport.width >= 901) expect(height, `${label} 桌面高度显著缩短`).toBeLessThan(1900);
      else expect(height, `${label} 移动高度显著缩短`).toBeLessThan(3300);
    }
  }
});
