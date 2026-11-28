/**
 * Issue 1563 / Issue 1564 / Issue 1565: Monk objective evaluation engine (strict neutral boundary, age & goldState gated).
 * Split from civEvaluationSystems.ts to keep every TS module well below the 500-line ceiling.
 * Pure domain module: zero React/UI or core JSON direct imports.
 */
import { militaryTechAge, trainingUnitAge } from './availabilityAge';
import { effectiveBuildingAge } from './civEvaluationDefense';
import { buildFreeGoldTechPrereqs } from './civEvaluationMilitaryEvidence';
import {
  evalRankPercentile,
  evalRound1,
  unitRankCacheKey,
  type CivEvalContext,
  type EvalAge,
  type EvalEvidenceLine,
  type GoldState,
  type MonkAxisEvidence,
  type UnitRankCache,
} from './civEvaluationTypes';
import { MISSIONARY_ID, MONK_ID } from './conversion';
import { GARRISON_TECH_DATA } from './garrisonTechs';
import { civStatus, simulate, type SimContext } from './simulator';
import { buildUnitCivRank } from './unitCivRank';

export const WARRIOR_PRIEST_ID = 1811;
export const RELIGIOUS_UNIT_IDS: ReadonlySet<number> = new Set([MONK_ID, MISSIONARY_ID, WARRIOR_PRIEST_ID]);

/** 10 differentiated monastery techs (excludes Devotion 46 shared by all 56 civs). */
export const MONK_DIFF_TECH_IDS: readonly number[] = [231, 252, 316, 319, 439, 441, 45, 230, 233, 438];
const RELIGIOUS_UT_IDS = new Set([28, 492, 756, 1491, 21, 785, 834]);
/** Issue 1627: Excludes conversion-resistance lines and non-monk building healing while keeping monk healing. */
const MONK_BON_RE = /僧侣|圣物|修道院|传教士|祭司|(?<!抵抗|抗|被)招降/;

export function evaluateMonkAxis(
  ctx: CivEvalContext,
  simCtx: SimContext,
  age: EvalAge,
  unitRankCache: UnitRankCache = new Map(),
  goldState: GoldState = 'full',
): Record<string, MonkAxisEvidence> {
  if (age === 2) {
    const lockedOut: Record<string, MonkAxisEvidence> = {};
    for (const c of ctx.civs) {
      lockedOut[c.en] = {
        score: 0,
        status: 'locked',
        emptyReason: '封建时代未解锁修道院与僧侣单位；进入城堡时代后方可建造修道院。',
        lines: [],
        ownedTechs: [],
        missingTechs: [],
        bonuses: [],
        unmodeled: [],
      };
    }
    return lockedOut;
  }

  const monkUnit = ctx.core.unitById[MONK_ID]!;
  const cacheKey = unitRankCacheKey(age, MONK_ID);
  let monkRank = unitRankCache.get(cacheKey);
  if (!monkRank) {
    monkRank = buildUnitCivRank(simCtx, monkUnit, age);
    unitRankCache.set(cacheKey, monkRank);
  }
  const monkRowByCiv = new Map(monkRank.rows.map((r) => [r.civ, r]));
  const monkPowerByCiv = new Map<string, number>();
  const monkStatsByCiv = new Map<string, { hp: number; ma: number; pa: number; spd: number; rng: number; cost: number }>();

  for (const row of monkRank.rows) {
    const S = simulate(simCtx, monkUnit, row.civ, age, new Set(row.selTechIds), new Set(), undefined, 0);
    monkStatsByCiv.set(row.civ, { hp: S.hp, ma: S.ma, pa: S.pa, spd: S.spd, rng: S.rng, cost: row.totalCost });
    monkPowerByCiv.set(
      row.civ,
      (S.hp / 45) * 0.34 + ((S.ma + S.pa) / 6) * 0.18 + (S.spd / 0.805) * 0.2 + (S.rng / 12) * 0.18 + (100 / Math.max(60, row.totalCost)) * 0.1,
    );
  }
  const monkPowers = [...monkPowerByCiv.values()].sort((a, b) => a - b);
  const ageTechs = MONK_DIFF_TECH_IDS.filter((id) => (ctx.core.techById[id]?.age ?? 99) <= age);
  const rawMonk = new Map<string, number>();
  const metaByCiv = new Map<
    string,
    { st: Record<string, number>; owned: string[]; missing: string[]; bonuses: string[]; unmodeled: string[]; lines: EvalEvidenceLine[] }
  >();

  for (const c of ctx.civs) {
    const st = civStatus(ctx.trees, c.en);
    const owned: string[] = [];
    const missing: string[] = [];
    for (const tid of ageTechs) {
      const t = ctx.core.techById[tid];
      const zh = t?.zh ?? String(tid);
      if (st['t' + tid] === 1 && !!t && militaryTechAge(c.en, tid, t.age) <= age) owned.push(zh);
      else missing.push(zh);
    }
    const techPart = ageTechs.length > 0 ? (owned.length / ageTechs.length) * 5.5 : 0;
    const pct = evalRankPercentile(monkPowerByCiv.get(c.en) ?? 0, monkPowers);
    const missU = ctx.core.unitById[MISSIONARY_ID];
    const wpU = ctx.core.unitById[WARRIOR_PRIEST_ID];
    const hasMiss = !!missU && missU.civs.includes(c.en) && trainingUnitAge(c.en, missU.id, missU.age) <= age;
    const hasWP = !!wpU && wpU.civs.includes(c.en) && trainingUnitAge(c.en, wpU.id, wpU.age) <= age;
    const unitPart = pct * 2.4 + (hasMiss || hasWP ? 0.6 : 0);

    let extra = 0;
    const bonuses: string[] = [];
    const addB = (s: string) => {
      if (s && !bonuses.includes(s)) bonuses.push(s);
    };
    const ecoRows = ctx.eco.civEco[c.en] ?? [];
    if (
      ecoRows.some(
        (r) =>
          r.source !== 'team' &&
          r.age <= age &&
          r.effects.some((e) => (e.kind === 'techCost' && e.tech !== undefined && ageTechs.includes(e.tech)) || (e.kind === 'res' && e.res === 85)),
      )
    ) {
      extra += 0.7;
      addB('修道院/全科技费用折价');
    }
    if (GARRISON_TECH_DATA.civs[c.en]?.free.includes(441) && (ctx.core.techById[441]?.age ?? 99) <= age) {
      extra += 0.25;
      addB('免费草药');
    }
    const relUts = ctx.core.techs.filter((t) => RELIGIOUS_UT_IDS.has(t.id) && t.civs.includes(c.en) && militaryTechAge(c.en, t.id, t.age) <= age);
    extra += Math.min(1.0, relUts.length * 0.65);
    for (const ut of relUts) addB(`独特科技「${ut.zh}」`);
    const hasRelicMod =
      Object.values(ctx.relicIncome.modifiers).some(
        (m) => m.civ === c.en && (m.techId === undefined || m.techId === null || (ctx.core.techById[m.techId]?.age ?? 99) <= age),
      ) ||
      c.en === 'Armenians' ||
      c.en === 'Lithuanians';
    if (hasRelicMod) {
      extra += 0.55;
      addB('具备圣物额外增益或机制');
    }
    if (c.en === 'Muisca') extra += 0.45;
    if (c.en === 'Lithuanians') extra += 0.25;
    for (const line of c.bon) {
      if (MONK_BON_RE.test(line) && bonuses.length < 4) addB(line);
    }

    const ms = monkStatsByCiv.get(c.en);
    const lines: EvalEvidenceLine[] = [];
    if (ms) {
      const mRow = monkRowByCiv.get(c.en)!;
      const hpRank = monkRank.rows.filter((x) => x.hp > mRow.hp + 1e-6).length + 1;
      lines.push({
        id: MONK_ID,
        zh: monkUnit.zh,
        summary: `${Math.round(ms.hp)} HP 全站 #${hpRank}/${monkRank.rows.length} / ${Math.round(ms.ma)}/${Math.round(ms.pa)} 甲 / ${ms.rng} 射程 / 持有 ${owned.length}/${ageTechs.length} 差异化科技（不含全文明共有虔诚）`,
      });
    }
    if (hasMiss && missU) {
      lines.push({ id: missU.id, zh: missU.zh, summary: '西班牙特色骑乘宗教单位（高机动治疗与招降，不可拾取圣物）' });
    }
    if (hasWP && wpU) {
      lines.push({ id: wpU.id, zh: wpU.zh, summary: '亚美尼亚特色战斗宗教单位（可近战作战、治疗并拾取圣物）' });
    }

    const unmodeled: string[] = [];
    if (c.en === 'Byzantines') unmodeled.push('僧侣治疗速度翻倍，未压入单标量');
    if (c.en === 'Spanish' && (ctx.core.techById[492]?.age ?? 3) <= age) unmodeled.push('宗教法庭加快招降节奏与传教士射程，未压入单标量');
    if (c.en === 'Teutons') unmodeled.push('僧侣治疗射程翻倍与团队抗招降光环，未压入单标量');
    if (c.en === 'Bengalis') unmodeled.push('僧侣 +3/+3 护甲之外的招降时机与群疗价值未压入单标量');
    const bFChurch = ctx.core.buildingById[1806];
    if (bFChurch && bFChurch.civs.includes(c.en) && effectiveBuildingAge(bFChurch, c.en, ctx.trees) <= age) {
      unmodeled.push('强化教堂：可驻扎村民/僧侣并射箭防守且不可被招降（亚美尼亚首座获赠 1 枚圣物 / 格鲁吉亚 9 格内村民工作效率 +10%）');
    }
    if (c.en === 'Bohemians' && (ctx.core.techById[785]?.age ?? 4) <= age) {
      unmodeled.push('胡斯革新将修道院科技黄金费用转为食物，未压入单标量');
    }
    if (c.en === 'Muisca') unmodeled.push('修道院科技与单位回复机制未全部压入单标量');

    rawMonk.set(c.en, techPart + unitPart + Math.min(2.0, extra));
    metaByCiv.set(c.en, { st, owned, missing, bonuses: bonuses.slice(0, 5), unmodeled: unmodeled.slice(0, 3), lines });
  }

  const minM = Math.min(...rawMonk.values());
  const maxM = Math.max(...rawMonk.values());
  const out: Record<string, MonkAxisEvidence> = {};
  for (const c of ctx.civs) {
    const meta = metaByCiv.get(c.en)!;
    const fullScore = evalRound1(2.0 + ((rawMonk.get(c.en)! - minM) / Math.max(0.1, maxM - minM)) * 7.6);
    if (goldState === 'none') {
      const mRow = monkRowByCiv.get(c.en);
      if (!mRow || mRow.gold > 0) {
        out[c.en] = {
          score: 0,
          status: 'no-free-unit',
          emptyReason: '当前无持续训练零黄金的宗教单位；僧侣训练仍需 100 金，缺金态本轴不计分。',
          lines: [],
          ownedTechs: [],
          missingTechs: [],
          bonuses: [],
          unmodeled: [],
        };
        continue;
      }
      const freeGoldTechs = buildFreeGoldTechPrereqs(ctx, c.en, age, 'monk', meta.st);
      out[c.en] = {
        score: fullScore,
        status: 'ok',
        lines: meta.lines,
        ownedTechs: meta.owned,
        missingTechs: meta.missing,
        bonuses: meta.bonuses,
        unmodeled: meta.unmodeled,
        ...(freeGoldTechs.length ? { freeGoldTechs } : {}),
      };
      continue;
    }
    out[c.en] = {
      score: fullScore,
      status: 'ok',
      lines: meta.lines,
      ownedTechs: meta.owned,
      missingTechs: meta.missing,
      bonuses: meta.bonuses,
      unmodeled: meta.unmodeled,
    };
  }
  return out;
}
