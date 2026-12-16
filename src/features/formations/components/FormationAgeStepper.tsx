import { useRef, useState, type KeyboardEvent } from 'react';
import type { CivFormationRoute, FormationCatalog } from '../../../domain/civFormations';

const STAGES = [2, 3, 4] as const;
const AGE_FULL = { 2: '封建时代', 3: '城堡时代', 4: '帝王时代' } as const;

type FormationAge = (typeof STAGES)[number];

function defaultUnitIds(route: CivFormationRoute): readonly number[] {
  return [...new Set([...route.units.core, ...(route.units.choices?.[0] ?? [])])];
}

function buildingIds(catalog: FormationCatalog, unitIds: readonly number[]): number[] {
  return [...new Set(unitIds.map((id) => catalog.core.unitById[id]?.b).filter((id): id is number => typeof id === 'number'))];
}

interface StageModel {
  readonly age: FormationAge;
  readonly formalCount: number;
  readonly skeleton: string;
  readonly transition: string;
  readonly empty: boolean;
}

interface FormationAgeStepperProps {
  readonly allRoutes: readonly CivFormationRoute[];
  readonly effectiveAge: FormationAge;
  readonly catalog: FormationCatalog;
  readonly onSelectAge: (age: FormationAge) => void;
}

export function FormationAgeStepper({ allRoutes, effectiveAge, catalog, onSelectAge }: FormationAgeStepperProps) {
  const buttonRefs = useRef(new Map<FormationAge, HTMLButtonElement | null>());
  const [focusAgeState, setFocusAgeState] = useState<{ effective: FormationAge; focus: FormationAge }>({ effective: effectiveAge, focus: effectiveAge });
  const tabbableAge = focusAgeState.effective === effectiveAge ? focusAgeState.focus : effectiveAge;
  const primaries = new Map<FormationAge, CivFormationRoute | null>();
  const formalCounts = new Map<FormationAge, number>();
  for (const age of STAGES) {
    const formal = allRoutes.filter((route) => route.age === age && route.candidate !== true);
    primaries.set(age, formal[0] ?? null);
    formalCounts.set(age, formal.length);
  }

  const lineupBuildings = new Map<FormationAge, number[]>();
  for (const age of STAGES) {
    const primary = primaries.get(age);
    lineupBuildings.set(age, primary ? buildingIds(catalog, defaultUnitIds(primary)) : []);
  }

  const models: StageModel[] = STAGES.map((age, index) => {
    const primary = primaries.get(age);
    const formalCount = formalCounts.get(age) ?? 0;
    if (!primary) {
      return { age, formalCount, skeleton: '暂无正式路线', transition: '暂无正式路线', empty: true };
    }
    const skeleton = defaultUnitIds(primary)
      .map((id) => catalog.core.unitById[id]?.zh ?? `单位 ${id}`)
      .join('＋');
    const ownBuildings = lineupBuildings.get(age) ?? [];
    let transition = '核对训练点';
    if (index === 0) {
      const first = ownBuildings[0];
      transition = first !== undefined ? `${catalog.core.buildingById[first]?.zh ?? '训练点'}起步` : '核对训练点';
    } else {
      const previousAge = STAGES[index - 1]!;
      const previous = new Set(lineupBuildings.get(previousAge) ?? []);
      const shared = ownBuildings.find((id) => previous.has(id));
      if (shared !== undefined) transition = `沿用${catalog.core.buildingById[shared]?.zh ?? '训练点'}`;
      else if (ownBuildings[0] !== undefined) transition = `转用${catalog.core.buildingById[ownBuildings[0]!]?.zh ?? '训练点'}`;
    }
    return { age, formalCount, skeleton, transition, empty: false };
  });

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, age: FormationAge) => {
    const index = STAGES.indexOf(age);
    let nextIndex = -1;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') nextIndex = (index + 1) % STAGES.length;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') nextIndex = (index - 1 + STAGES.length) % STAGES.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = STAGES.length - 1;
    if (nextIndex < 0) return;
    event.preventDefault();
    buttonRefs.current.get(STAGES[nextIndex]!)?.focus();
  };

  return (
    <div className="fm-age-stepper" data-testid="fm-age-stepper" role="group" aria-label="选择时代">
      {models.map((stage, index) => {
        const current = stage.age === effectiveAge;
        return (
          <button
            key={stage.age}
            ref={(node) => {
              buttonRefs.current.set(stage.age, node);
            }}
            type="button"
            className={`fm-age-step${current ? ' is-current' : ''}${stage.empty ? ' is-empty' : ''}`}
            data-testid={`fm-tri-age-${stage.age}`}
            aria-current={current ? 'step' : undefined}
            tabIndex={tabbableAge === stage.age ? 0 : -1}
            onFocus={() => setFocusAgeState({ effective: effectiveAge, focus: stage.age })}
            onClick={() => {
              if (current) return;
              onSelectAge(stage.age);
            }}
            onKeyDown={(event) => onKeyDown(event, stage.age)}
          >
            <span className="fm-age-step-top">
              <span className="fm-age-step-num num nw">{index + 1}</span>
              <span className="fm-age-step-name">{AGE_FULL[stage.age]}</span>
              {stage.formalCount > 1 && <span className="fm-age-step-count num nw">共 {stage.formalCount} 条</span>}
            </span>
            <span className="fm-age-step-skeleton">{stage.skeleton}</span>
            <span className="fm-age-step-transition">{stage.transition}</span>
          </button>
        );
      })}
    </div>
  );
}
