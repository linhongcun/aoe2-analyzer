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

const DOC_SHA_1442 = '45cfd61e979b4b35fb91cb446aefd13b484119f6';
const TARGET_CIVS = ['Bengalis', 'Burmese', 'Dravidians', 'Gurjaras'] as const;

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
  'dravidians-halberdier-elephant-archer': 'L2290-L2328',
};
const DOC_SHA_1680 = 'fb7a2803d8dff14d5454b14af709d150fb0854fa';

describe('Issue 1442 南亚与东南亚四国推荐阵容契约、结构投影、去重与文案守卫', () => {
  it('全站 56 国 114 路契约通过，仅四国钉 DOC_SHA_1442，原有 42 国零引用且去重计数不变量守恒', async () => {
    expect(formationProblems(civFormationContent, formationContract)).toEqual([]);
    expect(formationContract.fixedSourceCommit).toBe('8d1adeacc7c97374ee6d95d9cabfceb793d080d3');
    expect(civFormationContent).toHaveLength(56);
    expect(civFormationContent.flatMap(({ routes }) => routes)).toHaveLength(114);

    const SUPERSEDED_BY_LATER = new Map<string, { sha: string; range: readonly [number, number] }>([
      ['Bengalis', { sha: 'e412963b899215f267ae77b2900585419db658c2', range: [2210, 2248] }],
    ]);
    const EXPECTED_RANGES: Record<(typeof TARGET_CIVS)[number], readonly [number, number]> = {
      Bengalis: [2200, 2238],
      Burmese: [2240, 2278],
      Dravidians: [2280, 2318],
      Gurjaras: [2320, 2358],
    };

    const targetSet = new Set<string>(TARGET_CIVS);
    let targetRouteCount = 0;
    for (const civ of civFormationContent) {
      if (targetSet.has(civ.civ)) {
        const later = SUPERSEDED_BY_LATER.get(civ.civ);
        const expectedSha = later?.sha ?? DOC_SHA_1442;
        const [startLine, endLine] = later?.range ?? EXPECTED_RANGES[civ.civ as (typeof TARGET_CIVS)[number]];
        const expectedUrl = `https://github.com/linhongcun/aoe2-analyzer/blob/${expectedSha}/role/game-strategy.md#L${startLine}-L${endLine}`;
        expect(civ.source.content, civ.civ).toBe(expectedUrl);
        expect(civ.source.discussion, civ.civ).toBe('https://github.com/linhongcun/aoe2-analyzer/issues/1442');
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
        expect(civ.source.content, civ.civ).not.toContain(DOC_SHA_1442);
        for (const r of civ.routes) expect(r.source?.content ?? '', `${civ.civ}/${r.id}`).not.toContain(DOC_SHA_1442);
      }
    }
    expect(targetRouteCount).toBe(8);
    expect(route('Gurjaras', 'gurjaras-camel-chakram').tabHint).toBe('机动反骑配穿透反步双核，无城堡可切火枪');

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

  it('四国关键单位与独科缺失时局部降级投影与门控链接裁剪符合预期', async () => {
    const [core, trees] = await Promise.all([loadCore(), loadTrees()]);
    const dropUnit = (uid: number) => ({
      core: { ...core, unitById: Object.fromEntries(Object.entries(core.unitById).filter(([k]) => Number(k) !== uid)) },
      trees,
    });
    const dropTech = (tid: number) => ({
      core: { ...core, techById: Object.fromEntries(Object.entries(core.techById).filter(([k]) => Number(k) !== tid)) },
      trees,
    });

    // 孟加拉：缺派 833 隐藏主路 7765 与平行路 9165，保留纯无城 8515；缺 1746 隐藏攻城战象拆防且 siege-support 降级 partial
    const ben = byCiv('Bengalis');
    const benMainNo833 = projectFormation(route('Bengalis', 'bengalis-light-cav-ratha'), 'Bengalis', DATA_PATCH, dropTech(833), ben.routes, ben.source);
    expect(benMainNo833.status).toBe('current');
    if (benMainNo833.status === 'current') {
      expect(benMainNo833.evidenceLinks.some((l) => l.label.includes('7765'))).toBe(false);
      expect(benMainNo833.evidenceLinks.some((l) => l.label.includes('68 名村民'))).toBe(true);
    }
    const benMainNo1746 = projectFormation(route('Bengalis', 'bengalis-light-cav-ratha'), 'Bengalis', DATA_PATCH, dropUnit(1746), ben.routes, ben.source);
    expect(benMainNo1746.status).toBe('current');
    if (benMainNo1746.status === 'current') {
      expect(benMainNo1746.evidenceLinks.some((l) => l.label.includes('攻城战象 4 头'))).toBe(false);
      expect(benMainNo1746.scenarios.find((s) => s.id === 'siege-support')!.state).toBe('partial');
    }
    const benAltNo833 = projectFormation(route('Bengalis', 'bengalis-elephant-elephant-archer'), 'Bengalis', DATA_PATCH, dropTech(833), ben.routes, ben.source);
    expect(benAltNo833.status).toBe('current');
    if (benAltNo833.status === 'current') {
      expect(benAltNo833.evidenceLinks.some((l) => l.label.includes('9165'))).toBe(false);
      expect(benAltNo833.evidenceLinks.some((l) => l.label.includes('8515'))).toBe(true);
    }

    // 缅甸：缺 542 隐藏 9215 保留 8865；缺 1128 隐藏 8865 保留 9215；缺 626/627 隐藏 7975
    const bur = byCiv('Burmese');
    const burMain = route('Burmese', 'burmese-elephant-skirmisher');
    const burNo542 = projectFormation(burMain, 'Burmese', DATA_PATCH, dropUnit(542), bur.routes, bur.source);
    expect(burNo542.status).toBe('current');
    if (burNo542.status === 'current') {
      expect(burNo542.evidenceLinks.some((l) => l.label.includes('9215'))).toBe(false);
      expect(burNo542.evidenceLinks.some((l) => l.label.includes('8865'))).toBe(true);
      expect(burNo542.scenarios.find((s) => s.id === 'high-gold-upgrade')!.state).toBe('partial');
    }
    const burNo1128 = projectFormation(burMain, 'Burmese', DATA_PATCH, dropUnit(1128), bur.routes, bur.source);
    expect(burNo1128.status).toBe('current');
    if (burNo1128.status === 'current') {
      expect(burNo1128.evidenceLinks.some((l) => l.label.includes('8865'))).toBe(false);
      expect(burNo1128.evidenceLinks.some((l) => l.label.includes('9215'))).toBe(true);
    }
    for (const tid of [626, 627]) {
      const dropped = projectFormation(burMain, 'Burmese', DATA_PATCH, dropTech(tid), bur.routes, bur.source);
      expect(dropped.status).toBe('current');
      if (dropped.status === 'current') {
        expect(
          dropped.evidenceLinks.some((l) => l.label.includes('7975')),
          `drop ${tid}`,
        ).toBe(false);
        expect(dropped.scenarios.find((s) => s.id === 'vs-halberdiers')!.state, `drop ${tid}`).toBe('partial');
      }
    }

    // 达罗毗荼：缺 1737 隐藏 9127.5；缺 832 隐藏 7777.5；缺 831 隐藏 9140 与显式 831 链接并保留 8640
    const dra = byCiv('Dravidians');
    const draMain = route('Dravidians', 'dravidians-champion-skirmisher');
    const draNo1737 = projectFormation(draMain, 'Dravidians', DATA_PATCH, dropUnit(1737), dra.routes, dra.source);
    expect(draNo1737.status).toBe('current');
    if (draNo1737.status === 'current') {
      expect(draNo1737.evidenceLinks.some((l) => l.label.includes('9127.5'))).toBe(false);
      expect(draNo1737.scenarios.find((s) => s.id === 'urumi-castle-mix')!.state).toBe('unavailable');
    }
    const draNo832 = projectFormation(draMain, 'Dravidians', DATA_PATCH, dropTech(832), dra.routes, dra.source);
    expect(draNo832.status).toBe('current');
    if (draNo832.status === 'current') {
      expect(draNo832.evidenceLinks.some((l) => l.label.includes('7777.5'))).toBe(false);
    }
    const draAlt = route('Dravidians', 'dravidians-halberdier-elephant-archer');
    const draNo831 = projectFormation(draAlt, 'Dravidians', DATA_PATCH, dropTech(831), dra.routes, dra.source);
    expect(draNo831.status).toBe('current');
    if (draNo831.status === 'current') {
      expect(draNo831.evidenceLinks.some((l) => l.label.includes('9140'))).toBe(false);
      expect(draNo831.evidenceLinks.some((l) => l.label.includes('满科技含医疗部队 831'))).toBe(false);
      expect(draNo831.evidenceLinks.some((l) => l.label.includes('8640'))).toBe(true);
    }

    // 瞿折罗：缺 835/836 保留纯无城对照；缺 1753 降级 vs-massed-archers；缺核心单位 1743 令平行路不可用
    const gur = byCiv('Gurjaras');
    const gurMain = route('Gurjaras', 'gurjaras-hussar-elephant-archer');
    const gurNo835 = projectFormation(gurMain, 'Gurjaras', DATA_PATCH, dropTech(835), gur.routes, gur.source);
    expect(gurNo835.status).toBe('current');
    if (gurNo835.status === 'current') {
      expect(gurNo835.evidenceLinks.some((l) => l.label.includes('10015'))).toBe(false);
      expect(gurNo835.evidenceLinks.some((l) => l.label.includes('67 名村民'))).toBe(false);
      expect(gurNo835.evidenceLinks.some((l) => l.label.includes('60 名村民'))).toBe(true);
      expect(gurNo835.evidenceLinks.some((l) => l.label.includes('7565'))).toBe(true);
    }
    const gurNo836 = projectFormation(gurMain, 'Gurjaras', DATA_PATCH, dropTech(836), gur.routes, gur.source);
    expect(gurNo836.status).toBe('current');
    if (gurNo836.status === 'current') {
      expect(gurNo836.evidenceLinks.some((l) => l.label.includes('10015'))).toBe(false);
      expect(gurNo836.evidenceLinks.some((l) => l.label.includes('7565'))).toBe(true);
    }
    const gurAlt = route('Gurjaras', 'gurjaras-camel-chakram');
    const gurAltNo835 = projectFormation(gurAlt, 'Gurjaras', DATA_PATCH, dropTech(835), gur.routes, gur.source);
    expect(gurAltNo835.status).toBe('current');
    if (gurAltNo835.status === 'current') {
      expect(gurAltNo835.evidenceLinks.some((l) => l.label.includes('6025'))).toBe(false);
      expect(gurAltNo835.evidenceLinks.some((l) => l.label.includes('5140'))).toBe(false);
      expect(gurAltNo835.evidenceLinks.some((l) => l.label.includes('3575'))).toBe(true);
      expect(gurAltNo835.evidenceLinks.some((l) => l.label.includes('4190'))).toBe(true);
    }
    const gurAltNo1753 = projectFormation(gurAlt, 'Gurjaras', DATA_PATCH, dropUnit(1753), gur.routes, gur.source);
    expect(gurAltNo1753.status).toBe('current');
    if (gurAltNo1753.status === 'current') {
      expect(gurAltNo1753.evidenceLinks.some((l) => l.label.includes('施里瓦姆沙'))).toBe(false);
      expect(gurAltNo1753.scenarios.find((s) => s.id === 'vs-massed-archers')!.state).toBe('partial');
    }
    const gurAltNo1743 = projectFormation(gurAlt, 'Gurjaras', DATA_PATCH, dropUnit(1743), gur.routes, gur.source);
    expect(gurAltNo1743.status).toBe('unavailable');
  });

  it('双边 FormationText 零拆词守卫与口径红线（禁僧侣海、禁 8415、禁无城堡与折价混写、禁把孟加拉额外伤写成未建模）全通过', () => {
    const mustReject = ['4 座马厩', '4 座靶场', '1 座攻城武器厂', '（50 名村民）', '9 远甲', '1.76 移速', '17 只', '17 对 50'];
    for (const bad of mustReject) {
      expect(findFormationViolations(renderFormationText(bad)).length, `mustReject: ${bad}`).toBeGreaterThan(0);
    }
    const mustAllow = [
      '持续生产 · 轻型骑兵（马厩 4 座）＋精锐战车（城堡 2 座）· 68 名村民（含 182 与征招）',
      '预算 3000 · 17 名精锐象兵 站桩对 50 名法兰克长戟兵（额外伤减免已建模反胜，剩 1/17）',
      '移速 1.76',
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
    expect(checkedRoutes).toBe(8);

    const fourCivSerialized = JSON.stringify(TARGET_CIVS.map((name) => byCiv(name)));
    expect(fourCivSerialized).not.toMatch(/大后期怕僧侣海|怕僧侣海招降/);
    expect(fourCivSerialized).not.toMatch(/\b8415\b/);
    // 严防无城堡/零城堡与折价混写（含补 1 座城堡点 835 折价火枪场景）
    expect(fourCivSerialized).not.toMatch(/(?:无城堡|零城堡)[^"，。；]*折价|折价[^"，。；]*(?:无城堡|零城堡)/);
    for (const badMix of ['无城堡换折价火枪', '零城堡折价火枪', '折价火枪零城堡方案']) {
      expect(badMix).toMatch(/(?:无城堡|零城堡)[^"，。；]*折价|折价[^"，。；]*(?:无城堡|零城堡)/);
    }

    const benText = JSON.stringify(byCiv('Bengalis'));
    expect(benText).toContain('额外伤害减免 25% 已正式建模');
    expect(benText).not.toMatch(/额外伤害?减免[^"，。；]*未建模|a:24[^"，。；]*未建模/);
    expect(benText).toContain('不占城堡产兵队列');
    expect(benText).toContain('城堡至帝王初期小规模精锐对拼');

    const burText = JSON.stringify(byCiv('Burmese'));
    expect(burText).toContain('8865');
    expect(burText).toContain('帕提亚战术 436');
    expect(burText).toContain('城堡至帝王初期小规模精锐对拼');

    const draText = JSON.stringify(byCiv('Dravidians'));
    expect(draText).toContain('乌兹钢');
    expect(draText).toContain('生命回复 · 医疗部队');
    const draAltText = JSON.stringify(route('Dravidians', 'dravidians-halberdier-elephant-archer'));
    expect(draAltText).toContain('帝王满科技 .f. 会自动纳入 831');
    expect(draAltText).toContain('敌余 0＋15（游侠 0、劲弩 15）');
    expect(draAltText).not.toContain('不在 PK 默认满科预设内');
    expect(draAltText).not.toContain('显式携带 831');
    expect(draAltText).not.toContain('残弓 10 名');
    expect(draAltText).not.toContain('仅余敌 0 与 10');

    const gurText = JSON.stringify(byCiv('Gurjaras'));
    expect(gurText).toContain('骑乘单位');
    expect(gurText).toContain('不占城堡产兵队列');
    expect(gurText).toContain('磨坊驻牲畜产食');
  });
});
