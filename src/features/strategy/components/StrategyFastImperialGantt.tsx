/** 竞技场直帝专题按抵帝零点对齐的并行推进甘特图（issue 2681 R1 P1-4，零外部依赖）。 */
import {
  formatMmSs,
  type FastImperialAccess,
  type FastImperialAgeUpLedger,
  type FastImperialChemGoldLedger,
  type FastImperialRouteSnapshot,
  type FastImperialSiegeLedger,
  type FastImperialState,
  type FastImperialTimelineLedger,
} from '../../../domain/strategyArenaFastImperial';

export interface StrategyFastImperialGanttProps {
  readonly civ: string;
  readonly state: FastImperialState;
  readonly access: FastImperialAccess;
  readonly ageUp: FastImperialAgeUpLedger;
  readonly chem: FastImperialChemGoldLedger;
  readonly route: FastImperialRouteSnapshot;
  readonly timeline: FastImperialTimelineLedger;
  readonly siege: FastImperialSiegeLedger;
  readonly targetLabel: string;
  readonly timeBlocked: boolean;
  readonly preBlocked: boolean;
  readonly swBlocked: boolean;
  readonly routeBlocked: boolean;
  readonly siegeBlocked: boolean;
  readonly canArrive: boolean;
}

interface GanttRow {
  readonly key: string;
  readonly label: string;
  readonly startSec: number | null;
  readonly endSec: number | null;
  readonly tone: 'chem' | 'hc' | 'bbc' | 'march';
  readonly badge?: string;
  readonly note: string;
  readonly instantZero?: boolean;
}

const fmt1 = (n: number) => n.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fmtRel = (s: number) => (s < 0 ? `−${fmt1(Math.abs(s))}s` : `+${fmt1(s)}s`);

export function StrategyFastImperialGantt({
  civ,
  state,
  access,
  ageUp,
  chem,
  route,
  timeline,
  siege,
  targetLabel,
  timeBlocked,
  preBlocked,
  swBlocked,
  routeBlocked,
  siegeBlocked,
  canArrive,
}: StrategyFastImperialGanttProps) {
  const dualNone = !access.hasHc && !access.hasBbc;
  const bohemiaPreActive = civ === 'Bohemians' && !preBlocked && state.pre && access.hasHc;
  const chemFreeOrCastle = chem.isFree || chem.unlockAge <= 3;

  const rows: GanttRow[] = [];
  if (!dualNone) {
    rows.push({
      key: 'chem',
      label: '化学研究',
      startSec: 0,
      endSec: chem.waitAfterImpSec,
      tone: 'chem',
      instantZero: chemFreeOrCastle,
      note: chem.isFree ? '免费免研 · 0 秒' : chem.unlockAge <= 3 ? '城堡已可研 · 0 秒' : `抵帝后 ${fmt1(chem.waitAfterImpSec)} 秒`,
    });
  }
  if (access.hasHc) {
    const hcCycle = timeline.hcCycleSec;
    if (preBlocked) {
      rows.push({ key: 'hc1', label: '首名火枪', startSec: null, endSec: null, tone: 'hc', note: '预攒参数待修正' });
    } else if (bohemiaPreActive && hcCycle !== null) {
      const start = -ageUp.imperial.researchSec;
      const end = Math.min(0, start + hcCycle);
      rows.push({
        key: 'hc1',
        label: '首名火枪',
        startSec: start,
        endSec: end,
        tone: 'hc',
        badge: '升帝途中预攒',
        note: `起 ${fmtRel(start)} → 抵帝可出`,
      });
    } else if (hcCycle !== null) {
      rows.push({
        key: 'hc1',
        label: '首名火枪',
        startSec: chem.waitAfterImpSec,
        endSec: chem.waitAfterImpSec + hcCycle,
        tone: 'hc',
        note: `${fmtRel(chem.waitAfterImpSec)} → ${fmtRel(chem.waitAfterImpSec + hcCycle)}`,
      });
    }
  }
  if (access.hasBbc && timeline.bbcCycleSec !== null) {
    const c = timeline.bbcCycleSec;
    const s1 = chem.waitAfterImpSec;
    rows.push({
      key: 'bbc1',
      label: '首门手推炮',
      startSec: s1,
      endSec: s1 + c,
      tone: 'bbc',
      note: `${fmtRel(s1)} → ${fmtRel(s1 + c)}`,
    });
    if (swBlocked) {
      rows.push({ key: 'bbc2', label: '次门手推炮', startSec: null, endSec: null, tone: 'bbc', note: '攻城厂数待修正' });
    } else {
      const parallel = state.sw >= 2;
      const s2 = parallel ? s1 : s1 + c;
      rows.push({
        key: 'bbc2',
        label: '次门手推炮',
        startSec: s2,
        endSec: s2 + c,
        tone: 'bbc',
        badge: parallel ? '双厂并行' : '单厂顺序',
        note: `${fmtRel(s2)} → ${fmtRel(s2 + c)}`,
      });
    }
    const marchStart = s1 + c;
    rows.push({
      key: 'march',
      label: '首炮行军至敌墙',
      startSec: canArrive && route.marchSec !== null ? marchStart : null,
      endSec: canArrive && route.marchSec !== null ? marchStart + route.marchSec : null,
      tone: 'march',
      note: timeBlocked
        ? '抵帝时刻待修正'
        : routeBlocked
          ? '距离或位置待修正'
          : route.status === 'loading'
            ? '读取地图样本…'
            : route.marchSec !== null
              ? `${fmt1(route.marchSec)} 秒（${fmtRel(marchStart + route.marchSec)}）`
              : '缺少路程样本',
    });
  }

  let axisMin = 0;
  let axisMax = 120;
  for (const r of rows) {
    if (r.startSec !== null) axisMin = Math.min(axisMin, r.startSec);
    if (r.endSec !== null) axisMax = Math.max(axisMax, r.endSec);
  }
  axisMin = Math.floor(axisMin / 20) * 20;
  axisMax = Math.max(axisMin + 60, Math.ceil((axisMax * 1.06) / 20) * 20);
  const span = axisMax - axisMin;
  const toPct = (sec: number) => ((sec - axisMin) / span) * 100;
  const zeroPct = toPct(0);

  return (
    <section className="st-card" aria-label="抵帝后的推进节奏">
      <h2>抵帝后的推进节奏（并行甘特）</h2>
      <p className="st-muted-xs">以抵帝完成为 <span className="num nw">0 秒</span>，按同一时间轴展示化学、训练与行军重叠区间。</p>

      <div className="st-fi-gantt-summary">
        <span>抵帝 <strong className="num nw">{timeBlocked ? '—' : formatMmSs(timeline.aimpSec, 0)}</strong></span>
        {!dualNone && <span>化学就绪 <strong className="num nw">{timeBlocked ? '—' : formatMmSs(timeline.chemReadySec, 0)}</strong></span>}
        {access.hasHc && <span>首火枪 <strong className="num nw">{timeBlocked || preBlocked || timeline.firstHcOutSec === null ? '—' : formatMmSs(timeline.firstHcOutSec, 1)}</strong></span>}
        {access.hasBbc && <span>首炮到墙 <strong className="num nw">{canArrive && timeline.arriveWallSec !== null ? formatMmSs(timeline.arriveWallSec, 1) : '—'}</strong></span>}
      </div>

      {rows.length === 0 ? (
        <p className="st-note-info st-fi-mt">无火枪与手推炮，仅升代与前置投入（无并行火药推进区间）。</p>
      ) : (
        <div className="st-fi-gantt" role="list" aria-label="抵帝零点并行推进甘特条">
          {rows.map((r) => {
            const hasRange = r.startSec !== null && r.endSec !== null;
            const left = hasRange ? toPct(r.startSec!) : 0;
            const width = hasRange ? Math.max(r.instantZero ? 1.2 : 1.5, toPct(r.endSec!) - left) : 0;
            return (
              <div key={r.key} className="st-fi-gantt-row" role="listitem">
                <div className="st-fi-gantt-meta">
                  <span className="st-fi-gantt-label">{r.label}</span>
                  {r.badge && <span className="st-fi-tag">{r.badge}</span>}
                </div>
                <div className="st-fi-gantt-track">
                  <div className="st-fi-gantt-zero" style={{ left: `${zeroPct}%` }} aria-hidden="true" />
                  {hasRange && (
                    <div
                      className={`st-fi-gantt-bar is-${r.tone}${r.instantZero ? ' is-instant' : ''}`}
                      style={{ left: `${left}%`, width: `${width}%` }}
                      title={`${r.label}：${r.note}`}
                    />
                  )}
                </div>
                <span className="st-fi-gantt-note num nw">{r.note}</span>
              </div>
            );
          })}
          <div className="st-fi-gantt-axis" aria-hidden="true">
            <span className="st-fi-gantt-axis-sp" />
            <div className="st-fi-gantt-axis-scale">
              <span className="st-fi-gantt-tick num nw" style={{ left: '0%', transform: 'translateX(0)' }}>
                {axisMin === 0 ? '0 秒' : `${fmt1(axisMin)}s`}
              </span>
              {axisMin < 0 && (
                <span className="st-fi-gantt-tick is-zero num nw" style={{ left: `${zeroPct}%` }}>
                  0 秒（抵帝）
                </span>
              )}
              <span className="st-fi-gantt-tick num nw" style={{ left: '100%', transform: 'translateX(-100%)' }}>
                +{fmt1(axisMax)}s
              </span>
            </div>
            <span className="st-fi-gantt-axis-spr" />
          </div>
        </div>
      )}

      {access.hasBbc && (
        <div className="st-fi-node is-breach st-fi-mt">
          <span className="st-fi-node-title">5 · 首击至拆除（独立计时，不接在到达轴后）</span>
          <span className="st-fi-node-time num nw">
            {!siegeBlocked && siege.result.verified ? `${fmt1(siege.result.gameSeconds)} 秒` : '—'}
          </span>
          <span className="st-fi-node-sub">{targetLabel} · 自首击 0 秒起算</span>
        </div>
      )}
    </section>
  );
}
