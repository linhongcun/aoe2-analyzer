/** 竞技场拍堡专题纯单方右侧结果区（通用墙门双卡 + P1-2 严格门控实闭门 64 + 真 0.0 秒，issue 2665）。 */
import { useSearchParams } from 'react-router-dom';
import type { Core } from '../../../data';
import type { DistanceTier } from '../../../domain/mapModelTypes';
import {
  patchArenaCastleDropQuery,
  type ArenaCastleDropLedger,
  type ArenaCastleDropState,
  type CastleDropTaskParam,
} from '../../../domain/strategyArenaCastleDrop';
import type { StrategyAge } from '../../../domain/strategyRoute';
import type { Cost, Trees } from '../../../domain/types';
import '../strategy-arena-single.css';

export interface StrategyCastleDropResultsProps {
  readonly core: Core;
  readonly trees: Trees;
  readonly civ: string;
  readonly age: StrategyAge;
  readonly ledger: ArenaCastleDropLedger;
  readonly state: ArenaCastleDropState;
  readonly blocked: boolean;
  readonly onResetTopic: () => void;
}

const fmt0 = (n: number) => Math.round(n).toLocaleString('zh-CN');
const fmt1 = (n: number) => n.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fmt2 = (n: number) => n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtSigned2 = (n: number) => (n > 0 ? `+${fmt2(n)}` : n < 0 ? `−${fmt2(Math.abs(n))}` : '0.00');
const TIER_LABEL: Readonly<Record<DistanceTier, string>> = { min: '偏近 P10', typical: '典型 P50', max: '偏远 P90' };
const TASK_RES_LABEL: Readonly<Record<CastleDropTaskParam, string>> = { wood: '木', farm: '食', gold: '金', stone: '石', none: '资源' };

function formatCostSummary(cost: Cost | null | undefined): string {
  if (!cost) return '—';
  const parts: string[] = [];
  if (cost.Food && cost.Food > 0) parts.push(`${fmt0(cost.Food)} 食`);
  if (cost.Wood && cost.Wood > 0) parts.push(`${fmt0(cost.Wood)} 木`);
  if (cost.Gold && cost.Gold > 0) parts.push(`${fmt0(cost.Gold)} 金`);
  if (cost.Stone && cost.Stone > 0) parts.push(`${fmt0(cost.Stone)} 石`);
  return parts.length ? parts.join(' / ') : '0';
}

const isValidSec = (sec: number | null | undefined): sec is number => sec !== null && sec !== undefined && Number.isFinite(sec);

export function StrategyCastleDropResults({
  core, trees, civ, age, ledger, state, blocked, onResetTopic,
}: StrategyCastleDropResultsProps) {
  const [searchParams, setSearchParams] = useSearchParams();

  if (blocked) {
    return (
      <section className="st-card st-hero-result" aria-label="拍堡时间账">
        <h2>拍堡时间账</h2>
        <div className="st-empty-box">
          <p>存在无效条件，已暂停拍堡时间账、压金覆盖与破墙计算，避免回落默认值误导。</p>
          <button type="button" className="st-btn st-btn-secondary" onClick={onResetTopic}>恢复默认条件</button>
        </div>
      </section>
    );
  }

  const fd = ledger.forwardDrop;
  const rc = ledger.rangeCoverage;
  const bw = ledger.breachWall;
  const bg = ledger.breachGate;
  const siegeTravelSec = !ledger.workshopTravelUnknown && bw.travel?.status === 'known' && bw.travel.gameSeconds
    ? bw.travel.gameSeconds[state.tier]
    : null;
  const wallSecOk = bw.breachStatus === 'supported' && isValidSec(bw.breachSeconds);
  const gateSecOk = bg.breachStatus === 'supported' && isValidSec(bg.breachSeconds);
  const gate64Ok = bg.breachStatus === 'supported' && isValidSec(ledger.breachGate64Seconds);

  return (
    <>
      <section className="st-card st-hero-result" aria-label="拍堡时间账">
        <h2>拍堡时间账</h2>
        {fd.status === 'unavailable' ? (
          <p className="st-note-warn">当前条件下无法建造城堡。</p>
        ) : (
          <>
            <div className="st-kpi-main">
              <span className="st-kpi-kicker">从出发到完工（{TIER_LABEL[state.tier]}）</span>
              <strong className="st-kpi-val num nw">{isValidSec(ledger.totalTierSeconds) ? `${fmt2(ledger.totalTierSeconds)} 秒` : '—'}</strong>
              <span className="st-kpi-sub num nw">
                跑图 {isValidSec(ledger.travelTierSeconds) ? `${fmt2(ledger.travelTierSeconds)} 秒` : '—'} · 施工 {isValidSec(fd.buildSeconds) ? `${fmt2(fd.buildSeconds)} 秒` : '—'}
              </span>
            </div>
            <div className="st-eq-grid">
              <div className="st-eq-cell">
                <span className="st-muted-xs">城堡石费 / 占墙内主石（<span className="num nw">1,750</span>）</span>
                <strong className="num nw">{fd.effectiveBuildingCost?.Stone ?? 650} 石 · {ledger.stoneSharePct !== null ? `${fmt1(ledger.stoneSharePct)}%` : '—'}</strong>
                {civ === 'Sicilians' && (
                  <span className="st-muted-xs">起始 <span className="num nw">300 石</span>（基础 <span className="num nw">200</span> + 文明 <span className="num nw">100</span>）</span>
                )}
              </div>
              <div className="st-eq-cell">
                <span className="st-muted-xs">停采工时</span>
                <strong className="num nw">{fd.totalVillagerSeconds ? `${fmt2(fd.totalVillagerSeconds[state.tier])} 人秒` : '—'}</strong>
              </div>
              <div className="st-eq-cell">
                <span className="st-muted-xs">少采{TASK_RES_LABEL[state.task]}</span>
                <strong className="num nw">{fd.totalForgone ? `${fmt2(fd.totalForgone[state.tier])} ${TASK_RES_LABEL[state.task]}` : state.task === 'none' ? '不采集' : '暂不折算'}</strong>
              </div>
            </div>
            <p className="st-muted-xs">不含返程、遇敌和卡位。</p>
          </>
        )}
      </section>

      <section className="st-card" aria-label="能否压住主金">
        <h2>能否压住主金</h2>
        {state.gp !== 'forward' ? (
          <div className="st-empty-box">
            <p>{rc.reason ?? '主金朝向未前置，暂无法判定覆盖。'}</p>
            <button
              type="button"
              className="st-btn st-btn-secondary"
              onClick={() => {
                const nextSp = patchArenaCastleDropQuery(searchParams, { ...state, gp: 'forward' }, ['gp'], core, trees, civ, age);
                setSearchParams(nextSp, { replace: true });
              }}
            >
              改看朝前主金
            </button>
          </div>
        ) : (
          <div className="st-table-wrap" tabIndex={0} role="region" aria-label="朝前主金射程覆盖判定">
            <table className="st-table">
              <caption>朝前主金射程覆盖判定（当前射程 {rc.effectiveRange ?? '—'} 格）</caption>
              <thead>
                <tr>
                  <th scope="col">距离档位</th>
                  <th scope="col">隔墙距离</th>
                  <th scope="col">射程余量</th>
                  <th scope="col">覆盖</th>
                </tr>
              </thead>
              <tbody>
                {(['min', 'typical', 'max'] as const).map((tier) => (
                  <tr key={tier}>
                    <th scope="row">{TIER_LABEL[tier]}</th>
                    <td className="num nw">{rc.effectiveShotDistance ? `${fmt2(rc.effectiveShotDistance[tier])} 格` : '—'}</td>
                    <td className="num nw">{rc.marginByDistanceTier ? `${fmtSigned2(rc.marginByDistanceTier[tier])} 格` : '—'}</td>
                    <td>
                      {!rc.marginByDistanceTier
                        ? '暂无法判断'
                        : rc.coveredByDistanceTier?.[tier]
                          ? '可覆盖'
                          : '未覆盖'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="st-muted-xs">按城堡边缘到最近矿格判定，不保证矿工站位、实际落堡位置或命中。</p>
      </section>

      <section className="st-card" aria-label="破墙与拆门">
        <h2>破墙与拆门</h2>
        {bw.breachStatus === 'unavailable' ? (
          <p className="st-note-warn">当前文明或时代无法训练该单位。</p>
        ) : (
          <>
            {bw.breachStatus === 'unsupported' && (
              <p className="st-note-info">{bw.reason ?? `${core.unitById[state.su]?.zh ?? ''}的破墙规则未核实，仅保留已知造价与行军。`}</p>
            )}
            <div className="st-eq-grid">
              <div className="st-eq-cell">
                <span className="st-muted-xs">训练总造价（<span className="num nw">{state.sn} 个</span>）</span>
                <strong className="num">{formatCostSummary(bw.totalTrainingCost)}</strong>
              </div>
              <div className="st-eq-cell">
                <span className="st-muted-xs">有效移速</span>
                <strong className="num nw">{bw.effectiveSpeed !== null ? `${fmt2(bw.effectiveSpeed)} 格/秒` : '—'}</strong>
              </div>
              <div className="st-eq-cell">
                <span className="st-muted-xs">行军耗时（{TIER_LABEL[state.tier]}）</span>
                <strong className="num nw">{isValidSec(siegeTravelSec) ? `${fmt2(siegeTravelSec)} 秒` : '缺实测距离'}</strong>
              </div>
            </div>

            <div className="st-cd-breach-pair" aria-label="通用石墙与城门破墙耗时">
              <div className="st-cd-breach-card">
                <h3>石墙（<span className="num nw">{bw.targetHp !== null ? `${fmt0(bw.targetHp)} HP` : '—'}</span>）</h3>
                <strong className="st-fi-kv-val num nw">{wallSecOk ? `${fmt1(bw.breachSeconds!)} 秒` : '未核实'}</strong>
                <span className="st-muted-xs">
                  含行军：{!wallSecOk
                    ? '—'
                    : !ledger.workshopTravelUnknown && bw.totalSeconds && isValidSec(bw.totalSeconds[state.tier])
                      ? <span className="num nw">{fmt2(bw.totalSeconds[state.tier])} 秒</span>
                      : '缺实测距离，暂不合计'}
                </span>
              </div>

              <div className="st-cd-breach-card">
                <h3>目录城门（<span className="num nw">{bg.targetHp !== null ? `${fmt0(bg.targetHp)} HP` : '—'}</span>）</h3>
                <strong className="st-fi-kv-val num nw">{gateSecOk ? `${fmt1(bg.breachSeconds!)} 秒` : '未核实'}</strong>
                <span className="st-muted-xs">
                  含行军：{!gateSecOk
                    ? '—'
                    : !ledger.workshopTravelUnknown && bg.totalSeconds && isValidSec(bg.totalSeconds[state.tier])
                      ? <span className="num nw">{fmt2(bg.totalSeconds[state.tier])} 秒</span>
                      : '缺实测距离，暂不合计'}
                </span>
                {gate64Ok && (
                  <p className="st-cd-gate64-note">
                    实闭门 · 护甲 <span className="num nw">6/6</span> · <strong className="num nw">{fmt1(ledger.breachGate64Seconds!)} 秒</strong>
                  </p>
                )}
              </div>
            </div>
          </>
        )}
        <p className="st-muted-xs">按通用建筑生命值估算，单独算攻城单位出发后的时间，不与拍堡工期相加。不含守方墙血科技、维修或二次补墙。</p>
      </section>
    </>
  );
}
