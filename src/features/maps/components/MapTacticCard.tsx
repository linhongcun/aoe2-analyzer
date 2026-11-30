/**
 * Issue 1571：单条地图战术卡片组件。
 * 严禁使用 <article> 与 <details>/<summary>（防破坏 maps34.spec.ts 对 .map-guide article 与唯一 summary 的门禁）。
 */
import { useId } from 'react';
import { Link } from 'react-router-dom';
import { civByEn } from '../../../data';
import {
  CATEGORY_LABEL,
  ROLE_LABEL,
  SOURCE_KIND_LABEL,
  TIER_LABEL,
  formatAgesLabel,
  mapTacticToolDisplayLabel,
  type MapTacticEntry,
  type MapTacticToolLink,
  type RelatedTricks,
  type TacticCivMatch,
} from '../../../domain/mapTactics';
import { CivIcon } from '../../../shared/ui/art';
import { Icon, type IconName } from '../../../shared/ui/Icon';
import { MapTacticText } from './MapTacticText';
import './map-tactic-card.css';

export interface MapTacticCardProps {
  tactic: MapTacticEntry;
  expanded: boolean;
  highlighted: boolean;
  activeCiv: string;
  civMatches: readonly TacticCivMatch[];
  relatedTricks?: RelatedTricks;
  tacticTitleById: ReadonlyMap<string, string>;
  onToggle: (id: string) => void;
  onJump: (targetId: string) => void;
  onOpenTool: (tactic: MapTacticEntry, tool: MapTacticToolLink, link: HTMLAnchorElement) => void;
  registerToggleRef: (id: string, el: HTMLButtonElement | null) => void;
}

const PREVIEW_CIV_LIMIT = 5;

function toolIconFor(to: string): IconName {
  if (to.startsWith('/siege')) return 'hammer';
  if (to.startsWith('/relic-income')) return 'sparkles';
  if (to.startsWith('/construction')) return 'building-2';
  if (to.startsWith('/duel')) return 'swords';
  if (to.startsWith('/matchup/castle-defense')) return 'castle';
  if (to.startsWith('/builds')) return 'list-ordered';
  return 'link';
}

export function MapTacticCard({
  tactic,
  expanded,
  highlighted,
  activeCiv,
  civMatches,
  relatedTricks,
  tacticTitleById,
  onToggle,
  onJump,
  onOpenTool,
  registerToggleRef,
}: MapTacticCardProps) {
  const panelId = useId();
  const isTrick = tactic.tier === 'trick';
  const previewCivs = tactic.applicableCivs.slice(0, PREVIEW_CIV_LIMIT);
  const hasMoreCivs = tactic.applicableCivs.length > PREVIEW_CIV_LIMIT;
  const attachedTricks = relatedTricks?.attachedTricks ?? [];
  const counteredByTricks = relatedTricks?.counteredByTricks ?? [];
  const hasFrameworkRelations = attachedTricks.length > 0 || counteredByTricks.length > 0;
  const hasTrickRelations = isTrick && ((tactic.attachesToFrameworks?.length ?? 0) > 0 || (tactic.countersFrameworks?.length ?? 0) > 0);

  return (
    <div
      className={`mt-card is-${tactic.tier}${expanded ? ' is-expanded' : ''}${highlighted ? ' is-highlighted' : ''}`}
      data-tactic-id={tactic.id}
      data-tier={tactic.tier}
      data-jump-highlight={highlighted ? 'true' : undefined}
    >
      <div className="mt-card-head">
        <div className="mt-badges">
          <span className={`mt-badge mt-badge-${tactic.tier}`}>{TIER_LABEL[tactic.tier]}</span>
          <span className="mt-badge mt-badge-neutral">{formatAgesLabel(tactic.ages)}</span>
          <span className="mt-badge mt-badge-neutral">{CATEGORY_LABEL[tactic.category]}</span>
        </div>
        <button
          ref={(el) => registerToggleRef(tactic.id, el)}
          type="button"
          className="mt-toggle-btn"
          aria-expanded={expanded}
          aria-controls={panelId}
          aria-label={`${expanded ? '收起' : '展开详情'}：${tactic.title}`}
          onClick={() => onToggle(tactic.id)}
        >
          <span>{expanded ? '收起' : '展开详情'}</span>
          <Icon name={expanded ? 'chevron-up' : 'chevron-down'} />
        </button>
      </div>

      <h6 className="mt-card-title">
        <MapTacticText text={tactic.title} />
      </h6>
      <p className="mt-card-summary">
        <MapTacticText text={tactic.summary} />
      </p>

      {hasFrameworkRelations && (
        <div className="mt-rel-box">
          {counteredByTricks.length > 0 && (
            <div className="mt-rel-row">
              {counteredByTricks.map((trick) => (
                <button key={`c-${trick.id}`} type="button" className="mt-rel-chip is-warn" onClick={() => onJump(trick.id)}>
                  <span>被此奇招针对：{trick.title}</span>
                  <Icon name="arrow-right" />
                </button>
              ))}
            </div>
          )}
          {attachedTricks.length > 0 && (
            <div className="mt-rel-row">
              {attachedTricks.map((trick) => (
                <button key={`a-${trick.id}`} type="button" className="mt-rel-chip is-link" onClick={() => onJump(trick.id)}>
                  <span>可挂载奇招：{trick.title}</span>
                  <Icon name="arrow-right" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {hasTrickRelations && (
        <div className="mt-rel-box">
          {(tactic.attachesToFrameworks?.length ?? 0) > 0 && (
            <div className="mt-rel-row">
              <span className="mt-rel-label">依附己方框架：</span>
              <div className="mt-rel-chips">
                {tactic.attachesToFrameworks!.map((fwId) => (
                  <button key={fwId} type="button" className="mt-rel-chip is-link" onClick={() => onJump(fwId)}>
                    <span>
                      <MapTacticText text={tacticTitleById.get(fwId) ?? fwId} />
                    </span>
                    <Icon name="arrow-right" />
                  </button>
                ))}
              </div>
            </div>
          )}
          {(tactic.countersFrameworks?.length ?? 0) > 0 && (
            <div className="mt-rel-row">
              <span className="mt-rel-label">针对敌方框架：</span>
              <div className="mt-rel-chips">
                {tactic.countersFrameworks!.map((fwId) => (
                  <button key={fwId} type="button" className="mt-rel-chip is-warn" onClick={() => onJump(fwId)}>
                    <span>
                      <MapTacticText text={tacticTitleById.get(fwId) ?? fwId} />
                    </span>
                    <Icon name="arrow-right" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {civMatches.length > 0 && (
        <div className="mt-hit-list" data-testid="map-tactic-civ-hit">
          {civMatches.map((hit) => {
            const civ = civByEn(hit.civ);
            if (!civ) return null;
            return (
              <div key={`${hit.role}-${hit.civ}`} className={`mt-hit-banner is-${hit.role}`}>
                <CivIcon c={civ} alt="" />
                <p className="mt-hit-text">
                  <strong>
                    {ROLE_LABEL[hit.role]} · {civ.zh}：
                  </strong>
                  <MapTacticText text={hit.reason} />
                </p>
              </div>
            );
          })}
        </div>
      )}

      {!expanded && (
        <div className="mt-preview-civs">
          <span className="mt-preview-label">适用文明：</span>
          {previewCivs.map((item) => {
            const civ = civByEn(item.civ);
            if (!civ) return null;
            return (
              <span key={item.civ} className={`mt-mini-civ${activeCiv === item.civ ? ' is-match' : ''}`}>
                <CivIcon c={civ} alt="" />
                <span>{civ.zh}</span>
              </span>
            );
          })}
          {hasMoreCivs && (
            <span className="mt-mini-more">
              等 <span className="num nw">{tactic.applicableCivs.length} 国</span>
            </span>
          )}
        </div>
      )}

      {expanded && (
        <div id={panelId} className="mt-card-body">
          <div className="mt-block">
            <div className="mt-block-head">
              <Icon name="database" />
              <span>核心思路与数据依据</span>
            </div>
            <ul className="mt-bullets">
              {tactic.mechanics.map((line, idx) => (
                <li key={idx}>
                  <MapTacticText text={line} />
                </li>
              ))}
            </ul>
            {tactic.callout && (
              <div className={`mt-callout is-${tactic.callout.tone}`} data-testid="map-tactic-callout">
                <div className="mt-callout-head">
                  <Icon name={tactic.callout.tone === 'warn' ? 'triangle-alert' : 'info'} />
                  <span>{tactic.callout.title}</span>
                </div>
                <ul className="mt-bullets">
                  {tactic.callout.bullets.map((line, idx) => (
                    <li key={idx}>
                      <MapTacticText text={line} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="mt-tools">
              {tactic.tools.map((tool) => {
                const display = mapTacticToolDisplayLabel(tool);
                const key = `${tool.to}-${tool.label}`;
                return (
                  <Link
                    key={key}
                    className={`mt-tool-link is-${display.kind}`}
                    data-tool-kind={display.kind}
                    to={tool.to}
                    reloadDocument
                    onClick={(event) => {
                      if (
                        event.defaultPrevented ||
                        event.button !== 0 ||
                        event.metaKey ||
                        event.ctrlKey ||
                        event.shiftKey ||
                        event.altKey ||
                        (event.currentTarget.target && event.currentTarget.target !== '_self')
                      )
                        return;
                      event.preventDefault();
                      onOpenTool(tactic, tool, event.currentTarget);
                    }}
                  >
                    <Icon name={display.kind === 'prefill' ? 'calculator' : toolIconFor(tool.to)} />
                    <span>
                      <MapTacticText text={display.text} />
                    </span>
                    <Icon name="arrow-right" />
                  </Link>
                );
              })}
            </div>
          </div>

          <div className="mt-block">
            <div className="mt-block-head">
              <Icon name="shield" />
              <span>我方适用文明（点击查看详情）</span>
            </div>
            <div className="mt-civ-list">
              {tactic.applicableCivs.map((item) => {
                const civ = civByEn(item.civ);
                if (!civ) return null;
                return (
                  <Link key={item.civ} className={`mt-civ-item${activeCiv === item.civ ? ' is-match-self' : ''}`} to={`/civ/${civ.en}`}>
                    <span className="mt-civ-item-who">
                      <CivIcon c={civ} alt="" />
                      <span className="mt-civ-item-name">{civ.zh}</span>
                    </span>
                    <span className="mt-civ-item-reason">
                      <MapTacticText text={item.reason} />
                    </span>
                  </Link>
                );
              })}
            </div>
            {tactic.unavailableCivs && (
              <div className="mt-unavail-bar" data-testid="map-tactic-unavail">
                <Icon name="triangle-alert" />
                <span>
                  不可用文明：
                  {tactic.unavailableCivs.civs
                    .map((en) => civByEn(en)?.zh ?? en)
                    .sort((a, b) => a.localeCompare(b, 'zh-CN'))
                    .join('、')}
                  （<MapTacticText text={tactic.unavailableCivs.reason} />）
                </span>
              </div>
            )}
          </div>

          <div className="mt-block">
            <div className="mt-block-head">
              <Icon name="crosshair" />
              <span>重点针对的对手文明或路线</span>
            </div>
            {tactic.targetCivs.length > 0 && (
              <div className="mt-civ-list">
                {tactic.targetCivs.map((item) => {
                  const civ = civByEn(item.civ);
                  if (!civ) return null;
                  return (
                    <Link key={item.civ} className={`mt-civ-item${activeCiv === item.civ ? ' is-match-counter' : ''}`} to={`/civ/${civ.en}`}>
                      <span className="mt-civ-item-who">
                        <CivIcon c={civ} alt="" />
                        <span className="mt-civ-item-name">{civ.zh}</span>
                      </span>
                      <span className="mt-civ-item-reason">
                        <MapTacticText text={item.reason} />
                      </span>
                    </Link>
                  );
                })}
              </div>
            )}
            {tactic.targetRouteNotes && tactic.targetRouteNotes.length > 0 && (
              <ul className="mt-route-notes">
                {tactic.targetRouteNotes.map((note, idx) => (
                  <li key={idx}>
                    <MapTacticText text={note} />
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="mt-block">
            <div className="mt-block-head">
              <Icon name="shield-half" />
              <span>反制措施与应对窗口</span>
            </div>
            <ul className="mt-bullets">
              {tactic.counters.map((line, idx) => (
                <li key={idx}>
                  <MapTacticText text={line} />
                </li>
              ))}
            </ul>
          </div>

          <div className="mt-block">
            <div className="mt-block-head">
              <Icon name="lightbulb" />
              <span>隐性代价与进阶启发</span>
            </div>
            <ul className="mt-bullets">
              {tactic.hiddenCosts.map((line, idx) => (
                <li key={idx}>
                  <MapTacticText text={line} />
                </li>
              ))}
            </ul>
          </div>

          <div className="mt-block">
            <div className="mt-block-head">
              <Icon name="book-open" />
              <span>证据口径与来源</span>
            </div>
            <div className="mt-sources">
              {tactic.sources.map((source, idx) => {
                const metaParts: string[] = [];
                if (source.dataVersion) metaParts.push(source.dataVersion);
                if (source.detail) metaParts.push(source.detail);
                if (source.checkedAt) metaParts.push(`核对 ${source.checkedAt}`);
                return (
                  <div key={idx} className="mt-source-row">
                    <span className={`mt-src-badge is-${source.kind}`}>{SOURCE_KIND_LABEL[source.kind]}</span>
                    <div className="mt-source-main">
                      {source.url ? (
                        <a className="mt-source-link" href={source.url} target="_blank" rel="noopener noreferrer">
                          <span>
                            <MapTacticText text={source.label} />
                          </span>
                          <Icon name="external-link" />
                        </a>
                      ) : (
                        <span className="mt-source-text">
                          <MapTacticText text={source.label} />
                        </span>
                      )}
                    </div>
                    {metaParts.length > 0 && (
                      <span className="mt-source-meta">
                        <MapTacticText text={metaParts.join(' · ')} />
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
