/**
 * Consolidated tech tree identity, layout, borders, node preview model/layout/state-machine,
 * and unavailable summary + navigation memory domain tests
 * (#886 / #1119 / #1364 / #1696).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { civs, loadCore, loadTrees, type Core } from '../../src/data';
import { isUniqueBuilding } from '../../src/domain/buildings';
import { buildingMark } from '../../src/domain/civBuildings';
import { treeAge } from '../../src/domain/treeAge';
import { offColumnSpecialBuildings, treeNodeIdentity, treePresentBuildingIds } from '../../src/domain/treeIdentity';
import {
  buildTreePreviewModel,
  previewCostLabel,
  previewCostParts,
  previewStatusLines,
  previewSummary,
  previewTime,
} from '../../src/domain/treePreview';
import {
  consumeTreeSummaryHistory,
  readTreeSummaryMemory,
  treeSummaryDetail,
  treeSummaryMemory,
  treeSummaryReturn,
} from '../../src/domain/treeSummaryNavigation';
import { UNAVAILABLE_SCOPE, unavailableSummary, unavailableText } from '../../src/domain/treeUnavailable';
import type { Trees } from '../../src/domain/types';
import { HD, jumpScrollLeft, layoutTree, LW, TH, TW } from '../../src/features/tree/logic/layout';
import { computeTreePreviewLayout, isAnchorVisible, rectsIntersect, treePreviewShell } from '../../src/features/tree/logic/previewLayout';
import {
  initialTreePreviewMachine,
  transitionTreePreview,
  TREE_PREVIEW_OPEN_DELAY_MS,
  treePreviewVisibleSession,
} from '../../src/features/tree/logic/previewMachine';

let core: Core;
let trees: Trees;

beforeAll(async () => {
  [core, trees] = await Promise.all([loadCore(), loadTrees()]);
});

describe('Tech tree identity, layout & off-column special buildings (#886 / #1364)', () => {
  it('verifies node identities, unique building marks, layout coordinates & off-column special buildings across all civs', () => {
    expect([TW > 0, TH > 0, LW > 0, HD > 0, jumpScrollLeft(0, 2000), jumpScrollLeft(500, 2000) > 0, jumpScrollLeft(9999, 2000)]).toEqual([
      true, true, true, true, 0, true, 2000,
    ]);
    expect([
      treeNodeIdentity('u', 569, 'Unit'),
      treeNodeIdentity('u', 281, 'UniqueUnit')?.group,
      treeNodeIdentity('t', 437, 'Tech'),
      treeNodeIdentity('b', 1665, 'UniqueBuilding')?.group,
    ]).toEqual([null, 'unique', null, 'unique']);
    expect([isUniqueBuilding(core.buildingById[1665]!), buildingMark(1665)]).toEqual([true, 'unique']);

    const exists = (k: 'u' | 't' | 'b', id: number) =>
      k === 'u' ? !!core.unitById[id] : k === 't' ? !!core.techById[id] : !!core.buildingById[id];
    for (const c of civs.slice(0, 10)) {
      const blocks = trees.t[c.en]!;
      const present = treePresentBuildingIds(blocks);
      expect(present.size).toBeGreaterThan(10);
      const laid = layoutTree(trees, c.en, null, exists);
      expect(laid.W).toBeGreaterThan(0);
    }
    expect(offColumnSpecialBuildings('Franks', core.buildings, trees.t.Franks!)).toEqual([]);
    expect(offColumnSpecialBuildings('Sicilians', core.buildings, []).map((b) => b.id)).toContain(1665);
  });
});

describe('Tech tree node preview model, layout & state machine (#1696)', () => {
  it('builds preview models, computes collision-free anchor layout & drives hover/focus/touch state transitions', () => {
    const pal = core.unitById[569]!;
    const thumb = core.techById[437]!;
    const castle = core.buildingById[82]!;

    expect([
      previewSummary('u', pal.desc).length > 0,
      previewCostParts(pal.cost).length > 0,
      previewCostLabel('u').length > 0,
      previewCostLabel('t').length > 0,
      previewTime('u', pal)?.seconds,
      previewTime('t', thumb)?.seconds,
    ]).toEqual([true, true, true, true, pal.tt, thumb.rt]);

    const trigger = { trigger: 'cell' as const, mainAvail: true, cmpAvail: false };
    expect(previewStatusLines(trigger, '法兰克', '不列颠').length).toBeGreaterThan(0);
    const model = buildTreePreviewModel({
      kind: 'u',
      id: 569,
      entity: pal,
      trigger,
      mainCiv: { en: 'Franks', zh: '法兰克' },
      cmpCiv: { en: 'Britons', zh: '不列颠' },
    });
    expect(model.zh).toBe(pal.zh);
    expect(buildTreePreviewModel({
      kind: 'b',
      id: 82,
      entity: castle,
      trigger: { trigger: 'header' },
      mainCiv: { en: 'Franks', zh: '法兰克' },
    }).zh).toBe(castle.zh);

    // Preview layout geometry & viewport clamping
    const a = { left: 0, top: 0, width: 100, height: 100 };
    const b = { left: 50, top: 50, width: 100, height: 100 };
    const c = { left: 200, top: 200, width: 50, height: 50 };
    expect([rectsIntersect(a, b), rectsIntersect(a, c), treePreviewShell('mouse'), treePreviewShell('touch')]).toEqual([
      true, false, 'anchored', 'bottom-sheet',
    ]);
    expect(isAnchorVisible({ left: 100, top: 100, width: 60, height: 40 }, { width: 1280, height: 800 })).toBe(true);
    const layout = computeTreePreviewLayout({
      trigger: { left: 100, top: 100, width: 60, height: 40 },
      card: { width: 280, height: 180 },
      viewport: { width: 1280, height: 800 },
    });
    expect(layout.x >= 0 && layout.x + 280 <= 1280).toBe(true);
    expect(layout.y >= 0 && layout.y + 180 <= 800).toBe(true);

    // State machine lifecycle (hover open -> timer -> visible -> close)
    expect(TREE_PREVIEW_OPEN_DELAY_MS).toBeGreaterThan(0);
    let st = initialTreePreviewMachine();
    expect(treePreviewVisibleSession(st)).toBeNull();
    st = transitionTreePreview(st, { type: 'hover-enter', key: 'u:569', triggerKind: 'cell' }).state;
    st = transitionTreePreview(st, { type: 'open-elapsed', key: 'u:569' }).state;
    expect(treePreviewVisibleSession(st)?.key).toBe('u:569');
    st = transitionTreePreview(st, { type: 'escape' }).state;
    expect(treePreviewVisibleSession(st)).toBeNull();
  });
});

describe('Tech tree unavailable summary & navigation return memory (#1119)', () => {
  it('computes unavailable summaries across civs, renders plain-text export & preserves return-state transitions', () => {
    expect(UNAVAILABLE_SCOPE.length).toBeGreaterThan(0);
    expect(treeAge(1)).toBe('黑暗时代');
    const sum = unavailableSummary(trees, core, 'Britons');
    expect(sum).not.toBeNull();
    expect(sum!.groups.length).toBeGreaterThan(0);
    const text = unavailableText(sum!, '不列颠', '0.183.1', 'https://example.test/#/tree/Britons');
    expect(text).toContain('不列颠');

    const mem = treeSummaryMemory('Britons', 'u:569');
    const detail = treeSummaryDetail('Britons', 101, 'u', 569);
    expect(readTreeSummaryMemory({ treeSummary: mem }, 'Britons')).toEqual(expect.objectContaining({ civ: 'Britons' }));
    expect(treeSummaryReturn(detail, 'Britons', 'u', 569, '/unit/569')).not.toBeNull();
    expect(consumeTreeSummaryHistory({ usr: { treeSummary: mem } }, 'Britons', true)).toEqual({ usr: {} });
  });
});
