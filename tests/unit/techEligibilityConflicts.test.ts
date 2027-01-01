import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { ARMY_RESEARCH } from '../../src/data/armyResearch';
import { CORE } from '../../src/data/core';
import { hasLitTreeNode } from '../../src/domain/availabilityAge';
import { buildNavalCombatBonusesAndUnmodeled, type NavalBranchEval } from '../../src/domain/civEvaluationNavalEvidence';
import type { NavalEvaluationData } from '../../src/domain/civEvaluationTypes';
import { DAT } from '../../src/domain/datEffects';
import { availableHealingTechs, DEFAULT_HEALING_CONFIG } from '../../src/domain/garrisonHealing';
import { siegeAttackerTechs } from '../../src/domain/siegeTechs';
import { simTechs } from '../../src/domain/simulator';
import { techEffectEntries } from '../../src/domain/techDetailView';
import { buildUnitCivRank } from '../../src/domain/unitCivRank';
import { TechAffects } from '../../src/features/techs/components/TechAffects';
import { TechResearchSidebarCard } from '../../src/features/techs/components/TechResearchSidebarCard';
import {
  buildTechPriceSchedule,
  detectTechQualificationConflicts,
  evaluateTechQualification,
} from '../../src/features/techs/logic/techResearchEngine';
import { loadCivEvalContext } from '../../scripts/civ_evaluation_lib';
import { SIM_CTX, TREES } from './helpers/coreContext';

const PROTO_KEYS = ['__proto__', 'constructor', 'toString'] as const;
const EXPECTED_CONFLICTS = [
  [15, 'Bulgarians', 'tree-only'],
  [15, 'Japanese', 'tree-only'],
  [15, 'Malay', 'dat-only'],
  [252, 'Mapuche', 'dat-only'],
  [321, 'Bulgarians', 'tree-only'],
  [321, 'Franks', 'tree-only'],
  [321, 'Gurjaras', 'dat-only'],
  [321, 'Saracens', 'tree-only'],
  [321, 'Shu', 'tree-only'],
  [441, 'Shu', 'dat-only'],
  [910, 'Jurchens', 'tree-only'],
] as const;

const EXPECTED_TREE_DISABLED: Record<string, number[]> = {
  Bulgarians: [15, 321],
  Franks: [321],
  Japanese: [15],
  Jurchens: [910],
  Saracens: [321],
  Shu: [321],
};

const renderWithRouter = (node: ReturnType<typeof createElement>) =>
  renderToStaticMarkup(createElement(MemoryRouter, null, node));

describe('bidirectional tech eligibility conflicts and positive-disabled filtering', () => {
  it('matches exact sparse treeDisabled payload without global disabled leaks', () => {
    expect(DAT.treeDisabled).toEqual(EXPECTED_TREE_DISABLED);
    for (const ids of Object.values(DAT.treeDisabled ?? {})) {
      expect(ids).not.toContain(408);
      expect(ids).not.toContain(1452);
    }
  });

  it('detects exactly 11 bidirectional conflicts across 199 x 56 pairs and excludes T1452/T1012-1014', () => {
    const found: [number, string, string][] = [];
    for (const tech of CORE.techs) {
      for (const c of detectTechQualificationConflicts(tech, TREES)) {
        found.push([tech.id, c.civEn, c.direction]);
      }
    }
    expect(found.sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1]))).toEqual([...EXPECTED_CONFLICTS]);
    for (const [techId, civEn, direction] of EXPECTED_CONFLICTS) {
      const tech = CORE.techById[techId]!;
      const qual = evaluateTechQualification(tech, civEn, TREES, CORE);
      expect([qual.status, qual.conflictDirection, buildTechPriceSchedule(tech, qual, null, null).kind]).toEqual([
        'conflict',
        direction,
        'paused',
      ]);
    }
    const t1452 = CORE.techById[1452]!;
    const t1452AsResearch = { ...t1452, type: 'Research' };
    expect(detectTechQualificationConflicts(t1452, TREES)).toEqual([]);
    expect(detectTechQualificationConflicts(t1452AsResearch, TREES)).toEqual([]);
    for (const c of civs) {
      if (!t1452.civs.includes(c.en)) {
        expect(evaluateTechQualification(t1452, c.en, TREES, CORE).status).toBe('unavailable');
        expect(evaluateTechQualification(t1452AsResearch, c.en, TREES, CORE).status).toBe('unavailable');
      }
    }
    for (const tid of [1012, 1013, 1014]) {
      expect(detectTechQualificationConflicts(CORE.techById[tid]!, TREES)).toEqual([]);
    }
  });

  it('eliminates all 7 positive-disabled simTechs leaks across 56 x 248 and keeps reverse 4 fail-closed', () => {
    const leaks: string[] = [];
    for (const c of civs) {
      const dis = new Set(Object.hasOwn(DAT.treeDisabled ?? {}, c.en) ? DAT.treeDisabled![c.en]! : []);
      if (!dis.size) continue;
      for (const u of CORE.units) {
        for (const item of simTechs(SIM_CTX, u, c.en)) {
          if (dis.has(item.t.id)) leaks.push(`${c.en}:u${u.id}:t${item.t.id}`);
        }
      }
    }
    expect(leaks).toEqual([]);
    expect(simTechs(SIM_CTX, CORE.unitById[532]!, 'Jurchens').some((x) => x.t.id === 910)).toBe(false);
    expect(simTechs(SIM_CTX, CORE.unitById[529]!, 'Jurchens').some((x) => x.t.id === 910)).toBe(false);
    expect(simTechs(SIM_CTX, CORE.unitById[1103]!, 'Jurchens').some((x) => x.t.id === 910)).toBe(false);
    for (const civ of ['Bulgarians', 'Franks', 'Saracens', 'Shu']) {
      expect(simTechs(SIM_CTX, CORE.unitById[83]!, civ).some((x) => x.t.id === 321)).toBe(false);
    }
    expect(simTechs(SIM_CTX, CORE.unitById[83]!, 'Gurjaras').some((x) => x.t.id === 321)).toBe(false);
    expect(simTechs(SIM_CTX, CORE.unitById[38]!, 'Mapuche').some((x) => x.t.id === 252)).toBe(false);
    expect(siegeAttackerTechs(CORE.unitById[83]!, 'Gurjaras', { techs: CORE.techs, trees: TREES })).toEqual([]);
    const healingCtx = { core: CORE, trees: TREES };
    expect(availableHealingTechs(healingCtx, { ...DEFAULT_HEALING_CONFIG, civ: 'Shu', age: 4 }).some((t) => t.id === 441)).toBe(false);
    expect(availableHealingTechs(healingCtx, { ...DEFAULT_HEALING_CONFIG, civ: 'Franks', age: 4 }).some((t) => t.id === 441)).toBe(true);
  });

  it('closes siegeTechs and unitCivRank sapper leaks for the 4 affected civs (35/56)', () => {
    const villager = CORE.unitById[83]!;
    for (const civ of ['Bulgarians', 'Franks', 'Saracens', 'Shu']) {
      expect(siegeAttackerTechs(villager, civ, { techs: CORE.techs, trees: TREES })).toEqual([]);
    }
    const rank = buildUnitCivRank(SIM_CTX, villager, 4);
    for (const civ of ['Bulgarians', 'Franks', 'Saracens', 'Shu']) {
      expect(rank.rows.find((r) => r.civ === civ)?.missingTechs.some((t) => t.id === 321)).toBe(true);
    }
    const sapperChip = rank.filterTechs.find((t) => t.id === 321);
    expect([sapperChip?.availableCount, sapperChip?.totalCount]).toEqual([35, 56]);
  });

  it('filters disabled 910 in naval evidence helper and keeps naval A4 unmodeled clean', () => {
    const navalA4 = JSON.parse(readFileSync('data/game/civ_evaluation_naval_a4.json', 'utf8')) as NavalEvaluationData;
    expect(navalA4.civs.Jurchens!.axes.fire.unmodeled).toEqual(['喷火船：充能远程攻击 · 虹吸管']);
    const evalCtx = loadCivEvalContext();
    const jurchens = evalCtx.civs.find((c) => c.en === 'Jurchens')!;
    const fireShip = evalCtx.core.unitById[529]!;
    const fakeRank = buildUnitCivRank(SIM_CTX, fireShip, 4);
    const fakeRow = fakeRank.rows.find((r) => r.civ === 'Jurchens')!;
    const branches: NavalBranchEval[] = [{
      branchId: 'fire', branchZh: '喷火船线', core: true, branchScore: 1, upgradeCompleteness: 1,
      bestUnit: { unit: fireShip, row: fakeRow, rankResult: fakeRank, missingTechs: [], effectiveMissingCount: 0, unmodeledPills: [], power: 1 },
    }];
    expect(hasLitTreeNode(evalCtx.trees, 'Jurchens', 't', 910)).toBe(true);
    const clean = buildNavalCombatBonusesAndUnmodeled(evalCtx, 'fire', jurchens, 4, { t910: 1 }, branches, () => 1);
    expect(clean.unmodeled).toEqual([]);
    const emptyDisCtx = { ...evalCtx, armyResearch: { ...evalCtx.armyResearch, civs: { ...evalCtx.armyResearch.civs, Jurchens: { ...ARMY_RESEARCH.civs.Jurchens!, disabled: [] } } } };
    const leaky = buildNavalCombatBonusesAndUnmodeled(emptyDisCtx, 'fire', jurchens, 4, { t910: 1 }, branches, () => 1);
    expect(leaky.unmodeled.some((s) => s.includes('燃烧弹'))).toBe(true);
  });

  it('guards prototype keys across conflict, simulator, siege, and naval evidence entry points', () => {
    const t15 = CORE.techById[15]!;
    const u83 = CORE.unitById[83]!;
    const evalCtx = loadCivEvalContext();
    const fakeCiv = { ...evalCtx.civs[0]!, en: '__proto__' };
    for (const key of PROTO_KEYS) {
      expect(evaluateTechQualification(t15, key, TREES, CORE).status).toBe('unavailable');
      expect(siegeAttackerTechs(u83, key, { techs: CORE.techs, trees: TREES })).toEqual([]);
      expect(simTechs(SIM_CTX, u83, key).every((x) => !x.t.civs.includes(key))).toBe(true);
    }
    expect(buildNavalCombatBonusesAndUnmodeled(evalCtx, 'fire', fakeCiv, 4, {}, [], () => 1).unmodeled).toEqual([]);
  });

  it('renders directional conflict copy, Malay 15% plain note without market link, and TechAffects conflict state', () => {
    const noop = () => undefined;
    const renderSidebar = (techId: number, civEn: string) => {
      const tech = CORE.techById[techId]!;
      const qual = evaluateTechQualification(tech, civEn, TREES, CORE);
      return renderWithRouter(createElement(TechResearchSidebarCard, {
        tech, core: CORE, building: CORE.buildingById[tech.b], trees: TREES,
        treesPending: false, treesError: false, researchPending: false, researchError: false,
        selectedCiv: civEn, selectedAge: null, hasConditionError: false, qualification: qual,
        priceSchedule: buildTechPriceSchedule(tech, qual, null, null), hasEntries: true, hasSelectedTarget: false,
        onCivChange: noop, onAgeChange: noop, onRetryResearch: noop, onToolCta: noop,
      }));
    };
    const posHtml = renderSidebar(15, 'Bulgarians');
    expect(posHtml).toContain('科技树已点亮，研究表却标为禁用。保留目录记录，暂停报价和试算。');
    expect(posHtml).not.toContain('15%');
    const malayHtml = renderSidebar(15, 'Malay');
    expect(malayHtml).toContain('科技树未点亮，研究表未标为禁用。本页暂停报价和试算，模拟器等工具暂按科技树不计入这项科技。');
    expect(malayHtml).toContain('「市场买卖」');
    expect(malayHtml).toContain('15%');
    expect(malayHtml).toContain('class="num nw">15%');
    expect(malayHtml).not.toContain('/market');
    const mapucheHtml = renderSidebar(252, 'Mapuche');
    expect(mapucheHtml).toContain('科技树未点亮，研究表未标为禁用。');
    expect(mapucheHtml).not.toContain('市场买卖');

    for (const [techId, civEn] of [[252, 'Mapuche'], [321, 'Gurjaras']] as const) {
      const tech = CORE.techById[techId]!;
      const qual = evaluateTechQualification(tech, civEn, TREES, CORE);
      const html = renderWithRouter(createElement(TechAffects, {
        tech, core: CORE, entries: techEffectEntries(tech, CORE.units, CORE.buildings),
        selectedCiv: civEn, qualification: qual, hasConditionError: false, trees: TREES,
        treesPending: false, treesError: false, researchPending: false, researchError: false,
        group: null, query: '', selectedTarget: null, activeRuleId: null,
        simPending: false, simError: false, simResult: null, excludedNotice: '',
        forceExpandedAll: false, forceExpandedLineKey: null,
        onGroupChange: noop, onQuerySubmit: noop, onClearFilters: noop, onSelectTarget: noop,
        onClearCiv: noop, onJumpConditions: noop, onOpenCivPicker: noop, onSwitchAge: noop,
        onRetrySim: noop, onCaptureLeave: noop,
      }));
      expect(html).toContain('data-t="affects-conflict"');
      expect(html).toContain('研究资格待核，暂不列出该文明的名单。');
      expect(html).not.toContain('无法研究');
    }
  });
});
