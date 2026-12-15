import { useRef, type KeyboardEvent } from 'react';
import { Icon } from '../../../shared/ui/Icon';

export const formationTabId = (id: string) => `formation-tab-${id}`;
export const formationPanelId = (id: string) => `formation-panel-${id}`;

export interface FormationRouteTabItem {
  readonly id: string;
  readonly title: string;
}

export function FormationRouteTabs({
  routes,
  activeId,
  onSelect,
}: {
  routes: readonly FormationRouteTabItem[];
  activeId: string;
  onSelect(id: string): void;
}) {
  const tabRefs = useRef(new Map<string, HTMLButtonElement | null>());
  if (routes.length < 2) return null;

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, currentId: string) {
    const index = routes.findIndex((route) => route.id === currentId);
    if (index < 0) return;
    let nextIndex = -1;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') nextIndex = (index + 1) % routes.length;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') nextIndex = (index - 1 + routes.length) % routes.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = routes.length - 1;
    if (nextIndex < 0) return;
    event.preventDefault();
    const nextId = routes[nextIndex]!.id;
    onSelect(nextId);
    tabRefs.current.get(nextId)?.focus();
  }

  const anySelected = routes.some((route) => route.id === activeId);
  return (
    <div className="formation-route-tabs" role="tablist" aria-label="推荐阵容路线">
      {routes.map((route, index) => {
        const selected = route.id === activeId;
        return (
          <button
            key={route.id}
            id={formationTabId(route.id)}
            ref={(node) => {
              tabRefs.current.set(route.id, node);
            }}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={formationPanelId(route.id)}
            tabIndex={selected || (!anySelected && index === 0) ? 0 : -1}
            className={`formation-route-tab${selected ? ' is-active' : ''}`}
            onClick={() => onSelect(route.id)}
            onKeyDown={(event) => onKeyDown(event, route.id)}
          >
            <span className="formation-tab-title">{route.title}</span>
            {selected && <Icon name="check" className="formation-tab-check" />}
          </button>
        );
      })}
    </div>
  );
}

function focusAfterSelect(selector: string) {
  requestAnimationFrame(() => document.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true }));
}

export function FormationCandidateSwitch({
  activeRouteId,
  formalRoutes,
  candidateRoutes,
  singleFormal,
  onSelect,
}: {
  readonly activeRouteId: string;
  readonly formalRoutes: readonly FormationRouteTabItem[];
  readonly candidateRoutes: readonly FormationRouteTabItem[];
  readonly singleFormal: boolean;
  readonly onSelect: (id: string) => void;
}) {
  const activeCandidate = candidateRoutes.find((route) => route.id === activeRouteId);
  if (activeCandidate) {
    const target = formalRoutes[0];
    if (!target || !singleFormal) return null;
    return (
      <div className="fm-candidate-switch" data-testid="fm-candidate-switch">
        <button
          type="button"
          className="fm-btn fm-btn-sm"
          data-testid="fm-back-to-formal-route"
          onClick={() => {
            onSelect(target.id);
            focusAfterSelect(`[data-testid="fm-open-candidate-${activeCandidate.id}"]`);
          }}
        >
          返回正式路线 · {target.title}
        </button>
      </div>
    );
  }
  if (!candidateRoutes.length) return null;
  return (
    <div className="fm-candidate-switch" data-testid="fm-candidate-switch">
      {candidateRoutes.map((route) => (
        <button
          key={route.id}
          type="button"
          className="fm-btn fm-btn-sm"
          data-testid={`fm-open-candidate-${route.id}`}
          onClick={() => {
            onSelect(route.id);
            focusAfterSelect(singleFormal ? '[data-testid="fm-back-to-formal-route"]' : `#formation-${route.id}`);
          }}
        >
          候选路线 · {route.title}
        </button>
      ))}
    </div>
  );
}
