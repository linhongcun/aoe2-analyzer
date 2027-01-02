import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { damageSources } from '../../src/domain/damageBreakdown';
import { duel, fighterFrom } from '../../src/domain/duel';
import { TEAM_BONUSES } from '../../src/domain/effects';
import { allNumeric, applyEffects, isNumericSimTech, numericSimTechs, parseUnitPath, presetUpTo, simTechs, simulate, totalCost, unitPath, type SimStep } from '../../src/domain/simulator';
import { ctx, unit, units } from './helpers';

const full = (en: string, civ: string, team = new Set<number>()) => {
  const u = unit(en);
  return simulate(ctx, u, civ, 4, allNumeric(simTechs(ctx, u, civ)), team);
};
const unitById = (id: number) => units.find((u) => u.id === id)!;

describe('simulator', () => {
  it('Franks Paladin full tech = 192 HP / 18 atk / 5-7 armor', () => {
    const s = full('Paladin', 'Franks');
    expect(s.hp).toBe(192);
    expect(s.atk).toBe(18);
    expect(s.ma).toBe(5);
    expect(s.pa).toBe(7);
  });
  it('Britons Arbalester full tech: range 5+3+2+1(Yeomen)=11, atk 6+3+1=10, armor 3/4', () => {
    const s = full('Arbalester', 'Britons');
    expect(s.rng).toBe(11);
    expect(s.atk).toBe(10);
    expect(s.ma).toBe(3);
    expect(s.pa).toBe(4);
    expect(s.acc).toBe(90); // Britons 无拇指环
  });
  it('no techs selected = base stats (+ age civ bonus)', () => {
    const u = unit('Paladin');
    const s = simulate(ctx, u, 'Britons', 4, new Set(), new Set());
    expect([s.hp, s.atk, s.ma, s.pa]).toEqual([u.hp, u.atk, u.ma, u.pa]);
  });
  it('team bonus toggle (Franks: knight line LOS +2)', () => {
    const u = unit('Paladin');
    const i = TEAM_BONUSES.findIndex((x) => x[0] === 'Franks');
    expect(simulate(ctx, u, 'Britons', 4, new Set(), new Set([i])).los).toBe(u.los + 2);
  });
  it('cost totals', () => {
    const u = unit('Paladin'),
      av = simTechs(ctx, u, 'Franks');
    const { cost, time } = totalCost(av, allNumeric(av));
    expect(cost.Food).toBeGreaterThan(0);
    expect(time).toBeGreaterThan(0);
  });
  it('URL round-trip', () => {
    const p = unitPath(569, 'Franks', 4, [1, 2]);
    expect(p).toBe('/unit/569/Franks/4/1,2');
    expect(parseUnitPath(p)).toEqual({ id: 569, civ: 'Franks', age: 4, ids: [1, 2] });
    expect(parseUnitPath('/unit/569/Franks/4/1,2/0')).toEqual({ id: 569, civ: 'Franks', age: 4, ids: [1, 2] });
    expect(parseUnitPath('unit/569')).toEqual({ id: 569, civ: undefined, age: undefined, ids: [] });
  });
});

describe('#1517 方案 B1：逐时代自动升级先于同代常驻文明加成与科技乘数', () => {
  it('瞿折罗骆驼斥候（1755）封建/城堡/帝王满科技额外伤害、畜牧移速、对库曼 448 PK 与 trace 顺序', () => {
    const camelScout = unitById(1755);
    const avail = simTechs(ctx, camelScout, 'Gurjaras');
    const feudal = simulate(ctx, camelScout, 'Gurjaras', 2, presetUpTo(avail, 2, 'Gurjaras'), new Set());
    const castle = simulate(ctx, camelScout, 'Gurjaras', 3, presetUpTo(avail, 3, 'Gurjaras'), new Set());
    const impSel = allNumeric(avail);
    const imp = simulate(ctx, camelScout, 'Gurjaras', 4, impSel, new Set());

    expect(feudal.bonus['骑兵']).toBeCloseTo(4.8, 6);
    expect(feudal.bonus['船只']).toBeCloseTo(2.4, 6);
    expect(feudal.bonus['骆驼']).toBeCloseTo(2.4, 6);
    expect(feudal.spd).toBeCloseTo(1.45, 6);

    expect(castle.bonus['骑兵']).toBeCloseTo(5.328, 6);
    expect(castle.bonus['船只']).toBeCloseTo(2.664, 6);
    expect(castle.bonus['骆驼']).toBeCloseTo(2.664, 6);
    expect(castle.spd).toBeCloseTo(1.595, 6);
    expect(castle.spd.toFixed(2)).toBe('1.59');

    expect(imp.bonus['骑兵']).toBeCloseTo(5.5944, 6);
    expect(imp.bonus['船只']).toBeCloseTo(2.7972, 6);
    expect(imp.bonus['骆驼']).toBeCloseTo(2.7972, 6);
    expect(imp.spd).toBeCloseTo(1.595, 6);
    expect(imp.spd.toFixed(2)).toBe('1.59');

    // 帝王 1v1 PK 库曼斥候骑兵（448）：单击 9.5944，7 刀击杀
    const scout = unitById(448);
    const cumanScout = simulate(ctx, scout, 'Cumans', 4, allNumeric(simTechs(ctx, scout, 'Cumans')), new Set());
    const r = duel(fighterFrom(camelScout, imp), fighterFrom(scout, cumanScout));
    expect(r.ab.dmg).toBeCloseTo(9.5944, 6);
    expect(r.ab.hits).toBe(7);
    expect(r.winner).toBe('a');

    // trace 与 damageSources 顺序：时代自动规则位于瞿折罗 3 档乘数之前，且零空步、零重复步
    const rawSteps: SimStep[] = [];
    simulate(ctx, camelScout, 'Gurjaras', 4, impSel, new Set(), (step) => rawSteps.push(step));
    expect(rawSteps.filter((s) => s.source === '时代与单位特殊规则')).toHaveLength(1);
    const autoIdx = rawSteps.findIndex((s) => s.source === '时代与单位特殊规则');
    const civBonusIndices = rawSteps.flatMap((s, i) => (s.source.startsWith('文明加成：') ? [i] : []));
    expect(autoIdx).toBe(0);
    expect(civBonusIndices).toEqual([1, 2, 3]);

    const ds = damageSources(ctx, camelScout, 'Gurjaras', 4, impSel, new Set());
    expect(ds.sources[0]?.source).toBe('时代与单位特殊规则');
    expect(ds.sources[0]?.changes.find((c) => c.stat === '对骑兵加成')).toEqual({ stat: '对骑兵加成', before: 0, after: 4 });
    expect(ds.sources.slice(1, 4).map((s) => s.changes.find((c) => c.stat === '对骑兵加成')?.after)).toEqual([
      expect.closeTo(4.8, 6),
      expect.closeTo(5.328, 6),
      expect.closeTo(5.5944, 6),
    ]);
    expect(ds.sources.every((s) => s.changes.length > 0)).toBe(true);
    expect(ds.sources.filter((s) => s.source === '时代与单位特殊规则')).toHaveLength(1);
  });

  it('全站 50 国斥候骑兵（448）移速校准：47 国畜牧 1.705(1.70)、库曼三时代 1.6275/1.708875/1.79431875、条顿/维京 1.55', () => {
    const scout = unitById(448);
    expect(scout.civs).toHaveLength(50);

    const husbandryCivs: string[] = [];
    const noHusbandryNonCuman: string[] = [];
    for (const civ of scout.civs) {
      const avail = simTechs(ctx, scout, civ);
      const hasHusbandry = avail.some((x) => x.t.id === 39);
      if (civ === 'Cumans') {
        expect(hasHusbandry).toBe(false);
        const f = simulate(ctx, scout, 'Cumans', 2, presetUpTo(avail, 2, 'Cumans'), new Set());
        const c = simulate(ctx, scout, 'Cumans', 3, presetUpTo(avail, 3, 'Cumans'), new Set());
        const i = simulate(ctx, scout, 'Cumans', 4, allNumeric(avail), new Set());
        expect(f.spd).toBeCloseTo(1.6275, 8);
        expect(c.spd).toBeCloseTo(1.708875, 8);
        expect(i.spd).toBeCloseTo(1.79431875, 8);
        expect([f.spd.toFixed(2), c.spd.toFixed(2), i.spd.toFixed(2)]).toEqual(['1.63', '1.71', '1.79']);
      } else if (hasHusbandry) {
        husbandryCivs.push(civ);
        const c = simulate(ctx, scout, civ, 3, presetUpTo(avail, 3, civ), new Set());
        const i = simulate(ctx, scout, civ, 4, allNumeric(avail), new Set());
        expect(c.spd, `${civ} castle spd`).toBeCloseTo(1.705, 8);
        expect(i.spd, `${civ} imp spd`).toBeCloseTo(1.705, 8);
        expect(i.spd.toFixed(2), `${civ} imp toFixed(2)`).toBe('1.70');
      } else {
        noHusbandryNonCuman.push(civ);
        const i = simulate(ctx, scout, civ, 4, allNumeric(avail), new Set());
        expect(i.spd, `${civ} baseline spd`).toBeCloseTo(1.55, 8);
        expect(i.spd.toFixed(2), `${civ} baseline toFixed(2)`).toBe('1.55');
      }
    }
    expect(husbandryCivs).toHaveLength(47);
    expect(noHusbandryNonCuman.sort()).toEqual(['Teutons', 'Vikings']);
  });

  it('反例 1（防方案 A 逆年代序）：萨拉森运输船（545）黑暗/城堡/帝王 S.gar 保持 40 / 45 / 55，不畸变为 50 / 70', () => {
    const transport = unitById(545);
    expect(simulate(ctx, transport, 'Saracens', 1, new Set(), new Set()).gar).toBe(40);
    expect(simulate(ctx, transport, 'Saracens', 3, new Set(), new Set()).gar).toBe(45);
    expect(simulate(ctx, transport, 'Saracens', 4, new Set(), new Set()).gar).toBe(55);
    expect(simulate(ctx, transport, 'Britons', 1, new Set(), new Set()).gar).toBe(20);
    expect(simulate(ctx, transport, 'Britons', 3, new Set(), new Set()).gar).toBe(25);
    expect(simulate(ctx, transport, 'Britons', 4, new Set(), new Set()).gar).toBe(35);
  });

  it('反例 2（防方案 C 混入 simTechs）：蒙古 5 单位与魏 3 单位帝王满科技血量不变，萨拉森/法兰克/维京血统叠加不变', () => {
    const expectedHp: [string, number, number][] = [
      ['Mongols', 448, 78.536],
      ['Mongols', 546, 98.048],
      ['Mongols', 441, 117.56],
      ['Mongols', 1370, 98.048],
      ['Mongols', 1372, 124.064],
      ['Wei', 1952, 59.528],
      ['Wei', 1944, 97.99976],
      ['Wei', 1946, 136.99964],
      ['Saracens', 329, 145],
      ['Saracens', 330, 170],
      ['Franks', 38, 120],
      ['Franks', 283, 144],
      ['Franks', 569, 192],
      ['Vikings', 567, 84],
    ];
    for (const [civ, uid, hp] of expectedHp) {
      const u = unitById(uid);
      const s = simulate(ctx, u, civ, 4, allNumeric(simTechs(ctx, u, civ)), new Set());
      expect(s.hp, `${civ}/${uid}`).toBeCloseTo(hp, 5);
    }
  });
});

describe('Issue 1653 攻速精确间隔乘子 m 与展示字段 v 兼容', () => {
  it('关键攻速乘法与加法科技/加成无 1e-6 级微秒截断漂移', () => {
    const exact12: [string, string, number, number][] = [
      ['日本冠军剑士', 'Japanese', 567, 1.5],
      ['保加利亚马镫重骑', 'Bulgarians', 283, 1.35],
      ['保加利亚马镫翼骑', 'Bulgarians', 441, 1.425],
      ['保加利亚马镫精锐保加利亚骑兵', 'Bulgarians', 1255, 1.8],
      ['扳指劲弩手', 'Japanese', 492, 1.7],
      ['埃塞扳指劲弩手', 'Ethiopians', 492, 1.445],
      ['蒙古扳指精锐突骑', 'Mongols', 561, 1.428],
    ];
    for (const [label, civ, uid, expectedRof] of exact12) {
      const u = unitById(uid);
      const s = simulate(ctx, u, civ, 4, allNumeric(simTechs(ctx, u, civ)), new Set());
      expect(Math.abs(s.rof - expectedRof), `${label} rof=${s.rof}`).toBeLessThan(1e-12);
    }

    const exact11: [string, string, number, number][] = [
      ['高丽神机箭火箭推车', 'Koreans', 1904, 5.15],
      ['高丽神机箭重型火箭推车', 'Koreans', 1907, 5.0],
    ];
    for (const [label, civ, uid, expectedRof] of exact11) {
      const u = unitById(uid);
      const s = simulate(ctx, u, civ, 4, allNumeric(simTechs(ctx, u, civ)), new Set());
      expect(Math.abs(s.rof - expectedRof), `${label} rof=${s.rof}`).toBeLessThan(1e-11);
    }
  });

  it('applyEffects 优先使用精确乘子 m，缺省 m 时无缝回退至 1 + v', () => {
    const base = {
      hp: 70,
      atk: 13,
      ma: 1,
      pa: 1,
      rng: 0,
      spd: 0.9,
      rof: 2,
      rofx: 1,
      acc: 100,
      los: 5,
      minr: 0,
      bt: 0,
      gar: 0,
      bdr: 0,
      regenPerMin: 0,
      barm: 0,
      ca: 0,
      bonus: {},
      armc: {},
    };
    const withM = { ...base, bonus: {}, armc: {} };
    applyEffects(withM, [{ s: 'rof', v: 0.333333, m: 0.75 }]);
    expect(Math.abs(withM.rof / withM.rofx - 1.5)).toBeLessThan(1e-15);

    const legacyV = { ...base, bonus: {}, armc: {} };
    applyEffects(legacyV, [{ s: 'rof', v: 0.25 }]);
    expect(legacyV.rofx).toBe(1.25);
    expect(legacyV.rof / legacyV.rofx).toBe(1.6);
  });
});

describe('SimTech discriminated union and numericSimTechs partition invariants', () => {
  it('partitions all 56 x 248 owned pairs cleanly with zero empty ef arrays', () => {
    let total = 0;
    let numericCount = 0;
    let textCount = 0;
    const emptyEf: string[] = [];
    for (const c of civs) {
      for (const u of units) {
        if (!u.civs.includes(c.en)) continue;
        const all = simTechs(ctx, u, c.en);
        const numeric = numericSimTechs(ctx, u, c.en);
        const text = all.filter((x) => !isNumericSimTech(x));
        total += all.length;
        numericCount += numeric.length;
        textCount += text.length;
        expect(numeric.length + text.length).toBe(all.length);
        const numIds = new Set(numeric.map((x) => x.t.id));
        expect(numIds.size).toBe(numeric.length);
        for (const item of numeric) {
          expect(Array.isArray(item.ef)).toBe(true);
          if (item.ef.length === 0) emptyEf.push(`${c.en}:u${u.id}:t${item.t.id}`);
        }
        for (const item of text) {
          expect(item.ef).toBeNull();
          expect(numIds.has(item.t.id)).toBe(false);
        }
      }
    }
    expect(emptyEf).toEqual([]);
    expect([numericCount, textCount, total]).toEqual([15269, 8882, 24151]);
  });

  it('keeps relic carriers free of text-only and Conscription leaks in numericSimTechs', () => {
    let instances = 0;
    for (const uid of [125, 775, 1811]) {
      const u = unitById(uid);
      for (const c of civs) {
        if (!u.civs.includes(c.en)) continue;
        instances++;
        const numeric = numericSimTechs(ctx, u, c.en);
        expect(numeric.every((x) => isNumericSimTech(x) && x.ef.length > 0)).toBe(true);
        expect(numeric.some((x) => x.t.id === 315)).toBe(false);
      }
    }
    expect(instances).toBe(58);
  });

  it('classifies Dravidians Wootz Steel (T832) across 15 units as numericSimTechs', () => {
    const matched = units
      .filter((u) => u.civs.includes('Dravidians') && numericSimTechs(ctx, u, 'Dravidians').some((x) => x.t.id === 832))
      .map((u) => u.id);
    expect(matched).toHaveLength(15);
  });

  it('keeps all 5 multi-projectile unique techs (12 pairs) text-only outside numericSimTechs', () => {
    const pairs: [string, number, number][] = [
      ['Shu', 1069, 4],
      ['Shu', 1069, 24],
      ['Shu', 1069, 492],
      ['Shu', 1069, 1948],
      ['Mayans', 485, 6],
      ['Mayans', 485, 7],
      ['Khmer', 623, 279],
      ['Khmer', 623, 542],
      ['Khmer', 623, 1120],
      ['Khmer', 623, 1122],
      ['Wu', 1081, 1942],
      ['Jurchens', 997, 1948],
    ];
    for (const [civ, tid, uid] of pairs) {
      const u = unitById(uid);
      const entry = simTechs(ctx, u, civ).find((x) => x.t.id === tid);
      expect(entry, `${civ}:t${tid}:u${uid}`).toBeDefined();
      expect(entry!.ef).toBeNull();
      expect(isNumericSimTech(entry!)).toBe(false);
      expect(numericSimTechs(ctx, u, civ).some((x) => x.t.id === tid)).toBe(false);
    }
  });
});

// Current-build #657 cases stay in every existing simulator consumer profile.
import './champi657Cases';
import './coreTrees657Cases';
