import { useId } from 'react';
import { formatMeleeCaption, isLargeAggregate, type BattleReplayModel, type BattleReplaySnapshot } from '../../../domain/battleReplay';
import { formatHp } from '../../../domain/hpFormat';
import { computeRetreatCapLines } from '../logic/duelKiteView';

interface BattleStageSvgProps { model: BattleReplayModel; snap: BattleReplaySnapshot; isCompact: boolean; isNarrow: boolean }

const r1 = (v: number) => String(Math.round(v * 10) / 10);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const estimateSvgTextWidth = (text: string) =>
  Math.ceil([...text].reduce((w, ch) => w + (/[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/u.test(ch) ? 12.6 : 7.4), 0));

const LEGEND_ITEMS = [
  ['is-a-active', 'A 当刻可出手'],
  ['is-a-wait', 'A 后排候补'],
  ['is-b-active', 'B 当刻可出手'],
  ['is-b-wait', 'B 后排候补'],
  ['is-contact', '接触线'],
] as const;

export function BattleStageSvg({ model, snap, isCompact, isNarrow }: BattleStageSvgProps) {
  const arrowId = useId();
  const W = isNarrow ? 340 : 760, H = isNarrow ? 196 : 220;
  const padL = isNarrow ? 54 : 112, padR = padL, trackW = W - padL - padR;
  const rulerY = 24, laneY = isNarrow ? 98 : 108, footY = H - 22;
  const { minX, span, originX } = model.bounds;
  const toX = (worldX: number) => padL + ((worldX - minX) / span) * trackW;
  const xA = clamp(toX(snap.aPos), padL, W - padR);
  const xB = clamp(toX(snap.bPos), padL, W - padR);
  const contactLineX = model.trace.contactX !== null ? clamp(toX(model.trace.contactX), padL, W - padR) : null;
  const retreatCapLines = computeRetreatCapLines(model);
  const compactDots = isCompact || isLargeAggregate(model);

  const ticks = [0, 0.5, 1].map((ratio) => {
    const rel = Math.round((minX + span * ratio - originX) * 10) / 10;
    return { x: padL + trackW * ratio, label: Math.abs(rel) < 0.05 ? '0' : `${rel > 0 ? '+' : ''}${r1(rel)}` };
  });

  const blindZone = (() => {
    const bz = snap.blindZone;
    if (!bz) return null;
    const sb = (bz.side === 'a' ? snap.aRows : snap.bRows)[bz.rowIndex]?.setback ?? 0;
    if (bz.side === 'b') {
      const right = clamp(toX(snap.bPos + sb), padL, W - padR);
      const left = clamp(toX(snap.bPos + sb - bz.minRange), padL, right);
      return { side: bz.side, x: left, w: Math.max(8, right - left), minRange: bz.minRange };
    }
    const left = clamp(toX(snap.aPos - sb), padL, W - padR);
    const right = clamp(toX(snap.aPos - sb + bz.minRange), left, W - padR);
    return { side: bz.side, x: left, w: Math.max(8, right - left), minRange: bz.minRange };
  })();

  const rangedArcs: { key: string; d: string; color: string }[] = [];
  for (const [side, rows, snaps, pos, foeAlive, endX, dir, color] of [
    ['a', model.a.rows, snap.aRows, snap.aPos, snap.bAlive, xB, -1, 'var(--color-accent)'],
    ['b', model.b.rows, snap.bRows, snap.bPos, snap.aAlive, xA, 1, 'var(--color-link)'],
  ] as const) {
    const idx = rows.findIndex((r, i) => r.ranged && (snaps[i]?.active ?? 0) > 0);
    if (idx < 0 || foeAlive <= 0) continue;
    const startX = clamp(toX(pos + dir * (snaps[idx]?.setback ?? 0)), padL, W - padR);
    const arcCount = model.kind === 'one' ? 1 : Math.min(3, Math.max(1, Math.ceil((snaps[idx]?.active ?? 1) / 8)));
    for (let i = 0; i < arcCount; i++) {
      const dy = (i - (arcCount - 1) / 2) * 14;
      rangedArcs.push({
        key: `arc-${side}-${i}`,
        d: `M ${startX.toFixed(1)} ${(laneY + dy).toFixed(1)} Q ${((startX + endX) / 2).toFixed(1)} ${(laneY - (28 + i * 10)).toFixed(1)} ${endX.toFixed(1)} ${(laneY + dy * 0.4).toFixed(1)}`,
        color,
      });
    }
  }

  const renderSide = (side: 'a' | 'b') => {
    const isA = side === 'a', xFront = isA ? xA : xB, dir = isA ? -1 : 1;
    const color = isA ? 'var(--color-accent)' : 'var(--color-link)', soft = isA ? 'var(--color-accent-soft)' : 'var(--color-link-soft)';
    const alive = isA ? snap.aAlive : snap.bAlive, active = isA ? snap.aActive : snap.bActive;
    const wait = Math.max(0, alive - active), dead = Math.max(0, (isA ? model.a.totalInitial : model.b.totalInitial) - alive);
    const frontMeta = isA ? model.a.rows[snap.aFrontRow] : model.b.rows[snap.bFrontRow];
    const frontSnap = isA ? snap.aRows[snap.aFrontRow] : snap.bRows[snap.bFrontRow];

    if (alive <= 0) {
      return (
        <g key={`side-${side}`} data-t={`replay-dead-${side}`}>
          <rect x={clamp(xFront + dir * 24 - 28, 6, W - 62)} y={laneY - 18} width={56} height={36} rx={6} fill="var(--color-surface)" fillOpacity={0.7} stroke="var(--color-border)" strokeDasharray="4 3" />
          <text x={clamp(xFront + dir * 24, 34, W - 34)} y={laneY + 4} textAnchor="middle" fontSize={12} fill="var(--color-muted)">全灭</text>
        </g>
      );
    }

    if (model.kind === 'one' && frontMeta && frontSnap) {
      const hpRatio = frontMeta.maxHpPerUnit > 0 ? clamp(frontSnap.hp / frontMeta.maxHpPerUnit, 0, 1) : 0;
      const cx = clamp(xFront + dir * 14, 24, W - 24), barW = 46;
      const sil = frontSnap.silencedByMinRange;
      return (
        <g key={`side-${side}`}>
          <circle cx={cx} cy={laneY} r={13} fill={sil ? 'var(--color-warn-soft)' : color} stroke={sil ? 'var(--color-warn)' : color} strokeWidth={2} data-t={`replay-token-${side}`} />
          <text x={cx} y={laneY + 4} textAnchor="middle" fontSize={12} fontWeight={700} fill={sil ? 'var(--color-warn)' : 'var(--color-on-accent)'}>{isA ? 'A' : 'B'}</text>
          <rect x={cx - barW / 2} y={laneY + 20} width={barW} height={6} rx={3} fill="var(--color-control)" />
          <rect x={cx - barW / 2} y={laneY + 20} width={barW * hpRatio} height={6} rx={3} fill={color} />
          <text x={cx} y={laneY + 40} textAnchor="middle" fontSize={12} fill="var(--color-text)">{formatHp(frontSnap.hp)}</text>
        </g>
      );
    }

    const multiDepth = Boolean(frontMeta && !frontMeta.ranged && frontMeta.canFightAtMultipleDepths && (frontSnap?.ranks ?? 0) > 1 && !compactDots);
    const cols = multiDepth ? Math.min(3, frontSnap!.ranks) : 1;
    const perCol = compactDots ? 5 : multiDepth ? 4 : 6;
    const shownActive = Math.min(Math.max(active, alive > 0 ? 1 : 0), cols * perCol);
    const dotR = isNarrow ? 3.5 : 4.5, colGap = isNarrow ? 9 : 12, rowGap = isNarrow ? 11 : 13;
    const waitBoxW = isNarrow ? 48 : 68;
    const waitX = clamp(xFront + dir * (18 + cols * colGap + (isNarrow ? 18 : 34)) - waitBoxW / 2, 4, W - waitBoxW - 4);
    const deadX = isA ? 6 : W - (isNarrow ? 44 : 64);
    const deadOverlapsWait = wait > 0 && (isA ? waitX < deadX + 58 + 6 : waitX + waitBoxW > deadX - 6);
    const deadTop = deadOverlapsWait ? laneY + 28 : laneY - 19;

    return (
      <g key={`side-${side}`}>
        {multiDepth && cols > 1 && (
          <line x1={clamp(xFront + dir * 10, 10, W - 10)} y1={laneY} x2={clamp(xFront + dir * (10 + (cols - 1) * colGap), 10, W - 10)} y2={laneY} stroke={color} strokeWidth={2} strokeOpacity={0.45} />
        )}
        {Array.from({ length: shownActive }, (_, i) => {
          const col = Math.floor(i / perCol), row = i % perCol, inCol = Math.min(perCol, shownActive - col * perCol);
          return <circle key={`${side}-d-${i}`} cx={clamp(xFront + dir * (10 + col * colGap), 10, W - 10)} cy={laneY + (row - (inCol - 1) / 2) * rowGap} r={dotR} fill={color} fillOpacity={active > 0 ? 0.95 : 0.45} />;
        })}
        {active > 0 && (
          <text
            x={clamp(xFront + dir * 12, 8, W - 8)}
            y={laneY - 38}
            textAnchor={isA ? 'end' : 'start'}
            fontSize={12}
            fontWeight={600}
            fill="var(--color-text)"
          >
            {multiDepth ? `${frontSnap!.ranks}排·当刻 ${active}` : `当刻 ${active}`}
          </text>
        )}
        {wait > 0 && (
          <g>
            <rect x={waitX} y={laneY - 22} width={waitBoxW} height={44} rx={6} fill={soft} fillOpacity={0.85} stroke={color} strokeDasharray="4 3" strokeWidth={1.2} />
            <text x={waitX + waitBoxW / 2} y={laneY - 3} textAnchor="middle" fontSize={12} fill="var(--color-text)">候补</text>
            <text x={waitX + waitBoxW / 2} y={laneY + 13} textAnchor="middle" fontSize={12} fontWeight={600} fill="var(--color-text)">{wait}</text>
          </g>
        )}
        {!isNarrow && dead > 0 && (
          <g>
            <rect x={deadX} y={deadTop} width={58} height={38} rx={6} fill="var(--color-surface)" fillOpacity={0.65} stroke="var(--color-border)" />
            <text x={deadX + 29} y={deadTop + 16} textAnchor="middle" fontSize={12} fill="var(--color-muted)">阵亡</text>
            <text x={deadX + 29} y={deadTop + 32} textAnchor="middle" fontSize={12} fill="var(--color-muted)">{dead}</text>
          </g>
        )}
      </g>
    );
  };

  const bottomCaption = (() => {
    if (snap.phase === 'disengaged') return `双方脱离接战（间距 ${r1(snap.gap)} 格）`;
    if (snap.phase === 'kiting') return `远程拉扯后撤 · 间距 ${r1(snap.gap)} 格`;
    if (snap.phase === 'row-shift') return `前排清空 · 推进换行（间距 ${r1(snap.gap)} 格）`;
    if (snap.phase === 'ended') {
      return model.kind === 'one'
        ? `终局 · 用时 ${r1(model.duration)} 秒`
        : `终局 · 全场峰值 ${model.aPeakActive} vs ${model.bPeakActive}`;
    }
    if (snap.phase === 'melee') return formatMeleeCaption(model, snap);
    if (snap.phase === 'opening' && snap.openingSide) {
      const sideMeta = snap.openingSide === 'a' ? model.a : model.b;
      const shooter = sideMeta.rows.find((r) => r.ranged) ?? sideMeta.rows[0];
      const fs = model.contact.firstStrike;
      if (shooter) return `${snap.openingSide.toUpperCase()} ${shooter.name}射程 ${r1(shooter.rng)} 格${fs ? `（先手 ${r1(fs.duration)} 秒 · ${fs.volleys} 轮）` : ''}`;
    }
    return blindZone ? `最小射程盲区（< ${formatHp(blindZone.minRange)} 格停火）` : `初始间距 ${r1(model.trace.initialGap)} 格`;
  })();

  const clearedBadges = model.kind === 'mixed'
    ? snap.clearedEvents.filter((ev) => { const m = ev.side === 'a' ? model.a : model.b; return m.rows.length > 1 && ev.rowIndex < m.rows.length - 1; })
    : [];
  const capW = Math.min(W - 12, Math.max(184, estimateSvgTextWidth(bottomCaption) + 24));

  return (
    <div className="br-stage-wrap ds-surface-2">
      {clearedBadges.length > 0 && (
        <div className="br-cleared-strip ds-row-wrap" data-t="replay-cleared-badges" role="status" aria-label="已清空前排记录">
          {clearedBadges.map((ev) => {
            const tag = `${ev.side.toUpperCase()}${ev.rowIndex + 1}`;
            return (
              <span key={`clr-${ev.side}-${ev.rowIndex}`} className="br-cleared-pill ds-inline-wrap ds-tone-warn" data-t="replay-row-cleared" data-row-tag={tag}>
                <span className="nw">{tag} 前排清空</span><span aria-hidden="true">·</span>
                <span>{(ev.side === 'a' ? model.a : model.b).rows[ev.rowIndex]?.name ?? ''}</span>
                <span className="num nw">0/{ev.initial}</span><span aria-hidden="true">·</span><span className="num nw">@{r1(ev.t)}s</span>
              </span>
            );
          })}
        </div>
      )}
      <svg className="br-stage-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`开阔平地战线画布：${snap.phaseLabel}，阵线间距 ${r1(snap.gap)} 格`} data-t="replay-stage-svg">
        <defs>
          <marker id={arrowId} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--color-warn)" />
          </marker>
        </defs>
        <line x1={padL} y1={rulerY} x2={W - padR} y2={rulerY} stroke="var(--color-border)" strokeWidth={1} />
        {ticks.map((tk, i) => (
          <g key={i}>
            <line x1={tk.x} y1={rulerY - 4} x2={tk.x} y2={rulerY + 4} stroke="var(--color-muted)" strokeWidth={1} />
            <text x={tk.x} y={rulerY - 8} textAnchor="middle" fontSize={12} fill="var(--color-muted)">{tk.label}</text>
          </g>
        ))}
        <line x1={padL} y1={laneY} x2={W - padR} y2={laneY} stroke="var(--color-line)" strokeWidth={2} />
        {blindZone && (
          <g data-t="replay-blind-zone" data-side={blindZone.side} data-min-range={blindZone.minRange}>
            <rect x={blindZone.x} y={laneY - 34} width={blindZone.w} height={68} rx={4} fill="var(--color-warn-soft)" fillOpacity={0.75} stroke="var(--color-warn)" strokeDasharray="4 3" strokeWidth={1} />
          </g>
        )}
        {retreatCapLines.map((line) => {
          const lx = clamp(toX(line.x), padL, W - padR);
          return (
            <g key={`cap-${line.side}`} data-t="replay-retreat-cap" data-side={line.side} data-hit={line.hit ? 'true' : 'false'}>
              <line x1={lx} y1={rulerY + 6} x2={lx} y2={footY - 22} stroke={line.hit ? 'var(--color-warn)' : 'var(--color-muted)'} strokeWidth={1.5} strokeDasharray="4 3" strokeOpacity={0.85} />
            </g>
          );
        })}
        {contactLineX !== null && (
          <g data-t="replay-contact-line">
            <line x1={contactLineX} y1={rulerY + 6} x2={contactLineX} y2={footY - 22} stroke="var(--color-bad)" strokeWidth={1.5} strokeDasharray="4 4" strokeOpacity={0.75} />
          </g>
        )}
        {rangedArcs.map((arc) => <path key={arc.key} d={arc.d} fill="none" stroke={arc.color} strokeWidth={1.6} strokeOpacity={0.85} className="br-arc" />)}
        {clearedBadges.map((ev) => {
          const cx = clamp(toX(ev.x), padL + 10, W - padR - 10), targetX = ev.side === 'a' ? xA : xB;
          return (
            <g key={`clr-pin-${ev.side}-${ev.rowIndex}`} data-t="replay-row-cleared-pin">
              <line x1={cx} y1={rulerY} x2={cx} y2={rulerY + 8} stroke="var(--color-warn)" strokeWidth={1.5} />
              <circle cx={cx} cy={rulerY + 9} r={2.5} fill="var(--color-warn)" />
              {Math.abs(targetX - cx) > 10 && (
                <path d={`M ${targetX.toFixed(1)} ${(footY - 26).toFixed(1)} L ${cx.toFixed(1)} ${(footY - 26).toFixed(1)}`} fill="none" stroke="var(--color-warn)" strokeWidth={1.6} strokeDasharray="4 3" markerEnd={`url(#${arrowId})`} />
              )}
            </g>
          );
        })}
        {renderSide('a')}
        {renderSide('b')}
        <g data-t="replay-bottom-caption">
          <rect
            x={W / 2 - capW / 2}
            y={footY - 14}
            width={capW}
            height={22}
            rx={11}
            fill={snap.phase === 'melee' ? (snap.expanding ? 'var(--color-warn-soft)' : 'var(--color-bad-soft)') : 'var(--color-surface)'}
            stroke={snap.phase === 'melee' ? (snap.expanding ? 'var(--color-warn)' : 'var(--color-bad)') : 'var(--color-border)'}
            strokeWidth={1}
          />
          <text
            x={W / 2}
            y={footY + 1}
            textAnchor="middle"
            fontSize={12}
            fontWeight={600}
            fill={snap.phase === 'melee' ? (snap.expanding ? 'var(--color-warn)' : 'var(--color-bad)') : 'var(--color-text-2)'}
          >
            {bottomCaption}
          </text>
        </g>
      </svg>
      <div className="br-legend ds-row-wrap ds-text2-xs" aria-hidden="true">
        {LEGEND_ITEMS.map(([cls, text]) => <span key={cls} className="br-legend-item ds-inline-sm"><i className={`br-dot ${cls}`} /> {text}</span>)}
        {retreatCapLines.length > 0 && (
          <span className="br-legend-item ds-inline-sm" data-t="replay-legend-retreat-cap">
            <i className={`br-dot is-retreat-cap${retreatCapLines.some((l) => l.hit) ? ' is-hit' : ''}`} /><span className="num nw">40 格</span>退距线
          </span>
        )}
      </div>
    </div>
  );
}
