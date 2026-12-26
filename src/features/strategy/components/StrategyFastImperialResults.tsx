/** 竞技场直帝专题右侧结果区（双口径时间窗、5 节点轴、4 组账本、守方反制与 6 组 2D PK，issue 2659）。 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { civByEn } from '../../../data';
import {
  formatMmSs,
  type FastImperialAccess,
  type FastImperialAgeUpLedger,
  type FastImperialChemGoldLedger,
  type FastImperialPrereqWoodLedger,
  type FastImperialRangeDiffLedger,
  type FastImperialRouteSnapshot,
  type FastImperialSiegeLedger,
  type FastImperialState,
  type FastImperialTimelineLedger,
} from '../../../domain/strategyArenaFastImperial';
import {
  FAST_IMPERIAL_DUEL_SCENARIOS,
  resolveDefenderCounters,
  resolveDefenderMatchedScenarioIds,
  type FastImperialVillagerDeficitLedger,
} from '../../../domain/strategyArenaFastImperialEco';
import type { Core } from '../../../data';
import type { Trees } from '../../../domain/types';
import type { Cost } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';

export interface StrategyFastImperialResultsProps {
  readonly core: Core;
  readonly trees: Trees;
  readonly civ: string;
  readonly opp: string;
  readonly state: FastImperialState;
  readonly access: FastImperialAccess;
  readonly ageUp: FastImperialAgeUpLedger;
  readonly prereqWood: FastImperialPrereqWoodLedger;
  readonly chem: FastImperialChemGoldLedger;
  readonly route: FastImperialRouteSnapshot;
  readonly timeline: FastImperialTimelineLedger;
  readonly deficit: FastImperialVillagerDeficitLedger;
  readonly rangeDiff: FastImperialRangeDiffLedger;
  readonly siege: FastImperialSiegeLedger;
  readonly invalidParams: ReadonlySet<string>;
  readonly onSelectCtr: (id: number | null) => void;
}

const fmt0 = (n: number) => Math.round(n).toLocaleString('zh-CN');
const fmt1 = (n: number) => n.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fmt2 = (n: number) => n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtSigned = (n: number) => (n > 0 ? `+${fmt0(n)}` : n < 0 ? `−${fmt0(Math.abs(n))}` : '0');

function fmtCost(cost: Cost | null, zeroLabel = '0 资源'): string {
  if (!cost) return '—';
  const parts: string[] = [];
  if (cost.Food) parts.push(`${fmt0(cost.Food)} 食`);
  if (cost.Wood) parts.push(`${fmt0(cost.Wood)} 木`);
  if (cost.Gold) parts.push(`${fmt0(cost.Gold)} 金`);
  if (cost.Stone) parts.push(`${fmt0(cost.Stone)} 石`);
  return parts.length ? parts.join(' + ') : zeroLabel;
}

export function StrategyFastImperialResults({
  core,
  trees,
  civ,
  opp,
  state,
  access,
  ageUp,
  prereqWood,
  chem,
  route,
  timeline,
  deficit,
  rangeDiff,
  siege,
  invalidParams,
  onSelectCtr,
}: StrategyFastImperialResultsProps) {
  const [assumptionsOpen, setAssumptionsOpen] = useState(false);
  const selfZh = civByEn(civ)?.zh ?? civ;
  const oppZh = civByEn(opp)?.zh ?? opp;
  const timeBlocked = invalidParams.has('aimp') || invalidParams.has('dimp');
  const postBlocked = invalidParams.has('post');
  const arBlocked = invalidParams.has('ar');
  const swBlocked = invalidParams.has('sw');
  const preBlocked = civ === 'Bohemians' && invalidParams.has('pre');
  const routeBlocked = invalidParams.has('dtier') || invalidParams.has('drole');
  const siegeBlocked = invalidParams.has('gtgt') || invalidParams.has('gsu') || invalidParams.has('gsn') || invalidParams.has('se');
  const gartBlocked = invalidParams.has('gart');
  const dtcsBlocked = invalidParams.has('dtcs');
  const armyBlocked = postBlocked || (access.hasHc && (arBlocked || preBlocked)) || (access.hasBbc && swBlocked);
  const dualNone = !access.hasHc && !access.hasBbc;
  const counters = resolveDefenderCounters(opp, core, trees);
  const matchedScenarioIds = new Set(resolveDefenderMatchedScenarioIds(opp, core, trees));

  const monkDiffBad = rangeDiff.diffVsMonkImp !== null && rangeDiff.diffVsMonkImp < 0;
  const monkDiffWarn = rangeDiff.diffVsMonkImp === 0;
  const siegeUnitLabel = siege.unitId === 1709 ? '榴弹炮' : '手推炮';
  const targetLabel = core.buildingById[siege.targetId]?.zh ?? '目标建筑';

  return (
    <>
      <section className="st-card" aria-labelledby="fi-window-heading">
        <h2 id="fi-window-heading">直帝火药推进与时间窗博弈</h2>

        {route.forwardWorkshopStatus === 'unknown' && (
          <p className="st-sample-alert">前置攻城厂至敌墙距离未采样，暂无法估算。以下按{route.label}出发距离计算。</p>
        )}

        <div className="st-fi-dual-kpi">
          <div className="st-fi-kpi-card">
            <span className="st-fi-kv-label">时代领先</span>
            <span className="st-fi-kpi-val num nw">
              {!timeBlocked && timeline.ageLeadMin !== null ? `${fmt2(timeline.ageLeadMin)} 分` : '—'}
            </span>
            <span className="st-fi-kv-sub">
              {!timeBlocked
                ? `${selfZh} ${formatMmSs(timeline.aimpSec, 0)} 抵帝 · ${oppZh} ${formatMmSs(timeline.dimpSec, 0)} 抵帝`
                : '请先修正抵帝时刻输入'}
            </span>
          </div>
          <div className={`st-fi-kpi-card ${!timeBlocked && !swBlocked && !routeBlocked && timeline.windowExpired ? 'is-warn' : access.hasBbc && !timeBlocked && !swBlocked && !routeBlocked && route.status === 'known' ? 'is-primary' : ''}`}>
            <span className="st-fi-kv-label">抵墙后有效推进</span>
            <span className="st-fi-kpi-val num nw">
              {access.hasBbc && !timeBlocked && !swBlocked && !routeBlocked && timeline.effectivePushMin !== null
                ? `${fmt2(timeline.effectivePushMin)} 分`
                : '—'}
            </span>
            <span className="st-fi-kv-sub">
              {!access.hasBbc
                ? `${selfZh}无法训练手推炮，仅保留时代领先`
                : routeBlocked
                  ? '请先修正推进距离或攻方位置'
                  : timeBlocked || swBlocked
                    ? '请先修正时刻或厂数'
                    : timeline.windowExpired
                      ? '抵墙时对手已抵帝，领先已消失'
                      : route.status !== 'known'
                        ? '等待本档推进距离样本'
                        : `首炮到墙 ${formatMmSs(timeline.arriveWallSec!, 1)}（射程可提前约 ${fmt1(timeline.rangeEarlyFireSec)} 秒起射）`}
            </span>
          </div>
        </div>

        <div className="st-fi-timeline" aria-label="五节点推进时间轴">
          <div className="st-fi-node">
            <span className="st-fi-node-title">1 · 攻方抵帝</span>
            <span className="st-fi-node-time num nw">{!timeBlocked ? formatMmSs(timeline.aimpSec, 0) : '—'}</span>
            <span className="st-fi-node-sub">{selfZh}升帝完成</span>
          </div>
          <div className="st-fi-node">
            <span className="st-fi-node-title">2 · 化学就绪</span>
            <span className="st-fi-node-time num nw">{!timeBlocked ? formatMmSs(timeline.chemReadySec, 0) : '—'}</span>
            <span className="st-fi-node-sub">
              {chem.isFree
                ? <>免费免研 · 等待 <span className="num nw">0 秒</span></>
                : chem.unlockAge <= 3
                  ? <>城堡先研 · 等待 <span className="num nw">0 秒</span></>
                  : <>抵帝后等 <span className="num nw">{fmt1(chem.waitAfterImpSec)} 秒</span></>}
            </span>
          </div>
          <div className="st-fi-node">
            <span className="st-fi-node-title">3 · 首炮出营</span>
            <span className="st-fi-node-time num nw">
              {access.hasBbc && !timeBlocked && timeline.firstBbcOutSec !== null ? formatMmSs(timeline.firstBbcOutSec, 1) : '—'}
            </span>
            <span className="st-fi-node-sub">
              {!access.hasHc
                ? '火枪不可训'
                : timeBlocked
                  ? '请修正抵帝时刻'
                  : preBlocked
                    ? '请修正预攒参数'
                    : timeline.firstHcOutSec !== null
                      ? (timeline.firstHcReadyAtImp
                          ? <>首火枪抵帝已就绪（等待 <span className="num nw">0 秒</span>）</>
                          : <>首火枪 <span className="num nw">{formatMmSs(timeline.firstHcOutSec, 1)}</span></>)
                      : '—'}
            </span>
          </div>
          <div className="st-fi-node">
            <span className="st-fi-node-title">4 · 首炮到墙</span>
            <span className="st-fi-node-time num nw">
              {access.hasBbc && !timeBlocked && !swBlocked && !routeBlocked && timeline.arriveWallSec !== null ? formatMmSs(timeline.arriveWallSec, 1) : '—'}
            </span>
            <span className="st-fi-node-sub">
              {routeBlocked
                ? '推进距离或位置无效'
                : access.hasBbc && !timeBlocked && !swBlocked && timeline.secondBbcArriveWallSec !== null
                  ? `第 2 门炮 ${formatMmSs(timeline.secondBbcArriveWallSec, 1)}（${state.sw >= 2 ? '双厂同时开造' : '单厂顺序训练'}）`
                  : `${route.label} ${route.selectedTiles !== null ? `${fmt2(route.selectedTiles)} 格` : '读取中'}`}
            </span>
          </div>
          <div className="st-fi-sep-dashed" aria-hidden="true" />
          <div className="st-fi-node is-breach">
            <span className="st-fi-node-title">5 · 首击至拆除</span>
            <span className="st-fi-node-time num nw">
              {access.hasBbc && !siegeBlocked && siege.result.verified ? `${fmt1(siege.result.gameSeconds)} 秒` : '—'}
            </span>
            <span className="st-fi-node-sub">独立参考时长 · 不与上方时刻相加</span>
          </div>
        </div>
      </section>

      <section className="st-card" aria-labelledby="fi-cost-heading">
        <h2 id="fi-cost-heading">抢帝要付多少</h2>
        <div className="st-fi-ledger-grid">
          <div className="st-fi-kv">
            <span className="st-fi-kv-label">三时代升级合计</span>
            <span className="st-fi-kv-val num nw">{fmt0(ageUp.totalFood)} 食 + {fmt0(ageUp.totalGold)} 金</span>
            <span className="st-fi-kv-sub">
              耗时 <span className="num nw">{fmt2(ageUp.totalResearchSec)} 秒</span>
              {ageUp.savedFood > 0 || ageUp.savedGold > 0 ? ` · 省 ${fmt0(ageUp.savedFood)} 食 ${fmt0(ageUp.savedGold)} 金` : ''}
              {ageUp.savedResearchSec > 0.5 ? ` · 快 ${fmt2(ageUp.savedResearchSec)} 秒` : ''}
            </span>
          </div>
          <div className="st-fi-kv">
            <span className="st-fi-kv-label">常规前置木税</span>
            <span className="st-fi-kv-val num nw">{fmt0(prereqWood.effectiveWood)} 木</span>
            <span className="st-fi-kv-sub">
              {prereqWood.savedWood > 0 ? `较基准 ${fmt0(prereqWood.baseWood)} 木省 ${fmt0(prereqWood.savedWood)} 木` : `标准 8 座前置（含兵营与靶场）`}
            </span>
          </div>
          <div className="st-fi-kv">
            <span className="st-fi-kv-label">化学价格与等待</span>
            <span className="st-fi-kv-val num nw">{chem.isFree ? '免费' : fmtCost(chem.cost, '免费')}</span>
            <span className="st-fi-kv-sub">
              {chem.isFree ? <>抵帝后等待 <span className="num nw">0.0 秒</span></> : chem.unlockAge <= 3 ? <>城堡时代可先研 · 抵帝等待 <span className="num nw">0.0 秒</span></> : <>抵帝后需等待 <span className="num nw">{fmt1(chem.waitAfterImpSec)} 秒</span></>}
            </span>
          </div>
          <div className="st-fi-kv">
            <span className="st-fi-kv-label">凑金工作量（升帝+化学+首炮）</span>
            <span className="st-fi-kv-val num nw">
              {chem.goldVillagerMinutes !== null ? `${fmt2(chem.goldVillagerMinutes)} 农分` : '—'}
            </span>
            <span className="st-fi-kv-sub">
              实需 <span className="num nw">{fmt0(chem.requiredGold)} 金</span> · 金速 <span className="num nw">{fmt2(chem.goldRatePerMin)} 金/分</span>
            </span>
          </div>
        </div>
        {prereqWood.disclosure && <p className="st-note-warn" style={{ marginTop: 10 }}>{prereqWood.disclosure}</p>}
      </section>

      <section className="st-card" aria-labelledby="fi-army-heading">
        <h2 id="fi-army-heading">抵帝后 <span className="num nw">{state.post}</span> 分钟 · 出营与村民差</h2>

        {access.hasHc && !access.hasBbc && (
          <p className="st-note-info" style={{ marginBottom: 10 }}>{selfZh}无法训练手推炮，保留火枪手账。</p>
        )}

        <div className="st-fi-ledger-grid">
          <div className="st-fi-kv">
            <span className="st-fi-kv-label">抵帝后成型兵力</span>
            <span className="st-fi-kv-val num nw">
              {!postBlocked
                ? [
                    !access.hasHc ? '火枪不可训' : arBlocked ? '靶场无效' : preBlocked ? '预攒无效' : `${timeline.hcTotalCount} 火枪`,
                    !access.hasBbc ? '炮不可训' : swBlocked ? '攻城厂无效' : `${timeline.bbcTotalCount} 炮`,
                  ].join(' + ')
                : '—'}
            </span>
            <span className="st-fi-kv-sub">
              {preBlocked
                ? '预攒参数无效，已暂停火枪产出'
                : civ === 'Bohemians' && state.pre && access.hasHc && !arBlocked && !postBlocked
                  ? `预攒 ${timeline.hcPreBuiltCount} + 抵帝后新增 ${timeline.hcAfterImpAddedCount}（关预攒仅 ${timeline.hcNoPreCompareCount} 名火枪）`
                  : access.teamSpeedApplied
                    ? `已计本文明团队加速（火枪 ${fmt1(timeline.hcCycleSec ?? 0)} 秒 / 炮 ${fmt1(timeline.bbcCycleSec ?? 0)} 秒）`
                    : '训练费用不含升级费'}
            </span>
          </div>
          <div className="st-fi-kv">
            <span className="st-fi-kv-label">成型兵力支出</span>
            <span className="st-fi-kv-val num nw">
              {dualNone ? '不适用' : armyBlocked ? '—' : fmtCost(timeline.armyCost, '0 资源')}
            </span>
            {armyBlocked && !dualNone && (
              <span className="st-fi-kv-sub">请修正靶场、攻城厂、观察时长或预攒参数</span>
            )}
            {!armyBlocked && timeline.armyNoPreCost && (
              <span className="st-fi-kv-sub">关预攒对照支出：<span className="num nw">{fmtCost(timeline.armyNoPreCost, '0 资源')}</span></span>
            )}
          </div>
          <div className="st-fi-kv">
            <span className="st-fi-kv-label">抵帝瞬间村民差（{selfZh} 对 {oppZh}）</span>
            <span className="st-fi-kv-val num nw">
              {!timeBlocked && !dtcsBlocked ? `${deficit.atkAtImp} 对 ${deficit.defAtImp}（${fmtSigned(deficit.diffAtImp)} 民）` : '—'}
            </span>
            <span className="st-fi-kv-sub">
              {!timeBlocked && !dtcsBlocked ? `等效伐木差约 ${fmtSigned(deficit.woodPerMinAtImp)} 木/分` : '请修正时刻或中心数'}
            </span>
          </div>
          <div className="st-fi-kv">
            <span className="st-fi-kv-label">观察点村民差（{formatMmSs(deficit.evalSec, 0)}）</span>
            <span className="st-fi-kv-val num nw">
              {!timeBlocked && !dtcsBlocked && !postBlocked ? `${deficit.atkAtEval} 对 ${deficit.defAtEval}（${fmtSigned(deficit.diffAtEval)} 民）` : '—'}
            </span>
            <span className="st-fi-kv-sub">
              {!timeBlocked && !dtcsBlocked && !postBlocked ? `等效伐木差约 ${fmtSigned(deficit.woodPerMinAtEval)} 木/分` : '请修正时刻、中心数或观察时长'}
            </span>
          </div>
        </div>

        <button
          type="button"
          className="st-disclosure-btn"
          style={{ marginTop: 10 }}
          aria-expanded={assumptionsOpen}
          onClick={() => setAssumptionsOpen((v) => !v)}
        >
          <span>查看村民与采集假设</span>
          <Icon name={assumptionsOpen ? 'chevron-up' : 'chevron-down'} className="ic" />
        </button>
        {assumptionsOpen && (
          <div className="st-disclosure-body" style={{ marginTop: 8 }}>
            <p className="st-muted-xs">
              固定数据：单人城镇中心建造 {deficit.tcBuildSingleSec} 秒，采木等效速率 {fmt2(deficit.woodRatePerMin)} 木/分（双刃斧/伐木与手推车基准）。
              仅为全转伐木等效速率，不与食金石叠加。
            </p>
            <p className="st-muted-xs">
              情景假设：守方按 26 民点封建、封建 2 民点城堡（标准抵城 {formatMmSs(deficit.def.castleSec, 0)}）；每座增开中心由 4 民协作建造（{fmt1(deficit.tcBuildFourBuildersSec)} 秒），
              起训时刻：{deficit.def.tcOnlineSecs.slice(1).map((t, i) => `第 ${i + 2} 座 ${formatMmSs(t, 0)}`).join(' · ')}；仅主中心扣除时代研究窗口。
            </p>
            <p className="st-muted-xs">
              孟加拉按跨时代瞬间已建成中心数 × 2 一次性赠民（守方抵帝/观察点累计 +{deficit.def.bengaliBonusAtImp}/+{deficit.def.bengaliBonusAtEval} 民）；不估魏经科赠民、农田续种与空闲折损。
            </p>
          </div>
        )}
      </section>

      <section className="st-card" aria-labelledby="fi-siege-heading">
        <h2 id="fi-siege-heading">齐射与安全射程</h2>
        {!access.hasBbc ? (
          <p className="st-note-info">当前文明无手推炮，暂停齐射与射程对照。</p>
        ) : (
          <>
            <div className="st-fi-ledger-grid">
              <div className="st-fi-kv">
                <span className="st-fi-kv-label">{siege.count} 门{siegeUnitLabel} 打 {targetLabel}</span>
                <span className="st-fi-kv-val num nw">
                  {!siegeBlocked && siege.result.verified ? `${fmt1(siege.result.gameSeconds)} 秒（${siege.result.hits} 轮）` : '—'}
                </span>
                <span className="st-fi-kv-sub">
                  {!siegeBlocked && siege.result.verified ? `单发 ${fmt0(siege.result.damage)} 伤 · 首击为 0 秒，不含等待、行军与维修。` : '请修正攻城参数'}
                </span>
              </div>
              <div className="st-fi-kv">
                <span className="st-fi-kv-label">炮射程对城堡</span>
                <span className="st-fi-kv-val num nw">{!gartBlocked ? `${rangeDiff.cannonEffectiveRange} 格` : '—'}</span>
                <span className="st-fi-kv-sub">
                  {!gartBlocked
                    ? `对城堡时代城堡（10 格）：${rangeDiff.diffVsCastleCastle >= 0 ? `+${rangeDiff.diffVsCastleCastle}` : rangeDiff.diffVsCastleCastle} 格 · 对帝王城堡（11 格）：${rangeDiff.diffVsCastleImp >= 0 ? `+${rangeDiff.diffVsCastleImp}` : rangeDiff.diffVsCastleImp} 格`
                    : '火炮术冲突，已暂停射程对照'}
                </span>
              </div>
            </div>
            <div className={`st-fi-range-box${monkDiffBad ? ' is-bad' : monkDiffWarn ? ' is-warn' : ''}`}>
              <strong>
                {rangeDiff.oppHasRedemption
                  ? `${oppZh}救赎僧侣（上限）：城堡 ${rangeDiff.monkCastleRange} 格 / 帝王 ${rangeDiff.monkImpRange} 格`
                  : `${oppZh}：无救赎`}
              </strong>
              <span>{rangeDiff.monkWarning}</span>
            </div>
          </>
        )}
      </section>

      <section className="st-card" aria-labelledby="fi-counter-heading">
        <h2 id="fi-counter-heading">{oppZh}能怎样反制</h2>
        <ul className="st-fi-counter-list">
          {counters.map((c) => (
            <li key={c.label} className="st-fi-counter-item">
              <strong>{c.label}</strong>
              <span className="st-muted-xs">{c.detail}</span>
            </li>
          ))}
        </ul>

        <h3 style={{ marginTop: 14 }}>典型战局 · 甲方结果 · 10 局样本</h3>
        <div className="st-fi-duel-grid">
          {FAST_IMPERIAL_DUEL_SCENARIOS.map((sc) => {
            const hrefA = sc.buildHrefA(core, trees);
            const altHref = sc.altBuildHref ? sc.altBuildHref() : null;
            const isMatch = matchedScenarioIds.has(sc.id);
            const isSelected = state.ctr === sc.id;
            return (
              <article key={sc.id} className={`st-fi-duel-card${isMatch ? ' is-match' : ''}${isSelected ? ' is-selected' : ''}`}>
                <div className="st-route-head">
                  <strong>{sc.id}. {sc.title}</strong>
                  <button
                    type="button"
                    className="st-mini-btn"
                    aria-pressed={isSelected}
                    onClick={() => onSelectCtr(isSelected ? null : sc.id)}
                  >
                    {isSelected ? '取消聚焦' : '聚焦此局'}
                  </button>
                </div>
                <p className="st-muted-xs">{sc.sideLabelA} 对 {sc.sideLabelB} · {sc.techSummary} · {sc.costNote}</p>
                <div className="st-fi-duel-samples">
                  <div className="st-fi-sample-cell">
                    <span className="st-fi-kv-label">{sc.id === 6 ? '护炮 · 默认单局' : '默认单局'}</span>
                    <strong className="num">{sc.singleSeedResult}</strong>
                  </div>
                  <div className="st-fi-sample-cell">
                    <span className="st-fi-kv-label">另跑 10 局蒙特卡洛</span>
                    <strong className="num">{sc.batch10Result}</strong>
                  </div>
                </div>
                {sc.altLabel && (
                  <p className="st-muted-xs">
                    对照（{sc.altLabel}）：单局 {sc.altSingleSeedResult} · 十局 {sc.altBatch10Result}
                  </p>
                )}
                <div className="st-fi-duel-actions">
                  {hrefA ? (
                    <Link className="st-fi-duel-link" to={hrefA}>
                      <Icon name="swords" className="ic" />
                      <span>{sc.id === 6 ? '复算护炮 2D' : '带入单位 PK'}</span>
                    </Link>
                  ) : (
                    <span className="st-muted-xs">当前组合无法完整带入单位 PK。</span>
                  )}
                  {sc.altLabel && altHref && (
                    <Link className="st-fi-duel-link" to={altHref}>
                      <Icon name="swords" className="ic" />
                      <span>复算无前排 2D</span>
                    </Link>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </>
  );
}
