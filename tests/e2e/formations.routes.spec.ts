import { readFileSync } from 'node:fs';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { expect, test } from './fixtures';
import { ensureBatchUnlocked, expectSingleSideMixDuelHref, queryFromHref, readConfirmedProductionHref } from './helpers/formationUi';

interface CivFormationRouteData {
  readonly id: string;
  readonly age: 2 | 3 | 4;
  readonly candidate?: true;
  readonly techs?: readonly number[];
  readonly units: {
    readonly core: readonly number[];
    readonly choices?: readonly (readonly number[])[];
  };
  readonly weakness: string;
}

interface CivFormationEntryData {
  readonly civ: string;
  readonly routes: readonly CivFormationRouteData[];
}

const CIVS = JSON.parse(readFileSync(new URL('../../data/game/civs.json', import.meta.url), 'utf8')) as { en: string; zh: string }[];
const FORMATIONS = JSON.parse(readFileSync(new URL('../../data/content/civ-formations.json', import.meta.url), 'utf8')) as CivFormationEntryData[];
const UNITS = JSON.parse(readFileSync(new URL('../../data/game/units.json', import.meta.url), 'utf8')) as { id: number; zh: string }[];

const ROUTE_MAP = new Map(FORMATIONS.map((entry) => [entry.civ, entry.routes] as const));
const UNIT_ZH = new Map(UNITS.map((unit) => [unit.id, unit.zh] as const));
const DESKTOP = { width: 1280, height: 900 };
const TREBUCHET_ID = 331;
const SHARD_SIZE = 14;

function defaultRouteUnits(route: CivFormationRouteData): number[] {
  return [...new Set([...route.units.core, ...(route.units.choices?.[0] ?? [])])];
}

const SHARDS = Array.from({ length: Math.ceil(CIVS.length / SHARD_SIZE) }, (_, idx) => ({
  index: idx + 1,
  civs: CIVS.slice(idx * SHARD_SIZE, (idx + 1) * SHARD_SIZE),
}));

for (const shard of SHARDS) {
  test(`全量文明逐路线落地与页面绑定对账（分片 ${shard.index}/${SHARDS.length}，${shard.civs.length} 国）`, async ({ page, openHash }) => {
    test.setTimeout(240_000);
    await openHash('/formations', { ready: '[data-testid="formations-page"]', viewport: DESKTOP, theme: 'light' });

    for (const civ of shard.civs) {
      const routes = ROUTE_MAP.get(civ.en) ?? [];
      expect(routes.length, `${civ.en} routes`).toBeGreaterThan(0);
      const firstImperial = routes.find((r) => r.age === 4 && r.candidate !== true)!;

      // 1. 两条旧文明入口均归一到 #/formations?civ=<civ> 并落至帝王首路
      for (const legacy of [`./#/civ/${civ.en}#formations`, `./#/civ/${civ.en}?tab=formations`]) {
        await page.goto(legacy);
        await expect.poll(() => new URL(page.url()).hash).toBe(`#/formations?civ=${civ.en}`);
        await expect(page.locator(`#formation-${firstImperial.id}`)).toBeVisible({ timeout: 10_000 });
        await expect(page.locator('[role="tab"]')).toHaveCount(0);
      }

      // 2. 逐路线核验旧锚点落地、短板、候选标识、单位行序与链接、独科链接、单侧 PK 与持续生产绑定
      for (const route of routes) {
        await page.goto(`./#/civ/${civ.en}#formation-${route.id}`);
        await expect.poll(() => new URL(page.url()).hash).toBe(`#/formations?civ=${civ.en}&route=${route.id}`);
        await expect(page.locator(`#formation-${route.id}`)).toBeVisible({ timeout: 10_000 });
        await expect(page.locator('[role="tab"]')).toHaveCount(0);
        await expect(page.getByTestId('fm-weakness-bar')).toContainText(route.weakness);
        await expect(page.getByTestId('formation-route-panel').locator('.fm-pill-candidate')).toHaveCount(route.candidate === true ? 1 : 0);

        const defaultUnits = defaultRouteUnits(route);
        const actualLinks = await page
          .getByTestId('formation-route-panel')
          .locator('.fm-roster-unit-link')
          .evaluateAll((els) => els.map((el) => ({ id: el.id, href: el.getAttribute('href'), text: el.textContent ?? '' })));
        expect(actualLinks.map((item) => item.id), `${civ.en}/${route.id} 兵种行序`).toEqual(
          defaultUnits.map((uid) => `formation-${route.id}-unit-${uid}`),
        );
        for (let i = 0; i < defaultUnits.length; i++) {
          const uid = defaultUnits[i]!;
          const item = actualLinks[i]!;
          expect(item.href, `${civ.en}/${route.id} unit ${uid} href`).toBe(`#/unit/${uid}?civ=${civ.en}`);
          const zh = UNIT_ZH.get(uid);
          if (zh) expect(item.text, `${civ.en}/${route.id} unit ${uid} zh`).toContain(zh);
        }

        if (route.techs?.length) {
          const toggle = page.getByTestId('fm-details-toggle');
          if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
          for (const techId of route.techs) {
            await expect(page.locator(`#fm-unique-tech-${techId}`)).toHaveAttribute('href', `#/tech/${techId}?civ=${civ.en}`);
          }
        }

        await ensureBatchUnlocked(page);

        const { params: duelParams } = await expectSingleSideMixDuelHref(page);
        const decodedDuel = decodeMixedDuel(duelParams);
        expect(decodedDuel.errors, `${civ.en}/${route.id} 单侧 PK 解码`).toEqual([]);
        expect(decodedDuel.bPending, `${civ.en}/${route.id} bPending`).toBe(true);
        expect(decodedDuel.input.a.civ, `${civ.en}/${route.id} duel civ`).toBe(civ.en);
        expect(decodedDuel.input.a.age, `${civ.en}/${route.id} duel age`).toBe(String(route.age));
        expect(decodedDuel.input.a.rows.map((r) => Number(r.uid)), `${civ.en}/${route.id} duel units`).toEqual(
          defaultUnits.filter((uid) => uid !== TREBUCHET_ID),
        );

        const prodHref = await readConfirmedProductionHref(page);
        const prodParams = queryFromHref(prodHref);
        expect(prodParams.get('civ'), `${civ.en}/${route.id} prod civ`).toBe(civ.en);
        expect(prodParams.get('age'), `${civ.en}/${route.id} prod age`).toBe(String(route.age));
        const prodUnitIds = (prodParams.get('rows') ?? '').split(',').map((row) => Number(row.split(':')[0]));
        expect(prodUnitIds, `${civ.en}/${route.id} prod units`).toEqual(defaultUnits);
      }
    }
  });
}
