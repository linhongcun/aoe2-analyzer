import type { IconName } from '../ui/Icon';
import { HOME_CORE_KEYS, PAGES, SEARCH_QUICK_KEYS, SECTION_GROUPS, type PageDef, type PageLane, type SectionGroup } from './pageRegistry';

export { SECTION_GROUPS };
export type { SectionGroup };

/** 导航、首页、面包屑和搜索里的页面结果。字段从 pageRegistry 派生，不在这里另维护一份名单。 */
export interface Section {
  key: string;
  lane: PageLane;
  group: SectionGroup;
  path: string;
  label: string;
  en: string;
  icon: IconName;
  desc: string;
  /** 当前路径是否属于该模块（用于高亮与面包屑） */
  match: RegExp;
  status?: 'planned';
  /** 不作为顶部独立快捷入口显示；分组工具菜单仍收录所有已上线页面 */
  hideNav?: boolean;
  /** 升格至桌面顶栏一级导航与移动抽屉首区直达（issue 1953） */
  primaryNav?: true;
  /** 404「你是不是要找」的常见写法 / 旧路径（issue 315） */
  aliases?: readonly string[];
  /** 全局搜索俗称 */
  searchAliases?: readonly string[];
  /** 全局搜索里的短用途；缺省用 desc */
  searchSub?: string;
  /** 首页顶部核心入口卡专属短用途；缺省用 desc */
  homeCoreDesc?: string;
}

function toSection(page: PageDef): Section {
  return {
    key: page.key,
    lane: page.lane!,
    group: page.group!,
    path: page.path,
    label: page.label!,
    en: page.en!,
    icon: page.icon!,
    desc: page.desc!,
    match: page.match!,
    status: page.status,
    hideNav: page.hideNav,
    primaryNav: page.primaryNav,
    aliases: page.aliases,
    searchAliases: page.searchAliases,
    searchSub: page.searchSub,
    homeCoreDesc: page.homeCoreDesc,
  };
}

export const WIKI: Section[] = PAGES.filter((page) => page.lane === 'wiki').map(toSection);
export const TOOLS: Section[] = PAGES.filter((page) => page.lane === 'tool').map(toSection);
/** 已上线的扩展工具，与首页、工具菜单共用用途分组。 */
export const SECONDARY_TOOLS: Section[] = PAGES.filter((page) => page.lane === 'secondary').map(toSection);
export const FUTURE: Section[] = PAGES.filter((page) => page.lane === 'future').map(toSection);

export interface SectionSubgroup {
  readonly key: string;
  readonly title: string;
  readonly sections: readonly Section[];
}

export interface NavGroup {
  readonly key: SectionGroup;
  readonly title: string;
  readonly desc: string;
  readonly order: readonly string[];
  readonly sections: readonly Section[];
  readonly subgroups?: readonly SectionSubgroup[];
}

export const ALL = [...WIKI, ...TOOLS, ...SECONDARY_TOOLS, ...FUTURE];
/** 两处入口都从模块的 group 派生，新增已上线模块自动进入对应分组。 */
export const HOME_GROUPS: readonly NavGroup[] = SECTION_GROUPS.map((group) => {
  const rank = new Map<string, number>(group.order.map((key, index) => [key, index] as const));
  const sections = ALL.filter((section) => section.status !== 'planned' && section.group === group.key).sort(
    (a, b) => (rank.get(a.key) ?? group.order.length) - (rank.get(b.key) ?? group.order.length) || a.key.localeCompare(b.key),
  );
  const byKey = new Map(sections.map((section) => [section.key, section]));
  const subgroups =
    'subgroups' in group
      ? group.subgroups
          .map((sg) => ({
            key: sg.key,
            title: sg.title,
            sections: sg.keys.flatMap((key) => {
              const found = byKey.get(key);
              return found ? [found] : [];
            }),
          }))
          .filter((sg) => sg.sections.length > 0)
      : undefined;
  const base: NavGroup = { key: group.key, title: group.title, desc: group.desc, order: group.order, sections };
  return subgroups ? { ...base, subgroups } : base;
});
export const TOOL_GROUPS = HOME_GROUPS;

export function splitGroupSubgroups(group: Pick<NavGroup, 'subgroups'>, visible: readonly Section[]): readonly SectionSubgroup[] | null {
  if (!group.subgroups?.length) return null;
  const visibleKeys = new Set(visible.map((s) => s.key));
  const buckets = group.subgroups
    .map((sg) => ({
      key: sg.key,
      title: sg.title,
      sections: sg.sections.filter((s) => visibleKeys.has(s.key)),
    }))
    .filter((sg) => sg.sections.length > 0);
  return buckets.length > 0 ? buckets : null;
}

/** 顶栏与抽屉「百科」一级入口键集合（未隐藏的 wiki 项）。 */
export const WIKI_NAV_KEYS: ReadonlySet<string> = new Set(WIKI.filter((s) => !s.hideNav).map((s) => s.key));

/** 顶栏与抽屉首区一级入口（可见百科 + primaryNav 升格项，issue 1953）。 */
export const PRIMARY_NAV_SECTIONS: readonly Section[] = [
  ...WIKI.filter((s) => !s.hideNav),
  ...TOOLS.filter((s) => s.primaryNav && !s.hideNav),
  ...SECONDARY_TOOLS.filter((s) => s.primaryNav && !s.hideNav),
];
export const PRIMARY_NAV_KEYS: ReadonlySet<string> = new Set(PRIMARY_NAV_SECTIONS.map((s) => s.key));

/** 全局搜索空态直达的高频工具列表，与页面登记表同源。 */
export const SEARCH_QUICK_SECTIONS: readonly Section[] = SEARCH_QUICK_KEYS.map((key) => {
  const found = ALL.find((section) => section.key === key && section.status !== 'planned');
  if (!found) throw new Error(`缺少全局搜索快捷入口 ${key}`);
  return found;
});

/** 常用工具直达列表：从 SEARCH_QUICK_SECTIONS 剔除已在一级导航展示的项，供移动抽屉与首页快捷入口共用。 */
export const QUICK_TOOL_SECTIONS: readonly Section[] = SEARCH_QUICK_SECTIONS.filter((section) => !PRIMARY_NAV_KEYS.has(section.key));

/** 常用工具键列表（从 QUICK_TOOL_SECTIONS 派生，保持与 SEARCH_QUICK_KEYS 同源单序）。 */
export const QUICK_TOOL_KEYS: readonly string[] = QUICK_TOOL_SECTIONS.map((section) => section.key);

/** 首页核心 01-04 卡：只在这里固定 UX 选择顺序，入口元数据全部由 PAGES 单源派生（issue 1777）。 */
export const HOME_CORE_SECTIONS: readonly Section[] = HOME_CORE_KEYS.map((key) => {
  const found = ALL.find((section) => section.key === key && section.status !== 'planned');
  if (!found) throw new Error(`缺少首页核心入口 ${key}`);
  return found;
});

/** 桌面「百科 ▾」与移动抽屉「01 百科目录」全部 6 项百科（含 bonuses，issue 2084）。 */
export const WIKI_MENU_SECTIONS: readonly Section[] = WIKI;
export const WIKI_MENU_KEYS: ReadonlySet<string> = new Set(WIKI_MENU_SECTIONS.map((s) => s.key));

/** 桌面顶栏直达工具 2 项：单位 PK、沙盘（顺序固定，issue 2084）。 */
const TOPBAR_DIRECT_KEYS = ['duel', 'sandbox'] as const;
export const TOPBAR_DIRECT_SECTIONS: readonly Section[] = TOPBAR_DIRECT_KEYS.map((key) => {
  const found = ALL.find((s) => s.key === key && s.status !== 'planned');
  if (!found) throw new Error(`缺少顶栏直达入口 ${key}`);
  return found;
});

/** 桌面「工具 ▾」需剔除的 8 项键（6 项百科 + 2 项直达），剩余恰为 10 项去重工具。 */
export const TOPBAR_TOOLS_EXCLUDED_KEYS: ReadonlySet<string> = new Set([
  ...WIKI_MENU_KEYS,
  ...TOPBAR_DIRECT_KEYS,
]);

/** 移动抽屉「02 常用工具」3×2 对称 6 项（issue 2084）。 */
const DRAWER_QUICK_KEYS = ['duel', 'sandbox', 'production', 'simulator', 'formations', 'dashboard'] as const;
export const DRAWER_QUICK_SECTIONS: readonly Section[] = DRAWER_QUICK_KEYS.map((key) => {
  const found = ALL.find((s) => s.key === key && s.status !== 'planned');
  if (!found) throw new Error(`缺少抽屉常用工具 ${key}`);
  return found;
});
export const DRAWER_QUICK_KEY_SET: ReadonlySet<string> = new Set(DRAWER_QUICK_KEYS);

/** 首页 3 列纯白快捷卡（单位百科、阵容推荐、生产与费用，issue 2084）。 */
const HOME_QUICK_KEYS = ['units', 'formations', 'production'] as const;
export const HOME_QUICK_SECTIONS: readonly Section[] = HOME_QUICK_KEYS.map((key) => {
  const found = ALL.find((s) => s.key === key && s.status !== 'planned');
  if (!found) throw new Error(`缺少首页快捷入口 ${key}`);
  return found;
});

export const sectionOf = (path: string) => ALL.find((s) => s.match.test(path));

export type NavPlacement =
  | { type: 'home' }
  | { type: 'none' }
  | { type: 'wiki' | 'primary' | 'quick'; section: Section }
  | { type: 'detail'; section: Section; group: SectionGroup };

/** 导航归属唯一状态机：先求 section，再按一级百科 / 一级升格 / 常用工具 / 折叠组分类。查询串由 Router pathname 天然排除。 */
export function navPlacement(pathname: string): NavPlacement {
  if (pathname === '/') return { type: 'home' };
  const section = sectionOf(pathname);
  if (!section) return { type: 'none' };
  if (WIKI_NAV_KEYS.has(section.key)) return { type: 'wiki', section };
  if (PRIMARY_NAV_KEYS.has(section.key)) return { type: 'primary', section };
  if (QUICK_TOOL_KEYS.includes(section.key)) return { type: 'quick', section };
  return { type: 'detail', section, group: section.group };
}
