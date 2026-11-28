/**
 * v0.30.0 验收：#338 单测部分。Kent 写。
 * 「关于数据」页（src/features/about/AboutData.tsx）显示的是构建时注入的固定版本（data/sources/data_sources.json）；
 * 各数据文件记录的 .dat sha256 必须与之一致，页面上显示的完整哈希才能用来核对市场、文物收入等页面的数据。
 */
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const pins = JSON.parse(readFileSync('data/sources/data_sources.json', 'utf8')) as { sources: Record<string, { sha256?: string; path?: string }> };
const dat = [pins.sources.dat!.sha256!];

interface DatHashHit {
  path: string;
  hash: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

const isDatSourceEntry = (node: Record<string, unknown>): boolean =>
  node.id === 'DAT' || (typeof node.file === 'string' && node.file.endsWith('.dat')) || (typeof node.path === 'string' && node.path.endsWith('.dat'));

// 结构化提取真实标示 .dat 来源的哈希字段，豁免外部文档/科技树/命令快照哈希（Issue 1605）。
function datHashes(data: unknown, prefix = '', parentKey: string | null = null, hits: DatHashHit[] = []): DatHashHit[] {
  if (Array.isArray(data)) {
    data.forEach((item, index) => datHashes(item, `${prefix}[${index}]`, parentKey, hits));
    return hits;
  }
  if (!isRecord(data)) return hits;
  for (const [key, value] of Object.entries(data)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (key === 'datSha256' && typeof value === 'string') {
      hits.push({ path, hash: value });
    } else if (key === 'sha256' && typeof value === 'string' && (parentKey === null || parentKey === 'meta' || parentKey === 'dat' || isDatSourceEntry(data))) {
      hits.push({ path, hash: value });
    } else {
      datHashes(value, path, key, hits);
    }
  }
  return hits;
}

describe('#338 数据文件里的 .dat sha256 与「关于数据」的固定版本一致', () => {
  it('固定版本文件里有 .dat 来源，sha256 是 64 位小写十六进制', () => {
    expect(dat.length).toBeGreaterThan(0);
    for (const h of dat) expect(h).toMatch(/^[0-9a-f]{64}$/);
  });

  const files = readdirSync('data/game')
    .filter((f) => f.endsWith('.json'))
    .sort();
  const gameHits = files.map((f) => ({ f, hits: datHashes(JSON.parse(readFileSync(`data/game/${f}`, 'utf8'))) })).filter(({ hits }) => hits.length > 0);

  it('结构化提取仅校验真实 .dat 指纹，豁免第三方快照与 siege 非 .dat 来源哈希', () => {
    expect(datHashes({ sourceSha256: 'a'.repeat(64), meta: { datSha256: dat[0] } })).toEqual([{ path: 'meta.datSha256', hash: dat[0] }]);
    expect(datHashes({ sha256: 'b'.repeat(64) })[0]?.hash).not.toBe(dat[0]);
    expect(
      datHashes({
        audit: { civs: { Franks: { commandsSha256: 'c'.repeat(64) } } },
        meta: {
          dat: { sha256: dat[0] },
          mechanics: { sha256: 'd'.repeat(64) },
          techtree: { sha256: 'e'.repeat(64) },
        },
      }),
    ).toEqual([{ path: 'meta.dat.sha256', hash: dat[0] }]);
    expect(
      datHashes({
        meta: {
          sources: [
            { id: 'DAT', file: 'dat/empires2_x2_p1.dat', sha256: dat[0] },
            { id: 'REF', file: 'docs/guide.md', sha256: 'f'.repeat(64) },
          ],
        },
      }),
    ).toEqual([{ path: 'meta.sources[0].sha256', hash: dat[0] }]);
    const siegeEntry = gameHits.find((entry) => entry.f === 'siege.json');
    expect(siegeEntry?.hits.map((hit) => hit.path)).toEqual(['meta.dat.sha256']);
    expect(gameHits.length).toBeGreaterThanOrEqual(16);
  });

  for (const { f, hits } of gameHits) {
    it(`data/game/${f} 记录的 ${hits.map((hit) => hit.path).join('、')} 都是固定版本里的 .dat`, () => {
      for (const hit of hits) expect(dat, `${f}:${hit.path}`).toContain(hit.hash.toLowerCase());
    });
  }
});
