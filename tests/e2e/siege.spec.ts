import { expect, expectNoHorizontalOverflow, hashParams, pickCiv, pickUnitOption, test } from './fixtures';

test('攻城拆建筑核心计算（#308/#1873）：冲车/城堡基线、攻守时代分离、切兵复位与科技裁空提示', async ({ page, openHash }) => {
  // 攻城锤 1258 vs 城堡 82：1 台 34 击 165s；4 台 9 击 40s
  await openHash('/siege?unit=1258&n=1&bldg=82', { ready: '[data-testid="siege-hits"]', viewport: { width: 1280, height: 900 } });
  await expect(page.getByTestId('siege-hits')).toHaveText(/^34(?:\s*下)?$/);
  await expect(page.getByTestId('siege-game-seconds')).toHaveText(/^165(?:\.0+)?(?:\s*游戏秒)?$/);
  await openHash('/siege?unit=1258&n=4&bldg=82', { ready: '[data-testid="siege-hits"]' });
  await expect(page.getByTestId('siege-hits')).toHaveText(/^9(?:\s*下)?$/);
  await expect(page.getByTestId('siege-game-seconds')).toHaveText(/^40(?:\.0+)?(?:\s*游戏秒)?$/);

  // 瞿折罗装甲象 1744 攻方切帝王：111.9 -> 117.9，43 击 -> 41 击
  await openHash('/siege?unit=1744&n=1&bldg=82&civ=Gurjaras&techs=67%2C68&bage=4', { ready: '[data-testid="siege-shot-damage"]' });
  await expect(page.getByTestId('siege-shot-damage')).toHaveText('111.9');
  const aageBox = page.getByTestId('siege-attacker-age');
  await aageBox.getByRole('radio', { name: '帝王', exact: true }).click();
  await expect(page.getByTestId('siege-shot-damage')).toHaveText('117.9');
  await expect(page.getByTestId('siege-hits')).toHaveText('41');
  expect(hashParams(page).get('aage')).toBe('4');

  // 帝王兵 36 切回城堡兵 1744 自动复位 aage
  await openHash('/siege?unit=36&n=1&bldg=82', { ready: '[data-testid="siege-attacker-age-lock"]' });
  await expect(page.getByTestId('siege-attacker-age-lock')).toHaveText('仅限帝王时代');
  await pickUnitOption(page, '#siege-unit', '1744');
  await expect(aageBox.getByRole('radio', { name: '城堡', exact: true })).toHaveAttribute('aria-checked', 'true');
  expect(hashParams(page).get('aage')).toBeNull();

  // 丹麦 1258 帝王切回城堡裁空攻方科技并展示实际计入提示
  await openHash('/siege?unit=1258&n=4&bldg=82&civ=Danes&techs=377%2C1483&aage=4', { ready: '[data-testid="siege-attacker-age"]' });
  await aageBox.getByRole('radio', { name: '城堡', exact: true }).click();
  await expect(page.getByTestId('siege-techs-trimmed')).toHaveText('已自动移出当前攻方时代或文明不适用的科技。实际计入：无。');
});

test('榴弹炮 1709、波斯堡垒守方科技、石墙防混淆与窄屏同预算前 5 折叠保显（#1873/#1916）', async ({ page, openHash }) => {
  // 波希米亚榴弹炮 3 台 vs 满防城堡 = 6 击 32.5s
  await openHash('/siege?unit=1709&n=3&bldg=82&civ=Bohemians&armor=50%2C51&techs=377', {
    ready: '[data-testid="siege-hits"]',
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.getByTestId('siege-hits')).toHaveText('6');
  await expect(page.getByTestId('siege-game-seconds')).toHaveText('32.5');

  // 1 台打波斯城堡 + 围墙 + 堡垒 = 254.5 / 28 击；切石墙 117 裁掉围墙并提示
  await page.getByLabel('数量', { exact: true }).fill('1');
  await pickCiv(page, '#siege-defender-civ', 'Persians');
  const defTechs = page.getByTestId('siege-defender-techs');
  await defTechs.getByRole('checkbox', { name: /围墙/ }).check();
  await defTechs.getByRole('checkbox', { name: /堡垒/ }).check();
  await expect(page.getByTestId('siege-shot-damage')).toHaveText('254.5');
  await expect(page.getByTestId('siege-hits')).toHaveText('28');

  await page.getByLabel('目标建筑', { exact: true }).selectOption('117');
  await expect(defTechs.getByRole('checkbox', { name: /围墙/ })).toHaveCount(0);
  await expect(defTechs).toContainText('石墙不适用石工术、建筑学');

  // 360px 窄屏孟加拉 #6 分享链接保显底部 pinned 卡，再验默认 390px 前 5 折叠并展开至 27 项
  await openHash('/siege?unit=1746&n=7&bldg=82&civ=Bengalis&techs=67%2C68%2C75%2C377%2C833&bage=3', {
    ready: '[data-testid="sbg-pinned"]',
    viewport: { width: 360, height: 800 },
  });
  await expect(page.locator('#sbg-pinned-label')).toHaveText('当前载入的方案 · 排在 #6');
  await expectNoHorizontalOverflow(page);

  await openHash('/siege', { ready: '[data-testid="sbg-cards"]', viewport: { width: 390, height: 844 } });
  const cards = page.getByTestId('sbg-cards');
  await expect(cards.locator('[data-testid="sbg-card"]')).toHaveCount(5);
  await page.getByTestId('sbg-fold-toggle').click();
  await expect(cards.locator('[data-testid="sbg-card"]')).toHaveCount(27);
  await expectNoHorizontalOverflow(page);
});
