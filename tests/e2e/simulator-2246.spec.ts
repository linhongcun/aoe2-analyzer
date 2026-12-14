import {
  applyTheme,
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectNoWrappedNums,
  hashParams,
  pickCiv,
  test,
  watchPageErrors,
  type Page,
} from './fixtures';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function copyAndColdOpen(page: Page, context: import('@playwright/test').BrowserContext, viewport = { width: 390, height: 844 }) {
  await page.getByRole('button', { name: '复制链接', exact: true }).click();
  await expect(page.locator('.calc-dock-note')).toHaveText('链接已复制。');
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  const fresh = await context.newPage();
  const checkErrors = watchPageErrors(fresh);
  await fresh.setViewportSize(viewport);
  const resp = await fresh.goto(copied);
  expect(resp?.status()).toBe(200);
  await expect(fresh.locator('#simwork .simtab')).toBeVisible();
  return { copied, fresh, checkErrors };
}

test.describe('独立科技模拟器并排工作台（#2246）', () => {
  test('两类差额（本次差额 vs 较基础）、撤锻造联撤、单勾畜牧移速、空选再清空与结果往返回焦', async ({ page, openHash }) => {
    await openHash('/simulator?u=38&civ=Franks&age=3&techs=', { ready: '#simwork .simtab', viewport: { width: 1280, height: 900 } });

    // 1. 城堡预设 -> 5 项、920 食 / 270 金、270 秒、攻击 12、裸 DPS 6.67
    await page.locator('#simwork .simw-presets').getByRole('button', { name: '城堡预设', exact: true }).click();
    const live = page.locator('[data-t="simw-live-card"]');
    await expect(live.locator('[data-t="simw-dps-bento"]')).toContainText('6.67');
    await expect(live.locator('[data-live-stat="atk"]')).toContainText('12');
    await expect(live.locator('[data-live-stat="hp"]')).toContainText('120');
    await expect(live.locator('[data-t="simw-live-research"]')).toContainText('5 项');
    await expect(live.locator('[data-t="simw-live-research"]')).toContainText('920 食');
    await expect(live.locator('[data-t="simw-live-research"]')).toContainText('270 金');
    await expect(live.locator('[data-t="simw-live-research"]')).toContainText('270 秒');

    // 2. 撤掉铸铁 -> 同时呈现「本次 −1，较基础 +1」、实付 −220 食 · −120 金、目录时长 −75 秒
    await page.locator('#sim-tech-68').uncheck();
    await expect(live.locator('[data-live-stat="atk"]')).toContainText('11');
    await expect(live.locator('[data-live-stat="atk"]')).toContainText('较基础 +1');
    await expect(live.locator('[data-t="simw-live-diff"]')).toContainText('撤掉铸铁');
    await expect(live.locator('[data-t="simw-live-diff"]')).toContainText('攻击 12 至 11 点（本次 \u22121，较基础 +1）');
    await expect(live.locator('[data-t="simw-live-diff"]')).toContainText('实付 \u2212220 食 · \u2212120 金');
    await expect(live.locator('[data-t="simw-live-diff"]')).toContainText('目录时长 \u221275 秒');
    await expect(live.locator('[data-t="simw-live-diff"]')).toContainText('另有 1 项变化');
    await expect(live.locator('[data-t="simw-live-research"]')).toContainText('700 食');
    await expect(live.locator('[data-t="simw-live-research"]')).toContainText('150 金');
    await expect(live.locator('[data-t="simw-live-research"]')).toContainText('195 秒');
    await expect(live.locator('[data-t="simw-train-inline"]')).toContainText('60 食');
    await expect(live.locator('[data-t="simw-train-inline"]')).toContainText('75 金');

    // 3. 点击「查看变动项」定位并聚焦攻击行，点击「回到选择」回焦原控件
    await live.getByRole('button', { name: '查看变动项' }).click();
    await expect(page.locator('#sim-row-atk')).toBeFocused();
    await expect(page.locator('#sim-row-atk')).toHaveClass(/is-flash-target/);
    await page.locator('[data-t="simw-back-to-select"]').click();
    await expect(page.locator('#sim-tech-68')).toBeFocused();

    // 4. 城堡预设后撤掉锻造 -> 联撤铸铁
    await page.locator('#simwork .simw-presets').getByRole('button', { name: '城堡预设', exact: true }).click();
    await page.locator('#sim-tech-67').uncheck();
    await expect(live.locator('[data-t="simw-live-diff"]')).toContainText('撤掉锻造，联撤铸铁');
    await expect(live.locator('[data-t="simw-live-research"]')).toContainText('3 项');
    await expect(live.locator('[data-t="simw-live-research"]')).toContainText('550 食');
    await expect(live.locator('[data-t="simw-live-research"]')).toContainText('145 秒');

    // 5. 清空保留城堡；空选再清空提示「已模拟属性与训练价未变」并给「核对账单」
    await page.locator('#simwork .simw-presets').getByRole('button', { name: '清空', exact: true }).click();
    await expect(page.locator('#simage')).toHaveAttribute('data-value', '3');
    await expect(live.locator('[data-t="simw-live-research"]')).toContainText('0 项');
    await page.locator('#simwork .simw-presets').getByRole('button', { name: '清空', exact: true }).click();
    await expect(live.locator('[data-t="simw-live-diff"]')).toContainText('已模拟属性与训练价未变');
    await expect(live.locator('[data-t="simw-live-diff"]')).toContainText('实付不变');
    await expect(live.locator('[data-t="simw-live-diff"]')).toContainText('目录时长不变');
    await expect(live.getByRole('button', { name: '核对账单' })).toBeVisible();

    // 6. 单勾畜牧无需下翻即读移速变化
    await page.locator('#sim-tech-39').check();
    await expect(live.locator('[data-t="simw-live-diff"]')).toContainText('移速 1.35 至 1.49 格/秒（本次 +0.14，较基础 +0.14）');
    await expect(live.locator('[data-t="simw-live-diff"]')).toContainText('实付 +150 食');
    await expect(live.locator('[data-t="simw-live-diff"]')).toContainText('目录时长 +40 秒');
  });

  test('跨代预演重报价（中国斥候）、免费与混合免费（马扎尔/维京）、仅文本与仅改造价（1496）', async ({ page, openHash }) => {
    // 1. 中国封建斥候仅选血统：铸铁预演按城堡生效价 198 / 108，勾选跨代重算血统为 135 / 90
    await openHash('/simulator?u=448&civ=Chinese&age=2&techs=435', { ready: '#simwork .simtab', viewport: { width: 1280, height: 900 } });
    const bloodlinesRow = page.locator('#simwork .simt[data-tech-id="435"]');
    const ironRow = page.locator('#simwork .simt[data-tech-id="68"]');
    await expect(bloodlinesRow).toContainText('142.5 食');
    await expect(bloodlinesRow).toContainText('95 金');
    await expect(ironRow).toContainText('升代预估');
    await expect(ironRow).toContainText('198 食');
    await expect(ironRow).toContainText('108 金');
    await expect(ironRow).not.toContainText('209');
    await expect(ironRow).toContainText('升至城堡 · 同选锻造');

    await page.locator('#sim-tech-68').check();
    await expect(page.locator('#simage')).toHaveAttribute('data-value', '3');
    await expect(bloodlinesRow).toContainText('135 食');
    await expect(bloodlinesRow).toContainText('90 金');
    const live = page.locator('[data-t="simw-live-card"]');
    await expect(live.locator('[data-t="simw-live-diff"]')).toContainText('封建 至 城堡，整套重算');
    await expect(live.locator('[data-t="simw-live-diff"]')).toContainText('实付 +325.5 食 · +103 金');
    await expect(live.locator('[data-t="simw-live-research"]')).toContainText('468 食');
    await expect(live.locator('[data-t="simw-live-research"]')).toContainText('198 金');
    await expect(live.locator('[data-t="simw-live-research"]')).toContainText('175 秒');

    await page.locator('#sim-tech-68').uncheck();
    await expect(page.locator('#simage')).toHaveAttribute('data-value', '3');
    await expect(live.locator('[data-t="simw-live-research"]')).toContainText('270 食');
    await expect(live.locator('[data-t="simw-live-research"]')).toContainText('90 金');
    await expect(live.locator('[data-t="simw-live-research"]')).toContainText('100 秒');

    // 2. 马扎尔 4 项加免费铸铁：攻击 +1、免费数 1 -> 2、实付不变 550 / 150、目录原价 920 / 270、270 秒
    await openHash('/simulator?u=38&civ=Magyars&age=3&techs=39,67,81,82&cmp=Mongols', { ready: '#simwork .simtab' });
    await expect(live.locator('[data-t="simw-live-research"]')).toContainText('免费 1 项');
    await page.locator('#sim-tech-68').check();
    await expect(live.locator('[data-t="simw-live-research"]')).toContainText('5 项');
    await expect(live.locator('[data-t="simw-live-research"]')).toContainText('免费 2 项');
    await expect(live.locator('[data-t="simw-live-research"]')).toContainText('550 食');
    await expect(live.locator('[data-t="simw-live-research"]')).toContainText('150 金');
    await expect(live.locator('[data-t="simw-live-research"]')).toContainText('目录原价 920 食 270 金');
    await expect(live.locator('[data-t="simw-live-research"]')).toContainText('270 秒');
    await expect(live.locator('[data-t="simw-live-diff"]')).toContainText('实付不变');
    await expect(live.locator('[data-t="simw-live-diff"]')).toContainText('目录时长 +75 秒');

    // 3. 维京村民双免费：0 资源、130 秒
    await openHash('/simulator?u=83&civ=Vikings&age=3&techs=213,249', { ready: '#simwork .simtab' });
    await expect(live.locator('[data-t="simw-live-research"]')).toContainText('2 项');
    await expect(live.locator('[data-t="simw-live-research"]')).toContainText('免费 2 项');
    await expect(live.locator('[data-t="simw-live-research"]')).toContainText('0 资源');
    await expect(live.locator('[data-t="simw-live-research"]')).toContainText('130 秒');

    // 4. 王家敕令骑兵（1496）：骑士仅文本且强塞提示移除；骑马弩兵（2700）可勾仅改造价
    await openHash('/simulator?u=38&civ=Franks&age=3&techs=1496', { ready: '#simwork .simtab' });
    await expect(page.locator('[data-t="simw-notice"]')).toContainText('王家敕令骑兵不适用于当前方案，未计入。');
    const txtRow = page.locator('#simwork .simt[data-tech-id="1496"]');
    await expect(txtRow.locator('input[type="checkbox"]')).toHaveCount(0);
    await expect(txtRow).toContainText('仅文本');
    await expect(txtRow).toContainText('仅供查阅，不计入方案。');

    await openHash('/simulator?u=2700&civ=Franks&age=3&techs=', { ready: '#simwork .simtab' });
    const costRow = page.locator('#simwork .simt[data-tech-id="1496"]');
    await expect(costRow).toContainText('仅改造价');
    await page.locator('#sim-tech-1496').check();
    await expect(live.locator('[data-t="simw-live-diff"]')).toContainText('单兵训练价 40 木 · 65 金 至 40 木 · 39 金');
    await expect(live.locator('[data-t="simw-live-diff"]')).not.toContainText('未变');
  });

  test('5 类分享链真实复制冷开、旧链一次性纠正、换兵与单位 PK 无损导出限制', async ({ page, context, openHash }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);

    // 分享链 1：法兰克城堡 4 项 + 蒙古对照
    await openHash('/simulator?u=38&civ=Franks&age=3&techs=39,67,81,82&cmp=Mongols', {
      ready: '#simwork .simtab',
      viewport: { width: 1280, height: 900 },
    });
    await expect(page.locator('[data-t="simw-goto-duel"]')).toHaveAttribute('href', '#/duel?a=38.Franks.3.39-67-81-82&m=1');
    {
      const { copied, fresh, checkErrors } = await copyAndColdOpen(page, context);
      expect(copied).toContain('/simulator/?u=38&civ=Franks&age=3&techs=39%2C67%2C81%2C82&cmp=Mongols');
      await expect(fresh.locator('#sim-row-atk')).toContainText('11');
      await expect(fresh.locator('#sim-row-atk')).toContainText('14');
      await expect(fresh.locator('[data-t="simw-sticky-diff"]')).toHaveCount(0);
      checkErrors();
      await fresh.close();
    }

    // 旧链无效对照 cmp=Aztecs：只清对照并提示一次，刷新不重放
    await openHash('/simulator?u=38&civ=Franks&age=3&techs=39,67,81,82&cmp=Aztecs', { ready: '#simwork .simtab' });
    await expect(page.locator('[data-t="simw-notice"]')).toContainText('阿兹特克无法训练骑士，已清除对照，可重新选择。');
    expect(hashParams(page).get('cmp')).toBeNull();
    await page.reload();
    await expect(page.locator('#simwork .simtab')).toBeVisible();
    await expect(page.locator('[data-t="simw-notice"]')).toHaveCount(0);

    // 分享链 2：马扎尔 5 项 + 蒙古 -> 选阿兹特克换豹勇士 725 -> 冷开不重放提示
    await openHash('/simulator?u=38&civ=Magyars&age=3&techs=39,67,68,81,82&cmp=Mongols', { ready: '#simwork .simtab' });
    await pickCiv(page, '#simciv', 'Aztecs');
    await expect(page.locator('#simunit')).toContainText('豹勇士');
    await expect(page.locator('[data-t="simw-notice"]')).toContainText('保留锻造、铸铁。');
    await expect(page.locator('[data-t="simw-cmp-empty"]')).toHaveText('没有其他文明可训练此单位');
    {
      const { copied, fresh, checkErrors } = await copyAndColdOpen(page, context);
      expect(copied).toContain('/simulator/?u=725&civ=Aztecs&age=3&techs=67%2C68');
      await expect(fresh.locator('[data-t="simw-notice"]')).toHaveCount(0);
      await expect(fresh.locator('[data-t="simw-sum-research"]')).toContainText('2 项');
      await expect(fresh.locator('[data-t="simw-sum-research"]')).toContainText('370 食');
      checkErrors();
      await fresh.close();
    }

    // 分享链 3：孟加拉战车近战 1738 + 67,68
    await openHash('/simulator?u=1738&civ=Bengalis&age=3&techs=67,68', { ready: '#simwork .simtab' });
    await expect(page.locator('[data-t="simw-goto-duel"]')).toHaveAttribute('href', '#/duel?a=1738.Bengalis.3.67-68&m=1');
    {
      const { fresh, checkErrors } = await copyAndColdOpen(page, context);
      await expect(fresh.locator('#sim-row-atk b')).toHaveText('12');
      await expect(fresh.locator('[data-t="sim-form-cost-note"]')).toContainText('无独立训练造价');
      checkErrors();
      await fresh.close();
    }

    // 分享链 4：立陶宛骑士 + 4 圣物
    await openHash('/simulator?u=38&civ=Lithuanians&age=3&techs=67&relics=4', { ready: '#simwork .simtab' });
    await expect(page.locator('[data-t="simw-goto-duel"]')).toHaveAttribute('href', '#/duel?a=38.Lithuanians.3.67&m=1&ra=4');
    {
      const { fresh, checkErrors } = await copyAndColdOpen(page, context);
      await expect(fresh.locator('#sim-row-atk b')).toHaveText('15');
      checkErrors();
      await fresh.close();
    }

    // 分享链 5：科技详情直达蒙古城堡骑士血统 435
    await openHash('/simulator?u=38&civ=Mongols&age=3&techs=435', { ready: '#simwork .simtab' });
    {
      const { fresh, checkErrors } = await copyAndColdOpen(page, context);
      await expect(fresh.locator('#sim-row-hp b')).toHaveText('120');
      await expect(fresh.locator('[data-t="simw-sum-research"]')).toContainText('1 项');
      await expect(fresh.locator('[data-t="simw-sum-research"]')).toContainText('150 食');
      checkErrors();
      await fresh.close();
    }

    // 库曼雇佣兵精锐钦察（1260）：不可完整导入单位 PK
    await openHash('/simulator?u=1260&civ=Cumans&age=4&techs=', { ready: '#simwork .simtab' });
    await expect(page.locator('[data-t="simw-goto-duel"]')).toHaveCount(0);
    await expect(page.locator('[data-t="simw-duel-unsupported"]')).toContainText('单位 PK 无法完整接收当前方案');
  });

  test('首屏勾选与回焦、双宽双主题 Axe WCAG 2.1 AA 0 违规、零 status 列表与异常恢复', async ({ page, openHash }) => {
    for (const viewport of [
      { width: 1280, height: 900, label: 'desktop' },
      { width: 390, height: 844, label: 'mobile' },
    ]) {
      for (const theme of ['light', 'dark'] as const) {
        await openHash('/simulator', { ready: '#simwork .simtab', viewport: { width: viewport.width, height: viewport.height }, theme });

        // 首屏可见锻造框，热区 >= 44x44，手机端不与底部操作栏重叠
        const forgingBox = await page.locator('#sim-tech-67').boundingBox();
        expect(forgingBox, `${viewport.label}-${theme} forging box`).not.toBeNull();
        expect(forgingBox!.width).toBeGreaterThanOrEqual(44);
        expect(forgingBox!.height).toBeGreaterThanOrEqual(44);
        expect(forgingBox!.y + forgingBox!.height).toBeLessThanOrEqual(viewport.height - (viewport.label === 'mobile' ? 60 : 0));

        await page.locator('#sim-tech-67').check();
        if (viewport.label === 'desktop') {
          await expect(page.locator('[data-t="simw-live-card"] [data-live-stat="atk"]')).toContainText('11');
          await expect(page.locator('[data-t="simw-live-diff"]')).toContainText('150 食');
        } else {
          await expect(page.locator('[data-t="simw-sticky-summary"] [data-stat="atk"]')).toContainText('11');
          await expect(page.locator('[data-t="simw-sticky-diff"]')).toContainText('150 食');
        }

        // 零 ul/ol[role="status"]、零横溢、零 .num/.nw 拆行、Axe WCAG 2A/2AA/2.1A/2.1AA 0 违规
        await expect(page.locator('ul[role="status"], ol[role="status"]')).toHaveCount(0);
        await expectNoHorizontalOverflow(page, `${viewport.label}-${theme}`);
        await expectNoWrappedNums(page, '#simwork', `${viewport.label}-${theme}-nums`);
        await expectAxeClean(page, { include: '#simwork', tags: WCAG_TAGS, label: `simwork-${viewport.label}-${theme}` });
      }
    }

    // 详情链接往返恢复方案并清旧差额
    await openHash('/simulator?u=38&civ=Franks&age=3&techs=67', { ready: '#simwork .simtab', viewport: { width: 1280, height: 900 } });
    await page.locator('#simwork .simt[data-tech-id="67"] a.simw-tech-link').click();
    await expect(page).toHaveURL(/#\/tech\/67$/);
    await page.goBack();
    await expect(page.locator('#simwork .simtab')).toBeVisible();
    await expect(page.locator('[data-t="simw-live-diff"]')).toHaveCount(0);

    // 剪贴板写入失败降级为手动复制，改配置立刻清理旧链接
    await applyTheme(page, 'dark');
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: () => Promise.reject(new Error('Denied')) },
      });
    });
    await page.getByRole('button', { name: '复制链接', exact: true }).click();
    await expect(page.locator('.calc-dock-note')).toHaveText('自动复制失败，请手动复制下方完整链接。');
    await expect(page.locator('#simw-manual-link')).toBeVisible();
    await expect(page.locator('#simw-manual-link')).toBeFocused();
    await page.locator('#sim-tech-68').check();
    await expect(page.locator('#simw-manual-link')).toHaveCount(0);
    await expect(page.locator('.calc-dock-note')).toHaveCount(0);
  });

  test('R1 回归：手机回到选择零遮挡、冷开不改 URL 预设差额与全科技/清单链接 44px 触控热区', async ({ page, openHash }) => {
    // 1. P1-1：390×844 法兰克城堡预设 -> 撤掉铸铁 -> 查看变动项 -> 回到选择，#sim-tech-68 获焦且位于吸顶摘要下方、底栏上方
    await openHash('/simulator?u=38&civ=Franks&age=3&techs=', { ready: '#simwork .simtab', viewport: { width: 390, height: 844 } });
    await page.locator('#simwork .simw-presets').getByRole('button', { name: '城堡预设', exact: true }).click();
    await page.locator('#sim-tech-68').uncheck();
    await expect(page.locator('[data-t="simw-sticky-diff"]')).toContainText('撤掉铸铁');
    await page.locator('[data-t="simw-sticky-summary"]').getByRole('button', { name: '查看变动项' }).click();
    await expect(page.locator('#sim-row-atk')).toBeFocused();
    await page.locator('[data-t="simw-back-to-select"]').click();
    await expect(page.locator('#sim-tech-68')).toBeFocused();

    const tech68Box = await page.locator('#sim-tech-68').boundingBox();
    const stickyBox = await page.locator('[data-t="simw-sticky-summary"]').boundingBox();
    const dockBox = await page.locator('#simwork header.tool-head .tool-head-actions').boundingBox();
    expect(tech68Box).not.toBeNull();
    expect(stickyBox).not.toBeNull();
    expect(dockBox).not.toBeNull();
    expect(tech68Box!.y).toBeGreaterThanOrEqual(stickyBox!.y + stickyBox!.height);
    expect(tech68Box!.y + tech68Box!.height).toBeLessThanOrEqual(dockBox!.y);

    // 2. P1-3：390×844 全部 .simw-tech-link 与 .simw-receipt-link 触控高度 >= 44px，且首次首屏锻造仍在底栏之上
    const linkSizes = await page.locator('#simwork .simw-tech-link, #simwork .simw-receipt-link').evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        return { text: (el.textContent ?? '').trim(), width: Math.round(r.width * 10) / 10, height: Math.round(r.height * 10) / 10 };
      }),
    );
    expect(linkSizes.length).toBeGreaterThan(0);
    for (const item of linkSizes) {
      expect(item.width, `${item.text} width`).toBeGreaterThanOrEqual(44);
      expect(item.height, `${item.text} height`).toBeGreaterThanOrEqual(44);
    }

    await openHash('/simulator', { ready: '#simwork .simtab', viewport: { width: 390, height: 844 } });
    const firstForging = await page.locator('#sim-tech-67').boundingBox();
    const firstDock = await page.locator('#simwork header.tool-head .tool-head-actions').boundingBox();
    expect(firstForging!.y + firstForging!.height).toBeLessThanOrEqual(firstDock!.y);

    // 3. P1-2：冷开不改 URL 的预设（「清空」与同档「城堡预设」）正常呈现本次差额，真正浏览器后退时清除
    await openHash('/simulator?u=38&civ=Franks&age=3&techs=', { ready: '#simwork .simtab', viewport: { width: 1280, height: 900 } });
    await page.locator('#simwork .simw-presets').getByRole('button', { name: '清空', exact: true }).click();
    const liveDiff = page.locator('[data-t="simw-live-diff"]');
    await expect(liveDiff).toBeVisible();
    await expect(liveDiff).toContainText('清空');
    await expect(liveDiff).toContainText('已模拟属性与训练价未变');
    await expect(liveDiff).toContainText('实付不变');
    await expect(liveDiff).toContainText('目录时长不变');

    await openHash('/simulator?u=38&civ=Franks&age=3&techs=39,67,68,81,82', { ready: '#simwork .simtab', viewport: { width: 1280, height: 900 } });
    await page.locator('#simwork .simw-presets').getByRole('button', { name: '城堡预设', exact: true }).click();
    await expect(liveDiff).toBeVisible();
    await expect(liveDiff).toContainText('城堡预设');
    await expect(liveDiff).toContainText('已模拟属性与训练价未变');

    await page.locator('#simwork .simt[data-tech-id="67"] a.simw-tech-link').click();
    await expect(page).toHaveURL(/#\/tech\/67$/);
    await page.goBack();
    await expect(page.locator('#simwork .simtab')).toBeVisible();
    await expect(page.locator('[data-t="simw-live-diff"]')).toHaveCount(0);
  });
});
