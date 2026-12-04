import { WALK } from '../../domain/buildSim';
import type { TimelineQuery } from './useTimelineSettings';

/** 时间线经济设置：走路距离与自动造房。文明是页面主流程控件，不进抽屉。 */
export function TimelineSettings({
  q,
  noHouses = false,
  set,
  patch,
  showReset = false,
}: {
  q: TimelineQuery;
  civ: string;
  unsupported?: boolean;
  noHouses?: boolean;
  set: (key: string, value: string | null) => void;
  patch: (kv: Record<string, string | null>) => void;
  showReset?: boolean;
}) {
  const changed = (q.dist !== WALK.default ? 1 : 0) + (q.house ? 0 : 1);
  return (
    <div className="tl-settings-economy">
      <label className="tl-ctl tl-ctl-dist">
        <span className="tl-ctl-label">走路距离</span>
        <span className="tl-seg" role="radiogroup" aria-label="走路距离预设">
          {(
            [
              ['近', 2],
              ['中', 4],
              ['远', 7],
            ] as const
          ).map(([label, d]) => (
            <button
              key={d}
              type="button"
              role="radio"
              aria-checked={q.dist === d}
              aria-label={label}
              className={q.dist === d ? 'act' : ''}
              onClick={() => set('dist', String(d))}
            >
              {label}
            </button>
          ))}
        </span>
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
      </label>
      <button
        type="button"
        role="switch"
        aria-checked={q.house}
        className="tl-switch"
        data-t="auto-house"
        disabled={noHouses}
        aria-disabled={noHouses || undefined}
        onClick={() => set('house', q.house ? '0' : null)}
      >
        <span className="tl-switch-track" aria-hidden>
          <span className="tl-switch-thumb" />
        </span>
        自动造房
      </button>
      <p className="note tl-setnote">羊和浆果按近距离计，其他资源按所选距离计；自动造房默认开，关掉可以看到不造房会卡在哪。</p>
      {showReset && (
        <>
          <div className="tl-setfoot">
            {changed > 0 && (
              <button type="button" className="tl-reset" onClick={() => patch({ dist: null, house: null })}>
                恢复默认
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/** 移动端「设置」按钮上的徽标：只统计经济参数非默认项数，不含文明。 */
export function settingsChangedCount(q: TimelineQuery): number {
  return (q.dist !== WALK.default ? 1 : 0) + (q.house ? 0 : 1);
}
