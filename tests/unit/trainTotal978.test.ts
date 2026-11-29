import { beforeAll, describe, expect, it } from 'vitest';
import { civs, loadCore, loadTrees } from '../../src/data';
import { priceAge } from '../../src/domain/costDiscount';
import { applicableTrainingTechs } from '../../src/domain/duelTrainingCost';
import { PRODUCTION_UNLOCK_TECH_IDS, productionTechAge, productionTechs, productionUnits, type ProductionContext } from '../../src/domain/production';
import { makeSimContext } from '../../src/domain/simulator';
import { evaluateTrainTotal, pickNewUnit, type TrainTotalConfig } from '../../src/domain/trainTotal';
import { unitCost } from '../../src/domain/unitCost';
import { productionMode } from '../../src/domain/productionMode';
import { decodeTrainTotal, encodeTrainTotal, legacyHrefFromTotal, trainTotalHrefFrom } from '../../src/features/production/trainTotalCodec';
import {
  TRAIN_TOTAL_EMPTY,
  TRAIN_TOTAL_EMPTY_SCOPE,
  TRAIN_TOTAL_ESTIMATE_SCOPE,
  TRAIN_TOTAL_FULL_SCOPE,
  TRAIN_TOTAL_NONE,
  TRAIN_TOTAL_PARTIAL_SCOPE,
  trainTotalSummary,
} from '../../src/features/production/trainTotalCopy';

let ctx: ProductionContext;
beforeAll(async () => {
  ctx = { core: await loadCore(), trees: await loadTrees() };
});

const config = (fields: Partial<TrainTotalConfig> = {}): TrainTotalConfig => ({ civ: 'Franks', age: 4, ageRaw: null, techs: [], rows: [], ...fields });
const food = (value: { Food?: number } | null | undefined) => value?.Food ?? 0;

describe('#978 train-total dispatch and raw quantity links', () => {
  it('keeps legacy and compare routes, and does not treat compare keys on train-total as compare', () => {
    expect(productionMode('?civ=Huns&age=3&walk=3&farm=1&rows=38:101:1')).toEqual({ kind: 'legacy', errors: [] });
    expect(productionMode('?mode=train-compare&v=1&unit=38&age=3&n=10')).toEqual({ kind: 'compare', errors: [] });
    expect(productionMode('?mode=train-total&v=1&unit=38&n=10&civs=Franks')).toEqual({ kind: 'total', errors: [] });
    expect(productionMode('?mode=bad').kind).toBe('error');
    expect(productionMode('?mode=train-total&mode=train-total')).toMatchObject({ kind: 'error', subject: 'total' });
  });

  it('defaults a new empty scheme to Franks and imperial age, and keeps an explicit legal age', () => {
    expect(decodeTrainTotal('?mode=train-total').config).toMatchObject({ civ: 'Franks', age: 4, techs: [], rows: [] });
    expect(decodeTrainTotal('?mode=train-total&age=3').config.age).toBe(3);
    expect(decodeTrainTotal('?mode=train-total&civ=Britons').config).toMatchObject({ civ: 'Britons', age: 4 });
    const badAge = decodeTrainTotal('?mode=train-total&age=9');
    expect(badAge.config.age).toBeNull();
    expect(badAge.config.ageRaw).toBe('9');
    expect(evaluateTrainTotal(ctx, badAge.config).blocked.join('')).toContain('时代无效');
  });

  it('preserves invalid quantities as the original text and ignores legacy keys', () => {
    const decoded = decodeTrainTotal('?mode=train-total&civ=Franks&age=4&rows=83:109:3&walk=1&farm=2&units=83:0,36:abc,nope');
    expect(decoded.config.rows.map((row) => row.qty)).toEqual(['0', 'abc']);
    expect(decoded.warnings.join('\n')).toContain('rows=83:109:3');
    expect(decoded.warnings.join('\n')).toContain('没有当成训练数量');
    expect(decoded.warnings.join('\n')).toContain('nope');
    const encoded = encodeTrainTotal(decoded.config);
    expect(decodeTrainTotal('?' + encoded).config.rows).toEqual(decoded.config.rows);
    expect(encoded).not.toContain('rows=');
    expect(trainTotalHrefFrom('?civ=Britons&age=2&rows=83:109:9')).toBe('/production?mode=train-total&civ=Britons&age=2');
    expect(trainTotalHrefFrom('?mode=train-compare&v=1&unit=38&age=3&n=10')).toBe('/production?mode=train-total&civ=Franks&age=3');
    expect(legacyHrefFromTotal('?mode=train-total&civ=Britons&age=2&units=83:4')).toBe('/production?civ=Britons&age=2');
  });

  it('does not invent a unit when nothing is trainable', () => {
    expect(pickNewUnit([])).toBe(0);
    expect(pickNewUnit([83, 441])).toBe(83);
  });
});

describe('#978 training total uses unitCost and excludes research', () => {
  it('multiplies the current unit price and does not apply chemistry to the price', () => {
    const hussar = ctx.core.unitById[441];
    const gun = ctx.core.unitById[5];
    expect(hussar).toBeTruthy();
    expect(gun).toBeTruthy();
    const plain = evaluateTrainTotal(ctx, config({ civ: 'Hindustanis', rows: [{ unit: 441, qty: '3' }] }));
    const priced = unitCost({ id: 441, cost: hussar!.cost }, 'Hindustanis', priceAge(hussar!.age, 4), []);
    expect(plain.lines[0]?.status).toBe('ok');
    expect(plain.lines[0]?.cost).toEqual(priced.cost);
    expect(food(plain.lines[0]?.cost)).toBe(food(hussar!.cost));
    expect(food(plain.total)).toBe(food(priced.cost) * 3);
    const locked = evaluateTrainTotal(ctx, config({ civ: 'Hindustanis', rows: [{ unit: 5, qty: '4' }] }));
    expect(locked.lines[0]?.status).toBe('unavail');
    expect(locked.lines[0]?.unlockSelectable).toBe(true);
    expect(locked.validCount).toBe(0);
    const opened = evaluateTrainTotal(ctx, config({ civ: 'Hindustanis', techs: [47], rows: [{ unit: 5, qty: '4' }] }));
    const gunPrice = unitCost({ id: 5, cost: gun!.cost }, 'Hindustanis', priceAge(gun!.age, 4), []);
    expect(opened.lines[0]?.status).toBe('ok');
    expect(opened.lines[0]?.cost).toEqual(gunPrice.cost);
    expect(opened.incomplete).toBe(false);
  });

  it('keeps an unavailable row and an invalid selected tech instead of rewriting them', () => {
    const foreign = ctx.core.techs.find((tech) => tech.civs.length > 0 && !tech.civs.includes('Franks'));
    expect(foreign).toBeTruthy();
    const kept = evaluateTrainTotal(ctx, config({ civ: 'Franks', techs: [foreign!.id], rows: [{ unit: 441, qty: '2' }] }));
    expect(kept.lines[0]?.status).toBe('unavail');
    expect(kept.lines[0]?.unit?.id).toBe(441);
    expect(kept.techs.some((tech) => tech.id === foreign!.id && tech.selected && tech.invalidReason)).toBe(true);
    expect(kept.validCount).toBe(0);
  });

  it('applies one shared cost tech only to the units it actually prices', () => {
    const hussar = ctx.core.unitById[441]!;
    const bombard = ctx.core.unitById[36]!;
    const sim = makeSimContext(ctx.core.techs, ctx.trees);
    const choices = applicableTrainingTechs(sim, hussar, 'Gurjaras', 4);
    const tech = choices.find((item) => {
      const onHussar = unitCost({ id: hussar.id, cost: hussar.cost }, 'Gurjaras', 4, [{ id: item.tech.id, en: item.tech.en, zh: item.tech.zh }]);
      const onBombard = unitCost({ id: bombard.id, cost: bombard.cost }, 'Gurjaras', 4, [{ id: item.tech.id, en: item.tech.en, zh: item.tech.zh }]);
      return (
        item.supported &&
        onHussar.appliedTechs.some((applied) => applied.id === item.tech.id) &&
        !onBombard.appliedTechs.some((applied) => applied.id === item.tech.id)
      );
    });
    expect(tech).toBeTruthy();
    const total = evaluateTrainTotal(
      ctx,
      config({
        civ: 'Gurjaras',
        techs: [47, tech!.tech.id],
        rows: [
          { unit: 441, qty: '2' },
          { unit: 36, qty: '1' },
        ],
      }),
    );
    expect(total.lines[0]?.cost).toEqual(
      unitCost({ id: 441, cost: hussar.cost }, 'Gurjaras', 4, [{ id: tech!.tech.id, en: tech!.tech.en, zh: tech!.tech.zh }]).cost,
    );
    expect(total.lines[1]?.cost).toEqual(
      unitCost({ id: 36, cost: bombard.cost }, 'Gurjaras', 4, [{ id: tech!.tech.id, en: tech!.tech.en, zh: tech!.tech.zh }]).cost,
    );
    expect(total.lines[0]?.notes.join('\n')).toContain('已计入');
    expect(total.lines[1]?.notes.join('\n')).toContain('不作用于该单位');
    expect(food(total.total)).toBe(food(total.lines[0]?.subtotal) + food(total.lines[1]?.subtotal));
  });

  it('names partial, empty, zero-valid and estimate states without calling an estimate a full total', () => {
    expect(trainTotalSummary({ blocked: false, rowCount: 0, validCount: 0, incomplete: false })).toMatchObject({
      title: '训练总价',
      marks: [],
      scopes: [],
      empty: TRAIN_TOTAL_EMPTY,
      showCards: false,
    });
    expect(TRAIN_TOTAL_EMPTY_SCOPE).toContain('训练费用');
    expect(trainTotalSummary({ blocked: false, rowCount: 2, validCount: 0, incomplete: true })).toMatchObject({
      title: '训练总价',
      marks: [],
      none: TRAIN_TOTAL_NONE,
      showCards: false,
    });
    expect(trainTotalSummary({ blocked: false, rowCount: 3, validCount: 3, incomplete: false }).scopes).toEqual([TRAIN_TOTAL_FULL_SCOPE]);
    const partial = trainTotalSummary({ blocked: false, rowCount: 3, validCount: 1, incomplete: true });
    expect(partial.title).toBe('已计入行小计');
    expect(partial.marks).toEqual(['部分训练费用', '估算，未完整计入']);
    expect(partial.count).toBe('已计入 1 / 3 行');
    expect(partial.scopes).toEqual([TRAIN_TOTAL_PARTIAL_SCOPE, TRAIN_TOTAL_ESTIMATE_SCOPE]);
  });

  it('Issue 1539: gates Bohemians Houfnice (1709) behind Chemistry (47) and blocks early Castle unlock', () => {
    const locked = evaluateTrainTotal(ctx, config({ civ: 'Bohemians', age: 4, techs: [], rows: [{ unit: 1709, qty: '2' }] }));
    expect(locked.lines[0]).toMatchObject({ status: 'unavail', needUnlockId: 47, unlockSelectable: true });
    expect(locked.validCount).toBe(0);
    expect(locked.total).toEqual({});

    const opened = evaluateTrainTotal(ctx, config({ civ: 'Bohemians', age: 4, techs: [47], rows: [{ unit: 1709, qty: '2' }] }));
    expect(opened.lines[0]).toMatchObject({ status: 'ok', cost: { Wood: 225, Gold: 225 } });
    expect(opened.validCount).toBe(1);
    expect(opened.incomplete).toBe(false);
    expect(opened.total).toEqual({ Wood: 450, Gold: 450 });

    const castleWithChem = evaluateTrainTotal(ctx, config({ civ: 'Bohemians', age: 3, techs: [47], rows: [{ unit: 1709, qty: '2' }] }));
    expect(castleWithChem.lines[0]?.status).toBe('unavail');
    expect(castleWithChem.validCount).toBe(0);
  });
});

describe('Issue 1596: train-total unlock hints align with current age and blocker gating', () => {
  const unlockChoice = (civ: string, age: number, id: number, techs: number[] = []) =>
    evaluateTrainTotal(ctx, config({ civ, age, techs })).techs.find((item) => item.panel === 'unlock' && item.id === id);

  const unlockedNamesAtAge = (civ: string, probeAge: number, id: number) => {
    const tech = ctx.core.techById[id];
    if (!tech || !tech.civs.includes(civ)) return [];
    if (!productionTechs(ctx, { civ, age: probeAge }).some((item) => item.id === id)) return [];
    const before = new Set(productionUnits(ctx, { civ, age: probeAge, techs: [], walk: 0, farm: 0, rows: [] }).map((u) => u.id));
    return productionUnits(ctx, { civ, age: probeAge, techs: [id], walk: 0, farm: 0, rows: [] })
      .filter((u) => !before.has(u.id))
      .sort((a, b) => a.id - b.id)
      .map((u) => u.zh);
  };

  it('lists Bohemians Chemistry (47) units per age and matches row-level gating for 5/36/420/691/1709', () => {
    for (const age of [1, 2]) {
      expect(unlockChoice('Bohemians', age, 47)).toMatchObject({
        selectable: false,
        selected: false,
        hint: '用于解锁火枪手，不改变单价。研究费用不含在合计里。城堡时代起可研究。',
      });
    }

    expect(unlockChoice('Bohemians', 3, 47)).toMatchObject({
      selectable: true,
      selected: false,
      hint: '用于解锁火枪手，不改变单价。研究费用不含在合计里。',
    });

    expect(unlockChoice('Bohemians', 4, 47)).toMatchObject({
      selectable: true,
      selected: false,
      hint: '用于解锁火枪手、手推炮、炮舰、精锐炮舰、榴弹炮，不改变单价。研究费用不含在合计里。',
    });

    const imperialRows = [5, 36, 420, 691, 1709].map((unit) => ({ unit, qty: '2' }));
    const locked = evaluateTrainTotal(ctx, config({ civ: 'Bohemians', age: 4, techs: [], rows: imperialRows }));
    for (const line of locked.lines) {
      expect(line).toMatchObject({ status: 'unavail', needUnlockId: 47, unlockName: '化学', unlockSelectable: true });
    }
    const opened = evaluateTrainTotal(ctx, config({ civ: 'Bohemians', age: 4, techs: [47], rows: imperialRows }));
    expect(opened.lines.map((line) => line.status)).toEqual(['ok', 'ok', 'ok', 'ok', 'ok']);

    const castleWithChem = evaluateTrainTotal(ctx, config({ civ: 'Bohemians', age: 3, techs: [47], rows: imperialRows }));
    expect(castleWithChem.lines.map((line) => line.status)).toEqual(['ok', 'unavail', 'unavail', 'unavail', 'unavail']);
  });

  it('lists Goths Anarchy (16) and Huns Marauders (483) units per age and matches 761/887 row gating', () => {
    for (const age of [1, 2]) {
      expect(unlockChoice('Goths', age, 16)).toMatchObject({
        selectable: false,
        selected: false,
        hint: '用于解锁近卫军，不改变单价。研究费用不含在合计里。城堡时代起可研究。',
      });
      expect(unlockChoice('Huns', age, 483)).toMatchObject({
        selectable: false,
        selected: false,
        hint: '用于解锁答刺罕骑兵，不改变单价。研究费用不含在合计里。城堡时代起可研究。',
      });
    }

    expect(unlockChoice('Goths', 3, 16)).toMatchObject({
      selectable: true,
      hint: '用于解锁近卫军，不改变单价。研究费用不含在合计里。',
    });
    expect(unlockChoice('Goths', 4, 16)).toMatchObject({
      selectable: true,
      hint: '用于解锁近卫军、精锐近卫军，不改变单价。研究费用不含在合计里。',
    });

    const gothsLocked = evaluateTrainTotal(
      ctx,
      config({
        civ: 'Goths',
        age: 4,
        techs: [],
        rows: [
          { unit: 759, qty: '2' },
          { unit: 761, qty: '2' },
        ],
      }),
    );
    for (const line of gothsLocked.lines) {
      expect(line).toMatchObject({ status: 'unavail', needUnlockId: 16, unlockName: '无政府', unlockSelectable: true });
    }
    const gothsOpened = evaluateTrainTotal(
      ctx,
      config({
        civ: 'Goths',
        age: 4,
        techs: [16],
        rows: [
          { unit: 759, qty: '2' },
          { unit: 761, qty: '2' },
        ],
      }),
    );
    expect(gothsOpened.lines.map((line) => line.status)).toEqual(['ok', 'ok']);
    expect(evaluateTrainTotal(ctx, config({ civ: 'Goths', age: 3, techs: [16], rows: [{ unit: 761, qty: '2' }] })).lines[0]?.status).toBe('unavail');

    expect(unlockChoice('Huns', 3, 483)).toMatchObject({
      selectable: true,
      hint: '用于解锁答刺罕骑兵，不改变单价。研究费用不含在合计里。',
    });
    expect(unlockChoice('Huns', 4, 483)).toMatchObject({
      selectable: true,
      hint: '用于解锁答刺罕骑兵、精锐答刺罕骑兵，不改变单价。研究费用不含在合计里。',
    });

    const hunsLocked = evaluateTrainTotal(
      ctx,
      config({
        civ: 'Huns',
        age: 4,
        techs: [],
        rows: [
          { unit: 886, qty: '2' },
          { unit: 887, qty: '2' },
        ],
      }),
    );
    for (const line of hunsLocked.lines) {
      expect(line).toMatchObject({ status: 'unavail', needUnlockId: 483, unlockName: '掠夺者', unlockSelectable: true });
    }
    const hunsOpened = evaluateTrainTotal(
      ctx,
      config({
        civ: 'Huns',
        age: 4,
        techs: [483],
        rows: [
          { unit: 886, qty: '2' },
          { unit: 887, qty: '2' },
        ],
      }),
    );
    expect(hunsOpened.lines.map((line) => line.status)).toEqual(['ok', 'ok']);
    expect(evaluateTrainTotal(ctx, config({ civ: 'Huns', age: 3, techs: [483], rows: [{ unit: 887, qty: '2' }] })).lines[0]?.status).toBe('unavail');
  });

  it('preserves standard Imperial Chemistry controls (Franks) and hides free Chemistry by default (Turks)', () => {
    expect(unlockChoice('Franks', 3, 47)).toMatchObject({
      selectable: false,
      selected: false,
      hint: '用于解锁火枪手、手推炮、炮舰，不改变单价。研究费用不含在合计里。帝王时代起可研究。',
    });
    expect(unlockChoice('Franks', 4, 47)).toMatchObject({
      selectable: true,
      selected: false,
      hint: '用于解锁火枪手、手推炮、炮舰，不改变单价。研究费用不含在合计里。',
    });

    for (const age of [1, 2, 3, 4]) {
      const turks = evaluateTrainTotal(ctx, config({ civ: 'Turks', age }));
      expect(turks.techs.filter((item) => item.panel === 'unlock')).toEqual([]);
    }
  });

  const EXPECTED_UNLOCK_DIFFS = ['Bohemians:4:47', 'Goths:4:16', 'Huns:4:483'] as const;
  const HALF_CIV_COUNT = 28;
  const namesCache = new Map<string, string[]>();
  const cachedNamesAtAge = (civ: string, probeAge: number, id: number) => {
    const key = `${civ}:${probeAge}:${id}`;
    let hit = namesCache.get(key);
    if (!hit) {
      hit = unlockedNamesAtAge(civ, probeAge, id);
      namesCache.set(key, hit);
    }
    return hit;
  };
  const SWEEP_SHARDS = [1, 2, 3, 4].flatMap((age) => [
    { age, part: 1, start: 0, end: HALF_CIV_COUNT },
    { age, part: 2, start: HALF_CIV_COUNT, end: HALF_CIV_COUNT * 2 },
  ]);

  it.each(SWEEP_SHARDS)('has zero duplicate unlock names and exact diffs for age $age civ shard $part/2 (28 civs)', ({ age, start, end }) => {
    expect(civs).toHaveLength(HALF_CIV_COUNT * 2);
    expect(PRODUCTION_UNLOCK_TECH_IDS).toEqual([16, 47, 483]);
    expect(EXPECTED_UNLOCK_DIFFS.every((entry) => civs.some((civ) => civ.en === entry.split(':')[0]))).toBe(true);
    const shard = civs.slice(start, end);
    expect(shard).toHaveLength(HALF_CIV_COUNT);
    const shardCivs = new Set(shard.map((civ) => civ.en));
    const changedCases: string[] = [];

    for (const civ of shard) {
      const evaluated = evaluateTrainTotal(ctx, config({ civ: civ.en, age }));
      const unlockById = new Map(evaluated.techs.filter((item) => item.panel === 'unlock').map((item) => [item.id, item]));

      for (const id of PRODUCTION_UNLOCK_TECH_IDS) {
        const tech = ctx.core.techById[id]!;
        const minAge = productionTechAge(tech, civ.en);
        const legacyNames = cachedNamesAtAge(civ.en, minAge, id);
        const expectedNames = cachedNamesAtAge(civ.en, Math.max(age, minAge), id);
        const choice = unlockById.get(id);

        // 无重名约束
        expect(new Set(expectedNames).size).toBe(expectedNames.length);

        if (expectedNames.length === 0) {
          expect(choice).toBeUndefined();
        } else {
          expect(choice).toBeDefined();
          const expectedLead = `用于解锁${expectedNames.join('、')}，不改变单价。研究费用不含在合计里。`;
          expect(choice!.hint.startsWith(expectedLead)).toBe(true);
          const match = /^用于解锁([^，]+)，不改变单价。/.exec(choice!.hint);
          expect(match?.[1]?.split('、')).toEqual(expectedNames);
          expect(new Set(match?.[1]?.split('、')).size).toBe(expectedNames.length);
        }

        if (legacyNames.join('、') !== expectedNames.join('、')) {
          changedCases.push(`${civ.en}:${age}:${id}`);
        }
      }
    }

    const expectedShardDiffs = EXPECTED_UNLOCK_DIFFS.filter((entry) => {
      const [civName, entryAge] = entry.split(':');
      return Number(entryAge) === age && shardCivs.has(civName!);
    });
    expect(changedCases).toEqual(expectedShardDiffs);
  });
});
