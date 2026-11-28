import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error 纯 JS 脚本，没有类型声明
import { classify, CORE_ISOLATED, CORE_MODULE, coreStaticViolations, layerViolations } from '../../scripts/check-layers.mjs';
// @ts-expect-error 纯 JS 脚本，没有类型声明
import { LOADERS, parseImports, ROOT, RULES, sourceFiles } from '../../scripts/check-layers.mjs';
// @ts-expect-error CI scripts are plain Node modules.
import { STATIC_CHECKS } from '../../scripts/ci-commands.mjs';
import { isUnitCostAttribute, UNIT_COST_RESOURCES } from '../../src/domain/unitCost';
import { COST_ATTR, isUnitCostAttribute as isUnitCostAttrPure, UNIT_COST_RESOURCES as PURE_UNIT_COST_RESOURCES } from '../../src/domain/unitCostAttrs';

interface Edge {
  from: string;
  line: number;
  spec: string;
  to: string | null;
  typeOnly: boolean;
  dynamic?: boolean;
}
interface Violation extends Edge {
  rule: string;
  chain?: string[];
}
const e = (from: string, to: string | null, spec = to ?? '', dynamic = false): Edge => ({ from, line: 1, spec, to, typeOnly: false, dynamic });
const rule = (edge: Edge) => (classify as (x: Edge) => string | null)(edge);

/** #281 ①：分层规则脚本本身的行为。违规清零的断言在 ⑤ 改为 --strict 时由 CI 负责。 */
describe('#281 分层边界检查脚本', () => {
  it('四条规则按 #281 验收标准分类', () => {
    expect(Object.keys(RULES)).toEqual([
      'feature-to-feature',
      'shared-upward',
      'domain-upward',
      'core-json-direct',
      'raw-direct',
      'ui-data-json',
      'core-static-transitive',
    ]);
    expect(rule(e('src/features/a/A.tsx', 'src/features/b/B.tsx'))).toBe('feature-to-feature');
    expect(rule(e('src/features/a/A.tsx', 'src/features/a/x/Y.ts'))).toBeNull();
    expect(rule(e('src/features/a/A.tsx', 'src/features/b/B.tsx', './B', true))).toBe('feature-to-feature');
    expect(rule(e('src/shared/ui/X.tsx', 'src/features/a/A.tsx'))).toBe('shared-upward');
    expect(rule(e('src/shared/ui/X.tsx', 'src/app/nav/sections.ts'))).toBe('shared-upward');
    expect(rule(e('src/domain/x.ts', null, 'react'))).toBe('domain-upward');
    expect(rule(e('src/domain/x.ts', null, 'react-dom/client'))).toBe('domain-upward');
    expect(rule(e('src/domain/x.ts', null, 'react-router-dom'))).toBeNull();
    expect(rule(e('src/domain/x.ts', 'src/shared/ui/Icon.tsx'))).toBe('domain-upward');
    expect(rule(e('src/domain/x.ts', 'src/shared/utils/unitCountLabel.ts'))).toBeNull();
    expect(rule(e('src/domain/x.ts', 'data/game/eco.json'))).toBe('core-json-direct');
    expect(rule(e('src/features/a/A.tsx', 'data/game/units.json'))).toBe('core-json-direct');
    expect(rule(e('src/features/a/A.tsx', 'src/data/index.ts'))).toBeNull();
    expect(rule(e('src/domain/datEffects.ts', 'data/game/effects.json'))).toBeNull();
    expect(rule(e('src/app/Layout.tsx', 'src/features/search/components/CommandPalette.tsx'))).toBeNull();
  });

  it('#1031 ui-data-json：界面层经类型化入口读取专题 JSON，功能自带内容不受限', () => {
    for (const from of ['src/features/a/A.tsx', 'src/shared/ui/X.tsx', 'src/app/Layout.tsx']) {
      for (const to of ['src/data/mapCatalog.json', 'src/data/nested/topic.json', 'data/game/mapCatalog.json']) {
        expect(rule(e(from, to))).toBe('ui-data-json');
        expect(rule(e(from, to, './topic.json', true))).toBe('ui-data-json');
        expect(rule({ ...e(from, to), typeOnly: true })).toBe('ui-data-json');
      }
      expect(rule(e(from, 'src/data/mapCatalog.ts'))).toBeNull();
      // 历史正文和背景已从功能目录迁到 content/reference，仍不属于游戏数据入口。
      expect(rule(e(from, 'data/content/civs/history.json'))).toBeNull();
      expect(rule(e(from, 'data/reference/civs/backgrounds.json'))).toBeNull();
    }
    expect(rule(e('src/features/civs/Civ.tsx', 'src/features/civs/history.json'))).toBeNull();
    expect(rule(e('src/data/mapCatalog.ts', 'data/game/mapCatalog.json'))).toBeNull();
    expect(rule(e('src/domain/garrison.ts', 'data/game/garrison.json'))).toBeNull();
    expect(rule(e('src/domain/topic.ts', 'src/data/topic.json'))).toBeNull();
    const parse = parseImports as (f: string, t: string) => Edge[];
    const edges = parse(
      `${ROOT}/src/features/maps/Maps.tsx`,
      "import c from '../../../data/game/mapCatalog.json';\nconst load = () => import('../../../data/game/mapCatalog.json');\nexport { MAP_CATALOG } from '../../data/mapCatalog';",
    );
    expect(edges.map(rule)).toEqual(['ui-data-json', 'ui-data-json', null]);
    expect(edges.map((edge) => edge.dynamic)).toEqual([false, true, false]);
  });

  it('核心 JSON 只能由 LOADERS 逐个登记的 7 个文件直接 import，src 下其他文件一律报错', () => {
    const loaders = [
      'src/data/index.ts',
      'src/data/raw/civs.ts',
      'src/data/raw/units.ts',
      'src/data/raw/techs.ts',
      'src/data/raw/buildings.ts',
      'src/data/raw/eco.ts',
      'src/domain/datEffects.ts',
    ];
    expect([...(LOADERS as Set<string>)]).toEqual(loaders);
    // 逐个列名、不用通配：每个登记项都是真实存在的文件
    for (const f of loaders) expect(readFileSync(`${ROOT}/${f}`, 'utf8').length).toBeGreaterThan(0);
    // 白名单文件不报（静态与动态）
    expect(rule(e('src/data/index.ts', 'data/game/civs.json'))).toBeNull();
    expect(rule(e('src/data/index.ts', 'data/game/units.json', './units.json', true))).toBeNull();
    expect(rule(e('src/data/raw/eco.ts', 'data/game/eco.json'))).toBeNull();
    expect(rule(e('src/domain/datEffects.ts', 'data/game/effects.json'))).toBeNull();
    // 违规探针：domain、data 层其他文件、shared、app 各一条
    expect(rule(e('src/domain/x.ts', 'data/game/eco.json'))).toBe('core-json-direct');
    expect(rule(e('src/data/hooks.ts', 'data/game/civs.json'))).toBe('core-json-direct');
    expect(rule(e('src/data/raw/extra.ts', 'data/game/trees.json', './trees.json', true))).toBe('core-json-direct');
    expect(rule(e('src/shared/ui/X.tsx', 'data/game/units.json'))).toBe('core-json-direct');
    expect(rule(e('src/app/Layout.tsx', 'data/game/effects.json'))).toBe('core-json-direct');
    // 非核心 JSON 不受限
    expect(rule(e('src/data/hooks.ts', 'data/game/search-py.json'))).toBeNull();
    // 真实解析：未登记文件里的直接 import 会被扫出来，经登记入口读取不报
    const parse = parseImports as (f: string, t: string) => Edge[];
    const edges = parse(
      `${ROOT}/src/data/hooks.ts`,
      "import c from '../../data/game/civs.json';\nconst t = () => import('../../data/game/trees.json');\nimport r from './raw/civs';",
    );
    expect(edges.map((x) => rule(x))).toEqual(['core-json-direct', 'core-json-direct', null]);
  });

  it('#1029 raw-direct：src/data/raw/* 只能由 src/data/** import', () => {
    // 数据层内部可以读
    expect(rule(e('src/data/core.ts', 'src/data/raw/units.ts'))).toBeNull();
    expect(rule(e('src/data/eco.ts', 'src/data/raw/eco.ts'))).toBeNull();
    expect(rule(e('src/data/raw/units.ts', 'src/data/raw/techs.ts'))).toBeNull();
    // 其他层一律拦住（静态、动态、import type）
    expect(rule(e('src/domain/x.ts', 'src/data/raw/units.ts'))).toBe('raw-direct');
    expect(rule(e('src/domain/x.ts', 'src/data/raw/civs.ts'))).toBe('raw-direct');
    expect(rule(e('src/features/a/A.tsx', 'src/data/raw/techs.ts'))).toBe('raw-direct');
    expect(rule(e('src/shared/ui/X.tsx', 'src/data/raw/buildings.ts', './buildings', true))).toBe('raw-direct');
    expect(rule(e('src/app/Layout.tsx', 'src/data/raw/eco.ts'))).toBe('raw-direct');
    expect(rule({ ...e('src/domain/x.ts', 'src/data/raw/units.ts'), typeOnly: true })).toBe('raw-direct');
    // 类型化入口不受限
    expect(rule(e('src/domain/x.ts', 'src/data/core.ts'))).toBeNull();
    expect(rule(e('src/domain/x.ts', 'src/data/index.ts'))).toBeNull();
    expect(rule(e('src/features/a/A.tsx', 'src/data/eco.ts'))).toBeNull();
    // 真实解析：src/domain/* import data/raw/units 会被扫出来
    const parse = parseImports as (f: string, t: string) => Edge[];
    const edges = parse(
      `${ROOT}/src/domain/x.ts`,
      "import u from '../data/raw/units';\nimport { CORE } from '../data/core';\nconst t = () => import('../data/raw/techs');",
    );
    expect(edges.map((x) => rule(x))).toEqual(['raw-direct', null, 'raw-direct']);
  });

  it('解析 import type、export from 与动态 import()，注释不算', () => {
    const src = [
      "import { unitCountLabel } from '../../shared/utils/unitCountLabel';",
      "import type { IconName } from '../../shared/ui/Icon';",
      "export { unitCountLabel as label } from '../../shared/utils/unitCountLabel';",
      "const Lazy = () => import('../../domain/family');",
      "// import x from '../../domain/units';",
    ].join('\n');
    const edges = (parseImports as (f: string, t: string) => Edge[])(`${ROOT}/src/app/nav/sections.ts`, src);
    expect(edges.map((x) => [x.to, x.typeOnly, x.dynamic])).toEqual([
      ['src/shared/utils/unitCountLabel.ts', false, false],
      ['src/shared/ui/Icon.tsx', true, false],
      ['src/shared/utils/unitCountLabel.ts', false, false],
      ['src/domain/family.ts', false, true],
    ]);
  });

  it('eager 的 import.meta.glob 按匹配到的每个文件计边，非 eager 不计', () => {
    const parse = parseImports as (f: string, t: string) => Edge[];
    const eager = parse(`${ROOT}/src/data/buildOrders.ts`, "const m = import.meta.glob('../../data/game/build-orders/*.json', { eager: true });");
    expect(eager.length).toBeGreaterThan(0);
    expect(eager.every((x) => x.to?.startsWith('data/game/build-orders/') && x.to.endsWith('.json') && !x.dynamic && !x.typeOnly)).toBe(true);
    expect(parse(`${ROOT}/src/data/buildOrders.ts`, "const m = import.meta.glob('../../data/game/build-orders/*.json');")).toEqual([]);
    // 真实文件：只有 src/data/buildOrders.ts 用到，它不在 domain/features 下，不改变违规口径
    const real = parse(`${ROOT}/src/data/buildOrders.ts`, readFileSync(`${ROOT}/src/data/buildOrders.ts`, 'utf8'));
    expect(real.filter((x) => x.spec === '../../data/game/build-orders/*.json').length).toBe(eager.length);
    const patches = parse(`${ROOT}/src/data/patchHistory.ts`, readFileSync(`${ROOT}/src/data/patchHistory.ts`, 'utf8'));
    expect(patches.some((x) => x.spec === '../../data/game/patches/*.json' && x.to?.startsWith('data/game/patches/'))).toBe(true);
    const core = parse(`${ROOT}/src/data/index.ts`, readFileSync(`${ROOT}/src/data/index.ts`, 'utf8'));
    expect(core.map((edge) => edge.to)).toEqual(
      // #1029：civs 经 raw/civs，units/techs/buildings 经 ./core（动态 import），index 只直接读 trees.json
      expect.arrayContaining(['src/data/raw/civs.ts', 'src/data/core.ts', 'data/game/trees.json']),
    );
    expect(core.filter((edge) => edge.to === 'src/data/core.ts' && !edge.typeOnly).every((edge) => edge.dynamic)).toBe(true);
    expect(real.map((x) => rule(x)).filter(Boolean)).toEqual([]);
  });

  it('eager glob 的数组写法逐项处理：字面路径、通配、{a,b}、** 与 ! 排除', () => {
    const parse = parseImports as (f: string, t: string) => Edge[];
    const at = `${ROOT}/src/features/z/Z.tsx`;
    const tos = (code: string) => parse(at, code).map((x) => x.to);
    expect(tos("import.meta.glob(['../../../data/game/units.json'], { eager: true });")).toEqual(['data/game/units.json']);
    expect(tos("import.meta.glob(['../../../data/game/{units,techs}.json', '../../../data/game/eco.json'], { eager: true });")).toEqual([
      'data/game/eco.json',
      'data/game/techs.json',
      'data/game/units.json',
    ]);
    const excl = tos("import.meta.glob(['../../../data/game/*.json', '!../../../data/game/{civs,techs}.json'], { eager: true });");
    expect(excl).toContain('data/game/units.json');
    expect(excl).not.toContain('data/game/civs.json');
    expect(excl).not.toContain('data/game/techs.json');
    expect(tos("import.meta.glob('/data/game/build-orders/**/*.json', { eager: true });").length).toBeGreaterThan(0);
    // 数组写法照样落进规则：features 直接 eager glob 核心 JSON 算 core-json-direct
    const edges = parse(at, "import.meta.glob(['../../../data/game/units.json', '../../../data/game/eco.json'], { eager: true });");
    expect(edges.map((x) => rule(x))).toEqual(['core-json-direct', 'core-json-direct']);
    // 非 eager 的数组也不计（同动态 import 口径）
    expect(tos("import.meta.glob(['../../../data/game/units.json']);")).toEqual([]);
  });

  it('eager glob 的参数不是字面量就报错，不静默跳过', () => {
    const parse = parseImports as (f: string, t: string) => Edge[];
    const at = `${ROOT}/src/features/z/Z.tsx`;
    expect(() => parse(at, "const p = '../../../data/game/units.json'; import.meta.glob(p, { eager: true });")).toThrow(/字面量/);
    expect(() => parse(at, "const p = 'units'; import.meta.glob(['../../../data/game/eco.json', `../../../data/game/${p}.json`], { eager: true });")).toThrow(
      /字面量/,
    );
    expect(() => parse(at, "const p = '../../../data/game/units.json'; import.meta.glob([p], { eager: true });")).toThrow(/字面量/);
    expect(() => parse(at, 'import.meta.glob([], { eager: true });')).toThrow(/字面量/);
    expect(() => parse(at, "import.meta.glob('../../../data/game/nope.json', { eager: true });")).toThrow(/不存在/);
  });

  it('require() 与 import x = require() 直接报错，不静默漏扫', () => {
    const parse = parseImports as (f: string, t: string) => Edge[];
    expect(() => parse(`${ROOT}/src/domain/x.ts`, "const r = require('react');")).toThrow(/require/);
    expect(() => parse(`${ROOT}/src/domain/x.ts`, "import r = require('react');")).toThrow(/require/);
    expect(() => parse(`${ROOT}/src/domain/x.ts`, "// const r = require('react');")).not.toThrow();
  });

  it('CI 以 --strict 运行分层检查（#281 ⑤）', () => {
    const ci = readFileSync(`${ROOT}/.github/workflows/ci.yml`, 'utf8');
    expect(ci).toContain('run: node scripts/ci-commands.mjs static');
    expect(STATIC_CHECKS).toContainEqual(['layers', 'npm', ['run', 'lint:layers', '--', '--strict']]);
    expect(ci).not.toMatch(/warn only/i);
  });

  it('Issue 1614 core-static-transitive：受保护入口与无 CORE 共享域登记完整、当前代码零违规且 unitCostAttrs 零外部依赖', () => {
    const required = [
      'src/main.tsx',
      'src/app/App.tsx',
      'src/domain/realCost.ts',
      'src/app/CivDetailPage.tsx',
      'src/features/civs/components/CivList.tsx',
      'src/features/matchup/components/Matchup.tsx',
      'src/features/siege/Siege.tsx',
      'src/features/tree/components/CivTechTree.tsx',
      'src/domain/duelUnmodeledEco.ts',
      'src/domain/simulator.ts',
      'src/domain/buildingSim.ts',
    ];
    expect(CORE_MODULE).toBe('src/data/core.ts');
    expect([...(CORE_ISOLATED as readonly string[])]).toEqual(required);
    for (const file of CORE_ISOLATED as readonly string[]) expect(readFileSync(`${ROOT}/${file}`, 'utf8').length).toBeGreaterThan(0);

    // unitCostAttrs 必须零外部依赖，且 unitCost 保留单源重导出
    const parse = parseImports as (f: string, t?: string) => Edge[];
    expect(parse(`${ROOT}/src/domain/unitCostAttrs.ts`)).toEqual([]);
    expect(UNIT_COST_RESOURCES).toBe(PURE_UNIT_COST_RESOURCES);
    expect(isUnitCostAttribute).toBe(isUnitCostAttrPure);
    expect(Object.keys(COST_ATTR).map(Number)).toEqual([100, 103, 104, 105, 106]);

    // 真实仓库全量扫描零违规；登记了不存在文件时立即 fail-closed 抛错
    expect((layerViolations as () => Violation[])()).toEqual([]);
    expect(() =>
      (layerViolations as (files: string[], opts: { isolated: string[] }) => Violation[])([], { isolated: ['src/domain/missing-entry.ts'] }),
    ).toThrow(/不存在/);
  });

  it('Issue 1614 core-static-transitive：静态传递可达 CORE 立即阻断并打印最短链，import type 与动态 import() 放行', () => {
    const check = coreStaticViolations as (edges: Edge[], isolated?: readonly string[], target?: string) => Violation[];
    const edge = (from: string, to: string, opts: { line?: number; spec?: string; typeOnly?: boolean; dynamic?: boolean } = {}): Edge => ({
      from,
      line: opts.line ?? 1,
      spec: opts.spec ?? to,
      to,
      typeOnly: opts.typeOnly ?? false,
      dynamic: opts.dynamic ?? false,
    });

    // 1) 多路径与环路：取最短静态链，不死循环；非受保护入口不受限
    const graph: Edge[] = [
      edge('src/app/CivDetailPage.tsx', 'src/domain/a.ts', { line: 2, spec: '../domain/a' }),
      edge('src/domain/a.ts', 'src/domain/b.ts', { line: 3 }),
      edge('src/domain/b.ts', 'src/domain/a.ts', { line: 4 }),
      edge('src/domain/b.ts', 'src/domain/c.ts', { line: 5 }),
      edge('src/domain/c.ts', CORE_MODULE, { line: 6 }),
      edge('src/app/CivDetailPage.tsx', 'src/domain/short.ts', { line: 9, spec: '../domain/short' }),
      edge('src/domain/short.ts', CORE_MODULE, { line: 10 }),
      edge('src/features/units/components/UnitDetail.tsx', CORE_MODULE, { line: 1 }),
    ];
    const hits = check(graph, ['src/app/CivDetailPage.tsx']);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({
      from: 'src/app/CivDetailPage.tsx',
      line: 9,
      spec: '../domain/short',
      to: CORE_MODULE,
      rule: 'core-static-transitive',
      chain: ['src/app/CivDetailPage.tsx', 'src/domain/short.ts', CORE_MODULE],
    });

    // 2) import type 与动态 import() 阻断静态传递，均放行
    const safeEdges: Edge[] = [
      edge('src/app/CivDetailPage.tsx', 'src/data/index.ts', { line: 3 }),
      edge('src/data/index.ts', CORE_MODULE, { line: 4, typeOnly: true }),
      edge('src/data/index.ts', CORE_MODULE, { line: 19, dynamic: true }),
      edge('src/domain/duelUnmodeledEco.ts', CORE_MODULE, { line: 1, typeOnly: true }),
      edge('src/domain/simulator.ts', CORE_MODULE, { line: 2, dynamic: true }),
    ];
    expect(check(safeEdges, ['src/app/CivDetailPage.tsx', 'src/domain/duelUnmodeledEco.ts', 'src/domain/simulator.ts'])).toEqual([]);

    // 3) 真实 TS AST 探针：复用真实仓库边，仅将 duelUnmodeledEco.ts 临时回退为静态 import ./unitCost 即刻拦住全部 8 处链路
    const parse = parseImports as (f: string, t?: string) => Edge[];
    const repoEdges = (sourceFiles as () => string[])().flatMap((f) => parse(f));
    const ecoFile = 'src/domain/duelUnmodeledEco.ts';
    const regressionEdges = [
      ...repoEdges.filter((x) => x.from !== ecoFile),
      ...parse(`${ROOT}/${ecoFile}`, "import { isUnitCostAttribute } from './unitCost';\nexport { isUnitCostAttribute };"),
    ];
    const regressionHits = check(regressionEdges);
    const hitFroms = regressionHits.map((v) => v.from);
    for (const affected of [
      'src/app/CivDetailPage.tsx',
      'src/features/civs/components/CivList.tsx',
      'src/features/matchup/components/Matchup.tsx',
      'src/features/siege/Siege.tsx',
      'src/features/tree/components/CivTechTree.tsx',
      'src/domain/duelUnmodeledEco.ts',
      'src/domain/simulator.ts',
      'src/domain/buildingSim.ts',
    ]) {
      expect(hitFroms).toContain(affected);
    }
    const ecoHit = regressionHits.find((v) => v.from === ecoFile);
    expect(ecoHit?.chain).toEqual([ecoFile, 'src/domain/unitCost.ts', 'src/domain/costPolicy.ts', CORE_MODULE]);

    // 4) TS AST 语法变体：export from 与 eager glob 均阻断；import type / inline type / export type / 动态 import() 均放行
    const reexportEdges = parse(`${ROOT}/${ecoFile}`, "export { CORE } from '../data/core';");
    expect(check(reexportEdges, [ecoFile])[0]?.chain).toEqual([ecoFile, CORE_MODULE]);
    const eagerGlobEdges = parse(`${ROOT}/${ecoFile}`, "const m = import.meta.glob('../data/core.ts', { eager: true });");
    expect(check(eagerGlobEdges, [ecoFile])[0]?.chain).toEqual([ecoFile, CORE_MODULE]);
    const allowedSyntaxEdges = parse(
      `${ROOT}/${ecoFile}`,
      [
        "import type { Core } from '../data/core';",
        "import { type Core as CoreAlias } from '../data/core';",
        "export type { Core } from '../data/core';",
        "const load = () => import('../data/core');",
        "const lazy = import.meta.glob('../data/core.ts');",
      ].join('\n'),
    );
    expect(check(allowedSyntaxEdges, [ecoFile])).toEqual([]);
  });

  it('默认模式只报警（退出码 0），--strict 在有违规时退出码 1', () => {
    const run = (...args: string[]) => spawnSync(process.execPath, ['scripts/check-layers.mjs', ...args], { cwd: ROOT, encoding: 'utf8' });
    const warn = run();
    expect(warn.status).toBe(0);
    expect(warn.stdout).toMatch(/^分层边界检查（#281）：\d+ 处越层引用/);
    const report = JSON.parse(run('--json').stdout) as Edge[];
    expect(run('--strict').status).toBe(report.length ? 1 : 0);
    // 连续起 3 个 node 子进程各扫一遍 src，CI 满载时会超过默认 5s（3e3b8b1 上实测超时），单独放宽
  }, 30_000);
});
