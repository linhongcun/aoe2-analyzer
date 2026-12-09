import { Fragment, Suspense, useEffect, useMemo, useRef, type ComponentType, type MouseEventHandler } from 'react';
import { Link, Navigate, useLocation, useNavigate, useNavigationType, useParams } from 'react-router-dom';
import { civByEn, civs } from '../../../data';
import { formationRoutesFor } from '../../../domain/civFormations';
import { civUniqueTechs, civUniqueUnitItems, relatedRegionalUnitItems } from '../../../domain/civKit';
import { civEnCasePath } from '../../../domain/civRoute';
import { DLCS } from '../../../domain/dlc';
import { civKitTechInsights } from '../../../domain/insights';
import { AGE_ZH, TYPE_ZH } from '../../../domain/ratings';
import type { Civ } from '../../../domain/types';
import { DlcImg, img, TechIcon } from '../../../shared/ui/art';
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
import { usePreviousHistoryEntry } from '../../../shared/utils/navigationEntry';
import { session } from '../../../shared/utils/sticky';
import { useCoreTrees, type CoreTreesResources } from '../../../shared/utils/useCoreTrees';
import { civDisplayText } from '../displayNames';
import { readBrowseReturn } from '../logic/browse';
import { makeCivBrowseRestoreState, readLiveCivBrowseOrigin, updateStoredCivBrowseReturnSnapshotCiv } from '../logic/browseReturnSnapshot';
import { BonusRows } from './BonusRows';
import { CivBackground } from './CivBackground';
import { CivFormations } from './CivFormations';
import { CivInlineNotes } from './CivInlineNotes';
import { EmNum, KitUnits } from './CivKitUnits';
import { CivProfileCard } from './CivProfileCard';
import { CivRegionalBuildings } from './CivRegionalBuildings';
import { CivUniqueBuildings } from './CivUniqueBuildings';
import { useCivBonusReturn } from './useCivBonusReturn';
import { isFormationHash, readFormationReturn } from './useFormationNavigation';
import './civ-techtree-section.css';
import './civ-read.css';
import './civ-detail-1285.css';
import './civ-hierarchy.css';

const TAB_ANCHOR: Record<string, string> = { ov: 'identity', data: 'identity', tech: 'kit', formations: 'formations', techtree: 'techtree', history: 'patches' };
const CHAPTERS = [['identity', '身份'], ['bonuses', '加成'], ['kit', '套件'], ['techtree', '科技树'], ['patches', '更新日志'], ['formations', '推荐阵容'], ['more', '工具']] as const;
type TechTreeComponent = ComponentType<{ civEn: string; resources: CoreTreesResources }>;

const chapterFocusTarget = (id: string) => {
  const s = document.getElementById(id);
  return s ? (id === 'techtree' ? s : s.querySelector<HTMLElement>('h1, h2')) : null;
};
const TechTreePending = () => <div className="civ-tt-frame is-start is-end"><p className="civ-tt-skel ds-row-between" role="status">正在加载科技树…</p></div>;

export default function CivDetail({ techTree }: { techTree: TechTreeComponent }) {
  const { en = '' } = useParams(), location = useLocation();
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
  const previous = usePreviousHistoryEntry(), bonusReturn = useCivBonusReturn(c.en);
  const restoreOwner = useMemo(() => (bonusReturn.ownsRestore ? 'bonus' : readFormationReturn(c.en, previous) ? 'formation' : null), [bonusReturn.ownsRestore, c.en, previous]);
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
      const anchor = TAB_ANCHOR[tab] ?? '';
      return navigate({ pathname: location.pathname, search: next.toString() ? '?' + next : '', hash: anchor ? '#' + anchor : '' }, { replace: true, state: browseState });
    }
    if (location.hash === '#history') return navigate({ pathname: location.pathname, search: location.search, hash: '#patches' }, { replace: true, state: browseState });
    if (isFormationHash(location.hash)) return;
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
  const formationRoutes = useMemo(() => formationRoutesFor(c.en) ?? [], [c.en]);
  const formationAges = useMemo(() => [...new Set(formationRoutes.map((r) => r.age))].sort((a, b) => a - b), [formationRoutes]);
  const tools = [
    ['civ-tool-builds', `/sandbox?civ=${c.en}`, '沙盘推演'],
    ['civ-tool-production', `/production?civ=${c.en}`, '持续生产'],
    ['civ-tool-train-total', `/production?mode=train-total&civ=${c.en}`, '训练总价'],
    ['civ-tool-compare', `/compare?a=${c.en}`, '文明对比'],
  ] as const;
  const chapterState = (id: string) =>
    id === 'formations' ? { ...browseState, focusFormation: true } : location.hash === '#' + id ? browseState : { ...browseState, civChapterFocus: id };
  const handleChapterClick = (id: string): MouseEventHandler<HTMLAnchorElement> => (e) => {
    if (id === 'formations' || location.hash !== '#' + id || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    document.getElementById(id)?.scrollIntoView({ block: 'start' });
    chapterFocusTarget(id)?.focus({ preventScroll: true });
  };
  const chapterItems: DetailChapterItem[] = CHAPTERS.map(([id, label]) => ({
    kind: 'link', id, label, to: { pathname: location.pathname, search: location.search, hash: `#${id}` }, state: chapterState(id), onClick: handleChapterClick(id),
  }));

  return (
    <CivBackground civ={c.en} className="civ-read">
      <DetailShell
        hero={
          <DetailHero
            topRow={<Breadcrumbs current={c.zh} />} as="header" artMode="civ" id="identity" className="civ-identity" testId="civ-identity"
            civArtLayer={<div className="identity-art" aria-hidden="true" />} media={<img className="civ-crest" src={img(`civs/${c.en.toLowerCase()}.webp`)} alt="" />}
            eyebrow={<><p className="dh-kicker">CIVILIZATION PROFILE</p>{c.dlc != null && <p className="civ-dlc"><DlcImg i={c.dlc} /><span>{DLCS[c.dlc]!.zh}</span></p>}</>}
            title={<h1 tabIndex={-1}>{c.zh}<span>{c.en}</span></h1>}
            summary={<p className="civ-official">官方定位：<em>{c.desc}</em></p>}
            tags={c.ty.length > 0 ? <div className="civ-tags">{c.ty.map((type) => <span key={type} className="tag">{TYPE_ZH[type]}</span>)}</div> : undefined}
            actionsClassName="civ-identity-actions"
            actions={
              <>
                <Link className="ds-cta-primary civ-techtree-cta" data-testid="civ-head-techtree" to={{ pathname: location.pathname, search: location.search, hash: '#techtree' }} state={chapterState('techtree')} onClick={handleChapterClick('techtree')}>
                  <Icon name="git-branch" /><span>查看科技树</span>
                </Link>
                <div className="civ-identity-secondary ds-row-wrap">
                  <CivPicker
                    id="civ-head-switch" label="切换文明" value={c.en} selectedPrefix="切换文明" compactTrigger
                    onChange={(nextEn) => {
                      if (!nextEn || nextEn === c.en) return;
                      const preserved = new URLSearchParams();
                      if ((listReturn.kind === 'filtered' || listReturn.kind === 'pending') && listReturn.listQuery) preserved.set('civList', listReturn.listQuery);
                      if (browseOrigin) updateStoredCivBrowseReturnSnapshotCiv(browseOrigin.originId, nextEn);
                      navigate({ pathname: `/civ/${nextEn}`, search: preserved.toString() ? `?${preserved}` : '' }, { state: browseOrigin && makeCivBrowseRestoreState({ ...browseOrigin, targetCiv: nextEn }) });
                    }}
                  />
                  {listReturn.kind !== 'pending' && (
                    <Link className="civ-list-link" to={listReturn.kind === 'filtered' ? listReturn.to : '/civs'} state={browseState} aria-describedby={listReturn.kind === 'invalid' ? 'civ-list-return-note' : undefined}>
                      {listReturn.kind === 'filtered' ? '返回筛选结果' : '文明列表'}
                    </Link>
                  )}
                  <CopyPageLink key={c.en} variant="icon" />
                </div>
                {listReturn.kind === 'invalid' && <p className="civ-list-return-note" id="civ-list-return-note">原筛选条件无法恢复，将打开全部文明。</p>}
              </>
            }
          />
        }
        chapterNav={<DetailChapterNav items={chapterItems} className="civ-chapters" routeKey={location.pathname} hash={location.hash} heightCssVar="--civ-chapter-bar-height" />}
        main={
          <>
            <section id="bonuses" aria-labelledby="civ-bonus-title" data-testid="civ-bonuses">
              <p className="civ-kicker">机制事实</p><h2 id="civ-bonus-title" tabIndex={-1}>文明加成</h2>
              <BonusRows key={`${c.en}:${location.key}`} c={c} onCaptureLink={bonusReturn.captureLink} />
            </section>
            <section className="civ-kit" id="kit" aria-labelledby="civ-kit-title" data-testid="civ-kit">
              <p className="civ-kicker">本文明套件</p><h2 id="civ-kit-title" tabIndex={-1}>关键兵种与科技</h2>
              <p className="note">打开单位资料时保留{c.zh}文明。能造什么、缺什么见下方<Link to={{ pathname: location.pathname, search: location.search, hash: '#techtree' }} state={browseState}>科技树</Link>。</p>
              {resources.core.pending && <p role="status">正在加载兵种与科技…</p>}
              {resources.core.error && <div role="alert"><p>关键兵种与科技读取失败。</p><button type="button" onClick={resources.core.retry}>重试兵种与科技</button></div>}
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
              <CivUniqueBuildings civ={c.en} buildings={core?.buildings ?? null} />
              <CivRegionalBuildings civ={c.en} buildings={core?.buildings ?? null} />
            </section>
          </>
        }
        aside={<CivProfileCard civ={c} formationCount={formationRoutes.length} formationAges={formationAges} formationsTo={{ pathname: location.pathname, search: location.search, hash: '#formations' }} formationsState={chapterState('formations')} />}
        asideLabel="准备一局"
        fullWidth={
          <>
            <section id="techtree" className="civ-techtree tree-pane" data-tree-civ={c.en} data-testid="civ-techtree" aria-labelledby="civ-tt-title" tabIndex={-1}>
              <div className="civ-tt-title"><p className="civ-kicker">能造什么、缺什么</p><h2 id="civ-tt-title">科技树</h2></div>
              <Suspense fallback={<TechTreePending />}><TechTree civEn={c.en} resources={resources} /></Suspense>
            </section>
            <DetailSource note="加成、单位与科技来自当前数据目录" />
            <EntityTimeline id="patches" testId="civ-patches" className="civ-patches" headingLevel={2} state={timeline} />
            <CivFormations key={c.en} civ={c.en} resources={resources} suppressRestore={restoreOwner === 'bonus'} />
            <p className="note civ-reading-note">开局短句不作为本页推荐依据；如需查看陆战 7 维客观能力与证据明细，可前往「文明对比」。</p>
            <section className="civ-more" id="more" data-testid="civ-more">
              <p className="civ-kicker">继续使用</p><h2 id="civ-more-title" tabIndex={-1}>工具</h2>
              <p className="civ-continue ds-row-wrap" data-testid="civ-related-tools">
                <span className="civ-continue-lab">用这个文明继续：</span>
                {tools.map(([id, to, label]) => <Link key={id} data-testid={id} to={to}>{label}</Link>)}
              </p>
              <p className="note">这些入口沿用现有工具参数。阵容兵量、科技与成型总投入不会自动带入。</p>
            </section>
          </>
        }
      />
    </CivBackground>
  );
}
