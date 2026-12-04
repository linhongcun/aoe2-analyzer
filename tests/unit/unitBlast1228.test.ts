import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { expect, it } from 'vitest';
import { hasUnitBlastTrait, UnitBlast } from '../../src/features/units/components/UnitBlast';
import { loadCore } from '../../src/data';
import { resolveUnitForm } from '../../src/features/units/unitFormDetail';
import units from '../../data/game/units.json';

type Sample = Parameters<typeof UnitBlast>[0]['unit'];
function text(unit: Partial<Sample>) {
  const component = createElement(UnitBlast, { unit: { blast: 0, ...unit } });
  return renderToStaticMarkup(createElement(StaticRouter, { location: '/', children: component })).replace(/<[^>]+>/gu, '');
}

it('固定目录样本与范围攻击、受方及反例计数', () => {
  expect(units.filter((unit) => unit.blast > 0)).toHaveLength(35);
  expect(units.filter((unit) => unit.friendlyFireDamage !== 1).map((unit) => unit.id)).toEqual([1911]);
  expect(units.find((unit) => unit.id === 550)).toMatchObject({ blast: 1.25, blastDamage: 1, blastAttackLevel: 1, friendlyFireDamage: 1 });
  const grenade = units.find((unit) => unit.id === 1911)!;
  expect(text(grenade)).toContain('受友军溅射 ×0.5');
  expect(text(grenade)).toContain('仅受方减伤，不影响打出误伤。');
});

it('范围溅射紧凑行保留负值编码、显式零与可解码层级，位掩码静默省略', () => {
  const negative = text({ blast: 0.5, blastDamage: -5, blastAttackLevel: 11, friendlyFireDamage: 1 });
  expect(negative).toContain('范围 0.5');
  expect(negative).toContain('次要伤害 固定伤害 -5');
  expect(negative).not.toContain('编码 11');
  expect(negative).not.toContain('未解码');
  expect(negative).not.toContain('受友军溅射');

  const zero = text({ blast: 1, blastDamage: 0, blastAttackLevel: 0, friendlyFireDamage: 1 });
  expect(zero).toContain('次要伤害 ×0');
  expect(zero).toContain('含资源');
  const tree = text({ blast: 1.25, blastDamage: 1, blastAttackLevel: 1, friendlyFireDamage: 1 });
  expect(tree).toContain('含树木');
  const around = text({ blast: 1, blastDamage: 1, blastAttackLevel: 2, friendlyFireDamage: 1 });
  expect(around).toContain('周边单位');
});

it('缺失与显式零按各字段分别判断，hasUnitBlastTrait 保持 fail-closed', () => {
  expect(hasUnitBlastTrait({ blast: 0 })).toBe(false);
  expect(hasUnitBlastTrait({ blast: 0, friendlyFireDamage: 1 })).toBe(false);
  expect(hasUnitBlastTrait({ blast: 1 })).toBe(true);
  expect(hasUnitBlastTrait({ blast: 0, friendlyFireDamage: 0 })).toBe(true);
  expect(text({})).toBe('');
  expect(text({ blastDamage: -5, friendlyFireDamage: 1 })).toBe('');
  expect(text({ blast: 1 })).toContain('当前形态未收录，不补 0 或 1。');
  expect(text({ blast: 1, blastDamage: NaN, blastAttackLevel: -1, friendlyFireDamage: 1 })).toContain('次要伤害 待确认');
  const receiver = text({ friendlyFireDamage: 0 });
  expect(receiver).toContain('受友军溅射 ×0');
  expect(receiver).not.toContain('范围溅射');
});

it('子形态透传自身溅射参数：1738/1740 渲染 UnitBlast，1252/1253 与 1980 不渲染', async () => {
  const core = await loadCore();
  for (const id of [1738, 1740]) {
    const { rawTarget, owner } = resolveUnitForm(core, id);
    expect(owner?.blastDamage).toBeDefined();
    expect(rawTarget?.blast).toBe(0.5);
    expect(rawTarget?.blastDamage).toBeCloseTo(0.2, 5);
    expect(rawTarget?.blastAttackLevel).toBe(2);
    expect(rawTarget?.friendlyFireDamage).toBe(1);
    const out = text(rawTarget!);
    expect(out).toContain('范围 0.5');
    expect(out).toContain('次要伤害 ×0.2');
    expect(out).toContain('周边单位');
  }
  for (const id of [1252, 1253, 1980]) {
    const { rawTarget } = resolveUnitForm(core, id);
    expect(rawTarget?.blast).toBe(0);
    expect(text(rawTarget!)).toBe('');
  }
});
