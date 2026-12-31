import { useCallback, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { civByEn } from '../../../data';
import { isChampiUnit } from '../../../domain/champiCounters';
import { entityCivLink } from '../../../domain/civRoute';
import { discountedCost, priceAge } from '../../../domain/costDiscount';
import { dupPeers } from '../../../domain/dupNames';
import { baseUnit } from '../../../domain/family';
import { unitInsights } from '../../../domain/insights';
import { unitRelatedTechs } from '../../../domain/relatedTechs';
import { civStatus, makeSimContext, parseUnitPath } from '../../../domain/simulator';
import { supportsUnitCivRank } from '../../../domain/unitCivRank';
import { stripUnitRankQuery } from '../../../domain/unitCivRankFilter';
import { buildLegacyUnitSimRedirect, discountView, upgradeNotes } from '../../../domain/unitDetailView';
import { resolveUnitOrForm } from '../../../domain/unitForm';
import { resolveUnitPeers } from '../../../domain/unitPeers';
import { cleanBuildingName } from '../../../domain/unitOrder';
import { upgradeLine } from '../../../domain/units';
import { SETTLEMENT, trainingSites } from '../../../domain/unitTrainingSites';
import { ECO } from '../../../data/eco';
import ChampiReferences from '../../../shared/ui/ChampiReferences';
import { DetailShell } from '../../../shared/ui/DetailShell';
import { EntityTimeline } from '../../../shared/ui/EntityTimeline';
import { InsightSlot } from '../../../shared/ui/InsightSlot';
import NotFound from '../../../shared/ui/NotFound';
import { useEntityTimeline } from '../../../shared/ui/useEntityTimeline';
import { useClaimRouteScroll, useRouteScrollContext } from '../../../shared/utils/routeScrollOwner';
import { unitDisplayAge } from '../displayAge';
import { readReverseCounterScroll, reverseCounterSessionKey } from '../reverseCounterSession';
import { buildUnitSiegeEntry, type UnitSiegeEntry } from '../siegeEntry';
import { focusUnitElementAfterRender, openUnitCivFrom, settleUnitCivGuide } from '../unitCivGuide';
import {
  buildCivSwitchTarget,
  buildCoreBaseTarget,
  buildCoreSyncTarget,
  buildUnitSwitchTarget,
  type CivSwitchNotice,
} from '../unitCoreRoute';
import { projectUnitForDetail, useUnitDetailResources } from '../unitDetailSafety';
import { buildUnitDetailToolLinks } from '../unitDetailToolLinks';
import { resolveUnitForm } from '../unitFormDetail';
import { useUnitCoreState } from '../useUnitCoreState';
import { useUnitDetailScroll } from '../useUnitDetailScroll';
import { AgeCounterBonuses } from './AgeCounterBonuses';
import { ConversionMechanics } from './ConversionMechanics';
import { FishingGather } from './FishingGather';
import { ReverseCounters } from './ReverseCounters';
import { TractionSiegeEntry } from './TractionSiegeEntry';
import { TrebuchetStates } from './TrebuchetStates';
import { UnitAgeChanges } from './UnitAgeChanges';
import { UnitChapterCivBar } from './UnitChapterCivBar';
import { UnitCivRank } from './UnitCivRank';
import { UnitCoreLiveSummaryBar } from './UnitCoreLiveSummaryBar';
import { UnitCorePanel } from './UnitCorePanel';
import { UnitCoreTechConfig } from './UnitCoreTechConfig';
import { UnitCostSidebarCard } from './UnitCostSidebarCard';
import { UnitDetailShareCard } from './UnitDetailShareCard';
import type { TargetLinkSpec } from './UnitFormArchetypeSwitch';
import { UnitHeroSummary } from './UnitHeroSummary';
import { BuildingTag, buildUnitChapterItems, GatherLine, UnitCoreFallback, UnitTreeWaiting } from './unitDetailParts';
import UnitList from './UnitList';
import { UnitNotes } from './UnitNotes';
import { UnitObtainSection } from './UnitObtainSection';
import { UnitPeersSection } from './UnitPeersSection';
import { UnitRelatedSection } from './UnitRelatedSection';
import { VillagerGather } from './VillagerGather';
import '../../../shared/ui/detailHeaderChips.css';
import './unit-detail.css';

export default function UnitDetail() {
  const loc = useLocation();
  const nav = useNavigate();
  const [civSwitchNotice, setCivSwitchNotice] = useState<CivSwitchNotice | null>(null);
  const resources = useUnitDetailResources();
  const { core, trees } = resources;
  const rt = parseUnitPath(loc.pathname);
  const params = new URLSearchParams(loc.search);
  const legacySimRedirect = buildLegacyUnitSimRedirect(loc.pathname, loc.search);
  const { owner, alternate, rawTarget } = resolveUnitForm(core, rt?.id);
  const targetProjection = rawTarget ? projectUnitForDetail(rawTarget) : null;
  const u = targetProjection?.unit;
  const base = core && owner ? baseUnit(owner, core.fam) : undefined;
  const invalidCombatProjection = targetProjection?.invalidFields.some((f) => ['atks', 'armc', 'arms'].includes(f)) ?? false;
  const peerComparison = core && u ? resolveUnitPeers(u, core.units, { unitById: core.unitById, fam: core.fam }) : null;

  const replaceCanonicalRoute = useCallback(
    (target: { readonly pathname: string; readonly search: string }, removedNotice: CivSwitchNotice | null) => {
      if (removedNotice) setCivSwitchNotice(removedNotice);
      nav({ pathname: target.pathname, search: target.search }, { replace: true, state: loc.state });
    },
    [nav, loc.state],
  );

  const coreState = useUnitCoreState({
    pathname: loc.pathname,
    search: loc.search,
    locKey: loc.key,
    skipCanonicalReplace: Boolean(legacySimRedirect),
    u,
    owner,
    alternate: alternate ?? null,
    invalidCombatProjection,
    peerComparison,
    techs: core?.techs,
    techById: core?.techById,
    resources,
    civSwitchNotice,
    onClearCivSwitchNotice: () => setCivSwitchNotice(null),
    syncCoreRoute: (civ, age, techIds, preset) => {
      if (u) nav(buildCoreSyncTarget(loc, u.id, civ, age, techIds, preset), { replace: true, state: loc.state });
    },
    resetCoreToBase: (civ, isSingleCiv) => nav(buildCoreBaseTarget(loc, civ, isSingleCiv), { replace: true, state: loc.state }),
    replaceCanonicalRoute,
    onNeedPickCiv: () => openUnitCivFrom('unit-core-title', null),
  });

  const qCiv = params.get('civ');
  const explicitUrlCivEn =
    !coreState.cannotTrain && owner
      ? rt?.civ && civByEn(rt.civ) && owner.civs.includes(rt.civ)
        ? rt.civ
        : qCiv && civByEn(qCiv) && owner.civs.includes(qCiv)
          ? qCiv
          : ''
      : '';
  const context = coreState.cannotTrain ? (coreState.invalidCiv ?? undefined) : explicitUrlCivEn ? civByEn(explicitUrlCivEn) : undefined;
  const canTrain = Boolean(context && owner && !coreState.cannotTrain && owner.civs.includes(context.en));
  const showCivRank = supportsUnitCivRank(u, !!alternate, invalidCombatProjection);
  const showPeers = Boolean(peerComparison);
  const timeline = useEntityTimeline('units', u ? String(u.id) : undefined);
  const { currentEntryId, isTrueHistoryPop } = useRouteScrollContext();
  const savedReverseScroll = isTrueHistoryPop ? readReverseCounterScroll(currentEntryId, rt?.id ?? null, loc) : null;
  const hasSavedReverseReaderLocation = Boolean(savedReverseScroll?.anchor || savedReverseScroll?.fallbackAnchor);
  const explicitReverseSection = (loc.hash === '#unit-notes' || loc.hash === '#unit-reverse-counters') && !isTrueHistoryPop;
  useClaimRouteScroll(hasSavedReverseReaderLocation && !explicitReverseSection, 'unit-reverse-counters');

  const openHistory = () => {
    const next = new URLSearchParams(loc.search);
    next.set('tab', 'history');
    next.delete('relics');
    const q = next.toString();
    nav({ pathname: loc.pathname, search: q ? `?${q}` : '' }, { state: loc.state });
  };
  const { markRankQuerySync, activateHistory, captureFormSwitch } = useUnitDetailScroll(loc, {
    unitId: u?.id,
    hasSavedReverseReaderLocation,
    showCivRank,
    showPeers,
    treesReady: Boolean(trees),
    treesPending: resources.treesPending,
    treesError: resources.treesError,
  });

  if (!core) return <UnitCoreFallback {...resources} />;
  if (!rt) return <UnitList />;
  if (!u || !owner || !base) return <NotFound />;
  if (legacySimRedirect) return <Navigate to={legacySimRedirect} replace />;

  const activeCiv = canTrain ? context : undefined;
  const activeCivEn = activeCiv?.en;
  const displayAge = unitDisplayAge(u, context?.en ?? '');
  const elite = core.fam.eliteOf[base.id];
  const isE = owner.id !== base.id;
  const formHref = (id: number) => entityCivLink('unit', id, activeCivEn);
  const relation = owner.form ? { owner, form: owner.form, alternate: !!alternate, elite: isE, href: formHref, otherTier: (isE ? base : elite)?.form } : null;

  const effectiveAgeForCost = coreState.effectiveMode !== 'base' ? coreState.activeAge : null;
  const quote = activeCiv ? discountedCost(u, activeCiv.en, priceAge(u.age, effectiveAgeForCost)) : null;
  const discount = discountView(context?.en, canTrain, quote);
  const gatherCost = discount.kind === 'price' ? discount.cost : u.cost;

  const status = activeCiv && trees ? civStatus(trees, activeCiv.en) : null;
  const avail = status ? (id: number) => status['u' + id] === 1 : undefined;
  const ownerLine = trees ? upgradeLine(owner, core.units, core.unitById, avail) : [];
  const line = !alternate ? ownerLine : [];
  const notes = trees && !alternate ? upgradeNotes(line, core.units, avail) : [];
  const simCtx = trees ? makeSimContext(core.techs, trees) : null;
  const rel = simCtx ? unitRelatedTechs(simCtx, u, activeCivEn ?? (coreState.isSingleCiv ? owner.civs[0] : undefined)) : null;
  const peers = alternate ? [] : dupPeers(base, core.units);
  const insights = unitInsights(u.id);
  const ownerSiteCiv = activeCivEn ?? (!coreState.cannotTrain && coreState.isSingleCiv ? owner.civs[0] : undefined);
  const training = alternate ? null : trainingSites(u, ownerSiteCiv);
  const site = training?.kind === 'available' ? training.primary : null;
  const buildingId = site?.building ?? u.b;
  const building = core.buildingById[buildingId];
  const trainingBuilding =
    training?.kind !== 'unavailable' ? <BuildingTag id={buildingId} zh={site ? (building?.zh ?? '资料待核') : (building?.zh ?? cleanBuildingName(u.bz))} building={building} civ={site?.civ} /> : null;
  const activeAdditional =
    ownerSiteCiv && training?.kind === 'available'
      ? (training.additional ?? []).filter((e) => e.civ === ownerSiteCiv)
      : [];
  const extraBuildings = activeAdditional.map((e) => core.buildingById[e.building]?.zh ?? '资料待核');
  const baseBuildingLabel = training?.kind === 'unavailable' ? '当前文明不可训练' : site ? (building?.zh ?? '资料待核') : (building?.zh ?? cleanBuildingName(u.bz));
  const trainingBuildingLabel = extraBuildings.length ? [baseBuildingLabel, ...extraBuildings].join('、') : baseBuildingLabel;
  const ecoUnit = ECO.units[u.id];
  const validPos = (n: unknown): number | null => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null);
  const trainingRows = activeAdditional.some((e) => e.building === 104 && e.building !== buildingId)
    ? [
        { buildingId, buildingName: baseBuildingLabel, seconds: validPos(ecoUnit?.timeAt?.[buildingId] ?? ecoUnit?.trainTime) },
        ...activeAdditional.map((e) => ({
          buildingId: e.building,
          buildingName: core.buildingById[e.building]?.zh ?? '资料待核',
          seconds: e.building === 104 ? validPos(ecoUnit?.timeAt?.[104]) : validPos(ecoUnit?.timeAt?.[e.building] ?? ecoUnit?.trainTime),
        })),
      ]
    : undefined;
  const primaryTrainingLabel = activeAdditional.some((e) => e.building === SETTLEMENT) ? `${baseBuildingLabel}训练时间` : undefined;
  const siegeEntry: UnitSiegeEntry | null = buildUnitSiegeEntry(u, core.buildingById[82], {
    context,
    canTrain,
    routeAge: effectiveAgeForCost ?? undefined,
    displayAge,
  });
  const toolLinks = buildUnitDetailToolLinks({
    u,
    owner,
    effectiveCiv: coreState.effectiveCiv,
    cannotTrain: coreState.cannotTrain,
    invalidCombatProjection,
    effectiveMode: coreState.effectiveMode,
    activeAge: coreState.activeAge,
    natAge: coreState.natAge,
    activeSelIds: coreState.activeSelIds,
    isExplicitEmptyCustom: coreState.isExplicitEmptyCustom,
  });

  const setCiv = (en: string) => {
    if (coreState.tryHandleFirstCivPick(en)) return;
    coreState.disarmFirstPick();
    const next = buildCivSwitchTarget(loc, simCtx, u, owner, en, core.techById, coreState.effectiveMode);
    coreState.clearExplicitEmpty();
    coreState.clearLocalStatus();
    setCivSwitchNotice(next.notice);
    nav({ pathname: next.pathname, search: next.search }, { replace: true, state: loc.state });
  };

  const targetLinkFor = (targetId: number): TargetLinkSpec => {
    const resolvedTarget = resolveUnitOrForm(core.units, core.unitById, targetId);
    const cleanedSearch = stripUnitRankQuery(loc.search);
    if (!resolvedTarget) return { to: `/unit/${targetId}${cleanedSearch}`, state: loc.state, notice: null };
    const trans = buildUnitSwitchTarget({
      loc: { pathname: loc.pathname, search: cleanedSearch },
      simCtx,
      currentMode: coreState.effectiveMode,
      currentCiv: activeCivEn ?? (coreState.effectiveMode !== 'base' ? coreState.effectiveCiv : null),
      currentAge: coreState.activeAge,
      currentSelIds: coreState.activeSelIds,
      targetUnit: resolvedTarget.unit,
      targetOwner: resolvedTarget.owner,
      techById: core.techById,
    });
    return { to: `${trans.pathname}${trans.search}`, state: loc.state, notice: trans.notice };
  };

  const handleTransitionNotice = (targetId: number, notice: string | null) =>
    setCivSwitchNotice(notice ? { unitId: targetId, civ: activeCivEn ?? coreState.effectiveCiv ?? '', text: notice } : null);

  const cz = (en: string) => civByEn(en)?.zh;
  const treeWaiting = <UnitTreeWaiting {...resources} />;
  const chapterItems = buildUnitChapterItems({
    alternate: Boolean(alternate),
    showCivRank,
    showPeers,
    onOpenHistory: () => {
      openHistory();
      activateHistory();
    },
  });
  const timelineEntryCount =
    timeline.status === 'ready' ? (timeline.record ? timeline.record.groups.reduce((sum, g) => sum + g.entries.length, 0) : 0) : null;

  return (
    <section id="unit" className="pane ud" data-view="overview">
      <DetailShell
        hero={
          <UnitHeroSummary
            u={u} owner={owner} alternate={alternate} isE={isE}
            hasFormOrDupNote={Boolean(relation || peers.length > 0 || peerComparison?.confusableNotice)}
            displayAge={displayAge} context={activeCiv} trainingBuilding={trainingBuilding}
            upgradeTierCount={trees ? ownerLine.length : null} relatedTechCount={rel ? rel.length : null} timelineEntryCount={timelineEntryCount}
          />
        }
        chapterNav={
          <UnitChapterCivBar
            items={chapterItems} routeKey={`${u.id}:ov`} u={u} owner={owner}
            selectedCivEn={explicitUrlCivEn || coreState.pendingFirstPickCiv || ''} invalidCiv={coreState.invalidCiv} cannotTrain={coreState.cannotTrain}
            onChangeCiv={setCiv} onCloseCiv={settleUnitCivGuide}
          />
        }
        contextBar={u.id === 1942 && siegeEntry ? <TractionSiegeEntry civ={context?.en ?? ''} overview testId="unit-siege-overview-entry" /> : undefined}
        main={
          <>
            <section className="ud-core" id="unit-core" aria-label={alternate ? '实时战力画像与获取方式' : '实时战力画像'}>
              <UnitCorePanel
                u={u} owner={owner} base={base} elite={elite} alternate={alternate ?? null} isE={isE}
                invalidCombatProjection={invalidCombatProjection} peerComparison={peerComparison}
                resources={resources} state={coreState} setCiv={setCiv} targetLinkFor={targetLinkFor}
                onTransitionNotice={handleTransitionNotice} captureFormSwitch={captureFormSwitch} simHref={toolLinks.simHref}
              />
            </section>
            {u.id === 331 && <p className="ud-kicker">目录护甲、准确度和移动是打包记录；攻击、射程和攻击间隔是展开记录。科技模拟器不切换这两态。</p>}
          </>
        }
        asideStickyMode={invalidCombatProjection ? 'wrap' : 'self'}
        aside={
          <>
            {!invalidCombatProjection && (
              <div className="ud-aside-config-zone ds-stack-md">
                {coreState.showLiveSummary && coreState.baseStatSet && coreState.summaryDps && (
                  <UnitCoreLiveSummaryBar
                    civZh={coreState.lockedCiv?.zh ?? null} activeAge={coreState.preview ? coreState.preview.activeAge : null}
                    selectedCount={coreState.selectedCount} dps={coreState.summaryDps} preview={coreState.preview} baseStats={coreState.baseStatSet}
                    onJumpRadar={() => document.getElementById('unit-core-radar')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                  />
                )}
                <UnitCoreTechConfig
                  u={u} state={coreState} treesPending={resources.treesPending} treesError={resources.treesError}
                  onPickCiv={(tr) => openUnitCivFrom('unit-core-title', tr)}
                  onRecoverOwnerCiv={(c) => { setCiv(c); focusUnitElementAfterRender('unit-core-title'); }}
                />
              </div>
            )}
            <UnitCostSidebarCard
              u={u} owner={owner} alternate={alternate} isE={isE} formHref={formHref} discount={discount}
              displayAge={displayAge} routeAge={effectiveAgeForCost ?? undefined} buildingLabel={trainingBuildingLabel}
              trainingRows={trainingRows} primaryTrainingLabel={primaryTrainingLabel}
              context={context} canTrain={canTrain} core={core} trees={trees} treesPending={resources.treesPending}
              treesError={resources.treesError} retryTrees={resources.retryTrees}
              toolLinks={toolLinks} setCiv={setCiv} siegeEntry={siegeEntry}
              selectedTechIds={coreState.effectiveMode === 'base' ? [] : coreState.activeSelIds}
            />
          </>
        }
        asideLabel={alternate ? '形态归属与获取' : '权威造价与训练'}
        mainRest={
          <>
            {!alternate && (
              <UnitObtainSection
                u={u} core={core} trees={trees} context={activeCiv} training={training} trainingBuilding={trainingBuilding}
                showPrior={!!(u.up && u.id !== elite?.id)} showEliteResearch={!!(elite?.up && (u.id === elite.id || u.id === base.id))}
                elite={elite} line={line} notes={notes} treeWaiting={treeWaiting}
                treesError={resources.treesError} treesPending={resources.treesPending} retryTrees={resources.retryTrees}
                targetLinkFor={targetLinkFor} onTransitionNotice={handleTransitionNotice}
              />
            )}
            <ReverseCounters
              key={reverseCounterSessionKey(u.id, context?.en ?? '', loc) ?? `${u.id}:${context?.en ?? ''}`}
              target={u} rawTarget={rawTarget!} targetIssues={targetProjection?.invalidFields ?? []}
              core={core} corePending={resources.corePending} coreError={resources.coreError} retryCore={resources.retryCore}
              trees={trees} rawTrees={resources.rawTrees} treesPending={resources.treesPending} treesError={resources.treesError} retryTrees={resources.retryTrees}
              targetCiv={activeCivEn ?? ''} location={loc}
            />
            <UnitNotes civ={activeCivEn} u={u} relation={relation} techs={core.techs} />
            {trees && isChampiUnit(u.id) ? <ChampiReferences core={core} trees={trees} variant="unit" /> : null}
            <TrebuchetStates unit={u} />
            <UnitAgeChanges unit={u} civ={activeCivEn} />
            <AgeCounterBonuses unitId={u.id} unitById={core.unitById} />
            <ConversionMechanics unitId={u.id} units={core.unitById} techs={core.techs} />
            <VillagerGather unitId={u.id} />
            <FishingGather unitId={u.id} />
            {insights.length > 0 && <InsightSlot items={insights} />}
            {!alternate && <GatherLine u={u} cost={gatherCost} age={effectiveAgeForCost ?? undefined} civ={activeCivEn ?? ''} />}
            <UnitRelatedSection u={u} alternate={alternate} peers={peers} rel={rel} contextCiv={activeCivEn} showCivRank={showCivRank} treeWaiting={treeWaiting} cz={cz} />
          </>
        }
        fullWidth={
          <>
            {peerComparison && <UnitPeersSection key={`peers-${u.id}`} data={peerComparison} unitById={core.unitById} contextCiv={activeCivEn} cz={cz} />}
            {showCivRank && <UnitCivRank key={u.id} unit={u} core={core} trees={trees} treeWaiting={treeWaiting} onRankQuerySync={markRankQuerySync} />}
            <EntityTimeline id="unit-history" className="ud-history" headingLevel={2} state={timeline} />
            <UnitDetailShareCard
              u={u} civZh={coreState.lockedCiv?.zh ?? null} mode={coreState.effectiveMode} activeAge={coreState.activeAge}
              selectedTechCount={coreState.selectedCount} archetypeZh={peerComparison?.archetypeZh ?? null} portraitView={coreState.portraitView}
            />
          </>
        }
      />
    </section>
  );
}
