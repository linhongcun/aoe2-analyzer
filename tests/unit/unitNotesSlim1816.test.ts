import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { catalogAccuracyAssumesHit, catalogAccuracyFeedsExpectedHit } from '../../src/domain/accuracyBoundary';
import { ballisticsScope } from '../../src/domain/ballistics';
import { unitHasNormalAttack } from '../../src/domain/duel';
import type { Unit } from '../../src/domain/types';
import { resolveUnitOrForm } from '../../src/domain/unitForm';
import { AccuracyBoundaryNote } from '../../src/features/units/components/AccuracyBoundaryNote';
import { ConversionTarget } from '../../src/features/units/components/ConversionTarget';
import { UnitBlast } from '../../src/features/units/components/UnitBlast';
import type { FormRelation } from '../../src/features/units/components/UnitForms';
import { CounterCombatBasis } from '../../src/features/units/components/CounterCombatBasis';
import { UnitNotes } from '../../src/features/units/components/UnitNotes';
import { ArmorClasses, BonusTable } from '../../src/shared/ui/sim/SimPanel';

const formIds = [1252, 1253, 1738, 1740, 1980] as const;
const html = (node: ReturnType<typeof createElement>) => renderToStaticMarkup(createElement(StaticRouter, { location: '/' }, node));
const count = (text: string, needle: string) => text.split(needle).length - 1;
const renderNotes = (u: Unit, relation: FormRelation | null = null, civ?: string) => html(createElement(UnitNotes, { u, civ, relation, techs: CORE.techs }));
const renderBasis = (u: Unit) => html(createElement(CounterCombatBasis, { u, invalid: false }));

function formCase(id: (typeof formIds)[number]) {
  const resolved = resolveUnitOrForm(CORE.units, CORE.unitById, id)!;
  const owner = resolved.owner!;
  const relation: FormRelation = {
    owner,
    form: owner.form!,
    alternate: true,
    elite: [1227, 1255, 1761].includes(owner.id),
    href: (target) => `/unit/${target}`,
  };
  return { u: resolved.unit, relation };
}

const catalogCases = CORE.units.map((u) => ({ u, relation: null as FormRelation | null }));
const subformCases = formIds.map(formCase);
const allCases = [...catalogCases, ...subformCases];
const rendered = new Map(allCases.map((entry) => [entry.u.id, renderNotes(entry.u, entry.relation)]));

describe('Issue 1816 单位说明模块全目录瘦身', () => {
  it('248 目录单位 + 5 子形态零遗留旧大盒与旧占位文案', () => {
    expect(catalogCases).toHaveLength(248);
    expect(subformCases).toHaveLength(5);
    for (const { u } of allCases) {
      const markup = rendered.get(u.id)!;
      expect(markup, `armor heading ${u.id}`).not.toContain('>护甲</h3>');
      expect(markup, `arms ${u.id}`).not.toContain('ud-arms');
      expect(markup, `dispersion ${u.id}`).not.toContain('落点散布');
      expect(markup, `zero conversion placeholder ${u.id}`).not.toContain('目标基础无额外招降抗性');
      expect(markup, `undecoded level ${u.id}`).not.toContain('层级未解码');
      expect(markup, `pk boundary ${u.id}`).not.toContain('查看单位 PK 模型边界');
      expect(markup, `section title ${u.id}`).toContain('特性与说明');
      expect(markup, `moved bonus table ${u.id}`).not.toContain('攻击加成');
      expect(markup, `moved armor classes ${u.id}`).not.toContain('护甲类别');
      expect(markup, `removed reverse jump ${u.id}`).not.toContain('查看克制它的单位');
      expect(markup, `source ${u.id}`).toContain('detail-source');
    }
  });

  it('26 个非零护甲类别单位完整保留全部非零类别与数值', () => {
    const nonzero = CORE.units.filter((u) => u.armc.some(([name, value]) => !/^类别\d+$/.test(name) && value !== 0));
    expect(nonzero.map((u) => u.id)).toEqual([
      1750, 1263, 1923, 40, 282, 827, 1007, 1016, 1120, 553, 556, 829, 1009, 1018, 1122, 1012, 1755, 207, 1744, 422, 548, 1746, 873, 875, 329, 330,
    ]);
    for (const u of nonzero) {
      const markup = renderBasis(u);
      for (const [name, value] of u.armc.filter(([armorName, armorValue]) => !/^类别\d+$/.test(armorName) && armorValue !== 0)) {
        expect(markup, `${u.id} ${name}`).toContain(`>${name} <span class="num nw">${value}</span>`);
      }
    }
    expect(renderBasis(CORE.unitById[329]!)).toContain('骑乘减伤');
    expect(renderBasis(CORE.unitById[329]!)).toContain('data-t="royal-heirs-armc"');
    expect(renderBasis(CORE.unitById[40]!)).toContain('>骑兵 <span class="num nw">12</span>');
  });

  it('准确度、弹道学、溅射、招降与零占位按 248+5 精确分流', () => {
    const stats = {
      accuracy: 0,
      ballistics: 0,
      noBallistics: 0,
      zeroAcc: 0,
      packed: 0,
      hiddenAccuracy: 0,
      blast: 0,
      blastLevel: 0,
      friendlyFire: 0,
      conversion: 0,
      conversionHidden: 0,
      noTraits: 0,
    };
    for (const { u } of allCases) {
      const markup = rendered.get(u.id)!;
      const accuracyCount = count(markup, 'data-trait="accuracy"');
      stats.accuracy += count(markup, 'data-accuracy="panel"');
      stats.ballistics += count(markup, 'data-ballistics-applicable="true"');
      stats.noBallistics += count(markup, 'data-ballistics-applicable="false"');
      stats.zeroAcc += count(markup, 'data-accuracy="zero-clarification"');
      stats.packed += count(markup, '（打包记录）');
      if (!accuracyCount) stats.hiddenAccuracy += 1;
      stats.blast += count(markup, 'data-trait="blast"');
      stats.blastLevel += count(markup, 'data-blast-field="level"');
      stats.friendlyFire += count(markup, 'data-trait="friendly-fire"');
      stats.conversion += count(markup, 'data-trait="conversion"');
      if (!count(markup, 'data-trait="conversion"')) stats.conversionHidden += 1;
      if (!count(markup, 'data-t="unit-traits-section"')) stats.noTraits += 1;
    }
    expect(stats).toEqual({
      accuracy: 104,
      ballistics: 65,
      noBallistics: 39,
      zeroAcc: 8,
      packed: 1,
      hiddenAccuracy: 149,
      blast: 37,
      blastLevel: 26,
      friendlyFire: 1,
      conversion: 46,
      conversionHidden: 207,
      noTraits: 114,
    });

    expect(catalogCases.filter(({ u }) => catalogAccuracyFeedsExpectedHit(u))).toHaveLength(103);
    expect(catalogCases.filter(({ u }) => catalogAccuracyFeedsExpectedHit(u) && ballisticsScope(u.id) === 'normal')).toHaveLength(64);
    expect(catalogCases.filter(({ u }) => catalogAccuracyFeedsExpectedHit(u) && catalogAccuracyAssumesHit(u))).toHaveLength(7);
    expect(catalogCases.filter(({ u }) => unitHasNormalAttack(u) && u.rng <= 1)).toHaveLength(138);
    expect(catalogCases.filter(({ u }) => !unitHasNormalAttack(u))).toHaveLength(7);
    expect(rendered.get(331)!).toContain('（打包记录）');
    expect(rendered.get(1911)!).toContain('data-accuracy="zero-clarification"');
    expect(rendered.get(1911)!).toContain('受友军溅射');
    expect(rendered.get(1911)!).toContain('×0.5');
    expect(rendered.get(1911)!).not.toContain('is-warn');
    for (const id of [1738, 1740]) expect(rendered.get(id)!).toContain('data-trait="blast"');
    for (const id of formIds) expect(rendered.get(id)!).not.toContain('data-trait="conversion"');
  });

  it('招降抗性双层、文明过滤与仅招降行单位精确呈现', () => {
    for (const id of [1132, 1134]) {
      const markup = rendered.get(id)!;
      expect(markup).toContain('data-conversion-layer="base"');
      expect(markup).toContain('data-conversion-target="bengali"');
      expect(markup).toContain('ud-trait-extra');
    }
    for (const id of [873, 875, 1744, 1746]) {
      expect(renderNotes(CORE.unitById[id]!, null, 'Gurjaras')).not.toContain('data-trait="conversion"');
    }
    for (const id of [13, 545, 17]) {
      const markup = rendered.get(id)!;
      expect(markup).toContain('data-trait="conversion"');
      expect(markup).not.toContain('data-trait="accuracy"');
      expect(markup).not.toContain('data-trait="blast"');
    }
    expect(rendered.get(38)!).not.toContain('data-t="unit-traits-section"');
    expect(rendered.get(125)!).not.toContain('data-t="unit-traits-section"');
  });

  it('防御性合成数据诚实降级，绝不补 0 或编造层级', () => {
    const base = CORE.unitById[4]!;
    for (const acc of [Number.NaN, -1, 101]) {
      const markup = html(createElement(AccuracyBoundaryNote, { unit: { ...base, acc }, techs: CORE.techs }));
      expect(markup).toContain('待确认');
      expect(markup).toContain('目录准确度待确认。');
    }
    const melee = renderNotes({ ...CORE.unitById[38]!, acc: 85 });
    expect(melee).toContain('data-accuracy="melee-fallback"');
    expect(melee).toContain('>85%</span>');
    expect(melee).not.toContain('data-ballistics-applicable');

    const blastBase = { blast: 1, friendlyFireDamage: 1 };
    expect(html(createElement(UnitBlast, { unit: { ...blastBase, blastDamage: -5 } }))).toContain('固定伤害');
    expect(html(createElement(UnitBlast, { unit: { ...blastBase, blastDamage: 0 } }))).toContain('×0');
    expect(html(createElement(UnitBlast, { unit: { ...blastBase, blastDamage: Number.NaN } }))).toContain('待确认');
    const missingFriendly = html(createElement(UnitBlast, { unit: { blast: 1 } }));
    expect(missingFriendly).toContain('当前形态未收录');
    expect(missingFriendly).toContain('待确认');
    expect(html(createElement(UnitBlast, { unit: { ...blastBase, blastAttackLevel: 11 } }))).not.toContain('data-blast-field="level"');

    const elephant = CORE.unitById[873]!;
    const partial = html(
      createElement(ConversionTarget, {
        unit: { ...elephant, conversionResistance: { chanceMod: 0, minTimeMod: 0 } },
        techs: CORE.techs,
      }),
    );
    expect(partial).toContain('data-conversion-layer="partial"');
    expect(partial).toContain('data-conversion-target="bengali"');
    expect(partial).toContain('ud-trait-extra');
    expect(partial).toContain('暂无数据');

    const noTech93 = html(createElement(AccuracyBoundaryNote, { unit: base, techs: CORE.techs.filter((tech) => tech.id !== 93) }));
    expect(noTech93).toContain('受弹道学影响');
    expect(noTech93).not.toContain('href="/tech/93"');
  });

  it('SimPanel compact 只影响显式 opt-in，默认调用保留原标题与长副标题', () => {
    const bonus = { 步兵: 2 };
    const armor: [string, number][] = [['步兵', 0]];
    const normalBonus = html(createElement(BonusTable, { B: bonus }));
    const compactBonus = html(createElement(BonusTable, { B: bonus, compact: true }));
    expect(normalBonus).toContain('克制加成 / Bonus damage');
    expect(normalBonus).toContain('对这些目标类别造成的额外伤害');
    expect(compactBonus).toContain('攻击加成');
    expect(compactBonus).not.toContain('对这些目标类别造成的额外伤害');

    const normalArmor = html(createElement(ArmorClasses, { list: armor }));
    const compactArmor = html(createElement(ArmorClasses, { list: armor, compact: true }));
    expect(normalArmor).toContain('护甲类别（防御）');
    expect(normalArmor).toContain('敌方对这些类别有克制加成');
    expect(compactArmor).toContain('护甲类别');
    expect(compactArmor).not.toContain('护甲类别（防御）');
    expect(compactArmor).not.toContain('敌方对这些类别有克制加成');
  });
});
