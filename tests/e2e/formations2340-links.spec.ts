import { expect, test } from './fixtures';
import { selectGoldTier } from './helpers/formationUi';

const DESKTOP = { width: 1280, height: 900 };

test('解锁门控与估算态诚实报价：当前不精确则明细无金差，切档清理临时估算', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash('/formations?civ=Spanish&age=4&route=handcannon-halberdier', {
    ready: '[data-testid="fm-unlock-required-note"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expect(page.getByTestId('fm-total-prices')).toHaveCount(0);
  await expect(page.getByTestId('fm-total-gold')).toHaveCount(0);
  await page.getByTestId('fm-details-toggle').click();
  await expect(page.getByTestId('fm-gold-delta-low')).toContainText('无法精确比较');
  await expect(page.getByTestId('fm-gold-delta-high')).toContainText('无法精确比较');

  await page.getByTestId('fm-assume-unlock-47').click();
  await expect(page).toHaveURL(/unlock=47/);
  await expect(page.getByTestId('fm-total-gold')).toHaveText('750');
  await expect(page.getByTestId('fm-gold-delta-low')).toContainText('少用 750 金');

  await openHash('/formations?civ=Mapuche&age=4&route=mapuche-imperial-bolas-hold&ctech=1380', {
    ready: '[data-testid="fm-estimate-note"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expect(page.getByTestId('fm-total-prices')).toHaveCount(0);
  await page.getByTestId('fm-details-toggle').click();
  await expect(page.getByTestId('fm-gold-delta-high')).toContainText('无法精确比较');
  await selectGoldTier(page, 'high');
  await expect(page).toHaveURL(/route=mapuche-imperial-bolas-hold&pick=2568/);
  await expect(page).not.toHaveURL(/ctech=/);
  await expect(page.getByTestId('fm-estimate-note')).toHaveCount(0);
  await expect(page.getByTestId('fm-total-gold')).toHaveText('1,425');

  await openHash('/formations?civ=Persians&age=4&route=persians-savar-handcannon', {
    ready: '[data-testid="fm-gold-panel"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await page.getByTestId('fm-details-toggle').click();
  await expect(page.getByTestId('fm-gold-delta-balanced')).toContainText('无法精确比较');
  await selectGoldTier(page, 'balanced');
  await expect(page).toHaveURL(/route=persian-savar-crossbow-bombard/);
  await expect(page.getByTestId('fm-unlock-required-note')).toBeVisible();
  await expect(page.getByTestId('fm-total-prices')).toHaveCount(0);
});

test('特科免金与费用科技实时联动，主区总费与明细同源同价', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash('/formations?civ=Persians&age=4&route=persian-savar-crossbow-bombard&unlock=47', {
    ready: '[data-testid="fm-cost-tech-488"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expect(page.getByTestId('fm-total-gold')).toHaveText('2,130');
  await expect(page.getByTestId('fm-free-gold-hint-488')).toHaveText('研究波斯步弓手后，弩手训练 0 金，升级费另计。');

  await page.getByTestId('fm-cost-tech-488').click();
  await expect(page).toHaveURL(/ctech=488/);
  await expect(page.getByTestId('fm-total-gold')).toHaveText('1,500');
  await expect(page.getByTestId('fm-free-gold-hint-488')).toHaveText('已研究波斯步弓手，弩手训练 0 金，升级费另计。');
  await page.getByTestId('fm-cost-tech-488').click();
  await expect(page).not.toHaveURL(/ctech=/);
  await expect(page.getByTestId('fm-total-gold')).toHaveText('2,130');

  await openHash('/formations?civ=Malay&age=4&route=malay-two-handed-swordsman-sustain', {
    ready: '[data-testid="fm-cost-tech-625"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expect(page.getByTestId('fm-total-gold')).toHaveText('600');
  await page.getByTestId('fm-cost-tech-625').click();
  await expect(page).toHaveURL(/ctech=625/);
  await expect(page.getByTestId('fm-total-gold')).toHaveText('0');
  await expect(page.getByTestId('fm-free-gold-hint-625')).toHaveText('已研究强征兵役，双手剑士训练 0 金，升级费另计。');

  await openHash('/formations?civ=Magyars&age=4&route=magyars-huszar-hca', {
    ready: '[data-testid="fm-cost-tech-514"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expect(page.getByTestId('fm-total-gold')).toHaveText('1,870');
  await page.getByTestId('fm-cost-tech-514').click();
  await expect(page).toHaveURL(/ctech=514/);
  await expect(page.getByTestId('fm-total-gold')).toHaveText('1,240');
  await expect(page.getByTestId('fm-free-gold-hint-514')).toHaveText('已研究科维尼安军队，精锐马扎尔骠骑训练 0 金，升级费另计。');
});
