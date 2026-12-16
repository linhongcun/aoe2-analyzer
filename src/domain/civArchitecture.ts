/** 固定游戏数据中文明建筑风格（IconSet 1..13）的客观名称映射，仅描述局内建筑外观，不代表地理分区。 */
export type ArchSetId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13;

export interface ArchSetMeta {
  readonly id: ArchSetId;
  readonly zh: string;
  readonly en: string;
}

export const ARCH_SETS: Readonly<Record<ArchSetId, ArchSetMeta>> = Object.freeze({
  1: { id: 1, zh: '中欧', en: 'Central European' },
  2: { id: 2, zh: '西欧', en: 'Western European' },
  3: { id: 3, zh: '东亚', en: 'East Asian' },
  4: { id: 4, zh: '中东', en: 'Middle Eastern' },
  5: { id: 5, zh: '中美洲', en: 'Mesoamerican' },
  6: { id: 6, zh: '地中海', en: 'Mediterranean' },
  7: { id: 7, zh: '南亚', en: 'South Asian' },
  8: { id: 8, zh: '东欧', en: 'Eastern European' },
  9: { id: 9, zh: '非洲', en: 'African' },
  10: { id: 10, zh: '东南亚', en: 'Southeast Asian' },
  11: { id: 11, zh: '中亚', en: 'Central Asian' },
  12: { id: 12, zh: '南美洲', en: 'South American' },
  13: { id: 13, zh: '北欧', en: 'Nordic' },
});

export function isArchSetId(value: number): value is ArchSetId {
  return Number.isInteger(value) && value >= 1 && value <= 13;
}

export function civArchSet(archSet: number): ArchSetMeta | undefined {
  return isArchSetId(archSet) ? ARCH_SETS[archSet] : undefined;
}
