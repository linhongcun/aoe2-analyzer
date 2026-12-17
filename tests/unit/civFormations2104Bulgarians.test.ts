import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { projectFormationRoutes, type CivFormationRoute, type FormationRouteView } from '../../src/domain/civFormations';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';
import { legacyFormationRoutes } from './legacyFormations';

const KREPOST_ID = 'bulgarians-krepost-konnik';
const STIRRUPS_ID = 'bulgarians-stirrups-cav-hca-siege';
const BAGAINS_ID = 'bulgarians-bagains-ths-siege';
const BAGAINS_TITLE = '协议双手剑＋攻城';
const BAGAINS_WEAKNESS = '步兵腿短、远甲低，怕强弓。重投清密集兵要控火防误伤，难控可换重弩炮。拆防选重冲。协议须在城堡研究，营垒也不能出巨投';
const FRANKS_IMPERIAL_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const BAGAINS_A_TECHS = ['47', '67', '68', '74', '75', '76', '77', '215', '377', '602', '686', '875'];
const catalog = { core: CORE, trees: treesJson as unknown as Trees };

const BASELINE_ROUTES: CivFormationRoute[] = [
  {
    id: KREPOST_ID,
    title: '前线营垒＋保加利亚骑兵＋攻城器',
    age: 3,
    units: { core: [1254] },
    buildings: [1251],
    weakness: '营垒前移受石料与空间限制，马镫与巨投仍赖城堡；虽凭下马可抗游侠与长戟，仍怕满配冠军剑士海且无手推炮',

    playbook: 'castle-main-force',
    when: '石、前线空间和营垒齐备才续营垒版骑兵。缺石留免费升阶长剑，枪阵密且有木金再补弩炮。营垒不能代研马镫。',
  },
  {
    id: STIRRUPS_ID,
    title: '马镫骑兵＋重骑射',
    age: 4,
    units: { core: [474], choices: [[441], [283]] },
    techs: [685],
    weakness: '重骑射缺射手锁甲怕掷矛与长弓，且翼骑前排忌正面硬撞长戟护卫强弓阵',

    playbook: 'imperial-main-force',
    reviewIssue: 2104,
    goldTier: 'balanced',
    choiceGoldTiers: ['balanced', 'high'],
  },
];

function requireBulgarians() {
  const bulgarians = civFormationContent.find((entry) => entry.civ === 'Bulgarians');
  const [krepost, stirrups, bagains] = legacyFormationRoutes(bulgarians?.routes ?? []);
  if (!bulgarians || !krepost || !stirrups || !bagains) throw new Error('missing Bulgarians formation routes');
  return { bulgarians, krepost, stirrups, bagains };
}

async function requireViews() {
  const { bulgarians } = requireBulgarians();
  const [krepost, stirrups, bagains] = await projectFormationRoutes('Bulgarians', legacyFormationRoutes(bulgarians.routes), catalog);
  if (!krepost?.duelHref || !krepost.productionHref || !stirrups?.duelHref || !stirrups.productionHref || !bagains?.duelHref || !bagains.productionHref) {
    throw new Error('missing Bulgarians formation projection links');
  }
  return { krepost, stirrups, bagains };
}

function entityFacts(view: FormationRouteView) {
  return {
    coreUnits: view.coreUnits.map(({ id, zh, href }) => ({ id, zh, href })),
    choiceGroups: view.choiceGroups.map((group) => group.map(({ id, zh, href }) => ({ id, zh, href }))),
    supportEntities: view.supportEntities.map(({ id, kind, zh, href }) => ({ id, kind, zh, href })),
  };
}

describe('Bulgarians bagains two-handed swordsman siege formation', () => {
  it('locks exact three-route order, zero candidates, unchanged first two routes and the third route field by field', () => {
    const { bulgarians, krepost, stirrups, bagains } = requireBulgarians();
    expect(bulgarians.routes.map((route) => route.id)).toEqual([
      'bulgarians-krepost-konnik',
      'bulgarians-stirrups-cav-hca-siege',
      'bulgarians-bagains-ths-siege',
      'bulgarians-halberdier-trash-zero-gold',
      'bulgarians-feudal-men-at-arms',
    ]);
    expect(bulgarians.routes.map((route) => route.candidate)).toEqual([undefined, undefined, undefined, undefined, undefined]);
    expect(krepost).toEqual(BASELINE_ROUTES[0]);
    expect(stirrups).toEqual(BASELINE_ROUTES[1]);
    expect(bagains).toEqual({
      id: BAGAINS_ID,
      title: BAGAINS_TITLE,
      age: 4,
      units: { core: [473], choices: [[588], [548], [542]] },
      techs: [686],
      weakness: BAGAINS_WEAKNESS,

      playbook: 'imperial-main-force',
      when: '已有剑士和城堡才把协议加进双手剑。敌军密集且能控火选重投，拆防才用重冲，难控火换重弩炮。无城堡先保免费剑士升级。',
      goldTier: 'high',
      choiceGoldTiers: ["high", "balanced", "high"],
});
    expect([BAGAINS_TITLE.length, BAGAINS_WEAKNESS.length]).toEqual([8, 57]);
    expect('buildings' in bagains).toBe(false);
    expect('candidate' in bagains).toBe(false);
  });

  it('locks unit and tech detail links with Bulgarians civilization and exact mixed-choice presentation facts', async () => {
    const { bagains } = await requireViews();
    expect([bagains.unavailable, bagains.ageLabel, bagains.candidate]).toEqual([false, '帝王时代', false]);
    expect(entityFacts(bagains)).toEqual({
      coreUnits: [{ id: 473, zh: '双手剑士', href: '/unit/473?civ=Bulgarians' }],
      choiceGroups: [
        [{ id: 588, zh: '重型投石车', href: '/unit/588?civ=Bulgarians' }],
        [{ id: 548, zh: '重型冲车', href: '/unit/548?civ=Bulgarians' }],
        [{ id: 542, zh: '重型弩炮', href: '/unit/542?civ=Bulgarians' }],
      ],
      supportEntities: [{ id: 686, kind: 'tech', zh: '协议', href: '/tech/686?civ=Bulgarians' }],
    });
    const allHrefs = [...bagains.coreUnits, ...bagains.choiceGroups.flat(), ...bagains.supportEntities].map((entity) => entity.href);
    expect(allHrefs.every((href) => href.includes('?civ=Bulgarians'))).toBe(true);
    expect(bagains.actionHint).toBe('当前带入「方案 1」主力，进页后可自由换兵与调量。');
  });

  it('decodes mixed duel as ten two-handed swordsmen plus ten heavy onagers without the alternative siege units', async () => {
    const { bagains } = await requireViews();
    const params = new URL(`https://test.local${bagains.duelHref}`).searchParams;
    expect(params.get('m')).toBe('mix');
    const decoded = decodeMixedDuel(params);
    expect(decoded.errors).toEqual([]);
    expect(decoded.input.a.civ).toBe('Bulgarians');
    expect(decoded.input.a.age).toBe('4');
    expect(decoded.input.a.techs).toEqual(BAGAINS_A_TECHS);
    expect(decoded.input.a.techs).toContain('686');
    expect(decoded.input.a.rows).toEqual([
      { uid: '473', qty: '10' },
      { uid: '588', qty: '10' },
    ]);
    expect(decoded.input.a.rows.map((row) => [row.uid, row.qty])).toEqual([
      ['473', '10'],
      ['588', '10'],
    ]);
    expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain('548');
    expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain('542');
    expect(decoded.input.b.civ).toBe('Franks');
    expect(decoded.input.b.age).toBe('4');
    expect(decoded.input.b.techs).toEqual(FRANKS_IMPERIAL_TECHS);
    expect(decoded.input.b.rows).toEqual([
      { uid: '569', qty: '10' },
      { uid: '359', qty: '10' },
    ]);
  });

  it('decodes continuous production as empty-tech barracks plus siege-workshop rows in exact order', async () => {
    const { bagains } = await requireViews();
    expect(bagains.productionHref).toBe('/production?civ=Bulgarians&age=4&walk=3&farm=1&techs=&rows=473%3A12%3A1%2C588%3A49%3A1');
    const href = bagains.productionHref!;
    expect(new URL(`https://test.local${href}`).searchParams.get('techs')).toBe('');
    const decoded = decodeProduction(new URL(`https://test.local${href}`).search);
    expect(decoded.errors).toEqual([]);
    expect(decoded.config).toMatchObject({ civ: 'Bulgarians', age: 4, walk: 3, farm: 1, techs: [] });
    expect(decoded.config.rows).toEqual([
      { unit: 473, building: 12, count: '1' },
      { unit: 588, building: 49, count: '1' },
    ]);
    expect(decoded.config.rows.map((row) => row.unit)).not.toContain(548);
    expect(decoded.config.rows.map((row) => row.unit)).not.toContain(542);
  });

  it('keeps the first two route projections aligned with their unchanged structures', async () => {
    const { krepost, stirrups } = await requireViews();
    expect(krepost.duelHref).toBe('/duel?a=1254.Bulgarians.3.c&b=38.Franks.3.c&m=r');
    expect(krepost.productionHref).toBe('/production?civ=Bulgarians&age=3&walk=3&farm=1&techs=&rows=1254%3A1251%3A1');
    expect(stirrups.productionHref).toBe('/production?civ=Bulgarians&age=4&walk=3&farm=1&techs=&rows=474%3A87%3A1%2C441%3A101%3A1');
    const params = new URL(`https://test.local${stirrups.duelHref}`).searchParams;
    const decoded = decodeMixedDuel(params);
    expect(decoded.errors).toEqual([]);
    expect(decoded.input.a.rows).toEqual([
      { uid: '474', qty: '10' },
      { uid: '441', qty: '10' },
    ]);
    expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain('283');
  });
});
