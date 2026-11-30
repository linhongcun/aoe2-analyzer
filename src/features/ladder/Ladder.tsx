import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { LOW_SAMPLE } from '../../domain/ladder';
import {
  ARABIA_ARCHIVE,
  decodeStatsLocation,
  encodeMapStats,
  encodeStatsSearch,
  type ArchiveLocation,
  type LadderIdentity,
  type RollingLocation,
  type StatsView,
} from '../../domain/ladderQuery';
import { ALL_MAPS, ROLLING_SAMPLE_FLOOR, SLICES, type SliceKey } from '../../domain/ladderStats';
import { canReturnToStatsOrigin, nativeEntry, readStatsFrom, routeHref, updateStatsVisit } from '../../shared/ladder-stats/mapStatsReturn';
import { StatsFeedback, StatsPanel, StatsSample, StatsVersion } from '../../shared/ladder-stats/StatsPanel';
import { useLadderStats } from '../../shared/ladder-stats/useLadderStats';
import { BreadcrumbsRow } from '../../shared/ui/layout';
import { Icon } from '../../shared/ui/Icon';
import { useShareLink } from '../../shared/ui/useShareLink';
import { LadderArabia } from './LadderArabia';
import { ArchiveEloFilter, HideLowSample } from './LadderFilters';
import { LadderTeam, type TeamSort } from './LadderTeam';
import { LadderViewSwitch } from './LadderViewSwitch';
import { ladderShareUrl } from './shareLink';
import './ladder.css';
import './ladder-stats.css';

const archive: ArchiveLocation = { kind: 'archive', archive: ARABIA_ARCHIVE, elo: 'all', requestedVersion: null };
const rolling = (requestedKey: SliceKey): RollingLocation => ({ kind: 'rolling', requestedKey, requestedVersion: null });

export default function Ladder() {
  const location = useLocation();
  const navigate = useNavigate();
  const selected = useMemo(() => decodeStatsLocation(location.search), [location.search]);
  const view = selected.view;
  const from = readStatsFrom(location.state);
  const { result, retry } = useLadderStats(selected.kind === 'rolling' ? selected : null);
  const [hideLow, setHideLow] = useState(true);
  const [sort, setSort] = useState<TeamSort>({ key: 'win', dir: 'desc' });
  const titleRef = useRef<HTMLHeadingElement>(null);
  const retryRef = useRef<HTMLButtonElement>(null);
  const pageTitle = useRef<HTMLHeadingElement>(null);
  const focusIntent = useRef<{ kind: 'retry' | 'unpin'; from: string; to: string }>();
  const identity = selected.kind === 'unsupported' ? null : encodeStatsSearch(selected, view);
  const share = useShareLink({
    stateKey: JSON.stringify([identity, result?.status, result?.status === 'ready' ? result.effectiveVersion : null, hideLow, sort]),
  });
  const archiveReady = selected.kind === 'archive' && selected.archive === ARABIA_ARCHIVE && selected.requestedVersion === null;
  const canonical = selected.kind === 'unsupported' || selected.viewNotice ? null : encodeStatsSearch(selected, view, location.search);

  useEffect(() => {
    if (canonical === null || canonical === location.search) return;
    const before = nativeEntry();
    if (before.key !== location.key || before.href !== routeHref(location)) return;
    navigate({ pathname: '/ladder', search: canonical }, { replace: true, state: location.state });
    const currentFrom = readStatsFrom(location.state);
    if (currentFrom) updateStatsVisit(currentFrom, before, nativeEntry());
  }, [canonical, location, navigate]);

  useEffect(() => {
    if (!readStatsFrom(location.state)) return;
    pageTitle.current?.focus();
    // Only focus the heading on entry, not on condition or view changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useLayoutEffect(() => {
    const releaseRetryFocus = (event: FocusEvent) => {
      // Removing the retry button during loading may leave focus on the body.
      if (focusIntent.current?.kind === 'retry' && event.target !== document.body && event.target !== retryRef.current) {
        focusIntent.current = undefined;
      }
    };
    document.addEventListener('focusin', releaseRetryFocus, true);
    return () => document.removeEventListener('focusin', releaseRetryFocus, true);
  }, []);

  useLayoutEffect(() => {
    const pending = focusIntent.current;
    if (!pending) return;
    if (pending.kind === 'unpin' && identity === pending.from) return;
    if (pending.to !== identity) {
      focusIntent.current = undefined;
      return;
    }
    if (pending.kind === 'retry' && result?.status === 'loading') return;
    focusIntent.current = undefined;
    (pending.kind === 'retry' && result?.status === 'static-read-error' ? retryRef : titleRef).current?.focus({ preventScroll: true });
  }, [identity, result?.status]);

  const change = (next: LadderIdentity, nextView = view) => {
    const search = encodeStatsSearch(next, nextView, location.search);
    if (search === location.search) return;
    const before = nativeEntry();
    navigate({ pathname: '/ladder', search }, { replace: Boolean(from), state: location.state });
    if (from) updateStatsVisit(from, before, nativeEntry());
  };
  const copy = () => {
    if (selected.kind === 'unsupported') return;
    const state =
      result?.status === 'ready' && selected.kind === 'rolling' && selected.requestedVersion === null
        ? { ...selected, requestedVersion: result.effectiveVersion }
        : selected;
    void share.copy(() => ladderShareUrl(window.location.href, state, view));
  };
  const unpin = () => {
    if (selected.kind === 'unsupported' || identity === null) return;
    const next = { ...selected, requestedVersion: null };
    focusIntent.current = { kind: 'unpin', from: identity, to: encodeStatsSearch(next, view) };
    change(next);
  };
  const retryHere = () => {
    if (identity === null) return;
    focusIntent.current = { kind: 'retry', from: identity, to: identity };
    retry();
  };
  const goBack = (event: MouseEvent<HTMLAnchorElement>) => {
    if (
      !from ||
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      event.shiftKey ||
      !canReturnToStatsOrigin(from, nativeEntry())
    )
      return;
    event.preventDefault();
    navigate(-1);
  };
  const mapHref =
    from?.mapHref ??
    (selected.kind === 'rolling' && SLICES[selected.requestedKey].map === 'arabia'
      ? `/maps?${encodeMapStats(new URLSearchParams({ map: 'arabia' }), selected)}`
      : null);
  const viewSwitch = selected.kind !== 'unsupported' && <LadderViewSwitch view={view} onChange={(next: StatsView) => change(selected, next)} />;
  return (
    <section className="pane ladder-page" data-testid="ladder-page" data-patch-mismatch={result?.status === 'ready' || archiveReady ? 'true' : undefined}>
      <BreadcrumbsRow>
        <nav className="crumbs" aria-label="面包屑">
          <Link to="/">
            <Icon name="home" /> 首页
          </Link>
          <Icon name="chevron-right" />
          <span>资料</span>
          <Icon name="chevron-right" />
          <span>天梯数据</span>
        </nav>
      </BreadcrumbsRow>
      <div className="ladder-head">
        <h1 ref={pageTitle} tabIndex={-1}>
          天梯数据 <small>Ladder Stats</small>
        </h1>
        <div className="ladder-stats-actions">
          {mapHref && (
            <Link to={mapHref} onClick={goBack}>
              <Icon name="arrow-left" />
              返回阿拉伯地图
            </Link>
          )}
          {selected.kind !== 'unsupported' && (
            <div className="ladder-share" data-testid="ladder-share">
              <button type="button" onClick={copy}>
                <Icon name={share.copied ? 'check' : 'copy'} />
                复制分享链接
              </button>
              <p className={share.status ? undefined : 'ladder-sr'} {...share.statusProps}>
                {share.status}
              </p>
              {share.manualLink && (
                <input
                  className="ladder-manual-link"
                  readOnly
                  value={share.manualLink}
                  aria-label="分享链接"
                  onFocus={(event) => event.currentTarget.select()}
                />
              )}
            </div>
          )}
        </div>
      </div>
      {selected.viewNotice && (
        <p className="ladder-toast" data-testid="ladder-fallback-toast">
          {selected.viewNotice}
        </p>
      )}
      {selected.kind === 'archive' ? (
        <>
          <Link className="ladder-history-link" to={`/ladder${encodeStatsSearch(rolling(ALL_MAPS))}`}>
            <Icon name="arrow-left" />
            返回滚动排行
          </Link>
          {archiveReady ? (
            <LadderArabia view={view} elo={selected.elo} onSelect={(elo) => change({ ...selected, elo })} hideLow={hideLow} titleRef={titleRef}>
              <div className="ladder-archive-controls">
                <ArchiveEloFilter elo={selected.elo} onSelect={(elo) => change({ ...selected, elo })} />
                {viewSwitch}
                <HideLowSample checked={hideLow} threshold={LOW_SAMPLE} onChange={setHideLow} />
              </div>
            </LadderArabia>
          ) : (
            <div className="stats-panel">
              <h2 ref={titleRef} tabIndex={-1}>
                历史资料的指定版本不可用
              </h2>
              <p>
                所选归档 <span className="num">{selected.archive}</span> 没有对应的历史资料。
              </p>
              {selected.requestedVersion && (
                <>
                  <StatsVersion pin={selected.requestedVersion} />
                  <button type="button" onClick={unpin}>
                    不指定版本查看
                  </button>
                </>
              )}
              {viewSwitch}
            </div>
          )}
        </>
      ) : (
        <>
          <StatsPanel title="统计条件" selected={result?.requestedKey} onSelect={(key) => change(rolling(key))}>
            <StatsFeedback
              result={result}
              error={selected.kind === 'unsupported' ? selected.message : undefined}
              onRetry={retryHere}
              onUnpin={unpin}
              focusTarget={titleRef}
              retryTarget={retryRef}
            />
          </StatsPanel>
          {result?.status === 'ready' && (
            <section className="ladder-rankings" aria-labelledby="ladder-rankings-title">
              <div className="ladder-rankings-head">
                <h2 id="ladder-rankings-title">文明排行</h2>
                {viewSwitch}
              </div>
              <p>
                旧快照 · 固定窗口 <span className="num nw">{result.provenance.from}</span> 至 <span className="num nw">{result.provenance.to}</span>
              </p>
              <div className="ladder-rankings-head">
                <StatsSample result={result} />
                <HideLowSample checked={hideLow} threshold={ROLLING_SAMPLE_FLOOR} onChange={setHideLow} />
              </div>
              <LadderTeam result={result} view={view} hideLow={hideLow} sort={sort} onSort={setSort} />
            </section>
          )}
          <Link className="ladder-history-link" to={`/ladder${encodeStatsSearch(archive)}`}>
            <Icon name="database" />
            <span className="nw">阿拉伯 1v1 历史资料</span>
          </Link>
          {result?.status === 'ready' && (
            <p className="ladder-footer" data-testid="ladder-footer">
              <Icon name="info" />
              本站保存静态快照；胜率不是平衡建议。
            </p>
          )}
        </>
      )}
    </section>
  );
}
