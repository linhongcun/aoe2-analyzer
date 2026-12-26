/** 经济看板第 07 节：56 国多圈农田与林线退 2 格实效榜（issue 2587）。 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  FARM_SCALE_OPTIONS,
  computeFarmRingsLeaderboard,
  computeWoodlineRetreatLeaderboard,
  type FarmRingRankRow,
  type FarmScale,
  type WoodlineRetreatRankRow,
} from '../../../../domain/dashboardEconomyPhysical';
import type { EconomyContext } from '../../../../domain/dashboardEconomyTypes';
import type { RankedRow } from '../../../../domain/shared/rankViewHelpers';
import { CivIcon } from '../../../../shared/ui/art';
import { Icon } from '../../../../shared/ui/Icon';
import { radioKeyboard } from '../../../../shared/ui/radioKeyboard';
import { useDashboardEntryState } from '../../components/useDashboardFocus';
import { EconomySection, Num } from './economyShared';

function useNarrowLimit(): number {
  const [narrow, setNarrow] = useState(() => (typeof window !== 'undefined' ? window.innerWidth <= 720 : false));
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 720px)');
    const sync = () => setNarrow(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);
  return narrow ? 5 : 8;
}

const fmtFixed = (val: number, decimals: 2 | 3) => val.toFixed(decimals);
const fmtSignedPct = (val: number) => {
  const r = Math.round(val * 10) / 10;
  if (Math.abs(r) < 0.05) return '+0.0%';
  return r > 0 ? `+${r.toFixed(1)}%` : `−${Math.abs(r).toFixed(1)}%`;
};
const fmtSignedWood = (val: number, decimals: 2 | 3) => {
  const r = Number(val.toFixed(decimals));
  if (Math.abs(r) === 0) return '0.00';
  return r > 0 ? `+${r.toFixed(decimals)}` : `−${Math.abs(r).toFixed(decimals)}`;
};

function asRankedRows<T extends { readonly rank: number; readonly tied: boolean }>(rows: readonly T[]): RankedRow<T>[] {
  return rows.map((row) => ({ item: row, rank: row.rank, tied: row.tied }));
}

function FarmRowItem({
  row,
  maxVal,
  withHandcart,
  linkRef,
}: {
  readonly row: FarmRingRankRow;
  readonly maxVal: number;
  readonly withHandcart: boolean;
  readonly linkRef?: (el: HTMLAnchorElement | null) => void;
}) {
  const pct = maxVal > 0 ? Math.max(2, Math.min(100, (row.netFoodPerEcoVil / maxVal) * 100)) : 0;
  return (
    <li className="econ-phys-row ds-surface-2" data-phys-civ={row.civ} data-testid={`econ-phys-farm-row-${row.civ}`}>
      <div className="econ-phys-rank">
        <span className="num nw">#{row.rank}</span>
        {row.tied && <span className="econ-phys-tag">并列</span>}
        {!row.tied && row.approxCollision && <span className="econ-phys-tag is-warn">近似</span>}
      </div>
      <div className="econ-phys-civ">
        <CivIcon c={{ en: row.civ }} />
        <span>{row.civZh}</span>
      </div>
      <div className="econ-phys-bar" aria-hidden="true">
        <span style={{ width: `${pct}%` }} />
      </div>
      <div className="econ-phys-main">
        <strong className="num nw">{fmtFixed(row.netFoodPerEcoVil, row.displayDecimals)}</strong>
        <span className="econ-phys-unit">食/民/分</span>
      </div>
      <div className="econ-phys-details">
        <span className="econ-phys-cell">
          <em>毛食/分</em>
          <span className="num nw">{row.grossTotalPerMin.toFixed(1)}</span>
          <small className="num nw">田均 {row.grossAvgPerVilPerMin.toFixed(2)}</small>
        </span>
        <span className="econ-phys-cell">
          <em>补种木/分</em>
          <span className="num nw">{row.reseedWoodPerMin.toFixed(1)}</span>
          <small className="num nw">约 {row.reseedLumberjacks.toFixed(2)} 民</small>
        </span>
        {withHandcart && row.grossDeltaVsNoHcPct !== null && row.netDeltaVsNoHcPct !== null && (
          <span className="econ-phys-cell">
            <em>较未升</em>
            <span className="num nw">毛食 {fmtSignedPct(row.grossDeltaVsNoHcPct)}</span>
            <small className="num nw">净食 {fmtSignedPct(row.netDeltaVsNoHcPct)}</small>
          </span>
        )}
      </div>
      <div className="econ-phys-action">
        <Link
          ref={linkRef}
          to={row.sandboxHref}
          className="econ-phys-link"
          data-dash-return-key={`econ-farm-rings:${row.civ}`}
          aria-label={`去沙盘复算 ${row.civZh}（多圈农田实效榜）`}
        >
          去沙盘复算
          <Icon name="arrow-right" />
        </Link>
      </div>
      {row.noteZh && <p className="econ-phys-note">{row.noteZh}</p>}
    </li>
  );
}

function WoodlineRowItem({
  row,
  maxVal,
  linkRef,
}: {
  readonly row: WoodlineRetreatRankRow;
  readonly maxVal: number;
  readonly linkRef?: (el: HTMLAnchorElement | null) => void;
}) {
  const pct = maxVal > 0 ? Math.max(0, Math.min(100, (Math.max(0, row.expectedNetGainWood) / maxVal) * 100)) : 0;
  return (
    <li className="econ-phys-row ds-surface-2" data-phys-civ={row.civ} data-testid={`econ-phys-wood-row-${row.civ}`}>
      <div className="econ-phys-rank">
        <span className="num nw">#{row.rank}</span>
        {row.tied && <span className="econ-phys-tag">并列</span>}
        {!row.tied && row.approxCollision && <span className="econ-phys-tag is-warn">近似</span>}
      </div>
      <div className="econ-phys-civ">
        <CivIcon c={{ en: row.civ }} />
        <span>{row.civZh}</span>
      </div>
      <div className="econ-phys-bar" aria-hidden="true">
        <span style={{ width: `${pct}%` }} />
      </div>
      <div className="econ-phys-main">
        <strong className={`num nw${row.expectedNetGainWood < 0 ? ' is-warn' : ''}`}>
          {fmtSignedWood(row.expectedNetGainWood, row.displayDecimals)}
        </strong>
        <span className="econ-phys-unit">木</span>
      </div>
      <div className="econ-phys-details">
        <span className="econ-phys-cell">
          <em>动作与造价</em>
          <span>{row.actionLabelZh}</span>
          <small className="num nw">{row.campCostWood === 0 ? '零木' : `${row.campCostWood} 木`}</small>
        </span>
        <span className="econ-phys-cell">
          <em>挽回木/分</em>
          <span className="num nw">+{row.recoveredWoodPerMin.toFixed(2)}</span>
          {row.downtimeSec !== null && <small className="num nw">停工 {row.downtimeSec.toFixed(1)}s</small>}
        </span>
        <span className="econ-phys-cell">
          <em>判断</em>
          <span className={`econ-phys-verdict${row.shouldAct ? ' is-good' : ' is-warn'}`}>{row.verdictLabelZh}</span>
          {row.verdictSubZh && <small>{row.verdictSubZh}</small>}
        </span>
      </div>
      <div className="econ-phys-action">
        <Link
          ref={linkRef}
          to={row.sandboxHref}
          className="econ-phys-link"
          data-dash-return-key={`econ-woodline-retreat:${row.civ}`}
          aria-label={`去沙盘复算 ${row.civZh}（林线退 2 格实效榜）`}
        >
          去沙盘复算
          <Icon name="arrow-right" />
        </Link>
      </div>
      {row.noteZh && <p className="econ-phys-note">{row.noteZh}</p>}
    </li>
  );
}

export default function EconomyPhysicalSection({
  ctx,
  farmCount,
  withHandcart,
  onFilterChange,
}: {
  readonly ctx: EconomyContext;
  readonly farmCount: FarmScale;
  readonly withHandcart: boolean;
  readonly onFilterChange: (next: { readonly farmCount?: FarmScale; readonly withHandcart?: boolean }) => void;
}) {
  const limit = useNarrowLimit();
  const [farmExpanded, setFarmExpanded] = useDashboardEntryState<boolean>('economy.physical.farmExpanded', false);
  const [woodExpanded, setWoodExpanded] = useDashboardEntryState<boolean>('economy.physical.woodExpanded', false);
  const [farmRetryKey, setFarmRetryKey] = useState(0);
  const [woodRetryKey, setWoodRetryKey] = useState(0);
  const farmToggleRef = useRef<HTMLButtonElement | null>(null);
  const woodToggleRef = useRef<HTMLButtonElement | null>(null);
  const farmFirstNewRef = useRef<HTMLAnchorElement | null>(null);
  const woodFirstNewRef = useRef<HTMLAnchorElement | null>(null);
  const farmFocusIntentRef = useRef<'expand' | 'collapse' | null>(null);
  const woodFocusIntentRef = useRef<'expand' | 'collapse' | null>(null);

  const farmState = useMemo(() => {
    void farmRetryKey;
    try {
      return { data: computeFarmRingsLeaderboard(ctx, farmCount, withHandcart), error: false };
    } catch {
      return { data: null, error: true };
    }
  }, [ctx, farmCount, withHandcart, farmRetryKey]);

  const woodState = useMemo(() => {
    void woodRetryKey;
    try {
      return { data: computeWoodlineRetreatLeaderboard(ctx), error: false };
    } catch {
      return { data: null, error: true };
    }
  }, [ctx, woodRetryKey]);

  const farmVisible = useMemo(() => {
    if (!farmState.data) return [];
    const ranked = asRankedRows(farmState.data.ranked);
    return farmExpanded ? ranked : ranked.slice(0, limit);
  }, [farmState.data, farmExpanded, limit]);

  const woodVisible = useMemo(() => {
    if (!woodState.data) return [];
    const ranked = asRankedRows(woodState.data.ranked);
    return woodExpanded ? ranked : ranked.slice(0, limit);
  }, [woodState.data, woodExpanded, limit]);

  useEffect(() => {
    if (farmFocusIntentRef.current === 'expand') {
      farmFirstNewRef.current?.focus({ preventScroll: true });
    } else if (farmFocusIntentRef.current === 'collapse') {
      farmToggleRef.current?.focus({ preventScroll: true });
    }
    farmFocusIntentRef.current = null;
  }, [farmExpanded]);

  useEffect(() => {
    if (woodFocusIntentRef.current === 'expand') {
      woodFirstNewRef.current?.focus({ preventScroll: true });
    } else if (woodFocusIntentRef.current === 'collapse') {
      woodToggleRef.current?.focus({ preventScroll: true });
    }
    woodFocusIntentRef.current = null;
  }, [woodExpanded]);

  const farmCollapsedCount = farmState.data ? Math.min(limit, farmState.data.ranked.length) : limit;
  const woodCollapsedCount = woodState.data ? Math.min(limit, woodState.data.ranked.length) : limit;

  return (
    <EconomySection
      id="dash-econ-physical"
      kicker="FARM RINGS & WOODLINE"
      title="多圈农田与林线实效榜"
      desc="城堡时代 · 56 国。先看补种要占用多少人，再看林线后退后能挽回多少木材。"
    >
      <p className="econ-phys-bridge">
        去沙盘复算带入文明、阿拉伯半岛、城堡时代 <Num>3 TC</Num>、可用经济科技和 <Num>25 分钟</Num>纵深。田数、交存点数与单区退 <Num>2 格</Num>是静态基准，沙盘会按开局动态铺田、砍退。
      </p>

      <article id="dash-econ-farm" className="econ-card econ-phys-card" data-dash-board="econ-farm-rings" data-testid="econ-phys-farm-board">
        <div className="econ-phys-head">
          <div>
            <h3 id="dash-econ-farm-title" tabIndex={-1}>多圈农田实效榜</h3>
            <p className="econ-card-note ds-text2-xs">
              <Num>2 座</Num>交存点（<Num>1 TC</Num> 与 <Num>1 磨坊</Num>）
              {farmState.data && (
                <>
                  {' '}· 几何分圈 <Num>{farmState.data.ringCounts.join(' / ')}</Num>
                </>
              )}
              {' '}· <Num>55 国</Num>参排，契丹在榜尾单列。
            </p>
          </div>
          <div className="econ-phys-controls">
            <div className="econ-phys-control-group">
              <span className="econ-phys-control-label" id="econ-phys-scale-label">农田规模</span>
              <div className="dash-segmented econ-phys-seg" role="radiogroup" aria-labelledby="econ-phys-scale-label" onKeyDown={radioKeyboard}>
                {FARM_SCALE_OPTIONS.map((scale) => {
                  const checked = farmCount === scale;
                  return (
                    <button
                      key={scale}
                      type="button"
                      role="radio"
                      aria-checked={checked}
                      tabIndex={checked ? 0 : -1}
                      className={checked ? 'on' : undefined}
                      onClick={() => onFilterChange({ farmCount: scale })}
                    >
                      <Num>{scale} 块</Num>
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="econ-phys-control-group">
              <span className="econ-phys-control-label" id="econ-phys-hc-label">手推车</span>
              <div className="dash-segmented econ-phys-seg" role="radiogroup" aria-labelledby="econ-phys-hc-label" onKeyDown={radioKeyboard}>
                {([false, true] as const).map((flag) => {
                  const checked = withHandcart === flag;
                  return (
                    <button
                      key={flag ? '1' : '0'}
                      type="button"
                      role="radio"
                      aria-checked={checked}
                      tabIndex={checked ? 0 : -1}
                      className={checked ? 'on' : undefined}
                      onClick={() => onFilterChange({ withHandcart: flag })}
                    >
                      {flag ? '已升' : '未升'}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        <details className="ds-disclosure econ-phys-disclosure">
          <summary>
            <span>如何计算净食</span>
            <Icon name="chevron-down" className="ic" />
          </summary>
          <div className="econ-phys-formula">
            <p>每分钟毛食除以种田和补种伐木的总人数。补种伐木人数按同文明 <Num>1 营</Num> <Num>4 人</Num>的平均伐木速度折算。</p>
            <p>按可用的双刃斧、弓锯、马轭、重犁和独轮推车计算。维京免费自带手推车，中国计入团队的农田食物加成 <Num>10%</Num>。</p>
          </div>
        </details>

        {farmState.error ? (
          <div className="econ-phys-state" role="status">
            <p>农田数据加载失败。</p>
            <button type="button" className="econ-phys-retry" onClick={() => setFarmRetryKey((v) => v + 1)}>重试</button>
          </div>
        ) : !farmState.data || farmState.data.ranked.length === 0 ? (
          <p className="econ-phys-state">缺少农田数据，暂时无法排名。</p>
        ) : (
          <>
            <div className="econ-phys-list-wrap">
              <div className="econ-phys-cols-head" aria-hidden="true">
                <span>名次</span>
                <span>文明</span>
                <span />
                <span className="is-right">净食 / 总经济民</span>
                <span>毛食 / 补种{withHandcart ? ' / 较未升' : ''}</span>
                <span className="is-right">沙盘</span>
              </div>
              <ol className="econ-phys-list">
                {farmVisible.map((entry, idx) => (
                  <FarmRowItem
                    key={entry.item.civ}
                    row={entry.item}
                    maxVal={farmState.data!.maxNetFoodPerEcoVil}
                    withHandcart={withHandcart}
                    linkRef={farmExpanded && idx === farmCollapsedCount ? (el) => { farmFirstNewRef.current = el; } : undefined}
                  />
                ))}
              </ol>
            </div>

            {farmExpanded && (() => {
              const ex = farmState.data.khitansExcluded;
              const p = ex.pastureRef;
              return (
                <section className="econ-phys-excluded is-pasture-ref" data-testid="econ-phys-khitans-row" aria-label="契丹牧场独立参考">
                  <div className="econ-phys-excluded-head">
                    <CivIcon c={{ en: 'Khitans' }} alt="" />
                    <strong>{ex.civZh}</strong>
                    <span className="econ-phys-tag is-warn">牧场独立参考 · 不入农田榜</span>
                  </div>
                  {p && (
                    <dl className="econ-phys-pasture-grid">
                      <div>
                        <dt>城堡时代 · 已研究畜牧业</dt>
                        <dd>
                          <strong className="num nw">{p.woodCost} 木 / {p.castleFood.toLocaleString('en-US')} 食</strong>
                          <small><span className="num nw">{p.woodPer100Food.toFixed(2)} 木/100 食</span>，重犁农田 <span className="num nw">{p.heavyPlowWoodPer100Food.toFixed(2)} 木/100 食</span></small>
                        </dd>
                      </div>
                      <div>
                        <dt>占地与工位</dt>
                        <dd>
                          <strong className="num nw">{p.footprintTiles}×{p.footprintTiles} 格 · 最多 {p.maxWorkers} 人</strong>
                          <small>两人共用时人均 <span className="num nw">{p.tilesPerWorker} 格</span>，农田人均 <span className="num nw">9 格</span></small>
                        </dd>
                      </div>
                      <div>
                        <dt>交存位置</dt>
                        <dd>
                          <strong>牧场中心</strong>
                          <small>就近交存，不因外圈离城镇中心或磨坊更远而减速。</small>
                        </dd>
                      </div>
                    </dl>
                  )}
                  <div className="econ-phys-excluded-foot">
                    <p>{ex.reasonZh}</p>
                    <Link
                      to={ex.sandboxHref}
                      className="econ-phys-link"
                      data-dash-return-key="econ-farm-rings:Khitans"
                      aria-label="去沙盘复算契丹牧场补种木耗"
                    >
                      去沙盘复算
                      <Icon name="arrow-right" />
                    </Link>
                  </div>
                </section>
              );
            })()}

            {farmState.data.ranked.length > farmCollapsedCount && (
              <button
                ref={farmToggleRef}
                type="button"
                className="btn btn-secondary econ-expand"
                data-testid="econ-phys-farm-expand"
                aria-expanded={farmExpanded}
                onClick={(e) => {
                  const viaKb = e.detail === 0;
                  farmFocusIntentRef.current = viaKb ? (farmExpanded ? 'collapse' : 'expand') : null;
                  setFarmExpanded((v) => !v);
                }}
              >
                {farmExpanded ? `收起至前 ${limit} 国` : '展开全部 56 国'}
              </button>
            )}
          </>
        )}
      </article>

      <article id="dash-econ-woodline" className="econ-card econ-phys-card" data-dash-board="econ-woodline-retreat" data-testid="econ-phys-wood-board">
        <div className="econ-phys-head">
          <div>
            <h3 id="dash-econ-woodline-title" tabIndex={-1}>林线退 <Num>2 格</Num>实效榜</h3>
            <p className="econ-card-note ds-text2-xs">
              城堡时代 · <Num>10 分钟</Num>观察窗 · <Num>8 名</Num>伐木农 · 单区累计 <Num>1,200 木</Num>后退 <Num>2 格</Num>
            </p>
          </div>
        </div>

        <details className="ds-disclosure econ-phys-disclosure">
          <summary>
            <span>如何计算单轮净收益</span>
            <Icon name="chevron-down" className="ic" />
          </summary>
          <div className="econ-phys-formula">
            <p>从挽回的木材中扣除营地或聚落造价及施工停采损失。骡车前移不耗木，计入前移停工损失。观察窗延长不会放大单轮收益。</p>
          </div>
        </details>

        {woodState.error ? (
          <div className="econ-phys-state" role="status">
            <p>林线数据加载失败。</p>
            <button type="button" className="econ-phys-retry" onClick={() => setWoodRetryKey((v) => v + 1)}>重试</button>
          </div>
        ) : !woodState.data || woodState.data.ranked.length === 0 ? (
          <p className="econ-phys-state">缺少林线数据，暂时无法排名。</p>
        ) : (
          <>
            <div className="econ-phys-list-wrap">
              <div className="econ-phys-cols-head" aria-hidden="true">
                <span>名次</span>
                <span>文明</span>
                <span />
                <span className="is-right">单轮净收益</span>
                <span>动作与造价 / 挽回 / 判断</span>
                <span className="is-right">沙盘</span>
              </div>
              <ol className="econ-phys-list">
                {woodVisible.map((entry, idx) => (
                  <WoodlineRowItem
                    key={entry.item.civ}
                    row={entry.item}
                    maxVal={woodState.data!.maxNetGainWood}
                    linkRef={woodExpanded && idx === woodCollapsedCount ? (el) => { woodFirstNewRef.current = el; } : undefined}
                  />
                ))}
              </ol>
            </div>

            {woodState.data.ranked.length > woodCollapsedCount && (
              <button
                ref={woodToggleRef}
                type="button"
                className="btn btn-secondary econ-expand"
                data-testid="econ-phys-wood-expand"
                aria-expanded={woodExpanded}
                onClick={(e) => {
                  const viaKb = e.detail === 0;
                  woodFocusIntentRef.current = viaKb ? (woodExpanded ? 'collapse' : 'expand') : null;
                  setWoodExpanded((v) => !v);
                }}
              >
                {woodExpanded ? `收起至前 ${limit} 国` : '展开全部 56 国'}
              </button>
            )}
          </>
        )}
      </article>
    </EconomySection>
  );
}
