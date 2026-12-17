import { readFileSync } from 'node:fs';
import { decodeMixedDuel } from '../../../src/domain/mixedDuelParams';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, test, type Page } from '../fixtures';
import { ensureBatchUnlocked, expectCandidateSwitchState, openProductionViaConfirm, readConfirmedProductionHref } from './formationActions';
import { expectGoldSliderState, expectSingleSideMixDuelHref, openLineupModalAndSelect, selectGoldTier, type ImperialGoldTierId } from './formationUi';

interface CivFormationRouteData {
  readonly id: string;
  readonly title: string;
  readonly age: 2 | 3 | 4;
  readonly candidate?: true;
  readonly goldTier?: ImperialGoldTierId;
  readonly choiceGoldTiers?: readonly ImperialGoldTierId[];
  readonly techs?: readonly number[];
  readonly units: {
    readonly core: readonly number[];
    readonly choices?: readonly (readonly number[])[];
  };
  readonly weakness: string;
}

interface CivFormationEntryData {
  readonly civ: string;
  readonly goldTierGaps?: Partial<Record<ImperialGoldTierId, { readonly kind: string; readonly reason: string }>>;
  readonly routes: readonly CivFormationRouteData[];
}

const ALL_FORMATIONS = JSON.parse(
  readFileSync(new URL('../../../data/content/civ-formations.json', import.meta.url), 'utf8'),
) as CivFormationEntryData[];

const ALL_UNITS = JSON.parse(
  readFileSync(new URL('../../../data/game/units.json', import.meta.url), 'utf8'),
) as { id: number; zh: string }[];
const UNIT_ZH = new Map(ALL_UNITS.map((u) => [u.id, u.zh] as const));

const TIER_ORDER: readonly ImperialGoldTierId[] = ['low', 'balanced', 'high'];
const TREBUCHET_ID = 331;
const DESKTOP = { width: 1280, height: 900 };
const MOBILE = { width: 390, height: 844 };

function routeDefaultUnits(route: CivFormationRouteData): number[] {
  return [...new Set([...route.units.core, ...(route.units.choices?.[0] ?? [])])];
}

function queryFromHref(href: string): URLSearchParams {
  const hashIdx = href.indexOf('#/');
  const route = hashIdx >= 0 ? href.slice(hashIdx + 1) : href;
  const qIdx = route.indexOf('?');
  return new URLSearchParams(qIdx >= 0 ? route.slice(qIdx + 1) : '');
}

export interface CivFormationContractOptions {
  readonly civ: string;
  readonly label: string;
  readonly forbiddenUnits?: readonly number[];
  readonly extraDesktopCheck?: (page: Page) => Promise<void>;
}

/** 统一运行单文明全路线、黄金滑杆/换搭配、单侧 PK、持续生产、单位回焦与双宽双主题契约验证。 */
export function registerCivFormationContract(options: CivFormationContractOptions): void {
  const entry = ALL_FORMATIONS.find((item) => item.civ === options.civ);
  if (!entry) throw new Error(`civ-formations.json missing civ: ${options.civ}`);

  const formalImperial = entry.routes.filter((r) => r.age === 4 && r.candidate !== true);
  const firstImperial = formalImperial[0]!;
  const mappedTiers = new Set<ImperialGoldTierId>();
  for (const r of formalImperial) {
    const count = Math.max(1, r.units.choices?.length ?? 0);
    for (let i = 0; i < count; i += 1) {
      const tier = r.choiceGoldTiers?.[i] ?? r.goldTier;
      if (tier) mappedTiers.add(tier);
    }
  }
  const availableTiers = TIER_ORDER.filter((t) => mappedTiers.has(t));

  test(`${options.label}（${options.civ}）全路线、黄金滑杆、换搭配、单侧 PK 与持续生产契约`, async ({ page, openHash }) => {
    test.setTimeout(240_000);

    // 1. 文明详情页末入口直达默认帝王首路，且后退精准回焦 civ-tool-formations
    await openHash(`/civ/${options.civ}#more`, { ready: '[data-testid="civ-tool-formations"]', viewport: DESKTOP, theme: 'light' });
    const entryBtn = page.getByTestId('civ-tool-formations');
    await entryBtn.scrollIntoViewIfNeeded();
    await entryBtn.click();
    await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=${options.civ}$`));
    await expect(page.locator(`#formation-${firstImperial.id}`)).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('[role="tab"]')).toHaveCount(0);
    await expect(page.getByTestId('fm-back-civ-detail')).toBeVisible();
    await expectGoldSliderState(page, { activeTier: firstImperial.choiceGoldTiers?.[0] ?? firstImperial.goldTier!, availableTiers });
    if (entry.goldTierGaps) {
      await expect(page.getByTestId('fm-gold-gap-note')).toBeVisible();
      for (const gap of Object.values(entry.goldTierGaps)) {
        if (gap) await expect(page.getByTestId('fm-gold-gap-note')).toContainText(gap.reason);
      }
    }
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`#\\/civ\\/${options.civ}#more$`));
    await expect(entryBtn).toBeFocused({ timeout: 10_000 });

    // 2. 逐条核验该文明全部正式与候选路线：旧锚点直达、短板、单位行序、禁用单位、独科、单侧 PK 与持续生产
    for (const route of entry.routes) {
      await openHash(`/civ/${options.civ}#formation-${route.id}`, { ready: `#formation-${route.id}`, viewport: DESKTOP, theme: 'light' });
      await expect(page).toHaveURL(new RegExp(`#\\/formations\\?civ=${options.civ}&route=${route.id}$`));
      await expect(page.locator(`#formation-${route.id}`)).toBeFocused({ timeout: 10_000 });
      await expect(page.getByTestId('fm-weakness-bar')).toContainText(route.weakness);

      if (route.candidate === true) {
        await expectCandidateSwitchState(page, route.id, true);
      }

      const defaultUnits = routeDefaultUnits(route);
      const rosterLinks = page.getByTestId('formation-route-panel').locator('.fm-roster-unit-link');
      const actualIds = await rosterLinks.evaluateAll((els) => els.map((el) => el.id));
      expect(actualIds, `${options.civ}/${route.id} 兵种行序`).toEqual(defaultUnits.map((uid) => `formation-${route.id}-unit-${uid}`));
      for (const uid of defaultUnits) {
        const link = page.locator(`#formation-${route.id}-unit-${uid}`);
        await expect(link).toHaveAttribute('href', `#/unit/${uid}?civ=${options.civ}`);
        const zh = UNIT_ZH.get(uid);
        if (zh) await expect(link).toContainText(zh);
      }
      for (const banned of options.forbiddenUnits ?? []) {
        await expect(page.getByTestId(`fm-roster-row-${banned}`)).toHaveCount(0);
      }

      // 若有付费解锁门控，先校验阻断并自动解锁
      await ensureBatchUnlocked(page);

      // 无敌情直接产出单侧混编 PK 链接（省略 mb，排除巨投 331）
      const { params: duelParams } = await expectSingleSideMixDuelHref(page);
      const decodedDuel = decodeMixedDuel(duelParams);
      expect(decodedDuel.errors, `${route.id} 单侧 PK 解码`).toEqual([]);
      expect(decodedDuel.bPending, `${route.id} bPending`).toBe(true);
      expect(decodedDuel.input.a.civ).toBe(options.civ);
      expect(decodedDuel.input.a.age).toBe(String(route.age));
      const fieldUnits = defaultUnits.filter((uid) => uid !== TREBUCHET_ID);
      expect(decodedDuel.input.a.rows.map((r) => Number(r.uid))).toEqual(fieldUnits);
      if (defaultUnits.includes(TREBUCHET_ID)) {
        await expect(page.getByTestId('fm-trebuchet-note')).toContainText('巨型投石机');
      }

      // 持续生产链接保留全部单位（含巨投 331）
      const prodHref = await readConfirmedProductionHref(page);
      const prodParams = queryFromHref(prodHref);
      expect(prodParams.get('civ')).toBe(options.civ);
      expect(prodParams.get('age')).toBe(String(route.age));
      const prodUnitIds = (prodParams.get('rows') ?? '').split(',').map((item) => Number(item.split(':')[0]));
      expect(prodUnitIds, `${route.id} 持续生产行序`).toEqual(defaultUnits);

      // 独科链接在唯一明细抽屉中完整可见
      if (route.techs?.length) {
        const toggle = page.getByTestId('fm-details-toggle');
        if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
        for (const techId of route.techs) {
          await expect(page.locator(`#fm-unique-tech-${techId}`)).toHaveAttribute('href', `#/tech/${techId}?civ=${options.civ}`);
        }
      }
    }

    // 3. 帝王首路：单位详情回焦、滑杆遍历全部可用档位、换搭配（若多搭配）、单侧 PK 实点跳转与持续生产实点跳转
    await openHash(`/formations?civ=${options.civ}&age=4`, { ready: `#formation-${firstImperial.id}`, viewport: DESKTOP, theme: 'light' });
    const firstUnitId = routeDefaultUnits(firstImperial)[0]!;
    const unitLink = page.locator(`#formation-${firstImperial.id}-unit-${firstUnitId}`);
    await unitLink.click();
    await expect(page).toHaveURL(new RegExp(`#\\/unit\\/${firstUnitId}\\?civ=${options.civ}$`));
    await page.goBack();
    await expect(unitLink).toBeFocused({ timeout: 10_000 });

    // 滑杆遍历可用档位
    for (const tier of availableTiers) {
      await selectGoldTier(page, tier);
      await expectGoldSliderState(page, { activeTier: tier, availableTiers });
      // 若当前档有「换搭配」，验证打开并切到第二项
      const altTrigger = page.getByTestId('fm-alt-trigger');
      if ((await altTrigger.count()) > 0 && (await altTrigger.isEnabled())) {
        await altTrigger.click();
        const modal = page.getByTestId('fm-alt-modal');
        await expect(modal).toBeVisible();
        const secondOpt = modal.locator('.fm-alt-option').nth(1);
        const targetRouteId = await secondOpt.getAttribute('data-route-id');
        const targetPick = (await secondOpt.getAttribute('data-pick')) ?? '';
        await page.keyboard.press('Escape');
        if (targetRouteId) {
          await openLineupModalAndSelect(page, { routeId: targetRouteId, ...(targetPick ? { pick: targetPick } : {}) });
          await expect(page.locator(`#formation-${targetRouteId}`)).toBeVisible();
        }
      }
    }

    // 切回首路实点单侧 PK 与持续生产
    await openHash(`/formations?civ=${options.civ}&route=${firstImperial.id}`, {
      ready: `#formation-${firstImperial.id}`,
      viewport: DESKTOP,
      theme: 'light',
    });
    await ensureBatchUnlocked(page);
    await page.locator('#fm-duel').click();
    await expect(page.getByTestId('mixed-duel')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('mix-b-pending-banner')).toBeVisible();
    expect(decodeMixedDuel(hashParams(page)).bPending).toBe(true);
    await page.goBack();
    await expect(page.locator('#fm-duel')).toBeFocused({ timeout: 10_000 });

    await openProductionViaConfirm(page);
    await expect(page.getByTestId('production-total')).toBeVisible({ timeout: 15_000 });

    if (options.extraDesktopCheck) {
      await options.extraDesktopCheck(page);
    }
  });

  test(`${options.label}（${options.civ}）移动端暗色排版零溢出与数字不折行`, async ({ page, openHash }) => {
    test.setTimeout(90_000);
    await openHash(`/formations?civ=${options.civ}`, {
      ready: `#formation-${firstImperial.id}`,
      viewport: MOBILE,
      theme: 'dark',
      waitFonts: true,
    });
    await expectNoHorizontalOverflow(page, `${options.civ} 390px dark 无横溢`);
    await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${options.civ} 390px dark 数字不折行`);
    await expect(page.getByTestId('fm-weakness-bar')).toContainText(firstImperial.weakness);
  });
}
