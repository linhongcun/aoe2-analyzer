import type { BuildingArmourClass } from '../../domain/types';

export type BuildingArmourTable =
  | { kind: 'unavailable' }
  | { kind: 'empty' }
  | { kind: 'rows'; rows: BuildingArmourClass[] };

export function buildingArmourTable(input: unknown): BuildingArmourTable {
  if (!Array.isArray(input)) return { kind: 'unavailable' };

  const rows: BuildingArmourClass[] = [];
  const seen = new Set<number>();
  for (const value of input) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return { kind: 'unavailable' };
    const row = value as Record<string, unknown>;
    const classId = row.classId;
    const amount = row.amount;
    const label = row.label;
    if (Object.keys(row).some((key) => !['classId', 'amount', 'label'].includes(key))) return { kind: 'unavailable' };
    if (
      typeof classId !== 'number' ||
      !Number.isSafeInteger(classId) ||
      classId < 0 ||
      typeof amount !== 'number' ||
      !Number.isFinite(amount) ||
      (label !== undefined && (typeof label !== 'string' || !label.trim())) ||
      seen.has(classId)
    )
      return { kind: 'unavailable' };

    seen.add(classId);
    rows.push({ classId, amount, ...(typeof label === 'string' ? { label } : {}) });
  }

  rows.sort((a, b) => a.classId - b.classId);
  return rows.length === 0 ? { kind: 'empty' } : { kind: 'rows', rows };
}
