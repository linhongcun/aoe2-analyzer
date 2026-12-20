/**
 * Consolidated architectural layer boundaries, core data cache, data-family registration,
 * cross-catalog data alignment, docs/image/data boundaries & site metadata domain tests.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { checkDataFamilies } from '../../scripts/check-data-families.mjs';
import { checkDocsBoundary, markdownReads, misplaced, READERS } from '../../scripts/check-docs-boundary.mjs';
// @ts-expect-error 纯 JS 分层脚本
import { classify, CORE_ISOLATED, CORE_MODULE, coreStaticViolations, layerViolations, LOADERS, parseImports, RULES } from '../../scripts/check-layers.mjs';
// @ts-expect-error 纯 JS 静态命令
import { STATIC_CHECKS } from '../../scripts/ci-commands.mjs';
import { civByEn, civs, coreCache, loadCore, loadTrees } from '../../src/data';
import { buildOrders } from '../../src/data/buildOrders';
import { buildCore, CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { ARMC_CLASS_NOTE, MOUNTED_REDUCTION_CLASS } from '../../src/domain/affects';
import { armyResearchChoices, emptyArmyCost, evaluateArmyCost } from '../../src/domain/armyCost';
import { bonusLevel, bonusUsage } from '../../src/domain/bonusUsage';
import { simulateBuild, type EcoData, type UpgradeData } from '../../src/domain/buildSim';
import { civBonuses } from '../../src/domain/civBonus';
import { formatClock } from '../../src/domain/formatTime';
import { simSupport } from '../../src/domain/simSupport';
import type { Trees } from '../../src/domain/types';
import { isUnitCostAttribute, UNIT_COST_RESOURCES } from '../../src/domain/unitCost';
import { commitUrl, versionLabel, type DataSources } from '../../src/shared/utils/dataInfo';
import { appVersion } from '../../src/shared/utils/feedback';

let trees: Trees;
const tmpRoots: string[] = [];
const makeTmpRoot = () => {
  const dir = mkdtempSync(join(tmpdir(), 'data-families-'));
  tmpRoots.push(dir);
  return dir;
};

beforeAll(async () => {
  trees = await loadTrees();
});
afterEach(() => tmpRoots.splice(0).forEach((r) => rmSync(r, { recursive: true, force: true })));

describe('Architecture layer boundaries, data families & core singleton', () => {
  it('enforces zero layer/coreStatic violations, data-family fail-closed guards & CORE cache identity', async () => {
    expect(layerViolations()).toEqual([]);
    expect(coreStaticViolations([{ from: 'src/app/App.tsx', to: CORE_MODULE, typeOnly: false, dynamic: false }]).length).toBe(1);
    expect([
      LOADERS.size,
      Object.keys(RULES).length,
      CORE_ISOLATED.length > 0,
      STATIC_CHECKS.length > 0,
      classify({ from: 'src/shared/ui/Icon.tsx', to: 'src/features/duel/Duel.tsx', typeOnly: false, dynamic: false }),
    ]).toEqual([7, 7, true, true, 'shared-upward']);
    const famRes = checkDataFamilies();
    expect([famRes.errors, famRes.files.length]).toEqual([[], 30]);

    const root = makeTmpRoot();
    for (const sub of ['scripts', 'data/sources', 'data/game', 'tests/unit']) mkdirSync(join(root, sub), { recursive: true });
    writeFileSync(join(root, 'tests/unit/guard.test.ts'), '// fixture');
    writeFileSync(join(root, 'data/sources/data_sources.json'), readFileSync('data/sources/data_sources.json'));
    writeFileSync(join(root, 'data/game/garrison_hosts.json'), '[]');
    const writeFam = (overrides: Record<string, unknown> = {}) =>
      writeFileSync(
        join(root, 'data/sources/data-families.json'),
        JSON.stringify({
          families: [
            {
              file: 'data/game/garrison_hosts.json',
              generator: null,
              pin: 'manual',
              check: [],
              tests: ['tests/unit/guard.test.ts'],
              auditStatus: 'manual-input',
              ...overrides,
            },
          ],
        }),
      );
    writeFam();
    writeFileSync(join(root, 'data/game/extra.json'), JSON.stringify({ meta: { generatedBy: 'scripts/extra_build.py', patch: 'DE Update 188329' } }));
    expect(checkDataFamilies(root).errors.some((e: string) => e.includes('data/game/extra.json') && e.includes('未登记'))).toBe(true);
    rmSync(join(root, 'data/game/extra.json'));
    for (const [override, needle] of [
      [{ auditStatus: 'unknown' }, 'auditStatus 未知'],
      [{ tests: ['tests/unit/missing.test.ts'] }, '测试不存在'],
      [{ generator: 'scripts/extra_build.py' }, 'generator 必须为 null'],
    ] as const) {
      writeFam(override);
      expect(checkDataFamilies(root).errors.some((e: string) => e.includes(needle)), needle).toBe(true);
    }

    const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
    const badJson = tracked.filter(
      (p) =>
        p.endsWith('.json') &&
        ['src/data/', 'src/content/', 'src/domain/', 'src/features/', 'docs/data/', 'docs/design/', 'tests/', 'scripts/'].some((pre) => p.startsWith(pre)),
    );
    expect(badJson).toEqual([]);

    const loaded = await loadCore();
    expect(loaded).toBe(CORE);
    expect(coreCache).toBe(CORE);
    expect(buildCore(CORE.units, CORE.techs, CORE.buildings).units.length).toBe(CORE.units.length);
  });

  it('keeps home tool preview samples zero-dependency and isolates Home.tsx from tool engines and core payloads', () => {
    const sampleFile = 'src/features/home/toolPreviewSamples.ts';
    expect(parseImports(join(process.cwd(), sampleFile))).toEqual([]);

    const previewFile = 'src/features/home/components/ToolCardPreview.tsx';
    const previewImports = parseImports(join(process.cwd(), previewFile));
    expect(previewImports.some((e: { to: string | null }) => e.to === 'src/shared/ui/art.tsx')).toBe(false);

    // Traverse static AND dynamic imports starting from Home.tsx
    const visited = new Set<string>();
    const queue = ['src/features/home/components/Home.tsx'];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      if (visited.has(cur) || !existsSync(join(process.cwd(), cur)) || !/\.(ts|tsx|js|jsx|mjs)$/.test(cur)) continue;
      visited.add(cur);
      for (const edge of parseImports(join(process.cwd(), cur))) {
        if (edge.to && !visited.has(edge.to)) queue.push(edge.to);
      }
    }
    const reached = [...visited];
    const forbidden = [
      'src/data/core.ts',
      'src/data/mapCatalog.ts',
      'src/features/search/CommandPalette.tsx',
      'src/features/duel/components/Duel.tsx',
      'src/features/builds/BuildOrderList.tsx',
      'src/features/formations/FormationsPage.tsx',
      'src/features/production/Production.tsx',
    ];
    for (const target of forbidden) {
      expect(reached, `Home.tsx must not reach ${target}`).not.toContain(target);
    }
    expect(reached.filter((p) => /^data\/(game|content)\/.*\.json$/.test(p))).toEqual([]);
    expect(reached.filter((p) => /worker/i.test(p))).toEqual([]);
  });
});

describe('Cross-catalog data alignment, input validation & metadata helpers', () => {
  it('verifies unit-cost attributes, armor class notes, bonus alignment, validate helpers & site info', () => {
    expect([
      UNIT_COST_RESOURCES.length,
      isUnitCostAttribute(103),
      isUnitCostAttribute(999),
      MOUNTED_REDUCTION_CLASS.length > 0,
      Object.keys(ARMC_CLASS_NOTE).length > 0,
    ]).toEqual([4, true, false, true, true]);

    expect(civs.length).toBe(56);
    const fr = civByEn('Franks')!;
    const bonuses = civBonuses(fr);
    expect(bonuses.length).toBeGreaterThan(0);
    const frEco = bonuses.find((b) => b.src === 'eco')!;
    expect([['all', 'part', 'none'].includes(bonusLevel(frEco)), bonusUsage(frEco).length > 0, simSupport('Franks')]).toEqual([true, true, true]);
    const acCfg = emptyArmyCost('Franks', '4');
    expect(armyResearchChoices({ core: CORE, trees }, acCfg).length).toBeGreaterThan(0);
    expect(evaluateArmyCost({ core: CORE, trees }, { ...acCfg, rows: [{ unit: 569, qty: '10' }] }).blocked).toEqual([]);

    const ups = Object.fromEntries(CORE.units.filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;
    const tl = simulateBuild(buildOrders[0]!, 'Franks', ECO as unknown as EcoData, ups);
    expect([tl.steps.length > 0, formatClock(125)]).toEqual([true, '2:05']);

    const ds: DataSources = {
      patch: { build: 188329, date: '2026-10-01', name: 'Update 188329', detectedFrom: 'test' },
      updated: '2026-10-01',
      sources: { a: { repo: 'SiegeEngineers/aoe2techtree', commit: 'abc', path: 'data/data.json', date: '2026-10-01', use: 'test' } },
    };
    expect([versionLabel(ds), commitUrl(ds.sources.a!), /^v\d+\.\d+\.\d+/.test(appVersion())]).toEqual([
      'DE 188329（2026-10-01）',
      'https://github.com/SiegeEngineers/aoe2techtree/tree/abc/data/data.json',
      true,
    ]);
  });
});

describe('Markdown 只放文档目录，data/ 只放 JSON', () => {
  it('仓库当前状态通过', () => {
    expect(checkDocsBoundary()).toEqual([]);
  });

  it.each(['data/README.md', 'data/reports/ECO-DATA.md', 'data/patch-notes/188329.md', 'src/features/civs/NOTES.md', 'scripts/README.md', 'NOTES.md'])(
    '%s 位置不对',
    (path) => expect(misplaced([path])).toHaveLength(1),
  );

  it.each(['docs/DATA-UPDATE.md', 'docs/reports/ECO-DATA.md', 'role/product-manager.md', '.github/pull_request_template.md', 'README.md', 'CHANGELOG.md'])(
    '%s 位置正确',
    (path) => expect(misplaced([path])).toEqual([]),
  );

  it('data/ 下的脚本、文本等非 JSON 文件被拦下，JSON 放行', () => {
    expect(misplaced(['data/game/units.json', 'data/sources/civ_meta.json'])).toEqual([]);
    expect(misplaced(['data/sources/notes.txt', 'data/game/build.py'])).toHaveLength(2);
  });
});

describe('图片只能放在允许的资产与基线位置', () => {
  it.each([
    'docs/design/mockups/x.png', 'role/x.webp', '.github/x.png', 'feedback.JPG',
    'public/img-extra/x.jpeg', 'src/shared/assets/civ-backgrounds-extra/x.gif',
    'src/features/civs/assets/backgrounds/x.webp', 'tests/e2e/__baselines__-extra/x.svg',
    'tests/e2e/artifacts/x.avif', 'scripts/x.ico', 'public/favicon.svg-extra.svg',
  ])('通过边界检查拦截 %s，并提示使用原生附件', (path) => {
    const problems = checkDocsBoundary({ files: [path] });
    expect(problems).toEqual([expect.stringContaining(`${path}：`)]);
    expect(problems[0]).toContain('GitHub Issue 原生附件');
  });

  it('放行运行时素材、站点 favicon、测试基线和非图片源码', () => {
    expect(misplaced([
      'public/favicon.svg', 'public/img/units/354.webp', 'src/shared/assets/civ-backgrounds/文明 图.WEBP',
      'tests/e2e/__baselines__/pre-redesign/x.png', 'src/icon.svg.ts',
    ])).toEqual([]);
  });
});

describe('已退役的 docs/design/ 目录禁止回流', () => {
  it.each(['docs/design/README.md', 'docs/design/notes.md', 'docs/design/spec.json', 'docs/design/nested/deep/file.md', 'docs/design/.gitkeep'])(
    '通过边界检查拦截 %s 并指向 role/experience-design.md',
    (path) => {
      const problems = checkDocsBoundary({ files: [path] });
      expect(problems).toEqual([expect.stringContaining(`${path}：`)]);
      expect(problems[0]).toContain('docs/design/ 已退役');
      expect(problems[0]).toContain('role/experience-design.md');
      expect(problems[0]).toContain('GitHub Issue 原生附件');
    },
  );

  it('不误拦相似前缀路径', () => {
    expect(misplaced(['docs/design-notes.md', 'docs/designer/notes.md'])).toEqual([]);
  });
});

describe('代码不读 Markdown 正文', () => {
  it.each([
    ['tests/unit/a.test.ts', "expect(readFileSync('docs/reports/EFFECTS-AUDIT.md', 'utf8')).toMatch(/小计/);"],
    ['tests/unit/b.test.ts', "const guide = read('docs/DATA-UPDATE.md');"],
    ['tests/py/test_a.py', "text = (ROOT / 'docs/reports/EFFECTS-AUDIT.md').read_text()"],
    ['scripts/a.py', "DOC_PATH = 'docs/DATA-UPDATE.md'\n\ndoc = text(DOC_PATH)"],
    ['tests/unit/c.test.ts', "for (const file of ['README.md', 'AGENTS.md']) {\n  const body = read(file);\n}"],
    ['scripts/b.py', "VIEW = 'docs/reports/ECO-DATA.md'\nold = (ROOT / VIEW).read_text()"],
    ['vite.config.ts', "const notes = readFileSync('docs/patch-notes/188329.md', 'utf8');"],
  ])('%s 被拦下', (path, source) => expect(markdownReads(path, source)).toHaveLength(1));

  it.each([
    ['写出排版不算读取', 'scripts/a.py', "VIEW = 'docs/reports/ECO-DATA.md'\n(ROOT / VIEW).write_text(report_view(out, report))"],
    ['指向 GitHub 的链接', 'src/a.ts', 'export const url = (build: string) => `${REPO}/blob/main/docs/patch-notes/${build}.md`;'],
    ['CHANGELOG.md 可以读', 'tests/unit/a.test.ts', "const changelog = readFileSync('CHANGELOG.md', 'utf8');"],
    ['按提交读 CHANGELOG.md', 'scripts/release.mjs', "const text = git('show', `${ref}:CHANGELOG.md`);"],
    ['只把路径当作改动清单', 'tests/unit/a.test.ts', "expect(planChanges([change('docs/TESTING.md')])).toMatchObject({ full: false });"],
    ['读 JSON 记录', 'tests/unit/a.test.ts', "const audit = JSON.parse(readFileSync('data/reports/effects-audit.json', 'utf8'));"],
  ])('%s', (_, path, source) => expect(markdownReads(path, source)).toEqual([]));

  it('只检查代码文件，文档和数据里的路径不算', () => {
    expect(checkDocsBoundary({ files: ['docs/README.md', 'data/sources/x.json', 'tests/unit/a.test.ts'], read: () => "const guide = read('docs/DATA-UPDATE.md');" })).toEqual([
      'tests/unit/a.test.ts:1 读取 docs/DATA-UPDATE.md',
    ]);
  });

  it('登记的例外都还在，且各有理由', () => {
    for (const [path, reason] of Object.entries(READERS)) {
      expect(existsSync(path), path).toBe(true);
      expect(reason).not.toBe('');
    }
  });
});
