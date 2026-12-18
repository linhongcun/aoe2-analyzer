import type { SandboxMapCapability } from '../../domain/sandboxMapCapability';
import { WALK } from '../../domain/buildSim';

const PRESETS = [
  ['近', WALK.presets.near],
  ['中', WALK.presets.mid],
  ['远', WALK.presets.far],
] as const;

/** 时间线经济设置：走路距离与自动造房。文明是页面主流程控件，不进抽屉。 */
export function TimelineSettings({
  q, noHouses = false, noNeedZh = '', set, mapCapability,
}: {
  q: { readonly dist: number; readonly house: boolean };
  noHouses?: boolean;
  noNeedZh?: string;
  set: (key: string, value: string | null) => void;
  mapCapability?: SandboxMapCapability | null;
}) {
  const dot = (on: boolean) => on && <span className="tl-dot" aria-label="非默认" />;
  const isModeled = Boolean(mapCapability?.model && (mapCapability.kind === 'full_plan' || mapCapability.kind === 'single_match_trial'));
  return (
    <div className="tl-settings-economy">
      <div className="tl-seg" role="radiogroup" aria-label="走路距离预设">
        {PRESETS.map(([zh, d]) => (
          <button key={d} type="button" role="radio" aria-checked={q.dist === d} aria-label={zh} onClick={() => set('dist', String(d))}>
            {zh} {d}
          </button>
        ))}
      </div>
      <label className="tl-ctl tl-ctl-dist">
        走路距离
        <input
          className="tl-range" type="range" min={WALK.min} max={WALK.max} step={1} value={q.dist}
          aria-label="走路距离" aria-valuemin={WALK.min} aria-valuemax={WALK.max} aria-valuenow={q.dist} aria-valuetext={`${q.dist} 格`}
          onChange={(e) => set('dist', e.target.value)}
        />
        <span className="tl-num">{q.dist} 格</span>
        {dot(q.dist !== WALK.default)}
      </label>
      <button
        type="button" role="switch" aria-checked={noHouses ? false : q.house} aria-disabled={noHouses || undefined} disabled={noHouses}
        className="tl-switch" data-t="auto-house" onClick={() => set('house', q.house ? '0' : null)}
      >
        自动造房 <span className="tl-knob" aria-hidden />
        {!noHouses && dot(!q.house)}
      </button>
      {noHouses && <span className="tl-no-need" data-t="no-need">{noNeedZh}</span>}
      <span className="note tl-setnote">
        {isModeled
          ? `已应用${mapCapability?.mapNameZh ?? '地图'}站距。无营地时按地图距离回城镇中心。`
          : '无营地时，按走距估算回城镇中心的路程。'}
        有营地后按拥挤程度算回仓路程。以 <span className="num nw">4 格</span>为基准，只调整摆位松紧。羊按近距计。林线后退和外圈农田的额外走距不随滑块变化。
        {!q.house && ' · 关闭后可查看卡人口位置'}
      </span>
    </div>
  );
}
