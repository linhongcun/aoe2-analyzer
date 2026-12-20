/** 同类六轴 SVG 雷达图（环形分段、孤立单顶点、真零图心、双主题高对比与高低清单）。 */
import { PEER_RADAR_AXIS_ORDER, type PeerRadarAxisKey } from '../../../domain/unitPeerRadar';
import { radarPointForAxis, type PeerPortraitViewModel } from '../../../domain/unitPeerRadarView';
import { Icon } from '../../../shared/ui/Icon';

const AXIS_LABEL: Readonly<Record<PeerRadarAxisKey, string>> = { dps: '裸 DPS', hp: '生命', ma: '近甲', pa: '穿甲', spd: '移速', los: '视野' };
const LABEL_POS: readonly { readonly x: number; readonly y: number; readonly anchor: 'middle' | 'start' | 'end' }[] = [
  { x: 120, y: 18, anchor: 'middle' }, { x: 198, y: 69, anchor: 'start' }, { x: 198, y: 161, anchor: 'start' },
  { x: 120, y: 214, anchor: 'middle' }, { x: 42, y: 161, anchor: 'end' }, { x: 42, y: 69, anchor: 'end' },
];
const RING_RATIOS = [1 / 3, 2 / 3, 1] as const;

const hexPolygonPoints = (ratio: number) =>
  PEER_RADAR_AXIS_ORDER.map((_, idx) => radarPointForAxis(idx, ratio).join(',')).join(' ');

export interface UnitPeerRadarSvgProps {
  readonly view: PeerPortraitViewModel;
  readonly referenceState: 'ready' | 'loading' | 'error' | 'no-table';
  readonly onOpenOverview: (trigger: HTMLElement | null) => void;
}

function renderConditionText(text: string) {
  const match = /^(.*)(已选 \d+ 项)$/.exec(text);
  if (!match) return text;
  return (
    <>
      {match[1]}
      <span className="nw">{match[2]}</span>
    </>
  );
}

export function UnitPeerConditionBox({
  id,
  view,
  classPrefix = 'ud-peer',
}: {
  readonly id?: string;
  readonly view: Pick<PeerPortraitViewModel, 'isComparable' | 'currentConditionText' | 'peerConditionText'>;
  readonly classPrefix?: 'ud-peer' | 'ud-modal';
}) {
  return (
    <div id={id} className={`${classPrefix}-condition`} data-t={classPrefix === 'ud-peer' ? 'unit-peer-condition' : 'unit-modal-condition'}>
      <div className={`${classPrefix}-condition-row`}>
        <strong>当前</strong>
        <span>{renderConditionText(view.currentConditionText)}</span>
      </div>
      <div className={`${classPrefix}-condition-row`}>
        <strong>同类</strong>
        <span>{view.peerConditionText}</span>
      </div>
      {!view.isComparable && (
        <p className={`${classPrefix}-condition-note`} data-t="unit-peer-condition-diff-note">
          <strong>科技条件不同</strong>，不显示同类差值。
        </p>
      )}
    </div>
  );
}

export function UnitPeerRadarSvg({ view, referenceState, onOpenOverview }: UnitPeerRadarSvgProps) {
  if (referenceState === 'no-table') {
    return (
      <div className="ud-radar is-empty" id="unit-core-radar" data-t="unit-radar">
        <p className="ud-radar-note ds-text2-sm" data-t="unit-radar-no-table">暂无同类对照表，仅列本单位读数与变化。</p>
      </div>
    );
  }
  if (referenceState === 'loading') {
    return (
      <div className="ud-radar is-loading" id="unit-core-radar" data-t="unit-radar">
        <div className="ud-radar-placeholder ds-subcard" role="status"><Icon name="refresh-cw" /><span>参照待恢复</span></div>
      </div>
    );
  }
  if (referenceState === 'error' || !view.geometry) {
    return (
      <div className="ud-radar is-error" id="unit-core-radar" data-t="unit-radar">
        <p className="ud-radar-note ds-text2-sm">参照待恢复，暂列当前单位读数。</p>
      </div>
    );
  }

  const { geometry, highAxes, lowAxes, svgAriaLabel, isComparable, currentConditionText, peerConditionText, conditionHintRest } = view;
  const flagRows = [
    { lab: '高于同类', dt: 'radar-high-list', cls: 'is-high', items: highAxes },
    { lab: '低于同类', dt: 'radar-low-list', cls: 'is-low', items: lowAxes },
  ] as const;

  return (
    <div className="ud-radar" id="unit-core-radar" data-t="unit-radar">
      {geometry.canRenderPolygon ? (
        <svg className="ud-radar-svg" viewBox={geometry.viewBox} role="img" aria-label={svgAriaLabel} data-t="unit-radar-svg" data-axes="6">
          <g className="ud-radar-grid" aria-hidden="true">
            {RING_RATIOS.map((ratio, idx) => (
              <polygon key={idx} points={hexPolygonPoints(ratio)} fill="none" stroke={idx === 2 ? 'var(--color-border)' : 'var(--color-line)'} strokeWidth={idx === 2 ? 1.15 : 1} strokeDasharray={idx === 2 ? '2 3' : undefined} />
            ))}
            {PEER_RADAR_AXIS_ORDER.map((key, idx) => {
              const [x, y] = radarPointForAxis(idx, 1);
              return <line key={key} x1={geometry.cx} y1={geometry.cy} x2={x} y2={y} stroke="var(--color-line)" strokeWidth={1} />;
            })}
          </g>
          <g className="ud-radar-mean-layer" aria-hidden="true">
            {geometry.meanSegments.map((seg, idx) => (
              <path key={`mean-${idx}`} d={seg.d} fill="none" stroke="var(--color-muted)" strokeWidth={1.65} strokeDasharray="4 3" strokeLinejoin="round" data-t="radar-mean-path" data-closed={seg.closed ? 'true' : 'false'} />
            ))}
            {geometry.points.map((pt) =>
              pt.meanPoint ? <circle key={`mean-v-${pt.key}`} cx={pt.meanPoint[0]} cy={pt.meanPoint[1]} r={3} fill="var(--color-surface)" stroke="var(--color-muted)" strokeWidth={1.5} data-radar-mean-vertex={pt.key} /> : null,
            )}
          </g>
          <g className="ud-radar-cur-layer" aria-hidden="true">
            {geometry.currentSegments.map((seg, idx) => (
              <path key={`cur-${idx}`} d={seg.d} fill={geometry.currentFillable ? 'var(--color-accent-soft)' : 'none'} stroke="var(--color-accent)" strokeWidth={2.2} strokeLinejoin="round" data-t="radar-current-path" data-closed={seg.closed ? 'true' : 'false'} />
            ))}
            {geometry.points.map((pt) =>
              pt.currentPoint ? <circle key={`cur-v-${pt.key}`} cx={pt.currentPoint[0]} cy={pt.currentPoint[1]} r={3.6} fill="var(--color-accent)" stroke="var(--color-surface)" strokeWidth={1.2} data-radar-vertex={pt.key} data-radar-zero={pt.isZero ? 'true' : undefined} /> : null,
            )}
          </g>
          <g className="ud-radar-labels" aria-hidden="true">
            {PEER_RADAR_AXIS_ORDER.map((key, idx) => {
              const pos = LABEL_POS[idx]!;
              return <text key={key} x={pos.x} y={pos.y} textAnchor={pos.anchor} fill="var(--color-text)" fontSize="12" fontWeight="600">{AXIS_LABEL[key]}</text>;
            })}
          </g>
        </svg>
      ) : <p className="ud-radar-degraded ds-text2-sm" data-t="unit-radar-degraded">可绘项少于 3 项，仅列读数。</p>}

      <div className="ud-radar-legend-cond" aria-label="雷达图例" data-t="unit-radar-legend">
        <span className="ud-radar-legend-line">
          <span className="ud-legend-line is-current" aria-hidden="true" />
          <span className="ud-radar-legend-lab">当前</span>
          <span>{renderConditionText(currentConditionText)}</span>
        </span>
        <span className="ud-radar-legend-line">
          <span className="ud-legend-line is-mean" aria-hidden="true" />
          <span className="ud-radar-legend-lab">同类均值</span>
          <span>{peerConditionText}</span>
        </span>
        <span className="ud-radar-legend-line">
          <span className="ud-legend-line is-peak" aria-hidden="true" />
          <span className="ud-radar-legend-lab">外圈</span>
          <span>同类{peerConditionText}上限</span>
        </span>
      </div>

      {isComparable ? (
        <div className="ud-radar-flags" data-t="unit-radar-flags">
          {flagRows.map((row) => (
            <div key={row.dt} className="ud-radar-flag-row">
              <span className="ud-radar-flag-lab">{row.lab}</span>
              <span className="ud-radar-flag-vals" data-t={row.dt}>
                {row.items.length > 0 ? row.items.map((c) => (
                  <span key={c.key} className={`ud-flag-pill ${row.cls}`}>{c.shortLabel} <span className="num nw">{c.pctFromMeanText}</span></span>
                )) : <span className="ud-flag-none">无</span>}
              </span>
            </div>
          ))}
          <p className="ud-radar-threshold-note ds-muted-xs">高 <span className="num nw">≥ +25%</span>　低 <span className="num nw">≤ {'\u2212'}20%</span></p>
        </div>
      ) : (
        <p className="ud-radar-cond-hint" data-t="unit-radar-cond-hint">
          <strong>科技条件不同。</strong>{conditionHintRest}
        </p>
      )}

      <div className="ud-radar-foot">
        <p className="ud-radar-disclaimer ds-muted-xs">
          {isComparable ? '均值下方为点差与变化率。' : ''}点数值格查看样本和来源。仅作资料对照，不代表胜负。
        </p>
        <button type="button" className="ud-btn ud-radar-help-btn" data-t="unit-radar-help" onClick={(e) => onOpenOverview(e.currentTarget)}>
          <Icon name="circle-help" /><span>雷达图说明</span>
        </button>
      </div>
    </div>
  );
}
