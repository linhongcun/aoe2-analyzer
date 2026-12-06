// 攻城页反馈链接不再在页面正文暴露内部数字编号旁注（Issue 1632 移除 SiegeFeedbackNote），
// 同时完整保留 GitHub 预填 URL 中的单位中文名与数字 ID、完整页面 URL、数据版本与构建号。
import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import units from '../../data/game/units.json' with { type: 'json' };

const ISSUES_NEW = 'https://github.com/linhongcun/aoe2-analyzer/issues/new';
const CAPPED_RAM_ID = 422;
const CONTEXT = 'siege-feedback-context';
/** 与 src/domain/siege.ts 的 SIEGE_UNIT_IDS 一致，只用来识别反馈旁伪造的单位。 */
const SIEGE_UNIT_IDS = [1258, 422, 548, 1744, 1746, 331, 1942, 280, 550, 588, 36, 1709];

const cappedRam = units.find((unit) => unit.id === CAPPED_RAM_ID);
const siegeUnits = SIEGE_UNIT_IDS.map((id) => units.find((unit) => unit.id === id));

const effects = JSON.parse(readFileSync(new URL('../../data/game/effects.json', import.meta.url), 'utf8')) as {
  meta: { sources: { id: string; commit: string; patch: string }[] };
};
const dat = effects.meta.sources.find((source) => source.id === 'DAT');
/** 与 vite.config.ts 注入的 __DATA_VERSION__ 相同，反馈正文用这一串。 */
const DATA_VERSION = dat ? `${dat.patch}；.dat auto-mods@${dat.commit}` : 'unknown';

function hashParams(url: string): URLSearchParams {
  const hash = new URL(url).hash;
  const query = hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : '';
  return new URLSearchParams(query);
}

function githubIssue(href: string | null) {
  const url = new URL(href ?? 'http://invalid.invalid/');
  const body = url.searchParams.get('body') ?? '';
  return {
    url,
    title: url.searchParams.get('title') ?? '',
    body,
    typeLine: body.split('\n').find((line) => line.includes('类型/ID')) ?? '',
  };
}

function slotHasUnit(slot: string, name: string, id: number) {
  return slot.includes(name) && new RegExp(`(?:^|[^0-9])${id}(?:[^0-9]|$)`).test(slot);
}

async function feedbackEntries(page: Page): Promise<[string, Locator][]> {
  const entries: [string, Locator][] = [
    ['页顶报错/反馈', page.locator('main .crumbs-row a[data-t="feedback"]')],
    ['页脚报错/反馈', page.locator('footer a[data-t="feedback"]')],
    ['页脚功能建议', page.locator('footer a[data-t="feature"]')],
  ];
  const gap = page.getByTestId('siege-unverified').getByRole('link', { name: '反馈数据缺口', exact: true });
  if (await gap.isVisible()) entries.push(['反馈数据缺口', gap]);
  return entries;
}

async function openSiege(page: Page, query: string) {
  await page.goto(query);
  await expect(page.getByTestId('siege-page')).toBeVisible();
  const unitSelect = page.locator('#siege-unit');
  await expect
    .poll(async () => {
      const selected = (await unitSelect.getAttribute('data-value').catch(() => '')) ?? '';
      const queryUnit = hashParams(page.url()).get('unit') ?? '';
      return selected !== '' && selected === queryUnit ? selected : '';
    })
    .not.toBe('');
  return unitSelect;
}

test.describe('攻城反馈清理内部编号并保留 URL 预填', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('#/siege?unit=422 全页不暴露内部编号旁注', async ({ page }) => {
    expect(cappedRam?.zh).toBe('中型冲车');
    expect(cappedRam?.en).toBe('Capped Ram');

    const unitSelect = await openSiege(page, `./#/siege?unit=${CAPPED_RAM_ID}`);
    await expect(unitSelect).toHaveAttribute('data-value', String(CAPPED_RAM_ID));
    await expect(unitSelect).toContainText('中型冲车');
    expect(hashParams(page.url()).get('unit')).toBe(String(CAPPED_RAM_ID));

    await expect(page.getByTestId(CONTEXT)).toHaveCount(0);
    await expect(page.locator('.fbbar')).toHaveCount(0);
    for (const [label, link] of await feedbackEntries(page)) {
      await expect(link, label).toBeVisible();
    }
    const mainText = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
    const footerText = (await page.locator('footer').innerText()).replace(/\s+/g, ' ');
    for (const surfaceText of [mainText, footerText]) {
      expect(surfaceText).not.toContain('将附带：');
      expect(surfaceText).not.toContain(`/ ${CAPPED_RAM_ID}`);
    }
    expect(page.url()).not.toContain('github.com');
  });

  test('预填标题或类型/ID 仍含「中型冲车 / 422」，且不打开 GitHub', async ({ page }) => {
    expect(cappedRam?.zh).toBe('中型冲车');
    expect(cappedRam?.en).toBe('Capped Ram');

    await openSiege(page, `./#/siege?unit=${CAPPED_RAM_ID}`);
    const topFeedback = page.locator('main .crumbs-row a[data-t="feedback"]');
    await expect.poll(async () => githubIssue(await topFeedback.getAttribute('href')).body.includes(page.url())).toBe(true);
    const footerBuild = (await page.locator('[data-t="footer-build"]').innerText()).replace(/\s+/g, ' ').trim();
    expect(footerBuild).toMatch(/^构建 [0-9a-f]{7,40}$/);
    const pageUrl = page.url();
    expect(pageUrl).toContain(`unit=${CAPPED_RAM_ID}`);

    const name = cappedRam?.zh ?? '';
    const misses: string[] = [];
    for (const [label, link] of await feedbackEntries(page)) {
      await expect(link, label).toBeVisible();
      const issue = githubIssue(await link.getAttribute('href'));
      expect(issue.url.origin + issue.url.pathname, label).toBe(ISSUES_NEW);
      expect(issue.body, `${label} 正文应有完整页面地址`).toContain(pageUrl);
      expect(issue.body, `${label} 正文应有数据版本`).toContain(`数据版本：${DATA_VERSION}`);
      expect(issue.body, `${label} 正文应有构建号`).toContain(footerBuild);
      const identified = slotHasUnit(issue.title, name, CAPPED_RAM_ID) || slotHasUnit(issue.typeLine, name, CAPPED_RAM_ID);
      if (!identified) misses.push(`${label} title=${JSON.stringify(issue.title)} 类型/ID=${JSON.stringify(issue.typeLine)}`);
    }
    expect(misses, '标题或类型/ID 应含「中型冲车」和 422').toEqual([]);
    expect(page.url()).not.toContain('github.com');
  });

  test('裸 #/siege 不在反馈旁伪造单位名与 ID', async ({ page }) => {
    const unitSelect = await openSiege(page, './#/siege');
    const selectedId = Number(await unitSelect.getAttribute('data-value'));
    const selectedName = (await unitSelect.locator('.uop-trigger-zh').innerText()).trim();
    const selected = units.find((unit) => unit.id === selectedId);
    expect(selected?.zh, '裸地址收成的默认单位必须来自单位数据').toBe(selectedName);
    expect(selectedId, '裸地址不应停留在用例里的中型冲车').not.toBe(CAPPED_RAM_ID);

    await expect(page.getByTestId(CONTEXT)).toHaveCount(0);
    for (const [label, link] of await feedbackEntries(page)) {
      await expect(link, label).toBeVisible();
      const rowText = await link.locator('xpath=..').evaluate((el) => {
        const clone = el.cloneNode(true) as HTMLElement;
        clone.querySelectorAll('[data-t="footer-meta"]').forEach((node) => node.remove());
        return (clone.textContent ?? '').replace(/\s+/g, ' ').trim();
      });
      expect(rowText, `${label} 旁不得出现中型冲车`).not.toContain('中型冲车');
      expect(rowText, `${label} 旁不得出现 / 422`).not.toContain(`/ ${CAPPED_RAM_ID}`);
      for (const unit of siegeUnits) {
        if (!unit || unit.id === selectedId) continue;
        expect(rowText, `${label} 旁不得伪造 ${unit.zh} / ${unit.id}`).not.toContain(`${unit.zh} / ${unit.id}`);
      }
      const title = (await link.getAttribute('title')) ?? '';
      expect(title, label).not.toContain('中型冲车');
      if (title.includes(' / ')) expect(title, label).toContain(`${selectedName} / ${selectedId}`);
    }
    expect(page.url()).not.toContain('github.com');
  });
});
