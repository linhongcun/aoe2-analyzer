import { useId, useMemo, useState, type MouseEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { civs as defaultCivs } from '../../data';
import {
  CIV_AVAILABILITY_COLLAPSE_LIMIT,
  CIV_AVAILABILITY_META,
  resolveCivAvailability,
  sliceCivAvailabilityList,
  type CivAvailabilityEntityKind,
  type CivAvailabilityItem,
  type CivAvailabilityModel,
  type CivAvailabilitySide,
} from '../../domain/civAvailability';
import type { Civ } from '../../domain/types';
import { CivIcon } from './art';
import { Icon } from './Icon';
import { radioKeyboard } from './radioKeyboard';
import './civ-availability.css';

export interface CivAvailabilityProps {
  /** 实体稳定标识（如 unit-77 / building-50 / tech-212），切换实体时强制重置交互状态。 */
  entityKey: string;
  /** 决定默认标题与逐字动词：unit→训练 / building→建造 / tech→研究。 */
  entityKind: CivAvailabilityEntityKind;
  /** 实体的可用文明英文名列表（对应 entity.civs）。 */
  civs: readonly string[];
  /** 可选注入总文明目录，缺省读取 src/data 导出的 civs（便于单测构造奇偶数或空目录）。 */
  allCivs?: readonly Civ[];
  /** 当前页面上下文文明英文名（未知或空字符串时静默忽略，count <= 1 时不渲染）。 */
  contextCiv?: string;
  /** 覆盖默认区块标题（科技页传入「所属文明」或「可研究文明」）。 */
  title?: string;
  /** 标题层级：单位/建筑在「相关」h2 下传 3；科技页直接作区块主标题传 2。 */
  headingLevel?: 2 | 3;
  /** 满科技对照锚点 ID；未传则不渲染右侧快捷入口。 */
  rankTargetId?: string;
  /** 可选附加类名（仅用于父区块调节间距）。 */
  className?: string;
}

export function CivAvailability(props: CivAvailabilityProps) {
  const catalog = props.allCivs ?? defaultCivs;
  const model = useMemo(() => resolveCivAvailability(props.civs, catalog, props.contextCiv), [props.civs, catalog, props.contextCiv]);
  return <CivAvailabilityBody key={`${props.entityKey}:${model.state}`} props={props} model={model} />;
}

function CivAvailabilityBody({ props, model }: { props: CivAvailabilityProps; model: CivAvailabilityModel }) {
  const meta = CIV_AVAILABILITY_META[props.entityKind];
  const verb = meta.verb;
  const title = props.title ?? meta.defaultTitle;
  const headingLevel = props.headingLevel ?? 3;
  const gridId = useId();
  const loc = useLocation();
  const [activeSide, setActiveSide] = useState<CivAvailabilitySide>(model.defaultSide);
  const [allOpen, setAllOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const selectSide = (next: CivAvailabilitySide) => {
    if (next === activeSide) return;
    setActiveSide(next);
    setExpanded(false);
  };
  const toggleAllOpen = () => {
    setAllOpen((open) => !open);
    setExpanded(false);
  };

  const rankHref = `#${loc.pathname}${loc.search}`;
  const handleRankJump = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!props.rankTargetId) return;
    if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      document.getElementById(props.rankTargetId)?.scrollIntoView({ block: 'start' });
    }
  };

  const renderChip = (item: CivAvailabilityItem, negative: boolean) => {
    const civ = item.civ;
    if (!civ) {
      return (
        <span key={item.en} className="ca-chip ca-chip-unknown">
          {item.en}
        </span>
      );
    }
    return (
      <Link
        key={civ.en}
        className={negative ? 'civchip ca-chip ca-chip-no' : 'civchip ca-chip'}
        to={`/civ/${civ.en}`}
        aria-label={negative ? `${civ.zh}（不可${verb}，点击查看文明详情）` : undefined}
      >
        <CivIcon c={civ} alt="" />
        <span>{civ.zh}</span>
        {negative && <Icon name="x" className="ic ca-chip-x" />}
      </Link>
    );
  };

  const renderGrid = (items: readonly CivAvailabilityItem[], negative: boolean) => {
    const slice = sliceCivAvailabilityList(items, expanded);
    return (
      <>
        <div className="ca-grid ds-wrap" id={gridId}>
          {slice.visible.map((item) => renderChip(item, negative))}
        </div>
        {slice.collapsible && (
          <button type="button" className="ca-more ds-subcard ds-row-sm" aria-expanded={expanded} aria-controls={gridId} onClick={() => setExpanded((open) => !open)}>
            {expanded ? (
              <>
                <span>
                  收起至前 <span className="num nw">{CIV_AVAILABILITY_COLLAPSE_LIMIT} 个</span>
                </span>
                <Icon name="chevron-up" />
              </>
            ) : (
              <>
                <span>
                  展开其余 <span className="num nw">{slice.hiddenCount} 个</span>（共 <span className="num nw">{items.length} 个</span>）
                </span>
                <Icon name="chevron-down" />
              </>
            )}
          </button>
        )}
      </>
    );
  };

  const titleNode = headingLevel === 2 ? <h2 className="ca-title">{title}</h2> : <h3 className="ca-title">{title}</h3>;
  const rootClass = props.className ? `ca ${props.className}` : 'ca';
  const unavailableCount = model.unavailable.length;
  const availableCount = model.available.length;
  const activeItems = activeSide === 'available' ? model.available : model.unavailable;
  const activeSlice = sliceCivAvailabilityList(activeItems, expanded);

  const sideButton = (side: CivAvailabilitySide) => {
    const isOn = activeSide === side;
    const isNegative = side === 'unavailable';
    return (
      <button
        key={side}
        type="button"
        role="radio"
        aria-checked={isOn}
        tabIndex={isOn ? 0 : -1}
        className={`ds-row-sm ca-seg-btn${isOn ? ' is-on' : ''}${isNegative ? ' is-no' : ' is-ok'}`}
        onClick={() => selectSide(side)}
      >
        <Icon name={isNegative ? 'x' : 'check'} />
        {model.state === 'majority' && isNegative ? (
          <span>
            {'仅 '}
            <span className="num nw">
              {unavailableCount}
              {' 个'}
            </span>
            {'不可用'}
          </span>
        ) : isNegative ? (
          <span>
            {'不可用 ('}
            <span className="num nw">{unavailableCount}</span>
            {')'}
          </span>
        ) : (
          <span>
            {'可用 ('}
            <span className="num nw">{availableCount}</span>
            {')'}
          </span>
        )}
      </button>
    );
  };

  return (
    <div className={rootClass} data-state={model.state}>
      <div className="ca-head ds-row-wrap">
        <div className="ca-head-left ds-row-wrap">
          {titleNode}
          <span className="ca-ratio num nw">
            {model.available.length}/{model.total}
          </span>
          {model.contextStatus && (
            <span className={model.contextStatus.available ? 'ca-ctx is-ok ds-inline-sm' : 'ca-ctx is-no ds-inline-sm'}>
              <Icon name={model.contextStatus.available ? 'check' : 'x'} />
              <span>
                当前：{model.contextStatus.civ.zh} · {model.contextStatus.available ? '可用' : '不可用'}
              </span>
            </span>
          )}
        </div>
        {props.rankTargetId && (
          <a href={rankHref} className="ca-rank-link ds-subcard ds-inline-sm" onClick={handleRankJump}>
            <span>看各文明满科技对照</span>
            <Icon name="arrow-right" />
          </a>
        )}
      </div>

      {model.state === 'empty' && (
        <p className="ca-empty ds-subcard ds-row">
          <Icon name="info" />
          <span>
            暂无可用文明（<span className="num nw">0/{model.total}</span>）
          </span>
        </p>
      )}

      {model.state === 'all' && (
        <>
          <div className="ca-all-bar ds-row-wrap">
            <span className="ca-all-copy">
              <Icon name="check" />
              <span>
                <strong className="ca-all-em">全文明通用</strong> · 所有 <span className="num nw">{model.total} 个</span>文明均可{verb}
              </span>
            </span>
            <button type="button" className="ca-all-toggle ds-surface ds-inline-sm" aria-expanded={allOpen} aria-controls={allOpen ? gridId : undefined} onClick={toggleAllOpen}>
              <span>{allOpen ? '收起列表' : '查看文明列表'}</span>
              <Icon name={allOpen ? 'chevron-up' : 'chevron-down'} />
            </button>
          </div>
          {allOpen && renderGrid(model.available, false)}
        </>
      )}

      {model.state === 'unique' && (
        <div className="ca-grid ds-wrap" id={gridId}>
          {model.available.map((item) => renderChip(item, false))}
        </div>
      )}

      {(model.state === 'majority' || model.state === 'minority') && (
        <>
          <div className="ca-seg" role="radiogroup" aria-label="切换可用与不可用文明" onKeyDown={radioKeyboard}>
            {model.state === 'majority' ? (
              <>
                {sideButton('unavailable')}
                {sideButton('available')}
              </>
            ) : (
              <>
                {sideButton('available')}
                {sideButton('unavailable')}
              </>
            )}
          </div>
          {activeSide === 'unavailable' ? (
            <p className="ca-lead is-no">
              <Icon name="circle-alert" />
              <span>
                {'以下 '}
                <strong className="ca-lead-num num nw">
                  {unavailableCount}
                  {' 个'}
                </strong>
                {`文明不可${verb}，`}
                <span className="nw">
                  {'其余 '}
                  <span className="num">{availableCount}</span>
                  {' 个可用'}
                </span>
              </span>
            </p>
          ) : (
            <p className="ca-lead is-ok">
              <Icon name="check" />
              <span>
                {'共 '}
                <span className="num nw">
                  {availableCount}
                  {' 个'}
                </span>
                {`文明可${verb}`}
                {!expanded && activeSlice.collapsible && (
                  <>
                    {'，当前显示前 '}
                    <span className="num nw">
                      {CIV_AVAILABILITY_COLLAPSE_LIMIT}
                      {' 个'}
                    </span>
                  </>
                )}
              </span>
            </p>
          )}
          {renderGrid(activeItems, activeSide === 'unavailable')}
        </>
      )}
    </div>
  );
}
