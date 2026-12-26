import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildingAge } from '../../src/domain/availabilityAge';
import {
  calculateGeneralGarrison,
  explainGeneralGarrison,
  GENERAL_GARRISON_DATA,
  garrisonUnitMask,
  getFreeGarrisonTechs,
  getGarrisonBuildingAge,
  getGarrisonBuildings,
  getGarrisonCandidates,
  getGarrisonTechs,
  partitionGarrisonTechs,
  readGeneralGarrison,
  toggleGeneralGarrisonTech,
  unitGarrisonPower,
  writeGeneralGarrison,
  type GeneralGarrisonConfig,
  type GeneralGarrisonRow,
} from '../../src/domain/garrisonGeneral';
import {
  availableHealingTechs,
  calculateGarrisonHealing,
  DEFAULT_HEALING_CONFIG,
  freeHealingTechs,
  GARRISON_HEALING_DATA,
  getHealingBuildings,
  getHealingCandidates,
  healingLink,
  maxHealingHp,
  readHealingConfig,
  resolveBuildingHealingHandoff,
  toggleHealingTech,
  writeHealingConfig,
  type HealingConfig,
} from '../../src/domain/garrisonHealing';
import { freeGarrisonTechs } from '../../src/domain/garrisonTechs';
import { CORE_CATALOG as ctx } from './helpers/coreContext';

const gRow = (unitId: number, count = '1', entry: GeneralGarrisonRow['entry'] = 'enter'): GeneralGarrisonRow => ({ unitId, count, entry });
const gCfg = (extra: Partial<GeneralGarrisonConfig> = {}): GeneralGarrisonConfig => ({ civ: 'Franks', age: 4, techs: [], rows: [], ...extra });
const gCalc = (id: number, extra: Partial<GeneralGarrisonConfig> = {}) => calculateGeneralGarrison(ctx, ctx.core.buildingById[id]!, gCfg(extra));
const gCands = (id: number, extra: Partial<GeneralGarrisonConfig> = {}) => getGarrisonCandidates(ctx, ctx.core.buildingById[id]!, gCfg(extra));

const hCfg = (extra: Partial<HealingConfig> = {}): HealingConfig => ({ ...DEFAULT_HEALING_CONFIG, techs: [], ...extra });
const hCalc = (extra: Partial<HealingConfig> = {}) => calculateGarrisonHealing(ctx, hCfg(extra));

describe('通用驻军引擎：箭数/炮数、特殊宿主/单位、严格链接与免费科技分流', () => {
  it.each([
    [109, 'Franks', 4, [], '10', 15, 0, 10, 10],
    [79, 'Britons', 2, [], '4', 5, 1, 5, 5],
    [234, 'Britons', 4, [608], '5', 5, 1, 3, 5],
    [235, 'Britons', 4, [199, 200, 201, 47, 608], '5', 5, 1, 4, 5],
    [109, 'Teutons', 4, [], '25', 25, 0, 15, 15],
    [79, 'Teutons', 4, [], '10', 10, 1, 9, 9],
    [79, 'Japanese', 3, [484], '3', 5, 3, 6, 7],
    [109, 'Malians', 4, [576], '10', 15, 8, 18, 18],
    [79, 'Celts', 4, [482], '4', 5, 1, 4, 5],
    [234, 'Georgians', 3, [923], '4', 5, 1, 4, 5],
  ] as const)('经典驻民箭数对账 b%i %s a%i', (id, civ, age, techs, vils, capacity, baseProjectiles, totalProjectiles, maxProjectiles) => {
    expect(gCalc(id, { civ, age, techs: [...techs], rows: [gRow(83, vils)] })).toMatchObject({ errors: [], capacity, baseProjectiles, totalProjectiles, maxProjectiles });
  });

  it('混编先求和后取整、1e-5 容差、炮塔/城楼/高棉/瞿折罗/船坞/圣物/国王/多弹丸与特科前置', () => {
    expect(getGarrisonBuildings(ctx).map((b) => b.id)).toEqual(expect.arrayContaining([70, 68, 2556, 82, 1251, 1665, 1806, 236, 45, 1189, 12, 104]));
    expect(getGarrisonBuildings(ctx).map((b) => b.id)).not.toContain(1808);
    expect(gCalc(82, { rows: [gRow(83), gRow(4)] })).toMatchObject({ errors: [], usedSlots: 2, garrisonPower: 4.5, totalProjectiles: 5 });
    expect(gCalc(82, { rows: [gRow(83), gRow(4, '2')] })).toMatchObject({ usedSlots: 3, garrisonPower: 6.5, totalProjectiles: 6 });

    const u1903 = GENERAL_GARRISON_DATA.units[1903]!;
    for (const [diff, exp] of [[5e-6, 3], [2e-5, 2]] as const) {
      expect(explainGeneralGarrison(ctx, ctx.core.buildingById[235]!, gCfg({ civ: 'Jurchens', rows: [gRow(1903)] }), {
        ...GENERAL_GARRISON_DATA, units: { ...GENERAL_GARRISON_DATA.units, [u1903.id]: { ...u1903, firepower: -2.5 * (3 - diff) } },
      })).toMatchObject({ errors: [], buildingPower: 2.5, totalProjectiles: 1 + exp, firingSteps: { wholeSlots: exp } });
    }
    expect(explainGeneralGarrison(ctx, ctx.core.buildingById[236]!, gCfg({ civ: 'Teutons', rows: [gRow(5, '5')] }))).toMatchObject({
      errors: [], baseProjectiles: 1, totalProjectiles: 1, nextAt: 9, firingSteps: { primaryMinimum: true, nextThreshold: { slots: 2, power: 40 } },
    });

    // 亚美尼亚黑暗长矛兵、条顿垛口、撒克逊箭塔、高丽副弹丸告警、炮塔、城楼、遮蔽/经济宿主、船坞、产兵留驻
    expect(gCalc(109, { civ: 'Armenians', age: 1, rows: [gRow(93, '15')] })).toMatchObject({ errors: [], usedSlots: 15, totalProjectiles: 0 });
    expect(gCalc(79, { civ: 'Armenians', age: 1 }).errors).toContain('时代无效或早于此建筑。');
    expect([gCalc(79, { civ: 'Saxons', age: 2 }).baseProjectiles, gCalc(79, { civ: 'Saxons', age: 3 }).baseProjectiles]).toEqual([1, 2]);
    expect(gCalc(109, { civ: 'Koreans', techs: [199, 200, 201, 47], rows: [gRow(83, '5')] })).toMatchObject({ totalProjectiles: 4, buildingPower: 4.75 });
    expect([gCalc(82, { civ: 'Teutons', rows: [gRow(25, '3')] }).totalProjectiles, gCalc(82, { civ: 'Teutons', techs: [11], rows: [gRow(25, '3')] }).totalProjectiles]).toEqual([5, 6]);
    expect(gCalc(236, { civ: 'Teutons', techs: [47], rows: [gRow(5, '10')] })).toMatchObject({ errors: [], capacity: 10, totalProjectiles: 2, maxProjectiles: 4 });
    for (const [age, base, max] of [[2, 1, 5], [3, 2, 8], [4, 3, 12]] as const) expect(gCalc(1665, { civ: 'Sicilians', age })).toMatchObject({ baseProjectiles: base, maxProjectiles: max });
    expect(gCalc(70, { civ: 'Khmer', rows: [gRow(83, '5')] })).toMatchObject({ errors: [], mode: 'shelter', capacity: 5, totalProjectiles: 0 });
    expect(gCalc(2556, { civ: 'Tupi', rows: [gRow(83, '5')] })).toMatchObject({ errors: [], capacity: 5, totalProjectiles: 0 });
    expect(gCalc(68, { civ: 'Gurjaras', rows: [gRow(594, '8')] })).toMatchObject({ errors: [], mode: 'economic', capacity: 10, usedSlots: 8, totalProjectiles: 0 });
    expect([gCalc(45, { age: 1 }).maxProjectiles, gCalc(45, { age: 4 }).maxProjectiles]).toEqual([0, 5]);
    expect(gCalc(12, { age: 2, rows: [gRow(74, '2', 'created')] })).toMatchObject({ errors: [], capacity: 10, totalProjectiles: 0 });
    expect(gCalc(12, { age: 2, rows: [gRow(74, '2')] }).errors.length).toBeGreaterThan(0);
    expect(gCalc(109, { civ: 'Franks', rows: [gRow(594, '1', 'created')] }).errors.length).toBeGreaterThan(0);
    expect(gCalc(109, { rows: [gRow(83, '2', 'created'), gRow(293, '3', 'created')] })).toMatchObject({ errors: [], usedSlots: 5, totalProjectiles: 5 });
    expect(gCalc(1189, { civ: 'Malay', rows: [gRow(539, '2', 'created')] })).toMatchObject({ errors: [], usedSlots: 2 });

    // 开局鹰斥候、特科产位、圣物、骡车、国王、诸葛弩/鲜卑/战车、负 firepower
    for (const civ of ['Aztecs', 'Mayans']) expect(gCalc(109, { civ, age: 1, rows: [gRow(751)] })).toMatchObject({ errors: [], usedSlots: 1 });
    expect(gCands(109, { civ: 'Incas', age: 1 }).some((u) => u.id === 751)).toBe(false);
    expect([gCalc(12, { civ: 'Goths', rows: [gRow(41, '1', 'created')] }).errors.length > 0, gCalc(12, { civ: 'Goths', techs: [16], rows: [gRow(41, '1', 'created')] }).errors]).toEqual([true, []]);
    expect([gCalc(101, { civ: 'Huns', rows: [gRow(755, '1', 'created')] }).errors.length > 0, gCalc(101, { civ: 'Huns', techs: [483], rows: [gRow(755, '1', 'created')] }).errors]).toEqual([true, []]);
    expect(gCalc(104, { rows: [gRow(285, '2', 'deposit')] })).toMatchObject({ errors: [], usedSlots: 2, totalProjectiles: 0 });
    expect([garrisonUnitMask(GENERAL_GARRISON_DATA.units[1811]!), garrisonUnitMask(GENERAL_GARRISON_DATA.units[775]!), garrisonUnitMask(GENERAL_GARRISON_DATA.units[434]!)]).toEqual([8, 4, 1]);
    expect(gCalc(109, { age: 3, rows: [gRow(434)] })).toMatchObject({ errors: [], usedSlots: 1, totalProjectiles: 0 });
    expect(gCalc(82, { civ: 'Chinese', rows: [gRow(73, '4')] })).toMatchObject({ errors: [], totalProjectiles: 7 });
    expect(gCalc(82, { civ: 'Wei', rows: [gRow(1952)] }).rows[0]!.powerEach).toBeCloseTo((5 * 1.1) / 1.8, 5);
    expect(gCalc(82, { civ: 'Shu', rows: [gRow(1962, '5')] })).toMatchObject({ errors: [], usedSlots: 5, totalProjectiles: null });
    expect([unitGarrisonPower({ ...GENERAL_GARRISON_DATA.units[83]!, attack: 4, firepower: -2.5, reload: 2 }, {}).power, unitGarrisonPower(GENERAL_GARRISON_DATA.units[13]!, {}).power]).toEqual([4.5, 1]);

    // 前置切换 & 严格 URL v2 / legacy
    const b109 = ctx.core.buildingById[109]!;
    const toggled = toggleGeneralGarrisonTech(ctx, b109, gCfg({ civ: 'Britons' }), 201);
    expect(toggled).toEqual(expect.arrayContaining([199, 200, 201]));
    expect(toggleGeneralGarrisonTech(ctx, b109, gCfg({ civ: 'Britons', techs: toggled }), 199)).not.toContain(201);
    const round = gCfg({ rows: [gRow(83, '2'), gRow(4, '3', 'created'), gRow(285, '1', 'deposit')], techs: [200, 199] });
    expect(readGeneralGarrison(writeGeneralGarrison(round), ctx.core.buildingById[82]!)).toEqual({ config: { ...round, techs: [199, 200] }, errors: [] });
    expect(readGeneralGarrison(new URLSearchParams('tab=garrison&civ=Britons&age=4&gtechs=199,200&garrison=9'), b109)).toMatchObject({ errors: [], config: { rows: [gRow(83, '9')], techs: [199, 200] } });
    for (const bad of ['gv=3&army=', 'gv=2', 'army=83:2:e', 'gv=2&army=83:2:e&garrison=3', 'gv=2&army=83:2:x', 'gtechs=199,199', 'age=-1']) {
      expect(readGeneralGarrison(new URLSearchParams(bad), b109).errors.length, bad).toBeGreaterThan(0);
    }
  });

  it('全矩阵 20 宿主免费科技分流不变量、11 文明边界与全库 freeGarrisonTechs SHA-256 锁定', () => {
    const hosts = getGarrisonBuildings(ctx);
    expect(hosts).toHaveLength(20);
    const nonGarrisonFree = new Set(['Slavs', 'Franks', 'Bohemians', 'Vikings', 'Magyars', 'Malay', 'Byzantines', 'Teutons', 'Vietnamese']);
    let checked = 0;
    for (const b of hosts) {
      for (const civ of b.civs) {
        for (let age = getGarrisonBuildingAge(b, civ, ctx.trees); age <= 4; age++) {
          const emptyCfg = gCfg({ civ, age, techs: [] });
          const avail = getGarrisonTechs(ctx, b, emptyCfg);
          const freeSet = new Set(getFreeGarrisonTechs(ctx, b, emptyCfg));
          const part = partitionGarrisonTechs(avail, freeSet);
          expect([part.automatic, part.manual]).toEqual([avail.filter((t) => freeSet.has(t.id)), avail.filter((t) => !freeSet.has(t.id))]);
          if (nonGarrisonFree.has(civ)) expect(part.automatic).toEqual([]);
          const allManual = part.manual.map((t) => t.id);
          const freeAfter = new Set(getFreeGarrisonTechs(ctx, b, gCfg({ civ, age, techs: allManual })));
          const allCfg = gCfg({ civ, age, techs: allManual.filter((id) => !freeAfter.has(id)) });
          const availAll = getGarrisonTechs(ctx, b, allCfg);
          const freeAllSet = new Set(getFreeGarrisonTechs(ctx, b, allCfg));
          const partAll = partitionGarrisonTechs(availAll, freeAllSet);
          expect([partAll.automatic.length + partAll.manual.length, nonGarrisonFree.has(civ) ? partAll.automatic.length : 0]).toEqual([availAll.length, 0]);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(2200);
    for (const bid of [45, 49, 79, 82, 87, 109, 234, 235, 236]) {
      expect(partitionGarrisonTechs(getGarrisonTechs(ctx, ctx.core.buildingById[bid]!, gCfg({ civ: 'Turks' })), getFreeGarrisonTechs(ctx, ctx.core.buildingById[bid]!, gCfg({ civ: 'Turks' }))).automatic.map((t) => t.id)).toEqual([47]);
    }
    const korWith47 = gCfg({ civ: 'Koreans', age: 4, techs: [47] });
    expect(partitionGarrisonTechs(getGarrisonTechs(ctx, ctx.core.buildingById[109]!, korWith47), getFreeGarrisonTechs(ctx, ctx.core.buildingById[109]!, korWith47)).automatic.map((t) => t.id)).toEqual([64]);

    const hash = createHash('sha256');
    const states = [[], [140, 63, 64], ctx.core.techs.map((t) => t.id)];
    for (const civ of Object.keys(GENERAL_GARRISON_DATA.civs).sort())
      for (const age of [1, 2, 3, 4])
        for (const building of ctx.core.buildings)
          for (const techs of states) {
            const c = { civ, age, techs, rows: [] };
            const res = getFreeGarrisonTechs(ctx, building, c);
            expect(freeGarrisonTechs(ctx, building, c)).toEqual(res);
            hash.update(JSON.stringify([civ, age, building.id, res]) + '\n');
          }
    expect(hash.digest('hex')).toBe('2ff75dac9ebd6cee622754c88779be592b2de22310be0fdba35fe7fc6f15ed16');
  }, 30_000);
});

describe('驻军治疗：速率、草药、交接、字段报错、波希米亚 1709 与 5 国零泄露', () => {
  it.each([
    [79, 'Britons', 83, 'enter', 6], [82, 'Britons', 83, 'enter', 12], [1251, 'Bulgarians', 83, 'enter', 12],
    [1806, 'Armenians', 83, 'enter', 24], [104, 'Britons', 125, 'created', 90], [12, 'Britons', 74, 'created', 30],
    [87, 'Britons', 4, 'created', 30], [101, 'Britons', 38, 'created', 15],
  ] as const)('各宿主基准回血速率 b%i %s u%i', (buildingId, civ, unitId, entry, rate) => {
    const r = hCalc({ buildingId, civ, unitId, entry });
    expect([r.errors, r.status]).toEqual([[], 'valid']);
    expect(r.hpPerMinute).toBeCloseTo(rate);
  });

  it('草药 6 倍、零速宿主、骡车/圣物/阿兹特克/条顿/土耳其、URL 编解码、建筑交接、fieldErrors 与 1709/5 国守卫', () => {
    expect(GARRISON_HEALING_DATA.meta.engineVerifiedInPinnedBuild).toBe(false);
    expect(hCalc().hpPerMinute).toBeCloseTo(6);
    expect(hCalc().seconds).toBeCloseTo(150);
    expect(hCalc({ techs: [441] }).hpPerMinute).toBeCloseTo(36);
    expect(hCalc({ techs: [441] }).seconds).toBeCloseTo(25);
    expect(hCalc({ buildingId: 104, unitId: 125, entry: 'enter' }).status).toBe('ineligible');
    for (const [b, civ, u, entry] of [[70, 'Khmer', 83, 'enter'], [68, 'Gurjaras', 594, 'enter'], [45, 'Gurjaras', 13, 'enter'], [49, 'Britons', 280, 'created'], [84, 'Britons', 128, 'created']] as const) {
      expect(hCalc({ buildingId: b, civ, unitId: u, entry, currentHp: '1', targetHp: '2', techs: [441] })).toMatchObject({ status: 'zero-rate', hpPerMinute: 0, seconds: null });
    }
    expect(hCalc({ buildingId: 1806, civ: 'Armenians', unitId: 1808, currentHp: '10', targetHp: '20' })).toMatchObject({ status: 'unverified', maxHp: null });
    expect(hCalc({ buildingId: 104, unitId: 285, entry: 'deposit' }).status).toBe('ineligible');
    expect([hCalc({ unitId: 293, techs: [22], targetHp: '40' }).maxHp, hCalc({ unitId: 434, currentHp: '20', targetHp: '75' }).maxHp]).toEqual([40, 75]);
    expect([maxHealingHp(ctx, hCfg({ civ: 'Aztecs', unitId: 125, techs: [231] })), maxHealingHp(ctx, hCfg({ civ: 'Aztecs', unitId: 125, techs: [231, 441] }))]).toEqual([50, 55]);
    expect(hCalc({ civ: 'Aztecs', unitId: 125, techs: [231, 441], currentHp: '10', targetHp: '55' }).beforeHerbal.status).toBe('invalid');
    expect([freeHealingTechs(ctx, hCfg({ civ: 'Teutons', age: 2 })).includes(441), freeHealingTechs(ctx, hCfg({ civ: 'Teutons', age: 3 })).includes(441)]).toEqual([false, true]);
    expect(hCalc({ civ: 'Teutons', age: 3 }).hpPerMinute).toBeCloseTo(36);
    expect(availableHealingTechs(ctx, hCfg({ civ: 'Turks' })).some((t) => t.id === 441)).toBe(false);
    expect(hCalc({ currentHp: '10.5', targetHp: '11.25' }).seconds).toBeCloseTo(7.5);
    expect(hCalc({ currentHp: '25', targetHp: '20' })).toMatchObject({ status: 'complete', seconds: 0, fieldErrors: {} });
    expect(hCalc({ currentHp: '0', targetHp: '999' }).fieldErrors).toEqual({
      currentHp: '当前 HP 须为大于 0 的数字；0 生命不能复活。',
      targetHp: '目标 HP 不能超过最大生命 25 HP。',
    });
    expect(hCalc({ techs: [22], targetHp: '41' }).fieldErrors.targetHp).toBe('目标 HP 不能超过最大生命 40 HP。');

    const c45 = hCfg({ civ: 'Aztecs', unitId: 125, age: 4 });
    const sel45 = toggleHealingTech(ctx, c45, 45);
    expect(sel45).toEqual(expect.arrayContaining([45, 46]));
    expect(toggleHealingTech(ctx, { ...c45, techs: sel45 }, 46)).not.toContain(45);

    const rt = hCfg({ buildingId: 1806, civ: 'Armenians', unitId: 83, techs: [22, 441], currentHp: '12.5', targetHp: '40' });
    expect(readHealingConfig(writeHealingConfig(rt), ctx)).toEqual({ config: rt, errors: [] });
    for (const [k, v] of [['hv', '2'], ['b', '-1'], ['age', '1.5'], ['u', 'bogus'], ['entry', 'train'], ['techs', '441,441'], ['civ', 'NoSuchCiv']] as const) {
      const p = writeHealingConfig(hCfg());
      p.set(k, v);
      expect(readHealingConfig(p, ctx).errors.length, k).toBeGreaterThan(0);
    }
    for (const [b, civ] of [[12, 'Britons'], [79, 'Britons'], [82, 'Britons'], [104, 'Aztecs'], [236, 'Spanish'], [1251, 'Bulgarians'], [1665, 'Sicilians'], [1806, 'Armenians']] as const) {
      const ho = resolveBuildingHealingHandoff(`?from=building&b=${b}&civ=${civ}`, ctx);
      expect(ho.kind === 'resolved' && calculateGarrisonHealing(ctx, ho.config).status === 'valid', `${b}:${civ}`).toBe(true);
    }
    expect(resolveBuildingHealingHandoff('?from=building&b=84&civ=Britons', ctx)).toEqual({ kind: 'none' });

    // 波希米亚榴弹炮 1709 需化学 47 且仅帝王
    const h1709 = { buildingId: 49, civ: 'Bohemians', age: 4, unitId: 1709, entry: 'created' as const, currentHp: '10', targetHp: '90' };
    expect([hCalc({ ...h1709, techs: [] }).status, hCalc({ ...h1709, techs: [47] }).status, hCalc({ ...h1709, age: 3, techs: [47] }).status]).toEqual(['ineligible', 'zero-rate', 'ineligible']);
    expect([healingLink(ctx, { ...h1709, techs: [] }), healingLink(ctx, { ...h1709, techs: [47] })?.includes('htechs=47')]).toEqual([null, true]);

    // 5 国自动加成 freeHealingTechs 零泄露
    let leakChecked = 0;
    for (const civ of ['Tatars', 'Burmese', 'Koreans', 'Muisca', 'Wu'] as const) {
      for (const b of getHealingBuildings(ctx)) {
        if (!b.civs.includes(civ)) continue;
        for (let age = buildingAge(b, civ, ctx.trees); age <= 4; age++) {
          const base = hCfg({ buildingId: b.id, civ, age });
          for (const u of getHealingCandidates(ctx, base)) {
            expect(freeHealingTechs(ctx, { ...base, unitId: u.id, entry: u.canEnter ? 'enter' : 'created' })).toEqual([]);
            leakChecked++;
          }
        }
      }
    }
    expect(leakChecked).toBe(1407);
  });

  it('旧驻军回血重定向契约：显式 hv=1 门控、非法 deposit 拒收、合法圣物与 7 座零速率短链保留（issue 2626）', async () => {
    const { GARRISON_HEALING_FALLBACK_PATH, GARRISON_REDIRECT_BARE_NOTICE, GARRISON_REDIRECT_INVALID_NOTICE, resolveLegacyGarrisonHealingRedirect } = await import('../../src/domain/garrisonHealingRedirect');
    const { isHealingCandidateEntryLegal, readBuildingHealingParams } = await import('../../src/domain/garrisonHealing');

    expect(resolveLegacyGarrisonHealingRedirect('', ctx)).toEqual({
      kind: 'bare',
      to: GARRISON_HEALING_FALLBACK_PATH,
      notice: GARRISON_REDIRECT_BARE_NOTICE,
    });
    expect(resolveLegacyGarrisonHealingRedirect('?&&', ctx)).toEqual({
      kind: 'invalid',
      to: GARRISON_HEALING_FALLBACK_PATH,
      notice: GARRISON_REDIRECT_INVALID_NOTICE,
    });

    // 合法完整书签：techs -> htechs 精确映射（城堡 + 草药 441 + 10→25 HP = 12.5 游戏秒）
    const okBookmark = resolveLegacyGarrisonHealingRedirect(
      '?hv=1&b=82&civ=Britons&age=3&u=83&entry=enter&techs=441&current=10&target=25',
      ctx,
    );
    expect(okBookmark.kind).toBe('bookmark');
    expect(okBookmark.to).toBe('/building/82?tab=garrison&gmode=heal&hv=1&civ=Britons&age=3&u=83&entry=enter&htechs=441&current=10&target=25');
    expect(hCalc({ buildingId: 82, civ: 'Britons', age: 3, unitId: 83, entry: 'enter', techs: [441], currentHp: '10', targetHp: '25' }).seconds).toBeCloseTo(12.5, 4);

    // 非法 deposit 组合全部拒收（重定向落 109，建筑详情端解码同样报错）
    for (const [bid, uid] of [[82, 83], [82, 99999], [104, 125]] as const) {
      const badQ = `?hv=1&b=${bid}&civ=Britons&age=3&u=${uid}&entry=deposit&techs=&current=10&target=25`;
      expect(resolveLegacyGarrisonHealingRedirect(badQ, ctx).kind, `${bid}:${uid}`).toBe('invalid');
      const bp = new URLSearchParams({ hv: '1', civ: 'Britons', age: '3', u: String(uid), entry: 'deposit', htechs: '', current: '10', target: '25' });
      expect(readBuildingHealingParams(bp, bid, ctx).errors.length, `bd:${bid}:${uid}`).toBeGreaterThan(0);
    }

    // 合法圣物 285 deposit 保留，且不产生治疗时间
    const relicQ = '?hv=1&b=104&civ=Britons&age=3&u=285&entry=deposit&techs=&current=1&target=1';
    expect(resolveLegacyGarrisonHealingRedirect(relicQ, ctx).kind).toBe('bookmark');
    expect(isHealingCandidateEntryLegal(ctx, hCfg({ buildingId: 104, unitId: 285, entry: 'deposit', currentHp: '1', targetHp: '1' }))).toBe(true);

    // 7 座零速率宿主合法三键短链全部保留（不加候选或正速率门槛）
    for (const [bid, civ] of [[45, 'Britons'], [49, 'Britons'], [68, 'Britons'], [70, 'Britons'], [84, 'Britons'], [1189, 'Malay'], [2556, 'Incas']] as const) {
      const r = resolveLegacyGarrisonHealingRedirect(`?from=building&b=${bid}&civ=${civ}`, ctx);
      expect(r.kind, `zero-handoff:${bid}`).toBe('handoff');
      expect(r.to, `zero-handoff:${bid}`).toBe(`/building/${bid}?tab=garrison&gmode=heal&civ=${civ}`);
    }
    // 正速率宿主三键短链（82/109）解析为 1→上限 完整可回读 URL（issue 2626）
    const shortCastle = resolveLegacyGarrisonHealingRedirect('?from=building&b=82&civ=Britons', ctx);
    expect(shortCastle.kind).toBe('handoff');
    expect(shortCastle.to).toBe('/building/82?tab=garrison&gmode=heal&hv=1&civ=Britons&age=3&u=83&entry=enter&htechs=&current=1&target=25');
    const shortTc = resolveLegacyGarrisonHealingRedirect('?from=building&b=109&civ=Britons', ctx);
    expect(shortTc.kind).toBe('handoff');
    expect(shortTc.to).toBe('/building/109?tab=garrison&gmode=heal&hv=1&civ=Britons&age=3&u=83&entry=enter&htechs=&current=1&target=25');
    // 非法短链或非宿主拒收
    expect(resolveLegacyGarrisonHealingRedirect('?from=building&b=99999&civ=Britons', ctx).kind).toBe('invalid');
    // 建筑详情端忽略共享 techs / gtechs / profile 键，仅隔离校验 htechs
    const mixed = new URLSearchParams({
      tab: 'garrison', gmode: 'heal', techs: '194', gtechs: '47', profile: 'full',
      hv: '1', civ: 'Britons', age: '3', u: '83', entry: 'enter', htechs: '441', current: '10', target: '25',
    });
    expect(readBuildingHealingParams(mixed, 82, ctx)).toMatchObject({ errors: [], config: { buildingId: 82, age: 3, techs: [441] } });
  });
});
