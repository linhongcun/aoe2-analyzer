import { civByEn, type Core } from '../../../data';
import { SPEARMAN_UNIT_ID, trainingUnitAge } from '../../../domain/availabilityAge';
import { unitHasNormalAttack } from '../../../domain/duelFighter';
import { DUEL_NUMERIC_BOUNDS } from '../../../domain/duelParams';
import { fmtSide, type Mode, type TechSpec } from '../../../domain/duelState';
import { CUMAN_MERCENARY_KIPCHAK_ID } from '../../../domain/gameIds';
import { DEFAULT_PRODUCTION } from '../../../domain/production';
import { AGE_ZH } from '../../../domain/ratings';
import { makeSimContext } from '../../../domain/simulator';
import { encodeSimWorkbenchQuery, resolveSimWorkbenchState } from '../../../domain/simWorkbench';
import { unitTrainCount } from '../../../domain/trainBatch';
import { defaultTrainQty, encodeTrainTotal } from '../../../domain/trainTotal';
import type { Trees, Unit } from '../../../domain/types';
import { resolveDefaultPeerPkCandidate, resolveUnitPeers } from '../../../domain/unitPeers';
import { computeUnitSustainedPreview, type UnitSustainedSiteOption } from '../../../domain/unitSustainedPreview';
import { parsePreviewAge, resolvePreviewCiv } from '../../../shared/utils/entityPreviewShared';

export interface UnitPreviewToolsInput {
  unit: Unit;
  core: Core;
  trees: Trees | null;
  treesPending: boolean;
  treesError: boolean;
  filterCiv: string;
  filterAge: string;
  pickedCiv: string;
  pickedAge: string;
  pickedOppId: number | null;
  pickedOppCiv: string;
  pickedBuildingId?: number | null;
}

export interface UnitProductionToolState {
  ready: boolean;
  isTrial: boolean;
  civZh: string;
  ageLabel: string;
  buildingId: number | null;
  buildingName: string;
  seconds: number | null;
  totalVillagers: number | null;
  siteOptions: readonly UnitSustainedSiteOption[];
  summary: string;
  trainLimit?: number | null;
  productionHref: string | null;
  trainTotalHref: string | null;
  note: string;
}

export interface UnitSimToolState {
  ready: boolean;
  href: string | null;
  note: string;
}

export interface UnitDuelToolState {
  ready: boolean;
  needsOpponent: boolean;
  opponentUnit: Unit | null;
  opponentCiv: string;
  title: string;
  subtitle: string;
  href: string | null;
  note: string;
}

export interface UnitPreviewToolsResult {
  isFreeSummon: boolean;
  civLocked: boolean;
  civBadge: string;
  effectiveCiv: string;
  ageLocked: boolean;
  effectiveAge: number | null;
  minAge: number;
  guidanceNote: string;
  treesError: boolean;
  treesPending: boolean;
  production: UnitProductionToolState;
  simulator: UnitSimToolState;
  duel: UnitDuelToolState;
}

const FREE_SUMMON_NOTE = '库曼雇佣兵免费召唤。无法独立训练，不提供等资源对战。';
const UNTRAINABLE_NOTE = '当前条件不能独立训练，请改选文明或时代。';

const duelMinAge = (u: Pick<Unit, 'id' | 'age'>, civ: string): number =>
  u.id === SPEARMAN_UNIT_ID && civ !== 'Armenians' ? Math.max(u.age, 2) : u.age;

const prodFail = (isTrial: boolean, note: string): UnitProductionToolState => ({
  ready: false, isTrial, civZh: '', ageLabel: '', buildingId: null, buildingName: '',
  seconds: null, totalVillagers: null, siteOptions: [], summary: '', productionHref: null, trainTotalHref: null, note,
});

const duelFail = (
  note: string,
  needsOpponent = false,
  opponentUnit: Unit | null = null,
  opponentCiv = '',
): UnitDuelToolState => ({
  ready: false, needsOpponent, opponentUnit, opponentCiv, title: '', subtitle: '', href: null, note,
});

export function evaluateUnitPreviewTools(input: UnitPreviewToolsInput): UnitPreviewToolsResult {
  const { unit, core, trees, treesPending, treesError, filterCiv, filterAge, pickedCiv, pickedAge, pickedOppId, pickedOppCiv, pickedBuildingId = null } = input;
  const isFreeSummon = unit.id === CUMAN_MERCENARY_KIPCHAK_ID;
  const { effectiveCiv, civLocked, civZh, civBadge } = resolvePreviewCiv(unit.civs, { filterCiv, pickedCiv });

  const minAge = effectiveCiv ? trainingUnitAge(effectiveCiv, unit.id, unit.age) : unit.age;
  const parsedFilterAge = parsePreviewAge(filterAge);
  const parsedPickedAge = parsePreviewAge(pickedAge);
  const ageLocked = parsedFilterAge !== null;
  const effectiveAge = effectiveCiv ? (parsedFilterAge ?? parsedPickedAge ?? minAge) : parsedFilterAge;

  const canTrialFranks = !effectiveCiv && !isFreeSummon && unit.civs.includes(DEFAULT_PRODUCTION.civ);
  const guidanceNote = isFreeSummon
    ? FREE_SUMMON_NOTE
    : !effectiveCiv
      ? canTrialFranks
        ? '生产和总价以法兰克试算。模拟器和单位 PK 需先选文明。'
        : '请先选择可训练的文明。'
      : '';

  if (isFreeSummon) {
    return {
      isFreeSummon: true,
      civLocked, civBadge, effectiveCiv, ageLocked, effectiveAge, minAge, guidanceNote,
      treesError: false, treesPending: false,
      production: prodFail(false, FREE_SUMMON_NOTE),
      simulator: { ready: false, href: null, note: '无法独立训练，请查看单位详情核对属性。' },
      duel: duelFail(FREE_SUMMON_NOTE),
    };
  }

  const prodCiv = effectiveCiv || (canTrialFranks ? DEFAULT_PRODUCTION.civ : '');
  const prodIsTrial = !effectiveCiv && canTrialFranks;
  const prodMinAge = prodCiv ? trainingUnitAge(prodCiv, unit.id, unit.age) : unit.age;
  const prodAge = prodCiv ? (parsedFilterAge ?? parsedPickedAge ?? prodMinAge) : null;
  let production = prodFail(
    prodIsTrial,
    !prodCiv ? '请先选择可训练的文明。' : treesError ? '暂时无法核对工具条件。' : '正在核对训练条件…',
  );

  const heroLimit = typeof unit.trainLimit === 'number' && Number.isFinite(unit.trainLimit) && unit.trainLimit > 0 ? Math.trunc(unit.trainLimit) : null;
  if (prodCiv && prodAge !== null && heroLimit !== null) {
    const civObj = prodAge >= prodMinAge ? civByEn(prodCiv) : null;
    if (!civObj) {
      production = prodFail(prodIsTrial, UNTRAINABLE_NOTE);
    } else if (trees && !treesError) {
      const sustained = computeUnitSustainedPreview({
        u: unit, core, trees, treesPending, treesError,
        context: { en: civObj.en, zh: civObj.zh },
        canTrain: true, isAlternateForm: false, routeAge: prodAge,
        selectedBuildingId: prodIsTrial ? null : pickedBuildingId,
        isTrial: prodIsTrial,
      });
      production = sustained?.kind === 'single-train'
        ? {
            ready: true, isTrial: prodIsTrial, civZh: civObj.zh, ageLabel: AGE_ZH[prodAge] ?? String(prodAge),
            buildingId: null, buildingName: '', seconds: null, totalVillagers: null, siteOptions: [],
            summary: `同场限 ${heroLimit} 名，阵亡后可再训练。`, trainLimit: heroLimit,
            productionHref: null, trainTotalHref: sustained.trainTotalHref, note: '',
          }
        : prodFail(prodIsTrial, UNTRAINABLE_NOTE);
    }
  } else if (prodCiv && prodAge !== null && !treesError && trees) {
    const civObj = prodAge >= prodMinAge ? civByEn(prodCiv) : null;
    const sustained = civObj
      ? computeUnitSustainedPreview({
          u: unit, core, trees, treesPending, treesError,
          context: { en: civObj.en, zh: civObj.zh },
          canTrain: true, isAlternateForm: false, routeAge: prodAge,
          selectedBuildingId: prodIsTrial ? null : pickedBuildingId,
          isTrial: prodIsTrial,
        })
      : null;

    if (sustained && sustained.kind === 'ready' && sustained.productionConfig && sustained.age === prodAge) {
      const totalHref = `/production?${encodeTrainTotal({
        civ: prodCiv,
        age: prodAge,
        ageRaw: null,
        techs: sustained.unlockTechId !== null ? [sustained.unlockTechId] : [],
        rows: [{ unit: unit.id, qty: defaultTrainQty(unit) }],
      })}`;
      production = {
        ready: true,
        isTrial: prodIsTrial,
        civZh: civObj!.zh,
        ageLabel: AGE_ZH[prodAge] ?? String(prodAge),
        buildingId: sustained.buildingId,
        buildingName: sustained.buildingName,
        seconds: sustained.seconds,
        totalVillagers: sustained.total,
        siteOptions: sustained.siteOptions,
        summary: `${prodIsTrial ? `以${civObj!.zh}试算` : civObj!.zh} · ${AGE_ZH[prodAge] ?? prodAge} · ${sustained.buildingName} 1 座 · 每批 ${unitTrainCount(unit)} 名`,
        productionHref: sustained.productionHref,
        trainTotalHref: totalHref,
        note: '',
      };
    } else if (sustained && sustained.kind === 'error') {
      production = prodFail(prodIsTrial, '暂时无法核对工具条件。');
    } else if (sustained && sustained.kind === 'loading') {
      production = prodFail(prodIsTrial, '正在核对训练条件…');
    } else {
      production = prodFail(prodIsTrial, UNTRAINABLE_NOTE);
    }
  }

  let simulator: UnitSimToolState = {
    ready: false,
    href: null,
    note: !effectiveCiv ? '请先选择训练文明。' : treesError ? '暂时无法核对工具条件。' : '正在核对模拟器条件…',
  };

  if (effectiveCiv && effectiveAge !== null && !treesError && trees) {
    const query = encodeSimWorkbenchQuery({ unitId: unit.id, civ: effectiveCiv, age: effectiveAge, techIds: [] });
    const resolved = resolveSimWorkbenchState(
      query,
      null,
      { units: core.units, unitById: core.unitById, techById: core.techById, fam: core.fam },
      makeSimContext(core.techs, trees),
    );
    simulator =
      resolved.mode === 'untrainable' || (resolved.mode === 'ready' && resolved.age !== effectiveAge && resolved.resolved.unit.id === unit.id && resolved.civ === effectiveCiv)
        ? { ready: false, href: null, note: UNTRAINABLE_NOTE }
        : resolved.mode !== 'ready'
          ? { ready: false, href: null, note: '当前条件无法进入科技模拟器，请查看单位详情。' }
          : resolved.resolved.unit.id !== unit.id || resolved.civ !== effectiveCiv
            ? { ready: false, href: null, note: '当前条件会改变单位，请改选文明或时代。' }
            : { ready: true, href: `/simulator${query}`, note: '' };
  }

  const canFightA = unitHasNormalAttack({ atks: unit.atks });
  let duel = duelFail(!canFightA ? '该单位没有常规攻击，无法进入单位 PK。' : !effectiveCiv ? '请先选择训练文明。' : '');

  if (canFightA && effectiveCiv) {
    const peers = resolveUnitPeers(unit, core.units, { unitById: core.unitById, fam: core.fam });
    const defaultPeer = peers ? resolveDefaultPeerPkCandidate(peers.columns.slice(1), peers.isMultiform) : undefined;
    const explicitOpp = pickedOppId !== null ? (core.unitById[pickedOppId] ?? null) : null;
    const oppUnit = explicitOpp ?? (defaultPeer ? defaultPeer.unit : null);

    if (!oppUnit || oppUnit.id === CUMAN_MERCENARY_KIPCHAK_ID || !unitHasNormalAttack({ atks: oppUnit.atks })) {
      duel = duelFail('请选择可参战的对手和文明。', true, oppUnit);
    } else {
      const oppCivValid =
        pickedOppCiv && oppUnit.civs.includes(pickedOppCiv)
          ? pickedOppCiv
          : oppUnit.civs.length === 1
            ? (oppUnit.civs[0] ?? '')
            : !explicitOpp && oppUnit.civs.includes(effectiveCiv)
              ? effectiveCiv
              : '';

      if (!oppCivValid) {
        duel = duelFail('请选择可参战的对手和文明。', true, oppUnit);
      } else {
        const minA = duelMinAge(unit, effectiveCiv);
        const minB = duelMinAge(oppUnit, oppCivValid);
        if (effectiveAge !== null && minB > effectiveAge) {
          duel = duelFail(`${oppUnit.zh}的参照时代为${AGE_ZH[minB] ?? minB}，请另选对手。`, true, oppUnit, oppCivValid);
        } else if (effectiveAge !== null && minA > effectiveAge) {
          duel = duelFail('当前时代不能训练该单位，请改选时代。', true, oppUnit, oppCivValid);
        } else {
          const finalAge = effectiveAge ?? Math.max(1, Math.min(4, Math.max(minA, minB)));
          const techs: TechSpec = finalAge === 4 ? 'f' : 'c';
          const lim = (u: Pick<Unit, 'trainLimit'>) => typeof u.trainLimit === 'number' && Number.isFinite(u.trainLimit) && u.trainLimit > 0;
          const single = unit.rof <= 0 || oppUnit.rof <= 0 || lim(unit) || lim(oppUnit);
          const mode: Mode = single ? '1' : 'r';
          const params = new URLSearchParams({
            a: fmtSide({ uid: unit.id, civ: effectiveCiv, age: finalAge, ageSet: true, techs }),
            b: fmtSide({ uid: oppUnit.id, civ: oppCivValid, age: finalAge, ageSet: true, techs }),
            m: mode,
            ...(single ? {} : { bud: String(DUEL_NUMERIC_BOUNDS.bud.def) }),
          });
          duel = {
            ready: true,
            needsOpponent: true,
            opponentUnit: oppUnit,
            opponentCiv: oppCivValid,
            title: `${unit.zh}（${civZh}）对${oppUnit.zh}（${civByEn(oppCivValid)?.zh ?? oppCivValid}）`,
            subtitle: single ? `${AGE_ZH[finalAge] ?? finalAge}满科技 · 单挑` : `${AGE_ZH[finalAge] ?? finalAge}满科技 · 等资源 ${DUEL_NUMERIC_BOUNDS.bud.def}`,
            href: `/duel?${params.toString()}`,
            note: '',
          };
        }
      }
    }
  }

  return {
    isFreeSummon: false,
    civLocked, civBadge, effectiveCiv, ageLocked, effectiveAge, minAge, guidanceNote,
    treesError, treesPending, production, simulator, duel,
  };
}
