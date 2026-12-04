import type { Unit } from '../../../domain/types';

const hasSplashHelp = (id: number) => [280, 550, 588].includes(id);

/** 只清这三条说明的平衡空括号及水平邻接空隙；不重排换行和有义内容。 */
export function splashDescription(unit: Pick<Unit, 'id' | 'desc'>): string {
  if (!hasSplashHelp(unit.id)) return unit.desc;
  return unit.desc.replace(/[ \t]*(?:(?:\([ \t]*\)|（[ \t]*）)[ \t]*)+/g, (empty: string, offset: number, source: string) => {
    const before = source[offset - 1],
      after = source[offset + empty.length];
    return before && after && !/[\r\n]/.test(before + after) && /^[ \t]|[ \t]$/.test(empty) ? ' ' : '';
  });
}
