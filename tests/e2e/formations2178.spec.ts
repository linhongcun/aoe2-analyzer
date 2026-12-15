import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, test, type Page } from './fixtures';
import { readConfirmedProductionHref } from './helpers/formationActions';

const DESKTOP = { width: 1280, height: 900 };
const MOBILE = { width: 390, height: 844 };

function queryFromHref(href: string): URLSearchParams {
  const hashIdx = href.indexOf('#/');
  const route = hashIdx >= 0 ? href.slice(hashIdx + 1) : href;
  const qIdx = route.indexOf('?');
  return new URLSearchParams(qIdx >= 0 ? route.slice(qIdx + 1) : '');
}

async function expectDuelDisabled(page: Page) {
  await expect(page.locator('#fm-duel')).toBeDisabled();
  expect(await page.locator('#fm-duel').getAttribute('href')).toBeNull();
}

async function pickEnemyUnit(page: Page, triggerSelector: string, unitId: number) {
  await page.locator(triggerSelector).click();
  const panel = page.locator('.up-panel');
  await expect(panel).toBeVisible();
  const opt = panel.locator(`.up-opt[data-unit="${unitId}"]`);
  if ((await opt.count()) === 0) {
    await panel.locator('input[type="search"], input[type="text"]').first().fill(String(unitId));
  }
  await panel.locator(`.up-opt[data-unit="${unitId}"]`).first().click();
}

test('未知敌情无静默PK、单项大类与独立示例开关、双类禁示例、封建攻城限定库曼1258', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  await openHash('/formations?civ=Britons&age=2', { ready: '#formation-britons-archer-progression', viewport: DESKTOP, theme: 'light' });
  await expectDuelDisabled(page);
  await expect(page.locator('#fm-production-confirm')).toHaveCount(1);
  await expect(page.getByTestId('fm-empty-duel-hint')).toContainText('尚未确认对手主力');

  // 不打开编辑器，直接在敌情条单击「骑兵突进」快捷大类
  await page.getByTestId('fm-quick-kind-rush').click();
  await expect(page).toHaveURL(/kind=rush$/);
  await expect(page.locator('#fm-advice-heading')).toBeFocused();
  await expect(page.getByTestId('fm-enemy-summary')).toContainText('仅知大类 · 敌方文明、时代和搭档未知');
  await expectDuelDisabled(page);

  // 显式「选用这个示例」才生成 eg=1 与 Franks 封建 448×10 PK（空科技）
  await page.getByTestId('fm-use-example').click();
  await expect(page).toHaveURL(/kind=rush&eg=1/);
  await expect(page.locator('#fm-duel')).toHaveCount(1);
  await expect(page.locator('#fm-duel')).toContainText('用示例试算 PK');
  const exDuel = decodeMixedDuel(queryFromHref((await page.locator('#fm-duel').getAttribute('href'))!));
  expect(exDuel.errors).toEqual([]);
  expect(exDuel.input.a).toMatchObject({ civ: 'Britons', age: '2', techs: [], rows: [{ uid: '4', qty: '30' }] });
  expect(exDuel.input.b).toMatchObject({ civ: 'Franks', age: '2', techs: [], rows: [{ uid: '448', qty: '10' }] });

  // 选用我方补兵 4+93 后移除示例，不再有定向 PK
  await page.getByTestId('fm-adopt-proposal').click();
  await expect(page).toHaveURL(/act=4\.93/);
  await page.getByTestId('fm-remove-example').click();
  await expectDuelDisabled(page);

  // 大类双类禁示例
  await page.getByTestId('fm-quick-toggle-wing').click();
  await page.getByTestId('fm-quick-wing-skirm').click();
  await expect(page).toHaveURL(/kind=rush&wing=skirm/);
  await expect(page.getByTestId('fm-advice-basis')).toContainText('部分覆盖');
  await expect(page.getByTestId('fm-example-box')).toHaveCount(0);
  await expectDuelDisabled(page);

  // 封建攻城未选例提示「先确认攻城器型号和护卫」；选例限定 Cumans 2 1258
  await page.getByTestId('fm-quick-kind-siege').click();
  await expect(page.getByTestId('fm-advice-headline')).toContainText('先确认攻城器型号和护卫');
  await expectDuelDisabled(page);
  await page.getByTestId('fm-use-example').click();
  const cumanDuel = decodeMixedDuel(queryFromHref((await page.locator('#fm-duel').getAttribute('href'))!));
  expect(cumanDuel.input.b).toMatchObject({ civ: 'Cumans', age: '2', techs: [], rows: [{ uid: '1258', qty: '10' }] });
});

test('土耳其游侠配掷矛与纯骑/护弓分开、反向行序6.569、两步独立停炮、hold四态闭环与返回回焦', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash('/formations?civ=Turks&age=4', { ready: '#formation-turks-hussar-handcannon', viewport: DESKTOP, theme: 'light' });
  await expectDuelDisabled(page);

  // 填写具体敌情：Franks / 4 / 569（未知搭档）
  await page.getByTestId('fm-open-enemy-editor').click();
  await expect(page.locator('.cp-panel')).toBeVisible();
  await expect(page.getByTestId('fm-enemy-editor')).toHaveCount(0);
  await page.locator('.cp-panel .cp-q').fill('Franks');
  await page.locator('.cp-panel [role="option"][data-civ="Franks"]').click();
  await expect(page.locator('.cp-panel')).toHaveCount(0);
  await expect(page.getByTestId('fm-submit-enemy')).toBeDisabled();
  await expect(page.getByTestId('fm-editor-hint')).toHaveText('先选敌方时代，再按侦察结果选择主力。');
  await page.getByTestId('fm-enemy-age').getByRole('radio', { name: '帝王', exact: true }).click();
  await expect(page.getByTestId('fm-editor-hint')).toHaveText('请按看到的兵阶选择主力。');
  await pickEnemyUnit(page, '#fm-enemy-main', 569);
  await page.getByTestId('fm-partner-unknown').click();
  await page.getByTestId('fm-submit-enemy').click();

  await expect(page).toHaveURL(/ec=Franks&ea=4&enemy=569&partner=unknown/);
  await expect(page.locator('#fm-advice-heading')).toBeFocused();
  await expect(page.getByTestId('fm-enemy-summary')).toContainText('法兰克 · 帝王时代 · 搭档未知');
  await expectDuelDisabled(page);

  // 开启「只测所见主力」
  await page.getByTestId('fm-toggle-seen-only').click();
  await expect(page).toHaveURL(/seen=1/);
  await expect(page.getByTestId('fm-seen-only-note')).toContainText('仅测所见');
  await expect(page.locator('#fm-duel')).toHaveCount(1);

  // 改为已知搭档 569+6（不落默认 569+359）
  await page.getByTestId('fm-edit-enemy').click();
  await page.getByTestId('fm-partner-known').click();
  await expect(page.getByTestId('fm-editor-hint')).toHaveText('还需选择搭档，或改为“还不清楚”。');
  await expect(page.getByTestId('fm-submit-enemy')).toBeDisabled();
  await pickEnemyUnit(page, '#fm-enemy-partner', 6);
  await page.getByTestId('fm-submit-enemy').click();
  await expect(page).toHaveURL(/enemy=569\.6&partner=known/);
  await expect(page.getByTestId('fm-advice-headline')).toContainText('先护住火枪手，金够再换前排');

  // 金紧 -> 重新看调整 -> 选用 330.5.36 -> 独立停炮 field=1 -> 恢复 -> 撤销
  await page.getByTestId('fm-toggle-tight').click();
  await expect(page).toHaveURL(/tight=1/);
  await expect(page.getByTestId('fm-adopt-proposal')).toHaveCount(0);
  await page.getByTestId('fm-toggle-tight').click();
  await page.getByTestId('fm-adopt-proposal').click();
  await expect(page).toHaveURL(/act=330\.5\.36/);
  await expect(page.getByTestId('fm-adopted-badge')).toContainText('已选调整');

  // 实点 PK 核对 Franks 569+6 空科技（绝不出现 569+359）
  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  const landedDuel = decodeMixedDuel(hashParams(page));
  expect(landedDuel.errors).toEqual([]);
  expect(landedDuel.input.a).toMatchObject({
    civ: 'Turks',
    age: '4',
    techs: [],
    rows: [
      { uid: '330', qty: '10' },
      { uid: '5', qty: '10' },
      { uid: '36', qty: '10' },
    ],
  });
  expect(landedDuel.input.b).toMatchObject({
    civ: 'Franks',
    age: '4',
    techs: [],
    rows: [
      { uid: '569', qty: '10' },
      { uid: '6', qty: '10' },
    ],
  });
  await page.goBack();
  await expect(page.locator('#fm-duel')).toBeFocused({ timeout: 10_000 });

  // 独立停炮 field=1 -> 330+5，清空敌情固化 hold=330.5 -> 路径 A/B 换敌情保留 hold -> 还原原组合
  await page.getByTestId('fm-toggle-field-drop').click();
  await expect(page).toHaveURL(/act=330\.5\.36&field=1/);
  await page.getByTestId('fm-clear-enemy').click();
  await expect(page).toHaveURL(/hold=330\.5$/);
  await expect(page.locator('#fm-enemy-heading')).toBeFocused();
  await expect(page.getByTestId('fm-hold-banner')).toContainText('保留了你选用的组合');
  await expectDuelDisabled(page);

  // 刷新保持 hold=330.5，再报新敌情 kind=archer 共存 hold=330.5
  await page.reload();
  await expect(page.getByTestId('fm-hold-banner')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('fm-quick-kind-archer').click();
  await expect(page).toHaveURL(/kind=archer.*hold=330\.5|hold=330\.5.*kind=archer/);
  await page.getByTestId('fm-restore-original').click();
  await expect(page).not.toHaveURL(/hold=/);

  // 反向 B 侧顺序 6.569 保持 6 在前、569 在后，并核敌方单位链接带 ?civ=Franks 返回精准回焦
  await openHash('/formations?civ=Turks&age=4&route=turks-hussar-handcannon&ec=Franks&ea=4&enemy=6.569&partner=known', { ready: '#fm-duel' });
  const revDuel = decodeMixedDuel(queryFromHref((await page.locator('#fm-duel').getAttribute('href'))!));
  expect(revDuel.input.b.rows.map((r) => r.uid)).toEqual(['6', '569']);
  const enemySkirmLink = page.locator('#formation-turks-hussar-handcannon-takeaway-enemy-unit-6');
  await expect(enemySkirmLink).toHaveAttribute('href', '#/unit/6?civ=Franks');
  await enemySkirmLink.click();
  await expect(page).toHaveURL(/#\/unit\/6\?civ=Franks$/);
  await page.goBack();
  await expect(enemySkirmLink).toBeFocused({ timeout: 10_000 });
});

test('亚美尼亚1802/359/567/921分两步、勃艮第/印度斯坦、跨代、丹麦4行fail-closed、敌方331阻断与坏参数恢复', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  // 1. Armenians 1802+359 -> 1802+567 -> tech=921 两步独立，实点 PK 与生产，撤销回 1802+359 且清 921
  await openHash('/formations?civ=Armenians&age=4&route=armenians-composite-bowman-infantry&ec=Japanese&ea=4&enemy=567.492&partner=known', {
    ready: '#fm-duel',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expect(page.getByTestId('fm-toggle-declared-tech')).toHaveCount(0);
  await page.getByTestId('fm-adopt-proposal').click();
  await expect(page).toHaveURL(/act=1802\.567/);
  await expect(page.getByTestId('fm-toggle-declared-tech')).toBeVisible();
  const pre921 = decodeMixedDuel(queryFromHref((await page.locator('#fm-duel').getAttribute('href'))!));
  expect(pre921.input.a.techs).toEqual([]);

  await page.getByTestId('fm-toggle-declared-tech').click();
  await expect(page).toHaveURL(/tech=921/);
  const with921 = decodeMixedDuel(queryFromHref((await page.locator('#fm-duel').getAttribute('href'))!));
  expect(with921.input.a.techs).toEqual(['921']);
  expect(with921.input.b.techs).toEqual([]);
  const armProdHref = await readConfirmedProductionHref(page);
  expect(armProdHref).toContain('rows=1802%3A82%3A1%2C567%3A12%3A1');
  expect(armProdHref).not.toContain('921');

  await page.getByTestId('fm-undo-proposal').click();
  await expect(page).not.toHaveURL(/act=|tech=/);
  await expect(page.locator('#fm-advice-heading')).toBeFocused();

  // 2. 跨时代 Britons 3 vs Franks 4，双方时代不互盖
  await openHash('/formations?civ=Britons&age=3&ec=Franks&ea=4&enemy=569.6&partner=known', { ready: '#fm-duel' });
  const crossDuel = decodeMixedDuel(queryFromHref((await page.locator('#fm-duel').getAttribute('href'))!));
  expect(crossDuel.input.a.age).toBe('3');
  expect(crossDuel.input.b.age).toBe('4');

  // 3. 丹麦 4 行 2712+588+6+546：生产完整保留 4 行，PK fail-closed 阻断并明示 3 行上限，且 partial-notes 语义无障碍零违规
  await openHash('/formations?civ=Danes&age=4&route=danes-jomsviking-so-skirmisher&kind=siege&eg=1&act=2712.588.6.546', {
    ready: '#fm-production-confirm',
  });
  await expectDuelDisabled(page);
  await expect(page.locator('ul[role="status"], ol[role="status"]')).toHaveCount(0);
  await expect(page.getByTestId('fm-empty-duel-hint')).toContainText('超过 3 行');
  await expectAxeClean(page, { include: '[data-testid="formations-page"]', label: '丹麦 4 行部分支持态 Axe' });
  expect(await readConfirmedProductionHref(page)).toContain('546%3A101%3A1');

  // 4. 西西里无 act 独立 field=1 停 331，及敌方 Franks 569+331 显式阻断 PK 不测成纯 569
  await openHash('/formations?civ=Sicilians&age=4&route=sicilians-serjeant-light-cavalry&kind=skirm&eg=1', { ready: '#fm-duel' });
  await expect(page.locator('#fm-duel')).toBeEnabled();
  await expect(page.getByTestId('fm-trebuchet-note')).toContainText('巨型投石机 10 名不支持 PK');
  await page.getByTestId('fm-toggle-field-drop').click();
  await expect(page).toHaveURL(/field=1/);
  expect(await readConfirmedProductionHref(page)).not.toContain('331');

  await openHash('/formations?civ=Turks&age=4&ec=Franks&ea=4&enemy=569.331&partner=known', { ready: '#fm-production-confirm' });
  await expectDuelDisabled(page);
  await expect(page.getByTestId('fm-empty-duel-hint')).toContainText('巨型投石机');

  // 5. 坏参数恢复：禁用复制坏地址，点「还原原组合」恢复生产与测算
  await openHash('/formations?civ=Armenians&age=4&route=armenians-composite-bowman-infantry&ec=Japanese&ea=4&enemy=567.492&partner=known&tech=921', {
    ready: '[data-testid="fm-invalid-adjustment-banner"]',
  });
  await expect(page.getByTestId('fm-invalid-adjustment-banner')).toContainText('所选调整与当前路线或敌情不符。请还原组合后重新选用。');
  await expect(page.getByTestId('formation-copy-link')).toBeDisabled();
  await expect(page.locator('#fm-duel')).toBeDisabled();
  expect(await page.locator('#fm-duel').getAttribute('href')).toBeNull();
  await expect(page.locator('#fm-production-confirm')).toBeDisabled();
  expect(await page.locator('#fm-production-confirm').getAttribute('data-production-href')).toBeNull();
  await page.getByTestId('fm-restore-conflict').click();
  await expect(page.getByTestId('fm-invalid-adjustment-banner')).toHaveCount(0);
  await expect(page.locator('#fm-production-confirm')).toHaveCount(1);
});

test('1280/390/360 双主题响应式、.num.nw 零折行、44×44 热区、分层 Esc 与 Axe 0 违规', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  const url = '/formations?civ=Turks&age=4&route=turks-hussar-handcannon&ec=Franks&ea=4&enemy=569.6&partner=known&act=330.5.36';
  for (const viewport of [DESKTOP, MOBILE, { width: 360, height: 800 }]) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash(url, { ready: '#fm-duel', viewport, theme, waitFonts: true });
      await page.getByTestId('fm-cost-notes-toggle').click();
      await applyTheme(page, theme);
      const label = `${viewport.width}px ${theme}`;
      await expectNoHorizontalOverflow(page, `${label} 无横溢`);
      await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${label} .num.nw 零折行`);
      await expectAxeClean(page, { include: '[data-testid="formations-page"]', label: `${label} Axe` });
      const tooSmall = await page.locator('[data-testid="formations-page"] :is(button, a, input)').evaluateAll((els) =>
        els
          .filter((el) => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && (r.width < 44 || r.height < 44);
          })
          .map((el) => (el.textContent ?? '').trim()),
      );
      expect(tooSmall, `${label} 控件 ≥ 44×44`).toEqual([]);
    }
  }

  // 分层 Esc：内层选择器打开时按 Esc 只关选择器不关编辑区，第二次 Esc 才关编辑区并回焦触发器
  await openHash(url, { ready: '[data-testid="fm-edit-enemy"]', viewport: DESKTOP, theme: 'light' });
  await page.getByTestId('fm-edit-enemy').click();
  await expect(page.getByTestId('fm-enemy-editor')).toBeVisible();
  await page.locator('#fm-enemy-main').click();
  await expect(page.locator('.up-panel')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.up-panel')).toHaveCount(0);
  await expect(page.getByTestId('fm-enemy-editor')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('fm-enemy-editor')).toHaveCount(0);
  await expect(page.getByTestId('fm-edit-enemy')).toBeFocused();
});

test('二跳 hold+采用+清空零误报、激活态悬停高对比、键盘焦点不落空、POP 自动收起编辑与 390px 双键横排无重叠', async ({ page, openHash }) => {
  test.setTimeout(180_000);

  // 1. 二跳 hold + adopt + clear 不触发调整条件冲突
  await openHash('/formations?civ=Britons&age=2', { ready: '#formation-britons-archer-progression', viewport: DESKTOP, theme: 'light' });
  await page.getByTestId('fm-quick-kind-rush').click();
  await page.getByTestId('fm-adopt-proposal').focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/act=4\.93/);
  // 键盘采用后焦点留在 fm-adopt-proposal，不落空到 document.body
  await expect(page.getByTestId('fm-undo-proposal')).toBeVisible();
  await expect(page.getByTestId('fm-adopted-badge')).toContainText('已选调整');

  await page.getByTestId('fm-clear-enemy').click();
  await expect(page).toHaveURL(/hold=4\.93$/);
  await expect(page.getByTestId('fm-invalid-adjustment-banner')).toHaveCount(0);

  await page.getByTestId('fm-quick-kind-skirm').click();
  await expect(page).toHaveURL(/kind=skirm.*hold=4\.93|hold=4\.93.*kind=skirm/);
  await page.getByTestId('fm-adopt-proposal').click();
  await expect(page).toHaveURL(/act=4\.93\.448/);
  await page.getByTestId('fm-clear-enemy').click();
  await expect(page).toHaveURL(/hold=4\.93\.448$/);
  await expect(page.getByTestId('fm-invalid-adjustment-banner')).toHaveCount(0);
  await expect(page.getByTestId('fm-hold-banner')).toBeVisible();
  await expect(page.getByTestId('formation-copy-link')).toBeEnabled();
  const prodHref = await readConfirmedProductionHref(page);
  expect(prodHref).toContain('448');

  // 键盘点击「还原原组合」焦点落到敌情标题而非 document.body
  await page.getByTestId('fm-restore-original').focus();
  await page.keyboard.press('Enter');
  await expect(page).not.toHaveURL(/hold=/);
  await expect(page.locator('#fm-enemy-heading')).toBeFocused();

  // 2. 打开敌情编辑器后浏览器后退（POP）自动收起编辑器，不残留草稿
  await page.goto('./#/formations?civ=Turks&age=4');
  await expect(page.getByTestId('fm-open-enemy-editor')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('fm-open-enemy-editor').click();
  await expect(page.locator('.cp-panel')).toBeVisible();
  await page.locator('.cp-panel .cp-q').fill('Franks');
  await page.locator('.cp-panel [role="option"][data-civ="Franks"]').click();
  await expect(page.locator('.cp-panel')).toHaveCount(0);
  await expect(page.getByTestId('fm-enemy-editor')).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/civ=Britons/);
  await expect(page.getByTestId('fm-enemy-editor')).toHaveCount(0);

  // 3. 暖缓存下键盘切换「另行停补手推炮」绝不卸载面板或丢焦点至 document.body
  const turksUrl = '/formations?civ=Turks&age=4&route=turks-hussar-handcannon&ec=Franks&ea=4&enemy=569.6&partner=known&act=330.5.36';
  await openHash(turksUrl, { ready: '#fm-duel', viewport: DESKTOP, theme: 'light' });
  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  await page.goBack();
  await expect(page.getByTestId('fm-toggle-field-drop')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('fm-toggle-field-drop').focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/field=1/);
  await expect(page.getByTestId('fm-toggle-field-drop')).toBeFocused();
  await expect(page.getByTestId('fm-toggle-field-drop')).toContainText('恢复手推炮');
  await page.keyboard.press('Enter');
  await expect(page).not.toHaveURL(/field=1/);
  await expect(page.getByTestId('fm-toggle-field-drop')).toBeFocused();

  // 4. 激活态按钮悬停对比度检查（深/浅双主题 >= 7:1）
  const armUrl = '/formations?civ=Armenians&age=4&route=armenians-composite-bowman-infantry&ec=Japanese&ea=4&enemy=567.492&partner=known&act=1802.567&tech=921';
  for (const theme of ['light', 'dark'] as const) {
    await openHash(armUrl, { ready: '[data-testid="fm-toggle-declared-tech"]', viewport: DESKTOP, theme });
    const techBtn = page.getByTestId('fm-toggle-declared-tech');
    await techBtn.hover();
    const ratio = await techBtn.evaluate((el) => {
      const parseRgb = (s: string) => {
        const m = s.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
        return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0];
      };
      const lum = ([r, g, b]: number[]) => {
        const c = [r, g, b].map((v) => {
          const n = v / 255;
          return n <= 0.03928 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4);
        });
        return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
      };
      const cs = getComputedStyle(el);
      const l1 = lum(parseRgb(cs.backgroundColor));
      const l2 = lum(parseRgb(cs.color));
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    });
    expect(ratio, `${theme} 激活态悬停对比度`).toBeGreaterThanOrEqual(7);
  }

  // 5. 390px 移动端双去向按钮横排且不重叠
  await openHash(turksUrl, { ready: '#fm-duel', viewport: MOBILE, theme: 'dark' });
  const duelBox = await page.locator('#fm-duel').boundingBox();
  const prodBox = await page.locator('#fm-production-confirm').boundingBox();
  expect(duelBox).toBeTruthy();
  expect(prodBox).toBeTruthy();
  expect(Math.abs(prodBox!.y - duelBox!.y)).toBeLessThan(2);
  expect(prodBox!.x).toBeGreaterThanOrEqual(duelBox!.x + duelBox!.width - 1);
  expect(duelBox!.width).toBeGreaterThanOrEqual(120);
  expect(prodBox!.width).toBeGreaterThanOrEqual(120);
  expect(duelBox!.height).toBeGreaterThanOrEqual(44);
  expect(prodBox!.height).toBeGreaterThanOrEqual(44);
});
