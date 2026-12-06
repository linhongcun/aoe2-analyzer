import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { encodeMixedDuel, mixedDataVersion, type MixedDuelInput } from '../../src/domain/mixedDuelParams';

const DATA_SOURCE = JSON.parse(readFileSync(new URL('../../data/sources/data_sources.json', import.meta.url), 'utf8')) as Parameters<
  typeof mixedDataVersion
>[0];

async function expectSingleLine(locator: Locator) {
  const count = await locator.count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i += 1) {
    const item = locator.nth(i);
    if (!(await item.isVisible())) continue;
    const tops = await item.evaluate((el) =>
      Array.from(el.getClientRects())
        .filter((r) => r.width > 0 && r.height > 0)
        .map((r) => Math.round(r.top)),
    );
    expect(tops.length).toBeGreaterThan(0);
    expect(Math.max(...tops) - Math.min(...tops), `wrapped: ${await item.innerText()}`).toBeLessThanOrEqual(3);
  }
}

async function expectNoOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

async function setTheme(page: Page, theme: 'light' | 'dark') {
  await page.evaluate((value) => localStorage.setItem('aoe2-theme', value), theme);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

test('#1481 单位模拟器本方常驻团队加成单层只读卡、旧链静默忽略与满科技对照（高棉射程 9 / 三国训练秒数）', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  // 1. 重型弩炮单位模拟器（罗马）：携带历史高棉第 5 段 /8，静默忽略额外盟友并单次 replace 规范为 4 段，射程保持 8
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/unit/542/Romans/4/47,377,883/8?tab=sim');
  await expect(page.locator('#sim')).toBeVisible();
  await expect.poll(() => new URL(page.url()).hash).toBe('#/unit/542/Romans/4/47,377,883?tab=sim');
  await expect(page.locator('[data-t="sim-own-team-note"]')).toContainText('已自动计入本方常驻团队加成：罗马：降低蝎式弩的最小射程');
  const teamGroup = page.locator('[data-t="sim-team-group"]');
  await expect(teamGroup.getByRole('heading', { name: '本方常驻团队加成', exact: true })).toBeVisible();
  await expect(teamGroup.locator('[data-t="sim-team-own"]')).toContainText('已自动计入');
  await expect(teamGroup.locator('[data-t="sim-team-own"]')).toContainText('罗马：降低蝎式弩的最小射程');
  await expect(teamGroup.locator('[data-t="sim-team-own"]')).toContainText('1v1 本方常驻生效，已自动计入。');
  await expect(teamGroup.locator('[data-t="sim-team-ally"]')).toHaveCount(0);
  await expect(page.locator('#sim table.simtab tr', { hasText: '射程' }).locator('b')).toHaveText('8');

  // 390 窄屏核验不折行、零溢出与 Axe
  await page.setViewportSize({ width: 390, height: 844 });
  await expectSingleLine(teamGroup.locator('.sim-team-auto-badge, .num.nw'));
  await expectNoOverflow(page);
  expect((await new AxeBuilder({ page }).include('[data-t="sim-team-group"]').withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);

  // 无本方常驻团队加成的单位（不列颠重型弩炮）隐藏整张团队加成卡
  await page.goto('./#/unit/542/Britons/4/47,377?tab=sim');
  await expect(page.locator('#sim')).toBeVisible();
  await expect(page.locator('[data-t="sim-team-group"]')).toHaveCount(0);

  // 2. 重型弩炮满科技对照：高棉射程 9 冠军徽章 + 1v1 副标题与脚注
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/unit/542');
  const rank542 = page.locator('#unit-civ-rank');
  await expect(rank542).toBeVisible();
  await expect(rank542.locator('.ucr-sub')).toContainText('自动计入本方常驻团队加成');
  await expect(rank542.locator('.ucr-notes')).toContainText('各文明数值与训练时间均已自动计入本方常驻团队加成，未计征招及建筑工作效率加成');
  const rngChamp = rank542.locator('.ucr-champ', { hasText: '射程最远' });
  await expect(rngChamp).toContainText('9');
  await expect(rngChamp).toContainText('高棉');
  await expectNoOverflow(page);

  // 3. 土耳其火枪手（5）满科技对照训练时间 27.2 秒
  await page.goto('./#/unit/5');
  await page.locator('#ucr-search').fill('土耳其');
  await expect(page.locator('#unit-civ-rank tr[data-civ="Turks"]')).toContainText('27.2');

  expect(errors).toEqual([]);
});

test('#1481 建筑模拟器 4 国 TEAM_BLD、?team= 静默清理与木栅栏满科技对照（1280 / 360 浅深）', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  // 1. 库曼木栅栏（72）：携带历史 ?team=0 仍自动计入本方常驻 +33%（333.33 HP），单次 replace 去 ?team=，360 宽零溢出不折行
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('./#/building/72?civ=Cumans&tab=sim&team=0');
  await expect(page.locator('#sim')).toBeVisible();
  await expect.poll(() => new URL(page.url()).hash).not.toContain('team=');
  await expect(page.locator('[data-t="sim-own-team-note"]')).toContainText('库曼：木栅栏生命值 +33%');
  const teamGroup = page.locator('[data-t="sim-team-group"]');
  await expect(teamGroup.getByRole('heading', { name: '本方常驻团队加成', exact: true })).toBeVisible();
  await expect(teamGroup.locator('[data-t="sim-team-own"]')).toContainText('已自动计入');
  await expect(teamGroup.locator('[data-t="sim-team-ally"]')).toHaveCount(0);
  await expect(teamGroup).not.toContainText('无适用的已编码团队加成');
  await expect(page.locator('#sim table.simtab tr', { hasText: '生命值' }).locator('b')).toHaveText('333.33');
  await expectSingleLine(teamGroup.locator('.sim-team-auto-badge, .num.nw'));
  await expectNoOverflow(page);
  expect((await new AxeBuilder({ page }).include('[data-t="sim-team-group"]').withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);

  // 2. 法兰克木栅栏深色态：历史 ?team=0 静默忽略并去 ?team=，回退 250 HP，无本方常驻则整卡隐藏
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/building/72?civ=Franks&tab=sim&team=0');
  await setTheme(page, 'dark');
  await expect.poll(() => new URL(page.url()).hash).not.toContain('team=');
  await expect(page.locator('[data-t="sim-team-group"]')).toHaveCount(0);
  await expect(page.locator('#sim table.simtab tr', { hasText: '生命值' }).locator('b')).toHaveText('250');

  // 3. 木栅栏满科技对照：库曼帝王 333.33 第 2、黑暗 200 第 1 + 1v1 副标题与脚注
  await setTheme(page, 'light');
  await page.goto('./#/building/72');
  const bcr = page.locator('#building-civ-rank');
  await bcr.scrollIntoViewIfNeeded();
  await expect(bcr.locator('.ucr-sub')).toContainText('自动计入本方常驻团队加成');
  await expect(bcr.locator('.ucr-notes')).toContainText('各文明数值已自动计入本方常驻团队加成。');
  await expect(bcr.locator('.ucr-notes')).not.toContainText('额外盟友');
  await expect(bcr.locator('tbody tr[data-civ]').nth(1)).toHaveAttribute('data-civ', 'Cumans');
  await expect(bcr.locator('tr[data-civ="Cumans"]')).toContainText('333.33');
  await bcr.getByRole('radio', { name: '黑暗时代' }).click();
  await expect(bcr.locator('tbody tr[data-civ]').first()).toHaveAttribute('data-civ', 'Cumans');
  await expect(bcr.locator('tr[data-civ="Cumans"]')).toContainText('200');

  // 4. 无本方常驻团队加成的建筑（法兰克城堡 82）与非法 ?team=%20 均回退干净 1v1 且不渲染团队加成卡
  await page.goto('./#/building/72?civ=Franks&tab=sim&team=%20');
  await expect.poll(() => new URL(page.url()).hash).not.toContain('team=');
  await expect(page.locator('#sim table.simtab tr', { hasText: '生命值' }).locator('b')).toHaveText('250');
  await page.goto('./#/building/82?civ=Franks&tab=sim');
  await expect(page.locator('[data-t="sim-team-group"]')).toHaveCount(0);

  expect(errors).toEqual([]);
});

test('#1481 单兵与混编 PK 默认本方常驻团队加成、旧链静默清理、罗马逆转战果与 360 深色无障碍', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  // 1. 单兵 PK：历史 5 段旧链（罗马带高棉第 5 段 .8）静默忽略并单次 replace 为 4 段，入模直线穿透后得 A 胜 18 存活 / 898 HP / 13.3s
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/duel?a=542.Romans.4.f.8&b=542.Khmer.4.f.&m=r&bud=3000');
  await expect(page.locator('#duel-res')).toBeVisible();
  await expect.poll(() => new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('a')).toBe('542.Romans.4.f');
  expect(new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('b')).toBe('542.Khmer.4.f');
  await expect(page.locator('[data-t="duel-own-team-a"]')).toContainText('本方常驻团队加成（已自动计入）：罗马：降低蝎式弩的最小射程');
  await expect(page.locator('[data-t="duel-own-team-b"]')).toContainText('本方常驻团队加成（已自动计入）：高棉：蝎式弩射程 +1');
  await expect(page.locator('#duel-a .duel-stats')).toContainText('8');
  await expect(page.locator('#duel-b .duel-stats')).toContainText('9');
  await expect(page.locator('#duel-res')).toContainText('18');
  await expect(page.locator('#duel-res')).toContainText('898');
  await expect(page.locator('#duel-res')).toContainText('13.3');
  await page.locator('#duel-a details.duel-tech > summary').click();
  await expect(page.locator('#duel-a [data-t="sim-team-own"]')).toContainText('已自动计入');
  await expect(page.locator('#duel-a [data-t="sim-team-ally"]')).toHaveCount(0);

  // 1b. 旧链切离罗马到不列颠后，本方常驻条与科技面板内团队加成卡均彻底隐藏
  await page.locator('#duel-a-civ').click();
  await page.getByRole('option', { name: /不列颠/ }).click();
  await expect(page.locator('#duel-a')).toContainText('不列颠');
  await expect(page.locator('[data-t="duel-own-team-a"]')).toHaveCount(0);
  await expect(page.locator('#duel-a [data-t="sim-team-group"]')).toHaveCount(0);

  // 2. 混编 PK：罗马 33 长戟 + 18 重型弩炮 vs 不列颠 33 长戟 + 28 劲弩（历史 ma.team=["8"] 自动清理并即算 A 胜 75.06s）
  const mixInput: MixedDuelInput = {
    rule: 'frontline-v2',
    data: mixedDataVersion(DATA_SOURCE),
    a: {
      civ: 'Romans',
      age: '4',
      techs: ['67', '74', '68', '76', '215', '883', '47', '75', '377'],
      rows: [
        { uid: '359', qty: '33' },
        { uid: '542', qty: '18' },
      ],
    },
    b: {
      civ: 'Britons',
      age: '4',
      techs: ['67', '74', '199', '211', '602', '3', '68', '76', '200', '212', '215', '47', '75', '77', '201', '219'],
      rows: [
        { uid: '359', qty: '33' },
        { uid: '492', qty: '28' },
      ],
    },
  };
  const legacyMixParams = encodeMixedDuel(mixInput);
  legacyMixParams.set('ma', JSON.stringify({ ...mixInput.a, team: ['8'] }));
  await page.goto('./#/duel?' + legacyMixParams.toString());
  await expect.poll(() => new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('ma') ?? '').not.toContain('"team"');
  await expect(page.locator('[data-t="mix-a-own-team"]')).toContainText('罗马：降低蝎式弩的最小射程');
  await expect(page.locator('[data-t="mix-a-own-team"]')).toContainText('第 2 行');
  await expect(page.getByRole('link', { name: '计算 A 方训练费用', exact: true })).toBeVisible();

  await expect(page.locator('.side-a details.mix-techs > summary')).toContainText('自选科技');
  await expect(page.locator('.side-a details.mix-techs > summary')).not.toContainText('团队加成');
  await page.locator('.side-a details.mix-techs > summary').click();
  await expect(page.locator('#mix-a-team [data-t="mix-a-team-own"]')).toContainText('已自动计入');
  await expect(page.locator('#mix-a-team [data-t="mix-a-team-ally"]')).toHaveCount(0);

  await page.getByTestId('mix-a-row-1').locator('details.mix-row-stats > summary').click();
  await expect(page.getByTestId('mix-a-row-1')).toContainText('罗马：降低蝎式弩的最小射程（本方常驻，已自动计入）');

  const result = page.getByTestId('mixed-result');
  await expect(result).toBeVisible();
  await expect(result).toContainText('A 方在此规则下获胜');
  await expect(result).toContainText('30 / 51');
  await expect(result).toContainText('1783.80');
  await expect(result).toContainText('15.66');
  await result.locator('details.mix-input-snapshot > summary').click();
  await expect(result.locator('details.mix-input-snapshot')).toContainText('本方常驻团队加成：罗马：降低蝎式弩的最小射程（已自动计入）');
  await expect(result.locator('details.mix-input-snapshot')).not.toContainText('额外盟友团队加成');

  // 360 深色核验：零溢出、.num.nw 单行、Axe 无障碍通过
  await page.setViewportSize({ width: 360, height: 800 });
  await setTheme(page, 'dark');
  await page.locator('.side-a details.mix-techs > summary').click();
  await expectSingleLine(page.locator('[data-t="mix-a-own-team"] .num.nw, #mix-a-team .sim-team-auto-badge, #mix-a-team .num.nw'));
  await expectNoOverflow(page);
  expect((await new AxeBuilder({ page }).include('#mix-a-team').withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);

  // 3. 混编历史重复 team=["15","15"] 同样静默忽略并单次 replace 清理，直接自动出结果；切离罗马到不列颠隐藏 #mix-a-team
  await setTheme(page, 'light');
  await page.setViewportSize({ width: 1280, height: 900 });
  const dupTeamParams = encodeMixedDuel(mixInput);
  dupTeamParams.set('ma', JSON.stringify({ ...mixInput.a, team: ['15', '15'] }));
  await page.goto('./#/duel?' + dupTeamParams.toString());
  await expect.poll(() => new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('ma') ?? '').not.toContain('"team"');
  await expect(page.getByTestId('mixed-result')).toContainText('A 方在此规则下获胜');
  await page.locator('#mix-a-civ').click();
  await page.getByRole('option', { name: /不列颠/ }).click();
  await expect(page.locator('.side-a .mix-side-civ')).toContainText('不列颠');
  await expect(page.locator('[data-t="mix-a-own-team"]')).toHaveCount(0);
  await page.locator('.side-a details.mix-techs > summary').click();
  await expect(page.locator('#mix-a-team')).toHaveCount(0);

  expect(errors).toEqual([]);
});
