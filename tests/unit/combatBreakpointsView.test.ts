/** 升级断点看板展示模型与渲染结构单测（issue 2691）。 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { civs, loadCore, loadTrees, type Core } from '../../src/data';
import { bonusLevel } from '../../src/domain/bonusUsage';
import { computeDashboardCombatData } from '../../src/domain/dashboardCombat';
import type { BreakpointCard, BreakpointOutcome } from '../../src/domain/dashboardCombatBreakpoints';
import { makeSimContext } from '../../src/domain/simulator';
import type { Trees } from '../../src/domain/types';
import {
  BREAKPOINT_PK_NOTE,
  BREAKPOINT_SHARED_HINT,
  BREAKPOINT_SPLIT_HINT,
  buildBreakpointCardViewModel,
  canShareBreakpointMetrics,
  isBreakpointCrossed,
} from '../../src/features/dashboard/views/combatBreakpointsModel';
import { CombatBreakpointsSection } from '../../src/features/dashboard/views/CombatBreakpointsSection';

let core: Core;
let trees: Trees;
let cards: readonly BreakpointCard[];

beforeAll(async () => {
  [core, trees] = await Promise.all([loadCore(), loadTrees()]);
  cards = computeDashboardCombatData({
    ctx: makeSimContext(core.techs, trees),
    civs,
    units: core.units,
    unitById: core.unitById,
    techs: core.techs,
    trees,
    resolveBonusLevel: bonusLevel,
  }).breakpoints;
}, 30000);

const patchOutcome = (base: BreakpointOutcome, patch: Partial<BreakpointOutcome> & { acc?: number; defHp?: number }): BreakpointOutcome => ({
  ...base,
  ...patch,
  attacker: patch.acc !== undefined ? { ...base.attacker, accPercent: patch.acc } : base.attacker,
  defender: patch.defHp !== undefined ? { ...base.defender, hp: patch.defHp } : base.defender,
});

const renderSection = (list: readonly BreakpointCard[], era: 0 | 2 | 3 | 4 = 0, result: 'all' | 'crossed' | 'unchanged' = 'all') =>
  renderToStaticMarkup(
    createElement(
      StaticRouter,
      { location: '/dashboards/breakpoints' },
      createElement(CombatBreakpointsSection, { cards: list, era, result, onEraChange: () => {}, onResultChange: () => {} }),
    ),
  );

describe('combat breakpoints redesigned view (issue 2691)', () => {
  it('renders top shared guide once with all three required statements and zero per-card repetition', () => {
    const html = renderSection(cards);
    expect(html.split(BREAKPOINT_PK_NOTE)).toHaveLength(2);
    expect(html.split('单挑次数不能预测群战胜负。')).toHaveLength(2);
    expect(html.split('节省的费用按总资源折算，不代表实际可训练的数量。')).toHaveLength(2);
    expect(html.split(BREAKPOINT_SHARED_HINT)).toHaveLength(13);
    expect(html.split(BREAKPOINT_SPLIT_HINT)).toHaveLength(6);
    expect(html).not.toContain('BREAKPOINTS');
    expect(html).not.toContain('combat-redline');
    expect(html).toContain('id="dash-combat-breakpoints"');
    expect(html).toContain('id="combat-breakpoints-title"');
    expect(html).toContain('data-testid="combat-breakpoints"');
    expect(html).toContain('变化前后对照');
    expect(html).toContain('去科技模拟器体检任意对位');
  });

  it('matches all 17 card titles, HP baselines, units, hints, exceptions, and alt comparison rows', () => {
    expect(cards).toHaveLength(17);
    const vms = cards.map((card) => ({ card, vm: buildBreakpointCardViewModel(card) }));
    expect(vms.filter((x) => x.vm.shared)).toHaveLength(12);
    expect(vms.filter((x) => !x.vm.shared)).toHaveLength(5);

    expect(vms.map((x) => x.vm.displayTitle)).toEqual([
      '长戟兵只补步兵钢甲',
      '长戟兵只补鼓风炉',
      '火枪手只补射手锁甲',
      '骑士只补锻造',
      '骑士只补锻造',
      '骑士换为波斯，获得本方团队加成',
      '村民只补织布机',
      '步弓手只补箭羽',
      '弩手只补化学',
      '立陶宛骑士计入 2 圣物',
      '骑士换为西西里',
      '骑士换为西西里',
      '骑射手只补帕提亚战术',
      '重装骆驼兵只补龙脉',
      '精锐弯刀勇士只补龙脉',
      '骑士换为瓦兰吉人，获得本方团队加成',
      '精锐火矛兵换为契丹，获得本方团队加成',
    ]);

    const byId = (id: string) => vms.find((x) => x.card.id === id)!.vm;
    expect(byId('halberdier-plate-mail-franks-paladin')).toMatchObject({
      sharedHitsUnit: '击',
      displayConclusionText: '次数不变',
      defenderHpText: '60 血',
      controlNoteText: '每刀少 1 点，仍需 4 刀。不补步兵钢甲可省 450 资源，等值 7 名长戟兵，余 30。',
      altComparison: null,
    });
    expect(byId('halberdier-blast-furnace-franks-paladin')).toMatchObject({
      sharedHitsUnit: '戳',
      displayConclusionText: '伤害增加，次数不变',
      sharedDamageRowLabel: '对法兰克 · 每次伤害 / 平均伤害',
      defenderHpText: '192 血',
      controlNoteText: '不补鼓风炉可省 500 资源，等值 8 名长戟兵，余 20。',
      altComparison: { targetLabel: '通用游侠（西班牙）', hpText: '180 血', beforeText: '6', afterText: '5', unit: '戳' },
    });
    expect(byId('hand-cannoneer-ring-armor-champion')).toMatchObject({
      sharedHitsUnit: '刀',
      displayConclusionText: '次数不变',
      sharedDamageRowLabel: '对土耳其 · 每次伤害 / 平均伤害',
      defenderHpText: '50 血',
      controlNoteText: '土耳其不补射手锁甲可省 500 资源，等值 5 名火枪手，余 25。',
      altComparison: { targetLabel: '改打西班牙火枪手', hpText: '40 血', beforeText: '3', afterText: '3', unit: '刀' },
    });
    expect(byId('loom-villager-defense').defenderHpRange).toEqual({
      changed: true,
      beforeText: '25',
      afterText: '40 血',
      beforeNumeric: true,
      afterNumeric: true,
    });
    expect(byId('persian-team-knight-crossbow').displayConclusionText).toBe('攻击少打 1 次');
    expect(byId('ethiopians-royal-heirs-leitis').displayConclusionText).toBe('防守更耐打，需多打 2 次');
    expect(byId('sicilians-bdr-pikeman-knight').displayConclusionText).toBe('防守更耐打，需多打 3 次');
    expect(byId('ethiopians-royal-heirs-ratha-shotel').controlNoteText).toContain('此例不适用于蜀战车或高丽战车。');
    expect(byId('lithuanians-relic-knight').controlNoteText).toContain('2 圣物');
    expect(byId('khitans-team-firelancer-hca').controlNoteText).toContain('移速与远防差异不影响本次单向计算。');
    expect(byId('lithuanians-relic-knight').attackerTech).toEqual({ kind: 'none', beforeText: '无额外科技', afterText: '无额外科技' });
    expect(byId('loom-villager-defense').defenderTech).toEqual({ kind: 'changed', beforeText: '0 项', afterText: '1 项' });
  });

  it('handles synthetic missing, infinity, rounded-equal ranged, and divergent cases without losing accuracy', () => {
    const knightBase = cards.find((c) => c.id === 'knight-forge')!;
    const rangedBase = cards.find((c) => c.id === 'persians-castle-parthian-ca')!;

    const missingCard: BreakpointCard = {
      ...knightBase,
      id: 'synthetic-missing',
      after: patchOutcome(knightBase.after, {
        hitThreshold: Number.NaN,
        expectedHits: Number.NaN,
        damagePerHit: Number.NaN,
        expectedDamage: Number.NaN,
      }),
    };
    const vmMissing = buildBreakpointCardViewModel(missingCard);
    expect([vmMissing.shared, vmMissing.conclusionKey, vmMissing.displayConclusionText, isBreakpointCrossed(missingCard)]).toEqual([false, 'unverified', '次数待核实', false]);
    expect([vmMissing.fullHits.displayAfterText, vmMissing.fullHits.shortDeltaText, vmMissing.expectedDamage.displayAfterText]).toEqual(['未知', '差值未知', '未知']);
    const missingHtml = renderSection([missingCard]);
    expect(missingHtml).toContain('次数待核实');
    expect(missingHtml).toContain('未知');
    expect(missingHtml).toContain('差值未知');

    const infCard: BreakpointCard = {
      ...knightBase,
      id: 'synthetic-inf',
      after: patchOutcome(knightBase.after, {
        hitThreshold: Number.POSITIVE_INFINITY,
        expectedHits: Number.POSITIVE_INFINITY,
        damagePerHit: 0,
        expectedDamage: 0,
      }),
    };
    const vmInf = buildBreakpointCardViewModel(infCard);
    expect([vmInf.shared, vmInf.conclusionKey, vmInf.fullHits.displayAfterText, vmInf.fullHits.shortDeltaText]).toEqual([false, 'unverified', '无法击杀', '差值未知']);

    const oRound = patchOutcome(rangedBase.before, { attackIsMeleeSureHit: false, damagePerHit: 10, expectedDamage: 9.999, hitThreshold: 4, expectedHits: 4, acc: 99.99, defHp: 35 });
    const roundCard: BreakpointCard = { ...rangedBase, id: 'synthetic-round', before: oRound, after: oRound, meleeSureHit: false };
    const vmRound = buildBreakpointCardViewModel(roundCard);
    expect(canShareBreakpointMetrics(roundCard)).toBe(false);
    expect([vmRound.shared, vmRound.damagePerHit.displayAfterText, vmRound.expectedDamage.displayAfterText]).toEqual([false, '10', '10']);

    const oDivB = patchOutcome(rangedBase.before, { attackIsMeleeSureHit: false, damagePerHit: 10, expectedDamage: 8, hitThreshold: 4, expectedHits: 5, acc: 80, defHp: 35 });
    const oDivA = patchOutcome(rangedBase.before, { attackIsMeleeSureHit: false, damagePerHit: 11, expectedDamage: 11, hitThreshold: 4, expectedHits: 4, acc: 100, defHp: 35 });
    const divCard: BreakpointCard = { ...rangedBase, id: 'synthetic-div', before: oDivB, after: oDivA, meleeSureHit: false };
    const vmDiv = buildBreakpointCardViewModel(divCard);
    expect([vmDiv.shared, vmDiv.conclusionKey, vmDiv.displayConclusionText, isBreakpointCrossed(divCard)]).toEqual([false, 'divergent', '全命中次数不变，期望少出手', false]);
    expect([vmDiv.fullHits.shortDeltaText, vmDiv.expectedHits.shortDeltaText]).toEqual(['全命中次数不变', '少出手 1 次']);
  });
});
