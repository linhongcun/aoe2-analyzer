/** Imported by the continuously registered simulator.test.ts entry. */
import { beforeAll, describe, expect, it } from 'vitest';
import { loadCore, loadTrees } from '../../src/data';
import { champiPresets, isChampiUnit, type ChampiCandidate, type ChampiContext } from '../../src/domain/champiCounters';
import { duel, fighterFrom } from '../../src/domain/duel';
import { parseSide, type SideSpec } from '../../src/domain/duelState';
import { makeSimContext, presetUpTo, simTechs, simulate } from '../../src/domain/simulator';
import { unitAvailable, techAvailable } from '../../src/domain/unitAvailability';

let data: ChampiContext;
beforeAll(async () => {
  data = { core: await loadCore(), trees: await loadTrees() };
});
const copy = () => structuredClone(data);
const ok = (row: ChampiCandidate): Extract<ChampiCandidate, { state: 'ok' }> => {
  expect(row.state).toBe('ok');
  if (row.state !== 'ok') throw new Error(row.reason);
  return row;
};
/** Independent invocation of the existing engine, without using new model helpers. */
function engine(source: ChampiContext, civ: string, id: number, age: number) {
  const unit = source.core.unitById[id]!;
  const sim = makeSimContext(source.core.techs, source.trees);
  const selected = presetUpTo(simTechs(sim, unit, civ), age, civ);
  const stats = simulate(sim, unit, civ, age, selected, new Set());
  return { stats, selected: [...selected].sort((a, b) => a - b), fighter: fighterFrom(unit, stats) };
}
const NO_SIDE: SideSpec = { uid: 0, civ: '', age: 4, techs: [], team: [] };

describe('#657 蔷琵有限同代接触对照', () => {
  it('两条native参考保持Muisca/Franks身份、封建真实弓手和城堡同时击杀', () => {
    const presets = champiPresets(data, 188329);
    expect(presets.map(({ key, age }) => [key, age])).toEqual([
      ['feudal', 2],
      ['castle', 3],
    ]);
    for (const preset of presets) {
      const row = ok(preset.result);
      const params = new URLSearchParams(row.pkPath.split('?')[1]);
      expect(parseSide(params.get('a'), NO_SIDE)).toMatchObject({ civ: 'Muisca', age: preset.age, techs: 'c', team: [] });
      expect(parseSide(params.get('b'), NO_SIDE)).toMatchObject({ civ: 'Franks', age: preset.age, techs: 'c', team: [] });
      expect(params.get('m')).toBe('1');
      const a = engine(data, row.a.civ, row.a.unit.id, preset.age);
      const b = engine(data, row.b.civ, row.b.unit.id, preset.age);
      expect(row.a.stats).toEqual(a.stats);
      expect(row.b.stats).toEqual(b.stats);
      expect(row.a.techIds).toEqual(a.selected);
      expect(row.b.techIds).toEqual(b.selected);
      expect(row.result).toEqual(duel(a.fighter, b.fighter));
      expect(row.a.spec.techs).toBe('c');
      expect(row.b.spec.team).toEqual([]);
      expect(unitAvailable(data, row.a.civ, row.a.unit.id, preset.age)).toBe(true);
      expect(unitAvailable(data, row.b.civ, row.b.unit.id, preset.age)).toBe(true);
      for (const side of [row.a, row.b]) {
        expect(side.techIds.every((id) => data.core.techById[id]!.age <= preset.age)).toBe(true);
        expect(side.techIds.every((id) => techAvailable(data, side.civ, id, preset.age))).toBe(true);
      }
    }
    expect(ok(presets[0]!.result).pkPath).toBe('/duel?a=2588.Muisca.2.c.&b=4.Franks.2.c.&m=1');
    expect(ok(presets[1]!.result).pkPath).toBe('/duel?a=2552.Muisca.3.c.&b=77.Franks.3.c.&m=1');
    expect(ok(presets[1]!.result).candidateOutcome).toBe('draw');
    expect(ok(presets[1]!.result).result.winner).toBe('draw');
  });

  it('蔷琵四形态识别准确', () => {
    expect([2550, 2588, 2552, 2554].every(isChampiUnit)).toBe(true);
    expect(isChampiUnit(492)).toBe(false);
  });

  it.each([undefined, null, {}, 185872, 188330, '188329', NaN])('build=%s安全停止两个参考链接', (build) => {
    for (const preset of champiPresets(data, build)) {
      expect(preset.result.state).toBe('unverified');
      expect(preset.result).not.toHaveProperty('pkPath');
    }
  });
  it.each([
    ['id', (c: ChampiContext): unknown => (c.core.unitById[2552]!.id = 2554)],
    ['age', (c: ChampiContext): unknown => (c.core.unitById[2588]!.age = 3)],
    ['from', (c: ChampiContext): unknown => (c.core.unitById[2554]!.from_ = 2550)],
    ['building', (c: ChampiContext): unknown => (c.core.unitById[2550]!.b = 87)],
    ['type', (c: ChampiContext): unknown => (c.core.unitById[2588]!.type = 'UniqueUnit')],
  ] as const)('四形态%s变形须整体unverified，不经旧PK自动升时代/fallback', (_name, change) => {
    const c = copy();
    change(c);
    const presets = champiPresets(c, 188329);
    for (const preset of presets) expect(preset.result.state).toBe('unverified');
    expect(JSON.stringify(presets)).not.toContain('/duel?');
  });
  it.each([
    ['atks缺失', (u: Record<string, unknown>): unknown => delete u.atks],
    ['atks坏tuple', (u: Record<string, unknown>): unknown => (u.atks = [null])],
    ['缺主攻击', (u: Record<string, unknown>): unknown => (u.atks = [['步兵', 3]])],
    ['armc非数组', (u: Record<string, unknown>): unknown => (u.armc = null)],
    ['armc坏tuple', (u: Record<string, unknown>): unknown => (u.armc = [[null, 0]])],
    ['cls非数组', (u: Record<string, unknown>): unknown => (u.cls = null)],
    ['cls坏元素', (u: Record<string, unknown>): unknown => (u.cls = ['步兵'])],
    ['civs非数组', (u: Record<string, unknown>): unknown => (u.civs = null)],
    ['hp零', (u: Record<string, unknown>): unknown => (u.hp = 0)],
    ['spd零', (u: Record<string, unknown>): unknown => (u.spd = 0)],
    ['rof零', (u: Record<string, unknown>): unknown => (u.rof = 0)],
    ['atkNaN', (u: Record<string, unknown>): unknown => (u.atk = NaN)],
    ['rngNaN', (u: Record<string, unknown>): unknown => (u.rng = NaN)],
    ['accInfinity', (u: Record<string, unknown>): unknown => (u.acc = Infinity)],
    ['id错误', (u: Record<string, unknown>): unknown => (u.id = 492)],
  ] as const)('候选%s只阻断该项，无假0/URL，其余项仍可计算', (_name, change) => {
    const c = copy();
    change(c.core.unitById[4] as unknown as Record<string, unknown>);
    const presets = champiPresets(c, 188329);
    expect(presets[0]!.result.state).toBe('unverified');
    expect(presets[0]!.result).not.toHaveProperty('pkPath');
    expect(presets[0]!.result).not.toHaveProperty('result');
    expect(presets[1]!.result.state).toBe('ok');
  });
  it('无普通攻击或无攻击间隔造成不可算时阻断，目录零准确度走按每击命中估算', () => {
    const noAtk = copy();
    noAtk.core.unitById[4]!.atks = [];
    const noAtkRow = champiPresets(noAtk, 188329)[0]!.result;
    expect(noAtkRow.state).toBe('unverified');
    expect(noAtkRow).not.toHaveProperty('pkPath');

    const zeroRof = copy();
    zeroRof.core.unitById[4]!.rof = 0;
    const zeroRofRow = champiPresets(zeroRof, 188329)[0]!.result;
    expect(zeroRofRow.state).toBe('unverified');
    expect(zeroRofRow).not.toHaveProperty('pkPath');

    const zeroAcc = copy();
    zeroAcc.core.unitById[4]!.acc = 0;
    expect(champiPresets(zeroAcc, 188329)[0]!.result.state).toBe('ok');
  });
  it.each([
    ['blocks', (c: ChampiContext): unknown => ((c.trees.t as unknown as Record<string, unknown>).Franks = null)],
    ['block', (c: ChampiContext): unknown => ((c.trees.t.Franks as unknown[])[0] = null)],
    ['cell', (c: ChampiContext): unknown => ((c.trees.t.Franks![0]![3] as unknown[])[0] = null)],
    ['status', (c: ChampiContext): unknown => (c.trees.t.Franks![0]![3][0]![4] = 2)],
    ['techmeta', (c: ChampiContext): unknown => (c.core.techs[0]!.age = NaN)],
    ['techidentity', (c: ChampiContext): unknown => (c.core.techs[0]!.id = 999999)],
  ] as const)('坏%s来源在读取数组和模拟前安全停止', (_name, change) => {
    const c = copy();
    change(c);
    for (const preset of champiPresets(c, 188329)) expect(preset.result.state).toBe('unverified');
  });
  it('有效同源生命/护甲/攻击周期变化真实重算，不固定观察数值或胜者', () => {
    const c = copy();
    c.core.unitById[77]!.hp *= 2;
    c.core.unitById[77]!.ma += 2;
    c.core.unitById[77]!.rof *= 0.8;
    const row = ok(champiPresets(c, 188329)[1]!.result);
    const a = engine(c, 'Muisca', 2552, 3);
    const b = engine(c, 'Franks', 77, 3);
    expect(row.result).toEqual(duel(a.fighter, b.fighter));
    expect(row.result).not.toEqual(ok(champiPresets(data, 188329)[1]!.result).result);
  });
  it('移动速度传播到真实属性，但不宣称接触模型会因此追上', () => {
    const c = copy();
    c.core.unitById[2552]!.spd *= 2;
    const changed = ok(champiPresets(c, 188329)[1]!.result);
    const base = ok(champiPresets(data, 188329)[1]!.result);
    expect(changed.a.stats.spd).toBeCloseTo(base.a.stats.spd * 2);
    expect(changed.result).toEqual(base.result);
  });
  it('调用纯净、重复输入确定；无关说明文字不改变计算', () => {
    const c = copy();
    const before = JSON.stringify(c);
    const first = champiPresets(c, 188329);
    expect(champiPresets(c, 188329)).toEqual(first);
    expect(JSON.stringify(c)).toBe(before);
    c.core.unitById[2552]!.desc = '无关说明变更';
    const changed = ok(champiPresets(c, 188329)[1]!.result);
    expect(changed.result).toEqual(ok(first[1]!.result).result);
    expect(changed.a.stats).toEqual(ok(first[1]!.result).a.stats);
  });
});

describe('#657 中立可用性提取保持EARLY规则', () => {
  it.each([
    ['Armenians', 75, 1, false],
    ['Armenians', 75, 2, true],
    ['Armenians', 77, 2, true],
    ['Armenians', 567, 3, true],
    ['Khitans', 474, 3, true],
    ['Britons', 77, 2, false],
    ['Bohemians', 5, 3, true],
    ['Cumans', 1258, 2, true],
    ['Franks', 24, 2, false],
  ] as const)('%s/%s在时代%s保持既有可用性=%s', (civ, id, age, expected) => {
    expect(unitAvailable(data, civ, id, age)).toBe(expected);
  });
  it('单位/科技同数字ID不混淆，目录有文明但树禁用仍不可用', () => {
    expect(unitAvailable(data, 'Incas', 74, 2)).toBe(false);
    expect(techAvailable(data, 'Incas', 74, 2)).toBe(true);
    const c = copy();
    c.trees.t.Franks!.flatMap((block) => block[3]).find((cell) => cell[2] === 'u' && cell[3] === 4)![4] = 0;
    expect(c.core.unitById[4]!.civs).toContain('Franks');
    expect(unitAvailable(c, 'Franks', 4, 2)).toBe(false);
  });
});
