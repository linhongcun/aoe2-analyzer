/** issue 1873：下半区全宽「同预算拆建筑横向对照」（桌面 6 列表 / 窄屏单列卡片 / 五态分区 / 并列名次 / 点行原子联动）。 */
import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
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
import { UnitIcon } from '../../shared/ui/art';
import { Icon } from '../../shared/ui/Icon';
import { PrereqBlock, SiegeBudgetSecondaryZones } from './SiegeBudgetZones';
import { formatBudgetNumber, formatSiegeRealSeconds, formatSiegeSeconds } from './siegeDisplay';
import './siegeBudgetCompare.css';

function sameIds(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

function useIsNarrowBudget(): boolean {
  const [narrow, setNarrow] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia('(max-width: 720px)').matches : false,
  );
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 720px)');
    const onChange = () => setNarrow(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return narrow;
}

interface SiegeBudgetCompareProps {
  config: DecodedSiegeConfig;
  targetBuilding: Building;
  targetHpFallback: number | null;
  armorTechNames: readonly string[];
  catalog: SiegeBudgetCatalog;
  budgetInputValue: string;
  isBudgetInvalid: boolean;
  onBudgetChange: (raw: string) => void;
  onBudgetChip: (budget: number) => void;
  onApplyRow: (row: SiegeBudgetBreakableRow | SiegeBudgetUnbreakableRow) => void;
}

export function SiegeBudgetCompare({
  config,
  targetBuilding,
  targetHpFallback,
  armorTechNames,
  catalog,
  budgetInputValue,
  isBudgetInvalid,
  onBudgetChange,
  onBudgetChip,
  onApplyRow,
}: SiegeBudgetCompareProps) {
  const isNarrow = useIsNarrowBudget();
  const [eraView, setEraView] = useState<SiegeBudgetEraView>('imperial');
  const [techPreset, setTechPreset] = useState<SiegeBudgetTechPreset>('full');
  const [castleFreeOnly, setCastleFreeOnly] = useState(false);
  const [onlyCurrentCiv, setOnlyCurrentCiv] = useState(false);
  const [appliedAnnouncement, setAppliedAnnouncement] = useState('');

  const effectiveOnlyCiv = onlyCurrentCiv && config.civ !== '';
  const currentCivZh = config.civ ? (civByEn(config.civ)?.zh ?? config.civ) : '';
  const defenderZh = config.dciv ? (civByEn(config.dciv)?.zh ?? config.dciv) : '通用';

  const compare = useMemo(() => {
    if (isBudgetInvalid) return null;
    return computeSiegeBudgetCompare({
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
    });
  }, [
    isBudgetInvalid,
    targetBuilding,
    config.dciv,
    config.bage,
    config.armor,
    config.budget,
    eraView,
    techPreset,
    effectiveOnlyCiv,
    config.civ,
    castleFreeOnly,
    catalog,
  ]);

  const isRowActive = (row: SiegeBudgetRowBase) =>
    config.unit === row.unitId && config.n === row.count && config.aage === row.attackerAge && config.civ === row.repCiv && sameIds(config.techs, row.techIds);

  const handleApply = (row: SiegeBudgetBreakableRow | SiegeBudgetUnbreakableRow) => {
    onApplyRow(row);
    setAppliedAnnouncement(`已载入主面板：${row.count} ${row.counter}${row.unitZh}（${row.schemeLabel}）。`);
  };

  const pillHp = compare?.status === 'ok' ? (compare.targetHp ?? targetHpFallback) : targetHpFallback;
  const pillExtra: ReactNode[] = [];
  if (armorTechNames.length) pillExtra.push(<span key="armor">{armorTechNames.join('、')}</span>);
  if (compare?.status === 'ok' && compare.bdrRate > 0) {
    pillExtra.push(
      <span key="bdr">
        额外伤减免 <span className="num nw">{formatBdrPercent(compare.bdrRate)}</span>
      </span>,
    );
  }
  if (compare?.status === 'ok' && compare.regenPerMin > 0) {
    pillExtra.push(
      <span key="regen">
        自愈 <span className="num nw">{`${compare.regenPerMin} HP/分`}</span>
      </span>,
    );
  }

  return (
    <section className="siege-panel sbg-section" data-testid="siege-budget-compare" aria-labelledby="sbg-title">
      <div className="sbg-head">
        <div className="sbg-head-copy">
          <h2 id="sbg-title">同预算拆建筑横向对照</h2>
          <p className="siege-note sbg-desc">自动复用上方目标配置；点击任意可算方案，一键载入上方主面板重算与分享。</p>
        </div>
        <div className="sbg-target-pill" data-testid="sbg-target-pill">
          <Icon name="shield" />
          <span>
            当前目标：{defenderZh} · {SIEGE_AGE_LABELS[config.bage]}
            {targetBuilding.zh}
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

      <div className="sbg-toolbar">
        <div className="sbg-row">
          <div className="sbg-budget-control">
            <label htmlFor="sbg-budget">训练预算</label>
            <div className={isBudgetInvalid ? 'sbg-input-wrap is-invalid' : 'sbg-input-wrap'}>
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
          <div className="sbg-chips" role="group" aria-label="常用预算">
            {SIEGE_BUDGET_CHIPS.map((chip) => (
              <button key={chip} type="button" className="num" aria-pressed={!isBudgetInvalid && config.budget === chip} onClick={() => onBudgetChip(chip)}>
                {chip}
              </button>
            ))}
          </div>
          {isBudgetInvalid && (
            <p id="sbg-budget-error" className="siege-field-error sbg-budget-error" data-testid="sbg-budget-error">
              <Icon name="triangle-alert" />
              <span>
                预算须为{' '}
                <span className="num nw">
                  {SIEGE_BUDGET_MIN}–{SIEGE_BUDGET_MAX}
                </span>{' '}
                的整数；已暂停预算对照重算，上方主计算器不受影响。点快捷档可快速恢复。
              </span>
            </p>
          )}
        </div>

        <div className="sbg-row sbg-filters">
          <div className="sbg-seg" role="group" aria-label="时代视图" data-testid="sbg-era-view">
            <button type="button" aria-pressed={eraView === 'imperial'} onClick={() => setEraView('imperial')}>
              帝王主力（<span className="num nw">6 线</span>）
            </button>
            <button type="button" aria-pressed={eraView === 'castle'} onClick={() => setEraView('castle')}>
              城堡时代
            </button>
          </div>
          <div className="sbg-seg" role="group" aria-label="攻方科技预设" data-testid="sbg-tech-preset">
            <button type="button" aria-pressed={techPreset === 'full'} onClick={() => setTechPreset('full')}>
              满可用攻方科技
            </button>
            <button type="button" aria-pressed={techPreset === 'none'} onClick={() => setTechPreset('none')}>
              无攻方科技
            </button>
          </div>
          <div className="sbg-filter-chips">
            <button
              type="button"
              className="sbg-chip-toggle"
              data-testid="sbg-castle-free"
              aria-pressed={castleFreeOnly}
              onClick={() => setCastleFreeOnly((v) => !v)}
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
              onClick={() => setOnlyCurrentCiv((v) => !v)}
            >
              <Icon name="filter" />
              <span>{config.civ ? `仅看${currentCivZh}` : '仅看当前攻方文明'}</span>
            </button>
            {!config.civ && <span className="siege-note sbg-only-civ-hint">先在上方选定攻方文明后可开启</span>}
          </div>
        </div>
      </div>

      {isBudgetInvalid ? (
        <p className="sbg-paused" data-testid="sbg-paused">
          已暂停同预算对照重算；上方主计算器仍可正常使用。
        </p>
      ) : !compare ? null : compare.status !== 'ok' ? (
        <p className="sbg-paused" data-testid="sbg-target-stopped">
          {compare.reason}
        </p>
      ) : (
        <div className="sbg-zones">
          {compare.emptyByFilter ? (
            <p className="sbg-empty-filter" data-testid="sbg-empty-filter" role="status">
              当前筛选条件下没有符合的免城堡攻城方案；可关闭「仅免城堡」{effectiveOnlyCiv ? `或「仅看${currentCivZh}」` : ''}查看其余方案。
            </p>
          ) : (
            compare.breakable.length > 0 &&
            (!isNarrow ? (
              <div className="sbg-table-wrap" data-testid="sbg-table">
                <table className="sbg-table" aria-label="同预算拆建筑横向对照表">
                  <thead>
                    <tr>
                      <th scope="col">名次</th>
                      <th scope="col">攻城方案</th>
                      <th scope="col">单兵训练价 × 可造数</th>
                      <th scope="col">轮数</th>
                      <th scope="col">拆毁耗时</th>
                      <th scope="col">一次性前置门槛</th>
                    </tr>
                  </thead>
                  <tbody>
                    {compare.breakable.map((row) => {
                      const active = isRowActive(row);
                      const u = catalog.unitById[row.unitId];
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
                              <span className="sbg-scheme-body">
                                <span className="sbg-scheme-title">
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
                              <span className="num nw">{formatBudgetNumber(row.unitTotal)} 资</span> ×{' '}
                              <span className="num nw">
                                {row.count} {row.counter}
                              </span>
                            </span>
                            <span className="sbg-sub">
                              实花 <span className="num nw">{formatBudgetNumber(row.spent)}</span> · 余{' '}
                              <span className="num nw">{formatBudgetNumber(row.remain)}</span>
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
              <div className="sbg-cards" data-testid="sbg-cards">
                {compare.breakable.map((row) => {
                  const active = isRowActive(row);
                  const u = catalog.unitById[row.unitId];
                  return (
                    <article
                      key={row.key}
                      className={active ? 'sbg-card sbg-card-active' : 'sbg-card'}
                      data-testid="sbg-card"
                      data-unit-id={row.unitId}
                      data-rep-civ={row.repCiv}
                    >
                      <div className="sbg-card-top">
                        <div className="sbg-card-id">
                          <span className="sbg-card-rank">
                            <span className="num nw sbg-rank-num">#{row.rank}</span>
                            {row.tied && <span className="sbg-tie-tag nw">并列</span>}
                          </span>
                          {u && <UnitIcon u={u} />}
                          <div className="sbg-scheme-body">
                            <span className="sbg-scheme-title">
                              <span className="nw">{row.unitZh}</span>
                              <span className="sbg-civ-badge nw">{row.schemeLabel}</span>
                            </span>
                            <span className="sbg-sub">{row.techNames.length ? row.techNames.join('、') : '无攻方科技'}</span>
                          </div>
                        </div>
                        <div className="sbg-card-time">
                          {row.isFirstVolleyKill ? (
                            <span className="siege-first-kill nw">
                              首轮击毁 · <span className="num nw">0 秒</span>
                            </span>
                          ) : (
                            <span className="sbg-time-main num nw">{formatSiegeSeconds(row.gameSeconds)} 秒</span>
                          )}
                          <span className="sbg-sub nw">
                            <span className="num nw">{row.hits} 轮</span> · 现实 <span className="num nw">{formatSiegeRealSeconds(row.realSeconds)} 秒</span>
                          </span>
                        </div>
                      </div>
                      <div className="sbg-card-mid">
                        <div>
                          <span className="sbg-card-label">训练预算</span>
                          <span className="sbg-main-val nw">
                            <span className="num nw">{formatBudgetNumber(row.unitTotal)} 资</span> ×{' '}
                            <span className="num nw">
                              {row.count} {row.counter}
                            </span>
                          </span>
                          <span className="sbg-sub">
                            实花 <span className="num nw">{formatBudgetNumber(row.spent)}</span> · 余{' '}
                            <span className="num nw">{formatBudgetNumber(row.remain)}</span>
                          </span>
                          {row.cappedByMaxCount && (
                            <span className="sbg-cap-tag nw">
                              受主面板上限 <span className="num nw">{SIEGE_MAX_COUNT}</span> 约束
                            </span>
                          )}
                        </div>
                        <div>
                          <span className="sbg-card-label">一次性前置门槛</span>
                          <PrereqBlock row={row} />
                        </div>
                      </div>
                      <button type="button" className={active ? 'sbg-card-apply is-active' : 'sbg-card-apply'} onClick={() => handleApply(row)}>
                        {active ? '当前主面板配置' : '载入主面板'}
                      </button>
                    </article>
                  );
                })}
              </div>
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
        口径：训练预算按食+木+金+石单兵折后总价取整（封顶 <span className="num nw">{SIEGE_MAX_COUNT} 台</span>
        ）；一次性城堡、升级与科技费独立分列，按目录基础价提示（未计文明科技折扣与住房/攻城厂建造费）。
      </p>
      <p className={appliedAnnouncement ? 'siege-note sbg-status' : 'sr-only'} data-testid="sbg-status" role="status">
        {appliedAnnouncement}
      </p>
    </section>
  );
}
