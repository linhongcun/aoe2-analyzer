import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SiegeRamGarrisonField } from '../../src/features/siege/SiegeRamGarrisonField';
import { SiegeResultCard } from '../../src/features/siege/SiegeResultCard';
import garrisonGeneral from '../../data/game/garrison_general.json';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import { buildingCanAttack } from '../../src/domain/buildingSim';
import { calculateGarrisonHealing, DEFAULT_HEALING_CONFIG, type HealingComparison } from '../../src/domain/garrisonHealing';
import { canStepQuantity, stepQuantity } from '../../src/domain/qtyStepper';
import { score, TIER, withSearchPy } from '../../src/domain/search';
import {
  calculateSiege,
  decodeSiege,
  encodeSiege,
  parseSiegeCountInput,
  SIEGE_COMPARE_IDS,
  SIEGE_MAX_COUNT,
  siegeUnitEntryVerified,
  type SiegeResult,
} from '../../src/domain/siege';
import {
  describeHealingIncomingSource,
  formatHealingSeconds,
  healingPausedHeadline,
  healingSharePolicy,
  healingTimeDelta,
} from '../../src/features/buildings/logic/healingDisplay';
import {
  describeSiegeIncomingSource,
  formatSiegeSeconds,
  resolveSiegeInterval,
  siegeBarPercent,
  siegeCivNote,
  siegeDefenderCivNote,
  siegeDefenderTechNotes,
  siegeSharePolicy,
  siegeShowsGarrisonNote,
  siegeTargetAgeNote,
  siegeTechsEmptyNote,
  siegeTimeDelta,
} from '../../src/features/siege/siegeDisplay';
import { CORE_CATALOG, TREES as trees } from './helpers/coreContext';

const cannon = CORE.unitById[36]!;
const ram = CORE.unitById[1258]!;
const castle = CORE.buildingById[82]!;
const siegeCatalog = { ...CORE, trees };

const CANNON_CIVS = [
  'Berbers', 'Bohemians', 'Burgundians', 'Burmese', 'Byzantines', 'Dravidians', 'Ethiopians', 'Franks', 'Goths',
  'Gurjaras', 'Hindustanis', 'Italians', 'Jurchens', 'Koreans', 'Lithuanians', 'Malay', 'Malians', 'Persians',
  'Poles', 'Portuguese', 'Saracens', 'Spanish', 'Teutons', 'Turks', 'Vietnamese',
] as const;
const CANNON_SE_CIVS = new Set<string>([
  '', 'Berbers', 'Bohemians', 'Burmese', 'Ethiopians', 'Franks', 'Hindustanis', 'Jurchens', 'Koreans', 'Malay',
  'Poles', 'Portuguese', 'Saracens', 'Teutons', 'Vietnamese',
]);
const CANNON_NO_SE_CIVS = ['Burgundians', 'Byzantines', 'Dravidians', 'Goths', 'Gurjaras', 'Italians', 'Lithuanians', 'Malians', 'Persians', 'Spanish', 'Turks'] as const;
const NEUTRAL_CIVS = ['', ...CANNON_CIVS.filter((c) => c !== 'Burgundians' && c !== 'Spanish')];
const ARMOR_BUILDINGS = [82, 235, 109, 79, 234, 236] as const;
const WALL_GATE_BUILDINGS = [117, 155, 487] as const;
const LEGAL_ARMOR_COMBOS: readonly (readonly number[])[] = [[], [50], [51], [50, 51]];

describe('攻城拆建筑引擎：手推炮 1,107 组合 + 全 38 建筑、冲车/巨投、浮点尾差与数量校验', () => {
  it('手推炮基础/勃艮第/西班牙精确算例与 26 文明 × 9 建筑 × 护甲/攻城技师 1,107 组合守恒（issue 2613 含 techCtx 与缺 ctx 反例）', () => {
    for (const [id, n, damage, hits, gameSeconds, targetHp] of [
      [82, 1, 224, 22, 136.5, 4800], [82, 2, 224, 11, 65, 4800], [82, 40, 224, 1, 0, 4800],
      [235, 1, 277, 9, 52, 2250], [235, 2, 277, 5, 26, 2250], [235, 40, 277, 1, 0, 2250],
    ] as const) {
      for (const civ of ['', 'Turks', 'Ethiopians', 'Portuguese']) {
        expect(calculateSiege(cannon, CORE.buildingById[id]!, n, civ, [], [], siegeCatalog)).toMatchObject({
          verified: true, damage, hits, gameSeconds, realSeconds: gameSeconds / 1.7, targetHp,
        });
      }
    }

    const neutralCases: readonly [number, readonly number[], number, number, number, string][] = [
      [82, [], 224, 6, 32.5, '19.1'], [82, [50], 220, 6, 32.5, '19.1'], [82, [51], 220, 6, 32.5, '19.1'], [82, [50, 51], 216, 7, 39, '22.9'],
      [235, [], 277, 3, 13, '7.6'], [235, [50, 51], 269, 3, 13, '7.6'], [109, [], 237, 3, 13, '7.6'], [109, [50, 51], 229, 4, 19.5, '11.5'],
      [79, [], 279, 1, 0, '0.0'], [234, [], 278, 2, 6.5, '3.8'], [236, [], 277, 3, 13, '7.6'],
      [117, [], 256, 2, 6.5, '3.8'], [155, [], 244, 4, 19.5, '11.5'], [487, [], 260, 3, 13, '7.6'],
    ];
    for (const civ of NEUTRAL_CIVS) {
      for (const [bid, armor, damage, hits, gameSeconds, realText] of neutralCases) {
        const res = calculateSiege(cannon, CORE.buildingById[bid]!, 4, civ, armor, [], siegeCatalog);
        expect(res).toMatchObject({ verified: true, damage, hits, gameSeconds });
        if (res.verified) expect(res.realSeconds.toFixed(1)).toBe(realText);
      }
    }
    expect(calculateSiege(cannon, castle, 4, 'Ethiopians', [51, 50], [], siegeCatalog)).toEqual(calculateSiege(cannon, castle, 4, 'Ethiopians', [50, 51], [], siegeCatalog));

    for (const [bid, armor, damage, hits, gameSeconds, realText] of [
      [82, [], 284, 5, 26, '15.3'], [82, [50, 51], 276, 6, 32.5, '19.1'], [235, [], 347, 2, 6.5, '3.8'],
      [235, [50, 51], 339, 3, 13, '7.6'], [109, [50, 51], 289, 3, 13, '7.6'], [117, [], 326, 2, 6.5, '3.8'], [155, [], 314, 3, 13, '7.6'],
    ] as const) {
      const res = calculateSiege(cannon, CORE.buildingById[bid]!, 4, 'Burgundians', armor, [], siegeCatalog);
      expect(res).toMatchObject({ verified: true, damage, hits, gameSeconds });
      if (res.verified) expect(res.realSeconds.toFixed(1)).toBe(realText);
    }

    // 西班牙 36 浮点容差与稳定舍入（issue 2613）
    const spa = calculateSiege(cannon, castle, 4, 'Spanish', [], [], siegeCatalog);
    expect(spa.verified).toBe(true);
    if (spa.verified) {
      expect([spa.damage, spa.hits, spa.realSeconds.toFixed(1)]).toEqual([224, 6, '16.3']);
      expect(spa.gameSeconds).toBeCloseTo(27.625, 10);
      expect(formatSiegeSeconds(spa.gameSeconds)).toBe('27.63');
    }
    expect(formatSiegeSeconds(60.77499999999999)).toBe('60.78');
    expect(formatSiegeSeconds(60.775000000000006)).toBe('60.78');
    const spaArm = calculateSiege(cannon, castle, 4, 'Spanish', [50, 51], [], siegeCatalog);
    expect(spaArm.verified && [spaArm.damage, spaArm.hits, spaArm.realSeconds.toFixed(1)]).toEqual([216, 7, '19.5']);

    // 1,107 覆盖矩阵 + 38 座建筑全解锁 + 非覆盖科技 fail-closed
    expect([...cannon.civs].sort()).toEqual([...CANNON_CIVS]);
    let verifiedCount = 0;
    for (const civ of ['', ...CANNON_CIVS]) {
      const combos = CANNON_SE_CIVS.has(civ) ? [[], [377]] : [[]];
      for (const techs of combos) {
        for (const bid of ARMOR_BUILDINGS) {
          for (const armor of LEGAL_ARMOR_COMBOS) {
            expect(calculateSiege(cannon, CORE.buildingById[bid]!, 4, civ, armor, techs, siegeCatalog).verified).toBe(true);
            verifiedCount++;
          }
        }
        for (const bid of WALL_GATE_BUILDINGS) {
          expect(calculateSiege(cannon, CORE.buildingById[bid]!, 4, civ, [], techs, siegeCatalog).verified).toBe(true);
          verifiedCount++;
          for (const badArmor of [[50], [51], [50, 51]]) expect(calculateSiege(cannon, CORE.buildingById[bid]!, 4, civ, badArmor, techs, siegeCatalog).verified).toBe(false);
        }
      }
      expect(SIEGE_COMPARE_IDS.map((id) => calculateSiege(cannon, CORE.buildingById[id]!, 4, civ, [], [], siegeCatalog).verified)).toEqual([true, true, true, true, true]);
    }
    expect(verifiedCount).toBe(1107);

    for (const badCiv of [...civs.map((c) => c.en).filter((e) => !cannon.civs.includes(e)), 'Unknown', 'toString', 'constructor']) {
      expect(calculateSiege(cannon, castle, 4, badCiv, [], [], siegeCatalog).verified, badCiv).toBe(false);
    }
    // issue 2613：手推炮已覆盖全 38 座建筑；缺 techCtx 带攻方科技 377 须 fail-closed
    for (const b of CORE.buildings) expect(calculateSiege(cannon, b, 4, 'Ethiopians', [], [], siegeCatalog).verified, String(b.id)).toBe(true);
    expect(calculateSiege(cannon, castle, 4, 'Ethiopians', [], [377]).verified).toBe(false);
    expect(calculateSiege(cannon, castle, 4, 'Ethiopians', [], [377], siegeCatalog)).toMatchObject({ verified: true, damage: 264, hits: 5, gameSeconds: 26, targetHp: 4800 });
    for (const noSe of CANNON_NO_SE_CIVS) expect(calculateSiege(cannon, castle, 4, noSe, [], [377], siegeCatalog).verified).toBe(false);
    for (const badArmor of [[50, 50], [999]]) expect(calculateSiege(cannon, castle, 4, 'Turks', badArmor, [], siegeCatalog).verified).toBe(false);
    for (const badTechs of [[377, 377], [47], [999]]) expect(calculateSiege(cannon, castle, 4, 'Ethiopians', [], badTechs, siegeCatalog).verified).toBe(false);
  });

  it('冲车/巨投/投石车规则、URL 编解码与数量步进恢复', () => {
    for (const bad of [NaN, Infinity, -Infinity]) {
      expect([
        calculateSiege({ ...cannon, rof: bad }, castle, 2, 'Turks').verified,
        calculateSiege(cannon, { ...castle, hp: bad }, 2, 'Turks').verified,
      ]).toEqual([false, false]);
    }
    expect([siegeUnitEntryVerified(cannon, castle), siegeUnitEntryVerified(CORE.unitById[280]!, castle), siegeUnitEntryVerified(CORE.unitById[550]!, castle)]).toEqual([true, false, false]);
    expect(calculateSiege(CORE.unitById[331]!, castle, 2, 'Turks')).toMatchObject({ verified: true, hits: 6, gameSeconds: 50, damage: 431 });
    for (const [bid, cnt, hits, sec, dmg, hp] of [[109, 1, 16, 75, 150, 2400], [82, 1, 34, 165, 142, 4800], [82, 4, 9, 40, 142, 4800], [79, 1, 7, 30, 151, 1020]] as const) {
      expect(calculateSiege(ram, CORE.buildingById[bid]!, cnt)).toMatchObject({ verified: true, damage: dmg, hits, gameSeconds: sec, realSeconds: sec / 1.7, targetHp: hp });
    }
    for (const id of [280, 550, 588]) expect(calculateSiege(CORE.unitById[id]!, castle, 1).verified).toBe(false);
    expect([
      calculateSiege(ram, CORE.buildingById[70]!, 1).verified && calculateSiege(ram, CORE.buildingById[70]!, 1),
      calculateSiege(ram, CORE.buildingById[79]!, 40),
      calculateSiege(ram, castle, 1, '', [50, 51]),
      calculateSiege(ram, castle, 4, 'Celts'),
    ]).toEqual([
      expect.objectContaining({ damage: 154 }),
      expect.objectContaining({ hits: 1, gameSeconds: 0 }),
      expect.objectContaining({ damage: 136, hits: 43, gameSeconds: 210 }),
      expect.objectContaining({ damage: 142, hits: 9, gameSeconds: 32 }),
    ]);

    const item = withSearchPy({ kind: 'page', id: 'siege', zh: '攻城拆建筑', en: 'Siege', href: '/siege', sub: '' });
    expect([score(item, 'gongchengchaijianzhu'), score(item, 'gccjz')]).toEqual([TIER.py, TIER.py]);

    const sup = decodeSiege('?unit=36&n=4&bldg=82&civ=Ethiopians&armor=51,50', CORE);
    expect([decodeSiege('?' + encodeSiege(sup), CORE), decodeSiege('?unit=invalid&bldg=99999&n=-1', CORE).n, decodeSiege('?n=99999', CORE).n]).toEqual([sup, 4, SIEGE_MAX_COUNT]);
    for (const [raw, expected] of [['1', 1], ['4', 4], ['6', 6], [String(SIEGE_MAX_COUNT), SIEGE_MAX_COUNT]] as const) {
      expect(parseSiegeCountInput(raw), raw).toBe(expected);
    }
    for (const bad of ['', '0', '-1', String(SIEGE_MAX_COUNT + 1), '1.5', 'abc', '1e2', ' 4', '4 ', ' 4 ', '+4', '04', '99999999999999999999']) {
      expect(parseSiegeCountInput(bad), JSON.stringify(bad)).toBeNull();
    }
    const bounds = { min: 1, max: SIEGE_MAX_COUNT };
    expect([canStepQuantity('41', 1, bounds), stepQuantity('41', -1, bounds), stepQuantity('0', 1, bounds), stepQuantity('1.5', 1, bounds), stepQuantity('abc', -1, bounds)]).toEqual([
      false, '40', '1', '2', '1',
    ]);
  });
});

describe('攻城与驻军治疗展示规则与 38×56 驻军反击提示矩阵', () => {
  it('siegeDisplay / healingDisplay 时差、分享策略、首轮间隔与 11 座驻军攻击建筑矩阵', () => {
    expect([siegeTimeDelta(10, 25)?.text, siegeTimeDelta(40, 25)?.text, siegeTimeDelta(25, 25)?.text, siegeTimeDelta(10, null), siegeBarPercent(0, 40), siegeBarPercent(20, 40)]).toEqual([
      '快 15 秒', '慢 15 秒', '用时相同', null, 0, 50,
    ]);
    expect([
      describeSiegeIncomingSource('', decodeSiege('', siegeCatalog), '台'),
      describeSiegeIncomingSource('?bldg=82', decodeSiege('?bldg=82', siegeCatalog), '台'),
      describeSiegeIncomingSource('?n=999999&budget=199', decodeSiege('?n=999999&budget=199', siegeCatalog), '台'),
      describeSiegeIncomingSource('?n=%205%20', decodeSiege('?n=%205%20', siegeCatalog), '台'),
    ]).toEqual([
      { text: '默认条件 · 双方均未选科技', adjusted: false },
      { text: '只带入目标建筑，其余用默认值', adjusted: false },
      { text: '旧链接已调整 · 数量采用 40 台，预算采用 1600 资', adjusted: true },
      { text: '旧链接已调整 · 数量采用 4 台', adjusted: true },
    ]);

    const ok: SiegeResult = {
      verified: true,
      damage: 142,
      hits: 9,
      gameSeconds: 40,
      realSeconds: 23.5,
      targetHp: 4800,
      damageBreakdown: [],
      minimumDamageFloor: false,
      ownTeamBonusNotes: [],
    };
    expect([
      siegeSharePolicy({ isCountInvalid: false, isBudgetInvalid: false, result: ok, ready: true }).mode,
      siegeSharePolicy({ isCountInvalid: true, isBudgetInvalid: false, result: ok, ready: true }).mode,
      siegeSharePolicy({ isCountInvalid: false, isBudgetInvalid: false, result: { verified: false, reason: '不可训练', code: 'untrainable' }, ready: true }).mode,
      siegeSharePolicy({ isCountInvalid: false, isBudgetInvalid: false, result: { verified: false, reason: '打不掉', code: 'unbreakable' }, ready: true }).mode,
    ]).toEqual(['plan', 'disabled', 'disabled', 'conditions']);

    const cfg40 = decodeSiege('?unit=1258&n=40&bldg=82', siegeCatalog);
    const res40 = calculateSiege(ram, castle, 40, '', [], [], siegeCatalog, 3, 3, '');
    expect(res40.verified && [res40.hits, resolveSiegeInterval(ram, castle, cfg40, res40, siegeCatalog)]).toEqual([1, 5]);

    const ggUnits = garrisonGeneral.units as Record<string, { capacity?: number; garrisonType?: number }>;
    const expectedIds = [45, 79, 82, 109, 234, 235, 236, 1189, 1251, 1665, 1806];
    const expectedSet = new Set(expectedIds);
    const matched: number[] = [];
    for (const b of CORE.buildings) {
      const gg = ggUnits[String(b.id)];
      const actual = siegeShowsGarrisonNote(b, '');
      expect(actual).toBe((gg?.capacity ?? 0) > 0 && (gg?.garrisonType ?? 0) > 0 && buildingCanAttack(b));
      if (actual) matched.push(b.id);
      for (const c of civs) expect(siegeShowsGarrisonNote(b, c.en)).toBe(expectedSet.has(b.id) && b.civs.includes(c.en));
    }
    expect(matched.sort((a, b) => a - b)).toEqual(expectedIds);

    // healingDisplay
    expect([
      formatHealingSeconds(0, 'complete'), formatHealingSeconds(0.001667, 'valid'), formatHealingSeconds(0.005, 'valid'),
      formatHealingSeconds(150, 'valid'), formatHealingSeconds(null, 'zero-rate'),
    ]).toEqual(['0 游戏秒', '不足 0.01 游戏秒', '0.01 游戏秒', '150 游戏秒', '待核实']);
    const mkSide = (status: HealingComparison['status'], seconds: number | null): HealingComparison => ({ status, reason: '', maxHp: 25, hpPerSecond: seconds === null ? null : 0.2, hpPerMinute: seconds === null ? null : 12, seconds });
    expect([
      healingTimeDelta(mkSide('valid', 12.5), mkSide('valid', 75))?.text,
      healingTimeDelta(mkSide('valid', 75), mkSide('valid', 12.5))?.text,
      healingTimeDelta(mkSide('complete', 0), mkSide('complete', 0))?.text,
      healingTimeDelta(mkSide('valid', 0.001667), mkSide('valid', 0.003))?.text,
      healingTimeDelta(mkSide('ineligible', null), mkSide('valid', 25)),
    ]).toEqual(['快 62.5 秒', '慢 62.5 秒', '用时相同', '快 不足 0.01 秒', null]);
    expect([
      describeHealingIncomingSource(''),
      describeHealingIncomingSource('?from=building&b=82&civ=Britons'),
      healingSharePolicy({ locked: false, result: calculateGarrisonHealing(CORE_CATALOG, DEFAULT_HEALING_CONFIG), config: DEFAULT_HEALING_CONFIG, hasCandidates: true, ready: true }).mode,
      healingSharePolicy({ locked: false, result: calculateGarrisonHealing(CORE_CATALOG, { ...DEFAULT_HEALING_CONFIG, targetHp: '26' }), config: { ...DEFAULT_HEALING_CONFIG, targetHp: '26' }, hasCandidates: true, ready: true }).mode,
      healingSharePolicy({ locked: false, result: calculateGarrisonHealing(CORE_CATALOG, { ...DEFAULT_HEALING_CONFIG, buildingId: 49, unitId: 279, entry: 'created' }), config: { ...DEFAULT_HEALING_CONFIG, buildingId: 49, unitId: 279, entry: 'created' }, hasCandidates: true, ready: true }).mode,
      healingPausedHeadline('ineligible', 'deposit', true),
      healingPausedHeadline('ineligible', 'enter', false),
    ]).toEqual([
      '默认条件 · 只算 1 名村民', '带入建筑与文明，默认从 1 HP 恢复到上限', 'plan', 'disabled', 'conditions',
      '圣物只能存放，没有生命值，无法测算回血。', '当前建筑没有可用驻留单位，请更换建筑。',
    ]);
  });

  it('SiegeResultCard SSR 对吴国牵引抛石机 1942 仅渲染 1 次卧虎提示（issue 2762）', () => {
    const traction = CORE.unitById[1942]!;
    const cfg = decodeSiege('?unit=1942&civ=Wu&n=1&bldg=82&aage=4&dage=4', siegeCatalog);
    const res = calculateSiege(traction, castle, 1, 'Wu', [], [], siegeCatalog, 4, 4, '');
    expect(res.verified).toBe(true);
    const html = renderToStaticMarkup(
      createElement(SiegeResultCard, {
        u: traction,
        b: castle,
        config: cfg,
        counter: '台',
        result: res,
        interval: res.verified ? resolveSiegeInterval(traction, castle, cfg, res, siegeCatalog) : null,
        attackTechNames: [],
        armorTechNames: [],
        traction: true,
      }),
    );
    expect(html.split('未计吴国卧虎副弹。').length - 1).toBe(1);
    expect(html).not.toContain('siege-wu-note');
  });

  it('左栏默认态收敛、异常保留与 gar=0 无悬空 aria-describedby（issue 2780）', () => {
    const traction = CORE.unitById[1942]!;
    const houfnice = CORE.unitById[1709]!;
    const stoneWall = CORE.buildingById[117]!;
    const watchTower = CORE.buildingById[79]!;

    // S2: 不限文明与常规可训返回 null；不可训、不可算、波希米亚榴弹炮保留
    expect(siegeCivNote(ram, '', [], [])).toBeNull();
    expect(siegeCivNote(CORE.unitById[4]!, '', [], [199])).toBeNull();
    expect(siegeCivNote(traction, '', [], [])).toBeNull();
    expect(siegeCivNote(ram, 'Celts', [], [])).toBeNull();
    expect(siegeCivNote(traction, 'Wu', [], [])).toBeNull();
    expect(siegeCivNote(traction, 'Chinese', [], [])).toContain('中国无法训练');
    expect(siegeCivNote(houfnice, 'Bohemians', [], [])).toContain('波希米亚独有帝王升级');
    expect(siegeCivNote(CORE.unitById[1795]!, '', [], [])).toContain('暂不支持拆除测算');

    // S5 / S6 / S7 / S8
    expect(siegeTechsEmptyNote(ram, '')).toBe('当前时代无适用攻方科技。');
    expect(siegeTechsEmptyNote(CORE.unitById[280]!, '')).toContain('投石车系');
    expect(siegeDefenderCivNote(castle, '')).toBeNull();
    expect(siegeDefenderCivNote(castle, 'Byzantines')).toBeNull();
    expect(siegeDefenderCivNote(stoneWall, 'Cumans')).toContain('库曼无法建造');
    expect(siegeTargetAgeNote(castle)).toBeNull();
    expect(siegeTargetAgeNote(stoneWall)).toContain('1080 HP');
    expect(siegeTargetAgeNote(watchTower)).toContain('850 HP');
    expect(siegeDefenderTechNotes([50, 51, 379])).toEqual([]);
    expect(siegeDefenderTechNotes([7, 996, 462])).toHaveLength(3);

    // S3: gar=0 隐藏 #siege-gar-meta 且省略 aria-describedby；正值与报错各自正确关联
    const baseProps = { ramCount: 4, isCountInvalid: false, onDraftChange: () => {}, onChange: () => {} };
    const zeroHtml = renderToStaticMarkup(createElement(SiegeRamGarrisonField, { ...baseProps, value: 0, draftValue: '0', isInvalid: false }));
    expect(zeroHtml).not.toContain('id="siege-gar-meta"');
    expect(zeroHtml).not.toContain('aria-describedby=');

    const posHtml = renderToStaticMarkup(createElement(SiegeRamGarrisonField, { ...baseProps, value: 6, draftValue: '6', isInvalid: false }));
    expect(posHtml).toContain('id="siege-gar-meta"');
    expect(posHtml).toContain('aria-describedby="siege-gar-meta"');
    expect(posHtml).toContain('4 台共 24 名');

    const errHtml = renderToStaticMarkup(createElement(SiegeRamGarrisonField, { ...baseProps, value: 0, draftValue: '1.5', isInvalid: true }));
    expect(errHtml).not.toContain('id="siege-gar-meta"');
    expect(errHtml).toContain('id="siege-gar-error"');
    expect(errHtml).toContain('aria-describedby="siege-gar-error"');
  });
});
