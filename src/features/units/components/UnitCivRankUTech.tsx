/**
 * issue 1697：单位详情「各文明满科技对照」独特科技行内标签与研发明细渲染原语（桌面/窄屏共用）。
 */
import type { UnitCivRankUniqueTech } from '../../../domain/unitCivRankUniqueTech';
import { formatRankMetric, type RankMetricCol } from '../../../domain/unitCivRankMeta';
import { AGE_ZH } from '../../../domain/ratings';
import { Icon } from '../../../shared/ui/Icon';
import { NumWrappedText } from '../../../shared/ui/widgets';

export interface UtechExpansion {
  civ: string;
  /** null 表示窄屏整行展开；number 表示桌面单项科技展开 */
  techId: number | null;
}

const UTECH_METRIC_LABELS: Readonly<Record<RankMetricCol, string>> = {
  hp: '生命',
  atk: '攻击',
  rof: '攻击间隔',
  ma: '近甲',
  pa: '远甲',
  rng: '射程',
  spd: '移速',
  bt: '训练时间',
  totalCost: '有效总价',
  gold: '折后黄金',
  dps: '裸 DPS（推算）',
};

function metricValueText(col: RankMetricCol, value: number): string {
  return `${formatRankMetric(col, value)}${col === 'rof' || col === 'bt' ? ' 秒' : ''}`;
}

function UtechMetricValue({ col, value, estimated, strong }: { col: RankMetricCol; value: number; estimated: boolean; strong?: boolean }) {
  const num = <span className="num nw">{metricValueText(col, value)}</span>;
  return (
    <span className="ucr-utech-value">
      {strong ? <strong>{num}</strong> : num}
      {estimated && (col === 'totalCost' || col === 'gold') && <span className="ucr-est">估算</span>}
    </span>
  );
}

export function UnitCivRankUTechTag({
  civ,
  civZh,
  tech,
  narrow,
  open,
  onToggle,
}: {
  civ: string;
  civZh: string;
  tech: UnitCivRankUniqueTech;
  narrow: boolean;
  open: boolean;
  onToggle: (civ: string, techId: number | null) => void;
}) {
  if (narrow) {
    return (
      <span className="ucr-utech-text" data-t="ucr-utech-text">
        <span className="nw">{tech.zh}</span>
        <span className="nw">（已计入）</span>
      </span>
    );
  }
  return (
    <button
      type="button"
      className="ucr-tag ucr-utech-btn"
      data-t="ucr-utech-btn"
      aria-expanded={open}
      aria-controls={open ? `ucr-utech-${civ}-${tech.techId}` : undefined}
      aria-label={`${open ? '收起' : '展开'}${civZh}${tech.zh}研发明细`}
      onClick={() => onToggle(civ, tech.techId)}
    >
      <span className="nw">{tech.zh}</span>
      <span className="nw">（已计入）</span>
      <Icon name={open ? 'chevron-up' : 'chevron-down'} />
    </button>
  );
}

export function UnitCivRankUTechDetail({ tech }: { tech: UnitCivRankUniqueTech }) {
  const ageLabel = AGE_ZH[tech.researchAge] ?? `${tech.researchAge}时代`;
  return (
    <section className="ucr-utech-detail" aria-label={`${tech.zh}研发明细`} data-t="ucr-utech-detail">
      <div className="ucr-utech-copy">
        <div className="ucr-utech-head">
          <span className="ucr-utech-name">{tech.zh}</span>
          <span className="ucr-utech-cond">
            {ageLabel} · {tech.buildingZh}
          </span>
        </div>
        <p className="ucr-utech-note">仅切换这项科技，其余条件相同。</p>
        {tech.mechDetails.length > 0 && (
          <ul className="ucr-utech-mechs">
            {tech.mechDetails.map((text, idx) => (
              <li key={idx}>
                <NumWrappedText text={text} />
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="ucr-utech-metrics-wrap">
        <table className="ucr-utech-metrics">
          <thead>
            <tr>
              <th scope="col">属性</th>
              <th scope="col">未研发</th>
              <th scope="col">已研发</th>
            </tr>
          </thead>
          <tbody>
            {tech.metrics.map((metric) => (
              <tr key={metric.col} data-metric={metric.col}>
                <th scope="row">{UTECH_METRIC_LABELS[metric.col]}</th>
                <td>
                  <span className="ucr-utech-before-value">
                    <UtechMetricValue col={metric.col} value={metric.before} estimated={tech.estimatedBefore} />
                    <Icon name="arrow-right" className="ic ucr-utech-arrow" />
                  </span>
                </td>
                <td>
                  <UtechMetricValue col={metric.col} value={metric.after} estimated={tech.estimatedAfter} strong />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
