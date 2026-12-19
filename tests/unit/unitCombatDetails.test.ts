import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Route, Routes } from 'react-router-dom';
import { StaticRouter } from 'react-router-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { loadCore, loadTrees } from '../../src/data';
import { CORE } from '../../src/data/core';
import { effectKey, effectParts, techAffects } from '../../src/domain/affects';
import { damageByClass, damagePerHit, fighterFrom } from '../../src/domain/duel';
import { baseStats, simTechs, simulate } from '../../src/domain/simulator';
import type { Unit } from '../../src/domain/types';
import { CHARGE_ATTACK_DATA, chargeExample } from '../../src/features/techs/chargeAttack710';
import TechDetail from '../../src/features/techs/components/TechDetail';
import { techEffectText } from '../../src/features/techs/techEffectText';
import UnitDetail from '../../src/features/units/components/UnitDetail';
import SimPanel, { ArmorClasses, BonusTable, type SimPanelProps } from '../../src/shared/ui/sim/SimPanel';
import { SIM_CTX, TREES } from './helpers/coreContext';

const state = vi.hoisted(() => ({ core: null as typeof CORE | null, trees: null as typeof TREES | null }));
vi.mock('../../src/shared/utils/useCoreTrees', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/shared/utils/useCoreTrees')>();
  return {
    ...actual,
    useCoreTrees: () => ({ core: { data: state.core ?? CORE, error: false }, trees: { data: state.trees ?? TREES, error: false } }),
  };
});

beforeAll(async () => {
  await loadCore();
  await loadTrees();
});

const visible = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const renderUnit = (id: number) => renderToStaticMarkup(createElement(StaticRouter, { location: `/unit/${id}` }, createElement(UnitDetail)));
const counterRow = (html: string, pair = '358-38') => html.match(new RegExp(`<article[^>]*data-counter-pair="${pair}"[^>]*>([\\s\\S]*?)<\\/article>`))?.[1] ?? '';

function withUnits(changes: Record<number, Unit | undefined>, check: () => void) {
  const map = { ...CORE.unitById };
  for (const [id, v] of Object.entries(changes)) {
    if (v) map[Number(id)] = v;
    else delete map[Number(id)];
  }
  const seen = new Set<number>();
  const units: Unit[] = [];
  for (const u of CORE.units) {
    seen.add(u.id);
    if (!Object.hasOwn(changes, String(u.id))) units.push(u);
    else if (changes[u.id]) units.push(changes[u.id]!);
  }
  for (const [id, v] of Object.entries(changes)) if (v && !seen.has(Number(id))) units.push(v);
  state.core = { ...CORE, units, unitById: map };
  try {
    check();
  } finally {
    state.core = null;
  }
}

describe('单位克制类别贡献、护甲数值、负加成、溅射与巨投两态', () => {
  it('按时代类别加成对照（38/283/569/8/530）与单类负贡献/损坏数据隔离', () => {
    for (const [id, pairs] of [
      [38, [['358-38', '骑兵', 22], ['329-38', '骑兵', 9], ['359-283', '骑兵', 32], ['330-283', '骑兵', 18], ['359-569', '骑兵', 32], ['330-569', '骑兵', 18]]],
      [8, [['7-8', '弓手', 3], ['6-8', '弓手', 4], ['6-530', '弓手', 4]]],
    ] as const) {
      const html = renderUnit(id);
      for (const [pair, cat, val] of pairs) {
        const t = visible(counterRow(html, pair));
        expect(t).toContain(`${cat}攻击加成 ${val}`);
        expect(t).toContain(`该类别贡献 ${val}`);
      }
    }
    expect(renderUnit(280)).not.toContain('aria-label="按时代类别加成对照"');

    for (const [atk, arm, dmg] of [[0, 0, 0], [22, 30, 0], [-3, 0, -3], [-3, 4, -3], [-3, -4, 1], [0, -2, 2]] as const) {
      const a = structuredClone(CORE.unitById[358]!);
      const d = structuredClone(CORE.unitById[38]!);
      a.atks.find(([n]) => n === '骑兵')![1] = atk;
      d.armc.find(([n]) => n === '骑兵')![1] = arm;
      withUnits({ 358: a, 38: d }, () => expect(visible(counterRow(renderUnit(38)))).toContain(`该类别贡献 ${dmg}`));
    }
    const noCat = structuredClone(CORE.unitById[358]!);
    noCat.atks = noCat.atks.filter(([n]) => n !== '骑兵');
    withUnits({ 358: noCat }, () => expect(visible(counterRow(renderUnit(38)))).toContain('无该类加成'));
    const badTarget = structuredClone(CORE.unitById[283]!);
    (badTarget as unknown as Record<string, unknown>).armc = undefined;
    withUnits({ 359: { ...CORE.unitById[359]!, atks: [] }, 283: badTarget }, () => expect(visible(counterRow(renderUnit(38), '359-283'))).toContain('数据待确认'));
  });

  it('护甲类别保留零/负护甲、负攻击加成公式与同屏说明', () => {
    const renderArmor = (list: [string, number][]) => visible(renderToStaticMarkup(createElement(ArmorClasses, { list })));
    for (const id of [38, 8, 280, 331]) {
      const u = CORE.unitById[id]!;
      const txt = renderArmor(u.armc);
      for (const [n, v] of u.armc) expect(txt).toContain(`${n} ${v}`);
    }
    expect(renderArmor(CORE.unitById[827]!.armc)).toContain('骑射手 -1');
    expect(renderToStaticMarkup(createElement(ArmorClasses, { list: [['冲击步兵', 0]] }))).toContain('aria-label="冲击步兵 0（旧称：鹰战士类）"');
    expect([renderArmor([]), renderArmor([['类别999', 0]])].every((t) => /—$/.test(t))).toBe(true);

    const fighter = (id: number) => fighterFrom(CORE.unitById[id]!, baseStats(CORE.unitById[id]!));
    expect([fighter(38).attack['骑乘减伤'], damagePerHit(fighter(38), fighter(83)), damagePerHit(fighter(280), fighter(125))]).toEqual([-3, 10, 39]);
    expect(damageByClass(fighter(280), fighter(125))).toEqual(expect.arrayContaining([{ category: '近战', attack: 40, armor: 0, damage: 40 }, { category: '僧侣', attack: -1, armor: 0, damage: -1 }]));
    expect(damagePerHit({ attack: { 近战: 2, 骑乘减伤: -3 } }, { armor: { 近战: 0, 骑乘减伤: 0 } })).toBe(1);
    expect(visible(renderToStaticMarkup(createElement(BonusTable, { B: { 骑乘减伤: -3 } })))).toContain('max(min(0, 攻击), 攻击 − 护甲)');
    expect(visible(renderToStaticMarkup(createElement(BonusTable, { B: { 骑兵: 4 }, S: { 骑兵: 3 } })))).not.toContain('负攻击加成可能扣减伤害');
  });

  it('投石车溅射与空括号清理、巨投打包/展开两态展示', () => {
    for (const [id, radius, level] of [[280, '1', '周边单位'], [550, '1.25', '含树木'], [588, '1.5', '含树木']] as const) {
      const html = renderUnit(id);
      expect(html).toContain(`data-blast-field="radius">${radius}</strong>`);
      expect(html).toContain(level);
      expect(html).not.toContain('aria-label="溅射与最小射程"');
    }
    for (const [input, exp] of [['甲 () 乙', '甲 乙'], ['甲 （ ） 乙', '甲 乙'], ['甲 (大学)\n（修道院）  乙', '甲 (大学)\n（修道院）  乙'], ['甲 (） 乙', '甲 (） 乙']] as const) {
      withUnits({ 280: { ...CORE.unitById[280]!, desc: input } }, () => {
        const raw = renderUnit(280).match(/<p class="ud-desc">([\s\S]*?)<\/p>/)?.[1] ?? '';
        expect(raw.replace(/<br\s*\/?\s*>/g, '\n').replace(/<[^>]*>/g, '')).toBe(exp);
      });
    }

    const trebSection = visible(renderUnit(331).match(/<section[^>]*aria-label="打包与展开"[^>]*>([\s\S]*?)<\/section>/)?.[1] ?? '');
    for (const phrase of ['打包态', '移动速度 0.8', '穿刺护甲 8', '展开态', '攻击力 200', '射程 16', '最小射程 4', '攻击间隔 10s', '展开／打包耗时：待确认']) {
      expect(trebSection).toContain(phrase);
    }
    expect(renderUnit(1258)).not.toContain('aria-label="打包与展开"');
  });
});

describe('扳指精确间隔投影与罗马百夫长蓄力参数', () => {
  it('扳指按原始 v 投影、不并组近似值且 SimPanel 仅解释已选有 rof 的单位', () => {
    const t = CORE.techs.find((x) => x.en === 'Thumb Ring')!;
    const groups = techAffects(t, CORE.units, []);
    const rows = groups.flatMap((g) => g.rows);
    for (const [id, v] of [[24, 0.176471], [474, 0.111111], [39, 0.111116], [73, 0.25], [559, 0.250002]] as const) {
      const row = rows.find((r) => r.units.some((u) => u.id === id))!;
      expect(row.effect).toContain(`v:${v}`);
      expect(Number(row.effect.match(/攻击间隔约 ×([\d.]+)/)?.[1])).toBeCloseTo(1 / (1 + v), 5);
    }
    expect(rows.find((r) => r.units.some((u) => u.id === 39))).not.toBe(rows.find((r) => r.units.some((u) => u.id === 474)));
    expect([effectKey([{ s: 'rof', v: 0.176471 }]), effectParts([{ s: 'rof', v: 0.25 }])[0]?.text]).toEqual(['攻击速度 +18%', '攻击速度 +25%']);

    const makeProps = (id = 24, civ = 'Chinese', selected: number[] = [437]): SimPanelProps => {
      const u = CORE.unitById[id]!;
      const sel = new Set(selected);
      return {
        civs: u.civs, minAge: u.age, civ, age: 4, sel, cmp: '', avail: simTechs(SIM_CTX, u, civ), techById: CORE.techById,
        rows: [['rof', '攻击间隔', 'rof']], base: baseStats(u), cur: simulate(SIM_CTX, u, civ, 4, sel, new Set()),
        cmpStats: null, civNotes: [], teamBonuses: [], go: () => {}, setCmp: () => {},
      };
    };
    const renderNote = (p: SimPanelProps) =>
      renderToStaticMarkup(createElement(StaticRouter, { location: '/unit/24' }, createElement(SimPanel, p)))
        .match(/<p[^>]*data-t="thumb-ring-interval"[^>]*>([\s\S]*?)<\/p>/)?.[1];
    expect(visible(renderNote(makeProps()) ?? '')).toContain('v:0.176471');
    expect(renderNote(makeProps(24, 'Chinese', []))).toBeUndefined();
    expect(renderNote(makeProps(6, 'Chinese', [437]))).toBeUndefined();
    expect(visible(renderNote(makeProps(39, 'Mongols', [437])) ?? '')).toContain('v:0.111116');
  });

  it('罗马百夫长 884 蓄力参数读取、非法模式拒收与训练措辞适配', () => {
    expect(chargeExample(CHARGE_ATTACK_DATA, 283, CORE.unitById, CORE.techById, TREES)).toMatchObject({
      before: { max_charge: 0 }, after: { max_charge: 5, recharge_rate: 0.25 }, seconds: 20,
    });
    const zeroRate = structuredClone(CHARGE_ATTACK_DATA);
    zeroRate.examples[0]!.after.recharge_rate = 0;
    expect(chargeExample(zeroRate, 283, CORE.unitById, CORE.techById, TREES)?.seconds).toBeNull();
    const badMode = structuredClone(CHARGE_ATTACK_DATA);
    badMode.examples[0]!.after.charge_event = 0;
    expect([chargeExample(badMode, 283, CORE.unitById, CORE.techById, TREES), chargeExample(CHARGE_ATTACK_DATA, 569, CORE.unitById, CORE.techById, TREES)]).toEqual([null, null]);
    expect([techEffectText(884, '建造速度 +50% / 建造时间 -33.33%'), techEffectText(437, '建造速度 +50%')]).toEqual(['训练速度 +50% / 训练时间 -33.33%', '建造速度 +50%']);

    const tech884 = renderToStaticMarkup(createElement(StaticRouter, { location: '/tech/884' }, createElement(Routes, null, createElement(Route, { path: '/tech/:id', element: createElement(TechDetail) }))));
    expect(tech884).toContain('aria-label="攻击类蓄力参数"');
    expect(visible(tech884)).toContain('+50% 训练速度');
  });
});
