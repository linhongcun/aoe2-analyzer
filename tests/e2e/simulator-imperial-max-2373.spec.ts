import { expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, pickCiv, test, type Locator } from './fixtures';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function expectPresetGroup(group: Locator, expectedLabels: readonly string[]) {
  const buttons = group.getByRole('button');
  await expect(buttons).toHaveCount(expectedLabels.length);
  const actual = await buttons.evaluateAll((els) => els.map((el) => (el.textContent ?? '').trim()));
  expect(actual).toEqual(expectedLabels);
  await expect(group.getByRole('button', { name: '满科技', exact: true })).toHaveCount(0);
  await expect(group.getByRole('button', { name: '帝王预设', exact: true })).toHaveCount(0);
  await expect(group.locator('button.is-primary')).toHaveCount(1);
  await expect(group.locator('button.is-primary')).toHaveText('帝王满科技');
}

async function expectSingleLineTouchTargets(group: Locator, label: string) {
  const metrics = await group.getByRole('button').evaluateAll((els) =>
    els.map((el) => {
      const rect = el.getBoundingClientRect();
      return {
        text: (el.textContent ?? '').trim(),
        width: rect.width,
        height: rect.height,
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
      };
    }),
  );
  for (const item of metrics) {
    expect(item.width, `${label} ${item.text} width`).toBeGreaterThanOrEqual(44);
    expect(item.height, `${label} ${item.text} height`).toBeGreaterThanOrEqual(44);
    expect(item.scrollWidth, `${label} ${item.text} clip`).toBeLessThanOrEqual(item.clientWidth + 1);
  }
  return metrics;
}

test.describe('科技模拟器帝王满科技预设合并与隔离回归', () => {
  test('AC1：独立科技模拟器按最低时代精确呈现四/三/两键、窄屏列宽比例与不可训练禁用态', async ({ page, openHash }) => {
    const cases = [
      { hash: '/simulator?u=4&civ=Persians&age=2&techs=', labels: ['封建预设', '城堡预设', '帝王满科技', '清空'] },
      { hash: '/simulator?u=83&civ=Franks&age=1&techs=', labels: ['封建预设', '城堡预设', '帝王满科技', '清空'] },
      { hash: '/simulator?u=38&civ=Franks&age=4&techs=', labels: ['城堡预设', '帝王满科技', '清空'] },
      { hash: '/simulator?u=283&civ=Burgundians&age=3&techs=', labels: ['城堡预设', '帝王满科技', '清空'] },
      { hash: '/simulator?u=5&civ=Bohemians&age=3&techs=', labels: ['城堡预设', '帝王满科技', '清空'] },
      { hash: '/simulator?u=569&civ=Franks&age=4&techs=', labels: ['帝王满科技', '清空'] },
      { hash: '/simulator?u=36&civ=Turks&age=4&techs=', labels: ['帝王满科技', '清空'] },
      { hash: '/simulator?u=530&civ=Britons&age=4&techs=', labels: ['帝王满科技', '清空'] },
    ] as const;

    for (const item of cases) {
      await openHash(item.hash, { ready: '#simwork .simw-presets', viewport: { width: 1280, height: 900 } });
      const group = page.locator('#simwork').getByRole('group', { name: '一键预设' });
      await expectPresetGroup(group, item.labels);
    }

    // 360px 与 390px 四键窄屏比例 1 / 1 / 1.25 / 0.75
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 360, height: 800 },
    ]) {
      await openHash('/simulator?u=4&civ=Persians&age=2&techs=', { ready: '#simwork .simw-presets', viewport });
      const group = page.locator('#simwork').getByRole('group', { name: '一键预设' });
      await expectPresetGroup(group, ['封建预设', '城堡预设', '帝王满科技', '清空']);
      const widths = (await expectSingleLineTouchTargets(group, `simwork-${viewport.width}`)).map((m) => m.width);
      expect(Math.abs(widths[0]! - widths[1]!)).toBeLessThanOrEqual(1);
      expect(widths[2]! / widths[0]!).toBeCloseTo(1.25, 1);
      expect(widths[3]! / widths[0]!).toBeCloseTo(0.75, 1);
      await expectNoHorizontalOverflow(page, `simwork-4key-${viewport.width}`);
    }

    // 阿兹特克骑士不可训练态：3 键整组禁用且主键取消实底强调
    await openHash('/simulator?u=38&civ=Aztecs', { ready: '[data-t="simw-untrainable"]', viewport: { width: 390, height: 844 } });
    const disabledGroup = page.locator('#simwork').getByRole('group', { name: '一键预设' });
    await expectPresetGroup(disabledGroup, ['城堡预设', '帝王满科技', '清空']);
    for (const btn of await disabledGroup.getByRole('button').all()) {
      await expect(btn).toBeDisabled();
    }
    const [primaryBg, clearBg] = await disabledGroup
      .getByRole('button')
      .evaluateAll((els) => [getComputedStyle(els[1]!).backgroundColor, getComputedStyle(els[2]!).backgroundColor]);
    expect(primaryBg).toBe(clearBg);
  });

  test('AC2：同代点满、跨时代重算、黑暗织布机清空、零项、圣物提示、形态对照与导出 PK', async ({ page, openHash }) => {
    await openHash('/simulator?u=38&civ=Franks&age=4&techs=', { ready: '#simwork .simtab', viewport: { width: 1280, height: 900 } });
    const presets = page.locator('#simwork').getByRole('group', { name: '一键预设' });
    const liveDiff = page.locator('[data-t="simw-live-diff"]');
    const resultDiff = page.locator('[data-t="simw-result-diff"]');
    const status = page.locator('[data-t="simw-diff-status"]');

    // 同代帝王空选后点帝王满科技
    await presets.getByRole('button', { name: '帝王满科技', exact: true }).click();
    await expect.poll(() => new URL(page.url()).hash).toBe('#/simulator?u=38&civ=Franks&age=4&techs=39,67,68,75,80,81,82');
    await expect(page.locator('#sim-row-atk b')).toHaveText('14');
    await expect(page.locator('[data-t="simw-live-research"]')).toContainText('7 项');
    await expect(page.locator('[data-t="simw-live-research"]')).toContainText('1545 食');
    await expect(page.locator('[data-t="simw-live-research"]')).toContainText('695 金');
    await expect(page.locator('[data-t="simw-live-research"]')).toContainText('445 秒');
    await expect(liveDiff.locator('.simw-diff-act')).toHaveText('帝王满科技');
    await expect(liveDiff.locator('.simw-diff-age')).toHaveCount(0);
    await expect(status).toHaveAttribute('role', 'status');
    await expect(status).toHaveAttribute('aria-live', 'polite');
    await expect(status).toHaveAttribute('aria-atomic', 'true');
    await expect(status).toContainText('本次差额：帝王满科技，攻击 10 至 14 点');
    await expect(page.locator('[data-t="simw-goto-duel"]')).toHaveAttribute('href', '#/duel?a=38.Franks.4.39-67-68-75-80-81-82&m=1');

    // 已满重按不累加，动作名仍为帝王满科技
    await presets.getByRole('button', { name: '帝王满科技', exact: true }).click();
    await expect(liveDiff.locator('.simw-diff-act')).toHaveText('帝王满科技');
    await expect(liveDiff).toContainText('已模拟属性与训练价未变');

    // 手动撤选锻造后重按帝王满科技恢复 7 项
    await page.locator('#sim-tech-67').uncheck();
    await presets.getByRole('button', { name: '帝王满科技', exact: true }).click();
    await expect.poll(() => hashParams(page).get('techs')).toBe('39,67,68,75,80,81,82');

    // 先城堡预设（5 项），再点帝王满科技（7 项）：明确跨时代反馈与差额
    await presets.getByRole('button', { name: '城堡预设', exact: true }).click();
    await expect.poll(() => hashParams(page).get('age')).toBe('3');
    await presets.getByRole('button', { name: '帝王满科技', exact: true }).click();
    await expect.poll(() => hashParams(page).get('age')).toBe('4');
    await expect(liveDiff.locator('.simw-diff-act')).toHaveText('帝王满科技');
    await expect(liveDiff.locator('.simw-diff-age')).toHaveText('城堡 至 帝王，整套重算');
    await expect(liveDiff).toContainText('实付 +625 食 · +425 金');
    await expect(liveDiff).toContainText('目录时长 +175 秒');
    await expect(resultDiff.locator('.simw-diff-act')).toHaveText('帝王满科技');
    await expect(resultDiff.locator('.simw-diff-age-inline')).toHaveText('城堡 至 帝王，整套重算');
    await expect(status).toHaveText(
      '本次差额：帝王满科技，城堡 至 帝王，整套重算，攻击 12 至 14 点（本次 +2，较基础 +4），另有 3 项变化，实付 +625 食 · +425 金，目录时长 +175 秒。',
    );

    // 黑暗村民：手选织布机保持黑暗，清空保持黑暗，再点帝王满科技反馈黑暗至帝王
    await openHash('/simulator?u=83&civ=Franks&age=1&techs=', { ready: '#simwork .simtab', viewport: { width: 390, height: 844 } });
    await page.locator('#sim-tech-22').check();
    await expect.poll(() => [hashParams(page).get('age'), hashParams(page).get('techs')]).toEqual(['1', '22']);
    await presets.getByRole('button', { name: '清空', exact: true }).click();
    await expect.poll(() => [hashParams(page).get('age'), hashParams(page).get('techs')]).toEqual(['1', '']);
    await presets.getByRole('button', { name: '帝王满科技', exact: true }).click();
    await expect.poll(() => hashParams(page).get('age')).toBe('4');
    await expect(page.locator('[data-t="simw-sticky-diff"] .simw-diff-act')).toHaveText('帝王满科技');
    await expect(page.locator('[data-t="simw-sticky-diff"] .simw-diff-age')).toHaveText('黑暗 至 帝王，整套重算');

    // 库曼 0 科技中型冲车：从城堡升至帝王维持 0 项但明确反馈跨时代
    await openHash('/simulator?u=422&civ=Cumans&age=3&techs=', { ready: '#simwork .simtab', viewport: { width: 1280, height: 900 } });
    await presets.getByRole('button', { name: '帝王满科技', exact: true }).click();
    await expect.poll(() => hashParams(page).get('age')).toBe('4');
    await expect(liveDiff.locator('.simw-diff-act')).toHaveText('帝王满科技');
    await expect(liveDiff.locator('.simw-diff-age')).toHaveText('城堡 至 帝王，整套重算');

    // 立陶宛 4 件圣物 + 对照马扎尔：保留圣物与对照，且提示同步更新
    await openHash('/simulator?u=38&civ=Lithuanians&age=4&techs=&relics=4&cmp=Magyars', { ready: '#simwork .simtab' });
    await expect(page.locator('[data-t="relic-sim-hint"]')).toHaveText(
      '每件使骑士系和烈堤司攻击 +1，最多 +4（城堡时代起）。帝王满科技、时代预设和清空都不改这里。',
    );
    await presets.getByRole('button', { name: '帝王满科技', exact: true }).click();
    await expect.poll(() => [hashParams(page).get('relics'), hashParams(page).get('cmp')]).toEqual(['4', 'Magyars']);
    await expect(page.locator('#sim-row-atk b')).toHaveText('16');

    // 孟加拉近战战车：点帝王满科技不改变当前近战形态
    await openHash('/simulator?u=1738&civ=Bengalis&age=3&techs=', { ready: '#simwork .simtab' });
    await presets.getByRole('button', { name: '帝王满科技', exact: true }).click();
    await expect.poll(() => [hashParams(page).get('u'), hashParams(page).get('age')]).toEqual(['1738', '4']);
  });

  test('AC3 与 AC4：单位/建筑详情与单挑抽屉同步去重，单位 PK 顶层 1v1 与混编严格隔离', async ({ page, openHash }) => {
    // 1. 单位详情 tab=sim（3 键 / 4 键 / 2 键 + 立陶宛圣物提示）
    await openHash('/unit/38?civ=Franks&tab=sim', { ready: '#sim .bar', viewport: { width: 1280, height: 900 } });
    const simGroup = page.locator('#sim .bar').getByRole('group', { name: '一键预设' });
    await expectPresetGroup(simGroup, ['城堡预设', '帝王满科技', '清空']);
    await simGroup.getByRole('button', { name: '帝王满科技', exact: true }).click();
    await expect(page).toHaveURL(/#\/unit\/38\/Franks\/4\/[\d,]+\?civ=Franks&tab=sim$/);
    await expect(page.locator('#sim .simtab tr', { hasText: '攻击力' }).locator('b')).toHaveText('14');

    await openHash('/unit/4?civ=Persians&tab=sim', { ready: '#sim .bar' });
    await expectPresetGroup(simGroup, ['封建预设', '城堡预设', '帝王满科技', '清空']);

    await openHash('/unit/569?civ=Franks&tab=sim', { ready: '#sim .bar' });
    await expectPresetGroup(simGroup, ['帝王满科技', '清空']);

    await openHash('/unit/38?civ=Lithuanians&tab=sim', { ready: '#sim .bar' });
    await expect(page.locator('[data-t="relic-sim-hint"]')).toHaveText(
      '每件使骑士系和烈堤司攻击 +1，最多 +4（城堡时代起）。帝王满科技、时代预设和清空都不改这里。',
    );

    // 2. 建筑详情 tab=sim（4 键 / 3 键 / 2 键 + profile=custom 兼容）
    await openHash('/building/109?civ=Franks&tab=sim', { ready: '#sim .bar' });
    await expectPresetGroup(simGroup, ['封建预设', '城堡预设', '帝王满科技', '清空']);
    await simGroup.getByRole('button', { name: '帝王满科技', exact: true }).click();
    await expect.poll(() => [hashParams(page).get('age'), hashParams(page).get('profile')]).toEqual(['4', 'custom']);
    await expect(page.locator('#sim .sim-summary-head')).toContainText('9 项');

    await openHash('/building/82?civ=Franks&tab=sim', { ready: '#sim .bar' });
    await expectPresetGroup(simGroup, ['城堡预设', '帝王满科技', '清空']);
    await simGroup.getByRole('button', { name: '帝王满科技', exact: true }).click();
    await expect(page.locator('#sim .sim-summary-head')).toContainText('10 项');

    await openHash('/building/236?civ=Turks&tab=sim', { ready: '#sim .bar' });
    await expectPresetGroup(simGroup, ['帝王满科技', '清空']);

    // 3. 单位 PK 1v1 顶层零改动与折叠抽屉显式清单分流
    await openHash('/duel?a=38.Franks.3.0&b=38.Magyars.4.f&m=1', { ready: '#duel-a', viewport: { width: 1280, height: 900 } });
    const aTopRadios = page.locator('#duel-a').getByRole('radiogroup', { name: '科技预设' });
    const radioTexts = await aTopRadios.getByRole('radio').evaluateAll((els) => els.map((el) => (el.textContent ?? '').trim()));
    expect(radioTexts).toEqual(['无科技', '当前时代满', '帝王满科技']);
    // 折叠态不露出内嵌预设组
    await expect(page.locator('#duel-a-sim').getByRole('group', { name: '一键预设' })).toBeHidden();

    // 顶层「当前时代满」保留城堡 5 项（.3.c），顶层「帝王满科技」切帝王 7 项（.4.f），B 方不变
    await aTopRadios.getByRole('radio', { name: '当前时代满', exact: true }).click();
    await expect.poll(() => [hashParams(page).get('a'), hashParams(page).get('b')]).toEqual(['38.Franks.3.c', '38.Magyars.4.f']);
    await expect(page.locator('#duel-a .duel-tech summary')).toContainText('5 项');

    await aTopRadios.getByRole('radio', { name: '帝王满科技', exact: true }).click();
    await expect.poll(() => [hashParams(page).get('a'), hashParams(page).get('b')]).toEqual(['38.Franks.4.f', '38.Magyars.4.f']);
    await expect(page.locator('#duel-a .duel-tech summary')).toContainText('7 项');

    // 回到 38.Franks.3.0，展开抽屉点内层「帝王满科技」写入显式科技清单且顶层三个 radio 均未选中
    await openHash('/duel?a=38.Franks.3.0&b=38.Magyars.4.f&m=1', { ready: '#duel-a' });
    await page.locator('#duel-a .duel-tech summary').click();
    const drawerGroup = page.locator('#duel-a-sim').getByRole('group', { name: '一键预设' });
    await expectPresetGroup(drawerGroup, ['城堡预设', '帝王满科技', '清空']);
    await drawerGroup.getByRole('button', { name: '帝王满科技', exact: true }).click();
    await expect.poll(() => hashParams(page).get('a')).toMatch(/^38\.Franks\.4\.(?:\d+-){6}\d+$/);
    await expect.poll(() => hashParams(page).get('b')).toBe('38.Magyars.4.f');
    await expect(page.locator('#duel-a .duel-tech summary')).toContainText('7 项');
    for (const radio of await aTopRadios.getByRole('radio').all()) {
      await expect(radio).toHaveAttribute('aria-checked', 'false');
    }

    // 1v1 立陶宛圣物提示保持原样
    await openHash('/duel?a=38.Lithuanians.4.f&b=38.Franks.4.f&m=1', { ready: '#duel-a' });
    await expect(page.locator('[data-t="relic-a-hint"]')).toHaveText('每件使骑士系和烈堤司攻击 +1，最多 +4（城堡时代起）。满科技和时代预设不改这里。');

    // 4. 混编模式三档预设与圣物提示零改动
    await openHash('/duel?m=mix', { ready: '#duel .mix-presets' });
    await pickCiv(page, '#mix-a-civ', 'Lithuanians');
    const mixPresetBtns = page.locator('#duel .mix-side.side-a .mix-presets button');
    const mixTexts = await mixPresetBtns.evaluateAll((els) => els.map((el) => (el.textContent ?? '').trim()));
    expect(mixTexts).toEqual(['无科技', '当前时代科技', '满科技']);
    await mixPresetBtns.nth(0).click();
    await expect(mixPresetBtns.nth(0)).toHaveAttribute('aria-pressed', 'true');
    await mixPresetBtns.nth(2).click();
    await expect(mixPresetBtns.nth(2)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-t="relic-a-hint"]')).toContainText('；满科技不改这里。');
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`AC5（${theme}）：三宽零溢出、44px 触控与 Axe WCAG 2.1 AA 零违规`, async ({ page, openHash }) => {
      const viewports = [
        { width: 1280, height: 900, label: '1280' },
        { width: 390, height: 844, label: '390' },
        { width: 360, height: 800, label: '360' },
      ] as const;

      for (const vp of viewports) {
        // 独立科技模拟器四键态
        await openHash('/simulator?u=4&civ=Persians&age=2&techs=', { ready: '#simwork .simw-presets', viewport: vp, theme });
        await expectSingleLineTouchTargets(page.locator('#simwork').getByRole('group', { name: '一键预设' }), `simwork-${vp.label}-${theme}`);
        await expectNoHorizontalOverflow(page, `simwork-${vp.label}-${theme}`);
        await expectNoWrappedNums(page, '#simwork', `simwork-nums-${vp.label}-${theme}`);
        await expect(page.locator('ul[role="status"], ol[role="status"]')).toHaveCount(0);
        await expectAxeClean(page, { include: '#simwork', tags: WCAG_TAGS, label: `simwork-${vp.label}-${theme}` });

        // 单位详情 tab=sim 四键态
        await openHash('/unit/4?civ=Persians&tab=sim', { ready: '#sim .bar', viewport: vp, theme });
        await expectSingleLineTouchTargets(page.locator('#sim .bar').getByRole('group', { name: '一键预设' }), `unit-sim-${vp.label}-${theme}`);
        await expectNoHorizontalOverflow(page, `unit-sim-${vp.label}-${theme}`);
        await expectAxeClean(page, { include: '#sim', tags: WCAG_TAGS, label: `unit-sim-${vp.label}-${theme}` });

        // 建筑详情 tab=sim 四键态
        await openHash('/building/109?civ=Franks&tab=sim', { ready: '#sim .bar', viewport: vp, theme });
        await expectSingleLineTouchTargets(page.locator('#sim .bar').getByRole('group', { name: '一键预设' }), `bld-sim-${vp.label}-${theme}`);
        await expectNoHorizontalOverflow(page, `bld-sim-${vp.label}-${theme}`);
        await expectAxeClean(page, { include: '#sim', tags: WCAG_TAGS, label: `bld-sim-${vp.label}-${theme}` });

        // 单挑展开四键抽屉态
        await openHash('/duel?a=4.Persians.2.0&b=38.Franks.4.f&m=1', { ready: '#duel-a', viewport: vp, theme });
        await page.locator('#duel-a .duel-tech summary').click();
        await expectSingleLineTouchTargets(page.locator('#duel-a-sim').getByRole('group', { name: '一键预设' }), `duel-drawer-${vp.label}-${theme}`);
        await expectNoHorizontalOverflow(page, `duel-drawer-${vp.label}-${theme}`);
        await expectAxeClean(page, { include: '#duel', tags: WCAG_TAGS, label: `duel-${vp.label}-${theme}` });
      }
    });
  }
});
