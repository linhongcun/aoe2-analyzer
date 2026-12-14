/**
 * issue 2046：命中状态特效、伤员/低血/阵亡、陆战充能远程爆发与葡萄牙火绳枪弹速闭环端到端测试。
 * 覆盖 AC-3～AC-5：四大类绿卡分流与未触发诚实态、风琴炮 coveredKeys 蓝卡修复、混编按行分计、瓦兰吉低噪卡保全、
 * 超限降级、全页 4 处口径文案同步、1280/390 双主题零溢出/不折行/Axe 零违规与首页冷加载零 sim2d 泄露。
 */
import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { encodeMixedDuel, mixedDataVersion, type MixedDuelInput } from '../../src/domain/mixedDuelParams';
import { MIXED_RULE } from '../../src/domain/mixedFight';
import { SIM2D_MAX_PER_SIDE } from '../../src/domain/sim2d/types';
import { applyTheme, expect, expectNoHorizontalOverflow, expectNoWrappedNums, test, type Page } from './fixtures';

const DATA_SOURCES = JSON.parse(readFileSync(new URL('../../data/sources/data_sources.json', import.meta.url), 'utf8'));
const CURRENT_DATA = mixedDataVersion(DATA_SOURCES);

function mixUrl(a: MixedDuelInput['a'], b: MixedDuelInput['b']) {
  return `/duel?${encodeMixedDuel({ rule: MIXED_RULE, data: CURRENT_DATA, a, b }).toString()}`;
}

async function expectAxeZero(page: Page, label: string) {
  const res = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(res.violations, `${label} Axe violations`).toEqual([]);
}

test('AC-3: 命中状态特效（流血/箭毒/减速/越战越快）与机械攻城免疫 0 触发诚实态', async ({ page, openHash }) => {
  // 1. 契丹精锐辽刀 vs 日本冠军：流血 + 札甲双绿卡零黄卡，动态图例显示流血/箭毒
  await openHash('/duel?a=1922.Khitans.4.f.&b=567.Japanese.4.f.&m=r&bud=3000', {
    ready: '#duel-res',
    viewport: { width: 1280, height: 900 },
  });
  const greenLiao = page.locator('[data-t="pk-modeled-card"]');
  await expect(greenLiao).toContainText('命中后持续伤害');
  await expect(greenLiao).toContainText('近战伤害反弹 · 札甲');
  await expect(greenLiao).toContainText('点持续伤害');
  await expect(page.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);
  await expect(page.locator('[data-t="replay-legend-on-hit-dot"]')).toBeVisible();

  // 2. 契丹辽刀 vs 凯尔特重型冲车（548）：机械攻城免疫流血诚实未触发态，隐藏流血图例
  await openHash('/duel?a=1922.Khitans.4.f.&b=548.Celts.4.f.&m=n&na=10&nb=4', { ready: '#duel-res' });
  const greenRam = page.locator('[data-t="pk-modeled-card"]');
  await expect(greenRam).toContainText('命中后持续伤害 · 未触发');
  await expect(greenRam).toContainText('免疫流血');
  await expect(greenRam).toContainText('触发 0 次');
  await expect(page.locator('[data-t="pk-unmodeled-item"][data-side="a"]')).toHaveCount(0);
  await expect(page.locator('[data-t="replay-legend-on-hit-dot"]')).toHaveCount(0);

  // 3. 图皮精锐黑檀木步弓手 + 箭毒 vs 日本冠军
  await openHash('/duel?a=2581.Tupi.4.f.&b=567.Japanese.4.f.&m=r&bud=2000', { ready: '#duel-res' });
  await expect(page.locator('[data-t="pk-modeled-card"]')).toContainText('命中后持续伤害 · 箭毒');
  await expect(page.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);
  await expect(page.locator('[data-t="replay-legend-on-hit-dot"]')).toBeVisible();

  // 4. 穆伊斯卡精锐神庙护卫 vs 日本冠军：越战越快 5 层 1.0 秒
  await openHash('/duel?a=2587.Muisca.4.f.&b=567.Japanese.4.f.&m=r&bud=3000', { ready: '#duel-res' });
  await expect(page.locator('[data-t="pk-modeled-card"]')).toContainText('越战越快');
  await expect(page.locator('[data-t="pk-modeled-card"]')).toContainText('最高叠至 5 层');
  await expect(page.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);
});

test('AC-3: 伤员/低血/阵亡动态状态（格查群战与 1v1 诚实态、吴剑士变身、丹麦哈马思克、科那）', async ({ page, openHash }) => {
  // 1. 穆伊斯卡精锐格查群战 vs 日本冠军：绿卡回血圈 + 图例 + 可点事件节点
  await openHash('/duel?a=2564.Muisca.4.f.&b=567.Japanese.4.f.&m=n&na=20&nb=15', {
    ready: '#duel-res',
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.locator('[data-t="pk-modeled-card"]')).toContainText('同伴阵亡回血');
  await expect(page.locator('[data-t="pk-modeled-card"]')).toContainText('次回血圈');
  await expect(page.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);
  await expect(page.locator('[data-t="replay-legend-death-heal"]')).toBeVisible();
  await page.locator('[data-t="replay-marker-more"]').click();
  const healMarker = page.getByRole('dialog', { name: '关键节点' }).locator('button', { hasText: 'A 首次阵亡回血' }).first();
  await expect(healMarker).toBeVisible();
  await healMarker.click();

  // 2. 1v1 格查战士：中性未触发诚实态 + 零黄卡 + 隐藏回血图例 + 静态表新尾注
  await openHash('/duel?a=2564.Muisca.4.f.&b=492.Britons.4.f.&m=1', { ready: '#duel-res' });
  const green1v1 = page.locator('[data-t="pk-modeled-card"]');
  await expect(green1v1).toContainText('同伴阵亡回血 · 未触发');
  await expect(green1v1).toContainText('1v1 无友方同伴，本场回复 0 点（群战/混编生效）');
  await expect(page.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);
  await expect(page.locator('[data-t="replay-legend-death-heal"]')).toHaveCount(0);
  await expect(page.locator('[data-t="duel-tab-note"]')).toContainText('理论用时与 DPS 不计接近、高地和动态机制');

  // 高地启用态保留平地基线说明
  await openHash('/duel?a=2564.Muisca.4.f.&b=492.Britons.4.f.&m=1&el=a', { ready: '#duel-res' });
  await expect(page.locator('[data-t="duel-tab-note"]')).toContainText('仍为平地基线');

  // 3. 吴国剑士 vs 日本冠军：低血变身 + 战斗生命回复双绿卡 + 事件节点 + 图例
  await openHash('/duel?a=1974.Wu.4.f.&b=567.Japanese.4.f.&m=n&na=20&nb=20', { ready: '#duel-res' });
  const greenWu = page.locator('[data-t="pk-modeled-card"]');
  await expect(greenWu).toContainText('受伤后变形态');
  await expect(greenWu).toContainText('战斗生命回复');
  await expect(page.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);
  await expect(page.locator('[data-t="replay-legend-low-hp-transform"]')).toBeVisible();
  await page.locator('[data-t="replay-marker-more"]').click();
  await expect(page.getByRole('dialog', { name: '关键节点' }).locator('button', { hasText: 'A 首次低血变身' }).first()).toBeVisible();
  await page.keyboard.press('Escape');

  // 4. 丹麦冠军 + 哈马思克 & 马普切科那
  await openHash('/duel?a=567.Danes.4.f.&b=567.Japanese.4.f.&m=n&na=20&nb=20', { ready: '#duel-res' });
  await expect(page.locator('[data-t="pk-modeled-card"]')).toContainText('失血提高攻击 · 哈马思克');
  await expect(page.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);

  await openHash('/duel?a=2568.Mapuche.4.f.&b=569.Franks.4.f.&m=n&na=20&nb=15', { ready: '#duel-res' });
  await expect(page.locator('[data-t="pk-modeled-card"]')).toContainText('对伤员递增伤害');
  await expect(page.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);
});

test('AC-3 & AC-4: 陆战充能共存、风琴炮 coveredKeys 蓝卡修复、混编分计、超限降级与 4 处口径同步', async ({ page, openHash }) => {
  // 1. 吴精锐火焰弓：绿卡「充能多箭齐射」与黄卡「固有溅射伤害」精准共存
  await openHash('/duel?a=1970.Wu.4.f.&b=567.Japanese.4.f.&m=r&bud=3000', {
    ready: '#duel-res',
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.locator('[data-t="pk-modeled-card"]')).toContainText('充能多箭齐射');
  await expect(page.locator('[data-t="pk-unmodeled"]')).toContainText('固有溅射伤害');
  await expect(page.locator('[data-t="pk-unmodeled"]')).not.toContainText('充能多箭齐射');

  // 2. 瓦兰吉精锐卫队 + 哥瑟砍：绿卡投斧 + 零黄卡告警 + 独立低噪产金专项卡完整保留
  await openHash('/duel?a=2704.Varangians.4.f.&b=569.Franks.4.f.&m=r&bud=3000', { ready: '#duel-res' });
  await expect(page.locator('[data-t="pk-modeled-card"]')).toContainText('充能远程攻击 · 哥瑟砍');
  await expect(page.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);
  await expect(page.locator('[data-t="pk-vg"]')).toBeVisible();
  await expect(page.locator('[data-t="pk-vg-gold"]')).toBeVisible();

  // 3. 马普切精锐掷石绳骑兵 + 突袭（1379）：绿卡穿透减速，禁写「马隆突袭」，同时点亮减速与充能图例
  await openHash('/duel?a=2571.Mapuche.4.f.&b=569.Franks.4.f.&m=r&bud=3000', { ready: '#duel-res' });
  const greenBolas = page.locator('[data-t="pk-modeled-card"]');
  await expect(greenBolas).toContainText('充能远程攻击');
  await expect(greenBolas).toContainText('穿透充能掷石绳');
  await expect(greenBolas).not.toContainText('马隆突袭');
  await expect(page.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);
  await expect(page.locator('[data-t="replay-legend-on-hit-slow"]')).toBeVisible();
  await expect(page.locator('[data-t="replay-legend-ranged-charge"]')).toBeVisible();

  // 4. 葡萄牙精锐风琴炮 + 火绳枪（573）：双绿卡清空黄卡，独立蓝卡 pk-assume-hit 完整保留（coveredKeys 修复验证）
  await openHash('/duel?a=1003.Portuguese.4.f.&b=567.Japanese.4.f.&m=r&bud=3000', { ready: '#duel-res' });
  const greenOrg = page.locator('[data-t="pk-modeled-card"]');
  await expect(greenOrg).toContainText('独立副弹丸');
  await expect(greenOrg).toContainText('弹丸追踪与提速 · 火绳枪');
  await expect(greenOrg).toContainText('7.5 格/秒提升至 8.0 格/秒');
  await expect(page.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);
  const blueAssume = page.locator('[data-t="pk-assume-hit"]');
  await expect(blueAssume).toBeVisible();
  await expect(blueAssume).toContainText('按每击命中估算');

  // 5. 混编葡萄牙 A1 精锐风琴炮(6) + A2 火枪手(12) + 火绳枪 vs B1 日本冠军(25)：按行分计零重复 + A1 蓝卡保全 + 混编规则口径
  const portMixUrl = mixUrl(
    {
      civ: 'Portuguese',
      age: '4',
      techs: ['573'],
      rows: [
        { uid: '1003', qty: '6' },
        { uid: '5', qty: '12' },
      ],
    },
    { civ: 'Japanese', age: '4', techs: [], rows: [{ uid: '567', qty: '25' }] },
  );
  await openHash(portMixUrl, { ready: '[data-testid="mixed-duel"]' });
  await page.locator('.mix-rules summary').click();
  await expect(page.locator('.mix-rules-body')).toContainText('已接入特色战斗机制');
  await page.getByRole('button', { name: '计算混编结果', exact: true }).click();
  const mixRes = page.getByTestId('mixed-result');
  await expect(mixRes).toBeVisible();
  await expect(mixRes.locator('[data-t="pk-modeled-card"]')).toContainText('A1');
  await expect(mixRes.locator('[data-t="pk-modeled-card"]')).toContainText('A2');
  await expect(mixRes.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);
  await expect(mixRes.locator('[data-t="pk-assume-hit"]')).toBeVisible();
  await expect(mixRes.locator('[data-t="pk-assume-hit"]')).toContainText('A1 · 精锐风琴炮 · 按每击命中估算');

  // 6. 超 SIM2D_MAX_PER_SIDE 降级回落：契丹辽刀撤绿复黄挂「2D 可实算 · 降级未计入」
  const overCap = SIM2D_MAX_PER_SIDE + 5;
  await openHash(`/duel?a=1922.Khitans.4.f.&b=567.Japanese.4.f.&m=n&na=${overCap}&nb=50`, { ready: '#duel-res' });
  await expect(page.locator('[data-t="pk-modeled-card"]')).toHaveCount(0);
  const yellowFb = page.locator('[data-t="pk-unmodeled"]');
  await expect(yellowFb).toBeVisible();
  await expect(yellowFb.locator('[data-t="pk-unmodeled-recoverable-badge"]').first()).toHaveText('2D 可实算 · 降级未计入');

  // 7. ContactSummary 折叠区与 DuelModelNote 口径同步 + UnitCharge 陆战/非目标一致性
  await openHash('/duel?a=1903.Chinese.4.f.&b=569.Franks.4.f.&m=r&bud=3000', { ready: '#duel-res' });
  await expect(page.locator('[data-t="duel-contact-boundary"]')).toContainText('不含战中上下坡移位、建筑、僧侣/建筑治疗与招降');
  const disclosure = page.locator('[data-t="contact-disclosure"]');
  await disclosure.locator('summary').click();
  await expect(disclosure).toContainText('命中流血/箭毒/减速/叠攻速');
  await expect(disclosure).toContainText('葡萄牙火绳枪追踪提速');
  await expect(page.locator('#duel-model')).toContainText('命中状态特效、伤员/低血/阵亡动态状态、陆战充能远程爆发与火绳枪追踪提速');

  await openHash('/unit/1903', { ready: '[data-t="unit-charge"]' });
  await expect(page.locator('[data-t="unit-charge"]')).toContainText('单位 PK 2D 逐单位仿真已计入该充能机制');
  await openHash('/unit/2711', { ready: '[data-t="unit-charge"]' });
  await expect(page.locator('[data-t="unit-charge"]')).toContainText('当前单位 PK 暂未计入该蓄力／充能机制');
});

test('AC-5: 1280px / 390px × 浅/深双主题零溢出、数字不折行、Axe 零违规与首页冷加载零 sim2d 泄露', async ({ page, openHash }) => {
  // 1. 首页冷加载零 sim2d / Worker 泄露
  const homeReqs: string[] = [];
  const onReq = (req: { url: () => string }) => homeReqs.push(req.url());
  page.on('request', onReq);
  await openHash('/', { ready: 'main', viewport: { width: 1280, height: 900 }, theme: 'light' });
  page.off('request', onReq);
  expect(homeReqs.filter((u) => /sim2d|sim2dWorker/i.test(u))).toEqual([]);

  // 2. 葡萄牙风琴炮 + 火绳枪（绿卡 + 独立蓝卡）与吴火焰弓（绿卡 + 黄卡）双宽双主题审计
  for (const [label, hash] of [
    ['organ-arquebus', '/duel?a=1003.Portuguese.4.f.&b=567.Japanese.4.f.&m=r&bud=3000'],
    ['fire-archer-coexist', '/duel?a=1970.Wu.4.f.&b=567.Japanese.4.f.&m=r&bud=3000'],
  ] as const) {
    await openHash(hash, { ready: '#duel-res', viewport: { width: 1280, height: 900 }, theme: 'light' });
    for (const theme of ['light', 'dark'] as const) {
      await applyTheme(page, theme);
      for (const width of [1280, 390] as const) {
        await page.setViewportSize({ width, height: 900 });
        await expectNoHorizontalOverflow(page, `${label} ${theme} ${width}px overflow`);
        await expectNoWrappedNums(page, 'main', `${label} ${theme} ${width}px wrapped nums`);
        await expectAxeZero(page, `${label} ${theme} ${width}px`);
      }
    }
  }
});
