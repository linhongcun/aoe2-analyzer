import { expect, test, type Locator, type Page } from '@playwright/test';

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

async function expandTimeline(section: Locator) {
  const toggle = section.locator('.et-toggle');
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
}

async function expectEntry(section: Locator, version: string, text: string) {
  const row = section.locator('.et-entry', { hasText: text });
  await expect(row).toHaveCount(1);
  await expect(row.locator('.et-ver')).toHaveCount(1);
  await expect(row.locator('.et-ver')).toHaveText(version);
  await expect(row.locator('.et-text')).toHaveText(text);
  return row;
}

async function openThemed(page: Page, hash: string, viewport: { width: number; height: number }, theme: 'light' | 'dark') {
  await page.setViewportSize(viewport);
  await page.goto(`./#${hash}`);
  await page.evaluate((value) => {
    localStorage.setItem('aoe2-theme', value);
    document.documentElement.dataset.theme = value;
    document.documentElement.dataset.themePreference = value;
  }, theme);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

async function expectExpandedLayout(section: Locator, viewportWidth: number) {
  await expandTimeline(section);
  await expect(section.locator('.et-entry').first()).toBeVisible();
  return section.evaluate((root, width) => {
    let wrapped = 0;
    for (const el of root.querySelectorAll('.num.nw, .et-res.nw')) {
      const range = document.createRange();
      range.selectNodeContents(el);
      const rects = [...range.getClientRects()].filter((rect) => rect.width > 0 && rect.height > 0);
      if (rects.length > 1 && Math.max(...rects.map((rect) => rect.top)) >= Math.min(...rects.map((rect) => rect.bottom)) - 1) wrapped += 1;
    }
    const misaligned: string[] = [];
    for (const entry of root.querySelectorAll<HTMLElement>('.et-entry')) {
      if (entry.querySelectorAll('.et-ver').length !== 1) continue;
      const impact = entry.querySelector<HTMLElement>('.et-impact')?.getBoundingClientRect();
      const vers = entry.querySelector<HTMLElement>('.et-vers')?.getBoundingClientRect();
      const text = entry.querySelector<HTMLElement>('.et-text')?.getBoundingClientRect();
      if (!impact || !vers || !text) continue;
      const metaSameLine = vers.top < impact.bottom - 1 && vers.left >= impact.right - 1;
      const textSameLine = text.top < vers.bottom - 1 && text.left >= vers.right - 1;
      // issue 1876：>600px 徽章+版本+正文同行；<=600px 首行徽章+版本、次行全宽正文（或短条目同行）。
      const textNextFullLine = text.top >= vers.bottom - 1 && Math.abs(text.left - impact.left) <= 2;
      if (!metaSameLine || (width > 600 ? !textSameLine : !(textSameLine || textNextFullLine))) {
        misaligned.push(`${entry.textContent?.slice(0, 60) ?? 'entry'} vers=${vers.top}-${vers.bottom}/${vers.right} text=${text.top}/${text.left}`);
      }
    }
    return { overflow: document.documentElement.scrollWidth > innerWidth, wrapped, misaligned };
  }, viewportWidth);
}

test('战车核心复现页默认折叠与展开后 5 时代 7 条逐行精简且保留三条 111772 独立标签', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('./#/unit/1759');
  const section = page.locator('#unit-history');
  await expect(section.locator('.et-group')).toHaveCount(3);
  await expect(section.locator('.et-entry')).toHaveCount(3);
  const toggle = section.locator('.et-toggle');
  await expect(toggle).toContainText('2 个时代');
  await expect(toggle).toContainText('4 条');

  await expandTimeline(section);
  await expect(section.locator('.et-group')).toHaveCount(5);
  await expect(section.locator('.et-entry')).toHaveCount(7);

  const rows = [
    ['185872', '战车训练时间从20秒上调到24秒'],
    ['169123', '普通战车的远程护甲从2下调到1，战车的骑射手护甲从1下调到0'],
    ['141935', '战车生命值从105下调到100，训练时间从18秒增加到20秒(精锐无变化)'],
    ['111772', '孟加拉人失去帕提亚战术'],
    ['111772', '战车/精锐战车的近战护甲从2/2提高到3/3，远程护甲从1/1提高到2/3'],
    ['111772', '战车/精锐战车对长矛兵系部队附加伤害从0/0上调到1/2'],
    ['99311', '战车骑射手护甲+1，近战模式附带20%区域伤害'],
  ] as const;
  for (const [version, text] of rows) await expectEntry(section, version, text);

  const armorRow = section.locator('.et-entry', { hasText: '战车生命值从105下调到100' });
  await expect(armorRow).toContainText('(精锐无变化)');
  await expect(armorRow.locator('.et-old').first()).toBeVisible();
  await expect(armorRow.locator('.et-new').first()).toBeVisible();
  await expect(section.locator('.et-ver', { hasText: '111772' })).toHaveCount(3);
  const text = await section.innerText();
  for (const bad of ['版本补丁后，', '版本更新后，', '版本后，']) expect(text).not.toContain(bad);
  expect(errors).toEqual([]);
});

test('文明、建筑与单位三类入口代表项去重，句中、多版本与漏逗号反例保留原文', async ({ page }) => {
  const errors = watchErrors(page);

  await page.goto('./#/civ/Armenians');
  const armenians = page.getByTestId('civ-patches');
  await expectEntry(armenians, '185872', '强化教堂建造时间从40秒上调到50秒');
  await expandTimeline(armenians);
  await expect(armenians.locator('.et-group')).toHaveCount(5);
  await expectEntry(armenians, '99311', '“箭船发射双重箭矢”加成修改为“箭船和德罗蒙战舰发射子弹数+1”');

  await page.goto('./#/civ/Bulgarians');
  const bulgarians = page.getByTestId('civ-patches');
  await expandTimeline(bulgarians);
  await expectEntry(bulgarians, '44725', '下马龙骑兵和龙骑兵的视野一致了');

  await page.goto('./#/civ/Aztecs');
  const aztecs = page.getByTestId('civ-patches');
  await expandTimeline(aztecs);
  await expectEntry(aztecs, '4.8', '无法建造爆破筏，4.8版本后可以建造');
  await expectEntry(aztecs, '4.8', '爆破船可以建造');

  await page.goto('./#/building/12');
  const barracks = page.locator('#building-history');
  await expandTimeline(barracks);
  await expectEntry(barracks, '141935', '罗马：失去纵火');
  await expectEntry(barracks, '81058', '孟加拉：获得供给');
  await expectEntry(barracks, '37650', '中国、库曼、匈奴、高棉、立陶宛、玛雅、蒙古、鞑靼无法研发供给');
  await expectEntry(barracks, '54480', '升级到长剑士的食物消耗量从200下调为150');
  await expectEntry(barracks, '39284', '高丽：长枪兵系木材消耗-15%，39284版本后，木材消耗-20%');
  await expectEntry(barracks, '35584', '鞑靼：35584版本后可以研发长戟兵');

  await page.goto('./#/unit/125');
  const monk = page.locator('#unit-history');
  await expandTimeline(monk);
  await expectEntry(monk, '95810', '萨拉森：狂热行为科技删除，修改为健康之家科技');
  await expectEntry(monk, '81058', '孟加拉：大乘佛教可以作用于僧侣了');
  const portugal = monk.locator('.et-entry', { hasText: '葡萄牙：39284版本后' });
  await expect(portugal).toHaveCount(1);
  await expect(portugal.locator('.et-ver')).toHaveText(['39284', '42848']);
  await expect(portugal.locator('.et-text')).toHaveText('葡萄牙：39284版本后，黄金成本减少20%，42848版本后，受益的科技研究速度+30%');
  expect(errors).toEqual([]);
});

test('1280/390 双宽与浅暗双主题展开态无横向溢出、数值不折行且徽章/版本与正文按断点对齐', async ({ page }) => {
  const errors = watchErrors(page);
  for (const theme of ['light', 'dark'] as const) {
    for (const viewport of [
      { width: 1280, height: 900 },
      { width: 390, height: 844 },
    ] as const) {
      for (const [hash, selector] of [
        ['/unit/1759', '#unit-history'],
        ['/building/12', '#building-history'],
      ] as const) {
        await openThemed(page, hash, viewport, theme);
        const metrics = await expectExpandedLayout(page.locator(selector), viewport.width);
        expect(metrics, `${theme} ${viewport.width} ${hash}`).toEqual({ overflow: false, wrapped: 0, misaligned: [] });
      }
    }
  }
  expect(errors).toEqual([]);
});
