/** 竞技场直帝专题纯单方结果区（双 Hero、5 节点轴、3 组账本：抢帝成本、出兵与墙内金账、通用齐射与 4 档射程标尺，issue 2661）。 */
import type { ReactNode } from 'react';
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
import type { FastImperialSelfVillagerRef, FastImperialWallGoldLedger } from '../../../domain/strategyArenaFastImperialEco';
import type { Cost } from '../../../domain/types';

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

  const hero1Label = dualNone ? '三时代升代门槛' : hcOnly ? '首名火枪出营时刻' : '首门炮抵敌墙';
  const hero1Value = dualNone
    ? `${fmt0(ageUp.totalFood)} 食 + ${fmt0(ageUp.totalGold)} 金`
    : hcOnly
      ? (timeBlocked || preBlocked || timeline.firstHcOutSec === null ? '—' : formatMmSs(timeline.firstHcOutSec, 1))
      : (canArrive ? formatMmSs(timeline.arriveWallSec!, 1) : '—');

  const armyParts: string[] = [];
  if (access.hasHc) armyParts.push(arBlocked || preBlocked ? '火枪待修正' : `${timeline.hcTotalCount} 火枪`);
  if (access.hasBbc) armyParts.push(swBlocked ? '炮待修正' : `${timeline.bbcTotalCount} 炮`);
  const hero2Value = dualNone ? (wallGold.usedPct !== null ? `${fmt1(wallGold.usedPct)}%` : '—') : armyBlocked ? '—' : armyParts.join(' + ');
  const noPreTotalGold = timeline.armyNoPreCost ? wallGold.ageUpGold + wallGold.chemGold + (timeline.armyNoPreCost.Gold ?? 0) : null;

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
      <section className="st-card" aria-labelledby="fi-window-heading">
        <h2 id="fi-window-heading">直帝火药推进</h2>
        <div className="st-fi-dual-kpi">
          <div className={`st-fi-kpi-card${!dualNone && !hcOnly && canArrive ? ' is-primary' : ''}`}>
            <span className="st-fi-kv-label">{hero1Label}</span>
            <span className="st-fi-kpi-val num nw">{hero1Value}</span>
            <span className="st-fi-kv-sub">
              {dualNone ? (
                <>非火药直帝变体，无火枪手和手推炮。耗时 {nw(`${fmt2(ageUp.totalResearchSec)} 秒`)}{(ageUp.savedFood > 0 || ageUp.savedGold > 0) && <> · 省 {nw(`${fmt0(ageUp.savedFood)} 食 ${fmt0(ageUp.savedGold)} 金`)}</>}{ageUp.savedResearchSec > 0.5 && <> · 快 {nw(`${fmt2(ageUp.savedResearchSec)} 秒`)}</>}</>
              ) : hcOnly ? '没有手推炮，不推算到墙时间。'
                : timeBlocked ? '请先修正抵帝时刻。'
                  : routeBlocked ? '请先修正推进距离或团战位置。'
                    : swBlocked ? '请先修正攻城厂座数。'
                      : route.status !== 'known' ? '缺少可通行距离，暂不估算到墙时刻。'
                        : <>抵帝后 {nw(`${fmt1(timeline.totalPrepAndMarchSec!)} 秒`)}{timeline.secondBbcArriveWallSec !== null && <> · 第 2 门炮 {nw(formatMmSs(timeline.secondBbcArriveWallSec, 1))}</>}<br />等化学 {nw(`${fmt1(chem.waitAfterImpSec)} 秒`)} + 训练 {nw(`${fmt1(timeline.bbcCycleSec ?? 0)} 秒`)} + 行军 {nw(`${fmt1(route.marchSec!)} 秒`)}<br />按 {nw(`${timeline.rangeEarlyFireTiles} 格`)}射程，可提前约 {nw(`${fmt1(timeline.rangeEarlyFireSec)} 秒`)}起射。</>}
            </span>
          </div>
          <div className="st-fi-kpi-card">
            <span className="st-fi-kv-label">{dualNone ? '升代用金占墙内安全金比例' : <>抵帝 + {nw(state.post)} 分成型与安全金占比</>}</span>
            <span className="st-fi-kpi-val num nw">{hero2Value}</span>
            <span className="st-fi-kv-sub">
              {wallGold.totalUsedGold === null || wallGold.insideGold === null || wallGold.usedPct === null ? '墙内安全金或兵量条件未就绪。' : (
                <>累计 {nw(`${fmt0(wallGold.totalUsedGold)} / ${fmt0(wallGold.insideGold)} 金`)} · {nw(`${fmt1(wallGold.usedPct)}%`)}{goldTag && <> · {goldTag}</>}<br />{wallGold.deficitGold > 0 ? <span className="st-fi-bad">缺口 {nw(`${fmt0(wallGold.deficitGold)} 金`)}</span> : <>剩余 {nw(`${fmt0(wallGold.remainingGold!)} 金`)}{wallGold.sustainMin !== null && <> · 满载约续 {nw(`${fmt1(wallGold.sustainMin)} 分`)}</>}</>}</>
              )}
            </span>
          </div>
        </div>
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

      <section className="st-card" aria-labelledby="fi-cost-heading">
        <h2 id="fi-cost-heading">抢帝要付多少</h2>
        <div className="st-fi-ledger-grid">
          <div className="st-fi-kv">
            <span className="st-fi-kv-label">升封建 / 升城堡 / 升帝王</span>
            <span className="st-fi-kv-val num nw">{fmt0(ageUp.totalFood)} 食 + {fmt0(ageUp.totalGold)} 金</span>
            <span className="st-fi-kv-sub">
              封 {nw(`${fmt0(ageUp.feudal.food)} 食`)} · 城 {nw(`${fmt0(ageUp.castle.food)} 食 ${fmt0(ageUp.castle.gold)} 金`)} · 帝 {nw(`${fmt0(ageUp.imperial.food)} 食 ${fmt0(ageUp.imperial.gold)} 金`)}<br />
              耗时 {nw(`${fmt2(ageUp.totalResearchSec)} 秒`)}{(ageUp.savedFood > 0 || ageUp.savedGold > 0) && <> · 省 {nw(`${fmt0(ageUp.savedFood)} 食 ${fmt0(ageUp.savedGold)} 金`)}</>}{ageUp.savedResearchSec > 0.5 && <> · 快 {nw(`${fmt2(ageUp.savedResearchSec)} 秒`)}</>}
            </span>
          </div>
          <div className="st-fi-kv">
            <span className="st-fi-kv-label">常规前置木税</span>
            <span className="st-fi-kv-val num nw">{fmt0(prereqWood.effectiveWood)} 木</span>
            <span className="st-fi-kv-sub">{prereqWood.savedWood > 0 ? <>较基准 {nw(`${fmt0(prereqWood.baseWood)} 木`)}省 {nw(`${fmt0(prereqWood.savedWood)} 木`)}</> : '标准前置建筑木费'}</span>
          </div>
          <div className="st-fi-kv">
            <span className="st-fi-kv-label">化学价格与等待</span>
            <span className="st-fi-kv-val num nw">{dualNone ? '不适用' : chem.isFree ? '免费' : fmtCost(chem.cost, '免费')}</span>
            <span className="st-fi-kv-sub">{dualNone ? '无火药队列' : chemWaitSub}</span>
          </div>
          <div className="st-fi-kv">
            <span className="st-fi-kv-label">采金工作量</span>
            <span className="st-fi-kv-val num nw">{chem.goldVillagerMinutes !== null ? `${fmt2(chem.goldVillagerMinutes)} 农分` : '—'}</span>
            <span className="st-fi-kv-sub">凑齐升帝{dualNone ? '' : '、化学'}{access.hasBbc ? '和首炮' : ''}所需的 {nw(`${fmt0(chem.requiredGold)} 金`)}，约需 {nw(`${chem.goldVillagerMinutes !== null ? fmt2(chem.goldVillagerMinutes) : '—'} 农分`)}（金速 {nw(`${fmt2(chem.goldRatePerMin)} 金/分`)}）。</span>
          </div>
        </div>
        {prereqWood.disclosure && <p className="st-note-warn st-fi-mt">{prereqWood.disclosure}</p>}
      </section>

      <section className="st-card" aria-labelledby="fi-army-heading">
        <h2 id="fi-army-heading">抵帝后 {nw(state.post)} 分 · {dualNone ? '升代金与村民参考' : '出兵与墙内金账'}</h2>
        {(bbcOnly || hcOnly) && <p className="st-note-info st-fi-mt">{bbcOnly ? `${selfZh}没有火枪手，仅计手推炮。` : '没有手推炮，仅保留火枪手账。'}</p>}
        {!dualNone && (
          <div className="st-fi-ledger-grid">
            <div className="st-fi-kv">
              <span className="st-fi-kv-label">成型兵力</span>
              <span className="st-fi-kv-val num nw">{postBlocked ? '—' : armyParts.join(' + ')}</span>
              <span className="st-fi-kv-sub">
                {preBlocked ? '预攒参数无效，已暂停火枪产出'
                  : civ === 'Bohemians' && state.pre && access.hasHc && !arBlocked && !postBlocked ? <>预攒 {nw(timeline.hcPreBuiltCount)} 火枪 + 新增 {nw(timeline.hcAfterImpAddedCount)} 火枪，连续训练只记一次。</>
                    : civ === 'Bohemians' && !state.pre && access.hasHc ? '已关闭预攒。火枪从抵帝时开始训练。'
                      : access.teamSpeedApplied ? <>已计团队火药训速（火枪 {nw(`${fmt1(timeline.hcCycleSec ?? 0)} 秒`)} / 炮 {nw(`${fmt1(timeline.bbcCycleSec ?? 0)} 秒`)}）</> : '按已出营的单位计费'}
              </span>
            </div>
            <div className="st-fi-kv">
              <span className="st-fi-kv-label">产兵支出</span>
              <span className="st-fi-kv-val num nw">{armyBlocked ? '—' : fmtCost(timeline.armyCost, '0 资源')}</span>
              <span className="st-fi-kv-sub">
                {armyBlocked ? '请修正观察时长、建筑数或预攒参数'
                  : timeline.armyNoPreCost && noPreTotalGold !== null ? <>关闭预攒为 {nw(`${timeline.hcNoPreCompareCount} 火枪 + ${timeline.bbcTotalCount} 炮`)}，累计 {nw(`${fmt0(noPreTotalGold)} 金`)}。</> : '按已出营的单位计费'}
              </span>
            </div>
          </div>
        )}
        <div className="st-fi-kv st-fi-mt">
          <div className="st-fi-row">
            <span className="st-fi-kv-label">升代 {nw(`${fmt0(wallGold.ageUpGold)} 金`)} + 化学 {nw(`${fmt0(wallGold.chemGold)} 金`)} + 产兵 {nw(wallGold.armyGold !== null ? `${fmt0(wallGold.armyGold)} 金` : '—')} = <strong>{nw(wallGold.totalUsedGold !== null ? `${fmt0(wallGold.totalUsedGold)} 金` : '—')}</strong></span>
            {goldTag}
          </div>
          {wallGold.insideGold !== null && wallGold.secondaryGold !== null && wallGold.secondaryMarkPct !== null && (
            <>
              <div className="st-fi-bar" aria-hidden="true">
                <div className={`st-fi-fill${isOver ? ' is-over' : ''}`} style={{ width: `${wallGold.barPct}%` }} />
                <div className="st-fi-mark" style={{ left: `${wallGold.secondaryMarkPct}%` }} />
              </div>
              <div className="st-fi-row">
                <span>次金界线 {nw(`${fmt0(wallGold.secondaryGold)} 金`)}</span>
                <span>{wallGold.deficitGold > 0 ? <span className="st-fi-bad">缺口 {nw(`${fmt0(wallGold.deficitGold)} 金`)}</span> : <>墙内总量 {nw(`${fmt0(wallGold.insideGold)} 金`)}</>}</span>
              </div>
            </>
          )}
          {isOver && (
            <div className="st-note-warn">
              <strong>累计用金已超墙内次金（3,200 金）。若 5,600 金的朝前主金遭压制，仅靠墙内次金不足以撑完本段推进。</strong>
              {goldExp && <span className="st-fi-kv-sub"> 主金朝前占比 {nw(`${fmt1(goldExp.forwardPct)}%`)} · 各规模样本为 {nw('25.0% 至 35.2%')}。</span>}
            </div>
          )}
          {wallGold.fullLoadGoldPerMin !== null && <span className="st-fi-kv-sub">满载每分钟消耗 {nw(`${fmt1(wallGold.fullLoadGoldPerMin)} 金`)}。仅核算黄金，不含其他开支，也不保证食物和木材充足。</span>}
          {wallGold.depositBonusPct > 0 && wallGold.insideGold !== null && wallGold.effectiveDepositGold !== null && (
            <p className="st-note-info">马里采金多交存 {nw(`${wallGold.depositBonusPct}%`)}，墙内 {nw(`${fmt0(wallGold.insideGold)} 金`)}按矿面计算，全部采完约可交存 {nw(`${fmt0(wallGold.effectiveDepositGold)} 金`)}。</p>
          )}
        </div>
        <div className="st-fi-kv st-fi-mt">
          <div className="st-fi-row">
            <strong>单城镇中心村民参考</strong>
            <span className="num nw">{timeBlocked ? '—' : `抵帝 ${selfVil.atkAtImp} 人`}{!timeBlocked && !postBlocked && `${'\u3000'}${formatMmSs(selfVil.evalSec, 0)} 时 ${selfVil.atkAtEval} 人`}</span>
          </div>
          <span className="st-fi-kv-sub">仅升代时停训，不计空转和损失。可到沙盘查看分民曲线。{selfVil.bengaliBonusAtEval > 0 && `（已计单中心跨时代赠民 +${selfVil.bengaliBonusAtEval} 人）`}{selfVil.hasWeiNote && '（不估魏经科赠民）'}</span>
        </div>
      </section>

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
            <p className="st-muted-xs st-fi-mt">按通用城堡时代建筑计算，无石工术、建筑学或文明血甲加成。首击从 {nw('0 秒')}起算，不含行军和维修。可进攻城工具自选防御文明与科技复算。</p>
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
            <p className="st-muted-xs st-fi-mt">{nw('24 国')}可研救赎与雕版。只有土耳其火炮术能让手推炮射程超过撒克逊的 {nw('13 格')}。安全仅指射程更远。</p>
          </>
        )}
      </section>
    </>
  );
}
