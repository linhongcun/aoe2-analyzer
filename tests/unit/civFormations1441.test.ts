import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import formationContract from '../../data/reference/civ-formations-contract.json';
import { formationProblems } from '../../scripts/check-civ-formations.mjs';
import { isPublicSourceUrl } from '../../src/content/schema/policy.mjs';
import { loadCore, loadTrees } from '../../src/data';
import { civFormationContent } from '../../src/data/civFormations';
import { DATA_PATCH } from '../../src/data/sources';
import { projectFormation, publishedFormations, type FormationView } from '../../src/domain/civFormations';
import { dedupeFormationClauses } from '../../src/domain/formationDedup';
import { FormationText } from '../../src/features/civs/components/CivFormations';

const DOC_SHA_1441 = 'b04f31855f0452a40a2e9c2df4f974f94e4f0ecd';
const TARGET_CIVS = ['Berbers', 'Burgundians', 'Cumans', 'Khmer', 'Saracens'] as const;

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
  'berbers-hussar-camel-archer': 'L2010-L2048',
  'burgundians-paladin-handcannon-bbc': 'L2050-L2088',
  'cumans-paladin-skirmisher': 'L2090-L2128',
};
const DOC_SHA_1680 = 'fb7a2803d8dff14d5454b14af709d150fb0854fa';

describe('Issue 1441 骑兵与机动五国推荐阵容契约、结构投影、去重与文案守卫', () => {
  it('全站 56 国 115 路契约通过，仅五国钉 DOC_SHA_1441，原有 37 国零引用且去重计数不变量守恒', async () => {
    expect(formationProblems(civFormationContent, formationContract)).toEqual([]);
    expect(formationContract.fixedSourceCommit).toBe('8d1adeacc7c97374ee6d95d9cabfceb793d080d3');
    expect(civFormationContent).toHaveLength(56);
    expect(civFormationContent.flatMap(({ routes }) => routes)).toHaveLength(115);

    const EXPECTED_RANGES: Record<(typeof TARGET_CIVS)[number], readonly [number, number]> = {
      Berbers: [1996, 2034],
      Burgundians: [2036, 2074],
      Cumans: [2076, 2114],
      Khmer: [2116, 2154],
      Saracens: [2156, 2194],
    };

    const targetSet = new Set<string>(TARGET_CIVS);
    let targetRouteCount = 0;
    for (const civ of civFormationContent) {
      if (targetSet.has(civ.civ)) {
        const [startLine, endLine] = EXPECTED_RANGES[civ.civ as (typeof TARGET_CIVS)[number]];
        const expectedUrl = `https://github.com/linhongcun/aoe2-analyzer/blob/${DOC_SHA_1441}/role/game-strategy.md#L${startLine}-L${endLine}`;
        expect(civ.source.content, civ.civ).toBe(expectedUrl);
        expect(civ.source.discussion, civ.civ).toBe('https://github.com/linhongcun/aoe2-analyzer/issues/1441');
        expect(civ.routes, civ.civ).toHaveLength(2);
        for (const r of civ.routes) {
          targetRouteCount += 1;
          if (TARGET_ROUTE_1680[r.id]) {
            expect(r.source?.content, `${civ.civ}/${r.id} route source #1680`).toBe(`https://github.com/linhongcun/aoe2-analyzer/blob/${DOC_SHA_1680}/role/game-strategy.md#${TARGET_ROUTE_1680[r.id]}`);
          } else {
            expect(r.source, `${civ.civ}/${r.id} inherits civ.source`).toBeUndefined();
          }
          expect([r.status, r.playtest, r.age], `${civ.civ}/${r.id}`).toEqual(['approved', 'pending', 4]);
          expect(r.tabHint, `${civ.civ}/${r.id} tabHint`).toBeTruthy();
          expect(r.tabHint!.length, `${civ.civ}/${r.id} tabHint <= 48`).toBeLessThanOrEqual(48);
          expect(r.tabHint, `${civ.civ}/${r.id} tabHint no raw digits for active-tab contrast`).not.toMatch(/\d/);
          expect(r.scenarios?.length ?? 0, `${civ.civ}/${r.id} scenarios`).toBeGreaterThanOrEqual(3);
          for (const sc of r.scenarios ?? []) {
            expect(sc.chipLabel, `${civ.civ}/${r.id}/${sc.id} chipLabel no raw digits`).not.toMatch(/\d/);
            if (sc.actionHint) expect(sc.actionHint, `${civ.civ}/${r.id}/${sc.id} actionHint no raw digits`).not.toMatch(/\d/);
          }
          const lines = r.evidence.sourceLines ?? [];
          expect(lines.length, `${civ.civ}/${r.id} sourceLines`).toBeGreaterThan(0);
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
          expect(new Set(hrefs).size, `${civ.civ}/${r.id} unique href`).toBe(hrefs.length);
          for (const href of hrefs) expect(isPublicSourceUrl(href), `${civ.civ}/${r.id} ${href}`).toBe(true);
        }
      } else {
        expect(civ.source.content, civ.civ).not.toContain(DOC_SHA_1441);
        for (const r of civ.routes) expect(r.source?.content ?? '', `${civ.civ}/${r.id}`).not.toContain(DOC_SHA_1441);
      }
    }
    expect(targetRouteCount).toBe(10);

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

  it('五国可选科技与条件单位缺失时局部降级投影与门控链接裁剪符合预期', async () => {
    const [core, trees] = await Promise.all([loadCore(), loadTrees()]);
    const dropUnit = (uid: number) => ({
      core: { ...core, unitById: Object.fromEntries(Object.entries(core.unitById).filter(([k]) => Number(k) !== uid)) },
      trees,
    });
    const dropTech = (tid: number) => ({
      core: { ...core, techById: Object.fromEntries(Object.entries(core.techById).filter(([k]) => Number(k) !== tid)) },
      trees,
    });

    // 柏柏尔主路：缺土堡 578 隐藏 56 名村民链接；缺马格里布骆驼 579 隐藏 9665 账本与显式 579 PK 链接
    const ber = byCiv('Berbers');
    const berMain = route('Berbers', 'berbers-hussar-camel-archer');
    const berNoKasbah = projectFormation(berMain, 'Berbers', DATA_PATCH, dropTech(578), ber.routes, ber.source);
    expect(berNoKasbah.status).toBe('current');
    if (berNoKasbah.status === 'current') {
      expect(berNoKasbah.evidenceLinks.some((l) => l.label.includes('56 名村民'))).toBe(false);
      expect(berNoKasbah.evidenceLinks.some((l) => l.label.includes('50 名村民'))).toBe(true);
      const sc = berNoKasbah.scenarios.find((s) => s.id === 'castle-tempo')!;
      expect(sc.state).toBe('partial');
      expect(sc.links.some((l) => l.label.includes('56 名村民'))).toBe(false);
      expect(sc.links.some((l) => l.label.includes('9665'))).toBe(true);
    }
    const berNoMaghrebi = projectFormation(berMain, 'Berbers', DATA_PATCH, dropTech(579), ber.routes, ber.source);
    expect(berNoMaghrebi.status).toBe('current');
    if (berNoMaghrebi.status === 'current') {
      expect(berNoMaghrebi.evidenceLinks.some((l) => l.label.includes('9665'))).toBe(false);
      expect(berNoMaghrebi.evidenceLinks.some((l) => l.label.includes('8665'))).toBe(true);
      expect(berNoMaghrebi.evidenceLinks.some((l) => l.label.includes('马格里布骆驼 579'))).toBe(false);
    }

    // 勃艮第主路与次路：缺 1657 隐藏马上轻装兵与 4865；缺 1699 隐藏弗拉芒直训与 2940
    const bur = byCiv('Burgundians');
    const burMain = route('Burgundians', 'burgundians-paladin-handcannon-bbc');
    const burNoCoust = projectFormation(burMain, 'Burgundians', DATA_PATCH, dropUnit(1657), bur.routes, bur.source);
    expect(burNoCoust.status).toBe('current');
    if (burNoCoust.status === 'current') {
      expect(burNoCoust.evidenceLinks.some((l) => l.label.includes('4865'))).toBe(false);
      expect(burNoCoust.evidenceLinks.some((l) => l.label.includes('4390'))).toBe(true);
      const sc = burNoCoust.scenarios.find((s) => s.id === 'coustillier-burst')!;
      expect(sc.state).toBe('unavailable');
      expect(sc.actionHint).toBeUndefined();
      expect(sc.links).toEqual([]);
    }
    const burAlt = route('Burgundians', 'burgundians-halberdier-handcannon-bbc');
    const burNoFlemish = projectFormation(burAlt, 'Burgundians', DATA_PATCH, dropUnit(1699), bur.routes, bur.source);
    expect(burNoFlemish.status).toBe('current');
    if (burNoFlemish.status === 'current') {
      expect(burNoFlemish.evidenceLinks.some((l) => l.label.includes('2940'))).toBe(false);
      expect(burNoFlemish.evidenceLinks.some((l) => l.label.includes('4090'))).toBe(true);
      const sc = burNoFlemish.scenarios.find((s) => s.id === 'flemish-militia-shift')!;
      expect(sc.state).toBe('unavailable');
      expect(sc.actionHint).toBeUndefined();
      expect(sc.links).toEqual([]);
    }

    // 库曼主路：缺大草原畜牧 689 隐藏 84 名村民链接，保留 56 名村民链接
    const cum = byCiv('Cumans');
    const cumMain = route('Cumans', 'cumans-hussar-kipchak');
    const cumNo689 = projectFormation(cumMain, 'Cumans', DATA_PATCH, dropTech(689), cum.routes, cum.source);
    expect(cumNo689.status).toBe('current');
    if (cumNo689.status === 'current') {
      expect(cumNo689.evidenceLinks.some((l) => l.label.includes('84 名村民'))).toBe(false);
      expect(cumNo689.evidenceLinks.some((l) => l.label.includes('56 名村民'))).toBe(true);
      const sc = cumNo689.scenarios.find((s) => s.id === 'steppe-husbandry-tempo')!;
      expect(sc.state).toBe('unavailable');
      expect(sc.actionHint).toBeUndefined();
      expect(sc.links).toEqual([]);
    }

    // 高棉主路与次路：缺双箭弩 623 隐藏 8515 与 542+623；缺重弩战象 1122 隐藏 16 名重弩战象链接
    const khm = byCiv('Khmer');
    const khmMain = route('Khmer', 'khmer-hussar-heavy-scorpion');
    const khmNo623 = projectFormation(khmMain, 'Khmer', DATA_PATCH, dropTech(623), khm.routes, khm.source);
    expect(khmNo623.status).toBe('current');
    if (khmNo623.status === 'current') {
      expect(khmNo623.evidenceLinks.some((l) => l.label.includes('8515'))).toBe(false);
      expect(khmNo623.evidenceLinks.some((l) => l.label.includes('7415'))).toBe(true);
      expect(khmNo623.evidenceLinks.some((l) => l.label.includes('双箭弩 623'))).toBe(false);
    }
    const khmAlt = route('Khmer', 'khmer-elephant-skirmisher');
    const khmNo1122 = projectFormation(khmAlt, 'Khmer', DATA_PATCH, dropUnit(1122), khm.routes, khm.source);
    expect(khmNo1122.status).toBe('current');
    if (khmNo1122.status === 'current') {
      expect(khmNo1122.evidenceLinks.some((l) => l.label.includes('重弩战象'))).toBe(false);
      expect(khmNo1122.scenarios.find((s) => s.id === 'ballista-cut')!.state).toBe('partial');
    }

    // 萨拉森主路：缺配重块 454 隐藏 7140 与 10890 账本，保留基础 4890
    const sar = byCiv('Saracens');
    const sarMain = route('Saracens', 'saracens-hussar-mameluke');
    const sarNo454 = projectFormation(sarMain, 'Saracens', DATA_PATCH, dropTech(454), sar.routes, sar.source);
    expect(sarNo454.status).toBe('current');
    if (sarNo454.status === 'current') {
      expect(sarNo454.evidenceLinks.some((l) => l.label.includes('7140'))).toBe(false);
      expect(sarNo454.evidenceLinks.some((l) => l.label.includes('10890'))).toBe(false);
      expect(sarNo454.evidenceLinks.some((l) => l.label.includes('4890'))).toBe(true);
    }
  });

  it('双边 FormationText 零拆词守卫覆盖五国全部正文、tabHint 与 scenarios，且口径与未建模红线合规', () => {
    const mustReject = ['4 座马厩', '4 座靶场', '1 座攻城武器厂', '（50 名村民）', '6 远甲', '1.54 移速', '30 只', '30 对 33'];
    for (const bad of mustReject) {
      expect(findFormationViolations(renderFormationText(bad)).length, `mustReject: ${bad}`).toBeGreaterThan(0);
    }
    const mustAllow = [
      '持续生产 · 折价翼骑兵（马厩 4 座）＋精锐骆驼射手（城堡 2 座）· 50 名村民（含 182 与征招，无土堡）',
      '预算 3000 · 27 名精锐骆驼射手 拉扯对 22 名法兰克游侠（胜，剩 9/27，40.0 格触顶）',
      '移速 1.54',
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
          ...(r.choices ?? []).flatMap(({ title, preconditions, entities }) => [title, ...preconditions, ...entities.map(({ role }) => role)]),
          ...(r.prerequisites ?? []).flatMap(({ role, condition }) => [role, condition]),
          ...(r.supplements ?? []).flatMap(({ condition, label, entities }) => [condition, label, ...entities.map(({ role }) => role)]),
          ...(r.adjustments ?? []).flatMap(({ when, text, fallback, decision }) => [
            when,
            text,
            fallback,
            decision?.condition,
            decision?.also,
            decision?.exception,
          ]),
          ...(r.scenarios ?? []).flatMap(({ chipLabel, actionHint, title, when, summary, caveats }) => [
            chipLabel,
            actionHint,
            title,
            when,
            summary,
            ...(caveats ?? []).map(({ text }) => text),
          ]),
          ...(r.evidence.links ?? []).map(({ label }) => label),
        ].filter((v): v is string => Boolean(v));

        for (const text of texts) {
          expect(findFormationViolations(renderFormationText(text)), `${civName}/${r.id} violation in: ${text}`).toEqual([]);
        }
      }
    }
    expect(checkedRoutes).toBe(10);

    // 实战口径与 DE 188329 机制红线守卫
    const fiveCivSerialized = JSON.stringify(TARGET_CIVS.map((name) => byCiv(name)));
    expect(fiveCivSerialized).not.toMatch(/大后期怕僧侣海|怕僧侣海招降|需要先研究\s*755|单列为革命后的选择/);

    const burText = JSON.stringify(byCiv('Burgundians'));
    expect(burText).toContain('无需先研究弗拉芒革命');
    expect(burText).toContain('城堡至帝王初期小规模精锐对拼');
    expect(burText).toContain('蓄力增伤攻击');
    expect(burText).toContain('勃艮第葡萄园');

    const cumText = JSON.stringify(byCiv('Cumans'));
    expect(cumText).toContain('不加速精锐钦察');
    expect(cumText).toContain('多弹丸 / 副弹丸');

    const khmText = JSON.stringify(byCiv('Khmer'));
    expect(khmText).toContain('农田免回仓');
    expect(khmText).toContain('额外弹矢 · 双箭弩');
    expect(khmText).toContain('直线穿透');
    expect(khmText).toContain('城堡至帝王初期小规模精锐对拼');

    const sarText = JSON.stringify(byCiv('Saracens'));
    expect(sarText).toContain('穆斯林诊所');
    expect(sarText).toContain('5% 市场税');
  });
});
