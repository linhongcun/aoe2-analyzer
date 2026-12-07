// v0.30.0 #335 验收：全站来源日期统一按北京时间（UTC+8）。
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const HISTORICAL_SOURCES = {
  aoe2techtree: { repo: 'SiegeEngineers/aoe2techtree', commit: '3bb43b1439eef88dfe7fe892d7f7dc41ac9dd76f', ts: '2026-09-22T19:21:29Z', date: '2026-09-23' },
  halfon: { repo: 'SiegeEngineers/halfon', commit: 'abb48fdbedba57d5afe2b7941d6ae85cf6e0e803', ts: '2026-09-22T19:26:06Z', date: '2026-09-23' },
  dat: { repo: 'SiegeEngineers/auto-mods', commit: '0c38027504532826c9922e4db77e2c1d33554291', ts: '2026-10-07T11:52:25Z', date: '2026-10-07' },
} as const;

function beijingDate(ts: string): string {
  const ms = Date.parse(ts);
  if (Number.isNaN(ms)) throw new Error(`无效时间戳 ${ts}`);
  return new Date(ms + 8 * 3600_000).toISOString().slice(0, 10);
}

const PUBLISHED = new Set(['publishedAt', 'published', 'date']);
const UPDATED = new Set(['updatedAt']);
type Entry = { file: string; path: string; field: 'published' | 'updated'; date: string; url: string };

function collectContentDates(): Entry[] {
  const out: Entry[] = [];
  const walk = (o: unknown, path: string, file: string) => {
    if (Array.isArray(o)) return o.forEach((v, i) => walk(v, `${path}[${i}]`, file));
    if (!o || typeof o !== 'object') return;
    const rec = o as Record<string, unknown>;
    const url = [rec.url, rec.href, rec.source].find((v): v is string => typeof v === 'string' && /^https?:\/\//.test(v));
    for (const [k, v] of Object.entries(rec)) {
      if (url && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && (PUBLISHED.has(k) || UPDATED.has(k)))
        out.push({ file, path: `${path}.${k}`, field: UPDATED.has(k) ? 'updated' : 'published', date: v, url });
      walk(v, `${path}.${k}`, file);
    }
  };
  for (const f of readdirSync('data/content').filter((x) => x.endsWith('.json'))) {
    walk(JSON.parse(readFileSync(`data/content/${f}`, 'utf8')), '', `data/content/${f}`);
  }
  return out;
}

describe('#335 来源日期北京时间口径', () => {
  it('换算边界：UTC 16:00 起算北京时间次日', () => {
    expect(beijingDate('2024-11-14T15:59:59Z')).toBe('2024-11-14');
    expect(beijingDate('2024-11-14T16:00:00Z')).toBe('2024-11-15');
    expect(beijingDate('2024-11-14T08:49:35-08:00')).toBe('2024-11-15');
  });

  it('data/content/*.json 零未登记的发布/更新日期', () => {
    expect(collectContentDates()).toEqual([]);
  });

  it('开局库 review.date / accessed 保持 f856c9e 原值', () => {
    const dir = 'data/game/build-orders';
    const got: Record<string, string[]> = {};
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
      const dates: string[] = [];
      JSON.stringify(JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')), (k, v) => {
        if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) dates.push(`${k}=${v}`);
        return v;
      });
      got[f] = dates;
    }
    expect(got).toEqual({
      'archers-19.json': ['accessed=2026-10-11', 'date=2026-10-11'],
      'drush-fc.json': ['accessed=2026-10-11', 'date=2026-10-11'],
      'fast-castle-boom.json': ['accessed=2026-10-11', 'date=2026-10-11'],
      'fast-castle-knights.json': ['accessed=2026-10-11', 'accessed=2026-10-18', 'date=2026-10-18'],
      'feudal-drush-18.json': ['accessed=2026-10-11', 'date=2026-10-11'],
      'hybrid-fish-18.json': ['accessed=2026-10-18', 'date=2026-10-18'],
      'maa-archers-18.json': ['accessed=2026-10-11', 'date=2026-10-11'],
      'scouts-18.json': ['accessed=2026-10-11', 'date=2026-10-11'],
    });
  });

  it('data/patch-notes/185872.json 上游提交日期均为北京时间（无 2026-09-22）', () => {
    const note = JSON.parse(readFileSync('data/patch-notes/185872.json', 'utf8')) as {
      upstream: { key: string; repo: string; commit: string; date: string }[];
    };
    expect(note.upstream.map((u) => u.date)).not.toContain('2026-09-22');
    for (const [key, spec] of Object.entries(HISTORICAL_SOURCES)) {
      expect(beijingDate(spec.ts)).toBe(spec.date);
      const hit = note.upstream.find((u) => u.key === key);
      expect(hit).toMatchObject({ repo: spec.repo, commit: spec.commit, date: spec.date });
    }
  });
});
