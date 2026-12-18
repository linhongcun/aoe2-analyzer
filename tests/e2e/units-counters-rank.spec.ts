import { expect, expectAgeValue, expectNoHorizontalOverflow, openCounterDetails, pickAge, pickCiv, test } from './fixtures';

test('克制双栏摘要（#1827）与反向克制筛选/PK 跳转/返回位置与焦点恢复（#1053/#1719）', async ({ page, openHash }) => {
  await page.setViewportSize({ width: 1280, height: 900 });

  // 1. 代表单位默认双栏摘要与计数
  for (const [id, positive, threat, count] of [
    [8, '长矛兵', '精锐掷矛手', '共 18 项反向贡献'],
    [38, '', '长枪兵', '共 27 项反向贡献'],
    [93, '骑兵', '火枪手', '共 58 项反向贡献'],
  ] as const) {
    await openHash(`/unit/${id}`, { ready: '[data-t="counter-positive-card"]' });
    if (positive) await expect(page.locator('[data-t="counter-positive-card"]')).toContainText(positive);
    else await expect(page.locator('[data-t="counter-positive-empty"]')).toContainText('基础目录无额外类别攻击加成');
    await expect(page.locator('[data-t="counter-threat-card"]')).toContainText(threat);
    await expect(page.locator('[data-t="counter-details-toggle"]')).toContainText(count);
  }

  // 2. 骑士（38）负修正跳转与教学案例跳转
  await openHash('/unit/38', { ready: '[data-t="counter-negative-jump"]' });
  await page.locator('[data-t="counter-negative-jump"]').click();
  await expect(page.locator('[data-t="negative-bonus-note"]')).toBeVisible();
  await page.locator('[data-t="counter-details-toggle"]').click();
  await page.locator('[data-t="counter-knight-case-jump"]').click();
  await expect(page.locator('[data-t="knight-response-case"]')).toContainText('普通骑士的两种应对');

  // 3. 长枪兵（93/Franks/3）展开反向列表，按城堡时代 + 波希米亚筛选命中火枪手，带参跳转 #/duel 后退恢复筛选与位置
  await openHash('/unit/93/Franks/3', { ready: '#unit h1' });
  await openCounterDetails(page);
  const panel = page.locator('#unit-reverse-counters');
  await expect(panel).toBeVisible();
  await pickAge(page, '#reverse-counter-age', '3');
  await pickCiv(page, '#reverse-counter-civ', 'Bohemians');
  const row = panel.locator('[data-reverse-row]').filter({ hasText: '火枪手' }).first();
  await expect(row).toBeVisible();
  await row.locator('[data-t="reverse-counter-pk"]').click();
  const duelLink = row.locator('[data-t="reverse-counter-open-duel"]');
  await expect(duelLink).toHaveAttribute('href', '#/duel?a=93.Franks.3.&b=5.Bohemians.3.&m=1');
  await duelLink.click();
  await expect(page).toHaveURL(/#\/duel\?a=93\.Franks\.3\.&b=5\.Bohemians\.3\.&m=1$/);
  await expect(page.locator('#duel-res .duel-win')).toContainText('B · 火枪手 获胜');

  await page.goBack();
  await expect(page).toHaveURL(/#\/unit\/93\/Franks\/3$/);
  await expectAgeValue(page.locator('#reverse-counter-age'), '3');
  await expect(page.locator('#reverse-counter-civ')).toContainText('Bohemians');
});

test('各文明满科技对照（#1387/#1567/#1399/#1697）：各项第一排序、PK/模拟器联动、科技反查与切时代裁剪', async ({ page, openHash }) => {
  await page.setViewportSize({ width: 1280, height: 900 });

  // 1. 重装骑马弩兵 2701：各项第一、排序、选两家进 PK、进模拟器
  await openHash('/unit/2701', { ready: '#unit-civ-rank' });
  const sec = page.locator('#unit-civ-rank');
  await expect(sec.locator('h2')).toHaveText('各文明满科技对照');
  await expect(sec).toContainText('帝王时代可训练 10 / 10 个文明');
  await sec.locator('.ucr-champ', { hasText: '总价最低' }).click();
  await expect(sec.locator('tbody tr.ucr-row').first()).toHaveAttribute('data-civ', 'Franks');

  await sec.locator('tr[data-civ="Saxons"] .ucr-sel-btn').click();
  await sec.locator('tr[data-civ="Franks"] .ucr-sel-btn').click();
  const pkGo = sec.locator('[data-t="ucr-pk-go"]');
  await expect(pkGo).toHaveAttribute('href', /a=2701\.Saxons\.4\.f.*b=2701\.Franks\.4\.f/);
  await pkGo.click();
  await expect(page.locator('#duel')).toBeVisible();

  await openHash('/unit/2701', { ready: '#unit-civ-rank' });
  await page.locator('#unit-civ-rank tr[data-civ="Danes"] .ucr-sim-btn').click();
  await expect(page).toHaveURL(/\/unit\/2701\/Danes\/4\/.*\?tab=sim$/);

  // 2. 骑马弩兵 2700 科技反查：勾扳指/血统/护腕 -> URL 升序 rankTech、自动移出法兰克 PK 槽、切城堡移出护腕
  await openHash('/unit/2700', { ready: '#unit-civ-rank [data-t="ucr-tech-filter"]' });
  const tf = sec.locator('[data-t="ucr-tech-filter"]');
  await expect(tf.locator('.ucr-tf-chip')).toHaveCount(6);
  await sec.locator('tr[data-civ="Danes"] .ucr-sel-btn').click();
  await sec.locator('.ucr-more-btn').click();
  await sec.locator('tr[data-civ="Franks"] .ucr-sel-btn').click();
  await tf.locator('[data-tech-id="437"]').click();
  await expect(sec.locator('[data-t="ucr-pk-notice"]')).toContainText('法兰克不满足所选科技筛选，已从单位 PK 移出。');
  await tf.locator('[data-tech-id="435"]').click();
  await tf.locator('[data-tech-id="201"]').click();
  await expect.poll(() => new URL(page.url()).hash).toBe('#/unit/2700?rankTech=201,435,437');
  await expect(sec.locator('tbody tr.ucr-row')).toHaveCount(6);

  await sec.getByRole('radio', { name: '城堡时代' }).click();
  await expect(sec.locator('[data-t="ucr-tech-age-notice"]')).toContainText('护腕');
  await expect.poll(() => new URL(page.url()).hash).toBe('#/unit/2700?rankTech=435,437&rankAge=3');

  // 3. 游侠 569：立陶宛 0 圣物基线（攻击 16、行内标签、表底注脚）；691 土耳其小数生命 187.50
  await openHash('/unit/691', { ready: '#unit-civ-rank' });
  await expect(page.locator('#unit-civ-rank tr[data-civ="Turks"] .ucr-best').first()).toHaveText('187.50');
  await openHash('/unit/569', { ready: '#unit-civ-rank' });
  const lithRow = page.locator('#unit-civ-rank tr[data-civ="Lithuanians"]');
  await expect(lithRow.locator('td.ucr-num-cell').nth(1)).toHaveText('16');
  await expect(lithRow.locator('[data-t="ucr-relic-tag"]')).toHaveText('圣物加攻：按 0 件；每件 +1，最多 +4');
  await expect(page.locator('#unit-civ-rank tr[data-civ="Franks"] [data-t="ucr-relic-tag"]')).toHaveCount(0);
  await expect(page.locator('#unit-civ-rank [data-t="ucr-relic-note"]')).toContainText('排行按驻守 0 件圣物计算');
  await expectNoHorizontalOverflow(page);
});

test('单位模拟器研究费用、科技折后价与本方常驻团队加成（#1297/#1481/#1496）', async ({ page, openHash }) => {
  // 高棉重型弩炮 542 本方常驻团队加成射程行精准为 9，罗马对比为 8
  await openHash('/unit/542/Khmer/4?tab=sim', { ready: '#sim .simtab', viewport: { width: 1280, height: 900 } });
  const khmerTeam = page.locator('[data-t="sim-team-own"]');
  await expect(khmerTeam).toContainText('已自动计入');
  await expect(khmerTeam).toContainText('高棉');
  await page.locator('#sim .bar').getByRole('group', { name: '一键预设' }).getByRole('button', { name: '帝王满科技', exact: true }).click();
  await expect(page.locator('#sim table.simtab tr', { hasText: '射程' }).locator('b')).toHaveText('9');

  await openHash('/unit/542/Romans/4/47,377,883?tab=sim', { ready: '#sim .simtab' });
  await expect(page.locator('[data-t="sim-team-own"]')).toContainText('罗马：降低蝎式弩的最小射程');
  await expect(page.locator('#sim table.simtab tr', { hasText: '射程' }).locator('b')).toHaveText('8');

  // 意大利精锐热那亚弩手（868）8 项科技累计研究费用汇总卡与文明折后价标记
  await openHash('/unit/868/Italians/4/437,199,211,200,212,201,219,47/?tab=sim', { ready: '#sim .sim-summary' });
  const summary = page.locator('#sim .sim-summary');
  await expect(summary.locator('.sim-summary-head')).toContainText('8 项');
  await expect(summary.locator('[data-t="sim-summary-discount-badge"]')).toHaveText('已计入文明研究折扣');
  await expect(summary.locator('[data-t="sim-summary-note"]')).toHaveText('一次性研究投入，不计入单兵训练价');
  await expect(summary.locator('.sim-summary-cost .res:has(img[alt="食物"])')).toContainText(/1,?625/);
  await expect(summary.locator('.sim-summary-cost .res:has(img[alt="木材"])')).toContainText('250');
  await expect(summary.locator('.sim-summary-cost .res:has(img[alt="黄金"])')).toContainText('900');
  const chemRow = page.locator('#sim label.simt').filter({ has: page.getByRole('link', { name: '化学', exact: true }) });
  await expect(chemRow.locator('[data-t="sim-row-discounted"]')).toHaveText('折后');
});
