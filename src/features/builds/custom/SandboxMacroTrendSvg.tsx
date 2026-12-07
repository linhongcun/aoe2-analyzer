/**
 * 沙盘 A/B 宏观纵深 2D 趋势图（viewBox="0 0 520 215", padR=26, 3 视角切换，100% tokens.css 令牌，issue 1955）。
 */
import { useMemo, useState } from 'react';
import type { MacroHorizonComparison } from '../../../domain/sandboxSnapshot';
import { radioKeyboard } from '../../../shared/ui/radioKeyboard';
import { formatClockSec } from './sandboxHorizonCodec';

type TrendView = 'vils' | 'gathered' | 'netEco';

const VIEWS: readonly { readonly id: TrendView; readonly label: string; readonly unit: string }[] = [
  { id: 'vils', label: '活村民曲线', unit: '人' },
  { id: 'gathered', label: '累计毛采集', unit: '资源' },
  { id: 'netEco', label: '净经济盈余', unit: '资源' },
];

const W = 520;
const H = 215;
const PAD_L = 54;
const PAD_R = 26;
const PAD_T = 24;
const PAD_B = 34;
const PLOT_W = W - PAD_L - PAD_R;
const PLOT_H = H - PAD_T - PAD_B;

function fmtYAxis(val: number, view: TrendView): string {
  if (view === 'vils') return String(Math.round(val));
  const abs = Math.abs(val);
  if (abs >= 10000) return `${(val / 1000).toFixed(0)}k`;
  if (abs >= 1000) return `${(val / 1000).toFixed(1)}k`;
  return String(Math.round(val));
}

export function SandboxMacroTrendSvg({
  comparison,
  selectedSec,
  labelA,
  labelB,
  onSelectSec,
}: {
  comparison: MacroHorizonComparison;
  selectedSec: number;
  labelA: string;
  labelB: string;
  onSelectSec?: (sec: number) => void;
}) {
  const [view, setView] = useState<TrendView>('gathered');
  const series = comparison.chartSeries;
  const maxX = Math.max(60, comparison.commonHorizonSec);

  const vals = useMemo(() => {
    const getA = (p: (typeof series)[number]) => (view === 'vils' ? p.vilsA : view === 'gathered' ? p.gatheredA : p.netEcoA);
    const getB = (p: (typeof series)[number]) => (view === 'vils' ? p.vilsB : view === 'gathered' ? p.gatheredB : p.netEcoB);
    let minY = 0;
    let maxY = 10;
    for (let i = 0; i < series.length; i++) {
      const p = series[i]!;
      const a = getA(p);
      const b = getB(p);
      if (a < minY) minY = a;
      if (b < minY) minY = b;
      if (a > maxY) maxY = a;
      if (b > maxY) maxY = b;
    }
    if (maxY - minY < 10) maxY = minY + 10;
    const padTop = (maxY - minY) * 0.08;
    const yLo = minY < 0 ? minY - padTop : 0;
    const yHi = maxY + padTop;
    const xOf = (sec: number) => PAD_L + (Math.max(0, Math.min(maxX, sec)) / maxX) * PLOT_W;
    const yOf = (v: number) => PAD_T + PLOT_H - ((v - yLo) / Math.max(1e-6, yHi - yLo)) * PLOT_H;

    const ptsA = series.map((p) => `${xOf(p.atSec).toFixed(1)},${yOf(getA(p)).toFixed(1)}`).join(' ');
    const ptsB = series.map((p) => `${xOf(p.atSec).toFixed(1)},${yOf(getB(p)).toFixed(1)}`).join(' ');
    const last = series[series.length - 1];
    const endA = last ? { x: xOf(last.atSec), y: yOf(getA(last)) } : null;
    const endB = last ? { x: xOf(last.atSec), y: yOf(getB(last)) } : null;

    // 约 4 条 Y 轴刻度与 4–5 条 X 轴刻度
    const yTicks = [0, 0.33, 0.67, 1].map((frac) => {
      const v = yLo + (yHi - yLo) * frac;
      return { v, y: yOf(v) };
    });
    const xStep = maxX <= 960 ? 240 : maxX <= 1500 ? 300 : 420;
    const xTicks: number[] = [];
    for (let s = 0; s < maxX - xStep * 0.35; s += xStep) xTicks.push(s);
    xTicks.push(maxX);

    return { yLo, yHi, xOf, yOf, ptsA, ptsB, endA, endB, yTicks, xTicks };
  }, [series, view, maxX]);

  const crossoverSec =
    view === 'gathered' && comparison.grossGathered.status === 'crossed'
      ? comparison.grossGathered.crossoverAtSec
      : view === 'netEco' && comparison.netEcoPayback.status === 'crossed'
        ? comparison.netEcoPayback.crossoverAtSec
        : null;

  const selX = vals.xOf(selectedSec);
  const crossX = crossoverSec !== null ? vals.xOf(crossoverSec) : null;
  const crossLabelX = crossX !== null ? Math.max(PAD_L + 42, Math.min(W - PAD_R - 44, crossX)) : null;
  const viewMeta = VIEWS.find((v) => v.id === view)!;

  return (
    <div className="sbx-macro-chart ds-subcard ds-grid-sm" data-testid="sbx-macro-chart">
      <div className="sbx-macro-chart-head ds-row-wrap-between">
        <div className="sbx-macro-view-seg ds-wrap" role="radiogroup" aria-label="趋势图指标视角" onKeyDown={radioKeyboard}>
          {VIEWS.map((v) => {
            const checked = view === v.id;
            return (
              <button
                key={v.id}
                type="button"
                role="radio"
                className={`ds-surface sbx-macro-view-btn${checked ? ' is-on' : ''}`}
                aria-checked={checked}
                tabIndex={checked ? 0 : -1}
                data-trend-view={v.id}
                onClick={() => setView(v.id)}
              >
                {v.label}
              </button>
            );
          })}
        </div>
        <div className="sbx-macro-legend ds-row-wrap ds-text2-xs" aria-label="图例">
          <span className="sbx-legend-item ds-row-sm">
            <svg width="22" height="12" viewBox="0 0 22 12" aria-hidden="true">
              <line x1="1" y1="6" x2="21" y2="6" stroke="var(--color-accent)" strokeWidth="2.5" />
              <circle cx="11" cy="6" r="3.5" fill="var(--color-accent)" />
            </svg>
            <span>A · {labelA}</span>
          </span>
          <span className="sbx-legend-item ds-row-sm">
            <svg width="22" height="12" viewBox="0 0 22 12" aria-hidden="true">
              <line x1="1" y1="6" x2="21" y2="6" stroke="var(--color-link)" strokeWidth="2.5" strokeDasharray="5 3" />
              <rect x="8" y="3" width="6" height="6" fill="var(--color-link)" />
            </svg>
            <span>B · {labelB}</span>
          </span>
        </div>
      </div>

      <div className="sbx-macro-svg-wrap">
        <svg
          className="sbx-macro-svg"
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={`${viewMeta.label}对比趋势图（0:00 至 ${formatClockSec(maxX)}）`}
          onClick={(e) => {
            if (!onSelectSec) return;
            const rect = e.currentTarget.getBoundingClientRect();
            if (!(rect.width > 0)) return;
            const svgX = ((e.clientX - rect.left) / rect.width) * W;
            const ratio = Math.max(0, Math.min(1, (svgX - PAD_L) / PLOT_W));
            onSelectSec(Math.round((ratio * maxX) / 10) * 10);
          }}
        >
          {/* 网格与 Y 轴 */}
          {vals.yTicks.map((tk, i) => (
            <g key={i}>
              <line x1={PAD_L} y1={tk.y} x2={W - PAD_R} y2={tk.y} stroke="var(--color-line)" strokeWidth="1" />
              <text x={PAD_L - 8} y={tk.y + 4} textAnchor="end" fontSize="13" fill="var(--color-muted)" className="num">
                {fmtYAxis(tk.v, view)}
              </text>
            </g>
          ))}

          {/* X 轴基线与时刻标签（padR=26 防右端裁切） */}
          <line x1={PAD_L} y1={PAD_T + PLOT_H} x2={W - PAD_R} y2={PAD_T + PLOT_H} stroke="var(--color-border)" strokeWidth="1" />
          {vals.xTicks.map((sec, idx) => {
            const x = vals.xOf(sec);
            const isLast = idx === vals.xTicks.length - 1;
            return (
              <g key={sec}>
                <line x1={x} y1={PAD_T + PLOT_H} x2={x} y2={PAD_T + PLOT_H + 5} stroke="var(--color-border)" strokeWidth="1" />
                <text x={x} y={H - 10} textAnchor={idx === 0 ? 'start' : isLast ? 'end' : 'middle'} fontSize="13" fill="var(--color-muted)" className="num">
                  {formatClockSec(sec)}
                </text>
              </g>
            );
          })}

          {/* 0 水平辅助线（仅净盈余出现负值时） */}
          {vals.yLo < 0 && vals.yHi > 0 && (
            <line
              x1={PAD_L}
              y1={vals.yOf(0)}
              x2={W - PAD_R}
              y2={vals.yOf(0)}
              stroke="var(--color-text-2)"
              strokeWidth="1"
              strokeDasharray="2 3"
              opacity="0.6"
            />
          )}

          {/* 交叉反超竖线与标签（14px） */}
          {crossX !== null && crossLabelX !== null && crossoverSec !== null && (
            <g>
              <line x1={crossX} y1={PAD_T} x2={crossX} y2={PAD_T + PLOT_H} stroke="var(--color-good)" strokeWidth="1.5" strokeDasharray="4 3" />
              <text x={crossLabelX} y={PAD_T - 6} textAnchor="middle" fontSize="14" fontWeight="700" fill="var(--color-good)" className="num">
                反超 {formatClockSec(crossoverSec)}
              </text>
            </g>
          )}

          {/* 当前观察时刻参考线 */}
          <line x1={selX} y1={PAD_T} x2={selX} y2={PAD_T + PLOT_H} stroke="var(--color-text-2)" strokeWidth="1.25" strokeDasharray="3 3" />

          {/* 曲线 A（实线 + 圆点） */}
          {vals.ptsA && <polyline fill="none" stroke="var(--color-accent)" strokeWidth="2.5" strokeLinejoin="round" points={vals.ptsA} />}
          {vals.endA && <circle cx={vals.endA.x} cy={vals.endA.y} r="4" fill="var(--color-accent)" />}

          {/* 曲线 B（粗虚线 + 方点） */}
          {vals.ptsB && <polyline fill="none" stroke="var(--color-link)" strokeWidth="2.5" strokeDasharray="6 4" strokeLinejoin="round" points={vals.ptsB} />}
          {vals.endB && <rect x={vals.endB.x - 3.5} y={vals.endB.y - 3.5} width="7" height="7" fill="var(--color-link)" />}
        </svg>
      </div>
    </div>
  );
}
