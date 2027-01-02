import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Route, Routes } from 'react-router-dom';
import { StaticRouter } from 'react-router-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { loadCore, loadTrees } from '../../src/data';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { decodeBlastAttackLevel } from '../../src/domain/unitBlast';
import { effectKey, effectParts, techAffects } from '../../src/domain/affects';
import { damageByClass, damagePerHit, fighterFrom } from '../../src/domain/duel';
import { baseStats, simTechs, simulate } from '../../src/domain/simulator';
import type { Unit } from '../../src/domain/types';
import { CHARGE_ATTACK_DATA, chargeExample } from '../../src/features/techs/chargeAttack710';
import TechDetail from '../../src/features/techs/components/TechDetail';
import { techEffectText } from '../../src/features/techs/techEffectText';
import UnitDetail from '../../src/features/units/components/UnitDetail';
import SimPanel, { ArmorClasses, BonusTable, type SimPanelProps } from '../../src/shared/ui/sim/SimPanel';
import { DATA_SOURCES } from '../../src/shared/utils/dataInfo';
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
const plainText = (html: string) => html.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
const renderUnit = (id: number) => renderToStaticMarkup(createElement(StaticRouter, { location: `/unit/${id}` }, createElement(UnitDetail)));
const counterSection = (html: string) => html.match(/<section[^>]*aria-label="按时代类别加成对照"[^>]*>([\s\S]*?)<\/section>/)?.[1] ?? '';

function counterBlock(html: string, pair = '358-38'): string {
  const sec = counterSection(html);
  const escaped = pair.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const openRe = new RegExp(`<div\\b[^>]*data-pairs="(?:[^"]*\\s)?${escaped}(?:\\s[^"]*)?"[^>]*>`, 'g');
  const match = openRe.exec(sec);
  if (!match) return '';
  let depth = 1;
  const tagRe = /<\/?div\b[^>]*>/g;
  tagRe.lastIndex = openRe.lastIndex;
  let tag: RegExpExecArray | null;
  while ((tag = tagRe.exec(sec)) !== null) {
    depth += tag[0].startsWith('</') ? -1 : 1;
    if (depth === 0) return sec.slice(match.index, tagRe.lastIndex);
  }
  return '';
}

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
  it('按时代类别加成对照（38/283/569/8/530）：合并拆分、全零/非零分层与异常降级', () => {
    const zeroNote = '各目标类别护甲均为 0，最终类别贡献等于攻击加成。';
    for (const [id, currentName] of [[38, '骑士'], [283, '重装骑士'], [569, '游侠']] as const) {
      const html = renderUnit(id);
      const sec = counterSection(html);
      const text = plainText(sec);
      expect(sec).toContain('<caption class="sr-only">攻方兵种线对各时代目标的骑兵类加成贡献</caption>');
      expect(sec).toContain('aria-describedby="');
      expect(sec.match(/<th[^>]*scope="col"/g)).toHaveLength(3);
      expect(sec.match(/<th[^>]*scope="row"/g)).toHaveLength(2);
      expect(sec).toContain(`ud-ac-target-current">${currentName}<span class="sr-only">（当前页）</span>`);
      expect(sec.match(/两者相同/g)).toHaveLength(1);
      expect(sec.match(/各目标类别护甲均为/g)).toHaveLength(1);
      expect(text).toContain(zeroNote);
      expect(text).toContain('常规目录固定基础值不含科技、文明及团队加成，仅列骑兵类加成贡献，不代表单次总伤害或胜负，特殊形态未列，实际可用性与升级见科技树。');
      expect(text).toContain(`来源：aoe2techtree 目录攻击加成与护甲类别，DE ${DATA_SOURCES.patch.build}`);
      expect(sec).toContain('href="/about-data"');
      expect(sec).not.toContain('<dl class="ud-ac-detail">');
      for (const [pair, val] of [['358-38', '+22'], ['329-38', '+9'], ['359-283', '+32'], ['330-283', '+18'], ['359-569', '+32'], ['330-569', '+18']] as const) {
        expect(visible(counterBlock(html, pair))).toContain(val);
      }
    }

    for (const [id, currentName] of [[8, '长弓兵'], [530, '精锐长弓兵']] as const) {
      const html = renderUnit(id);
      const sec = counterSection(html);
      const text = plainText(sec);
      expect(sec).toContain('<caption class="sr-only">攻方兵种线对各时代目标的弓手类加成贡献</caption>');
      expect(sec.match(/<th[^>]*scope="row"/g)).toHaveLength(1);
      expect(sec).toContain(`ud-ac-target-current">${currentName}<span class="sr-only">（当前页）</span>`);
      expect(sec).not.toContain('两者相同');
      expect(sec.match(/各目标类别护甲均为/g)).toHaveLength(1);
      expect(text).toContain('常规目录固定基础值不含科技、文明及团队加成，仅列弓手类加成贡献，不代表单次总伤害或胜负，特殊形态未列，实际可用性与升级见科技树。');
      expect(sec).not.toContain('<dl class="ud-ac-detail">');
      expect(visible(counterBlock(html, '7-8'))).toContain('封建形态沿用');
      expect(visible(counterBlock(html, '7-8'))).toContain('+3');
      expect(visible(counterBlock(html, '6-8'))).toContain('+4');
      expect(visible(counterBlock(html, '6-530'))).toContain('城堡形态沿用');
      expect(visible(counterBlock(html, '6-530'))).toContain('+4');
    }

    for (const id of [280, 40, 553, 1813, 4, 358]) {
      expect(renderUnit(id)).not.toContain('aria-label="按时代类别加成对照"');
    }

    // 保留原 6 组边界并补充 (22, 12, +10)
    for (const [atk, arm, dmg, expectedLabel, expectZeroNote] of [
      [0, 0, '0', '0', true],
      [22, 30, '0', '0', false],
      [-3, 0, '-3', '-3', true],
      [-3, 4, '-3', '-3', false],
      [-3, -4, '+1', '+1', false],
      [0, -2, '+2', '+2', false],
      [22, 12, '+10', '+10', false],
    ] as const) {
      const a = structuredClone(CORE.unitById[358]!);
      const d = structuredClone(CORE.unitById[38]!);
      a.atks.find(([n]) => n === '骑兵')![1] = atk;
      d.armc.find(([n]) => n === '骑兵')![1] = arm;
      withUnits({ 358: a, 38: d }, () => {
        const html = renderUnit(38);
        const sec = counterSection(html);
        const block = visible(counterBlock(html, '358-38'));
        expect(block).toContain(dmg);
        if (expectZeroNote) {
          expect(plainText(sec)).toContain(zeroNote);
          expect(sec).not.toContain('<dl class="ud-ac-detail">');
        } else {
          expect(plainText(sec)).not.toContain(zeroNote);
          expect(block).toContain(`攻击加成 ${atk}`);
          expect(block).toContain(`目标类别护甲 ${arm}`);
          expect(block).toContain(`最终贡献 ${expectedLabel}`);
        }
      });
    }

    // 目标数值分化（283 护甲 12、569 护甲 0）：两行均拆段，移除整列「两者相同」与全零说明
    const halberdier = structuredClone(CORE.unitById[359]!);
    halberdier.atks.find(([n]) => n === '骑兵')![1] = 22;
    const cavalier12 = structuredClone(CORE.unitById[283]!);
    cavalier12.armc.find(([n]) => n === '骑兵')![1] = 12;
    withUnits({ 359: halberdier, 283: cavalier12 }, () => {
      const html = renderUnit(569);
      const sec = counterSection(html);
      expect(sec).not.toContain('两者相同');
      expect(plainText(sec)).not.toContain(zeroNote);
      expect(plainText(counterBlock(html, '359-283'))).toContain('对重装骑士');
      expect(visible(counterBlock(html, '359-283'))).toContain('攻击加成 22 目标类别护甲 12 最终贡献 +10');
      expect(plainText(counterBlock(html, '359-569'))).toContain('对游侠（当前页）');
      expect(visible(counterBlock(html, '359-569'))).toContain('攻击加成 22 目标类别护甲 0 最终贡献 +22');
      expect(plainText(counterBlock(html, '330-283'))).toContain('对重装骑士');
      expect(visible(counterBlock(html, '330-283'))).toContain('攻击加成 18 目标类别护甲 12 最终贡献 +6');
      expect(plainText(counterBlock(html, '330-569'))).toContain('对游侠（当前页）');
      expect(visible(counterBlock(html, '330-569'))).toContain('攻击加成 18 目标类别护甲 0 最终贡献 +18');
    });

    // 同列中一行分化时，仍同状态的另一行保持合并并标全目标
    const camelNoBonus = structuredClone(CORE.unitById[330]!);
    camelNoBonus.atks = camelNoBonus.atks.filter(([n]) => n !== '骑兵');
    withUnits({ 359: halberdier, 283: cavalier12, 330: camelNoBonus }, () => {
      const html = renderUnit(569);
      expect(counterSection(html)).not.toContain('两者相同');
      expect(plainText(counterBlock(html, '359-283'))).toContain('对重装骑士');
      expect(plainText(counterBlock(html, '359-569'))).toContain('对游侠（当前页）');
      expect(plainText(counterBlock(html, '330-283'))).toContain('对重装骑士、游侠（当前页）');
      expect(visible(counterBlock(html, '330-283'))).toContain('无该类加成');
      expect(counterBlock(html, '330-283')).toBe(counterBlock(html, '330-569'));
    });

    // 最终值均为 0 但护甲不同仍须拆分
    const cav30 = structuredClone(CORE.unitById[283]!);
    cav30.armc.find(([n]) => n === '骑兵')![1] = 30;
    const pal25 = structuredClone(CORE.unitById[569]!);
    pal25.armc.find(([n]) => n === '骑兵')![1] = 25;
    withUnits({ 359: halberdier, 283: cav30, 569: pal25 }, () => {
      const html = renderUnit(569);
      expect(counterSection(html)).not.toContain('两者相同');
      expect(plainText(counterBlock(html, '359-283'))).toContain('对重装骑士');
      expect(visible(counterBlock(html, '359-283'))).toContain('攻击加成 22 目标类别护甲 30 最终贡献 0');
      expect(plainText(counterBlock(html, '359-569'))).toContain('对游侠（当前页）');
      expect(visible(counterBlock(html, '359-569'))).toContain('攻击加成 22 目标类别护甲 25 最终贡献 0');
    });

    // 状态分化与异常优先级
    const noCat = structuredClone(CORE.unitById[358]!);
    noCat.atks = noCat.atks.filter(([n]) => n !== '骑兵');
    withUnits({ 358: noCat }, () => {
      const html = renderUnit(38);
      expect(visible(counterBlock(html, '358-38'))).toContain('无该类加成');
      expect(plainText(counterSection(html))).not.toContain(zeroNote);
    });
    const noArmor = structuredClone(CORE.unitById[38]!);
    noArmor.armc = noArmor.armc.filter(([n]) => n !== '骑兵');
    withUnits({ 38: noArmor }, () => {
      expect(visible(counterBlock(renderUnit(38), '358-38'))).toContain('不匹配，不参与该类别伤害');
    });
    const badTarget = structuredClone(CORE.unitById[283]!);
    (badTarget as unknown as Record<string, unknown>).armc = undefined;
    withUnits({ 359: { ...CORE.unitById[359]!, atks: [] }, 283: badTarget }, () => {
      const html = renderUnit(38);
      expect(counterSection(html)).not.toContain('两者相同');
      expect(visible(counterBlock(html, '359-283'))).toContain('数据待确认');
      expect(visible(counterBlock(html, '359-569'))).toContain('无该类加成');
    });
    const dupCat = structuredClone(CORE.unitById[358]!);
    dupCat.atks = [...dupCat.atks, ['骑兵', 10]];
    withUnits({ 358: dupCat }, () => {
      expect(visible(counterBlock(renderUnit(38), '358-38'))).toContain('数据待确认');
    });
    withUnits({ 7: undefined, 530: undefined }, () => {
      const html = renderUnit(8);
      const block = counterBlock(html, '7-8');
      expect(visible(block)).toContain('攻方资料待确认');
      expect(visible(block)).toContain('数据待确认');
      expect(block).not.toContain('封建形态沿用');
      expect(block).not.toContain('<img');
      expect(visible(counterSection(html))).toContain('目标资料待确认');
    });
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

  it('issue 2759: 复合 blastAttackLevel 全位掩码解码、合成高位边界与主点/异速附加修道院 104 SSR', () => {
    const cases: Array<[number, { primary: string; modifiers: Array<{ kind: string; label: string }> }]> = [
      [6, { primary: '周边单位', modifiers: [{ kind: 'safe', label: '免友军误伤' }] }],
      [11, { primary: '周边单位', modifiers: [{ kind: 'friendly', label: '含友军误伤' }] }],
      [66, { primary: '周边单位', modifiers: [{ kind: 'decay', label: '随距离衰减' }] }],
      [130, { primary: '前向直线穿透', modifiers: [] }],
      [162, { primary: '前向扇形溅射', modifiers: [] }],
      [418, { primary: '前向扇形溅射', modifiers: [] }],
      [267, { primary: '周边单位', modifiers: [{ kind: 'friendly', label: '含友军误伤' }] }],
      [326, { primary: '周边单位', modifiers: [{ kind: 'safe', label: '免友军误伤' }, { kind: 'decay', label: '随距离衰减' }] }],
      [256, { primary: '范围溅射', modifiers: [] }],
      [12, { primary: '周边单位', modifiers: [{ kind: 'friendly', label: '含友军误伤' }] }],
    ];
    for (const [lvl, expected] of cases) expect(decodeBlastAttackLevel(lvl), String(lvl)).toEqual(expected);
    expect([decodeBlastAttackLevel(undefined), decodeBlastAttackLevel(-1), decodeBlastAttackLevel(1.5)]).toEqual([null, null, null]);

    const balUnits = CORE.units.filter((u) => (u.blastAttackLevel ?? 0) > 3);
    expect(balUnits).toHaveLength(11);
    for (const u of balUnits) {
      const html = renderUnit(u.id);
      const expected = decodeBlastAttackLevel(u.blastAttackLevel)!;
      expect(html, String(u.id)).toContain(`data-blast-field="level" data-blast-level="${u.blastAttackLevel}">${expected.primary}</span>`);
      for (const m of expected.modifiers) {
        expect(html, `${u.id}-${m.kind}`).toContain(`data-blast-field="modifier" data-blast-modifier="${m.kind}">${m.label}</span>`);
      }
      if (u.id === 1911) {
        expect(html).not.toContain('仅主目标');
        expect(html).not.toContain('免友军误伤');
        expect(html).toContain('data-blast="friendly-fire"');
      }
      if (u.id === 1747 || u.id === 1749 || u.id === 2582 || u.id === 2584) {
        expect(html).not.toContain('data-blast-field="level" data-blast-level="' + u.blastAttackLevel + '">周边单位');
        expect(visible(html)).not.toContain('33%');
      }
    }

    const renderPath = (loc: string) => renderToStaticMarkup(createElement(StaticRouter, { location: loc }, createElement(UnitDetail)));
    for (const [loc, needle] of [
      ['/unit/125?civ=Franks', 'rows=125%3A104%3A1'],
      ['/unit/125?civ=Armenians', 'rows=125%3A1806%3A1'],
      ['/unit/775', 'rows=775%3A104%3A1'],
      ['/unit/775?civ=Spanish', 'rows=775%3A104%3A1'],
    ] as const) {
      const html = renderPath(loc);
      expect(html, loc).toContain('data-t="unit-sustained-preview"');
      expect(html, loc).toContain(needle);
    }

    const normal2587 = renderPath('/unit/2587');
    expect(normal2587).toContain('data-t="ud-obtain-sites"');
    expect(normal2587).toContain('data-t="catalog-training-sites"');
    expect(normal2587).toContain('基础 24 秒');
    expect(normal2587).toContain('基础 18 秒');

    const origTimeAt = ECO.units[2587]!.timeAt;
    try {
      ECO.units[2587]!.timeAt = { 12: 24 };
      const missingHtml = renderPath('/unit/2587');
      expect(missingHtml).toContain('data-t="ud-obtain-sites"');
      expect(missingHtml).toContain('data-t="catalog-training-sites"');
      expect(missingHtml.match(/资料待核/g)).toHaveLength(2);
      expect(missingHtml).toContain('rows=2587%3A12%3A1');
      expect(missingHtml).not.toContain('rows=2587%3A104%3A1');
    } finally {
      ECO.units[2587]!.timeAt = origTimeAt;
    }
  });
});
