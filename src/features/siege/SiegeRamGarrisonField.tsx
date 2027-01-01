/** issue 2628：攻城页冲车驻步兵（0–6 名）步进控件、快捷档与实时增量摘要。 */
import {
  RAM_GARRISON_CAPACITY,
  RAM_INFANTRY_BUILDING_ATK_PER_UNIT,
  RAM_INFANTRY_SPEED_PER_UNIT,
} from '../../domain/ramGarrison';
import type { SiegeDecodeWithTrim } from '../../domain/siege';
import { Icon } from '../../shared/ui/Icon';

export function buildSiegeGarNotice(decoded: SiegeDecodeWithTrim, canonical: string): { search: string; text: string } | null {
  if (decoded.garIssue === 'clamped' && decoded.garAdjustedFrom !== undefined) {
    return { search: canonical, text: `每台冲车可驻扎 0–${RAM_GARRISON_CAPACITY} 名步兵，已调整为 ${decoded.config.gar} 名。` };
  }
  if (decoded.garIssue === 'invalid') return { search: canonical, text: '链接中的驻兵人数无效，已按空车计算。' };
  if (decoded.garIssue === 'non-ram' && decoded.garClearedUnitZh) return { search: canonical, text: `已清除驻兵，${decoded.garClearedUnitZh}不能载兵。` };
  return null;
}

interface SiegeRamGarrisonFieldProps {
  ramCount: number;
  isCountInvalid: boolean;
  value: number;
  draftValue: string;
  isInvalid: boolean;
  onDraftChange: (raw: string) => void;
  onChange: (next: number) => void;
  onTouch?: () => void;
}

const fmtSpeedDelta = (n: number) => `+${(n * RAM_INFANTRY_SPEED_PER_UNIT).toFixed(2)}`;

export function SiegeRamGarrisonField({
  ramCount,
  isCountInvalid,
  value,
  draftValue,
  isInvalid,
  onDraftChange,
  onChange,
  onTouch,
}: SiegeRamGarrisonFieldProps) {
  const canDec = !isInvalid ? value > 0 : /^\d+$/.test(draftValue) && Number(draftValue) > 0;
  const canInc = !isInvalid ? value < RAM_GARRISON_CAPACITY : /^\d+$/.test(draftValue) && Number(draftValue) < RAM_GARRISON_CAPACITY;
  const totalInfantry = !isInvalid && !isCountInvalid ? ramCount * value : null;

  return (
    <div className="siege-field siege-ram-gar" data-testid="siege-ram-garrison">
      <label htmlFor="siege-gar">每台冲车驻扎步兵（0–{RAM_GARRISON_CAPACITY} 名）</label>
      <div className="siege-quantity">
        <div className={isInvalid ? 'siege-stepper is-invalid' : 'siege-stepper'} data-testid="siege-gar-stepper">
          <button
            type="button"
            className="siege-step-btn"
            aria-label="减少一名驻扎步兵"
            disabled={!canDec}
            onClick={() => { onTouch?.(); onChange(Math.max(0, value - 1)); }}
          >
            <Icon name="minus" />
          </button>
          <input
            id="siege-gar"
            className="num siege-step-input"
            type="text"
            inputMode="numeric"
            value={draftValue}
            aria-invalid={isInvalid ? true : undefined}
            aria-describedby={isInvalid ? 'siege-gar-error' : value > 0 ? 'siege-gar-meta' : undefined}
            onFocus={() => onTouch?.()}
            onChange={(e) => { onTouch?.(); onDraftChange(e.target.value); }}
          />
          <button
            type="button"
            className="siege-step-btn"
            aria-label="增加一名驻扎步兵"
            disabled={!canInc}
            onClick={() => { onTouch?.(); onChange(Math.min(RAM_GARRISON_CAPACITY, value + 1)); }}
          >
            <Icon name="plus" />
          </button>
        </div>
        <div className="siege-chips" role="group" aria-label="快捷驻兵档位">
          <button
            type="button"
            aria-pressed={!isInvalid && value === 0}
            onClick={() => { onTouch?.(); onChange(0); }}
          >
            空车
          </button>
          <button
            type="button"
            aria-pressed={!isInvalid && value === RAM_GARRISON_CAPACITY}
            onClick={() => { onTouch?.(); onChange(RAM_GARRISON_CAPACITY); }}
          >
            满载
          </button>
        </div>
      </div>
      {isInvalid ? (
        <p id="siege-gar-error" className="siege-field-error ds-row" data-testid="siege-gar-error">
          <Icon name="triangle-alert" />
          <span>驻兵人数须为 <span className="num nw">0–{RAM_GARRISON_CAPACITY}</span> 的整数。</span>
        </p>
      ) : value > 0 ? (
        <p id="siege-gar-meta" className="siege-note siege-ram-gar-meta" data-testid="siege-gar-meta">
          {totalInfantry !== null && (
            <><span className="num nw">{ramCount} 台共 {totalInfantry} 名</span><span aria-hidden="true"> · </span></>
          )}
          <span className="nw">移速 <span className="num">{fmtSpeedDelta(value)}</span> 格/秒</span>
          <span aria-hidden="true"> · </span>
          <span className="nw">对建筑攻击 <span className="num">+{value * RAM_INFANTRY_BUILDING_ATK_PER_UNIT}</span></span>
        </p>
      ) : null}
    </div>
  );
}
