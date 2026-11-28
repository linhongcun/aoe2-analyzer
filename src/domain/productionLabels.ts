/** Issue 1531 持续生产非团队训练与建筑工作效率加成的中文标签解析（严禁回退输出 .dat 英文内部名）。 */
import { civByEn } from '../data';
import { DAT, type DatEntry } from './datEffects';
import type { CivEcoRow } from './ecoTypes';
import { AGE_ZH } from './ratings';

type TrainingRow = Pick<CivEcoRow, 'source' | 'tech'>;
type RelevantEffect = Pick<CivEcoRow['effects'][number], 'attr' | 'op' | 'v'>;

function matchesTrainingDatEntry(entry: DatEntry): boolean {
  return entry.rules.some((rule) => !rule.b && rule.fx.some((f) => f.s === 'bt')) || entry.eco.some((e) => e.a === 101 || e.a === 13);
}

function resolveCivBonusText(civ: string, row: TrainingRow): string | null {
  const entries = DAT.civs[civ]?.bonus ?? [];
  const bonuses = civByEn(civ)?.bon ?? [];
  const matched =
    row.tech !== undefined
      ? entries.filter((entry) => entry.tech === row.tech)
      : row.source === 'tree'
        ? entries.filter((entry) => entry.tech < 0 && matchesTrainingDatEntry(entry))
        : [];
  if (!matched.length || matched.some((entry) => typeof entry.idx !== 'number')) return null;
  const indices = new Set(matched.map((entry) => entry.idx!));
  if (indices.size !== 1) return null;
  const text = bonuses[[...indices][0]!];
  return text ? text : null;
}

/**
 * 解析持续生产行内文明训练/建筑工作效率加成的中文标签，供已计入标签与未核实告警共用。
 * 优先级：团队加成 -> 建筑工作速度（按当前建筑与时代倍率动态拼装）-> DAT/civs 官方中文条文 -> 通用中文兜底。
 */
export function resolveCivTrainingAppliedLabel(
  civ: string,
  age: number,
  buildingZh: string | undefined,
  row: TrainingRow,
  relevant: readonly RelevantEffect[],
): string {
  if (row.source === 'team') return '本文明团队训练加成';
  const allWorkRate = relevant.length > 0 && relevant.every((e) => e.attr === 'workRate');
  if (allWorkRate && relevant.every((e) => e.op === 'mul' && typeof e.v === 'number' && Number.isFinite(e.v) && e.v > 0)) {
    const mul = relevant.reduce((acc, e) => acc * e.v!, 1);
    const pct = Math.round((mul - 1) * 100);
    const ageZh = AGE_ZH[age];
    if (mul > 0 && mul !== 1 && pct !== 0 && buildingZh && ageZh) {
      return `${buildingZh}工作速度 ${pct > 0 ? '+' : ''}${pct}%（${ageZh}）`;
    }
  }
  const bonusText = resolveCivBonusText(civ, row);
  if (bonusText) return bonusText;
  return allWorkRate ? '本文明建筑工作速度加成' : '本文明训练加速加成';
}

/** 马普切聚落训练倍率异常时的纯中文告警前缀，避免泄漏 .dat 英文名与拼写错误。 */
export function mapucheSettlementWarningLabel(age: number): string {
  return `马普切聚落训练时间加成（${AGE_ZH[age] ?? `时代 ${age}`}）`;
}
