import { lazy, Suspense } from 'react';
import type { EvalAge, EvalTheater } from '../../../domain/civEvaluationTypes';
import type { EcoCliffSpan } from '../../../domain/dashboardWindows';
import type { DashboardViewProps } from '../dashboardRegistry';
import { buildAgeOptions } from '../../../shared/ui/AgePicker';
import { DashboardAgeSegmented, DashboardSegmented, DashboardSliceSkeleton } from '../components/DashboardPrimitives';
import LandWindowsContent from './LandWindowsContent';

const LazyNavalWindowsSection = lazy(() => import('./NavalWindowsSection'));

function jumpTo(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
}

const asNavalAge = (value: string | null): EvalAge => (value === '2' || value === '3' ? (Number(value) as EvalAge) : 4);
const asEcoSpan = (value: string | null): EcoCliffSpan => (value === '24' ? '24' : '34');
const asPolarScope = (value: string | null): 'full' | 'all' => (value === 'all' ? 'all' : 'full');
const NAVAL_ENTRY_RESET_KEYS = ['windows.naval.expandedAge', 'windows.naval.evidence'] as const;
const ECO_ENTRY_RESET_KEYS = ['windows.eco.expanded'] as const;
const POLAR_ENTRY_RESET_KEYS = ['windows.polarization.expanded.polarized'] as const;

export default function WindowsView({ search, onViewParamsChange }: DashboardViewProps) {
  const params = new URLSearchParams(search);
  const theater: EvalTheater = params.get('theater') === 'naval' ? 'naval' : 'land';
  const navalAge = asNavalAge(params.get('age'));
  const ecoSpan = asEcoSpan(params.get('span'));
  const polarScope = asPolarScope(params.get('scope'));
  const selectTheater = (next: EvalTheater) => {
    if (next === theater) return;
    onViewParamsChange(next === 'naval' ? { theater: 'naval', age: '4' } : { theater: undefined, age: undefined }, { resetEntryKeys: NAVAL_ENTRY_RESET_KEYS });
  };

  return (
    <div className="dash-windows">
      <div className="dash-view-controls ds-wrap">
        <DashboardSegmented<EvalTheater>
          label="战场"
          value={theater}
          options={[
            { value: 'land', label: '陆战 7 项' },
            { value: 'naval', label: '海战 6 项' },
          ]}
          onChange={selectTheater}
        />
        {theater === 'land' ? (
          <nav className="dash-anchor-nav" aria-label="陆战专题快跳">
            <button type="button" onClick={() => jumpTo('dash-age-windows')}>
              01 各时代强弱走势
            </button>
            <button type="button" onClick={() => jumpTo('dash-polarization')}>
              02 帝王全能与偏科
            </button>
          </nav>
        ) : (
          <DashboardAgeSegmented
            label="海战时代"
            value={String(navalAge)}
            options={buildAgeOptions([4, 3, 2], { short: true })}
            onChange={(value) => onViewParamsChange({ age: value }, { replace: false, resetEntryKeys: NAVAL_ENTRY_RESET_KEYS })}
            className="dash-age-control"
          />
        )}
      </div>
      {theater === 'land' ? (
        <LandWindowsContent
          ecoSpan={ecoSpan}
          onEcoSpanChange={(span) => onViewParamsChange({ span: span === '34' ? undefined : span }, { resetEntryKeys: ECO_ENTRY_RESET_KEYS })}
          polarScope={polarScope}
          onPolarScopeChange={(scope) => onViewParamsChange({ scope: scope === 'full' ? undefined : scope }, { resetEntryKeys: POLAR_ENTRY_RESET_KEYS })}
        />
      ) : (
        <Suspense fallback={<DashboardSliceSkeleton label="海战" />}>
          <LazyNavalWindowsSection age={navalAge} onReturnLand={() => selectTheater('land')} />
        </Suspense>
      )}
    </div>
  );
}
