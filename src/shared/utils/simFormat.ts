import { formatHp } from '../../domain/hpFormat';
import type { NumStat } from '../../domain/types';
/** 单位模拟器属性行：[属性键, 中文名, 图标键（null=按主攻击类别选 atk/patk，''=无图标）] */
export const SIM_ROWS: [NumStat, string, string | null][] = [
  ['hp', '生命值', 'hp'],
  ['atk', '攻击力', null],
  ['ma', '近战护甲', 'marm'],
  ['pa', '穿刺护甲', 'parm'],
  ['rng', '射程', 'range'],
  ['spd', '移动速度', 'speed'],
  ['los', '视野', ''],
  ['rof', '攻击间隔', 'rof'],
  ['acc', '准确度', ''],
];
export const fmtStat = (k: NumStat, v: number): string =>
  k === 'hp'
    ? formatHp(v)
    : k === 'spd'
      ? v.toFixed(2)
      : k === 'rof'
        ? v.toFixed(2) + 's'
        : k === 'bt'
          ? (Math.round(v * 10) / 10).toString() + 's'
          : k === 'acc'
            ? Math.round(v) + '%'
            : String(Math.round(v * 100) / 100);

/** issue 1780：攻城技师等乘法修正后的展示层浮点格式化（最多 2 位小数、去尾零、消 -0），不改动 simulator.ts 底层精度。 */
export const BONUS_EPS = 1e-9;

export function fmtBonusNum(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value * 100) / 100;
  if (Math.abs(rounded) < BONUS_EPS || Object.is(rounded, -0)) return '0';
  const text = rounded.toFixed(2).replace(/\.?0+$/, '');
  return text === '-0' ? '0' : text;
}

export function hasBonusDelta(cur: number, base: number): boolean {
  return Math.abs(cur - base) > BONUS_EPS;
}

export function fmtBonusDelta(cur: number, base: number): string {
  const diff = cur - base;
  if (Math.abs(diff) <= BONUS_EPS) return '';
  const absText = fmtBonusNum(Math.abs(diff));
  if (absText === '0') return '';
  return `${diff > 0 ? '+' : '-'}${absText}`;
}
