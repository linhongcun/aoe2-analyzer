import { WALK } from '../../domain/buildSim';
import type { TimelineQuery } from './useTimelineSettings';

const PRESETS = [
  ['近', WALK.presets.near],
  ['中', WALK.presets.mid],
  ['远', WALK.presets.far],
] as const;

/** 时间线经济设置：走路距离与自动造房。文明是页面主流程控件，不进抽屉。 */
export function TimelineSettings({
  q,
  noHouses = false,
  noNeedZh = '',
  set,
}: {
  q: TimelineQuery;
  noHouses?: boolean;
  noNeedZh?: string;
  set: (key: string, value: string | null) => void;
}) {
  const dot = (on: boolean) => on && <span className="tl-dot" aria-label="非默认" />;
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
          className="tl-range"
          type="range"
          min={WALK.min}
          max={WALK.max}
          step={1}
          value={q.dist}
          aria-label="走路距离"
          aria-valuemin={WALK.min}
          aria-valuemax={WALK.max}
          aria-valuenow={q.dist}
          aria-valuetext={`${q.dist} 格`}
          onChange={(e) => set('dist', e.target.value)}
        />
        <span className="tl-num">{q.dist} 格</span>
        {dot(q.dist !== WALK.default)}
      </label>
      <button
        type="button"
        role="switch"
        aria-checked={noHouses ? false : q.house}
        aria-disabled={noHouses || undefined}
        disabled={noHouses}
        className="tl-switch"
        data-t="auto-house"
        onClick={() => set('house', q.house ? '0' : null)}
      >
        自动造房 <span className="tl-knob" aria-hidden />
        {!noHouses && dot(!q.house)}
      </button>
      {noHouses && (
        <span className="tl-no-need" data-t="no-need">
          {noNeedZh}
        </span>
      )}
      <span className="note tl-setnote">
        近/中/远及滑块同步联动各资源点与回仓距离；城镇中心旁羊与农田按近距计{!q.house && ' · 关掉可以看到不造房会卡在哪'}
      </span>
    </div>
  );
}

/** 移动端「设置」按钮上的徽标：只统计经济参数非默认项数，不含文明。 */
export function settingsChangedCount(q: TimelineQuery): number {
  return (q.dist !== WALK.default ? 1 : 0) + (q.house ? 0 : 1);
}
