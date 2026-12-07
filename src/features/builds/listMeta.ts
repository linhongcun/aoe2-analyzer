/** #3 收尾：#/builds 列表页的到达时间（模拟器实时算，不读开局 JSON 里手写的 target.time）与推荐文明支持情况。
 *  按需加载（含 eco/units 数据），列表首屏不变重。 */
import { civByEn } from '../../data';
import { CORE } from '../../data/core';
import { ECO as eco } from '../../data/eco';
import { getMapPhysicalModel } from '../../data/mapModels';
import { extractMapSiteDistances, isWaterDependentBuildOrder } from '../../domain/buildMapEnv';
import { simulateBuild } from '../../domain/buildSim';
import type { BuildOrder } from '../../domain/buildOrder';
import { classifyCivBuilds, missingCoreUnits, type CivBuildCatalog, type MissingCoreUnit } from '../../domain/buildFeasibility';
import type { DistanceTier } from '../../domain/mapModelTypes';
import { simSupport } from '../../domain/simSupport';
import type { Civ } from '../../domain/types';
import { AGE_ZH, mmss } from './timelineModel';
import { UPS } from './upgrades';

export interface CatalogMapEnv {
  readonly mapId: string | null;
  readonly tier: DistanceTier;
}

const AGE_KEY = ['', '', 'feudal', 'castle', 'imperial'] as const;

export interface ListMeta {
  /** 如「约 9:14 到达封建」；按对应文明、默认参数 */
  time: string;
  /** 推荐文明里加成尚未计入模拟的（英文 id） */
  unsupported: string[];
  /** 时间口径：按通用计 / 按{文明}计 */
  basis: string;
  /** 实际参与模拟的文明；不支持或通用时为 Generic */
  simCiv: string;
  /** 选定文明是否完整计入模拟；通用预览为 true */
  supported: boolean;
  /** 当前文明缺失的核心战术兵种 */
  missingUnits: MissingCoreUnit[];
}

/** 纯函数：模拟结果 → 列表文案。到封建：「约 9:14 到达封建」；多个时代：「约 10:30 封建、14:00 城堡」 */
export function timeText(ageUps: { age: keyof typeof AGE_ZH; reachAt: number }[], targetAge: number): string {
  const hit = ageUps.filter((a) => AGE_KEY.indexOf(a.age) <= targetAge && AGE_KEY.indexOf(a.age) >= 2);
  if (!hit.length) return '';
  if (hit.length === 1) return `约 ${mmss(hit[0]!.reachAt)} 到达${AGE_ZH[hit[0]!.age]}`;
  return `约 ${hit.map((a) => `${mmss(a.reachAt)} ${AGE_ZH[a.age]}`).join('、')}`;
}

const timeCache = new Map<string, string>();
const validCiv = (civ: string) => (civ && civ !== 'Generic' && civByEn(civ) ? civ : '');
const simulationCiv = (civ: string) => {
  const valid = validCiv(civ);
  return valid && simSupport(valid) ? valid : 'Generic';
};

/** 供懒加载目录判断文明加成是否已完整计入模拟。 */
export const civSimSupported = (civ: string): boolean => simSupport(civ);

export function listMeta(bo: BuildOrder, civ = 'Generic', mapEnv?: CatalogMapEnv): ListMeta {
  const valid = validCiv(civ);
  const simCiv = simulationCiv(civ);
  const model = mapEnv?.mapId ? (getMapPhysicalModel(mapEnv.mapId) ?? null) : null;
  const tier = model ? (mapEnv?.tier ?? 'typical') : 'typical';
  const envKey = model ? `${model.mapId}:${tier}` : 'generic';
  const cacheKey = `${simCiv}\0${envKey}\0${bo.id}`;
  let time = timeCache.get(cacheKey);
  if (time === undefined) {
    const siteDistances = extractMapSiteDistances(model, tier);
    const simParams = siteDistances ? { siteDistances } : undefined;
    time = timeText(simulateBuild(bo, simCiv, eco, UPS, simParams, { skipTimelineSeries: true }).ageUps, bo.target.age);
    timeCache.set(cacheKey, time);
  }
  return {
    time,
    unsupported: bo.civs.filter((c) => !simSupport(c)),
    basis: simCiv === 'Generic' ? '按通用计' : `按${civByEn(simCiv)?.zh ?? simCiv}计`,
    simCiv,
    supported: !valid || simCiv === valid,
    missingUnits: missingCoreUnits(bo, valid, CORE.unitById),
  };
}

export function classifyCatalogForCiv(civ: Pick<Civ, 'en' | 'op'>, orders: readonly BuildOrder[]): CivBuildCatalog {
  return classifyCivBuilds(civ, orders, CORE.unitById);
}

/** 目录批算：不可执行或无水体冲突开局只补元信息，不花费完整三轮模拟。 */
export function buildCatalogMeta(orders: readonly BuildOrder[], civEn = 'Generic', mapEnv?: CatalogMapEnv): Record<string, ListMeta> {
  const valid = validCiv(civEn);
  const model = mapEnv?.mapId ? (getMapPhysicalModel(mapEnv.mapId) ?? null) : null;
  const noWater = Boolean(model && !model.topology.hasWater);
  return Object.fromEntries(
    orders.map((bo) => {
      const missing = valid ? missingCoreUnits(bo, valid, CORE.unitById) : [];
      if (missing.length > 0 || (noWater && isWaterDependentBuildOrder(bo))) {
        const simCiv = simulationCiv(civEn);
        return [
          bo.id,
          {
            time: '',
            unsupported: bo.civs.filter((c) => !simSupport(c)),
            basis: simCiv === 'Generic' ? '按通用计' : `按${civByEn(simCiv)?.zh ?? simCiv}计`,
            simCiv,
            supported: !valid || simCiv === valid,
            missingUnits: missing,
          },
        ];
      }
      return [bo.id, listMeta(bo, civEn, mapEnv)];
    }),
  );
}
