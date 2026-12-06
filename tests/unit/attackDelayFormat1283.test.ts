import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { loadCore, loadTrees, type Core } from '../../src/data';
import { formatAttackDelaySeconds } from '../../src/domain/attackDelayFormat';
import type { Tech, Trees, Unit } from '../../src/domain/types';
import { ConversionTarget } from '../../src/features/units/components/ConversionTarget';
import UnitGarrison from '../../src/features/units/components/UnitGarrison';

let core: Core;
let trees: Trees;

beforeAll(async () => {
  [core, trees] = await Promise.all([loadCore(), loadTrees()]);
});

function renderConversion(unit: Unit, civ?: string): string {
  return renderToStaticMarkup(
    createElement(StaticRouter, { location: `/unit/${unit.id}` }, createElement(ConversionTarget, { unit, civ, techs: core.techs as Tech[] })),
  );
}

describe('#1283 formatAttackDelaySeconds', () => {
  it.each([
    [0, '0'],
    [-0, '0'],
    [1, '1'],
    [0.5, '0.5'],
    [0.91, '0.91'],
    [0.671667, '0.67'],
    [0.897, '0.9'],
    [0.995556, '1'],
    [0.00001, '0.00001'],
  ] as const)('将 %s 格式化为 %s', (input, expected) => {
    expect(formatAttackDelaySeconds(input)).toBe(expected);
  });
});

describe('#1283 ConversionTarget 按需紧凑态分流', () => {
  it('零抗性且无孟加拉加成时完全不渲染', () => {
    const paladin = core.unitById[569]!;
    expect(renderConversion(paladin)).toBe('');
  });

  it('存在非零目标基础抗性时紧凑展示非零项与科技链接', () => {
    const scout = renderConversion(core.unitById[448]!);
    expect(scout).toContain('data-conversion-target="panel"');
    expect(scout).toContain('data-conversion-layer="base"');
    expect(scout).toContain('自带抗性');
    expect(scout).toContain('机会修正 <strong class="num nw">2</strong>');
    expect(scout).toContain('+3 / +1');
    expect(scout).toContain('href="/tech/46"');
    expect(scout).toContain('href="/tech/45"');
    expect(scout).toContain('href="/unit/125#conversion"');
    expect(scout).not.toContain('目标基础无额外招降抗性');
  });

  it('零基础抗性象兵在无文明或孟加拉时显示文明层，切到非孟加拉文明时不渲染', () => {
    const elephantArcher = core.unitById[873]!;
    const none = renderConversion(elephantArcher);
    expect(none).toContain('data-conversion-target="bengali"');
    expect(none).toContain('仅孟加拉适用');
    expect(none).not.toContain('自带抗性');
    const bengalis = renderConversion(elephantArcher, 'Bengalis');
    expect(bengalis).toContain('data-conversion-target="bengali"');
    expect(bengalis).toContain('孟加拉加成');
    expect(renderConversion(elephantArcher, 'Gurjaras')).toBe('');
  });

  it('同时具备自带抗性与孟加拉加成时双层分列', () => {
    const battleElephant = renderConversion(core.unitById[1132]!);
    expect(battleElephant).toContain('data-conversion-layer="base"');
    expect(battleElephant).toContain('自带抗性');
    expect(battleElephant).toContain('data-conversion-target="bengali"');
    expect(battleElephant).toContain('仅孟加拉适用');
    expect(battleElephant).toContain('ud-trait-extra');
  });

  it('部分字段缺失时保留防御态并提示缺失，不补 0', () => {
    const partialUnit: Unit = { ...core.unitById[569]!, conversionResistance: { chanceMod: 0, minTimeMod: 0 } };
    const markup = renderConversion(partialUnit);
    expect(markup).toContain('data-conversion-layer="partial"');
    expect(markup).toContain('部分抗性数据缺失');
    expect(markup).toContain('缺失项不补');
    expect(markup).toContain('暂无数据');
  });
});

describe('UnitGarrison 未选文明跨区引导', () => {
  it('未选文明时不再渲染就地选择器，改为跨区引导按钮且不输出建筑预览链接', () => {
    const markup = renderToStaticMarkup(
      createElement(
        StaticRouter,
        { location: '/unit/569' },
        createElement(UnitGarrison, {
          core,
          trees,
          unitId: 569,
          civ: '',
          error: false,
          pending: false,
          retry: vi.fn(),
        }),
      ),
    );
    expect(markup).not.toContain('id="garrison-civ"');
    expect(markup).toContain('data-t="unit-garrison-civ-guide"');
    expect(markup).toContain('选择文明后查看游侠的驻军建筑与火力结果');
    expect(markup).toContain('文明在页顶统一选择，选好后会回到这里。');
    expect(markup).not.toContain('仅列出可训练游侠的文明');
    expect(markup).not.toContain('<a ');
    expect(markup).not.toContain('/building/');
  });
});
