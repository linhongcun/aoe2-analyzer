import { readFileSync } from 'node:fs';
import { mixedDataVersion } from '../../src/domain/mixedDuelParams';
import { MIXED_RULE } from '../../src/domain/mixedFight';
import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, test } from './fixtures';

const DATA_SOURCES = JSON.parse(readFileSync(new URL('../../data/sources/data_sources.json', import.meta.url), 'utf8'));
const CURRENT_DATA = mixedDataVersion(DATA_SOURCES);

test('混编对战核心流（#1054 / #1279）：增删改行、重排、计算与失效、分享复现、互换与切回单兵种确认', async ({ page, context, openHash }) => {
  await openHash('/duel?m=n&a=359.Japanese.4..&b=567.Japanese.4..&na=20&nb=10', { ready: '#duel-res', viewport: { width: 1280, height: 900 } });
  await page.getByRole('radio', { name: '混编', exact: true }).click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible();

  await page.locator('#mix-a-add').click();
  await page.locator('#mix-a-unit-1').click();
  const picker = page.getByRole('dialog', { name: 'A 方第 2 行单位', exact: true });
  await picker.getByRole('combobox').fill('Champion');
  await picker.locator('[data-unit="567"]').click();
  await page.locator('#mix-a-qty-1').fill('15');
  await expect(page.getByTestId('mix-a-row-0')).toContainText('57.1%');
  await expect(page.getByTestId('mix-a-row-1')).toContainText('42.9%');

  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible();
  await expect(page.locator('[data-testid="mixed-result"] .mix-army-result').getByRole('table')).toHaveCount(2);

  // 改数量后结果失效，分享链接在独立标签页可完整还原并计算
  await page.locator('#mix-a-qty-1').fill('14');
  await expect(page.getByTestId('mixed-result')).toHaveCount(0);
  await expect(page.getByText('配置已变化，请重新计算。', { exact: true })).toBeVisible();
  const tab = await context.newPage();
  await tab.goto(page.url());
  await expect(tab.locator('#mix-a-qty-1')).toHaveValue('14');
  await expect(tab.getByTestId('mixed-result')).toBeVisible();
  await tab.close();

  // 第 2 行上移 + A/B 互换与二次还原
  await page.getByRole('button', { name: 'A 方第 2 行上移', exact: true }).click();
  expect(JSON.parse(hashParams(page.url()).get('ma')!).rows[0].uid).toBe('567');
  const beforeSwap = page.url();
  await page.getByRole('button', { name: '互换 A、B 双方', exact: true }).click();
  expect(JSON.parse(hashParams(page.url()).get('mb')!).rows).toHaveLength(2);
  await page.getByRole('button', { name: '互换 A、B 双方', exact: true }).click();
  expect(page.url()).toBe(beforeSwap);

  // 多行混编切回单兵种需确认：取消保持混编，确认仅留首行
  await page.getByRole('radio', { name: 'N vs M', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: '切回单兵种？' });
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: '取消，继续混编' }).click();
  await expect(confirm).toHaveCount(0);
  await page.getByRole('radio', { name: 'N vs M', exact: true }).click();
  await confirm.getByRole('button', { name: '确认，仅保留各第一行' }).click();
  await expect(page.getByTestId('mixed-duel')).toHaveCount(0);
  expect(hashParams(page.url()).get('a')?.split('.')[0]).toBe('567');
});

test('混编字段校验、3 行上限与超额坏行修正、损坏 URL 阻断（不回退默认）', async ({ page, openHash }) => {
  await openHash('/duel?m=n&a=359.Japanese.4..&b=567.Japanese.4..&na=20&nb=10', { ready: '#duel-res', viewport: { width: 1280, height: 900 } });
  await page.getByRole('radio', { name: '混编', exact: true }).click();
  for (const bad of ['', '1.5', '-2', '201']) {
    await page.locator('#mix-a-qty-0').fill(bad);
    await expect(page.getByRole('button', { name: '计算混编结果', exact: true })).toBeDisabled();
    await expect(page.locator('#mix-a-qty-0')).toHaveAttribute('aria-invalid', 'true');
  }
  await page.locator('#mix-a-qty-0').fill('20');

  // 注入 4 行（含未知单位）-> 删第 4 行恢复 3 行可算；删空全部行时禁止切回单兵种
  const q = hashParams(page.url());
  const a = JSON.parse(q.get('ma')!);
  a.rows = [
    { uid: '359', qty: '20' },
    { uid: '567', qty: '1' },
    { uid: '542', qty: '1' },
    { uid: '9999999', qty: '1' },
  ];
  q.set('ma', JSON.stringify(a));
  await openHash(`/duel?${q}`, { ready: '[data-testid="mixed-duel"]' });
  await expect(page.locator('[data-testid^="mix-a-row-"]')).toHaveCount(4);
  await expect(page.getByRole('button', { name: '计算混编结果', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: '删除A 方第 4 行', exact: true }).click();
  await expect(page.getByRole('button', { name: '计算混编结果', exact: true })).toBeEnabled();

  // 损坏模式不回退默认对决
  const badQ = new URLSearchParams(hashParams(page.url()));
  badQ.set('m', 'Mix');
  await openHash(`/duel?${badQ}`, { ready: 'h1' });
  await expect(page.getByRole('heading', { name: '混编链接失效，未回退为默认对决' })).toBeVisible();
});

test('混编进阶机制集成：无视护甲部分抵抗、前排清空换行回放与单方带入阵容费用', async ({ page, openHash }) => {
  // 1. 混编无视护甲与部分抵抗说明
  const q1 = new URLSearchParams({
    m: 'mix',
    rule: MIXED_RULE,
    data: CURRENT_DATA,
    ma: JSON.stringify({ civ: 'Lithuanians', age: '4', techs: [], rows: [{ uid: '1236', qty: '15' }] }),
    mb: JSON.stringify({
      civ: 'Teutons',
      age: '4',
      techs: [],
      rows: [
        { uid: '554', qty: '10' },
        { uid: '422', qty: '3' },
      ],
    }),
  });
  await openHash(`/duel?${q1}`, { ready: '[data-testid="mixed-duel"]', viewport: { width: 1280, height: 900 } });
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  await expect(page.locator('[data-t="mixed-ignore-armor-note"]')).toHaveText(
    '无视护甲：A1 精锐烈堤司 打 B1 精锐条顿骑士 时不扣近战护甲；B2 中型冲车 抵抗无视护甲，照常扣甲。',
  );

  // 2. 混编前排清空换行回放
  const q2 = new URLSearchParams({
    m: 'mix',
    rule: MIXED_RULE,
    data: CURRENT_DATA,
    ma: JSON.stringify({
      civ: 'Magyars',
      age: '4',
      techs: [],
      rows: [
        { uid: '871', qty: '6' },
        { uid: '474', qty: '15' },
      ],
    }),
    mb: JSON.stringify({ civ: 'Franks', age: '4', techs: [], rows: [{ uid: '359', qty: '50' }] }),
  });
  await openHash(`/duel?${q2}`, { ready: '[data-testid="mixed-duel"]' });
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  const replay = page.getByTestId('mixed-result').locator('[data-t="battle-replay"]');
  await expect(replay).toBeVisible();
  await replay.locator('[data-t="replay-marker-more"]').click();
  await replay.locator('[data-t="replay-marker-dialog-row-cleared"]').first().click();
  await expect(replay.locator('[data-t="replay-row-cleared"]').first()).toContainText('A1 前排清空');

  // 3. 混编带入生产与费用（计算 A 方训练费用）
  const transferLink = page.getByRole('link', { name: '计算 A 方训练费用', exact: true });
  await expect(transferLink).toBeVisible();
  await transferLink.click();
  await expect(page).toHaveURL(/#\/production\?.*mode=train-total/);
  await expect(page.getByTestId('production-transfer')).toContainText('已带入混编 PK 的 A 方');
  await expectNoHorizontalOverflow(page);
});

test('开阔平地共享接触面与侧翼展开（#2008）：双代旧链温和升级去重、未知规则拦截与多近战侧翼协同回放', async ({ page, openHash }) => {
  const ma = JSON.stringify({ civ: 'Franks', age: '3', techs: [], rows: [{ uid: '38', qty: '6' }, { uid: '448', qty: '4' }] });
  const mb = JSON.stringify({ civ: 'Franks', age: '3', techs: ['39', '67', '68', '81', '82'], rows: [{ uid: '38', qty: '6' }] });

  // 1. frontline-v2 + 旧数据版本：单张合并升级卡，不叠双告警；点击升级后切至 frontline-v3 并显示状态反馈
  const qV2 = new URLSearchParams({ m: 'mix', rule: 'frontline-v2', data: 'DE-OLD', ma, mb });
  await openHash(`/duel?${qV2}`, { ready: '#mix-upgrade-title', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#mix-upgrade-title')).toHaveText('旧混编链接可升级至新平地规则');
  await expect(page.locator('.mix-upgrade')).toContainText('接触面与接敌先手 v2（旧一维限宽规则）');
  await expect(page.locator('.mix-upgrade')).toContainText('同时将切换为当前站点固定数据');
  await expect(page.locator('.mix-warning')).toHaveCount(1);
  await page.getByRole('button', { name: '按新规则载入并计算', exact: true }).click();
  await expect(page.getByTestId('mixed-result')).toBeVisible();
  await expect(page.locator('.mix-info[role="status"]').first()).toContainText('已按「开阔平地 2D 逐单位仿真」重新计算。');
  expect(hashParams(page.url()).get('rule')).toBe(MIXED_RULE);

  // 2. 2D 战场 Canvas 回放验证（零 SVG 残留、非空像素、前排清空节点与 390/1280px 零溢出）
  const replay = page.getByTestId('mixed-result').locator('[data-t="battle-replay"]');
  await expect(replay.locator('[data-t="replay-stage-svg"]')).toHaveCount(0);
  const stageCanvas = replay.locator('[data-t="replay-stage-canvas"]');
  await expect(stageCanvas).toBeVisible();
  const hasPixels = await stageCanvas.evaluate((el) => {
    const c = el as HTMLCanvasElement;
    const ctx = c.getContext('2d');
    if (!ctx || c.width === 0 || c.height === 0) return false;
    const data = ctx.getImageData(0, 0, Math.min(c.width, 64), Math.min(c.height, 64)).data;
    return data.some((v, i) => i % 4 === 3 && v > 0);
  });
  expect(hasPixels).toBe(true);
  await replay.locator('[data-t="replay-marker-more"]').click();
  await replay.locator('[data-t="replay-marker-dialog-row-cleared"]').first().click();
  await expect(replay.locator('[data-t="replay-row-cleared"]').first()).toContainText('前排清空');
  await page.setViewportSize({ width: 390, height: 900 });
  await expectNoHorizontalOverflow(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectNoHorizontalOverflow(page);

  // 3. queue-v1 旧链展示名 & unknown-v9 fail-closed 报错
  const qV1 = new URLSearchParams({ m: 'mix', rule: 'queue-v1', data: CURRENT_DATA, ma, mb });
  await openHash(`/duel?${qV1}`, { ready: '#mix-upgrade-title' });
  await expect(page.locator('.mix-upgrade')).toContainText('旧队列规则 v1');

  const qBad = new URLSearchParams({ m: 'mix', rule: 'unknown-v9', data: CURRENT_DATA, ma, mb });
  await openHash(`/duel?${qBad}`, { ready: 'h1' });
  await expect(page.getByRole('heading', { name: '混编链接失效，未回退为默认对决' })).toBeVisible();
  await expect(page.locator('.mix-error')).toContainText('规则版本不受支持：unknown-v9');

  // 4. 主场景 17 法兰克游侠 vs 27 保加利亚长戟兵：2D 仿真摘要 + 默认折叠详情 + 2D Canvas 与近战接敌节点联动
  await openHash('/duel?a=569.Franks.4.c.&b=359.Bulgarians.4.c.&m=n&na=17&nb=27', { ready: '[data-t="duel-contact-boundary"]' });
  await expect(page.locator('#duel-res .duel-win')).toContainText('A · 游侠 获胜');
  await expect(page.locator('[data-t="duel-contact-boundary"]')).toContainText('2D 仿真摘要');
  const disclosure = page.locator('[data-t="contact-disclosure"]');
  expect(await disclosure.evaluate((el) => (el as HTMLDetailsElement).open)).toBe(false);
  await disclosure.locator('summary').click();
  await expect(disclosure).toContainText('查看 2D 仿真口径、数据来源与适用边界');
  const gReplay = page.locator('[data-t="battle-replay"]');
  await expect(gReplay.locator('[data-t="replay-stage-canvas"]')).toBeVisible();
  await gReplay.locator('[data-t="replay-marker-melee-contact"]').click();
  await expect(gReplay.locator('[data-t="replay-phase"]')).toContainText('近战接敌 · 包抄交锋中');
  await expectNoHorizontalOverflow(page);
});

test('issue 2044: 混编超 120 人回落全链口径自洽（眉标/徽标/规则/快照/页底）与 360/390/1280 双主题 Axe 0 违规', async ({ page, openHash }) => {
  const qOver = new URLSearchParams({
    m: 'mix',
    rule: MIXED_RULE,
    data: CURRENT_DATA,
    ma: JSON.stringify({
      civ: 'Goths',
      age: '4',
      techs: [],
      rows: [
        { uid: '359', qty: '80' },
        { uid: '5', qty: '50' },
      ],
    }),
    mb: JSON.stringify({ civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '40' }] }),
  });
  await openHash(`/duel?${qOver}`, { ready: '[data-testid="mixed-result"]', viewport: { width: 1280, height: 900 }, theme: 'light' });

  await expect(page.locator('[data-t="duel-engine-pill"]').first()).toHaveText('快速解析');
  await expect(page.locator('[data-t="mix-result-eyebrow"]')).toHaveText('混编结果 · 快速解析');
  await expect(page.locator('[data-t="mix-footer"]')).toContainText('快速解析');
  await expect(page.locator('[data-t="replay-fallback"]')).toHaveAttribute('data-fallback-kind', 'over-unit-cap');
  await expect(page.locator('[data-t="replay-fallback"]')).toContainText('超过每侧 120 个实体的上限');

  // 展开规则与本次输入快照，核实无 60 残留且规则快照诚实标明超 120 回落
  await page.locator('.mix-rules > details > summary').click();
  await expect(page.locator('.mix-rules-body')).toContainText('超 120 人回落解析不计友伤');
  await expect(page.locator('.mix-rules-body')).not.toContainText('超 60 人');
  await page.locator('details.mix-input-snapshot > summary').click();
  await expect(page.locator('[data-t="mix-snapshot-rule"]')).toContainText('单侧超 120 人自动回落');

  for (const theme of ['light', 'dark'] as const) {
    await applyTheme(page, theme);
    for (const width of [360, 390, 1280] as const) {
      await page.setViewportSize({ width, height: 900 });
      await expectNoHorizontalOverflow(page, `mix-overcap ${theme}@${width}`);
      await expectNoWrappedNums(page, '#duel', `mix-overcap ${theme}@${width}`);
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    await expectAxeClean(page, { include: '#duel', tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'], label: `mix-overcap ${theme}@1280` });
  }
});
