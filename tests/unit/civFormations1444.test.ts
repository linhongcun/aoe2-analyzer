import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import formationContract from '../../data/reference/civ-formations-contract.json';
import { formationProblems } from '../../scripts/check-civ-formations.mjs';
import { isPublicSourceUrl } from '../../src/content/schema/policy.mjs';
import { civs, loadCore, loadTrees } from '../../src/data';
import { civFormationContent } from '../../src/data/civFormations';
import { DATA_PATCH } from '../../src/data/sources';
import { projectFormation, publishedFormations, type FormationView } from '../../src/domain/civFormations';
import { dedupeFormationClauses } from '../../src/domain/formationDedup';
import { FormationText } from '../../src/features/civs/components/CivFormations';

const DOC_SHA_1444 = 'c1cdfba0ccb981e74c1dc2947309c416bc9f0e05';
const TARGET_CIVS = ['Italians', 'Portuguese', 'Vikings', 'Danes', 'Varangians'] as const;
const EXPECTED_SOURCE_LINES: Record<string, readonly number[]> = {
  'italians-genoese-hussar-bbc': [2570, 2572, 2578, 2579, 2581, 2583, 2591, 2592, 2594, 2600, 2604, 2606, 2608],
  'italians-pirotechnia-hc-hussar-bbc': [2570, 2572, 2580, 2581, 2583, 2592, 2593, 2601, 2604, 2606, 2608],
  'portuguese-arbalest-halberdier-bbc': [2610, 2612, 2618, 2619, 2621, 2623, 2631, 2633, 2634, 2641, 2644, 2646, 2648],
  'portuguese-cavalier-gunpowder-bbc': [2610, 2612, 2620, 2621, 2623, 2632, 2634, 2641, 2644, 2646, 2648],
  'vikings-berserk-skirmisher-siege': [2650, 2652, 2658, 2659, 2660, 2663, 2671, 2674, 2680, 2684, 2686, 2688],
  'vikings-bogsveigar-arbalest-pikeman': [2650, 2652, 2661, 2663, 2672, 2673, 2681, 2684, 2686, 2688],
  'danes-jomsviking-so-skirmisher': [2690, 2692, 2698, 2699, 2701, 2703, 2711, 2713, 2714, 2721, 2724, 2726, 2728],
  'danes-hmc-jomsviking-ram': [2690, 2692, 2700, 2701, 2703, 2712, 2713, 2722, 2724, 2726, 2728],
  'varangians-jarl-hussar-siege': [2730, 2732, 2738, 2739, 2741, 2743, 2751, 2754, 2760, 2764, 2766, 2768],
  'varangians-gothikon-vg-skirmisher': [2730, 2732, 2740, 2741, 2743, 2752, 2753, 2761, 2764, 2766, 2768],
};

const byCiv = (civ: string) => civFormationContent.find((entry) => entry.civ === civ)!;
const route = (civ: string, id: string) => byCiv(civ).routes.find((entry) => entry.id === id)!;
const renderFormationText = (text: string) => renderToStaticMarkup(createElement(FormationText, { text }));

const BOUNDARY_SPLIT_RE =
  /<span class="num nw">[^<]*\d+\s*(?:个|名|只|座|条|辆)<\/span>\s*(?:[\u4e00-\u9fff]{1,10}?(?:兵|弩|炮|车|塔|民|船|象|士|手|侣|机|城|堡|从|厩|场|营|厂))|<span class="num nw">\d+\s*座[\u4e00-\u9fff]*(?:骑兵|火枪手|劲弩手|弩手|长戟兵|诸葛弩|飞刀女兵|冠军剑士|双手剑士|象兵|手推炮|骑射手)<\/span>|<span class="num nw">[+\-−]?\d+(?:\.\d+)?<\/span>\s*(?:远甲|移速|增箭|项|农|厩|厂|营|场)|<span class="num nw">[^<]*\d+\s*人<\/span>\s*口/g;
const UNWRAPPED_RELIC_OR_JIAN = /<span class="num nw">[^<]*\d[^<]*<\/span>\s*(?:圣物|件)/g;
const UNWRAPPED_ZHI = /<span class="num nw">[^<]*\d[^<]*<\/span>\s*只/g;
const BARE_NUM_DUI = /<span class="num nw">[+\-−]?\d+(?:\.\d+)?(?:\s*(?:\/|:|–|—|-|至|\u2192)\s*[+\-−]?\d+(?:\.\d+)?)*<\/span>\s*对/g;

function findFormationViolations(html: string): string[] {
  const hits: string[] = [];
  for (const m of html.matchAll(BOUNDARY_SPLIT_RE)) hits.push(m[0]);
  for (const m of html.matchAll(UNWRAPPED_RELIC_OR_JIAN)) hits.push(m[0]);
  for (const m of html.matchAll(UNWRAPPED_ZHI)) {
    const idx = m.index ?? 0;
    const before = html.slice(0, idx);
    const after = html.slice(idx + m[0].length);
    if (!(/预算\s*$/.test(before) && /^够/.test(after))) hits.push(m[0]);
  }
  for (const m of html.matchAll(BARE_NUM_DUI)) {
    const idx = m.index ?? 0;
    const before = html.slice(0, idx);
    const after = html.slice(idx + m[0].length);
    const allowed = /预算\s*$/.test(before) && /^\s*<span class="num nw">/.test(after);
    if (!allowed) hits.push(m[0]);
  }
  return hits;
}

const TARGET_ROUTE_1680: Record<string, string> = {
  'portuguese-arbalest-halberdier-bbc': 'L2610-L2648',
  'danes-jomsviking-so-skirmisher': 'L2690-L2728',
};
const DOC_SHA_1680 = 'fb7a2803d8dff14d5454b14af709d150fb0854fa';

describe('Issue 1444 地中海火药与北欧五国推荐阵容 56 国全覆盖契约、投影降级、去重与文案守卫', () => {
  it('全站 56/56 文明全覆盖 114 路契约通过，仅五国钉 DOC_SHA_1444，前 51 国零引用且去重不变量守恒', async () => {
    expect(formationProblems(civFormationContent, formationContract)).toEqual([]);
    expect(formationContract.fixedSourceCommit).toBe('8d1adeacc7c97374ee6d95d9cabfceb793d080d3');
    expect(civFormationContent).toHaveLength(56);
    expect(civFormationContent.flatMap(({ routes }) => routes)).toHaveLength(114);

    // 56/56 全站完整集合校验：零缺漏、零重叠
    const allCivNames = civs.map(({ en }) => en).sort();
    const archivedCivNames = civFormationContent.map(({ civ }) => civ).sort();
    expect(allCivNames).toHaveLength(56);
    expect(archivedCivNames).toEqual(allCivNames);

    const EXPECTED_RANGES: Record<(typeof TARGET_CIVS)[number], readonly [number, number]> = {
      Italians: [2570, 2608],
      Portuguese: [2610, 2648],
      Vikings: [2650, 2688],
      Danes: [2690, 2728],
      Varangians: [2730, 2768],
    };

    const targetSet = new Set<string>(TARGET_CIVS);
    let targetRouteCount = 0;
    let totalTargetLinks = 0;
    for (const civ of civFormationContent) {
      if (targetSet.has(civ.civ)) {
        const [startLine, endLine] = EXPECTED_RANGES[civ.civ as (typeof TARGET_CIVS)[number]];
        const civDocSha = civ.civ === 'Varangians' ? DOC_SHA_1680 : DOC_SHA_1444;
        const expectedUrl = `https://github.com/linhongcun/aoe2-analyzer/blob/${civDocSha}/role/game-strategy.md#L${startLine}-L${endLine}`;
        expect(civ.source.content, civ.civ).toBe(expectedUrl);
        expect(civ.source.discussion, civ.civ).toBe('https://github.com/linhongcun/aoe2-analyzer/issues/1444');
        expect(civ.routes, civ.civ).toHaveLength(2);
        const contractCiv = formationContract.civs.find((entry) => entry.civ === civ.civ)!;
        for (const r of civ.routes) {
          targetRouteCount += 1;
          if (TARGET_ROUTE_1680[r.id]) {
            expect(r.source?.content, `${civ.civ}/${r.id} route source #1680`).toBe(`https://github.com/linhongcun/aoe2-analyzer/blob/${DOC_SHA_1680}/role/game-strategy.md#${TARGET_ROUTE_1680[r.id]}`);
          } else {
            expect(r.source, `${civ.civ}/${r.id} inherits civ.source`).toBeUndefined();
          }
          expect([r.status, r.playtest, r.age], `${civ.civ}/${r.id}`).toEqual(['approved', 'pending', 4]);
          if (['portuguese-arbalest-halberdier-bbc', 'danes-jomsviking-so-skirmisher', 'varangians-jarl-hussar-siege', 'varangians-gothikon-vg-skirmisher'].includes(r.id)) {
            expect(r.evidence.recordedVersion, `${civ.civ}/${r.id} recordedVersion`).toBe('v0.100.5 · DE 188329 · 9b61abf4；v0.116.0 引擎同源复核：DE 188329');
          } else {
            expect(r.evidence.recordedVersion, `${civ.civ}/${r.id} recordedVersion`).toBe('v0.100.5 · DE 188329 · 9b61abf4');
          }
          expect(r.tabHint, `${civ.civ}/${r.id} tabHint`).toBeTruthy();
          expect(r.tabHint!.length, `${civ.civ}/${r.id} tabHint <= 48`).toBeLessThanOrEqual(48);
          expect(r.tabHint, `${civ.civ}/${r.id} tabHint no raw digits`).not.toMatch(/\d/);
          expect(r.scenarios?.length ?? 0, `${civ.civ}/${r.id} scenarios`).toBeGreaterThanOrEqual(3);
          for (const sc of r.scenarios ?? []) {
            expect(sc.chipLabel.length, `${civ.civ}/${r.id}/${sc.id} chipLabel <= 32`).toBeLessThanOrEqual(32);
            expect(sc.chipLabel, `${civ.civ}/${r.id}/${sc.id} chipLabel no raw digits`).not.toMatch(/\d/);
            if (sc.actionHint) {
              expect(sc.actionHint.length, `${civ.civ}/${r.id}/${sc.id} actionHint <= 12`).toBeLessThanOrEqual(12);
              expect(sc.actionHint, `${civ.civ}/${r.id}/${sc.id} actionHint no raw digits`).not.toMatch(/\d/);
            }
          }
          const lines = r.evidence.sourceLines ?? [];
          const expectedLines = EXPECTED_SOURCE_LINES[r.id];
          expect(lines, `${civ.civ}/${r.id} pinned non-blank sourceLines`).toEqual(expectedLines);
          expect(contractCiv.routes.find((entry) => entry.id === r.id)?.sourceLines, `${civ.civ}/${r.id} contract sourceLines`).toEqual(expectedLines);
          if (civ.civ === 'Vikings') expect(lines, `${civ.civ}/${r.id} no blank L2662`).not.toContain(2662);
          const effectiveUrl = (r.source ?? civ.source).content;
          const anchorMatch = /#L(\d+)(?:-L(\d+))?$/.exec(effectiveUrl);
          const effectiveStart = Number(anchorMatch?.[1]);
          const effectiveEnd = Number(anchorMatch?.[2] ?? anchorMatch?.[1]);
          for (let i = 0; i < lines.length; i += 1) {
            expect(lines[i], `${civ.civ}/${r.id} line ${lines[i]}`).toBeGreaterThanOrEqual(effectiveStart);
            expect(lines[i], `${civ.civ}/${r.id} line ${lines[i]}`).toBeLessThanOrEqual(effectiveEnd);
            if (i > 0) expect(lines[i], `${civ.civ}/${r.id} ascending`).toBeGreaterThan(lines[i - 1]!);
          }
          const hrefs = (r.evidence.links ?? []).map(({ href }) => href);
          totalTargetLinks += hrefs.length;
          expect(new Set(hrefs).size, `${civ.civ}/${r.id} unique href`).toBe(hrefs.length);
          for (const href of hrefs) {
            expect(isPublicSourceUrl(href), `${civ.civ}/${r.id} ${href}`).toBe(true);
            expect(new URL(href).hash, `${civ.civ}/${r.id} query separator ${href}`).toMatch(/^#\/(?:duel|production|siege)\?/);
          }
        }
      } else {
        expect(civ.source.content, civ.civ).not.toContain(DOC_SHA_1444);
        for (const r of civ.routes) expect(r.source?.content ?? '', `${civ.civ}/${r.id}`).not.toContain(DOC_SHA_1444);
      }
    }
    expect(targetRouteCount).toBe(10);
    expect(totalTargetLinks).toBe(261);

    const [core, trees] = await Promise.all([loadCore(), loadTrees()]);
    const sharedCounts: Record<string, number> = {};
    for (const civ of civFormationContent) {
      const views: FormationView[] = publishedFormations(civ).map((r) => projectFormation(r, civ.civ, DATA_PATCH, { core, trees }, civ.routes, civ.source));
      expect(
        views.every((v) => v.status === 'current'),
        civ.civ,
      ).toBe(true);
      const deduped = dedupeFormationClauses(views);
      if (deduped.shared.length > 0) sharedCounts[civ.civ] = deduped.shared.length;
    }
    expect(sharedCounts).toEqual({ Teutons: 1, Franks: 2, Poles: 2, Mapuche: 5 });
  });

  it('五国关键单位、建筑与独科缺失时局部降级投影与门控链接裁剪符合预期', async () => {
    const [core, trees] = await Promise.all([loadCore(), loadTrees()]);
    const dropUnit = (uid: number) => ({
      core: { ...core, unitById: Object.fromEntries(Object.entries(core.unitById).filter(([k]) => Number(k) !== uid)) },
      trees,
    });
    const dropTech = (tid: number) => ({
      core: { ...core, techById: Object.fromEntries(Object.entries(core.techById).filter(([k]) => Number(k) !== tid)) },
      trees,
    });
    const dropBldg = (bid: number) => ({
      core: { ...core, buildingById: Object.fromEntries(Object.entries(core.buildingById).filter(([k]) => Number(k) !== bid)) },
      trees,
    });
    const proj = (civ: string, rid: string, env: { core: typeof core; trees: typeof trees }) => {
      const c = byCiv(civ);
      return projectFormation(route(civ, rid), civ, DATA_PATCH, env, c.routes, c.source);
    };
    const checkLabels = (v: FormationView, absent: string[], present: string[] = []) => {
      expect(v.status).toBe('current');
      if (v.status !== 'current') return;
      for (const s of absent)
        expect(
          v.evidenceLinks.some((l) => l.label.includes(s)),
          `hide ${s}`,
        ).toBe(false);
      for (const s of present)
        expect(
          v.evidenceLinks.some((l) => l.label.includes(s)),
          `keep ${s}`,
        ).toBe(true);
    };

    // 意大利：主路缺 882 令佣兵场景不可用；平行路缺 902 隐藏 6215 并保留纯无城 5065，缺 492 隐藏 7996.25 与 48 名村民
    const itaR1No882 = proj('Italians', 'italians-genoese-hussar-bbc', dropUnit(882));
    expect(itaR1No882.status === 'current' && itaR1No882.scenarios.find((s) => s.id === 'vs-gunpowder-condottiero')?.state).toBe('unavailable');
    checkLabels(proj('Italians', 'italians-pirotechnia-hc-hussar-bbc', dropTech(902)), ['6215', '含 902'], ['5065']);
    checkLabels(proj('Italians', 'italians-pirotechnia-hc-hussar-bbc', dropUnit(492)), ['7996.25', '48 名村民']);

    // 葡萄牙：主路缺 573 隐藏 9740 保留 8640、缺大商站 1021 令残局场景不可用；平行路缺 573 隐藏 6690 保留 5590、缺 1003 隐藏 7490 与 92 名村民
    checkLabels(proj('Portuguese', 'portuguese-arbalest-halberdier-bbc', dropTech(573)), ['9740'], ['8640']);
    const porR1No1021 = proj('Portuguese', 'portuguese-arbalest-halberdier-bbc', dropBldg(1021));
    expect(porR1No1021.status === 'current' && porR1No1021.scenarios.find((s) => s.id === 'late-feitoria-sustain')?.state).toBe('unavailable');
    checkLabels(proj('Portuguese', 'portuguese-cavalier-gunpowder-bbc', dropTech(573)), ['6690'], ['5590']);
    checkLabels(proj('Portuguese', 'portuguese-cavalier-gunpowder-bbc', dropUnit(1003)), ['7490', '92 名村民']);

    // 维京：主路缺 2704 令兵营场景降级 partial 并隐藏瓦兰吉链接；平行路缺 49 隐藏 8390 保留 6190，缺 567 隐藏 9795 与 69 名村民
    const vikR1No2704 = proj('Vikings', 'vikings-berserk-skirmisher-siege', dropUnit(2704));
    expect(vikR1No2704.status === 'current' && vikR1No2704.scenarios.find((s) => s.id === 'zero-castle-barracks-alt')?.state).toBe('partial');
    checkLabels(vikR1No2704, ['瓦兰吉']);
    checkLabels(proj('Vikings', 'vikings-bogsveigar-arbalest-pikeman', dropTech(49)), ['8390'], ['6190']);
    checkLabels(proj('Vikings', 'vikings-bogsveigar-arbalest-pikeman', dropUnit(567)), ['9795', '69 名村民']);

    // 丹麦人：主路缺 1483 隐藏 13118.5 与 15.0 秒重冲并保留 10313.1 与 25.0 秒；平行路缺 1483 隐藏 15.0 秒重冲并保留 25.0 秒，缺 2704 隐藏 8944 与 48 名村民
    checkLabels(proj('Danes', 'danes-jomsviking-so-skirmisher', dropTech(1483)), ['13118.5', '15.0 秒'], ['10313.1', '25.0 秒']);
    checkLabels(proj('Danes', 'danes-hmc-jomsviking-ram', dropTech(1483)), ['15.0 秒'], ['25.0 秒']);
    checkLabels(proj('Danes', 'danes-hmc-jomsviking-ram', dropUnit(2704)), ['8944', '48 名村民']);

    // 瓦兰吉人：平行路缺 1474 隐藏 7475 与含 1474 链接并保留纯无城 6600；缺 2701 隐藏 9665/8790；缺 1473 令文德尔场景降级并隐藏 7075
    checkLabels(proj('Varangians', 'varangians-gothikon-vg-skirmisher', dropTech(1474)), ['7475', '含 1474'], ['6600']);
    checkLabels(proj('Varangians', 'varangians-gothikon-vg-skirmisher', dropUnit(2701)), ['9665', '8790']);
    const varR2No1473 = proj('Varangians', 'varangians-gothikon-vg-skirmisher', dropTech(1473));
    expect(varR2No1473.status === 'current' && varR2No1473.scenarios.find((s) => s.id === 'vendel-cavalier-mix')?.state).toBe('partial');
    checkLabels(varR2No1473, ['7075']);
  });

  it('双边 FormationText 零拆词守卫与口径红线（禁 3 组拉扯伪影、禁僧侣海、禁零城堡混写、规范译名与风琴炮边界）全通过', () => {
    const mustReject = ['4 座兵营', '4 座靶场', '（81 名村民）', '1.27 移速', '7 远甲', '25 对 23', '200 人口'];
    for (const bad of mustReject) {
      expect(findFormationViolations(renderFormationText(bad)).length, `mustReject: ${bad}`).toBeGreaterThan(0);
    }
    const mustAllow = [
      '持续生产 · 精锐热那亚弩手（城堡 2 座）＋翼骑兵（马厩 4 座）＋手推炮（攻城武器厂 1 座）· 81 名村民（含征招）',
      '混编 · 25 名翼骑兵 与 23 名精锐热那亚弩手 对马扎尔 15 名游侠 与 28 名劲弩手（三基准全胜，剩翼骑 3、热那亚 23）',
      '移速 1.27',
    ];
    for (const ok of mustAllow) {
      expect(findFormationViolations(renderFormationText(ok)), `mustAllow: ${ok}`).toEqual([]);
    }

    let checkedRoutes = 0;
    for (const civName of TARGET_CIVS) {
      const civ = byCiv(civName);
      for (const text of [civ.lead, civ.source.boundary]) {
        expect(findFormationViolations(renderFormationText(text)), `${civName} civ text: ${text}`).toEqual([]);
      }
      for (const r of civ.routes) {
        checkedRoutes += 1;
        const texts = [
          r.title,
          r.tabHint,
          r.condition,
          r.reason,
          r.limitation,
          r.attack,
          r.defense,
          r.alternatives,
          r.evidence.scope,
          r.evidence.recognition,
          r.evidence.playtest,
          r.evidence.recordedVersion,
          ...r.required.flatMap(({ role, research }) => [role, research?.effect, research?.caveat]),
          ...(r.supplements ?? []).flatMap(({ condition, label, entities }) => [condition, label, ...entities.map(({ role }) => role)]),
          ...(r.adjustments ?? []).flatMap(({ when, text, fallback }) => [when, text, fallback]),
          ...(r.scenarios ?? []).flatMap(({ chipLabel, actionHint, title, when, summary }) => [chipLabel, actionHint, title, when, summary]),
          ...(r.evidence.links ?? []).map(({ label }) => label),
        ].filter((v): v is string => Boolean(v));
        for (const text of texts) {
          expect(findFormationViolations(renderFormationText(text)), `${civName}/${r.id} violation in: ${text}`).toEqual([]);
        }
      }
    }
    expect(checkedRoutes).toBe(10);

    const fiveCivSerialized = JSON.stringify(TARGET_CIVS.map((name) => byCiv(name)));
    // 1. 禁大后期僧侣海表述与零城堡混写独科
    expect(fiveCivSerialized).not.toMatch(/大后期怕僧侣海|怕僧侣海招降/);
    const badZeroCastleRe = /(?:无城堡|零城堡)[^"，。；]*(?:烟火之术|火绳枪|哥瑟砍|文德尔传承|北方人之怒)/;
    expect(fiveCivSerialized).not.toMatch(badZeroCastleRe);
    for (const sample of ['零城堡烟火之术火枪', '无城堡点火绳枪', '零城堡哥瑟砍']) expect(sample).toMatch(badZeroCastleRe);

    // 2. 强拦截 3 组 1D kiteA 劲弩拉扯西掷矛伪影链接与误读文案
    const kiteArtifactUrlRe = /a=492\.(?:Italians|Portuguese|Vikings)\.4\.[^"&]*&b=6\.Spanish\.4\.[^"&]*&m=r&bud=3000&ka=1/;
    expect(fiveCivSerialized).not.toMatch(kiteArtifactUrlRe);
    expect(fiveCivSerialized).not.toMatch(/劲弩(?:手)?(?:正面)?克制?(?:精锐)?掷矛/);
    for (const civ of ['Italians', 'Portuguese', 'Vikings']) {
      expect(`a=492.${civ}.4.f.&b=6.Spanish.4.f.&m=r&bud=3000&ka=1`).toMatch(kiteArtifactUrlRe);
    }

    // 3. techs.json 规范译名与关键口径检查
    expect(fiveCivSerialized).not.toMatch(/文德尔之遗|环球探险/);
    const porText = JSON.stringify(byCiv('Portuguese'));
    expect(porText).toContain('1/6');
    expect(porText).toContain('13 射程与对建筑 +20% 伤');
    expect(porText).toContain('环游世界');
    const varText = JSON.stringify(byCiv('Varangians'));
    expect(varText).toContain('文德尔传承');
    expect(varText).not.toMatch(/team%22%3A%5B%2221%22%5D|\.21&/);
    const varTargetText = JSON.stringify(route('Varangians', 'varangians-gothikon-vg-skirmisher'));
    expect(varTargetText).toContain('满科技 .f. 自动纳入 1474');
    expect(varTargetText).not.toContain('显式携带 1474');
    expect(varTargetText).not.toContain('显式携带触发');
    expect(varTargetText).not.toContain('显式带 1473');
    const danText = JSON.stringify(byCiv('Danes'));
    expect(danText).toContain('全游仅 2');
    expect(danText).not.toMatch(/team%22%3A%5B%221%22%5D|\.1&/);
  });

  it('五国科技树缺口文案与 trees.json 实时事实严格双边一致，防已有单位或科技误标缺失', async () => {
    const [core, trees] = await Promise.all([loadCore(), loadTrees()]);
    const treeStatus = (civ: string, kind: 'u' | 't', id: number): number | undefined => {
      for (const [, , , cells] of trees.t[civ] ?? []) {
        for (const [, , cellKind, cellId, status] of cells) {
          if (cellKind === kind && cellId === id) return status;
        }
      }
      return undefined;
    };

    // 全游仅 Danes 与 Saxons 同时具备 2701 + 437 + 1452
    const fullHmcCivs = civs
      .map(({ en }) => en)
      .filter((c) => treeStatus(c, 'u', 2701) === 1 && treeStatus(c, 't', 437) === 1 && treeStatus(c, 't', 1452) === 1)
      .sort();
    expect(fullHmcCivs).toEqual(['Danes', 'Saxons']);

    // 五国关键实有与实缺核实（u/t 核对 trees.t，建筑核对 core.buildingById.civs）
    const expectedOwned: Record<(typeof TARGET_CIVS)[number], string> = {
      Italians: 'u:441,u:868,u:882,t:435,t:437,t:45,b:235,b:236',
      Portuguese: 'u:359,u:283,u:1003,t:377,t:875,t:439,t:45,b:1021',
      Vikings: 'u:567,u:694,u:2704,t:215,t:377,t:182,t:439,t:45',
      Danes: 'u:359,u:2701,u:2704,u:2712,u:588,t:437,t:1452,t:377,t:182',
      Varangians: 'u:441,u:283,u:2701,u:2704,u:2709,t:435,t:1452,t:377,t:221,t:12',
    };
    const expectedMissing: Record<(typeof TARGET_CIVS)[number], string> = {
      Italians: 'u:359,u:569,u:548,u:588,t:875,t:377,t:182,t:439',
      Portuguese: 'u:441,u:569,u:548,u:588,t:215,t:182,t:608,t:379',
      Vikings: 'u:359,u:5,u:36,u:588,u:441,t:80,t:435,t:39,t:437,t:875',
      Danes: 'u:492,u:5,u:36,u:283,u:569,u:441,t:221,t:12,t:439,t:45',
      Varangians: 'u:567,u:492,u:5,u:36,u:588,u:569,t:437,t:182,t:439',
    };

    for (const civName of TARGET_CIVS) {
      for (const spec of expectedOwned[civName].split(',')) {
        const [k, rawId] = spec.split(':') as ['u' | 't' | 'b', string];
        const id = Number(rawId);
        if (k === 'b') expect(core.buildingById[id]?.civs.includes(civName), `${civName} owns b:${id}`).toBe(true);
        else expect(treeStatus(civName, k, id), `${civName} owns ${spec}`).toBe(1);
      }
      for (const spec of expectedMissing[civName].split(',')) {
        const [k, rawId] = spec.split(':') as ['u' | 't', string];
        expect(treeStatus(civName, k, Number(rawId)), `${civName} lacks ${spec}`).toBe(0);
      }
    }

    const trackedGaps: readonly (readonly ['u' | 't', number, string])[] = [
      ['u', 359, '长戟兵?'],
      ['u', 441, '翼骑兵?'],
      ['u', 283, '重装骑士'],
      ['u', 567, '冠军剑士?'],
      ['u', 492, '劲弩手?'],
      ['u', 5, '火枪手?'],
      ['u', 36, '手推炮'],
      ['u', 548, '重型冲车'],
      ['u', 588, '重型投石车'],
      ['u', 2704, '瓦兰吉卫队'],
      ['t', 215, '护卫'],
      ['t', 875, '软甲'],
      ['t', 435, '血统'],
      ['t', 437, '扳指'],
      ['t', 377, '攻城技师'],
      ['t', 182, '钻井采金法?'],
      ['t', 221, '双人锯'],
      ['t', 12, '轮作'],
      ['t', 439, '异教'],
      ['t', 45, '信念'],
    ];
    const falseMissingPattern = (labelRe: string) =>
      new RegExp(`(?<!纯)(?:无(?!视|城|堡|征招|法|需|论|可)|缺(?!金|乏))(?:[\\u4e00-\\u9fff0-9（）/、与和及或]{0,20}(?:、|/|与|和|及|或))?(?:${labelRe})`);

    for (const badClaim of ['无长戟兵与翼骑兵', '缺攻城技师与双人锯', '缺异教与信念']) {
      expect(
        trackedGaps.some(([, , labelRe]) => falseMissingPattern(labelRe).test(badClaim)),
        `bilateral guard must catch: ${badClaim}`,
      ).toBe(true);
    }

    for (const civName of TARGET_CIVS) {
      const serialized = JSON.stringify(byCiv(civName));
      for (const [kind, id, labelRe] of trackedGaps) {
        if (treeStatus(civName, kind, id) === 1) {
          expect(serialized, `${civName} actually has ${kind}:${id} (${labelRe})`).not.toMatch(falseMissingPattern(labelRe));
        }
      }
    }
  });
});
