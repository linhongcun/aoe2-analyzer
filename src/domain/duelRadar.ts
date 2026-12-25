/**
 * issue 2586：一键地形 / 建筑摆位敏感度雷达纯领域契约（零 React / 零 DOM / 零 CORE 依赖）。
 * 统一承载准入判定、6/9/12 情景清单、基准去重、总生命残存指数/差值、<15 pp 临界自适应精度、
 * 无显著变化守卫与窄口顺延只读文案。
 */
import type { DuelElevation, DuelEnvState, DuelStaggered, DuelTerrain } from './duelParams';
import type { Sim2dBuildingPlacement, Sim2dBuildingSummary, Sim2dSide, Sim2dSummary } from './sim2d/types';

export type RadarMode = '1' | 'n' | 'r' | 'w' | 't' | 'mix';
export type RadarScenarioGroup = 'baseline' | 'env' | 'bldg-a' | 'bldg-b';
export type RadarHighlight = 'none' | 'delta15' | 'reversal';
export type RadarFailureKind = 'timeout' | 'disengaged' | 'error';

export const RADAR_DELTA_THRESHOLD_PP = 15;

export const RADAR_COPY = {
  heading: '环境与摆位雷达',
  entryNoBldg: '以当前配置为基准，比较 6 种环境下的胜负与总生命残存。',
  entryWithBldg: (bldgCount: 3 | 6) => `以当前配置为基准，比较 6 种环境与 ${bldgCount} 种建筑摆位。`,
  scanBtn: '环境/摆位敏感度扫描',
  cancelBtn: '取消扫描',
  preparing: '正在准备推演，尚未开始扫描。',
  scanningItem: (label: string) => `正在扫描 · ${label}`,
  cancelled: '已取消扫描，当前配置未变。',
  startFailed: '无法开始扫描，请重试。',
  fallbackNotice: '当前非 2D 逐单位仿真，不计地形与摆位。',
  incompleteBaseline: '本局推演不完整，暂不能作为对照。',
  invalidatedWhileRunning: '配置已更改，已停止扫描并清除旧对照。',
  invalidatedAfterDone: '配置已更改，已清除旧对照。',
  noSignificantChange: '可对照的情景没有胜负反转，指数变化均小于 15 个百分点。',
  backToBaseline: '回到扫描前原配置',
  preparingReplay: '正在准备回放',
  replayFailed: '回放未完成，已保留上一局。',
  retryBtn: '重试',
  retryingBtn: '重试中',
  notCounted: '未计入对照',
  timeoutLabel: '超时',
  disengagedLabel: '不完整 · 脱离交战',
  errorLabel: '推演异常',
  indexNote: '总生命残存指数为 A 方生命残存率减 B 方。指数差用百分点（pp）表示，正值说明 A 方相对改善，负值说明 B 方相对改善。',
  headers: ['情景', '胜方', 'A 存活 · 生命残存率', 'B 存活 · 生命残存率', '指数差', '切换回放'] as const,
} as const;

export interface RadarTargetConfig {
  readonly env: DuelEnvState;
  readonly bldgPosA: readonly Sim2dBuildingPlacement[];
  readonly bldgPosB: readonly Sim2dBuildingPlacement[];
}

export interface RadarScenarioSpec {
  readonly id: string;
  readonly group: RadarScenarioGroup;
  readonly label: string;
  readonly detail: string;
  readonly targetConfig: RadarTargetConfig;
  readonly isOriginOnly: boolean;
  readonly isBaseline: boolean;
  readonly sameAsBaseline: boolean;
}

export interface RadarSideMetrics {
  readonly alive: number;
  readonly initial: number;
  readonly hp: number;
  readonly maxHpTotal: number;
  readonly hpPct: number | null;
}

export interface RadarChokepointDeferredNote {
  readonly side: Sim2dSide;
  readonly buildingNames: readonly string[];
  readonly message: string;
}

export interface RadarRowResult {
  readonly spec: RadarScenarioSpec;
  readonly status: 'pending' | 'scanning' | 'retrying' | 'ok' | 'failed';
  readonly failureKind?: RadarFailureKind;
  readonly winner?: Sim2dSide | 'draw';
  readonly duration?: number;
  readonly a?: RadarSideMetrics;
  readonly b?: RadarSideMetrics;
  readonly indexPp?: number | null;
  readonly deltaPp?: number | null;
  readonly highlight: RadarHighlight;
  readonly deltaText?: string;
  readonly comparable: boolean;
  readonly chokepointDeferredNotes: readonly RadarChokepointDeferredNote[];
}

export function isRadarModeSupported(mode: RadarMode): boolean {
  return mode === 'n' || mode === 'r' || mode === 'w' || mode === 't' || mode === 'mix';
}

export function canStartRadarScan(params: {
  readonly mode: RadarMode;
  readonly engineKind: string;
  readonly summary?: Pick<Sim2dSummary, 'status' | 'a' | 'b'> | null;
}): { readonly allowed: boolean; readonly reason: 'ok' | 'mode-unsupported' | 'no-result' | 'not-sim2d' | 'incomplete' } {
  if (!isRadarModeSupported(params.mode)) return { allowed: false, reason: 'mode-unsupported' };
  if (!params.summary) return { allowed: false, reason: 'no-result' };
  if (params.engineKind !== 'sim2d') return { allowed: false, reason: 'not-sim2d' };
  if (params.summary.status !== 'win' && params.summary.status !== 'draw') return { allowed: false, reason: 'incomplete' };
  return { allowed: true, reason: 'ok' };
}

export function radarEntryDescription(bldgSideCount: 0 | 1 | 2): string {
  if (bldgSideCount === 0) return RADAR_COPY.entryNoBldg;
  return RADAR_COPY.entryWithBldg(bldgSideCount === 2 ? 6 : 3);
}

export function radarConfigsEqual(x: RadarTargetConfig, y: RadarTargetConfig): boolean {
  if (x.env.elevation !== y.env.elevation || x.env.terrain !== y.env.terrain || x.env.staggered !== y.env.staggered) return false;
  if (x.bldgPosA.length !== y.bldgPosA.length || x.bldgPosB.length !== y.bldgPosB.length) return false;
  for (let i = 0; i < x.bldgPosA.length; i++) if (x.bldgPosA[i] !== y.bldgPosA[i]) return false;
  for (let i = 0; i < x.bldgPosB.length; i++) if (x.bldgPosB[i] !== y.bldgPosB[i]) return false;
  return true;
}

const PLACEMENT_LABEL: Readonly<Record<Sim2dBuildingPlacement, string>> = {
  front: '阵前抗伤',
  middle: '居中护兵',
  rear: '阵后火力',
};

export function formatRadarEnvSummary(env: DuelEnvState): string {
  const el = env.elevation === 'a' ? 'A 占高地' : env.elevation === 'b' ? 'B 占高地' : '平地';
  const tf = env.terrain === 'chokepoint' ? '窄口 4.0 格' : '开阔';
  const sf =
    env.staggered === 'ab'
      ? '双侧散阵'
      : env.staggered === 'a'
        ? '仅 A 散阵'
        : env.staggered === 'b'
          ? '仅 B 散阵'
          : '标准阵';
  return `${el} · ${tf} · ${sf}`;
}

export function formatRadarConfigDetail(cfg: RadarTargetConfig): string {
  const parts = [formatRadarEnvSummary(cfg.env)];
  if (cfg.bldgPosA.length > 0) parts.push(`A 建筑：${cfg.bldgPosA.map((p) => PLACEMENT_LABEL[p]).join(' / ')}`);
  if (cfg.bldgPosB.length > 0) parts.push(`B 建筑：${cfg.bldgPosB.map((p) => PLACEMENT_LABEL[p]).join(' / ')}`);
  return parts.join('；');
}

function makeEnv(elevation: DuelElevation, terrain: DuelTerrain, staggered: DuelStaggered): DuelEnvState {
  return { elevation, terrain, staggered };
}

/**
 * 构建完整 6 / 9 / 12 项待扫情景清单，以及非标准原局时置顶的「扫描前原配置」基准行。
 * 全字段比对等价性时仅标一个基准行且优先标准环境行，其余同参重复行标 sameAsBaseline: true。
 */
export function buildRadarScenarioPlan(baseline: RadarTargetConfig, isMixed: boolean): {
  readonly baselineRowId: string;
  readonly originRow: RadarScenarioSpec | null;
  readonly scenarios: readonly RadarScenarioSpec[];
} {
  const baseA = [...baseline.bldgPosA];
  const baseB = [...baseline.bldgPosB];
  const hasA = isMixed && baseA.length > 0;
  const hasB = isMixed && baseB.length > 0;

  const rawScenarios: Omit<RadarScenarioSpec, 'isBaseline' | 'sameAsBaseline'>[] = [
    { id: 'std-flat', group: 'env', label: '平地开阔', detail: '平地 · 开阔 · 标准阵', targetConfig: { env: makeEnv('flat', 'open', 'none'), bldgPosA: baseA, bldgPosB: baseB }, isOriginOnly: false },
    { id: 'std-el-a', group: 'env', label: 'A 占高地', detail: 'A 占高地 · 开阔 · 标准阵', targetConfig: { env: makeEnv('a', 'open', 'none'), bldgPosA: baseA, bldgPosB: baseB }, isOriginOnly: false },
    { id: 'std-el-b', group: 'env', label: 'B 占高地', detail: 'B 占高地 · 开阔 · 标准阵', targetConfig: { env: makeEnv('b', 'open', 'none'), bldgPosA: baseA, bldgPosB: baseB }, isOriginOnly: false },
    { id: 'std-choke', group: 'env', label: '窄口 4.0 格', detail: '平地 · 窄口 4.0 格 · 标准阵', targetConfig: { env: makeEnv('flat', 'chokepoint', 'none'), bldgPosA: baseA, bldgPosB: baseB }, isOriginOnly: false },
    { id: 'std-sf-a', group: 'env', label: '仅 A 散阵', detail: '平地 · 开阔 · A 散阵，B 标准阵', targetConfig: { env: makeEnv('flat', 'open', 'a'), bldgPosA: baseA, bldgPosB: baseB }, isOriginOnly: false },
    { id: 'std-sf-b', group: 'env', label: '仅 B 散阵', detail: '平地 · 开阔 · A 标准阵，B 散阵', targetConfig: { env: makeEnv('flat', 'open', 'b'), bldgPosA: baseA, bldgPosB: baseB }, isOriginOnly: false },
  ];

  const placements: readonly Sim2dBuildingPlacement[] = ['front', 'middle', 'rear'];
  if (hasA) {
    for (const pos of placements) {
      rawScenarios.push({
        id: `bldg-a-${pos}`,
        group: 'bldg-a',
        label: PLACEMENT_LABEL[pos],
        detail: `锁住当前环境，仅调 A 建筑为${PLACEMENT_LABEL[pos]}`,
        targetConfig: { env: baseline.env, bldgPosA: baseA.map(() => pos), bldgPosB: baseB },
        isOriginOnly: false,
      });
    }
  }
  if (hasB) {
    for (const pos of placements) {
      rawScenarios.push({
        id: `bldg-b-${pos}`,
        group: 'bldg-b',
        label: PLACEMENT_LABEL[pos],
        detail: `锁住当前环境，仅调 B 建筑为${PLACEMENT_LABEL[pos]}`,
        targetConfig: { env: baseline.env, bldgPosA: baseA, bldgPosB: baseB.map(() => pos) },
        isOriginOnly: false,
      });
    }
  }

  let baselineRowId: string | null = null;
  for (const s of rawScenarios) {
    if (s.group === 'env' && radarConfigsEqual(s.targetConfig, baseline)) {
      baselineRowId = s.id;
      break;
    }
  }
  if (baselineRowId === null) {
    for (const s of rawScenarios) {
      if (radarConfigsEqual(s.targetConfig, baseline)) {
        baselineRowId = s.id;
        break;
      }
    }
  }

  const originRow: RadarScenarioSpec | null =
    baselineRowId === null
      ? {
          id: 'baseline-origin',
          group: 'baseline',
          label: '扫描前原配置',
          detail: formatRadarConfigDetail(baseline),
          targetConfig: { env: baseline.env, bldgPosA: baseA, bldgPosB: baseB },
          isOriginOnly: true,
          isBaseline: true,
          sameAsBaseline: false,
        }
      : null;

  const finalBaselineId = baselineRowId ?? 'baseline-origin';
  const scenarios: RadarScenarioSpec[] = rawScenarios.map((s) => {
    const isMatch = radarConfigsEqual(s.targetConfig, baseline);
    const isBaseline = s.id === finalBaselineId;
    return { ...s, isBaseline, sameAsBaseline: isMatch && !isBaseline };
  });

  return { baselineRowId: finalBaselineId, originRow, scenarios };
}

export function extractRadarSideMetrics(sideSummary: Sim2dSummary['a']): RadarSideMetrics {
  const { alive, initial, hp, maxHpTotal } = sideSummary.total;
  const hpPct = maxHpTotal > 0 && Number.isFinite(hp) && Number.isFinite(maxHpTotal) ? (hp / maxHpTotal) * 100 : null;
  return { alive, initial, hp, maxHpTotal, hpPct };
}

/** 单侧生命残存百分比：严格避免 -0.0 与 NaN。 */
export function formatRadarHpPct(pct: number | null): string {
  if (pct === null || !Number.isFinite(pct)) return '—';
  const clean = Math.abs(pct) < 0.05 ? 0 : pct;
  return `${clean.toFixed(1)}%`;
}

/**
 * 格式化指数差（百分点 pp）：
 * - 常规保留 1 位小数，|v| < 0.05 去负号归 0.0 pp；
 * - 仅当原始 |deltaPp| < 15 且 1 位舍入达到 15 时提升至 2/3 位小数，
 *   仍舍入到 15.000 时输出 `<+15 pp` / `>-15 pp`，绝不以 highlight !== 'delta15' 作守卫。
 */
export function formatRadarDeltaPp(deltaPp: number | null | undefined): string {
  if (deltaPp === null || deltaPp === undefined || !Number.isFinite(deltaPp)) return '—';
  const abs = Math.abs(deltaPp);
  if (abs < 0.05) return '0.0 pp';
  const sign = deltaPp > 0 ? '+' : '-';
  if (abs < RADAR_DELTA_THRESHOLD_PP && Number(abs.toFixed(1)) >= RADAR_DELTA_THRESHOLD_PP) {
    for (const digits of [2, 3] as const) {
      if (Number(abs.toFixed(digits)) < RADAR_DELTA_THRESHOLD_PP) {
        return `${sign}${abs.toFixed(digits)} pp`;
      }
    }
    return deltaPp > 0 ? '<+15 pp' : '>-15 pp';
  }
  return `${sign}${abs.toFixed(1)} pp`;
}

export function extractChokepointDeferredNotes(summary: Pick<Sim2dSummary, 'a' | 'b'>): RadarChokepointDeferredNote[] {
  const out: RadarChokepointDeferredNote[] = [];
  for (const [side, sideSummary] of [['a', summary.a], ['b', summary.b]] as const) {
    const blds: readonly Sim2dBuildingSummary[] | undefined = sideSummary.buildings;
    if (!blds?.length) continue;
    const names = blds.filter((b) => b.chokepointDeferred === true).map((b) => b.name);
    if (!names.length) continue;
    const sideLabel = side === 'a' ? 'A' : 'B';
    const joined = Array.from(new Set(names)).join('、');
    out.push({
      side,
      buildingNames: names,
      message: `${sideLabel}方阵前${joined}在窄口挡住近战通道，已顺延至近战后方。配置仍为阵前抗伤。`,
    });
  }
  return out;
}

export function computeRadarHighlight(
  baseWinner: Sim2dSide | 'draw' | undefined,
  winner: Sim2dSide | 'draw' | undefined,
  deltaPp: number | null,
): RadarHighlight {
  if ((baseWinner === 'a' && winner === 'b') || (baseWinner === 'b' && winner === 'a')) {
    return 'reversal';
  }
  if (deltaPp !== null && Number.isFinite(deltaPp) && Math.abs(deltaPp) >= RADAR_DELTA_THRESHOLD_PP) {
    return 'delta15';
  }
  return 'none';
}

export function evaluateRadarRow(
  spec: RadarScenarioSpec,
  summary: Sim2dSummary,
  baselineWinner: Sim2dSide | 'draw' | undefined,
  baselineIndexPp: number | null,
): RadarRowResult {
  const deferred = extractChokepointDeferredNotes(summary);
  if (summary.status === 'timeout') {
    return { spec, status: 'failed', failureKind: 'timeout', highlight: 'none', comparable: false, chokepointDeferredNotes: deferred };
  }
  if (summary.status === 'disengaged') {
    return { spec, status: 'failed', failureKind: 'disengaged', highlight: 'none', comparable: false, chokepointDeferredNotes: deferred };
  }
  const a = extractRadarSideMetrics(summary.a);
  const b = extractRadarSideMetrics(summary.b);
  const indexPp = a.hpPct !== null && b.hpPct !== null ? a.hpPct - b.hpPct : null;
  const winner: Sim2dSide | 'draw' | undefined = summary.winner ?? (summary.status === 'draw' ? 'draw' : undefined);
  const comparable = !spec.isBaseline && indexPp !== null && baselineIndexPp !== null && winner !== undefined;
  const deltaPp = spec.isBaseline ? 0 : comparable ? indexPp! - baselineIndexPp! : null;
  const highlight = spec.isBaseline ? 'none' : computeRadarHighlight(baselineWinner, winner, deltaPp);
  return {
    spec,
    status: 'ok',
    ...(winner !== undefined ? { winner } : {}),
    duration: summary.duration,
    a,
    b,
    indexPp,
    deltaPp,
    highlight,
    deltaText: spec.isBaseline ? '基准' : formatRadarDeltaPp(deltaPp),
    comparable: indexPp !== null && winner !== undefined && baselineIndexPp !== null,
    chokepointDeferredNotes: deferred,
  };
}

export function summarizeRadarChanges(rows: readonly RadarRowResult[]): {
  readonly comparableCount: number;
  readonly totalScenarios: number;
  readonly comparableNonBaseCount: number;
  readonly hasSignificantChange: boolean;
  readonly showNoSignificantNote: boolean;
} {
  let comparableCount = 0;
  let comparableNonBaseCount = 0;
  let hasSignificantChange = false;
  for (const r of rows) {
    if (r.spec.isOriginOnly) continue;
    if (r.status === 'ok' && r.comparable) {
      comparableCount++;
      if (!r.spec.isBaseline && !r.spec.sameAsBaseline) {
        comparableNonBaseCount++;
        if (r.highlight === 'reversal' || r.highlight === 'delta15') {
          hasSignificantChange = true;
        }
      }
    }
  }
  const totalScenarios = rows.filter((r) => !r.spec.isOriginOnly).length;
  return {
    comparableCount,
    totalScenarios,
    comparableNonBaseCount,
    hasSignificantChange,
    showNoSignificantNote: comparableNonBaseCount >= 1 && !hasSignificantChange,
  };
}
