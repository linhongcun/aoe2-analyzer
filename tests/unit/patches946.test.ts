import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import pageMetadata from '../../data/game/page-metadata.json';
import raw81058 from '../../data/game/patches/81058.json';
import { historyFor, resolveHistoryIdentity, type PatchArchive } from '../../src/domain/patchHistory';
import { parseObjectParam } from '../../src/domain/patches';

const archives = readdirSync('data/game/patches')
  .filter((file) => file.endsWith('.json'))
  .map((file) => JSON.parse(readFileSync(`data/game/patches/${file}`, 'utf8')) as PatchArchive);
const metadata = pageMetadata as Record<string, unknown>;
const archive81058 = { ...(raw81058 as PatchArchive), date: raw81058.releaseDate };

describe('共享历史档案与旧对象路由 #946', () => {
  it('旧对象参数解析保留严格的实体格式', () => {
    expect(parseObjectParam(null)).toBeNull();
    expect(parseObjectParam('unit')).toBeNull();
    expect(parseObjectParam('unit:')).toBeNull();
    expect(parseObjectParam('map:arabia')).toBeNull();
    expect(parseObjectParam('tech:legacy-berserkergang')).toEqual({ type: 'tech', id: 'legacy-berserkergang' });
    expect(parseObjectParam('%')).toBeNull();
  });

  it('每个 archivedTargets 实体页面元数据仍由共享档案生成，且不含版本页面', () => {
    for (const archive of archives) {
      for (const target of archive.archivedTargets ?? []) {
        expect(metadata[`/${target.targetType}/${encodeURIComponent(String(target.targetId))}`], `${archive.id}: ${target.targetId}`).toBeDefined();
      }
    }
    expect(Object.keys(metadata).some((path) => path === '/patches' || path.startsWith('/patches/'))).toBe(false);
  });

  it('目录外科技身份仍能从完整共享档案解析，文明时间线仍按写明对象筛选', () => {
    for (const targetId of ['716', 'legacy-berserkergang', 'legacy-zealotry']) {
      expect(resolveHistoryIdentity(archives, { targetType: 'tech', targetId })).toBeTruthy();
      expect(historyFor(archives, { targetType: 'tech', targetId }).length).toBeGreaterThan(0);
    }
    expect(resolveHistoryIdentity(archives, { targetType: 'tech', targetId: 'missing' }, '目录名')?.name).toBe('目录名');
    expect(resolveHistoryIdentity(archives, { targetType: 'unit', targetId: '999999999' })).toBeNull();
    expect(historyFor([archive81058], { targetType: 'civ', targetId: 'Franks' }).map((row) => row.entry.id)).toContain('81058-1');
  });
});
