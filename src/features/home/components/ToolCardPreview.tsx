import { useState } from 'react';
import {
  previewIconPath,
  previewResourcePath,
  TOOL_PREVIEW_SAMPLES,
  type ToolPreviewKey,
} from '../toolPreviewSamples';

const previewAssetUrl = (relPath: string) => `${import.meta.env.BASE_URL}img/${relPath}`;

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function buildStepPath(values: readonly number[], maxVal: number): string {
  const x0 = 2;
  const xSpan = 88;
  const yBottom = 37;
  const ySpan = 34;
  const denom = Math.max(1, values.length - 1);
  const safeMax = Math.max(1, maxVal);
  const firstX = round1(x0);
  const firstY = round1(yBottom - ((values[0] ?? 0) / safeMax) * ySpan);
  let d = `M${firstX} ${firstY}`;
  for (let i = 1; i < values.length; i++) {
    const x = round1(x0 + (i / denom) * xSpan);
    const y = round1(yBottom - ((values[i] ?? 0) / safeMax) * ySpan);
    d += `H${x}V${y}`;
  }
  return d;
}

function PreviewSlot({
  relPath,
  fallback,
  size,
  className,
}: {
  relPath: string | null;
  fallback: string;
  size: number;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const showImage = relPath !== null && !failed;
  return (
    <span className={`home-pv-slot${showImage ? '' : ' is-fallback'}${className ? ` ${className}` : ''}`}>
      {showImage ? (
        <img
          src={previewAssetUrl(relPath)}
          alt=""
          width={size}
          height={size}
          decoding="async"
          draggable={false}
          onError={() => setFailed(true)}
        />
      ) : (
        <span className="home-pv-fb">{fallback}</span>
      )}
    </span>
  );
}

function SandboxVisual({ compact }: { compact: boolean }) {
  const sample = TOOL_PREVIEW_SAMPLES.sandbox;
  const maxVal = Math.max(...sample.series.total, sample.totalVillagers, 1);
  const iconSize = compact ? 28 : 32;
  return (
    <div className="home-pv-row home-pv-sandbox">
      <div className="home-pv-icons">
        <PreviewSlot relPath={previewIconPath(sample.icons[0])} fallback={sample.icons[0].fallback} size={iconSize} />
        <PreviewSlot relPath={previewIconPath(sample.icons[1])} fallback={sample.icons[1].fallback} size={iconSize} />
      </div>
      <svg
        className="home-pv-chart"
        viewBox="0 0 92 40"
        width={92}
        height={compact ? 32 : 40}
        preserveAspectRatio={compact ? 'none' : 'xMidYMid meet'}
        aria-hidden="true"
        focusable="false"
      >
        <path className="home-pv-line is-total" d={buildStepPath(sample.series.total, maxVal)} vectorEffect="non-scaling-stroke" />
        <path className="home-pv-line is-wood" d={buildStepPath(sample.series.wood, maxVal)} vectorEffect="non-scaling-stroke" />
        <path className="home-pv-line is-food" d={buildStepPath(sample.series.food, maxVal)} vectorEffect="non-scaling-stroke" />
      </svg>
      {compact ? (
        <span className="home-pv-arrival">
          <span className="num nw">{sample.arrivalLabel}</span>
          <span className="home-pv-arrival-extra num nw"> · {sample.villagersLabel}</span>
        </span>
      ) : (
        <div className="home-pv-legend">
          <span className="home-pv-legend-item num nw">
            <span className="home-pv-mark is-food" />
            食 {sample.foodWorkers}
          </span>
          <span className="home-pv-legend-item num nw">
            <span className="home-pv-mark is-wood" />
            木 {sample.woodWorkers}
          </span>
        </div>
      )}
    </div>
  );
}

function DuelVisual({ compact }: { compact: boolean }) {
  const sample = TOOL_PREVIEW_SAMPLES.duel;
  const iconSize = compact ? 28 : 32;
  const leftPct = Math.max(0, Math.min(100, (sample.left.hp / sample.left.maxHp) * 100));
  const rightPct = Math.max(0, Math.min(100, (sample.right.hp / sample.right.maxHp) * 100));
  return (
    <div className="home-pv-row home-pv-duel">
      <PreviewSlot relPath={previewIconPath(sample.left.icon)} fallback={sample.left.icon.fallback} size={iconSize} />
      <div className="home-pv-side is-left">
        <span className="home-pv-hp num nw">
          {sample.left.hp}/{sample.left.maxHp}
        </span>
        <span className="home-pv-track">
          <span className="home-pv-fill is-left" style={{ width: `${leftPct}%` }} />
        </span>
      </div>
      <span className="home-pv-vs">对</span>
      <div className="home-pv-side is-right">
        <span className="home-pv-hp num nw">
          {sample.right.hp}/{sample.right.maxHp}
        </span>
        <span className="home-pv-track">
          <span className="home-pv-fill is-right" style={{ width: `${rightPct}%` }} />
        </span>
      </div>
      <PreviewSlot relPath={previewIconPath(sample.right.icon)} fallback={sample.right.icon.fallback} size={iconSize} />
    </div>
  );
}

function FormationsVisual() {
  const sample = TOOL_PREVIEW_SAMPLES.formations;
  return (
    <div className="home-pv-row home-pv-formations">
      {sample.units.map((unit) => (
        <span key={unit.icon.entityId} className="home-pv-unit">
          <PreviewSlot relPath={previewIconPath(unit.icon)} fallback={unit.icon.fallback} size={28} />
          <span className="home-pv-unit-name">{unit.name}</span>
          <span className="home-pv-unit-count num nw">×{unit.count}</span>
        </span>
      ))}
    </div>
  );
}

function StrategyVisual() {
  const sample = TOOL_PREVIEW_SAMPLES.strategy;
  return (
    <div className="home-pv-row home-pv-strategy">
      {sample.topics.map((topic) => (
        <span key={topic} className="home-pv-topic">
          {topic}
        </span>
      ))}
    </div>
  );
}

function ProductionVisual() {
  const sample = TOOL_PREVIEW_SAMPLES.production;
  return (
    <div className="home-pv-row home-pv-production">
      {sample.resources.map((item) => (
        <span key={item.resource} className="home-pv-res">
          <PreviewSlot relPath={previewResourcePath(item.resource)} fallback={item.fallback} size={22} className="is-res" />
          <span className="home-pv-workers num nw">{item.workers}人</span>
        </span>
      ))}
    </div>
  );
}

export function ToolCardPreview({ toolKey, compact }: { toolKey: ToolPreviewKey; compact: boolean }) {
  const sample = TOOL_PREVIEW_SAMPLES[toolKey];
  return (
    <div className={`home-preview is-${toolKey}${compact ? ' is-compact' : ''}`} data-preview={toolKey} aria-hidden="true">
      <div className="home-pv-head">
        <span className="home-pv-badge">示例</span>
        {!compact && (
          <>
            <span className="home-pv-sep" />
            <span className="home-pv-cond">{sample.condition}</span>
          </>
        )}
      </div>
      <div className="home-pv-body">
        {toolKey === 'sandbox' && <SandboxVisual compact={compact} />}
        {toolKey === 'duel' && <DuelVisual compact={compact} />}
        {toolKey === 'formations' && <FormationsVisual />}
        {toolKey === 'strategy' && <StrategyVisual />}
        {toolKey === 'production' && <ProductionVisual />}
      </div>
    </div>
  );
}
