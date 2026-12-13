/**
 * Consolidated civ formations skeleton (56 civs / 133 routes), tower/donjon garrison & strategy sync
 * (issues 1758 / 1857 / 1858 / 1859 / 1860 / 1874 / 1931 / 2048 / 2070) and rank source counterfactuals + price stages (issue 1707).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import formations from '../../data/content/civ-formations.json';
import treesJson from '../../data/game/trees.json';
import { validateDocument } from '../../scripts/content-schema.mjs';
import { civByEn } from '../../src/data';
import { ARMY_RESEARCH } from '../../src/data/armyResearch';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { litTreeIds } from '../../src/domain/availabilityAge';
import { buildBuildingCivRank, buildBuildingCivRankBase, projectBuildingCivRank, quantizeBuildingRankMetric } from '../../src/domain/buildingCivRank';
import { MANUAL_BUILDING_CIV_BONUSES } from '../../src/domain/buildingEffects.manual';
import { simulateBuilding } from '../../src/domain/buildingSim';
import { projectFormationRoutes, type CivFormationRoute } from '../../src/domain/civFormations';
import type { VisibleDiscount } from '../../src/domain/costDiscount';
import { damageBreakdown, damageSources } from '../../src/domain/damageBreakdown';
import { DAT, toEffects } from '../../src/domain/datEffects';
import { costSum, duel, fighterFrom } from '../../src/domain/duel';
import { isDuelExcludedUnit } from '../../src/domain/duelBudget';
import { parseSide, type SideSpec } from '../../src/domain/duelState';
import { applicableTrainingTechs, quoteTraining } from '../../src/domain/duelTrainingCost';
import { BONUS_SRC, GENERIC_FX, TEAM_BONUSES, TEAM_BUILDING_BONUSES, TECH_EFFECTS } from '../../src/domain/effects';
import { MANUAL_CIV_BONUSES, MANUAL_TEAM_BONUSES } from '../../src/domain/effects.manual';
import { GENERAL_GARRISON_DATA } from '../../src/domain/garrison/types';
import { SECONDARY_GARRISON_PRIMARY } from '../../src/domain/garrison/variants';
import { calculateGeneralGarrison, readGeneralGarrison } from '../../src/domain/garrisonGeneral';
import { calculateGarrisonHealing, DEFAULT_HEALING_CONFIG } from '../../src/domain/garrisonHealing';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { mixedFight, mixedFighterError } from '../../src/domain/mixedFight';
import { calculateProduction, decodeProduction, DEFAULT_PRODUCTION, productionBuildings } from '../../src/domain/production';
import { collectRankSources } from '../../src/domain/rankSource';
import { baseStats, makeSimContext, presetUpTo, simTechs, simulate, type SimStep } from '../../src/domain/simulator';
import type { Building, Effect, Tech, Trees, Unit } from '../../src/domain/types';
import { buildCivRankDuelHref, buildUnitCivRank, quantizeRankMetric, supportsUnitCivRank } from '../../src/domain/unitCivRank';
import { projectRankTrainingQuote, unitAutoDifferences, unitRankTriggers } from '../../src/domain/unitCivRankSources';
import { deriveRowUniqueTechs } from '../../src/domain/unitCivRankUniqueTech';
import { finalizeUnitPrice, unitCost, type AppliedCostOp, type UnitCostTech } from '../../src/domain/unitCost';
import { unitOptionLabel } from '../../src/domain/unitOptionLabel';
import { isUnavail, resolve } from '../../src/features/duel/logic/duelSide';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
const trees = treesJson as unknown as Trees;
const catalog = { core: CORE, trees };
const simCtx = makeSimContext(CORE.techs, trees);
const unit = (id: number) => CORE.unitById[id]!;
const building = (id: number) => CORE.buildingById[id]!;
const byCiv = new Map(civFormationContent.map((entry) => [entry.civ, entry] as const));
const allRoutes = civFormationContent.flatMap((entry) => entry.routes.map((route) => [entry.civ, route] as const));
const formationWeaknessLock = {
  'armenians-composite-bowman-infantry': '复合弓射程仅7，怕强弓，难打高抗攻城器。金紧或抗重骑用长戟，金足可换冠军。城堡研究费雷特斯给冠军加血，长戟不受益',
  'aztecs-garland-infantry': '两种搭档都耗金，也怕强弓拉扯。已升剑士线优先用冠军剑士，敌方步兵多且城堡能持续补兵时才考虑转精锐豹勇士。',
  'khmer-hussar-heavy-scorpion': '高棉无手推炮、重型投石车、游侠、冠军剑士与骆驼系，缺扳指、步兵钢甲、护卫、软甲、双人锯与行会',
  'portuguese-cavalier-gunpowder-bbc': '耗金高。封闭图窄口步弓密集、城堡有余力且能付升级费，可换精锐风琴炮代火枪，多弹齐射无溅射，留炮拆防。默认PK未选火绳枪',
  'danes-jomsviking-so-skirmisher': '无劲弩、火枪、手推炮、重骑与游侠。重型投石车自动交战极易误伤前排约姆斯，须控火或拉距。重骑压线且城堡忙时兵营可暂补长戟',
  'danes-hmc-jomsviking-ram': '重装骑马弩怕重骑、强弓和精锐掷矛，靠约姆斯护住前排。重骑压线且城堡忙时，可从兵营临时补长戟拦骑',
  'celts-halberdier-siege-deathball': '无手推炮且缺护腕、扳指，阵地怕敌炮点名；重投混近战极易误伤清光己方长戟前排，须手动控火',
  'ethiopians-siege-onager-skirmisher': '扭绞机重投链成本高且未成型怕骑兵拉扯；大半径溅射同步放大友伤，严禁混战贴脸盲砸',
  'ethiopians-arbalester-halberdier-bbc': '仅长枪升级免费，长戟须付费升级，正面护弓炮。重骑常绕侧可从马厩补重装骆驼追防，城堡研究龙脉后才少受骑乘单位3点伤害',
  'slavs-druzhina-infantry-hussar-siege': '皇家卫队与征招依赖城堡；贴身步兵极易吃满己方重投友伤致自爆，须分线或手动控火',
  'china-chu-ko-nu': '遇长戟护弓，留轻骑侧袭，补长戟守线，金足可换冠军。野战精锐火矛兵争木金。巨投少量拆防，PK 不带，生产另占一座城堡。',
  'lithuanians-winged-hussar-handcannon': '翼骑不享圣物加攻且缺鼓风炉，正面硬撞长戟护卫强弓阵极易速崩，须绕侧或补掷矛、攻城器',
  'bulgarians-stirrups-cav-hca-siege': '重骑射缺射手锁甲怕掷矛与长弓，且翼骑前排忌正面硬撞长戟护卫强弓阵',
  'italians-genoese-hussar-bbc': '无长戟、游侠、重投、重弩炮与骆驼；翼骑前排单薄，忌无微操正面硬接满配游侠＋劲弩双金',
  'italians-pirotechnia-hc-hussar-bbc': '烟火之术与征招依赖城堡；翼骑前排单薄，忌无微操正面硬接满配游侠＋劲弩双金',
  'koreans-war-wagon-halberdier': '战车依赖城堡且 1.00s 高前摇无法单独风筝长戟海，须靠前排护卫；长戟线缺鼓风炉',
  'hindustani-handcannon-hussar': '火枪与翼骑同耗食物受经济与金流制约；翼骑前排怕强步兵＋劲弩混编正面绞杀，火枪射速慢须防崩线',
  'bulgarians-krepost-konnik': '营垒前移受石料与空间限制，马镫与巨投仍赖城堡；虽凭下马可抗游侠与长戟，仍怕满配冠军剑士海且无手推炮',
  'georgians-monaspa-field': '骑射缺扳指锁甲须靠阿兹瑙里满人口；莫纳斯帕成群（≥25）或抢高地可撼游侠，仍忌撞长戟海',
  'wei-heavy-cavalry-heavy-scorpion': '双金与弩炮升级负担重，成型前怕拉扯与长戟；帝王混编配曹操光环减损显著，但严防曹操前排暴毙',
  'wei-hussar-xianbei': '鲜卑充能多箭后期输出上限有限，帝王配曹操光环可大幅减损但严防暴毙，终局仍须转重骑与弩炮',
  'wu-jian-heiguang-frontline': '重装黑光铠骑兵耗金且怕长戟阵；剑士低血变身扣远甲畏强弓齐射，仅作低成本过渡前排',
  'jurchens-steppe-siege-field': '开阔地可单用草原枪。先保前排数量，阵地压制再补掷弹兵或重型火箭推车。四种兵都耗金，铁浮屠的近战盾不挡远程攻击。',
  'mapuche-kona-bolas': '科那缺血统与全部骑甲，开伤员增伤仍忌正面硬拼长矛、重骑与冠军，须靠掷石绳骑拉扯',
  'mapuche-kona-slinger': '科那缺血统与全部骑甲，开伤员增伤仍忌正面硬拼长矛、重骑与冠军，须靠投石手掩护拉扯',
  'mapuche-imperial-bolas-hold': '长戟守点省金。科那缺骑甲，要留拉扯空间。布图马普另花食金研究，未研别算折扣。步兵压线可补投石手。',
  'teutons-paladin-skirmisher': '游侠耗金，掷矛射程短，怕骑射拉扯。烈堤司无视护甲，可用长戟兵掩护已有火枪手集火。敌少且能安全操作时才考虑僧侣招降',
  'britons-castle-crossbow-pikeman': '骑兵能绕到弩手身边时再补长枪兵。城堡能持续出兵、战线固定且需要射程时再考虑长弓兵',
  'britons-imperial-arbalester-halberdier': '弓群有余、经济够再升劲弩手。骑兵压力大时升长戟兵，拆固定防御可留城堡出巨投',
  'tatars-steppe-hca-zero-castle': '无城堡缺征招，PK 要取消丝护甲。攻城武器厂升重型冲车拆防，建城可造巨型投石机，丝护甲和帖木儿攻城术另研。',
  'byzantines-cataphract': '城堡忙时，先靠兵营的折扣长戟和靶场的折扣精锐掷矛撑线。步兵持续压阵再补甲胄、酌研后勤学，长戟挡不住重骑再补重装骆驼',
  'mayans-arbalester-eagle-field': '双金吃紧遇群弓，靶场升精锐掷矛手后每名25食35木，无需城堡。多投一矛须在城堡研究胡尔切掷矛兵，一次花300食300金',
  'huns-hussar-hca': '翼骑正面弱于重骑，骑射仍耗金。拆塔可选重型冲车或巨投。城堡可出答刺罕骑兵，研究掠夺者后马厩也能出，精锐另升',
  'bengalis-elephant-elephant-archer': '大乘仅让村民和僧侣少占10%人口，双象不减费。金紧遇枪兵，留前排象兵，靶场改出精锐掷矛手。补象仍耗食金',
  'burmese-champion-skirmisher': '掷矛手缺两级射手护甲，怕强弓和骑射消耗。已有马厩和曼尼普尔马加成时可用翼骑绕侧，路封则借地形和前排掩护，别硬冲',
  'dravidians-halberdier-elephant-archer': '怕精锐掷矛手成群。已升冠军剑士和乌兹钢、能贴近且有余金时，可用冠军换掉部分长戟兵，留些长戟反骑。',
  'romans-halberdier-heavy-scorpion': '罗马无重投和手推炮，重弩怕敌重投与火炮。可转罗马军配百夫长。未建城堡时，已有骑士线且有余金可补重装骑士',
  'romans-legionary-centurion-push': '近战怕枪弓拉扯与分割，百夫长少时难压制。城堡队列忙时先查野战军，未研究就不计训练提速和冲锋',
  'malians-light-cavalry-gbeto': '轻骑怕长戟，适合侧袭。遇长戟护弓，步兵升级齐、有余金可换冠军守线，别追骑射。攻城器按需另补。',
  'poles-obuch-arbalest': '奥布奇须接敌破甲，劲弩手要及时跟进。城堡排队、双金续兵压力大，需机动时选翼骑。',
  'shu-crossbow-arbalester': '无步弓不强转。轻骑追击，警戒箭塔守点。缺铸铁、鼓风炉和血统。弩箭匣占城堡研究，不享弓科折扣，在此强化劲弩、不强化塔。',
  'shu-arbalester-anti-cavalry': '重骑压线，先用兵营长戟护弓。城堡有空且金够再换白毦。盘蛇阵须在城堡研究，长戟与白毦靠近同类或彼此才加生命。',
  'vietnamese-halberdier-rattan': '骑兵封路时换长戟守线。藤弓等量时训练用金相同，仍需城堡和木金。长戟另需食木、兵营升级和人口。',
  'malay-elite-elephant-arbalester': '有弓群且金足再升精锐象兵和劲弩手。用劲弩清长戟，仍要防僧侣招降',
  'malay-two-handed-swordsman-sustain': '强征兵役要先花食金研究，之后双手剑士补兵免金，仍怕强弓和重骑。断金只能护住已有劲弩，新训仍耗金',
} as const;
const pair = <C extends Parameters<typeof quantizeRankMetric>[0]>({ col, before, after }: { col: C; before: number; after: number }) => [
  col,
  quantizeRankMetric(col, before),
  quantizeRankMetric(col, after),
];
function canonical(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, canonical(x)]));
  }
  return v;
}
function trainingFixture(u: Unit, civ: string, age: number, ids: number[]) {
  const costs = applicableTrainingTechs(simCtx, u, civ, age);
  const avail = simTechs(simCtx, u, civ);
  const ok = new Set(avail.map(({ t }) => t.id));
  const sel = new Set(ids);
  const discounts: VisibleDiscount[] = [];
  const ops = new Map<number, AppliedCostOp[]>();
  const quote = quoteTraining(u, civ, age, sel, costs, ok, undefined, {
    discountProbe: { onVisible: (item) => discounts.push(item) },
    onAppliedOps: (id, item) => ops.set(id, item),
  });
  const totalCost = Object.values(quote.price.cost).reduce((sum, n) => sum + (n ?? 0), 0);
  const gold = quote.price.cost.Gold ?? 0;
  const estimatedCost = costs.some((e) => e.partial || !e.supported) || !!(quote.price.undecoded.length || quote.price.discount.unsupported.length);
  const rankQuote = projectRankTrainingQuote(u.id, civ, quote, estimatedCost, discounts, ops);
  const s = simulate(simCtx, u, civ, age, sel, new Set());
  const combatKind = s.rof > 0 ? 'normal' : 'non-attacking';
  const uniqueTechs = deriveRowUniqueTechs({
    ctx: simCtx, unit: u, civ, age, combatKind, avail, costs, sel, selTechIds: ids, validTechIds: ok,
    after: { ...s, dps: s.rof > 0 ? s.atk / s.rof : null, totalCost, gold, estimatedCost },
  });
  return { quote, rankQuote, uniqueTechs, totalCost, gold, estimatedCost };
}

describe('Civ formations skeleton, schema, strategy sync & 133 runtime projections', () => {
  it('enforces 56 civs / 133 routes schema, fail-closed mutations, byte budget & untouched canonical hash', () => {
    expect([civFormationContent.length, allRoutes.length]).toEqual([56, 133]);
    expect(allRoutes.filter(([, r]) => !r.units.core.length && r.units.choices?.length)).toHaveLength(8);
    expect(allRoutes.filter(([, r]) => r.units.core.length && r.units.choices?.length)).toHaveLength(17);
    expect(allRoutes.filter(([, r]) => r.buildings?.length || r.techs?.length)).toHaveLength(23);
    expect(allRoutes.filter(([, r]) => r.candidate === true).map(([, r]) => r.id)).toEqual(['vietnamese-halberdier-rattan', 'poles-obuch-arbalest', 'aztecs-eagle-skirmisher', 'incas-champi-candidate', 'shu-arbalester-anti-cavalry']);
    expect(readFileSync('data/content/civ-formations.json').byteLength).toBeLessThanOrEqual(451924);
    for (const entry of civFormationContent) {
      expect(new Set(entry.routes.map((r) => r.id)).size).toBe(entry.routes.length);
      for (const r of entry.routes) expect(r.weakness.length > 0 && r.weakness.length <= 60).toBe(true);
    }

    expect(validateDocument('data/content/civ-formations.json', formations).valid).toBe(true);
    const badCase = (fn: (r: CivFormationRoute) => void) => {
      const bad = structuredClone(formations);
      fn(bad[0]!.routes[0]! as CivFormationRoute);
      return validateDocument('data/content/civ-formations.json', bad).valid;
    };
    expect([
      badCase((r) => Object.assign(r, { extra: 1 })),
      badCase((r) => { r.id = 'bad slug'; }),
      badCase((r) => { r.weakness = ''; }),
      badCase((r) => { r.weakness = '长'.repeat(61); }),
      badCase((r) => { r.units = { core: [] }; }),
      badCase((r) => { r.units = { core: [], choices: [[4]] }; }),
      badCase((r) => { r.age = 1 as never; }),
    ]).toEqual([false, false, false, false, false, false, false]);

    // Untouched 126 routes canonical hash (Issue 2070)
    const touchedIds = new Set(['georgians-monaspa-field', 'wei-heavy-cavalry-heavy-scorpion', 'wei-hussar-xianbei', 'wu-jian-heiguang-frontline', 'jurchens-steppe-siege-field', 'mapuche-kona-bolas', 'mapuche-kona-slinger']);
    expect(touchedIds.size).toBe(7);
    const untouched = civFormationContent.map((e) => ({ ...e, routes: e.routes.filter((r) => !touchedIds.has(r.id)) }));
    expect(untouched.flatMap((e) => e.routes)).toHaveLength(126);
    expect(createHash('sha256').update(JSON.stringify(canonical(untouched))).digest('hex')).toBe('ba968c8e5dd775382c69a744ede363aa631ae6dcfba2b812a1e14b309ffd2775');
    expect(Object.keys(formationWeaknessLock)).toHaveLength(45);
    const routeById = new Map(allRoutes.map(([, route]) => [route.id, route] as const));
    const armeniansComposite = routeById.get('armenians-composite-bowman-infantry');
    expect([armeniansComposite?.title, armeniansComposite?.units.core, armeniansComposite?.units.choices, armeniansComposite?.candidate]).toEqual(['精锐复合弓箭手＋长戟兵／费雷特斯冠军剑士', [1802], [[359], [567]], undefined]);
    const jurchensField = routeById.get('jurchens-steppe-siege-field');
    expect([jurchensField?.title, jurchensField?.units.core, jurchensField?.units.choices, jurchensField?.candidate]).toEqual(['野战前排选草原枪或铁浮屠，火药按需补', [], [[1372], [1910]], undefined]);
    for (const [id, weakness] of Object.entries(formationWeaknessLock)) {
      const route = routeById.get(id);
      expect(route, id).toBeDefined();
      if (!route) throw new Error(`missing formation route ${id}`);
      expect(route.weakness, id).toBe(weakness);
      expect([route.weakness.length > 0, route.weakness.length <= 60, route.weakness.includes('/'), route.weakness.includes('+')], id).toEqual([true, true, false, false]);
    }
    const forbiddenTerms = ['异教', '信念', '贸易', '商路', '队友', '团战', '同盟', '盟友', '团队', '2v2', '3v3', '4v4'];
    const serializedFormations = JSON.stringify(civFormationContent);
    expect(forbiddenTerms.filter((term) => serializedFormations.includes(term))).toEqual([]);
  });
  it('projects all 133 formation routes into valid duel & production links and verifies early Castle unlocks', async () => {
    const forbiddenHrefs = ['#/construction', '#/team-plan', '#/matchup', '#/maps'];
    const def: SideSpec = { uid: 4, civ: 'Britons', age: 4, ageSet: true, techs: [] };
    let single = 0;
    let mixed = 0;
    for (const entry of civFormationContent) {
      const views = await projectFormationRoutes(entry.civ, entry.routes, catalog);
      expect(views).toHaveLength(entry.routes.length);
      for (const view of views) {
        expect(view.unavailable).toBe(false);
        expect(view.duelHref && view.productionHref).toBeTruthy();
        for (const href of [view.duelHref!, view.productionHref!]) {
          expect(forbiddenHrefs.some((x) => href.includes(x))).toBe(false);
          expect(href).not.toContain('1260');
        }
        const duelUrl = new URL(`https://test.local${view.duelHref}`);
        if (duelUrl.searchParams.get('m') === 'mix') {
          mixed++;
          const decoded = decodeMixedDuel(duelUrl.searchParams);
          expect(decoded.errors, view.route.id).toEqual([]);
          expect(resolveMixedSide(simCtx, CORE, decoded.input.a, 'a').errors).toEqual([]);
          expect(resolveMixedSide(simCtx, CORE, decoded.input.b, 'b').errors).toEqual([]);
          if (view.route.id === 'jurchens-castle-steppe-siege') {
            expect([decoded.input.a.age, decoded.input.a.rows.map((r) => Number(r.uid)), decoded.input.a.techs.includes('377')]).toEqual(['3', [1370, 1904], true]);
          }
        } else {
          single++;
          for (const key of ['a', 'b'] as const) {
            const side = parseSide(duelUrl.searchParams.get(key), def);
            const res = resolve(simCtx, CORE.unitById, side, side.uid);
            expect(isUnavail(res), view.route.id).toBe(false);
            if (!isUnavail(res)) {
              expect(mixedFighterError(res.F)).toBeNull();
              if (key === 'a' && view.route.id === 'persians-castle-parthian-cav-archer') {
                expect([res.age, res.sel.has(436), res.S.hp, res.S.ma, res.S.pa]).toEqual([3, true, 70, 3, 4]);
              }
            }
          }
        }
        const prod = decodeProduction(new URL(`https://test.local${view.productionHref}`).search);
        expect(prod.errors, view.route.id).toEqual([]);
        expect([prod.config.civ, prod.config.age]).toEqual([entry.civ, view.route.age]);
        for (const row of prod.config.rows) expect(productionBuildings(catalog, prod.config, unit(row.unit))).toContain(row.building);
      }
    }
    expect({ single, mixed }).toEqual({ single: 19, mixed: 114 });
    // Jurchens Castle Siege Engineers (377) on 1904 & 279 -> rng 8
    for (const uid of [1904, 279] as const) {
      const sel = presetUpTo(simTechs(simCtx, unit(uid), 'Jurchens'), 3, 'Jurchens');
      expect([sel.has(377), simulate(simCtx, unit(uid), 'Jurchens', 3, sel, new Set()).rng]).toEqual([true, 8]);
    }
  }, 30000);

  it('locks Huns hussar heavy cavalry archer defaults without siege or Tarkan unlock extras', async () => {
    const huns = byCiv.get('Huns');
    if (!huns) throw new Error('missing Huns formation content');
    const [paladin, hussar] = huns.routes;
    if (!paladin || !hussar) throw new Error('missing Huns formation routes');
    expect(huns.routes.map((route) => route.id)).toEqual(['huns-paladin-hca', 'huns-hussar-hca']);
    expect(paladin).toMatchObject({ id: 'huns-paladin-hca', title: '游侠＋折价重装骑射手', age: 4, units: { core: [569, 474] }, weakness: '双金线路持续黄金消耗高且无草原枪兵' });
    expect(hussar).toMatchObject({ id: 'huns-hussar-hca', title: '翼骑兵＋折价重装骑射手', age: 4, units: { core: [441, 474] }, weakness: formationWeaknessLock['huns-hussar-hca'] });
    expect(hussar.candidate).toBeUndefined();
    const views = await projectFormationRoutes('Huns', huns.routes, catalog);
    const view = views[1];
    if (!view?.duelHref || !view.productionHref) throw new Error('missing Huns formation projection links');
    expect(view.unavailable).toBe(false);
    const duelParams = new URL(`https://test.local${view.duelHref}`).searchParams;
    expect(duelParams.get('m')).toBe('mix');
    const decodedDuel = decodeMixedDuel(duelParams);
    expect(decodedDuel.errors).toEqual([]);
    expect(decodedDuel.input.a.civ).toBe('Huns');
    expect(decodedDuel.input.a.age).toBe('4');
    expect(decodedDuel.input.a.rows).toEqual([{ uid: '441', qty: '10' }, { uid: '474', qty: '10' }]);
    expect(decodedDuel.input.a.techs).not.toContain('483');
    expect(decodedDuel.input.a.rows.map((row) => row.uid).filter((uid) => ['755', '757', '886', '887', '548', '331'].includes(uid))).toEqual([]);
    expect(decodedDuel.input.a.buildings).toBeUndefined();
    expect(view.productionHref).toBe('/production?civ=Huns&age=4&walk=3&farm=1&techs=&rows=441%3A101%3A1%2C474%3A87%3A1');
    const decodedProd = decodeProduction(new URL(`https://test.local${view.productionHref}`).search);
    expect(decodedProd.errors).toEqual([]);
    expect(decodedProd.config).toMatchObject({ civ: 'Huns', age: 4, walk: 3, farm: 1, techs: [] });
    expect(decodedProd.config.rows).toEqual([{ unit: 441, building: 101, count: '1' }, { unit: 474, building: 87, count: '1' }]);
    expect(decodedProd.config.techs).not.toContain(483);
    expect(decodedProd.config.rows.map((row) => row.unit).filter((uid) => [755, 757, 886, 887, 548, 331].includes(uid))).toEqual([]);
  });

  it('locks Bengalis double-elephant defaults without unique tech production extras or skirmisher substitution', async () => {
    const bengalis = byCiv.get('Bengalis');
    const [ratha, doubleElephants] = bengalis?.routes ?? [];
    if (!bengalis || !ratha || !doubleElephants) throw new Error('missing Bengalis formation routes');
    expect(bengalis.routes.map((route) => route.id)).toEqual(['bengalis-light-cav-ratha', 'bengalis-elephant-elephant-archer']);
    expect(ratha).toMatchObject({
      id: 'bengalis-light-cav-ratha',
      title: '零粮精锐战车（近远双态）＋轻型骑兵',
      age: 4,
      units: { core: [546, 1761] },
      techs: [833],
      weakness: '遇常规无折扣精锐掷矛可切近战态反制，遇高折扣或帝王掷矛仍须轻骑清场；无骑士火枪炮冲车，缺扳指帕提亚钢甲',
    });
    expect(doubleElephants).toMatchObject({
      id: 'bengalis-elephant-elephant-archer',
      title: '大乘双象：精锐象兵＋精锐骑象射手',
      age: 4,
      units: { core: [1134, 875] },
      techs: [833, 834],
      weakness: formationWeaknessLock['bengalis-elephant-elephant-archer'],
    });
    expect([ratha.candidate, doubleElephants.candidate]).toEqual([undefined, undefined]);
    const [firstView, view] = await projectFormationRoutes('Bengalis', bengalis.routes, catalog);
    if (!firstView || !view?.duelHref || !view.productionHref) throw new Error('missing Bengalis formation projection links');
    expect([firstView.unavailable, view.unavailable]).toEqual([false, false]);
    expect(view.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([{ id: 1134, zh: '精锐象兵', href: '/unit/1134?civ=Bengalis' }, { id: 875, zh: '精锐骑象射手', href: '/unit/875?civ=Bengalis' }]);
    expect(view.supportEntities.map(({ id, kind, href }) => ({ id, kind, href }))).toEqual([{ id: 833, kind: 'tech', href: '/tech/833?civ=Bengalis' }, { id: 834, kind: 'tech', href: '/tech/834?civ=Bengalis' }]);
    const duelParams = new URL(`https://test.local${view.duelHref}`).searchParams;
    const decodedDuel = decodeMixedDuel(duelParams);
    expect([duelParams.get('m'), decodedDuel.errors]).toEqual(['mix', []]);
    expect(decodedDuel.input.a).toMatchObject({
      civ: 'Bengalis',
      age: '4',
      techs: ['39', '47', '67', '68', '75', '80', '81', '82', '199', '200', '201', '211', '212', '219', '435', '833'],
      rows: [{ uid: '1134', qty: '10' }, { uid: '875', qty: '10' }],
    });
    expect(decodedDuel.input.a.techs).not.toContain('834');
    expect(decodedDuel.input.a.rows.map((row) => row.uid).filter((uid) => ['6', '7'].includes(uid))).toEqual([]);
    expect(decodedDuel.input.a.buildings).toBeUndefined();
    expect(decodedDuel.input.b).toMatchObject({
      civ: 'Franks',
      age: '4',
      techs: ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'],
      rows: [{ uid: '569', qty: '10' }, { uid: '359', qty: '10' }],
    });
    expect(view.productionHref).toBe('/production?civ=Bengalis&age=4&walk=3&farm=1&techs=&rows=1134%3A101%3A1%2C875%3A87%3A1');
    const decodedProd = decodeProduction(new URL(`https://test.local${view.productionHref}`).search);
    expect(decodedProd.errors).toEqual([]);
    expect(decodedProd.config).toMatchObject({
      civ: 'Bengalis',
      age: 4,
      walk: 3,
      farm: 1,
      techs: [],
      rows: [{ unit: 1134, building: 101, count: '1' }, { unit: 875, building: 87, count: '1' }],
    });
    expect(decodedProd.config.techs.filter((id) => [833, 834].includes(id))).toEqual([]);
    expect(decodedProd.config.rows.map((row) => row.unit).filter((uid) => [6, 7].includes(uid))).toEqual([]);
  });

  it('locks Burmese champion-skirmisher defaults without hussar, stable, or Manipur Cavalry extras', async () => {
    const burmese = byCiv.get('Burmese');
    const [elephants, champions] = burmese?.routes ?? [];
    if (!burmese || !elephants || !champions) throw new Error('missing Burmese formation routes');
    expect(burmese.routes.map((route) => route.id)).toEqual(['burmese-elephant-skirmisher', 'burmese-champion-skirmisher']);
    expect(elephants).toMatchObject({ id: 'burmese-elephant-skirmisher', title: '精锐象兵＋精锐掷矛手', age: 4, units: { core: [1134, 6] }, weakness: '掷矛手缺两级射手护甲，正面怕强弓；象兵又受长戟与僧侣制约' });
    expect(champions).toMatchObject({ id: 'burmese-champion-skirmisher', title: '冠军剑士＋精锐掷矛手', age: 4, units: { core: [567, 6] }, weakness: formationWeaknessLock['burmese-champion-skirmisher'] });
    expect([elephants.techs, elephants.buildings, elephants.candidate, champions.techs, champions.buildings, champions.candidate]).toEqual([undefined, undefined, undefined, undefined, undefined, undefined]);
    const [firstView, view] = await projectFormationRoutes('Burmese', burmese.routes, catalog);
    if (!firstView || !view?.duelHref || !view.productionHref) throw new Error('missing Burmese formation projection links');
    expect([firstView.unavailable, view.unavailable]).toEqual([false, false]);
    expect(view.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([
      { id: 567, zh: '冠军剑士', href: '/unit/567?civ=Burmese' },
      { id: 6, zh: '精锐掷矛手', href: '/unit/6?civ=Burmese' },
    ]);
    expect(view.supportEntities).toEqual([]);
    const duelParams = new URL(`https://test.local${view.duelHref}`).searchParams;
    const decodedDuel = decodeMixedDuel(duelParams);
    expect([duelParams.get('m'), decodedDuel.errors]).toEqual(['mix', []]);
    expect(decodedDuel.input.a).toMatchObject({ civ: 'Burmese', age: '4', techs: ['47', '67', '68', '74', '75', '76', '77', '199', '200', '201', '211', '215', '602', '875'], rows: [{ uid: '567', qty: '10' }, { uid: '6', qty: '10' }] });
    expect([decodedDuel.input.a.techs.includes('627'), decodedDuel.input.a.rows.some((row) => row.uid === '441'), decodedDuel.input.a.buildings]).toEqual([false, false, undefined]);
    expect(decodedDuel.input.b).toMatchObject({ civ: 'Franks', age: '4', techs: ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'], rows: [{ uid: '569', qty: '10' }, { uid: '359', qty: '10' }] });
    expect(view.productionHref).toBe('/production?civ=Burmese&age=4&walk=3&farm=1&techs=&rows=567%3A12%3A1%2C6%3A87%3A1');
    const decodedProd = decodeProduction(new URL(`https://test.local${view.productionHref}`).search);
    expect(decodedProd.errors).toEqual([]);
    expect(decodedProd.config).toMatchObject({ civ: 'Burmese', age: 4, walk: 3, farm: 1, techs: [], rows: [{ unit: 567, building: 12, count: '1' }, { unit: 6, building: 87, count: '1' }] });
    expect([decodedProd.config.techs.includes(627), decodedProd.config.rows.some((row) => row.unit === 441 || row.building === 101)]).toEqual([false, false]);
  });

  it('locks Dravidians halberdier elephant-archer defaults without champion substitution', async () => {
    const dravidians = byCiv.get('Dravidians');
    const [champions, elephantArchers] = dravidians?.routes ?? [];
    if (!dravidians || !champions || !elephantArchers) throw new Error('missing Dravidians formation routes');
    expect(dravidians.routes.map((route) => route.id)).toEqual(['dravidians-champion-skirmisher', 'dravidians-halberdier-elephant-archer']);
    expect(champions).toMatchObject({ id: 'dravidians-champion-skirmisher', title: '冠军剑士＋精锐掷矛手', age: 4, units: { core: [567, 6] }, weakness: '无骑士系、翼骑、骆驼、精锐象兵与冲车系，缺血统、骑兵钢甲、帕提亚战术、攻城技师、轮作与钻井采金法' });
    expect(elephantArchers).toMatchObject({ id: 'dravidians-halberdier-elephant-archer', title: '长戟兵＋精锐骑象射手', age: 4, units: { core: [359, 875] }, weakness: formationWeaknessLock['dravidians-halberdier-elephant-archer'] });
    expect([champions.techs, champions.buildings, champions.candidate, elephantArchers.techs, elephantArchers.buildings, elephantArchers.candidate]).toEqual([undefined, undefined, undefined, undefined, undefined, undefined]);
    const [firstView, view] = await projectFormationRoutes('Dravidians', dravidians.routes, catalog);
    if (!firstView || !view?.duelHref || !view.productionHref) throw new Error('missing Dravidians formation projection links');
    expect([firstView.unavailable, view.unavailable]).toEqual([false, false]);
    expect(view.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([{ id: 359, zh: '长戟兵', href: '/unit/359?civ=Dravidians' }, { id: 875, zh: '精锐骑象射手', href: '/unit/875?civ=Dravidians' }]);
    expect(view.supportEntities).toEqual([]);
    const duelParams = new URL(`https://test.local${view.duelHref}`).searchParams;
    const decodedDuel = decodeMixedDuel(duelParams);
    expect([duelParams.get('m'), decodedDuel.errors]).toEqual(['mix', []]);
    expect(decodedDuel.input.a).toMatchObject({ civ: 'Dravidians', age: '4', techs: ['39', '47', '67', '68', '74', '75', '76', '77', '199', '200', '201', '211', '212', '215', '219', '437', '602', '832'], rows: [{ uid: '359', qty: '10' }, { uid: '875', qty: '10' }] });
    expect([decodedDuel.input.a.techs.includes('832'), decodedDuel.input.a.rows.some((row) => row.uid === '567'), decodedDuel.input.a.buildings]).toEqual([true, false, undefined]);
    expect(decodedDuel.input.b).toMatchObject({ civ: 'Franks', age: '4', techs: ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'], rows: [{ uid: '569', qty: '10' }, { uid: '359', qty: '10' }] });

    expect(view.productionHref).toBe('/production?civ=Dravidians&age=4&walk=3&farm=1&techs=&rows=359%3A12%3A1%2C875%3A87%3A1');
    const decodedProd = decodeProduction(new URL(`https://test.local${view.productionHref}`).search);
    expect([decodedProd.errors, decodedProd.config.rows.some((row) => row.unit === 567)]).toEqual([[], false]);
    expect(decodedProd.config).toMatchObject({ civ: 'Dravidians', age: 4, walk: 3, farm: 1, techs: [], rows: [{ unit: 359, building: 12, count: '1' }, { unit: 875, building: 87, count: '1' }] });
  });
});

describe('Tower garrison thresholds & Sicilians Donjon parity', () => {
  it('verifies tower/donjon garrison breakpoints, arrow-slot counterexample & cavalry exclusion', () => {
    const runGarrison = (bid: number, query: string) => {
      const b = building(bid);
      const parsed = readGeneralGarrison(new URLSearchParams(query), b);
      expect(parsed.errors).toEqual([]);
      return calculateGeneralGarrison(catalog, b, parsed.config);
    };
    const cases: [number, string, number, number, number][] = [
      [235, 'gv=2&civ=Japanese&age=4&gtechs=484,437,199,200,201,47,608&army=492:4:e', 6, 7, 3],
      [235, 'gv=2&civ=Japanese&age=4&gtechs=484,437,199,200,201,47,608&army=492:3:e', 5, 7, 3],
      [235, 'gv=2&civ=Saxons&age=4&gtechs=437,199,200,201,47,608&army=492:4:e', 5, 6, 2],
      [234, 'gv=2&civ=Shu&age=4&gtechs=1069,437,199,200,201,47,608&army=492:3:e', 5, 5, 1],
      [234, 'gv=2&civ=Shu&age=4&gtechs=437,199,200,201,47,608&army=492:3:e', 3, 5, 1],
      [235, 'gv=2&civ=Chinese&age=4&gtechs=437,199,200,201,47,608&army=559:4:e', 5, 5, 1],
      [235, 'gv=2&civ=Jurchens&age=4&gtechs=199,200,201,47,608&army=1903:5:e', 4, 5, 1],
      [235, 'gv=2&civ=Teutons&age=4&gtechs=11,199,200,47,608&army=5:10:e', 8, 9, 1],
      [235, 'gv=2&civ=Teutons&age=4&gtechs=11,199,200,47&army=5:10:e', 9, 9, 1],
      [1665, 'gv=2&civ=Sicilians&age=4&gtechs=199,200,201,47,608&army=492:6:e,83:4:e', 11, 12, 3],
      [1665, 'gv=2&civ=Sicilians&age=4&gtechs=199,200,201,47,608&army=1659:10:e', 3, 12, 3],
    ];
    for (const [bid, query, totalProjectiles, maxProjectiles, baseProjectiles] of cases) {
      const res = runGarrison(bid, query);
      expect(res.errors, query).toEqual([]);
      expect(res, query).toMatchObject({ totalProjectiles, maxProjectiles, baseProjectiles });
    }
    expect(GENERAL_GARRISON_DATA.units[1903]!.firepower).toBeCloseTo(-4.5, 8);
    expect(GENERAL_GARRISON_DATA.civs.Teutons!.automatic.find((r) => r.id === 353)?.effects).toEqual(
      expect.arrayContaining([{ op: 'add', stat: 'capacity', unit: 235, value: 5 }, { op: 'add', stat: 'max', unit: 235, value: 4 }]),
    );
    // Cavalry & bombard cannon rejected from towers/donjon
    for (const [bid, civ, uid] of [[235, 'Japanese', 546], [235, 'Teutons', 36], [1665, 'Sicilians', 546]] as const) {
      const r = runGarrison(bid, `gv=2&civ=${civ}&age=4&gtechs=199,200,47&army=${uid}:1:e`);
      expect([r.rows[0]?.canEnter, r.errors.length > 0]).toEqual([false, true]);
    }
    // Teutons tech tree & upgrade cost boundary
    const tUnits = litTreeIds(trees, 'Teutons', 'u');
    const tTechs = litTreeIds(trees, 'Teutons', 't');
    expect([tUnits.has(569), tUnits.has(546), tTechs.has(608), tTechs.has(39)]).toEqual([true, false, true, false]);
    expect(ARMY_RESEARCH.nodes['265']?.cost).toEqual([[0, 1300, 1], [3, 750, 1]]);
  });

  it('locks Sicilians Donjon Serjeant 1661/1659 combat parity, production rates, auto train time & healing rate', () => {
    const duelUnits = CORE.units.filter((u) => u.civs.length && !isDuelExcludedUnit(u.id));
    expect(unitOptionLabel({ core: CORE }, unit(1661), duelUnits)).toBe('精锐萨金特卫兵（城楼）');
    expect(unitOptionLabel({ core: CORE }, unit(1659), duelUnits)).toBe('精锐萨金特卫兵（城堡）');
    expect(SECONDARY_GARRISON_PRIMARY.get(1661)).toBe(1659);
    expect(byCiv.get('Sicilians')!.routes[0]!.units.core).toEqual([1661, 546, 331]);

    const rows = [{ unit: 1661, building: 1665, count: '1' }, { unit: 546, building: 101, count: '1' }, { unit: 331, building: 82, count: '1' }];
    const noCon = calculateProduction(catalog, { ...DEFAULT_PRODUCTION, civ: 'Sicilians', age: 4, techs: [], rows });
    const withCon = calculateProduction(catalog, { ...DEFAULT_PRODUCTION, civ: 'Sicilians', age: 4, techs: [315], rows });
    const withEco = calculateProduction(catalog, { ...DEFAULT_PRODUCTION, civ: 'Sicilians', age: 4, techs: [13, 14, 55, 182, 202, 203, 213, 249, 278, 279, 315], rows });
    expect([noCon.lines[0]!.seconds, withCon.lines[0]!.perMinute, withCon.total, withEco.total]).toEqual([expect.closeTo(12, 6), expect.closeTo(6.65, 4), 67, 51]);

    const feudal1660 = calculateProduction(catalog, { ...DEFAULT_PRODUCTION, civ: 'Sicilians', age: 2, techs: [], rows: [{ unit: 1660, building: 1665, count: '1' }] });
    const castle1660 = calculateProduction(catalog, { ...DEFAULT_PRODUCTION, civ: 'Sicilians', age: 3, techs: [], rows: [{ unit: 1660, building: 1665, count: '1' }] });
    expect([feudal1660.lines[0]!.seconds, castle1660.lines[0]!.seconds]).toEqual([expect.closeTo(16, 6), expect.closeTo(12, 6)]);

    const fullSim = (id: number, civ: string) => simulate(simCtx, unit(id), civ, 4, presetUpTo(simTechs(simCtx, unit(id), civ), 4, civ), new Set());
    const [s1661, s1659, sChamp] = [fullSim(1661, 'Sicilians'), fullSim(1659, 'Sicilians'), fullSim(567, 'Japanese')];
    expect(s1661).toEqual(s1659);
    expect(duel(fighterFrom(unit(1661), s1661), fighterFrom(unit(567), sChamp))).toEqual(duel(fighterFrom(unit(1659), s1659), fighterFrom(unit(567), sChamp)));
    const mkSide = (uid: string) => resolveMixedSide(simCtx, CORE, { civ: 'Sicilians', age: '4', techs: ['67', '74', '68', '76', '75', '77', '215'], rows: [{ uid, qty: '25' }, { uid: '546', qty: '25' }] }, 'a').army!;
    const enemy = resolveMixedSide(simCtx, CORE, { civ: 'Franks', age: '4', techs: ['67', '74', '68', '76', '75', '77', '215'], rows: [{ uid: '359', qty: '40' }] }, 'b').army!;
    const [m1, m2] = [mixedFight(mkSide('1661'), enemy), mixedFight(mkSide('1659'), enemy)];
    expect([m1.status, m2.status, m1.status !== 'error' && m2.status !== 'error' && m1.duration === m2.duration]).toEqual(['win', 'win', true]);

    const healCfg = { ...DEFAULT_HEALING_CONFIG, buildingId: 1665, civ: 'Sicilians', age: 4, unitId: 1659, entry: 'enter' as const, currentHp: '25', targetHp: '85' };
    expect(calculateGarrisonHealing(catalog, { ...healCfg, techs: [] }).hpPerMinute).toBeCloseTo(6, 5);
    expect(calculateGarrisonHealing(catalog, { ...healCfg, techs: [441] }).hpPerMinute).toBeCloseTo(36, 4);
  });
});

describe('Rank source counterfactuals, non-commuting replay, price stages & independent audit', () => {
  it('isolates autoSources, own-team, building HP base reuse & non-commuting same-era replay', () => {
    const rankRow = (id: number, civ: string, age = 4) => buildUnitCivRank(simCtx, unit(id), age, {}).rows.find((r) => r.civ === civ)!;
    const turk = rankRow(5, 'Turks');
    const hindu = rankRow(5, 'Hindustanis');
    expect(turk.autoSources?.map((a) => [a.key, a.diffs.map(pair)])).toEqual([
      ['civ:Turks:bonus:3', [['hp', 40, 50]]],
      ['own-team:Turks', [['bt', 34, 27.2]]],
    ]);
    expect(hindu.autoSources?.map((a) => [a.key, a.diffs.map(pair)])).toEqual([['civ:Hindustanis:bonus:2', [['ma', 4, 5], ['pa', 4, 5]]]]);
    expect(hindu.uniqueTechs?.find((t) => t.techId === 507)?.metrics.map(pair)).toEqual([['rng', 7, 9]]);
    expect(simulate(simCtx, unit(5), 'Hindustanis', 4, new Set(hindu.selTechIds), new Set(), undefined, 0, { omit: hindu.autoSources![0]!.key })).toMatchObject({ ma: 4, pa: 4, rng: 9 });
    expect(rankRow(5, 'Spanish').autoSources?.flatMap((a) => a.diffs.map(pair))).toContainEqual(['dps', 4.93, 5.8]);
    expect(buildCivRankDuelHref(5, hindu, turk, 4, 'normal')).toContain('a=5.Hindustanis.4.f&b=5.Turks.4.f&m=r&bud=3000');

    // Building base reuse & Cumans own-team palisade wall
    const events: string[][] = [];
    const base = buildBuildingCivRankBase(catalog, building(79), 4, { onEvent: (...x) => events.push(x as string[]) });
    const snapLen = events.length;
    const res = projectBuildingCivRank(base, { status: 'idle' });
    const byz = res.rows.find((r) => r.civ === 'Byzantines')!;
    expect([byz.autoSources?.[0]?.key, quantizeBuildingRankMetric('hp', byz.autoSources![0]!.diffs[0]!.after)]).toEqual(['civ:Byzantines:bonus:0', 1427.91]);
    projectBuildingCivRank(base, { status: 'ready', byCiv: { Byzantines: { baseProjectiles: 1, maxProjectiles: 5, garrisonTechIds: [47] } } });
    expect(events).toHaveLength(snapLen);
    expect(buildBuildingCivRank(catalog, building(72), 2, { status: 'idle' }, {}).rows.find((r) => r.civ === 'Cumans')?.autoSources?.[0]?.key).toBe('own-team:Cumans');
    expect(simulateBuilding(simCtx, building(72), 'Franks', 2, new Set(), new Set([TEAM_BUILDING_BONUSES.findIndex(([c]) => c === 'Cumans')])).hp).toBeCloseTo(333.33, 2);

    // Non-commuting same-era effects replay & damageSources trace
    const u: Unit = { ...unit(5), id: -1707, atk: 10, hp: 10, atks: [['近战', 10]], armc: [], ma: 0, pa: 0, rof: 0.1, combatAbility: 0 };
    const hit = (x: { id: number }) => x.id === u.id;
    const entries = [
      { tech: -1707, name: 'fixture', age: 2, req: [], pred: hit, b: false, fx: [{ s: 'atk', v: 2 } as const] },
      { tech: -1707, name: 'fixture', age: 2, req: [], pred: hit, b: false, civs: ['Aztecs'], fx: [{ s: 'atk', op: 'mul', v: 2 }, { s: 'bonus', vs: '骑兵', v: 3 }, { s: 'hp', op: 'add', v: 5 }] as Effect[] },
      { tech: -1708, name: 'fixture', age: 2, req: [], pred: hit, b: false, civs: ['Aztecs'], fx: [{ s: 'hp', op: 'mul', v: 2 }] as Effect[] },
    ];
    GENERIC_FX.push(...entries);
    const tech: Tech = { ...CORE.techById[211]!, en: 'Rank fixture overwrite', type: 'Research', civs: ['Aztecs'] };
    const synth = makeSimContext([tech], trees);
    TECH_EFFECTS[tech.en] = [[hit, [{ s: 'hp', op: 'set', v: 25 }]]];
    try {
      const trace: SimStep[] = [];
      const col = collectRankSources((f) => f.s === 'hp');
      const full = simulate(simCtx, u, 'Aztecs', 2, new Set(), new Set(), (s) => trace.push(s), 0, { onApplied: col.onApplied });
      expect([full.atk, full.hp, col.candidates().map((c) => c.origin.key)]).toEqual([24, 30, ['regional:-1707', 'regional:-1708']]);
      expect(simulate(simCtx, u, 'Aztecs', 2, new Set(), new Set(), undefined, 0, { omit: 'regional:-1707' })).toMatchObject({ atk: 12, hp: 20 });
      expect(simulate(synth, u, 'Aztecs', 2, new Set([tech.id]), new Set(), undefined, 0, { omit: 'regional:-1707' }).hp).toBe(25);
      const dmg = damageSources(simCtx, u, 'Aztecs', 2, new Set(), new Set());
      const defU = { ...u, armc: [['骑兵', 0]] as Unit['armc'] };
      expect(damageBreakdown(dmg.fighter, fighterFrom(defU, baseStats(defU))).total).toBe(27);
    } finally {
      GENERIC_FX.splice(-entries.length);
      delete TECH_EFFECTS[tech.en];
    }
    // Eagle Scout regional:387 Aztecs/Mayans vs Incas + raw final DPS precision
    expect(Boolean(buildUnitCivRank(simCtx, unit(751), 3, {}).rows.find((r) => r.civ === 'Aztecs')?.autoSources?.find((a) => a.key === 'regional:387'))).toBe(true);
    expect(Boolean(buildUnitCivRank(simCtx, unit(751), 3, {}).rows.find((r) => r.civ === 'Incas')?.autoSources?.find((a) => a.key === 'regional:387'))).toBe(false);
    const baseSt = { ...baseStats(unit(5)), atk: 10, rof: 0.1 };
    expect(unitAutoDifferences(baseSt, { ...baseSt, atk: 10.004 }, 'normal', [{ s: 'atk', v: 0.004 }]).map(pair)).toEqual([['dps', 100, 100.04]]);
    expect(unitAutoDifferences(baseSt, { ...baseSt, atk: 10.004 }, 'non-attacking', [{ s: 'atk', v: 0.004 }])).toEqual([]);
  });

  it('tracks multi-stage training quotes, partial 1380 Bolas Rider, price math & representative source audit', () => {
    const itFish = buildUnitCivRank(simCtx, unit(13), 4, {}).rows.find((r) => r.civ === 'Italians')!;
    expect(itFish.rankQuote?.stages.map((s) => s.cost)).toEqual([{ Wood: 75 }, { Wood: 64 }, { Wood: 51 }]);
    expect(unitRankTriggers(itFish).filter((t) => t.quoteKey).map((t) => t.key)).toEqual(['standing-training-price', 'research:373']);

    for (const [ids, total, owner] of [
      [[], 150, undefined],
      [[499], 75, 'research:499'],
      [[373], 130, 'research:373'],
      [[373, 499], 65, 'research:373'],
    ] as [number[], number, string | undefined][]) {
      const m = trainingFixture(unit(17), 'Italians', 4, ids);
      expect([m.totalCost, m.rankQuote?.ownerTriggerKey]).toEqual([total, owner]);
    }
    const bolas = unit(2569);
    expect(supportsUnitCivRank(bolas, false, false)).toBe(false);
    const pBolas = trainingFixture(bolas, 'Mapuche', 4, [1380]);
    expect([pBolas.quote.price.cost, pBolas.rankQuote?.stages.at(-1)?.total, pBolas.rankQuote?.stages.at(-1)?.estimated]).toEqual([{ Wood: 42.5, Gold: 47 }, 89.5, true]);

    const fx = (op: string, v: number, a = 104, id = 13) => ({ a, op, v, t: [id] });
    const mkTech = (effects: UnitCostTech['effects']): UnitCostTech => ({ id: 9001, en: 'fx', zh: '试验', effects });
    expect([18.25, 18.5, 18.75].map((n) => finalizeUnitPrice(n))).toEqual([18, 18.5, 19]);
    expect(unitCost({ id: 13, cost: { Wood: 15 } }, 'Franks', 4, [mkTech([fx('set', 10), fx('mul', 0.5), fx('add', -6), fx('add', 2)])]).cost.Wood).toBe(2);
    expect(unitCost({ id: 13, cost: { Wood: 15 } }, 'Franks', 4, [mkTech([fx('set', 6), fx('unknown', 20)])]).appliedTechs).toEqual([]);

    // Independent counterfactual audit over stratified representative units & buildings
    const attrs = ['hp', 'atk', 'rof', 'ma', 'pa', 'rng', 'spd', 'bt'] as const;
    const rawKeys = (entity: { unit: Unit } | { building: Building }, civ: string, age: number) => {
      const b = 'building' in entity ? entity.building : undefined;
      const u = 'unit' in entity ? entity.unit : undefined;
      const id = (b ?? u)!.id;
      const map = new Map<string, Effect[]>();
      const add = (k: string, e: Effect[]) => map.set(k, [...(map.get(k) ?? []), ...e]);
      const hit = (r: { b?: 1; t: number[] }) => Boolean(r.b) === Boolean(b) && r.t.includes(id);
      const datCiv = DAT.civs[civ];
      for (const [idx] of (civByEn(civ)?.bon ?? []).entries()) {
        const k = `civ:${civ}:bonus:${idx}`;
        if (BONUS_SRC[civ]?.[idx] === 'manual') {
          if (b) for (const [p, e, , i] of MANUAL_BUILDING_CIV_BONUSES[civ] ?? []) if (i === idx && p(b)) add(k, e(age));
          if (u) for (const [p, e, , i] of MANUAL_CIV_BONUSES[civ] ?? []) if (i === idx && p(u)) add(k, e(age));
        }
        for (const d of datCiv?.bonus ?? []) if (d.idx === idx && d.combat && !d.rulesUnowned && d.age >= 1 && d.age <= age && !d.req.length) {
          const m = d.rules.filter(hit).flatMap((r) => toEffects(r.fx));
          if (m.length) add(k, m);
        }
      }
      if (u) for (const g of DAT.generic) if (g.age >= 1 && g.age <= age && g.civs?.includes(civ) && !g.req.length && !g.reqMarkers?.length && g.rules.some(hit)) add(`regional:${g.tech}`, g.rules.filter(hit).flatMap((r) => toEffects(r.fx)));
      if (datCiv?.team.combat) add(`own-team:${civ}`, datCiv.team.rules.filter(hit).flatMap((r) => toEffects(r.fx)));
      else if (u) for (const [tc, , p, e] of MANUAL_TEAM_BONUSES) if (tc === civ && p(u)) add(`own-team:${civ}`, e);
      return [...map.entries()].filter(([, e]) => e.some((f) => (b ? f.s === 'hp' : attrs.some((a) => a === f.s)))).map(([k]) => k).sort();
    };
    for (const uid of [5, 13, 38, 359, 492, 546, 751] as const) {
      const ev: string[] = [];
      const res = buildUnitCivRank(simCtx, unit(uid), 4, { onEvent: (e, c, k) => ev.push(`${e}:${c ?? ''}:${k ?? ''}`) });
      for (const row of res.rows) {
        const diag = ev.filter((e) => e.startsWith(`omit:${row.civ}:`)).map((e) => e.slice(`omit:${row.civ}:`.length)).sort();
        expect(diag, `u=${uid}/${row.civ}`).toEqual(rawKeys({ unit: unit(uid) }, row.civ, 4));
        if (row.rankQuote) expect(row.rankQuote.stages.at(-1)!.total).toBe(costSum(row.rankQuote.stages.at(-1)!.cost));
      }
    }
    for (const bid of [72, 79, 82, 109] as const) {
      const ev: string[] = [];
      const res = buildBuildingCivRank(catalog, building(bid), 4, { status: 'idle' }, { onEvent: (e, c, k) => ev.push(`${e}:${c ?? ''}:${k ?? ''}`) });
      for (const row of res.rows) {
        const diag = ev.filter((e) => e.startsWith(`omit:${row.civ}:`)).map((e) => e.slice(`omit:${row.civ}:`.length)).sort();
        expect(diag, `b=${bid}/${row.civ}`).toEqual(rawKeys({ building: building(bid) }, row.civ, 4));
      }
    }
    expect(TEAM_BONUSES.some(([c]) => c === 'Turks')).toBe(true);
  });
});
