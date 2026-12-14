import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateDocument } from '../../scripts/content-schema.mjs';

const directory = 'data/content/';
const fixedStructureCases: readonly { name: string; path: readonly (string | number)[] }[] = [
  { name: 'civ-formations', path: [0, 'privateCsv'] },
  { name: 'civ-formation-counters', path: ['privateCsv'] },
  { name: 'timelines/civs', path: ['privateCsv'] },
  { name: 'timelines/units', path: ['privateCsv'] },
  { name: 'timelines/buildings', path: ['privateCsv'] },
  { name: 'timelines/versions', path: ['privateCsv'] },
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
  it.each(fixedStructureCases)('$name 的固定结构不允许附加任意内部字段', ({ name, path }) => {
    const bad = rewrite(name, path, 'unreviewed');
    expect(validateDocument(`${directory}${name}.json`, bad).valid).toBe(false);
  });

  it.each([
    { name: 'timelines/civs', path: ['meta', 'source'], value: '参见 data/game/units.json' },
    { name: 'timelines/versions', path: ['meta', 'source'], value: '参见 data/game/units.json' },
  ])('$name 实际可见来源字段拒绝内部用语', ({ name, path, value }) => {
    expect(validateDocument(`${directory}${name}.json`, rewrite(name, path, value)).valid).toBe(false);
  });

  it('更新日志元数据只接受已实现的枚举与字段', () => {
    expect(validateDocument(`${directory}timelines/civs.json`, rewrite('timelines/civs', ['meta', 'entityType'], 'automatic-best-army')).valid).toBe(false);
    expect(validateDocument(`${directory}timelines/civs.json`, rewrite('timelines/civs', ['meta', 'privateCsv'], 'internal')).valid).toBe(false);
  });
});
