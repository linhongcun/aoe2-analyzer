import { lazy, Suspense, useState } from 'react';
import type { EvalAge, EvalTheater } from '../../../domain/civEvaluationTypes';
import type { DashboardViewProps } from '../dashboardRegistry';
import { buildAgeOptions } from '../../../shared/ui/AgePicker';
import { DashboardAgeSegmented, DashboardSegmented } from '../components/DashboardPrimitives';
import LandWindowsContent from './LandWindowsContent';

const LazyNavalWindowsSection = lazy(() => import('./NavalWindowsSection'));

function jumpTo(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

export default function WindowsView({ search, onViewParamsChange }: DashboardViewProps) {
  const theater: EvalTheater = new URLSearchParams(search).get('theater') === 'naval' ? 'naval' : 'land';
  const [navalAge, setNavalAge] = useState<EvalAge>(4);
  const selectTheater = (next: EvalTheater) => {
    if (next !== theater) onViewParamsChange({ theater: next === 'naval' ? 'naval' : undefined });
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
            <button type="button" onClick={() => jumpTo('dash-age-windows')}>01 各时代强弱走势</button>
            <button type="button" onClick={() => jumpTo('dash-polarization')}>02 帝王全能与偏科</button>
          </nav>
        ) : (
          <DashboardAgeSegmented
            label="海战时代"
            value={String(navalAge)}
            options={buildAgeOptions([4, 3, 2], { short: true })}
            onChange={(v) => setNavalAge(Number(v) as EvalAge)}
            className="dash-age-control"
          />
        )}
      </div>
      {theater === 'land' ? (
        <LandWindowsContent />
      ) : (
        <Suspense fallback={<div className="dash-skeleton" role="status">正在加载「海战」数据…</div>}>
          <LazyNavalWindowsSection age={navalAge} onReturnLand={() => selectTheater('land')} />
        </Suspense>
      )}
    </div>
  );
}
