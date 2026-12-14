import type { DirectedActionSelection } from '../../../domain/civFormations';
import type { EnemyIntel } from '../../../domain/formationEnemyCatalog';
import type { FormationActionQuery, FormationEnemyQuery, FormationsSearchParams } from '../../../domain/formationRoute';

export function enemyToSearchParams(enemy: EnemyIntel): Partial<FormationsSearchParams> {
  if (enemy.mode === 'none') return {};
  if (enemy.mode === 'kind') {
    return {
      kind: enemy.kind,
      ...(enemy.wing ? { wing: enemy.wing } : {}),
      ...(enemy.exampleActive && !enemy.wing ? { eg: '1' as const } : {}),
    };
  }
  const enemyIds = enemy.partnerMode === 'known' && enemy.partnerUnitId !== undefined
    ? `${enemy.mainUnitId}.${enemy.partnerUnitId}`
    : String(enemy.mainUnitId);
  return {
    ec: enemy.civ,
    ea: enemy.age,
    enemy: enemyIds,
    partner: enemy.partnerMode,
    ...(enemy.partnerMode === 'unknown' && enemy.testSeenOnly ? { seen: '1' as const } : {}),
  };
}

export function selectionToSearchParams(selection: DirectedActionSelection): Partial<FormationsSearchParams> {
  return {
    ...(selection.tight ? { tight: '1' as const } : {}),
    ...(selection.act?.length ? { act: selection.act.join('.') } : {}),
    ...(selection.field ? { field: '1' as const } : {}),
    ...(selection.hold?.length ? { hold: selection.hold.join('.') } : {}),
    ...(selection.tech?.length ? { tech: selection.tech.join('.') } : {}),
  };
}

export function serializeEnemyKey(query: FormationEnemyQuery): string {
  if (query.kind === 'none') return 'none';
  if (query.kind === 'invalid') return `invalid:${query.reason}`;
  const intel = query.intel;
  if (intel.mode === 'kind') return `k:${intel.kind}:${intel.wing ?? ''}:${intel.exampleActive ? 1 : 0}`;
  return `s:${intel.civ}:${intel.age}:${intel.mainUnitId}:${intel.partnerMode}:${intel.partnerUnitId ?? ''}:${intel.testSeenOnly ? 1 : 0}`;
}

export function serializeActionKey(query: FormationActionQuery): string {
  if (query.kind === 'invalid') return `invalid:${query.reason}`;
  const v = query.values;
  return `${v.tight ? 1 : 0}|${v.act?.join('.') ?? ''}|${v.field ? 1 : 0}|${v.hold?.join('.') ?? ''}|${v.tech?.join('.') ?? ''}`;
}
