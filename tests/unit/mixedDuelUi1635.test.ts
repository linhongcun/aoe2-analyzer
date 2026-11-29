import { beforeAll, describe, expect, it } from 'vitest';
import { loadCore, loadTrees, type Core } from '../../src/data';
import { isDuelExcludedUnit } from '../../src/domain/duelBudget';
import { parseSide } from '../../src/domain/duelState';
import { decodeMixedDuel, isPureMixedDuelEntry, type MixedDuelInput, type MixedSideInput } from '../../src/domain/mixedDuelParams';
import { mixedFight, type MixedFightResult } from '../../src/domain/mixedFight';
import { makeSimContext, type SimContext } from '../../src/domain/simulator';
import type { Trees, Unit } from '../../src/domain/types';
import { resolveUnitOrForm } from '../../src/domain/unitForm';
import { unitOptionLabel } from '../../src/domain/unitOptionLabel';
import { buildDefaultMixedDuelParams, buildEnterMixedParams } from '../../src/features/duel/logic/duelKiteView';
import { resolve, type Resolved } from '../../src/features/duel/logic/duelSide';
import { GROUP_STOP_LABELS, MIXED_READY_SUMMARY, MIXED_STALE_SUMMARY, summarizeMixed } from '../../src/features/duel/logic/duelSummary';
import { formatMixedIdentitySubtitle, resolveActiveMixedPreset, resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';

let core: Core;
let trees: Trees;
let ctx: SimContext;
let fullUnits: Unit[];
let formatUnitLabel: (u: Unit) => string;

beforeAll(async () => {
  core = await loadCore();
  trees = await loadTrees();
  ctx = makeSimContext(core.techs, trees);
  fullUnits = core.units.filter((u) => u.civs.length && !isDuelExcludedUnit(u.id));
  formatUnitLabel = (u: Unit) => unitOptionLabel({ core }, u, fullUnits);
});

describe('issue 1635 summarizeMixed', () => {
  it('formats win, draw, stop states and returns null on error', () => {
    const input: MixedDuelInput = {
      rule: 'frontline-v2',
      data: 'DE-188329',
      a: { civ: 'Franks', age: '4', techs: [], team: [], rows: [{ uid: '569', qty: '10' }] },
      b: { civ: 'Japanese', age: '4', techs: [], team: [], rows: [{ uid: '359', qty: '10' }] },
    };
    const viewA = resolveMixedSide(ctx, core, input.a, 'a');
    const viewB = resolveMixedSide(ctx, core, input.b, 'b');
    const res = mixedFight(viewA.army!, viewB.army!, { recordReplay: false });
    expect(res.status).toBe('win');
    const winSummary = summarizeMixed(res, input);
    expect(winSummary).not.toBeNull();
    expect(winSummary!.winner).toBe(res.status === 'win' ? res.winner : 'draw');
    expect(winSummary!.icon).toBe('trophy');
    expect(winSummary!.headline).toContain('获胜');
    expect(winSummary!.metrics[0]!.value).toContain('游戏秒');
    expect(winSummary!.metrics[1]!.value).toContain(' / ');

    // Mirror fight for draw
    const mirrorRes = mixedFight(viewA.army!, viewA.army!, { recordReplay: false });
    expect(mirrorRes.status).toBe('draw');
    const drawSummary = summarizeMixed(mirrorRes, { ...input, b: input.a });
    expect(drawSummary).toMatchObject({ winner: 'draw', icon: 'trophy', headline: '双方同刻全灭' });
    expect(drawSummary!.metrics[1]).toEqual({ prefix: '双方均无存活', value: '' });

    // Error returns null
    expect(summarizeMixed({ status: 'error', reason: 'invalid' }, input)).toBeNull();

    // Stop states: timeout, limit, disengaged
    if (res.status === 'win') {
      const { winner: _droppedWinner, ...baseResolved } = res;
      void _droppedWinner;
      for (const stopStatus of ['timeout', 'limit', 'disengaged'] as const) {
        const stopped: MixedFightResult = { ...baseResolved, status: stopStatus };
        const stopSummary = summarizeMixed(stopped, input);
        expect(stopSummary).not.toBeNull();
        expect(stopSummary!.winner).toBe('draw');
        expect(stopSummary!.icon).toBe('info');
        expect(stopSummary!.headline).toBe(GROUP_STOP_LABELS[stopStatus]);
        expect(stopSummary!.metrics).toHaveLength(3);
      }
    }

    // Stale and ready constant summaries
    expect(MIXED_STALE_SUMMARY).toMatchObject({ winner: 'warn', icon: 'rotate-ccw', headline: '配置已变化' });
    expect(MIXED_READY_SUMMARY).toMatchObject({ winner: 'draw', icon: 'calculator', headline: '双方配置已就绪' });
  });
});

describe('issue 1635 resolveActiveMixedPreset', () => {
  const check = (side: MixedSideInput) => resolveActiveMixedPreset(side, resolveMixedSide(ctx, core, side, 'a'));

  it('derives none, current, full, custom null and avoids double-highlighting on empty tech pools', () => {
    // 1. Default 1v1 -> mixed entry (Franks Paladin vs Japanese Halberdier full imperial) -> both 'full'
    const a1 = resolve(ctx, core.unitById, parseSide('569.Franks.4.f.', { uid: 569, civ: 'Franks', age: 4, techs: 'f', team: [] }), 569) as Resolved;
    const b1 = resolve(ctx, core.unitById, parseSide('359.Japanese.4.f.', { uid: 359, civ: 'Japanese', age: 4, techs: 'f', team: [] }), 359) as Resolved;
    const params = buildEnterMixedParams(a1, b1, '1', { na: 10, nb: 10, cntA: 1, cntB: 1 }, { a: false, b: false });
    const decoded = decodeMixedDuel(params).input;
    expect(check(decoded.a)).toBe('full');
    expect(resolveActiveMixedPreset(decoded.b, resolveMixedSide(ctx, core, decoded.b, 'b'))).toBe('full');

    // 2. Empty techs -> 'none'
    expect(check({ ...decoded.a, techs: [] })).toBe('none');

    // 3. Custom subset (remove 1 tech) -> null
    expect(check({ ...decoded.a, techs: decoded.a.techs.slice(1) })).toBeNull();

    // 4. Castle age current full -> 'current'
    const knightCastle = resolve(ctx, core.unitById, parseSide('38.Franks.3.c.', { uid: 38, civ: 'Franks', age: 3, techs: 'c', team: [] }), 38) as Resolved;
    const castleParams = buildEnterMixedParams(knightCastle, b1, '1', { na: 10, nb: 10, cntA: 1, cntB: 1 }, { a: false, b: false });
    const castleSide = decodeMixedDuel(castleParams).input.a;
    expect(check(castleSide)).toBe('current');

    // 5. Dark age Militia (0 applicable techs in age 1) -> only 'none', never double-highlights
    const darkMilitia: MixedSideInput = { civ: 'Franks', age: '1', techs: [], team: [], rows: [{ uid: '74', qty: '10' }] };
    expect(check(darkMilitia)).toBe('none');
    expect(check({ ...darkMilitia, techs: ['67'] })).toBeNull();

    // 6. Malformed inputs return null (invalid age, empty rows, duplicate techs, invalid civ, blank unit row)
    expect(check({ ...decoded.a, age: '9' })).toBeNull();
    expect(check({ ...decoded.a, rows: [] })).toBeNull();
    expect(check({ ...decoded.a, techs: ['67', '67'] })).toBeNull();
    expect(check({ civ: 'NotACiv', age: '4', techs: [], team: [], rows: [{ uid: '569', qty: '10' }] })).toBeNull();
    expect(check({ civ: 'Franks', age: '4', techs: [], team: [], rows: [{ uid: '', qty: '1' }] })).toBeNull();
  });
});

describe('issue 1635 formatMixedIdentitySubtitle', () => {
  it('clears internal IDs, disambiguates all 11 dual-building + 2 cross-civ pairs + 5 subforms without double parens', () => {
    const sub = (uid: number, civ: string, age = 4) => {
      const unit = resolveUnitOrForm(core.units, core.unitById, uid)?.unit;
      return formatMixedIdentitySubtitle(unit, String(uid), formatUnitLabel, age, civ);
    };

    // Normal unique unit
    expect(sub(569, 'Franks')).toBe('Paladin · 帝王时代 · 法兰克');

    // All 11 dual-building same-name pairs
    const dualBuildingPairs: readonly [number, number, string][] = [
      [41, 759, 'Goths'],
      [555, 761, 'Goths'],
      [755, 886, 'Huns'],
      [757, 887, 'Huns'],
      [1225, 1254, 'Bulgarians'],
      [1227, 1255, 'Bulgarians'],
      [1658, 1660, 'Sicilians'],
      [1659, 1661, 'Sicilians'],
      [93, 1786, 'Sicilians'],
      [358, 1787, 'Sicilians'],
      [359, 1788, 'Sicilians'],
    ];
    for (const [idA, idB, civ] of dualBuildingPairs) {
      const aText = sub(idA, civ);
      const bText = sub(idB, civ);
      expect(aText).not.toBe(bText);
      expect(aText).not.toMatch(/\bID\b/i);
      expect(bText).not.toMatch(/\bID\b/i);
    }
    expect(sub(41, 'Goths')).toBe('Huskarl · 城堡 · 帝王时代 · 哥特');
    expect(sub(759, 'Goths')).toBe('Huskarl · 兵营 · 帝王时代 · 哥特');

    // 2 cross-civ same-name pairs (Chariot with building; Lou Chuan deduplicating English name)
    expect(sub(1759, 'Bengalis')).toBe('Ratha · 城堡 · 帝王时代 · 孟加拉');
    expect(sub(1962, 'Shu')).toBe('War Chariot · 攻城武器厂 · 帝王时代 · 蜀');
    expect(sub(1750, 'Dravidians')).toBe('Thirisadai · 帝王时代 · 达罗毗荼');
    expect(sub(1948, 'Shu')).toBe('Lou Chuan · 帝王时代 · 蜀');

    // All 5 subforms: zero double parens
    for (const [uid, civ] of [
      [1738, 'Bengalis'],
      [1740, 'Bengalis'],
      [1980, 'Shu'],
      [1252, 'Bulgarians'],
      [1253, 'Bulgarians'],
    ] as const) {
      const text = sub(uid, civ);
      expect(text).not.toContain('（');
      expect(text).not.toMatch(/\bID\b/i);
    }
    expect(sub(1738, 'Bengalis')).toBe('Ratha (Melee) · 帝王时代 · 孟加拉');

    // Special label 1260
    expect(sub(1260, 'Cumans')).toBe('Elite Kipchak · 库曼雇佣兵 · 帝王时代 · 库曼');

    // Blank row and broken ID
    expect(formatMixedIdentitySubtitle(undefined, '', formatUnitLabel, 4, 'Franks')).toBe('尚未选择单位 · 法兰克');
    const broken = formatMixedIdentitySubtitle(undefined, '9999999', formatUnitLabel, 4, 'Japanese');
    expect(broken).toBe('无效单位（编号 9999999） · 日本');
    expect(broken).not.toContain('ID');

    // Exhaustive scan across all fullUnits and subforms: zero ID leaks and zero double parens
    for (const u of fullUnits) {
      const civ = u.civs[0] ?? 'Franks';
      const label = formatUnitLabel(u);
      const subtitle = formatMixedIdentitySubtitle(u, String(u.id), formatUnitLabel, 4, civ);
      expect(label).not.toMatch(/（[^）]*（/);
      expect(subtitle).not.toMatch(/\bID\s*\d+/i);
      if (u.form) {
        const formUnit = resolveUnitOrForm(core.units, core.unitById, u.form.id)?.unit;
        expect(formUnit).toBeDefined();
        const formLabel = formatUnitLabel(formUnit!);
        const formSub = formatMixedIdentitySubtitle(formUnit, String(formUnit!.id), formatUnitLabel, 4, civ);
        expect(formLabel).not.toMatch(/（[^）]*（/);
        expect(formSub).not.toMatch(/\bID\s*\d+/i);
      }
    }
  });
});

describe('issue 1682 buildDefaultMixedDuelParams', () => {
  it('derives params char-identical to the 混编 Tab entry and decodes to full-tech imperial defaults', () => {
    const specA = parseSide(null, { uid: 569, civ: 'Franks', age: 4, techs: 'f', team: [] });
    const specB = parseSide(null, { uid: 359, civ: 'Japanese', age: 4, techs: 'f', team: [] });
    const a1 = resolve(ctx, core.unitById, specA, specA.uid) as Resolved;
    const b1 = resolve(ctx, core.unitById, specB, specB.uid) as Resolved;
    const expected = buildEnterMixedParams(a1, b1, '1', { na: 10, nb: 10, cntA: 1, cntB: 1 }, { a: false, b: false });
    const actual = buildDefaultMixedDuelParams(ctx, core.unitById);
    expect(actual).not.toBeNull();
    expect(actual!.toString()).toBe(expected.toString());
    expect(isPureMixedDuelEntry(actual!)).toBe(false);
    const decoded = decodeMixedDuel(actual!);
    expect(decoded.errors).toEqual([]);
    expect(decoded.legacy).toBe(false);
    expect(decoded.input.a.rows).toEqual([{ uid: '569', qty: '10' }]);
    expect(decoded.input.b.rows).toEqual([{ uid: '359', qty: '10' }]);
    expect(decoded.input.a.age).toBe('4');
    expect(decoded.input.b.age).toBe('4');
    expect(resolveActiveMixedPreset(decoded.input.a, resolveMixedSide(ctx, core, decoded.input.a, 'a'))).toBe('full');
    expect(resolveActiveMixedPreset(decoded.input.b, resolveMixedSide(ctx, core, decoded.input.b, 'b'))).toBe('full');
  });
});
