/* issue 1779：单位详情右栏受限单源快速倍乘预览控件（1-200 范围、1/5/10/20 预设、局部编辑草稿、单位后缀不折行）。 */
import { useId, useState } from 'react';
import { UNIT_BATCH_MAX, UNIT_BATCH_MIN, UNIT_BATCH_PRESETS, clampUnitBatchCount, computeUnitBatchPreview } from '../../../domain/unitBatchPreview';
import type { Cost } from '../../../domain/types';
import { CostView } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import './unit-batch-preview.css';

interface UnitBatchPreviewProps {
  readonly effectiveCost: Cost;
  readonly trainSeconds: number;
  readonly trainCount: number;
  readonly count: number;
  readonly onCountChange: (next: number) => void;
}

function formatBatchSeconds(seconds: number): string {
  const rounded = Math.round(seconds * 10) / 10;
  if (rounded < 60) return `${rounded} 秒`;
  const mins = Math.floor(rounded / 60);
  const rem = Math.round((rounded - mins * 60) * 10) / 10;
  return rem > 0 ? `${mins} 分 ${rem} 秒` : `${mins} 分钟`;
}

export function UnitBatchPreview({ effectiveCost, trainSeconds, trainCount, count, onCountChange }: UnitBatchPreviewProps) {
  const inputId = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const preview = computeUnitBatchPreview(effectiveCost, trainSeconds, count, trainCount);
  const unitSuffix = preview.isPair ? '批' : '单位';
  const presetUnit = preview.isPair ? '批' : '个';

  const commitCount = (next: number) => {
    setDraft(null);
    onCountChange(clampUnitBatchCount(next));
  };

  return (
    <div className="ubp-box" data-t="unit-batch-preview">
      <h3 className="ubp-title">按当前页造价快速倍乘</h3>
      <div className="ubp-controls">
        <button
          type="button"
          className="ubp-step"
          aria-label="减少数量"
          disabled={preview.count <= UNIT_BATCH_MIN}
          onClick={() => commitCount(preview.count - 1)}
        >
          <Icon name="minus" />
        </button>
        <label className="ubp-input-wrap" htmlFor={inputId}>
          <input
            id={inputId}
            className="ubp-input"
            type="number"
            inputMode="numeric"
            min={UNIT_BATCH_MIN}
            max={UNIT_BATCH_MAX}
            value={draft ?? String(preview.count)}
            aria-label="快速倍乘数量"
            onChange={(event) => {
              const raw = event.target.value;
              setDraft(raw);
              if (raw.trim() !== '') {
                const parsed = Number(raw);
                if (Number.isFinite(parsed) && parsed >= UNIT_BATCH_MIN) {
                  onCountChange(clampUnitBatchCount(parsed));
                }
              }
            }}
            onBlur={() => {
              if (draft !== null && draft.trim() !== '') {
                onCountChange(clampUnitBatchCount(draft));
              }
              setDraft(null);
            }}
          />
          <span className="ubp-unit nw">{unitSuffix}</span>
        </label>
        <button
          type="button"
          className="ubp-step"
          aria-label="增加数量"
          disabled={preview.count >= UNIT_BATCH_MAX}
          onClick={() => commitCount(preview.count + 1)}
        >
          <Icon name="plus" />
        </button>
      </div>
      <div className="ubp-presets" role="group" aria-label="快捷数量预设">
        {UNIT_BATCH_PRESETS.map((preset) => (
          <button
            key={preset}
            type="button"
            className={preview.count === preset ? 'ubp-preset on' : 'ubp-preset'}
            aria-pressed={preview.count === preset}
            onClick={() => commitCount(preset)}
          >
            <span className="num nw">
              {preset} {presetUnit}
            </span>
          </button>
        ))}
      </div>
      <div className="ubp-summary" data-t="unit-batch-summary">
        <p className="ubp-summary-head">
          <span>
            {preview.isPair ? (
              <>
                <span className="num nw">{preview.count} 批</span>（共 <span className="num nw">{preview.totalUnits} 单位</span>）
              </>
            ) : (
              <span className="num nw">{preview.count} 单位</span>
            )}
          </span>
          {preview.totalSeconds > 0 && (
            <span>
              单建筑累计 <span className="num nw">{formatBatchSeconds(preview.totalSeconds)}</span>
            </span>
          )}
        </p>
        <div className="ubp-summary-cost">
          <CostView c={preview.totalCost} />
        </div>
      </div>
      <p className="ubp-disclaimer">估算仅乘上方当前页单源造价，不含科技改价、建筑投入与住房上限。</p>
    </div>
  );
}
