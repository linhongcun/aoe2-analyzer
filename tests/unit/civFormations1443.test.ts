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

const DOC_SHA_1443 = '607ad0c0cbd83e9c0c1a6deb7cdb268c1fa70a70';
const TARGET_CIVS = ['Armenians', 'Celts', 'Ethiopians', 'Romans', 'Slavs'] as const;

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

describe('Issue 1443 步兵与攻城阵地五国推荐阵容契约、结构投影、去重与文案守卫', () => {
  it('全站 56 国 114 路契约通过，仅五国钉 DOC_SHA_1443，原有 46 国零引用且去重计数不变量守恒', async () => {
    expect(formationProblems(civFormationContent, formationContract)).toEqual([]);
    expect(formationContract.fixedSourceCommit).toBe('8d1adeacc7c97374ee6d95d9cabfceb793d080d3');
    expect(civFormationContent).toHaveLength(56);
    expect(civFormationContent.flatMap(({ routes }) => routes)).toHaveLength(114);

    const EXPECTED_RANGES: Record<(typeof TARGET_CIVS)[number], readonly [number, number]> = {
      Armenians: [2365, 2403],
      Celts: [2405, 2443],
      Ethiopians: [2445, 2483],
      Romans: [2485, 2523],
      Slavs: [2525, 2563],
    };

    const targetSet = new Set<string>(TARGET_CIVS);
    let targetRouteCount = 0;
    for (const civ of civFormationContent) {
      if (targetSet.has(civ.civ)) {
        const [startLine, endLine] = EXPECTED_RANGES[civ.civ as (typeof TARGET_CIVS)[number]];
        const expectedUrl = `https://github.com/linhongcun/aoe2-analyzer/blob/${DOC_SHA_1443}/role/game-strategy.md#L${startLine}-L${endLine}`;
        expect(civ.source.content, civ.civ).toBe(expectedUrl);
        expect(civ.source.discussion, civ.civ).toBe('https://github.com/linhongcun/aoe2-analyzer/issues/1443');
        expect(civ.routes, civ.civ).toHaveLength(2);
        for (const r of civ.routes) {
          targetRouteCount += 1;
          expect(r.source, `${civ.civ}/${r.id} inherits civ.source`).toBeUndefined();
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
          for (let i = 0; i < lines.length; i += 1) {
            expect(lines[i], `${civ.civ}/${r.id} line ${lines[i]}`).toBeGreaterThanOrEqual(startLine);
            expect(lines[i], `${civ.civ}/${r.id} line ${lines[i]}`).toBeLessThanOrEqual(endLine);
            if (i > 0) expect(lines[i], `${civ.civ}/${r.id} ascending`).toBeGreaterThan(lines[i - 1]!);
          }
          const hrefs = (r.evidence.links ?? []).map(({ href }) => href);
          expect(new Set(hrefs).size, `${civ.civ}/${r.id} unique href`).toBe(hrefs.length);
          for (const href of hrefs) expect(isPublicSourceUrl(href), `${civ.civ}/${r.id} ${href}`).toBe(true);
        }
      } else {
        expect(civ.source.content, civ.civ).not.toContain(DOC_SHA_1443);
        for (const r of civ.routes) expect(r.source?.content ?? '', `${civ.civ}/${r.id}`).not.toContain(DOC_SHA_1443);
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

  it('五国关键单位与独科缺失时局部降级投影与门控链接裁剪符合预期', async () => {
    const [core, trees] = await Promise.all([loadCore(), loadTrees()]);
    const dropUnit = (uid: number) => ({
      core: { ...core, unitById: Object.fromEntries(Object.entries(core.unitById).filter(([k]) => Number(k) !== uid)) },
      trees,
    });
    const dropTech = (tid: number) => ({
      core: { ...core, techById: Object.fromEntries(Object.entries(core.techById).filter(([k]) => Number(k) !== tid)) },
      trees,
    });

    // 亚美尼亚：缺 921 隐藏主路 8720 并保留标准 7115；平行路隐藏 7980 保留纯无城 7030；缺 1811 令牧师场景不可用
    const arm = byCiv('Armenians');
    const armMainNo921 = projectFormation(
      route('Armenians', 'armenians-composite-bowman-infantry'),
      'Armenians',
      DATA_PATCH,
      dropTech(921),
      arm.routes,
      arm.source,
    );
    expect(armMainNo921.status).toBe('current');
    if (armMainNo921.status === 'current') {
      expect(armMainNo921.evidenceLinks.some((l) => l.label.includes('8720'))).toBe(false);
      expect(armMainNo921.evidenceLinks.some((l) => l.label.includes('7115'))).toBe(true);
      expect(armMainNo921.scenarios.find((s) => s.id === 'upgrade-fereters-champion')!.state).toBe('partial');
    }
    const armAltNo921 = projectFormation(
      route('Armenians', 'armenians-fereters-champion-skirmisher'),
      'Armenians',
      DATA_PATCH,
      dropTech(921),
      arm.routes,
      arm.source,
    );
    expect(armAltNo921.status).toBe('current');
    if (armAltNo921.status === 'current') {
      expect(armAltNo921.evidenceLinks.some((l) => l.label.includes('7980'))).toBe(false);
      expect(armAltNo921.evidenceLinks.some((l) => l.label.includes('7030'))).toBe(true);
    }
    const armAltNo1811 = projectFormation(
      route('Armenians', 'armenians-fereters-champion-skirmisher'),
      'Armenians',
      DATA_PATCH,
      dropUnit(1811),
      arm.routes,
      arm.source,
    );
    expect(armAltNo1811.status).toBe('current');
    if (armAltNo1811.status === 'current') {
      expect(armAltNo1811.evidenceLinks.some((l) => l.label.includes('牧师战士'))).toBe(false);
      expect(armAltNo1811.scenarios.find((s) => s.id === 'warrior-priest-support')!.state).toBe('unavailable');
    }

    // 凯尔特：缺 5 隐藏 9640；缺 542 隐藏 7915 与 8570；缺 567 令平行路无城场景不可用
    const cel = byCiv('Celts');
    const celMainNo5 = projectFormation(route('Celts', 'celts-halberdier-siege-deathball'), 'Celts', DATA_PATCH, dropTech(5), cel.routes, cel.source);
    expect(celMainNo5.status).toBe('current');
    if (celMainNo5.status === 'current') {
      expect(celMainNo5.evidenceLinks.some((l) => l.label.includes('9640'))).toBe(false);
      expect(celMainNo5.scenarios.find((s) => s.id === 'furor-celtica-siege')!.state).toBe('partial');
    }
    const celMainNo542 = projectFormation(route('Celts', 'celts-halberdier-siege-deathball'), 'Celts', DATA_PATCH, dropUnit(542), cel.routes, cel.source);
    expect(celMainNo542.status).toBe('current');
    if (celMainNo542.status === 'current') {
      expect(celMainNo542.evidenceLinks.some((l) => l.label.includes('7915'))).toBe(false);
      expect(celMainNo542.evidenceLinks.some((l) => l.label.includes('8570'))).toBe(false);
    }
    const celAltNo567 = projectFormation(route('Celts', 'celts-woad-raider-skirmisher'), 'Celts', DATA_PATCH, dropUnit(567), cel.routes, cel.source);
    expect(celAltNo567.status).toBe('current');
    if (celAltNo567.status === 'current') {
      expect(celAltNo567.evidenceLinks.some((l) => l.label.includes('6430'))).toBe(false);
      expect(celAltNo567.scenarios.find((s) => s.id === 'zero-castle-champion')!.state).toBe('unavailable');
    }

    // 埃塞俄比亚：缺 575 隐藏 10090 保留 8490；平行路缺 575 隐藏 13125 保留 11525；缺 1018 隐藏弯刀链接
    const eth = byCiv('Ethiopians');
    const ethMainNo575 = projectFormation(
      route('Ethiopians', 'ethiopians-arbalester-halberdier-bbc'),
      'Ethiopians',
      DATA_PATCH,
      dropTech(575),
      eth.routes,
      eth.source,
    );
    expect(ethMainNo575.status).toBe('current');
    if (ethMainNo575.status === 'current') {
      expect(ethMainNo575.evidenceLinks.some((l) => l.label.includes('10090'))).toBe(false);
      expect(ethMainNo575.evidenceLinks.some((l) => l.label.includes('8490'))).toBe(true);
    }
    const ethAltNo1018 = projectFormation(
      route('Ethiopians', 'ethiopians-siege-onager-skirmisher'),
      'Ethiopians',
      DATA_PATCH,
      dropUnit(1018),
      eth.routes,
      eth.source,
    );
    expect(ethAltNo1018.status).toBe('current');
    if (ethAltNo1018.status === 'current') {
      expect(ethAltNo1018.evidenceLinks.some((l) => l.label.includes('14175'))).toBe(false);
      expect(ethAltNo1018.scenarios.find((s) => s.id === 'vs-enemy-siege-shotel')!.state).toBe('unavailable');
    }

    // 罗马：缺 883 隐藏主路 6965；平行路缺 884 隐藏 8045 并保留不含 884 对照 6545；缺核心 1793 令平行路不可用
    const rom = byCiv('Romans');
    const romMainNo883 = projectFormation(route('Romans', 'romans-halberdier-heavy-scorpion'), 'Romans', DATA_PATCH, dropTech(883), rom.routes, rom.source);
    expect(romMainNo883.status).toBe('current');
    if (romMainNo883.status === 'current') {
      expect(romMainNo883.evidenceLinks.some((l) => l.label.includes('6965'))).toBe(false);
      expect(romMainNo883.evidenceLinks.some((l) => l.label.includes('54 名村民'))).toBe(true);
    }
    const romAltNo884 = projectFormation(route('Romans', 'romans-legionary-centurion-push'), 'Romans', DATA_PATCH, dropTech(884), rom.routes, rom.source);
    expect(romAltNo884.status).toBe('current');
    if (romAltNo884.status === 'current') {
      expect(romAltNo884.evidenceLinks.some((l) => l.label.includes('8045'))).toBe(false);
      expect(romAltNo884.evidenceLinks.some((l) => l.label.includes('6545'))).toBe(true);
    }
    const romAltNo1793 = projectFormation(route('Romans', 'romans-legionary-centurion-push'), 'Romans', DATA_PATCH, dropUnit(1793), rom.routes, rom.source);
    expect(romAltNo1793.status).toBe('unavailable');

    // 斯拉夫：缺 6 隐藏主路 6775；平行路缺 513 隐藏 13145 与显式 513 链接并保留纯无城 11745
    const sla = byCiv('Slavs');
    const slaMainNo6 = projectFormation(route('Slavs', 'slavs-boyar-heavy-scorpion'), 'Slavs', DATA_PATCH, dropUnit(6), sla.routes, sla.source);
    expect(slaMainNo6.status).toBe('current');
    if (slaMainNo6.status === 'current') {
      expect(slaMainNo6.evidenceLinks.some((l) => l.label.includes('6775'))).toBe(false);
      expect(slaMainNo6.evidenceLinks.some((l) => l.label.includes('7715'))).toBe(true);
    }
    const slaAltNo513 = projectFormation(route('Slavs', 'slavs-druzhina-infantry-hussar-siege'), 'Slavs', DATA_PATCH, dropTech(513), sla.routes, sla.source);
    expect(slaAltNo513.status).toBe('current');
    if (slaAltNo513.status === 'current') {
      expect(slaAltNo513.evidenceLinks.some((l) => l.label.includes('13145'))).toBe(false);
      expect(slaAltNo513.evidenceLinks.some((l) => l.label.includes('显式含 513'))).toBe(false);
      expect(slaAltNo513.evidenceLinks.some((l) => l.label.includes('11745'))).toBe(true);
    }
  });

  it('双边 FormationText 零拆词守卫与口径红线（骡车建模、禁 8065 主路挂链、禁劲弩克掷矛伪影、禁僧侣海、禁零城堡混写）全通过', () => {
    const mustReject = ['4 座兵营', '3 座攻城武器厂', '（73 名村民）', '1.404 移速', '7 远甲', '26 对 50', '200 人口'];
    for (const bad of mustReject) {
      expect(findFormationViolations(renderFormationText(bad)).length, `mustReject: ${bad}`).toBeGreaterThan(0);
    }
    const mustAllow = [
      '持续生产 · 精锐复合弓箭手（城堡 2 座）＋长戟兵（兵营 4 座）· 73 名村民（骡车效率已计入，含 182 与征招）',
      '预算 3000 · 37 名精锐复合弓箭手 拉扯对 22 名法兰克游侠（无视护甲胜，剩 26/37，后撤 6.0 格）',
      '移速 1.404',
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
    expect(fiveCivSerialized).not.toMatch(/大后期怕僧侣海|怕僧侣海招降/);
    expect(fiveCivSerialized).not.toMatch(/(?:无城堡|零城堡)[^"，。；]*(?:费雷特斯|皇家卫队|野战军|921|513|884)/);
    for (const badMix of ['无城堡费雷特斯冠军', '零城堡点皇家卫队', '零城堡野战军']) {
      expect(badMix).toMatch(/(?:无城堡|零城堡)[^"，。；]*(?:费雷特斯|皇家卫队|野战军|921|513|884)/);
    }

    // 亚美尼亚：骡车效率已正式计入，禁旧值 78/59/68/51 与 +18% 伐木，8065 仅文字附注不挂主路标准账本链接
    const armText = JSON.stringify(byCiv('Armenians'));
    expect(armText).toContain('骡车科技效率 +40%');
    expect(armText).toContain('已正式计入');
    expect(armText).toContain('不占城堡产兵队列');
    expect(armText).not.toMatch(/骡车科技[^"，。；]*未计入|伐木\s*\+18%|78\s*\/\s*59|68\s*\/\s*51/);
    const armMainLinks = route('Armenians', 'armenians-composite-bowman-infantry').evidence.links ?? [];
    expect(armMainLinks.some((l) => l.label.includes('7115'))).toBe(true);
    expect(armMainLinks.some((l) => l.label.includes('8720'))).toBe(true);
    expect(armMainLinks.some((l) => l.label.includes('8065'))).toBe(false);

    // 埃塞俄比亚：统一骑乘减伤口径，严禁劲弩拉扯掷矛链接与错误克制文案
    const ethText = JSON.stringify(byCiv('Ethiopians'));
    expect(ethText).toContain('骑乘单位');
    expect(ethText).toContain('骑乘减伤');
    expect(ethText).not.toContain('a=492.Ethiopians.4.f.&b=6.Spanish.4.f.&m=r&bud=3000&ka=1');
    expect(ethText).not.toMatch(/劲弩(?:手)?(?:正面)?克制?(?:精锐)?掷矛/);

    // 罗马与斯拉夫：异教缺口合规表述，罗马规范空队加，斯拉夫不占城堡产兵队列
    const romText = JSON.stringify(byCiv('Romans'));
    expect(romText).toContain('城堡至帝王初期小规模精锐对拼');
    expect(romText).not.toMatch(/team%22%3A%5B%2215%22%5D|\.15&/);

    const slaText = JSON.stringify(byCiv('Slavs'));
    expect(slaText).toContain('城堡至帝王初期小规模精锐对拼');
    expect(slaText).toContain('不占城堡产兵队列');
  });

  it('五国科技树缺口文案与 trees.json 实时事实严格一致，防埃塞已有单位/科技误标缺失与凯尔特护卫口径回归', async () => {
    const trees = await loadTrees();
    const treeStatus = (civ: string, kind: 'u' | 't' | 'b', id: number): number | undefined => {
      for (const [, , , cells] of trees.t[civ] ?? []) {
        for (const [, , cellKind, cellId, status] of cells) {
          if (cellKind === kind && cellId === id) return status;
        }
      }
      return undefined;
    };

    // 埃塞俄比亚实有 441 翼骑兵 / 474 重装骑射手 / 77 步兵钢甲 / 215 护卫；实缺 567/569/5/875/435/80/436/12/64
    for (const [kind, id] of [
      ['u', 441],
      ['u', 474],
      ['t', 77],
      ['t', 215],
    ] as const) {
      expect(treeStatus('Ethiopians', kind, id), `Ethiopians has ${kind}:${id}`).toBe(1);
    }
    for (const [kind, id] of [
      ['u', 567],
      ['u', 569],
      ['u', 5],
      ['t', 875],
      ['t', 435],
      ['t', 80],
      ['t', 436],
      ['t', 12],
      ['t', 64],
    ] as const) {
      expect(treeStatus('Ethiopians', kind, id), `Ethiopians lacks ${kind}:${id}`).toBe(0);
    }
    // 凯尔特缺护卫 215，但步兵攻防与软甲/纵火全满
    expect(treeStatus('Celts', 't', 215), 'Celts lacks Squires 215').toBe(0);
    for (const tid of [67, 68, 74, 75, 76, 77, 602, 875]) {
      expect(treeStatus('Celts', 't', tid), `Celts has t:${tid}`).toBe(1);
    }

    const trackedGaps: readonly (readonly ['u' | 't', number, string])[] = [
      ['u', 441, '翼骑兵?'],
      ['u', 474, '重装?骑射手?'],
      ['u', 567, '冠军剑士?'],
      ['u', 569, '游侠'],
      ['u', 5, '火枪手?'],
      ['t', 77, '步兵钢甲'],
      ['t', 215, '护卫'],
      ['t', 875, '软甲'],
      ['t', 435, '血统'],
      ['t', 80, '骑兵钢甲'],
      ['t', 436, '帕提亚(?:战术)?'],
      ['t', 12, '轮作'],
      ['t', 64, '炮塔'],
    ];
    const falseMissingPattern = (labelRe: string) =>
      new RegExp(`(?<!纯)(?:无(?!视|城|堡|征招|法|需|论)|缺(?!金|乏))(?:[\\u4e00-\\u9fff0-9（）/、与和及或]{0,24}(?:、|/|与|和|及|或))?(?:${labelRe})`);
    for (const badClaim of ['缺血统与步兵钢甲', '无游侠与翼骑兵', '无重装骑射手', '缺步兵钢甲与护卫', '无冠军/游侠/翼骑/重骑射/火枪']) {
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

    const ethMainLimit = route('Ethiopians', 'ethiopians-arbalester-halberdier-bbc').limitation;
    expect(ethMainLimit).toContain('缺血统、骑兵钢甲与软甲');
    expect(ethMainLimit).not.toContain('步兵钢甲');
    expect(JSON.stringify(byCiv('Celts'))).not.toContain('步兵全满');
  });
});
