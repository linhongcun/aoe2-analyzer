import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import { bonusLevel, bonusUsage, LEVEL_ZH, USAGE_TOOL_ZH, type BonusLevel } from '../../src/domain/bonusUsage';
import { allCivBonuses, bonusExample, type CivBonusEnt } from '../../src/domain/civBonus';
import { linkify } from '../../src/domain/linker';
import { arrangeUsageLines, BonusBodyContent, bonusWordingKind, type UsageDisplayLine } from '../../src/shared/ui/BonusBody';

const ALL = allCivBonuses(civs);
const byId = (id: string): CivBonusEnt => {
  const found = ALL.find((b) => b.id === id);
  if (!found) throw new Error(`missing bonus ${id}`);
  return found;
};
const renderBody = (b: CivBonusEnt, variant: 'default' | 'evidence' = 'default', head = false) =>
  renderToStaticMarkup(
    createElement(StaticRouter, { location: `/civ/${b.civ}/bonus/${b.idx}` }, createElement(BonusBodyContent, { b, core: CORE, head, variant })),
  );
const occurrences = (html: string, text: string) => html.split(text).length - 1;
const mentionHtml = (html: string) => /<div class="uchips" data-t="bonus-mention-chips">([\s\S]*?)<\/div>/u.exec(html)?.[1] ?? '';
const isUnitProperty = (b: CivBonusEnt) => b.unitFx.length > 0 || b.teamFx.length > 0 || b.techFx.length > 0 || Boolean(b.relicFx);
const isBuildingProperty = (b: CivBonusEnt) => b.bldFx.length > 0 || b.teamBld.length > 0;
const levelClass: Record<BonusLevel, string> = { all: 'ok', part: 'part', none: 'txt' };

describe('文明加成计算覆盖与仅文本收敛', () => {
  it('保留 281 条三档归属与 103 条已编码属性零重叠拆分', () => {
    expect(ALL).toHaveLength(281);
    expect([
      ALL.filter((b) => bonusLevel(b) === 'all').length,
      ALL.filter((b) => bonusLevel(b) === 'part').length,
      ALL.filter((b) => bonusLevel(b) === 'none').length,
    ]).toEqual([180, 18, 83]);

    const encoded = ALL.filter((b) => b.encoded);
    const unitProperty = encoded.filter(isUnitProperty);
    const buildingProperty = encoded.filter(isBuildingProperty);
    expect([encoded.length, unitProperty.length, buildingProperty.length]).toEqual([103, 88, 15]);
    expect(unitProperty.some(isBuildingProperty)).toBe(false);
    for (const b of buildingProperty) {
      expect(bonusExample(b, CORE.units, CORE.buildings, undefined, CORE.techs)?.kind, b.id).toBe('building');
    }
  });

  it('仅文本五类互斥子态数量与数据有无完全一致', () => {
    const counts = { none: 0, mention: 0, raw: 0, both: 0, usage: 0 };
    for (const b of ALL.filter((item) => bonusLevel(item) === 'none')) {
      const mentionCount = b.encoded
        ? 0
        : linkify(b.zh, CORE.linker).filter((s) => s.href !== undefined && (s.kind === 'unit' || s.kind === 'building')).length;
      const hasMention = mentionCount > 0;
      const hasRaw = b.dat.length + b.eco.length > 0;
      const hasUsage = bonusUsage(b).length > 0;
      if (hasUsage) counts.usage += 1;
      else if (hasMention && hasRaw) counts.both += 1;
      else if (hasMention) counts.mention += 1;
      else if (hasRaw) counts.raw += 1;
      else counts.none += 1;
    }
    expect(counts).toEqual({ none: 10, mention: 20, raw: 9, both: 16, usage: 28 });
  });

  it('281 条双入口均有唯一首块、无空占位、无旧称谓且建筑推断芯片不重复', () => {
    const emptyCopy = ['暂无已计入的记录', '暂无结构化对象明细', '暂无逐工具明细', '暂无本条对应的原始数据记录', '仅文本，未计入数值：'];
    const oldNames = ['施工工具', '真实成本', '模拟器属性面板', '模拟器不计算', '经济/费用类效果', '游戏数据含经济/费用效果'];
    let unitRows = 0;
    let buildingRows = 0;
    for (const b of ALL) {
      for (const variant of ['default', 'evidence'] as const) {
        const html = renderBody(b, variant);
        expect(occurrences(html, '本站计算覆盖'), `${b.id} ${variant}`).toBe(1);
        for (const text of [...emptyCopy, ...oldNames]) expect(html, `${b.id} ${variant} ${text}`).not.toContain(text);
        if (variant === 'evidence') {
          const lv = bonusLevel(b);
          const capsule = `<span class="tag ${levelClass[lv]}">${LEVEL_ZH[lv]}</span>`;
          expect(occurrences(html, capsule), `${b.id} evidence level`).toBe(1);
        }
        if (b.encoded && isUnitProperty(b)) {
          expect(html, `${b.id} simulator`).toContain('data-usage="simulator" data-on="true"');
          expect(html, `${b.id} duel`).toContain('data-usage="duel" data-on="true"');
          if (variant === 'default') unitRows += 1;
        }
        if (b.encoded && isBuildingProperty(b)) {
          expect(html, `${b.id} building`).toContain('data-usage="building" data-on="true"');
          if (variant === 'default') buildingRows += 1;
        }
        const chips = mentionHtml(html);
        if (chips) {
          const ids = [...chips.matchAll(/href="\/building\/(\d+)"/gu)].map((match) => match[1]);
          expect(new Set(ids).size, `${b.id} mention dedupe`).toBe(ids.length);
        }
      }
    }
    expect([unitRows, buildingRows]).toEqual([88, 15]);
  }, 120_000);

  it('代表条目的结论、缺项句、工具顺序、链接和推断芯片逐字正确', () => {
    const forager = renderBody(byId('Franks-0'));
    expect(forager).toContain('这条加成在游戏内生效，本站计算工具目前未计入。');
    expect(forager).toContain('未收录结构化对象名单和原始效果记录。生效时代以游戏原文为准。');
    expect(forager).not.toContain('bonus-objects');
    expect(forager).not.toContain('bonus-raw-section');

    const castle = renderBody(byId('Franks-3'));
    expect(castle).toContain('相关词条（说明推断）');
    expect(castle).toContain('效果以游戏原文为准。');
    expect(castle).toContain('游戏数据原始效果（<span class="num nw">2</span> 条）');
    expect(castle).not.toContain('未收录结构化对象名单');
    expect(castle).not.toContain('未收录原始效果记录');
    expect((mentionHtml(castle).match(/href="\/building\/82"/gu) ?? []).length).toBe(1);

    const chineseTeam = renderBody(byId('Chinese-team'));
    expect(chineseTeam).toContain('游戏数据原始效果（<span class="num nw">1</span> 条）');
    const chineseResearch = renderBody(byId('Chinese-1'));
    expect(chineseResearch).toContain('<span class="num nw">-5/10/15%</span>');

    const romans = renderBody(byId('Romans-0'));
    expect(romans).toContain('村民采集与建造加成已计入；修理未模拟');
    expect(romans).not.toContain('已计入；村民采集');

    const market = renderBody(byId('Saracens-0'));
    expect((mentionHtml(market).match(/href="\/building\/84"/gu) ?? []).length).toBe(1);

    const britons = renderBody(byId('Britons-team'));
    expect(britons).toContain('团队加成在');
    expect(britons).toContain('本站计算工具目前未计入。');
    expect(britons).toContain('href="/construction"');
    expect(britons).not.toContain('href="/construction?');
    expect(britons).toContain('开局模拟暂不计入团队加成');
    expect(britons).toContain('只核对开局方案，自由推演取决于具体设置。');
    expect(britons).toContain('多人施工会套用本方常驻团队加成。本条只改变建筑的工作速率，不影响建造者速率和施工工期。');
    expect(britons.indexOf('data-usage="sim" data-on="false"')).toBeLessThan(britons.indexOf('data-usage="construction" data-on="false"'));

    const aztecs = renderBody(byId('Aztecs-team'));
    expect(aztecs).toContain('href="/relic-income"');
    expect(aztecs).toContain('本方选用该文明时自动生效');
    expect(aztecs.indexOf('data-usage="relic" data-on="true"')).toBeLessThan(aztecs.indexOf('data-usage="sim" data-on="false"'));

    const paladin = renderBody(byId('Franks-2'));
    expect(paladin).toContain('选择对应文明和生效时代后，工具会自动计算这项加成。');
    expect(paladin).toContain('查看适用单位的属性变化。');
    expect(paladin).toContain('在对战设置中选择对应文明和单位。');
    expect(paladin).toContain('href="/simulator?civ=Franks"');
    expect(paladin).toContain('href="/duel"');
    expect(paladin).not.toContain('bonus-wording');

    const spanish = renderBody(byId('Spanish-0'));
    expect(spanish).toContain('按文明和时代计算适用建筑的属性。');
    expect(spanish).toContain('href="/building/109?civ=Spanish"');
    expect(spanish.indexOf('data-usage="building" data-on="true"')).toBeLessThan(spanish.indexOf('data-usage="construction" data-on="true"'));
    expect(spanish.indexOf('data-usage="construction" data-on="true"')).toBeLessThan(spanish.indexOf('data-usage="sim" data-on="false"'));

    const sicilians = renderBody(byId('Sicilians-4'));
    expect(sicilians).toContain('新城镇中心按实际施工形态计算');
    expect(sicilians).toContain('农田储量和续种未模拟');
    const mayans = renderBody(byId('Mayans-1'));
    expect(mayans).toContain('各资源产量与专职工作率配对后估算携带和往返');
    expect(mayans).toContain('资源储量、耗尽和农田续种未模拟');
    const cumansTeam = renderBody(byId('Cumans-team'));
    expect(cumansTeam).toContain('data-usage="building" data-on="true"');
    expect(cumansTeam).toContain('中对本文明常驻生效。');
  });

  it('措辞说明按 46、4、231 精准命中并默认折叠', () => {
    const counts = { rate: 0, tech: 0, none: 0 };
    const techIds: string[] = [];
    for (const b of ALL) {
      const kind = bonusWordingKind(b.zh);
      if (kind === 'tech') techIds.push(b.id);
      counts[kind ?? 'none'] += 1;
    }
    expect(counts).toEqual({ rate: 46, tech: 4, none: 231 });
    expect(techIds.sort()).toEqual(['Armenians-1', 'Khitans-1', 'Romans-1', 'Varangians-1']);
    for (const id of ['Berbers-0', 'Celts-2', 'Franks-2', 'Franks-3', 'Aztecs-team']) expect(bonusWordingKind(byId(id).zh), id).toBeNull();

    const rate = renderBody(byId('Franks-0'));
    expect(rate).toContain('措辞说明 · 速率与耗时');
    expect(rate).toContain('完成同样的工作，新耗时为');
    expect(rate).not.toContain('<details class="bonus-wording" open');
    const tech = renderBody(byId('Khitans-1'));
    expect(tech).toContain('措辞说明 · 科技效果更强');
    expect(tech).toContain('放大的是这项科技带来的增量。');
  });

  it('来源记录采用中性措辞且保留数据冲突警示', () => {
    for (const id of ['Armenians-4', 'Bengalis-4', 'Georgians-2', 'Tatars-1', 'Celts-1', 'Teutons-3', 'Vietnamese-0']) {
      const html = renderBody(byId(id), 'default', true);
      expect(html, id).not.toContain('经济/费用类效果');
      expect(html, id).not.toContain('游戏数据含经济/费用效果');
    }
    expect(renderBody(byId('Armenians-4'), 'default', true)).toContain('游戏数据含原始记录（未计入计算）');
    expect(renderBody(byId('Gurjaras-2'), 'default', true)).toContain('游戏说明文字与游戏数据数值不一致（以游戏数据为准）');
    expect(renderBody(byId('Wei-1'), 'evidence')).toContain('保留两边的原记录；本工具沿用现有回退规则，不以本弹层重新裁定游戏数值。');
  });

  it('工具展示名对齐且独立夹具中未核实行不被改写为未计入', () => {
    expect({
      sim: USAGE_TOOL_ZH.sim,
      gather: USAGE_TOOL_ZH.gather,
      cost: USAGE_TOOL_ZH.cost,
      construction: USAGE_TOOL_ZH.construction,
      relic: USAGE_TOOL_ZH.relic,
    }).toEqual({ sim: '沙盘（开局模拟）', gather: '采集模型', cost: '训练费用', construction: '多人施工', relic: '圣物收益' });

    const rows: UsageDisplayLine[] = [
      { tool: 'false-first', name: '未计入先输入', on: false, note: '否' },
      { tool: 'true-first', name: '已计入先输入', on: true, note: '是' },
      { tool: 'unknown', name: '未核实', on: null, note: '待核对' },
      { tool: 'true-second', name: '已计入后输入', on: true, note: '是' },
    ];
    const arranged = arrangeUsageLines(rows);
    expect(arranged.map((row) => row.tool)).toEqual(['true-first', 'true-second', 'false-first', 'unknown']);
    expect(arranged.at(-1)?.on).toBeNull();
  });
});
