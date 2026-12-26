/** 竞技场拍堡专题右侧结果区（fail-closed、su=280 复用造价/行军、键盘可聚焦表区，issue 2644）。 */
import type { Core } from '../../../data';
import type { DistanceTier } from '../../../domain/mapModelTypes';
import type { ArenaCastleDropLedger, ArenaCastleDropState, CastleDropTaskParam } from '../../../domain/strategyArenaCastleDrop';
import type { Cost } from '../../../domain/types';

export interface StrategyCastleDropResultsProps {
  readonly core: Core;
  readonly ledger: ArenaCastleDropLedger;
  readonly state: ArenaCastleDropState;
  readonly blocked: boolean;
  readonly onChangeState: (next: ArenaCastleDropState) => void;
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

export function StrategyCastleDropResults({
  core, ledger, state, blocked, onChangeState, onResetTopic,
}: StrategyCastleDropResultsProps) {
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
              <strong className="st-kpi-val num nw">{ledger.totalTierSeconds !== null ? `${fmt2(ledger.totalTierSeconds)} 秒` : '—'}</strong>
              <span className="st-kpi-sub num nw">
                跑图 {ledger.travelTierSeconds !== null ? `${fmt2(ledger.travelTierSeconds)} 秒` : '—'} · 施工 {fd.buildSeconds !== null ? `${fmt2(fd.buildSeconds)} 秒` : '—'}
              </span>
            </div>
            <div className="st-eq-grid">
              <div className="st-eq-cell">
                <span className="st-muted-xs">城堡石费 / 占比</span>
                <strong className="num nw">{fd.effectiveBuildingCost?.Stone ?? 650} 石 · {ledger.stoneSharePct !== null ? `${fmt1(ledger.stoneSharePct)}%` : '—'}</strong>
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
            <p>{rc.reason ?? '主金位置未前置，暂无法判定覆盖。'}</p>
            <button type="button" className="st-btn st-btn-secondary" onClick={() => onChangeState({ ...state, gp: 'forward' })}>改看前置主金</button>
          </div>
        ) : (
          <div className="st-table-wrap" tabIndex={0} role="region" aria-label="前置主金射程覆盖判定">
            <table className="st-table">
              <caption>前置主金射程覆盖判定（当前射程 {rc.effectiveRange ?? '—'} 格）</caption>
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
                    <td>{rc.coveredByDistanceTier?.[tier] ? '可覆盖' : '未覆盖'}</td>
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
                <span className="st-muted-xs">训练总造价（{state.sn} 个）</span>
                <strong className="num">{formatCostSummary(bw.totalTrainingCost)}</strong>
              </div>
              <div className="st-eq-cell">
                <span className="st-muted-xs">有效移速</span>
                <strong className="num nw">{bw.effectiveSpeed !== null ? `${fmt2(bw.effectiveSpeed)} 格/秒` : '—'}</strong>
              </div>
              <div className="st-eq-cell">
                <span className="st-muted-xs">行军耗时（{TIER_LABEL[state.tier]}）</span>
                <strong className="num nw">{siegeTravelSec !== null ? `${fmt2(siegeTravelSec)} 秒` : '缺实测距离'}</strong>
              </div>
            </div>
            <div className="st-table-wrap" tabIndex={0} role="region" aria-label="破墙与拆门时间表">
              <table className="st-table">
                <caption>按通用墙血估算（{core.unitById[state.su]?.zh} × {state.sn}）</caption>
                <thead>
                  <tr>
                    <th scope="col">目标</th>
                    <th scope="col">生命值</th>
                    <th scope="col">攻击时间</th>
                    <th scope="col">连同行军</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <th scope="row">石墙</th>
                    <td className="num nw">{bw.targetHp !== null ? fmt0(bw.targetHp) : '—'}</td>
                    <td className="num nw">{bw.breachStatus === 'supported' && bw.breachSeconds !== null ? `${fmt2(bw.breachSeconds)} 秒` : '未核实'}</td>
                    <td className="num nw">
                      {bw.breachStatus !== 'supported'
                        ? '—'
                        : !ledger.workshopTravelUnknown && bw.totalSeconds
                          ? `${fmt2(bw.totalSeconds[state.tier])} 秒`
                          : '缺实测距离，暂不合计'}
                    </td>
                  </tr>
                  <tr>
                    <th scope="row">城门</th>
                    <td className="num nw">{bg.targetHp !== null ? fmt0(bg.targetHp) : '—'}</td>
                    <td className="num nw">{bg.breachStatus === 'supported' && bg.breachSeconds !== null ? `${fmt2(bg.breachSeconds)} 秒` : '未核实'}</td>
                    <td className="num nw">
                      {bg.breachStatus !== 'supported'
                        ? '—'
                        : !ledger.workshopTravelUnknown && bg.totalSeconds
                          ? `${fmt2(bg.totalSeconds[state.tier])} 秒`
                          : '缺实测距离，暂不合计'}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </>
        )}
        {ledger.defenderCaveats.length > 0 && (
          <ul className="st-bullet-list">
            {ledger.defenderCaveats.map((c) => (
              <li key={c.key}>{c.caveat.message}</li>
            ))}
          </ul>
        )}
        <p className="st-muted-xs">单独算攻城单位出发后的时间，不与拍堡工期相加。未计守方文明墙血加成、维修或二次补墙。</p>
      </section>
    </>
  );
}
