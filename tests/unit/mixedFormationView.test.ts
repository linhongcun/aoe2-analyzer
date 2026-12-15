import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import type { Sim2dBuildingSummary } from '../../src/domain/sim2d/types';
import { mixedSideHasMeleeFront } from '../../src/features/duel/logic/duelKiteView';
import type { Resolved } from '../../src/features/duel/logic/duelSide';
import type { MixedRowView, MixedSideView } from '../../src/features/duel/logic/mixedDuel';
import {
  buildMixedRowMoveFeedback,
  buildSim2dDeployItems,
  computeMixedRowRoleTags,
  isMixedAnalyticFallback,
  sideHasFieldRowIssue,
} from '../../src/features/duel/logic/mixedFormationView';
// @ts-expect-error scripts/ci-scope.mjs is a native Node ESM module without declaration.
import { duelCssOnly } from '../../scripts/ci-scope.mjs';

const row = (name: string, ranged: boolean): MixedRowView => ({
  resolved: {
    F: {
      name,
      ranged,
      hp: 100,
      rof: 2,
      acc: 1,
      rng: ranged ? 5 : 0,
      cost: {},
      attack: { 近战: 1 },
      armor: { 近战: 0, 穿刺: 0 },
      canAttack: true,
      contact: { radiusX: 0.25, radiusY: 0.25, speed: 1, minRange: 0, firstHitDelay: 0, repeatableAttack: true },
    } as Resolved['F'],
  } as Resolved,
});
const blankRow = (): MixedRowView => ({});

function view(rows: MixedRowView[], fields: string[] = [], side: 'a' | 'b' = 'a'): MixedSideView {
  return {
    errors: fields.map((field) => ({ field: `mix-${side}-${field}`, message: 'err' })),
    rows,
    techs: [],
    army: null,
    total: null,
  };
}

const building = (buildingIndex: number, placement: 'front' | 'middle' | 'rear', name: string, garrisonInitial = 0, relicCount = 0): Sim2dBuildingSummary =>
  ({
    buildingIndex,
    bid: 79,
    name,
    placement,
    alive: true,
    hp: 1000,
    maxHp: 1000,
    garrisonInitial,
    relicCount,
  }) as Sim2dBuildingSummary;

describe('mixed formation view helpers', () => {
  it('detects analytic fallback from predicted overcap or fallback outcome', () => {
    expect(isMixedAnalyticFallback(undefined)).toBe(false);
    expect(isMixedAnalyticFallback({ phase: 'result', predictedOverCap: false, outcome: null })).toBe(false);
    expect(isMixedAnalyticFallback({ phase: 'result', predictedOverCap: true, outcome: null })).toBe(true);
    expect(isMixedAnalyticFallback({ phase: 'result', predictedOverCap: false, outcome: { engineKind: 'analytic-fallback' } as never })).toBe(true);
  });

  it('treats unresolved rows and row/civ/age field errors as invalid, without crossing sides', () => {
    expect(sideHasFieldRowIssue(view([row('弩手', true)]), 'a')).toBe(false);
    expect(sideHasFieldRowIssue(view([row('弩手', true), blankRow()]), 'a')).toBe(true);
    for (const field of ['civ', 'age', 'rows', 'unit-0', 'qty-2']) expect(sideHasFieldRowIssue(view([row('弩手', true)], [field]), 'a')).toBe(true);
    expect(sideHasFieldRowIssue(view([row('弩手', true)], ['techs']), 'a')).toBe(false);
    const bOnly = view([row('弩手', true)], ['unit-0'], 'b');
    expect(sideHasFieldRowIssue(bOnly, 'a')).toBe(false);
    expect(sideHasFieldRowIssue(bOnly, 'b')).toBe(true);
  });

  it('computes role tags from class counts and hides them in fallback or invalid states', () => {
    expect(computeMixedRowRoleTags(view([row('弩手', true), row('长枪兵', false)]), 'a', false)).toEqual([
      { kind: 'unique-class', label: '远程在后' },
      { kind: 'unique-class', label: '近战在前' },
    ]);
    expect(computeMixedRowRoleTags(view([row('长枪兵', false), row('弩手', true), row('剑士', false)]), 'a', false)).toEqual([
      { kind: 'group', cls: '近战', groupIndex: 1 },
      { kind: 'unique-class', label: '远程在后' },
      { kind: 'group', cls: '近战', groupIndex: 2 },
    ]);
    expect(computeMixedRowRoleTags(view([row('长枪兵', false)]), 'a', false)).toEqual([{ kind: 'single', label: '近战' }]);
    expect(computeMixedRowRoleTags(view([row('弩手', true), row('长枪兵', false)]), 'a', true)).toEqual([null, null]);
    expect(computeMixedRowRoleTags(view([row('弩手', true), blankRow()]), 'a', false)).toEqual([null, null]);
    expect(computeMixedRowRoleTags(view([row('弩手', true), row('长枪兵', false)], ['qty-1']), 'a', false)).toEqual([null, null]);
  });

  it('builds exact move feedback and preserves seeds only for valid cross-class swaps', () => {
    const cross = view([row('弩手', true), row('长枪兵', false)]);
    expect(buildMixedRowMoveFeedback({ label: 'A 方', view: cross, index: 0, target: 1, analyticFallback: false, sideFieldInvalid: false })).toEqual({
      announcement: 'A 方弩手已移至第 2 行。2D 起始站位不变。',
      preserveSeed: true,
    });
    const same = view([row('长枪兵', false), row('剑士', false)]);
    expect(buildMixedRowMoveFeedback({ label: 'B 方', view: same, index: 0, target: 1, analyticFallback: false, sideFieldInvalid: false })).toEqual({
      announcement: 'B 方长枪兵已移至第 2 行。两行近战已交换前后位置。',
      preserveSeed: false,
    });
    expect(buildMixedRowMoveFeedback({ label: 'A 方', view: cross, index: 0, target: 1, analyticFallback: true, sideFieldInvalid: false })).toEqual({
      announcement: 'A 方弩手已移至第 2 行。快速解析按填写顺序估算。',
      preserveSeed: false,
    });
    expect(
      buildMixedRowMoveFeedback({
        label: 'A 方',
        view: view([row('弩手', true), blankRow()]),
        index: 0,
        target: 1,
        analyticFallback: false,
        sideFieldInvalid: false,
      }),
    ).toEqual({
      announcement: 'A 方第 1 行已移至第 2 行。',
      preserveSeed: false,
    });
    expect(buildMixedRowMoveFeedback({ label: 'A 方', view: cross, index: 0, target: 1, analyticFallback: false, sideFieldInvalid: true }).preserveSeed).toBe(
      false,
    );
  });

  it('projects the five physical layers without mutating inputs and keeps original form-row annotations', () => {
    const lines = [{ fighter: { name: '弩手', ranged: true } }, { fighter: { name: '长枪兵', ranged: false } }, { fighter: { name: '火枪手', ranged: true } }];
    const buildings = [building(2, 'rear', '后方城堡', 0, 2), building(1, 'middle', '居中箭塔', 3), building(0, 'front', '前线箭塔')];
    const items = buildSim2dDeployItems(lines, buildings);
    expect(items.map((i) => [i.layer, i.name])).toEqual([
      ['阵前', '前线箭塔'],
      ['近战', '长枪兵'],
      ['居中', '居中箭塔'],
      ['远程', '弩手'],
      ['远程', '火枪手'],
      ['阵后', '后方城堡'],
    ]);
    expect(items.filter((i) => i.kind === 'field').map((i) => (i.kind === 'field' ? i.origRowIndex : -1))).toEqual([1, 0, 2]);
    expect(buildings.map((b) => b.buildingIndex)).toEqual([2, 1, 0]);

    const middle = [building(2, 'middle', '后槽'), building(0, 'middle', '前槽')];
    expect(buildSim2dDeployItems([], middle).map((i) => (i.kind === 'building' ? i.buildingIndex : -1))).toEqual([0, 2]);
    expect(buildSim2dDeployItems([], [])).toEqual([]);
  });

  it('recognizes a melee front only from valid mixed field rows', () => {
    expect(mixedSideHasMeleeFront(view([row('弩手', true), row('长枪兵', false)]))).toBe(true);
    expect(mixedSideHasMeleeFront(view([row('弩手', true), row('长枪兵', false)], ['qty-1']))).toBe(false);
    expect(mixedSideHasMeleeFront(view([row('弩手', true), blankRow(), row('长枪兵', false)]))).toBe(true);
    expect(mixedSideHasMeleeFront(view([row('弩手', true), row('火枪手', true)]))).toBe(false);
    expect(mixedSideHasMeleeFront(view([row('长枪兵', false), row('剑士', false)]))).toBe(false);
  });

  it('keeps the formation stylesheet scoped to the duel root with full-size move targets', () => {
    const css = readFileSync('src/features/duel/mixed-formation.css', 'utf8');
    expect(duelCssOnly(null, css)).toBe(true);
    expect(css).toContain('#duel .mix-row-move');
    expect(css).toContain('width: 44px');
    expect(css).toContain('height: 44px');
    expect(css).toContain('inset: -1px');
    expect(css).toContain('#duel .mix-deploy-list');
  });
});
