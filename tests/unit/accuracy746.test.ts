import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it } from 'vitest';
import rawTechs from '../../src/data/raw/techs';
import rawUnits from '../../src/data/raw/units';
import {
  ballisticsBoundary,
  ballisticsSentence,
  catalogAccuracyAssumesHit,
  catalogAccuracyFeedsExpectedHit,
  CATALOG_DISTINCT,
  PK_UNSIMULATED,
  type CatalogTech,
} from '../../src/domain/accuracyBoundary';
import { ballisticsScope } from '../../src/domain/ballistics';
import { DAT, type DatFile } from '../../src/domain/datEffects';
import { damagePerHit, expectedHit, fighterCanAttack, fighterFrom, unitHasNormalAttack } from '../../src/domain/duel';
import { baseStats } from '../../src/domain/simulator';
import type { Tech, Unit } from '../../src/domain/types';
import { AccuracyBoundaryNote } from '../../src/features/units/components/AccuracyBoundaryNote';
import { UnitNotes } from '../../src/features/units/components/UnitNotes';
import { BallisticsBoundaryNote } from '../../src/features/techs/components/BallisticsBoundaryNote';

const units = rawUnits as unknown as Unit[];
const techs = rawTechs as unknown as CatalogTech[];
const fullTechs = rawTechs as unknown as Tech[];
const unit = (id: number) => units.find((row) => row.id === id)!;
const fighter = (id: number) => fighterFrom(unit(id), baseStats(unit(id)));
const html = (node: ReturnType<typeof createElement>) => renderToStaticMarkup(createElement(StaticRouter, { location: '/' }, node));
const visible = (markup: string) => markup.replace(/<[^>]+>/g, '');

describe('准确度与弹道学 #746 / #1507', () => {
  it('具备普通攻击的远程才把目录准确度乘进期望命中，无普攻、近战与射程 1 不乘', () => {
    expect(unit(4)).toMatchObject({ zh: '步弓手', rng: 4, acc: 80 });
    expect(unit(38)).toMatchObject({ zh: '骑士', rng: 0, acc: 100 });
    expect(unit(879)).toMatchObject({ zh: '印加枪兵长', rng: 1, acc: 100 });
    expect(unit(331)).toMatchObject({ zh: '巨型投石机', rng: 16, acc: 92 });
    expect(unit(1001)).toMatchObject({ zh: '风琴炮', acc: 0 });
    expect(unit(125)).toMatchObject({ zh: '僧侣', rng: 9, acc: 38, atks: [] });
    for (const row of units) {
      const f = fighterFrom(row, baseStats(row));
      const expected = fighterCanAttack(f) && f.ranged;
      expect(catalogAccuracyFeedsExpectedHit(row), `unit ${row.id}`).toBe(expected);
      expect(catalogAccuracyFeedsExpectedHit(row), `unit ${row.id}`).toBe(unitHasNormalAttack(row) && row.rng > 1);
    }
    expect(catalogAccuracyFeedsExpectedHit({ rng: 9, atks: [] })).toBe(false);
    expect(catalogAccuracyAssumesHit({ rng: 9, acc: 0, atks: [] })).toBe(false);
    const archer = fighter(4);
    const knight = fighter(38);
    expect(expectedHit(archer, knight)).toBe(damagePerHit(archer, knight) * archer.acc);
    expect(expectedHit(knight, archer)).toBe(damagePerHit(knight, archer));
  });

  it('全库 248 单位精确分流为远程 103、近战/射程 1 普攻 138、无普攻 7，弹道学 64/39 二分', () => {
    expect(units).toHaveLength(248);
    const rangedWithNormal = units.filter(catalogAccuracyFeedsExpectedHit);
    const applicable = rangedWithNormal.filter((u) => ballisticsScope(u.id) === 'normal');
    const notApplicable = rangedWithNormal.filter((u) => ballisticsScope(u.id) === null);
    const meleeWithNormal = units.filter((u) => unitHasNormalAttack(u) && u.rng <= 1);
    const noNormal = units.filter((u) => !unitHasNormalAttack(u));
    expect(rangedWithNormal).toHaveLength(103);
    expect(applicable).toHaveLength(64);
    expect(notApplicable).toHaveLength(39);
    expect(meleeWithNormal).toHaveLength(138);
    expect(noNormal.map((u) => u.id).sort((a, b) => a - b)).toEqual([13, 17, 125, 128, 545, 775, 1105]);
    expect(rangedWithNormal.length + meleeWithNormal.length + noNormal.length).toBe(248);

    for (const u of applicable) {
      const rendered = html(createElement(AccuracyBoundaryNote, { unit: u, techs }));
      expect(rendered, `applicable ${u.id}`).toContain('data-accuracy="panel"');
      expect(rendered, `applicable ${u.id}`).toContain('data-ballistics-applicable="true"');
      expect(rendered, `applicable ${u.id}`).toContain('受弹道学影响');
      expect(rendered, `applicable ${u.id}`).toContain('href="/tech/93"');
      expect(rendered, `applicable ${u.id}`).not.toContain('落点散布');
      expect(rendered, `applicable ${u.id}`).not.toContain('href="/duel#duel-model"');
    }
    for (const u of notApplicable) {
      const rendered = html(createElement(AccuracyBoundaryNote, { unit: u, techs }));
      expect(rendered, `not-applicable ${u.id}`).toContain('data-ballistics-applicable="false"');
      expect(rendered, `not-applicable ${u.id}`).toContain('不受大学弹道学影响');
      expect(rendered, `not-applicable ${u.id}`).not.toContain('href="/tech/93"');
      expect(rendered, `not-applicable ${u.id}`).not.toContain('本单位不适用大学科技');
    }
    for (const u of [...noNormal, ...meleeWithNormal]) {
      expect(html(createElement(AccuracyBoundaryNote, { unit: u, techs })), `hidden ${u.id}`).toBe('');
    }
  });

  it('弹道学 93 的效果表为空，说明只定性提到移动目标；效果表变化也不编公式', () => {
    const facts = ballisticsBoundary(techs);
    expect(facts).toMatchObject({ found: true, id: 93, en: 'Ballistics', zh: '弹道学', rules: 0, eco: 0, preview: '待确认' });
    expect(facts.desc).toBe('步弓手、掷矛手、骑射手、远程战船、远程防御工事和部分攻城武器对移动目标的射击准确度更高。');
    const sentence = ballisticsSentence(facts);
    expect(sentence).toBe('弹道学跟踪移动目标，站内未量化。站内效果表没有可量化规则，量化预判待确认。');

    const before = structuredClone(DAT);
    const file = structuredClone(DAT) as DatFile;
    const entry = Object.values(file.techs).find((row) => row.id === 93);
    entry!.rules.push({ t: [4], fx: [{ s: 'acc', v: 15 }] });
    const filled = ballisticsSentence(ballisticsBoundary(techs, file));
    expect(filled).toContain('不换算预判公式');
    expect(filled).not.toContain('15');
    const missing = ballisticsSentence(
      ballisticsBoundary(
        techs.filter((row) => row.id !== 93),
        { ...file, techs: {} },
      ),
    );
    expect(missing).toContain('游戏说明待确认');
    expect(DAT).toEqual(before);
  });

  it('紧凑准确度行区分适用/不适用、0% 白话澄清、巨投打包注与非法值', () => {
    const archer = visible(html(createElement(AccuracyBoundaryNote, { unit: unit(4), techs })));
    expect(archer).toContain('准确度');
    expect(archer).toContain('80%');
    expect(archer).toContain('受弹道学影响');
    expect(archer).not.toContain('目录 0% 不表示打不中');

    const grenadier = html(createElement(AccuracyBoundaryNote, { unit: unit(1911), techs }));
    expect(grenadier).toContain('data-accuracy="percent">0%</span>');
    expect(visible(grenadier)).toContain('目录 0% 不表示打不中，主弹照常命中主目标。');
    expect(grenadier).toContain('data-ballistics-applicable="true"');

    for (const id of [1001, 1103]) {
      const rendered = html(createElement(AccuracyBoundaryNote, { unit: unit(id), techs }));
      expect(rendered, `unit ${id}`).toContain('data-accuracy="percent">0%</span>');
      expect(visible(rendered), `unit ${id}`).toContain('目录 0% 不表示打不中，主弹照常命中主目标。');
      expect(rendered, `unit ${id}`).toContain('data-ballistics-applicable="false"');
      expect(rendered, `unit ${id}`).not.toContain('href="/tech/93"');
    }

    const treb = html(createElement(AccuracyBoundaryNote, { unit: unit(331), techs }));
    expect(treb).toContain('data-accuracy="percent">92%</span>');
    expect(treb).toContain('（打包记录）');
    expect(treb).toContain('data-ballistics-applicable="false"');

    for (const acc of [Number.NaN, -1, 101]) {
      const pending = html(createElement(AccuracyBoundaryNote, { unit: { ...unit(4), acc }, techs }));
      expect(pending).toContain('待确认');
      expect(pending).toContain('目录准确度待确认。');
    }
  });

  it('UnitNotes 隐藏无普攻与常规近战准确度，仅对近战非 100 防御性回退', () => {
    const renderNotes = (u: Unit) => html(createElement(UnitNotes, { u, relation: null, techs: fullTechs }));
    for (const u of units.filter((row) => !unitHasNormalAttack(row))) {
      const rendered = renderNotes(u);
      expect(rendered, `no-normal ${u.id}`).not.toContain('data-accuracy="panel"');
      expect(rendered, `no-normal ${u.id}`).not.toContain('data-accuracy="melee-fallback"');
    }
    for (const id of [38, 879, 2705, 2706]) {
      const rendered = renderNotes(unit(id));
      expect(rendered, `melee ${id}`).not.toContain('data-accuracy="panel"');
      expect(rendered, `melee ${id}`).not.toContain('data-accuracy="melee-fallback"');
      expect(rendered, `melee ${id}`).not.toContain('准确度 100%');
    }
    const melee85 = renderNotes({ ...unit(38), acc: 85 });
    expect(melee85).toContain('data-accuracy="melee-fallback"');
    expect(melee85).toContain('data-accuracy="percent">85%</span>');
    expect(melee85).not.toContain('data-ballistics-applicable');
  });

  it('弹道学页区分目录准确度，并链到 PK 模型边界', () => {
    const page = html(createElement(BallisticsBoundaryNote, { techs }));
    expect(page).toContain('aria-label="准确度与弹道学"');
    expect(page).toContain('data-ballistics-rules="0"');
    expect(page).toContain('data-ballistics-eco="0"');
    expect(page).toContain('弹道学跟踪移动目标，站内未量化');
    expect(page).toContain(CATALOG_DISTINCT);
    expect(page).toContain(PK_UNSIMULATED);
    expect(page).toContain('href="/duel#duel-model"');
    expect(page).not.toMatch(/推荐|提前量|×/);
  });
});
