/**
 * 零 JSON 同步分享 URL 构造与轻量化路由元信息派生（issue 2624）。
 * 替代业务组件对全量 207 KiB page-metadata.json 的直接依赖；保持与 static_pages.mjs 逐字段一致。
 */
import { civByEn, civs, coreCache, type Core } from '../data';
import { PAGES } from '../shared/nav/pageRegistry';

export interface ResolvedPageMeta {
  title: string;
  description: string;
  kind?: string;
}

export const SITE_NAME = '帝国时代 II 分析器';

const STATIC_META = new Map<string, ResolvedPageMeta>();
const STATIC_LOWER = new Map<string, string>();
for (const page of PAGES) {
  if (page.metaTitle && page.metaDescription && !/[:*]/.test(page.path)) {
    STATIC_META.set(page.path, { title: page.metaTitle, description: page.metaDescription });
    STATIC_LOWER.set(page.path.toLowerCase(), page.path);
  }
}

const CIV_LOWER = new Map<string, string>(civs.map((c) => [c.en.toLowerCase(), c.en]));
const ENTITY_RE = /^\/(unit|tech|building)\/(\d+)$/;
const ENTITY_RE_CI = /^\/(unit|tech|building)\/(\d+)$/i;
const CIV_RE = /^\/civ\/([^/]+)$/;
const CIV_BONUS_RE = /^\/civ\/([^/]+)\/bonus\/(team|\d+)$/;
const CIV_BONUS_RE_CI = /^\/civ\/([^/]+)\/bonus\/(team|\d+)$/i;

function resolveBonusValid(civEn: string, rawIdx: string): boolean {
  const civ = civByEn(civEn);
  if (!civ) return false;
  if (rawIdx === 'team') return true;
  const idx = Number(rawIdx);
  return /^\d+$/.test(rawIdx) && Number.isInteger(idx) && idx >= 0 && idx < civ.bon.length;
}

function findUnitOrForm(core: Core, id: number): { zh: string; en: string; isForm: boolean } | null {
  const direct = core.unitById[id];
  if (direct) return { zh: direct.zh, en: direct.en, isForm: false };
  for (const u of core.units) {
    if (u.form?.id === id) return { zh: u.form.zh, en: u.form.en, isForm: true };
  }
  return null;
}

function entityExistsInCore(type: 'unit' | 'tech' | 'building', idStr: string, core: Core | null): boolean {
  if (core === null) return true;
  const id = Number(idStr);
  if (type === 'tech') return Boolean(core.techById[id]);
  if (type === 'building') return Boolean(core.buildingById[id]);
  return Boolean(findUnitOrForm(core, id));
}

function normalizePath(pathname: string): string {
  return pathname.replace(/\/+$/, '') || '/';
}

/** 精确大小写路由键（与原 sharePage.ts pageKey 等价，零 page-metadata.json 依赖）。 */
export function pageKey(pathname: string, search = ''): string {
  void search;
  const p = normalizePath(pathname);
  const lower = p.toLowerCase();
  if (lower === '/sandbox' || lower === '/builds') return '/sandbox';
  if (STATIC_META.has(p)) return p;
  if (p.startsWith('/unit/')) return p.split('/').slice(0, 3).join('/');
  const cm = CIV_RE.exec(p);
  if (cm && civByEn(cm[1]!)) return p;
  const cbm = CIV_BONUS_RE.exec(p);
  if (cbm && resolveBonusValid(cbm[1]!, cbm[2]!)) return p;
  const em = ENTITY_RE.exec(p);
  if (em && entityExistsInCore(em[1] as 'unit' | 'tech' | 'building', em[2]!, coreCache)) return p;
  return '/';
}

/**
 * 元信息 canonical key（支持静态 pattern 与大小写折叠，issue 287 / issue 2624）。
 * 与 pageKey 不同：/civ/franks 折叠为 /civ/Franks，/PRODUCTION 折叠为 /production。
 */
export function canonicalMetaKey(pattern: string | undefined, pathname: string, search = ''): string {
  void search;
  const p = normalizePath(pathname);
  const lower = p.toLowerCase();
  const staticPattern = pattern && !/[:*]/.test(pattern) ? pattern : undefined;
  const isSandbox =
    staticPattern === '/sandbox' || staticPattern === '/builds' || (!staticPattern && (lower === '/sandbox' || lower === '/builds'));
  if (isSandbox) return '/sandbox';
  if (staticPattern) return staticPattern;
  if ((pattern?.startsWith('/unit') || lower.startsWith('/unit/')) && lower.startsWith('/unit/')) return p.split('/').slice(0, 3).join('/');
  if (STATIC_META.has(p)) return p;
  const staticFolded = STATIC_LOWER.get(lower);
  if (staticFolded) return staticFolded;
  const cm = CIV_RE.exec(p);
  if (cm) {
    const exact = civByEn(cm[1]!);
    if (exact) return `/civ/${exact.en}`;
    const folded = CIV_LOWER.get(cm[1]!.toLowerCase());
    if (folded) return `/civ/${folded}`;
    return '/';
  }
  const cbm = CIV_BONUS_RE_CI.exec(p);
  if (cbm) {
    const civEn = civByEn(cbm[1]!)?.en ?? CIV_LOWER.get(cbm[1]!.toLowerCase());
    const idx = cbm[2]!.toLowerCase();
    if (civEn && resolveBonusValid(civEn, idx)) return `/civ/${civEn}/bonus/${idx}`;
    return '/';
  }
  const em = ENTITY_RE_CI.exec(p);
  if (em) {
    const type = em[1]!.toLowerCase() as 'unit' | 'tech' | 'building';
    if (entityExistsInCore(type, em[2]!, coreCache)) return `/${type}/${em[2]!}`;
  }
  return '/';
}

export function isEntityMetaKey(key: string): { type: 'unit' | 'tech' | 'building'; id: number } | null {
  const m = ENTITY_RE.exec(key);
  if (!m) return null;
  return { type: m[1] as 'unit' | 'tech' | 'building', id: Number(m[2]) };
}

function readDataBuild(): number {
  return typeof __DATA_BUILD__ === 'number' ? __DATA_BUILD__ : 188329;
}

/** 从静态登记表、civs 或已加载 core 派生页面标题与说明（与 scripts/page_metadata.mjs 模板一致）。 */
export function resolvePageMetaSync(key: string, core: Core | null = coreCache, dataBuild = readDataBuild()): { key: string; meta: ResolvedPageMeta; resolved: boolean } {
  const fallback = STATIC_META.get('/') ?? { title: SITE_NAME, description: '' };
  const staticEntry = STATIC_META.get(key);
  if (staticEntry) return { key, meta: staticEntry, resolved: true };

  const cm = CIV_RE.exec(key);
  if (cm) {
    const c = civByEn(cm[1]!);
    if (c) {
      return {
        key,
        meta: { title: c.zh, description: `${c.zh}（${c.en}）：文明加成、特色单位、科技与科技树。`, kind: 'civ' },
        resolved: true,
      };
    }
    return { key: '/', meta: fallback, resolved: true };
  }

  const cbm = CIV_BONUS_RE.exec(key);
  if (cbm) {
    const c = civByEn(cbm[1]!);
    if (c) {
      if (cbm[2] === 'team') return { key, meta: { title: `${c.zh}团队加成`, description: c.tb }, resolved: true };
      const idx = Number(cbm[2]);
      const text = c.bon[idx];
      if (text !== undefined) return { key, meta: { title: `${c.zh}加成 ${idx + 1}`, description: text }, resolved: true };
    }
    return { key: '/', meta: fallback, resolved: true };
  }

  const entity = isEntityMetaKey(key);
  if (entity) {
    if (!core) return { key, meta: fallback, resolved: false };
    if (entity.type === 'unit') {
      const hit = findUnitOrForm(core, entity.id);
      if (!hit) return { key: '/', meta: fallback, resolved: true };
      return {
        key,
        meta: {
          title: hit.zh,
          description: hit.isForm
            ? `${hit.zh}（${hit.en}）：形态基础属性与获取方式。数据版本 DE ${dataBuild}。`
            : `${hit.zh}（${hit.en}）：基础属性、克制与升级路线。数据版本 DE ${dataBuild}。`,
          kind: 'unit',
        },
        resolved: true,
      };
    }
    if (entity.type === 'tech') {
      const t = core.techById[entity.id];
      if (!t) return { key: '/', meta: fallback, resolved: true };
      return {
        key,
        meta: { title: t.zh, description: `${t.zh}（${t.en}）：科技效果、费用与前置。数据版本 DE ${dataBuild}。`, kind: 'tech' },
        resolved: true,
      };
    }
    const b = core.buildingById[entity.id];
    if (!b) return { key: '/', meta: fallback, resolved: true };
    return {
      key,
      meta: { title: b.zh, description: `${b.zh}（${b.en}）：建筑属性、单位与科技。数据版本 DE ${dataBuild}。`, kind: 'building' },
      resolved: true,
    };
  }

  return { key: '/', meta: fallback, resolved: true };
}

export function sharePageUrl(pathname: string, search: string, base: string, canonical?: string): string {
  const key = canonical ?? pageKey(pathname, search);
  const url = new URL(key === '/' ? './' : `.${key}/`, base);
  const params = new URLSearchParams(search);
  url.search = params.toString();
  // 保留旧单位链接中附带的配置；爬虫仍读取单位静态页。
  if (pathname.toLowerCase().startsWith('/unit/') && pathname !== key) url.hash = pathname + search;
  return url.href;
}
