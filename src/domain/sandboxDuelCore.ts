/**
 * 沙盘导出至单位 PK 的纯领域核心算子：可战性预检、C5 显式军科过滤、最大余数缩放、
 * C2 侦察开关视图与时刻解析/无损格式化（issue 1959）。
 * 纯函数，零 React、零 features/、零静态 CORE / eco.ts 依赖。
 */
import { civByEn, type Core } from '../data';
import { militaryTechAge } from './availabilityAge';
import { FIGHT_CAP } from './contactValidate';
import { unitIsNonAttackingCaster } from './duelFighter';
import { applicableTrainingTechs } from './duelTrainingCost';
import { keepsScopedUnmodeledTech } from './duelUnmodeledEco';
import { prereqChain } from './prereq';
import { formatSandboxClock, parseSandboxTimeInput } from './sandboxClock';
import { evaluateUnitCombatEligibility } from './sandboxCombatEligibility';
import type {
  OmittedTechDisclosure,
  SandboxDuelAge,
  ScaledRowInput,
  ScaledRowOutput,
  ScaleRowsResult,
  StartingScoutControlView,
  StartingScoutStatus,
} from './sandboxDuelTypes';
import { civStatus, isNumericSimTech, simTechs, type SimContext } from './simulator';
import type { Tech, Trees, Unit } from './types';

export { evaluateUnitCombatEligibility, formatSandboxClock, parseSandboxTimeInput };

const REM_EPS = 1e-12;

/**
 * C5 显式军事科技过滤与省略归因（与 mixedDuel.ts / duelSide.ts 100% 集合等价，绝不套用 'c' / 'f'）。
 */
export function filterExplicitMilitaryTechs(params: {
  readonly simCtx: SimContext;
  readonly core: Pick<Core, 'techById'>;
  readonly trees: Trees;
  readonly civ: string;
  readonly age: SandboxDuelAge;
  readonly keptUnits: readonly Unit[];
  readonly omittedUnits?: readonly { readonly unit: Unit; readonly zh: string }[];
  readonly completedTechIds: readonly number[];
}): { readonly techIds: number[]; readonly techs: Tech[]; readonly omittedTechs: OmittedTechDisclosure[] } {
  const { simCtx, core, trees, civ, age, keptUnits, omittedUnits = [], completedTechIds } = params;
  if (!civByEn(civ) || !trees.t[civ] || !completedTechIds.length) {
    return { techIds: [], techs: [], omittedTechs: [] };
  }

  const status = civStatus(trees, civ);
  const keptCandidates = new Map<number, Tech>();

  for (const u of keptUnits) {
    const avail = simTechs(simCtx, u, civ);
    for (const item of avail) {
      if (status['t' + item.t.id] !== 1) continue;
      if (isNumericSimTech(item) || keepsScopedUnmodeledTech(item.t, civ, u.id, u.chargeType ?? 0, u.cls)) {
        keptCandidates.set(item.t.id, item.t);
      }
    }
    const costs = applicableTrainingTechs(simCtx, u, civ, age);
    for (const item of costs) {
      if (status['t' + item.tech.id] === 1) keptCandidates.set(item.tech.id, item.tech);
    }
  }

  const omittedTargets = new Map<number, string[]>();
  const addOmittedTarget = (tid: number, zh: string) => {
    const list = omittedTargets.get(tid);
    if (!list) omittedTargets.set(tid, [zh]);
    else if (!list.includes(zh)) list.push(zh);
  };
  for (const entry of omittedUnits) {
    const avail = simTechs(simCtx, entry.unit, civ);
    for (const item of avail) {
      if (!isNumericSimTech(item) || status['t' + item.t.id] !== 1) continue;
      addOmittedTarget(item.t.id, entry.zh);
    }
    const costs = applicableTrainingTechs(simCtx, entry.unit, civ, age);
    for (const item of costs) {
      if (status['t' + item.tech.id] === 1) addOmittedTarget(item.tech.id, entry.zh);
    }
  }
  const hasOmittedCaster = omittedUnits.some((x) => unitIsNonAttackingCaster(x.unit));

  const uniqueIds = [...new Set(completedTechIds.filter((id) => Number.isInteger(id)))].sort((a, b) => a - b);
  const kept = new Set<number>();
  const omittedTechs: OmittedTechDisclosure[] = [];

  for (const id of uniqueIds) {
    const tech = core.techById[id];
    const cand = keptCandidates.get(id);
    if (cand) {
      if (militaryTechAge(civ, id, cand.age) > age) {
        omittedTechs.push({ techId: id, techZh: cand.zh, kind: 'above_age', reasonZh: '高于已到达时代' });
      } else {
        kept.add(id);
      }
      continue;
    }
    const targets = omittedTargets.get(id);
    if (targets && tech) {
      omittedTechs.push({
        techId: id,
        techZh: tech.zh,
        kind: 'omitted_unit_only',
        reasonZh: `仅作用于已剥离或未入选兵种（${targets.join('、')}）`,
      });
      continue;
    }
    if (hasOmittedCaster && tech?.b === 104) {
      omittedTechs.push({
        techId: id,
        techZh: tech.zh,
        kind: 'omitted_unit_only',
        reasonZh: '修道院辅助科技不在单位 PK 常规伤害模型内',
      });
    }
  }

  let changed = true;
  while (changed) {
    changed = false;
    for (const id of [...kept].sort((a, b) => a - b)) {
      const tech = core.techById[id];
      if (!tech) {
        kept.delete(id);
        changed = true;
        continue;
      }
      const missing = prereqChain(tech, core.techById).filter((pre) => keptCandidates.has(pre.id) && !kept.has(pre.id));
      if (missing.length > 0) {
        kept.delete(id);
        omittedTechs.push({
          techId: id,
          techZh: tech.zh,
          kind: 'missing_prereq',
          reasonZh: `缺少前置科技（${missing.map((m) => m.zh).join('、')}）`,
        });
        changed = true;
      }
    }
  }

  const techIds = [...kept].sort((a, b) => a - b);
  const techs = techIds.map((id) => keptCandidates.get(id)!).filter(Boolean);
  omittedTechs.sort((a, b) => a.techId - b.techId);
  return { techIds, techs, omittedTechs };
}

/** 确定性最大余数等比缩放算法（行序无关、每保留行至少保留 1 人、合计不超过 cap）。 */
export function scaleRowsToCap(rows: readonly ScaledRowInput[], cap = FIGHT_CAP): ScaleRowsResult {
  const safeCap = Math.max(1, Math.floor(cap));
  const rawTotal = rows.reduce((sum, r) => sum + r.qty, 0);
  if (!rows.length || rawTotal <= safeCap) {
    return {
      scaled: false,
      rawTotal,
      finalTotal: rawTotal,
      cap: safeCap,
      rows: rows.map((r) => ({ unitId: r.unitId, rawQty: r.qty, qty: r.qty })),
    };
  }

  const work = rows.map((r) => {
    const exact = (r.qty / rawTotal) * safeCap;
    const baseFloor = Math.floor(exact);
    return {
      unitId: r.unitId,
      rawQty: r.qty,
      qty: Math.max(1, baseFloor),
      rem: baseFloor >= 1 ? exact - baseFloor : -1,
    };
  });

  let sum = work.reduce((acc, w) => acc + w.qty, 0);
  if (sum < safeCap) {
    const order = [...work].sort((a, b) => {
      if (Math.abs(b.rem - a.rem) > REM_EPS) return b.rem - a.rem;
      if (b.rawQty !== a.rawQty) return b.rawQty - a.rawQty;
      return a.unitId - b.unitId;
    });
    const diff = safeCap - sum;
    for (let i = 0; i < diff && i < order.length; i++) {
      order[i]!.qty += 1;
      sum += 1;
    }
  } else if (sum > safeCap) {
    while (sum > safeCap) {
      const candidates = work.filter((w) => w.qty > 1);
      if (!candidates.length) break;
      candidates.sort((a, b) => {
        if (Math.abs(a.rem - b.rem) > REM_EPS) return a.rem - b.rem;
        if (a.rawQty !== b.rawQty) return a.rawQty - b.rawQty;
        return b.unitId - a.unitId;
      });
      candidates[0]!.qty -= 1;
      sum -= 1;
    }
  }

  const outRows: ScaledRowOutput[] = work.map((w) => ({ unitId: w.unitId, rawQty: w.rawQty, qty: w.qty }));
  return { scaled: true, rawTotal, finalTotal: sum, cap: safeCap, rows: outRows };
}

/** 顶栏单一 C2 初始侦察单位复选框视图派生（覆盖 0 侦察、Generic、黑暗时代锁、异文明与单侧跳过）。 */
export function describeStartingScoutControl(mode: 'ab' | 'single', scoutA: StartingScoutStatus, scoutB?: StartingScoutStatus): StartingScoutControlView {
  if (mode === 'single') {
    const count = Math.max(0, scoutA.count);
    return {
      disabled: !scoutA.available,
      count,
      countLabelZh: count > 0 ? `+${count}` : null,
      detailZh: count > 0 ? scoutA.unitZh : null,
      noteZh: scoutA.available ? null : (scoutA.disabledReasonZh ?? null),
      tone: scoutA.available ? 'ready' : 'disabled',
    };
  }
  const cA = Math.max(0, scoutA.count);
  const cB = Math.max(0, scoutB?.count ?? 0);
  const count = Math.max(cA, cB);
  const countLabelZh = cA > 0 && cB > 0 ? (cA === cB ? `+${cA}` : `A +${cA} / B +${cB}`) : cA > 0 ? `+${cA}` : cB > 0 ? `+${cB}` : null;
  const zhA = cA > 0 ? scoutA.unitZh : null;
  const zhB = cB > 0 ? (scoutB?.unitZh ?? null) : null;
  const detailZh = zhA && zhB ? (zhA === zhB ? zhA : `A ${zhA} / B ${zhB}`) : zhA ? `A ${zhA}` : zhB ? `B ${zhB}` : null;

  const availA = scoutA.available;
  const availB = Boolean(scoutB?.available);
  if (availA && availB) {
    return { disabled: false, count, countLabelZh, detailZh, noteZh: null, tone: 'ready' };
  }
  if (!availA && !availB) {
    const rA = scoutA.disabledReasonZh ?? '';
    const rB = scoutB?.disabledReasonZh ?? '';
    const noteZh = rA && rB ? (rA === rB ? rA : `A 方：${rA} B 方：${rB}`) : rA || rB || null;
    return { disabled: true, count, countLabelZh, detailZh, noteZh, tone: 'disabled' };
  }
  const okSide = availA ? 'A' : 'B';
  const skipSide = availA ? 'B' : 'A';
  const skipReason = (availA ? scoutB?.disabledReasonZh : scoutA.disabledReasonZh) ?? '';
  return {
    disabled: false,
    count,
    countLabelZh,
    detailZh,
    noteZh: `当前仅对 ${okSide} 方生效（${skipSide} 方跳过：${skipReason}）`,
    tone: 'partial',
  };
}

/** 切时刻、切文明或切换初始侦察开关后裁剪陈旧单侧覆写；候选回落 <= 3 种时清空 selectedUnitIds 避免死锁或误省略。 */
export function reconcileSandboxDuelOverrides<
  T extends {
    readonly selectedUnitIds?: readonly number[];
    readonly rowOrder?: readonly number[];
    readonly manualQtyByUnitId: Readonly<Record<number, string>>;
  },
>(prev: T, nextEligibleIds: ReadonlySet<number>): T {
  const nextSelected = nextEligibleIds.size > 3 ? prev.selectedUnitIds?.filter((id) => nextEligibleIds.has(id)) : undefined;
  const nextOrder = prev.rowOrder?.filter((id) => nextEligibleIds.has(id));
  const nextManual: Record<number, string> = {};
  for (const [k, v] of Object.entries(prev.manualQtyByUnitId)) {
    const uid = Number(k);
    if (nextEligibleIds.has(uid)) nextManual[uid] = v;
  }
  return {
    ...prev,
    selectedUnitIds: nextSelected && nextSelected.length > 0 ? nextSelected : undefined,
    rowOrder: nextOrder && nextOrder.length > 0 ? nextOrder : undefined,
    manualQtyByUnitId: nextManual,
  };
}
