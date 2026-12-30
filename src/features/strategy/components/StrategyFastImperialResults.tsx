/** 竞技场直帝专题结论先行结果区（结论 Hero + 抵帝甘特 + step-after 安全金曲线 + 三组账本，issue 2681）。 */
import { useMemo, type ReactNode } from 'react';
import { civByEn, type Core } from '../../../data';
import {
  formatMmSs,
  type FastImperialAccess,
  type FastImperialAgeUpLedger,
  type FastImperialChemGoldLedger,
  type FastImperialGoldExposureSnapshot,
  type FastImperialPrereqWoodLedger,
  type FastImperialRangeDiffLedger,
  type FastImperialRouteSnapshot,
  type FastImperialSiegeLedger,
  type FastImperialState,
  type FastImperialTimelineLedger,
} from '../../../domain/strategyArenaFastImperial';
import {
  buildFastImperialGoldCurve,
  type FastImperialSelfVillagerRef,
  type FastImperialWallGoldLedger,
} from '../../../domain/strategyArenaFastImperialEco';
import type { Cost } from '../../../domain/types';
import { StrategyTimelineChart } from './StrategyTimelineChart';

export interface StrategyFastImperialResultsProps {
  readonly core: Core;
  readonly civ: string;
  readonly state: FastImperialState;
  readonly access: FastImperialAccess;
  readonly ageUp: FastImperialAgeUpLedger;
  readonly prereqWood: FastImperialPrereqWoodLedger;
  readonly chem: FastImperialChemGoldLedger;
  readonly route: FastImperialRouteSnapshot;
  readonly goldExp: FastImperialGoldExposureSnapshot | null;
  readonly timeline: FastImperialTimelineLedger;
  readonly wallGold: FastImperialWallGoldLedger;
  readonly selfVil: FastImperialSelfVillagerRef;
  readonly rangeDiff: FastImperialRangeDiffLedger;
  readonly siege: FastImperialSiegeLedger;
  readonly invalidParams: ReadonlySet<string>;
}

const fmt0 = (n: number) => Math.round(n).toLocaleString('zh-CN');
const fmt1 = (n: number) => n.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fmt2 = (n: number) => n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtDiff = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '0');
const nw = (v: ReactNode) => <span className="num nw">{v}</span>;
const kvCard = (label: string, val: ReactNode, sub: ReactNode) => (
  <div className="st-fi-kv">
    <span className="st-fi-kv-label">{label}</span>
    <span className="st-fi-kv-val num nw">{val}</span>
    <span className="st-fi-kv-sub">{sub}</span>
  </div>
);

function fmtCost(cost: Cost | null, zeroLabel = '0 资源'): string {
  if (!cost) return '—';
  const parts: string[] = [];
  if (cost.Food) parts.push(`${fmt0(cost.Food)} 食`);
  if (cost.Wood) parts.push(`${fmt0(cost.Wood)} 木`);
  if (cost.Gold) parts.push(`${fmt0(cost.Gold)} 金`);
  if (cost.Stone) parts.push(`${fmt0(cost.Stone)} 石`);
  return parts.length ? parts.join(' + ') : zeroLabel;
}

const STATUS_LABEL = { safe: '安全', tie: '同距红线', danger: '短距危险' } as const;
const GOLD_BADGE = { under: '未超次金', exact: '次金刚好用完', over: '已超次金', deficit: '已超墙内金' } as const;

export function StrategyFastImperialResults({
  core, civ, state, access, ageUp, prereqWood, chem, route, goldExp, timeline, wallGold, selfVil, rangeDiff, siege, invalidParams,
}: StrategyFastImperialResultsProps) {
  const selfZh = civByEn(civ)?.zh ?? civ;
  const timeBlocked = invalidParams.has('aimp');
  const postBlocked = invalidParams.has('post');
  const arBlocked = invalidParams.has('ar');
  const swBlocked = invalidParams.has('sw');
  const preBlocked = civ === 'Bohemians' && invalidParams.has('pre');
  const routeBlocked = invalidParams.has('dtier') || invalidParams.has('drole');
  const siegeBlocked = invalidParams.has('gtgt') || invalidParams.has('gsu') || invalidParams.has('gsn') || invalidParams.has('se');
  const gartBlocked = invalidParams.has('gart');
  const armyBlocked = postBlocked || (access.hasHc && (arBlocked || preBlocked)) || (access.hasBbc && swBlocked);
  const dualNone = !access.hasHc && !access.hasBbc;
  const hcOnly = access.hasHc && !access.hasBbc;
  const bbcOnly = !access.hasHc && access.hasBbc;
  const isOver = wallGold.thresholdState === 'over' || wallGold.thresholdState === 'deficit';
  const targetLabel = core.buildingById[siege.targetId]?.zh ?? '目标建筑';
  const siegeUnitLabel = siege.unitId === 1709 ? '榴弹炮' : '手推炮';
  const canArrive = !timeBlocked && !swBlocked && !routeBlocked && route.status === 'known' && timeline.arriveWallSec !== null;

  const goldCurve = useMemo(() => {
    if (armyBlocked || timeBlocked) {
      return { points: [], secondaryRemainThreshold: null, signedFinalBalance: null, crossedSecondaryAtSec: null };
    }
    return buildFastImperialGoldCurve({ civ, core, state, ageUp, chem, timeline, access, wallGold });
  }, [armyBlocked, timeBlocked, civ, core, state, ageUp, chem, timeline, access, wallGold]);

  const armyParts: string[] = [];
  if (access.hasHc) armyParts.push(arBlocked || preBlocked ? '火枪待修正' : `${timeline.hcTotalCount} 火枪`);
  if (access.hasBbc) armyParts.push(swBlocked ? '炮待修正' : `${timeline.bbcTotalCount} 炮`);
  const signedRem = goldCurve.signedFinalBalance ?? (wallGold.insideGold !== null && wallGold.totalUsedGold !== null ? wallGold.insideGold - wallGold.totalUsedGold : null);

  const chemWaitSub = dualNone ? '非火药直帝变体'
    : chem.isFree ? <>免费免研 · 等 {nw('0 秒')}</>
      : chem.unlockAge <= 3 ? <>城堡先研 · 等 {nw('0 秒')}</>
        : <>抵帝后等 {nw(`${fmt1(chem.waitAfterImpSec)} 秒`)}</>;

  const nodes: readonly { t: string; v: string; s: ReactNode; breach?: boolean }[] = [
    { t: '1 · 抵帝完成', v: timeBlocked ? '—' : formatMmSs(timeline.aimpSec, 0), s: `${selfZh}升帝完成` },
    { t: '2 · 化学就绪', v: dualNone ? '不适用' : timeBlocked ? '—' : formatMmSs(timeline.chemReadySec, 0), s: chemWaitSub },
    {
      t: '3 · 首兵出营',
      v: dualNone ? '不适用' : timeBlocked ? '—' : bbcOnly ? (timeline.firstBbcOutSec !== null ? formatMmSs(timeline.firstBbcOutSec, 1) : '—') : (preBlocked ? '—' : timeline.firstHcOutSec !== null ? formatMmSs(timeline.firstHcOutSec, 1) : '—'),
      s: dualNone ? '无火枪与手推炮' : bbcOnly ? `${selfZh}仅手推炮` : hcOnly ? '首名火枪出营' : preBlocked ? '请修正预攒参数' : <>{timeline.firstHcReadyAtImp ? '预攒就绪 · ' : ''}首炮 {nw(!timeBlocked && timeline.firstBbcOutSec !== null ? formatMmSs(timeline.firstBbcOutSec, 1) : '—')}</>,
    },
    {
      t: '4 · 首炮到墙',
      v: !access.hasBbc ? '不适用' : canArrive ? formatMmSs(timeline.arriveWallSec!, 1) : '—',
      s: !access.hasBbc ? '无手推炮' : routeBlocked ? '距离或位置无效' : route.status !== 'known' ? '样本不足' : canArrive && timeline.secondBbcArriveWallSec !== null ? <>第 2 门 {nw(formatMmSs(timeline.secondBbcArriveWallSec, 1))}（{state.sw >= 2 ? '双厂并行' : '单厂顺序'}）</> : <>{route.label} {nw(`${fmt2(route.selectedTiles!)} 格`)}</>,
    },
    { t: '5 · 首击至拆除', v: !access.hasBbc ? '不适用' : !siegeBlocked && siege.result.verified ? `${fmt1(siege.result.gameSeconds)} 秒` : '—', s: `${targetLabel} · 独立计时`, breach: true },
  ];

  const goldTag = wallGold.thresholdState && (
    <span className={`st-fi-tag${isOver ? ' is-over' : ''}`}>{GOLD_BADGE[wallGold.thresholdState]}</span>
  );

  return (
    <>
      {/* 结论先行 Hero */}
      <section className="st-answer-hero" aria-labelledby="fi-window-heading">
        <p id="fi-window-heading" className="st-answer-kicker">{selfZh} · 直帝火药推进</p>
        {dualNone ? (
          <>
            <p className="st-answer-headline">无手推炮，首炮到墙不适用</p>
            <p className="st-answer-sub">也无火枪手，仅列升代和前置投入。三时代升代 {nw(`${fmt0(ageUp.totalFood)} 食 + ${fmt0(ageUp.totalGold)} 金`)}。</p>
          </>
        ) : hcOnly ? (
          <>
            <p className="st-answer-headline">无手推炮，首炮到墙不适用</p>
            <p className="st-answer-sub">
              首名火枪出营 {nw(timeBlocked || preBlocked || timeline.firstHcOutSec === null ? '—' : formatMmSs(timeline.firstHcOutSec, 1))}，仅保留火枪与经济账。
            </p>
          </>
        ) : (
          <>
            <p className="st-answer-headline">
              首炮 <span className="st-answer-em num nw">{canArrive ? formatMmSs(timeline.arriveWallSec!, 1) : '—'}</span> 到墙
            </p>
            <p className="st-answer-sub">
              {canArrive ? (
                <>
                  抵帝后 {nw(`${fmt1(timeline.totalPrepAndMarchSec!)} 秒`)}
                  {timeline.secondBbcArriveWallSec !== null && <> · 次炮 {nw(formatMmSs(timeline.secondBbcArriveWallSec, 1))} 到墙</>}
                </>
              ) : timeBlocked ? '请先修正抵帝时刻。' : routeBlocked ? '请先修正推进距离或团战位置。' : swBlocked ? '请先修正攻城厂座数。' : '缺少可通行距离，暂不估算到墙时刻。'}
            </p>
          </>
        )}

        <div className="st-answer-kpis">
          <div className="st-answer-kpi">
            <span className="st-answer-kpi-label">墙内余额</span>
            <strong className="st-answer-kpi-val num nw">
              {signedRem !== null ? (signedRem < 0 ? `−${fmt0(Math.abs(signedRem))} 金` : `${fmt0(signedRem)} 金`) : '—'}
            </strong>
            <span className="st-answer-kpi-sub">
              {wallGold.totalUsedGold !== null ? <>已用 {nw(`${fmt0(wallGold.totalUsedGold)} 金`)} {goldTag}</> : '待修正条件'}
            </span>
          </div>
          <div className="st-answer-kpi">
            <span className="st-answer-kpi-label">满载续航</span>
            <strong className="st-answer-kpi-val num nw">
              {dualNone ? '不适用' : wallGold.sustainMin !== null ? `${fmt1(wallGold.sustainMin)} 分` : wallGold.deficitGold > 0 ? '已透支' : '—'}
            </strong>
            <span className="st-answer-kpi-sub">
              {wallGold.fullLoadGoldPerMin !== null ? <>满载 {nw(`${fmt1(wallGold.fullLoadGoldPerMin)} 金/分`)}</> : '无火药队列'}
            </span>
          </div>
          <div className="st-answer-kpi">
            <span className="st-answer-kpi-label">抵帝 + {nw(state.post)} 分成型</span>
            <strong className="st-answer-kpi-val num nw">{dualNone ? '无火药队列' : armyBlocked ? '—' : armyParts.join(' + ')}</strong>
            <span className="st-answer-kpi-sub">出兵越早，前期用金越多。</span>
          </div>
        </div>
      </section>

      {/* 抵帝后的推进节奏 */}
      <section className="st-card" aria-label="抵帝后的推进节奏">
        <h2>抵帝后的推进节奏</h2>
        <div className="st-fi-timeline" aria-label="五节点推进时间轴">
          {nodes.map((nd) => (
            <div key={nd.t} style={nd.breach ? { display: 'contents' } : undefined}>
              {nd.breach && <div className="st-fi-sep-dashed" aria-hidden="true" />}
              <div className={`st-fi-node${nd.breach ? ' is-breach' : ''}`}>
                <span className="st-fi-node-title">{nd.t}</span>
                <span className="st-fi-node-time num nw">{nd.v}</span>
                <span className="st-fi-node-sub">{nd.s}</span>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 纯 SVG step-after 墙内安全金阶梯曲线 */}
      {!dualNone && (
        <StrategyTimelineChart
          id="fi-gold-curve-chart"
          title="墙内安全金余额"
          subtitle="仅核算黄金，不含食物和木材供给。"
          yUnitLabel="金"
          xOriginLabel="抵帝完成"
          interpolation="step-after"
          readOnly
          points={goldCurve.points}
          selectedX={Math.max(0, state.post * 60)}
          selectedPointId="end"
          thresholds={
            goldCurve.secondaryRemainThreshold !== null
              ? [{
                  id: 'sec-gold-line',
                  y: goldCurve.secondaryRemainThreshold,
                  label: `次金用尽 · 余 ${fmt0(goldCurve.secondaryRemainThreshold)} 金`,
                  tone: 'warn',
                }]
              : []
          }
          emptyState={
            goldCurve.points.length === 0
              ? { reason: '请先修正观察时长、建筑数或预攒参数后再查看余额曲线。' }
              : null
          }
        />
      )}

      {/* 抢帝成本与出兵账本 */}
      <section className="st-card" aria-labelledby="fi-cost-heading">
        <h2 id="fi-cost-heading">抢帝要付多少</h2>
        <div className="st-fi-ledger-grid">
          {kvCard(
            '升封建 / 升城堡 / 升帝王',
            `${fmt0(ageUp.totalFood)} 食 + ${fmt0(ageUp.totalGold)} 金`,
            <>封 {nw(`${fmt0(ageUp.feudal.food)} 食`)} · 城 {nw(`${fmt0(ageUp.castle.food)} 食 ${fmt0(ageUp.castle.gold)} 金`)} · 帝 {nw(`${fmt0(ageUp.imperial.food)} 食 ${fmt0(ageUp.imperial.gold)} 金`)}<br />耗时 {nw(`${fmt2(ageUp.totalResearchSec)} 秒`)}{(ageUp.savedFood > 0 || ageUp.savedGold > 0) && <> · 省 {nw(`${fmt0(ageUp.savedFood)} 食 ${fmt0(ageUp.savedGold)} 金`)}</>}</>,
          )}
          {kvCard('常规前置木税', `${fmt0(prereqWood.effectiveWood)} 木`, prereqWood.savedWood > 0 ? <>较基准 {nw(`${fmt0(prereqWood.baseWood)} 木`)}省 {nw(`${fmt0(prereqWood.savedWood)} 木`)}</> : '标准前置建筑木费')}
          {kvCard('化学价格与等待', dualNone ? '不适用' : chem.isFree ? '免费' : fmtCost(chem.cost, '免费'), dualNone ? '无火药队列' : chemWaitSub)}
          {kvCard('采金工作量', chem.goldVillagerMinutes !== null ? `${fmt2(chem.goldVillagerMinutes)} 农分` : '—', <>凑齐 {nw(`${fmt0(chem.requiredGold)} 金`)}（金速 {nw(`${fmt2(chem.goldRatePerMin)} 金/分`)}）</>)}
        </div>
        {prereqWood.disclosure && <p className="st-note-warn st-fi-mt">{prereqWood.disclosure}</p>}
        {isOver && goldExp && (
          <p className="st-note-warn st-fi-mt">
            累计用金已超墙内次金（3,200 金）。主金朝前占比 {nw(`${fmt1(goldExp.forwardPct)}%`)}，受压时仅靠次金不足以撑完本段推进。
          </p>
        )}
        <div className="st-fi-kv st-fi-mt">
          <div className="st-fi-row">
            <strong>单城镇中心村民参考</strong>
            <span className="num nw">{timeBlocked ? '—' : `抵帝 ${selfVil.atkAtImp} 人`}{!timeBlocked && !postBlocked && `${'\u3000'}${formatMmSs(selfVil.evalSec, 0)} 时 ${selfVil.atkAtEval} 人`}</span>
          </div>
          <span className="st-fi-kv-sub">仅升代时停训，不计空转和损失。{selfVil.hasWeiNote && '（不估魏经科赠民）'}</span>
        </div>
      </section>

      {/* 齐射与威胁射程 */}
      <section className="st-card" aria-labelledby="fi-siege-heading">
        <h2 id="fi-siege-heading">齐射拆建筑与通用威胁射程标尺</h2>
        {!access.hasBbc ? <p className="st-note-info">没有手推炮，齐射与射程对照不适用。</p> : (
          <>
            <div className="st-table-wrap">
              <table className="st-table">
                <caption>{siege.count} 门{siegeUnitLabel} 对通用城堡时代标准建筑</caption>
                <thead><tr><th scope="col">通用目标</th><th scope="col">单发伤害</th><th scope="col">轮数</th><th scope="col">理想用时</th></tr></thead>
                <tbody>
                  {siege.allTargets.map((row) => (
                    <tr key={row.targetId} className={row.targetId === siege.targetId ? 'is-selected' : undefined}>
                      <th scope="row">{row.label}</th>
                      <td className="num nw">{!siegeBlocked && row.result.verified ? fmt0(row.result.damage) : '—'}</td>
                      <td className="num nw">{!siegeBlocked && row.result.verified ? `${row.result.hits} 轮` : '—'}</td>
                      <td className="num nw">{!siegeBlocked && row.result.verified ? `${fmt1(row.result.gameSeconds)} 秒` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <h3 className="st-fi-mt">通用威胁射程 · 当前炮射程 {nw(gartBlocked ? '—' : `${rangeDiff.cannonEffectiveRange} 格`)}</h3>
            <div className="st-table-wrap">
              <table className="st-table">
                <thead><tr><th scope="col">防线刻度</th><th scope="col">射程</th><th scope="col">差值</th><th scope="col">状态</th></tr></thead>
                <tbody>
                  {rangeDiff.threats.map((th) => (
                    <tr key={th.id} className={th.isException ? 'st-fi-ex' : undefined}>
                      <th scope="row">{th.isException ? `└ ${th.label}` : th.label}</th>
                      <td className="num nw">{th.range} 格</td>
                      <td className={`num nw st-fi-${th.status}`}>{gartBlocked ? '—' : `${fmtDiff(th.diff)} 格`}</td>
                      <td className={`nw st-fi-${th.status}`}>{gartBlocked ? '—' : STATUS_LABEL[th.status]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </>
  );
}
