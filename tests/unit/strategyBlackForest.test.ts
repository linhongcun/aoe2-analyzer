/** 黑森林双专题（窄口封墙 + 薄林切林）纯单方 DE 188329 实算单测（issue 2666）。 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import rawStrategies from '../../data/content/map-strategies.json';
import dataSources from '../../data/sources/data_sources.json';
import rawMapModels from '../../data/game/mapModels.json';
import { DAT } from '../../src/domain/datEffects';
import { resolveMapCalibrationSummary } from '../../src/domain/mapCalibrationSummary';
import type { MapPhysicalModel } from '../../src/domain/mapModelTypes';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { MIXED_RULE } from '../../src/domain/mixedFight';
import { resolveHighlightEvidence } from '../../src/domain/strategyEvidence';
import type { StrategyCivHighlight } from '../../src/data/mapStrategies';
import { buildCalibrationMeta } from '../../src/features/strategy/strategyFormatHelpers';
import {
  buildBfChokeMatrix56,
  buildBfChokeRowEvidence,
  buildStrategyMixedDuelPendingBHref,
  computeBfChoke,
  encodeBfChokeQuery,
  isSingleUnrankedExploredChokeSample,
  parseBfChokeQuery,
} from '../../src/domain/strategyBlackForestChoke';
import {
  buildBfTreeCutMatrix56,
  buildBfTreeCutRowEvidence,
  computeTreeCutCoverageStats,
  deriveTreeCutUnitEntries,
  listTreeCutRoutesForCivAge,
  parseBfTreeCutQuery,
} from '../../src/domain/strategyBlackForestTreeCut';
import { trees } from './helpers';

const bfModel = (size: '1v1' | '2v2' | '3v3' | '4v4') =>
  rawMapModels.maps.find((m) => m.mapId === 'black-forest' && m.matchSize === size) as unknown as MapPhysicalModel;

describe('Black Forest chokepoint & tree-cut pure single-civ engines (issue 2666)', () => {
  it('fixes bombardCannonBlast, applies Mayans team -50% wall cost, checks Sicilians 4.00s, and round-trips 168 PendingB links', () => {
    const m4 = bfModel('4v4');
    const celt = computeBfChoke({ width: { value: 8, source: 'sample_default' }, wall: 'stone', builders: 3 }, 'Celts', 4, m4, CORE, trees);
    expect(celt.stone.totalCostAmount).toBe(40);
    expect(celt.stone.totalSec).toBeCloseTo(48, 2);
    expect(celt.knightsFrontRow).toBe(16);
    expect(celt.knightsOverflow).toBe(4);
    expect(celt.siegeOnagerBlast).toBe(1.5);
    expect(celt.onagerBlast).toBeNull(); // 550 superseded by 588 via u.from_
    expect(celt.bombardCannonBlast).toBeNull(); // Celts have no BBC 36
    expect(celt.scorpionPassThrough).toBe(true);

    const turk = computeBfChoke({ width: { value: 8, source: 'sample_default' }, wall: 'stone', builders: 3 }, 'Turks', 4, m4, CORE, trees);
    expect(turk.bombardCannonBlast).toBe(0.5);
    const boh = computeBfChoke({ width: { value: 8, source: 'sample_default' }, wall: 'stone', builders: 3 }, 'Bohemians', 4, m4, CORE, trees);
    expect(boh.houfniceBlast).toBe(0.7);
    expect(boh.bombardCannonBlast).toBeNull(); // 36 superseded by 1709 via u.from_
    const kor = computeBfChoke({ width: { value: 8, source: 'sample_default' }, wall: 'stone', builders: 3 }, 'Koreans', 4, m4, CORE, trees);
    expect(kor.heavyRocketCartBlast).toBe(1.25);

    // Mayans team wall -50%
    const may = computeBfChoke({ width: { value: 8, source: 'sample_default' }, wall: 'stone', builders: 3 }, 'Mayans', 4, m4, CORE, trees);
    expect(may.teamWallDiscountApplied).toBe(true);
    expect(may.palisade.unitResourceAmount).toBe(1.5);
    expect(may.stone.unitResourceAmount).toBe(2.5);

    // Sicilians 3-vil stone 4.00s / palisade 2.80s
    const sic = computeBfChoke({ width: { value: 8, source: 'sample_default' }, wall: 'stone', builders: 3 }, 'Sicilians', 4, m4, CORE, trees);
    expect(sic.stone.secPerTile).toBeCloseTo(4.0, 2);
    expect(sic.palisade.secPerTile).toBeCloseTo(2.8, 2);

    // Custom width survival
    expect(encodeBfChokeQuery({ width: { value: 8, source: 'custom' }, wall: 'stone', builders: 3 })).toEqual({ w: '8', wsrc: 'custom', wall: undefined, b: undefined });
    expect(parseBfChokeQuery(new URLSearchParams('w=8&wsrc=custom'), bfModel('1v1')).state.width).toEqual({ value: 8, source: 'custom' });
    expect(parseBfChokeQuery(new URLSearchParams('wsrc=custom'), m4).invalidFields.some((f) => f.param === 'w')).toBe(true);

    // 56x3 = 168 PendingB mixed duel links round-trip with zero errors, bPending=true, tf=c, no mb
    let count = 0;
    for (const c of civs) {
      for (const age of [2, 3, 4] as const) {
        const href = buildStrategyMixedDuelPendingBHref(
          { rule: MIXED_RULE, terrain: 'chokepoint', a: { civ: c.en, age: String(age) as '2' | '3' | '4', techs: [], rows: [{ uid: '93', qty: '5' }] } },
          dataSources,
        );
        const sp = new URLSearchParams(href.split('?')[1]);
        expect(sp.has('mb'), `${c.en}@${age} no mb`).toBe(false);
        expect(sp.get('tf'), `${c.en}@${age} tf=c`).toBe('c');
        const dec = decodeMixedDuel(sp);
        expect(dec.errors, `${c.en}@${age}`).toEqual([]);
        expect(dec.bPending, `${c.en}@${age}`).toBe(true);
        count += 1;
      }
    }
    expect(count).toBe(168);

    const matrix = buildBfChokeMatrix56(CORE, trees, 4, 3);
    expect(matrix).toHaveLength(56);
    expect(matrix.filter((r) => !r.hasStoneWall).map((r) => r.civEn)).toEqual(['Cumans', 'Goths']);
    expect(matrix.every((r) => buildBfChokeRowEvidence(r).dataBasis.length > 10)).toBe(true);
    // R1 P1-3: fixed 3-vil baseline for Armenians
    const armChoke = matrix.find((r) => r.civEn === 'Armenians')!;
    expect(armChoke.wallSecPerTile).toBeCloseTo(6.0, 2);
    expect(buildBfChokeRowEvidence(armChoke).dataBasis).toContain('6.00 秒');

    // R1 P1-1 & P2-1: unknown keys rejected & Goths/Cumans explicit wall=stone rejected
    expect(parseBfChokeQuery(new URLSearchParams('bogus=1&miners=10'), m4).invalidFields.map((f) => f.param)).toEqual(['bogus', 'miners']);
    for (const noStone of ['Goths', 'Cumans']) {
      const badStone = parseBfChokeQuery(new URLSearchParams('wall=stone'), m4, { core: CORE, trees, civ: noStone, age: 4 });
      expect(badStone.invalidFields.some((f) => f.param === 'wall'), noStone).toBe(true);
    }
  });

  it('derives exact 7 tree-cut units, real upgrade times, and covers 56/56 civs in C breakthrough including Danes', () => {
    const entries = deriveTreeCutUnitEntries(CORE.units);
    expect(entries.map((e) => e.unit.id)).toEqual([550, 588, 1907, 1942, 331, 1120, 1122]);

    expect(computeTreeCutCoverageStats(CORE, trees, 3).unionCivs).toEqual(['Khmer']);
    const impCov = computeTreeCutCoverageStats(CORE, trees, 4);
    expect(impCov.unionCivs).toHaveLength(56);
    expect(impCov.byUnitId[550]).toHaveLength(50);
    expect(impCov.byUnitId[588]).toHaveLength(15);
    expect(impCov.byUnitId[1907]).toHaveLength(4);
    expect(impCov.byUnitId[1942]).toHaveLength(3);
    expect(impCov.byUnitId[331]).toHaveLength(53);

    // Upgrade cost & time checks (Jurchens 37.5s, Celts 187.5s, Bulgarians, Danes, Wei)
    const jur = listTreeCutRoutesForCivAge(CORE, trees, 'Jurchens', 4).find((r) => r.unitId === 1907)!;
    expect(jur.upgradeCost).toEqual({ Wood: 200, Gold: 600 });
    expect(jur.upgradeBaseTimeSec).toBe(75);
    expect(jur.upgradeTimeSec).toBeCloseTo(37.5, 1);

    const bul = listTreeCutRoutesForCivAge(CORE, trees, 'Bulgarians', 4).find((r) => r.unitId === 588)!;
    expect(bul.upgradeCost).toEqual({ Food: 1125, Gold: 1500 });

    const dan = listTreeCutRoutesForCivAge(CORE, trees, 'Danes', 4).find((r) => r.unitId === 588)!;
    expect(dan.upgradeCost).toEqual({ Food: 2250, Gold: 510 });

    const wei = listTreeCutRoutesForCivAge(CORE, trees, 'Wei', 4).find((r) => r.unitId === 1942)!;
    expect(wei.upgradeCost).toEqual({});
    expect(wei.singleUnitCost).toEqual({ Wood: 131, Gold: 157.5 });

    const cel = listTreeCutRoutesForCivAge(CORE, trees, 'Celts', 4).find((r) => r.unitId === 588)!;
    expect(cel.upgradeTimeSec).toBeCloseTo(187.5, 1);

    // R1 P2-2: C column breakthrough covers ALL 56/56 civs including Danes via Knight/Light Cav fallback
    const matrix = buildBfTreeCutMatrix56(CORE, trees, 4);
    expect(matrix).toHaveLength(56);
    expect(matrix.every((r) => r.routeCount >= 1)).toBe(true);
    expect(matrix.every((r) => r.breakthroughUnits.length >= 1)).toBe(true);
    const danesRow = matrix.find((r) => r.civEn === 'Danes')!;
    expect(danesRow.breakthroughUnits).toEqual(expect.arrayContaining(['骑士', '轻型骑兵']));
    expect(matrix.every((r) => buildBfTreeCutRowEvidence(r).dataBasis.length > 10)).toBe(true);

    // R1 P1-1 & P1-3: unknown key rejected & empty castle route distinguishes N/A cost vs free upgrade
    expect(parseBfTreeCutQuery(new URLSearchParams('bogus=1'), CORE, trees, 'Khmer', 3).invalidFields.map((f) => f.param)).toEqual(['bogus']);
    const castleMatrix = buildBfTreeCutMatrix56(CORE, trees, 3);
    const armCastle = castleMatrix.find((r) => r.civEn === 'Armenians')!;
    expect(armCastle.routeCount).toBe(0);
    const armEv = buildBfTreeCutRowEvidence(armCastle).dataBasis;
    expect(armEv).toContain('当前时代无可用切林路线（费用不适用）');
    expect(armEv).not.toContain('无需升级');
    const khmCastle = castleMatrix.find((r) => r.civEn === 'Khmer')!;
    expect(buildBfTreeCutRowEvidence(khmCastle).dataBasis).toContain('无需升级');
  });

  it('preserves calibrated BF 1v1 unranked source guard and reveal breakdown', () => {
    const m1 = bfModel('1v1');
    const cal1 = resolveMapCalibrationSummary(m1);
    expect(cal1.state).toBe('calibrated');
    expect(isSingleUnrankedExploredChokeSample(cal1, m1)).toBe(false);
    const meta1 = buildCalibrationMeta('黑森林', '1v1', m1, '主隘口与通道分布');
    expect(meta1.metaLine).toContain('非排位标准 2 人局');
    expect(meta1.warningLines.join(' ')).toContain('常规视野 26 局 / 探索视野 6 局');
  });

  it('derives Ethiopians Torsion Engines (T575) blast boost uniquely across 56x4 without importing unitAoeProfile (issue 2752)', () => {
    const src = readFileSync('src/domain/strategyBlackForestChoke.ts', 'utf8');
    expect(src).not.toMatch(/from\s+['"][^'"]*unitAoeProfile/u);
    expect(src).not.toMatch(/0\.45/u);

    const m4 = bfModel('4v4');
    const hits: string[] = [];
    for (const c of civs) {
      for (const age of [1, 2, 3, 4] as const) {
        const res = computeBfChoke({ width: { value: 8, source: 'sample_default' }, wall: 'stone', builders: 3 }, c.en, age, m4, CORE, trees);
        if (res.blastTechBoost) hits.push(`${c.en}@${age}`);
      }
    }
    expect(hits).toEqual(['Ethiopians@4']);

    const eth4 = computeBfChoke({ width: { value: 8, source: 'sample_default' }, wall: 'stone', builders: 3 }, 'Ethiopians', 4, m4, CORE, trees);
    expect(eth4.onagerBlast).toBeNull(); // 550 superseded by 588 via u.from_
    expect(eth4.siegeOnagerBlast).toBe(1.5);
    expect(eth4.bombardCannonBlast).toBe(0.5);
    expect(eth4.blastTechBoost).toEqual({
      techIds: [575],
      techNames: [CORE.techById[575]!.zh],
      researchBuildingZh: '城堡',
      delta: 0.45,
      byUnitId: {
        588: { unitId: 588, base: 1.5, boosted: 1.95, delta: 0.45 },
        36: { unitId: 36, base: 0.5, boosted: 0.95, delta: 0.45 },
      },
    });
    expect(eth4.blastTechBoost!.techNames[0]).toBe('扭绞机');

    // Britons Warwolf (T461) adds 0.50 blast radius to Trebuchet (331)
    const bri4 = computeBfChoke({ width: { value: 8, source: 'sample_default' }, wall: 'stone', builders: 3 }, 'Britons', 4, m4, CORE, trees);
    expect(bri4.firepower.units.find((u) => u.unitId === 331)?.blastAdd).toBeCloseTo(0.5, 6);

    for (const age of [1, 2, 3] as const) {
      expect(computeBfChoke({ width: { value: 8, source: 'sample_default' }, wall: 'stone', builders: 3 }, 'Ethiopians', age, m4, CORE, trees).blastTechBoost).toBeUndefined();
    }
  });

  it('applies team.eco building discounts in strategyEvidence for Vikings and Mayans with zero regression on remaining 270 highlights (issue 2752)', () => {
    const findHighlight = (mapId: string, slug: string, civ: string) =>
      rawStrategies.maps
        .find((m) => m.mapId === mapId)!
        .topics.find((t) => t.slug === slug)!
        .highlights.find((h) => h.civ === civ)! as unknown as StrategyCivHighlight;

    const vikEv = resolveHighlightEvidence(findHighlight('nomad', 'dock-boom', 'Vikings'), CORE, trees, 1, null);
    expect(vikEv.dataBasis).toContain('船坞：维京实付 127.5 木（原价 150 木）');
    expect(vikEv.sourceLabel).toBe('维京团队加成（船坞省木 15%）');

    const mayEv = resolveHighlightEvidence(findHighlight('black-forest', 'chokepoint', 'Mayans'), CORE, trees, 4, null);
    expect(mayEv.dataBasis).toContain('石墙：玛雅实付 2.5 石（原价 5 石）');
    expect(mayEv.dataBasis).toContain('木栅栏：玛雅实付 1.5 木（原价 3 木）');

    const byzBf = resolveHighlightEvidence(findHighlight('black-forest', 'chokepoint', 'Byzantines'), CORE, trees, 4, null);
    const byzAr = resolveHighlightEvidence(findHighlight('arabia', 'feudal-pressure', 'Byzantines'), CORE, trees, 2, null);
    for (const ev of [byzBf, byzAr]) {
      expect(ev.condition).toBe('适用时代：黑暗时代起 · 所有建筑的生命值随时代提高（黑暗 +10%、封建 +20%、城堡 +30%、帝王 +40%）。');
    }

    const ethEv = resolveHighlightEvidence(findHighlight('black-forest', 'chokepoint', 'Ethiopians'), CORE, trees, 4, null);
    expect(ethEv.dataBasis).toContain('扭绞机（帝王时代）');

    const sicHighlight = findHighlight('nomad', 'close-neighbor', 'Sicilians');
    expect(sicHighlight.summary).not.toContain('拍城楼与首堡全场最快');
    expect(sicHighlight.summary).toContain('25.00 秒');
    expect(sicHighlight.summary).toContain('24.00 秒');

    // Verify team.eco affects ONLY Vikings nomad dock-boom and Mayans BF chokepoint among all 282 highlights
    const changed: string[] = [];
    let total = 0;
    for (const map of rawStrategies.maps) {
      for (const topic of map.topics) {
        for (const h of topic.highlights) {
          total += 1;
          const age = (h.evidenceRef.minAge ?? 1) as 1 | 2 | 3 | 4;
          const withTeam = resolveHighlightEvidence(h as unknown as StrategyCivHighlight, CORE, trees, age, null);
          const origEco = DAT.civs[h.civ]!.team.eco;
          try {
            DAT.civs[h.civ]!.team.eco = [];
            const withoutTeam = resolveHighlightEvidence(h as unknown as StrategyCivHighlight, CORE, trees, age, null);
            if (JSON.stringify(withTeam) !== JSON.stringify(withoutTeam)) {
              changed.push(`${map.mapId}:${topic.slug}:${h.column}:${h.civ}`);
            }
          } finally {
            DAT.civs[h.civ]!.team.eco = origEco;
          }
        }
      }
    }
    expect(total).toBe(282);
    expect(changed.sort()).toEqual(['black-forest:chokepoint:A:Mayans', 'nomad:dock-boom:C:Vikings']);
  });
});
