import { Info, Landmark } from 'lucide-react';
import { timelineAxis, timelineBottleneckLayout } from '../../domain/buildTimelineLayout';
import type { BuildTimeline } from '../../domain/buildSim';
import { RES_ZH, mmss, type RowKey, type Seg, type TimelineView } from './timelineModel';
import './wei.css';
import './timeline-labels.css';
import './harassment.css';
import { NumUnitText } from './NumUnitText';
import { TimelineSegment } from './TimelineSegment';

const ROWS: { key: RowKey; zh: string }[] = [
  { key: 'tc', zh: '城镇中心' },
  { key: 'food', zh: RES_ZH.food },
  { key: 'wood', zh: RES_ZH.wood },
  { key: 'gold', zh: RES_ZH.gold },
  { key: 'stone', zh: RES_ZH.stone },
  { key: 'military', zh: '军事' },
];

export function TimelineSegmentList({ v, tl }: { v: TimelineView; tl?: BuildTimeline }) {
  const harassWindows = tl?.harassmentReport?.windows ?? [];
  return (
    <ul className="tl-segment-list ds-grid-sm" aria-label="全部时间线分段">
      {ROWS.filter((row) => row.key !== 'stone' || v.rows.stone.length > 0).flatMap((row) =>
        v.rows[row.key].map((segment, index) => (
          <li key={`${row.key}-${index}`}>
            {row.zh}{' '}
            <span className="nw">
              <NumUnitText text={segment.label} />
              {['food', 'wood', 'gold'].includes(row.key) && '人'}
            </span>
            {!segment.label.includes(`约 ${mmss(segment.from)}–${mmss(segment.to)}`) && (
              <>
                {' · 约 '}
                <span className="num nw">{mmss(segment.from)}</span> 到 <span className="num nw">{mmss(segment.to)}</span>
              </>
            )}
          </li>
        )),
      )}
      {harassWindows.map((w) => (
        <li key={w.id} data-harass-seg={w.type}>
          <NumUnitText text={w.ariaLabelZh} />
        </li>
      ))}
    </ul>
  );
}

export function TimelineChart({
  v,
  selectedStep,
  tl,
  showAssume,
  setShowAssume,
  chartMode = 'legacy',
}: {
  v: TimelineView;
  selectedStep: number | null;
  tl: BuildTimeline;
  showAssume: boolean;
  setShowAssume: (value: boolean | ((old: boolean) => boolean)) => void;
  chartMode?: 'legacy' | 'custom';
}) {
  const { span, every, ticks, pct, width } = timelineAxis(v.end);
  const { tagged, merged } = timelineBottleneckLayout(v.bottlenecks, v.top);
  const bengali = tl.civ === 'Bengalis';
  const custom = chartMode === 'custom';
  const hasStone = v.rows.stone.length > 0;
  const rows = ROWS.filter((row) => row.key !== 'stone' || hasStone);
  const harassWindows = tl.harassmentReport?.windows ?? [];
  const grantTrigger = (trigger: number) =>
    bengali ? `到达${({ 101: '封建', 102: '城堡', 103: '帝王' } as Record<number, string>)[trigger]}时代` : '经济研究完成';
  return (
    <div className="tl-card">
      <div className="tl-chart" role={custom ? 'region' : 'list'} aria-label="时间线">
        <div className="tl-axis" aria-hidden>
          {ticks.map((m) => (
            <span key={m} className={(m / every) % 2 ? 'odd' : ''} style={{ left: pct(m * 60) }}>
              {m}:00
            </span>
          ))}
        </div>
        {rows.map((r) => (
          <div className="tl-row" key={r.key} data-row={r.key}>
            <span className="tl-lab">{r.zh}</span>
            <div className="tl-track">
              {v.rows[r.key].map((s: Seg, i) => (
                <TimelineSegment
                  key={i}
                  segment={s}
                  row={r.zh}
                  selected={s.step !== undefined && s.step === selectedStep}
                  left={pct(s.from)}
                  width={width(s.from, s.to)}
                  itemRole={custom ? null : 'listitem'}
                />
              ))}
              {harassWindows
                .filter((w) => w.rowKey === r.key)
                .map((w) => {
                  const leftFrac = span > 0 ? Math.min(span, Math.max(0, w.from)) / span : 0;
                  return (
                    <span
                      key={w.id}
                      className={`tl-harass-win${w.type === 'gold_relocate' ? ' is-relocate' : ''}${leftFrac > 0.72 ? ' is-end' : ''}`}
                      data-harass-win={w.type}
                      data-clamped={w.clamped ? 'true' : undefined}
                      style={{ left: pct(w.from), width: width(w.from, w.to) }}
                      title={w.ariaLabelZh}
                      aria-hidden="true"
                    >
                      <span className="tl-harass-tag">{w.shortLabelZh}</span>
                    </span>
                  );
                })}
            </div>
          </div>
        ))}
        {!!tl.bonusVillagerEvents?.length && (
          <div className="tl-row" data-row="bonus">
            <span className="tl-lab">{bengali ? '时代赠村' : '研究赠村'}</span>
            <div className="tl-track">
              {tl.bonusVillagerEvents.map((event) => (
                <span
                  key={event.tech}
                  className="tl-wei-point"
                  style={{ left: pct(event.at) }}
                  title={`${grantTrigger(event.trigger)} · 约${mmss(event.at)} · 赠送${event.count}个村民`}
                  aria-hidden="true"
                />
              ))}
            </div>
          </div>
        )}
        <div className="tl-row" data-row="age">
          <span className="tl-lab">到达时代</span>
          <div className="tl-track">
            {v.ages.map((a) => (
              <span key={a.age}>
                <span
                  className="tl-band"
                  data-errband
                  data-early={a.errSec.early}
                  data-late={a.errSec.late}
                  style={{ left: pct(a.reachAt - a.errSec.early), width: width(a.reachAt - a.errSec.early, a.reachAt + a.errSec.late) }}
                />
                <span
                  className={`tl-age${Math.min(span, Math.max(0, a.reachAt)) / span > 0.7 ? ' is-end' : ''}`}
                  style={{ left: pct(a.reachAt) }}
                  data-age={a.age}
                  role={custom ? undefined : 'listitem'}
                  aria-label={custom ? undefined : `到达${a.nameZh} 约 ${mmss(a.reachAt)}`}
                >
                  <Landmark size={14} aria-hidden />
                  <span className="tl-age-t" data-time>
                    {a.nameZh} · {a.vils} 村民 · 人口 {a.pop.used}/{a.pop.cap} · 约 {mmss(a.reachAt)}
                  </span>
                </span>
              </span>
            ))}
          </div>
        </div>
        <div className="tl-blocks" aria-hidden>
          {merged.map((b, i) => (
            <span
              key={i}
              className="tl-block is-soft"
              data-anomaly={[...b.types].join(' ')}
              data-short-range={b.types.has('resource_short') ? '' : undefined}
              style={{ left: pct(b.from), width: width(b.from, b.to) }}
            />
          ))}
          {tagged && (
            <span
              className="tl-block is-top"
              data-anomaly={tagged.type}
              data-short-range={tagged.type === 'resource_short' ? '' : undefined}
              style={{ left: pct(tagged.from), width: width(tagged.from, tagged.to) }}
              title={tagged.reasonZh}
            >
              <span className="tl-block-tag">{tagged.label}</span>
            </span>
          )}
        </div>
      </div>
      {tl.bonusVillagerEvents && (
        <div className="tl-civ-note tl-wei-grants" role="group" aria-label={bengali ? '孟加拉时代赠送村民' : '魏研究赠送村民'}>
          <p>
            城镇中心训练：
            <span className="nw" data-t="paid-villager-total" data-count={tl.villagerEvents?.length ?? 0}>
              {tl.villagerEvents?.length ?? 0}个村民
            </span>
            {bengali ? '；时代赠送：' : '；研究赠送：'}
            <span className="nw" data-t="bonus-villager-total">
              {tl.bonusVillagerEvents.reduce((n, event) => n + event.count, 0)}个村民
            </span>
          </p>
          {!!tl.bonusVillagerEvents.length && (
            <ul>
              {tl.bonusVillagerEvents.map((event) => (
                <li key={event.tech} data-t="bonus-villager-event" data-at={event.at} data-trigger={event.trigger} data-count={event.count}>
                  <span className="num nw">约{mmss(event.at)}</span> {grantTrigger(event.trigger)}，赠送<span className="nw">{event.count}个村民</span>； 人口
                  <span className="num nw">
                    {event.pop.used}/{event.pop.cap}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className={`tl-legend${hasStone ? ' has-stone' : ''}${harassWindows.length > 0 ? ' has-harass' : ''}`}>
        {(['food', 'wood', 'gold', 'stone'] as const)
          .filter((r) => r !== 'stone' || hasStone)
          .map((r) => (
            <span key={r}>
              <i className={`k-${r}`} />
              {RES_ZH[r]}
            </span>
          ))}
        <span>
          <i className="k-villager" />
          村民生产
        </span>
        <span>
          <i className="k-military" />
          军事
        </span>
        <span>
          <i className="k-ageup" />
          升级时代
        </span>
        <span>
          <i className="k-band" />
          估算范围
        </span>
        <span>
          <i className="k-bad" />
          卡点
        </span>
        {harassWindows.length > 0 && (
          <span data-testid="tl-legend-harass">
            <i className="k-harass" />
            外部骚扰窗口
          </span>
        )}
        <button type="button" className="tl-est" onClick={() => setShowAssume((x) => !x)} aria-expanded={showAssume}>
          <Info size={14} aria-hidden /> 估算
        </button>
      </div>
      {showAssume && (
        <div role="dialog" aria-label="估算说明" className="tl-assume">
          <ul>
            {tl.model.assumptions.map((a, i) => (
              <li key={i}>
                <NumUnitText text={a} />
              </li>
            ))}
          </ul>
          <span className="note">
            模型版本 <span className="num nw">{tl.model.version}</span>
          </span>
        </div>
      )}
    </div>
  );
}
