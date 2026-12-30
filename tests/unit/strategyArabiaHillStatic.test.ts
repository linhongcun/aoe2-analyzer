/**
 * 阿拉伯高地控坡 56 国静态伤害/HTK 纯领域核与结论格式化 P1-2 / P2-2 单测（issue 2682）。
 */
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { makeSimContext } from '../../src/domain/simulator';
import {
  checkChineseNeutralTarget,
  computeArabiaHill,
  type HillPosition,
} from '../../src/domain/strategyArabiaHill';
import {
  buildArabiaHillStatic56,
  buildArabiaHillStaticEvidence,
} from '../../src/domain/strategyArabiaHillStatic';
import { buildHillSummaryView } from '../../src/features/strategy/components/arabiaHillSummary';
import { trees } from './helpers';

describe('strategyArabiaHillStatic & hill summary safety (issue 2682)', () => {
  it('verifies DE 188329 56-civ castle crossbowman anchors, civ-less baseline, and 22 missing Thumb Ring civs', () => {
    const res = buildArabiaHillStatic56(CORE, trees, 24, 3, 'full');
    expect(res.targetCheck.neutral).toBe(true);
    expect(res.canAttack).toBe(true);
    expect(res.isRanged).toBe(true);
    expect(res.usableCount).toBe(54);
    expect(res.baselineDmgHigh).toBeCloseTo(6.25, 6);
    expect(res.baselineHtkHigh).toBe(6);
    expect(res.baselineDmgBackHigh).toBeCloseTo(3.75, 6);
    expect(res.baselineHtkBackHigh).toBe(10);

    const byCiv = new Map(res.rows.map((r) => [r.civEn, r]));
    expect(res.rows).toHaveLength(56);
    expect(res.rows.filter((r) => !r.hasUnit).map((r) => r.civEn).sort()).toEqual(['Bulgarians', 'Spanish']);

    const tatars = byCiv.get('Tatars')!;
    expect(tatars.highDmgMul).toBeCloseTo(1.5, 6);
    expect(tatars.highDefMul).toBeCloseTo(0.75, 6);
    expect(tatars.dmgHigh).toBeCloseTo(7.5, 6);
    expect(tatars.htkHigh).toBe(5);

    const bohemians = byCiv.get('Bohemians')!;
    expect(bohemians.dmgHigh).toBeCloseTo(7.5, 6);
    expect(bohemians.htkHigh).toBe(5);

    const georgians = byCiv.get('Georgians')!;
    expect(georgians.highDmgMul).toBeCloseTo(1.25, 6);
    expect(georgians.highDefMul).toBeCloseTo(0.6, 6);
    expect(georgians.lowDefMul).toBeCloseTo(1.25, 6);
    expect(georgians.dmgHigh).toBeCloseTo(6.25, 6);
    expect(georgians.htkHigh).toBe(6);
    expect(georgians.dmgBackHigh).toBeCloseTo(3, 6);
    expect(georgians.htkBackHigh).toBe(12);
    expect(georgians.hasThumbRingCastle).toBe(false);

    const italians = byCiv.get('Italians')!;
    expect(italians.dmgBackHigh).toBeCloseTo(3, 6);
    expect(italians.htkBackHigh).toBe(12);

    const vietnamese = byCiv.get('Vietnamese')!;
    expect(vietnamese.dmgBackHigh).toBeCloseTo(3.75, 6);
    expect(vietnamese.htkBackHigh).toBe(12);

    const burmese = byCiv.get('Burmese')!;
    expect(burmese.dmgBackHigh).toBeCloseTo(4.5, 6);
    expect(burmese.htkBackHigh).toBe(8);

    const missingThumb = res.rows.filter((r) => !r.hasThumbRingCastle).map((r) => r.civEn).sort();
    expect(missingThumb).toEqual([
      'Armenians', 'Aztecs', 'Bengalis', 'Bohemians', 'Britons', 'Burgundians', 'Burmese',
      'Celts', 'Franks', 'Georgians', 'Goths', 'Jurchens', 'Khmer', 'Mapuche', 'Romans',
      'Sicilians', 'Slavs', 'Teutons', 'Tupi', 'Varangians', 'Vikings', 'Wu',
    ]);
    expect(missingThumb).toHaveLength(22);

    // blocked evidence contains zero crossbowman text
    const blockedEv = buildArabiaHillStaticEvidence(tatars, '', '发', true);
    expect(blockedEv.dataBasis).not.toContain('弩手居高');
    expect(blockedEv.dataBasis).toContain('条件待修正');
  });

  it('verifies castle cavalry archer (31 comparable, Japanese 10/7, Tatars 9/8) and all 28 approved civ-less combos', () => {
    const ca = buildArabiaHillStatic56(CORE, trees, 39, 3, 'full');
    expect(ca.usableCount).toBe(31);
    expect(ca.rows.filter((r) => !r.hasUnit)).toHaveLength(25);
    expect(ca.baselineDmgHigh).toBeCloseTo(7.5, 6);
    expect(ca.baselineHtkHigh).toBe(10);
    const byCiv = new Map(ca.rows.map((r) => [r.civEn, r]));
    expect(byCiv.get('Tatars')!.dmgHigh).toBeCloseTo(9, 6);
    expect(byCiv.get('Tatars')!.htkHigh).toBe(8);
    expect(byCiv.get('Japanese')!.dmgHigh).toBeCloseTo(10, 6);
    expect(byCiv.get('Japanese')!.htkHigh).toBe(7);

    // All 28 approved neutral combos match Chinese self-hit exactly under civ-less attacker
    const simCtx = makeSimContext(CORE.techs, trees);
    const approved: Record<2 | 3 | 4, readonly number[]> = {
      2: [4, 7, 448, 93, 75, 74],
      3: [4, 24, 7, 6, 39, 448, 546, 38, 93, 358],
      4: [4, 24, 492, 7, 6, 448, 546, 38, 283, 93, 358, 359],
    };
    let count = 0;
    for (const age of [2, 3, 4] as const) {
      for (const uid of approved[age]) {
        expect(checkChineseNeutralTarget(CORE, trees, simCtx, uid, age, 'full').neutral).toBe(true);
        const s = buildArabiaHillStatic56(CORE, trees, uid, age, 'full');
        const chi = s.rows.find((r) => r.civEn === 'Chinese')!;
        expect(s.baselineDmgHigh, `age=${age} u=${uid} dmg`).toBe(chi.dmgHigh);
        expect(s.baselineHtkHigh, `age=${age} u=${uid} htk`).toBe(chi.htkHigh);
        count += 1;
      }
    }
    expect(count).toBe(28);

    // Zero-tech crossbowman & feudal archer
    const xbNone = buildArabiaHillStatic56(CORE, trees, 24, 3, 'none');
    expect(xbNone.usableCount).toBe(54);
    const feArch = buildArabiaHillStatic56(CORE, trees, 4, 2, 'full');
    expect(feArch.usableCount).toBe(56);
  });

  it('prevents Infinity/NaN/null/fake HP across non-attackable, fallback, unverified, and random-accuracy units (P1-2 & P2-2)', () => {
    const cases: readonly { civ: string; age: 2 | 3 | 4; uid: number; tech: 'full' | 'none' }[] = [
      { civ: 'Chinese', age: 3, uid: 125, tech: 'full' }, // Monk
      { civ: 'Chinese', age: 3, uid: 13, tech: 'full' }, // Fishing Ship
      { civ: 'Chinese', age: 3, uid: 128, tech: 'full' }, // Trade Cart
      { civ: 'Chinese', age: 3, uid: 1105, tech: 'full' }, // Trade Cog
      { civ: 'Chinese', age: 3, uid: 440, tech: 'full' }, // Petard (fallback)
      { civ: 'Britons', age: 3, uid: 527, tech: 'full' }, // Demolition Ship (fallback)
      { civ: 'Aztecs', age: 3, uid: 725, tech: 'full' }, // Jaguar Warrior (unverified)
      { civ: 'Chinese', age: 3, uid: 73, tech: 'full' }, // Chu Ko Nu (unverified)
    ];

    for (const c of cases) {
      for (const pos of ['high', 'flat', 'low'] as const satisfies readonly HillPosition[]) {
        const comp = computeArabiaHill({ unitId: c.uid, hillPos: pos, techTier: c.tech }, c.civ, c.age, CORE, trees);
        expect(comp.canRun2dDuel, `${c.civ}:${c.uid}:${pos}`).toBe(false);
        const view = buildHillSummaryView(comp, pos, c.civ, c.age, CORE, trees);
        const visibleText = [
          view.headline,
          view.subline,
          view.randomNotice ?? '',
          view.activeDiffNote,
          ...view.cards.flatMap((card) => [
            card.title,
            card.badgeText ?? '',
            card.mulText,
            card.dmgText,
            card.htkText,
            card.outcomeLabel,
            card.hpText,
            card.reverseText,
            card.durationText,
          ]),
        ].join(' | ');
        expect(visibleText, visibleText).not.toMatch(/Infinity|NaN|null|当前带入 PK/u);
        if ([125, 13, 128, 1105].includes(c.uid)) {
          expect(view.headline).toContain('无法普攻');
          for (const card of view.cards) {
            expect(card.outcomeLabel).toBe('双方均无法普攻');
            expect(card.hpText).toBe('无 2D 实跑');
          }
        }
        if ([440, 527].includes(c.uid)) {
          for (const card of view.cards) {
            expect(card.outcomeLabel).toBe('仅静态伤害');
            expect(card.hpText).toBe('暂无法估算余血');
          }
        }
        if ([725, 73].includes(c.uid)) {
          expect(view.subline).toContain('尚未核实通用标靶');
        }
      }
    }

    // Positive control: Tatars full-tech crossbowman
    const tat = computeArabiaHill({ unitId: 24, hillPos: 'high', techTier: 'full' }, 'Tatars', 3, CORE, trees);
    const tatView = buildHillSummaryView(tat, 'high', 'Tatars', 3, CORE, trees);
    expect(tatView.headline).toBe('居高 5 发击杀，比平地少 2 发');
    expect(tatView.randomNotice).toBeNull();
    expect(tatView.cards[0]).toMatchObject({ outcomeLabel: '己方胜', hpText: '16.25 HP', badgeText: '当前带入 PK' });
    expect(tatView.cards[1]).toMatchObject({ outcomeLabel: '同归于尽', hpText: '0.00 HP' });
    expect(tatView.cards[2]).toMatchObject({ outcomeLabel: '标靶胜', hpText: '12.50 HP' });

    // P2-2: distinguish missing Thumb Ring vs generic random accuracy
    const geo = computeArabiaHill({ unitId: 24, hillPos: 'high', techTier: 'full' }, 'Georgians', 3, CORE, trees);
    const geoView = buildHillSummaryView(geo, 'high', 'Georgians', 3, CORE, trees);
    expect(geoView.randomNotice).toBe('缺扳指，单次余血受随机命中影响。');
    expect(geoView.cards[0].hpText).toBe('11.00 HP');

    const tatNone = computeArabiaHill({ unitId: 24, hillPos: 'high', techTier: 'none' }, 'Tatars', 3, CORE, trees);
    const tatNoneView = buildHillSummaryView(tatNone, 'high', 'Tatars', 3, CORE, trees);
    expect(tatNoneView.randomNotice).toBe('当前命中率低于 100%，单次余血受随机命中影响。');
    expect(tatNoneView.randomNotice).not.toContain('缺扳指');

    const chiFeudal = computeArabiaHill({ unitId: 4, hillPos: 'high', techTier: 'full' }, 'Chinese', 2, CORE, trees);
    const chiFeudalView = buildHillSummaryView(chiFeudal, 'high', 'Chinese', 2, CORE, trees);
    expect(chiFeudalView.randomNotice).toBe('当前命中率低于 100%，单次余血受随机命中影响。');
    expect(chiFeudalView.randomNotice).not.toContain('缺扳指');
  });

  it('handles synthetic timeout (with/without HP) and disengaged states safely', () => {
    const base = computeArabiaHill({ unitId: 24, hillPos: 'high', techTier: 'full' }, 'Tatars', 3, CORE, trees);
    const [sH, sF, sL] = base.scenarios!;
    const syntheticTimeoutBoth = {
      ...base,
      scenarios: [{ ...sH, simStatus: 'timeout' as const, winner: null, hpLeftA: 12.5, hpLeftB: 15 }, sF, sL] as const,
      activeScenario: { ...sH, simStatus: 'timeout' as const, winner: null, hpLeftA: 12.5, hpLeftB: 15 },
    };
    expect(buildHillSummaryView(syntheticTimeoutBoth, 'high', 'Tatars', 3, CORE, trees).cards[0])
      .toMatchObject({ outcomeLabel: '时限内未分胜负', hpText: '己 12.50 / 靶 15.00 HP' });

    const syntheticTimeoutNull = {
      ...base,
      scenarios: [{ ...sH, simStatus: 'timeout' as const, winner: null, hpLeftA: null, hpLeftB: null }, sF, sL] as const,
      activeScenario: { ...sH, simStatus: 'timeout' as const, winner: null, hpLeftA: null, hpLeftB: null },
    };
    expect(buildHillSummaryView(syntheticTimeoutNull, 'high', 'Tatars', 3, CORE, trees).cards[0])
      .toMatchObject({ outcomeLabel: '时限内未分胜负', hpText: '未分胜负' });

    const syntheticDisengaged = {
      ...base,
      scenarios: [{ ...sH, simStatus: 'disengaged' as const, winner: null, hpLeftA: 20, hpLeftB: 20 }, sF, sL] as const,
      activeScenario: { ...sH, simStatus: 'disengaged' as const, winner: null, hpLeftA: 20, hpLeftB: 20 },
    };
    expect(buildHillSummaryView(syntheticDisengaged, 'high', 'Tatars', 3, CORE, trees).cards[0])
      .toMatchObject({ outcomeLabel: '双方脱离交战', hpText: '未分胜负' });
  });
});
