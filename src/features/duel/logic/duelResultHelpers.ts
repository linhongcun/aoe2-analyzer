/** 单兵种结果区共享的小型展示 helper；避免 1v1 与群战结果组件互相循环引用。 */
import { fighterUsesAssumeHit } from '../../../domain/duel';
import { buildDuelEnvShareNote } from '../logic/duelEnvView';
import { selectedTechsOf, type Resolved } from '../logic/duelSide';

export const buildShareNote = buildDuelEnvShareNote;

export const shareDurationLabel = (
  status: string,
  engineKind: 'sim2d' | 'analytic-fallback' | 'static-fallback' = 'sim2d',
) => {
  if (engineKind === 'static-fallback') return '理论攻击用时';
  if (engineKind === 'analytic-fallback') return status === 'win' ? '估算时长' : '估算停止时长';
  return status === 'win' ? '终局时长' : '停止时长';
};

export const unmodeledEntries = (A: Resolved, B: Resolved, na = 1, nb = 1) => [
  {
    side: 'a' as const,
    badge: 'A',
    unit: A.u,
    civ: A.civ,
    age: A.age,
    selectedTechs: selectedTechsOf(A),
    assumeHit: fighterUsesAssumeHit(A.F),
    fighter: A.F,
    rowIndex: 0,
    count: na,
  },
  {
    side: 'b' as const,
    badge: 'B',
    unit: B.u,
    civ: B.civ,
    age: B.age,
    selectedTechs: selectedTechsOf(B),
    assumeHit: fighterUsesAssumeHit(B.F),
    fighter: B.F,
    rowIndex: 0,
    count: nb,
  },
];

export const vgSidesOf = (A: Resolved, B: Resolved, secA: number, secB: number) => [
  { rowKey: 'a', k: 'a' as const, unitId: A.u.id, civ: A.civ, age: A.age, rof: A.S.rof, seconds: secA },
  { rowKey: 'b', k: 'b' as const, unitId: B.u.id, civ: B.civ, age: B.age, rof: B.S.rof, seconds: secB },
];
