/**
 * 1v1 地图物理工作台格式化、口径微标映射、深链安全守卫与破墙展示筛选（issue 1867）。
 * 零 React，与 mapWorkbenchViewModel.ts 协同确保单文件严格 <= 420 行。
 */
import type { Core } from '../../data';
import { encodeConstruction } from '../../domain/construction';
import type { BreachLedgerResult, DefenderWallCaveat, ForwardDropLedgerResult, RelicControlLedgerResult } from '../../domain/mapAnalysis';
import type { DistanceTier, MapPhysicalModel, ProvenanceKind } from '../../domain/mapModel';
import { encodeRelicIncome } from '../../domain/relicIncome';
import { encodeSiege } from '../../domain/siege';
import type { Cost } from '../../domain/types';
import type { MapAnalysisAge } from './mapWorkbenchContract';

export interface DedupedDefenderCaveat {
  readonly key: string;
  readonly targetBuildingId: number;
  readonly targetLabel: string;
  readonly caveat: DefenderWallCaveat;
}

export type BreachRowKind = 'supported' | 'petard' | 'mangonel_unsupported' | 'mangonel_unavailable' | 'rocket_cart';

export interface BreachDisplayRow {
  readonly unitId: number;
  readonly unitZh: string;
  readonly kind: BreachRowKind;
  readonly wall: BreachLedgerResult;
  readonly gate: BreachLedgerResult | null;
}

export interface ProvenanceBadgeMeta {
  readonly label: string;
  readonly tone: 'good' | 'link' | 'warn';
  readonly icon: 'database' | 'map' | 'triangle-alert';
}

export const PROVENANCE_KIND_META: Readonly<Record<string, ProvenanceBadgeMeta>> = {
  dat_fixed: { label: '.dat 实算', tone: 'good', icon: 'database' },
  rms_script_bound: { label: 'RMS 区间模型', tone: 'link', icon: 'map' },
  modeled_estimate: { label: '待客户端校准项', tone: 'warn', icon: 'triangle-alert' },
  unknown: { label: '未采样未知项', tone: 'warn', icon: 'triangle-alert' },
  seed_measured: { label: '客户端种子采样', tone: 'good', icon: 'database' },
};

export function getProvenanceBadgeMeta(kind: ProvenanceKind | string): ProvenanceBadgeMeta {
  return PROVENANCE_KIND_META[kind] ?? PROVENANCE_KIND_META.unknown!;
}

const RES_ORDER: readonly (readonly [keyof Cost, string])[] = [
  ['Food', '食'],
  ['Wood', '木'],
  ['Gold', '金'],
  ['Stone', '石'],
];

export function formatNumber(value: number, maxDecimals = 2): string {
  const factor = 10 ** maxDecimals;
  const rounded = Math.round(value * factor) / factor;
  const normalized = Object.is(rounded, -0) ? 0 : rounded;
  return normalized.toLocaleString('zh-CN', { maximumFractionDigits: maxDecimals });
}

export function formatSignedTiles(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  const normalized = Object.is(rounded, -0) ? 0 : rounded;
  const sign = normalized > 0 ? '+' : '';
  return `${sign}${normalized.toLocaleString('zh-CN', { maximumFractionDigits: 1 })} 格`;
}

export function formatCostCompact(cost: Cost | null | undefined): string {
  if (!cost) return '—';
  const parts: string[] = [];
  for (const [key, zh] of RES_ORDER) {
    const val = cost[key];
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
      parts.push(`${formatNumber(val, 1)} ${zh}`);
    }
  }
  return parts.length ? parts.join(' / ') : '—';
}

export function costsDiffer(a: Cost | null | undefined, b: Cost | null | undefined): boolean {
  if (!a || !b) return false;
  return RES_ORDER.some(([key]) => Math.abs((a[key] ?? 0) - (b[key] ?? 0)) > 1e-6);
}

export function formatSeedLabel(seed: DistanceTier): string {
  return seed === 'min' ? '偏近' : seed === 'max' ? '偏远' : '典型';
}

/** 扫描模型全部已登记 provenance，判断是否含待客户端校准或未知项（有任一即须同屏常显警示微标） */
export function hasPendingCalibration(model: MapPhysicalModel): boolean {
  const kinds: ProvenanceKind[] = [
    model.topology.dimensionsProvenance.kind,
    model.topology.waterProvenance.kind,
    model.topology.wallThicknessProvenance.kind,
    model.topology.scriptWallRadiusTiles.provenance.kind,
    model.topology.backForestCuttableProvenance.kind,
    model.topology.wallForestClosureRatio.provenance.kind,
    model.topology.gatePlacement.provenance.kind,
    model.topology.backForestCutDepthTiles.provenance.kind,
    model.startingAssets.provenance.kind,
    model.zones.inside.wood.woodTotal.provenance.kind,
    model.zones.center.relicProvenance.kind,
  ];
  for (const metric of Object.values(model.distances)) kinds.push(metric.provenance.kind);
  return kinds.some((k) => k === 'modeled_estimate' || k === 'unknown');
}

/** 按 (targetBuildingId, caveat.kind, caveat.techId ?? 0) 去重守方墙血警示（闭环 R2 P2-3） */
export function dedupeDefenderCaveats(rows: readonly BreachLedgerResult[], buildingById?: Core['buildingById']): readonly DedupedDefenderCaveat[] {
  const seen = new Set<string>();
  const out: DedupedDefenderCaveat[] = [];
  for (const row of rows) {
    const targetLabel =
      row.targetBuildingId === 117
        ? '石墙'
        : row.targetBuildingId === 487
          ? '城门'
          : (buildingById?.[row.targetBuildingId]?.zh ?? `建筑 ${row.targetBuildingId}`);
    for (const caveat of row.defenderCaveats) {
      const key = `${row.targetBuildingId}:${caveat.kind}:${caveat.techId ?? 0}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ key, targetBuildingId: row.targetBuildingId, targetLabel, caveat });
    }
  }
  return out;
}

export function buildSafeConstructionLink(result: ForwardDropLedgerResult): string | null {
  if ((result.status !== 'ok' && result.status !== 'unknown_travel') || !result.constructionConfig) return null;
  return `/construction?${encodeConstruction(result.constructionConfig)}`;
}

export function buildSafeSiegeLink(row: BreachLedgerResult | null): string | null {
  if (!row || !row.siegeToolSupported || !row.siegeConfig) return null;
  return `/siege?${encodeSiege(row.siegeConfig)}`;
}

export function buildSafeRelicLink(result: RelicControlLedgerResult | null): string | null {
  if (!result || result.status === 'invalid') return null;
  return `/relic-income?${encodeRelicIncome(result.relicIncomeConfig)}`;
}

const RAM_LINE = [548, 422, 1258] as const;
const ELEPHANT_LINE = [1746, 1744] as const;
const EXTRA_SUPPORTED_IDS = [36, 331, 1942] as const;

export function selectDisplayBreachRows(
  wallRows: readonly BreachLedgerResult[],
  gateRows: readonly BreachLedgerResult[],
  age: MapAnalysisAge,
  unitById: Core['unitById'],
): readonly BreachDisplayRow[] {
  const wallMap = new Map(wallRows.map((row) => [row.unitId, row]));
  const gateMap = new Map(gateRows.map((row) => [row.unitId, row]));
  const out: BreachDisplayRow[] = [];
  const pushRow = (unitId: number, kind: BreachRowKind) => {
    const wall = wallMap.get(unitId);
    if (!wall) return;
    out.push({ unitId, unitZh: unitById[unitId]?.zh ?? String(unitId), kind, wall, gate: gateMap.get(unitId) ?? null });
  };
  for (const line of [RAM_LINE, ELEPHANT_LINE] as const) {
    const top = line.find((id) => wallMap.get(id)?.breachStatus === 'supported');
    if (top !== undefined) pushRow(top, 'supported');
  }
  for (const id of EXTRA_SUPPORTED_IDS) {
    if (wallMap.get(id)?.breachStatus === 'supported') pushRow(id, 'supported');
  }
  if (age >= 3) {
    const petard = wallMap.get(440);
    if (petard && petard.breachStatus !== 'unavailable') pushRow(440, 'petard');
    const mangonel = wallMap.get(280);
    if (mangonel) {
      if (mangonel.breachStatus === 'unavailable') {
        pushRow(280, 'mangonel_unavailable');
        const rocket = wallMap.get(1904);
        if (rocket && rocket.breachStatus === 'unsupported') pushRow(1904, 'rocket_cart');
      } else if (mangonel.breachStatus === 'unsupported') {
        pushRow(280, 'mangonel_unsupported');
      }
    }
  }
  return out;
}
