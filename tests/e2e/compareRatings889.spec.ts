import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const civs = JSON.parse(readFileSync(new URL('../../data/game/civs.json', import.meta.url), 'utf8')) as {
  en: string;
  zh: string;
  fl: number;
  pk: number;
}[];
const evalData = JSON.parse(readFileSync(new URL('../../data/game/civ_evaluation.json', import.meta.url), 'utf8')) as {
  axes: { key: string; zh: string }[];
  civs: Record<string, { scores: number[] }>;
};
const franks = civs.find((civ) => civ.en === 'Franks')!;
const britons = civs.find((civ) => civ.en === 'Britons')!;
const franksScores = evalData.civs.Franks!.scores;
const britonsScores = evalData.civs.Britons!.scores;

const PAGE_LEDE =
  '选定两个文明，先对照文明资料与参考开局，再查看基于游戏数据派生的陆战 7 维客观能力评估与证据明细；底部另附主观团战位置参考。各项指数均不代表胜率或精确战力。';
const FACT_NOTE = '以下四项是文明机制资料，不由能力指数推导。';
const OPENINGS_NOTE = '以下开局由维护者整理，仅作可选打法示例，不是官方推荐，也不由能力指数推导。请按地图、对手和当前局势调整。';
const POS_SUB = '以下为维护者主观经验参考，独立于上方基于 DE 188329 游戏数据派生的客观能力评估；不代表胜率。';

test('#889 / Issue 1563 对比页可见陆战 7 轴雷达、客观分值、资料对照、完整口径与底部主观站位区隔', async ({ page }) => {
  await page.goto('./#/compare');
  await expect(page.getByRole('heading', { name: '文明对比', exact: true })).toBeVisible();
  await expect(page.locator('#compare .lhead')).toContainText(PAGE_LEDE);
  const basis = page.getByTestId('compare-rating-basis');
  const summary = page.getByTestId('compare-rating-summary');
  await expect(basis).toBeVisible();
  await expect(summary).toContainText('DE 188329');
  await expect(summary).toContainText('0–10 模型指数不是胜率或精确战力');
  await expect(summary).toContainText('可随时切换封建/城堡/帝王时代与后期缺金（无贸易线）对照');
  await expect(basis).not.toContainText('规则待核');
  await expect(basis).not.toContainText('赢面');
  await expect(page.getByTestId('compare-rating-full')).toHaveCount(0);
  await page.getByRole('button', { name: /查看完整计算口径/ }).click();
  const full = page.getByTestId('compare-rating-full');
  await expect(full).toContainText('完整计算口径');
  await expect(full).toContainText('1. 数据来源与非胜率声明');
  await expect(full).toContainText('2. 陆海解耦与 3 档时代门控');
  await expect(full).toContainText('3. 军事聚合与后期缺金口径');
  await expect(full).toContainText('4. 空轴标注与非贸易金流边界');
  await expect(page.locator('#crd')).toBeVisible();
  await expect(page.locator('#crd')).toHaveAttribute('aria-label', /不是胜率/);
  await expect(page.locator('#ctab')).toBeVisible();

  for (const [index, axis] of evalData.axes.entries()) {
    const row = page.locator(`#ctab tr[data-axis="${axis.key}"]`);
    await expect(row.locator('.compare-axis-name')).toHaveText(axis.zh);
    const scores = row.locator('.compare-score');
    await expect(scores.nth(0)).toHaveText(franksScores[index]!.toFixed(1));
    await expect(scores.nth(1)).toHaveText(britonsScores[index]!.toFixed(1));
    const frankHigher = Math.round(franksScores[index]! * 10) > Math.round(britonsScores[index]! * 10);
    const britonHigher = Math.round(britonsScores[index]! * 10) > Math.round(franksScores[index]! * 10);
    await expect(scores.nth(0)).toHaveClass(frankHigher ? /compare-higher-a/ : /^compare-score num nw$/);
    await expect(scores.nth(1)).toHaveClass(britonHigher ? /compare-higher-b/ : /^compare-score num nw$/);
    await expect(scores.nth(0)).not.toHaveClass(/\bwin\b/);
    await expect(scores.nth(1)).not.toHaveClass(/\bwin\b/);
  }
  await expect(page.locator('#ctab')).not.toContainText('海军');
  await expect(page.locator('#compare')).not.toContainText('赢面');

  const facts = page.locator('#compare-facts');
  await expect(facts).toContainText(FACT_NOTE);
  await expect(facts.locator('tbody tr')).toHaveCount(5);
  for (const label of ['特色兵种', '城堡科技', '帝王科技', '团队加成']) await expect(facts).toContainText(label);
  const openings = page.getByTestId('compare-openings');
  await expect(openings).toContainText('参考开局（打法示例）');
  await expect(openings).toContainText(OPENINGS_NOTE);
  await expect(page.getByTestId('compare-opening-a')).toContainText('文明 A · 法兰克');
  await expect(page.getByTestId('compare-opening-b')).toContainText('文明 B · 不列颠');

  const positions = page.locator('#cpos');
  await expect(positions).toContainText('团战位置适配（主观参考）');
  await expect(positions).toContainText('维护者主观参考');
  await expect(positions).toContainText(`${franks.fl}/10`);
  await expect(positions).toContainText(`${franks.pk}/10`);
  await expect(positions).toContainText(`${britons.fl}/10`);
  await expect(positions).toContainText(`${britons.pk}/10`);
  await expect(page.getByTestId('compare-position-basis')).toHaveText(POS_SUB);

  await page.goto('./#/matchup');
  await expect(page.locator('#mres')).toContainText('通用类型反制');
  await expect(page.locator('#mres')).not.toContainText('你的相对优势');
});

test('#889 360 宽下评估数字不折行', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('./#/compare');
  await expect(page.locator('#ctab')).toBeVisible();
  const scale = page.locator('.compare-basis .num.nw').filter({ hasText: '0–10' }).first();
  await expect(scale).toHaveText('0–10');
  expect(await scale.evaluate((el) => el.getClientRects().length)).toBe(1);
  const score = page.locator('#ctab .compare-score').first();
  expect(await score.evaluate((el) => el.getClientRects().length)).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});
