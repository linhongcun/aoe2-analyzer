import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { civByEn, loadTrees, treesCache } from '../../../data';
import { GARRISON_HOST_IDS as garrisonHosts } from '../../../data/garrisonHosts';
import { useCore } from '../../../data/hooks';
import { supportsBuildingCivRank } from '../../../domain/buildingCivRank';
import { resolveBuildingCondition, resolveBuildingConstructionPlan, summarizeBuildingResearch } from '../../../domain/buildingConditionState';
import { buildingSurface, productionEntries, rowMembership, unitRowAvailability } from '../../../domain/buildingDetailView';
import { buildBuildingPeakPortraitView } from '../../../domain/buildingPeakPortraitView';
import { getCachedBuildingImperialPeak } from '../../../domain/buildingPeakScale';
import { buildingBase } from '../../../domain/buildingSim';
import { AGE_ZH } from '../../../domain/ratings';
import { siegeArmorTechs, SIEGE_DEFAULT_UNIT_ID, siegeBuildingEntryVerified } from '../../../domain/siege';
import type { Tech, Unit } from '../../../domain/types';
import { trainingAtBuilding } from '../../../domain/unitTrainingSites';
import { CivAvailability } from '../../../shared/ui/CivAvailability';
import { DetailSource } from '../../../shared/ui/DetailBlocks';
import type { DetailChapterItem } from '../../../shared/ui/DetailChapterNav';
import { DetailShell } from '../../../shared/ui/DetailShell';
import '../../../shared/ui/detailHeaderChips.css';
import { EntityTimeline } from '../../../shared/ui/EntityTimeline';
import { Icon } from '../../../shared/ui/Icon';
import NotFound from '../../../shared/ui/NotFound';
import { useEntityTimeline } from '../../../shared/ui/useEntityTimeline';
import { Linked, Loading } from '../../../shared/ui/widgets';
import { useLazyResource } from '../../../shared/utils/useCoreTrees';
import { retryPendingBuildingFocus } from '../buildingCivGuide';
import { useBuildingDetailController } from '../useBuildingDetailController';
import { useBuildingHealingLink } from '../useBuildingHealingLink';
import { BuildingCatalog } from './BuildingCatalog';
import { BuildingChapterCivBar } from './BuildingChapterCivBar';
import { BuildingCivRank } from './BuildingCivRank';
import { BuildingCostSidebarCard } from './BuildingCostSidebarCard';
import { BuildingDetailShareCard } from './BuildingDetailShareCard';
import { BuildingHeroSummary } from './BuildingHeroSummary';
import { BuildingPeakHoldersModal } from './BuildingPeakHoldersModal';
import { BuildingPeakPortrait } from './BuildingPeakPortrait';
import { FoodAmount } from './FoodAmount';
import { MarketFees } from './MarketFees';
import { RepairCosts } from './RepairCosts';
import { useBuildingHistoryScroll } from './useBuildingHistoryScroll';
import { useBuildingRankStability } from './useBuildingRankStability';
import { WallAgeChanges } from './WallAgeChanges';
import './building-detail.css';
import './building-peak-portrait.css';

const BuildingSimulator = lazy(() => import('./BuildingSimulator'));
const BuildingGarrisonWorkspace = lazy(() => import('./BuildingGarrisonWorkspace'));

export default function BuildingDetail() {
  const { id = '' } = useParams();
  const core = useCore({ blocking: true });
  const loc = useLocation();
  const params = new URLSearchParams(loc.search);
  const tab = params.get('tab');
  const b = core?.buildingById[+id];
  const uniqueCivs = useMemo(() => (b ? [...new Set(b.civs)] : []), [b]);
  const timeline = useEntityTimeline('buildings', b ? String(b.id) : undefined);
  const host = !!b && garrisonHosts.includes(b.id);
  const view = buildingSurface(tab, host);
  const surface = view.surface;
  const rawCivParam = params.get('civ');
  const civ = b && rawCivParam && uniqueCivs.includes(rawCivParam) ? rawCivParam : null;
  const requestedCiv = civByEn(rawCivParam ?? '');
  const showCivRank = b ? supportsBuildingCivRank(b) : false;

  const shouldLoadTrees = Boolean(b && (uniqueCivs.length >= 2 || civ !== null || surface !== 'overview'));
  const treesRes = useLazyResource(treesCache, loadTrees, shouldLoadTrees);
  const trees = shouldLoadTrees ? treesRes.data : null;
  const treesPending = shouldLoadTrees && !treesRes.data && !treesRes.error;
  const treesError = shouldLoadTrees && treesRes.error && !treesRes.data;

  const currentBuildingId = b?.id ?? null;
  const [armourDisclosure, setArmourDisclosure] = useState<{ buildingId: number | null; open: boolean }>({ buildingId: currentBuildingId, open: false });
  if (armourDisclosure.buildingId !== currentBuildingId) setArmourDisclosure({ buildingId: currentBuildingId, open: false });

  const { handleRankStability, resourcesReady: rankResourcesReady } = useBuildingRankStability(b?.id, showCivRank);
  const activateHistory = useBuildingHistoryScroll(id, loc.key, tab === 'history' && surface === 'overview' && !!b, rankResourcesReady);
  const condition = core && b ? resolveBuildingCondition({ core, trees, building: b, search: loc.search, surface }) : null;

  const singleOwnerEn = uniqueCivs.length === 1 ? (uniqueCivs[0] ?? null) : null;
  const singleOwnerZh = singleOwnerEn ? (civByEn(singleOwnerEn)?.zh ?? singleOwnerEn) : null;
  const unavailableCiv = !civ && requestedCiv ? requestedCiv : null;
  const healCivChangeRef = useRef<((nextCiv: string) => boolean) | null>(null);

  const ctrl = useBuildingDetailController({ core, trees, b, host, tab, civ, unavailableCiv, singleOwnerEn, singleOwnerZh, condition, activateHistory, healCivChangeRef });
  const healingState = useBuildingHealingLink({ core, trees, buildingId: b?.id ?? null, civ, age: condition?.age ?? b?.age ?? 1, selectedTechIds: condition?.selectedTechIds ?? [] });

  useEffect(() => { if (healingState.status === 'ready') retryPendingBuildingFocus('building-healing-entry'); }, [healingState.status]);
  useEffect(() => { if (trees && civ) retryPendingBuildingFocus('building-construction-entry'); }, [trees, civ]);

  if (!core) return <section className="pane"><Loading /></section>;
  if (!b || !condition) return <NotFound />;

  const produced = productionEntries(b.units.map((uid) => core.unitById[uid]).filter((u): u is Unit => !!u), core.fam);
  const techs = b.techs.map((tid) => core.techById[tid]).filter((t): t is Tech => !!t);
  const prodAvailable = civ
    ? produced.filter((entry) => {
        const training = trainingAtBuilding(entry.u, b.id);
        return (training ? rowMembership([training.civs], civ) : unitRowAvailability(entry.u.civs, entry.elite, civ).membership) === 'in';
      }).length
    : null;
  const techAvailable = civ ? techs.filter((t) => rowMembership([t.civs], civ) === 'in').length : null;

  const peakEntry = showCivRank && trees ? getCachedBuildingImperialPeak({ core, trees }, b) : null;
  const baseStats = buildingBase(b);
  const portrait = buildBuildingPeakPortraitView({
    building: b,
    baseStats,
    currentStats: condition.currentStats ?? baseStats,
    singleOwnerZh,
    peakModel: peakEntry?.peakModel ?? null,
    treesPending,
    treesError,
  });
  const showSiege = siegeBuildingEntryVerified(b, core.unitById[SIEGE_DEFAULT_UNIT_ID]);
  const siegeArmorIds = showSiege
    ? (() => {
        const siegeTechCtx = trees ? { techs: core.techs, trees } : { techs: core.techs };
        const allowed = new Set(siegeArmorTechs(b, civ ?? '', siegeTechCtx).map((t) => t.id));
        return [...new Set(condition.selectedTechIds.filter((id) => allowed.has(id)))].sort((a, z) => a - z);
      })()
    : [];
  const siegeParams = new URLSearchParams({ bldg: String(b.id) });
  if (civ) siegeParams.set('dciv', civ);
  siegeParams.set('bage', String(condition.age));
  if (siegeArmorIds.length) siegeParams.set('armor', siegeArmorIds.join(','));
  const siegeHref = `/siege?${siegeParams.toString()}`;
  const siegeArmorNames = siegeArmorIds.map((id) => core.techById[id]?.zh).filter((name): name is string => Boolean(name));
  const siegeNote = `守方为${civ ? (civByEn(civ)?.zh ?? civ) : '通用'} · ${AGE_ZH[condition.age] ?? `第 ${condition.age} 时代`} · ${siegeArmorNames.length ? siegeArmorNames.join('、') : '未选防御科技'}`;

  const constructionPlan = resolveBuildingConstructionPlan({ core, trees, treesPending, treesError, building: b, civ, age: condition.age, selectedTechIds: condition.selectedTechIds });
  const researchSummary = civ && trees ? summarizeBuildingResearch({ core, simAvail: condition.simAvail, selectedTechIds: condition.selectedTechIds, shapeUnlockSelectedIds: condition.shapeUnlockSelectedIds, civ, age: condition.age }) : null;

  const chapterItems: DetailChapterItem[] = [
    ...(
      [
        ['building-core', '属性', null],
        ['building-workspace', '工作区', null],
        ['building-catalog-section', '生产与研究', 'ov'],
        ['building-notes', '说明', 'ov'],
        ['building-civs', '相关文明', 'ov'],
        ...(showCivRank ? ([['building-civ-rank', '各文明对照', 'ov']] as const) : []),
      ] as const
    ).map(([target, label, next]) => ({
      kind: 'button' as const,
      id: target,
      label,
      onClick: () => {
        ctrl.cancelWorkspaceFocus();
        if (next && surface !== 'overview') ctrl.go({ tab: 'ov' });
        ctrl.scrollTo(target, false, target === 'building-workspace');
      },
    })),
    {
      kind: 'button',
      id: 'building-history',
      label: '更新日志',
      onClick: () => {
        ctrl.cancelWorkspaceFocus();
        activateHistory();
        if (tab !== 'history') ctrl.go({ tab: 'history' });
      },
    },
  ];

  const workspacePrimaryNote = civ ? (
    surface === 'sim' ? '正在本页模拟建筑科技。返回概览时保留调整。' : '在本页模拟，沿用已选文明、时代与科技。返回概览时保留调整。'
  ) : unavailableCiv ? (
    <><strong className="bd-workspace-warn">{unavailableCiv.zh}无法建造{b.zh}。</strong>可在模拟面板中改选能建造它的文明。</>
  ) : (
    '可在模拟面板中选择文明。'
  );
  const workspaceGarrisonNote = host ? (surface === 'garrison' ? '正在配置驻军火力与单目标回血。' : '也可查看驻军火力与单目标回血。') : null;
  const activeModalCell =
    ctrl.holdersModal && ctrl.holdersModal.buildingId === b.id
      ? (portrait.cells.find((c) => c.key === ctrl.holdersModal!.axis && c.canOpenHolders) ?? null)
      : null;
  const openSimButton = (
    <button id="building-open-sim" type="button" className="bd-btn bd-workspace-primary" data-t="workspace-open-sim" data-testid="building-workspace-sim" aria-describedby="building-workspace-status" onClick={() => ctrl.openWorkspaceSurface('sim')}>
      <Icon name="flask-conical" />
      <span>打开建筑科技模拟</span>
    </button>
  );

  return (
    <section id="building" className="pane bd" data-view={surface}>
      <p className="sr-only" role="status" aria-live="polite" data-t="building-live-status">{ctrl.liveStatus}</p>
      <DetailShell
        hero={<BuildingHeroSummary b={b} civ={civ} prodAvailable={prodAvailable} prodTotal={produced.length} techAvailable={techAvailable} techTotal={techs.length} timeline={timeline} onJump={ctrl.handleHeroJump} />}
        chapterNav={
          <BuildingChapterCivBar
            items={chapterItems}
            routeKey={`${b.id}:${surface}`}
            buildingId={b.id}
            buildingZh={b.zh}
            allowedCivs={uniqueCivs}
            civ={civ}
            invalidCiv={Boolean(condition.invalidCivKind)}
            emptyText={unavailableCiv ? '改选文明' : undefined}
            onChangeCiv={ctrl.handleCivChange}
            onCloseCiv={ctrl.handleCivClose}
          />
        }
        main={
          <BuildingPeakPortrait
            b={b}
            civ={civ}
            invalidCivKind={condition.invalidCivKind}
            unavailableCivZh={unavailableCiv?.zh ?? null}
            singleOwnerEn={singleOwnerEn}
            singleOwnerZh={singleOwnerZh}
            age={condition.age}
            minAge={condition.minAge}
            ageAdjustedTo={condition.ageAdjustedTo}
            profile={condition.profile}
            selectedTechCount={condition.selectedTechIds.length}
            removedTechs={condition.removedTechs}
            portrait={portrait}
            treesPending={treesPending}
            treesError={treesError}
            armourOpen={armourDisclosure.buildingId === b.id && armourDisclosure.open}
            onArmourOpenChange={(open) => setArmourDisclosure({ buildingId: b.id, open })}
            onSelectBase={ctrl.handleSelectBase}
            onSelectFull={ctrl.handleSelectFull}
            onSelectAge={ctrl.handleSelectAge}
            onClearCiv={() => ctrl.handleCivChange('')}
            onRequestChangeCiv={ctrl.handleRequestChangeCiv}
            onRetryTrees={treesRes.retry}
            onOpenHolders={(axis, trigger) => ctrl.openHoldersModal(b.id, axis, trigger)}
            onVerifyAxis={showCivRank ? (axis, trigger) => ctrl.handleVerifyAxis(portrait, axis, trigger) : undefined}
          />
        }
        aside={
          <>
            <BuildingCostSidebarCard
              b={b}
              civ={civ}
              age={condition.age}
              selectedTechCount={condition.selectedTechIds.length}
              unavailableCivName={unavailableCiv?.zh ?? null}
              effectiveCost={condition.effectiveCost}
              researchSummary={researchSummary}
              constructionPlan={constructionPlan}
              showSiege={showSiege}
              siegeHref={siegeHref}
              siegeNote={siegeNote}
              healingState={healingState}
              showCivRank={showCivRank}
              treesPending={treesPending}
              treesError={treesError}
              unlockNotice={ctrl.unlockNotice}
              onRetryTrees={treesRes.retry}
              onJumpHeroCost={() => ctrl.scrollTo('building')}
              onCompareCurrentAgeCost={showCivRank ? ctrl.handleCompareCurrentAgeCost : undefined}
              onFocusAgeControl={() => {
                const ageBtn = document.querySelector<HTMLElement>('#building-core .bd-age-seg button, #building-core .bd-age-seg input');
                if (ageBtn) { ageBtn.scrollIntoView({ block: 'center' }); ageBtn.focus({ preventScroll: true }); }
                else ctrl.scrollTo('building-core');
              }}
              onOpenUnlockPanel={ctrl.openUnlockPanel}
              onGuideSelect={ctrl.handleGuideSelect}
            />
          </>
        }
        asideLabel="造价与工具"
        mainRest={
          <>
            <section className="bd-entry ds-panel" id="building-workspace" aria-label="工作区">
              <h2>工作区</h2>
              <div className="bd-workspace-status" id="building-workspace-status" data-t="workspace-status">
                <p>{workspacePrimaryNote}</p>
                {workspaceGarrisonNote && <p>{workspaceGarrisonNote}</p>}
              </div>
              <div className="bd-tools ds-row-wrap">
                {surface === 'overview' ? openSimButton : <button type="button" className="bd-btn bd-workspace-btn" data-t="workspace-return" onClick={ctrl.returnToOverview}>返回概览</button>}
                {host && surface !== 'garrison' && (
                  <button type="button" className="bd-btn bd-workspace-btn" data-t="workspace-open-garrison" aria-describedby="building-workspace-status" onClick={() => ctrl.openWorkspaceSurface('garrison')}>
                    配置驻军预览
                  </button>
                )}
                {surface === 'garrison' && openSimButton}
              </div>
            </section>
            {surface === 'overview' && (
              <>
                <section className="bd-section ds-card bd-catalog-section" id="building-catalog-section" aria-label="生产与研究">
                  <h2>生产与研究</h2>
                  <p className="bd-kicker bd-catalog-scope-note">目录只说明归属，训练与研究还需满足时代和前置条件。</p>
                  <div className="bd-catalog-pair">
                    <BuildingCatalog key={`${b.id}-units`} id="building-prod" title="生产" empty="这座建筑不生产单位" units={produced} civ={civ} unitTraining={{ building: b.id, requestedCiv: requestedCiv?.en, techs: core.techById }} />
                    <BuildingCatalog key={`${b.id}-techs`} id="building-tech" title="研究" empty="这座建筑不研究科技" techs={techs} civ={civ} />
                  </div>
                </section>
                <section className="bd-section ds-card" id="building-notes" aria-label="适用说明">
                  <h2>适用说明</h2>
                  {b.desc.trim() && <p className="bd-desc"><Linked text={b.desc} nl /></p>}
                  <WallAgeChanges building={b} />
                  <FoodAmount buildingId={b.id} />
                  <MarketFees buildingId={b.id} />
                  <RepairCosts key={b.id} civ={civ} unavailableCiv={unavailableCiv} />
                  <DetailSource note={null} />
                </section>
                <section className="bd-section ds-card" id="building-civs" aria-label="相关文明">
                  <h2>相关文明</h2>
                  <CivAvailability entityKey={`building-${b.id}`} entityKind="building" headingLevel={3} civs={uniqueCivs} contextCiv={requestedCiv?.en ?? civ ?? undefined} rankTargetId={showCivRank ? 'building-civ-rank' : undefined} />
                </section>
              </>
            )}
          </>
        }
        fullWidth={
          <>
            {surface === 'sim' && (
              <div className="bd-workspace ds-surface" id="building-sim" role="region" aria-label="建筑科技模拟" tabIndex={-1}>
                <Suspense fallback={<Loading />}><BuildingSimulator b={b} focusUnlock={ctrl.focusUnlock} onClearFocusUnlock={() => ctrl.setFocusUnlock(false)} onNotifyStatus={ctrl.setLiveStatus} /></Suspense>
              </div>
            )}
            {surface === 'garrison' && (
              <div className="bd-workspace ds-surface" id="building-garrison" role="region" aria-label="驻军预览" tabIndex={-1}>
                <Suspense fallback={<Loading />}>
                  <BuildingGarrisonWorkspace b={b} civ={civ} unavailableCivZh={unavailableCiv?.zh ?? null} healCivChangeRef={healCivChangeRef} />
                </Suspense>
              </div>
            )}
            {surface === 'overview' && (
              <>
                {showCivRank && (
                  <BuildingCivRank
                    key={b.id}
                    building={b}
                    core={core}
                    sharedTrees={treesRes}
                    sharedImperialBase={peakEntry?.imperialBase ?? null}
                    verifyRequest={ctrl.verifyRequest}
                    onReturnFromVerify={ctrl.handleReturnFromVerify}
                    onStabilityChange={handleRankStability}
                  />
                )}
                <EntityTimeline id="building-history" className="bd-history" headingLevel={2} state={timeline} />
              </>
            )}
            <BuildingDetailShareCard b={b} civZh={civ ? (civByEn(civ)?.zh ?? civ) : null} age={condition.age} profile={condition.profile} selectedTechCount={condition.selectedTechIds.length} surface={surface} portrait={portrait} />
          </>
        }
      />
      <BuildingPeakHoldersModal
        buildingZh={b.zh}
        cell={activeModalCell}
        currentCiv={civ}
        onPickCiv={ctrl.pickCivFromHoldersModal}
        onVerifyAxis={(axis) => ctrl.verifyFromHoldersModal(portrait, axis)}
        onClose={ctrl.closeHoldersModal}
      />
    </section>
  );
}
