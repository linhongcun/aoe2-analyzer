/** #/duel 单兵与混编共用的战场环境视图模型、高地被动动态解析、分侧散阵与 Sim2dOptions 组装器。 */
import { civByEn } from '../../../data';
import { resolveCivElevationModifiers, type CivElevationModifiersInfo } from '../../../domain/datEffects';
import type { DuelElevation, DuelEnvState, DuelStaggered, DuelTerrain } from '../../../domain/duelParams';
import type { MixedDuelInput } from '../../../domain/mixedDuelParams';
import {
  SIM2D_BATTLE_ENV_PHYSICS,
  SIM2D_MAX_PER_SIDE,
  type Sim2dElevationModifiers,
  type Sim2dElevationModifiersBySide,
  type Sim2dFallback,
  type Sim2dOptions,
} from '../../../domain/sim2d/types';
import type { Tech } from '../../../domain/types';
import type { MixedSideView } from './mixedDuel';
import type { DuelEngineKind, Sim2dFallbackNotice } from './sim2dAdapter';

export interface DuelEnvSideSpec { readonly civ: string; readonly age: number; readonly techs?: readonly Pick<Tech, 'en'>[] }

export interface DuelBattleEnvView {
  readonly elevation: DuelElevation;
  readonly terrain: DuelTerrain;
  readonly staggered: DuelStaggered;
  readonly effectiveTerrain: DuelTerrain;
  readonly effectiveStaggered: DuelStaggered;
  readonly hasAnyStaggered: boolean;
  readonly isOneVOne: boolean;
  readonly isDefault: boolean;
  readonly highSide: 'a' | 'b' | null;
  readonly lowSide: 'a' | 'b' | null;
  readonly highCivZh: string;
  readonly lowCivZh: string;
  readonly kAB: number;
  readonly kBA: number;
  readonly highMult: number;
  readonly lowMult: number;
  readonly highAtkBonus: number;
  readonly lowDefMod: number;
  readonly hasHighAtkPassive: boolean;
  readonly hasHighDefPassive: boolean;
  readonly hasAnyCivPassive: boolean;
  readonly elevationModifiers?: Sim2dElevationModifiersBySide;
  readonly shortLabel: string;
  readonly hudWatermark: string;
  readonly statusPillLabel: string | null;
  readonly barSummaryLine: string | null;
  readonly envAndMultPhrase: string;
  readonly shareEnvPhrase: string;
  readonly canvasTopHighDesktop: string;
  readonly canvasTopHighCompact: string;
  readonly canvasTopLowDesktop: string;
  readonly canvasTopLowCompact: string;
  readonly snapshotLine: string;
}

const fmtMult = (m: number) => `×${m.toFixed(2)}`;
const fmtPct = (delta: number) => `${delta >= 0 ? '+' : ''}${Math.round(delta * 100)}%`;

function toSim2dMods(info: CivElevationModifiersInfo): Sim2dElevationModifiers | undefined {
  if (!info.hasAny) return undefined;
  return {
    ...(Math.abs(info.highAttackBonus) > 1e-9 ? { highAttackBonus: info.highAttackBonus } : {}),
    ...(Math.abs(info.lowAttackBonus) > 1e-9 ? { lowAttackBonus: info.lowAttackBonus } : {}),
    ...(Math.abs(info.highDefenseMod) > 1e-9 ? { highDefenseMod: info.highDefenseMod } : {}),
    ...(Math.abs(info.lowDefenseMod) > 1e-9 ? { lowDefenseMod: info.lowDefenseMod } : {}),
  };
}

function staggeredPhrase(sf: DuelStaggered): string {
  if (sf === 'ab') return '双方散阵';
  if (sf === 'a') return 'A 散阵，B 标准阵';
  if (sf === 'b') return 'A 标准阵，B 散阵';
  return '';
}

function staggeredShort(sf: DuelStaggered): string {
  if (sf === 'ab') return '双侧散阵';
  if (sf === 'a') return '仅 A 散阵';
  if (sf === 'b') return '仅 B 散阵';
  return '';
}

export function buildDuelBattleEnvView(params: {
  readonly env: DuelEnvState;
  readonly isOneVOne: boolean;
  readonly sideA?: DuelEnvSideSpec | null;
  readonly sideB?: DuelEnvSideSpec | null;
}): DuelBattleEnvView {
  const { env, isOneVOne, sideA, sideB } = params;
  const elevation: DuelElevation = env.elevation === 'a' || env.elevation === 'b' ? env.elevation : 'flat';
  const effectiveTerrain: DuelTerrain = isOneVOne ? 'open' : env.terrain === 'chokepoint' ? 'chokepoint' : 'open';
  const effectiveStaggered: DuelStaggered =
    isOneVOne ? 'none' : env.staggered === 'a' || env.staggered === 'b' || env.staggered === 'ab' ? env.staggered : 'none';
  const hasAnyStaggered = effectiveStaggered !== 'none';
  const isDefault = elevation === 'flat' && effectiveTerrain === 'open' && !hasAnyStaggered;

  const modInfoA = sideA ? resolveCivElevationModifiers(sideA.civ, sideA.age, sideA.techs ?? []) : null;
  const modInfoB = sideB ? resolveCivElevationModifiers(sideB.civ, sideB.age, sideB.techs ?? []) : null;
  const simModA = modInfoA ? toSim2dMods(modInfoA) : undefined;
  const simModB = modInfoB ? toSim2dMods(modInfoB) : undefined;
  const elevationModifiers: Sim2dElevationModifiersBySide | undefined =
    simModA || simModB ? { ...(simModA ? { a: simModA } : {}), ...(simModB ? { b: simModB } : {}) } : undefined;

  const { ELEVATION_BASE_HIGH, ELEVATION_BASE_LOW } = SIM2D_BATTLE_ENV_PHYSICS;
  const highSide: 'a' | 'b' | null = elevation === 'a' ? 'a' : elevation === 'b' ? 'b' : null;
  const lowSide: 'a' | 'b' | null = elevation === 'a' ? 'b' : elevation === 'b' ? 'a' : null;
  const highSpec = highSide === 'a' ? sideA : highSide === 'b' ? sideB : null;
  const lowSpec = lowSide === 'a' ? sideA : lowSide === 'b' ? sideB : null;
  const highCivZh = highSpec ? (civByEn(highSpec.civ)?.zh ?? highSpec.civ) : '';
  const lowCivZh = lowSpec ? (civByEn(lowSpec.civ)?.zh ?? lowSpec.civ) : '';
  const highInfo = highSide === 'a' ? modInfoA : highSide === 'b' ? modInfoB : null;
  const lowInfo = lowSide === 'a' ? modInfoA : lowSide === 'b' ? modInfoB : null;

  const highAtkBonus = highInfo?.highAttackBonus ?? 0;
  const lowDefMod = highInfo?.lowDefenseMod ?? 0;
  const highMult = highSide ? Math.max(0, ELEVATION_BASE_HIGH + highAtkBonus + (lowInfo?.highDefenseMod ?? 0)) : 1;
  const lowMult = highSide ? Math.max(0, ELEVATION_BASE_LOW + (lowInfo?.lowAttackBonus ?? 0) + lowDefMod) : 1;
  const kAB = elevation === 'a' ? highMult : elevation === 'b' ? lowMult : 1;
  const kBA = elevation === 'b' ? highMult : elevation === 'a' ? lowMult : 1;
  const hasHighAtkPassive = highSide !== null && Math.abs(highAtkBonus) > 1e-9;
  const hasHighDefPassive = highSide !== null && Math.abs(lowDefMod) > 1e-9;
  const hasAnyCivPassive = hasHighAtkPassive || hasHighDefPassive;

  const H = highSide?.toUpperCase() ?? '';
  const L = lowSide?.toUpperCase() ?? '';
  const shortParts = [
    ...(highSide ? [`${H} 占高地`] : []),
    ...(effectiveTerrain === 'chokepoint' ? ['窄口 4.0 格'] : []),
    ...(hasAnyStaggered ? [staggeredPhrase(effectiveStaggered)] : []),
  ];
  const shortLabel = shortParts.length ? shortParts.join(' · ') : isOneVOne ? '平地' : '平地 · 标准开阔';
  const wmParts = [
    highSide ? `${H} 高地` : '平地',
    ...(effectiveTerrain === 'chokepoint' ? ['窄口'] : ['开阔']),
    ...(hasAnyStaggered ? [staggeredShort(effectiveStaggered)] : []),
  ];
  const hudWatermark = isDefault ? '开阔平地 2D' : isOneVOne && highSide ? `${H} 高地 2D` : `${wmParts.join(' · ')} 2D`;
  const statusPillLabel = isDefault
    ? null
    : hasHighAtkPassive
      ? `${highCivZh}高地 ${fmtPct(highMult - 1)}`
      : hasHighDefPassive
        ? `${highCivZh}高地 ${fmtPct(lowMult - 1)} 承伤`
        : '已生效 · 链接保留';

  const barParts = [
    ...(highSide && lowSide
      ? [`${H} 打 ${L} ${fmtMult(highMult)}${hasHighAtkPassive ? `（${highCivZh} ${fmtPct(highMult - 1)}）` : ''} · ${L} 打 ${H} ${hasHighDefPassive ? `承伤 ${fmtMult(lowMult)}（${highCivZh} ${fmtPct(lowMult - 1)}）` : fmtMult(lowMult)}`]
      : []),
    ...(effectiveTerrain === 'chokepoint' ? ['窄口 4.0 格通道限绕翼'] : []),
    ...(hasAnyStaggered ? [`${staggeredPhrase(effectiveStaggered)}（2.0× 错排抗溅射）`] : []),
  ];
  const phraseParts = [
    ...(highSide
      ? [`${H} 占高地（${hasHighAtkPassive ? `${highCivZh} ${fmtMult(highMult)} / 低打高 ${fmtMult(lowMult)}` : hasHighDefPassive ? `高打低 ${fmtMult(highMult)} / ${highCivZh}承伤 ${fmtMult(lowMult)}` : `高打低 ${fmtMult(highMult)} / 低打高 ${fmtMult(lowMult)}`}）`]
      : []),
    ...(effectiveTerrain === 'chokepoint' ? ['窄口 4.0 格'] : []),
    ...(hasAnyStaggered ? [staggeredPhrase(effectiveStaggered)] : []),
  ];
  const envAndMultPhrase = phraseParts.length ? phraseParts.join(' · ') : shortLabel;
  const shareEnvPhrase = [
    ...(highSide
      ? [hasHighAtkPassive ? `${H}高地(${highCivZh}${fmtMult(highMult)})` : hasHighDefPassive ? `${H}高地(承伤${fmtMult(lowMult)})` : `${H}高地(${fmtMult(highMult)}/${fmtMult(lowMult)})`]
      : []),
    ...(effectiveTerrain === 'chokepoint' ? ['窄口'] : []),
    ...(effectiveStaggered === 'ab' ? ['散阵'] : effectiveStaggered === 'a' ? ['A散阵'] : effectiveStaggered === 'b' ? ['B散阵'] : []),
  ].join('·');

  const canvasTopHighDesktop = !highSide
    ? ''
    : hasHighAtkPassive
      ? `${H} 占高地 · ${highCivZh} ${fmtMult(highMult)}`
      : hasHighDefPassive
        ? `${H} 占高地 · ${highCivZh}承伤 ${fmtMult(lowMult)}`
        : `${H} 占高地 · 伤 ${fmtMult(highMult)}`;
  const canvasTopHighCompact = !highSide
    ? ''
    : hasHighAtkPassive
      ? `${H}高地 ${highCivZh}${fmtMult(highMult)}`
      : hasHighDefPassive
        ? `${H}高地 承伤${fmtMult(lowMult)}`
        : `${H}高地 ${fmtMult(highMult)}`;

  return {
    elevation,
    terrain: env.terrain,
    staggered: env.staggered,
    effectiveTerrain,
    effectiveStaggered,
    hasAnyStaggered,
    isOneVOne,
    isDefault,
    highSide,
    lowSide,
    highCivZh,
    lowCivZh,
    kAB,
    kBA,
    highMult,
    lowMult,
    highAtkBonus,
    lowDefMod,
    hasHighAtkPassive,
    hasHighDefPassive,
    hasAnyCivPassive,
    elevationModifiers,
    shortLabel,
    hudWatermark,
    statusPillLabel,
    barSummaryLine: barParts.length ? barParts.join('；') : null,
    envAndMultPhrase,
    shareEnvPhrase,
    canvasTopHighDesktop,
    canvasTopHighCompact,
    canvasTopLowDesktop: lowSide ? `${L} 低地 · 伤 ${fmtMult(lowMult)}` : '',
    canvasTopLowCompact: lowSide ? `${L}低地 ${fmtMult(lowMult)}` : '',
    snapshotLine: isDefault ? '平地 · 标准开阔（默认）' : envAndMultPhrase,
  };
}

export function buildSim2dEnvOptions(
  envView: DuelBattleEnvView,
): Partial<Pick<Sim2dOptions, 'elevation' | 'elevationModifiers' | 'formationA' | 'formationB' | 'terrain'>> {
  const sf = envView.effectiveStaggered;
  const formA = sf === 'a' || sf === 'ab' ? 'staggered' : undefined;
  const formB = sf === 'b' || sf === 'ab' ? 'staggered' : undefined;
  return {
    ...(envView.elevation !== 'flat' ? { elevation: envView.elevation } : {}),
    ...(envView.elevation !== 'flat' && envView.elevationModifiers ? { elevationModifiers: envView.elevationModifiers } : {}),
    ...(formA ? { formationA: formA as 'staggered' } : {}),
    ...(formB ? { formationB: formB as 'staggered' } : {}),
    ...(envView.effectiveTerrain === 'chokepoint' ? { terrain: 'chokepoint' as const } : {}),
  };
}

const clampShareTag = (tag: string, maxLen: number) => (tag.length <= maxLen ? tag : tag.slice(0, Math.max(1, maxLen)));

export function buildDuelEnvShareNote(
  engineKind: DuelEngineKind,
  isCustomSeed: boolean,
  seed: number,
  friendlyFireOnAllies = true,
  hasModeledSplash = false,
  envView?: DuelBattleEnvView | null,
  fallbackReason?: Sim2dFallbackNotice['reason'],
  buildingTag?: string,
  hasStochasticVariance?: boolean,
): string {
  const seedText = hasStochasticVariance === false ? (isCustomSeed ? `种子#${seed}无影响` : '固定种子·结果确定') : isCustomSeed ? `弹道种子#${seed}` : '默认弹道种子';
  const ffText = hasModeledSplash ? (friendlyFireOnAllies ? '·友伤开' : '·友伤关') : '';
  if (buildingTag) {
    if (engineKind === 'sim2d') {
      const compact = buildingTag.replace(/建筑/g, '建');
      if (!envView || envView.isDefault) return `2D 混编含阵地（${clampShareTag(compact, 13)}；${seedText}${ffText}）。不含维修/进出/回血。`;
      const prefix = `2D ${envView.shareEnvPhrase.replace(/[()]/g, '')}·`;
      const tail = `·${seedText}${ffText}。无维修/回血`;
      return `${prefix}${clampShareTag(compact, Math.max(4, Math.min(13, 62 - prefix.length - tail.length)))}${tail}`;
    }
    if (engineKind === 'analytic-fallback') return `快速解析估算（${fallbackReason === 'worker-error' ? '2D 推演异常回落' : '超 120 上限回落'}；所配建筑与驻军未计入，不含友伤）。`;
    return '静态对照回落（当前建筑阵地无法交火或暂不适用 2D 仿真）；详见链接。';
  }
  if (engineKind === 'sim2d') {
    if (!envView || envView.isDefault) {
      return !isCustomSeed && !hasModeledSplash
        ? `2D 平地开阔（${seedText}）。含逐单位碰撞、前摇、弹道与目标分散，不含建筑、治疗与微操躲箭。`
        : `2D 平地开阔逐单位仿真（${seedText}${ffText}）。不含建筑、治疗与微操躲箭。`;
    }
    return `2D ${envView.shareEnvPhrase}·${seedText}${ffText}。不含建筑、治疗与微操躲箭。`;
  }
  if (engineKind === 'analytic-fallback') {
    const envNote = envView && !envView.isDefault ? `；暂不计${envView.shortLabel}` : '';
    return `快速解析估算（${fallbackReason === 'worker-error' ? '2D 后台推演超时或异常回落' : '超 2D 上限回落'}；开阔平地近似，不含友伤${envNote}）；不含建筑与治疗。`;
  }
  const envNote = envView && !envView.isDefault ? '（暂不计高地）' : '';
  return `静态对照估算${envNote}（${fallbackReason === 'worker-error' ? '2D 后台推演超时或异常回落' : '暂不适用 2D 仿真'}，忽略射程拉扯与操作）；完整参数见链接。`;
}

export function mixedRowCivElevationNotes(civ: string, age: number, selTechs: readonly Pick<Tech, 'en'>[] = []): string[] {
  const info = resolveCivElevationModifiers(civ, age, selTechs);
  if (!info.hasAny) return [];
  const out: string[] = [];
  if (info.highAttackBonus > 1e-9) {
    out.push(`高地攻击额外 +${Math.round(info.highAttackBonus * 100)}% 伤害（合计 +${Math.round((SIM2D_BATTLE_ENV_PHYSICS.ELEVATION_BASE_HIGH + info.highAttackBonus - 1) * 100)}%，2D 高地仿真生效）`);
  }
  if (info.lowDefenseMod < -1e-9) {
    out.push(`高地受击额外 -${Math.round(Math.abs(info.lowDefenseMod) * 100)}% 承伤（合计 -${Math.round((1 - (SIM2D_BATTLE_ENV_PHYSICS.ELEVATION_BASE_LOW + info.lowDefenseMod)) * 100)}%，2D 高地仿真生效）`);
  }
  return out;
}

export function buildMixedBattleEnvView(input: MixedDuelInput, view: { readonly a: MixedSideView | null; readonly b: MixedSideView | null } | null): DuelBattleEnvView {
  const sideSpec = (s: MixedDuelInput['a'], sv: MixedSideView | null | undefined): DuelEnvSideSpec | null => {
    if (!s.civ) return null;
    const selSet = new Set(s.techs);
    return { civ: s.civ, age: Number(s.age) || 4, techs: sv ? sv.techs.filter((o) => selSet.has(String(o.t.id))).map((o) => o.t) : [] };
  };
  return buildDuelBattleEnvView({
    env: {
      elevation: input.elevation ?? 'flat',
      terrain: input.terrain === 'chokepoint' ? 'chokepoint' : 'open',
      staggered: input.staggered ?? 'none',
    },
    isOneVOne: false,
    sideA: sideSpec(input.a, view?.a),
    sideB: sideSpec(input.b, view?.b),
  });
}

export function patchMixedEnvInput(
  input: MixedDuelInput,
  patch: { readonly elevation?: DuelElevation; readonly terrain?: DuelTerrain; readonly staggered?: DuelStaggered },
): MixedDuelInput {
  const next: MixedDuelInput = { ...input };
  if (patch.elevation !== undefined) {
    if (patch.elevation === 'a' || patch.elevation === 'b') next.elevation = patch.elevation;
    else delete next.elevation;
  }
  if (patch.terrain !== undefined) {
    if (patch.terrain === 'chokepoint') next.terrain = 'chokepoint';
    else delete next.terrain;
  }
  if (patch.staggered !== undefined) {
    if (patch.staggered === 'a' || patch.staggered === 'b' || patch.staggered === 'ab') next.staggered = patch.staggered;
    else delete next.staggered;
  }
  return next;
}

export function resolveMixedEnvFallbackKind(
  canCompute: boolean,
  eligibilityFallback: Sim2dFallback | null,
  workerError: string | null,
  aTotal: number,
  bTotal: number,
): 'over-unit-cap' | 'static-fallback' | null {
  if (!canCompute) return null;
  if (eligibilityFallback?.reason === 'over-unit-cap' || aTotal > SIM2D_MAX_PER_SIDE || bTotal > SIM2D_MAX_PER_SIDE) return 'over-unit-cap';
  return eligibilityFallback || workerError ? 'static-fallback' : null;
}
