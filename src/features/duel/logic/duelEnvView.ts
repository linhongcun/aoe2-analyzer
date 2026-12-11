/**
 * issue 2047：#/duel 单兵与混编共用的战场环境视图模型、高地被动动态解析、五处同源文案与 Sim2dOptions 组装器。
 * 严禁硬编码文明名；所有高地攻防修饰均从 datEffects.resolveCivElevationModifiers 读取。
 */
import { civByEn } from '../../../data';
import { resolveCivElevationModifiers, type CivElevationModifiersInfo } from '../../../domain/datEffects';
import type { DuelElevation, DuelEnvState, DuelTerrainFormation } from '../../../domain/duelParams';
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

export interface DuelEnvSideSpec {
  readonly civ: string;
  readonly age: number;
  readonly techs?: readonly Pick<Tech, 'en'>[];
}

export interface DuelBattleEnvView {
  readonly elevation: DuelElevation;
  readonly terrainFormation: DuelTerrainFormation;
  readonly effectiveTf: DuelTerrainFormation;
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

export function buildDuelBattleEnvView(params: {
  readonly env: DuelEnvState;
  readonly isOneVOne: boolean;
  readonly sideA?: DuelEnvSideSpec | null;
  readonly sideB?: DuelEnvSideSpec | null;
}): DuelBattleEnvView {
  const { env, isOneVOne, sideA, sideB } = params;
  const elevation: DuelElevation = env.elevation === 'a' || env.elevation === 'b' ? env.elevation : 'flat';
  const effectiveTf: DuelTerrainFormation = isOneVOne ? 'open' : env.terrainFormation;
  const isDefault = elevation === 'flat' && effectiveTf === 'open';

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

  const shortParts: string[] = [];
  if (highSide) shortParts.push(`${highSide.toUpperCase()} 占高地`);
  if (effectiveTf === 'staggered') shortParts.push('散阵');
  else if (effectiveTf === 'chokepoint') shortParts.push('窄口隘口');
  const shortLabel = shortParts.length ? shortParts.join(' · ') : isOneVOne ? '平地' : '平地 · 标准开阔';

  let hudWatermark = '开阔平地 2D';
  if (!isDefault) {
    if (isOneVOne && highSide) {
      hudWatermark = `${highSide.toUpperCase()} 高地 2D`;
    } else {
      const eleTag = highSide ? `${highSide.toUpperCase()} 高地` : '平地';
      const tfTag = effectiveTf === 'staggered' ? '散阵' : effectiveTf === 'chokepoint' ? '窄口' : '开阔';
      hudWatermark = `${eleTag} · ${tfTag} 2D`;
    }
  }

  let statusPillLabel: string | null = null;
  if (!isDefault) {
    if (hasHighAtkPassive) statusPillLabel = `${highCivZh}高地 ${fmtPct(highMult - 1)}`;
    else if (hasHighDefPassive) statusPillLabel = `${highCivZh}高地 ${fmtPct(lowMult - 1)} 承伤`;
    else statusPillLabel = '已生效 · 链接保留';
  }

  const barParts: string[] = [];
  if (highSide && lowSide) {
    const H = highSide.toUpperCase();
    const L = lowSide.toUpperCase();
    const highSeg = hasHighAtkPassive
      ? `${H} 打 ${L} ${fmtMult(highMult)}（${highCivZh} ${fmtPct(highMult - 1)}）`
      : `${H} 打 ${L} ${fmtMult(highMult)}`;
    const lowSeg = hasHighDefPassive
      ? `${L} 打 ${H} 承伤 ${fmtMult(lowMult)}（${highCivZh} ${fmtPct(lowMult - 1)}）`
      : `${L} 打 ${H} ${fmtMult(lowMult)}`;
    barParts.push(`${highSeg} · ${lowSeg}`);
  }
  if (effectiveTf === 'staggered') barParts.push('散阵 2.0× 错排抗溅射');
  else if (effectiveTf === 'chokepoint') barParts.push('窄口 4.0 格通道限绕翼');
  const barSummaryLine = barParts.length ? barParts.join('；') : null;

  const phraseParts: string[] = [];
  if (highSide) {
    const H = highSide.toUpperCase();
    const detail = hasHighAtkPassive
      ? `${highCivZh} ${fmtMult(highMult)} / 低打高 ${fmtMult(lowMult)}`
      : hasHighDefPassive
        ? `高打低 ${fmtMult(highMult)} / ${highCivZh}承伤 ${fmtMult(lowMult)}`
        : `高打低 ${fmtMult(highMult)} / 低打高 ${fmtMult(lowMult)}`;
    phraseParts.push(`${H} 占高地（${detail}）`);
  }
  if (effectiveTf === 'staggered') phraseParts.push('散阵 2.0×');
  else if (effectiveTf === 'chokepoint') phraseParts.push('窄口 4.0 格');
  const envAndMultPhrase = phraseParts.length ? phraseParts.join(' · ') : shortLabel;

  const shareParts: string[] = [];
  if (highSide) {
    const H = highSide.toUpperCase();
    const tag = hasHighAtkPassive
      ? `${H}高地(${highCivZh}${fmtMult(highMult)})`
      : hasHighDefPassive
        ? `${H}高地(承伤${fmtMult(lowMult)})`
        : `${H}高地(${fmtMult(highMult)}/${fmtMult(lowMult)})`;
    shareParts.push(tag);
  }
  if (effectiveTf === 'staggered') shareParts.push('散阵');
  else if (effectiveTf === 'chokepoint') shareParts.push('窄口');
  const shareEnvPhrase = shareParts.join('·');

  let canvasTopHighDesktop = '';
  let canvasTopHighCompact = '';
  let canvasTopLowDesktop = '';
  let canvasTopLowCompact = '';
  if (highSide && lowSide) {
    const H = highSide.toUpperCase();
    const L = lowSide.toUpperCase();
    if (hasHighAtkPassive) {
      canvasTopHighDesktop = `${H} 占高地 · ${highCivZh} ${fmtMult(highMult)}`;
      canvasTopHighCompact = `${H}高地 ${highCivZh}${fmtMult(highMult)}`;
    } else if (hasHighDefPassive) {
      canvasTopHighDesktop = `${H} 占高地 · ${highCivZh}承伤 ${fmtMult(lowMult)}`;
      canvasTopHighCompact = `${H}高地 承伤${fmtMult(lowMult)}`;
    } else {
      canvasTopHighDesktop = `${H} 占高地 · 伤 ${fmtMult(highMult)}`;
      canvasTopHighCompact = `${H}高地 ${fmtMult(highMult)}`;
    }
    canvasTopLowDesktop = `${L} 低地 · 伤 ${fmtMult(lowMult)}`;
    canvasTopLowCompact = `${L}低地 ${fmtMult(lowMult)}`;
  }

  const snapshotLine = isDefault ? '平地 · 标准开阔（默认）' : envAndMultPhrase;

  return {
    elevation,
    terrainFormation: env.terrainFormation,
    effectiveTf,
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
    barSummaryLine,
    envAndMultPhrase,
    shareEnvPhrase,
    canvasTopHighDesktop,
    canvasTopHighCompact,
    canvasTopLowDesktop,
    canvasTopLowCompact,
    snapshotLine,
  };
}

/** 构造可展开写入 Sim2dOptions 的纯数据战场环境字段（默认平地开阔返回空对象，保零漂移）。 */
export function buildSim2dEnvOptions(envView: DuelBattleEnvView): Partial<Pick<Sim2dOptions, 'elevation' | 'elevationModifiers' | 'formation' | 'terrain'>> {
  return {
    ...(envView.elevation !== 'flat' ? { elevation: envView.elevation } : {}),
    ...(envView.elevation !== 'flat' && envView.elevationModifiers ? { elevationModifiers: envView.elevationModifiers } : {}),
    ...(envView.effectiveTf === 'staggered' ? { formation: 'staggered' as const } : {}),
    ...(envView.effectiveTf === 'chokepoint' ? { terrain: 'chokepoint' as const } : {}),
  };
}

const clampShareTag = (tag: string, maxLen: number): string => (tag.length <= maxLen ? tag : tag.slice(0, Math.max(1, maxLen)));

/**
 * 1200x630 分享图底注（默认态与非默认态均严格 <= 62 字，适配 ShareImage.tsx max=1080px / min 14px 零裁切）。
 */
export function buildDuelEnvShareNote(
  engineKind: DuelEngineKind,
  isCustomSeed: boolean,
  seed: number,
  friendlyFireOnAllies = true,
  hasModeledSplash = false,
  envView?: DuelBattleEnvView | null,
  fallbackReason?: Sim2dFallbackNotice['reason'],
  buildingTag?: string,
): string {
  if (buildingTag) {
    if (engineKind === 'sim2d') {
      const seedText = isCustomSeed ? `#${seed}` : '固定布阵';
      const ffText = hasModeledSplash ? (friendlyFireOnAllies ? '；含友伤' : '；已关友伤') : '';
      if (!envView || envView.isDefault) {
        const tag = clampShareTag(buildingTag, 14);
        return `2D 混编含阵地（${tag}；${seedText}${ffText}）；不含维修/进出/回血。`;
      }
      const fixedTail = `；${seedText}${ffText}）；不含维修/回血。`;
      const prefix = `2D 阵地·${envView.shareEnvPhrase}（`;
      const budget = Math.max(4, Math.min(14, 62 - (prefix.length + fixedTail.length)));
      const tag = clampShareTag(buildingTag, budget);
      return `${prefix}${tag}${fixedTail}`;
    }
    if (engineKind === 'analytic-fallback') {
      if (fallbackReason === 'worker-error') {
        return '快速解析估算（2D 推演异常回落；所配建筑与驻军未计入，不含友伤）。';
      }
      return '快速解析估算（超 120 上限回落；所配建筑与驻军未计入，不含友伤）。';
    }
    return '静态对照回落（当前建筑阵地无法交火或暂不适用 2D 仿真）；详见链接。';
  }
  if (engineKind === 'sim2d') {
    if (!envView || envView.isDefault) {
      if (!isCustomSeed && !hasModeledSplash) {
        return '2D 平地开阔逐单位仿真（固定布阵；含碰撞、前摇、弹道与目标分散）；不含建筑、治疗与微操躲箭。';
      }
      const seedText = isCustomSeed ? `布阵 #${seed}` : '固定布阵';
      const ffText = hasModeledSplash ? (friendlyFireOnAllies ? '；含友伤' : '；已关友伤') : '';
      return `2D 平地开阔逐单位仿真（${seedText}${ffText}）；不含建筑、治疗与微操躲箭。`;
    }
    const seedText = isCustomSeed ? `#${seed}` : '固定布阵';
    const ffText = hasModeledSplash ? (friendlyFireOnAllies ? '；含友伤' : '；已关友伤') : '';
    return `2D 逐单位仿真 · ${envView.shareEnvPhrase}（${seedText}${ffText}）；不含建筑、治疗与微操躲箭。`;
  }
  if (engineKind === 'analytic-fallback') {
    const envNote = envView && !envView.isDefault ? `；暂不计${envView.shortLabel}` : '';
    if (fallbackReason === 'worker-error') {
      return `快速解析估算（2D 后台推演超时或异常回落；开阔平地近似，不含友伤${envNote}）；不含建筑与治疗。`;
    }
    return `快速解析估算（超 2D 上限回落；开阔平地近似，不含友伤${envNote}）；不含建筑与治疗。`;
  }
  const envNote = envView && !envView.isDefault ? '（暂不计高地）' : '';
  if (fallbackReason === 'worker-error') {
    return `静态对照估算${envNote}（2D 后台推演超时或异常回落，忽略射程拉扯与操作）；完整参数见链接。`;
  }
  return `静态对照估算${envNote}（暂不适用 2D 仿真，忽略射程拉扯与操作）；完整参数见链接。`;
}

/** 混编行详情局部文明高地被动提示（不污染共享 simulator.ts civBonusNotes）。 */
export function mixedRowCivElevationNotes(civ: string, age: number, selTechs: readonly Pick<Tech, 'en'>[] = []): string[] {
  const info = resolveCivElevationModifiers(civ, age, selTechs);
  if (!info.hasAny) return [];
  const out: string[] = [];
  if (info.highAttackBonus > 1e-9) {
    const extra = Math.round(info.highAttackBonus * 100);
    const total = Math.round((SIM2D_BATTLE_ENV_PHYSICS.ELEVATION_BASE_HIGH + info.highAttackBonus - 1) * 100);
    out.push(`高地攻击额外 +${extra}% 伤害（合计 +${total}%，2D 高地仿真生效）`);
  }
  if (info.lowDefenseMod < -1e-9) {
    const extra = Math.round(Math.abs(info.lowDefenseMod) * 100);
    const total = Math.round((1 - (SIM2D_BATTLE_ENV_PHYSICS.ELEVATION_BASE_LOW + info.lowDefenseMod)) * 100);
    out.push(`高地受击额外 -${extra}% 承伤（合计 -${total}%，2D 高地仿真生效）`);
  }
  return out;
}

/** 混编页面环境视图与状态切换辅助（保持 MixedDuel.tsx 远离 500 行线）。 */
export function buildMixedBattleEnvView(
  input: MixedDuelInput,
  view: { readonly a: MixedSideView | null; readonly b: MixedSideView | null } | null,
): DuelBattleEnvView {
  const sideSpec = (s: MixedDuelInput['a'], sv: MixedSideView | null | undefined): DuelEnvSideSpec | null => {
    if (!s.civ) return null;
    const selSet = new Set(s.techs);
    return { civ: s.civ, age: Number(s.age) || 4, techs: sv ? sv.techs.filter((o) => selSet.has(String(o.t.id))).map((o) => o.t) : [] };
  };
  return buildDuelBattleEnvView({
    env: { elevation: input.elevation ?? 'flat', terrainFormation: input.terrainFormation ?? 'open' },
    isOneVOne: false,
    sideA: sideSpec(input.a, view?.a),
    sideB: sideSpec(input.b, view?.b),
  });
}

export function patchMixedEnvInput(
  input: MixedDuelInput,
  patch: { readonly elevation?: DuelElevation; readonly terrainFormation?: DuelTerrainFormation },
): MixedDuelInput {
  const next: MixedDuelInput = { ...input };
  if (patch.elevation !== undefined) {
    if (patch.elevation === 'a' || patch.elevation === 'b') next.elevation = patch.elevation;
    else delete next.elevation;
  }
  if (patch.terrainFormation !== undefined) {
    if (patch.terrainFormation === 'staggered' || patch.terrainFormation === 'chokepoint') next.terrainFormation = patch.terrainFormation;
    else delete next.terrainFormation;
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
  if (eligibilityFallback || workerError) return 'static-fallback';
  return null;
}
