import { afterEach, describe, expect, it, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import charge from '../../data/game/charge_attack.json';
import construction from '../../data/game/construction.json';
import healing from '../../data/game/garrison_healing.json';
import scouting from '../../data/content/scouting.json';
import pageMetadata from '../../data/game/page-metadata.json';
import teamBonuses from '../../data/game/team_bonuses.json';
import civEvaluation from '../../data/game/civ_evaluation.json';
import validateCivEvaluation from '../../src/content/schema/compiled/civ-evaluation.mjs';
import mapTactics from '../../data/content/map-tactics.json';
import validateMapTactics from '../../src/content/schema/compiled/map-tactics.mjs';

const modules = [
  '../../data/game/charge_attack.json',
  '../../data/game/construction.json',
  '../../data/game/garrison_healing.json',
  '../../data/content/scouting.json',
  '../../data/game/page-metadata.json',
  '../../data/game/team_bonuses.json',
];
afterEach(() => {
  modules.forEach((path) => vi.doUnmock(path));
  vi.resetModules();
});

describe('#285 JSON 必须先校验再成为可信数据', () => {
  it('攻击类蓄力坏结构必须抛错，不能伪成零或待确认', async () => {
    const bad = structuredClone(charge);
    (bad.examples[0]!.after as unknown as Record<string, unknown>).max_charge = '5';
    vi.doMock('../../data/game/charge_attack.json', () => ({ default: bad }));
    await expect(import('../../src/domain/chargeAttack')).rejects.toThrow(/数据.*校验/);
  });
  it('独立 Node ESM 与浏览器转换均可加载同一份 standalone 代码', () => {
    const source = `
      import { readFileSync } from 'node:fs';
      const inputs = [['charge-attack','data/game/charge_attack.json'],['construction','data/game/construction.json'],['garrison-healing','data/game/garrison_healing.json'],['scouting','data/content/scouting.json'],['page-metadata','data/game/page-metadata.json'],['team-bonuses','data/game/team_bonuses.json'],['civ-evaluation','data/game/civ_evaluation.json'],['map-tactics','data/content/map-tactics.json']];
      for (const [name, path] of inputs) {
        const { default: validate } = await import('./src/content/schema/compiled/' + name + '.mjs');
        if (!validate(JSON.parse(readFileSync(path, 'utf8')))) throw new Error(name + ' standalone failed');
      }
    `;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', source], { encoding: 'utf8' });
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });

  it('施工的共享字典索引超出范围时在展开前拒绝', async () => {
    const bad = structuredClone(construction);
    bad.civs.Franks.units = 999;
    vi.doMock('../../data/game/construction.json', () => ({ default: bad }));
    await expect(import('../../src/data/construction')).rejects.toThrow(/数据.*校验/);
  });

  it('驻军回血不接受把建筑 ID 列表写成字符串', async () => {
    vi.doMock('../../data/game/garrison_healing.json', () => ({ default: { ...healing, hostIds: ['109'] } }));
    await expect(import('../../src/domain/garrisonHealing')).rejects.toThrow(/数据.*校验/);
  });

  it('侦察来源 URL 必须是外部公开链接', async () => {
    const bad = structuredClone(scouting);
    bad.sources[0]!.url = 'file:///scripts/private-source.csv';
    vi.doMock('../../data/content/scouting.json', () => ({ default: bad }));
    await expect(import('../../src/domain/scouting')).rejects.toThrow(/数据.*校验/);
  });

  it('分享元信息不能把标题当数字接收', async () => {
    vi.doMock('../../data/game/page-metadata.json', () => ({ default: { ...pageMetadata, '/': { title: 123, description: '说明' } } }));
    await expect(import('../../src/domain/sharePage')).rejects.toThrow(/数据.*校验/);
  });

  it('团队来源必须拒绝未登记的内部字段', async () => {
    vi.doMock('../../data/game/team_bonuses.json', () => ({ default: { ...teamBonuses, privateCsv: 'internal.csv' } }));
    await expect(import('../../src/domain/teamBonuses')).rejects.toThrow(/数据.*校验/);
  });

  it('文明能力评估预编译校验器接受当前载荷并拒绝越界分值或未登记字段', () => {
    expect(validateCivEvaluation(civEvaluation)).toBe(true);
    const badScore = structuredClone(civEvaluation);
    badScore.civs.Franks!.scores[0] = 10.5;
    expect(validateCivEvaluation(badScore)).toBe(false);
    const extraField = { ...structuredClone(civEvaluation), leaked: true };
    expect(validateCivEvaluation(extraField)).toBe(false);
  });

  it('地图战术库预编译校验器接受当前载荷并拒绝违规双层字段或未知字段', () => {
    expect(validateMapTactics(mapTactics)).toBe(true);
    const badFramework = structuredClone(mapTactics);
    (badFramework.maps.arena!.tactics[0] as Record<string, unknown>).attachesToFrameworks = ['arena-fc-boom'];
    expect(validateMapTactics(badFramework)).toBe(false);
    const extraField = { ...structuredClone(mapTactics), leaked: true };
    expect(validateMapTactics(extraField)).toBe(false);
  });
});
