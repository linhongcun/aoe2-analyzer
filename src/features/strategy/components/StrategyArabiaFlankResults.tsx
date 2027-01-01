/**
 * 阿拉伯边路步弓专题右侧分级预警、战力账本 1 与四层持续供给账本 2（issue 2673）。
 */
import { useState } from 'react';
import { civByEn } from '../../../data';
import type { ArabiaFlankComputation, ArabiaFlankState } from '../../../domain/strategyArabiaFlank';
import type { Cost } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';
import { fmt0, fmt1, fmt2 } from '../strategyFormatHelpers';

export interface StrategyArabiaFlankResultsProps {
  readonly state: ArabiaFlankState;
  readonly calc: ArabiaFlankComputation;
  readonly hasInvalid: boolean;
  readonly onResetTopic: () => void;
}

function fmtExact(n: number): string {
  if (Number.isInteger(n)) return String(n);
  return String(Number(n.toFixed(2)));
}

function formatCostZh(cost: Cost | null | undefined): string {
  if (!cost) return '—';
  const parts: string[] = [];
  if ((cost.Food ?? 0) > 0) parts.push(`${fmtExact(cost.Food!)} 食`);
  if ((cost.Wood ?? 0) > 0) parts.push(`${fmtExact(cost.Wood!)} 木`);
  if ((cost.Gold ?? 0) > 0) parts.push(`${fmtExact(cost.Gold!)} 金`);
  if ((cost.Stone ?? 0) > 0) parts.push(`${fmtExact(cost.Stone!)} 石`);
  return parts.length ? parts.join(' ') : '免费';
}

const RES_ROLE_ZH: Readonly<Record<'Food' | 'Wood' | 'Gold', string>> = {
  Food: '农夫',
  Wood: '伐木',
  Gold: '采金',
};

function renderVillagerSplit(prod: ArabiaFlankComputation['ledger']['prodWithTc']) {
  const parts = (['Food', 'Wood', 'Gold'] as const)
    .map((k) => ({ k, n: prod.resources.find((r) => r.key === k)?.rounded ?? 0 }))
    .filter((x) => x.n > 0);
  if (parts.length === 0) return <span className="st-muted-xs">无需采集村民</span>;
  return (
    <span className="st-muted-xs">
      {parts.map((x, idx) => (
        <span key={x.k}>
          {idx > 0 ? ' · ' : ''}
          <span className="num nw">{x.n} {RES_ROLE_ZH[x.k]}</span>
        </span>
      ))}
    </span>
  );
}

function renderResInfo(info: ArabiaFlankComputation['ledger']['reseedActive']) {
  if (info.status === 'khitan' && info.khitan) {
    return (
      <>
        <strong><span className="num nw">{info.woodPerMin !== null && info.woodPerMin > 0 ? `${fmt2(info.woodPerMin)} 木/分` : '0 木/分'}</span></strong>
        <span className="st-muted-xs">
          牧场单座 <span className="num nw">{fmt0(info.khitan.woodCost)} 木</span>，按本时代满牧场科技储量{' '}
          <span className="num nw">{info.khitan.currentFood !== null ? `${fmt0(info.khitan.currentFood)} 食` : '未知'}</span>
          连续摊算（无牧场科技基础 <span className="num nw">{fmt0(info.khitan.ageFoodRef[0])} 食</span>）；双牧民采食速率暂按通用农田代理。
        </span>
        <span className="st-muted-xs">
          时代满牧场科技参考：封建 <span className="num nw">{fmt0(info.khitan.ageFoodRef[1])} 食</span> / 城堡 <span className="num nw">{fmt0(info.khitan.ageFoodRef[2])} 食</span> / 帝王 <span className="num nw">{fmt0(info.khitan.ageFoodRef[3])} 食</span>。
        </span>
      </>
    );
  }
  if (info.status === 'pending') {
    return <span className="st-muted-xs">补种木耗待核实（{info.pendingReason}）</span>;
  }
  if (info.status === 'unknown' || info.woodPerMin === null) {
    return <span className="st-muted-xs">补种木耗未知（{info.pendingReason ?? '缺少农田数据'}）</span>;
  }
  if (info.status === 'zero') {
    return (
      <>
        <strong><span className="num nw">0 木/分</span></strong>
        <span className="st-muted-xs">仅靶场无食物消耗，无需农田补种（单田 <span className="num nw">{fmt0(info.farmWoodCost ?? 60)} 木</span>）。</span>
      </>
    );
  }
  return (
    <>
      <strong><span className="num nw">{fmt2(info.woodPerMin)} 木/分</span></strong>
      <span className="st-muted-xs">
        单田 <span className="num nw">{fmt0(info.farmWoodCost ?? 60)} 木</span> / 储量 <span className="num nw">{Number.isInteger(info.foodPerFarm) ? info.foodPerFarm : fmt2(info.foodPerFarm ?? 0)} 食</span>
      </span>
    </>
  );
}

export function formatFlankMythHeading(civ: string, mythFreeEcoTechIds: readonly number[]): string {
  const prefix = '第 4 层 · 封建误区横向对照（固定含 1 TC · 双刃斧 · ';
  if (civ === 'Khitans') return `${prefix}契丹牧场）`;
  const free = new Set(mythFreeEcoTechIds);
  const notes = [free.has(14) ? '含免费马轭' : '无马轭', ...(free.has(213) ? ['含免费独轮推车'] : []), ...(free.has(55) ? ['含免费金矿开采'] : [])];
  return `${prefix}${notes.join(' · ')}）`;
}

export function StrategyArabiaFlankResults({ state, calc, hasInvalid, onResetTopic }: StrategyArabiaFlankResultsProps) {
  const [volleyOpen, setVolleyOpen] = useState(false);
  const [oneTimeOpen, setOneTimeOpen] = useState(false);
  const [mythOpen, setMythOpen] = useState(false);
  const civZh = civByEn(calc.civ)?.zh ?? calc.civ;
  const { panel, ledger, mapMetrics } = calc;

  if (hasInvalid) {
    return (
      <section className="st-card" aria-label="边路步弓推演结果">
        <h2>边路步弓推演结果</h2>
        <p className="st-note-warn">条件存在无效参数，已暂停输出。请修正上方提示或恢复默认条件。</p>
        <button type="button" className="st-btn st-btn-secondary" onClick={onResetTopic}>恢复默认条件</button>
      </section>
    );
  }

  const rofStr = panel.rof % 0.01 ? panel.rof.toFixed(3) : fmt2(panel.rof);
  const noXbowCastle = !calc.hasXbow && calc.age === 3;
  const noXbowFeudal = !calc.hasXbow && calc.age === 2;
  const rangesOnlyWood = ledger.prodRangesOnly.resources.find((r) => r.key === 'Wood')?.rounded ?? 0;
  const rangesOnlyGold = ledger.prodRangesOnly.resources.find((r) => r.key === 'Gold')?.rounded ?? 0;
  const headline = calc.age === 2
    ? `${rangesOnlyWood} 人伐木、${rangesOnlyGold} 人采金，升城${calc.hasXbow ? '可' : '不能'}接弩手`
    : `${rangesOnlyWood} 人伐木、${rangesOnlyGold} 人采金，${panel.zh}射程 ${panel.range} 格`;
  const tierHint = !calc.hasXbow
    ? 'A5 断线（城堡无弩手）'
    : calc.age === 3
      ? `城堡${panel.zh}射程 ${panel.range} 格 · 甲 ${panel.ma}/${panel.pa}`
      : `升城可接弩手`;

  return (
    <div className="st-af-results">
      <section className="st-answer-hero" aria-label="边路步弓核心结论">
        <p className="st-answer-kicker">
          {civZh} · {calc.age === 2 ? '封建时代' : '城堡时代'} · {state.ranges} 座靶场{state.tc ? ' + 1 TC' : '（仅靶场）'}
        </p>
        <h2 className="st-answer-headline">{headline}</h2>
        <p className="st-answer-sub">{tierHint}。仅供兵与总配农分开统计，补种木耗另列。</p>
        <div className="st-answer-kpis">
          <div className="st-answer-kpi">
            <span className="st-answer-kpi-label">仅供兵</span>
            <strong className="st-answer-kpi-val num nw">{ledger.prodRangesOnly.total} 人</strong>
            <span className="st-answer-kpi-sub"><span className="num nw">{rangesOnlyWood} 木</span> · <span className="num nw">{rangesOnlyGold} 金</span></span>
          </div>
          <div className="st-answer-kpi">
            <span className="st-answer-kpi-label">总配农</span>
            <strong className="st-answer-kpi-val num nw">{ledger.activeProd.total} 人</strong>
            <span className="st-answer-kpi-sub">{state.tc ? '含 1 座城镇中心出村民' : '仅靶场持续供兵'}</span>
          </div>
          <div className="st-answer-kpi">
            <span className="st-answer-kpi-label">训练周期</span>
            <strong className="st-answer-kpi-val num nw">{fmt2(panel.trainTimeSec)} 秒</strong>
            <span className="st-answer-kpi-sub">每座靶场 · {panel.zh}</span>
          </div>
        </div>
      </section>

      {noXbowCastle && (
        <div className="st-af-alert is-danger" role="alert">
          <Icon name="ban" className="ic" />
          <span>{civZh}无弩手升级，城堡时代已自动回落按步弓手与可用城堡科技估算，不可作为常规弩手线延续。</span>
        </div>
      )}
      {noXbowFeudal && (
        <div className="st-af-alert is-warn" role="status">
          <Icon name="triangle-alert" className="ic" />
          <span>{civZh}封建可出步弓，但城堡时代无弩手升级，需提前规划转兵。</span>
        </div>
      )}
      {calc.missingPaddedArmor && (
        <div className="st-af-alert is-danger" role="status">
          <Icon name="shield-half" className="ic" />
          <span>{civZh}缺失射手皮甲，城堡期满可用科技上限仅 <span className="num nw">1/1 甲</span>（未点射手软甲时 <span className="num nw">0/0</span>），对射脆皮风险极高。</span>
        </div>
      )}

      <section className="st-card" aria-label="战力与集火账本">
        <h2>战力与集火（{civZh}{panel.zh}）</h2>
        <div className="st-af-kpi-grid">
          <div className="st-fi-kv">
            <span className="st-fi-kv-label">{mapMetrics.routeLabel}</span>
            <span className="st-fi-kv-val num nw">{mapMetrics.selectedTiles !== null ? `${fmt2(mapMetrics.selectedTiles)} 格` : '—'}</span>
            <span className="st-fi-kv-sub">
              {mapMetrics.gameSec !== null && mapMetrics.realSec !== null
                ? <>游戏 <span className="num nw">{fmt1(mapMetrics.gameSec)} 秒</span> / 现实 <span className="num nw">{fmt1(mapMetrics.realSec)} 秒</span></>
                : (mapMetrics.marchMissingReason ?? '读取中')}
            </span>
          </div>
          <div className="st-fi-kv">
            <span className="st-fi-kv-label">单兵造价 / 产速</span>
            <span className="st-fi-kv-val num nw">{fmtExact(panel.costTotal)} 资</span>
            <span className="st-fi-kv-sub">
              {panel.exactCostTotal !== undefined && <><span className="num nw">精确 {fmtExact(panel.exactCostTotal)} 资</span> · </>}
              <span className="num nw">{formatCostZh(panel.cost)}</span> · <span className="num nw">{fmt2(panel.trainTimeSec)} 秒</span>
            </span>
          </div>
          <div className="st-fi-kv">
            <span className="st-fi-kv-label">护甲（近甲/远甲）</span>
            <span className="st-fi-kv-val num nw">{panel.ma}/{panel.pa}</span>
            <span className="st-fi-kv-sub">
              <span className="num nw">{panel.hp} HP</span> · 攻 <span className="num nw">{panel.atk}</span> · 射程 <span className="num nw">{panel.range} 格</span>
            </span>
          </div>
          <div className="st-fi-kv">
            <span className="st-fi-kv-label">攻速 / 命中 / 移速</span>
            <span className="st-fi-kv-val num nw">{rofStr} 秒</span>
            <span className="st-fi-kv-sub">
              命中 <span className="num nw">{panel.acc}%</span> · 移速 <span className="num nw">{fmt2(panel.spd)} 格/秒</span>
            </span>
          </div>
        </div>

        <button
          type="button"
          className="st-disclosure-btn st-fi-mt"
          aria-expanded={volleyOpen}
          onClick={() => setVolleyOpen((v) => !v)}
        >
          <span>集火秒织布机村民明细（{panel.volleyVsLoomVil[0] ? <>需 <span className="num nw">{panel.volleyVsLoomVil[0].arrowsNeeded} 箭</span></> : '—'}）</span>
          <Icon name={volleyOpen ? 'chevron-up' : 'chevron-down'} className="ic" />
        </button>
        {volleyOpen && (
          <div className="st-disclosure-body">
            <p className="st-muted-xs">
              当前命中 <span className="num nw">{panel.acc}%</span>；织布机村民 <span className="num nw">40 HP</span>（<span className="num nw">1/2 甲</span>）；当前单箭 <span className="num nw">{panel.volleyVsLoomVil[0]?.damagePerArrow ?? 0} 伤</span>，
              前摇 <span className="num nw">{fmt2(panel.attackDelaySec)} 秒</span>，<span className="num nw">5 格</span>飞行另加 <span className="num nw">{fmt2(panel.volleyVsLoomVil[0]?.flightTimeSec ?? 0)} 秒</span>。
              无织布机村民仅需 <span className="num nw">{panel.volleyVsPlainVilOneShot} 弓</span>一轮秒杀。
            </p>
            <div className="st-af-volley-grid">
              {panel.volleyVsLoomVil.map((row) => (
                <div key={row.count} className="st-fi-kv">
                  <span className="st-fi-kv-label"><span className="num nw">{row.count} {panel.unitId === 24 ? '弩' : '弓'}</span></span>
                  <span className="st-fi-kv-val num nw">{row.timeSec % 0.01 ? row.timeSec.toFixed(3) : fmt2(row.timeSec)} 秒</span>
                  <span className="st-fi-kv-sub">
                    <span className="num nw">{row.volleys} 轮</span>全中 · 固定 80% 命中情景下两轮期望约 <span className="num nw">{row.expected80TwoVolleyCount} 人</span>
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      <section className="st-card" aria-label="四层持续供给账本">
        <h2>持续供给与费用分层</h2>
        <div className="st-split-cards">
          <article className={`st-sub-card${!state.tc ? ' is-active' : ''}`}>
            <div className="st-sub-card-head">
              <span>仅 <span className="num nw">{state.ranges} 座</span>靶场</span>
              {!state.tc && <span className="st-source-badge">当前口径</span>}
            </div>
            <strong><span className="num nw">{ledger.prodRangesOnly.total} 人</span></strong>
            {renderVillagerSplit(ledger.prodRangesOnly)}
            <span className="st-muted-xs">
              木 <span className="num nw">{fmt1(ledger.prodRangesOnly.resources.find((r) => r.key === 'Wood')?.spend ?? 0)}/分</span> ·
              金 <span className="num nw">{fmt1(ledger.prodRangesOnly.resources.find((r) => r.key === 'Gold')?.spend ?? 0)}/分</span> ·
              步弓耗食 <span className="num nw">0/分</span>
            </span>
          </article>

          <article className={`st-sub-card${state.tc ? ' is-active' : ''}`}>
            <div className="st-sub-card-head">
              <span><span className="num nw">{state.ranges} 靶场 + 1 TC</span></span>
              {state.tc && <span className="st-source-badge">当前口径</span>}
            </div>
            <strong><span className="num nw">{ledger.prodWithTc.total} 人</span></strong>
            {renderVillagerSplit(ledger.prodWithTc)}
            <span className="st-muted-xs">
              食 <span className="num nw">{fmt1(ledger.prodWithTc.resources.find((r) => r.key === 'Food')?.spend ?? 0)}/分</span> ·
              木 <span className="num nw">{fmt1(ledger.prodWithTc.resources.find((r) => r.key === 'Wood')?.spend ?? 0)}/分</span> ·
              金 <span className="num nw">{fmt1(ledger.prodWithTc.resources.find((r) => r.key === 'Gold')?.spend ?? 0)}/分</span>
            </span>
          </article>
        </div>

        <p className="st-note-info st-fi-mt">
          第 1 层为开环持续生产人数；步弓额外耗食 <span className="num nw">0/分</span>，余粮可存作升城 <span className="num nw">800 食</span>。<strong>持续生产页不计农田补种木耗。</strong>
        </p>

        <div className="st-af-reseed-box st-fi-mt">
          <div className="st-fi-kv">
            <span className="st-fi-kv-label">第 2 层 · 独立农田补种（当前选择，不改开环人数）</span>
            {renderResInfo(ledger.reseedActive)}
          </div>
          {calc.civ !== 'Khitans' && ledger.reseedNoYoke.status === 'ok' && ledger.reseedWithYoke.status === 'ok' && (
            <p className="st-muted-xs">
              对照：无马轭 <span className="num nw">{fmt2(ledger.reseedNoYoke.woodPerMin ?? 0)} 木/分</span>（单田 <span className="num nw">{fmt0(ledger.reseedNoYoke.farmWoodCost ?? 60)} 木</span> / <span className="num nw">{fmt1(ledger.reseedNoYoke.foodPerFarm ?? 175)} 食</span>）·
              有马轭 <span className="num nw">{fmt2(ledger.reseedWithYoke.woodPerMin ?? 0)} 木/分</span>（<span className="num nw">{fmt1(ledger.reseedWithYoke.foodPerFarm ?? 250)} 食</span>）。
            </p>
          )}
          {calc.civ === 'Shu' && ledger.shuWoodFoodPerMin !== null && ledger.shuWoodFoodRatioPct !== null && (
            <p className="st-note-info">
              蜀伐木附食 <span className="num nw">{ledger.shuWoodFoodRatioPct}%</span>（约 <span className="num nw">{fmt2(ledger.shuWoodFoodPerMin)} 食/分</span>），持续生产默认计入。不计副产需约 <span className="num nw">{fmt2(ledger.shuWoodFoodFarmersBase ?? 0)} 名</span>农夫，计入后需约 <span className="num nw">{fmt2(ledger.shuWoodFoodFarmersWithSup ?? 0)} 名</span>农夫。
            </p>
          )}
        </div>

        <button
          type="button"
          className="st-disclosure-btn st-fi-mt"
          aria-expanded={oneTimeOpen}
          onClick={() => setOneTimeOpen((v) => !v)}
        >
          <span>第 3 层 · 一次性科技与升弩费用（合计 <span className="num nw">{formatCostZh(calc.oneTimeTotal)}</span>）</span>
          <Icon name={oneTimeOpen ? 'chevron-up' : 'chevron-down'} className="ic" />
        </button>
        {oneTimeOpen && (
          <div className="st-disclosure-body">
            {calc.age === 3 && (
              <p className="st-muted-xs">
                {calc.xbowUpgradeQuote.applicable
                  ? <>升弩手（标准 <span className="num nw">175 食 100 金</span>）：实付 <span className="num nw">{formatCostZh(calc.xbowUpgradeQuote.cost)}</span>。</>
                  : '本文明城堡无弩手升级，不计升弩费用。'}
              </p>
            )}
            <ul className="st-af-one-time-list">
              {calc.oneTimeItems.map((it) => (
                <li key={it.techId}>
                  <span>{it.zh}{it.note ? `（${it.note}）` : ''}</span>
                  <span className="num nw">{it.state === 'unavailable' ? '不可用' : formatCostZh(it.cost)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <button
          type="button"
          className="st-disclosure-btn st-fi-mt"
          aria-expanded={mythOpen}
          onClick={() => setMythOpen((v) => !v)}
        >
          <span>{formatFlankMythHeading(calc.civ, calc.mythFreeEcoTechIds)}</span>
          <Icon name={mythOpen ? 'chevron-up' : 'chevron-down'} className="ic" />
        </button>
        {mythOpen && (
          <div className="st-disclosure-body">
            <div className="st-af-myth-list">
              {calc.mythRows.map((m) => (
                <div key={m.key} className="st-fi-kv">
                  <div className="st-route-head">
                    <strong>{m.label}</strong>
                    <span className="st-source-badge num nw">{m.totalVillagers} 人</span>
                  </div>
                  <span className="st-muted-xs">
                    食 <span className="num nw">{fmt1(m.foodSpend)}/分</span> ·
                    木 <span className="num nw">{fmt1(m.woodSpend)}/分</span> ·
                    金 <span className="num nw">{fmt1(m.goldSpend)}/分</span>
                    {m.reseedWoodPerMin !== null && <> · 独立补种 <span className="num nw">{fmt2(m.reseedWoodPerMin)} 木/分</span></>}
                  </span>
                  <span className="st-muted-xs">{m.extraNote}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
