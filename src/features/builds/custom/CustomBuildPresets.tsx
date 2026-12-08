import { Icon } from '../../../shared/ui/Icon';
import { CUSTOM_BUILD_PRESETS, type CustomBuildPreset } from './customBuildCatalog';

/** 自由推演单行 5 精选示例（桌面 5 列等分，<=960px 横滑，点击全部原地求解不跳 Tab，issue 2004）。 */
export function CustomBuildPresets({ onApply, disabled }: { onApply: (preset: CustomBuildPreset) => void; disabled: boolean }) {
  return (
    <section className="cbo-presets" aria-labelledby="cbo-presets-title">
      <div className="cbo-presets-head ds-row-wrap">
        <Icon name="sparkles" />
        <h3 id="cbo-presets-title">精选示例</h3>
      </div>
      <div className="sbx-preset-row" role="region" aria-label="自由推演精选示例" tabIndex={0}>
        {CUSTOM_BUILD_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className="sbx-preset-card"
            data-preset={preset.id}
            disabled={disabled}
            onClick={() => onApply(preset)}
          >
            <span className="cbo-preset-title">{preset.title}</span>
            <span className="cbo-preset-sub nw">{preset.sub}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
