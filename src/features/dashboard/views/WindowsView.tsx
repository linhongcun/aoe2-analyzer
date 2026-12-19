import { lazy, Suspense } from 'react';
import type { EvalAge, EvalTheater } from '../../../domain/civEvaluationTypes';
import type { EcoCliffSpan } from '../../../domain/dashboardWindows';
import { buildAgeOptions } from '../../../shared/ui/AgePicker';
import { AnchorJumpNav, SliceStateGuard } from '../../../shared/ui/DashboardSectionShell';
import { DashboardAgeSegmented, DashboardSegmented } from '../components/DashboardPrimitives';
import type { DashboardViewProps } from '../dashboardRegistry';
import LandWindowsContent from './LandWindowsContent';

const LazyNavalWindowsSection = lazy(() => import('./NavalWindowsSection'));
const asNavalAge = (v: string | null): EvalAge => (v === '2' || v === '3' ? (Number(v) as EvalAge) : 4);
const NAVAL_RESET = ['windows.naval.expandedAge', 'windows.naval.evidence'] as const;
const LAND_ANCHORS = [
  { id: 'dash-age-windows', index: '01', label: '各时代强弱走势' },
  { id: 'dash-polarization', index: '02', label: '帝王全能与偏科' },
] as const;

export default function WindowsView({ search, onViewParamsChange }: DashboardViewProps) {
  const params = new URLSearchParams(search);
  const theater: EvalTheater = params.get('theater') === 'naval' ? 'naval' : 'land';
  const navalAge = asNavalAge(params.get('age'));
  const ecoSpan: EcoCliffSpan = params.get('span') === '24' ? '24' : '34';
  const polarScope: 'full' | 'all' = params.get('scope') === 'all' ? 'all' : 'full';
  const selectTheater = (next: EvalTheater) => {
    if (next !== theater) onViewParamsChange(next === 'naval' ? { theater: 'naval', age: '4' } : { theater: undefined, age: undefined }, { resetEntryKeys: NAVAL_RESET });
  };

  return (
    <div className="dash-windows">
      <div className="dash-view-controls ds-wrap">
        <DashboardSegmented<EvalTheater>
          label="战场"
          value={theater}
          options={[{ value: 'land', label: '陆战 7 项' }, { value: 'naval', label: '海战 6 项' }]}
          onChange={selectTheater}
        />
        {theater === 'land' ? (
          <AnchorJumpNav items={LAND_ANCHORS} ariaLabel="陆战专题快跳" className="dash-anchor-nav" />
        ) : (
          <DashboardAgeSegmented
            label="海战时代"
            value={String(navalAge)}
            options={buildAgeOptions([4, 3, 2], { short: true })}
            onChange={(value) => onViewParamsChange({ age: value }, { replace: false, resetEntryKeys: NAVAL_RESET })}
            className="dash-age-control"
          />
        )}
      </div>
      {theater === 'land' ? (
        <LandWindowsContent
          ecoSpan={ecoSpan}
          onEcoSpanChange={(span) => onViewParamsChange({ span: span === '34' ? undefined : span }, { resetEntryKeys: ['windows.eco.expanded'] })}
          polarScope={polarScope}
          onPolarScopeChange={(scope) => onViewParamsChange({ scope: scope === 'full' ? undefined : scope }, { resetEntryKeys: ['windows.polarization.expanded.polarized'] })}
        />
      ) : (
        <Suspense fallback={<SliceStateGuard status="loading" label="海战" />}>
          <LazyNavalWindowsSection age={navalAge} onReturnLand={() => selectTheater('land')} />
        </Suspense>
      )}
    </div>
  );
}
