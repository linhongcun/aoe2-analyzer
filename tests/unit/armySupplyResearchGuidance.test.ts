/**
 * 阵容补给科技口径指引（S1–S4）、行级归类与结果区精准缺项测试（issue 2699）。
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { loadCore, loadTrees } from '../../src/data';
import type { ArmyCostConfig } from '../../src/domain/armyCostConfig';
import { armySupplyResearch, projectArmySupply, syncedArmySupplyTechs, type ArmySupplySettings } from '../../src/domain/armySupply';
import type { ProductionContext } from '../../src/domain/production';
import { emptyArmySupply } from '../../src/features/production/armySupplyCodec';
import {
  classifyArmySupplyResearch,
  deriveArmySupplyResearchGuidance,
  deriveArmySupplyResultBlockers,
  isShapeResearchEntry,
  plannedItemStatusText,
} from '../../src/features/production/ArmySupplySections';

let ctx: ProductionContext;

beforeAll(async () => {
  ctx = { core: await loadCore(), trees: await loadTrees() };
});

function buildCase(source: ArmyCostConfig, patch: Partial<ArmySupplySettings> = {}) {
  const research = armySupplyResearch(ctx, source);
  const settings: ArmySupplySettings = { ...emptyArmySupply(source), ...patch };
  const projected = projectArmySupply(ctx, source, settings, research);
  const syncedSet = new Set(syncedArmySupplyTechs(ctx, source, settings, research).automatic);
  return { research, settings, projected, syncedSet };
}

describe('army supply research guidance classification and copy (issue 2699)', () => {
  const gothsSource: ArmyCostConfig = {
    civ: 'Goths',
    age: '4',
    rows: [{ unit: 761, qty: '1' }, { unit: 359, qty: '1' }, { unit: 36, qty: '1' }],
    done: [],
    targets: [],
  };
  const paladinSource: ArmyCostConfig = {
    civ: 'Franks',
    age: '4',
    rows: [{ unit: 569, qty: '10' }],
    done: [],
    targets: [],
  };
  const knightSource: ArmyCostConfig = {
    civ: 'Franks',
    age: '3',
    rows: [{ unit: 38, qty: '10' }],
    done: [],
    targets: [],
  };

  it('S1: Goths 3-row ledger requires explicit opt-in and preserves valid selection counts', () => {
    const unselected = buildCase(gothsSource, { stance: '' });
    expect(classifyArmySupplyResearch(unselected.projected, unselected.settings)).toBe('S1');
    expect(unselected.projected.availablePlan).toHaveLength(2);
    expect(deriveArmySupplyResearchGuidance(unselected.projected, unselected.settings)).toMatchObject({
      state: 'S1',
      blocked: true,
      lead: '请选择科技口径',
      detail: '有 2 项计划研究可选。选择计划口径后再勾选。',
      actionKind: 'none',
      showClearInvalid: false,
      hideEmptyPlannedSection: false,
    });

    const planEmpty = buildCase(gothsSource, { stance: 'plan', planned: [] });
    expect(deriveArmySupplyResearchGuidance(planEmpty.projected, planEmpty.settings)).toMatchObject({
      state: 'S1',
      blocked: true,
      lead: '请明确选择要纳入的计划研究。',
      detail: '下方有 2 项可选，至少勾选 1 项。',
    });

    const planSelected = buildCase(gothsSource, { stance: 'plan', planned: [16, 47] });
    expect(deriveArmySupplyResearchGuidance(planSelected.projected, planSelected.settings)).toMatchObject({
      state: 'S1',
      blocked: false,
      lead: '已纳入 2 项计划研究',
      detail: '仅用于计划情景，原账本不变。',
    });

    const current = buildCase(gothsSource, { stance: 'current' });
    expect(deriveArmySupplyResearchGuidance(current.projected, current.settings)).toBeNull();
  });

  it('S2: Franks Knight empty plan avoids checkbox directive and hides duplicate empty section outside current stance', () => {
    for (const stance of ['', 'plan'] as const) {
      const c = buildCase(knightSource, { stance, rows: [{ building: 101, count: '2', confirmed: true }] });
      expect(c.research.planned).toHaveLength(0);
      expect(classifyArmySupplyResearch(c.projected, c.settings)).toBe('S2');
      const g = deriveArmySupplyResearchGuidance(c.projected, c.settings)!;
      expect(g).toMatchObject({
        state: 'S2',
        blocked: true,
        lead: '没有可纳入的计划研究',
        detail: '原账本暂无计划研究。',
        actionKind: 'add',
        showClearInvalid: false,
        hideEmptyPlannedSection: true,
      });
      expect(g.lead + g.detail).not.toContain('请明确选择要纳入的计划研究');
    }
    const planBlockers = deriveArmySupplyResultBlockers(
      buildCase(knightSource, { stance: 'plan', rows: [{ building: 101, count: '2', confirmed: true }] }).projected,
      { ...emptyArmySupply(knightSource), stance: 'plan', rows: [{ building: 101, count: '2', confirmed: true }] },
    );
    expect(planBlockers).toEqual([
      {
        kind: 'research',
        label: '科技口径',
        message: '当前无可选计划研究。改选「仅按当前已完成研究」或返回原阵容账本调整研究。',
      },
    ]);
    const current = buildCase(knightSource, { stance: 'current' });
    expect(deriveArmySupplyResearchGuidance(current.projected, current.settings)).toBeNull();
  });

  it('S3a: Franks Paladin and Galleon (row=0 prerequisite) classify strictly as shape/prerequisite upgrades', () => {
    const paladin = buildCase(paladinSource, { stance: 'plan', rows: [{ building: 101, count: '2', confirmed: true }] });
    expect(paladin.research.planned.length).toBeGreaterThanOrEqual(2);
    expect(paladin.research.planned.every(({ entry }) => isShapeResearchEntry(entry))).toBe(true);
    expect(classifyArmySupplyResearch(paladin.projected, paladin.settings)).toBe('S3a');
    expect(deriveArmySupplyResearchGuidance(paladin.projected, paladin.settings)).toMatchObject({
      state: 'S3a',
      blocked: true,
      lead: '没有可纳入的计划研究',
      detail: `${paladin.research.planned.length} 项均为形态升级或前置，由各行确认。`,
      actionKind: 'adjust',
      hideEmptyPlannedSection: false,
    });
    expect(deriveArmySupplyResultBlockers(paladin.projected, paladin.settings)).toEqual([
      {
        kind: 'research',
        label: '科技口径',
        message: '当前无可选计划研究。形态升级由各行确认。改选「仅按当前已完成研究」或返回原阵容账本调整研究。',
      },
    ]);
    for (const item of paladin.research.planned) {
      expect(plannedItemStatusText(item, { supplyEnabled: false, syncedSet: paladin.syncedSet })).toBe('逐行确认，不直接纳入');
    }

    const galleonSource: ArmyCostConfig = { civ: 'Franks', age: '4', rows: [{ unit: 442, qty: '1' }], done: [], targets: [] };
    const galleon = buildCase(galleonSource, { stance: 'plan' });
    const prereqItems = galleon.research.planned.filter(({ entry }) => entry.origins.some((o) => o.kind === 'prerequisite' && o.row === 0));
    expect(prereqItems.length).toBeGreaterThan(0);
    expect(prereqItems.every(({ entry }) => isShapeResearchEntry(entry))).toBe(true);
    expect(classifyArmySupplyResearch(galleon.projected, galleon.settings)).toBe('S3a');
  });

  it('S3b: distinguishes pure combat targets, single synced Mahayana, and mixed shape + combat targets', () => {
    const combatSource: ArmyCostConfig = { civ: 'Franks', age: '4', rows: [{ unit: 38, qty: '10' }], done: [], targets: ['t:67', 't:80'] };
    const combat = buildCase(combatSource, { stance: 'plan' });
    expect(classifyArmySupplyResearch(combat.projected, combat.settings)).toBe('S3b');
    const cg = deriveArmySupplyResearchGuidance(combat.projected, combat.settings)!;
    expect(cg.detail).toBe(`${combat.research.planned.length} 项计划研究在此均无直接选项。`);
    expect(cg.detail).not.toContain('形态升级由各行确认');
    for (const item of combat.research.planned) {
      expect(plannedItemStatusText(item, { supplyEnabled: false, syncedSet: combat.syncedSet })).toBe('无法在此直接纳入');
    }

    const mahayanaSource: ArmyCostConfig = { civ: 'Bengalis', age: '4', rows: [{ unit: 83, qty: '1' }], done: [], targets: ['t:834'] };
    const mahayanaOff = buildCase(mahayanaSource, { stance: 'plan' });
    expect(mahayanaOff.research.planned).toHaveLength(1);
    expect(classifyArmySupplyResearch(mahayanaOff.projected, mahayanaOff.settings)).toBe('S3b');
    expect(deriveArmySupplyResearchGuidance(mahayanaOff.projected, mahayanaOff.settings)?.detail).toBe('1 项计划研究在此没有直接选项。');
    expect(plannedItemStatusText(mahayanaOff.research.planned[0]!, { supplyEnabled: false, syncedSet: mahayanaOff.syncedSet })).toBe('无法在此直接纳入');

    const mahayanaOn = buildCase(mahayanaSource, {
      stance: 'plan',
      supply: { enabled: true, relics: '0', atheism: false, ships: '0', fishSource: 'deep', fishWalk: 1, fishTechs: [], foodTask: 'farm', mahayana: true },
    });
    expect(mahayanaOn.syncedSet.has(834)).toBe(true);
    expect(plannedItemStatusText(mahayanaOn.research.planned[0]!, { supplyEnabled: true, syncedSet: mahayanaOn.syncedSet })).toBe(
      '无法在此直接纳入 · 同步自原账本',
    );

    const mixedSource: ArmyCostConfig = { civ: 'Franks', age: '4', rows: [{ unit: 569, qty: '10' }], done: [], targets: ['t:67', 't:80'] };
    const mixed = buildCase(mixedSource, { stance: 'plan' });
    expect(classifyArmySupplyResearch(mixed.projected, mixed.settings)).toBe('S3b');
    expect(deriveArmySupplyResearchGuidance(mixed.projected, mixed.settings)?.detail).toBe(
      `${mixed.research.planned.length} 项计划研究在此均无直接选项。形态升级由各行确认。`,
    );
    expect(mixed.research.planned.some((i) => plannedItemStatusText(i, { supplyEnabled: false, syncedSet: mixed.syncedSet }) === '逐行确认，不直接纳入')).toBe(true);
    expect(mixed.research.planned.some((i) => plannedItemStatusText(i, { supplyEnabled: false, syncedSet: mixed.syncedSet }) === '无法在此直接纳入')).toBe(true);
  });

  it('S3c: invalid entries take priority over shape classification and synced labels', () => {
    const invalidMilitia: ArmyCostConfig = { civ: 'Bengalis', age: '4', rows: [{ unit: 74, qty: '1' }], done: [], targets: ['t:834'] };
    const militia = buildCase(invalidMilitia, { stance: 'plan' });
    expect(classifyArmySupplyResearch(militia.projected, militia.settings)).toBe('S3c');
    expect(deriveArmySupplyResearchGuidance(militia.projected, militia.settings)).toMatchObject({
      state: 'S3c',
      lead: '没有可纳入的计划研究',
      detail: '原账本含待核对的计划研究。',
      actionKind: 'review',
    });
    expect(plannedItemStatusText(militia.research.planned[0]!, { supplyEnabled: true, syncedSet: new Set([834]) })).toBe(
      '账本研究待核对，供给不计入',
    );

    const mixedInvalid: ArmyCostConfig = { civ: 'Franks', age: '4', rows: [{ unit: 569, qty: '10' }], done: [], targets: ['t:99999'] };
    const mixed = buildCase(mixedInvalid, { stance: 'plan' });
    expect(classifyArmySupplyResearch(mixed.projected, mixed.settings)).toBe('S3c');
    expect(deriveArmySupplyResearchGuidance(mixed.projected, mixed.settings)).toMatchObject({
      state: 'S3c',
      detail: '原账本含待核对的计划研究。形态升级由各行确认。',
      actionKind: 'review',
    });
  });

  it('S4: stale planned IDs only trigger in plan stance and preserve actionKind for empty vs non-empty ledgers', () => {
    const unselectedStale = buildCase(gothsSource, { stance: '', planned: [99999] });
    expect(classifyArmySupplyResearch(unselectedStale.projected, unselectedStale.settings)).toBe('S1');

    const currentStale = buildCase(paladinSource, { stance: 'current', planned: [99999] });
    expect(deriveArmySupplyResearchGuidance(currentStale.projected, currentStale.settings)).toBeNull();
    expect(currentStale.projected.researchIssue).toBe('');

    const planStaleGoths = buildCase(gothsSource, { stance: 'plan', planned: [16, 99999, 47] });
    expect(classifyArmySupplyResearch(planStaleGoths.projected, planStaleGoths.settings)).toBe('S4');
    expect(deriveArmySupplyResearchGuidance(planStaleGoths.projected, planStaleGoths.settings)).toMatchObject({
      state: 'S4',
      blocked: true,
      lead: '已选研究中有不可用项',
      detail: '部分选择在原账本或当前供给模型中无效。清除后保留有效项。',
      actionKind: 'adjust',
      showClearInvalid: true,
      hideEmptyPlannedSection: false,
    });
    expect(deriveArmySupplyResultBlockers(planStaleGoths.projected, planStaleGoths.settings)).toEqual([
      { kind: 'research', label: '科技口径', message: '请清除不可用计划研究，或改选当前口径。' },
      ...planStaleGoths.projected.rows.map((r, i) => ({ kind: 'row' as const, label: `第 ${i + 1} 行`, message: r.issue })),
    ]);

    const planStaleKnight = buildCase(knightSource, { stance: 'plan', planned: [99999] });
    expect(deriveArmySupplyResearchGuidance(planStaleKnight.projected, planStaleKnight.settings)).toMatchObject({
      state: 'S4',
      actionKind: 'add',
      hideEmptyPlannedSection: false,
    });
  });

  it('result blockers separate research-only, rows-only (preserving 1-based indices), and both-missing cases', () => {
    const rowOnly = buildCase(gothsSource, {
      stance: 'plan',
      planned: [16, 47],
      rows: [
        { building: 12, count: '1', confirmed: true },
        { building: 0, count: '1', confirmed: true },
        { building: 49, count: '', confirmed: true },
      ],
    });
    expect(deriveArmySupplyResultBlockers(rowOnly.projected, rowOnly.settings)).toEqual([
      { kind: 'row', label: '第 2 行', message: '请选择当前口径下的专用生产建筑。' },
      { kind: 'row', label: '第 3 行', message: '请填写有效的建筑座数。' },
    ]);

    const bothMissing = buildCase(paladinSource, { stance: '' });
    expect(deriveArmySupplyResultBlockers(bothMissing.projected, bothMissing.settings)).toEqual([
      { kind: 'research', label: '科技口径', message: '尚未选择。请在「确认科技口径」选择估算依据。' },
      { kind: 'row', label: '第 1 行', message: '请确认所列形态可训练。' },
    ]);

    const ready = buildCase(paladinSource, {
      stance: 'current',
      rows: [{ building: 101, count: '2', confirmed: true }],
    });
    expect(deriveArmySupplyResultBlockers(ready.projected, ready.settings)).toEqual([]);
  });
});
