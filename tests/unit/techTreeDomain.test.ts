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
import { buildTreePreviewModel, previewCostLabel, previewCostParts, previewStatusLines, previewSummary, previewTime } from '../../src/domain/treePreview';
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
import { buildTreeCellLabels, COMPACT_TREE_NAMES, treeCellAriaLabel, wrapTreeShortName } from '../../src/features/tree/logic/shortLabel';
import {
  AGE_ICON_COUNT,
  colImageCost,
  computeVisibleWindow,
  createEmptyActivatedBids,
  hasJumpArrived,
  INITIAL_BUDGET_NARROW,
  INITIAL_BUDGET_WIDE,
  isDirectTechTreeEntry,
  JUMP_INCREMENT_BUDGET,
  mergeActivatedBids,
  selectActivatedCols,
} from '../../src/features/tree/logic/viewportWindow';

let core: Core;
let trees: Trees;

beforeAll(async () => {
  [core, trees] = await Promise.all([loadCore(), loadTrees()]);
});

describe('Tech tree identity, layout & off-column special buildings (#886 / #1364)', () => {
  it('verifies node identities, unique building marks, layout coordinates & off-column special buildings across all civs', () => {
    expect([TW > 0, TH > 0, LW > 0, HD > 0, jumpScrollLeft(0, 2000), jumpScrollLeft(500, 2000) > 0, jumpScrollLeft(9999, 2000)]).toEqual([
      true,
      true,
      true,
      true,
      0,
      true,
      2000,
    ]);
    expect([
      treeNodeIdentity('u', 569, 'Unit'),
      treeNodeIdentity('u', 281, 'UniqueUnit')?.group,
      treeNodeIdentity('t', 437, 'Tech'),
      treeNodeIdentity('b', 1665, 'UniqueBuilding')?.group,
    ]).toEqual([null, 'unique', null, 'unique']);
    expect([isUniqueBuilding(core.buildingById[1665]!), buildingMark(1665)]).toEqual([true, 'unique']);

    const exists = (k: 'u' | 't' | 'b', id: number) => (k === 'u' ? !!core.unitById[id] : k === 't' ? !!core.techById[id] : !!core.buildingById[id]);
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
    expect(
      buildTreePreviewModel({
        kind: 'b',
        id: 82,
        entity: castle,
        trigger: { trigger: 'header' },
        mainCiv: { en: 'Franks', zh: '法兰克' },
      }).zh,
    ).toBe(castle.zh);

    // Preview layout geometry & viewport clamping
    const a = { left: 0, top: 0, width: 100, height: 100 };
    const b = { left: 50, top: 50, width: 100, height: 100 };
    const c = { left: 200, top: 200, width: 50, height: 50 };
    expect([rectsIntersect(a, b), rectsIntersect(a, c), treePreviewShell('mouse'), treePreviewShell('touch')]).toEqual([
      true,
      false,
      'anchored',
      'bottom-sheet',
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

describe('Tech tree viewport window, jump budget & short labels (issue 2617)', () => {
  const exists = (k: 'u' | 't' | 'b', id: number) => (k === 'u' ? !!core.unitById[id] : k === 't' ? !!core.techById[id] : !!core.buildingById[id]);
  const cellCountsOf = (civEn: string) => {
    const L = layoutTree(trees, civEn, null, exists);
    const map = new Map<number, number>();
    for (const c of L.cells) map.set(c.bid, (map.get(c.bid) ?? 0) + 1);
    return { L, map };
  };

  it('detects direct techtree entries and computes uneven-column windows with 50px sticky age band', () => {
    expect([
      isDirectTechTreeEntry('?tab=techtree', ''),
      isDirectTechTreeEntry('', '#techtree'),
      isDirectTechTreeEntry('?civList=foo&tab=techtree', ''),
      isDirectTechTreeEntry('', ''),
      isDirectTechTreeEntry('?tab=ov', '#bonuses'),
    ]).toEqual([true, true, true, false, false]);

    expect(computeVisibleWindow([], 0, 360)).toEqual({ visible: [], prevBuffer: null, nextBuffer: null });

    const { L } = cellCountsOf('Franks');
    const startWin = computeVisibleWindow(L.buildings, 0, 356);
    expect(startWin.visible[0]).toBe(12);
    expect(startWin.prevBuffer).toBeNull();
    expect(startWin.nextBuffer).not.toBeNull();

    const maxScroll = L.W - 356;
    const endWin = computeVisibleWindow(L.buildings, maxScroll, 356);
    expect(endWin.visible[endWin.visible.length - 1]).toBe(84);
    expect(endWin.nextBuffer).toBeNull();
    expect(endWin.prevBuffer).not.toBeNull();
  });

  it('enforces initial narrow/wide budgets across all 56 civs, monotonic growth, jump target cap and reset', () => {
    for (const c of civs) {
      const { L, map } = cellCountsOf(c.en);
      for (const clientWidth of [292, 314]) {
        const win = computeVisibleWindow(L.buildings, 0, clientWidth);
        const sel = selectActivatedCols({
          buildings: L.buildings,
          cellCountByBid: map,
          scrollLeft: 0,
          clientWidth,
          alreadyActive: createEmptyActivatedBids(),
          mode: 'initial',
          direction: 1,
        });
        expect(sel.primary).toEqual([win.visible[0]]);
        for (const bid of win.visible) expect(sel.allSelected).toContain(bid);
        const totalImgs = AGE_ICON_COUNT + sel.allSelected.reduce((sum, bid) => sum + colImageCost(bid, map), 0);
        expect(totalImgs, `${c.en} clientWidth=${clientWidth}`).toBeLessThanOrEqual(INITIAL_BUDGET_NARROW);
        expect(totalImgs).toBeLessThanOrEqual(42);
      }

      const wideWin = computeVisibleWindow(L.buildings, 0, 1108);
      const wideSel = selectActivatedCols({
        buildings: L.buildings,
        cellCountByBid: map,
        scrollLeft: 0,
        clientWidth: 1108,
        alreadyActive: createEmptyActivatedBids(),
        mode: 'initial',
        direction: 1,
      });
      for (const bid of wideWin.visible) expect(wideSel.allSelected).toContain(bid);
      const wideTotal = AGE_ICON_COUNT + wideSel.allSelected.reduce((sum, bid) => sum + colImageCost(bid, map), 0);
      expect(wideTotal, `${c.en} clientWidth=1108`).toBeLessThanOrEqual(INITIAL_BUDGET_WIDE);
    }

    const { L, map } = cellCountsOf('Franks');
    const initial = selectActivatedCols({
      buildings: L.buildings,
      cellCountByBid: map,
      scrollLeft: 0,
      clientWidth: 356,
      alreadyActive: createEmptyActivatedBids(),
      mode: 'initial',
    });
    const active = mergeActivatedBids(createEmptyActivatedBids(), initial.allSelected);
    expect(mergeActivatedBids(active, initial.primary)).toBe(active);

    const marketCol = L.buildings.find((b) => b.bid === 84)!;
    const dest = jumpScrollLeft(marketCol.x, L.W - 356, marketCol.w, 356);
    const jumpSel = selectActivatedCols({
      buildings: L.buildings,
      cellCountByBid: map,
      scrollLeft: dest,
      clientWidth: 356,
      alreadyActive: active,
      mode: 'jump',
      primaryBid: 84,
    });
    expect(jumpSel.primary).toEqual([84]);
    const added = jumpSel.allSelected.filter((bid) => !active.has(bid)).reduce((sum, bid) => sum + colImageCost(bid, map), 0);
    expect(added).toBeLessThanOrEqual(JUMP_INCREMENT_BUDGET);
    // 中间列（攻城武器厂 49 / 城堡 82 / 修道院 104）不得被激活。
    for (const midBid of [49, 82, 104]) {
      expect(jumpSel.allSelected).not.toContain(midBid);
    }
    expect(hasJumpArrived(dest, { bid: 84, destScrollLeft: dest, token: 1 })).toBe(true);
    expect(hasJumpArrived(dest - 200, { bid: 84, destScrollLeft: dest, token: 1 })).toBe(false);

    const afterJump = mergeActivatedBids(active, jumpSel.allSelected);
    expect(afterJump.size).toBeGreaterThan(active.size);
    for (const bid of active) expect(afterJump.has(bid)).toBe(true);

    // 跳回已全部就绪的兵营窗口时，不额外预取屏外缓冲（0 新增）。
    const returnSel = selectActivatedCols({
      buildings: L.buildings,
      cellCountByBid: map,
      scrollLeft: 0,
      clientWidth: 314,
      alreadyActive: afterJump,
      mode: 'jump',
      primaryBid: 12,
    });
    expect(returnSel.allSelected.filter((bid) => !afterJump.has(bid))).toEqual([]);
    expect(createEmptyActivatedBids().size).toBe(0);
  });

  it('covers all 26 compact long names, slash preservation, Cuman duplicate disambiguation and uniqueness across 56 civs', () => {
    expect(Object.keys(COMPACT_TREE_NAMES)).toHaveLength(26);
    expect(wrapTreeShortName('间谍/叛徒').lines).toEqual(['间谍/', '叛徒']);
    expect(wrapTreeShortName('双手剑士').lines).toEqual(['双手', '剑士']);
    expect(wrapTreeShortName('精锐掷矛手').lines).toEqual(['精锐', '掷矛手']);
    expect(wrapTreeShortName('帕提亚战术').lines).toEqual(['帕提亚', '战术']);
    expect(wrapTreeShortName('民兵').lines).toEqual(['民兵']);
    expect(wrapTreeShortName('第一次十字军东征').lines).toEqual(['首次', '东征']);

    for (const c of civs) {
      const L = layoutTree(trees, c.en, null, exists);
      const inputs = L.cells.map((cell) => {
        const entity = cell.k === 'u' ? core.unitById[cell.id]! : cell.k === 't' ? core.techById[cell.id]! : core.buildingById[cell.id]!;
        return { triggerKey: cell.triggerKey, bid: cell.bid, row: cell.row, col: cell.col, zh: entity.zh };
      });
      const labels = buildTreeCellLabels(inputs);
      const seenByCol = new Map<number, Set<string>>();
      for (const cell of L.cells) {
        const lbl = labels.get(cell.triggerKey)!;
        expect(lbl.lines.length).toBeGreaterThanOrEqual(1);
        expect(lbl.lines.length).toBeLessThanOrEqual(2);
        let colSet = seenByCol.get(cell.bid);
        if (!colSet) {
          colSet = new Set();
          seenByCol.set(cell.bid, colSet);
        }
        expect(colSet.has(lbl.text), `${c.en} bid=${cell.bid} 重复短名: ${lbl.text}`).toBe(false);
        colSet.add(lbl.text);
      }

      if (c.en === 'Cumans') {
        const dup = L.cells
          .filter((cell) => cell.bid === 82 && (cell.id === 1233 || cell.id === 1260))
          .sort((a, b) => a.row - b.row || a.col - b.col)
          .map((cell) => labels.get(cell.triggerKey)!);
        expect(dup).toHaveLength(2);
        expect(dup[0]!.lines).toEqual(['精锐', '钦察 1']);
        expect(dup[0]!.duplicateHint).toBe('同名第 1 项');
        expect(dup[1]!.lines).toEqual(['精锐', '钦察 2']);
        expect(dup[1]!.duplicateHint).toBe('同名第 2 项');
        expect(treeCellAriaLabel('精锐钦察', dup[0]!)).toBe('精锐钦察 1');
        expect(treeCellAriaLabel('精锐钦察', dup[1]!)).toBe('精锐钦察 2');
      }
    }
  });

  it('keeps accessible names matching visible fallback labels across all 56 civs and 3 Intl.Segmenter locales', () => {
    const removeParens = (s: string) => {
      let prev = '';
      let cur = s;
      while (cur !== prev) {
        prev = cur;
        cur = cur.replace(/\([^()]*\)/g, '');
      }
      return cur;
    };
    const isSubseq = (haystack: readonly string[], needle: readonly string[]) => {
      for (let i = 0; i + needle.length <= haystack.length; i++) {
        if (needle.every((w, j) => w === haystack[i + j])) return true;
      }
      return false;
    };
    const locales = [undefined, 'zh-CN', 'en-US'] as const;
    const segmenters = locales.map((loc) => new Intl.Segmenter(loc, { granularity: 'word' }));
    const tokenize = (seg: Intl.Segmenter, s: string) => {
      const cleaned = removeParens(s.toLowerCase().normalize('NFKD')).replace(/[^\p{L}\p{N}\s]+/gu, ' ').trim();
      return [...seg.segment(cleaned)].map((part) => part.segment.trim()).filter(Boolean);
    };
    const labelSample = { compact: '精锐复合弓', lines: ['精锐', '复合弓'], text: '精锐复合弓', duplicateHint: null };
    expect(treeCellAriaLabel('精锐复合弓箭手', labelSample)).toBe('精锐复合弓箭手，精锐复合弓');
    for (const seg of segmenters) {
      expect(isSubseq(tokenize(seg, '精锐复合弓箭手，精锐复合弓'), tokenize(seg, '精锐复合弓'))).toBe(true);
      expect(isSubseq(tokenize(seg, '精锐复合弓箭手（精锐复合弓）'), tokenize(seg, '精锐复合弓'))).toBe(false);
      expect(isSubseq(tokenize(seg, '精锐复合弓箭手 (精锐复合弓)'), tokenize(seg, '精锐复合弓'))).toBe(false);
    }
    let totalCells = 0;
    let adjustedCells = 0;
    const beforeFailNodes: string[] = [];
    const beforeFailCivs = new Set<string>();
    const afterFailNodes: string[] = [];
    for (const c of civs) {
      const L = layoutTree(trees, c.en, null, exists);
      const inputs = L.cells.map((cell) => {
        const entity = cell.k === 'u' ? core.unitById[cell.id]! : cell.k === 't' ? core.techById[cell.id]! : core.buildingById[cell.id]!;
        return { triggerKey: cell.triggerKey, bid: cell.bid, row: cell.row, col: cell.col, zh: entity.zh };
      });
      const labels = buildTreeCellLabels(inputs);
      for (const cell of L.cells) {
        totalCells++;
        const entity = cell.k === 'u' ? core.unitById[cell.id]! : cell.k === 't' ? core.techById[cell.id]! : core.buildingById[cell.id]!;
        const model = buildTreePreviewModel({ kind: cell.k, id: cell.id, entity, trigger: { trigger: 'cell', mainAvail: cell.avail, cmpAvail: cell.cmpAvail }, mainCiv: { en: c.en, zh: c.zh } });
        const lbl = labels.get(cell.triggerKey)!;
        const oldName = cell.avail ? `${entity.zh}，${model.typeLabel}` : `${entity.zh}，不可用，${model.typeLabel}`;
        const cellAria = treeCellAriaLabel(entity.zh, lbl);
        const newName = cell.avail ? `${cellAria}，${model.typeLabel}` : `${cellAria}，不可用，${model.typeLabel}`;
        const visible = cell.avail ? lbl.text : `${lbl.text} 不可用`;
        if (cellAria !== entity.zh) adjustedCells++;
        if (!isSubseq(tokenize(segmenters[0]!, oldName), tokenize(segmenters[0]!, visible))) {
          beforeFailNodes.push(`${c.en}:${cell.k}${cell.id}`);
          beforeFailCivs.add(c.en);
        }
        for (let li = 0; li < segmenters.length; li++) {
          if (!isSubseq(tokenize(segmenters[li]!, newName), tokenize(segmenters[li]!, visible))) afterFailNodes.push(`${locales[li] ?? 'default'}:${c.en}:${cell.k}${cell.id}`);
        }
      }
    }
    expect([totalCells, adjustedCells, beforeFailCivs.size, beforeFailNodes.length, afterFailNodes]).toEqual([8158, 37, 14, 18, []]);
    expect(beforeFailNodes).toContain('Bulgarians:u1255');
    expect(beforeFailNodes).toContain('Cumans:u1233');
    expect(beforeFailNodes).toContain('Cumans:u1260');
  });

  it('resolves all 3497 non-null links across 56 civs including 112 cross-type links with zero drift or ambiguity', () => {
    const crossByEdge = new Map<string, string[]>();
    const perCivDelta = new Map<string, number>();
    let totalLk = 0;
    let sameTypeCount = 0;
    let ambiguousLk = 0;
    let lk440Count = 0;
    let missingLinks = 0;

    for (const c of civs) {
      const laid = layoutTree(trees, c.en, null, exists);
      const rendered = new Set(laid.lines.map((l) => `${l.d}|${l.avail ? 1 : 0}`));
      const byBid = new Map(laid.buildings.map((b) => [b.bid, b]));
      let civCross = 0;
      let civTotalLk = 0;

      for (const [bid, , , cs] of trees.t[c.en]!) {
        const b = byBid.get(bid)!;
        const pos = new Map<string, [number, number]>();
        for (const [r, col, k, id] of cs) {
          if (!exists(k, id)) continue;
          pos.set(k + id, [b.x + col * TW + TW / 2, HD + (r - 1) * TH]);
        }
        for (const [, , k, id, st, lk] of cs) {
          if (!exists(k, id) || lk == null) continue;
          totalLk++;
          civTotalLk++;
          if (lk === 440) lk440Count++;
          const q = pos.get(k + id)!;
          const same = pos.get(k + lk);
          let p = same;
          if (same) {
            sameTypeCount++;
          } else {
            const cands = (['u', 't', 'b'] as const).filter((pk) => pos.has(pk + lk));
            if (cands.length !== 1) ambiguousLk++;
            const pk = cands[0];
            if (pk) {
              p = pos.get(pk + lk);
              civCross++;
              const edge = `${bid}:${pk}${lk}->${k}${id}`;
              crossByEdge.set(edge, [...(crossByEdge.get(edge) ?? []), c.en]);
            }
          }
          if (!p) {
            missingLinks++;
            continue;
          }
          const y1 = p[1] + TH - 6;
          const y2 = q[1] + 4;
          const ym = (y1 + y2) / 2;
          const sig = `M${p[0]} ${y1}V${ym}H${q[0]}V${y2}|${st ? 1 : 0}`;
          if (!rendered.has(sig)) missingLinks++;
        }
      }
      expect(laid.lines, c.en).toHaveLength(civTotalLk);
      perCivDelta.set(c.en, civCross);
    }

    expect([totalLk, sameTypeCount, missingLinks, ambiguousLk, lk440Count]).toEqual([3497, 3385, 0, 0, 0]);
    expect(crossByEdge.get('45:u13->b199')).toHaveLength(56);
    expect(crossByEdge.get('45:b199->t906')).toHaveLength(55);
    expect(crossByEdge.get('45:b199->t906')).not.toContain('Burgundians');
    expect(crossByEdge.get('82:t690->u1260')).toEqual(['Cumans']);
    expect(crossByEdge.size).toBe(3);
    expect(perCivDelta.get('Burgundians')).toBe(1);
    expect(perCivDelta.get('Cumans')).toBe(3);
    expect([...perCivDelta.values()].filter((d) => d === 2)).toHaveLength(54);

    // Spanish castle has both u440 and t440; neither should originate or receive any connector.
    const spanishCastle = trees.t.Spanish!.find(([bid]) => bid === 82)![3].filter(([, , , id]) => id === 440);
    expect(spanishCastle.map(([, , k, id, , lk]) => [k, id, lk])).toEqual([
      ['u', 440, null],
      ['t', 440, null],
    ]);
    const esLaid = layoutTree(trees, 'Spanish', null, exists);
    const es440 = esLaid.cells.filter((cell) => cell.bid === 82 && cell.id === 440);
    expect(es440).toHaveLength(2);
    for (const cell of es440) {
      const cx = cell.x - 4 + TW / 2;
      const yTop = cell.y;
      const yBot = cell.y - 4 + TH - 6;
      expect(esLaid.lines.filter((l) => l.d.includes(`M${cx} ${yBot}V`) || l.d.endsWith(`H${cx}V${yTop}`))).toEqual([]);
    }
  });
});
