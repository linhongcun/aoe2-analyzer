import { lazy, Suspense, useState } from 'react';
import type { EvalAge, EvalTheater } from '../../../domain/civEvaluationTypes';
import type { DashboardViewProps } from '../dashboardRegistry';
import { DashboardSegmented } from '../components/DashboardPrimitives';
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
      <div className="dash-view-controls">
        <DashboardSegmented<EvalTheater>
          label="战场口径"
          value={theater}
          options={[
            { value: 'land', label: '陆战 7 维' },
            { value: 'naval', label: '海战 6 维' },
          ]}
          onChange={selectTheater}
        />
        {theater === 'land' ? (
          <nav className="dash-anchor-nav" aria-label="陆战专题快跳">
            <button type="button" onClick={() => jumpTo('dash-scissors')}>01 无金剪刀差</button>
            <button type="button" onClick={() => jumpTo('dash-age-windows')}>02 跨时代窗口</button>
            <button type="button" onClick={() => jumpTo('dash-polarization')}>03 7 维极化度</button>
          </nav>
        ) : (
          <DashboardSegmented<EvalAge>
            label="海战时代"
            value={navalAge}
            options={[
              { value: 4, label: '帝王' },
              { value: 3, label: '城堡' },
              { value: 2, label: '封建' },
            ]}
            onChange={setNavalAge}
            className="dash-age-control"
          />
        )}
      </div>
      {theater === 'land' ? (
        <LandWindowsContent />
      ) : (
        <Suspense fallback={<div className="dash-skeleton" role="status">正在按需加载「海战 6 维」切片…</div>}>
          <LazyNavalWindowsSection age={navalAge} onReturnLand={() => selectTheater('land')} />
        </Suspense>
      )}
    </div>
  );
}
