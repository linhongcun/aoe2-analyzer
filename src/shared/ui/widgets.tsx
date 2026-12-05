import { Fragment, useEffect, useRef, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { buildRadarSeriesGeometry, type RadarEmptySideBadge } from '../../domain/compareRadar';
import { linkify } from '../../domain/linker';
import { useCore } from '../../data/hooks';
import { Icon } from './Icon';

const SIGN_OR_MUL = String.raw`(?:[#+＋−-]\s*|×\s*)?`;
const NUM_ATOM = String.raw`${SIGN_OR_MUL}\d+(?:\.\d+)?`;
const NUM_PART = String.raw`${NUM_ATOM}(?:\s*\/\s*${NUM_ATOM}|\s*[–—]\s*${NUM_ATOM}|-(?=\d)${NUM_ATOM})*`;
const UNIT_PART = String.raw`%|HP\/min\b|DPS\b|HP\/游戏分钟|HP\/游戏秒|HP\/分|HP\b|金\/分|食\/分|食物\/秒|个村民|名村民|人口空间|人口|生命值|每分钟|秒|分钟|木材|食物|黄金|石料|资源|头绵羊|个模板|艘渔船|艘|格溅射|格范围内|格范围|射程|攻击力|攻击|护甲|格|片果树丛|片|个单位|个|项|枚圣物|枚|箭|攻|甲|木|食|金|倍|维|轴|国|种|档`;
const NUM_UNIT_RE = new RegExp(`(${NUM_PART}(?:\\s*(?:${UNIT_PART}))?)`, 'g');

/** 将文本中的符号/斜杠数值与「数字+单位」包裹 .num.nw，避免窄屏折行。 */
export function NumWrappedText({ text }: { text: string }) {
  return (
    <>
      {text.split(NUM_UNIT_RE).map((part, index) =>
        index % 2 ? (
          <span className="num nw" key={index}>
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </>
  );
}

/** 自动链接单位/科技名称；nl=true 时把换行渲染为 <br>；wrapNums=true 时对非链接文本包裹 .num.nw */
export function Linked({ text, nl, wrapNums = false }: { text: string; nl?: boolean; wrapNums?: boolean }) {
  const core = useCore();
  const segs = core ? linkify(text, core.linker) : [{ text }];
  const renderLine = (line: string) => (wrapNums ? <NumWrappedText text={line} /> : line);
  const br = (s: string) =>
    nl
      ? s.split('\n').map((p, i) => (
          <Fragment key={i}>
            {i > 0 && <br />}
            {renderLine(p)}
          </Fragment>
        ))
      : renderLine(s);
  return (
    <>
      {segs.map((s, i) =>
        s.href ? (
          <Link key={i} className={s.kind === 'tech' ? 'ulink tlink' : 'ulink'} to={'/' + s.href}>
            {s.text}
          </Link>
        ) : (
          <Fragment key={i}>{br(s.text)}</Fragment>
        ),
      )}
    </>
  );
}

/** 以 Lucide chevron 分隔的开局步骤 */
export function Steps({ s }: { s: string }) {
  return (
    <>
      {s.split('->').map((x, i) => (
        <Fragment key={i}>
          {i > 0 && (
            <span className="sep">
              <Icon name="chevron-right" />
            </span>
          )}
          {x.trim()}
        </Fragment>
      ))}
    </>
  );
}
export function Join({ items, sep }: { items: ReactNode[]; sep: ReactNode }) {
  return (
    <>
      {items.map((x, i) => (
        <Fragment key={i}>
          {i > 0 && sep}
          {x}
        </Fragment>
      ))}
    </>
  );
}

export interface RadarSeries {
  label: string;
  values: readonly (number | null)[];
}

/** 通用正 N 边形能力雷达图（canvas，承接 Issue 1563 陆战 7 轴与 Issue 1565 海战 6 轴）；颜色从设计令牌读取。 */
export function Radar({
  axes,
  series,
  id,
  label,
  showVertexDots = false,
  emptySideBadges,
}: {
  axes: readonly (string | readonly string[])[];
  series: readonly RadarSeries[];
  id?: string;
  label?: string;
  showVertexDots?: boolean;
  emptySideBadges?: readonly (RadarEmptySideBadge | null)[];
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    const x = cv?.getContext('2d');
    if (!cv || !x || axes.length < 3) return;
    const draw = () => {
      const css = getComputedStyle(cv);
      const tok = (name: string) => css.getPropertyValue(name).trim();
      const COL = [tok('--color-accent'), tok('--color-link')];
      const fontNum = tok('--font-num') || 'sans-serif';
      const fontSans = tok('--font-sans') || 'sans-serif';
      const tickFont = `${tok('--fs-xs') || '12px'} ${fontNum}`;
      const labelFont = `${tok('--fs-sm') || '13px'} ${fontNum}`;
      const hasLongLabel = axes.some((l) => Array.isArray(l) || l.length >= 5);
      const W = cv.width,
        H = cv.height,
        cx = W / 2,
        cy = H / 2,
        n = axes.length;
      const dynamic = showVertexDots || series.some((s) => s.values.some((v) => v === null));
      const R = dynamic ? 146 : Math.min(W, H) / 2 - (hasLongLabel ? 72 : 44);
      const ang = (i: number) => (i / n) * 2 * Math.PI - Math.PI / 2;
      x.clearRect(0, 0, W, H);
      x.setLineDash([]);
      x.globalAlpha = 1;
      x.textBaseline = 'alphabetic';
      x.textAlign = 'center';

      if (!dynamic) {
        for (let r = 1; r <= 5; r++) {
          x.beginPath();
          for (let i = 0; i <= n; i++) {
            const p = (R * r) / 5;
            x.lineTo(cx + p * Math.cos(ang(i)), cy + p * Math.sin(ang(i)));
          }
          x.strokeStyle = tok('--color-border');
          x.lineWidth = 1;
          x.stroke();
          x.font = tickFont;
          x.fillStyle = tok('--color-muted');
          x.textAlign = 'left';
          x.fillText(String(r * 2), cx + 4, cy - (R * r) / 5 + 11);
        }
        x.font = labelFont;
        axes.forEach((l, i) => {
          const a = ang(i);
          const cosA = Math.cos(a);
          const sinA = Math.sin(a);
          x.beginPath();
          x.moveTo(cx, cy);
          x.lineTo(cx + R * cosA, cy + R * sinA);
          x.strokeStyle = tok('--color-border');
          x.stroke();
          x.fillStyle = tok('--color-text');
          if (!hasLongLabel) {
            x.textAlign = 'center';
            x.fillText(String(l), cx + (R + 24) * cosA, cy + (R + 20) * sinA + 4);
          } else {
            const lines = Array.isArray(l) ? l : [l];
            const lineH = 16;
            if (Math.abs(cosA) < 0.15) {
              x.textAlign = 'center';
              const vy = cy + (R + 22) * sinA;
              lines.forEach((ln, k) => x.fillText(ln, cx, vy + (k - (lines.length - 1) / 2) * lineH + 4));
            } else if (cosA > 0) {
              x.textAlign = 'left';
              const vx = cx + R * cosA + 10;
              const vy = cy + R * sinA;
              lines.forEach((ln, k) => x.fillText(ln, vx, vy + (k - (lines.length - 1) / 2) * lineH + 4));
            } else {
              x.textAlign = 'right';
              const vx = cx + R * cosA - 10;
              const vy = cy + R * sinA;
              lines.forEach((ln, k) => x.fillText(ln, vx, vy + (k - (lines.length - 1) / 2) * lineH + 4));
            }
          }
        });
        series.forEach((s, k) => {
          const color = COL[k % COL.length]!;
          x.beginPath();
          s.values.slice(0, n).forEach((val, i) => {
            const clamped = Math.max(0, Math.min(10, val ?? 0));
            x.lineTo(cx + ((R * clamped) / 10) * Math.cos(ang(i)), cy + ((R * clamped) / 10) * Math.sin(ang(i)));
          });
          x.closePath();
          x.globalAlpha = 0.28;
          x.fillStyle = color;
          x.fill();
          x.globalAlpha = 1;
          x.strokeStyle = color;
          x.lineWidth = 2;
          x.stroke();
          x.lineWidth = 1;
        });
        return;
      }

      // Dynamic no-gold radar: grid -> fills -> dashed bridges -> solid edges -> vertices -> labels/badges.
      x.lineWidth = 1.25;
      for (let r = 1; r <= 5; r++) {
        x.beginPath();
        for (let i = 0; i <= n; i++) {
          const p = (R * r) / 5;
          x.lineTo(cx + p * Math.cos(ang(i)), cy + p * Math.sin(ang(i)));
        }
        x.strokeStyle = tok('--color-border');
        x.stroke();
        x.font = `500 16.5px ${fontNum}`;
        x.fillStyle = tok('--color-muted');
        x.textAlign = 'left';
        x.fillText(String(r * 2), cx + 4, cy - (R * r) / 5 + 11);
      }
      axes.forEach((_, i) => {
        const a = ang(i);
        x.beginPath();
        if (emptySideBadges?.[i]?.side === -1) x.setLineDash([4, 4]);
        x.moveTo(cx, cy);
        x.lineTo(cx + R * Math.cos(a), cy + R * Math.sin(a));
        x.strokeStyle = tok('--color-border');
        x.stroke();
        x.setLineDash([]);
      });

      const geoms = series.map((s) => buildRadarSeriesGeometry(s.values, n, cx, cy, R));
      geoms.forEach((geom, k) => {
        if (geom.fillPoints.length < 3) return;
        x.beginPath();
        geom.fillPoints.forEach((pt, i) => (i === 0 ? x.moveTo(pt.x, pt.y) : x.lineTo(pt.x, pt.y)));
        x.closePath();
        x.globalAlpha = 0.22;
        x.fillStyle = COL[k % COL.length]!;
        x.fill();
        x.globalAlpha = 1;
      });
      geoms.forEach((geom, k) => {
        x.strokeStyle = COL[k % COL.length]!;
        x.lineWidth = 2.4;
        x.globalAlpha = 0.92;
        x.setLineDash([7, 5]);
        for (const [p0, p1] of geom.dashedBridges) {
          x.beginPath();
          x.moveTo(p0.x, p0.y);
          x.lineTo(p1.x, p1.y);
          x.stroke();
        }
        x.setLineDash([]);
        x.globalAlpha = 1;
      });
      geoms.forEach((geom, k) => {
        x.strokeStyle = COL[k % COL.length]!;
        x.lineWidth = 2.5;
        x.globalAlpha = 1;
        for (const [p0, p1] of geom.solidEdges) {
          x.beginPath();
          x.moveTo(p0.x, p0.y);
          x.lineTo(p1.x, p1.y);
          x.stroke();
        }
      });
      geoms.forEach((geom, k) => {
        const color = COL[k % COL.length]!;
        for (const pt of geom.dots) {
          x.beginPath();
          x.arc(pt.x, pt.y, 4.6, 0, Math.PI * 2);
          x.fillStyle = color;
          x.fill();
          x.lineWidth = 2;
          x.strokeStyle = tok('--color-bg');
          x.stroke();
        }
      });

      x.font = `600 18px ${fontSans}`;
      axes.forEach((l, i) => {
        const a = ang(i);
        const cosA = Math.cos(a);
        const sinA = Math.sin(a);
        const badge = emptySideBadges?.[i] ?? null;
        const vertical = Math.abs(sinA) > 0.82;
        const labelDist = R + (badge && vertical ? (sinA > 0 ? 28 : 38) : 30);
        const unclampedX = cx + labelDist * cosA;
        x.font = `600 18px ${fontSans}`;
        const halfLabel = Math.max(18, x.measureText(String(l)).width / 2);
        const lx = Math.max(halfLabel + 10, Math.min(W - halfLabel - 10, unclampedX));
        const ly = cy + labelDist * sinA + (vertical ? 0 : 6);
        x.fillStyle = tok('--color-text');
        x.textAlign = 'center';
        x.fillText(String(l), lx, ly);
        if (!badge) return;
        x.font = `600 16.5px ${fontSans}`;
        const text = badge.text;
        const textW = x.measureText(text).width;
        const halfW = (9.6 + 7 + textW) / 2;
        const bx = Math.max(halfW + 10, Math.min(W - halfW - 10, lx));
        const by = ly + 19;
        const color = badge.side === -1 ? tok('--color-muted') : COL[badge.side]!;
        const ringX = bx - halfW + 4.8;
        x.beginPath();
        x.arc(ringX, by, 4.8, 0, Math.PI * 2);
        x.fillStyle = tok('--color-bg');
        x.fill();
        x.lineWidth = 2.4;
        x.strokeStyle = color;
        x.stroke();
        x.fillStyle = color;
        x.textAlign = 'left';
        x.fillText(text, ringX + 4.8 + 7, by + 6);
      });
      x.textAlign = 'center';
      x.lineWidth = 1;
    };
    draw();
    const theme = new MutationObserver(draw);
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => theme.disconnect();
  }, [axes, series, showVertexDots, emptySideBadges]);
  return <canvas id={id} ref={ref} width={440} height={440} role={label ? 'img' : undefined} aria-label={label} />;
}

export function SearchInput({
  id,
  value,
  onChange,
  placeholder,
  describedBy,
  label,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  describedBy?: string;
  label?: string;
}) {
  return (
    <span className="sw">
      <Icon name="search" className="ic sic" />
      <input id={id} value={value} placeholder={placeholder} aria-label={label} aria-describedby={describedBy} onChange={(e) => onChange(e.target.value)} />
    </span>
  );
}
export const Loading = () => <p className="note">加载中…</p>;
