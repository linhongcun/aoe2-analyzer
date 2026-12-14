import { expect, hashParams, pickCiv, test } from './fixtures';

const SANDBOX_READY = '[data-testid="cbo-start-editor"]';

test.describe('Issue 2233 · 沙盘五种开局条件与可调初始资源单位配置', () => {
  test('五种开局来源标识、标准回归、中高资源首笔对账与中国关织布即时金', async ({ page, openHash }) => {
    await openHash('/sandbox?v=1&civ=Franks&age=3&hz=25', { ready: '.cbo-result', viewport: { width: 1280, height: 900 } });
    await expect(page.locator('.cbo-result-head h3')).toContainText('标准开局');
    // 切至步骤清单并展开首步开局收支核对扣费前后
    await page.getByTestId('sbx-tab-steps').click();
    const step0 = page.locator('button.tl-step').first();
    await expect(step0).toBeVisible();
    await step0.click();
    await expect(page.getByTestId('cbo-opening-ledger')).toBeVisible();
    await expect(page.getByTestId('cbo-ledger-prespend')).toContainText('200');
    await expect(page.getByTestId('cbo-ledger-after')).toContainText('150');

    // 切编辑态切换中等资源与高资源：展示资料参考标识并展开来源说明
    await page.getByTestId('sbx-edit-config-btn').click();
    await page.getByTestId('cbo-preset-medium').click();
    await expect(page.getByTestId('cbo-preset-medium')).toContainText('资料参考，可调整');
    await expect(page.getByTestId('cbo-start-input-food')).toHaveValue('500');
    await expect(page.getByTestId('cbo-start-input-wood')).toHaveValue('500');
    await expect(page.getByTestId('cbo-start-input-gold')).toHaveValue('300');
    await expect(page.getByTestId('cbo-start-input-stone')).toHaveValue('400');
    await page.getByTestId('cbo-source-toggle').click();
    await expect(page.getByTestId('cbo-source-panel')).toContainText('随机地图设置资料');
    await page.getByTestId('sbx-edit-regenerate-btn').click();
    await expect(page.locator('.cbo-result-body:not(.is-stale)')).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('sbx-tab-steps').click();
    await page.locator('button.tl-step').first().click();
    await expect(page.getByTestId('cbo-ledger-prespend')).toContainText('500');
    await expect(page.getByTestId('cbo-ledger-after')).toContainText('450');

    await page.getByTestId('sbx-edit-config-btn').click();
    await page.getByTestId('cbo-preset-high').click();
    await expect(page.getByTestId('cbo-preset-high')).toContainText('资料参考，可调整');
    await expect(page.getByTestId('cbo-start-input-food')).toHaveValue('1000');

    // 中国标准 + 关织布机：0 秒即时金 100，步骤 0 文案不含织布
    await openHash('/sandbox?v=1&civ=Chinese&age=3&loom=0&hz=25', { ready: '.cbo-result', viewport: { width: 1280, height: 900 } });
    await page.getByTestId('sbx-tab-steps').click();
    const cnStep0 = page.locator('button.tl-step').first();
    await expect(cnStep0).not.toContainText('织布');
    await cnStep0.click();
    await expect(page.getByTestId('cbo-opening-ledger')).toBeVisible();
    await expect(page.getByTestId('cbo-ledger-prespend')).toContainText('150');
    await expect(page.getByTestId('cbo-ledger-after')).toContainText('100');
  });

  test('无初始资源可解、输入校验、端点焦点不落空、13/5 超人口与切文明保留手改/恢复', async ({ page, openHash }) => {
    await openHash('/sandbox?civ=Franks', { ready: SANDBOX_READY, viewport: { width: 1280, height: 900 } });
    await page.getByTestId('cbo-preset-zero').click();
    await expect(page.getByTestId('cbo-preset-zero')).toContainText('本站试算');
    await expect(page.getByTestId('cbo-zero-stock-hint')).toBeVisible();
    await expect(page.getByTestId('cbo-start-input-food')).toHaveValue('0');

    // 端点夹紧：在 0 点减号按钮禁用且焦点仍留在输入区，不落空到 body
    const foodInput = page.getByTestId('cbo-start-input-food');
    await foodInput.fill('100');
    await page.getByTestId('cbo-start-dec-food').click();
    await expect(foodInput).toHaveValue('0');
    await expect(page.getByTestId('cbo-start-dec-food')).toBeDisabled();
    const focusedTag = await page.evaluate(() => document.activeElement?.tagName ?? '');
    expect(focusedTag).not.toBe('BODY');

    // 非法输入（前导零、小数、越界）拦截并提示
    await foodInput.fill('00');
    await expect(page.getByTestId('cbo-start-err-food')).toBeVisible();
    await expect(page.getByTestId('cbo-start-validation-alert')).toBeVisible();
    await foodInput.fill('3001');
    await expect(page.getByTestId('cbo-start-err-food')).toBeVisible();
    await foodInput.fill('0');
    await expect(page.getByTestId('cbo-start-err-food')).toHaveCount(0);

    // 无初始资源 + 封建目标真实生成
    await page.locator('.cbo-age-seg button').first().click();
    await page.getByTestId('cbo-generate').click();
    await expect(page.locator('.cbo-result')).toBeVisible({ timeout: 20_000 });
    await page.getByTestId('sbx-tab-steps').click();
    await page.locator('button.tl-step').first().click();
    await expect(page.getByTestId('cbo-opening-ledger')).toBeVisible();

    // 13/5 超人口（10 民 + 3 斥候）提示人口超容
    await page.getByTestId('sbx-edit-config-btn').click();
    await page.getByTestId('cbo-preset-standard').click();
    await page.getByTestId('cbo-start-input-villagers').fill('10');
    await page.getByTestId('cbo-start-input-scouts').fill('3');
    await expect(page.getByTestId('cbo-start-pop-pill')).toContainText('13 / 5');
    await expect(page.getByTestId('cbo-overpop-hint')).toBeVisible();

    // 切文明保留手改覆盖（含 0 值），支持单项还原与恢复本档
    await page.getByTestId('cbo-start-reset-preset').click();
    await page.getByTestId('cbo-start-input-food').fill('0');
    await page.getByTestId('cbo-start-input-wood').fill('350');
    await expect(page.getByTestId('cbo-opening-title-pill')).toContainText('自定义开局');
    await pickCiv(page, '#bociv', 'Chinese');
    await expect(page.getByTestId('cbo-start-field-food')).toHaveAttribute('data-overridden', 'true');
    await expect(page.getByTestId('cbo-start-input-wood')).toHaveValue('350');
    await page.getByTestId('cbo-start-reset-wood').click();
    await expect(page.getByTestId('cbo-start-input-wood')).toHaveValue('150');
    await page.getByTestId('cbo-start-reset-preset').click();
    await expect(page.getByTestId('cbo-opening-title-pill')).toHaveText('标准开局');
  });

  test('无城造不起恢复、Branch B 可解、地图冲突转通用与游牧受限态', async ({ page, openHash }) => {
    // 1) 无初始资源 + 0 城镇中心 -> 无合法动作诊断与一键恢复通用标准
    await openHash('/sandbox?civ=Generic', { ready: SANDBOX_READY, viewport: { width: 1280, height: 900 } });
    await page.getByTestId('cbo-preset-zero').click();
    await page.getByTestId('cbo-start-tc-0').click();
    await expect(page.getByTestId('cbo-zero-tc-hint')).toBeVisible();
    await expect(page.getByTestId('cbo-overpop-hint')).toHaveCount(0);
    await page.getByTestId('cbo-generate').click();
    await expect(page.getByTestId('cbo-no-legal-action')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('cbo-nla-adjust-wood')).toBeVisible();
    await expect(page.getByTestId('cbo-nla-adjust-stone')).toBeVisible();
    await page.getByTestId('cbo-nla-recover-standard').click();
    await expect(page.getByTestId('cbo-start-switch-modal')).toBeVisible();
    await page.getByTestId('cbo-start-switch-confirm').click();
    await page.getByTestId('sbx-edit-config-btn').click();
    await expect(page.getByTestId('cbo-start-tc-1')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('cbo-opening-title-pill')).toHaveText('标准开局');

    // 2) Branch B（0-TC + 100W/100S + 封建目标）正常求解无死锁
    await page.goto('about:blank');
    await openHash('/sandbox?v=1&civ=Generic&age=2&sv=1&sp=zero&so_tc=0&so_sc=0&so_w=100&so_s=100', {
      ready: '.cbo-result',
      viewport: { width: 1280, height: 900 },
    });
    await expect(page.locator('.cbo-status:not(.is-stale):not(.is-stale-prev)').first()).toContainText('可行', { timeout: 20_000 });

    // 3) 地图冲突：阿拉伯 1v1 + so_tc=0 -> 冲突恢复条并切换通用地图保留手改
    await openHash('/sandbox?v=1&civ=Franks&map=arabia&sv=1&sp=std&so_tc=0&so_w=350', {
      ready: SANDBOX_READY,
      viewport: { width: 1280, height: 900 },
    });
    await expect(page.getByTestId('cbo-start-map-conflict')).toBeVisible();
    await page.getByTestId('cbo-conflict-to-generic').click();
    await expect(page.getByTestId('cbo-start-switch-modal')).toBeVisible();
    await page.getByTestId('cbo-start-switch-confirm').click();
    await expect(page.getByTestId('cbo-start-map-conflict')).toHaveCount(0);
    await expect(page.getByTestId('cbo-start-input-wood')).toHaveValue('350');

    // 4) 标准游牧 1v1 试算：#sandbox?map=nomad 联动游牧开局、无超人口补房误显、冷开不自动求解，点击算至首民后出结果
    await openHash('/sandbox?map=nomad', { ready: SANDBOX_READY, viewport: { width: 1280, height: 900 } });
    await expect(page.getByTestId('cbo-opening-title-pill')).toHaveText('游牧开局');
    await expect(page.getByTestId('cbo-overpop-hint')).toHaveCount(0);
    await expect(page.locator('.cbo-result')).toHaveCount(0);
    await page.getByTestId('cbo-generate').click();
    await expect(page.getByTestId('nomad-trial-result')).toBeVisible({ timeout: 15_000 });
  });

  test('复制分享重开、刷新/坏链 fail-closed 与 0/2 斥候送入单位 PK', async ({ page, context, openHash }) => {
    // 坏链 fail-closed：不静默降级、不自动求解
    await openHash('/sandbox?v=1&civ=Franks&sv=1&sp=std&so_w=00', { ready: SANDBOX_READY, viewport: { width: 1280, height: 900 } });
    await expect(page.getByTestId('cbo-start-decode-error')).toBeVisible();
    await expect(page.locator('.cbo-result')).toHaveCount(0);
    await page.getByTestId('cbo-decode-recover-standard').click();
    await expect(page.getByTestId('cbo-start-decode-error')).toHaveCount(0);

    // 2 斥候 + 中等资源求解 -> URL 带 sv/sp/so_sc=2 -> 新开页复现一致 -> PK 导出合并为 2 斥候
    await openHash('/sandbox?v=1&civ=Franks&age=2&sv=1&sp=mid&so_sc=2&so_w=600', {
      ready: '.cbo-result',
      viewport: { width: 1280, height: 900 },
    });
    expect(page.url()).toContain('sv=1');
    expect(page.url()).toContain('sp=mid');
    expect(page.url()).toContain('so_sc=2');

    // 打开送入单位 PK 弹窗核对 2 斥候
    await page.getByRole('button', { name: '送入单位 PK' }).click();
    await expect(page.getByTestId('sde-modal')).toBeVisible();
    await expect(page.getByTestId('sde-modal')).toContainText('2');
    await page.getByTestId('sde-cancel').click();

    await page.getByTestId('sbx-edit-config-btn').click();
    await expect(page.getByTestId('cbo-start-input-scouts')).toHaveValue('2');
    await expect(page.getByTestId('cbo-start-input-wood')).toHaveValue('600');

    // 重开新页面验证 URL 分享完全复现
    const replay = await context.newPage();
    await replay.setViewportSize({ width: 1280, height: 900 });
    await replay.goto(page.url());
    await expect(replay.locator('.cbo-result')).toBeVisible({ timeout: 20_000 });
    await replay.getByTestId('sbx-edit-config-btn').click();
    await expect(replay.getByTestId('cbo-start-input-scouts')).toHaveValue('2');
    await expect(replay.getByTestId('cbo-start-input-wood')).toHaveValue('600');
    await replay.close();

    // 0 斥候 PK 导出：首优命中 0 斥候禁选说明
    await openHash('/sandbox?v=1&civ=Franks&age=2&sv=1&sp=std&so_sc=0', {
      ready: '.cbo-result',
      viewport: { width: 1280, height: 900 },
    });
    await page.getByRole('button', { name: '送入单位 PK' }).click();
    await expect(page.getByTestId('sde-modal')).toBeVisible();
    await expect(page.getByTestId('sde-scout-note')).toContainText('本次开局没有初始侦察单位');
    await page.getByTestId('sde-cancel').click();
  });

  test('回归：键入回基线后切文明同步新基线、浏览器后退前进同步输入框并清理非法草稿', async ({ page, openHash }) => {
    // 场景 A：修改食物与村民后再手动键入回到法兰克基线，随后切换文明至中国/玛雅/格鲁吉亚
    await openHash('/sandbox?civ=Franks', { ready: SANDBOX_READY, viewport: { width: 1280, height: 900 } });
    const foodInput = page.getByTestId('cbo-start-input-food');
    const vilInput = page.getByTestId('cbo-start-input-villagers');
    await foodInput.fill('300');
    await expect(page.getByTestId('cbo-start-field-food')).toHaveAttribute('data-overridden', 'true');
    await foodInput.fill('200');
    await expect(page.getByTestId('cbo-start-field-food')).toHaveAttribute('data-overridden', 'false');

    await vilInput.fill('5');
    await expect(page.getByTestId('cbo-start-field-villagers')).toHaveAttribute('data-overridden', 'true');
    await vilInput.fill('3');
    await expect(page.getByTestId('cbo-start-field-villagers')).toHaveAttribute('data-overridden', 'false');
    await expect(page.getByTestId('cbo-opening-title-pill')).toHaveText('标准开局');

    await pickCiv(page, '#bociv', 'Chinese');
    await expect(foodInput).toHaveValue('0');
    await expect(vilInput).toHaveValue('6');
    await pickCiv(page, '#bociv', 'Mayans');
    await expect(foodInput).toHaveValue('150');
    await expect(vilInput).toHaveValue('4');
    await pickCiv(page, '#bociv', 'Georgians');
    await expect(foodInput).toHaveValue('200');
    await expect(vilInput).toHaveValue('3');

    // 场景 B：修改开局值及非法草稿后点击浏览器 Back / Forward，输入框与 URL/求解状态 100% 同步
    await openHash('/sandbox?v=1&civ=Franks&age=2', { ready: '.cbo-result', viewport: { width: 1280, height: 900 } });
    await page.getByTestId('sbx-edit-config-btn').click();
    const woodInput = page.getByTestId('cbo-start-input-wood');
    await expect(woodInput).toHaveValue('200');

    await openHash('/sandbox?v=1&civ=Franks&age=2&sv=1&sp=mid', { ready: '.cbo-result', viewport: { width: 1280, height: 900 } });
    await page.getByTestId('sbx-edit-config-btn').click();
    await expect(woodInput).toHaveValue('500');
    await woodInput.fill('275');
    await expect(woodInput).toHaveValue('275');

    await page.goBack();
    await expect(page.locator('.cbo-result')).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('sbx-edit-config-btn').click();
    await expect(page.getByTestId('cbo-opening-title-pill')).toHaveText('标准开局');
    expect(hashParams(page).get('sp')).toBeNull();
    await expect(woodInput).toHaveValue('200');
    await expect(page.getByTestId('cbo-start-field-wood')).toHaveAttribute('data-overridden', 'false');

    await page.goForward();
    await expect(page.locator('.cbo-result')).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('sbx-edit-config-btn').click();
    await expect(page.getByTestId('cbo-opening-title-pill')).toHaveText('中等资源');
    expect(hashParams(page).get('sp')).toBe('mid');
    await expect(woodInput).toHaveValue('500');
    await expect(page.getByTestId('cbo-start-field-wood')).toHaveAttribute('data-overridden', 'false');

    // 存在非法草稿与报错时后退，报错与草稿一并清除且不锁死新页生成
    await woodInput.fill('9999');
    await expect(page.getByTestId('cbo-start-err-wood')).toBeVisible();
    await expect(page.getByTestId('cbo-start-validation-alert')).toBeVisible();
    await expect(page.getByTestId('cbo-generate')).toBeDisabled();

    await page.goBack();
    await expect(page.locator('.cbo-result')).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('sbx-edit-config-btn').click();
    await expect(page.getByTestId('cbo-opening-title-pill')).toHaveText('标准开局');
    expect(hashParams(page).get('sp')).toBeNull();
    await expect(page.getByTestId('cbo-start-err-wood')).toHaveCount(0);
    await expect(page.getByTestId('cbo-start-validation-alert')).toHaveCount(0);
    await expect(woodInput).toHaveValue('200');
    await expect(page.getByTestId('cbo-generate')).toBeEnabled();
  });

  test('961px .cbo-fill 按钮单行不折行与 390/1280 浅深双主题零横溢/触控热区', async ({ page, openHash }) => {
    // 1) 961px 宽下触发 .cbo-fill（选马厩兵种不选马厩）核验按钮单行不折行且无横向溢出
    await openHash('/sandbox?civ=Franks&age=3&prod=38:101:1', { ready: '[data-testid="sbx-edit-config-btn"]', viewport: { width: 961, height: 900 } });
    await page.getByTestId('sbx-edit-config-btn').click();
    const fillBtn = page.locator('.cbo-fill button').first();
    await expect(fillBtn).toBeVisible();
    const fillCheck = await fillBtn.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      const docOverflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
      return { height: r.height, whiteSpace: cs.whiteSpace, docOverflow };
    });
    expect(fillCheck.whiteSpace).toBe('nowrap');
    expect(fillCheck.height).toBeLessThanOrEqual(46);
    expect(fillCheck.docOverflow).toBeLessThanOrEqual(1);

    // 2) 390px 与 1280px 浅深双主题零横溢、数字不拆行与步进按钮 >= 44x44
    for (const width of [390, 1280]) {
      for (const theme of ['light', 'dark'] as const) {
        await openHash('/sandbox?civ=Franks', { ready: SANDBOX_READY, viewport: { width, height: 844 }, theme, waitFonts: true });
        const audit = await page.evaluate(() => {
          const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
          const wrappedNums: string[] = [];
          for (const el of document.querySelectorAll('#builds.pane .cbo-start-editor .num.nw')) {
            const rect = el.getBoundingClientRect();
            if (rect.width === 0 || rect.height === 0) continue;
            if (rect.height > 36) wrappedNums.push(el.textContent?.trim() ?? '');
          }
          const smallTouch: string[] = [];
          for (const btn of document.querySelectorAll('#builds.pane .cbo-start-step-btn')) {
            const rect = btn.getBoundingClientRect();
            if (rect.width < 43.5 || rect.height < 43.5) {
              smallTouch.push(`${btn.getAttribute('data-testid')}:${Math.round(rect.width)}x${Math.round(rect.height)}`);
            }
          }
          return { overflow, wrappedNums, smallTouch };
        });
        expect(audit.overflow, `${width}px ${theme} zero horizontal overflow`).toBeLessThanOrEqual(1);
        expect(audit.wrappedNums, `${width}px ${theme} .num.nw single-line`).toEqual([]);
        expect(audit.smallTouch, `${width}px ${theme} stepper touch target >=44x44`).toEqual([]);
      }
    }
  });
});
