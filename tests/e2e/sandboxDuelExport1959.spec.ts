/**
 * 沙盘时间节点一键带参送入单位 PK（#/duel）全链路 E2E（issue 1959 · 覆盖 AC2 与 UX 验收清单）。
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

async function setTheme(page: Page, theme: 'light' | 'dark') {
  await page.evaluate((value) => {
    localStorage.setItem('aoe2-theme', value);
    document.documentElement.dataset.theme = value;
  }, theme);
}

async function pickCivInModal(page: Page, pickerId: string, en: string) {
  await page.locator(`#${pickerId}`).click();
  await page.locator('.cp-panel .cp-q').fill(en);
  await page.locator(`.cp-panel [role="option"][data-civ="${en}"]`).click();
  await expect(page.locator(`#${pickerId}`)).toHaveAttribute('data-value', en);
}

async function assertModalMetrics(page: Page, label: string) {
  const report = await page.evaluate(() => {
    const docOverflow = document.documentElement.scrollWidth > window.innerWidth;
    const modal = document.querySelector('[data-testid="sde-modal"]');
    const modalOverflow = modal ? modal.scrollWidth > modal.clientWidth + 1 : true;
    const nativeSelects = modal ? modal.querySelectorAll('select').length : -1;
    const wrappedNw: string[] = [];
    const tinyControls: string[] = [];
    if (modal) {
      for (const el of modal.querySelectorAll('.num.nw, .nw')) {
        const style = getComputedStyle(el);
        const rects = Array.from(el.getClientRects()).filter((r) => r.width > 0 && r.height > 0);
        if (!rects.length) continue;
        const rows = new Set(rects.map((r) => Math.round(r.top / 4)));
        if (style.whiteSpace !== 'nowrap' || rows.size > 1) {
          wrappedNw.push(`${(el.textContent ?? '').trim()}(rows=${rows.size})`);
        }
      }
      for (const el of modal.querySelectorAll('button, a.sde-cta, input[type="text"]')) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (r.height < 43.5 || r.width < 43.5) {
          const text = (el.textContent ?? el.getAttribute('aria-label') ?? '').trim().slice(0, 24);
          tinyControls.push(`${el.tagName}:${text}:${r.width.toFixed(1)}x${r.height.toFixed(1)}`);
        }
      }
    }
    return { docOverflow, modalOverflow, nativeSelects, wrappedNw, tinyControls };
  });
  expect(report.docOverflow, `${label} docOverflow`).toBe(false);
  expect(report.modalOverflow, `${label} modalOverflow`).toBe(false);
  expect(report.nativeSelects, `${label} native <select>`).toBe(0);
  expect(report.wrappedNw, `${label} wrapped .nw`).toEqual([]);
  expect(report.tinyControls, `${label} tiny controls`).toEqual([]);
}

test('issue 1959 E2E-1 A/B 纵深入口 1（含僧侣剥离与混编调行序）、复制链接、直达 #/duel 战果、空白会话复现与后退返回', async ({ browser, page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  await page.setViewportSize({ width: 1280, height: 900 });
  const abUrl =
    './#/sandbox?mode=ab&v=1&civ=Franks&age=3&bld=101:1,104:1&tech=14,202&prod=83:109:1,38:101:1,125:104:1&hz=25' +
    '&b_civ=Britons&b_bld=87:2,12:1&b_prod=83:109:1,24:87:2,358:12:1&b_hz=25';
  await page.goto(abUrl);
  await expect(page.getByTestId('sbx-macro-section')).toBeVisible({ timeout: 25_000 });

  // 入口 ① 位于冻结槽位 data-slot="macro-timebar-actions"
  const launchBtn = page.locator('[data-slot="macro-timebar-actions"] [data-testid="sbx-macro-duel-btn"]');
  await expect(launchBtn).toBeVisible();
  await expect(launchBtn).toContainText('25:00');
  await launchBtn.click();

  const modal = page.getByTestId('sde-modal');
  await expect(modal).toBeVisible();
  await expect(modal.getByTestId('sde-proto-pill')).toContainText('混编实战（m=mix）');
  await assertModalMetrics(page, 'ab-mix-monk 1280 light');

  // 核对 A 方僧侣 125 自动剥离并显式披露在省略明细区，且不进入主力行
  await expect(modal.getByTestId('sde-rows-a')).toContainText('骑士');
  await expect(modal.getByTestId('sde-rows-a')).not.toContainText('僧侣');
  await expect(modal.getByTestId('sde-omissions')).toBeVisible();
  await expect(modal.getByTestId('sde-omissions')).toContainText('僧侣');
  await expect(modal.getByTestId('sde-boundary-note')).toContainText('仅送入该时刻已成军的可战单位');

  // 核对 B 方默认受击顺序：长枪兵 358（第 1 排前排）在前，弩手 24（第 2 排后排）在后，点击上移交换行序
  const rowsB = modal.locator('[data-testid="sde-rows-b"] > li');
  await expect(rowsB).toHaveCount(2);
  await expect(rowsB.nth(0)).toHaveAttribute('data-unit-id', '358');
  await expect(rowsB.nth(1)).toHaveAttribute('data-unit-id', '24');
  await modal.getByTestId('sde-move-up-b-24').click();
  await expect(rowsB.nth(0)).toHaveAttribute('data-unit-id', '24');
  await expect(rowsB.nth(1)).toHaveAttribute('data-unit-id', '358');

  // 读取语义 <a href="#/duel?..."> 并验证复制链接按钮可用
  const goLink = modal.getByTestId('sde-go-duel');
  const href = await goLink.getAttribute('href');
  expect(href).toMatch(/^#\/duel\?m=mix&/);
  expect(href).toContain('rule=frontline-v2');
  await expect(modal.getByTestId('sde-copy-link')).toBeEnabled();
  await modal.getByTestId('sde-copy-link').click();
  await expect(modal.getByTestId('sde-share-status')).toBeVisible();

  // 左键点击同页 SPA 直达 #/duel，验证零报错、无数据版本告警、行序一致并出战果
  await goLink.click();
  await expect(page).toHaveURL(/#\/duel\?m=mix&/);
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-testid="mixed-data-mismatch"]')).toHaveCount(0);
  const duelQuery = new URLSearchParams(page.url().split('?')[1]);
  const mb = JSON.parse(duelQuery.get('mb')!) as { rows: { uid: string }[] };
  expect(mb.rows.map((r) => r.uid)).toEqual(['24', '358']);
  const duelUrl = page.url();

  // 空白独立会话打开分享链接，验证 100% 复现
  const freshCtx = await browser.newContext();
  const freshPage = await freshCtx.newPage();
  await freshPage.setViewportSize({ width: 1280, height: 900 });
  await freshPage.goto(duelUrl);
  await expect(freshPage.getByTestId('mixed-result')).toBeVisible({ timeout: 20_000 });
  await freshCtx.close();

  // 浏览器后退返回 #/sandbox
  await page.goBack();
  await expect(page).toHaveURL(/#\/sandbox\?mode=ab/);
  await expect(page.getByTestId('sbx-macro-section')).toBeVisible({ timeout: 20_000 });
  expect(errors).toEqual([]);
});

test('issue 1959 E2E-2 经典 maa-archers-18 入口 ④、Generic CivPicker 补选、分层 Esc、P1-3 侦察开关与单方案标杆/自由替换', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/sandbox?bo=maa-archers-18');
  await expect(page.getByTestId('tl-launch-duel')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('tl-launch-duel').click();

  const modal = page.getByTestId('sde-modal');
  await expect(modal).toBeVisible({ timeout: 20_000 });

  // 1. Generic 首帧阻断 + P1-3 初始侦察复选框禁用且零 null + 单方案 B 侧直接对齐封建标杆（0 红框）
  await expect(modal.getByTestId('sde-proto-pill')).toContainText('待补全后可验算');
  await expect(modal.getByTestId('sde-go-duel')).toBeDisabled();
  await expect(modal.getByTestId('sde-copy-link')).toBeDisabled();
  const scoutInput = modal.locator('#sde-include-scout');
  await expect(scoutInput).toBeDisabled();
  await expect(modal.locator('.sde-scout-toggle')).toContainText('计入初始侦察单位（+1）');
  await expect(modal.locator('.sde-scout-toggle')).not.toContainText('null');
  await expect(modal.getByTestId('sde-scout-note')).toContainText('请先指定具体对战文明');
  await expect(modal.locator('[data-opponent-preset="feudal-scouts-4"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(modal.locator('#sde-opp-unit')).not.toHaveAttribute('aria-invalid', 'true');

  // 2. 分层 Escape：打开 CivPicker 后首按 Esc 仅关闭 CivPicker，预览弹层保持打开
  await modal.locator('#sde-civ-a').click();
  await expect(page.locator('.cp-panel')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.cp-panel')).toHaveCount(0);
  await expect(modal).toBeVisible();

  // 3. 指定 Franks 后立即解锁：绿标「已从通用指定」、侦察开关解锁含「斥候骑兵」、含「箭羽」显式军科
  await pickCivInModal(page, 'sde-civ-a', 'Franks');
  await expect(modal.getByTestId('sde-generic-resolved-a')).toContainText('已从通用指定');
  await expect(scoutInput).toBeEnabled();
  await expect(modal.locator('.sde-scout-toggle')).toContainText('计入初始侦察单位（+1 · 斥候骑兵）');
  await expect(modal.getByTestId('sde-techs-a')).toContainText('箭羽');
  await expect(modal.getByTestId('sde-proto-pill')).toContainText('混编实战（m=mix）');

  // 3b. R1 P1-1 回归：勾选侦察升至 4 兵种 → 改勾主力含 448 → 取消侦察回到 3 兵种，零 invalid_selection 死锁且 3 兵种全部恢复
  await scoutInput.check();
  const candA = modal.getByTestId('sde-candidates-a');
  await expect(candA).toBeVisible();
  await candA.locator('label', { hasText: '步弓手' }).locator('input[type="checkbox"]').uncheck();
  await candA.locator('label', { hasText: '长矛兵' }).locator('input[type="checkbox"]').check();
  await scoutInput.uncheck();
  await expect(candA).toHaveCount(0);
  await expect(modal.getByTestId('sde-proto-pill')).toContainText('混编实战（m=mix）');
  await expect(modal.getByTestId('sde-copy-link')).toBeEnabled();
  await expect(modal.getByTestId('sde-rows-a')).toContainText('武士');
  await expect(modal.getByTestId('sde-rows-a')).toContainText('步弓手');
  await expect(modal.getByTestId('sde-rows-a')).toContainText('长矛兵');
  await expect(modal).not.toContainText('所选兵种不在当前时刻可战清单内');

  // 3c. R1 P1-2 回归：勾选侦察后仍可自由切换阿兹特克/玛雅/瞿折罗，初始侦察自动切换为新文明专属侦察且保持就绪
  await scoutInput.check();
  await pickCivInModal(page, 'sde-civ-a', 'Aztecs');
  await expect(modal.locator('.sde-scout-toggle')).toContainText('计入初始侦察单位（+1 · 鹰斥候）');
  await expect(modal.getByTestId('sde-proto-pill')).toContainText('混编实战（m=mix）');
  await pickCivInModal(page, 'sde-civ-a', 'Mayans');
  await expect(modal.locator('.sde-scout-toggle')).toContainText('计入初始侦察单位（+1 · 鹰斥候）');
  await pickCivInModal(page, 'sde-civ-a', 'Gurjaras');
  await expect(modal.locator('.sde-scout-toggle')).toContainText('计入初始侦察单位（+1 · 骆驼斥候）');
  await expect(modal.getByTestId('sde-proto-pill')).toContainText('混编实战（m=mix）');
  await scoutInput.uncheck();
  await pickCivInModal(page, 'sde-civ-a', 'Franks');

  // 4. 切换同龄标杆预设（6 步弓手）并通过 UnitOptionPicker 自由替换 B 侧兵种，确认零原生 <select>
  await modal.locator('[data-opponent-preset="feudal-archers-6"]').click();
  await expect(modal.locator('#sde-opp-qty')).toHaveValue('6');
  await modal.locator('#sde-opp-unit').click();
  const unitPicker = page.getByRole('dialog', { name: 'B 方对手兵种', exact: true });
  await expect(unitPicker).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(unitPicker).toHaveCount(0);
  await expect(modal).toBeVisible();
  await modal.locator('#sde-opp-unit').click();
  await expect(unitPicker).toBeVisible();
  await unitPicker.locator('[data-unit="7"]').click(); // 掷矛手
  await expect(modal.locator('#sde-opp-unit')).toHaveAttribute('data-value', '7');
  await assertModalMetrics(page, 'maa-archers-18 single 1280');

  // 4b. R1 P2-2 回归：精确 900px 宽度下右栏 #sde-opp-civ 弹层右对齐不越界，且桌面端高度受限不溢出底边
  await page.setViewportSize({ width: 900, height: 900 });
  await modal.locator('#sde-opp-civ').click();
  const oppPanelRect = await page.locator('.sde-side-b .cp-panel').evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { right: Math.ceil(r.right), height: Math.ceil(r.height) };
  });
  expect(oppPanelRect.right).toBeLessThanOrEqual(900);
  expect(oppPanelRect.height).toBeLessThanOrEqual(305);
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1280, height: 900 });

  // 5. 直达 #/duel?m=mix 并出战果，后退返回经典时间线
  await modal.getByTestId('sde-go-duel').click();
  await expect(page).toHaveURL(/#\/duel\?m=mix&/);
  await expect(page.getByTestId('mixed-result')).toBeVisible({ timeout: 20_000 });
  await page.goBack();
  await expect(page).toHaveURL(/#\/sandbox\?bo=maa-archers-18/);
  expect(errors).toEqual([]);
});

test('issue 1959 E2E-3 入口 ③a（result-snapshot-actions）、0 兵禁跳与跳首兵、非法时刻草稿与 Esc 回焦', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/sandbox?mode=custom&v=1&civ=Franks&age=3&bld=101:2&tech=14,202&prod=83:109:1,38:101:2&hz=25');
  const launchBtn = page.locator('[data-slot="result-snapshot-actions"] [data-testid="cbo-horizon-duel-btn"]');
  await expect(launchBtn).toBeVisible({ timeout: 25_000 });
  await expect(launchBtn).toContainText('25:00');
  await launchBtn.click();

  const modal = page.getByTestId('sde-modal');
  await expect(modal).toBeVisible();
  await expect(modal.getByTestId('sde-proto-pill')).toContainText('单兵 N vs M（m=n）');

  // 1. 切到 10:00（早于首名骑士完工）→ 0 兵空态禁跳 + 禁用复制链接 + 一键跳首兵恢复就绪
  const timeInput = modal.locator('#sde-time-input');
  await timeInput.fill('10:00');
  await expect(modal.getByTestId('sde-empty-a')).toBeVisible();
  await expect(modal.getByTestId('sde-go-duel')).toBeDisabled();
  await expect(modal.getByTestId('sde-copy-link')).toBeDisabled();
  await modal.getByTestId('sde-jump-first-a').click();
  await expect(modal.getByTestId('sde-empty-a')).toHaveCount(0);
  await expect(modal.getByTestId('sde-go-duel')).toBeVisible();
  await expect(modal.getByTestId('sde-copy-link')).toBeEnabled();

  // 2. 非法时刻草稿 99:99 → 保留草稿、aria-invalid="true"、条件 aria-describedby、禁用导出，修正后卸载属性
  await timeInput.fill('99:99');
  await expect(timeInput).toHaveValue('99:99');
  await expect(timeInput).toHaveAttribute('aria-invalid', 'true');
  await expect(timeInput).toHaveAttribute('aria-describedby', 'sde-time-err');
  await expect(modal.getByTestId('sde-go-duel')).toBeDisabled();
  await timeInput.fill('25:00');
  expect(await timeInput.getAttribute('aria-invalid')).toBeNull();
  expect(await timeInput.getAttribute('aria-describedby')).toBeNull();
  await expect(modal.getByTestId('sde-copy-link')).toBeEnabled();

  // 3. 无内层选择器时按 Esc 关闭弹层并回焦触发钮
  await page.keyboard.press('Escape');
  await expect(modal).toHaveCount(0);
  await expect(launchBtn).toBeFocused();

  // 4. 验证 m=n 单兵直达 #/duel 正常计算无报错
  await launchBtn.click();
  await expect(modal).toBeVisible();
  await modal.getByTestId('sde-go-duel').click();
  await expect(page).toHaveURL(/#\/duel\?m=n&/);
  await expect(page.locator('#duel-res .duel-win')).toBeVisible({ timeout: 20_000 });

  // 5. 入口 ③b（未启纵深的自定义单方案 .cbo-actions 常规按钮）
  await page.goto('./#/sandbox?mode=custom&v=1&civ=Franks&age=3&bld=101:2&tech=14,202&prod=83:109:1,38:101:2');
  const steadyBtn = page.getByTestId('cbo-steady-duel-btn');
  await expect(steadyBtn).toBeVisible({ timeout: 25_000 });
  await steadyBtn.click();
  await expect(modal).toBeVisible();
  await expect(modal.getByTestId('sde-proto-pill')).toContainText('单兵 N vs M（m=n）');
  await modal.getByTestId('sde-cancel').click();
  await expect(modal).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('issue 1959 E2E-4 390/360px 浅深双主题零溢出、A/B 首屏 kpiBottom <= 844px、44px 热区与 Axe WCAG 2A/2AA 0 违规', async ({ page }) => {
  test.setTimeout(150_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  const viewports: readonly (readonly [number, number, 'light' | 'dark'])[] = [
    [1280, 900, 'dark'],
    [390, 844, 'light'],
    [360, 844, 'dark'],
  ];

  const abUrl = './#/sandbox?mode=ab&v=1&civ=Franks&age=3&bld=101:2&tech=14,202&prod=83:109:1,38:101:2&hz=25&b_bld=109:2&b_prod=83:109:3&b_hz=25';

  for (const [width, height, theme] of viewports) {
    await page.setViewportSize({ width, height });
    await page.goto(abUrl);
    await setTheme(page, theme);
    await expect(page.getByTestId('sbx-macro-section')).toBeVisible({ timeout: 25_000 });

    if (width <= 390) {
      const kpiBottom = await page.getByTestId('sbx-kpi-grid').evaluate((el) => Math.ceil(el.getBoundingClientRect().bottom));
      expect(kpiBottom, `ab ${width}/${theme} kpiBottom <= 844`).toBeLessThanOrEqual(844);
    }

    await page.getByTestId('sbx-macro-duel-btn').click();
    const modal = page.getByTestId('sde-modal');
    await expect(modal).toBeVisible();
    await assertModalMetrics(page, `ab-modal ${width} ${theme}`);

    const axe = await new AxeBuilder({ page }).include('[data-testid="sde-modal"]').withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(axe.violations, `axe modal ${width}/${theme}`).toEqual([]);

    await modal.getByTestId('sde-cancel').click();
    await expect(modal).toHaveCount(0);
  }

  // 入口 ②（非纵深 A/B 常规稳态挂载于 .sbx-secondary-actions）
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/sandbox?mode=ab&v=1&bo=scouts-18&civ=Magyars');
  await expect(page.getByTestId('sbx-ab-duel-btn')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('sbx-ab-duel-btn').click();
  await expect(page.getByTestId('sde-modal')).toBeVisible();
  await expect(page.getByTestId('sde-modal').getByTestId('sde-proto-pill')).toContainText('混编实战（m=mix）');
  expect(errors).toEqual([]);
});
