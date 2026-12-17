import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, test, THEMES } from './fixtures';

const READY = '[data-testid="build-map-env-bar"]';

test.describe('Issue #2234：四张建模地图 16 档矩阵、黑森林林道单局试算与游牧落城首民试算', () => {
  test('12 多人档绝不冒充 1v1；地图详情带参进入、改用 1v1、分享重开与无损返回原资料', async ({ page, context, openHash }) => {
    test.setTimeout(90_000);

    // 1) 竞技场 3v3 内家 -> 明示改用 1v1 -> 保留只读来源并无损回 3v3 内家
    await openHash('/maps?map=arena&size=3v3&role=pocket&seed=min&herd=cow', {
      ready: '[data-testid="map-sandbox-link"]',
      viewport: { width: 1280, height: 900 },
    });
    const arenaLink = page.getByTestId('map-sandbox-link');
    await expect(arenaLink).toContainText('改用 1v1 生成开局方案');
    await arenaLink.click();
    await expect(page.getByTestId('sbx-origin-banner')).toContainText('竞技场 3v3 内家');
    await expect(page.getByTestId('sbx-origin-return-link')).toHaveAttribute('href', '#/maps?map=arena&size=3v3&role=pocket&seed=min&herd=cow');
    await expect(page.locator('.cbo-result')).toHaveCount(0);

    // 2) 黑森林 4v4 偏远 -> 明示改用 1v1 单局试算（不带 tier）-> 实算 -> 返回原资料回 4v4 偏远
    await openHash('/maps?map=black-forest&seed=max', {
      ready: '[data-testid="map-sandbox-link"]',
      viewport: { width: 1280, height: 900 },
    });
    const bfLink = page.getByTestId('map-sandbox-link');
    await expect(bfLink).toContainText('改用 1v1 单局试算');
    await bfLink.click();
    await expect(page.getByTestId('sbx-origin-banner')).toContainText('黑森林 4v4');
    expect(new URL(page.url()).hash).not.toContain('tier=');
    await expect(page.getByTestId('sbx-origin-return-link')).toHaveAttribute('href', '#/maps?map=black-forest&seed=max');

    // 3) 游牧 2v2 直链：绝不预支首城补给，停在「本档仅查资料」，点击改用 1v1 后才联动游牧开局
    await openHash('/sandbox?map=nomad&size=2v2&civ=Franks', {
      ready: '[data-testid="build-map-env-status"]',
      viewport: { width: 1280, height: 900 },
    });
    const nomadTeamBanner = page.getByTestId('build-map-env-status');
    await expect(nomadTeamBanner).toContainText('本档仅查资料');
    await expect(nomadTeamBanner).toContainText('原请求 · 标准游牧 2v2');
    await expect(page.getByTestId('cbo-opening-title-pill')).toHaveText('标准开局');
    await expect(page.getByTestId('cbo-start-input-wood')).toHaveValue('200');
    await nomadTeamBanner.getByRole('button', { name: '改用 1v1 算至首民' }).click();
    await expect(page.getByTestId('cbo-opening-title-pill')).toHaveText('游牧开局');
    await expect(page.getByTestId('cbo-start-input-wood')).toHaveValue('475');
    await expect(page.getByTestId('sbx-origin-return-link')).toHaveAttribute('href', '#/maps?map=nomad&size=2v2');

    // 分享重开不循环阻断弹窗
    await page.getByTestId('cbo-generate').click();
    await expect(page.getByTestId('nomad-trial-result')).toBeVisible({ timeout: 15_000 });
    const replay = await context.newPage();
    await replay.setViewportSize({ width: 1280, height: 900 });
    await replay.goto(page.url());
    await expect(replay.getByTestId('nomad-trial-result')).toBeVisible({ timeout: 15_000 });
    await expect(replay.getByTestId('build-map-env-status')).toHaveCount(0);
    await replay.close();
  });

  test('黑森林 1v1 单局试算：林道 69.01/63.79/5/86.26 秒、6 项可走站距、无石墙串味、无 PK 与未证实水域拦截', async ({ page, openHash }) => {
    test.setTimeout(90_000);

    // 1) 黑森林 1v1 带 tier=max 拒算 -> 点击改用单局值试算 -> 实算
    await openHash('/sandbox?map=black-forest&size=1v1&tier=max&civ=Franks', {
      ready: '[data-testid="build-map-env-status"]',
      viewport: { width: 1280, height: 900 },
    });
    const tierErr = page.getByTestId('build-map-env-status');
    await expect(tierErr).toContainText('没有近远档试算');
    await tierErr.getByRole('button', { name: '改用单局值试算' }).click();
    await expect(page.getByTestId('build-map-env-status')).toHaveCount(0);

    // 切 7 牛并实算
    await page.getByTestId('sbx-map-herd-cow').click();
    await page.getByTestId('cbo-generate').click();
    await expect(page.getByTestId('bf-choke-card')).toBeVisible({ timeout: 20_000 });

    const choke = page.getByTestId('bf-choke-card');
    await expect(choke).toContainText('69.01');
    await expect(choke).toContainText('63.79');
    await expect(choke).toContainText('5 格');
    await expect(choke).toContainText('86.26 秒');
    await expect(page.locator('.cbo-result')).toContainText('单局样本下的开局估算');

    const sites = page.getByTestId('bf-sites-card');
    await expect(sites).toContainText('12.05');
    await expect(sites).toContainText('8.64');
    await expect(sites).toContainText('11.1');
    await expect(sites).toContainText('15.4');

    // 矿耗卡诚实标注单局样本与 Black_Forest.rms，无 Arena.rms/墙内/典型档位 串味；无单位 PK 入口
    const mineCard = page.getByTestId('build-mine-depletion-card');
    await expect(mineCard).toBeVisible();
    await expect(mineCard, '黑森林矿量核对默认折叠').not.toHaveAttribute('open', '');
    await expect(page.getByTestId('bo-mine-summary-gold')).toContainText(/^金 · (未触顶|接近上限|已触顶|待核验)$/);
    await expect(page.getByTestId('bo-mine-summary-stone')).toContainText(/^石 · (未触顶|接近上限|已触顶|待核验)$/);
    await page.getByTestId('bo-mine-summary').click();
    await expect(mineCard).toHaveAttribute('open', '');
    await expect(mineCard).toContainText('主空地名义矿量参照（单局样本）');
    await expect(mineCard).toContainText('Black_Forest.rms');
    await expect(mineCard).not.toContainText(/Arena\.rms|墙内|典型档位/);
    await expect(page.locator('.cbo-result-head')).toContainText('黑森林 1v1 · 单局样本试算');
    await expect(page.getByTestId('sbx-bf-sample-strip')).toHaveText(/单局中位 · 非排位 · 探索视野（对局 526233032）· 两个方向只算一局/);
    await expect(page.locator('.sbx-plan-conditions')).not.toContainText('两个方向只算一局');
    await expect(page.getByRole('button', { name: /送入单位 PK/ })).toHaveCount(0);

    // 1.5) 黑森林 1v1 开启观察终点 hz=20：延展终点卡严禁渲染死 PK 按钮，手机端结果尾仅保留两键
    await openHash('/sandbox?v=1&civ=Franks&map=black-forest&size=1v1&trial=bf_1v1&hz=20', {
      ready: '[data-testid="cbo-horizon-snap"]',
      viewport: { width: 1280, height: 900 },
    });
    await expect(page.getByTestId('cbo-horizon-snap')).toBeVisible();
    await expect(page.getByTestId('cbo-horizon-duel-btn')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /送入单位 PK/ })).toHaveCount(0);

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByTestId('cbo-horizon-duel-btn')).toHaveCount(0);
    await expect(page.locator('.cbo-mobile-actions')).toHaveCount(0);
    await expect(page.getByTestId('sbx-result-actions')).toBeVisible();
    await expect(page.getByTestId('sbx-tail-edit')).toBeVisible();
    await expect(page.getByTestId('sbx-tail-copy')).toBeVisible();
    await expect(page.getByTestId('sbx-tail-duel')).toHaveCount(0);

    await page.getByTestId('sbx-tail-edit').click();
    await page.getByRole('radiogroup', { name: '目标时代' }).getByRole('radio', { name: '帝王时代' }).click();
    await page.getByTestId('sbx-return-plan-btn').click();
    await expect(page.locator('.cbo-stale-body-note')).toHaveText('旧方案快照 · 输入已变更，复制和微调已暂停。');
    await expect(page.getByRole('button', { name: /送入单位 PK/ })).toHaveCount(0);

    // 2) 未证实水域（船坞战船 539:45:1）目标在黑森林不静默删除，给出「缺少可用水域依据」阻断说明
    await openHash('/sandbox?map=black-forest&size=1v1&trial=bf_1v1&civ=Franks&age=2&prod=83:109:1,539:45:1', {
      ready: READY,
      viewport: { width: 1280, height: 900 },
    });
    await expect(page.getByTestId('bf-goal-validation-notice')).toContainText('缺少可用水域依据');
    await expect(page.getByTestId('bf-goal-validation-notice')).toContainText('本局两家均未观察到家池');
  });

  test('标准游牧 1v1 落城首民试算：法兰克三档精准时刻、单次扣费、缺木/石/食缺口恢复与离开游牧确认', async ({ page, openHash }) => {
    test.setTimeout(90_000);

    // 1) 法兰克中档关织布 -> 约 3:02.43，3 至 4 民，结束库存 150/200/100/200，无 PK
    await openHash('/sandbox?v=1&map=nomad&size=1v1&trial=nomad_1v1&civ=Franks&loom=none', {
      ready: '[data-testid="nomad-trial-result"]',
      viewport: { width: 1280, height: 900 },
    });
    const res = page.getByTestId('nomad-trial-result');
    await expect(res).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('nomad-first-vil-time')).toContainText('约 3:02.43');
    await expect(page.getByTestId('nomad-pop-change')).toContainText('3 至 4 民');
    await expect(page.getByTestId('nomad-end-stock')).toContainText('150 / 200 / 100 / 200');
    await expect(page.getByRole('button', { name: '送入单位 PK' })).toHaveCount(0);
    await expect(res).not.toContainText('实算可行');

    // 2) 近档 + 黑暗织布 -> 约 3:12.83
    await openHash('/sandbox?v=1&map=nomad&size=1v1&tier=min&trial=nomad_1v1&civ=Franks&loom=dark', {
      ready: '[data-testid="nomad-trial-result"]',
      viewport: { width: 1280, height: 900 },
    });
    await expect(page.getByTestId('nomad-first-vil-time')).toContainText('约 3:12.83', { timeout: 15_000 });

    // 3) 远档 + 关织布 -> 约 3:26.88
    await openHash('/sandbox?v=1&map=nomad&size=1v1&tier=max&trial=nomad_1v1&civ=Franks&loom=none', {
      ready: '[data-testid="nomad-trial-result"]',
      viewport: { width: 1280, height: 900 },
    });
    await expect(page.getByTestId('nomad-first-vil-time')).toContainText('约 3:26.88', { timeout: 15_000 });

    // 4) 缺木（274W）与缺食（49F）缺口恢复卡
    await openHash('/sandbox?v=1&map=nomad&size=1v1&trial=nomad_1v1&civ=Franks&loom=none&sv=1&sp=nomad&so_w=274&so_s=100', {
      ready: '[data-testid="nomad-trial-result"]',
      viewport: { width: 1280, height: 900 },
    });
    await expect(page.getByTestId('nomad-cannot-drop-tc')).toContainText('无法落基');
    await expect(page.getByTestId('nomad-cannot-drop-tc')).toContainText('缺 1 木');

    await openHash('/sandbox?v=1&map=nomad&size=1v1&trial=nomad_1v1&civ=Franks&loom=none&sv=1&sp=nomad&so_f=49&so_w=275&so_s=100', {
      ready: '[data-testid="nomad-trial-result"]',
      viewport: { width: 1280, height: 900 },
    });
    await expect(page.getByTestId('nomad-cannot-train-food')).toContainText('首民未入列');
    await expect(page.getByTestId('nomad-cannot-train-food')).toContainText('缺 1 食');

    // 5) 切离游牧触发确认弹窗，取消保留原游牧配置
    await page.getByTestId('sbx-map-opt-arabia').click();
    await expect(page.getByTestId('cbo-start-switch-modal')).toBeVisible();
    await page.getByTestId('cbo-start-switch-cancel').click();
    await expect(page.getByTestId('cbo-opening-title-pill')).toContainText('游牧');
  });

  test('坏链 Fail-Closed 与防 solving 死锁（含 v=1&map=black-forest 单条合并、v=1&map=nomad 零预支与非法 tier/map）', async ({ page, openHash }) => {
    const cases: readonly [string, string][] = [
      ['/sandbox?v=1&map=black-forest&civ=Franks', '这是旧版分享链接'],
      ['/sandbox?v=1&map=nomad&civ=Franks', '这是旧版分享链接'],
      ['/sandbox?map=arena&size=2v2', '本档仅查资料'],
      ['/sandbox?size=2v2', '缺少地图名'],
      ['/sandbox?map=four-lakes&size=4v4', '这张地图尚未建模'],
      ['/sandbox?map=not-a-map', '未找到这张地图'],
      ['/sandbox?map=arena&tier=bad', '地图条件不相容'],
      ['/sandbox?map=arena&map=arabia', '链接中有重复条件'],
    ];

    for (const [hash, expectedText] of cases) {
      await openHash(hash, { ready: '[data-testid="build-map-env-status"]', viewport: { width: 1280, height: 900 } });
      await expect(page.getByTestId('build-map-env-status'), hash).toContainText(expectedText);
      // 绝不卡死在 solving 状态
      await expect(page.locator('[data-sandbox-replay-state="solving"]'), `${hash} not solving`).toHaveCount(0);
    }

    // 确认 v=1&map=nomad 零预支首城补给
    await openHash('/sandbox?v=1&map=nomad&civ=Franks', {
      ready: '[data-testid="build-map-env-status"]',
      viewport: { width: 1280, height: 900 },
    });
    await expect(page.getByTestId('cbo-opening-title-pill')).toHaveText('标准开局');
    await expect(page.getByTestId('cbo-start-input-wood')).toHaveValue('200');
  });

  test('390px 窄屏「初始情况」单行不折行（含长徽章自定义开局 · 基于无初始资源）与双宽浅深 Axe WCAG 2A/2AA 零违规', async ({ page, openHash }) => {
    test.setTimeout(90_000);

    // 1) 390px 窄屏长徽章「自定义开局 · 基于无初始资源」下，验证「初始情况」h3 严格单行、零横向溢出
    await openHash('/sandbox?civ=Franks&sv=1&sp=zero&so_w=350', {
      ready: READY,
      viewport: { width: 390, height: 844 },
      waitFonts: true,
    });
    await expect(page.getByTestId('cbo-opening-title-pill')).toHaveText('自定义开局 · 基于无初始资源');
    const headingMetrics = await page.getByRole('heading', { name: '初始情况', level: 3 }).evaluate((el) => {
      const rect = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      const lineHeight = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.4;
      return { height: rect.height, lineHeight, whiteSpace: cs.whiteSpace };
    });
    expect(headingMetrics.whiteSpace).toBe('nowrap');
    expect(headingMetrics.height).toBeLessThanOrEqual(headingMetrics.lineHeight * 1.35);
    await expectNoHorizontalOverflow(page);
    await expectNoWrappedNums(page, 'main');

    // 2) 1280 与 390 双宽 × 浅/深双主题 Axe WCAG 2A/2AA 零违规（覆盖游牧试算结果与黑森林试算结果）
    const routes = [
      '/sandbox?v=1&civ=Franks&map=nomad&size=1v1&trial=nomad_1v1&sv=1&sp=nomad&loom=none',
      '/sandbox?map=black-forest&size=1v1&civ=Franks',
    ] as const;

    for (const theme of THEMES) {
      for (const vp of [
        { width: 1280, height: 900 },
        { width: 390, height: 844 },
      ]) {
        await page.setViewportSize(vp);
        for (const hash of routes) {
          await openHash(hash, { ready: READY, viewport: vp, waitFonts: true });
          await applyTheme(page, theme);
          await expectNoHorizontalOverflow(page);
          await expectNoWrappedNums(page, 'main');
          await expectAxeClean(page, `2234 ${hash} ${vp.width} ${theme}`);
        }
      }
    }
  });
});
