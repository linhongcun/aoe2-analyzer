import { Fragment, Suspense, useEffect, useMemo, useRef, type ComponentType, type MouseEventHandler } from 'react';
import { Link, Navigate, useLocation, useNavigate, useNavigationType, useParams } from 'react-router-dom';
import { civByEn, civs } from '../../../data';
import { civUniqueTechs, civUniqueUnitItems, relatedRegionalUnitItems } from '../../../domain/civKit';
import { catalogCivByRouteEn, civEnCasePath } from '../../../domain/civRoute';
import { DLCS } from '../../../domain/dlc';
import { resolveLegacyCivFormationRedirect } from '../../../domain/formationRoute';
import { civKitTechInsights } from '../../../domain/insights';
import { AGE_ZH } from '../../../domain/ratings';
import type { Civ } from '../../../domain/types';
import { DlcImg, img, TechIcon, UnitIcon } from '../../../shared/ui/art';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { CopyPageLink, DetailSource } from '../../../shared/ui/DetailBlocks';
import { DetailChapterNav, type DetailChapterItem } from '../../../shared/ui/DetailChapterNav';
import { DetailHero } from '../../../shared/ui/DetailHero';
import { DetailShell } from '../../../shared/ui/DetailShell';
import { EntityTimeline } from '../../../shared/ui/EntityTimeline';
import { Icon } from '../../../shared/ui/Icon';
import { Breadcrumbs } from '../../../shared/ui/layout';
import NotFound from '../../../shared/ui/NotFound';
import { useEntityTimeline } from '../../../shared/ui/useEntityTimeline';
import { DATA_SOURCES } from '../../../shared/utils/dataInfo';
import { usePreviousHistoryEntry } from '../../../shared/utils/navigationEntry';
import { session } from '../../../shared/utils/sticky';
import { useCoreTrees, type CoreTreesResources } from '../../../shared/utils/useCoreTrees';
import { civDisplayText } from '../displayNames';
import { readBrowseReturn } from '../logic/browse';
import { makeCivBrowseRestoreState, readLiveCivBrowseOrigin, updateStoredCivBrowseReturnSnapshotCiv } from '../logic/browseReturnSnapshot';
import { BonusRows } from './BonusRows';
import { CivBackground } from './CivBackground';
import { CivInlineNotes } from './CivInlineNotes';
import { EmNum, KitUnits } from './CivKitUnits';
import { CivProfileCard } from './CivProfileCard';
import { CivRegionalBuildings } from './CivRegionalBuildings';
import { CivUniqueBuildings } from './CivUniqueBuildings';
import { useCivBonusReturn } from './useCivBonusReturn';
import { useCivToolReturn } from './useCivToolReturn';
import './civ-techtree-section.css';
import './civ-read.css';
import './civ-detail-1285.css';
import './civ-hierarchy.css';
import './civ-detail-d2.css';

const TAB_ANCHOR: Record<string, string> = { ov: 'identity', data: 'identity', tech: 'kit', techtree: 'techtree', history: 'patches' };
const CHAPTERS = [['identity', '概览'], ['bonuses', '加成'], ['kit', '兵种与科技'], ['techtree', '科技树'], ['patches', '更新日志'], ['more', '工具 · 阵容推荐']] as const;
type TechTreeComponent = ComponentType<{ civEn: string; resources: CoreTreesResources; onSelectCiv?: (nextEn: string) => void }>;

const chapterFocusTarget = (id: string) => {
  const s = document.getElementById(id);
  return s ? (id === 'techtree' ? s : s.querySelector<HTMLElement>('h1, h2')) : null;
};
const TechTreePending = () => <div className="civ-tt-frame is-start is-end"><p className="civ-tt-skel ds-row-between" role="status">正在加载科技树…</p></div>;

export default function CivDetail({ techTree }: { techTree: TechTreeComponent }) {
  const { en = '' } = useParams(), location = useLocation();
  const matchedCiv = catalogCivByRouteEn(civs, en);
  if (matchedCiv) {
    const legacyFormation = resolveLegacyCivFormationRedirect(matchedCiv.en, location.search, location.hash);
    if (legacyFormation) {
      return (
        <Navigate
          to={legacyFormation.to}
          state={legacyFormation.focusRouteId ? { focusFormationRoute: legacyFormation.focusRouteId } : undefined}
          replace
        />
      );
    }
  }
  const canonicalPath = civEnCasePath(civs, en);
  if (canonicalPath) {
    const targetCiv = canonicalPath.slice('/civ/'.length);
    const origin = readLiveCivBrowseOrigin(location.state, targetCiv);
    return <Navigate to={{ pathname: canonicalPath, search: location.search, hash: location.hash }} state={origin && makeCivBrowseRestoreState({ ...origin, targetCiv })} replace />;
  }
  const c = civByEn(en);
  return c ? <CivReading c={c} techTree={techTree} /> : <NotFound />;
}

function CivReading({ c, techTree: TechTree }: { c: Civ; techTree: TechTreeComponent }) {
  const location = useLocation(), navigate = useNavigate(), navigationType = useNavigationType();
  const timeline = useEntityTimeline('civs', c.en);
  const resources = useCoreTrees(), core = resources.core.data;
  const previous = usePreviousHistoryEntry(), bonusReturn = useCivBonusReturn(c.en), toolReturn = useCivToolReturn(c.en);
  const restoreOwner = bonusReturn.ownsRestore ? 'bonus' : toolReturn.ownsRestore ? 'tool' : null;
  const params = new URLSearchParams(location.search);
  const listReturn = readBrowseReturn(params, core, resources.core.pending);
  const browseOrigin = readLiveCivBrowseOrigin(location.state, c.en);
  const originId = browseOrigin?.originId;
  const sourceView = browseOrigin?.sourceView;
  const browseState = useMemo(() => (originId ? makeCivBrowseRestoreState({ originId, sourceView, targetCiv: c.en }) : undefined), [c.en, originId, sourceView]);
  const tab = params.get('tab');
  const chapterFocusConsumed = useRef<string | null>(null);

  useEffect(() => {
    session.lastCiv = c.en;
    if (restoreOwner !== null) return;
    if (tab != null && tab !== 'history') {
      const next = new URLSearchParams(location.search);
      next.delete('tab');
      const hasConcreteHash = Boolean(location.hash && location.hash !== '#');
      const nextHash = hasConcreteHash
        ? location.hash === '#history'
          ? '#patches'
          : location.hash
        : TAB_ANCHOR[tab]
          ? '#' + TAB_ANCHOR[tab]
          : '';
      return navigate({ pathname: location.pathname, search: next.toString() ? '?' + next : '', hash: nextHash }, { replace: true, state: browseState });
    }
    if (location.hash === '#history') return navigate({ pathname: location.pathname, search: location.search, hash: '#patches' }, { replace: true, state: browseState });
    const id = location.hash.replace(/^#/, '') || (tab === 'history' ? 'patches' : '');
    if (!id) { if (navigationType !== 'POP') scrollTo(0, 0); return; }
    if (navigationType === 'POP' && previous) return;
    const focus = navigationType === 'PUSH' && (location.state as { civChapterFocus?: unknown } | null)?.civChapterFocus === id && chapterFocusConsumed.current !== location.key;
    if (focus) chapterFocusConsumed.current = location.key;

    let settleObserver: ResizeObserver | undefined, settleFrame = 0, settleTimer = 0;
    const userEvents = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;
    const stopSettle = () => {
      settleObserver?.disconnect(); settleObserver = undefined;
      if (settleFrame) cancelAnimationFrame(settleFrame); settleFrame = 0;
      if (settleTimer) window.clearTimeout(settleTimer); settleTimer = 0;
      for (const evt of userEvents) window.removeEventListener(evt, stopSettle);
    };
    const isColdLoading = () => Boolean(document.querySelector('#kit [role="status"], #patches .et-skeleton, #techtree p.civ-tt-skel') || document.querySelector('#techtree .civ-tt-skel[role="status"]')?.textContent?.includes('正在加载'));
    const frame = requestAnimationFrame(() => {
      const target = document.getElementById(id);
      if (!target) return;
      target.scrollIntoView({ block: 'start' });
      if (focus) chapterFocusTarget(id)?.focus({ preventScroll: true });
      if ((id === 'techtree' || id === 'patches' || id === 'more') && typeof ResizeObserver !== 'undefined') {
        const readRoot = document.querySelector<HTMLElement>('.civ-read');
        if (!readRoot) return;
        let lastHeight = readRoot.getBoundingClientRect().height;
        const scheduleStop = () => { if (settleTimer) window.clearTimeout(settleTimer); if (!isColdLoading()) settleTimer = window.setTimeout(stopSettle, 250); };
        for (const evt of userEvents) window.addEventListener(evt, stopSettle, { passive: true, once: true });
        settleObserver = new ResizeObserver(() => {
          const h = readRoot.getBoundingClientRect().height;
          if (Math.abs(h - lastHeight) < 1) return scheduleStop();
          lastHeight = h;
          if (settleFrame) cancelAnimationFrame(settleFrame);
          settleFrame = requestAnimationFrame(() => { settleFrame = 0; document.getElementById(id)?.scrollIntoView({ block: 'start' }); scheduleStop(); });
        });
        settleObserver.observe(readRoot);
        scheduleStop();
      }
    });
    return () => { cancelAnimationFrame(frame); stopSettle(); };
  }, [browseState, c, location.hash, location.key, location.pathname, location.search, location.state, navigate, navigationType, previous, restoreOwner, tab]);

  const uniqueUnits = core ? civUniqueUnitItems(c.en, core.units, core.fam) : [];
  const uniqueTechs = core ? civUniqueTechs(c.en, core.techs) : [];
  const regional = core ? relatedRegionalUnitItems(c, core.units, core.techs, core.fam) : [];
  const tools = [
    ['civ-tool-builds', `/sandbox?civ=${c.en}`, '/sandbox', '沙盘推演', 'compass', false],
    ['civ-tool-production', `/production?civ=${c.en}`, '/production', '持续生产', 'factory', false],
    ['civ-tool-train-total', `/production?mode=train-total&civ=${c.en}`, '/production', '训练总价', 'calculator', false],
    ['civ-tool-formations', `/formations?civ=${c.en}`, '/formations', '打开阵容推荐', 'users', true],
  ] as const;
  const switchCiv = (nextEn: string, hash = '') => {
    if (!nextEn || nextEn === c.en) return;
    const preserved = new URLSearchParams();
    if ((listReturn.kind === 'filtered' || listReturn.kind === 'pending') && listReturn.listQuery) preserved.set('civList', listReturn.listQuery);
    if (browseOrigin) updateStoredCivBrowseReturnSnapshotCiv(browseOrigin.originId, nextEn);
    navigate(
      { pathname: `/civ/${nextEn}`, search: preserved.toString() ? `?${preserved}` : '', hash },
      { state: browseOrigin && makeCivBrowseRestoreState({ ...browseOrigin, targetCiv: nextEn }) },
    );
  };
  const chapterState = (id: string) =>
    location.hash === '#' + id ? browseState : { ...browseState, civChapterFocus: id };
  const handleChapterClick = (id: string): MouseEventHandler<HTMLAnchorElement> => (e) => {
    if (location.hash !== '#' + id || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    document.getElementById(id)?.scrollIntoView({ block: 'start' });
    chapterFocusTarget(id)?.focus({ preventScroll: true });
  };
  const chapterItems: DetailChapterItem[] = CHAPTERS.map(([id, label]) => ({
    kind: 'link', id, label, to: { pathname: location.pathname, search: location.search, hash: `#${id}` }, state: chapterState(id), onClick: handleChapterClick(id),
  }));
  const heroQuick = resources.core.pending ? (
    <div className="civ-unique-shortcuts is-loading" data-testid="civ-unique-shortcuts">
      <p>正在加载兵种与科技…</p>
    </div>
  ) : resources.core.error ? (
    <div className="civ-unique-shortcuts is-error" data-testid="civ-unique-shortcuts">
      <p>兵种与科技读取失败</p>
      <Link className="civ-quick-retry" to={{ pathname: location.pathname, search: location.search, hash: '#kit' }} state={chapterState('kit')} onClick={handleChapterClick('kit')}>
        <span>前往重试</span>
        <Icon name="chevron-right" />
      </Link>
    </div>
  ) : core && (uniqueUnits.length > 0 || uniqueTechs.length > 0) ? (
    <nav className="civ-unique-shortcuts" data-testid="civ-unique-shortcuts" aria-label="独特内容入口">
      {uniqueUnits.length > 0 && (
        <div className="civ-quick-group" data-testid="civ-hero-unique-units">
          <p>独特单位</p>
          <div className="civ-quick-links">
            {uniqueUnits.map(({ u }) => (
              <Link key={u.id} className="civ-quick-link" to={`/unit/${u.id}?civ=${encodeURIComponent(c.en)}`}>
                <UnitIcon u={u} />
                <span>{u.zh}</span>
              </Link>
            ))}
          </div>
        </div>
      )}
      {uniqueTechs.length > 0 && (
        <div className="civ-quick-group" data-testid="civ-hero-unique-techs">
          <p>独特科技</p>
          <div className="civ-quick-links">
            {uniqueTechs.map((tech) => (
              <Link key={tech.id} className="civ-quick-link" to={`/tech/${tech.id}`}>
                <TechIcon t={tech} />
                <span>{tech.zh}</span>
              </Link>
            ))}
          </div>
        </div>
      )}
    </nav>
  ) : undefined;
  const dataBuild = DATA_SOURCES.patch?.build;
  const heroFacts = (
    <dl className="civ-identity-facts" data-testid="civ-identity-facts">
      <div className="civ-fact-item">
        <dt>文明加成</dt>
        <dd className="num nw">{c.bon.length} 条</dd>
      </div>
      {c.tb && (
        <div className="civ-fact-item">
          <dt>团队加成</dt>
          <dd className="num nw">1 条</dd>
        </div>
      )}
      {dataBuild != null && (
        <div className="civ-fact-item">
          <dt>数据版本</dt>
          <dd className="num nw">DE {dataBuild}</dd>
        </div>
      )}
    </dl>
  );
  const heroRight = (
    <div className="civ-identity-panel">
      {heroFacts}
      {heroQuick}
    </div>
  );

  return (
    <CivBackground civ={c.en} className="civ-read">
      <DetailShell
        hero={
          <DetailHero
            topRow={
              <>
                <Breadcrumbs current={c.zh} />
                <div className="civ-top-controls">
                  <div className="civ-top-actions">
                    <CivPicker
                      id="civ-head-switch" label="切换文明" value={c.en} selectedPrefix="切换文明" compactTrigger
                      onChange={(nextEn) => switchCiv(nextEn)}
                    />
                    {listReturn.kind !== 'pending' && (
                      <Link className="civ-list-link" to={listReturn.kind === 'filtered' ? listReturn.to : '/civs'} state={browseState} aria-describedby={listReturn.kind === 'invalid' ? 'civ-list-return-note' : undefined}>
                        {listReturn.kind === 'filtered' ? '返回筛选结果' : '文明列表'}
                      </Link>
                    )}
                    <CopyPageLink key={c.en} variant="icon" />
                  </div>
                  {listReturn.kind === 'invalid' && <p className="civ-list-return-note" id="civ-list-return-note">原筛选条件无法恢复，将打开全部文明。</p>}
                </div>
              </>
            }
            as="header" artMode="civ" id="identity" className="civ-identity" testId="civ-identity"
            civArtLayer={<div className="identity-art" aria-hidden="true" />} media={<img className="civ-crest" src={img(`civs/${c.en.toLowerCase()}.webp`)} alt="" />}
            eyebrow={
              <div className="civ-identity-meta">
                <p className="civ-official"><span className="sr-only">官方定位：</span><span>{c.desc}</span></p>
                {c.dlc != null && <p className="civ-dlc"><DlcImg i={c.dlc} /><span>{DLCS[c.dlc]!.zh}</span></p>}
              </div>
            }
            title={<h1 tabIndex={-1}>{c.zh}<span>{c.en}</span></h1>}
            meta={
              <div className="civ-primary-actions">
                <Link
                  className="ds-cta-primary civ-techtree-cta"
                  data-testid="civ-head-techtree"
                  to={{ pathname: location.pathname, search: location.search, hash: '#techtree' }}
                  state={chapterState('techtree')}
                  onClick={(event) => {
                    if (location.hash !== '#techtree') toolReturn.captureClick('civ-head-techtree', location.pathname, '#techtree')(event);
                    handleChapterClick('techtree')(event);
                  }}
                >
                  <Icon name="git-branch" /><span>查看科技树</span>
                </Link>
              </div>
            }
            actionsClassName="civ-identity-unique"
            actions={heroRight}
          />
        }
        chapterNav={<DetailChapterNav items={chapterItems} className="civ-chapters" routeKey={location.pathname} hash={location.hash} heightCssVar="--civ-chapter-bar-height" />}
        main={
          <>
            <section id="bonuses" aria-labelledby="civ-bonus-title" data-testid="civ-bonuses">
              <div className="civ-section-head">
                <h2 id="civ-bonus-title" tabIndex={-1}><Icon name="sparkles" />文明加成</h2>
                <Link className="civ-bonus-catalog-link" data-testid="civ-bonuses-catalog-link" to={`/bonuses?q=${encodeURIComponent(c.zh)}`}>
                  <span>在加成目录搜本文明</span>
                  <Icon name="chevron-right" />
                </Link>
              </div>
              <BonusRows key={`${c.en}:${location.key}`} c={c} onCaptureLink={bonusReturn.captureLink} />
            </section>
            <section className="civ-kit" id="kit" aria-labelledby="civ-kit-title" data-testid="civ-kit">
              <h2 id="civ-kit-title" tabIndex={-1}><Icon name="shield" />关键兵种与科技</h2>
              <p className="note">打开单位资料时保留{c.zh}文明。能造什么、缺什么见下方<Link to={{ pathname: location.pathname, search: location.search, hash: '#techtree' }} state={browseState}>科技树</Link>。</p>
              {resources.core.pending && <p role="status">正在加载兵种与科技…</p>}
              {resources.core.error && (
                <div className="civ-core-error" role="alert">
                  <p>关键兵种与科技读取失败。</p>
                  <button
                    type="button"
                    onClick={() => {
                      document.getElementById('civ-kit-title')?.focus({ preventScroll: true });
                      resources.core.retry();
                    }}
                  >
                    重试兵种与科技
                  </button>
                </div>
              )}
              <KitUnits civ={c.en} label="独特单位" hint="本文明专属" lines={uniqueUnits} buildings={core?.buildings ?? null} testId="civ-unique-units" />
              {uniqueTechs.length > 0 && (
                <div className="civ-kit-group" data-testid="civ-unique-techs">
                  <p className="civ-group-title"><b>独特科技</b><span>本文明专属</span></p>
                  {uniqueTechs.map((tech) => (
                    <Fragment key={tech.id}>
                      <Link className="kit-row" to={`/tech/${tech.id}`}>
                        <span className="kit-icons"><TechIcon t={tech} /></span>
                        <span className="kit-meta"><span className="kit-name">{tech.zh}</span><span className="kit-sub"><EmNum text={civDisplayText(tech.desc, c.en, core)} /></span></span>
                        <span className="kit-age">{AGE_ZH[tech.age] ?? ''}</span>
                      </Link>
                      <CivInlineNotes items={civKitTechInsights(c.en, tech.id)} variant="kit" />
                    </Fragment>
                  ))}
                </div>
              )}
              <KitUnits civ={c.en} label="区域单位" hint="与本文明加成或独特科技有关" lines={regional} buildings={core?.buildings ?? null} testId="civ-regional-units" />
              {core && <CivUniqueBuildings civ={c.en} buildings={core.buildings} />}
              {core && <CivRegionalBuildings civ={c.en} buildings={core.buildings} />}
            </section>
          </>
        }
        aside={<CivProfileCard civ={c} onCaptureTool={toolReturn.captureClick} />}
        asideLabel="准备一局"
        fullWidth={
          <>
            <section id="techtree" className="civ-techtree tree-pane" data-tree-civ={c.en} data-testid="civ-techtree" aria-labelledby="civ-tt-title" tabIndex={-1}>
              <div className="civ-tt-title"><p className="civ-kicker">能造什么、缺什么</p><h2 id="civ-tt-title">科技树</h2></div>
              <Suspense fallback={<TechTreePending />}><TechTree civEn={c.en} resources={resources} onSelectCiv={(nextEn) => switchCiv(nextEn, '#techtree')} /></Suspense>
            </section>
            <DetailSource note="加成、单位与科技来自当前数据目录" />
            <EntityTimeline id="patches" testId="civ-patches" className="civ-patches" headingLevel={2} state={timeline} />
            <section className="civ-more" id="more" data-testid="civ-more">
              <h2 id="civ-more-title" tabIndex={-1}>用工具继续研究</h2>
              <p className="civ-more-lead">只带入{c.zh}，不预设地图、时代、资源、科技、兵量或敌情。</p>
              {toolReturn.notice && (
                <p className="civ-more-return-notice" role="status" aria-live="polite">
                  {toolReturn.notice}
                </p>
              )}
              <div className="civ-more-tools" data-testid="civ-related-tools">
                {tools.map(([id, to, destPath, label, icon, featured]) => (
                  <Link
                    key={id}
                    className={featured ? 'civ-more-tool is-featured' : 'civ-more-tool'}
                    data-testid={id}
                    to={to}
                    onClick={toolReturn.captureClick(id, destPath)}
                  >
                    <Icon name={icon} />
                    <span>{label}</span>
                  </Link>
                ))}
              </div>
              <div className="civ-more-notes">
                <p>阵容推荐提供配兵建议，默认时代和路线由工具确定。</p>
              </div>
            </section>
          </>
        }
      />
    </CivBackground>
  );
}
