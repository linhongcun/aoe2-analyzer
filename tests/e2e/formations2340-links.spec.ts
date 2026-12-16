import { expect, expectAxeClean, test } from './fixtures';

const DESKTOP = { width: 1280, height: 900 };

test('解锁门控与估算态诚实报价：当前不精确则无金差，切档清理临时估算', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash('/formations?civ=Spanish&age=4&route=handcannon-halberdier', {
    ready: '[data-testid="fm-unlock-gate-card"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expect(page.getByTestId('fm-gold-tiers-panel')).toContainText('当前方案暂不能精确核费，不显示金差。');
  await expect(page.getByTestId('fm-tier-card-balanced')).toContainText('需确认解锁');
  await expect(page.getByTestId('fm-tier-card-balanced')).not.toContainText('较当前');
  await expect(page.getByTestId('fm-tier-gold-state-balanced')).toContainText('需确认解锁');
  await expect(page.getByTestId('fm-tier-gold-balanced')).toHaveCount(0);
  await page.getByTestId('fm-assume-unlock-47').click();
  await expect(page).toHaveURL(/unlock=47/);
  await expect(page.getByTestId('fm-tier-card-balanced')).toContainText('750 金');
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('750 金');

  await openHash('/formations?civ=Mapuche&age=4&route=mapuche-imperial-bolas-hold&ctech=1380', {
    ready: '[data-testid="fm-batch-estimate"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expect(page.getByTestId('fm-tier-card-balanced')).toContainText('估算');
  await expect(page.getByTestId('fm-tier-card-balanced')).not.toContainText('较当前');
  await expect(page.getByTestId('fm-tier-card-high')).not.toContainText('较当前');
  await page.getByTestId('fm-tier-card-high').click();
  await expect(page).toHaveURL(/route=mapuche-imperial-bolas-hold&pick=2568/);
  await expect(page).not.toHaveURL(/ctech=/);
  await expect(page.getByTestId('fm-tier-card-high')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('fm-batch-estimate')).toHaveCount(0);
  await expect(page.getByTestId('fm-tier-gold-high')).toContainText('1,425 金');

  await openHash('/formations?civ=Persians&age=4&route=persians-halberdier-crossbow-savar-hand-cannon', {
    ready: '[data-testid="fm-gold-tiers-panel"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expect(page.getByTestId('fm-tier-card-balanced')).toContainText('需确认解锁');
  await expect(page.getByTestId('fm-tier-card-balanced')).not.toContainText('较当前');
  await page.getByTestId('fm-tier-card-balanced').click();
  await expect(page).toHaveURL(/route=persian-savar-crossbow-bombard/);
  await expect(page.getByTestId('fm-unlock-gate-card')).toBeVisible();
  await expect(page.getByTestId('fm-tier-card-balanced')).toContainText('需确认解锁');
  await expect(page.getByTestId('fm-tier-gold-state-balanced')).toContainText('需确认解锁');
  await expect(page.getByTestId('fm-tier-gold-balanced')).toHaveCount(0);
});

test('特科免金与费用科技实时联动，报价面板与成型费用同源同价', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash('/formations?civ=Persians&age=4&route=persian-savar-crossbow-bombard&unlock=47', {
    ready: '[data-testid="fm-cost-tech-488"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('2,130 金');
  await expect(page.getByTestId('fm-tier-gold-balanced')).toContainText('2,130 金');
  await expect(page.getByTestId('fm-tier-free-gold-balanced')).toContainText('研究波斯步弓手后，弩手训练 0 金，升级费另计。');

  await page.getByTestId('fm-cost-tech-488').click();
  await expect(page).toHaveURL(/ctech=488/);
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('1,500 金');
  await expect(page.getByTestId('fm-tier-gold-balanced')).toContainText('1,500 金');
  await expect(page.getByTestId('fm-tier-free-gold-balanced')).toContainText('已研究波斯步弓手，弩手训练 0 金，升级费另计。');
  await expect(page.getByTestId('fm-cost-free-gold-notes')).toContainText('已研究波斯步弓手，弩手训练 0 金，升级费另计。');
  await page.getByTestId('fm-cost-tech-488').click();
  await expect(page).not.toHaveURL(/ctech=/);
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('2,130 金');

  await openHash('/formations?civ=Malay&age=4&route=malay-two-handed-swordsman-sustain', {
    ready: '[data-testid="fm-cost-tech-625"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('600 金');
  await page.getByTestId('fm-cost-tech-625').click();
  await expect(page).toHaveURL(/ctech=625/);
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('0 金');
  await expect(page.getByTestId('fm-tier-gold-low')).toContainText('0 金');
  await expect(page.getByTestId('fm-tier-free-gold-low')).toContainText('已研究强征兵役，双手剑士训练 0 金，升级费另计。');

  await openHash('/formations?civ=Magyars&age=4&route=magyars-huszar-hca', {
    ready: '[data-testid="fm-cost-tech-514"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('1,870 金');
  await expect(page.getByTestId('fm-tier-gold-balanced')).toContainText('1,870 金');
  await page.getByTestId('fm-cost-tech-514').click();
  await expect(page).toHaveURL(/ctech=514/);
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('1,240 金');
  await expect(page.getByTestId('fm-tier-gold-balanced')).toContainText('1,240 金');
  await expect(page.getByTestId('fm-tier-free-gold-balanced')).toContainText('已研究科维尼安军队，精锐马扎尔骠骑训练 0 金，升级费另计。');
});

test('马来省金档对攻城器预警在特科前后、选用后与撤销后状态准确', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash('/formations?civ=Malay&age=4&route=malay-two-handed-swordsman-sustain&kind=siege', {
    ready: '[data-testid="fm-low-tier-gold-warn"]',
    viewport: DESKTOP,
    theme: 'dark',
  });
  const warning = page.getByTestId('fm-low-tier-gold-warn');
  await expect(warning).toHaveAttribute('role', 'status');
  await expect(warning).toContainText('当前为缺金 / 断金档。采纳此调整需额外耗金。');
  await expect(warning).not.toContainText('金紧或来不及');
  await expect(page.getByTestId('fm-adopt-proposal')).toHaveAttribute('aria-describedby', 'fm-low-tier-gold-warn');
  await expect(page.getByTestId('fm-advice-diff')).toContainText('补入手推炮');

  await page.getByTestId('fm-cost-tech-625').click();
  await expect(page).toHaveURL(/ctech=625/);
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('0 金');
  await expect(warning).toBeVisible();
  await expect(warning).toContainText('采纳此调整需额外耗金。');

  await page.getByTestId('fm-adopt-proposal').click();
  await expect(page).toHaveURL(/act=473\.36/);
  await expect(warning).toContainText('已选调整需要额外耗金。');
  await expect(page.getByTestId('fm-assume-unlock-47')).toBeVisible();
  await page.getByTestId('fm-undo-proposal').click();
  await expect(page).not.toHaveURL(/act=/);
  await expect(warning).toContainText('采纳此调整需额外耗金。');
  await expectAxeClean(page, {
    include: '[data-testid="fm-low-tier-gold-warn"]',
    tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
    label: '马来省金预警 Axe',
  });
});

test('魏省金正反例与金紧退路边界：耗金新增才预警，非省金或退路态不误报', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash('/formations?civ=Wei&age=4&route=wei-hussar-elite-skirmisher&kind=infantry', {
    ready: '[data-testid="fm-low-tier-gold-warn"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expect(page.getByTestId('fm-advice-diff')).toContainText('补入弩手');
  await expect(page.getByTestId('fm-low-tier-gold-warn')).toContainText('采纳此调整需额外耗金。');
  await expect(page.getByTestId('fm-low-tier-gold-warn')).not.toContainText('金紧或来不及');
  await expect(page.getByTestId('fm-adopt-proposal')).toHaveAttribute('aria-describedby', 'fm-low-tier-gold-warn');

  await openHash('/formations?civ=Wei&age=4&route=wei-hussar-elite-skirmisher&kind=rush', {
    ready: '[data-testid="fm-adopt-proposal"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expect(page.getByTestId('fm-advice-diff')).toContainText('补入长戟兵');
  await expect(page.getByTestId('fm-low-tier-gold-warn')).toHaveCount(0);
  await expect(page.getByTestId('fm-adopt-proposal')).not.toHaveAttribute('aria-describedby', /fm-low-tier-gold-warn/);

  await openHash('/formations?civ=Turks&age=4&route=turks-hussar-handcannon&ec=Franks&ea=4&enemy=569&partner=none', {
    ready: '[data-testid="fm-toggle-tight"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expect(page.getByTestId('fm-low-tier-gold-warn')).toHaveCount(0);
  await page.getByTestId('fm-toggle-tight').click();
  await expect(page).toHaveURL(/tight=1/);
  await expect(page.getByTestId('fm-advice-headline')).toContainText('金紧先守现有阵型');
  await expect(page.getByTestId('fm-low-tier-gold-warn')).toHaveCount(0);
});
