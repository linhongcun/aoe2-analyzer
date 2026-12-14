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
import { computeUnitSustainedPreview } from '../../../domain/unitSustainedPreview';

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
}

export interface UnitProductionToolState {
  ready: boolean;
  isTrial: boolean;
  summary: string;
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

function duelMinAge(u: Pick<Unit, 'id' | 'age'>, civ: string): number {
  return u.id === SPEARMAN_UNIT_ID && civ !== 'Armenians' ? Math.max(u.age, 2) : u.age;
}

function resolveAgeValue(raw: string): number | null {
  if (!/^[1-4]$/.test(raw)) return null;
  return Number(raw);
}

export function evaluateUnitPreviewTools(input: UnitPreviewToolsInput): UnitPreviewToolsResult {
  const { unit, core, trees, treesPending, treesError, filterCiv, filterAge, pickedCiv, pickedAge, pickedOppId, pickedOppCiv } = input;
  const isFreeSummon = unit.id === CUMAN_MERCENARY_KIPCHAK_ID;
  const validFilterCiv = filterCiv && unit.civs.includes(filterCiv) ? filterCiv : '';
  const uniqueCiv = !validFilterCiv && unit.civs.length === 1 ? (unit.civs[0] ?? '') : '';
  const validPickedCiv = !validFilterCiv && !uniqueCiv && pickedCiv && unit.civs.includes(pickedCiv) ? pickedCiv : '';
  const effectiveCiv = validFilterCiv || uniqueCiv || validPickedCiv;

  const civLocked = Boolean(validFilterCiv || uniqueCiv);
  const civZh = effectiveCiv ? (civByEn(effectiveCiv)?.zh ?? effectiveCiv) : '';
  const civBadge = validFilterCiv ? `${civZh} · 已筛选` : uniqueCiv ? `${civZh} · 专属` : '';

  const minAge = effectiveCiv ? trainingUnitAge(effectiveCiv, unit.id, unit.age) : unit.age;
  const parsedFilterAge = resolveAgeValue(filterAge);
  const parsedPickedAge = resolveAgeValue(pickedAge);
  const ageLocked = parsedFilterAge !== null;
  const effectiveAge = effectiveCiv
    ? (parsedFilterAge ?? parsedPickedAge ?? minAge)
    : parsedFilterAge;

  const canTrialFranks = !effectiveCiv && !isFreeSummon && unit.civs.includes(DEFAULT_PRODUCTION.civ);
  const guidanceNote = isFreeSummon
    ? '库曼雇佣兵免费召唤。无法独立训练，不提供等资源对战。'
    : !effectiveCiv
      ? canTrialFranks
        ? '生产和总价以法兰克试算。模拟器和单位 PK 需先选文明。'
        : '请先选择可训练的文明。'
      : '';

  if (isFreeSummon) {
    return {
      isFreeSummon: true,
      civLocked,
      civBadge,
      effectiveCiv,
      ageLocked,
      effectiveAge,
      minAge,
      guidanceNote,
      treesError: false,
      treesPending: false,
      production: {
        ready: false,
        isTrial: false,
        summary: '',
        productionHref: null,
        trainTotalHref: null,
        note: '库曼雇佣兵免费召唤。无法独立训练，不提供等资源对战。',
      },
      simulator: {
        ready: false,
        href: null,
        note: '无法独立训练，请查看单位详情核对属性。',
      },
      duel: {
        ready: false,
        needsOpponent: false,
        opponentUnit: null,
        opponentCiv: '',
        title: '',
        subtitle: '',
        href: null,
        note: '库曼雇佣兵免费召唤。无法独立训练，不提供等资源对战。',
      },
    };
  }

  // 1. 持续生产 & 训练总价
  const prodCiv = effectiveCiv || (canTrialFranks ? DEFAULT_PRODUCTION.civ : '');
  const prodIsTrial = !effectiveCiv && canTrialFranks;
  const prodMinAge = prodCiv ? trainingUnitAge(prodCiv, unit.id, unit.age) : unit.age;
  const prodAge = prodCiv ? (parsedFilterAge ?? parsedPickedAge ?? prodMinAge) : null;
  let production: UnitProductionToolState = {
    ready: false,
    isTrial: prodIsTrial,
    summary: '',
    productionHref: null,
    trainTotalHref: null,
    note: !prodCiv ? '请先选择可训练的文明。' : treesError ? '暂时无法核对工具条件。' : '正在核对训练条件…',
  };

  if (prodCiv && prodAge !== null && !treesError && trees) {
    if (prodAge < prodMinAge) {
      production = {
        ready: false,
        isTrial: prodIsTrial,
        summary: '',
        productionHref: null,
        trainTotalHref: null,
        note: '当前条件不能独立训练，请改选文明或时代。',
      };
    } else {
      const civObj = civByEn(prodCiv);
      const sustained = civObj
        ? computeUnitSustainedPreview({
            u: unit,
            core,
            trees,
            treesPending,
            context: { en: civObj.en, zh: civObj.zh },
            canTrain: true,
            isAlternateForm: false,
            routeAge: prodAge,
          })
        : null;

      if (sustained && sustained.kind === 'ready' && sustained.productionConfig && sustained.age === prodAge) {
        const batch = unitTrainCount(unit);
        const totalHref = `/production?${encodeTrainTotal({
          civ: prodCiv,
          age: prodAge,
          ageRaw: null,
          techs: sustained.unlockTechId !== null ? [sustained.unlockTechId] : [],
          rows: [{ unit: unit.id, qty: defaultTrainQty(unit) }],
        })}`;
        const civPrefix = prodIsTrial ? `以${civObj!.zh}试算` : civObj!.zh;
        production = {
          ready: true,
          isTrial: prodIsTrial,
          summary: `${civPrefix} · ${AGE_ZH[prodAge] ?? prodAge} · ${sustained.buildingName} 1 座 · 每批 ${batch} 名`,
          productionHref: sustained.productionHref,
          trainTotalHref: totalHref,
          note: '',
        };
      } else {
        production = {
          ready: false,
          isTrial: prodIsTrial,
          summary: '',
          productionHref: null,
          trainTotalHref: null,
          note: '当前条件不能独立训练，请改选文明或时代。',
        };
      }
    }
  }

  // 2. 独立科技模拟器
  let simulator: UnitSimToolState = {
    ready: false,
    href: null,
    note: !effectiveCiv ? '请先选择训练文明。' : treesError ? '暂时无法核对工具条件。' : '正在核对模拟器条件…',
  };

  if (effectiveCiv && effectiveAge !== null && !treesError && trees) {
    const query = encodeSimWorkbenchQuery({ unitId: unit.id, civ: effectiveCiv, age: effectiveAge, techIds: [] });
    const simCtx = makeSimContext(core.techs, trees);
    const resolved = resolveSimWorkbenchState(query, null, { units: core.units, unitById: core.unitById, techById: core.techById, fam: core.fam }, simCtx);
    if (resolved.mode === 'untrainable') {
      simulator = { ready: false, href: null, note: '当前条件不能独立训练，请改选文明或时代。' };
    } else if (resolved.mode !== 'ready') {
      simulator = { ready: false, href: null, note: '当前条件无法进入科技模拟器，请查看单位详情。' };
    } else if (resolved.resolved.unit.id !== unit.id || resolved.civ !== effectiveCiv) {
      simulator = { ready: false, href: null, note: '当前条件会改变单位，请改选文明或时代。' };
    } else if (resolved.age !== effectiveAge) {
      simulator = { ready: false, href: null, note: '当前条件不能独立训练，请改选文明或时代。' };
    } else {
      simulator = { ready: true, href: `/simulator${query}`, note: '' };
    }
  }

  // 3. 单位 PK
  const canFightA = unitHasNormalAttack({ atks: unit.atks });
  let duel: UnitDuelToolState = {
    ready: false,
    needsOpponent: false,
    opponentUnit: null,
    opponentCiv: '',
    title: '',
    subtitle: '',
    href: null,
    note: !canFightA ? '该单位没有常规攻击，无法进入单位 PK。' : !effectiveCiv ? '请先选择训练文明。' : '',
  };

  if (canFightA && effectiveCiv) {
    const peers = resolveUnitPeers(unit, core.units, { unitById: core.unitById, fam: core.fam });
    const peerCandidates = peers ? peers.columns.slice(1) : [];
    const defaultPeer = peers ? resolveDefaultPeerPkCandidate(peerCandidates, peers.isMultiform) : undefined;
    const explicitOpp = pickedOppId !== null ? (core.unitById[pickedOppId] ?? null) : null;
    const oppUnit = explicitOpp ?? (defaultPeer ? defaultPeer.unit : null);

    if (!oppUnit) {
      duel = {
        ready: false,
        needsOpponent: true,
        opponentUnit: null,
        opponentCiv: '',
        title: '',
        subtitle: '',
        href: null,
        note: '请选择可参战的对手和文明。',
      };
    } else if (oppUnit.id === CUMAN_MERCENARY_KIPCHAK_ID || !unitHasNormalAttack({ atks: oppUnit.atks })) {
      duel = {
        ready: false,
        needsOpponent: true,
        opponentUnit: oppUnit,
        opponentCiv: '',
        title: '',
        subtitle: '',
        href: null,
        note: '请选择可参战的对手和文明。',
      };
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
        duel = {
          ready: false,
          needsOpponent: true,
          opponentUnit: oppUnit,
          opponentCiv: '',
          title: '',
          subtitle: '',
          href: null,
          note: '请选择可参战的对手和文明。',
        };
      } else {
        const minA = duelMinAge(unit, effectiveCiv);
        const minB = duelMinAge(oppUnit, oppCivValid);
        const commonMin = Math.max(1, Math.min(4, Math.max(minA, minB)));

        if (effectiveAge !== null && minB > effectiveAge) {
          duel = {
            ready: false,
            needsOpponent: true,
            opponentUnit: oppUnit,
            opponentCiv: oppCivValid,
            title: '',
            subtitle: '',
            href: null,
            note: `${oppUnit.zh}的参照时代为${AGE_ZH[minB] ?? minB}，请另选对手。`,
          };
        } else if (effectiveAge !== null && minA > effectiveAge) {
          duel = {
            ready: false,
            needsOpponent: true,
            opponentUnit: oppUnit,
            opponentCiv: oppCivValid,
            title: '',
            subtitle: '',
            href: null,
            note: '当前时代不能训练该单位，请改选时代。',
          };
        } else {
          const finalAge = effectiveAge ?? commonMin;
          const techs: TechSpec = finalAge === 4 ? 'f' : 'c';
          const single = unit.rof <= 0 || oppUnit.rof <= 0 || unit.cls.includes(36) || oppUnit.cls.includes(36);
          const mode: Mode = single ? '1' : 'r';
          const params = new URLSearchParams({
            a: fmtSide({ uid: unit.id, civ: effectiveCiv, age: finalAge, ageSet: true, techs }),
            b: fmtSide({ uid: oppUnit.id, civ: oppCivValid, age: finalAge, ageSet: true, techs }),
            m: mode,
            ...(single ? {} : { bud: String(DUEL_NUMERIC_BOUNDS.bud.def) }),
          });
          const oppCivZh = civByEn(oppCivValid)?.zh ?? oppCivValid;
          duel = {
            ready: true,
            needsOpponent: true,
            opponentUnit: oppUnit,
            opponentCiv: oppCivValid,
            title: `${unit.zh}（${civZh}）对${oppUnit.zh}（${oppCivZh}）`,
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
    civLocked,
    civBadge,
    effectiveCiv,
    ageLocked,
    effectiveAge,
    minAge,
    guidanceNote,
    treesError,
    treesPending,
    production,
    simulator,
    duel,
  };
}
