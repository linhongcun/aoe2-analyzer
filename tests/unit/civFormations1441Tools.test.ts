import { describe, expect, it } from 'vitest';
import { loadCore, loadTrees } from '../../src/data';
import { civFormationContent } from '../../src/data/civFormations';
import { ARMY_RES, evaluateArmyCost } from '../../src/domain/armyCost';
import { calculateProduction, decodeProduction } from '../../src/domain/production';
import { decodeArmyCost } from '../../src/features/production/armyCostCodec';

type TargetCiv = 'Berbers' | 'Burgundians' | 'Cumans' | 'Khmer' | 'Saracens';

const byCiv = (civ: string) => civFormationContent.find((entry) => entry.civ === civ)!;
const route = (civ: string, id: string) => byCiv(civ).routes.find((entry) => entry.id === id)!;

const PRODUCTION_CASES: readonly (readonly [TargetCiv, string, string, number, boolean, boolean])[] = [
  [
    'Berbers',
    'berbers-hussar-camel-archer',
    '持续生产 · 折价翼骑兵（马厩 4 座）＋精锐骆驼射手（城堡 2 座）· 50 名村民（含 182 与征招，无土堡）',
    50,
    true,
    false,
  ],
  [
    'Berbers',
    'berbers-hussar-camel-archer',
    '持续生产 · 折价翼骑兵（马厩 4 座）＋精锐骆驼射手（城堡 2 座）· 56 名村民（含 182、征招与土堡 578 估算提示）',
    56,
    true,
    false,
  ],
  [
    'Berbers',
    'berbers-camel-genitour-zero-castle',
    '持续生产 · 零城堡 折价重装骆驼兵（马厩 3 座）＋精锐标枪骑兵（靶场 3 座）· 48 名村民（含 182，无征招）',
    48,
    false,
    true,
  ],
  [
    'Berbers',
    'berbers-camel-genitour-zero-castle',
    '持续生产 · 零城堡 折价重装骑士（马厩 3 座）＋精锐标枪骑兵（靶场 3 座）· 44 名村民（含 182，无征招）',
    44,
    false,
    true,
  ],

  [
    'Burgundians',
    'burgundians-paladin-handcannon-bbc',
    '持续生产 · 游侠（马厩 3 座）＋火枪手（靶场 3 座）＋手推炮（攻城武器厂 1 座）· 81 名村民（全采集含 182 与征招）',
    81,
    true,
    false,
  ],
  [
    'Burgundians',
    'burgundians-paladin-handcannon-bbc',
    '持续生产 · 零城堡 游侠（马厩 3 座）＋火枪手（靶场 3 座）＋手推炮（攻城武器厂 1 座）· 65 名村民（含 182，无征招）',
    65,
    false,
    true,
  ],
  [
    'Burgundians',
    'burgundians-halberdier-handcannon-bbc',
    '持续生产 · 长戟兵（兵营 4 座）＋火枪手（靶场 4 座）＋手推炮（攻城武器厂 1 座）· 79 名村民（含 182 与征招）',
    79,
    true,
    false,
  ],
  [
    'Burgundians',
    'burgundians-halberdier-handcannon-bbc',
    '持续生产 · 零城堡 长戟兵（兵营 4 座）＋火枪手（靶场 4 座）＋手推炮（攻城武器厂 1 座）· 64 名村民（含 182，无征招）',
    64,
    false,
    true,
  ],
  [
    'Burgundians',
    'burgundians-halberdier-handcannon-bbc',
    '持续生产 · 弗拉芒民兵（兵营 4 座）＋火枪手（靶场 4 座）＋手推炮（攻城武器厂 1 座）· 99 名村民（含 182 与征招，无 755）',
    99,
    true,
    false,
  ],
  [
    'Burgundians',
    'burgundians-halberdier-handcannon-bbc',
    '持续生产 · 零城堡 弗拉芒民兵（兵营 4 座）＋火枪手（靶场 4 座）＋手推炮（攻城武器厂 1 座）· 79 名村民（含 182，无征招无 755）',
    79,
    false,
    true,
  ],

  ['Cumans', 'cumans-hussar-kipchak', '持续生产 · 翼骑兵（马厩 4 座）＋精锐钦察（城堡 2 座）· 84 名村民（含 182、征招与大草原畜牧 689）', 84, true, false],
  ['Cumans', 'cumans-hussar-kipchak', '持续生产 · 翼骑兵（马厩 4 座）＋精锐钦察（城堡 2 座）· 56 名村民（含 182 与征招，未研 689）', 56, true, false],
  ['Cumans', 'cumans-hussar-kipchak', '持续生产 · 零城堡 翼骑兵（马厩 4 座）＋重装骑射手（靶场 4 座）· 52 名村民（含 182，无征招无 689）', 52, false, true],
  ['Cumans', 'cumans-paladin-skirmisher', '持续生产 · 游侠（马厩 3 座）＋精锐掷矛手（靶场 3 座）· 62 名村民（含 182 与征招）', 62, true, false],
  ['Cumans', 'cumans-paladin-skirmisher', '持续生产 · 零城堡 游侠（马厩 3 座）＋精锐掷矛手（靶场 3 座）· 47 名村民（含 182，无征招）', 47, false, true],
  [
    'Cumans',
    'cumans-paladin-skirmisher',
    '持续生产 · 零城堡 精锐草原枪兵（马厩 4 座）＋精锐掷矛手（靶场 3 座）· 64 名村民（含 182，无征招无 689）',
    64,
    false,
    true,
  ],

  [
    'Khmer',
    'khmer-hussar-heavy-scorpion',
    '持续生产 · 翼骑兵（马厩 4 座）＋重型弩炮（攻城武器厂 4 座）· 75 名村民（含 182 与征招，农田免回仓告警）',
    75,
    true,
    false,
  ],
  [
    'Khmer',
    'khmer-hussar-heavy-scorpion',
    '持续生产 · 零城堡 翼骑兵（马厩 4 座）＋重型弩炮（攻城武器厂 4 座）· 68 名村民（含 182，无征招，农田免回仓告警）',
    68,
    false,
    true,
  ],
  [
    'Khmer',
    'khmer-elephant-skirmisher',
    '持续生产 · 精锐象兵（马厩 4 座）＋精锐掷矛手（靶场 3 座）· 104 名村民（含 182 与征招，农田免回仓告警）',
    104,
    true,
    false,
  ],
  [
    'Khmer',
    'khmer-elephant-skirmisher',
    '持续生产 · 零城堡 精锐象兵（马厩 4 座）＋精锐掷矛手（靶场 3 座）· 79 名村民（含 182，无征招，农田免回仓告警）',
    79,
    false,
    true,
  ],

  ['Saracens', 'saracens-hussar-mameluke', '持续生产 · 翼骑兵（马厩 4 座）＋精锐马穆鲁克（城堡 2 座）· 64 名村民（含 182 与征招）', 64, true, false],
  [
    'Saracens',
    'saracens-hussar-arbalester-zero-castle',
    '持续生产 · 零城堡 翼骑兵（马厩 4 座）＋劲弩手（靶场 4 座）· 46 名村民（含 182，无征招）',
    46,
    false,
    true,
  ],
  [
    'Saracens',
    'saracens-hussar-arbalester-zero-castle',
    '持续生产 · 零城堡 翼骑兵（马厩 4 座）＋重装骑射手（靶场 4 座）· 52 名村民（含 182，无征招）',
    52,
    false,
    true,
  ],
  [
    'Saracens',
    'saracens-hussar-arbalester-zero-castle',
    '持续生产 · 零城堡 重装骆驼兵（马厩 3 座）＋劲弩手（靶场 4 座）· 58 名村民（含 182，无征招）',
    58,
    false,
    true,
  ],
];

type ArmyCase = readonly [
  civ: TargetCiv,
  routeId: string,
  label: string,
  cost: readonly [Food: number, Wood: number, Gold: number, Stone: number],
  sum: number,
  zeroCastle: boolean,
];

const ARMY_COST_CASES: readonly ArmyCase[] = [
  [
    'Berbers',
    'berbers-hussar-camel-archer',
    '研究账本 · 翼骑兵＋精锐骆驼射手基础净额（含弹道学 93，不含土堡与马格里布骆驼，合计 8665）',
    [4045, 1550, 3070, 0],
    8665,
    false,
  ],
  [
    'Berbers',
    'berbers-hussar-camel-archer',
    '研究账本 · 翼骑兵＋精锐骆驼射手＋马格里布骆驼 579（含弹道学 93，合法计入合计 9665）',
    [4745, 1550, 3370, 0],
    9665,
    false,
  ],
  [
    'Berbers',
    'berbers-camel-genitour-zero-castle',
    '研究账本 · 零城堡 重装骆驼兵＋精锐标枪骑兵（含弹道学 93，零城堡科技，合计 7500）',
    [4220, 1000, 2280, 0],
    7500,
    true,
  ],

  [
    'Burgundians',
    'burgundians-paladin-handcannon-bbc',
    '研究账本 · 游侠＋火枪手＋手推炮（马厩半价自动计入，不含抗招降，合计 4390）',
    [2820, 0, 1570, 0],
    4390,
    true,
  ],
  [
    'Burgundians',
    'burgundians-paladin-handcannon-bbc',
    '研究账本 · 精锐马上轻装兵＋火枪手＋手推炮（马厩半价自动计入，不含抗招降，合计 4865）',
    [3020, 0, 1845, 0],
    4865,
    false,
  ],
  ['Burgundians', 'burgundians-halberdier-handcannon-bbc', '研究账本 · 长戟兵＋火枪手＋手推炮（不含抗招降，合计 4090）', [2430, 0, 1660, 0], 4090, true],
  [
    'Burgundians',
    'burgundians-halberdier-handcannon-bbc',
    '研究账本 · 弗拉芒民兵＋火枪手＋手推炮（免 755 门控，不含抗招降，合计 2940）',
    [1970, 0, 970, 0],
    2940,
    true,
  ],

  ['Cumans', 'cumans-hussar-kipchak', '研究账本 · 翼骑兵＋精锐钦察（含弹道学 93，不含 689 目录价 500，合计 9065）', [4895, 1550, 2620, 0], 9065, false],
  ['Cumans', 'cumans-hussar-kipchak', '研究账本 · 零城堡 翼骑兵＋重装骑射手（含弹道学 93，零城堡科技，合计 8365）', [4695, 550, 3120, 0], 8365, true],
  ['Cumans', 'cumans-paladin-skirmisher', '研究账本 · 游侠＋精锐掷矛手（含弹道学 93，零城堡科技，合计 8225）', [4545, 780, 2900, 0], 8225, true],
  ['Cumans', 'cumans-paladin-skirmisher', '研究账本 · 精锐草原枪兵＋精锐掷矛手（含弹道学 93，零城堡科技，合计 6725）', [3545, 780, 2400, 0], 6725, true],

  [
    'Khmer',
    'khmer-hussar-heavy-scorpion',
    '研究账本 · 翼骑兵＋重型弩炮基础净额（含弹道学 93 与攻城技师，不含 623，合计 7415）',
    [3945, 1650, 1820, 0],
    7415,
    true,
  ],
  [
    'Khmer',
    'khmer-hussar-heavy-scorpion',
    '研究账本 · 翼骑兵＋重型弩炮＋双箭弩 623（含弹道学 93 与攻城技师，合法计入合计 8515）',
    [4645, 1650, 2220, 0],
    8515,
    false,
  ],
  ['Khmer', 'khmer-elephant-skirmisher', '研究账本 · 精锐象兵＋精锐掷矛手（含弹道学 93 与獠牙剑 622，合计 8225）', [4195, 830, 3200, 0], 8225, false],

  ['Saracens', 'saracens-hussar-mameluke', '研究账本 · 翼骑兵＋精锐马穆鲁克基础净额（不含抗招降与穆斯林诊所，合计 4890）', [2945, 0, 1945, 0], 4890, false],
  [
    'Saracens',
    'saracens-hussar-mameluke',
    '研究账本 · 翼骑兵＋精锐马穆鲁克＋巨型投石机＋配重块 454（含攻城技师，合计 7140）',
    [4095, 600, 2445, 0],
    7140,
    false,
  ],
  [
    'Saracens',
    'saracens-hussar-mameluke',
    '研究账本 · 翼骑兵＋精锐马穆鲁克＋重型投石车＋配重块 454（含攻城技师，合计 10890）',
    [6345, 600, 3945, 0],
    10890,
    false,
  ],
  [
    'Saracens',
    'saracens-hussar-arbalester-zero-castle',
    '研究账本 · 零城堡 翼骑兵＋劲弩手（含弹道学 93，零城堡科技，合计 8240）',
    [4670, 550, 3020, 0],
    8240,
    true,
  ],
  [
    'Saracens',
    'saracens-hussar-arbalester-zero-castle',
    '研究账本 · 零城堡 翼骑兵＋重装骑射手（含弹道学 93 与帕提亚 436，零城堡科技，合计 9015）',
    [5145, 550, 3320, 0],
    9015,
    true,
  ],
];

describe('Issue 1441 骑兵与机动五国持续生产与研究账本领域回归', () => {
  it('全部 24 条持续生产（含 182）与 19 条研究账本链接、零城堡隔离、告警、周期与五项反事实 invalid 边界全通过', async () => {
    const [core, trees] = await Promise.all([loadCore(), loadTrees()]);

    const totalFiveCivLinks = (['Berbers', 'Burgundians', 'Cumans', 'Khmer', 'Saracens'] as const).reduce(
      (sum, civ) => sum + byCiv(civ).routes.reduce((s, r) => s + (r.evidence.links?.length ?? 0), 0),
      0,
    );
    expect(totalFiveCivLinks).toBe(137);

    expect(PRODUCTION_CASES).toHaveLength(24);
    for (const [civ, routeId, label, expectedVils, expect315, zeroCastle] of PRODUCTION_CASES) {
      const link = route(civ, routeId).evidence.links?.find((item) => item.label === label);
      expect(link, `${civ}/${routeId} missing ${label}`).toBeDefined();
      const [hashPath, query = ''] = new URL(link!.href).hash.split('?');
      expect(hashPath, label).toBe('#/production');
      const decoded = decodeProduction(`?${query}`);
      expect(decoded.errors, label).toEqual([]);
      expect(decoded.config.civ, label).toBe(civ);
      expect(decoded.config.techs, `${label} must include Gold Shaft Mining 182`).toContain(182);
      expect(decoded.config.techs.includes(315), `${label} Conscription 315`).toBe(expect315);
      if (zeroCastle) {
        for (const tid of decoded.config.techs) {
          expect(core.techById[tid]?.b, `${label} zero castle excludes castle tech ${tid}`).not.toBe(82);
        }
      }
      if (civ === 'Burgundians') {
        expect(decoded.config.techs, `${label} excludes Flemish Revolution 755`).not.toContain(755);
      }
      const res = calculateProduction({ core, trees }, decoded.config);
      expect(res.errors, label).toEqual([]);
      expect(res.total, label).toBe(expectedVils);

      if (label.includes('土堡 578')) {
        expect(
          res.warnings.some((w) => w.includes('土堡') && w.includes('估算')),
          `${label} Kasbah warning`,
        ).toBe(true);
        expect(res.lines.find((l) => l.unit.id === 1009)?.seconds).toBeCloseTo(15.04, 2);
      } else if (civ === 'Berbers' && routeId === 'berbers-hussar-camel-archer') {
        expect(res.lines.find((l) => l.unit.id === 1009)?.seconds).toBeCloseTo(18.8, 2);
      }
      if (label.includes('大草原畜牧 689')) {
        expect(res.lines.find((l) => l.unit.id === 441)?.seconds).toBeCloseTo(11.28, 2);
        expect(res.lines.find((l) => l.unit.id === 1233)?.seconds).toBeCloseTo(15.04, 2);
      } else if (civ === 'Cumans' && label.includes('未研 689')) {
        expect(res.lines.find((l) => l.unit.id === 441)?.seconds).toBeCloseTo(22.56, 2);
        expect(res.lines.find((l) => l.unit.id === 1233)?.seconds).toBeCloseTo(15.04, 2);
      }
      if (civ === 'Burgundians' && label.includes('弗拉芒民兵')) {
        expect(res.lines.find((l) => l.unit.id === 1699)?.seconds).toBeCloseTo(expect315 ? 10.53 : 14.0, 2);
      }
      if (civ === 'Khmer') {
        expect(
          res.warnings.some((w) => w.includes('农民不需要磨坊或城镇中心就可以存放食物')),
          `${label} Khmer farm warning`,
        ).toBe(true);
      }
    }

    // 补充单测核验库曼 689 单开与叠加 315 的翼骑 441 / 草原枪 1372 周期
    const cumOnly689 = calculateProduction(
      { core, trees },
      {
        civ: 'Cumans',
        age: 4,
        walk: 3,
        farm: 1,
        techs: [689],
        rows: [
          { unit: 441, building: 101, count: '1' },
          { unit: 1372, building: 101, count: '1' },
        ],
      },
    );
    expect(cumOnly689.lines[0]?.seconds).toBeCloseTo(15.0, 2);
    expect(cumOnly689.lines[1]?.seconds).toBeCloseTo(10.0, 2);
    const cumBoth = calculateProduction(
      { core, trees },
      { civ: 'Cumans', age: 4, walk: 3, farm: 1, techs: [315, 689], rows: [{ unit: 1372, building: 101, count: '1' }] },
    );
    expect(cumBoth.lines[0]?.seconds).toBeCloseTo(7.52, 2);

    expect(ARMY_COST_CASES).toHaveLength(19);
    for (const [civ, routeId, label, [Food, Wood, Gold, Stone], expectedSum, zeroCastle] of ARMY_COST_CASES) {
      const link = route(civ, routeId).evidence.links?.find((item) => item.label === label);
      expect(link, `${civ}/${routeId} missing ${label}`).toBeDefined();
      const [hashPath, query = ''] = new URL(link!.href).hash.split('?');
      expect(hashPath, label).toBe('#/production');
      const decoded = decodeArmyCost(`?${query}`);
      expect(decoded.errors, label).toEqual([]);
      expect(decoded.dataChanged, label).toBe(false);
      expect(decoded.config, label).not.toBeNull();
      expect(decoded.config!.civ, label).toBe(civ);

      for (const excluded of ['t:315', 't:45', 't:46', 't:439', 't:101', 't:102', 't:103']) {
        expect(decoded.config!.targets, `${label} excludes ${excluded}`).not.toContain(excluded);
      }
      if (zeroCastle) {
        for (const target of decoded.config!.targets) {
          const tid = Number(target.slice(2));
          expect(core.techById[tid]?.b, `${label} zero castle excludes castle tech ${tid}`).not.toBe(82);
        }
      }
      if (label.includes('弗拉芒民兵')) {
        expect(decoded.config!.targets, `${label} excludes t:755`).not.toContain('t:755');
      }

      const evaluated = evaluateArmyCost({ core, trees }, decoded.config!);
      expect(evaluated.blocked, label).toEqual([]);
      expect(evaluated.partial, label).toBe(false);
      const actual = {
        Food: evaluated.researchTotal.Food ?? 0,
        Wood: evaluated.researchTotal.Wood ?? 0,
        Gold: evaluated.researchTotal.Gold ?? 0,
        Stone: evaluated.researchTotal.Stone ?? 0,
      };
      expect(actual, label).toEqual({ Food, Wood, Gold, Stone });
      expect(
        ARMY_RES.reduce((acc, r) => acc + (actual[r] ?? 0), 0),
        label,
      ).toBe(expectedSum);

      if (label.includes('马格里布骆驼 579')) {
        expect(evaluated.ledger.find((e) => e.id === 579)).toMatchObject({ status: 'planned', cost: { Food: 700, Gold: 300 } });
      }
      if (label.includes('双箭弩 623')) {
        expect(evaluated.ledger.find((e) => e.id === 623)).toMatchObject({ status: 'planned', cost: { Food: 700, Gold: 400 } });
      }
      if (label.includes('配重块 454')) {
        expect(evaluated.ledger.find((e) => e.id === 454)).toMatchObject({ status: 'planned', cost: { Food: 650, Gold: 500 } });
      }
    }

    // 五项反事实核验：非属性类独科在现行研究账本引擎均报 partial/invalid，严禁写入 actargets
    const counterfactuals: readonly (readonly [TargetCiv, string, string, number])[] = [
      ['Berbers', 'berbers-hussar-camel-archer', '8665', 578],
      ['Burgundians', 'burgundians-halberdier-handcannon-bbc', '2940', 755],
      ['Burgundians', 'burgundians-paladin-handcannon-bbc', '4390', 754],
      ['Cumans', 'cumans-hussar-kipchak', '9065', 689],
      ['Saracens', 'saracens-hussar-mameluke', '4890', 28],
    ];
    for (const [civ, routeId, sumHint, invalidTid] of counterfactuals) {
      const link = route(civ, routeId).evidence.links!.find((l) => l.label.includes(sumHint))!;
      const cfg = decodeArmyCost(`?${new URL(link.href).hash.split('?')[1]}`).config!;
      const res = evaluateArmyCost({ core, trees }, { ...cfg, targets: [...cfg.targets, `t:${invalidTid}`] });
      expect(res.partial, `${civ} + t:${invalidTid} partial`).toBe(true);
      expect(res.ledger.find((e) => e.id === invalidTid)?.status, `${civ} + t:${invalidTid} invalid`).toBe('invalid');
    }
  });
});
