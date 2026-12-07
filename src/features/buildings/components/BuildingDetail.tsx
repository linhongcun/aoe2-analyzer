import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { civByEn } from '../../../data';
import { useCore } from '../../../data/hooks';
import { militaryTechAge } from '../../../domain/availabilityAge';
import {
  buildingCiv,
  buildingConstructionEntry,
  buildingDiscountView,
  buildingHasAttack,
  buildingHealingEntry,
  buildingIdentityMark,
  buildingSurface,
  patchBuildingSearch,
  productionEntries,
  type BuildingAnchor,
} from '../../../domain/buildingDetailView';
import { BUILDING_TYPE_ZH } from '../../../domain/buildings';
import { supportsBuildingCivRank } from '../../../domain/buildingCivRank';
import { formatHp } from '../../../domain/hpFormat';
import { AGE_ZH, RES_ZH } from '../../../domain/ratings';
import { SIEGE_DEFAULT_UNIT_ID, siegeBuildingEntryVerified } from '../../../domain/siege';
import type { Tech, Unit } from '../../../domain/types';
import { GARRISON_HOST_IDS as garrisonHosts } from '../../../data/garrisonHosts';
import { AgeImg, BuildingIcon, DlcBadgeL, img, RK, StatIcon } from '../../../shared/ui/art';
import { CivAvailability } from '../../../shared/ui/CivAvailability';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { CopyPageLink, DetailSource } from '../../../shared/ui/DetailBlocks';
import { DetailChapterNav, type DetailChapterItem } from '../../../shared/ui/DetailChapterNav';
import { DetailHero } from '../../../shared/ui/DetailHero';
import { DetailShell } from '../../../shared/ui/DetailShell';
import { Icon, type IconName } from '../../../shared/ui/Icon';
import { Breadcrumbs } from '../../../shared/ui/layout';
import NotFound from '../../../shared/ui/NotFound';
import { EntityTimeline } from '../../../shared/ui/EntityTimeline';
import { useEntityTimeline } from '../../../shared/ui/useEntityTimeline';
import { buildingAtmosphereArt } from '../../../shared/utils/atmosphereArt';
import { Linked, Loading } from '../../../shared/ui/widgets';
import { BuildingAttackDetails } from './BuildingAttackDetails';
import { BuildingArmourDetails } from './BuildingArmourDetails';
import { BuildingCatalog } from './BuildingCatalog';
import { BuildingCivRank } from './BuildingCivRank';
import { BuildingCostSidebarCard } from './BuildingCostSidebarCard';
import { useBuildingHistoryScroll } from './useBuildingHistoryScroll';
import { useBuildingRankStability } from './useBuildingRankStability';
import { FoodAmount } from './FoodAmount';
import { MarketFees } from './MarketFees';
import { RepairCosts } from './RepairCosts';
import { WallAgeChanges } from './WallAgeChanges';
import './building-detail.css';
import '../../../shared/ui/detailHeaderChips.css';

/** 人口数值卡的锚点 id：#/building/:id#pop 自动滚动定位（Issue 1751 移除住房指南互链后本地保留）。 */
const POP_ANCHOR = 'pop';

const BuildingSimulator = lazy(() => import('./BuildingSimulator'));
const GarrisonPreview = lazy(() => import('./GeneralGarrisonPreview'));

const ANCHOR: Record<BuildingAnchor, string> = {
  prod: 'building-prod',
  tech: 'building-tech',
  civs: 'building-civs',
  history: 'building-history',
};

export default function BuildingDetail() {
  const { id = '' } = useParams();
  const core = useCore();
  const loc = useLocation();
  const nav = useNavigate();
  const params = new URLSearchParams(loc.search);
  const tab = params.get('tab');
  const b = core?.buildingById[+id];
  const timeline = useEntityTimeline('buildings', b ? String(b.id) : undefined);
  const host = !!b && garrisonHosts.includes(b.id);
  const view = buildingSurface(tab, host);
  const civ = b ? buildingCiv(params.get('civ'), b.civs) : null;
  const requestedCiv = civByEn(params.get('civ') ?? '');
  const [scrollRequest, setScrollRequest] = useState<{ target: string; seq: number } | null>(null);
  const lastScrolledSeq = useRef(0);
  const scrolledSurfaceRef = useRef<string | null>(null);
  const routeState = loc.state as { scrollTo?: string } | null;
  const routeScrollTarget = typeof routeState?.scrollTo === 'string' ? routeState.scrollTo : null;
  const [garrisonDiscountAge, setGarrisonDiscountAge] = useState<{ key: string; age: number } | null>(null);
  const currentBuildingId = b?.id ?? null;
  const [armourDisclosure, setArmourDisclosure] = useState<{ buildingId: number | null; open: boolean }>({
    buildingId: currentBuildingId,
    open: false,
  });
  if (armourDisclosure.buildingId !== currentBuildingId) {
    setArmourDisclosure({ buildingId: currentBuildingId, open: false });
  }
  const showCivRank = b ? supportsBuildingCivRank(b) : false;
  const { handleRankStability, resourcesReady: rankResourcesReady } = useBuildingRankStability(b?.id, showCivRank);
  const historyAvailable = tab === 'history' && view.surface === 'overview';
  const activateHistory = useBuildingHistoryScroll(id, loc.key, historyAvailable && !!b, rankResourcesReady);

  useEffect(() => {
    if (tab === 'garrison' && b && !host) nav({ pathname: loc.pathname, search: patchBuildingSearch(loc.search, { tab: 'ov' }) }, { replace: true });
  }, [tab, b, host, nav, loc.pathname, loc.search]);

  useEffect(() => {
    if (!scrollRequest || scrollRequest.seq === lastScrolledSeq.current) return;
    const node = document.getElementById(scrollRequest.target);
    if (!node) return;
    lastScrolledSeq.current = scrollRequest.seq;
    node.scrollIntoView({ block: 'start' });
  }, [scrollRequest, loc.search, tab, b?.id]);

  useEffect(() => {
    if (!b || (tab === 'garrison' && !host)) return;
    const next = buildingSurface(tab, host);
    if (next.surface === 'sim' || next.surface === 'garrison') {
      const surfaceKey = `${b.id}:${next.surface}`;
      if (scrolledSurfaceRef.current === surfaceKey) return;
      scrolledSurfaceRef.current = surfaceKey;
      const defaultTarget = next.surface === 'sim' ? 'building-sim' : 'building-garrison';
      document.getElementById(routeScrollTarget ?? defaultTarget)?.scrollIntoView({ block: 'start' });
      return;
    }
    scrolledSurfaceRef.current = null;
    if (next.anchor) {
      if (next.anchor !== 'history') document.getElementById(ANCHOR[next.anchor])?.scrollIntoView({ block: 'start' });
      return;
    }
    if (loc.hash === `#${POP_ANCHOR}`) document.getElementById(POP_ANCHOR)?.scrollIntoView({ block: 'start' });
  }, [b, tab, host, loc.hash, routeScrollTarget]);

  if (!core)
    return (
      <section className="pane">
        <Loading />
      </section>
    );
  if (!b) return <NotFound />;

  const units = b.units.map((unitId) => core.unitById[unitId]).filter((unit): unit is Unit => !!unit);
  const produced = productionEntries(units, core.fam);
  const unavailableCiv = !civ && requestedCiv ? requestedCiv : null;
  const techs = b.techs.map((techId) => core.techById[techId]).filter((tech): tech is Tech => !!tech);
  const mark = buildingIdentityMark(b.id);
  const ageName = AGE_ZH[b.age] ?? String(b.age);
  const discountScopeKey = `${b.id}:${civ ?? ''}:${params.get('age') ?? ''}`;
  const rawDiscountAge =
    view.surface === 'garrison' ? (garrisonDiscountAge?.key === discountScopeKey ? String(garrisonDiscountAge.age) : params.get('age')) : params.get('age');
  const discount = buildingDiscountView(b, civ, rawDiscountAge);
  const construction = buildingConstructionEntry(b.id, b.age, civ);
  const healingHref = buildingHealingEntry(b.id, civ);
  const showSiege = siegeBuildingEntryVerified(b, core.unitById[SIEGE_DEFAULT_UNIT_ID]);
  const attack = buildingHasAttack(b);
  const workspaceStatus = host
    ? civ
      ? '查看科技效果，或配置驻军预览。'
      : '查看科技效果，或配置驻军预览。未指定文明时需先选择文明。'
    : civ
      ? '查看科技效果。'
      : '查看科技效果。未指定文明时需先选择文明。';
  const go = (patch: Record<string, string | null>) => {
    if (garrisonDiscountAge && (patch.tab !== undefined || patch.civ !== undefined)) setGarrisonDiscountAge(null);
    nav({ pathname: loc.pathname, search: patchBuildingSearch(loc.search, patch) });
  };
  const setDiscountAge = (nextAge: number) => {
    // 驻军预览工作区复用 ?age= 与 gtechs；在驻军态下切换顶部折后价时代只改局部视图，不改写驻军 URL，避免破坏已选驻军科技与结果。
    if (view.surface === 'garrison') {
      setGarrisonDiscountAge({ key: discountScopeKey, age: nextAge });
      return;
    }
    const patch: Record<string, string | null> = { age: String(nextAge) };
    for (const key of ['techs', 'gtechs'] as const) {
      const raw = params.get(key);
      if (raw === null) continue;
      const kept = raw
        .split(',')
        .filter(Boolean)
        .map(Number)
        .filter((tid) => {
          const tech = core.techById[tid];
          return !!tech && militaryTechAge(civ ?? '', tid, tech.age) <= nextAge;
        });
      patch[key] = kept.length ? kept.join(',') : null;
    }
    nav({ pathname: loc.pathname, search: patchBuildingSearch(loc.search, patch) }, { replace: true });
  };
  const setCiv = (en: string) => go({ civ: en || null });
  const scrollTo = (target: string) => {
    const node = document.getElementById(target);
    if (node) {
      node.scrollIntoView({ block: 'start' });
      return;
    }
    setScrollRequest((prev) => ({ target, seq: (prev?.seq ?? 0) + 1 }));
  };
  const openHistory = () => {
    activateHistory();
    if (tab !== 'history') go({ tab: 'history' });
  };
  const chapterItems: DetailChapterItem[] = [
    ...(
      [
        ['building-core', '属性', null],
        ['building-prod', '生产', 'ov'],
        ['building-tech', '研究', 'ov'],
        ['building-notes', '说明', 'ov'],
        ['building-civs', '相关', 'ov'],
        ...(showCivRank ? ([['building-civ-rank', '各文明对照', 'ov']] as const) : []),
      ] as const
    ).map(([target, label, next]) => ({
      kind: 'button' as const,
      id: target,
      label,
      onClick: () => {
        if (next && view.surface !== 'overview') go({ tab: 'ov' });
        scrollTo(target);
      },
    })),
    { kind: 'button', id: 'building-history', label: '更新日志', onClick: openHistory },
  ];

  const atmosphere = buildingAtmosphereArt(b);
  const heroCostEntries = (['Food', 'Wood', 'Gold', 'Stone'] as const)
    .map((key) => [key, b.cost[key]] as const)
    .filter((entry): entry is readonly [(typeof entry)[0], number] => typeof entry[1] === 'number' && entry[1] > 0);

  return (
    <section id="building" className="pane bd" data-view={view.surface}>
      <DetailShell
        hero={
          <DetailHero
            artMode="atmosphere"
            atmosphereArt={{ src: img(`atmosphere/${atmosphere.file}`), width: atmosphere.width, height: atmosphere.height }}
            topRow={<Breadcrumbs current={b.zh} />}
            className="bd-id"
            dataT="building-identity"
            media={
              <div className="bd-icon">
                <BuildingIcon b={b} big />
              </div>
            }
            eyebrow={<p className="dh-kicker">BUILDING PROFILE</p>}
            title={<h1>{b.zh}</h1>}
            subtitle={<p className="bd-en">{b.en}</p>}
            tags={
              <div className="bd-tags">
                <span className="bd-tag" data-t="building-type">
                  {BUILDING_TYPE_ZH[b.type]}
                </span>
                <span className="bd-tag" data-t="catalog-age">
                  <AgeImg age={b.age} />
                  {ageName}
                </span>
                {mark && (
                  <span className="bd-tag" data-t="building-mark">
                    {mark}
                  </span>
                )}
                <span data-t="building-dlc">
                  <DlcBadgeL i={b.dlc} />
                </span>
              </div>
            }
            meta={
              <div className="dh-pill-bar bd-hero-pills ds-row-wrap" data-t="hero-cost-pills">
                {heroCostEntries.length > 0 && (
                  <span className="dh-pill-group ds-surface ds-row-sm">
                    <span className="dh-pill-label ds-field-label">目录造价</span>
                    {heroCostEntries.map(([key, value]) => (
                      <span key={key} className="dh-pill-item num nw">
                        {RK[key] ? <StatIcon k={RK[key]} t="" /> : null}
                        {value} {RES_ZH[key] ?? key}
                      </span>
                    ))}
                  </span>
                )}
                {heroCostEntries.length > 0 && <span className="dh-pill-sep" aria-hidden="true" />}
                <span className="dh-pill-group ds-surface ds-row-sm">
                  <span className="dh-pill-label ds-field-label">面板工期</span>
                  <span className="dh-pill-item num nw">{b.bt}秒</span>
                </span>
              </div>
            }
            actionsClassName="bd-id-actions"
            actions={<CopyPageLink />}
          />
        }
        chapterNav={
          <DetailChapterNav
            items={chapterItems}
            className="bd-jump"
            routeKey={`${b.id}:${view.surface}`}
            clearBelowId={view.surface === 'overview' ? undefined : 'building-workspace'}
          />
        }
        contextBar={
          <div className="bd-civ ds-row-wrap">
            <CivPicker id="building-civ" label="选择文明" value={civ ?? ''} onChange={setCiv} allowed={b.civs} none="未指定文明" />
            <p className="bd-kicker" data-t="civ-scope">
              {unavailableCiv
                ? `${unavailableCiv.zh}没有这座建筑，当前展示全文明目录并集。可选择拥有该建筑的文明。`
                : civ
                  ? `生产与研究默认只列${civByEn(civ)?.zh ?? civ}的目录条目，不判断时代、前置科技或队友效果。`
                  : '未指定文明，展示全文明目录并集。'}
            </p>
          </div>
        }
        main={
          <section className="bd-core ds-panel" id="building-core" aria-label="目录基础属性与造价">
            <div>
              <h2>目录基础属性</h2>
              <p className="bd-kicker">目录基础值，不随所选文明变化，未计文明加成与科技。</p>
              <div className="bd-stat-grid">
                <Stat icon="heart" stat="hp" label="生命" value={formatHp(b.hp)} />
                <Stat icon="shield" stat="ma" label="近战护甲" value={String(b.ma)} />
                <Stat icon="shield-half" stat="pa" label="穿刺护甲" value={String(b.pa)} />
                <Stat icon="eye" stat="los" label="视野" value={String(b.los)} />
                {b.gar ? <Stat icon="users" stat="gar" label="驻扎" value={String(b.gar)} /> : null}
                {b.pop ? <Stat icon="home" stat="pop" label="人口" value={String(b.pop)} id={POP_ANCHOR} /> : null}
                {attack && (
                  <>
                    <Stat
                      icon="crosshair"
                      stat="rng"
                      label="射程"
                      value={String(b.rng)}
                      sub={
                        <>
                          最小射程 <span className="num nw">{b.minr}</span>
                        </>
                      }
                    />
                    <Stat icon="clock" stat="rof" label="攻击间隔" value={`${b.rof}秒`} />
                  </>
                )}
              </div>
              <BuildingArmourDetails
                armours={b.armours}
                buildingId={b.id}
                open={armourDisclosure.buildingId === b.id && armourDisclosure.open}
                onOpenChange={(open) => setArmourDisclosure({ buildingId: b.id, open })}
              />
              <BuildingAttackDetails atk={b.atk} atks={b.atks} />
            </div>
          </section>
        }
        aside={
          <BuildingCostSidebarCard
            b={b}
            civ={civ}
            discount={discount}
            setDiscountAge={setDiscountAge}
            construction={construction}
            showSiege={showSiege}
            healingHref={healingHref}
          />
        }
        asideLabel="权威造价与工期"
        mainRest={
          <>
            <section className="bd-entry ds-panel" id="building-workspace" aria-label="工作区">
              <h2>工作区</h2>
              <p data-t="workspace-status">{workspaceStatus}</p>
              <div className="bd-tools ds-row-wrap">
                {view.surface === 'overview' ? (
                  <button type="button" className="bd-btn" onClick={() => go({ tab: 'sim' })}>
                    打开科技模拟器
                  </button>
                ) : (
                  <button type="button" className="bd-btn" onClick={() => go({ tab: 'ov' })}>
                    返回概览
                  </button>
                )}
                {host && view.surface !== 'garrison' && (
                  <button type="button" className="bd-btn" onClick={() => go({ tab: 'garrison' })}>
                    配置驻军预览
                  </button>
                )}
                {view.surface === 'garrison' && (
                  <button type="button" className="bd-btn" onClick={() => go({ tab: 'sim' })}>
                    打开科技模拟器
                  </button>
                )}
              </div>
            </section>
            {view.surface === 'overview' && (
              <>
                <BuildingCatalog
                  key={`${b.id}-units`}
                  id="building-prod"
                  title="生产"
                  empty="这座建筑不生产单位"
                  units={produced}
                  civ={civ}
                  unitTraining={{ building: b.id, requestedCiv: requestedCiv?.en, techs: core.techById }}
                />
                <BuildingCatalog key={`${b.id}-techs`} id="building-tech" title="研究" empty="这座建筑不研究科技" techs={techs} civ={civ} />
                <section className="bd-section ds-card" id="building-notes" aria-label="适用说明">
                  <h2>适用说明</h2>
                  {b.desc.trim() && (
                    <p className="bd-desc">
                      <Linked text={b.desc} nl />
                    </p>
                  )}
                  <RepairCosts />
                  <WallAgeChanges building={b} />
                  <FoodAmount buildingId={b.id} />
                  <MarketFees buildingId={b.id} />
                  <DetailSource note={null} />
                </section>
                <section className="bd-section ds-card" id="building-civs" aria-label="相关">
                  <h2>相关</h2>
                  <CivAvailability
                    entityKey={`building-${b.id}`}
                    entityKind="building"
                    headingLevel={3}
                    civs={b.civs}
                    contextCiv={requestedCiv?.en ?? civ ?? undefined}
                    rankTargetId={showCivRank ? 'building-civ-rank' : undefined}
                  />
                </section>
              </>
            )}
          </>
        }
        fullWidth={
          <>
            {view.surface === 'sim' && (
              <div className="bd-workspace ds-surface" id="building-sim">
                <Suspense fallback={<Loading />}>
                  <BuildingSimulator b={b} />
                </Suspense>
              </div>
            )}
            {view.surface === 'garrison' && (
              <div className="bd-workspace ds-surface" id="building-garrison">
                {civ ? (
                  <Suspense fallback={<Loading />}>
                    <GarrisonPreview b={b} />
                  </Suspense>
                ) : (
                  <p data-t="garrison-needs-civ">请先选择拥有这座建筑的文明，再配置驻军预览。</p>
                )}
              </div>
            )}
            {view.surface === 'overview' && (
              <>
                {showCivRank && <BuildingCivRank key={b.id} building={b} core={core} onStabilityChange={handleRankStability} />}
                <EntityTimeline id="building-history" className="bd-history" headingLevel={2} state={timeline} />
              </>
            )}
          </>
        }
      />
    </section>
  );
}

function Stat({ icon, stat, label, value, sub, id }: { icon: IconName; stat: string; label: string; value: string; sub?: ReactNode; id?: string }) {
  return (
    <div className="bd-stat" data-stat={stat} id={id}>
      <div className="bd-stat-lab ds-row ds-muted-sm">
        <Icon name={icon} />
        {label}
      </div>
      <div className="bd-stat-val" data-t="stat-value">
        <span className="num nw">{value}</span>
      </div>
      {sub ? <div className="bd-stat-sub">{sub}</div> : null}
    </div>
  );
}
