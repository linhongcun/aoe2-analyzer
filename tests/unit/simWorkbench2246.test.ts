import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { buildSimEffectiveCost } from '../../src/domain/simEffectiveCost';
import { summarizeSimResearch, type SimResearchSummary } from '../../src/domain/simResearchCost';
import { baseStats, simulate } from '../../src/domain/simulator';
import {
  applyWorkbenchPreset,
  resolveSimWorkbenchState,
  toggleWorkbenchTech,
  transitionToCiv,
  type SimCatalogInput,
  type SimReadyState,
} from '../../src/domain/simWorkbench';
import { buildUnitPortraitDps } from '../../src/domain/unitPortrait';
import { SimResearchBlock } from '../../src/features/simulator/components/SimCostAtoms';
import { SimLiveSummaryBar } from '../../src/features/simulator/components/SimLiveSummaryBar';
import { buildSimStepDiff, type SimComparableSnapshot } from '../../src/features/simulator/components/simWorkbenchDiff';
import { buildSelectedTechReceipt, buildSimTechGroups } from '../../src/features/simulator/components/simWorkbenchTechView';
import { buildSimulatorDuelHref, explainUrlAdjustments, formatActiveTransitionNotice } from '../../src/features/simulator/components/simWorkbenchUrlAudit';
import { RelicCountSelector } from '../../src/shared/ui/RelicCountSelector';
import { ctx } from './helpers';

const catalog: SimCatalogInput = {
  units: CORE.units,
  unitById: CORE.unitById,
  techById: CORE.techById,
  fam: CORE.fam,
};

function mustReady(search: string): SimReadyState {
  const s = resolveSimWorkbenchState(search, null, catalog, ctx);
  expect(s.mode).toBe('ready');
  if (s.mode !== 'ready') throw new Error(`Expected ready, got ${s.mode}`);
  return s;
}

function makeSnapshot(state: SimReadyState, overrideSummary?: SimResearchSummary): SimComparableSnapshot {
  const unit = state.resolved.unit;
  const base = baseStats(unit);
  const cur = simulate(ctx, unit, state.civ, state.age, state.sel, new Set(), undefined, state.relics);
  const dps = buildUnitPortraitDps(unit, base, cur, undefined, false);
  const effectiveCost = unit.formOrigin ? undefined : buildSimEffectiveCost(unit, 'unit', state.civ, state.age, state.sel, state.costTechs, cur.bt);
  const researchSummary = overrideSummary ?? summarizeSimResearch(state.avail, state.sel, state.civ, state.age);
  return { unit, civ: state.civ, age: state.age, sel: state.sel, base, cur, dps, effectiveCost, researchSummary };
}

describe('Issue 2246 科技模拟器并排工作台视图与差额模型', () => {
  it('中国封建斥候预演铸铁按城堡生效时代报价、勾选跨代重报血统、取消保留城堡与锻造', () => {
    const feudal = mustReady('?u=448&civ=Chinese&age=2&techs=435');
    const groupsModel = buildSimTechGroups(feudal, catalog, ctx);
    expect(groupsModel.groups[0]?.building).toBe('铁匠铺');

    const allRows = groupsModel.groups.flatMap((g) => g.rows);
    const bloodlinesRow = allRows.find((r) => r.tech.id === 435)!;
    expect(bloodlinesRow.status).toBe('selected');
    expect(bloodlinesRow.quote.cost).toEqual({ Food: 142.5, Gold: 95 });

    const ironCastingRow = allRows.find((r) => r.tech.id === 68)!;
    expect(ironCastingRow.status).toBe('upgrade-preview');
    expect(ironCastingRow.upgradeToAge).toBe(3);
    expect(ironCastingRow.quoteAge).toBe(3);
    // 城堡生效价 198 / 108，绝非无资格的封建 209 / 114
    expect(ironCastingRow.quote.cost).toEqual({ Food: 198, Gold: 108 });
    expect(ironCastingRow.hintText).toBe('升至城堡 · 同选锻造');

    const afterCheck = toggleWorkbenchTech(feudal, 68, catalog, ctx);
    expect(afterCheck.age).toBe(3);
    expect([...afterCheck.sel].sort((a, b) => a - b)).toEqual([67, 68, 435]);

    const afterSummary = summarizeSimResearch(afterCheck.avail, afterCheck.sel, afterCheck.civ, afterCheck.age);
    expect(afterSummary.cost).toMatchObject({ Food: 468, Gold: 198 });
    expect(afterSummary.time).toBe(175);

    const diff = buildSimStepDiff(makeSnapshot(feudal), makeSnapshot(afterCheck), { kind: 'toggle', techId: 68 }, CORE.techById)!;
    expect(diff.actionLabel).toBe('勾选铸铁，同选锻造');
    expect(diff.ageTransitionLabel).toBe('封建 至 城堡，整套重算');
    expect(diff.headline).toBe('攻击 5 至 7 点（本次 +2，较基础 +4）');
    expect(diff.costDiffText).toBe('实付 +325.5 食 · +103 金');
    expect(diff.timeDiffText).toBe('目录时长 +125 秒');
    expect(diff.extraCount).toBe(2);

    const afterUncheck = toggleWorkbenchTech(afterCheck, 68, catalog, ctx);
    expect(afterUncheck.age).toBe(3);
    expect([...afterUncheck.sel].sort((a, b) => a - b)).toEqual([67, 435]);
    const uncheckSummary = summarizeSimResearch(afterUncheck.avail, afterUncheck.sel, afterUncheck.civ, afterUncheck.age);
    expect(uncheckSummary.cost).toMatchObject({ Food: 270, Gold: 90 });
    expect(uncheckSummary.time).toBe(100);
  });

  it('法兰克骑士撤铸铁区分本次差额与较基础、撤锻造联撤铸铁、单勾畜牧看移速、空选再清空', () => {
    const emptyCastle = mustReady('?u=38&civ=Franks&age=3&techs=');
    const castlePreset = applyWorkbenchPreset(emptyCastle, 3, catalog, ctx);
    expect([...castlePreset.sel].sort((a, b) => a - b)).toEqual([39, 67, 68, 81, 82]);

    const afterUncheckIron = toggleWorkbenchTech(castlePreset, 68, catalog, ctx);
    const diffIron = buildSimStepDiff(makeSnapshot(castlePreset), makeSnapshot(afterUncheckIron), { kind: 'toggle', techId: 68 }, CORE.techById)!;
    expect(diffIron.actionLabel).toBe('撤掉铸铁');
    expect(diffIron.headline).toBe('攻击 12 至 11 点（本次 \u22121，较基础 +1）');
    expect(diffIron.costDiffText).toBe('实付 \u2212220 食 · \u2212120 金');
    expect(diffIron.timeDiffText).toBe('目录时长 \u221275 秒');
    expect(diffIron.extraCount).toBe(1);

    const afterUncheckForging = toggleWorkbenchTech(castlePreset, 67, catalog, ctx);
    const diffForging = buildSimStepDiff(makeSnapshot(castlePreset), makeSnapshot(afterUncheckForging), { kind: 'toggle', techId: 67 }, CORE.techById)!;
    expect(diffForging.actionLabel).toBe('撤掉锻造，联撤铸铁');
    expect(diffForging.costDiffText).toBe('实付 \u2212370 食 · \u2212120 金');
    expect(diffForging.timeDiffText).toBe('目录时长 \u2212125 秒');

    const onlyHusbandry = toggleWorkbenchTech(emptyCastle, 39, catalog, ctx);
    const diffHusb = buildSimStepDiff(makeSnapshot(emptyCastle), makeSnapshot(onlyHusbandry), { kind: 'toggle', techId: 39 }, CORE.techById)!;
    expect(diffHusb.headline).toBe('移速 1.35 至 1.49 格/秒（本次 +0.14，较基础 +0.14）');
    expect(diffHusb.costDiffText).toBe('实付 +150 食');
    expect(diffHusb.timeDiffText).toBe('目录时长 +40 秒');

    const clearAgain = applyWorkbenchPreset(emptyCastle, 'clear', catalog, ctx);
    const diffEmpty = buildSimStepDiff(makeSnapshot(emptyCastle), makeSnapshot(clearAgain), { kind: 'preset', scope: 'clear' }, CORE.techById)!;
    expect(diffEmpty.hasChanges).toBe(false);
    expect(diffEmpty.headline).toBe('已模拟属性与训练价未变');
    expect(diffEmpty.primaryJumpLabel).toBe('核对账单');
    expect(diffEmpty.costDiffText).toBe('实付不变');
    expect(diffEmpty.timeDiffText).toBe('目录时长不变');
  });

  it('仅文本、仅改造价、部分支持、无可选科技与费用未核全守卫', () => {
    const franksKnight = mustReady('?u=38&civ=Franks&age=3&techs=');
    const knightRows = buildSimTechGroups(franksKnight, catalog, ctx).groups.flatMap((g) => g.rows);
    expect(knightRows.some((r) => r.tech.id === 435)).toBe(false);
    const royalHeirsOnKnight = knightRows.find((r) => r.tech.id === 1496)!;
    expect(royalHeirsOnKnight.status).toBe('text-only');
    expect(royalHeirsOnKnight.checkable).toBe(false);
    expect(royalHeirsOnKnight.descText).toContain('仅供查阅，不计入方案。');

    const mountedXbow = mustReady('?u=2700&civ=Franks&age=3&techs=');
    const xbowRows = buildSimTechGroups(mountedXbow, catalog, ctx).groups.flatMap((g) => g.rows);
    const royalHeirsOnXbow = xbowRows.find((r) => r.tech.id === 1496)!;
    expect(royalHeirsOnXbow.checkable).toBe(true);
    expect(royalHeirsOnXbow.effectTag).toBe('cost-only');
    expect(royalHeirsOnXbow.effectTagLabel).toBe('仅改造价');

    const afterRoyalHeirs = toggleWorkbenchTech(mountedXbow, 1496, catalog, ctx);
    const diffCostOnly = buildSimStepDiff(makeSnapshot(mountedXbow), makeSnapshot(afterRoyalHeirs), { kind: 'toggle', techId: 1496 }, CORE.techById)!;
    expect(diffCostOnly.hasChanges).toBe(true);
    expect(diffCostOnly.headline).toBe('单兵训练价 40 木 · 65 金 至 40 木 · 39 金');
    expect(diffCostOnly.costDiffText).toBe('实付 +400 食 · +250 金');

    const siegeTower = mustReady('?u=1105&civ=Armenians&age=4&techs=');
    expect(buildSimTechGroups(siegeTower, catalog, ctx).hasSelectableTechs).toBe(false);

    // 任一端费用未核全时不比较总额
    const forgingKnight = toggleWorkbenchTech(franksKnight, 67, catalog, ctx);
    const unverifiedSummary: SimResearchSummary = {
      ...summarizeSimResearch(forgingKnight.avail, forgingKnight.sel, forgingKnight.civ, forgingKnight.age),
      state: 'unverified-only',
      cost: {},
      verifiedCount: 0,
      unverifiedCount: 1,
    };
    const diffUnverified = buildSimStepDiff(
      makeSnapshot(franksKnight),
      makeSnapshot(forgingKnight, unverifiedSummary),
      { kind: 'toggle', techId: 67 },
      CORE.techById,
    )!;
    expect(diffUnverified.costDiffText).toBe('费用未核全，不比较总额');
    expect(diffUnverified.timeDiffText).toBe('目录时长 +50 秒');
  });

  it('免费科技逐项账单、旧链一次性纠正提示、换兵保留项与无损导出单位 PK', () => {
    const magyars5 = mustReady('?u=38&civ=Magyars&age=3&techs=39,67,68,81,82&cmp=Mongols');
    const receipt = buildSelectedTechReceipt(magyars5);
    expect(receipt).toHaveLength(5);
    expect(
      receipt
        .filter((r) => r.quote.state === 'free')
        .map((r) => r.tech.id)
        .sort((a, b) => a - b),
    ).toEqual([67, 68]);

    const swAztecs = transitionToCiv(magyars5, 'Aztecs', catalog, ctx)!;
    const activeNotice = formatActiveTransitionNotice(magyars5, swAztecs, CORE.techById)!;
    expect(activeNotice).toContain('阿兹特克无法训练骑士，已自动切换为豹勇士');
    expect(activeNotice).toContain('蒙古无法训练豹勇士，对照文明已恢复为“不对比”');
    expect(activeNotice).toContain('保留锻造、铸铁。');

    // 旧链纠正提示
    expect(
      explainUrlAdjustments('?u=38&civ=Franks&age=3&techs=39,67,81,82&cmp=Aztecs', mustReady('?u=38&civ=Franks&age=3&techs=39,67,81,82&cmp=Aztecs'), catalog),
    ).toBe('阿兹特克无法训练骑士，已清除对照，可重新选择。');
    expect(explainUrlAdjustments('?u=38&civ=Chinese&age=2', mustReady('?u=38&civ=Chinese&age=2'), catalog)).toBe('单位最低为城堡时代，已调整时代。');
    expect(explainUrlAdjustments('?u=38&civ=Magyars&age=3&techs=68', mustReady('?u=38&civ=Magyars&age=3&techs=68'), catalog)).toBe('铸铁缺少前置，已移除。');
    expect(explainUrlAdjustments('?u=38&civ=Franks&age=3&techs=1496', mustReady('?u=38&civ=Franks&age=3&techs=1496'), catalog)).toBe(
      '王家敕令骑兵不适用于当前方案，未计入。',
    );
    expect(
      explainUrlAdjustments('?u=38&civ=Franks&age=3&techs=67,68,75,435,99999', mustReady('?u=38&civ=Franks&age=3&techs=67,68,75,435,99999'), catalog),
    ).toBe('鼓风炉未到可研究时代，已移除。血统不适用于当前方案，未计入。已忽略未知科技。');

    // 单位 PK 无损导出
    const franks4 = mustReady('?u=38&civ=Franks&age=3&techs=39,67,81,82&cmp=Mongols');
    expect(buildSimulatorDuelHref(franks4, ctx)).toEqual({ supported: true, href: '/duel?a=38.Franks.3.39-67-81-82&m=1' });

    const franksEmpty = mustReady('?u=38&civ=Franks&age=3&techs=');
    expect(buildSimulatorDuelHref(franksEmpty, ctx)).toEqual({ supported: true, href: '/duel?a=38.Franks.3.&m=1' });

    const lithRelics = mustReady('?u=38&civ=Lithuanians&age=3&techs=67&relics=4');
    expect(buildSimulatorDuelHref(lithRelics, ctx)).toEqual({ supported: true, href: '/duel?a=38.Lithuanians.3.67&m=1&ra=4' });

    const rathaMelee = mustReady('?u=1738&civ=Bengalis&age=3&techs=67,68');
    expect(buildSimulatorDuelHref(rathaMelee, ctx)).toEqual({ supported: true, href: '/duel?a=1738.Bengalis.3.67-68&m=1' });

    const cumanMerc = mustReady('?u=1260&civ=Cumans&age=4&techs=');
    expect(buildSimulatorDuelHref(cumanMerc, ctx)).toEqual({ supported: false });
  });

  it('P2-1：partial + allVerifiedFree 与 partial + 常规已核费用均保留「已核小计」标识', () => {
    const unit = CORE.unitById[38]!;
    const base = baseStats(unit);
    const partialFreeSummary: SimResearchSummary = {
      state: 'partial',
      cost: {},
      baseCost: { Food: 150 },
      time: 125,
      selectedCount: 2,
      verifiedCount: 1,
      unverifiedCount: 1,
      discountedCount: 1,
      freeCount: 1,
      decimalCount: 0,
      discounted: true,
      allFree: false,
      allVerifiedFree: true,
      costDiffersFromBase: true,
      orderConflict: null,
    };
    const partialPaidSummary: SimResearchSummary = {
      ...partialFreeSummary,
      cost: { Food: 220, Gold: 120 },
      baseCost: { Food: 220, Gold: 120 },
      discountedCount: 0,
      freeCount: 0,
      discounted: false,
      allVerifiedFree: false,
      costDiffersFromBase: false,
    };

    const blockFreeHtml = renderToStaticMarkup(createElement(SimResearchBlock, { selectedCount: 2, summary: partialFreeSummary, asLedger: true }));
    expect(blockFreeHtml).toContain('已核小计');
    expect(blockFreeHtml).toContain('0 资源');
    expect(blockFreeHtml).toContain('费用未核实，未计入金额');

    const blockPaidHtml = renderToStaticMarkup(createElement(SimResearchBlock, { selectedCount: 2, summary: partialPaidSummary }));
    expect(blockPaidHtml).toContain('已核小计');
    expect(blockPaidHtml).toContain('220 食');

    const barFreeHtml = renderToStaticMarkup(
      createElement(SimLiveSummaryBar, {
        unit,
        civ: 'Magyars',
        age: 3,
        base,
        cur: base,
        selectedCount: 2,
        summary: partialFreeSummary,
        stepDiff: null,
        onJumpResult: () => {},
        onJumpTarget: () => {},
      }),
    );
    expect(barFreeHtml).toContain('已核小计');
    expect(barFreeHtml).toContain('0 资源');

    const barPaidHtml = renderToStaticMarkup(
      createElement(SimLiveSummaryBar, {
        unit,
        civ: 'Franks',
        age: 3,
        base,
        cur: base,
        selectedCount: 2,
        summary: partialPaidSummary,
        stepDiff: null,
        onJumpResult: () => {},
        onJumpTarget: () => {},
      }),
    );
    expect(barPaidHtml).toContain('已核小计');
    expect(barPaidHtml).toContain('220 食');
  });

  it('帝王满科技动作名、同代与跨代差额播报及圣物提示变体隔离', () => {
    const emptyImp = mustReady('?u=38&civ=Franks&age=4&techs=');
    const fullImp = applyWorkbenchPreset(emptyImp, 'all', catalog, ctx);
    const fullFrom4 = applyWorkbenchPreset(emptyImp, 4, catalog, ctx);
    expect(fullImp.age).toBe(4);
    expect([...fullImp.sel].sort((a, b) => a - b)).toEqual([39, 67, 68, 75, 80, 81, 82]);
    expect([...fullFrom4.sel].sort((a, b) => a - b)).toEqual([...fullImp.sel].sort((a, b) => a - b));

    const sameAgeDiff = buildSimStepDiff(makeSnapshot(emptyImp), makeSnapshot(fullImp), { kind: 'preset', scope: 'all' }, CORE.techById)!;
    const sameAgeDiff4 = buildSimStepDiff(makeSnapshot(emptyImp), makeSnapshot(fullFrom4), { kind: 'preset', scope: 4 }, CORE.techById)!;
    expect(sameAgeDiff.actionLabel).toBe('帝王满科技');
    expect(sameAgeDiff4.actionLabel).toBe('帝王满科技');
    expect(sameAgeDiff.ageTransitionLabel).toBeNull();
    expect(sameAgeDiff.announceText).toBe(
      '本次差额：帝王满科技，攻击 10 至 14 点（本次 +4，较基础 +4），另有 4 项变化，实付 +1545 食 · +695 金，目录时长 +445 秒。',
    );
    expect(sameAgeDiff4.announceText).toBe(sameAgeDiff.announceText);

    const castlePreset = applyWorkbenchPreset(emptyImp, 3, catalog, ctx);
    const crossAgeDiff = buildSimStepDiff(makeSnapshot(castlePreset), makeSnapshot(fullImp), { kind: 'preset', scope: 'all' }, CORE.techById)!;
    expect(crossAgeDiff.actionLabel).toBe('帝王满科技');
    expect(crossAgeDiff.ageTransitionLabel).toBe('城堡 至 帝王，整套重算');
    expect(crossAgeDiff.costDiffText).toBe('实付 +625 食 · +425 金');
    expect(crossAgeDiff.timeDiffText).toBe('目录时长 +175 秒');
    expect(crossAgeDiff.announceText).toBe(
      '本次差额：帝王满科技，城堡 至 帝王，整套重算，攻击 12 至 14 点（本次 +2，较基础 +4），另有 3 项变化，实付 +625 食 · +425 金，目录时长 +175 秒。',
    );

    const repeatFullDiff = buildSimStepDiff(makeSnapshot(fullImp), makeSnapshot(fullImp), { kind: 'preset', scope: 'all' }, CORE.techById)!;
    expect(repeatFullDiff.actionLabel).toBe('帝王满科技');
    expect(repeatFullDiff.ageTransitionLabel).toBeNull();
    expect(repeatFullDiff.hasChanges).toBe(false);

    const darkVil = mustReady('?u=83&civ=Franks&age=1&techs=');
    const fullVil = applyWorkbenchPreset(darkVil, 'all', catalog, ctx);
    const darkCrossDiff = buildSimStepDiff(makeSnapshot(darkVil), makeSnapshot(fullVil), { kind: 'preset', scope: 'all' }, CORE.techById)!;
    expect(darkCrossDiff.actionLabel).toBe('帝王满科技');
    expect(darkCrossDiff.ageTransitionLabel).toBe('黑暗 至 帝王，整套重算');

    const simHint = renderToStaticMarkup(
      createElement(RelicCountSelector, { variant: 'sim', value: 4, maxRelics: 4, perRelicAtk: 1, maxAtk: 4, ageLocked: false, onChange: () => {} }),
    );
    const duelHint = renderToStaticMarkup(
      createElement(RelicCountSelector, {
        variant: 'duel',
        side: 'a',
        value: 4,
        maxRelics: 4,
        perRelicAtk: 1,
        maxAtk: 4,
        ageLocked: false,
        onChange: () => {},
      }),
    );
    const mixedHint = renderToStaticMarkup(
      createElement(RelicCountSelector, {
        variant: 'mixed',
        side: 'a',
        value: 4,
        maxRelics: 4,
        perRelicAtk: 1,
        maxAtk: 4,
        ageLocked: false,
        matchedUnits: ['游侠'],
        onChange: () => {},
      }),
    );
    expect(simHint).toContain('（城堡时代起）。帝王满科技、时代预设和清空都不改这里。');
    expect(duelHint).toContain('（城堡时代起）。满科技和时代预设不改这里。');
    expect(mixedHint).toContain('；满科技不改这里。');
  });
});
