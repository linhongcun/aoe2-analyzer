import { createContext, Fragment, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  lookupTimelineReleaseDate,
  lookupTimelineVersion,
  safeOfficialPatchUrl,
  safeTimelineSourceUrl,
  type TimelineImpact,
  type TimelineVersionInfo,
  type TimelineVersionsMeta,
} from '../../data/entityTimelines';
import {
  TIMELINE_IMPACT_ORDER,
  countTimelineImpacts,
  filterTimelineGroupsByImpact,
  orderTimelineGroups,
  splitDefaultTimelineGroups,
  stripRedundantTimelineVersionPrefix,
  timelineReleaseDlcIndex,
  tokenizeTimelineText,
  type InlineAtom,
  type OrderedTimelineGroup,
  type TimelineSplit,
} from '../../domain/timelineText';
import { img, StatIcon } from './art';
import { Icon } from './Icon';
import type { EntityTimelineState } from './useEntityTimeline';
import './entity-timeline.css';

/* issue 2617：仅在时间线进入可视区后挂载页尾资源图标与 DLC 节点图，避免原生 lazy 在科技树首屏抢发。 */
const TimelineMediaVisibleContext = createContext(true);

interface EntityTimelineProps {
  readonly id: string;
  readonly testId?: string;
  readonly className?: string;
  readonly headingLevel: 2 | 3;
  readonly state: EntityTimelineState;
}

function renderInlineAtoms(atoms: readonly InlineAtom[], mediaVisible: boolean) {
  return atoms.map((atom, index) => {
    if (atom.kind === 'text') return <Fragment key={index}>{atom.value}</Fragment>;
    if (atom.kind === 'num') {
      return (
        <span key={index} className="num nw">
          {atom.value}
        </span>
      );
    }
    return (
      <span key={index} className="et-res nw">
        {mediaVisible ? <StatIcon k={atom.resource} t="" loading="lazy" decoding="async" /> : <span className="si et-res-ph" aria-hidden="true" />}
        <span className="num nw">{atom.value}</span>
      </span>
    );
  });
}

function TimelineText({ text }: { readonly text: string }) {
  const mediaVisible = useContext(TimelineMediaVisibleContext);
  const segments = useMemo(() => tokenizeTimelineText(text), [text]);
  return (
    <>
      {segments.map((segment, index) => {
        if (segment.kind !== 'compare') {
          return <Fragment key={index}>{renderInlineAtoms([segment], mediaVisible)}</Fragment>;
        }
        if (segment.isArrow) {
          return (
            <span key={index} className="et-cmp">
              <span className="et-old">{renderInlineAtoms(segment.oldParts, mediaVisible)}</span>
              <Icon name="arrow-right" className="ic et-arrow" />
              <span className="et-sr">变为</span>
              <span className="et-new">{renderInlineAtoms(segment.newParts, mediaVisible)}</span>
            </span>
          );
        }
        return (
          <Fragment key={index}>
            {segment.prefix}
            <span className="et-old">{renderInlineAtoms(segment.oldParts, mediaVisible)}</span>
            {segment.connector}
            <span className="et-new">{renderInlineAtoms(segment.newParts, mediaVisible)}</span>
          </Fragment>
        );
      })}
    </>
  );
}

function VersionTag({ version, info }: { readonly version: string; readonly info: TimelineVersionInfo | null }) {
  const date = info?.date ?? null;
  const officialUrl = info?.officialUrl ? safeOfficialPatchUrl(info.officialUrl) : null;
  const resolved = info?.resolvedVersion;

  if (officialUrl) {
    const ariaLabel = resolved
      ? date
        ? `${version} ${date}，版本发布（对应正式版本 ${resolved}），打开官方更新公告（新窗口）`
        : `${version} 版本（对应正式版本 ${resolved}），打开官方更新公告（新窗口）`
      : date
        ? `${version} ${date}，版本发布，打开官方更新公告（新窗口）`
        : `${version} 版本，打开官方更新公告（新窗口）`;
    const title = resolved ? `对应正式版本 ${resolved} · 在新窗口打开 ageofempires.com 官方更新公告` : '在新窗口打开 ageofempires.com 官方更新公告';
    return (
      <a className="et-vtag is-link" href={officialUrl} target="_blank" rel="noopener noreferrer" aria-label={ariaLabel} title={title}>
        <span className="et-vtag-pill ds-surface-2 ds-row-sm">
          <span className="et-ver num nw">{version}</span>
          {date && (
            <>
              {' '}
              <span className="et-vdate num nw">{date}</span>
            </>
          )}
          <Icon name="external-link" className="ic et-vtag-ic" />
        </span>
      </a>
    );
  }

  if (date) {
    return (
      <span className="et-vtag">
        <span className="et-vtag-pill ds-surface-2 ds-row-sm">
          <span className="et-ver num nw">{version}</span>
          <span className="et-sr">版本，发布于</span>
          <span className="et-vdate num nw">{date}</span>
        </span>
      </span>
    );
  }

  return <span className="et-ver num nw">{version}</span>;
}

function TimelineSourceFooter({ sourceUrl, showOfficialNote = false }: { readonly sourceUrl: string | undefined; readonly showOfficialNote?: boolean }) {
  const safeUrl = sourceUrl ? safeTimelineSourceUrl(sourceUrl) : null;
  if (!safeUrl && !showOfficialNote) return null;
  return (
    <footer className="et-source">
      {safeUrl && (
        <>
          <span>条目整理参考：</span>
          <a href={safeUrl} target="_blank" rel="noopener noreferrer">
            <span>seicing.com</span>
            <Icon name="external-link" className="ic et-ext-ic" />
          </a>
        </>
      )}
      {showOfficialNote && (
        <p className="et-source-note">
          版本日期与官方公告链接取自 <span className="nw">ageofempires.com</span>
        </p>
      )}
    </footer>
  );
}

function TimelineNodeImg({ src }: { readonly src: string }) {
  const mediaVisible = useContext(TimelineMediaVisibleContext);
  const [failed, setFailed] = useState(false);
  if (failed) return <Icon name="swords" className="ic et-node-ic" />;
  if (!mediaVisible) return <span className="et-node-ph" aria-hidden="true" />;
  return <img className="et-node-img" src={src} alt="" width={24} height={24} loading="lazy" decoding="async" onError={() => setFailed(true)} />;
}

function TimelineNode({ release }: { readonly release: number }) {
  const dlcIndex = timelineReleaseDlcIndex(release);
  const src = dlcIndex === null ? null : img(`dlc/${dlcIndex}.webp`);
  return (
    <span className="et-node" aria-hidden="true">
      {src !== null ? <TimelineNodeImg key={src} src={src} /> : <Icon name="swords" className="ic et-node-ic" />}
    </span>
  );
}

type TimelineFilter = 'all' | TimelineImpact;

const IMPACT_LABEL: Readonly<Record<TimelineImpact, string>> = {
  buff: '增强',
  nerf: '削弱',
  rework: '调整',
  other: '其他',
};

function TimelineGroupsView({
  orderedGroups,
  split,
  headingLevel,
  isSharedPage,
  sourceUrl,
  versions,
}: {
  readonly orderedGroups: readonly OrderedTimelineGroup[];
  readonly split: TimelineSplit;
  readonly headingLevel: 2 | 3;
  readonly isSharedPage: boolean;
  readonly sourceUrl: string;
  readonly versions: TimelineVersionsMeta | null | undefined;
}) {
  const [expanded, setExpanded] = useState(false);
  const [activeFilter, setActiveFilter] = useState<TimelineFilter>('all');
  const GroupHeading = headingLevel === 2 ? 'h3' : 'h4';
  const counts = useMemo(() => countTimelineImpacts(orderedGroups), [orderedGroups]);
  const visibleCategories = useMemo(() => TIMELINE_IMPACT_ORDER.filter((impact) => counts[impact] > 0), [counts]);
  const showFilters = visibleCategories.length >= 2;
  const effectiveFilter: TimelineFilter = activeFilter !== 'all' && counts[activeFilter] > 0 ? activeFilter : 'all';
  const shownGroups = useMemo(
    () => (effectiveFilter !== 'all' ? filterTimelineGroupsByImpact(orderedGroups, effectiveFilter) : expanded ? orderedGroups : split.visibleGroups),
    [effectiveFilter, expanded, orderedGroups, split.visibleGroups],
  );
  const matchedEntryCount = effectiveFilter !== 'all' ? counts[effectiveFilter] : split.totalEntries;
  const hasOfficialLinks = useMemo(
    () =>
      Boolean(versions) &&
      orderedGroups.some((group) =>
        group.entries.some((entry) =>
          entry.versions.some((ver) => {
            const url = lookupTimelineVersion(versions, ver)?.officialUrl;
            return Boolean(url && safeOfficialPatchUrl(url));
          }),
        ),
      ),
    [orderedGroups, versions],
  );

  return (
    <>
      {isSharedPage && (
        <p className="et-shared-note ds-surface-2" data-testid="et-shared-note">
          <Icon name="info" className="ic et-inline-ic" />
          <span>本页更新日志与同系列精锐或切换形态共享。</span>
        </p>
      )}
      {showFilters && (
        <div className="et-filters ds-row-wrap" role="group" aria-label="按变更类型筛选更新日志" data-testid="et-filters">
          <button
            type="button"
            className="et-filter-btn is-all nw"
            aria-pressed={effectiveFilter === 'all'}
            data-filter="all"
            onClick={() => setActiveFilter('all')}
          >
            <span>全部</span>
            <span className="et-filter-count num nw">{split.totalEntries}</span>
          </button>
          {visibleCategories.map((impact) => (
            <button
              key={impact}
              type="button"
              className={`et-filter-btn is-${impact} nw`}
              aria-pressed={effectiveFilter === impact}
              data-filter={impact}
              onClick={() => setActiveFilter(impact)}
            >
              <span className={`et-filter-dot is-${impact}`} aria-hidden="true" />
              <span>{IMPACT_LABEL[impact]}</span>
              <span className="et-filter-count num nw">{counts[impact]}</span>
            </button>
          ))}
        </div>
      )}
      {effectiveFilter !== 'all' && (
        <p className="et-filter-status" role="status" aria-live="polite" data-testid="et-filter-status">
          <Icon name="filter" className="ic et-inline-ic" />
          <span>
            {split.hasMore ? `筛选「${IMPACT_LABEL[effectiveFilter]}」（已展开全部时代）：` : `筛选「${IMPACT_LABEL[effectiveFilter]}」：`}
            <span className="nw">
              <span className="num nw">{shownGroups.length} 个时代</span> · <span className="num nw">{matchedEntryCount} 条</span>
            </span>
          </span>
        </p>
      )}
      <ol className="et-timeline">
        {shownGroups.map((group, groupIndex) => {
          const releaseDate = lookupTimelineReleaseDate(versions, group.release);
          return (
            <li key={`${group.release}:${group.label}`} className={`et-group${groupIndex === 0 ? ' is-latest' : ''}`}>
              <TimelineNode release={group.release} />
              <div className="et-group-head">
                <GroupHeading className="et-group-title">{group.label}</GroupHeading>
                {releaseDate && (
                  <span className="et-group-date nw">
                    <span className="num">{releaseDate}</span> 发售
                  </span>
                )}
                <span className="et-group-count num nw">{group.entries.length} 条</span>
              </div>
              <ul className="et-entries">
                {group.entries.map((entry, entryIndex) => (
                  <li key={entryIndex} className="et-entry ds-wrap" data-impact={entry.impact}>
                    <span className={entry.versions.length > 0 ? 'et-entry-meta has-vers ds-inline-sm' : 'et-entry-meta ds-inline-sm'}>
                      <span className={`et-impact is-${entry.impact} nw`} data-impact={entry.impact}>
                        {IMPACT_LABEL[entry.impact]}
                      </span>
                      {entry.versions.length > 0 && (
                        <span className="et-vers ds-inline-sm">
                          {entry.versions.map((ver, verIndex) => (
                            <VersionTag key={`${ver}-${verIndex}`} version={ver} info={lookupTimelineVersion(versions, ver)} />
                          ))}
                        </span>
                      )}
                    </span>
                    <span className="et-text">
                      <TimelineText text={stripRedundantTimelineVersionPrefix(entry.versions, entry.text)} />
                    </span>
                  </li>
                ))}
              </ul>
            </li>
          );
        })}
      </ol>
      {effectiveFilter === 'all' && split.hasMore && (
        <div className="et-actions">
          <button type="button" className="et-toggle" aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>
            {expanded ? (
              <>
                <Icon name="chevron-up" className="ic" />
                <span>收起较早版本</span>
              </>
            ) : (
              <>
                <Icon name="chevron-down" className="ic" />
                <span>
                  展开较早版本（<span className="num nw">{split.hiddenGroupCount} 个时代</span> · <span className="num nw">{split.hiddenEntryCount} 条</span>）
                </span>
              </>
            )}
          </button>
        </div>
      )}
      <TimelineSourceFooter sourceUrl={sourceUrl} showOfficialNote={hasOfficialLinks} />
    </>
  );
}

/** 文明、单位与建筑详情页通用的极简纵向更新日志时间线。 */
export function EntityTimeline({ id, testId, className, headingLevel, state }: EntityTimelineProps) {
  const Heading = headingLevel === 2 ? 'h2' : 'h3';
  const sectionRef = useRef<HTMLElement>(null);
  const [mediaVisible, setMediaVisible] = useState(() => typeof IntersectionObserver === 'undefined');
  const orderedGroups = useMemo(
    () => (state.status === 'ready' && state.record?.status === 'ok' ? orderTimelineGroups(state.record.groups) : []),
    [state.status, state.record],
  );
  const split = useMemo(() => splitDefaultTimelineGroups(orderedGroups), [orderedGroups]);
  const hasLogs = state.status === 'ready' && state.record?.status === 'ok' && split.totalGroups > 0;
  const resetKey = `${state.kind}:${state.entityKey ?? ''}`;

  useEffect(() => {
    if (mediaVisible || !hasLogs) return;
    const section = sectionRef.current;
    if (!section || typeof IntersectionObserver === 'undefined') {
      setMediaVisible(true);
      return;
    }
    const target = section.querySelector<HTMLElement>('.et-timeline') ?? section;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          setMediaVisible(true);
        }
      },
      { rootMargin: '0px' },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [hasLogs, mediaVisible, resetKey]);

  return (
    <section ref={sectionRef} id={id} data-testid={testId} className={className ? `et-section ${className}` : 'et-section'} aria-labelledby={`${id}-title`}>
      <div className="et-head">
        <Heading id={`${id}-title`} className="et-title" tabIndex={-1}>
          更新日志
        </Heading>
        {hasLogs && (
          <span className="et-count">
            <span className="num nw">{split.totalGroups} 个时代</span> · <span className="num nw">{split.totalEntries} 条</span>
          </span>
        )}
      </div>

      <div className="et-root" data-testid="entity-history">
        {state.status === 'loading' ? (
          <div className="et-skeleton" role="status" aria-live="polite" aria-busy="true">
            <p className="et-status-text">正在加载更新日志…</p>
            <div className="et-skel-list" aria-hidden="true">
              <div className="et-skel-group">
                <span className="et-skel-bar is-title" />
                <span className="et-skel-bar is-line" />
                <span className="et-skel-bar is-short" />
              </div>
              <div className="et-skel-group">
                <span className="et-skel-bar is-title" />
                <span className="et-skel-bar is-line" />
              </div>
            </div>
          </div>
        ) : state.status === 'error' ? (
          <div className="et-error" role="alert">
            <p className="et-error-text">
              <Icon name="circle-alert" className="ic et-inline-ic" />
              <span>更新日志加载失败，请稍后重试。</span>
            </p>
            <button type="button" className="et-retry" onClick={state.retry}>
              <Icon name="rotate-ccw" className="ic" />
              <span>重试</span>
            </button>
          </div>
        ) : hasLogs && state.record ? (
          <TimelineMediaVisibleContext.Provider value={mediaVisible}>
            <TimelineGroupsView
              key={resetKey}
              orderedGroups={orderedGroups}
              split={split}
              headingLevel={headingLevel}
              isSharedPage={state.isSharedPage}
              sourceUrl={state.record.sourceUrl}
              versions={state.versions}
            />
          </TimelineMediaVisibleContext.Provider>
        ) : (
          <>
            <p className="et-empty" data-testid="et-empty">
              <Icon name="clock" className="ic et-inline-ic" />
              <span>暂无已收录的平衡更新记录。</span>
            </p>
            <TimelineSourceFooter sourceUrl={state.record?.sourceUrl} showOfficialNote={false} />
          </>
        )}
      </div>
    </section>
  );
}
