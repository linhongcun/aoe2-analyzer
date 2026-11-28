import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateCivRatings } from '../../scripts/check-civ-ratings.mjs';

type Ratings = Record<string, unknown>;
type Row = Record<string, unknown>;

const ratings = JSON.parse(readFileSync('data/sources/civ_ratings.json', 'utf8')) as Ratings;
const civRows = JSON.parse(readFileSync('data/game/civs.json', 'utf8')) as { en: string; fl: number; pk: number; ty: string[]; op: string; s?: unknown }[];
const civNames = civRows.map((civ) => civ.en);
const clone = () => JSON.parse(JSON.stringify(ratings)) as Ratings;
const row = (data: Ratings, civ: string) => data[civ] as Row;

function problemsFor(mutate: (data: Ratings) => void): string[] {
  const data = clone();
  mutate(data);
  return validateCivRatings(data, civNames);
}

const META = ['_doc', 'verifiedAt', 'schemaVersion', 'basis'];

describe('civ_ratings 结构校验（Issue 1563 退役旧主观 s 字段后）', () => {
  it('当前 56 个文明与主观站位元数据通过，fl/pk/ty/op 完整且已退役 s 字段', () => {
    expect(validateCivRatings(ratings, civNames)).toEqual([]);
    expect(Object.keys(ratings).filter((key) => !META.includes(key))).toHaveLength(56);
    const basis = ratings.basis as { positions: Record<string, unknown> };
    expect(Object.keys(basis)).toEqual(['positions']);
    expect(basis.positions.alignedPatch).toBeNull();
    expect(basis.positions.alignedPatchStatus).toBe('unknown');
    expect(basis.positions.independentOfAxes).toBe(true);
    expect(JSON.stringify(basis)).not.toContain('188329');
    expect(String(ratings._doc)).toContain('由维护者主观判断');
    for (const civ of civRows) {
      const source = ratings[civ.en] as { fl: number; pk: number; ty: string[]; op: string; s?: unknown };
      expect(civ.s, civ.en).toBeUndefined();
      expect(source.s, civ.en).toBeUndefined();
      expect(civ.fl, civ.en).toBe(source.fl);
      expect(civ.pk, civ.en).toBe(source.pk);
      expect(civ.ty, civ.en).toEqual(source.ty);
      expect(civ.op, civ.en).toBe(source.op);
    }
  });

  it('站位口径不能冒充补丁对齐或混入退役 8 轴字段', () => {
    const basis = (data: Ratings) => data.basis as Record<string, unknown>;
    const positions = (data: Ratings) => basis(data).positions as Record<string, unknown>;
    expect(problemsFor((data) => delete data.basis).join('\n')).toContain('basis');
    expect(problemsFor((data) => (positions(data).alignedPatch = 188329)).join('\n')).toContain('alignedPatch');
    expect(problemsFor((data) => (positions(data).alignedPatchStatus = 'aligned')).join('\n')).toContain('unknown');
    expect(problemsFor((data) => (positions(data).independentOfAxes = false)).join('\n')).toContain('independentOfAxes');
    expect(problemsFor((data) => (basis(data).axes = ['骑兵'])).join('\n')).toContain('字段必须恰好是');
    expect(problemsFor((data) => (data._doc = '只有主观')).join('\n')).toContain('待核');
  });

  it('缺少元数据、非法日期或版本号会失败', () => {
    expect(problemsFor((data) => delete data._doc).join('\n')).toContain('_doc');
    expect(problemsFor((data) => (data.verifiedAt = '2026-13-40')).join('\n')).toContain('verifiedAt');
    expect(problemsFor((data) => (data.schemaVersion = 0)).join('\n')).toContain('schemaVersion');
  });

  it('缺文明、多文明、字段不齐或残留 s 会失败', () => {
    expect(problemsFor((data) => delete data.Armenians).join('\n')).toContain('Armenians: 评分文件缺少该文明');
    expect(problemsFor((data) => (data.Fake = structuredClone(row(data, 'Armenians')))).join('\n')).toContain('Fake: 评分文件包含 civs.json 中不存在的文明');
    expect(
      problemsFor((data) => {
        row(data, 'Armenians').s = [1, 2, 3, 4, 5, 6, 7, 8];
      }).join('\n'),
    ).toContain('字段必须恰好是');
    expect(
      problemsFor((data) => {
        delete row(data, 'Armenians').op;
      }).join('\n'),
    ).toContain('字段必须恰好是');
  });

  it('ty 必须是非空、无重复且属于固定枚举', () => {
    expect(problemsFor((data) => (row(data, 'Armenians').ty = [])).join('\n')).toContain('1–3 项数组');
    expect(problemsFor((data) => (row(data, 'Armenians').ty = ['inf', 'inf'])).join('\n')).toContain('不能重复');
    expect(problemsFor((data) => (row(data, 'Armenians').ty = ['fake'])).join('\n')).toContain('未知类型');
  });

  it('fl/pk 必须是 1–10 的整数，op 必须非空', () => {
    for (const field of ['fl', 'pk']) {
      expect(
        problemsFor((data) => {
          row(data, 'Armenians')[field] = 0;
        }).join('\n'),
      ).toContain(`${field}: 必须是 1–10`);
      expect(
        problemsFor((data) => {
          row(data, 'Armenians')[field] = 11;
        }).join('\n'),
      ).toContain(`${field}: 必须是 1–10`);
    }
    expect(
      problemsFor((data) => {
        row(data, 'Armenians').op = '';
      }).join('\n'),
    ).toContain('op: 必须是非空字符串');
  });

  it('CLI 对缺文明的 fixture 非 0 退出', () => {
    const root = mkdtempSync(join(tmpdir(), 'civ-ratings-'));
    try {
      mkdirSync(join(root, 'scripts'));
      mkdirSync(join(root, 'data/game'), { recursive: true });
      mkdirSync(join(root, 'data/sources'), { recursive: true });
      const broken = clone();
      delete broken.Armenians;
      writeFileSync(join(root, 'data/sources/civ_ratings.json'), JSON.stringify(broken));
      writeFileSync(join(root, 'data/game/civs.json'), JSON.stringify(civNames.map((en) => ({ en }))));
      const result = spawnSync(process.execPath, ['scripts/check-civ-ratings.mjs', '--root', root], {
        cwd: process.cwd(),
        encoding: 'utf8',
      });
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('Armenians');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
