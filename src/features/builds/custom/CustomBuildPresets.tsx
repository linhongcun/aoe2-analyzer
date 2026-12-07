import { Icon } from '../../../shared/ui/Icon';
import { CUSTOM_BUILD_PRESETS, type CustomBuildPreset } from './customBuildCatalog';

/** 4 条实战快捷示例。 */
export function CustomBuildPresets({ onApply, disabled }: { onApply: (preset: CustomBuildPreset) => void; disabled: boolean }) {
  return (
    <section className="cbo-presets" aria-labelledby="cbo-presets-title">
      <div className="cbo-section-head ds-row-wrap">
        <Icon name="sparkles" />
        <h3 id="cbo-presets-title">实战快捷示例</h3>
        <span className="note">点击填入并立即计算，全部字段仍可二次编辑</span>
      </div>
      <div className="cbo-preset-grid ds-grid-2-sm">
        {CUSTOM_BUILD_PRESETS.map((preset) => (
          <button key={preset.id} type="button" className="cbo-preset ds-subcard" data-preset={preset.id} disabled={disabled} onClick={() => onApply(preset)}>
            <span className="cbo-preset-title">{preset.title}</span>
            <span className="cbo-preset-sub nw">{preset.sub}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
