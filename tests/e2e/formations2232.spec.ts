import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import {
  applyTheme,
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectNoWrappedNums,
  hashParams,
  test,
} from './fixtures';

const DESKTOP = { width: 1280, height: 900 };
const MOBILE = { width: 390, height: 844 };

test('法兰克 30 名主流程：试换 1/5、省金 10+20、核费与 PK 落点及返回保态', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  const url = '/formations?civ=Franks&age=4&route=franks-throwing-axeman-light-cav&ec=Japanese&ea=4&enemy=283.359&partner=known';
  await openHash(url, { ready: '[data-testid="fm-gold-tiers-panel"]', viewport: DESKTOP, theme: 'light' });

  await expect(page.getByTestId('fm-tier-gold-high')).toContainText('400 金');
  await expect(page.getByTestId('fm-tier-gold-base')).toContainText('375 金');
  await expect(page.getByTestId('fm-tier-gold-low')).toContainText('350 金');
  await expect(page.getByTestId('fm-tier-share-base')).toHaveText('用金占比 15.625%');

  await page.getByTestId('fm-shift-input').fill('5');
  await expect(page).toHaveURL(/k=5/);
  await expect(page.getByTestId('fm-tier-gold-high')).toContainText('500 金');
  await expect(page.getByTestId('fm-tier-gold-base')).toContainText('375 金');
  await expect(page.getByTestId('fm-tier-gold-low')).toContainText('250 金');

  await page.getByTestId('fm-tier-card-low').click();
  await expect(page).toHaveURL(/tier=low/);
  await expect(page.getByTestId('fm-roster-qty-531')).toContainText('10 名');
  await expect(page.getByTestId('fm-roster-qty-546')).toContainText('20 名');
  await expect(page.getByTestId('fm-tier-card-low')).toContainText('较均衡 −125 金');
  await expect(page.getByTestId('fm-tier-card-low')).toHaveAttribute('aria-pressed', 'true');

  await page.getByTestId('fm-batch-cost-toggle').click();
  await expect(page.getByTestId('fm-batch-cost-details')).toBeVisible();

  await page.locator('#fm-train-total').click();
  await expect(page).toHaveURL(/#\/production\?.*mode=train-total/);
  expect(hashParams(page).get('units')).toBe('531:10,546:20');
  await page.goBack();
  await expect(page).toHaveURL(/tier=low/);
  await expect(page.locator('#fm-train-total')).toBeFocused({ timeout: 10_000 });
  await expect(page.getByTestId('fm-batch-cost-details')).toBeVisible();

  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  const landed = decodeMixedDuel(hashParams(page));
  expect(landed.errors).toEqual([]);
  expect(landed.input.a.rows).toEqual([
    { uid: '531', qty: '10' },
    { uid: '546', qty: '20' },
  ]);
  expect(landed.input.b.rows).toEqual([
    { uid: '283', qty: '10' },
    { uid: '359', qty: '10' },
  ]);
  await page.locator('#mix-a-qty-0').fill('18');
  await page.locator('#mix-a-qty-0').press('Enter');
  await page.goBack();
  await expect(page.getByTestId('fm-roster-qty-531')).toContainText('10 名');
  await expect(page.locator('#fm-duel')).toBeFocused({ timeout: 10_000 });
});

test('图皮整批余出流程：k=1 仅两档与建议步长 2、k=4 省金 11+19 核费留余与 PK 派 30', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  const url = '/formations?civ=Tupi&age=4&route=tupi-blackwood-halberdier&ec=Franks&ea=4&enemy=569&partner=none';
  await openHash(url, { ready: '[data-testid="fm-gold-tiers-panel"]', viewport: DESKTOP, theme: 'light' });

  await expect(page.getByTestId('fm-tier-card-high')).toHaveCount(0);
  await expect(page.getByTestId('fm-tier-card-base')).toHaveCount(1);
  await expect(page.getByTestId('fm-tier-card-low')).toHaveCount(1);
  await expect(page.getByTestId('fm-tiers-suggest-k')).toContainText('试换 2 名可比较更多档位');

  await page.getByTestId('fm-shift-input').fill('4');
  await expect(page.getByTestId('fm-tier-card-high')).toHaveCount(1);
  await page.getByTestId('fm-tier-card-low').click();
  await expect(page.getByTestId('fm-roster-qty-2581')).toContainText('11 名');
  await expect(page.getByTestId('fm-roster-qty-359')).toContainText('19 名');
  await expect(page.getByTestId('fm-batch-total-food')).toContainText('665 食');
  await expect(page.getByTestId('fm-batch-total-wood')).toContainText('715 木');
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('270 金');
  await expect(page.getByTestId('fm-cost-surplus-note')).toContainText('实际训练 31 名');
  await expect(page.getByTestId('fm-cost-surplus-note')).toContainText('多出的 1 名留队，不进 PK');

  await page.locator('#fm-train-total').click();
  await expect(page).toHaveURL(/#\/production\?.*mode=train-total/);
  expect(hashParams(page).get('units')).toBe('2581:11,359:19');
  await page.goBack();

  await page.locator('#fm-duel').click();
  await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
  const duel = decodeMixedDuel(hashParams(page));
  expect(duel.input.a.rows).toEqual([
    { uid: '2581', qty: '11' },
    { uid: '359', qty: '19' },
  ]);
});

test('小队锁定、撤销快照、清空敌情保留与失锁清理零误报坏链', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  // 土耳其 330+5+36 -> 停炮 15+15 -> 恢复并锁 9 -> 11+10+9 -> 改 31 -> 11+11+9 -> 改 10 报错 -> 改为 11 名 -> 清空敌情自动清锁零坏链
  const turksUrl = '/formations?civ=Turks&age=4&route=turks-hussar-handcannon&ec=Franks&ea=4&enemy=569.6&partner=known&act=330.5.36';
  await openHash(turksUrl, { ready: '[data-testid="fm-roster-card"]', viewport: DESKTOP, theme: 'light' });
  await expect(page.getByTestId('fm-free-unlock-47')).toContainText('免费：化学');

  await page.getByTestId('fm-toggle-field-drop').click();
  await expect(page.getByTestId('fm-roster-qty-330')).toContainText('15 名');
  await expect(page.getByTestId('fm-roster-qty-5')).toContainText('15 名');

  await page.getByTestId('fm-open-squad-lock').click();
  await page.getByTestId('fm-squad-lock-input').fill('9');
  await expect(page.getByTestId('fm-squad-preview-list')).toContainText('−4');
  await expect(page.getByTestId('fm-squad-preview-list')).toContainText('−5');
  await page.getByTestId('fm-confirm-squad-lock').click();
  await expect(page).toHaveURL(/lock=36(?:%3A|:)9/);
  await expect(page.getByTestId('fm-roster-qty-330')).toContainText('11 名');
  await expect(page.getByTestId('fm-roster-qty-5')).toContainText('10 名');
  await expect(page.getByTestId('fm-roster-qty-36')).toContainText('9 名');
  await expect(page.getByTestId('fm-locked-badge-36')).toHaveText('已锁定');

  await page.getByTestId('fm-total-input').fill('31');
  await expect(page.getByTestId('fm-roster-qty-330')).toContainText('11 名');
  await expect(page.getByTestId('fm-roster-qty-5')).toContainText('11 名');
  await expect(page.getByTestId('fm-roster-qty-36')).toContainText('9 名');

  await page.getByTestId('fm-total-input').fill('10');
  await expect(page.getByTestId('fm-total-error')).toContainText('11–200');
  await expect(page.getByTestId('formation-copy-link')).toBeDisabled();
  await page.getByTestId('fm-fix-total').click();
  await expect(page.getByTestId('fm-total-error')).toHaveCount(0);
  await expect(page.getByTestId('fm-roster-qty-330')).toContainText('1 名');
  await expect(page.getByTestId('fm-roster-qty-5')).toContainText('1 名');
  await expect(page.getByTestId('fm-roster-qty-36')).toContainText('9 名');

  // 清空敌情时，预剥失效 lock/roster/tier，绝不触发坏链横幅
  await page.getByTestId('fm-clear-enemy').click();
  await expect(page).not.toHaveURL(/lock=/);
  await expect(page.getByTestId('fm-invalid-batch-banner')).toHaveCount(0);

  // 无锁状态下（30 名 k=5 省金 10+15+5），清空敌情完整保留配比
  await openHash(`${turksUrl}&k=5&tier=low`, { ready: '[data-testid="fm-roster-card"]' });
  await page.getByTestId('fm-clear-enemy').click();
  await expect(page).toHaveURL(/hold=330\.5\.36/);
  await expect(page).toHaveURL(/tier=low/);
  await expect(page.getByTestId('fm-invalid-batch-banner')).toHaveCount(0);

  // 亚美尼亚采用 1802+567 + 921 -> 撤销恢复采用前配比且无 567/921 残留
  const armUrl = '/formations?civ=Armenians&age=4&route=armenians-composite-bowman-infantry&ec=Japanese&ea=4&enemy=567.492&partner=known';
  await openHash(armUrl, { ready: '[data-testid="fm-roster-card"]' });
  await page.getByTestId('fm-total-input').fill('36');
  await page.getByTestId('fm-adopt-proposal').click();
  await expect(page).toHaveURL(/act=1802\.567/);
  await page.getByTestId('fm-toggle-declared-tech').click();
  await expect(page).toHaveURL(/tech=921/);
  await page.getByTestId('fm-undo-proposal').click();
  await expect(page).not.toHaveURL(/act=|tech=/);
  await expect(page.getByTestId('fm-roster-qty-1802')).toContainText('18 名');
  await expect(page.getByTestId('fm-roster-qty-359')).toContainText('18 名');
});

test('撒克逊人巨投例外与生产弹层 replace+push 返回聚焦闭环、穆伊斯卡切训练点与 121 实体提示', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  const saxonUrl = '/formations?civ=Saxons&age=4&route=saxons-retainer-tower&ec=Franks&ea=4&enemy=569&partner=none';
  await openHash(saxonUrl, { ready: '#fm-duel', viewport: DESKTOP, theme: 'light' });
  await expect(page.locator('#fm-duel')).toContainText('仅测野战单位');
  await expect(page.getByTestId('fm-trebuchet-note')).toContainText('巨型投石机 15 名不支持 PK');
  await expect(page.getByTestId('fm-trebuchet-note')).toContainText('只送 15 名野战单位');

  await page.getByTestId('fm-batch-cost-toggle').click();
  await expect(page.getByTestId('fm-batch-cost-details')).toBeVisible();

  await page.locator('#fm-production-confirm').click();
  const modal = page.getByTestId('fm-production-modal');
  await expect(modal).toBeVisible();
  await expect(modal.getByTestId('fm-prod-repeat-warn')).toContainText('同一座建筑不能同时生产两行');

  // 全零与 101 越界校验
  await modal.getByTestId('fm-prod-count-2706').fill('0');
  await modal.getByTestId('fm-prod-count-331').fill('0');
  await expect(modal.getByTestId('fm-prod-global-error')).toContainText('全部暂停');
  await expect(modal.getByTestId('fm-prod-modal-submit')).toBeDisabled();

  await modal.getByTestId('fm-prod-count-2706').fill('101');
  await expect(modal.getByTestId('fm-prod-err-2706')).toContainText('0–100');
  await expect(modal.getByTestId('fm-prod-modal-submit')).toBeDisabled();

  // 改为 1/0 暂停巨投并提交 -> 落地 /production -> goBack() 严格验 queue + 回焦 #fm-production-confirm + batchCostOpen
  await modal.getByTestId('fm-prod-count-2706').fill('1');
  await modal.getByTestId('fm-prod-count-331').fill('0');
  await expect(modal.getByTestId('fm-prod-paused-331')).toHaveText('暂停');
  await expect(modal.getByTestId('fm-prod-modal-submit')).toBeEnabled();
  await modal.getByTestId('fm-prod-modal-submit').click();

  await expect(page).toHaveURL(/#\/production\?/, { timeout: 15_000 });
  expect(hashParams(page).get('rows')).toBe('2706:82:1,331:82:0');
  await expect(page.getByTestId('production-page')).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(/queue=2706(?:%3A|:)82(?:%3A|:)1(?:%2C|,)331(?:%3A|:)82(?:%3A|:)0/, { timeout: 10_000 });
  await expect(page.locator('#fm-production-confirm')).toBeFocused({ timeout: 10_000 });
  await expect(page.locator('#fm-production-confirm')).toHaveAttribute('data-return-focus', '1');
  await expect(page.getByTestId('fm-batch-cost-details')).toBeVisible();

  // 再开弹层仍保留 1/0
  await page.locator('#fm-production-confirm').click();
  await expect(page.getByTestId('fm-prod-count-2706')).toHaveValue('1');
  await expect(page.getByTestId('fm-prod-count-331')).toHaveValue('0');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('fm-production-modal')).toHaveCount(0);
  await expect(page.locator('#fm-production-confirm')).toBeFocused();

  // 穆伊斯卡切训练点 12 -> 104
  await openHash('/formations?civ=Muisca&age=4&route=muisca-arbalester-temple-champi', { ready: '#fm-production-confirm' });
  await page.locator('#fm-production-confirm').click();
  const siteSelect = page.getByTestId('fm-prod-site-2587');
  await expect(siteSelect).toBeVisible();
  await siteSelect.selectOption('104');
  await page.getByTestId('fm-prod-modal-submit').click();
  await expect(page).toHaveURL(/#\/production\?/);
  expect(hashParams(page).get('rows')).toContain('2587:104:1');

  // 121 名实体快速解析提示（不改人数）
  await openHash('/formations?civ=Franks&age=4&route=franks-throwing-axeman-light-cav&ec=Japanese&ea=4&enemy=283&partner=none&n=121', {
    ready: '#fm-duel',
  });
  await expect(page.getByTestId('fm-fast-fallback-note')).toContainText('我方 121 名，超过 120 个实体，改用快速解析。人数不变。');
});

test('付费解锁门控、马普切 1380 估算降级、二类越界与三类坏链恢复、队列错误隔离', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  // 西班牙火枪手需化学 47：未确认时阻断三去向；点「假设已研究化学」解锁，且 PK ma.techs 不含 47
  await openHash('/formations?civ=Spanish&age=4&route=handcannon-halberdier&ec=Franks&ea=4&enemy=569&partner=none', {
    ready: '[data-testid="fm-unlock-gate-card"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expect(page.locator('#fm-train-total')).toHaveCount(0);
  await expect(page.locator('#fm-duel')).toBeDisabled();
  await expect(page.locator('#fm-production-confirm')).toBeDisabled();
  await expect(page.getByTestId('fm-queue-unlock-5')).toContainText('需先研究化学');

  await page.getByTestId('fm-assume-unlock-47').click();
  await expect(page).toHaveURL(/unlock=47/);
  await expect(page.locator('#fm-train-total')).toBeVisible();
  await expect(page.locator('#fm-duel')).toBeVisible();
  await expect(page.locator('#fm-production-confirm')).toBeVisible();
  const duelHref = (await page.locator('#fm-duel').getAttribute('href'))!;
  const decoded = decodeMixedDuel(new URLSearchParams(duelHref.split('?')[1]!));
  expect(decoded.input.a.techs).not.toContain('47');

  // 马普切勾选 1380 布图马普触发估算态
  await openHash('/formations?civ=Mapuche&age=4&route=mapuche-imperial-bolas-hold&ec=Franks&ea=4&enemy=569&partner=none', {
    ready: '[data-testid="fm-cost-tech-1380"]',
  });
  await page.getByTestId('fm-cost-tech-1380').click();
  await expect(page.getByTestId('fm-batch-estimate')).toBeVisible();
  await expect(page.locator('#fm-train-total')).toHaveCount(0);
  await expect(page.locator('#fm-duel')).toBeEnabled();
  await expect(page.locator('#fm-production-confirm')).toBeEnabled();

  // 二类原位越界：n=30, k=5 改 n=8 触发原位报错（不弹坏链横幅）
  await openHash('/formations?civ=Franks&age=4&route=franks-throwing-axeman-light-cav&n=8&k=5', {
    ready: '[data-testid="fm-shift-error"]',
  });
  await expect(page.getByTestId('fm-invalid-batch-banner')).toHaveCount(0);
  await expect(page.getByTestId('fm-shift-error')).toContainText('可试换 1–3 名');
  await page.getByTestId('fm-reset-shift').click();
  await expect(page.getByTestId('fm-shift-error')).toHaveCount(0);

  // 三类坏链恢复与损坏 queue 独立隔离
  await openHash('/formations?civ=Franks&age=4&route=franks-throwing-axeman-light-cav&n=30&roster=546:15,531:15', {
    ready: '[data-testid="fm-invalid-batch-banner"]',
  });
  await expect(page.getByTestId('formation-copy-link')).toBeDisabled();
  await page.getByTestId('fm-reset-batch-link').click();
  await expect(page.getByTestId('fm-invalid-batch-banner')).toHaveCount(0);
  await expect(page.getByTestId('formation-copy-link')).toBeEnabled();

  await openHash('/formations?civ=Franks&age=4&route=franks-throwing-axeman-light-cav&queue=531:82:0,546:101:0', {
    ready: '[data-testid="fm-queue-error"]',
  });
  await expect(page.locator('#fm-train-total')).toBeVisible();
  await expect(page.locator('#fm-production-confirm')).toContainText('重新确认生产建筑');
});

test('1280/390/360 浅深双主题核心态、展开核费与弹层态 Axe WCAG 2A/2AA/2.1A/2.1AA 0 违规', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  const url = '/formations?civ=Franks&age=4&route=franks-throwing-axeman-light-cav&ec=Japanese&ea=4&enemy=283.359&partner=known&k=5&tier=low&roster=531:10,546:20';
  for (const viewport of [DESKTOP, MOBILE, { width: 360, height: 844 }]) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash(url, { ready: '[data-testid="fm-gold-tiers-panel"]', viewport, theme, waitFonts: true });
      const batchToggle = page.getByTestId('fm-batch-cost-toggle');
      if ((await batchToggle.getAttribute('aria-expanded')) !== 'true') await batchToggle.click();
      await expect(page.getByTestId('fm-batch-cost-details')).toBeVisible();
      await applyTheme(page, theme);
      const label = `${viewport.width}px ${theme}`;
      await expectNoHorizontalOverflow(page, `${label} 无横溢`);
      await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${label} .num.nw 零折行`);
      await expect(page.locator('ul[role="status"], ol[role="status"]')).toHaveCount(0);
      await expectAxeClean(page, {
        include: '[data-testid="formations-page"]',
        tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
        label: `${label} 主态+核费展开 Axe`,
      });

      await batchToggle.click();
      await expect(page.getByTestId('fm-batch-cost-details')).toBeHidden();
      await expect(page.getByTestId('fm-batch-cost-details')).toHaveJSProperty('offsetHeight', 0);
      await batchToggle.click();
      await expect(page.getByTestId('fm-batch-cost-details')).toBeVisible();

      if (viewport.width !== 360) {
        await page.locator('#fm-production-confirm').click();
        await expect(page.getByTestId('fm-production-modal')).toBeVisible();
        await expect(page.locator('ul[role="status"], ol[role="status"]')).toHaveCount(0);
        await expectAxeClean(page, {
          include: '[data-testid="formations-page"]',
          tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
          label: `${label} 生产弹层 Axe`,
        });
        await page.keyboard.press('Escape');
      }
    }
  }
});
