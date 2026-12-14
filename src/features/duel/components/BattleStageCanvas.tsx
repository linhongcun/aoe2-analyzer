/**
 * issue 2016：2D 战场 Canvas 容器（ResizeObserver + DPR、双主题即时重绘、动态 aria-label、前排清空条、>120ms 遮罩与弹性图例）。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { formatHp } from '../../../domain/hpFormat';
import type { Sim2dSpecialMechId } from '../../../domain/sim2d/types';
import { drawSim2dCanvas } from '../logic/sim2dCanvasRenderer';
import { observeSim2dTheme, readSim2dPalette } from '../logic/sim2dPalette';
import type { Sim2dFrameMetrics, Sim2dReplayViewModel } from '../logic/sim2dViewModel';
import { formatBuildingCanvasAria } from '../logic/sim2dViewModelBuildings';

const SPECIAL_LEGEND_META: Readonly<Partial<Record<Sim2dSpecialMechId, readonly [string, string]>>> = {
  'unit-aura': ['is-mech-unit-aura', '光环范围（源阵亡失效）'],
  'formation-aura': ['is-mech-formation-aura', '编队实时增益'],
  dismount: ['is-mech-dismount', '下马重生'],
  'secondary-projectile': ['is-mech-secproj', '主弹道 / 独立副弹丸'],
  'armor-strip': ['is-mech-strip', '破甲削减'],
  'dodge-shield': ['is-mech-shield', '躲箭护盾 / 格挡波纹'],
  'melee-shield': ['is-mech-melee-shield', '近战格挡盾 / 破盾波纹'],
  'melee-reflection': ['is-mech-melee-reflect', '近战反伤微闪'],
  'hussite-cover': ['is-mech-hussite', '后排 50% 远程减伤区'],
  'charge-attack': ['is-mech-charge', '蓄力就绪 / 爆发'],
  regen: ['is-mech-regen', '战斗回血'],
  'kill-scaling': ['is-mech-kill', '击杀成长叠层'],
  'on-hit-dot': ['is-mech-dot', '流血 / 箭毒持续伤害'],
  'on-hit-slow': ['is-mech-slow', '命中减速（-15%）'],
  'low-hp-transform': ['is-mech-transform', '低血破盾变身'],
  'death-heal': ['is-mech-death-heal', '同伴阵亡回血圈（6 格）'],
  'ranged-charge': ['is-mech-ranged-charge', '充能远程就绪 / 齐射'],
};

export interface BattleStageCanvasProps {
  readonly vm: Sim2dReplayViewModel;
  readonly metrics: Sim2dFrameMetrics;
  readonly showBuildingRanges?: boolean;
  readonly showPendingOverlay?: boolean;
}

function stageHeightForWidth(width: number, largeScale: boolean): number {
  if (width <= 480) return largeScale ? 200 : 180;
  if (width <= 720) return largeScale ? 284 : 252;
  if (largeScale) return Math.max(340, Math.min(390, Math.round(width * 0.38)));
  return Math.max(300, Math.min(340, Math.round(width * 0.34)));
}

export function BattleStageCanvas({ vm, metrics, showBuildingRanges = true, showPendingOverlay = false }: BattleStageCanvasProps) {
  const largeScale = vm.replay.unitCount > 120;
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState<{ width: number; height: number }>({ width: 640, height: largeScale ? 340 : 300 });
  const [redrawTick, setRedrawTick] = useState(0);

  const triggerRedraw = useCallback(() => {
    setRedrawTick((n) => n + 1);
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const measure = () => {
      const w = Math.max(240, Math.floor(host.clientWidth));
      const h = stageHeightForWidth(w, largeScale);
      setSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(host);
    return () => ro.disconnect();
  }, [largeScale]);

  useEffect(() => observeSim2dTheme(triggerRedraw), [triggerRedraw]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2);
    const targetW = Math.max(1, Math.round(size.width * dpr));
    const targetH = Math.max(1, Math.round(size.height * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const palette = readSim2dPalette();
    drawSim2dCanvas({
      ctx,
      width: size.width,
      height: size.height,
      vm,
      frameIndex: metrics.frameIndex,
      palette,
      showBuildingRanges,
      onIconReady: triggerRedraw,
    });
  }, [size.width, size.height, vm, metrics.frameIndex, showBuildingRanges, redrawTick, triggerRedraw]);

  const aCap = vm.retreatCapLines.find((l) => l.side === 'a');
  const bCap = vm.retreatCapLines.find((l) => l.side === 'b');
  const anyCapHit = vm.retreatCapLines.some((l) => l.hit);

  const env = vm.envView;
  const envAriaPart = env && !env.isDefault ? `，战场环境 ${env.envAndMultPhrase}` : '';
  const bldgAriaPart = vm.hasBuildings ? formatBuildingCanvasAria(metrics.a, metrics.b) : '';
  const ariaLabel = `2D 战场回放，时刻 ${Number(metrics.t.toFixed(2))} 秒，阶段 ${metrics.phase.label}${envAriaPart}；A 方存活 ${metrics.a.alive} / ${metrics.a.initial}，剩余总血量 ${formatHp(metrics.a.hp)}，已损资源 ${formatHp(metrics.a.lostTotal)}；B 方存活 ${metrics.b.alive} / ${metrics.b.initial}，剩余总血量 ${formatHp(metrics.b.hp)}，已损资源 ${formatHp(metrics.b.lostTotal)}${bldgAriaPart}`;

  return (
    <div
      className="br-stage-wrap ds-surface-2"
      data-blind-zone={metrics.blindSide ?? undefined}
      data-blind-zone-min-range={metrics.blindMinRange !== null ? formatHp(metrics.blindMinRange) : undefined}
      data-retreat-cap-a={aCap?.hit ? 'true' : aCap ? 'projected' : undefined}
      data-retreat-cap-b={bCap?.hit ? 'true' : bCap ? 'projected' : undefined}
      data-retreat-cap-hit={anyCapHit ? 'true' : undefined}
      data-env-elevation={env?.elevation ?? 'flat'}
      data-env-tf={env?.effectiveTf ?? 'open'}
    >
      {metrics.clearedBanners.length > 0 && (
        <div className="br-cleared-strip ds-row-wrap" role="status">
          {metrics.clearedBanners.map((b) => (
            <span key={`${b.side}-${b.rowIndex}`} className="br-cleared-pill ds-surface" data-t="replay-row-cleared">
              {b.tag} 前排清空 · {b.name} · <span className="num nw">0/{b.initial}</span> · <span className="num nw">@{Number(b.t.toFixed(2))}s</span>
            </span>
          ))}
        </div>
      )}

      <div className="br-canvas-host" ref={hostRef} style={{ height: size.height }}>
        <canvas
          ref={canvasRef}
          className="br-stage-canvas"
          data-t="replay-stage-canvas"
          role="img"
          aria-label={ariaLabel}
          style={{ width: size.width, height: size.height }}
        />
        {showPendingOverlay && (
          <div className="br-pending-overlay" data-t="replay-pending-overlay" role="status">
            <span>正在后台推演 2D 战场…</span>
          </div>
        )}
      </div>

      <div className="br-legend ds-wrap ds-muted-xs" aria-label="画布图例">
        <span className="br-legend-item ds-inline-sm">
          <i className="br-dot is-a-active" aria-hidden="true" />A 阵营（实心箭头）
        </span>
        <span className="br-legend-item ds-inline-sm">
          <i className="br-dot is-b-active" aria-hidden="true" />B 阵营（双环箭头）
        </span>
        {vm.hasRangedOrAoe && (
          <span className="br-legend-item ds-inline-sm">
            <i className="br-dot is-proj" aria-hidden="true" />
            弹道 / 溅射 / 穿透
          </span>
        )}
        <span className="br-legend-item ds-inline-sm">
          <i className="br-dot is-dead" aria-hidden="true" />
          阵亡位置
        </span>
        {vm.retreatCapLines.length > 0 && (
          <span className="br-legend-item ds-inline-sm">
            <i className={`br-dot is-retreat-cap${anyCapHit ? ' is-hit' : ''}`} aria-hidden="true" />
            40 格退距线
          </span>
        )}
        {env?.highSide && (
          <span className="br-legend-item ds-inline-sm" data-t="replay-legend-elevation">
            <i className={`br-dot is-env-high ${env.hasAnyCivPassive ? 'is-passive' : env.highSide === 'a' ? 'is-a' : 'is-b'}`} aria-hidden="true" />
            {env.highSide.toUpperCase()} 占高地坡区
          </span>
        )}
        {env?.effectiveTf === 'chokepoint' && (
          <span className="br-legend-item ds-inline-sm" data-t="replay-legend-chokepoint">
            <i className="br-dot is-env-choke" aria-hidden="true" />
            窄口 4.0 格壁面
          </span>
        )}
        {env?.effectiveTf === 'staggered' && (
          <span className="br-legend-item ds-inline-sm" data-t="replay-legend-staggered">
            <i className="br-dot is-env-stagger" aria-hidden="true" />
            散阵 2.0× 错排
          </span>
        )}
        {vm.hasBuildings && (
          <>
            <span className="br-legend-item ds-inline-sm" data-t="replay-legend-bldg-sq">
              <i className="br-dot is-bldg-sq" aria-hidden="true" />
              防御建筑（方座 / 驻军徽章）
            </span>
            <span className="br-legend-item ds-inline-sm" data-t="replay-legend-bldg-proj">
              <i className="br-dot is-bldg-proj" aria-hidden="true" />
              实线主弹 / 虚线驻军副弹
            </span>
            <span className="br-legend-item ds-inline-sm" data-t="replay-legend-bldg-range">
              <i className="br-dot is-bldg-range" aria-hidden="true" />
              {vm.hasAnyBuildingMinRange ? '射程圈 / 琥珀近射孔死角' : '建筑射程圈'}
            </span>
            <span className="br-legend-item ds-inline-sm" data-t="replay-legend-bldg-eject">
              <i className="br-dot is-bldg-eject" aria-hidden="true" />
              废墟 / 绿环爆塔弹出驻军
            </span>
          </>
        )}
        {vm.activeLegendMechs.map((mechId) => {
          const meta = SPECIAL_LEGEND_META[mechId];
          if (!meta) return null;
          const [dotClass, label] = meta;
          return (
            <span key={mechId} className="br-legend-item ds-inline-sm" data-t={`replay-legend-${mechId}`}>
              <i className={`br-dot ${dotClass}`} aria-hidden="true" />
              {label}
            </span>
          );
        })}
      </div>
    </div>
  );
}
