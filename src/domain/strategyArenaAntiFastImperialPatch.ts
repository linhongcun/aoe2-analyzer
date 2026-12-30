/** 竞技场反直帝 URL 文明/规模/范式增量补丁（issue 2681 自 Codec 拆出以守 500 行线）。 */
import type { Core } from '../data';
import type { MapMatchSize } from './mapModelTypes';
import type { Trees } from './types';
import {
  ANTI_FI_PRESETS,
  BREACH_TOOL_LABEL,
  defaultBreachToolForCiv,
  projectAntiFiBreachTarget,
  projectAntiFiRaidUnitForCiv,
  type AntiFiBreachTool,
  type AntiFiPlan,
  type AntiFiPresetKey,
} from './strategyArenaAntiFastImperialCodec';

const TRUSH_KEYS = ['tb', 'sv', 'sm', 'ft', 'fl'] as const;
const RAID_KEYS = ['ru', 'rn', 'bs', 'tca', 'ct'] as const;
const BREACH_KEYS = ['btool', 'bn', 'bg', 'bage', 'bt'] as const;

const clearKeys = (sp: URLSearchParams, keys: readonly string[]) => {
  for (const k of keys) sp.delete(k);
};

export function patchAntiFiCiv(
  sp: URLSearchParams,
  nextCiv: string,
  core: Core,
  trees: Trees,
): { readonly nextSp: URLSearchParams; readonly removedLabels: readonly string[] } {
  const prevCiv = sp.getAll('civ').length === 1 && sp.get('civ') ? sp.get('civ')! : 'Huns';
  const next = new URLSearchParams(sp);
  const removedLabels: string[] = [];
  next.set('civ', nextCiv);
  next.delete('age');

  const planRaw = next.getAll('plan').length === 1 ? next.get('plan') : 'raid';
  const plan: AntiFiPlan = planRaw === 'trush' || planRaw === 'breach' ? planRaw : 'raid';

  if (plan === 'trush' && next.getAll('sm').length === 1) {
    const smRaw = next.get('sm');
    if (nextCiv === 'Bohemians' && (smRaw === '0' || smRaw === '1' || smRaw === '2')) {
      next.delete('sm');
      removedLabels.push('采石科技（波希米亚免费生效）');
    } else if (nextCiv !== 'Burgundians' && smRaw === '2') {
      next.set('sm', '1');
      removedLabels.push('双层采石术（已回落至石矿开采）');
    }
  }

  if (plan === 'raid' && next.getAll('ru').length === 1) {
    const ruRaw = next.get('ru') ?? '';
    if (/^\d+$/u.test(ruRaw)) {
      const ruId = Number(ruRaw);
      const nextRu = projectAntiFiRaidUnitForCiv(core, trees, nextCiv, ruId, true);
      if (nextRu !== ruId) {
        next.set('ru', String(nextRu));
        removedLabels.push(`主力已改为${core.unitById[nextRu]?.zh ?? '可用兵种'}`);
      }
    }
  }

  if (plan === 'breach') {
    const curToolRaw = next.getAll('btool').length === 1 ? next.get('btool') : null;
    const isKnownTool = curToolRaw === 'ram' || curToolRaw === 'elephant' || curToolRaw === 'petard' || curToolRaw === 'archer';
    const effPrevTool: AntiFiBreachTool = isKnownTool ? curToolRaw : defaultBreachToolForCiv(core, trees, prevCiv);
    const prevBageRaw = next.getAll('bage').length === 1 ? next.get('bage') : null;
    const wasFeudalSpecial = (prevCiv === 'Saracens' && effPrevTool === 'archer')
      || (prevCiv === 'Cumans' && effPrevTool === 'ram' && prevBageRaw === '2');

    const bnVals = next.getAll('bn');
    const rawBn = bnVals.length === 1 ? (bnVals[0] ?? '') : '';
    const bnIsValidSingle = bnVals.length === 1 && /^\d+$/u.test(rawBn) && Number(rawBn) >= 1 && Number(rawBn) <= 20;
    const bnNum = bnIsValidSingle ? Number(rawBn) : 1;

    const proj = projectAntiFiBreachTarget(
      core, trees, prevCiv, nextCiv, effPrevTool, bnNum, 0, prevBageRaw === '2' ? 2 : 3, bnIsValidSingle,
    );

    if (proj.switched) {
      next.set('btool', proj.btool);
      // 仅当 bn 缺失或合法重攻城保留时才重写；非法/重复 bn 一律原样保留 fail-closed。
      if (bnVals.length === 0 || bnIsValidSingle) {
        if (!proj.keptBn) next.delete('bn');
      }
      if (proj.btool !== 'ram') next.delete('bg');
      next.delete('bage');
      if (wasFeudalSpecial) next.delete('bt');
      removedLabels.push(wasFeudalSpecial ? `已改用${BREACH_TOOL_LABEL[proj.btool]}，已切回城堡时代` : `已改用${BREACH_TOOL_LABEL[proj.btool]}`);
    } else if (nextCiv !== 'Cumans' && prevBageRaw !== null && (prevBageRaw === '2' || prevBageRaw === '3')) {
      next.delete('bage');
      if (prevBageRaw === '2' && wasFeudalSpecial) {
        next.delete('bt');
        removedLabels.push('已改用攻城锤，已切回城堡时代');
      }
    } else if (effPrevTool !== 'ram' && next.has('bg') && prevCiv !== nextCiv) {
      next.delete('bg');
    }
  }

  return { nextSp: next, removedLabels };
}

/** 按键增量切换对局规模，缩回 1v1/2v2 时移除合法 drole。 */
export function patchAntiFiSize(
  sp: URLSearchParams,
  nextSize: MapMatchSize,
): { readonly nextSp: URLSearchParams; readonly removedLabels: readonly string[] } {
  const next = new URLSearchParams(sp);
  const removedLabels: string[] = [];
  if (nextSize === '1v1') next.delete('size');
  else next.set('size', nextSize);
  if ((nextSize === '1v1' || nextSize === '2v2') && next.getAll('drole').length === 1) {
    const raw = next.get('drole');
    if (raw === 'flank' || raw === 'pocket') {
      next.delete('drole');
      removedLabels.push('团战位置');
    }
  }
  return { nextSp: next, removedLabels };
}

/** 一键典型范式快切：保留原 size（含非法或重复值）、适用 drole、dtier、ref 与任意未修复坏参。 */
export function patchAntiFiPreset(
  sp: URLSearchParams,
  presetKey: AntiFiPresetKey,
  size: MapMatchSize,
): URLSearchParams {
  const preset = ANTI_FI_PRESETS.find((p) => p.key === presetKey);
  if (!preset) return new URLSearchParams(sp);
  const next = new URLSearchParams(sp);
  next.set('civ', preset.civ);
  next.delete('age');
  const sizeVals = next.getAll('size');
  const sizeIsValid = sizeVals.length === 0
    || (sizeVals.length === 1 && (sizeVals[0] === '1v1' || sizeVals[0] === '2v2' || sizeVals[0] === '3v3' || sizeVals[0] === '4v4'));
  if (sizeIsValid && (size === '1v1' || size === '2v2')) next.delete('drole');

  clearKeys(next, TRUSH_KEYS);
  clearKeys(next, RAID_KEYS);
  clearKeys(next, BREACH_KEYS);
  for (const [k, v] of Object.entries(preset.params)) {
    next.set(k, v);
  }
  return next;
}
