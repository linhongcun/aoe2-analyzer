import { buildsPath, sandboxClassicAbPath } from '../../domain/buildRoute';
import { detectWaterDependencies, extractMapSiteDistances, mapNominalMineCaps, resolveBuildMapEnv } from '../../domain/buildMapEnv';
import { formatTimelineMapAssumptions } from './buildMapCopy';
import { evaluateBuildMineDepletion } from '../../domain/buildMineDepletion';
import type { DistanceTier } from '../../domain/mapModelTypes';
import { sharePageUrl } from '../../domain/sharePage';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Check, TriangleAlert as Warn, Link2, Share2, X } from 'lucide-react';
import { ECO as eco } from '../../data/eco';
import { CORE } from '../../data/core';
import { buildOrders } from '../../data/buildOrders';
import { civByEn } from '../../data';
import { AGE_SHORT_ZH } from '../../domain/ratings';
import type { BuildOrder } from '../../domain/buildOrder';
import { missingCoreUnits } from '../../domain/buildFeasibility';
import { armenianBuildOrder } from '../../domain/armenianEconomy';
import { georgianBuildOrder } from '../../domain/georgianEconomy';
import { polishBuildOrder } from '../../domain/polishEconomy';
import { mapucheBuildOrder } from '../../domain/mapucheEconomy';
import { visibleSources } from './sources';
import { followupHint } from './timelineFollowups';
import { simSupport, simSupportWarning } from '../../domain/simSupport';
import { useTimelineSettings } from './useTimelineSettings';
import { TimelineSettings } from './TimelineSettings';
import { TimelineControls } from './TimelineControls';
import { TimelineShareModal } from './TimelineShareModal';
import { TimelineChart } from './TimelineChart';
import { TimelineSteps } from './TimelineSteps';
import { TimelineSummary } from './TimelineSummary';
import { BuildMapConflictCard } from './BuildMapConflictCard';
import { BuildMineDepletionCard } from './BuildMineDepletionCard';
import { encodeHarassmentParam } from '../../domain/buildHarassment';
import { civSimNotes, noHouseCompare, simulateBuild, WALK } from '../../domain/buildSim';
import { HarassmentReceiptStrip } from './HarassmentReceiptStrip';
import { SandboxHarassmentPanel } from './SandboxHarassmentPanel';
import { useTimelineHarassment } from './useTimelineHarassment';
import { Breadcrumbs } from '../../shared/ui/layout';
import { Icon } from '../../shared/ui/Icon';
import { useShareLink } from '../../shared/ui/useShareLink';
import { SHARE_DISABLED_NOTE, buildShareCard } from './shareCard';
import { NumUnitText } from './NumUnitText';
import { publicBuildLicense } from '../../domain/sourcePresentation.mjs';
import { buildView, rowTime, mmss, rangeLabel, summaryText, isLongBottleneck, noHouseCompareText } from './timelineModel';
import { BuildApplicability } from './BuildApplicability';
import { BuildTimelineDuelTrigger } from './custom/BuildTimelineDuelTrigger';
import { buildsFocusState } from './buildsFocus';
import { UPS } from './upgrades';
import './timeline.css';

const UNIT_ZH = Object.fromEntries(CORE.units.map((u) => [String(u.id), u.zh]));
/** #/builds?bo=…：开局时间线；布局与控件保留原状态和DOM。 */
export default function BuildTimelineView({ orders = buildOrders }: { orders?: BuildOrder[] }) {
  const { sp, q, bo, patch, set, warnOff, hideWarning, hintOff, hideHint, showAssume, setShowAssume, drawer, setDrawer, setBtn, sheet, close } =
    useTimelineSettings(orders);
  const routeLoc = useLocation();
  const mapEnv = useMemo(() => resolveBuildMapEnv(sp.get('map'), sp.get('tier')), [sp]);
  const cleanedMapNotice = (routeLoc.state as { buildsInvalidMapNotice?: string } | null)?.buildsInvalidMapNotice ?? null;
  const mapEnvRouteRef = mapEnv.mapId ? { mapId: mapEnv.mapId, tier: mapEnv.tier } : null;
  const waterCheck = useMemo(() => detectWaterDependencies(bo), [bo]);
  const hasWaterConflict = Boolean(mapEnv.model && !mapEnv.model.topology.hasWater && waterCheck.dependent);
  const siteDistances = useMemo(() => extractMapSiteDistances(mapEnv.model, mapEnv.tier), [mapEnv.model, mapEnv.tier]);
  const mineCaps = useMemo(() => mapNominalMineCaps(mapEnv.model), [mapEnv.model]);
  const onSelectMap = (mapId: string | null) => patch(mapId ? { map: mapId } : { map: null, tier: null });
  const onSelectTier = (tier: DistanceTier) => patch({ tier: tier === 'typical' ? null : tier });
  const harass = useTimelineHarassment({
    sp,
    boId: bo.id,
    civ: q.civ,
    mapModel: mapEnv.model,
    tier: mapEnv.tier,
    dist: q.dist,
    house: q.house,
    setParam: set,
  });

  // #42：链接里的文明加成还没计入 → 保留 URL 里的 civ，按通用计算并提示
  const unsupported = !!q.civ && !simSupport(q.civ);
  const simCiv = q.civ && !unsupported ? q.civ : 'Generic';
  const displayOrder = useMemo(
    () => polishBuildOrder(mapucheBuildOrder(georgianBuildOrder(armenianBuildOrder(bo, simCiv, eco), simCiv, eco), simCiv, eco), simCiv, eco),
    [bo, simCiv],
  );
  const simParams = useMemo(
    () => ({
      walkTiles: q.dist,
      autoHouses: q.house,
      ...(siteDistances ? { siteDistances } : {}),
      ...(harass.events.length > 0 ? { harassmentEvents: harass.events } : {}),
      ...(harass.mapGoldDefaults ? { harassmentMapGoldDefaults: harass.mapGoldDefaults } : {}),
    }),
    [q.dist, q.house, siteDistances, harass.events, harass.mapGoldDefaults],
  );
  const tl = useMemo(() => simulateBuild(bo, simCiv, eco, UPS, simParams, mineCaps ? { mineCaps } : undefined), [bo, simCiv, simParams, mineCaps]);
  const mineReport = useMemo(
    () =>
      mapEnv.model && tl.mineralExtraction
        ? evaluateBuildMineDepletion({
            mapId: mapEnv.model.mapId,
            mapName: mapEnv.model.name,
            extraction: tl.mineralExtraction,
            allowExtrapolation: false,
          })
        : null,
    [mapEnv.model, tl.mineralExtraction],
  );
  const v = useMemo(() => buildView(tl, (id) => UNIT_ZH[id] ?? id), [tl]);
  // #42 匈奴（huns-flag-* 稿）：只有文明被支持、按它计算且它不需要房子时才出现；置灰时 simCiv 是 Generic，这里恒为 false
  const noHouses = tl.noHouses;
  const noNeedZh = `${civByEn(simCiv)?.zh ?? simCiv}不需要`;
  const genericTl = useMemo(() => (noHouses ? simulateBuild(bo, 'Generic', eco, UPS, simParams) : null), [noHouses, bo, simParams]);
  const {
    copy: copyLink,
    copied,
    status,
    manualLink,
    reset: resetShare,
    statusProps,
  } = useShareLink({
    stateKey: sp.toString(),
    successMessage: '链接已复制',
    failureMessage: '自动复制失败，请手动复制下方完整链接。',
  });
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(resetShare, 2000);
    return () => clearTimeout(timer);
  }, [copied, resetShare]);
  const target = v.ages.find((a) => a.age === (['', '', 'feudal', 'castle', 'imperial'] as const)[bo.target.age]) ?? v.ages[v.ages.length - 1];
  const targetZh = AGE_SHORT_ZH[bo.target.age]!;
  const civLabel = simCiv !== 'Generic' ? `按${civByEn(simCiv)?.zh ?? simCiv}计` : '按通用计';
  const civNotes = useMemo(() => (simCiv !== 'Generic' ? civSimNotes(eco, simCiv, bo.id) : []), [simCiv, bo.id]);
  const sel = q.step !== null ? tl.steps[q.step] : undefined;
  const sumT = summaryText(v.top, targetZh);
  const cmp = genericTl ? noHouseCompare(tl, genericTl, eco, simCiv, (['', '', 'feudal', 'castle', 'imperial'] as const)[bo.target.age]!) : null;
  const cmpText = cmp ? noHouseCompareText(cmp, targetZh) : null;
  const sources = visibleSources(bo.sources);
  const source = sources[0]?.title;
  const hint = sel && !hintOff ? followupHint(sel, noHouses) : null;
  const civZh = q.civ ? (civByEn(q.civ)?.zh ?? q.civ) : '通用';
  const missingById = useMemo(() => Object.fromEntries(orders.map((order) => [order.id, missingCoreUnits(order, q.civ, CORE.unitById)])), [orders, q.civ]);
  const currentMissing = missingById[bo.id] ?? [];
  const knightsOrder = orders.find((order) => order.id === 'fast-castle-knights');
  const noKnights = Boolean(q.civ && knightsOrder && missingCoreUnits(knightsOrder, q.civ, CORE.unitById).some((unit) => unit.id === 38));
  const branchPath = (id: string) => {
    const next = new URLSearchParams(sp);
    next.set('bo', id);
    next.delete('step');
    return `/sandbox?${next}`;
  };
  const nodeLabel = (i: number) =>
    `第 ${i + 1} 步，约 ${mmss(rowTime(tl.steps[i]!))}${tl.steps[i]!.anomalies.length ? '，' + tl.steps[i]!.anomalies.map((a) => a.reasonZh).join('；') : ''}`;
  const roam = (event: ReactKeyboardEvent<HTMLButtonElement>, i: number, chart = false) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      set('step', null);
      return;
    }
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const next = Math.max(0, Math.min(bo.steps.length - 1, i + (event.key === 'ArrowRight' ? 1 : -1)));
    document.querySelector<HTMLButtonElement>(chart ? `[data-node="${next}"]` : `[data-step="${next}"] .tl-step`)?.focus();
  };

  const jump = (step: number) => {
    set('step', String(step + 1));
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(`[data-step="${step}"] .tl-step`);
      el?.scrollIntoView({ block: 'center' });
      el?.focus({ preventScroll: true });
    });
  };

  const copy = () => {
    if (harass.hasInvalidDraft) return;
    void copyLink(() => sharePageUrl('/sandbox', sp.toString(), document.baseURI));
  };

  // #19 分享卡：置灰文明（simSupport=false）、无水体冲突或骚扰草稿非法时不生成卡
  const canCard = !unsupported && !hasWaterConflict && !harass.hasInvalidDraft;
  const card = useMemo(
    () =>
      buildShareCard({
        view: v,
        target,
        boId: bo.id,
        boNameZh: bo.name.zh,
        civEn: q.civ,
        civZh: q.civ ? (civByEn(q.civ)?.zh ?? q.civ) : '通用',
        targetZh,
        dist: q.dist,
        defaultDist: WALK.default,
        house: q.house,
        patchBuild: __DATA_SOURCES__.patch.build,
        siteRoot:
          typeof document === 'undefined' ? `${location.host}${location.pathname}` : `${new URL(document.baseURI).host}${new URL(document.baseURI).pathname}`,
      }),
    [v, target, bo, q.civ, q.dist, q.house, targetZh],
  );
  const [cardOpen, setCardOpen] = useState(false);
  const shareBtn = useRef<HTMLButtonElement | null>(null);
  const openCard = (e: { currentTarget: HTMLButtonElement }) => {
    if (!canCard) return; // aria-disabled：可聚焦，点了不动
    shareBtn.current = e.currentTarget;
    setCardOpen(true);
  };
  const closeCard = useCallback(() => {
    setCardOpen(false);
    shareBtn.current?.focus();
  }, []);
  const copyBtn = (
    <button type="button" className="tl-share" onClick={copy} disabled={harass.hasInvalidDraft} aria-label="复制链接">
      <Link2 size={16} aria-hidden />
      复制链接
    </button>
  );
  const shareCardBtn = (where: string) => (
    <button
      type="button"
      className="tl-share is-ghost"
      data-t="share-card-btn"
      onClick={openCard}
      aria-disabled={canCard ? undefined : true}
      aria-describedby={canCard ? undefined : `share-note-${where}`}
    >
      <Share2 size={16} aria-hidden />
      分享
    </button>
  );
  const shareNote = (where: string) =>
    !canCard && (
      <span className="tl-share-note" id={`share-note-${where}`} data-t="share-note">
        {SHARE_DISABLED_NOTE}
      </span>
    );

  const settings = <TimelineSettings q={q} noHouses={noHouses} noNeedZh={noNeedZh} set={set} mapEnv={mapEnv} />;
  const mobileSettings = (
    <TimelineSettings
      q={q}
      noHouses={noHouses}
      noNeedZh={noNeedZh}
      set={set}
      mapEnv={mapEnv}
      showMapControls
      onSelectMap={onSelectMap}
      onSelectTier={onSelectTier}
    />
  );
  const mapAssumptions = mapEnv.model ? formatTimelineMapAssumptions(mapEnv.model, mapEnv.tier) : [];
  const fullAssumptions = [...tl.model.assumptions, ...mapAssumptions];
  const depletedSteps = mineReport
    ? { goldStep: mineReport.gold.depletedStep, stoneStep: mineReport.stone.depletedStep, isOpenMap: mapEnv.model?.topology.enclosedKind === 'open' }
    : undefined;

  const timeline = (
    <section className="pane tl" id="builds" data-t="timeline">
      <Breadcrumbs current={bo.name.zh} />
      <div className="tl-desk-only">
        <p className="ds-kicker">
          <span className="ds-diamond" aria-hidden="true" />
          <span>SANDBOX · DE {__DATA_SOURCES__.patch.build}</span>
        </p>
        <h1 className="tl-title">{bo.name.zh}</h1>
        <p className="note">
          <NumUnitText text={bo.summary} />
          {source && ` · 来源 ${source}`}
        </p>
      </div>

      <nav className="tl-back-nav ds-row-wrap-between" aria-label="沙盘列表与 A/B 导航">
        <Link className="tl-back-btn" to={buildsPath(q.civ || undefined, mapEnvRouteRef)} state={buildsFocusState(bo.id)}>
          <Icon name="arrow-left" />
          <span>返回沙盘列表</span>
        </Link>
        {!hasWaterConflict && (
          <Link
            className="tl-ab-btn"
            data-t="tl-launch-ab"
            to={sandboxClassicAbPath({
              boId: bo.id,
              civ: q.civ || undefined,
              mapId: mapEnv.mapId,
              tier: mapEnv.tier,
              dist: q.dist,
              house: q.house,
              ev: encodeHarassmentParam(harass.events) || null,
            })}
          >
            <Icon name="scale" />
            <span>载入基线 A 发起 A/B 实验</span>
          </Link>
        )}
        {!unsupported && !hasWaterConflict && (
          <BuildTimelineDuelTrigger timeline={tl} civ={q.civ || 'Generic'} labelZh={bo.name.zh} disabled={harass.hasInvalidDraft} />
        )}
      </nav>

      <TimelineControls
        orders={orders}
        bo={bo}
        q={q}
        set={set}
        setBtn={setBtn}
        openSettings={() => setDrawer(true)}
        settings={settings}
        unsupported={unsupported}
        missingById={missingById}
        currentMissing={currentMissing}
        civZh={civZh}
        noKnights={noKnights}
        branchPath={branchPath}
        mapEnv={mapEnv}
        onSelectMap={onSelectMap}
        onSelectTier={onSelectTier}
      />

      {(mapEnv.notice || cleanedMapNotice) && (
        <div className="bo-map-status" role="status" data-testid="timeline-map-status">
          <Icon name="info" />
          <span>{mapEnv.notice ?? cleanedMapNotice}</span>
          {mapEnv.unmodeledCatalogMap && (
            <Link className="bo-map-status-link nw" to={`/maps?map=${encodeURIComponent(mapEnv.unmodeledCatalogMap.id)}`}>
              查看{mapEnv.unmodeledCatalogMap.name}简介
              <Icon name="arrow-right" />
            </Link>
          )}
        </div>
      )}

      {harass.notices.length > 0 && (
        <div className="bo-map-status" role="status" data-testid="timeline-harass-notice">
          <Icon name="info" />
          <span>外部骚扰链接已自动容错修正：{harass.notices.map((s) => s.replace(/[。；;]+$/u, '')).join('；')}。</span>
        </div>
      )}

      {unsupported && !warnOff && (
        <div className="tl-civwarn" role="status" data-t="civ-warn">
          <Warn size={16} aria-hidden />
          <span>{simSupportWarning(q.civ, civByEn(q.civ)?.zh ?? q.civ)}</span>
          <button type="button" aria-label="关闭提示" onClick={hideWarning}>
            <X size={16} aria-hidden />
          </button>
        </div>
      )}
      {hasWaterConflict && mapEnv.model ? (
        <BuildMapConflictCard
          orderNameZh={bo.name.zh}
          mapName={mapEnv.model.name}
          isOpenMap={mapEnv.model.topology.enclosedKind === 'open'}
          waterCheck={waterCheck}
          onSwitchToGeneric={() => patch({ map: null, tier: null })}
          onSwitchToFastCastle={() => patch({ bo: 'fast-castle-boom', step: null })}
        />
      ) : (
        <>
          <div className="tl-summary-card">
            <TimelineSummary extra={cmpText}>
              <div role="region" aria-label="摘要">
                <ul className="tl-summary">
                  <li className="tl-arrive" data-t="sum-arrive">
                    <span className="k">到达{target?.nameZh ?? targetZh}</span>
                    <b className="tl-num" data-time>
                      {target ? `约 ${mmss(target.reachAt)}` : '—'}
                    </b>
                    <span className="tl-civ" data-t="sum-civ">
                      {civLabel}
                    </span>
                    {target && rangeLabel(target.reachAt, target.errSec) && (
                      <span className="s tl-num tl-range" data-t="sum-range">
                        {rangeLabel(target.reachAt, target.errSec)}
                      </span>
                    )}
                  </li>
                  <li className={`tl-bn${v.top ? ' is-bad' : ''}${isLongBottleneck(sumT.main) ? ' is-long' : ''}`} data-t="sum-bottleneck">
                    {v.top ? (
                      <button type="button" className="tl-jump" onClick={() => jump(v.top!.step)} aria-label={`主要卡点 ${sumT.main}，${sumT.sub}，跳到该步`}>
                        <span className="k">主要卡点</span>
                        <b>{sumT.main}</b>
                        <span className="s">{sumT.sub}</span>
                      </button>
                    ) : (
                      <>
                        <span className="k">主要卡点</span>
                        <b>没有卡点</b>
                      </>
                    )}
                  </li>
                  <li>
                    <span className="k">城镇中心闲置</span>
                    <b className="tl-num" data-time>
                      约 {mmss(v.tcIdleTotal)}
                    </b>
                  </li>
                  <li>
                    <span className="k">村民</span>
                    <b className="tl-num">{target?.vils ?? '—'}</b>
                  </li>
                </ul>
              </div>
              {civNotes.length > 0 && (
                <p className="tl-civ-note" data-t="civ-note">
                  <NumUnitText text={civNotes.join('；')} />
                </p>
              )}
            </TimelineSummary>
            <div className="tl-share-slot">
              <div className="tl-share-row">
                {copyBtn}
                {shareCardBtn('desk')}
              </div>
              {shareNote('desk')}
            </div>
          </div>

          {mineReport && <BuildMineDepletionCard report={mineReport} tier={mapEnv.tier} allowExtrapolation={false} />}

          <SandboxHarassmentPanel
            events={harass.events}
            civ={simCiv}
            walkTiles={q.dist}
            siteDistances={siteDistances}
            mapGoldDefaults={harass.mapGoldDefaults}
            onChange={harass.updateEvents}
            onInvalidChange={harass.setHasInvalidDraft}
          />

          {tl.harassmentReport && !harass.hasInvalidDraft && (
            <HarassmentReceiptStrip report={tl.harassmentReport} compareBaselinePath={harass.compareBaselineAbPath} />
          )}

          <TimelineChart v={v} selectedStep={q.step} tl={tl} showAssume={showAssume} setShowAssume={setShowAssume} />

          <TimelineSteps
            bo={displayOrder}
            tl={tl}
            v={v}
            q={q}
            noHouses={noHouses}
            noNeedZh={noNeedZh}
            hint={hint}
            hideHint={hideHint}
            nodeLabel={nodeLabel}
            roam={roam}
            jump={jump}
            set={set}
            depletedSteps={depletedSteps}
          />
          <p className="note">
            {source && <span className="tl-mob-only">来源 {source} · </span>}
            时间为模拟估算（<span className="num nw">{tl.model.version}</span>）。
            <Link to={buildsPath(q.civ || undefined, mapEnvRouteRef)} state={buildsFocusState(bo.id)}>
              返回沙盘列表
            </Link>
          </p>
        </>
      )}
      <section className="build-applicability-panel ds-card" aria-label="开局适用文明">
        <BuildApplicability order={bo} requestedCiv={q.civ} heading />
      </section>
      {sources.length > 0 && (
        <section className="tl-sources" aria-label="开局来源与估算限制">
          <h2>来源与估算限制</h2>
          <p className="note">
            DE Update <span className="num nw">{__DATA_SOURCES__.patch.build}</span> · 模型 <span className="num nw">{tl.model.version}</span>
            。以下来源用于开局编排；时间、人口和分配由本站模拟估算。
          </p>
          <ul className="tl-source-list ds-grid-sm">
            {sources.map((item) => (
              <li key={item.url}>
                <a className="ulink" href={item.url} target="_blank" rel="noopener noreferrer">
                  {item.title}
                </a>
                {' · '}
                {item.author}
                {' · 核对 '}
                <span className="num nw">{item.accessed}</span>
                <span className="tl-source-url ds-muted-xs">{item.url}</span>
              </li>
            ))}
          </ul>
          <p className="note">{publicBuildLicense(bo.license, bo.sources)}</p>
          <h3>完整估算假设</h3>
          <ul className="note tl-assumptions">
            {fullAssumptions.map((item) => (
              <li key={item}>
                <NumUnitText text={item} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {!hasWaterConflict && (
        <div className="tl-share-sticky">
          <div className="tl-share-row">
            {copyBtn}
            {shareCardBtn('mob')}
          </div>
          {shareNote('mob')}
        </div>
      )}
      {copied && (
        <div className="tl-toast" {...statusProps} data-t="toast-copied">
          <Check size={16} strokeWidth={2} aria-hidden />
          链接已复制
        </div>
      )}
      {manualLink && (
        <div>
          <p className="note" {...statusProps}>
            {status}
          </p>
          <label className="note share-link-manual">
            手动复制开局链接
            <textarea aria-label="手动复制开局链接" readOnly value={manualLink} rows={3} onFocus={(e) => e.currentTarget.select()} />
          </label>
        </div>
      )}
      <TimelineShareModal open={cardOpen} card={card} boId={bo.id} civ={q.civ} spString={sp.toString()} onClose={closeCard} />

      {drawer && (
        <div className="tl-scrim" onClick={close}>
          <div ref={sheet} className="tl-sheet" role="dialog" aria-modal="true" aria-label="设置" onClick={(e) => e.stopPropagation()}>
            <div className="tl-sheet-head">
              <span className="tl-grab" aria-hidden />
              <b>设置</b>
              <button type="button" className="tl-x" onClick={close} aria-label="关闭">
                <X size={18} aria-hidden />
              </button>
            </div>
            <div className="tl-sheet-body">{mobileSettings}</div>
            <div className="tl-sheet-foot">
              <button type="button" className="tl-ghost" onClick={() => patch({ dist: null, house: null, map: null, tier: null })}>
                恢复默认
              </button>
              <button type="button" className="tl-primary" onClick={close}>
                完成
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
  return timeline;
}
