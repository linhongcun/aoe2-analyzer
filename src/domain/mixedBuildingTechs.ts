/**
 * 纯领域混编建筑三路战斗科技并集与驻军科技合并（issue 2635 方案 B）。
 * 零 React / 零 UI / 零 CORE 静态导入；位于混编懒加载子树独立块，冷开 7 路零新增静态包。
 */
import { civByEn } from '../data';
import { BALLISTICS_TECH_ID, ballisticsScope } from './ballistics';
import { buildingSimTechs } from './buildingSim';
import { DAT } from './datEffects';
import { isDuelExcludedUnit } from './duelBudget';
import { keepsScopedUnmodeledTech } from './duelUnmodeledEco';
import { canonicalGarrisonUnitId, getGarrisonTechs, type GeneralGarrisonContext } from './garrisonGeneral';
import {
  collectFieldMixedTechOptions,
  RELIC_GARRISON_ID,
  selectEraMixedCombatTechIds,
  type MixedFieldUnitEntry,
  type MixedTechOption,
} from './mixedCombatTechs';
import type { MixedBuildingInput } from './mixedDuelParams';
import { civStatus, simTechs, type SimContext } from './simulator';
import type { Building, Effect, Tech } from './types';
import { resolveUnitOrForm } from './unitForm';

/** 纯非陆战/解锁建筑科技排除表：城镇瞭望/巡逻、脚踏起重机、炮塔解锁、加热射击（对船）、箭塔升级科技。 */
const EXCLUDED_BUILDING_TECH_IDS = new Set([8, 280, 54, 64, 380, 140, 63]);
/** 计入建筑战斗数值的属性白名单（排除纯视野 los 与纯建造时间 bt）。 */
const COMBAT_BUILDING_STATS = new Set<Effect['s']>([
  'hp', 'atk', 'ma', 'pa', 'rng', 'minr', 'rof', 'barm', 'bonus', 'gar', 'bdr', 'acc', 'ca',
]);

export interface MixedBuildingTechItem {
  readonly t: Tech;
  readonly buildingNumeric: boolean;
  readonly buildingBallistics: boolean;
  readonly buildingGarrison: boolean;
  readonly buildingSpecial: boolean;
}

const posInt = (raw: string): number | null => (/^[1-9]\d*$/.test(raw) && Number.isSafeInteger(+raw) ? +raw : null);

/** 建筑战斗科技确定性三路并集（来源 A: buildingSimTechs；来源 B: getGarrisonTechs；来源 C: DAT.techs 建筑特殊 eco）。 */
export function collectBuildingCombatTechs(
  simCtx: SimContext,
  gctx: GeneralGarrisonContext,
  b: Building,
  civ: string,
): MixedBuildingTechItem[] {
  if (!civ || !gctx.trees.t[civ]) return [];
  const st = civStatus(gctx.trees, civ);
  const byId = new Map<number, { t: Tech; buildingNumeric: boolean; buildingBallistics: boolean; buildingGarrison: boolean; buildingSpecial: boolean }>();
  const ensure = (t: Tech) => {
    let entry = byId.get(t.id);
    if (!entry) {
      entry = { t, buildingNumeric: false, buildingBallistics: false, buildingGarrison: false, buildingSpecial: false };
      byId.set(t.id, entry);
    }
    return entry;
  };

  for (const item of buildingSimTechs(simCtx, b, civ)) {
    const tid = item.t.id;
    if (EXCLUDED_BUILDING_TECH_IDS.has(tid) || !st['t' + tid]) continue;
    const hasCombatStat = item.ef !== null && item.ef.some((e) => COMBAT_BUILDING_STATS.has(e.s));
    const isBal = tid === BALLISTICS_TECH_ID;
    const isSpecial = Boolean(item.scopeNote);
    if (!hasCombatStat && !isBal && !isSpecial) continue;
    const entry = ensure(item.t);
    if (hasCombatStat) entry.buildingNumeric = true;
    if (isBal) entry.buildingBallistics = true;
    if (isSpecial) entry.buildingSpecial = true;
  }

  for (const t of getGarrisonTechs(gctx, b, { civ, age: 4, techs: [], rows: [] })) {
    if (EXCLUDED_BUILDING_TECH_IDS.has(t.id) || !st['t' + t.id]) continue;
    const entry = ensure(t);
    entry.buildingGarrison = true;
  }

  for (const data of Object.values(DAT.techs)) {
    if (EXCLUDED_BUILDING_TECH_IDS.has(data.id) || !st['t' + data.id]) continue;
    if (!data.eco.some((e) => (e.a === 22 || e.a === 24) && e.t?.includes(b.id))) continue;
    const t = gctx.core.techById[data.id];
    if (!t) continue;
    if (t.type === 'UniqueTech' && !t.civs.includes(civ)) continue;
    const entry = ensure(t);
    entry.buildingSpecial = true;
  }

  return [...byId.values()].sort((a, bItem) => a.t.age - bItem.t.age || a.t.id - bItem.t.id);
}

/** 合并建筑战斗科技（三路并集）与驻军战斗单位科技至混编单侧共享科技候选表。 */
export function mergeBuildingTechCandidates(params: {
  simCtx: SimContext;
  gctx: GeneralGarrisonContext;
  input: { readonly civ: string; readonly buildings?: readonly MixedBuildingInput[] };
  civValid: boolean;
  age: number | null;
  status: Readonly<Record<string, number | boolean>>;
  candidates: Map<number, MixedTechOption>;
}): boolean[] {
  const { simCtx, gctx, input, civValid, age, status, candidates } = params;
  const murderHolesByBldg: boolean[] = [];
  for (let bIdx = 0; bIdx < (input.buildings?.length ?? 0); bIdx++) {
    const slotInput = input.buildings![bIdx]!;
    let hasMH = false;
    const bid = posInt(slotInput.bid);
    const b = bid !== null ? gctx.core.buildingById[bid] : undefined;
    if (b && civValid && b.civs.includes(input.civ)) {
      const bTechs = collectBuildingCombatTechs(simCtx, gctx, b, input.civ);
      hasMH = bTechs.some((bt) => bt.t.id === 322);
      for (const bt of bTechs) {
        if (!status['t' + bt.t.id]) continue;
        const cur = candidates.get(bt.t.id);
        if (cur) {
          cur.buildingIndices ??= [];
          if (!cur.buildingIndices.includes(bIdx)) cur.buildingIndices.push(bIdx);
          if (bt.buildingNumeric) cur.buildingNumeric = true;
          if (bt.buildingBallistics) cur.buildingBallistics = true;
          if (bt.buildingGarrison) cur.buildingGarrison = true;
          if (bt.buildingSpecial) cur.buildingSpecial = true;
        } else {
          candidates.set(bt.t.id, {
            t: bt.t,
            numeric: false,
            cost: false,
            rows: [],
            buildingIndices: [bIdx],
            ...(bt.buildingNumeric ? { buildingNumeric: true } : {}),
            ...(bt.buildingBallistics ? { buildingBallistics: true } : {}),
            ...(bt.buildingGarrison ? { buildingGarrison: true } : {}),
            ...(bt.buildingSpecial ? { buildingSpecial: true } : {}),
          });
        }
      }
      for (const g of slotInput.garrison ?? []) {
        if (g.entry === 'deposit') continue;
        const rawUid = posInt(g.uid);
        if (rawUid === null || rawUid === RELIC_GARRISON_ID) continue;
        const canonId = age ? canonicalGarrisonUnitId(gctx, rawUid, input.civ, age) : rawUid;
        const uForm = resolveUnitOrForm(gctx.core.units, gctx.core.unitById, canonId);
        const u = uForm?.unit;
        if (!u || !uForm || isDuelExcludedUnit(u.id) || !uForm.owner.civs.includes(input.civ)) continue;
        for (const { t, ef, chargeOnly } of simTechs(simCtx, u, input.civ)) {
          if (ef === null && !keepsScopedUnmodeledTech(t, input.civ, u.id, u.chargeType ?? 0, u.cls)) continue;
          if (!status['t' + t.id]) continue;
          const isBal = t.id === BALLISTICS_TECH_ID && !chargeOnly && ballisticsScope(u.id) === 'normal';
          const cur = candidates.get(t.id);
          if (cur) {
            cur.garrisonBuildingIndices ??= [];
            if (!cur.garrisonBuildingIndices.includes(bIdx)) cur.garrisonBuildingIndices.push(bIdx);
            if (ef) cur.numeric ||= true;
            if (isBal) cur.ballistics = true;
          } else {
            candidates.set(t.id, {
              t,
              numeric: Boolean(ef),
              cost: false,
              rows: [],
              garrisonBuildingIndices: [bIdx],
              ...(isBal ? { ballistics: true } : {}),
            });
          }
        }
      }
    }
    murderHolesByBldg.push(hasMH);
  }
  return murderHolesByBldg;
}

/** 统一计算「野战 + 防御建筑 + 驻军」在指定文明与时代的完整战斗科技 ID 列表。 */
export function computeEraMixedCombatTechIdsWithBuildings({
  simCtx,
  gctx,
  civ,
  age,
  unitIds,
  buildings,
}: {
  readonly simCtx: SimContext;
  readonly gctx: GeneralGarrisonContext;
  readonly civ: string;
  readonly age: number;
  readonly unitIds: readonly number[];
  readonly buildings?: readonly MixedBuildingInput[];
}): number[] {
  if (!civByEn(civ) || !gctx.trees.t[civ]) return [];
  const status = civStatus(gctx.trees, civ);
  const rows: MixedFieldUnitEntry[] = unitIds.map((uid) => {
    const resolved = resolveUnitOrForm(gctx.core.units, gctx.core.unitById, uid);
    return { unit: resolved?.unit, owner: resolved?.owner };
  });
  const candidates = collectFieldMixedTechOptions({ ctx: simCtx, civ, age, rows, status });
  if (buildings?.length) {
    mergeBuildingTechCandidates({ simCtx, gctx, input: { civ, buildings }, civValid: true, age, status, candidates });
  }
  return selectEraMixedCombatTechIds(candidates.values(), civ, age);
}
