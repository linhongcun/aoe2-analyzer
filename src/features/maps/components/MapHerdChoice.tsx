import type { MapHerdPreset } from '../../../domain/mapModelTypes';
import type { MapAnalysisState, MapWorkbenchActions } from '../mapWorkbenchContract';

export interface MapHerdChoiceProps {
  readonly presets: readonly MapHerdPreset[];
  readonly state: MapAnalysisState;
  readonly actions: MapWorkbenchActions;
}

export function MapHerdChoice({ presets, state, actions }: MapHerdChoiceProps) {
  return (
    <div className="map-zone-herd-strip" data-testid="map-zone-herd-choice">
      <span className="map-wb-label">起始牲畜</span>
      <div className="map-wb-seg map-zone-herd-seg" role="group" aria-label="起始牲畜">
        {presets.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className={state.herd === preset.id ? 'on' : undefined}
            aria-pressed={state.herd === preset.id}
            onClick={() => actions.patchState({ herd: preset.id })}
          >
            <span className="num nw">{preset.shortLabelZh}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
