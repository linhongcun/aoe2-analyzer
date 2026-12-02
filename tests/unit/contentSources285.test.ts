import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateDocument } from '../../scripts/content-schema.mjs';

const directory = 'data/content/';
const contentNames = [
  'contentCatalog',
  'map-tactics-arena',
  'map-tactics-arabia',
  'map-tactics-nomad',
  'map-tactics-black-forest',
  'match-review',
  'team-plan',
];

/** Every mutation starts from the full real document, preserving unrelated fields. */
function rewrite(name: string, path: readonly (string | number)[], value: unknown): unknown {
  const data: unknown = JSON.parse(readFileSync(`${directory}${name}.json`, 'utf8'));
  let target = data;
  for (const key of path.slice(0, -1)) {
    if (!target || typeof target !== 'object') throw new Error(`Unknown fixture path: ${path.join('.')}`);
    target = (target as Record<string, unknown>)[key];
  }
  const key = path.at(-1);
  if (key === undefined || !target || typeof target !== 'object') throw new Error('Missing mutation target');
  (target as Record<string, unknown>)[key] = value;
  return data;
}

describe('#285 可见来源与隐藏证据具有明确边界', () => {
  it.each(contentNames)('%s 的固定结构不允许附加任意内部字段', (name) => {
    const bad = rewrite(name, ['privateCsv'], 'unreviewed');
    expect(validateDocument(`${directory}${name}.json`, bad).valid).toBe(false);
  });

  it.each([
    { name: 'contentCatalog', path: ['products', 0, 'sources', 0, 'note'], value: '参见 data/game/units.json' },
    { name: 'map-tactics-arena', path: ['maps', 'arena', 'tactics', 0, 'sources', 0, 'label'], value: '参见 data/game/units.json' },
    { name: 'match-review', path: ['sources', 0, 'note'], value: '0123456789abcdef'.repeat(4) },
    { name: 'team-plan', path: ['sources', 0, 'claim'], value: '依据 tests/unit/example.test.ts' },
  ])('$name 实际可见来源字段拒绝内部用语', ({ name, path, value }) => {
    expect(validateDocument(`${directory}${name}.json`, rewrite(name, path, value)).valid).toBe(false);
  });

  it('地图战术元数据只接受已实现的枚举与字段', () => {
    expect(validateDocument(`${directory}map-tactics-arena.json`, rewrite('map-tactics-arena', ['maps', 'arena', 'tactics', 0, 'tier'], 'automatic-best-army')).valid).toBe(
      false,
    );
    expect(validateDocument(`${directory}map-tactics-arena.json`, rewrite('map-tactics-arena', ['maps', 'arena', 'tactics', 0, 'privateCsv'], 'internal')).valid).toBe(false);
  });
});
