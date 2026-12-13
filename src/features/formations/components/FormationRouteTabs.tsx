import { useRef, type KeyboardEvent } from 'react';
import { Icon } from '../../../shared/ui/Icon';

export const formationTabId = (id: string) => `formation-tab-${id}`;
export const formationPanelId = (id: string) => `formation-panel-${id}`;

export function FormationRouteTabs({
  routes,
  activeId,
  onSelect,
}: {
  routes: readonly { id: string; title: string; ageLabel: string; candidate: boolean }[];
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

  return (
    <div className="formation-route-tabs" role="tablist" aria-label="推荐阵容路线">
      {routes.map((route) => {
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
            tabIndex={selected ? 0 : -1}
            className={`formation-route-tab${selected ? ' is-active' : ''}`}
            onClick={() => onSelect(route.id)}
            onKeyDown={(event) => onKeyDown(event, route.id)}
          >
            <span className="formation-tab-head">
              <span className="formation-tab-title">{route.title}</span>
              {selected && <Icon name="check" className="formation-tab-check" />}
            </span>
            <span className="formation-tab-meta">
              <span className="formation-tab-age">{route.ageLabel}</span>
              {route.candidate && <span className="formation-candidate-badge">候选路线</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}
