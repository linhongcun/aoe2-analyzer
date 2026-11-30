import { Fragment, Suspense, useEffect, useMemo, useRef, type ComponentType } from 'react';
import { Link, Navigate, useLocation, useNavigate, useNavigationType, useParams } from 'react-router-dom';
import { civEnCasePath } from '../../../domain/civRoute';
import { startReturnPath } from '../../../domain/startGameReturn';
import { civByEn, civs } from '../../../data';
import { getCivMapMechanicLinks } from '../../../data/mapTacticsIndex';
import { DLCS } from '../../../domain/dlc';
import { civKitTechInsights, civKitUnitInsights } from '../../../domain/insights';
import { civUniqueTechs, civUniqueUnitItems, relatedRegionalUnitItems, type KitUnitItem } from '../../../domain/civKit';
import { AGE_ZH, TYPE_ZH } from '../../../domain/ratings';
import type { Building, Civ } from '../../../domain/types';
import { DlcImg, img, TechIcon, UnitIcon } from '../../../shared/ui/art';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';
import { Breadcrumbs } from '../../../shared/ui/layout';
import { CopyPageLink, DetailSource } from '../../../shared/ui/DetailBlocks';
import { DetailChapterNav, type DetailChapterItem } from '../../../shared/ui/DetailChapterNav';
import { session } from '../../../shared/utils/sticky';
import { useCoreTrees, type CoreTreesResources } from '../../../shared/utils/useCoreTrees';
import { usePreviousHistoryEntry } from '../../../shared/utils/navigationEntry';
import { HistoricalEntityDetail } from '../../../shared/ui/PatchHistory';
import { EntityTimeline } from '../../../shared/ui/EntityTimeline';
import { useEntityTimeline } from '../../../shared/ui/useEntityTimeline';
import { readBrowseReturn } from '../logic/browse';
import { makeCivBrowseRestoreState, readLiveCivBrowseOrigin, updateStoredCivBrowseReturnSnapshotCiv } from '../logic/browseReturnSnapshot';
import { CivInlineNotes } from './CivInlineNotes';
import { CivBackground } from './CivBackground';
import { CivRegionalBuildings } from './CivRegionalBuildings';
import { CivUniqueBuildings } from './CivUniqueBuildings';
import { CivFormations } from './CivFormations';
import { BonusRows } from './BonusRows';
import { useCivBonusReturn } from './useCivBonusReturn';
import { isFormationHash, readFormationReturn } from './useFormationNavigation';
import './civ-read.css';
import './civ-start-return.css';
import './civ-detail-1285.css';

const TAB_ANCHOR: Record<string, string> = {
  ov: 'identity',
  data: 'identity',
  tech: 'kit',
  formations: 'formations',
  techtree: 'techtree',
  history: 'patches',
};

const CHAPTERS = [
  ['identity', '身份'],
  ['bonuses', '加成'],
  ['kit', '套件'],
  ['techtree', '科技树'],
  ['patches', '更新日志'],
  ['formations', '推荐阵容'],
  ['more', '工具'],
] as const;

type CivRestoreOwner = 'bonus' | 'formation' | null;

interface CivRestoreEntry {
  civ: string;
  key: string;
  pathname: string;
  search: string;
  hash: string;
  owner: CivRestoreOwner;
}

function chapterFocusTarget(id: string): HTMLElement | null {
  const section = document.getElementById(id);
  if (!section) return null;
  return id === 'techtree' ? section : section.querySelector<HTMLElement>('h1, h2');
}

function TechTreePending() {
  return (
    <div className="civ-tt-frame is-start is-end">
      <p className="civ-tt-skel" role="status">
        正在加载科技树…
      </p>
    </div>
  );
}

function EmNum({ text }: { text: string }) {
  return text.split(/((?:[+＋−-]\s*)?\d+(?:\.\d+)?\s*%?)/g).map((part, index) =>
    index % 2 ? (
      <span className="num nw" key={index}>
        {part}
      </span>
    ) : (
      part
    ),
  );
}

function buildingZh(id: number, buildings: readonly Building[] | null): string | undefined {
  return buildings?.find((building) => building.id === id)?.zh;
}

function KitUnits({
  civ,
  label,
  hint,
  lines,
  buildings,
  testId,
}: {
  civ: string;
  label: string;
  hint: string;
  lines: readonly KitUnitItem[];
  buildings: readonly Building[] | null;
  testId: string;
}) {
  if (!lines.length) return null;
  return (
    <div className="civ-kit-group" data-testid={testId}>
      <p className="civ-group-title">
        <b>{label}</b>
        <span>{hint}</span>
      </p>
      {lines.map(({ u, upgrade, upgradeLabel }) => {
        const made = buildingZh(u.b, buildings);
        const parts = [u.en, upgradeLabel, made ? `${made}生产` : ''].filter((part): part is string => Boolean(part));
        return (
          <Fragment key={u.id}>
            <Link className="kit-row uchips" to={`/unit/${u.id}?civ=${encodeURIComponent(civ)}`}>
              <span className="kit-icons">
                <UnitIcon u={u} />
                {upgrade && <UnitIcon u={upgrade} />}
              </span>
              <span className="kit-meta">
                <span className="kit-name">{u.zh}</span>
                <span className="kit-sub">
                  {parts.map((part, index) => (
                    <Fragment key={index}>
                      {index > 0 ? ' ' : null}
                      <span className="kit-sub-part nw">{index < parts.length - 1 ? `${part} ·` : part}</span>
                    </Fragment>
                  ))}
                </span>
              </span>
              <span className="kit-age">{AGE_ZH[u.age] ?? ''}</span>
            </Link>
            <CivInlineNotes items={civKitUnitInsights(civ, u.id)} variant="kit" />
          </Fragment>
        );
      })}
    </div>
  );
}

type TechTreeComponent = ComponentType<{ civEn: string; resources: CoreTreesResources }>;

export default function CivDetail({ techTree }: { techTree: TechTreeComponent }) {
  const { en = '' } = useParams();
  const location = useLocation();
  const c = civByEn(en);
  // 只差大小写时先 replace 到目录英文名。
  const canonicalPath = civEnCasePath(civs, en);
  if (canonicalPath) {
    const targetCiv = canonicalPath.slice('/civ/'.length);
    const origin = readLiveCivBrowseOrigin(location.state, targetCiv);
    return <Navigate to={{ pathname: canonicalPath, search: location.search, hash: location.hash }} state={origin && makeCivBrowseRestoreState({ ...origin, targetCiv })} replace />;
  }
  if (!c) return <HistoricalEntityDetail target={{ targetType: 'civ', targetId: en }} />;
  return <CivReading c={c} techTree={techTree} />;
}

function CivReading({ c, techTree: TechTree }: { c: Civ; techTree: TechTreeComponent }) {
  const location = useLocation();
  const timeline = useEntityTimeline('civs', c.en);
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const homeReturn = startReturnPath(location.search);
  const resources = useCoreTrees();
  const core = resources.core.data;
  const previous = usePreviousHistoryEntry();
  const bonusReturn = useCivBonusReturn(c.en);
  const restoreOwnerEntry = useMemo<CivRestoreEntry>(() => {
    const formationOwner = readFormationReturn(c.en, previous);
    const owner: CivRestoreOwner = bonusReturn.ownsRestore ? 'bonus' : formationOwner ? 'formation' : null;
    return {
      civ: c.en,
      key: location.key,
      pathname: location.pathname,
      search: location.search,
      hash: location.hash,
      owner,
    };
  }, [bonusReturn.ownsRestore, c.en, location.hash, location.key, location.pathname, location.search, previous]);
  const restoreOwner = restoreOwnerEntry.owner;
  const suppressFormationRestore = restoreOwner === 'bonus';
  const params = new URLSearchParams(location.search);
  const listReturn = readBrowseReturn(params, core, resources.core.pending);
  const browseOrigin = readLiveCivBrowseOrigin(location.state, c.en);
  const originId = browseOrigin?.originId;
  const sourceView = browseOrigin?.sourceView;
  const browseState = useMemo(
    () => originId ? makeCivBrowseRestoreState({ originId, sourceView, targetCiv: c.en }) : undefined,
    [c.en, originId, sourceView],
  );
  const tab = params.get('tab');
  const chapterFocusConsumed = useRef<string | null>(null);
  useEffect(() => {
    session.lastCiv = c.en;
    if (restoreOwner !== null) return;
    if (tab != null && tab !== 'history') {
      const next = new URLSearchParams(location.search);
      next.delete('tab');
      const anchor = TAB_ANCHOR[tab] ?? '';
      navigate({ pathname: location.pathname, search: next.toString() ? '?' + next : '', hash: anchor ? '#' + anchor : '' }, { replace: true, state: browseState });
      return;
    }
    if (location.hash === '#history') {
      navigate({ pathname: location.pathname, search: location.search, hash: '#patches' }, { replace: true, state: browseState });
      return;
    }
    if (isFormationHash(location.hash)) return;
    const id = location.hash.replace(/^#/, '') || (tab === 'history' ? 'patches' : '');
    if (!id) {
      if (navigationType !== 'POP') scrollTo(0, 0);
      return;
    }
    if (navigationType === 'POP' && previous) return;
    const requested = (location.state as { civChapterFocus?: unknown } | null)?.civChapterFocus === id;
    const focus = navigationType === 'PUSH' && requested && chapterFocusConsumed.current !== location.key;
    if (focus) chapterFocusConsumed.current = location.key;
    let settleObserver: ResizeObserver | undefined;
    let settleFrame = 0;
    let settleTimer = 0;
    const userEvents = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;
    const stopSettle = () => {
      settleObserver?.disconnect();
      settleObserver = undefined;
      if (settleFrame) cancelAnimationFrame(settleFrame);
      settleFrame = 0;
      if (settleTimer) window.clearTimeout(settleTimer);
      settleTimer = 0;
      for (const evt of userEvents) window.removeEventListener(evt, stopSettle);
    };
    const isColdLoading = () =>
      Boolean(
        document.querySelector('#kit [role="status"], #patches .et-skeleton, #techtree p.civ-tt-skel') ||
          document.querySelector('#techtree .civ-tt-skel[role="status"]')?.textContent?.includes('正在加载'),
      );
    const frame = requestAnimationFrame(() => {
      const target = document.getElementById(id);
      if (!target) return;
      target.scrollIntoView({ block: 'start' });
      if (focus) chapterFocusTarget(id)?.focus({ preventScroll: true });
      if ((id === 'patches' || id === 'more') && typeof ResizeObserver !== 'undefined') {
        const readRoot = document.querySelector<HTMLElement>('.civ-read');
        if (!readRoot) return;
        let lastHeight = readRoot.getBoundingClientRect().height;
        const scheduleStop = () => {
          if (settleTimer) window.clearTimeout(settleTimer);
          if (!isColdLoading()) settleTimer = window.setTimeout(stopSettle, 250);
        };
        for (const evt of userEvents) window.addEventListener(evt, stopSettle, { passive: true, once: true });
        settleObserver = new ResizeObserver(() => {
          const nextHeight = readRoot.getBoundingClientRect().height;
          if (Math.abs(nextHeight - lastHeight) < 1) {
            scheduleStop();
            return;
          }
          lastHeight = nextHeight;
          if (settleFrame) cancelAnimationFrame(settleFrame);
          settleFrame = requestAnimationFrame(() => {
            settleFrame = 0;
            document.getElementById(id)?.scrollIntoView({ block: 'start' });
            scheduleStop();
          });
        });
        settleObserver.observe(readRoot);
        scheduleStop();
      }
    });
    return () => {
      cancelAnimationFrame(frame);
      stopSettle();
    };
  }, [browseState, c, location.hash, location.key, location.pathname, location.search, location.state, navigate, navigationType, previous, restoreOwner, tab]);
  const uniqueUnits = core ? civUniqueUnitItems(c.en, core.units, core.fam) : [];
  const uniqueTechs = core ? civUniqueTechs(c.en, core.techs) : [];
  const regional = core ? relatedRegionalUnitItems(c, core.units, core.techs, core.fam) : [];
  const mapLinks = getCivMapMechanicLinks(c.en);
  const tools: readonly (readonly [string, string, string])[] = [
    ['civ-tool-builds', `/builds?civ=${c.en}`, '开局流程'],
    ['civ-tool-production', `/production?civ=${c.en}`, '持续生产'],
    ['civ-tool-train-total', `/production?mode=train-total&civ=${c.en}`, '训练总价'],
    ['civ-tool-matchup', `/matchup?me=${c.en}`, '对局助手'],
    ['civ-tool-compare', `/compare?a=${c.en}`, '文明对比'],
    ...mapLinks.map((item) => [item.id, item.to, item.label] as const),
  ];
  const chapterItems: DetailChapterItem[] = CHAPTERS.map(([id, label]) => ({
    kind: 'link',
    id,
    label,
    to: { pathname: location.pathname, search: location.search, hash: `#${id}` },
    state: id === 'formations' ? { ...browseState, focusFormation: true } : location.hash === '#' + id ? browseState : { ...browseState, civChapterFocus: id },
    onClick: (event) => {
      if (
        id === 'formations' ||
        location.hash !== '#' + id ||
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      document.getElementById(id)?.scrollIntoView({ block: 'start' });
      chapterFocusTarget(id)?.focus({ preventScroll: true });
    },
  }));
  return (
    <CivBackground civ={c.en} className="civ-read">
      <Breadcrumbs current={c.zh} />
      {homeReturn && (
        <div className="civ-start-return">
          <Link to={homeReturn}>回开一局</Link>
          <small>返回文明步，保留原选择</small>
        </div>
      )}
      <header className="civ-identity" id="identity" data-testid="civ-identity">
        <div className="identity-art" aria-hidden="true" />
        <img className="civ-crest" src={img(`civs/${c.en.toLowerCase()}.webp`)} alt="" />
        <div className="civ-identity-main">
          {c.dlc != null && (
            <p className="civ-dlc">
              <Link to="/dlc">
                <DlcImg i={c.dlc} />
                <span>{DLCS[c.dlc]!.zh}</span>
              </Link>
            </p>
          )}
          <h1 tabIndex={-1}>
            {c.zh}
            <span>{c.en}</span>
          </h1>
          <p className="civ-official">
            官方定位：<em>{c.desc}</em>
          </p>
          {c.ty.length > 0 && (
            <div className="civ-tags">
              {c.ty.map((type) => (
                <span key={type} className="tag">
                  {TYPE_ZH[type]}
                </span>
              ))}
            </div>
          )}
        </div>
        <div className="civ-identity-actions">
          <CivPicker
            id="civ-head-switch"
            label="切换文明"
            value={c.en}
            selectedPrefix="切换文明"
            compactTrigger
            onChange={(nextEn) => {
              if (!nextEn || nextEn === c.en) return;
              const preserved = new URLSearchParams();
              if (listReturn.kind === 'filtered' || listReturn.kind === 'globe' || listReturn.kind === 'globe-filtered' || listReturn.kind === 'pending') {
                const rawList = params.get('civList');
                if (rawList) preserved.set('civList', rawList);
              }
              if (homeReturn) {
                const rawReturn = params.get('returnTo');
                if (rawReturn) preserved.set('returnTo', rawReturn);
              }
              const nextSearch = preserved.toString();
              if (browseOrigin) updateStoredCivBrowseReturnSnapshotCiv(browseOrigin.originId, nextEn);
              const nextState = browseOrigin && makeCivBrowseRestoreState({ ...browseOrigin, targetCiv: nextEn });
              navigate({ pathname: `/civ/${nextEn}`, search: nextSearch ? `?${nextSearch}` : '' }, { state: nextState });
            }}
          />
          <CopyPageLink />
          {listReturn.kind !== 'pending' && (
            <Link
              className="civ-list-link"
              to={listReturn.kind === 'filtered' || listReturn.kind === 'globe' || listReturn.kind === 'globe-filtered' ? listReturn.to : '/civs'}
              state={browseState}
              aria-describedby={listReturn.kind === 'invalid' ? 'civ-list-return-note' : undefined}
            >
              {listReturn.kind === 'globe'
                ? '返回地球视图'
                : listReturn.kind === 'globe-filtered'
                  ? '返回地球筛选结果'
                  : listReturn.kind === 'filtered'
                    ? '返回筛选结果'
                    : '文明列表'}
            </Link>
          )}
          {listReturn.kind === 'invalid' && (
            <p className="civ-list-return-note" id="civ-list-return-note">
              原筛选条件无法恢复，将打开全部文明。
            </p>
          )}
        </div>
      </header>
      <DetailChapterNav
        items={chapterItems}
        className="civ-chapters"
        routeKey={location.pathname}
        hash={location.hash}
        heightCssVar="--civ-chapter-bar-height"
      />
      <div className="civ-columns">
        <section id="bonuses" aria-labelledby="civ-bonus-title" data-testid="civ-bonuses">
          <p className="civ-kicker">机制事实</p>
          <h2 id="civ-bonus-title" tabIndex={-1}>
            文明加成
          </h2>
          <p className="note">
            <span className="civ-bonus-hint-wide">加成直接可读。想查影响对象、工具计入或来源，选择「作用与依据」。</span>
            <span className="civ-bonus-hint-narrow">
              加成直接可读。点每条右侧的 <Icon name="info" className="civ-bonus-hint-icon" />
              ，查看作用与依据。
            </span>
          </p>
          <BonusRows key={`${c.en}:${location.key}`} c={c} onCaptureLink={bonusReturn.captureLink} />
        </section>
        <section className="civ-kit" id="kit" aria-labelledby="civ-kit-title" data-testid="civ-kit">
          <p className="civ-kicker">本文明套件</p>
          <h2 id="civ-kit-title" tabIndex={-1}>
            关键兵种与科技
          </h2>
          <p className="note">
            打开单位资料时保留{c.zh}文明。能造什么、缺什么见下方
            <Link to={{ pathname: location.pathname, search: location.search, hash: '#techtree' }} state={browseState}>科技树</Link>。
          </p>
          {resources.core.pending && <p role="status">正在加载兵种与科技…</p>}
          {resources.core.error && (
            <div role="alert">
              <p>关键兵种与科技读取失败。</p>
              <button type="button" onClick={resources.core.retry}>
                重试兵种与科技
              </button>
            </div>
          )}
          <KitUnits civ={c.en} label="独特单位" hint="本文明专属" lines={uniqueUnits} buildings={core?.buildings ?? null} testId="civ-unique-units" />
          {uniqueTechs.length > 0 && (
            <div className="civ-kit-group" data-testid="civ-unique-techs">
              <p className="civ-group-title">
                <b>独特科技</b>
                <span>本文明专属</span>
              </p>
              {uniqueTechs.map((tech) => (
                <Fragment key={tech.id}>
                  <Link className="kit-row" to={`/tech/${tech.id}`}>
                    <span className="kit-icons">
                      <TechIcon t={tech} />
                    </span>
                    <span className="kit-meta">
                      <span className="kit-name">{tech.zh}</span>
                      <span className="kit-sub">
                        <EmNum text={tech.desc} />
                      </span>
                    </span>
                    <span className="kit-age">{AGE_ZH[tech.age] ?? ''}</span>
                  </Link>
                  <CivInlineNotes items={civKitTechInsights(c.en, tech.id)} variant="kit" />
                </Fragment>
              ))}
            </div>
          )}
          <KitUnits
            civ={c.en}
            label="区域单位"
            hint="与本文明加成或独特科技有关"
            lines={regional}
            buildings={core?.buildings ?? null}
            testId="civ-regional-units"
          />
          <CivUniqueBuildings civ={c.en} buildings={core?.buildings ?? null} />
          <CivRegionalBuildings civ={c.en} buildings={core?.buildings ?? null} />
        </section>
      </div>
      <section id="techtree" className="civ-techtree tree-pane" data-tree-civ={c.en} data-testid="civ-techtree" aria-labelledby="civ-tt-title" tabIndex={-1}>
        <div className="civ-tt-title">
          <p className="civ-kicker">能造什么、缺什么</p>
          <h2 id="civ-tt-title">科技树</h2>
        </div>
        <Suspense fallback={<TechTreePending />}>
          <TechTree civEn={c.en} resources={resources} />
        </Suspense>
      </section>
      <DetailSource note="加成、单位与科技来自当前数据目录" />
      <EntityTimeline id="patches" testId="civ-patches" className="civ-patches" headingLevel={2} state={timeline} />
      <CivFormations key={c.en} civ={c.en} resources={resources} suppressRestore={suppressFormationRestore} />
      <p className="note civ-reading-note">团战位置和开局短句不作为本页推荐依据；如需查看陆战 7 维客观能力与证据明细，可前往「文明对比」。</p>
      <section className="civ-more" id="more" data-testid="civ-more">
        <p className="civ-kicker">继续使用</p>
        <h2 id="civ-more-title" tabIndex={-1}>
          工具
        </h2>
        <p className="civ-continue" data-testid="civ-related-tools">
          <span className="civ-continue-lab">用这个文明继续：</span>
          {tools.map(([id, to, label]) => (
            <Link key={id} data-testid={id} to={to}>
              {label}
            </Link>
          ))}
        </p>
        <p className="note">这些入口沿用现有工具参数。阵容兵量、科技与成型总投入不会自动带入。</p>
      </section>
    </CivBackground>
  );
}
