import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildArmyCostUsage, formatArmyCostUsageJson } from '../../scripts/army_cost_usage_lib';
// @ts-expect-error 纯 JS 分层脚本
import { parseImports } from '../../scripts/check-layers.mjs';
import { validateDocument } from '../../scripts/content-schema.mjs';
import { civs, loadCore } from '../../src/data';
import { ARMY_COST_USAGE } from '../../src/data/armyCostUsage';
import { ARMY_RESEARCH } from '../../src/data/armyResearch';
import { CORE } from '../../src/data/core';
import { ARMY_RES, armyResearchChoices, emptyArmyCost, evaluateArmyCost, researchKey } from '../../src/domain/armyCost';
import { BONUS_USAGE_CIVS, bonusLevel, bonusUsage, LEVEL_ZH, showEcoSourceTag, USAGE_TOOL_ZH, type BonusLevel } from '../../src/domain/bonusUsage';
import { CIV_MECHANISM_KEYS } from '../../src/domain/buildSim';
import { allCivBonuses, bonusExample, type CivBonusEnt } from '../../src/domain/civBonus';
import { linkify } from '../../src/domain/linker';
import { BONUS_USAGE_EXCLUDED, PARITY_EXCLUDED } from '../../src/domain/mechanismExclusions';
import { UNHANDLED_RES } from '../../src/domain/unhandledRes';
import { DuelModelNote } from '../../src/features/duel/components/DuelModelNote';
import { MixedRules } from '../../src/features/duel/components/MixedStaticBuildingFallback';
import ChargeAttack710 from '../../src/features/techs/components/ChargeAttack710';
import { PRODUCTION_UNLOCK_TECH_IDS, productionUnits } from '../../src/domain/production';
import { PRODUCTION_MODE_LABELS } from '../../src/domain/productionMode';
import BonusBody, { arrangeUsageLines, BonusBodyContent, bonusWordingKind, type UsageDisplayLine } from '../../src/shared/ui/BonusBody';
import { CORE_CATALOG as ctx } from './helpers/coreContext';

const ALL = allCivBonuses(civs);
const byId = (id: string): CivBonusEnt => ALL.find((b) => b.id === id)!;
const renderBody = (b: CivBonusEnt, variant: 'default' | 'evidence' = 'default', head = false) =>
  renderToStaticMarkup(createElement(StaticRouter, { location: `/civ/${b.civ}/bonus/${b.idx}` }, createElement(BonusBodyContent, { b, core: CORE, head, variant })));
const occurrences = (html: string, text: string) => html.split(text).length - 1;
const mentionHtml = (html: string) => /<div class="uchips" data-t="bonus-mention-chips">([\s\S]*?)<\/div>/u.exec(html)?.[1] ?? '';
const isUnitProp = (b: CivBonusEnt) => b.unitFx.length > 0 || b.teamFx.length > 0 || b.techFx.length > 0 || Boolean(b.relicFx);
const isBldgProp = (b: CivBonusEnt) => b.bldFx.length > 0 || b.teamBld.length > 0;
const levelClass: Record<BonusLevel, string> = { all: 'ok', part: 'part', none: 'txt' };

function transitiveClosure(roots: readonly string[]): Set<string> {
  const seen = new Set<string>();
  const q = [...roots];
  while (q.length) {
    const rel = q.shift()!;
    if (seen.has(rel)) continue;
    seen.add(rel);
    if (!/\.(?:ts|tsx|mjs|js)$/u.test(rel)) continue;
    for (const edge of parseImports(resolve(rel))) if (edge.to && !seen.has(edge.to)) q.push(edge.to);
  }
  return seen;
}

const EXPECTED_HALF_TIDS: Readonly<Record<string, readonly number[]>> = {
  'Koreans-2': [211, 212, 219], 'Burmese-3': [45, 46, 230, 231, 233, 252, 316, 319, 438],
  'Italians-2': [34, 35, 47, 93, 373, 374, 375, 376, 905, 907, 908, 909], 'Jurchens-3': [239, 321, 377, 980],
  'Turks-2': [47, 376], 'Burgundians-0': [48, 213, 249], 'Vietnamese-1': [213, 249], 'Muisca-4': [48],
  'Chinese-1': [
    22, 34, 35, 39, 45, 46, 47, 48, 52, 67, 68, 74, 75, 76, 77, 80, 81, 82, 93, 96, 98, 100, 197, 199, 200, 201, 207, 209, 211, 212, 213, 215, 217, 219, 222,
    230, 231, 233, 237, 239, 244, 249, 252, 254, 255, 264, 319, 321, 362, 373, 374, 375, 429, 435, 437, 438, 602, 905, 908, 909, 980, 982,
  ],
};
const NEWLY_COUNTED_20 = (
  'Bulgarians-0 Burmese-3 Danes-2 Ethiopians-2 Khitans-3 Koreans-2 Tatars-3 Tupi-3 Wu-3 ' +
  'Bulgarians-1 Burgundians-1 Dravidians-3 Italians-2 Jurchens-3 Magyars-2 Malay-1 Poles-3 Slavs-1 Spanish-2 Turks-2'
).split(' ');

describe('全站 56 文明 bonusUsage 接入「阵容新增费用」与机制派生', () => {
  it('56 文明 × 4 时代 evaluateArmyCost 独立对账（24 国 27 条）、经济作用域、Schema 与导入隔离', () => {
    const built = buildArmyCostUsage(ctx, ARMY_RESEARCH);
    expect([built, formatArmyCostUsageJson(built)]).toEqual([ARMY_COST_USAGE, readFileSync('data/game/army_cost_usage.json', 'utf8')]);
    const hitIds = Object.keys(ARMY_COST_USAGE.bonuses).sort();
    expect([hitIds.length, new Set(hitIds.map((id) => id.split('-')[0]!)).size]).toEqual([27, 24]);

    const rawByCiv: Record<string, number[]> = {};
    for (const c of civs) {
      const tids = new Set<number>();
      for (const age of [1, 2, 3, 4]) {
        const rows = productionUnits(ctx, { civ: c.en, age, techs: [...PRODUCTION_UNLOCK_TECH_IDS], rows: [], walk: 0, farm: 0 }).map((u) => ({ unit: u.id, qty: '1' }));
        const shapeCfg = { ...emptyArmyCost(c.en, String(age)), rows };
        const choices = armyResearchChoices(ctx, shapeCfg, false, ARMY_RESEARCH);
        const results = [evaluateArmyCost(ctx, shapeCfg, ARMY_RESEARCH), evaluateArmyCost(ctx, { ...shapeCfg, targets: choices.map(researchKey) }, ARMY_RESEARCH)];
        for (const tid of choices) {
          const entry = results[1]!.ledger.find((e) => e.id === tid);
          if (entry?.status === 'invalid' && entry.problem === 'price') results.push(evaluateArmyCost(ctx, { ...shapeCfg, targets: [researchKey(tid)] }, ARMY_RESEARCH));
        }
        for (const res of results) {
          for (const e of res.ledger) {
            if (e.id === null || e.status === 'invalid' || !e.quote?.cost || !e.quote.baseCost) continue;
            if (ARMY_RES.every((r) => (e.quote!.cost![r] ?? 0) <= (e.quote!.baseCost![r] ?? 0) + 1e-9) && ARMY_RES.some((r) => (e.quote!.cost![r] ?? 0) < (e.quote!.baseCost![r] ?? 0) - 1e-9)) tids.add(e.id);
          }
        }
      }
      if (tids.size) rawByCiv[c.en] = [...tids].sort((a, b) => a - b);
    }
    const indexByCiv: Record<string, number[]> = {};
    for (const [id, entry] of Object.entries(ARMY_COST_USAGE.bonuses)) {
      const civEn = id.split('-')[0]!;
      indexByCiv[civEn] = [...new Set([...(indexByCiv[civEn] ?? []), ...entry.tids])].sort((a, b) => a - b);
    }
    expect(rawByCiv).toEqual(indexByCiv);
    for (const [id, tids] of Object.entries(EXPECTED_HALF_TIDS)) expect(ARMY_COST_USAGE.bonuses[id]?.tids, id).toEqual(tids);
    for (const id of NEWLY_COUNTED_20) expect([showEcoSourceTag(byId(id)), bonusLevel(byId(id)) !== 'none'], id).toEqual([false, true]);
    for (const b of ALL.filter((x) => x.team)) expect(bonusUsage(b).some((l) => l.tool === 'armyCost')).toBe(false);
    expect(USAGE_TOOL_ZH.armyCost).toBe(PRODUCTION_MODE_LABELS.army);

    // 经济研究作用域 + 自动前置 + 冲突回退
    for (const [civEn, bonusId, Wood, Gold] of [['Italians', 'Italians-2', 300, 236.25], ['Chinese', 'Chinese-1', 340, 267.75]] as const) {
      const rows = productionUnits(ctx, { civ: civEn, age: 4, techs: [...PRODUCTION_UNLOCK_TECH_IDS], rows: [], walk: 0, farm: 0 }).map((u) => ({ unit: u.id, qty: '1' }));
      expect(evaluateArmyCost(ctx, { ...emptyArmyCost(civEn, '4'), rows }, ARMY_RESEARCH).ledger.find((e) => e.id === 35)).toMatchObject({ status: 'planned', cost: { Wood, Gold } });
      expect(ARMY_COST_USAGE.bonuses[bonusId]?.tids).toContain(35);
    }
    const burg = (rows: { unit: number; qty: string }[]) => evaluateArmyCost(ctx, { ...emptyArmyCost('Burgundians', '4'), rows, targets: ['t:48', 't:213', 't:249'] }).ledger;
    expect([burg([{ unit: 38, qty: '1' }]).find((e) => e.id === 213)?.status, burg([{ unit: 83, qty: '1' }]).find((e) => e.id === 213)?.cost, burg([{ unit: 128, qty: '1' }]).find((e) => e.id === 48)?.cost, burg([]).find((e) => e.id === 48)?.status]).toEqual([
      'invalid', { Food: 105, Wood: 50 }, { Food: 120, Gold: 200 }, 'planned',
    ]);

    // Schema 负例 & 导入闭包隔离 & CIV_MECHANISM_KEYS 派生
    const file = 'data/game/army_cost_usage.json';
    const valid = JSON.parse(readFileSync(file, 'utf8'));
    expect(validateDocument(file, valid).valid).toBe(true);
    for (const mut of [
      (d: typeof valid) => { d.bonuses['Bad-team'] = { tids: [1], allFree: true, ecoOnlyUnits: [] }; },
      (d: typeof valid) => { d.bonuses['Danes-2'].tids = []; },
      (d: typeof valid) => { d.bonuses['Danes-2'].extra = 1; },
    ]) {
      const copy = structuredClone(valid);
      mut(copy);
      expect(validateDocument(file, copy).valid).toBe(false);
    }
    const consumer = transitiveClosure([
      'src/domain/bonusUsage.ts', 'src/shared/ui/BonusBody.tsx', 'src/features/bonuses/components/BonusList.tsx',
      'src/features/bonuses/components/BonusDetail.tsx', 'src/features/civs/components/CivDetail.tsx', 'src/features/civs/components/BonusEvidenceDialog.tsx',
    ]);
    expect([consumer.has('data/game/army_research.json'), consumer.has('src/data/armyResearch.ts'), consumer.has('src/domain/armyCost.ts'), consumer.has('data/game/army_cost_usage.json')]).toEqual([
      false, false, false, true,
    ]);
    const generator = transitiveClosure(['scripts/army_cost_usage_build.ts', 'scripts/army_cost_usage_lib.ts']);
    expect([generator.has('data/game/army_cost_usage.json'), generator.has('src/data/armyCostUsage.ts'), generator.has('src/domain/bonusUsage.ts')]).toEqual([false, false, false]);

    const derived = (ex: Readonly<Record<string, string>>) => CIV_MECHANISM_KEYS.filter((c) => !Object.hasOwn(ex, c));
    expect([CIV_MECHANISM_KEYS.length, derived(PARITY_EXCLUDED).length, derived(BONUS_USAGE_EXCLUDED).length, BONUS_USAGE_CIVS]).toEqual([23, 13, 12, derived(BONUS_USAGE_EXCLUDED)]);
    for (const c of [...Object.keys(PARITY_EXCLUDED), ...Object.keys(BONUS_USAGE_EXCLUDED)]) expect(CIV_MECHANISM_KEYS).toContain(c);
  }, 60_000);
});

describe('281 条文明加成计算覆盖、双入口渲染与措辞规范', () => {
  beforeAll(async () => {
    await loadCore();
  });

  it('三档/104 已编码/五类仅文本子态、281 条双入口 SSR 审计与数字 .num.nw 包裹', () => {
    expect([ALL.length, ALL.filter((b) => bonusLevel(b) === 'all').length, ALL.filter((b) => bonusLevel(b) === 'part').length, ALL.filter((b) => bonusLevel(b) === 'none').length]).toEqual([
      281, 201, 41, 39,
    ]);
    const encoded = ALL.filter((b) => b.encoded);
    const uProps = encoded.filter(isUnitProp);
    const bProps = encoded.filter(isBldgProp);
    expect([encoded.length, uProps.length, bProps.length, uProps.some(isBldgProp)]).toEqual([104, 88, 16, false]);
    for (const b of bProps) expect(bonusExample(b, CORE.units, CORE.buildings, undefined, CORE.techs)?.kind, b.id).toBe('building');

    const sub = { none: 0, mention: 0, raw: 0, both: 0, usage: 0 };
    for (const b of ALL.filter((x) => bonusLevel(x) === 'none')) {
      const m = b.encoded ? 0 : linkify(b.zh, CORE.linker).filter((s) => s.href !== undefined && (s.kind === 'unit' || s.kind === 'building')).length;
      const r = b.dat.length + b.eco.length > 0;
      const u = bonusUsage(b).length > 0;
      if (u) sub.usage++; else if (m > 0 && r) sub.both++; else if (m > 0) sub.mention++; else if (r) sub.raw++; else sub.none++;
    }
    expect(sub).toEqual({ none: 4, mention: 10, raw: 4, both: 6, usage: 15 });

    expect(Object.keys(USAGE_TOOL_ZH)).toHaveLength(18);
    for (const [k, label] of Object.entries(USAGE_TOOL_ZH)) {
      expect(label, k).not.toMatch(/\d/u);
      expect((label.match(/\p{Script=Han}/gu) ?? []).length, k).toBeLessThanOrEqual(k === 'relic' ? 9 : 8);
    }
    const forbiddenCopy = ['暂无已计入的记录', '暂无结构化对象明细', '暂无逐工具明细', '暂无本条对应的原始数据记录', '仅文本，未计入数值：', '施工工具', '真实成本', '模拟器属性面板', '模拟器不计算', '经济/费用类效果', '游戏数据含经济/费用效果', '单挑面板未计入'];
    let unitRows = 0;
    let bldgRows = 0;
    let rendered = 0;
    for (const b of ALL) {
      for (const variant of ['default', 'evidence'] as const) {
        const html = renderBody(b, variant);
        rendered++;
        expect(occurrences(html, '本站计算覆盖'), `${b.id} ${variant}`).toBe(1);
        for (const bad of forbiddenCopy) expect(html, `${b.id} ${bad}`).not.toContain(bad);
        if (variant === 'evidence') expect(occurrences(html, `<span class="tag ${levelClass[bonusLevel(b)]}">${LEVEL_ZH[bonusLevel(b)]}</span>`)).toBe(1);
        if (b.encoded && isUnitProp(b)) { expect(html).toContain('data-usage="simulator" data-on="true"'); if (variant === 'default') unitRows++; }
        if (b.encoded && isBldgProp(b)) { expect(html).toContain('data-usage="building" data-on="true"'); if (variant === 'default') bldgRows++; }
        const chips = mentionHtml(html);
        if (chips) { const ids = [...chips.matchAll(/href="\/building\/(\d+)"/gu)].map((m) => m[1]); expect(new Set(ids).size).toBe(ids.length); }
        const ul = /<div class="note busage">[\s\S]*?<ul>([\s\S]*?)<\/ul>/u.exec(html);
        if (ul) {
          const stripped = ul[1]!.replace(/<span class="num nw">[^<]*<\/span>/gu, '').replace(/<[^>]+>/gu, '');
          expect(stripped, `${b.id} ${variant} bare digit`).not.toMatch(/\d/u);
          expect(stripped, `${b.id} ${variant} orphan unit`).not.toMatch(/(?:^|[\s，；、])(?:座|箭|D|HP)(?:[\s，；、]|$)/u);
          const keys = [...ul[1]!.matchAll(/data-usage="([^"]+)"/gu)].map((m) => m[1]);
          expect(new Set(keys).size, `${b.id} ${variant} dup tool`).toBe(keys.length);
          for (const hm of ul[1]!.matchAll(/href="([^"]+)"/gu)) {
            expect(hm[1], `${b.id} ${variant} href`).toMatch(/^\/[a-z0-9-]+(?:\/[a-z0-9-]+)?(?:\?[^"]*)?$/iu);
            expect(hm[1], `${b.id} ${variant} market query`).not.toMatch(/^\/market\?/u);
          }
        }
      }
      if (bonusUsage(b).some((l) => /\d/.test(l.note))) {
        const html = renderToStaticMarkup(createElement(StaticRouter, { location: `/civ/${b.civ}` }, createElement(BonusBody, { b })));
        const ul = /<div class="note busage">[\s\S]*?<ul>([\s\S]*?)<\/ul>/u.exec(html);
        expect(ul, b.id).toBeTruthy();
        expect(ul![1]!.replace(/<span class="num nw">[^<]*<\/span>/gu, '').replace(/<[^>]+>/gu, ''), b.id).not.toMatch(/\d/u);
      }
    }
    expect([rendered, unitRows, bldgRows]).toEqual([562, 88, 16]);
  }, 120_000);

  it('代表条目、措辞说明 46/4/231、来源记录与 arrangeUsageLines 排序', () => {
    expect(renderBody(byId('Wu-0'))).toContain('未收录结构化对象名单和原始效果记录。生效时代以游戏原文为准。');
    expect(renderBody(byId('Franks-0'))).toContain('data-usage="sim" data-on="true"');
    expect(renderBody(byId('Franks-0'))).toContain('data-usage="supply" data-on="true"');
    expect(renderBody(byId('Franks-3'))).toContain('游戏数据原始效果（<span class="num nw">2</span> 条）');
    expect(renderBody(byId('Chinese-1'))).toContain('<span class="num nw">-5/10/15%</span>');
    expect(renderBody(byId('Romans-0'))).toContain('村民采集与建造加成已计入；修理未模拟');
    expect(renderBody(byId('Britons-team'))).toContain('href="/construction"');
    expect(renderBody(byId('Spanish-0')).indexOf('data-usage="building" data-on="true"')).toBeLessThan(renderBody(byId('Spanish-0')).indexOf('data-usage="construction" data-on="true"'));
    expect(renderBody(byId('Armenians-3'), 'default', true)).toContain('游戏数据含原始记录（未计入计算）');
    expect(renderBody(byId('Gurjaras-2'), 'default', true)).toContain('游戏说明文字与游戏数据数值不一致（以游戏数据为准）');
    expect(renderBody(byId('Wei-1'), 'evidence')).toContain('保留两边的原记录；本工具沿用现有回退规则，不以本弹层重新裁定游戏数值。');

    const wCounts = { rate: 0, tech: 0, none: 0 };
    const techIds: string[] = [];
    for (const b of ALL) { const k = bonusWordingKind(b.zh); if (k === 'tech') techIds.push(b.id); wCounts[k ?? 'none']++; }
    expect([wCounts, techIds.sort()]).toEqual([{ rate: 46, tech: 4, none: 231 }, ['Armenians-1', 'Khitans-1', 'Romans-1', 'Varangians-1']]);
    expect(renderBody(byId('Franks-0'))).toContain('措辞说明 · 速率与耗时');
    expect(renderBody(byId('Khitans-1'))).toContain('措辞说明 · 科技效果更强');

    const rows: UsageDisplayLine[] = [
      { tool: 'false-first', name: '未计入', on: false, note: '否' },
      { tool: 'true-first', name: '已计入1', on: true, note: '是' },
      { tool: 'unknown', name: '未核实', on: null, note: '待核对' },
      { tool: 'true-second', name: '已计入2', on: true, note: '是' },
    ];
    expect(arrangeUsageLines(rows).map((r) => r.tool)).toEqual(['true-first', 'true-second', 'false-first', 'unknown']);
  });

  it('已上线机制提示真值、旧卡片名/旧译名清零与野战军说明文案', () => {
    const geo = bonusUsage(byId('Georgians-team')).find((l) => l.tool === 'repair')!;
    expect(geo).toMatchObject({
      on: true,
      partial: true,
      href: '/building/109?civ=Georgians#repair-cost',
      note: '已计入：建筑修复费用说明已核实并展示本方 -25% 折扣（基础修复比例与工期暂未计算）',
    });
    const sax = bonusUsage(byId('Saxons-team')).find((l) => l.tool === 'repair')!;
    expect(sax).toMatchObject({
      on: false,
      note: '未计入计算：建筑修复费用说明已附注修理工速率 +25%（含建筑、船只与攻城器），修理工期与基础修复比例暂未计算',
    });
    expect(sax.href).toBeUndefined();
    const rom = bonusUsage(byId('Romans-0')).find((l) => l.tool === 'repair')!;
    expect(rom).toMatchObject({
      on: false,
      note: '未计入计算：建筑修复费用说明仅收录格鲁吉亚折扣与撒克逊脚注，村民修理速率与工期暂未计算',
    });
    for (const row of [geo, sax, rom]) {
      expect(row.note).not.toContain('没有工具计算修理');
      expect(row.note).not.toContain('修理费已核算');
    }
    const arm4 = bonusUsage(byId('Armenians-4')).find((l) => l.tool === 'duel2d')!;
    expect(arm4).toMatchObject({
      on: true,
      partial: true,
      note: '箭船系额外副炮弹在静态对照、快速解析与二维推演均已计入；德罗蒙战舰未建模',
    });
    expect(arm4.note).not.toContain('静态对照未建模');
    expect(UNHANDLED_RES[254]).toBe('瞿折罗家畜机制未建模');
    expect(Object.values(UNHANDLED_RES).join('')).not.toContain('古尔贾拉');

    const chargeHtml = renderToStaticMarkup(createElement(StaticRouter, { location: '/tech/884?civ=Romans' }, createElement(ChargeAttack710)));
    const firstP = /<p>([\s\S]*?)<\/p>/u.exec(chargeHtml)?.[1] ?? '';
    expect(firstP.replace(/<[^>]+>/gu, '')).toBe(
      '以下是固定 DE 数据中，单次应用野战军效果的静态字段（涵盖民兵系、骑士系与百夫长，另含训练速度 +50%）；容量不等于免甲固定伤害。单位 PK 的二维逐单位仿真已按开局满充、近战满充附 +5 攻击（经护甲结算）及 0.25/秒（20 秒满充）恢复计入；静态对照与快速解析回落态不计入，部分蓄力释放等未核实运行时细节亦未模拟。',
    );
    expect(chargeHtml).toContain('<span class="num nw">+50%</span>');
    expect(chargeHtml).toContain('<span class="num nw">+5</span>');
    expect(chargeHtml).toContain('<span class="num nw">0.25/秒</span>');
    expect(chargeHtml).toContain('<span class="num nw">20 秒</span>');
    expect(chargeHtml).not.toContain('均待确认，不计入PK');

    const ledgerRef = '蓄力、护盾、光环、命中效果等特色机制及本局实际贡献，见战果区『机制核算与边界』。';
    for (const mode of ['1', 'n'] as const) {
      const noteHtml = renderToStaticMarkup(createElement(DuelModelNote, { formulaTitle: 'f', damageFormula: 'a-b', kiteOpt: undefined, mode, resultKind: 'sim2d' }));
      expect(noteHtml).not.toContain('本场已计入特色机制');
      expect(occurrences(noteHtml, ledgerRef)).toBe(1);
    }
    const mixedHtml = renderToStaticMarkup(createElement(MixedRules, { hasBuildings: true, hasKite: true }));
    expect(mixedHtml).not.toContain('本场已计入特色机制');
    expect(occurrences(mixedHtml, ledgerRef)).toBe(1);
  });
});
