import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { projectFormationRoutes, type CivFormationRoute, type FormationRouteView } from '../../src/domain/civFormations';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';
import { legacyFormationRoutes } from './legacyFormations';

const STEPPE_ID = 'khitans-steppe-mounted-trebuchet';
const LIAODAO_ID = 'khitans-liaodao-rocket-cart';
const LIAODAO_TITLE = '精锐辽刀兵＋重型火箭推车／精锐掷矛手';
const STEPPE_WEAKNESS = '无骑士系、无长戟兵、缺血统与钻井采金法';
const LIAODAO_WEAKNESS = '辽刀兵配火箭推车耗金，怕强弓拉扯。推车打密集阵，缺金反弓可把部分或全部推车换成掷矛手，多补要留人口';
const LIAODAO_A_TECHS = ['67', '68', '74', '76', '77', '215', '377', '602'];
const FRANKS_IMPERIAL_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const catalog = { core: CORE, trees: treesJson as unknown as Trees };

const BASELINE_STEPPE: CivFormationRoute = {
  id: STEPPE_ID,
  title: '草原枪／翼骑配骆驼投石机',
  age: 4,
  units: { core: [1923], choices: [[1372], [441]] },
  techs: [1007],
  weakness: STEPPE_WEAKNESS,

  playbook: 'imperial-main-force',
  reviewIssue: 2095,
  goldTier: 'balanced',
};

function requireKhitans() {
  const khitans = civFormationContent.find((entry) => entry.civ === 'Khitans');
  const [steppe, liaodao] = legacyFormationRoutes(khitans?.routes ?? []);
  if (!khitans || !steppe || !liaodao) throw new Error('missing Khitans formation routes');
  return { khitans, steppe, liaodao };
}

async function requireViews() {
  const { khitans } = requireKhitans();
  const [steppe, liaodao] = await projectFormationRoutes('Khitans', legacyFormationRoutes(khitans.routes), catalog);
  if (!steppe?.duelHref || !steppe.productionHref || !liaodao?.duelHref || !liaodao.productionHref)
    throw new Error('missing Khitans formation projection links');
  return { steppe, liaodao };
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
  expect(decoded.config).toMatchObject({ civ: 'Khitans', age: 4, walk: 3, farm: 1, techs: [], rows });
  expect(new URL(`https://test.local${href}`).searchParams.get('techs')).toBe('');
}

describe('Khitans liaodao rocket-cart or skirmisher formation', () => {
  it('locks exact two-route order, unchanged steppe route and the rewritten liaodao route field by field', () => {
    const { khitans, steppe, liaodao } = requireKhitans();
    expect(khitans.routes.map((route) => route.id)).toEqual([
      'khitans-steppe-mounted-trebuchet',
      'khitans-liaodao-rocket-cart',
      'khitans-pikeman-skirmisher-hussar-zero-gold',
      'khitans-feudal-scouts',
      'khitans-castle-cavalry-archers',
    ]);
    expect(khitans.routes.map((route) => route.candidate)).toEqual([undefined, undefined, undefined, undefined, undefined]);
    expect(steppe).toEqual(BASELINE_STEPPE);
    expect(liaodao).toEqual({
      id: LIAODAO_ID,
      title: LIAODAO_TITLE,
      age: 4,
      units: { core: [1922], choices: [[1907], [6]] },
      techs: [1006],
      weakness: LIAODAO_WEAKNESS,

      playbook: 'imperial-main-force',
      when: '已升重装骑射且能拉扯就保留。敌阵地紧密、城堡能续才转辽刀兵护重推车，敌弓多且金紧换精矛，札甲另研。',
      goldTier: 'high',
      choiceGoldTiers: ['high', 'balanced'],
});
    expect([LIAODAO_TITLE.length, LIAODAO_WEAKNESS.length]).toEqual([18, 49]);
    expect('buildings' in liaodao).toBe(false);
    expect(liaodao.techs).toEqual([1006]);
    expect('candidate' in liaodao).toBe(false);
  });

  it('locks liaodao entity links, choice order, first-choice default projection and zero support entities', async () => {
    const { liaodao } = await requireViews();
    expect([liaodao.unavailable, liaodao.ageLabel, liaodao.candidate]).toEqual([false, '帝王时代', false]);
    expect(liaodao.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([{ id: 1922, zh: '精锐辽刀兵', href: '/unit/1922?civ=Khitans' }]);
    expect(liaodao.choiceGroups.map((group) => group.map(({ id, zh, href }) => ({ id, zh, href })))).toEqual([
      [{ id: 1907, zh: '重型火箭推车', href: '/unit/1907?civ=Khitans' }],
      [{ id: 6, zh: '精锐掷矛手', href: '/unit/6?civ=Khitans' }],
    ]);
    expect(liaodao.supportEntities.map(({ id, kind, zh, href }) => ({ id, kind, zh, href }))).toEqual([
      { id: 1006, kind: 'tech', zh: '札甲', href: '/tech/1006?civ=Khitans' },
    ]);
    expect(liaodao.actionHint).toBe('当前带入「方案 1」主力，进页后可自由换兵与调量。');
  });

  it('decodes the default mixed duel as ten liaodao plus ten heavy rocket carts with siege engineers', async () => {
    const { liaodao } = await requireViews();
    const decoded = decodeMixed(liaodao);
    expect(decoded.input.a.civ).toBe('Khitans');
    expect(decoded.input.a.age).toBe('4');
    expect(decoded.input.a.techs).toEqual(LIAODAO_A_TECHS);
    expect(decoded.input.a.techs).toContain('377');
    expect(decoded.input.a.rows).toEqual([
      { uid: '1922', qty: '10' },
      { uid: '1907', qty: '10' },
    ]);
    expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain('6');
    expect(decoded.input.a.buildings).toBeUndefined();
    expect(decoded.input.b).toMatchObject({ civ: 'Franks', age: '4', techs: FRANKS_IMPERIAL_TECHS });
    expect(decoded.input.b.rows).toEqual([
      { uid: '569', qty: '10' },
      { uid: '359', qty: '10' },
    ]);
  });

  it('decodes empty-tech continuous production as castle liaodao plus siege-workshop rocket cart in exact order', async () => {
    const { steppe, liaodao } = await requireViews();
    expectProduction(liaodao, '/production?civ=Khitans&age=4&walk=3&farm=1&techs=&rows=1922%3A82%3A1%2C1907%3A49%3A1', [
      { unit: 1922, building: 82, count: '1' },
      { unit: 1907, building: 49, count: '1' },
    ]);
    expectProduction(steppe, '/production?civ=Khitans&age=4&walk=3&farm=1&techs=&rows=1923%3A49%3A1%2C1372%3A101%3A1', [
      { unit: 1923, building: 49, count: '1' },
      { unit: 1372, building: 101, count: '1' },
    ]);
  });
});
