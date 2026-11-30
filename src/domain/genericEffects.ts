/**
 * 通用/限定文明隐藏科技（.dat 中 Civ=-1 自动科技：时代自动触发、限定文明区域解锁与组合触发）。
 * 从 effects.ts 拆分保持单文件规模与单一事实来源（Issue 1583）。
 */
import { DAT, idPred, toEffects, type DatGenericReqMarker } from './datEffects';
import { keepsRankSource, type RankProbe } from './rankSource';
import type { Effect } from './types';

const EMPTY_FX: readonly Effect[] = [];

/**
 * .dat 中 Civ=-1 的自动科技：时代触发（req 为空，如 Tracking、城墙随时代加血、侦察骑兵/萨金特卫兵随时代强化）、
 * 限定文明区域解锁触发（civs 非空，如鹰斥候城堡时代 387）与组合触发（如 Arrowslits + Keep 再 +1、Thalassocracy + 箭术系作用于港口）。
 * req 中与目标同名的科技视为已满足（建筑/单位本身就是该升级的产物，例如 Keep）；
 * 带 reqMarkers 时按 Genie n-of-m 语义允许对应文明+建筑的隐藏激活标记与 req 同级抵扣前置（fail-closed，防重计与防零前置触发）。
 */
export interface GenericFx {
  tech: number;
  name: string;
  age: number;
  req: string[];
  civs?: readonly string[];
  reqMarkers?: readonly DatGenericReqMarker[];
  pred: (x: { id: number }) => boolean;
  fx: Effect[];
  b: boolean;
}

export const GENERIC_FX: GenericFx[] = DAT.generic.flatMap((g) =>
  g.rules
    .map((r) => ({
      tech: g.tech,
      name: g.name,
      age: g.age,
      req: g.req,
      ...(g.civs ? { civs: g.civs } : {}),
      ...(g.reqMarkers ? { reqMarkers: g.reqMarkers } : {}),
      pred: idPred(r.t),
      fx: toEffects(r.fx),
      b: !!r.b,
    }))
    .filter((x) => x.fx.length),
);

/** 升级线：拥有该建筑/单位即意味着已研究这些升级 */
const IMPLIED: Record<string, string[]> = {
  Keep: ['Guard Tower', 'Keep'],
  'Guard Tower': ['Guard Tower'],
  'Fortified Wall': ['Fortified Wall'],
  'Bombard Tower': ['Bombard Tower'],
  Harbor: ['Thalassocracy', 'Harbor'],
};

function genericReqSatisfied(
  g: Pick<GenericFx, 'req' | 'reqMarkers'>,
  x: { id: number; en: string },
  isBld: boolean,
  age: number,
  imp: readonly string[],
  has: (tech: string) => boolean,
  civ?: string,
): boolean {
  const need = g.req.length;
  if (need === 0) return true;
  let satisfied = 0;
  for (const r of g.req) {
    if (imp.includes(r) || has(r)) satisfied++;
  }
  if (satisfied >= need) return true;
  if (!isBld || civ === undefined || !g.reqMarkers?.length) return false;
  // Fail-closed：至少须由常规 req（已研究或实体隐含）命中 1 项，防止仅凭建筑激活标记在零前置下提前触发
  if (satisfied === 0) return false;
  let seenTechs: Set<number> | null = null;
  for (const m of g.reqMarkers) {
    if (age < m.age || !m.civs.includes(civ) || !m.buildings.includes(x.id)) continue;
    if (seenTechs?.has(m.tech)) continue;
    (seenTechs ??= new Set()).add(m.tech);
    satisfied++;
    if (satisfied >= need) return true;
  }
  return false;
}

/** 返回组合隐藏规则中尚未由实体自身隐含的剩余科技前置（供建筑模拟器与满科技对照共享 IMPLIED 单一事实来源） */
export function genericBuildingTriggerReqs(g: Pick<GenericFx, 'req'>, x: { en: string }): string[] {
  const imp = IMPLIED[x.en] ?? [x.en];
  return g.req.filter((r) => !imp.includes(r));
}

/** 在给定时代、已选科技与文明下，对某单位/建筑生效的通用/限定文明隐藏效果条目；有 civs 或 reqMarkers 限制且未传入文明时 fail-closed 不匹配 */
export function matchingGenericFx(x: { id: number; en: string }, isBld: boolean, age: number, has: (tech: string) => boolean, civ?: string): GenericFx[] {
  const imp = IMPLIED[x.en] ?? [x.en];
  return GENERIC_FX.filter(
    (g) =>
      g.b === isBld &&
      age >= g.age &&
      (!g.civs || (civ !== undefined && g.civs.includes(civ))) &&
      g.pred(x) &&
      genericReqSatisfied(g, x, isBld, age, imp, has, civ),
  );
}

/** 在给定时代、已选科技与文明下，对某单位/建筑生效的通用/限定文明隐藏效果 */
export function genericFx(x: { id: number; en: string }, isBld: boolean, age: number, has: (tech: string) => boolean, civ?: string): Effect[] {
  return matchingGenericFx(x, isBld, age, has, civ).flatMap((g) => g.fx);
}

/** 仅返回在精确时代 age 触发且无科技前置（req 为空）的通用/限定文明自动升级效果（issue 1517） */
export function ageAutoGenericFx(x: { id: number; en: string }, isBld: boolean, age: number, civ?: string, probe?: RankProbe): readonly Effect[] {
  let out: Effect[] | null = null;
  for (const g of GENERIC_FX) {
    if (g.b !== isBld || g.req.length !== 0 || g.age !== age) continue;
    if (g.civs && (civ === undefined || !g.civs.includes(civ))) continue;
    if (!g.pred(x)) continue;
    if (
      probe &&
      g.civs?.length &&
      !g.reqMarkers?.length &&
      !keepsRankSource(
        probe,
        {
          key: `regional:${g.tech}`,
          kind: 'regional',
          note: '地区单位升时代强化',
          stepAge: age,
        },
        g.fx,
      )
    )
      continue;
    (out ??= []).push(...g.fx);
  }
  return out ?? EMPTY_FX;
}

/** 仅返回带科技前置（req 非空）且时代 <= age 的组合隐藏效果（issue 1517） */
export function conditionalGenericFx(
  x: { id: number; en: string },
  isBld: boolean,
  age: number,
  has: (tech: string) => boolean,
  civ?: string,
): readonly Effect[] {
  let out: Effect[] | null = null;
  let imp: string[] | null = null;
  for (const g of GENERIC_FX) {
    if (g.b !== isBld || g.req.length === 0 || age < g.age) continue;
    if (g.civs && (civ === undefined || !g.civs.includes(civ))) continue;
    if (!g.pred(x)) continue;
    imp ??= IMPLIED[x.en] ?? [x.en];
    if (genericReqSatisfied(g, x, isBld, age, imp, has, civ)) (out ??= []).push(...g.fx);
  }
  return out ?? EMPTY_FX;
}
