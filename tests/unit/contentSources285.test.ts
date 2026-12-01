import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateDocument } from '../../scripts/content-schema.mjs';

const directory = 'data/content/';
const contentNames = [
  'castle-defense',
  'contentCatalog',
  'map-tactics-arena',
  'map-tactics-arabia',
  'map-tactics-nomad',
  'map-tactics-black-forest',
  'match-review',
  'mixed-army-rules',
  'mixed-army',
  'scouting',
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
    { name: 'castle-defense', path: ['sources', 0, 'scope'], value: 'main @ 075ead2' },
    { name: 'contentCatalog', path: ['products', 0, 'sources', 0, 'note'], value: '参见 data/game/units.json' },
    { name: 'map-tactics-arena', path: ['maps', 'arena', 'tactics', 0, 'sources', 0, 'label'], value: '参见 data/game/units.json' },
    { name: 'match-review', path: ['sources', 0, 'note'], value: '0123456789abcdef'.repeat(4) },
    { name: 'mixed-army', path: ['sources', 0, 'note'], value: 'commit 0123456789abcdef' },
    { name: 'scouting', path: ['sources', 0, 'note'], value: '提交号 0123456789abcdef0123456789abcdef01234567' },
    { name: 'team-plan', path: ['sources', 0, 'claim'], value: '依据 tests/unit/example.test.ts' },
  ])('$name 实际可见来源字段拒绝内部用语', ({ name, path, value }) => {
    expect(validateDocument(`${directory}${name}.json`, rewrite(name, path, value)).valid).toBe(false);
  });




  it('混兵执行元数据只接受已实现的策略与字段', () => {
    expect(validateDocument(`${directory}mixed-army-rules.json`, rewrite('mixed-army-rules', ['cards', 0, 'strategy'], 'automatic-best-army')).valid).toBe(
      false,
    );
    expect(validateDocument(`${directory}mixed-army-rules.json`, rewrite('mixed-army-rules', ['cards', 0, 'privateCsv'], 'internal')).valid).toBe(false);
  });
});
