import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { projectFormationRoutes, type CivFormationRoute, type FormationRouteView } from '../../src/domain/civFormations';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';
import { legacyFormationRoutes } from './legacyFormations';

const CAMEL_ARCHER_ID = 'berbers-hussar-camel-archer';
const ZERO_CASTLE_ID = 'berbers-camel-genitour-zero-castle';
const ZERO_GOLD_ID = 'berbers-hussar-genitour-zero-gold';
const ZERO_CASTLE_TITLE = '无城堡时，精锐标枪骑兵配重装骆驼兵或冠军剑士';
const CAMEL_ARCHER_WEAKNESS = '柏柏尔无长戟兵、劲弩手、游侠、重型冲车、重型投石车、大型箭塔与炮塔，缺帕提亚战术、软甲、建筑学与双人锯';
const ZERO_CASTLE_WEAKNESS = '敌骑多用折价骆驼。长戟护弓时可换冠军，仍耗金。断金补翼骑，遇强步兵群可补火枪。无城堡不计骆驼回血和征招。';
const ZERO_GOLD_WEAKNESS = '怕贴身最小射程死区卡位、重步海与缺硬攻城手段，遇波斯免金弩配翼骑须分兵拉扯；断金指补兵阶段';
const BERBERS_MIXED_TECHS = ['39', '47', '67', '68', '75', '80', '81', '82', '199', '200', '201', '211', '212', '219', '435', '437'];
const FRANKS_IMPERIAL_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const catalog = { core: CORE, trees: treesJson as unknown as Trees };

const BASELINE_ROUTES: CivFormationRoute[] = [
  {
    id: CAMEL_ARCHER_ID,
    title: '折价翼骑兵＋精锐骆驼射手',
    age: 4,
    units: { core: [441, 1009] },
    techs: [579],
    weakness: CAMEL_ARCHER_WEAKNESS,

    playbook: 'imperial-main-force',
    reviewIssue: 2111,
    goldTier: 'balanced',
  },
  {
    id: ZERO_GOLD_ID,
    title: '零城堡断金：折价翼骑兵＋精锐标枪骑兵',
    age: 4,
    units: { core: [441, 1012] },
    weakness: ZERO_GOLD_WEAKNESS,

    playbook: 'imperial-main-force',
    reviewIssue: 2111,
    goldTier: 'low',
  },
];

function requireBerbers() {
  const berbers = civFormationContent.find((entry) => entry.civ === 'Berbers');
  const [camelArcher, zeroCastle, zeroGold] = legacyFormationRoutes(berbers?.routes ?? []);
  if (!berbers || !camelArcher || !zeroCastle || !zeroGold) throw new Error('missing Berbers formation routes');
  return { berbers, camelArcher, zeroCastle, zeroGold };
}

async function requireViews() {
  const { berbers } = requireBerbers();
  const [camelArcher, zeroCastle, zeroGold] = await projectFormationRoutes('Berbers', legacyFormationRoutes(berbers.routes), catalog);
  if (
    !camelArcher?.duelHref ||
    !camelArcher.productionHref ||
    !zeroCastle?.duelHref ||
    !zeroCastle.productionHref ||
    !zeroGold?.duelHref ||
    !zeroGold.productionHref
  ) {
    throw new Error('missing Berbers formation projection links');
  }
  return { camelArcher, zeroCastle, zeroGold };
}

function decodeMixed(view: FormationRouteView) {
  const params = new URL(`https://test.local${view.duelHref}`).searchParams;
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect([decoded.errors, decoded.sharedErrors, decoded.sideErrors.a, decoded.sideErrors.b]).toEqual([[], [], [], []]);
  return decoded;
}

function expectProduction(view: FormationRouteView, href: string, rows: { unit: number; building: number; count: string }[]) {
  expect(view.productionHref).toBe(href);
  const decoded = decodeProduction(new URL(`https://test.local${href}`).search);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Berbers', age: 4, walk: 3, farm: 1, techs: [], rows });
  expect(new URL(`https://test.local${href}`).searchParams.get('techs')).toBe('');
}

describe('Berbers zero-castle genitour camel or champion formation', () => {
  it('locks exact three-route order, zero candidates, unchanged outer routes and the zero-castle route field by field', () => {
    const { berbers, camelArcher, zeroCastle, zeroGold } = requireBerbers();
    expect(berbers.routes.map((route) => route.id)).toEqual([
      'berbers-hussar-camel-archer',
      'berbers-camel-genitour-zero-castle',
      'berbers-hussar-genitour-zero-gold',
      'berbers-heavy-camel-camel-archer-high-gold',
      'berbers-feudal-scouts',
      'berbers-castle-knights',
    ]);
    expect(berbers.routes.map((route) => route.candidate)).toEqual([undefined, undefined, undefined, undefined, undefined, undefined]);
    expect(camelArcher).toEqual(BASELINE_ROUTES[0]);
    expect(zeroGold).toEqual(BASELINE_ROUTES[1]);
    expect(zeroCastle).toEqual({
      id: ZERO_CASTLE_ID,
      title: ZERO_CASTLE_TITLE,
      age: 4,
      units: { core: [1012], choices: [[330], [567]] },
      weakness: ZERO_CASTLE_WEAKNESS,

      playbook: 'imperial-main-force',
      when: '无城堡可沿既有马厩换重装骆驼护标枪骑兵。步兵多且已有剑士才把骆驼换冠军。金断时止补金兵，翼骑另走原第三路。',
      goldTier: 'balanced',
});
    expect([ZERO_CASTLE_TITLE.length, ZERO_CASTLE_WEAKNESS.length]).toEqual([22, 52]);
    expect('buildings' in zeroCastle).toBe(false);
    expect('techs' in zeroCastle).toBe(false);
    expect('candidate' in zeroCastle).toBe(false);
  });

  it('locks zero-castle entity links, genitour-first order, camel default and zero support entities', async () => {
    const { zeroCastle } = await requireViews();
    expect([zeroCastle.unavailable, zeroCastle.ageLabel, zeroCastle.candidate]).toEqual([false, '帝王时代', false]);
    expect(zeroCastle.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([{ id: 1012, zh: '精锐标枪骑兵', href: '/unit/1012?civ=Berbers' }]);
    expect(zeroCastle.choiceGroups.map((group) => group.map(({ id, zh, href }) => ({ id, zh, href })))).toEqual([
      [{ id: 330, zh: '重装骆驼兵', href: '/unit/330?civ=Berbers' }],
      [{ id: 567, zh: '冠军剑士', href: '/unit/567?civ=Berbers' }],
    ]);
    expect(zeroCastle.supportEntities).toEqual([]);
    expect(zeroCastle.actionHint).toBe('当前带入「方案 1」主力，进页后可自由换兵与调量。');
  });

  it('decodes the zero-castle default mixed duel as ten genitours plus ten heavy camels without castle recovery or conscription', async () => {
    const { zeroCastle } = await requireViews();
    const decoded = decodeMixed(zeroCastle);
    expect(decoded.input.a.civ).toBe('Berbers');
    expect(decoded.input.a.age).toBe('4');
    expect(decoded.input.a.techs).toEqual(BERBERS_MIXED_TECHS);
    expect(decoded.input.a.techs).not.toContain('579');
    expect(decoded.input.a.rows).toEqual([
      { uid: '1012', qty: '10' },
      { uid: '330', qty: '10' },
    ]);
    expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain('567');
    expect(decoded.input.a.buildings).toBeUndefined();
    expect(decoded.input.b).toMatchObject({ civ: 'Franks', age: '4', techs: FRANKS_IMPERIAL_TECHS });
    expect(decoded.input.b.rows).toEqual([
      { uid: '569', qty: '10' },
      { uid: '359', qty: '10' },
    ]);
  });

  it('decodes continuous production defaults as genitour archery range plus camel stable and keeps outer route rows intact', async () => {
    const { camelArcher, zeroCastle, zeroGold } = await requireViews();
    expectProduction(zeroCastle, '/production?civ=Berbers&age=4&walk=3&farm=1&techs=&rows=1012%3A87%3A1%2C330%3A101%3A1', [
      { unit: 1012, building: 87, count: '1' },
      { unit: 330, building: 101, count: '1' },
    ]);
    expectProduction(camelArcher, '/production?civ=Berbers&age=4&walk=3&farm=1&techs=&rows=441%3A101%3A1%2C1009%3A82%3A1', [
      { unit: 441, building: 101, count: '1' },
      { unit: 1009, building: 82, count: '1' },
    ]);
    expectProduction(zeroGold, '/production?civ=Berbers&age=4&walk=3&farm=1&techs=&rows=441%3A101%3A1%2C1012%3A87%3A1', [
      { unit: 441, building: 101, count: '1' },
      { unit: 1012, building: 87, count: '1' },
    ]);
  });
});
