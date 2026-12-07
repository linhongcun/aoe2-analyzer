import { useContext, useState } from 'react';
import { UNSAFE_NavigationContext, useLocation, useNavigate } from 'react-router-dom';
import { civByEn } from '../../../data';
import { entityCivLink } from '../../../domain/civRoute';
import { civNote, dupPeers } from '../../../domain/dupNames';
import { baseUnit } from '../../../domain/family';
import { isChampiUnit } from '../../../domain/champiCounters';
import { discountedCost, priceAge } from '../../../domain/costDiscount';
import { unitInsights } from '../../../domain/insights';
import { AGE_ZH } from '../../../domain/ratings';
import { unitRelatedTechs } from '../../../domain/relatedTechs';
import { civStatus, makeSimContext, parseUnitPath, routeWithQueryCiv } from '../../../domain/simulator';
import { upgradeLine } from '../../../domain/units';
import { unitTypeLabel, unitWorkspaceOpen, upgradeNotes, withUnitTab, discountView } from '../../../domain/unitDetailView';
import { supportsUnitCivRank } from '../../../domain/unitCivRank';
import { resolveUnitPeers } from '../../../domain/unitPeers';
import { stripUnitRankQuery } from '../../../domain/unitCivRankFilter';
import { trainingSites } from '../../../domain/unitTrainingSites';
import { AgeImg, DlcBadgeL, img, UnitIcon } from '../../../shared/ui/art';
import ChampiReferences from '../../../shared/ui/ChampiReferences';
import { CopyPageLink } from '../../../shared/ui/DetailBlocks';
import { DetailChapterNav } from '../../../shared/ui/DetailChapterNav';
import { DetailHero } from '../../../shared/ui/DetailHero';
import { DetailShell } from '../../../shared/ui/DetailShell';
import { TreeSummaryReturn } from '../../../shared/ui/TreeSummaryReturn';
import { InsightSlot } from '../../../shared/ui/InsightSlot';
import { Breadcrumbs } from '../../../shared/ui/layout';
import NotFound from '../../../shared/ui/NotFound';
import { EntityTimeline } from '../../../shared/ui/EntityTimeline';
import { useEntityTimeline } from '../../../shared/ui/useEntityTimeline';
import { unitAtmosphereArt } from '../../../shared/utils/atmosphereArt';
import { unitDisplayAge } from '../displayAge';
import { unitSiegeHref } from '../siegeEntry';
import { resolveUnitForm } from '../unitFormDetail';
import { UnitNotes } from './UnitNotes';
import { AgeCounterBonuses } from './AgeCounterBonuses';
import { ConversionMechanics } from './ConversionMechanics';
import { FishingGather } from './FishingGather';
import { UnitAgeChanges } from './UnitAgeChanges';
import { TrebuchetStates } from './TrebuchetStates';
import UnitList from './UnitList';
import { VillagerGather } from './VillagerGather';
import { BuildingTag, buildUnitChapterItems, GatherLine, UnitCoreFallback, UnitTreeWaiting, UnitUpgradeSwitch } from './unitDetailParts';
import { UnitCostSidebarCard } from './UnitCostSidebarCard';
import { ReverseCounters } from './ReverseCounters';
import { projectUnitForDetail, useUnitDetailResources } from '../unitDetailSafety';
import { readReverseCounterSession, reverseCounterSessionKey, sessionWarrantsDetailsOpen } from '../reverseCounterSession';
import { advanceUnitSimReturnState, createUnitSimReturnState, readUnitSimReturnSource, sameUnitSimLocation } from '../unitSimReturnProvenance';
import type { SimNavigationAdapter } from '../../../shared/hooks/useSimState';
import { FormBar } from './UnitForms';
import { UnitCoreLiveSummaryBar } from './UnitCoreLiveSummaryBar';
import { UnitCorePanel } from './UnitCorePanel';
import { UnitCoreTechConfig } from './UnitCoreTechConfig';
import { UnitCivContextBar } from './UnitCivContextBar';
import { UnitCivRank } from './UnitCivRank';
import { UnitObtainSection } from './UnitObtainSection';
import { UnitRelatedSection } from './UnitRelatedSection';
import { UnitPeersSection } from './UnitPeersSection';
import { UnitSimSection } from './UnitSimSection';
import { TractionSiegeEntry } from './TractionSiegeEntry';
import { useUnitCoreState } from '../useUnitCoreState';
import { useUnitDetailScroll } from '../useUnitDetailScroll';
import { focusUnitElementAfterRender, openUnitCivFrom, settleUnitCivGuide } from '../unitCivGuide';
import {
  buildCivSwitchTarget,
  buildCloseSimTarget,
  buildCoreBaseTarget,
  buildCoreSyncTarget,
  buildOpenSimPresetTarget,
  type CivSwitchNotice,
} from '../unitCoreRoute';
import './unit-detail.css';
import './unit-detail-1283.css';
import '../../../shared/ui/detailHeaderChips.css';

export default function UnitDetail() {
  const loc = useLocation();
  const nav = useNavigate();
  const navigator = useContext(UNSAFE_NavigationContext).navigator;
  const [civSwitchNotice, setCivSwitchNotice] = useState<CivSwitchNotice | null>(null);
  const resources = useUnitDetailResources();
  const core = resources.core;
  const trees = resources.trees;
  const rt = parseUnitPath(loc.pathname);
  const params = new URLSearchParams(loc.search);
  const pathToken = rt?.civ;
  const pathCiv = pathToken ? civByEn(pathToken) : undefined;
  const queryCiv = civByEn(params.get('civ') ?? '');
  const { owner, alternate, rawTarget } = resolveUnitForm(core, rt?.id);
  const context = alternate ? undefined : pathToken ? pathCiv : queryCiv;
  const targetProjection = rawTarget ? projectUnitForDetail(rawTarget) : null;
  const u = targetProjection?.unit;
  const base = core && owner ? baseUnit(owner, core.fam) : undefined;
  const canTrain = Boolean(context && u && u.civs.includes(context.en));
  const invalidCombatProjection = targetProjection?.invalidFields.some((field) => ['atks', 'armc', 'arms'].includes(field)) ?? false;
  const coreState = useUnitCoreState({
    u,
    owner,
    base,
    alternate: alternate ?? null,
    context,
    canTrain,
    invalidCombatProjection,
    route: rt,
    techs: core?.techs,
    techById: core?.techById,
    resources,
    civSwitchNotice,
    onClearCivSwitchNotice: () => setCivSwitchNotice(null),
    syncCoreRoute: (civ, age, techIds) => {
      if (u) nav(buildCoreSyncTarget(loc, u.id, civ, age, techIds), { replace: true });
    },
    resetCoreToBase: (civ, isSingleCiv) => nav(buildCoreBaseTarget(loc, civ, isSingleCiv), { replace: true }),
  });
  const showCivRank = supportsUnitCivRank(u, !!alternate, invalidCombatProjection);
  const peerComparison = core && u ? resolveUnitPeers(u, core.units, { unitById: core.unitById, fam: core.fam }) : null;
  const showPeers = Boolean(peerComparison);
  const timeline = useEntityTimeline('units', u ? String(u.id) : undefined);
  const savedReverseSession = readReverseCounterSession(reverseCounterSessionKey(rt?.id ?? null, context?.en ?? '', loc), loc);
  const hasSavedReverseReaderLocation =
    sessionWarrantsDetailsOpen(savedReverseSession) && !!(savedReverseSession?.anchor || savedReverseSession?.fallbackAnchor);
  const workspace = rt ? unitWorkspaceOpen(rt, loc.search) : false;
  const openHistory = () => {
    const next = new URLSearchParams(loc.search);
    next.set('tab', 'history');
    next.delete('relics');
    const query = next.toString();
    nav({ pathname: loc.pathname, search: query ? `?${query}` : '' }, { state: loc.state });
  };
  const { markRankQuerySync, activateHistory } = useUnitDetailScroll(loc, {
    unitId: u?.id,
    workspace,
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

  const displayAge = unitDisplayAge(u, context?.en ?? '');
  const elite = core.fam.eliteOf[base.id];
  const isE = owner.id !== base.id;
  const formHref = (id: number) => entityCivLink('unit', id, (pathToken ? pathCiv : queryCiv)?.en);
  const formTierHref = (id: number) => {
    const target = formHref(id);
    if (!workspace) return target;
    const [pathname, query] = target.split('?');
    return pathname + withUnitTab(query ? `?${query}` : '', 'sim');
  };
  const relation = owner.form ? { owner, form: owner.form, alternate: !!alternate, elite: isE, href: formHref, otherTier: (isE ? base : elite)?.form } : null;
  const showUpgrade = elite && (!alternate || alternate.kind === 'weapon');
  const typeLabel = unitTypeLabel(u.type);
  const quote = canTrain && context ? discountedCost(u, context.en, priceAge(u.age, rt.age ?? null)) : null;
  const discount = discountView(context?.en, canTrain, quote);
  const gatherCost = discount.kind === 'price' ? discount.cost : u.cost;
  const status = context && trees ? civStatus(trees, context.en) : null;
  const avail = status ? (id: number) => status['u' + id] === 1 : undefined;
  const line = trees && !alternate ? upgradeLine(u, core.units, core.unitById, avail) : [];
  const notes = trees && !alternate ? upgradeNotes(line, core.units, avail) : [];
  const simCtx = trees ? makeSimContext(core.techs, trees) : null;
  const rel = simCtx ? unitRelatedTechs(simCtx, u, context?.en) : null;
  const peers = alternate ? [] : dupPeers(base, core.units);
  const insights = unitInsights(u.id);
  const training = alternate ? null : trainingSites(u, context?.en);
  const site = training?.kind === 'available' ? training.primary : null;
  const buildingId = site?.building ?? u.b;
  const building = core.buildingById[buildingId];
  const trainingBuilding =
    training?.kind !== 'unavailable' ? (
      <BuildingTag id={buildingId} zh={site ? (building?.zh ?? '资料待核') : u.bz} building={building} civ={site?.civ} />
    ) : null;
  const extraBuildings =
    context && training?.kind === 'available'
      ? (training.additional ?? []).filter((extra) => extra.civ === context.en).map((extra) => core.buildingById[extra.building]?.zh ?? '资料待核')
      : [];
  const baseBuildingLabel =
    training?.kind === 'unavailable' ? '当前文明不可训练' : site ? (building?.zh ?? '资料待核') : (building?.zh ?? u.bz.replace(/\s+/g, ''));
  const trainingBuildingLabel = extraBuildings.length ? [baseBuildingLabel, ...extraBuildings].join('、') : baseBuildingLabel;
  const siegeHref = unitSiegeHref(u, core.buildingById[82]);
  const showEngine = workspace && (!context || canTrain) && !invalidCombatProjection;
  const simQueryCiv = alternate ? (queryCiv && u.civs.includes(queryCiv.en) ? queryCiv.en : undefined) : context && canTrain ? context.en : undefined;
  const simulatorRoute = routeWithQueryCiv(rt, simQueryCiv, u.civs);
  const simNavigationAdapter: SimNavigationAdapter = ({ current, next, civ, maxRelics }) => {
    const historyKey = (window.history.state as { key?: unknown } | null)?.key;
    if (typeof historyKey === 'string' && historyKey !== loc.key) return { kind: 'ignore' };
    const rendered = { pathname: loc.pathname, search: loc.search, hash: loc.hash };
    if (!sameUnitSimLocation(current, rendered)) return { kind: 'ignore' };
    return { kind: 'navigate', state: advanceUnitSimReturnState(loc.state, current, next, u.id, u.civs, civ, maxRelics ?? 0) };
  };
  const swap = (id: number) => loc.pathname.replace(/^\/unit\/\d+/, '/unit/' + id) + stripUnitRankQuery(loc.search);
  const setCiv = (en: string) => {
    const next = buildCivSwitchTarget(loc, simCtx, u, owner, en, core.techById);
    coreState.clearLocalStatus();
    setCivSwitchNotice(next.notice);
    nav({ pathname: next.pathname, search: next.search }, { replace: true });
  };
  const recoverOwnerCiv = (ownerCiv: string) => {
    setCiv(ownerCiv);
    focusUnitElementAfterRender('unit-core-title');
  };
  const openSim = () => {
    const source = { pathname: loc.pathname, search: loc.search, hash: loc.hash };
    const destination = { pathname: loc.pathname, search: withUnitTab(loc.search, 'sim'), hash: loc.hash };
    const state = createUnitSimReturnState(source, destination, u.id, u.civs, context?.en);
    // Bypass useNavigate's resolveTo normalization to preserve valid empty pathname segments.
    navigator.push(destination, state);
  };
  const openSimWithPreset = (civ: string, age: number, techIds: readonly number[]) => {
    const target = buildOpenSimPresetTarget(loc, u.id, civ, age, techIds);
    if (!target.same) nav({ pathname: target.pathname, search: target.search });
    requestAnimationFrame(() => document.getElementById('unit-sim')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };
  const closeSim = () => {
    const current = { pathname: loc.pathname, search: loc.search, hash: loc.hash };
    navigator.push(buildCloseSimTarget(current, readUnitSimReturnSource(loc.state, current, u.id, u.civs, context?.en)), null);
  };
  const cz = (en: string) => civByEn(en)?.zh;
  const showEliteResearch = !!(elite?.up && (u.id === elite.id || u.id === base.id));
  const showPrior = !!(u.up && u.id !== elite?.id);
  const treeWaiting = <UnitTreeWaiting {...resources} />;

  const chapterItems = buildUnitChapterItems({
    alternate: Boolean(alternate),
    workspace,
    showCivRank,
    showPeers,
    onOpenHistory: () => {
      openHistory();
      activateHistory();
    },
  });

  const simTabHref = loc.pathname + withUnitTab(loc.search, 'sim') + (loc.hash || '');
  const unencodedPreset =
    !invalidCombatProjection && !coreState.hasEncodedRoute && coreState.preview
      ? buildOpenSimPresetTarget(loc, u.id, coreState.preview.civ, coreState.preview.activeAge, coreState.preview.simTechIds)
      : null;
  const asideSimTabHref = unencodedPreset ? unencodedPreset.pathname + unencodedPreset.search + (loc.hash || '') : simTabHref;
  const openAsideSim =
    unencodedPreset && coreState.preview
      ? () => openSimWithPreset(coreState.preview!.civ, coreState.preview!.activeAge, coreState.preview!.simTechIds)
      : openSim;
  const atmosphere = unitAtmosphereArt(u);

  return (
    <section id="unit" className="pane ud" data-view={workspace ? 'simulator' : 'overview'}>
      <DetailShell
        hero={
          <DetailHero
            artMode="atmosphere"
            atmosphereArt={{ src: img(`atmosphere/${atmosphere.file}`), width: atmosphere.width, height: atmosphere.height }}
            topRow={
              <>
                <Breadcrumbs current={u.zh} />
                <TreeSummaryReturn civ={context} kind="u" id={u.id} />
              </>
            }
            className="ud-id"
            dataT="unit-identity"
            media={
              <div className="ud-icon">
                <UnitIcon u={u} big />
              </div>
            }
            eyebrow={<p className="dh-kicker">UNIT PROFILE</p>}
            title={
              <h1>
                {u.zh}
                {(relation || peers.length > 0 || Boolean(peerComparison?.confusableNotice)) && <span className="civnote">{civNote(u, cz)}</span>}
              </h1>
            }
            subtitle={<p className="ud-en">{u.en}</p>}
            tags={
              <div className="ud-tags">
                {typeLabel && (
                  <span className="ud-tag" data-t="unit-type">
                    {typeLabel}
                    {alternate && (alternate.kind === 'dismount' ? ' · 下马替身' : ' · 切换形态')}
                  </span>
                )}
                <span className="ud-tag" data-t="display-age">
                  <AgeImg age={displayAge} />
                  {alternate?.kind === 'dismount' ? (
                    (isE ? '精锐档' : '普通档') + '（随骑乘档位）'
                  ) : (
                    <>
                      {AGE_ZH[displayAge] ?? displayAge}
                      {alternate && (alternate.kind === 'barrage' ? '（无精锐档）' : isE ? '（精锐档）' : '（普通档）')}
                    </>
                  )}
                </span>
                {alternate ? <span className="ud-tag">非独立训练单位</span> : trainingBuilding}
                <DlcBadgeL i={u.dlc} />
              </div>
            }
            summary={
              u.id === 93 ? (
                <p className="ud-kicker" data-t="spear-age">
                  通常在封建时代可用；亚美尼亚可在黑暗时代训练长矛兵。
                </p>
              ) : undefined
            }
            actionsClassName="ud-id-actions"
            actions={
              <>
                {showUpgrade && elite && (
                  <UnitUpgradeSwitch
                    isE={isE}
                    baseTo={alternate && base.form ? formTierHref(base.form.id) : swap(base.id)}
                    eliteTo={alternate && elite.form ? formTierHref(elite.form.id) : swap(elite.id)}
                  />
                )}
                <CopyPageLink />
              </>
            }
          />
        }
        belowHero={relation ? <FormBar {...relation} /> : undefined}
        chapterNav={<DetailChapterNav items={chapterItems} className="ud-jump" routeKey={`${u.id}:${workspace ? 'sim' : 'ov'}`} />}
        contextBar={
          <>
            <UnitCivContextBar u={u} alternate={alternate} context={context} canTrain={canTrain} onChangeCiv={setCiv} onCloseCiv={settleUnitCivGuide} />
            {!workspace && u.id === 1942 && siegeHref && <TractionSiegeEntry civ={context?.en ?? ''} overview testId="unit-siege-overview-entry" />}
          </>
        }
        main={
          <>
            <section className="ud-core" id="unit-core" aria-label={alternate ? '实时战力画像与获取方式' : '实时战力画像'}>
              <UnitCorePanel
                u={u}
                owner={owner}
                base={base}
                alternate={alternate ?? null}
                isE={isE}
                context={context}
                invalidCombatProjection={invalidCombatProjection}
                resources={resources}
                state={coreState}
                setCiv={setCiv}
                openSimWithPreset={openSimWithPreset}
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
                    civZh={coreState.lockedCiv?.zh ?? null}
                    activeAge={coreState.preview ? coreState.preview.activeAge : null}
                    selectedCount={coreState.selectedCount}
                    dps={coreState.summaryDps}
                    preview={coreState.preview}
                    baseStats={coreState.baseStatSet}
                    onJumpRadar={() => document.getElementById('unit-core-radar')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                  />
                )}
                <UnitCoreTechConfig
                  u={u}
                  state={coreState}
                  treesPending={resources.treesPending}
                  treesError={resources.treesError}
                  onPickCiv={(trigger) => openUnitCivFrom('unit-core-title', trigger)}
                  onRecoverOwnerCiv={recoverOwnerCiv}
                />
              </div>
            )}
            <UnitCostSidebarCard
              u={u}
              owner={owner}
              alternate={alternate}
              isE={isE}
              formHref={formHref}
              discount={discount}
              displayAge={displayAge}
              routeAge={rt.age}
              buildingLabel={trainingBuildingLabel}
              context={context}
              canTrain={canTrain}
              core={core}
              trees={trees}
              treesPending={resources.treesPending}
              workspace={workspace}
              simTabHref={asideSimTabHref}
              openSim={openAsideSim}
              setCiv={setCiv}
              siegeHref={siegeHref}
            />
          </>
        }
        asideLabel={alternate ? '形态归属与获取' : '权威造价与训练'}
        mainRest={
          <>
            {!alternate && (
              <UnitObtainSection
                u={u}
                core={core}
                trees={trees}
                context={context}
                training={training}
                trainingBuilding={trainingBuilding}
                showPrior={showPrior}
                showEliteResearch={showEliteResearch}
                elite={elite}
                line={line}
                notes={notes}
                siteCiv={site?.civ}
                treeWaiting={treeWaiting}
                workspace={workspace}
                treesError={resources.treesError}
                treesPending={resources.treesPending}
                retryTrees={resources.retryTrees}
              />
            )}
            <ReverseCounters
              key={reverseCounterSessionKey(u.id, context?.en ?? '', loc) ?? `${u.id}:${context?.en ?? ''}`}
              target={u}
              rawTarget={rawTarget!}
              targetIssues={targetProjection?.invalidFields ?? []}
              core={core}
              corePending={resources.corePending}
              coreError={resources.coreError}
              retryCore={resources.retryCore}
              trees={trees}
              rawTrees={resources.rawTrees}
              treesPending={resources.treesPending}
              treesError={resources.treesError}
              retryTrees={resources.retryTrees}
              targetCiv={context?.en ?? ''}
              location={loc}
            />
            <UnitNotes civ={context?.en} u={u} relation={relation} techs={core.techs} />
            {trees && isChampiUnit(u.id) ? <ChampiReferences core={core} trees={trees} variant="unit" /> : null}
            <TrebuchetStates unit={u} />
            <UnitAgeChanges unit={u} civ={context?.en} />
            <AgeCounterBonuses unitId={u.id} unitById={core.unitById} />
            <ConversionMechanics unitId={u.id} units={core.unitById} techs={core.techs} />
            <VillagerGather unitId={u.id} />
            <FishingGather unitId={u.id} />
            {insights.length > 0 && <InsightSlot items={insights} />}
            {!alternate && <GatherLine u={u} cost={gatherCost} age={rt.age} civ={canTrain && context ? context.en : ''} />}
            <UnitRelatedSection
              u={u}
              alternate={alternate}
              peers={peers}
              rel={rel}
              contextCiv={context?.en}
              showCivRank={showCivRank}
              treeWaiting={treeWaiting}
              cz={cz}
            />
          </>
        }
        fullWidth={
          <>
            {peerComparison && <UnitPeersSection key={`peers-${u.id}`} data={peerComparison} unitById={core.unitById} contextCiv={context?.en} cz={cz} />}
            {showCivRank && <UnitCivRank key={u.id} unit={u} core={core} trees={trees} treeWaiting={treeWaiting} onRankQuerySync={markRankQuerySync} />}
            <UnitSimSection
              u={u}
              owner={owner}
              alternate={alternate}
              trees={trees}
              treeWaiting={treeWaiting}
              workspace={workspace}
              showEngine={showEngine}
              contextCiv={context?.en}
              invalidCombatProjection={invalidCombatProjection}
              simulatorRoute={simulatorRoute}
              simNavigationAdapter={simNavigationAdapter}
              openSim={openSim}
              closeSim={closeSim}
            />
            <EntityTimeline id="unit-history" className="ud-history" headingLevel={2} state={timeline} />
          </>
        }
      />
    </section>
  );
}
