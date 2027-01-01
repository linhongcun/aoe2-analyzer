import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { buildingCivNotes, simulateBuilding } from '../../src/domain/buildingSim';
import { DAT } from '../../src/domain/datEffects';
import { buildingCivBonusesForAge, buildingCivBonusGroupsForAge, civBonusesForAge, civRelicBonus, DAT_FRESH, own } from '../../src/domain/effects';
import { calculateGeneralGarrison, explainGeneralGarrison, retainLegalGarrisonConfig } from '../../src/domain/garrison/calculate';
import { getGarrisonCandidates } from '../../src/domain/garrison/snapshot';
import { computeGarrisonTechs } from '../../src/domain/garrison/techFilter';
import { GENERAL_GARRISON_DATA } from '../../src/domain/garrison/types';
import { calculateGarrisonHealing, getHealingCandidates, healingLink, maxHealingHp, readBuildingHealingParams, readHealingConfig, type HealingConfig } from '../../src/domain/garrisonHealing';
import { calculateMarket, defaultMarketConfig, defaultMarketPlan, encodeMarket, MARKET_DATA, marketCivFee, marketErrors, marketFee, marketHasGuilds, marketQuote, marketUniqueFee, type MarketPlan } from '../../src/domain/market';
import { allNumeric, civBonusNotes, civStatus, simTechs, simulate } from '../../src/domain/simulator';
import type { Trees } from '../../src/domain/types';
import Market from '../../src/features/market/Market';
import { marketFeeSource } from '../../src/features/market/marketView';
import { assembleArabiaFeudalComparisonModel, computeArabiaFeudalStage1 } from '../../src/features/strategy/comparison/arabiaFeudalComparison';
import { assembleArabiaPocketComparisonModel, computeArabiaPocketStage1 } from '../../src/features/strategy/comparison/arabiaPocketComparison';
import { CORE_CATALOG as ctx, SIM_CTX } from './helpers/coreContext';

const PROTO_KEYS = ['constructor', '__proto__', 'toString', 'valueOf', 'hasOwnProperty', 'isPrototypeOf'] as const;
const COMPARISON_FILES = [
  'src/domain/strategyArenaAntiFastImperialComparison.ts',
  'src/domain/strategyArenaCastleDropMatrix.ts',
  'src/domain/strategyArenaFastImperialComparison.ts',
  'src/domain/strategyArenaFlankAntiRamComparison.ts',
  'src/domain/strategyArenaRelicsComparison.ts',
  'src/features/strategy/comparison/arabiaFeudalComparison.ts',
  'src/features/strategy/comparison/arabiaFlankComparison.ts',
  'src/features/strategy/comparison/arabiaHillComparison.ts',
  'src/features/strategy/comparison/arabiaPocketComparison.ts',
  'src/features/strategy/components/blackForestChokeComparison.ts',
  'src/features/strategy/components/blackForestTreeCutComparison.ts',
  'src/features/strategy/components/nomadCloseNeighborComparison.ts',
  'src/features/strategy/components/nomadDockComparison.ts',
];
const BARE_ID_RE = /[（(]\d+[）)]/;

function hasNaN(value: unknown, seen = new Set<unknown>()): boolean {
  if (typeof value === 'number') return Number.isNaN(value);
  if (!value || typeof value !== 'object' || seen.has(value)) return false;
  seen.add(value);
  if (value instanceof Set) return [...value].some((v) => hasNaN(v, seen));
  if (value instanceof Map) return [...value].some(([k, v]) => hasNaN(k, seen) || hasNaN(v, seen));
  return (Array.isArray(value) ? value : Object.values(value)).some((v) => hasNaN(v, seen));
}

const normCiv = (value: unknown, civ: string): unknown => JSON.parse(JSON.stringify(value).split(civ).join('InvalidCiv'));
const marketPlan = (civ: string, patch: Partial<MarketPlan> = {}): MarketPlan => ({ ...defaultMarketPlan(), civ, ...patch });
const renderMarket = (civ: string) => {
  const cfg = defaultMarketConfig();
  cfg.plans[0] = marketPlan(civ, { unique: true });
  return renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [`/market?${encodeMarket(cfg)}`] }, createElement(Market)));
};

function baselineObjectLabels(rel: string): string[] {
  const sf = ts.createSourceFile(rel, readFileSync(resolve(process.cwd(), rel), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const found: string[] = [];
  const unwrap = (e: ts.Expression): ts.Expression =>
    ts.isAsExpression(e) || ts.isSatisfiesExpression(e) || ts.isParenthesizedExpression(e) ? unwrap(e.expression) : e;
  const collect = (expr: ts.Expression) => {
    const inner = unwrap(expr);
    for (const item of ts.isArrayLiteralExpression(inner) ? inner.elements : [inner]) {
      const obj = unwrap(item);
      if (!ts.isObjectLiteralExpression(obj)) continue;
      for (const prop of obj.properties) {
        if (!ts.isPropertyAssignment(prop) || (ts.isIdentifier(prop.name) ? prop.name.text : prop.name.getText(sf)) !== 'label') continue;
        const init = prop.initializer;
        if (ts.isStringLiteralLike(init)) found.push(init.text);
        else if (ts.isTemplateExpression(init)) found.push(init.head.text, ...init.templateSpans.map((s) => s.literal.text));
      }
    }
  };
  const visit = (node: ts.Node) => {
    const isBase = (n: ts.Node) => ts.isIdentifier(n) && (n.text === 'baseline' || n.text === 'baselines');
    if ((ts.isVariableDeclaration(node) || ts.isPropertyAssignment(node)) && isBase(node.name) && node.initializer) collect(node.initializer);
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

describe('niche tools prototype-key safety and Arabia baseline labels', () => {
  it('AC1: guards market helpers/SSR against prototype keys and keeps 56x4 DE 188329 fees identical', () => {
    const invPlan = marketPlan('InvalidCiv', { unique: true });
    const invRes = calculateMarket(invPlan);
    const invHtml = renderMarket('InvalidCiv');
    expect(invHtml).toContain('有效费率 <strong class="num nw">30%</strong> · 标准手续费');
    expect([invHtml.includes('NaN'), invHtml.includes('已研究Object')]).toEqual([false, false]);
    for (const key of PROTO_KEYS) {
      const p = marketPlan(key, { unique: true });
      const res = calculateMarket(p);
      expect([marketCivFee(key), marketUniqueFee(key), marketFee(p), marketFeeSource(p)], key).toEqual([undefined, undefined, MARKET_DATA.baseFee, '标准手续费']);
      expect([marketErrors(p), res, hasNaN(res)], key).toEqual([marketErrors(invPlan), invRes, false]);
      expect(renderMarket(key).split(encodeURIComponent(key)).join('InvalidCiv').split(key).join('InvalidCiv'), key).toBe(invHtml);
    }
    for (const c of civs) for (const guilds of [false, true]) for (const unique of [false, true]) {
      const p = marketPlan(c.en, { guilds, unique, orders: [] });
      const cf = Object.hasOwn(MARKET_DATA.civFees, c.en) ? MARKET_DATA.civFees[c.en] : undefined;
      const uf = Object.hasOwn(MARKET_DATA.uniqueFees, c.en) ? MARKET_DATA.uniqueFees[c.en] : undefined;
      const fee = cf?.fee ?? (unique ? uf?.fee : undefined) ?? (guilds && marketHasGuilds(c.en) ? MARKET_DATA.guilds.fee : MARKET_DATA.baseFee);
      const src = cf ? '文明加成' : unique && uf ? uf.name : guilds && marketHasGuilds(c.en) ? '行会' : '标准手续费';
      const res = calculateMarket(p);
      expect([marketFee(p), res.fee, marketFeeSource(p), res.quotes.Food], `${c.en}:${guilds}:${unique}`).toEqual([fee, fee, src, marketQuote(MARKET_DATA.engine.initial.Food, fee)]);
    }
  });

  it('AC2: guards effects, simulators, and garrison (frozen/unfrozen + null-proto/real trees)', () => {
    expect([own({ a: false, b: 0 }, 'a'), own({ a: false, b: 0 }, 'b'), own(undefined, 'a')]).toEqual([false, 0, undefined]);
    for (const key of PROTO_KEYS) expect([own({ a: 1 }, key), DAT_FRESH(key, '0'), DAT_FRESH('Britons', key)], key).toEqual([undefined, null, null]);
    let [freshCount, falseCount] = [0, 0];
    for (const [civ, data] of Object.entries(DAT.civs)) for (const [k, entry] of Object.entries(data.fresh)) {
      freshCount++;
      if (entry.ok === false) falseCount++;
      expect(DAT_FRESH(civ, k), `${civ}:${k}`).toBe(entry.ok);
    }
    expect(freshCount > 0 && falseCount > 0).toBe(true);

    const vil = ctx.core.unitById[83]!, knight = ctx.core.unitById[38]!, tc = ctx.core.buildingById[109]!;
    const mutableData = structuredClone(GENERAL_GARRISON_DATA);
    const safeTrees: Trees = { b: ctx.trees.b, t: Object.assign(Object.create(null), ctx.trees.t) };
    const healCfg = (civ: string, targetHp = '40'): HealingConfig => ({ buildingId: 109, civ, age: 3, unitId: 83, entry: 'enter', techs: [], currentHp: '10', targetHp });
    const genCfg = (civ: string) => ({ civ, age: 3, techs: [], rows: [{ unitId: 83, count: '5', entry: 'enter' as const }] });
    const healProbe = (gCtx: typeof ctx, civ: string) => [
      calculateGarrisonHealing(gCtx, healCfg(civ)),
      readHealingConfig(new URLSearchParams({ hv: '1', b: '109', civ, age: '3', u: '83', entry: 'enter', techs: '', current: '10', target: '40' }), gCtx),
      readBuildingHealingParams(new URLSearchParams({ hv: '1', civ, age: '3', u: '83', entry: 'enter', htechs: '', current: '10', target: '40' }), 109, gCtx),
      maxHealingHp(gCtx, healCfg(civ)), getHealingCandidates(gCtx, healCfg(civ)), healingLink(gCtx, { buildingId: 109, civ, age: 3 }),
    ];
    const genProbe = (gCtx: typeof ctx, civ: string, data: typeof GENERAL_GARRISON_DATA) => [
      calculateGeneralGarrison(gCtx, tc, genCfg(civ), data), explainGeneralGarrison(gCtx, tc, genCfg(civ), data),
      getGarrisonCandidates(gCtx, tc, genCfg(civ), data), computeGarrisonTechs(gCtx, tc, genCfg(civ), data, civStatus(gCtx.trees, civ)),
      retainLegalGarrisonConfig(gCtx, tc, genCfg('Britons'), civ, 3, data),
    ];
    for (const trees of [safeTrees, ctx.trees]) {
      const gCtx = { core: ctx.core, trees }, sCtx = { ...SIM_CTX, trees };
      const invSim = [simTechs(sCtx, vil, 'InvalidCiv'), simulate(sCtx, vil, 'InvalidCiv', 3, new Set(), new Set()), simulateBuilding(sCtx, tc, 'InvalidCiv', 3, new Set())];
      const invHeal = healProbe(gCtx, 'InvalidCiv');
      for (const data of [GENERAL_GARRISON_DATA, mutableData]) {
        const invGen = genProbe(gCtx, 'InvalidCiv', data);
        for (const key of PROTO_KEYS) {
          expect([civBonusesForAge(key, vil, 3, 3), buildingCivBonusGroupsForAge(key, tc, 3, 3), buildingCivBonusesForAge(key, tc, 3, 3), civRelicBonus(key)], key).toEqual([[], [], [], null]);
          expect([civBonusNotes(vil, key), buildingCivNotes(tc, key)], key).toEqual([[], []]);
          expect([simTechs(sCtx, vil, key), simulate(sCtx, vil, key, 3, new Set(), new Set()), simulateBuilding(sCtx, tc, key, 3, new Set())], key).toEqual(invSim);
          const [hRes, gRes] = [healProbe(gCtx, key), genProbe(gCtx, key, data)];
          expect([normCiv(hRes, key), normCiv(gRes, key), hasNaN([hRes, gRes])], key).toEqual([invHeal, invGen, false]);
        }
      }
    }
    const kSel = allNumeric(simTechs(SIM_CTX, knight, 'Franks'));
    expect(simulate(SIM_CTX, knight, 'Franks', 4, kSel, new Set()).hp).toBeGreaterThan(100);
    expect(calculateGarrisonHealing(ctx, healCfg('Britons', '25')).status).toBe('valid');
    expect(calculateGeneralGarrison(ctx, tc, genCfg('Britons'), mutableData).totalProjectiles).toBeGreaterThan(0);
  });

  it('AC3: removes Arabia bare unit IDs and guards all 13 comparison baseline labels via AST', () => {
    const feudal = assembleArabiaFeudalComparisonModel({ stage1: computeArabiaFeudalStage1(ctx.core, ctx.trees, null), currentSize: '1v1', effective1v1Status: 'ready', isCrossSize: false, evidenceByCiv: new Map() });
    const pocket = assembleArabiaPocketComparisonModel({ stage1: computeArabiaPocketStage1(ctx.core, ctx.trees, null), currentSize: '4v4', effective4v4Status: 'ready', isCrossSize: false, evidenceByCiv: new Map() });
    expect(feudal.baselines.map((b) => b.label)).toEqual(['白板斥候', '白板鹰斥候', '白板蔷琵斥候', '白板采金与转矿']);
    expect(pocket.baselines.map((b) => b.label)).toEqual(['白板斥候', '白板骑士', '白板鹰斥候', '白板蔷琵步兵']);
    expect(COMPARISON_FILES.length).toBe(13);
    for (const rel of COMPARISON_FILES) {
      const labels = baselineObjectLabels(rel);
      expect(labels.length > 0 && !labels.some((l) => BARE_ID_RE.test(l)), `${rel}: ${labels.join(',')}`).toBe(true);
    }
  });
});
