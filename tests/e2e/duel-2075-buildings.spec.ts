import { readFileSync } from 'node:fs';
import { encodeMixedDuel, mixedDataVersion, type MixedDuelInput } from '../../src/domain/mixedDuelParams';
import { MIXED_RULE } from '../../src/domain/mixedFight';
import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, test } from './fixtures';

const DATA_SOURCES = JSON.parse(readFileSync(new URL('../../data/sources/data_sources.json', import.meta.url), 'utf8'));
const CURRENT_DATA = mixedDataVersion(DATA_SOURCES);

function mixUrl(
  a: MixedDuelInput['a'],
  b: MixedDuelInput['b'],
  extra?: { elevation?: 'a' | 'b'; terrainFormation?: 'staggered' | 'chokepoint'; friendlyFire?: false; seed?: number },
): string {
  return `/duel?${encodeMixedDuel({ rule: MIXED_RULE, data: CURRENT_DATA, a, b, ...extra }).toString()}`;
}

test('场景 1：零建筑默认折叠 + 纯建筑守波 + 科技预设 + 近射孔跳焦与死角联动', async ({ page, openHash }) => {
  await openHash('/duel?m=mix', { ready: '[data-testid="mixed-duel"]', viewport: { width: 1280, height: 900 } });

  // 默认零建筑折叠单行轻入口，且旧链接无 buildings 字段
  await expect(page.locator('[data-t="mix-a-bldg-empty"]')).toBeVisible();
  await expect(page.locator('#mix-a-bldg-add')).toContainText('+ 防御建筑（0/3）');
  expect(hashParams(page).get('ma') ?? '').not.toContain('buildings');

  // 直接打开纯建筑守波（A 方 0 野战兵 + 西西里城楼驻 10 精锐萨金特 vs B 方 20 游侠）
  const pureWaveUrl = mixUrl(
    {
      civ: 'Sicilians',
      age: '4',
      techs: [],
      rows: [],
      buildings: [{ bid: '1665', pos: 'front', garrison: [{ uid: '1659', qty: '10', entry: 'enter' }] }],
    },
    { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '20' }] },
  );
  await openHash(pureWaveUrl, { ready: '[data-testid="mixed-result"]', viewport: { width: 1280, height: 900 } });

  // 纯建筑守波中性训练提示、无阻断黄卡
  await expect(page.locator('[data-t="mix-training-pure-bldg"]')).toContainText('纯建筑守波不适用野战训练总价');
  await expect(page.locator('.mix-side.side-a .mix-training.is-blocked')).toHaveCount(0);
  await expect(page.locator('[data-t="mix-compare-a"] .duel-compare-mixcomp')).toHaveText('纯建筑 · 1 建筑 · 10 驻军');

  // 未点近射孔时折叠摘要栏显示死角短标
  await expect(page.locator('[data-t="mix-a-bldg-deadzone-0"]')).toContainText('死角 1 格');

  // 点击「满科技」预设同步勾选建筑科技（含近射孔 322）且预设按钮高亮准确，死角短标消失
  const aSide = page.locator('.mix-side.side-a');
  const fullBtn = aSide.getByRole('button', { name: '满科技' });
  await fullBtn.click();
  await expect(fullBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-t="mix-a-bldg-deadzone-0"]')).toHaveCount(0);

  // 展开建筑槽并点击「调整建筑科技」跳焦至近射孔复选框，取消勾选后死角短标恢复
  await page.locator('[data-t="mix-a-bldg-slot-0"] .mix-bldg-summary-btn').click();
  await page.locator('[data-t="mix-a-bldg-tech-jump-0"]').click();
  const mhCheckbox = page.locator('#mix-a-tech-322');
  await expect(mhCheckbox).toBeVisible();
  await expect(mhCheckbox).toBeFocused();
  await expect(mhCheckbox).toBeChecked();
  await mhCheckbox.uncheck();
  await expect(page.locator('[data-t="mix-a-bldg-deadzone-0"]')).toContainText('死角 1 格');

  // 点击「无科技」预设高亮准确
  const noneBtn = aSide.getByRole('button', { name: '无科技' });
  await noneBtn.click();
  await expect(noneBtn).toHaveAttribute('aria-pressed', 'true');
});

test('场景 2：带图建筑选择器搜索与键盘 Esc + 强化教堂圣物 + 3 档摆位 + 互换 A/B', async ({ page, openHash }) => {
  const url = mixUrl(
    {
      civ: 'Georgians',
      age: '4',
      techs: [],
      rows: [{ uid: '1805', qty: '10' }],
      buildings: [{ bid: '82', pos: 'front' }],
    },
    { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '15' }] },
  );
  await openHash(url, { ready: '[data-testid="mixed-duel"]', viewport: { width: 1280, height: 900 } });

  // 展开 A 方第 1 座建筑，打开带图建筑选择器，测试搜索、键盘与 Esc 回焦
  await page.locator('[data-t="mix-a-bldg-slot-0"] .mix-bldg-summary-btn').click();
  const bldgBtn = page.locator('#mix-a-bldg-0');
  await bldgBtn.click();
  const searchInput = page.getByPlaceholder('搜索防御建筑（中文或英文）');
  await expect(searchInput).toBeVisible();
  await searchInput.press('Escape');
  await expect(bldgBtn).toBeFocused();

  // 重新打开搜索「强化教堂」并用键盘 Enter 选中
  await bldgBtn.click();
  await page.getByPlaceholder('搜索防御建筑（中文或英文）').fill('强化教堂');
  await page.getByPlaceholder('搜索防御建筑（中文或英文）').press('Enter');
  await expect(bldgBtn).toContainText('强化教堂');

  // 添加圣物 285 并核实「存放加箭」徽标与 0+4=4 箭预览
  await page.locator('[data-t="mix-a-bldg-add-gar-0"]').click();
  const garBtn = page.locator('#mix-a-bldg-0-gar-0');
  await garBtn.click();
  await page.getByPlaceholder('搜索单位（中文、英文或拼音）').fill('圣物');
  await page.locator('[role="option"]').first().click();
  await expect(garBtn).toContainText('圣物');
  await expect(garBtn).toContainText('存放加箭');
  const qtyInput = page.locator('[data-t="mix-a-bldg-slot-0"] .mix-bldg-gar-qty input');
  await qtyInput.fill('4');
  await expect(page.locator('[data-t="mix-a-bldg-slot-0"]')).toContainText('4 箭');
  await expect(page.locator('[data-t="mix-a-bldg-slot-0"]')).toContainText('基础 0 + 驻军 4');

  // 切换 3 档摆位并校验说明同步
  const rearRadio = page.locator('#mix-a-bldg-0-pos-rear');
  await rearRadio.click();
  await expect(rearRadio).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('[data-t="mix-a-bldg-slot-0"] .mix-bldg-pos-desc')).toContainText('位于野战兵后方');

  // 互换 A / B 后建筑、圣物与摆位完整镜像对调到 B 方
  await page.getByRole('button', { name: '互换 A、B 双方' }).click();
  await expect(page.locator('[data-t="mix-a-bldg-empty"]')).toBeVisible();
  await expect(page.locator('[data-t="mix-b-bldg-slot-0"]')).toContainText('强化教堂');
  await expect(page.locator('[data-t="mix-b-bldg-slot-0"]')).toContainText('阵后火力');
  await expect(page.locator('[data-t="mix-b-bldg-slot-0"]')).toContainText('圣物 4/10');
});

test('场景 3：2D 射程圈开关 + 合并爆塔弹兵事件钮 + 单表三段零双算账本 + 10 局均值 + 分享图与 URL 复现', async ({ page, openHash }) => {
  // B 方瞭望箭塔驻 5 劲弩 vs A 方 15 游侠（必爆塔并触发满血弹兵）
  const fightUrl = mixUrl(
    { civ: 'Franks', age: '4', techs: ['67', '68', '75'], rows: [{ uid: '569', qty: '15' }] },
    {
      civ: 'Britons',
      age: '4',
      techs: ['199', '200'],
      rows: [{ uid: '359', qty: '4' }],
      buildings: [{ bid: '79', pos: 'front', garrison: [{ uid: '24', qty: '5', entry: 'enter' }] }],
    },
  );
  await openHash(fightUrl, { ready: '[data-testid="mixed-result"]', viewport: { width: 1280, height: 900 } });

  // 射程圈开关切换零重算、动态建筑图例与无障碍朗读
  const rangeToggle = page.locator('[data-t="replay-range-toggle"]');
  await expect(rangeToggle).toHaveText('隐藏射程圈');
  await expect(rangeToggle).toHaveAttribute('aria-pressed', 'true');
  await rangeToggle.click();
  await expect(rangeToggle).toHaveText('显示射程圈');
  await expect(rangeToggle).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('[data-t="replay-legend-bldg-sq"]')).toBeVisible();
  await expect(page.locator('[data-t="replay-legend-bldg-eject"]')).toBeVisible();
  await expect(page.locator('[data-t="replay-stage-canvas"]')).toHaveAttribute('aria-label', /B 方防御建筑存活/);

  // 实时读数严格纯数字，建筑/驻军作独立兄弟 dd
  const liveAliveB = await page.locator('[data-t="replay-live-alive-b"]').innerText();
  expect(/^\d+$/.test(liveAliveB.trim())).toBe(true);
  await expect(page.locator('[data-t="replay-live-bldg-b"]')).toContainText('建筑');
  await expect(page.locator('[data-t="replay-live-gar-b"]')).toBeVisible();

  // 合并后的爆塔弹兵跳转事件钮（点击跳至该帧并确认 B 建筑倒塌且倒塌态无 Axe 对比度违规）
  const collapseMarker = page.locator('.br-markers button', { hasText: '瞭望箭塔倒塌 · 驻军弹出（5 人）' });
  await expect(collapseMarker).toHaveCount(1);
  await collapseMarker.click();
  await expect(page.locator('[data-t="replay-live-bldg-b"]')).toContainText('建筑 0/1');
  await expect(page.locator('.br-bldg-row.is-collapsed')).toHaveCount(1);
  await expectAxeClean(page, '#duel');

  // 双方各自保持单表三段零双算账本（另含 #2230 终局战损汇总表）
  await expect(page.locator('[data-testid="mixed-result"] .mix-army-result').getByRole('table')).toHaveCount(2);
  await expect(page.locator('[data-t="mix-ledger-zero-double-b"]')).toContainText('建筑 + 野战 + 驻军零双算');
  await expect(page.locator('[data-t="mix-ledger-b"]')).toContainText('防御建筑（石 / 木 / 金建造成本）');
  await expect(page.locator('[data-t="mix-ledger-b"]')).toContainText('驻军部队');
  await expect(page.locator('[data-t="mix-ledger-b"]')).toContainText('爆塔弹出接战');

  // 10 局均值参照展示建筑均存与驻军均存
  await page.locator('[data-t="replay-multi-run"]').click();
  await expect(page.locator('[data-t="replay-multi-panel"]')).toBeVisible({ timeout: 25000 });
  await expect(page.locator('[data-t="replay-multi-bldg-b"]')).toContainText('建筑均存');
  await expect(page.locator('[data-t="replay-multi-gar-b"]')).toContainText('驻军均存');

  // 生成 1200x630 分享图并刷新复现一致标题
  const titleBefore = (await page.locator('#mix-result-title').textContent()) ?? '';
  await page.getByRole('button', { name: '生成分享图' }).click();
  await expect(page.locator('.share-preview')).toBeVisible();
  await page.reload();
  await expect(page.locator('[data-testid="mixed-result"]')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('#mix-result-title')).toHaveText(titleBefore);
});

test('场景 4：超 120 实体回落声明 + 双空 TC 静态不可达 + 交互切文明保留红标不可建造 + 冷开脏参静默清洗 + 空侧告警', async ({ page, openHash }) => {
  // 4.1 单侧实体超 120（105 兵 + 1 城堡 + 20 弓 = 126 > 120）
  const overCapUrl = mixUrl(
    {
      civ: 'Britons',
      age: '4',
      techs: [],
      rows: [{ uid: '492', qty: '105' }],
      buildings: [{ bid: '82', pos: 'front', garrison: [{ uid: '492', qty: '20', entry: 'enter' }] }],
    },
    { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '50' }] },
  );
  await openHash(overCapUrl, { ready: '[data-testid="mixed-result"]', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="mix-a-bldg-overcap"]')).toContainText('126');
  await expect(page.locator('[data-t="replay-fallback"]')).toContainText('A 126 vs B 50');
  await expect(page.locator('[data-t="replay-fallback-buildings"]')).toContainText('仅计算野战部队，建筑和驻军未计入');
  await expect(page.locator('[data-t="mix-ledger-excluded-a"]')).toContainText('超限回落 · 建筑与驻军未计入');
  await expect(page.locator('[data-t="mix-ledger-a"]')).toContainText('超限未计入');

  // 4.2 双空城镇中心（109 vs 109）全静态不可交火 -> MixedStaticBuildingFallback，不崩溃
  const dualEmptyTcUrl = mixUrl(
    { civ: 'Franks', age: '4', techs: [], rows: [], buildings: [{ bid: '109', pos: 'front' }] },
    { civ: 'Britons', age: '4', techs: [], rows: [], buildings: [{ bid: '109', pos: 'front' }] },
  );
  await openHash(dualEmptyTcUrl, { ready: '[data-t="mix-static-building-fallback"]', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#mix-result-title')).toContainText('当前阵地无法交火');

  // 4.3 P1-1 回归：交互切换文明（西西里 -> 法兰克）保留城楼槽位并标红「不可建造」，绝不静默删除
  const sicUrl = mixUrl(
    { civ: 'Sicilians', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }], buildings: [{ bid: '1665', pos: 'front' }] },
    { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }] },
  );
  await openHash(sicUrl, { ready: '[data-testid="mixed-duel"]', viewport: { width: 1280, height: 900 } });
  await page.locator('#mix-a-civ').click();
  await page.getByPlaceholder(/搜索文明/).fill('法兰克');
  await page.locator('.cp-panel [role="option"]').first().click();
  await expect(page.locator('[data-t="mix-a-bldg-slot-0"]')).toBeVisible();
  await expect(page.locator('[data-t="mix-a-bldg-unavail-0"]')).toHaveText('不可建造');
  await expect(page.locator('[data-t="duel-buildings-cleaned"]')).toHaveCount(0);

  // 4.4 外部冷开含非法建筑 + 超容量驻军的脏参链接 -> 自动静默清洗并弹顶部 status 提示条
  const dirtyParams = encodeMixedDuel({
    rule: MIXED_RULE,
    data: CURRENT_DATA,
    a: { civ: 'Franks', age: '2', techs: [], rows: [{ uid: '74', qty: '10' }] },
    b: { civ: 'Britons', age: '2', techs: [], rows: [{ uid: '4', qty: '10' }] },
  });
  dirtyParams.set(
    'ma',
    JSON.stringify({
      civ: 'Franks',
      age: '2',
      techs: [],
      rows: [{ uid: '74', qty: '10' }],
      buildings: [
        { bid: '1665', pos: 'front' },
        { bid: '999', pos: 'front' },
        { bid: '79', pos: 'bad', garrison: [{ uid: '4', qty: '12', entry: 'enter' }] },
      ],
    }),
  );
  await openHash(`/duel?${dirtyParams.toString()}`, { ready: '[data-t="duel-buildings-cleaned"]', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="duel-buildings-cleaned"]')).toContainText('已自动清理');
  await expect(page.locator('[data-t="mix-a-bldg-slot-0"]')).toContainText('瞭望箭塔');
  await expect(page.locator('[data-t="mix-a-bldg-slot-0"]')).toContainText('驻军 5/5');

  // 4.5 空侧（0 兵 0 建筑）触发唯一 role="alert"
  const emptySideUrl = mixUrl(
    { civ: 'Franks', age: '4', techs: [], rows: [] },
    { civ: 'Britons', age: '4', techs: [], rows: [{ uid: '492', qty: '10' }] },
  );
  await openHash(emptySideUrl, { ready: '[data-testid="mixed-duel"]', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#duel [role="alert"]')).toHaveCount(1);
  await expect(page.locator('#duel [role="alert"]')).toContainText('至少需配置 1 行野战单位或 1 座防御建筑');
});

test('场景 5：360 / 390 / 1280 px × 浅/深双主题零溢出、数字不折行、44×44 热区与 Axe WCAG AA 0 违规', async ({ page, openHash }) => {
  const url = mixUrl(
    {
      civ: 'Sicilians',
      age: '4',
      techs: ['199', '200'],
      rows: [],
      buildings: [{ bid: '1665', pos: 'front', garrison: [{ uid: '1659', qty: '10', entry: 'enter' }] }],
    },
    { civ: 'Franks', age: '4', techs: ['67'], rows: [{ uid: '569', qty: '15' }] },
  );

  for (const width of [360, 390, 1280] as const) {
    await openHash(url, { ready: '[data-testid="mixed-result"]', viewport: { width, height: 900 } });
    const sumBtn = page.locator('[data-t="mix-a-bldg-slot-0"] .mix-bldg-summary-btn');
    if ((await sumBtn.getAttribute('aria-expanded')) !== 'true') {
      await sumBtn.click();
    }
    if (width <= 720) {
      const detailsBtn = page.locator('[data-t="replay-details-toggle"]');
      if ((await detailsBtn.getAttribute('aria-expanded')) !== 'true') {
        await detailsBtn.click();
      }
    }
    for (const theme of ['light', 'dark'] as const) {
      await applyTheme(page, theme);
      await expectNoHorizontalOverflow(page);
      await expectNoWrappedNums(page, '#duel');

      // 校验核心新建交互件热区 >= 44x44 px
      for (const sel of [
        '#mix-a-bldg-add',
        '#mix-b-bldg-add',
        '[data-t="mix-a-bldg-slot-0"] .mix-bldg-del-btn',
        '#mix-a-bldg-0-pos-front',
        '[data-t="mix-a-bldg-tech-jump-0"]',
        '[data-t="replay-range-toggle"]',
      ]) {
        const box = await page.locator(sel).first().boundingBox();
        expect(box, `${width}px ${theme} ${sel}`).not.toBeNull();
        expect(box!.height, `${width}px ${theme} ${sel} height`).toBeGreaterThanOrEqual(43.5);
        expect(box!.width, `${width}px ${theme} ${sel} width`).toBeGreaterThanOrEqual(43.5);
      }

      if (width !== 360) {
        await expectAxeClean(page, '#duel');
      }
    }
  }
});
