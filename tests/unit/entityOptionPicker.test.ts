/** 实体选择器纯逻辑、编队卡地点口径与零重依赖静态隔离单测（issue 2625）。 */
import { readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { findFormationRoute, projectFormationBundle } from '../../src/domain/civFormations';
import { defaultFormationSteadyValues } from '../../src/domain/formationSteadyRoute';
import { FormationLineupCard } from '../../src/features/formations/components/FormationLineupCard';
import {
  buildAccessibleOptionText,
  buildTriggerAccessibleLabel,
  edgeEnabledIndex,
  groupEntityOptions,
  matchesEntityOption,
  resolveInitialActiveIndex,
  wrapEnabledIndex,
  type EntityOptionItem,
} from '../../src/shared/ui/entityOptionPickerModel';
import { FORMATION_CATALOG } from './helpers/formations';

const SAMPLE_OPTIONS: readonly EntityOptionItem[] = [
  { value: 'all', label: '不限', keywords: ['不限', 'buxian', 'bx', 'all'] },
  { value: '20', label: '大学', en: 'University', py: 'daxue', pyi: 'dx', group: '军事' },
  { value: '199', label: '养鱼场', en: 'Fish Trap', py: 'yangyuchang', pyi: 'yyc', group: '经济', badges: [{ text: '非村民施工', tone: 'warn' }] },
  { value: '1452', label: '绞盘弩', en: 'Cranequins', py: 'jiaopannu', pyi: 'jpn', keywords: ['绞盘弩', 'cranequins'], group: '独特' },
  { value: '213', label: '独轮推车', en: 'Wheelbarrow', py: 'duluntuiche', pyi: 'dltc', disabled: true, disabledNote: '当前不可用', group: '经济' },
  { value: '506', label: '大干道', en: 'Grand Trunk Road', py: 'dagandao', pyi: 'dgd', group: '独特' },
];

describe('entityOptionPickerModel', () => {
  it('supports zh, en, pinyin, initials, keywords, case/space tolerance and ü aliases', () => {
    expect(matchesEntityOption(SAMPLE_OPTIONS[0]!, 'bx')).toBe(true);
    expect(matchesEntityOption(SAMPLE_OPTIONS[0]!, 'ALL')).toBe(true);
    expect(matchesEntityOption(SAMPLE_OPTIONS[1]!, 'Uni ver')).toBe(true);
    expect(matchesEntityOption(SAMPLE_OPTIONS[1]!, 'dx')).toBe(true);
    expect(matchesEntityOption(SAMPLE_OPTIONS[2]!, 'YYC')).toBe(true);
    expect(matchesEntityOption(SAMPLE_OPTIONS[3]!, 'cranequins')).toBe(true);
    expect(matchesEntityOption(SAMPLE_OPTIONS[4]!, 'dltc')).toBe(true);
    const nv: EntityOptionItem = { value: 'nv', label: '女真', py: 'nvzhen', pyi: 'nz' };
    expect(matchesEntityOption(nv, 'nuzhen')).toBe(true);
    expect(matchesEntityOption(nv, 'nvzhen')).toBe(true);
    expect(matchesEntityOption(SAMPLE_OPTIONS[1]!, '城堡')).toBe(false);
  });

  it('groups options while preserving order, flatIndex, and dropping empty groups after filtering', () => {
    const filtered = SAMPLE_OPTIONS.filter((o) => matchesEntityOption(o, 'd'));
    const groups = groupEntityOptions(filtered);
    expect(groups.map((g) => g.label)).toEqual(['军事', '经济', '独特']);
    expect(groups.flatMap((g) => g.items.map((x) => x.flatIndex))).toEqual([0, 1, 2]);
  });

  it('wraps keyboard navigation while skipping disabled items and handles all-disabled lists', () => {
    const list: EntityOptionItem[] = [
      { value: 'a', label: 'A', disabled: true },
      { value: 'b', label: 'B' },
      { value: 'c', label: 'C', disabled: true },
      { value: 'd', label: 'D' },
    ];
    expect(edgeEnabledIndex(list, true)).toBe(1);
    expect(edgeEnabledIndex(list, false)).toBe(3);
    expect(wrapEnabledIndex(list, 1, 1)).toBe(3);
    expect(wrapEnabledIndex(list, 3, 1)).toBe(1);
    expect(wrapEnabledIndex(list, 1, -1)).toBe(3);
    expect(wrapEnabledIndex(list, -1, 1)).toBe(1);
    expect(wrapEnabledIndex(list, -1, -1)).toBe(3);
    expect(resolveInitialActiveIndex(list, 'a')).toBe(1);
    expect(resolveInitialActiveIndex(list, 'd')).toBe(3);

    const allDisabled: EntityOptionItem[] = [
      { value: 'x', label: 'X', disabled: true },
      { value: 'y', label: 'Y', disabled: true },
    ];
    expect(edgeEnabledIndex(allDisabled, true)).toBe(-1);
    expect(wrapEnabledIndex(allDisabled, -1, 1)).toBe(-1);
    expect(resolveInitialActiveIndex(allDisabled, 'x')).toBe(-1);
  });

  it('builds accessible labels with deduplicated adjacent tokens', () => {
    expect(buildAccessibleOptionText(SAMPLE_OPTIONS[2]!)).toBe('养鱼场，非村民施工');
    expect(buildAccessibleOptionText(SAMPLE_OPTIONS[4]!)).toBe('独轮推车，当前不可用');
    expect(buildTriggerAccessibleLabel('施工建筑', ['养鱼场', '非村民施工', '非村民施工'])).toBe('施工建筑：养鱼场，非村民施工');
  });
});

describe('FormationLineupCard activeQueue site synchronization', () => {
  it('renders 聚落（默认兵营） for Mapuche sites=359:2556 and plain 兵营 for default', async () => {
    const noop = () => {};
    const route = findFormationRoute('Mapuche', 'mapuche-halberdier-skirmisher-zero-gold');
    expect(route).toBeDefined();

    const override = await projectFormationBundle('Mapuche', route!, FORMATION_CATALOG, {
      pick: null,
      steadyQuery: {
        kind: 'valid',
        values: { ...defaultFormationSteadyValues(false), sites: [{ unit: 359, building: 2556 }] },
      },
    });
    expect(override?.batch).toBeTruthy();
    const htmlOverride = renderToStaticMarkup(createElement(StaticRouter, { location: '/formations' }, createElement(FormationLineupCard, {
      civ: 'Mapuche', view: override!.view, batch: override!.batch!, catalog: FORMATION_CATALOG, candidateRoutes: [], lineupOptions: [],
      altTriggerRef: { current: null }, disabled: false, onOpenAltModal: noop, onOpenCandidate: noop, onBackToFormal: noop, onEntityClick: noop,
    })));
    expect(htmlOverride).toContain('聚落（默认兵营）');

    const def = await projectFormationBundle('Mapuche', route!, FORMATION_CATALOG, { pick: null });
    expect(def?.batch).toBeTruthy();
    const htmlDef = renderToStaticMarkup(createElement(StaticRouter, { location: '/formations' }, createElement(FormationLineupCard, {
      civ: 'Mapuche', view: def!.view, batch: def!.batch!, catalog: FORMATION_CATALOG, candidateRoutes: [], lineupOptions: [],
      altTriggerRef: { current: null }, disabled: false, onOpenAltModal: noop, onOpenCandidate: noop, onBackToFormal: noop, onEntityClick: noop,
    })));
    expect(htmlDef).toContain('兵营');
    expect(htmlDef).not.toContain('聚落（默认兵营）');
  });
});

describe('EntityOptionPicker static import isolation', () => {
  it('never reaches heavy data, search, civFormations, relicIncome, or feature modules', () => {
    const root = resolve('.');
    const seeds = [
      resolve(root, 'src/shared/ui/EntityOptionPicker.tsx'),
      resolve(root, 'src/shared/ui/entityOptionPickerModel.ts'),
    ];
    const visited = new Set<string>();
    const queue = [...seeds];
    const tryResolve = (from: string, spec: string): string | null => {
      if (!spec.startsWith('.')) return null;
      const base = resolve(dirname(from), spec);
      for (const cand of [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`]) {
        try {
          readFileSync(cand, 'utf8');
          return cand;
        } catch {
          // try next
        }
      }
      return null;
    };
    while (queue.length) {
      const file = queue.shift()!;
      if (visited.has(file)) continue;
      visited.add(file);
      if (file.endsWith('.css') || file.endsWith('.json')) continue;
      const txt = readFileSync(file, 'utf8');
      const sf = ts.createSourceFile(file, txt, ts.ScriptTarget.Latest, false, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
      for (const st of sf.statements) {
        if (ts.isImportDeclaration(st) && st.moduleSpecifier && ts.isStringLiteral(st.moduleSpecifier)) {
          if (st.importClause?.isTypeOnly) continue;
          const next = tryResolve(file, st.moduleSpecifier.text);
          if (next && !visited.has(next)) queue.push(next);
        }
      }
    }
    const rels = [...visited].map((f) => relative(root, f).replace(/\\/g, '/'));
    const forbidden = [
      'src/data/core.ts',
      'src/data/eco.ts',
      'src/data/aliases.ts',
      'src/data/civFormations.ts',
      'src/data/relicIncome.ts',
      'src/domain/search.ts',
    ];
    for (const f of forbidden) expect(rels, f).not.toContain(f);
    expect(rels.filter((r) => /^data\/game\/.*\.json$/.test(r))).toEqual([]);
    expect(rels.filter((r) => r.startsWith('src/features/'))).toEqual([]);
  });
});
