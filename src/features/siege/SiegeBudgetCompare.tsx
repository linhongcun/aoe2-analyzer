/** 下半区全宽「同预算换攻方」横向对照（桌面 6 列表 / 窄屏单列折叠卡片 / 独立暂停分治 / 相对用时差 / 整组攻方联动）。 */
import { Fragment, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { civByEn } from '../../data';
import { formatBdrPercent } from '../../domain/damageCore';
import { SIEGE_AGE_LABELS, SIEGE_BUDGET_CHIPS, SIEGE_BUDGET_MAX, SIEGE_BUDGET_MIN, SIEGE_MAX_COUNT, type DecodedSiegeConfig } from '../../domain/siege';
import {
  computeSiegeBudgetCompare,
  type SiegeBudgetBreakableRow,
  type SiegeBudgetCatalog,
  type SiegeBudgetEraView,
  type SiegeBudgetRowBase,
  type SiegeBudgetTechPreset,
  type SiegeBudgetUnbreakableRow,
} from '../../domain/siegeBudgetCompare';
import type { Building } from '../../domain/types';
import { AgePicker } from '../../shared/ui/AgePicker';
import { UnitIcon } from '../../shared/ui/art';
import { Icon } from '../../shared/ui/Icon';
import { useMediaQuery } from '../../shared/ui/ToolShell';
import { NARROW_PREVIEW_COUNT, SiegeBudgetNarrowCards } from './SiegeBudgetNarrowCards';
import { PrereqBlock, SiegeBudgetSecondaryZones } from './SiegeBudgetZones';
import { formatBudgetNumber, formatSiegeRealSeconds, formatSiegeSeconds, siegeBarPercent, siegeTimeDelta } from './siegeDisplay';
import './siegeBudgetCompare.css';

const sameIds = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((v, i) => v === b[i]);

interface SiegeBudgetCompareProps {
  config: DecodedSiegeConfig;
  targetBuilding: Building;
  targetHpFallback: number | null;
  armorTechNames: readonly string[];
  catalog: SiegeBudgetCatalog;
  budgetInputValue: string;
  isBudgetInvalid: boolean;
  isCountInvalid: boolean;
  mainGameSeconds: number | null;
  onBudgetChange: (raw: string) => void;
  onBudgetChip: (budget: number) => void;
  onApplyRow: (row: SiegeBudgetBreakableRow | SiegeBudgetUnbreakableRow) => void;
  onFilterChange?: () => void;
  onJumpToResult?: () => void;
}

export function SiegeBudgetCompare({
  config,
  targetBuilding,
  targetHpFallback,
  armorTechNames,
  catalog,
  budgetInputValue,
  isBudgetInvalid,
  isCountInvalid,
  mainGameSeconds,
  onBudgetChange,
  onBudgetChip,
  onApplyRow,
  onFilterChange,
  onJumpToResult,
}: SiegeBudgetCompareProps) {
  const isNarrow = useMediaQuery('(max-width: 720px)');
  const [eraView, setEraView] = useState<SiegeBudgetEraView>('imperial');
  const [techPreset, setTechPreset] = useState<SiegeBudgetTechPreset>('full');
  const [castleFreeOnly, setCastleFreeOnly] = useState(false);
  const [onlyCurrentCiv, setOnlyCurrentCiv] = useState(false);
  const [appliedAnnouncement, setAppliedAnnouncement] = useState('');
  const [prevCountInvalid, setPrevCountInvalid] = useState(isCountInvalid);

  if (prevCountInvalid !== isCountInvalid) {
    setPrevCountInvalid(isCountInvalid);
    if (isCountInvalid && appliedAnnouncement) setAppliedAnnouncement('');
  }

  const effectiveOnlyCiv = onlyCurrentCiv && config.civ !== '';
  const currentCivZh = config.civ ? (civByEn(config.civ)?.zh ?? config.civ) : '';
  const defenderZh = config.dciv ? (civByEn(config.dciv)?.zh ?? config.dciv) : '通用';
  const foldKey = [config.budget, eraView, techPreset, castleFreeOnly, effectiveOnlyCiv ? config.civ : '', config.bldg, config.dciv, config.bage, config.armor.join(',')].join('|');
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [prevFold, setPrevFold] = useState({ foldKey, isNarrow });
  if (prevFold.foldKey !== foldKey || prevFold.isNarrow !== isNarrow) {
    setPrevFold({ foldKey, isNarrow });
    if (expandedKey !== null) setExpandedKey(null);
  }
  const toggleBtnRef = useRef<HTMLButtonElement>(null);
  const userCollapsedRef = useRef(false);

  const compare = useMemo(
    () =>
      isBudgetInvalid
        ? null
        : computeSiegeBudgetCompare({
            targetBuilding,
            defenderCiv: config.dciv,
            targetAge: config.bage,
            armor: config.armor,
            budget: config.budget,
            eraView,
            techPreset,
            onlyCurrentCiv: effectiveOnlyCiv,
            currentCiv: config.civ,
            castleFreeOnly,
            catalog,
          }),
    [isBudgetInvalid, targetBuilding, config.dciv, config.bage, config.armor, config.budget, eraView, techPreset, effectiveOnlyCiv, config.civ, castleFreeOnly, catalog],
  );

  // 主数量非法时必须清除所有旧当前高亮、旧附显与相对差，仅保留独立可浏览榜单。
  const isRowActive = (row: SiegeBudgetRowBase) =>
    !isCountInvalid &&
    config.unit === row.unitId &&
    config.n === row.count &&
    config.aage === row.attackerAge &&
    config.civ === row.repCiv &&
    sameIds(config.techs, row.techIds);

  const effectiveRefSeconds = isCountInvalid ? null : mainGameSeconds;
  const maxSeconds = useMemo(
    () => (compare?.status === 'ok' ? compare.breakable.reduce((m, row) => (row.gameSeconds > m ? row.gameSeconds : m), 0) : 0),
    [compare],
  );
  const hasActiveMatch = useMemo(
    () =>
      !isCountInvalid &&
      compare?.status === 'ok' &&
      (compare.breakable.some((row) => isRowActive(row)) || compare.unbreakable.some((row) => isRowActive(row))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isCountInvalid, compare, config.unit, config.n, config.aage, config.civ, config.techs],
  );

  const canFold = isNarrow && compare?.status === 'ok' && !compare.emptyByFilter && compare.breakable.length > NARROW_PREVIEW_COUNT;
  const expanded = canFold && expandedKey === foldKey;

  useLayoutEffect(() => {
    if (!expanded && userCollapsedRef.current) {
      userCollapsedRef.current = false;
      toggleBtnRef.current?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [expanded]);

  const handleToggleFold = () => {
    userCollapsedRef.current = expanded;
    setExpandedKey(expanded ? null : foldKey);
  };

  const handleApply = (row: SiegeBudgetBreakableRow | SiegeBudgetUnbreakableRow) => {
    onApplyRow(row);
    const repCivText = row.repCiv ? (civByEn(row.repCiv)?.zh ?? row.repCiv) : row.schemeLabel;
    setAppliedAnnouncement(`已更换单位、数量、文明、攻方时代和科技，载入 ${row.count} ${row.counter}${row.unitZh}（${repCivText}）。`);
  };

  const clearFilters = () => {
    setCastleFreeOnly(false);
    setOnlyCurrentCiv(false);
    onFilterChange?.();
  };

  const pillHp = compare?.status === 'ok' ? (compare.targetHp ?? targetHpFallback) : targetHpFallback;
  const pillExtra: ReactNode[] = [
    ...(armorTechNames.length ? [<span key="armor">{armorTechNames.join('、')}</span>] : []),
    ...(compare?.status === 'ok' && compare.bdrRate > 0 ? [<span key="bdr">额外伤减免 <span className="num nw">{formatBdrPercent(compare.bdrRate)}</span></span>] : []),
    ...(compare?.status === 'ok' && compare.regenPerMin > 0 ? [<span key="regen">自愈 <span className="num nw">{`${compare.regenPerMin} HP/分`}</span></span>] : []),
  ];

  return (
    <section className="siege-panel sbg-section ds-panel" data-testid="siege-budget-compare" aria-labelledby="sbg-title">
      <div className="sbg-head ds-wrap">
        <div className="sbg-head-copy">
          <h2 id="sbg-title">同预算换攻方</h2>
          <p className="siege-note sbg-desc">复用当前守方全套条件；载入一行会整组更换单位、数量、代表文明、攻方时代和科技，不把差额单归给数量。</p>
        </div>
        <div className="sbg-target-pill ds-subcard ds-inline-sm" data-testid="sbg-target-pill">
          <Icon name="shield" />
          <span>
            当前目标：<span className="nw">{defenderZh}</span>
            <span aria-hidden="true"> · </span>
            <span className="nw">{SIEGE_AGE_LABELS[config.bage]}时代</span>
            <span aria-hidden="true"> · </span>
            <span className="nw">{targetBuilding.zh}</span>
            {pillHp !== null && (
              <>
                （<span className="num nw">{`${pillHp} HP`}</span>
                {pillExtra.map((item, idx) => (
                  <Fragment key={idx}> · {item}</Fragment>
                ))}
                ）
              </>
            )}
          </span>
        </div>
      </div>

      <div className="sbg-toolbar ds-subcard ds-stack-md">
        <div className="sbg-row ds-row-wrap">
          <div className="sbg-budget-control ds-row">
            <label htmlFor="sbg-budget">训练预算</label>
            <div className={isBudgetInvalid ? 'sbg-input-wrap is-invalid ds-surface' : 'sbg-input-wrap ds-surface'}>
              <input
                id="sbg-budget"
                className="num"
                type="text"
                inputMode="numeric"
                value={budgetInputValue}
                aria-invalid={isBudgetInvalid ? true : undefined}
                aria-describedby={isBudgetInvalid ? 'sbg-budget-error' : undefined}
                onChange={(e) => onBudgetChange(e.target.value)}
              />
              <span className="sbg-input-unit nw">资</span>
            </div>
          </div>
          <div className="sbg-chips ds-row-wrap" role="group" aria-label="常用预算">
            {SIEGE_BUDGET_CHIPS.map((chip) => (
              <button key={chip} type="button" className="num" aria-pressed={!isBudgetInvalid && config.budget === chip} onClick={() => onBudgetChip(chip)}>
                {chip}
              </button>
            ))}
          </div>
          {isBudgetInvalid && (
            <p id="sbg-budget-error" className="siege-field-error sbg-budget-error ds-row" data-testid="sbg-budget-error">
              <Icon name="triangle-alert" />
              <span>
                预算须为 <span className="num nw">{SIEGE_BUDGET_MIN}–{SIEGE_BUDGET_MAX}</span> 的整数。可点快捷档恢复。
              </span>
            </p>
          )}
        </div>

        <div className="sbg-row sbg-filters ds-row-wrap">
          <AgePicker
            variant="inline"
            inlineStyle="chips"
            label="时代视图"
            testId="sbg-era-view"
            value={eraView}
            options={[
              { value: 'imperial', age: 4, label: <>帝王主力（<span className="num nw">6 线</span>）</>, ariaLabel: '帝王主力（6 线）' },
              { value: 'castle', age: 3, label: '城堡时代', ariaLabel: '城堡时代' },
            ]}
            onChange={(v) => {
              setEraView(v as SiegeBudgetEraView);
              onFilterChange?.();
            }}
          />
          <div className="sbg-seg ds-row-wrap" role="group" aria-label="攻方科技预设" data-testid="sbg-tech-preset">
            <button
              type="button"
              aria-pressed={techPreset === 'full'}
              onClick={() => {
                setTechPreset('full');
                onFilterChange?.();
              }}
            >
              满可用攻方科技
            </button>
            <button
              type="button"
              aria-pressed={techPreset === 'none'}
              onClick={() => {
                setTechPreset('none');
                onFilterChange?.();
              }}
            >
              无攻方科技
            </button>
          </div>
          <div className="sbg-filter-chips ds-row-wrap">
            <button
              type="button"
              className="sbg-chip-toggle"
              data-testid="sbg-castle-free"
              aria-pressed={castleFreeOnly}
              onClick={() => {
                setCastleFreeOnly((v) => !v);
                onFilterChange?.();
              }}
            >
              <Icon name="filter" />
              <span>仅免城堡</span>
            </button>
            <button
              type="button"
              className="sbg-chip-toggle"
              data-testid="sbg-only-civ"
              disabled={!config.civ}
              aria-pressed={effectiveOnlyCiv}
              title={!config.civ ? '先在上方选定攻方文明后可开启' : undefined}
              onClick={() => {
                setOnlyCurrentCiv((v) => !v);
                onFilterChange?.();
              }}
            >
              <Icon name="filter" />
              <span>{config.civ ? `仅看${currentCivZh}` : '仅看当前攻方文明'}</span>
            </button>
            {!config.civ && <span className="siege-note sbg-only-civ-hint">先在上方选定攻方文明后可开启</span>}
          </div>
        </div>
      </div>

      {isCountInvalid && !isBudgetInvalid && (
        <p className="sbg-independent-note ds-subcard ds-row" data-testid="sbg-count-independent">
          <Icon name="info" />
          <span>独立预算对照，未采用错误数量。可载入合法方案修正数量。</span>
        </p>
      )}

      {!isCountInvalid && !isBudgetInvalid && compare?.status === 'ok' && !compare.emptyByFilter && effectiveRefSeconds !== null && !hasActiveMatch && (
        <p className="sbg-unmatched-note ds-subcard ds-row" data-testid="sbg-unmatched-note">
          <Icon name="info" />
          <span>主配置未匹配当前预算榜。只比较用时，不代表花费相同。</span>
        </p>
      )}

      {isBudgetInvalid ? (
        <p className="sbg-paused ds-subcard ds-text2-sm" data-testid="sbg-paused">
          预算须为 <span className="num nw">{SIEGE_BUDGET_MIN}–{SIEGE_BUDGET_MAX}</span> 的整数；已暂停同预算对照，上方主结果与同组合对照仍可正常使用。
        </p>
      ) : !compare ? null : compare.status !== 'ok' ? (
        <p className="sbg-paused ds-subcard ds-text2-sm" data-testid="sbg-target-stopped">
          {compare.reason}
        </p>
      ) : (
        <div className="sbg-zones ds-stack-md">
          {compare.emptyByFilter ? (
            <div className="sbg-empty-filter ds-subcard ds-row-wrap-between" data-testid="sbg-empty-filter" role="status">
              <span>当前筛选下没有可载入的方案。</span>
              <button type="button" className="sbg-clear-btn" data-testid="sbg-clear-filter" onClick={clearFilters}>
                清除筛选
              </button>
            </div>
          ) : (
            compare.breakable.length > 0 &&
            (!isNarrow ? (
              <div className="sbg-table-wrap" data-testid="sbg-table">
                <table className="sbg-table" aria-label="同预算换攻方横向对照表">
                  <thead>
                    <tr>
                      <th scope="col">名次</th>
                      <th scope="col">攻城方案</th>
                      <th scope="col">单价 × 数量</th>
                      <th scope="col">轮数</th>
                      <th scope="col">用时（游戏秒）</th>
                      <th scope="col">一次性前置门槛</th>
                    </tr>
                  </thead>
                  <tbody>
                    {compare.breakable.map((row) => {
                      const active = isRowActive(row);
                      const u = catalog.unitById[row.unitId];
                      const delta = !active ? siegeTimeDelta(row.gameSeconds, effectiveRefSeconds) : null;
                      const barWidth = siegeBarPercent(row.gameSeconds, maxSeconds);
                      return (
                        <tr
                          key={row.key}
                          className={active ? 'sbg-tr-active' : undefined}
                          data-testid="sbg-row"
                          data-unit-id={row.unitId}
                          data-rep-civ={row.repCiv}
                          aria-current={active ? 'true' : undefined}
                        >
                          <td className="sbg-td-rank">
                            <span className="num nw sbg-rank-num">#{row.rank}</span>
                            {row.tied && <span className="sbg-tie-tag nw">并列</span>}
                          </td>
                          <td className="sbg-td-scheme">
                            <button type="button" className="sbg-row-btn" onClick={() => handleApply(row)}>
                              {u && <UnitIcon u={u} />}
                              <span className="sbg-scheme-body ds-stack-md">
                                <span className="sbg-scheme-title ds-row-wrap">
                                  <span className="nw">{row.unitZh}</span>
                                  <span className="sbg-civ-badge nw">{row.schemeLabel}</span>
                                  {active && <span className="sbg-active-badge nw">当前配置</span>}
                                </span>
                                <span className="sbg-sub">{row.techNames.length ? row.techNames.join('、') : '无攻方科技'}</span>
                              </span>
                            </button>
                          </td>
                          <td className="sbg-td-budget">
                            <span className="sbg-main-val nw">
                              <span className="num nw">{formatBudgetNumber(row.unitTotal)} 资</span> × <span className="num nw">{row.count} {row.counter}</span>
                            </span>
                            <span className="sbg-sub">
                              实花 <span className="num nw">{formatBudgetNumber(row.spent)}</span> · 余 <span className="num nw">{formatBudgetNumber(row.remain)}</span>
                            </span>
                            {row.cappedByMaxCount && (
                              <span className="sbg-cap-tag nw">
                                受主面板上限 <span className="num nw">{SIEGE_MAX_COUNT}</span> 约束
                              </span>
                            )}
                          </td>
                          <td className="sbg-td-hits">
                            <span className="num nw">{row.hits} 轮</span>
                          </td>
                          <td className="sbg-td-time">
                            {row.isFirstVolleyKill ? (
                              <span className="siege-first-kill nw">
                                首轮击毁 · <span className="num nw">0 秒</span>
                              </span>
                            ) : (
                              <span className="sbg-time-main num nw">{formatSiegeSeconds(row.gameSeconds)} 秒</span>
                            )}
                            <span className="sbg-sub nw">
                              现实 <span className="num nw">{formatSiegeRealSeconds(row.realSeconds)} 秒</span>
                            </span>
                            <span className="siege-bar-track sbg-td-bar" aria-hidden="true">
                              {barWidth > 0 && <span className={active ? 'siege-bar-fill is-current' : 'siege-bar-fill'} style={{ width: `${barWidth}%` }} />}
                            </span>
                            {delta && <span className={`siege-delta is-${delta.kind} num nw`}>{delta.text}</span>}
                          </td>
                          <td className="sbg-td-prereq">
                            <PrereqBlock row={row} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <SiegeBudgetNarrowCards
                breakable={compare.breakable}
                expanded={expanded}
                isRowActive={isRowActive}
                unitById={catalog.unitById}
                mainGameSeconds={effectiveRefSeconds}
                maxSeconds={maxSeconds}
                toggleBtnRef={toggleBtnRef}
                onToggleFold={handleToggleFold}
                onApply={handleApply}
              />
            ))
          )}
          <SiegeBudgetSecondaryZones
            unbreakable={compare.unbreakable}
            insufficientBudget={compare.insufficientBudget}
            untrainable={compare.untrainable}
            unverified={compare.unverified}
            onApply={handleApply}
          />
        </div>
      )}

      <p className="siege-note sbg-foot">
        口径：训练预算按食+木+金+石单兵折后总价向下取整（封顶 <span className="num nw">{SIEGE_MAX_COUNT} 台</span>）；一次性城堡、升级与科技费独立分列，不从训练预算扣除。
      </p>
      <div className={appliedAnnouncement ? 'sbg-status-bar ds-row-wrap-between' : 'sr-only'}>
        <p className="siege-note sbg-status" data-testid="sbg-status" role="status">
          {appliedAnnouncement}
        </p>
        {appliedAnnouncement && onJumpToResult && (
          <button type="button" className="sbg-jump-btn" onClick={onJumpToResult}>
            <Icon name="arrow-up" />
            <span>看结果</span>
          </button>
        )}
      </div>
    </section>
  );
}
