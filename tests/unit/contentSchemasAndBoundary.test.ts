import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import formations from '../../data/content/civ-formations.json';
import construction from '../../data/game/construction.json';
import eco from '../../data/game/eco.json';
import mapCatalog from '../../data/game/mapCatalog.json';
import mapModels from '../../data/game/mapModels.json';
import units from '../../data/game/units.json';
import { checkDirectory, LEGACY_SOURCE_BASELINE, ratchetProblems, schemaFileFor, validateDocument } from '../../scripts/content-schema.mjs';
// @ts-expect-error 纯 JS 构建插件脚本，无类型声明
import { dataSlicesPlugin, stripEcoAuditFields } from '../../scripts/vite-data-slices.mjs';
import { isPublicSourceText, isPublicSourceUrl } from '../../src/content/schema/policy.mjs';
import { buildOrders } from '../../src/data/buildOrders';
import { armenianContext } from '../../src/domain/armenianEconomy';
import type { EcoData } from '../../src/domain/buildSim';
import { simScope, simSupport } from '../../src/domain/buildSimCoverage';
import { mechanismContext, mechanismStartingBuildings } from '../../src/domain/buildSimMechanismMeta';
import { georgianContext } from '../../src/domain/georgianEconomy';
import { gatherModel } from '../../src/domain/realCost';

type Mutation = { file: string; path: (string | number)[]; value: unknown };
const loadGame = (file: string): unknown => JSON.parse(readFileSync(`data/game/${file}.json`, 'utf8'));
function rewriteAt(data: unknown, path: readonly (string | number)[], value: unknown): unknown {
  const copy: unknown = structuredClone(data);
  let target = copy;
  for (const key of path.slice(0, -1)) target = (target as Record<string, unknown>)[key];
  (target as Record<string, unknown>)[path.at(-1)!] = value;
  return copy;
}

function deleteAt(data: unknown, path: readonly (string | number)[]): unknown {
  const copy: unknown = structuredClone(data);
  let target = copy;
  for (const key of path.slice(0, -1)) target = (target as Record<string, unknown>)[key];
  delete (target as Record<string, unknown>)[path.at(-1)!];
  return copy;
}

const MISSING_REQUIRED_CASES: readonly [string, readonly (string | number)[]][] = [
  ['charge_attack', ['tech']],
  ['buildings', [0, 'en']],
  ['garrison_healing', ['hostIds']],
  ['civ_evaluation_naval_a4', ['civs', 'Malay', 'axes', 'water_eco', 'status']],
  ['civ_evaluation', ['civs', 'Franks', 'axes', 'cavalry', 'lines']],
  ['scripted_unmodeled_mechanisms', ['techs', 0, 'units']],
];

const PUBLIC_SOURCE_URLS_VALID = [
  'https://github.com/owner/project/blob/0123456789abcdef0123456789abcdef01234567/data.json',
  'https://www.ageofempires.com/games/age-of-empires-ii/',
  'http://example.com/guide',
  'https://8.8.8.8/guide',
  'https://[2606:4700:4700::1111]/guide',
] as const;

const PUBLIC_SOURCE_URLS_INVALID = [
  'file:///data/source.csv',
  '/source/data.json',
  'javascript:alert(1)',
  'https://user:password@github.com/repo',
  'http://localhost/guide',
  'http://127.0.0.1/guide',
  'http://0x7f000001/guide',
  'http://192.168.1.1/guide',
  'http://169.254.169.254/latest',
  'https://[::1]/guide',
  'http://[::ffff:127.0.0.1]/guide',
  'http://[fc00::1]/guide',
  'https://[2001:db8::1]/guide',
  'https://[3fff::1]/guide',
  'http://192.88.99.1/guide',
  'https:example.com/guide',
  'https:///example.com/guide',
  'https://example.com\\guide',
  'https://source.internal/guide',
] as const;

afterEach(() => {
  vi.doUnmock('../../data/game/construction.json');
  vi.unstubAllGlobals();
  vi.resetModules();
});

const BUILD_TIME_GUARDED_FILES: readonly [string, string][] = [
  ['data/game/charge_attack.json', 'data-charge-attack.json'],
  ['data/game/eco.json', 'data-eco.json'],
  ['data/game/construction.json', 'data-construction.json'],
  ['data/game/buildings.json', 'data-buildings.json'],
  ['data/game/garrison_healing.json', 'data-garrison-healing.json'],
  ['data/game/page-metadata.json', 'data-page-metadata.json'],
  ['data/game/civ_evaluation.json', 'data-civ-evaluation.json'],
  ['data/game/civ_evaluation_a4_none.json', 'data-civ-evaluation.json'],
  ['data/game/civ_evaluation_a3_full.json', 'data-civ-evaluation.json'],
  ['data/game/civ_evaluation_a3_none.json', 'data-civ-evaluation.json'],
  ['data/game/civ_evaluation_a2_full.json', 'data-civ-evaluation.json'],
  ['data/game/civ_evaluation_a2_none.json', 'data-civ-evaluation.json'],
  ['data/game/civ_evaluation_naval_a4.json', 'data-civ-evaluation-naval.json'],
  ['data/game/civ_evaluation_naval_a3.json', 'data-civ-evaluation-naval.json'],
  ['data/game/civ_evaluation_naval_a2.json', 'data-civ-evaluation-naval.json'],
  ['data/game/scripted_unmodeled_mechanisms.json', 'data-scripted-unmodeled-mechanisms.json'],
  ['data/game/mapModels.json', 'data-map-models.json'],
];

const STRUCTURE_MUTATIONS: Mutation[] = [
  { file: 'charge_attack', path: ['examples', 0, 'after', 'max_charge'], value: '5' },
  { file: 'charge_attack', path: ['examples', 0, 'after', 'charge_event'], value: 2 },
  { file: 'charge_attack', path: ['examples', 0, 'after', 'charge_type'], value: false },
  { file: 'charge_attack', path: ['commands', 12, 'D'], value: true },
  { file: 'charge_attack', path: ['meta', 'fieldSemantics', 'seconds'], value: 'file:///private' },
  { file: 'charge_attack', path: ['meta', 'unexpected'], value: 1 },
  { file: 'civs', path: [0, 'ty'], value: [] },
  { file: 'civ_evaluation', path: ['civs', 'Franks', 'scores', 0], value: 11 },
  { file: 'civ_evaluation', path: ['meta', 'slice', 'goldState'], value: 'no-gold' },
  { file: 'civ_evaluation_a4_none', path: ['civs', 'Franks', 'axes', 'defense', 'freeGoldTechs'], value: [] },
  { file: 'civ_evaluation', path: ['rubric'], value: {} },
  { file: 'civ_evaluation_a4_none', path: ['civs', 'Turks', 'deltas'], value: [0, 0, 0, 0, 0, 0, 0] },
  { file: 'civ_evaluation_a4_none', path: ['civs', 'Turks', 'axes', 'economy', 'nonTradeGold'], value: {} },
  { file: 'civ_evaluation_a4_none', path: ['civs', 'Persians', 'axes', 'ranged', 'freeGoldTechs'], value: [] },
  { file: 'civ_evaluation', path: ['civs', 'Franks', 'axes', 'cavalry', 'lines'], value: [{ id: 1, zh: '甲' }, { id: 2, zh: '乙' }] },
  { file: 'civ_evaluation', path: ['civs', 'Franks', 'axes', 'cavalry', 'lines', 0, 'summary'], value: 'dead' },
  { file: 'civ_evaluation', path: ['civs', 'Franks', 'axes', 'defense', 'lines'], value: [] },
  { file: 'civ_evaluation', path: ['civs', 'Aztecs', 'axes', 'cavalry', 'lines'], value: [{ id: 1, zh: '骑' }] },
  { file: 'civ_evaluation_naval_a4', path: ['meta', 'slice', 'goldState'], value: 'none' },
  { file: 'civ_evaluation_naval_a4', path: ['civs', 'Vikings', 'axes', 'demo', 'status'], value: 'no-free-unit' },
  { file: 'civ_evaluation_naval_a4', path: ['rubric'], value: {} },
  { file: 'civ_evaluation_naval_a4', path: ['civs', 'Vikings', 'axes', 'water_eco', 'defenseCheck'], value: {} },
  { file: 'civ_evaluation_naval_a4', path: ['civs', 'Vikings', 'axes', 'galley', 'lines'], value: [] },
  { file: 'civ_evaluation_naval_a3', path: ['civs', 'Malay', 'axes', 'water_eco', 'factors'], value: [] },
  { file: 'civ_evaluation_naval_a2', path: ['civs', 'Mayans', 'scores', 5], value: 10.5 },
  { file: 'units', path: [0, 'arms'], value: [['Cavalry', 1, 'extra']] },
  { file: 'techs', path: [0, 'pre'], value: '22' },
  { file: 'buildings', path: [0, 'cost', 'Wood'], value: -1 },
  { file: 'trees', path: ['t', 'Armenians', 0, 3, 0], value: [1, 0, 'u', 74, 1, null, 7] },
  { file: 'effects', path: ['techs', 'Yeomen', 'rules', 0, 'fx', 0], value: { s: 'bonus', v: 2 } },
  { file: 'eco', path: ['civEco', 'Armenians', 0, 'effects', 0, 'kind'], value: 'attr' },
  { file: 'garrison_general', path: ['civs', 'Khmer', 'baseOverrides', '70', 'resourceCapacity'], value: '0' },
  { file: 'garrison_healing', path: ['hostIds'], value: ['109'] },
  { file: 'garrison_techs', path: ['techs', '10'], value: 1 },
  { file: 'garrison_hosts', path: [0], value: 109.5 },
  { file: 'construction', path: ['civs', 'Franks', 'units'], value: -1 },
  { file: 'market', path: ['engine', 'rounding'], value: 'ceil' },
  { file: 'relic_income', path: ['audit', 'monasteries', '1806', 'tasks', 0, 'work_value_1'], value: '1' },
  { file: 'generate_resource', path: ['modifiers', 0, 'op'], value: 'add' },
  { file: 'catalog-introductions', path: ['techs', '3'], value: 'release-1' },
  { file: 'mapCatalog', path: ['maps', 0, 'preview', 'sourceUrl'], value: 'file:///cache/map.webp' },
  { file: 'mapModels', path: ['meta', 'schemaVersion'], value: 1 },
  { file: 'mapPreviews', path: ['arabia', 'width'], value: 0 },
  { file: 'page-metadata', path: ['/', 'title'], value: 123 },
  { file: 'search-py', path: ['市场买卖', 'py'], value: '123' },
  { file: 'build-orders/hybrid-fish-18', path: ['steps', 0, 'actions'], value: [{ type: 'train', unit: '83' }] },
  { file: 'scripted_unmodeled_mechanisms', path: ['units', 0, 'kind'], value: 'invalid' },
  { file: 'scripted_unmodeled_mechanisms', path: ['techs', 0, 'techId'], value: '910' },
  { file: 'scripted_unmodeled_mechanisms', path: ['meta', 'extra'], value: true },
];

const SOURCE_MUTATIONS: Mutation[] = [
  { file: 'relic_income', path: ['meta', 'patch'], value: 'CSV row 1' },
  { file: 'market', path: ['engine', 'sources', 0, 'scope'], value: '由 CSV 行计算' },
  { file: 'build-orders/hybrid-fish-18', path: ['sources', 0, 'ref'], value: 'owner/repository@abcdef12' },
  { file: 'build-orders/hybrid-fish-18', path: ['sources', 0, 'section'], value: 'src/content/build-orders/example.yaml' },
  { file: 'build-orders/hybrid-fish-18', path: ['license'], value: '提交 abcdef12 转写' },
  { file: 'scripted_unmodeled_mechanisms', path: ['meta', 'source'], value: 'SHA256: internal digest' },
];

describe('内容与生成 JSON Schema 全覆盖、公开来源边界与动态入口防线', () => {
  it('全目录零问题覆盖、17 份构建期 Schema 绑定、49 项深层结构变异与 6 项来源变异均被拒收', () => {
    const walk = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : e.name.endsWith('.json') ? [join(dir, e.name)] : []));
    const fullCheck = checkDirectory(process.cwd());
    expect([fullCheck.files.sort(), fullCheck.problems, LEGACY_SOURCE_BASELINE]).toEqual([[...walk('data/content'), ...walk('data/game')].sort(), [], []]);
    expect(ratchetProblems(fullCheck.problems)).toEqual({ errors: [], warnings: [] });

    for (const [file, schema] of BUILD_TIME_GUARDED_FILES) {
      expect([schemaFileFor(file), validateDocument(file, JSON.parse(readFileSync(file, 'utf8'))).valid], file).toEqual([schema, true]);
    }
    const cache = new Map<string, unknown>();
    const cached = (f: string) => cache.get(f) ?? cache.set(f, loadGame(f)).get(f)!;
    for (const m of [...STRUCTURE_MUTATIONS, ...SOURCE_MUTATIONS]) {
      expect(validateDocument(`data/game/${m.file}.json`, rewriteAt(cached(m.file), m.path, m.value)).valid, `${m.file}:${m.path.join('.')}`).toBe(false);
    }
    for (const [file, path] of MISSING_REQUIRED_CASES) {
      const res = validateDocument(`data/game/${file}.json`, deleteAt(cached(file), path));
      expect([res.valid, res.problems.some((p) => p.code === 'schema')], `${file}:delete:${path.join('.')}`).toEqual([false, true]);
    }
    const badBengaliEco = structuredClone(eco);
    const ageSpawnRow = badBengaliEco.civEco.Bengalis.find((row) => 'ageSpawn' in row && row.ageSpawn);
    expect(ageSpawnRow).toBeDefined();
    (ageSpawnRow as unknown as { ageSpawn: Record<string, unknown> }).ageSpawn.extra = 1;
    const bengaliRes = validateDocument('data/game/eco.json', badBengaliEco);
    expect([bengaliRes.valid, bengaliRes.problems.some((p) => p.code === 'schema')]).toEqual([false, true]);
    const badConRef = structuredClone(construction);
    badConRef.civs.Franks.units = 999;
    const conRefRes = validateDocument('data/game/construction.json', badConRef);
    expect([conRefRes.valid, conRefRes.problems.some((p) => p.code === 'reference'), conRefRes.problems.some((p) => p.code === 'schema')]).toEqual([false, true, false]);

    // 文明阵容骨架、内容文件未知字段、timeline meta 与 eco/mapModels/garrison_general 特例
    for (const mutate of [
      (c: typeof formations) => { c[2]!.routes[0]!.id = 'bad route id'; },
      (c: typeof formations) => { Object.assign(c[2]!.routes[0]!, { unexpected: true }); },
      (c: typeof formations) => { c[2]!.routes[0]!.weakness = ''; },
      (c: typeof formations) => { c[2]!.routes[0]!.weakness = '长'.repeat(61); },
      (c: typeof formations) => { c[2]!.routes[0]!.units = { core: [] }; },
      (c: typeof formations) => { c[2]!.routes[0]!.units = { core: [], choices: [[4]] }; },
    ]) {
      const copy = structuredClone(formations);
      mutate(copy);
      expect(validateDocument('data/content/civ-formations.json', copy).valid).toBe(false);
    }
    expect(validateDocument('data/content/not-registered.json', {}).valid).toBe(false);
    expect(validateDocument('data/game/units.json', [{ ...units[0], hp: '100' }]).valid).toBe(false);
    expect(validateDocument('data/game/page-metadata.json', { '/': { title: '页', description: '说明', stats: [['数', 1, '多']] } }).valid).toBe(false);

    for (const [name, path] of [
      ['civ-formations', [0, 'privateCsv']], ['timelines/civs', ['privateCsv']],
      ['timelines/units', ['privateCsv']], ['timelines/buildings', ['privateCsv']], ['timelines/versions', ['privateCsv']],
    ] as const) {
      expect(validateDocument(`data/content/${name}.json`, rewriteAt(JSON.parse(readFileSync(`data/content/${name}.json`, 'utf8')), path, 'x')).valid).toBe(false);
    }
    expect(validateDocument('data/content/timelines/civs.json', rewriteAt(JSON.parse(readFileSync('data/content/timelines/civs.json', 'utf8')), ['meta', 'source'], '参见 data/game/units.json')).valid).toBe(false);
    expect(validateDocument('data/content/timelines/civs.json', rewriteAt(JSON.parse(readFileSync('data/content/timelines/civs.json', 'utf8')), ['meta', 'entityType'], 'bad')).valid).toBe(false);

    const gg = cached('garrison_general');
    expect([
      validateDocument('data/game/garrison_general.json', rewriteAt(gg, ['civs', 'Khmer', 'baseOverrides', '70', 'resourceCapacity'], 0)).valid,
      validateDocument('data/game/garrison_general.json', rewriteAt(gg, ['civs', 'Khmer', 'baseOverrides', '70', 'privateOverride'], 1)).valid,
      validateDocument('data/game/garrison_general.json', rewriteAt(gg, ['unitUpgradeTechs'], {})).valid,
      validateDocument('data/game/garrison_general.json', rewriteAt(gg, ['units', '4', 'catalog'], { age: 2, pic: null, civs: [] })).valid,
      validateDocument('data/game/garrison_general.json', rewriteAt(gg, ['units', '4', 'catalog'], { age: 2, civs: [] })).valid,
    ]).toEqual([true, false, false, true, false]);

    const badEco = structuredClone(eco);
    delete (badEco.civEco.Wei[0]!.spawn as unknown as Record<string, unknown>).commands;
    expect(validateDocument('data/game/eco.json', badEco).valid).toBe(false);
    expect(validateDocument('data/game/eco.json', rewriteAt(eco, ['ageReq', '2', 'req'], { n: 1, of: [{ privateRequirement: 12 }] })).valid).toBe(false);
    expect(
      validateDocument(
        'data/game/civ_evaluation_a4_none.json',
        rewriteAt(cached('civ_evaluation_a4_none'), ['civs', 'Turks', 'axes', 'cavalry', 'lines', 0, 'zh'], '重装轻骑兵'),
      ).valid,
    ).toBe(true);
    expect(
      validateDocument(
        'data/game/civ_evaluation_a4_none.json',
        rewriteAt(cached('civ_evaluation_a4_none'), ['civs', 'Turks', 'deltas'], [0, 0, 0, 0, 0, 0, 0]),
      ).valid,
    ).toBe(false);

    const badModels = structuredClone(mapModels) as unknown as { meta: { checkedAt: string }; maps: { matchSize: string; sizePreset: string; topology: { widthTiles: number; heightTiles: number }; teamLayout: { availableRoles: string[] } }[] };
    badModels.meta.checkedAt = '2099-01-01';
    expect(validateDocument('data/game/mapModels.json', badModels).valid).toBe(false);
    const bad4v4 = structuredClone(mapModels) as unknown as typeof badModels;
    const m4 = bad4v4.maps.find((m) => m.matchSize === '4v4')!;
    m4.sizePreset = 'huge';
    m4.topology.widthTiles = 240;
    m4.topology.heightTiles = 240;
    expect(validateDocument('data/game/mapModels.json', bad4v4).valid).toBe(false);

    // civs.bon 公开来源校验
    const civRows = cached('civs') as { en: string; bon: string[] }[];
    const celtsIdx = civRows.findIndex((c) => c.en === 'Celts');
    expect(gatherModel(2, 'Celts').applied.some((l) => l.source === civRows[celtsIdx]?.bon[0])).toBe(true);
    expect(validateDocument('data/game/civs.json', rewriteAt(civRows, [celtsIdx, 'bon', 0], 'SHA256: internal CSV row')).valid).toBe(false);
  });

  it('公开来源策略、棘轮防回归、动态入口拒收与 check-content CLI 模式', async () => {
    for (const ok of PUBLIC_SOURCE_URLS_VALID) expect(isPublicSourceUrl(ok), ok).toBe(true);
    for (const bad of PUBLIC_SOURCE_URLS_INVALID) expect(isPublicSourceUrl(bad), bad).toBe(false);
    for (const ok of ['DE185872', '2026-10-26 核对', 'decade', 'defaced', '来源 https://github.com/owner/project/blob/0123456789abcdef0123456789abcdef01234567/data.json']) {
      expect(isPublicSourceText(ok), ok).toBe(true);
    }
    for (const bad of ['075ead2', 'main @ 075ead2', 'repo/source@f09ed56', 'SHA256', '内部 CSV 行', 'src/content/build-orders/scouts.yaml', 'data/game/units.json']) {
      expect(isPublicSourceText(bad), bad).toBe(false);
    }

    // 棘轮不接受新/历史豁免
    const badCat = structuredClone(mapCatalog) as unknown as { meta: { copyright: string } };
    badCat.meta.copyright = 'commit abcdef12';
    const fresh = validateDocument('data/game/mapCatalog.json', badCat).problems;
    const issue = fresh.find((e) => e.keyword === 'format')!;
    expect(ratchetProblems(fresh, [{ file: issue.file, path: issue.path, format: 'source-text', valueSha256: issue.valueSha256! }]).errors.some((e) => e.code === 'baseline')).toBe(true);

    // 运行时 construction & naval fetch 守卫
    const badCon = structuredClone(construction);
    badCon.civs.Franks.units = 999;
    vi.doMock('../../data/game/construction.json', () => ({ default: badCon }));
    await expect(import('../../src/data/construction')).rejects.toThrow(/数据.*校验/);

    const badNaval = rewriteAt(loadGame('civ_evaluation_naval_a4'), ['meta', 'slice', 'goldState'], 'none');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response(JSON.stringify(badNaval))));
    const { loadNavalEvaluation } = await import('../../src/data/civEvaluationNaval');
    await expect(loadNavalEvaluation(4, true)).rejects.toThrow(/数据.*校验/);

    // CLI 默认告警 vs --strict 失败 & 未登记/坏语法发现
    const root = mkdtempSync(join(tmpdir(), 'content-check-'));
    mkdirSync(join(root, 'data/content'), { recursive: true });
    mkdirSync(join(root, 'data/game'), { recursive: true });
    writeFileSync(join(root, 'data/content/civ-formations.json'), JSON.stringify(formations));
    writeFileSync(join(root, 'data/game/mapCatalog.json'), JSON.stringify({ ...mapCatalog, unknownField: 1 }));
    writeFileSync(join(root, 'data/content/not-registered.json'), '{}');
    writeFileSync(join(root, 'data/game/construction.json'), '{broken');
    try {
      const warn = spawnSync(process.execPath, [resolve('scripts/check-content.mjs'), '--root', root], { encoding: 'utf8' });
      const strict = spawnSync(process.execPath, [resolve('scripts/check-content.mjs'), '--root', root, '--strict'], { encoding: 'utf8' });
      expect([warn.status, strict.status]).toEqual([0, 1]);
      expect(strict.stderr).toContain('data/content/not-registered.json');
      expect(strict.stderr).toContain('data/game/construction.json');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('构建期 eco 审计键精准剥离（412 键 / 8 豁免）、两文明语义回归与 4 项已裁剪目录字段 Schema 拒收', async () => {
    const rawEco = loadGame('eco') as EcoData;
    const rawJson = JSON.stringify(rawEco);
    const stripped = stripEcoAuditFields(rawEco) as EcoData;
    const strippedJson = JSON.stringify(stripped);
    expect(JSON.stringify(rawEco)).toBe(rawJson);
    expect(stripEcoAuditFields(stripped)).toEqual(stripped);
    expect(Buffer.byteLength(rawJson, 'utf8') - Buffer.byteLength(strippedJson, 'utf8')).toBe(9554);

    const tally = (doc: EcoData) => {
      let freeTech = 0;
      let nonFree = 0;
      let nullLabel = 0;
      let strLabel = 0;
      let rowName = 0;
      const keptNulls: Record<string, number> = {};
      for (const [civEn, rows] of Object.entries(doc.civEco)) {
        for (const row of rows) {
          if (typeof row.name === 'string') rowName++;
          for (const eff of row.effects as unknown as Array<Record<string, unknown>>) {
            if (Object.hasOwn(eff, 'techName')) {
              if (eff.kind === 'freeTech') freeTech++;
              else nonFree++;
            }
            if (Object.hasOwn(eff, 'label')) {
              if (eff.label === null) {
                nullLabel++;
                const key = `${civEn}:${String(row.tech)}`;
                keptNulls[key] = (keptNulls[key] ?? 0) + 1;
              } else if (typeof eff.label === 'string') strLabel++;
            }
          }
        }
      }
      return { counts: [freeTech, nonFree, nullLabel, strLabel, rowName] as const, keptNulls };
    };

    expect(tally(rawEco).counts).toEqual([33, 288, 92, 40, 258]);
    const afterTally = tally(stripped);
    expect(afterTally.counts).toEqual([33, 0, 8, 0, 258]);
    expect(afterTally.keptNulls).toEqual({ 'Armenians:949': 1, 'Armenians:957': 3, 'Georgians:925': 1, 'Georgians:926': 2, 'Georgians:934': 1 });

    const nonCivKeys = Object.keys(rawEco).filter((k) => k !== 'civEco');
    expect(nonCivKeys).toHaveLength(23);
    for (const key of nonCivKeys) {
      expect((stripped as unknown as Record<string, unknown>)[key], key).toEqual((rawEco as unknown as Record<string, unknown>)[key]);
    }

    // 合成反例：豁免的 5 条 bonus 行上非 null 字符串 label 仍须剥离，仅 label === null 豁免
    const synthEco = structuredClone(rawEco);
    for (const [civEn, techId] of [
      ['Georgians', 925],
      ['Georgians', 926],
      ['Georgians', 934],
      ['Armenians', 949],
      ['Armenians', 957],
    ] as const) {
      const row = synthEco.civEco[civEn]!.find((r) => r.source === 'bonus' && r.tech === techId)!;
      (row.effects[0] as unknown as Record<string, unknown>).label = 'audit-tag';
    }
    const synthStripped = stripEcoAuditFields(synthEco) as EcoData;
    expect(tally(synthStripped).counts).toEqual([33, 0, 3, 0, 258]);
    expect(tally(synthStripped).keptNulls).toEqual({ 'Armenians:957': 2, 'Georgians:926': 1 });

    // dataSlicesPlugin() serve/build 双模式加载校验
    type SlicePlugin = { configResolved: (cfg: { command: 'serve' | 'build' }) => void; load: (id: string) => Promise<string | null> };
    const ecoPath = resolve('data/game/eco.json');
    const ecoRealQuery = `${realpathSync(ecoPath)}?raw`;
    const servePlugin = dataSlicesPlugin() as SlicePlugin;
    servePlugin.configResolved({ command: 'serve' });
    expect(await servePlugin.load(ecoPath)).toBeNull();
    expect(await servePlugin.load(ecoRealQuery)).toBeNull();

    const buildPlugin = dataSlicesPlugin() as SlicePlugin;
    buildPlugin.configResolved({ command: 'build' });
    const loadedRaw = await buildPlugin.load(ecoPath);
    const loadedQuery = await buildPlugin.load(ecoRealQuery);
    expect(typeof loadedRaw).toBe('string');
    expect(loadedRaw!.startsWith('{')).toBe(true);
    expect(loadedQuery).toBe(loadedRaw);
    const builtEco = JSON.parse(loadedRaw!) as EcoData;
    expect(builtEco).toEqual(stripped);

    // 生产切片后格鲁吉亚/亚美尼亚两文明完整语义回归（起始建筑 1808 + 支持性 + 数值损坏拒收反例）
    for (const [label, doc] of [
      ['raw', rawEco],
      ['built', builtEco],
    ] as const) {
      const gCtx = georgianContext(doc);
      expect([gCtx.start, gCtx.elevation, gCtx.church, gCtx.reasons], `${label}:Georgians`).toEqual([true, true, true, []]);
      expect(mechanismStartingBuildings('Georgians', mechanismContext(doc, 'Georgians')), `${label}:startBuildings`).toContain(1808);
      expect(simScope(doc, buildOrders, 'Georgians').buildings.has(1808), `${label}:scope1808`).toBe(true);
      expect(simSupport(doc, 'Georgians', buildOrders), `${label}:supportGeo`).toEqual({ supported: true, reasons: [] });
      const aCtx = armenianContext(doc);
      expect([aCtx.discount, aCtx.relic, aCtx.reasons], `${label}:Armenians`).toEqual([true, true, []]);
      expect(simSupport(doc, 'Armenians', buildOrders), `${label}:supportArm`).toEqual({ supported: true, reasons: [] });
    }

    const badGeo = structuredClone(builtEco);
    (badGeo.civEco.Georgians!.find((r) => r.tech === 925)!.effects[0] as unknown as { v: number }).v = 2;
    expect([georgianContext(badGeo).start, simSupport(badGeo, 'Georgians', buildOrders).supported]).toEqual([false, false]);
    const badArm = structuredClone(builtEco);
    (badArm.civEco.Armenians!.find((r) => r.tech === 957)!.effects[0] as unknown as { v: number }).v = 2;
    expect([armenianContext(badArm).relic, simSupport(badArm, 'Armenians', buildOrders).supported]).toEqual([false, false]);

    // 4 项已裁剪目录字段（5 路径）Schema additionalProperties 拒收
    const unitsRaw = loadGame('units') as Array<Record<string, unknown>>;
    const formIdx = unitsRaw.findIndex((u) => 'form' in u);
    expect(formIdx).toBeGreaterThanOrEqual(0);
    for (const [file, path, val] of [
      ['buildings', [0, 'descEn'], 'Barracks'],
      ['techs', [0, 'ben'], 'Barracks'],
      ['units', [0, 'ben'], 'Barracks'],
      ['units', [0, 'frameDelay'], 0],
      ['units', [formIdx, 'form', 'frameDelay'], 0],
    ] as const) {
      const res = validateDocument(`data/game/${file}.json`, rewriteAt(loadGame(file), path, val));
      expect([res.valid, res.problems.some((p) => p.code === 'schema' && p.keyword === 'additionalProperties')], `${file}:${path.join('.')}`).toEqual([false, true]);
    }
  });
});
