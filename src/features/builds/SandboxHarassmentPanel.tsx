/**
 * 外部骚扰 3 选预设配置面板（经典设置 / 自由推演高级设置 / 方案对比共享，issue 2004 / issue 2005 冻结契约）。
 * 彻底移除 HarassmentEventCard 多条自定义编排器，仅提供 3 套高频预设切换 + 文明补营实算提示 + 清空骚扰。
 */
import { useEffect } from 'react';
import { ECO } from '../../data/eco';
import type { HarassmentEvent, HarassmentMapGoldDefaults } from '../../domain/buildHarassmentTypes';
import {
  describeCivMiningCamp,
  HARASSMENT_PRESETS,
  normalizeMiningDropOffBuilding,
} from '../../domain/buildHarassment';
import { resolveCivBuildingQuote } from '../../domain/buildSim';
import type { SiteDistances } from '../../domain/buildSimPhysics';
import { Icon } from '../../shared/ui/Icon';
import { activeHarassmentPresetIds, toggleHarassmentPreset } from './harassmentPresets';
import './custom/sandboxExtras.css';

export interface SandboxHarassmentPanelProps {
  readonly events: readonly HarassmentEvent[];
  readonly civ: string;
  readonly walkTiles?: number;
  readonly siteDistances?: Partial<SiteDistances>;
  readonly mapGoldDefaults?: HarassmentMapGoldDefaults;
  readonly compact?: boolean;
  /** true 时直接渲染无外卡边框的 3 选预设组（供经典设置卡、自由推演高级设置与 issue 2005 方案卡使用）。 */
  readonly embedded?: boolean;
  /** 预设按钮组的无障碍名，默认 '外部骚扰预设'；issue 2005 可传 '方案 A 外部骚扰预设' / '方案 B 外部骚扰预设'。 */
  readonly groupLabel?: string;
  readonly suppressAlert?: boolean;
  readonly revealSignal?: number;
  readonly onChange: (next: HarassmentEvent[]) => void;
  readonly onInvalidChange?: (invalid: boolean) => void;
}

export function SandboxHarassmentPanel({
  events,
  civ,
  compact = false,
  embedded = false,
  groupLabel = '外部骚扰预设',
  onChange,
  onInvalidChange,
}: SandboxHarassmentPanelProps) {
  useEffect(() => {
    onInvalidChange?.(false);
  }, [onInvalidChange]);

  const activeIds = activeHarassmentPresetIds(events);
  const showCampHint = activeIds.includes('gold-relocate-camp-1200');
  const effectiveCiv = civ || 'Generic';
  const campDesc = showCampHint
    ? describeCivMiningCamp(
        effectiveCiv,
        resolveCivBuildingQuote(effectiveCiv, ECO, normalizeMiningDropOffBuilding(effectiveCiv).buildingId, 1),
      )
    : null;

  const content = (
    <>
      <div className="sbx-harass-presets" role="group" aria-label={groupLabel}>
        {HARASSMENT_PRESETS.map((preset) => {
          const active = activeIds.includes(preset.id);
          return (
            <button
              key={preset.id}
              type="button"
              className={`sbx-harass-preset${active ? ' is-on' : ''}`}
              aria-pressed={active}
              data-harass-preset={preset.id}
              onClick={() => onChange(toggleHarassmentPreset(events, preset.id))}
            >
              <span className="sbx-harass-preset-title ds-row-sm">
                <span>{preset.titleZh}</span>
                {active && <Icon name="check" />}
              </span>
              <span className="sbx-harass-preset-sub ds-field-label">{preset.subZh}</span>
            </button>
          );
        })}
      </div>

      <div className="sbx-harass-foot ds-row-wrap-between">
        <p className="sbx-harass-note ds-muted-xs">「斥候冲林」可独立开关；两种「转次金」互斥二选一。</p>
        {activeIds.length > 0 && (
          <button
            type="button"
            className="sbx-harass-btn is-ghost nw"
            data-testid="harass-clear-all"
            onClick={() => onChange([])}
          >
            <Icon name="rotate-ccw" />
            <span>清空骚扰</span>
          </button>
        )}
      </div>

      {campDesc && (
        <p className="sbx-harass-camp-hint ds-muted-xs" data-testid="harass-camp-hint">
          当前文明补建投放建筑：{campDesc.summaryZh}
        </p>
      )}
    </>
  );

  if (embedded) {
    return (
      <div className="sbx-harass-embedded ds-grid-sm" data-testid="sandbox-harassment-panel" tabIndex={-1}>
        {content}
      </div>
    );
  }

  return (
    <section
      className={`sbx-harass-panel ds-grid-sm${compact ? ' is-compact' : ' ds-card'}`}
      aria-label={groupLabel}
      data-testid="sandbox-harassment-panel"
      tabIndex={-1}
    >
      {content}
    </section>
  );
}
