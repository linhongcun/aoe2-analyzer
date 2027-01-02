// @vitest-environment jsdom
import { createElement, Fragment, type MutableRefObject } from 'react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadCore, loadTrees } from '../../src/data';
import {
  getGarrisonBuildingAge,
  getGarrisonCandidates,
  writeGeneralGarrison,
  type GarrisonEntry,
  type GeneralGarrisonConfig,
  type GeneralGarrisonContext,
  type GeneralGarrisonRow,
} from '../../src/domain/garrisonGeneral';
import type { Building } from '../../src/domain/types';
import BuildingGarrisonWorkspace from '../../src/features/buildings/components/BuildingGarrisonWorkspace';

const previewCalls = vi.hoisted(() => ({ calls: [] as { buildingId: number; callback: unknown }[] }));

vi.mock('../../src/features/buildings/components/GeneralGarrisonPreview', async () => {
  const actual = await vi.importActual<typeof import('../../src/features/buildings/components/GeneralGarrisonPreview')>(
    '../../src/features/buildings/components/GeneralGarrisonPreview',
  );
  const { createElement: h } = await import('react');
  return {
    default: (props: { b: Building; onInspectUnitHealing?: (unitId: number, entry: GarrisonEntry) => void }) => {
      previewCalls.calls.push({ buildingId: props.b.id, callback: props.onInspectUnitHealing });
      return h(actual.default, props);
    },
  };
});

vi.mock('../../src/features/buildings/components/BuildingGarrisonHealing', async () => {
  const { createElement: h } = await import('react');
  return { default: () => h('div', { 'data-testid': 'building-garrison-healing-mock' }) };
});

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);

const ZERO_HEALING_HOST_IDS = [45, 49, 68, 70, 84, 1189, 2556] as const;
const POSITIVE_HEALING_HOST_IDS = [12, 79, 82, 87, 101, 104, 109, 234, 235, 236, 1251, 1665, 1806] as const;

let catalog: GeneralGarrisonContext;

beforeAll(async () => {
  const [core, trees] = await Promise.all([loadCore(), loadTrees()]);
  catalog = { core, trees };
});

beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', () => 0);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
});

interface WorkspaceFixture {
  readonly civ: string;
  readonly age: number;
  readonly row: GeneralGarrisonRow;
  readonly route: string;
}

function findWorkspaceFixture(b: Building): WorkspaceFixture {
  for (const civ of b.civs) {
    const minAge = getGarrisonBuildingAge(b, civ, catalog.trees);
    for (let age = Math.max(1, minAge); age <= 4; age += 1) {
      const base: GeneralGarrisonConfig = { civ, age, techs: [], rows: [] };
      const candidate = getGarrisonCandidates(catalog, b, base).find((u) => u.canEnter || u.canCreate);
      if (!candidate) continue;
      const entry: GarrisonEntry = candidate.canEnter ? 'enter' : 'created';
      const row: GeneralGarrisonRow = { unitId: candidate.id, count: '1', entry };
      const route = `/building/${b.id}?${writeGeneralGarrison({ ...base, rows: [row] }).toString()}`;
      return { civ, age, row, route };
    }
  }
  throw new Error(`no non-deposit garrison fixture for building ${b.id}`);
}

function LocationProbe({ report }: { readonly report: (search: string) => void }) {
  const location = useLocation();
  report(location.search);
  return null;
}

async function settlePreview(view: ReactTestRenderer) {
  for (let i = 0; i < 20; i += 1) {
    if (view.root.findAllByProps({ 'data-testid': 'garrison-preview' }).length > 0) return;
    await act(async () => {
      await new Promise<void>((resolve) => setTimeout(resolve, 10));
    });
  }
}

async function renderWorkspace(b: Building, fixture: WorkspaceFixture) {
  let view!: ReactTestRenderer;
  let currentSearch = '';
  const healCivChangeRef: MutableRefObject<((nextCiv: string) => boolean) | null> = { current: null };
  await act(async () => {
    view = create(
      createElement(
        MemoryRouter,
        { initialEntries: [fixture.route] },
        createElement(
          Fragment,
          null,
          createElement(BuildingGarrisonWorkspace, { b, civ: fixture.civ, unavailableCivZh: null, healCivChangeRef }),
          createElement(LocationProbe, {
            report: (search: string) => {
              currentSearch = search;
            },
          }),
        ),
      ),
    );
    await import('../../src/features/buildings/components/GeneralGarrisonPreview');
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  });
  await settlePreview(view);
  if (view.root.findAllByProps({ 'data-testid': 'garrison-preview' }).length === 0) {
    throw new Error(`garrison preview did not resolve for building ${b.id}`);
  }
  return { view, search: () => currentSearch };
}

async function unmountWorkspace(view: ReactTestRenderer) {
  await act(async () => {
    view.unmount();
  });
}

function inspectHealButtons(view: ReactTestRenderer) {
  return view.root.findAll((node) => {
    const testid: unknown = node.props['data-testid'];
    return node.type === 'button' && typeof testid === 'string' && testid.startsWith('garrison-inspect-heal-');
  });
}

function latestPreviewCall(buildingId: number) {
  return previewCalls.calls.filter((call) => call.buildingId === buildingId).at(-1);
}

describe('BuildingGarrisonWorkspace healing inspection gate', () => {
  it('hides the row healing shortcut for every zero-rate garrison host', async () => {
    for (const id of ZERO_HEALING_HOST_IDS) {
      const b = catalog.core.buildingById[id];
      expect(b, `building ${id}`).toBeDefined();
      const fixture = findWorkspaceFixture(b!);
      const rendered = await renderWorkspace(b!, fixture);
      try {
        expect(latestPreviewCall(id)?.callback, `zero-rate host ${id}`).toBeUndefined();
        expect(inspectHealButtons(rendered.view), `zero-rate host ${id}`).toHaveLength(0);
        expect(JSON.stringify(rendered.view.toJSON()), `zero-rate host ${id}`).not.toContain('测此单位回血');
      } finally {
        await unmountWorkspace(rendered.view);
      }
    }
  });

  it('keeps the row healing shortcut and handoff params for every positive-rate garrison host', async () => {
    for (const id of POSITIVE_HEALING_HOST_IDS) {
      const b = catalog.core.buildingById[id];
      expect(b, `building ${id}`).toBeDefined();
      const fixture = findWorkspaceFixture(b!);
      const rendered = await renderWorkspace(b!, fixture);
      try {
        expect(typeof latestPreviewCall(id)?.callback, `positive-rate host ${id}`).toBe('function');
        const buttons = inspectHealButtons(rendered.view);
        expect(buttons, `positive-rate host ${id}`).toHaveLength(1);
        expect(buttons[0]!.props['data-testid']).toBe('garrison-inspect-heal-0');
        expect(buttons[0]!.children.join('')).toBe('测此单位回血');
        await act(async () => {
          buttons[0]!.props.onClick();
          await Promise.resolve();
        });
        const params = new URLSearchParams(rendered.search());
        expect(params.get('tab'), `positive-rate host ${id}`).toBe('garrison');
        expect(params.get('gmode'), `positive-rate host ${id}`).toBe('heal');
        expect(params.get('civ'), `positive-rate host ${id}`).toBe(fixture.civ);
        expect(params.get('age'), `positive-rate host ${id}`).toBe(String(fixture.age));
        expect(params.get('u'), `positive-rate host ${id}`).toBe(String(fixture.row.unitId));
        expect(params.get('entry'), `positive-rate host ${id}`).toBe(fixture.row.entry);
      } finally {
        await unmountWorkspace(rendered.view);
      }
    }
  });
});
