import type { IconName } from '../ui/Icon';
import { PAGES, SEARCH_QUICK_KEYS, SECTION_GROUPS, type PageDef, type PageLane, type SectionGroup } from './pageRegistry';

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
  /** 模型参考类入口标记（仅第 9 板时代与缺金模型） */
  isModel?: true;
  /** 404「你是不是要找」的常见写法 / 旧路径（issue 315） */
  aliases?: readonly string[];
  /** 全局搜索俗称 */
  searchAliases?: readonly string[];
  /** 全局搜索里的短用途；缺省用 desc */
  searchSub?: string;
}

function toSection(page: PageDef): Section {
  return {
    key: page.key,
    lane: page.lane!,
    group: page.group!,
    path: page.path,
    label: page.label!,
    en: page.en ?? '',
    icon: page.icon!,
    desc: page.desc ?? '',
    match: page.match!,
    status: page.status,
    hideNav: page.hideNav,
    primaryNav: page.primaryNav,
    isModel: page.isModel,
    aliases: page.aliases,
    searchAliases: page.searchAliases,
    searchSub: page.searchSub,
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

function resolveSections(keys: readonly string[], owner: string): readonly Section[] {
  return keys.map((key) => {
    const found = ALL.find((section) => section.key === key && section.status !== 'planned');
    if (!found) throw new Error(`缺少${owner} ${key}`);
    return found;
  });
}

/** 全部有效百科（含文明加成），桌面百科菜单与移动抽屉共用同一真源。 */
export const WIKI_MENU_SECTIONS: readonly Section[] = WIKI.filter((s) => s.status !== 'planned');
export const WIKI_MENU_KEYS: ReadonlySet<string> = new Set(WIKI_MENU_SECTIONS.map((s) => s.key));

/** 导航百科一级集合与百科菜单统一真源。 */
export const WIKI_NAV_KEYS: ReadonlySet<string> = WIKI_MENU_KEYS;

/** 三大核心推演主入口：桌面顶栏一级直达、手机抽屉首行、首页核心任务共用顺序。 */
export const TOPBAR_DIRECT_KEYS = ['sandbox', 'duel', 'formations', 'strategy'] as const;
export const TOPBAR_DIRECT_SECTIONS: readonly Section[] = resolveSections(TOPBAR_DIRECT_KEYS, '顶栏直达入口');
export const TOPBAR_DIRECT_KEY_SET: ReadonlySet<string> = new Set(TOPBAR_DIRECT_KEYS);

/** 顶栏与抽屉一级直达总集：全部百科加三项核心推演主入口。 */
export const PRIMARY_NAV_SECTIONS: readonly Section[] = [...WIKI_MENU_SECTIONS, ...TOPBAR_DIRECT_SECTIONS];
export const PRIMARY_NAV_KEYS: ReadonlySet<string> = new Set(PRIMARY_NAV_SECTIONS.map((s) => s.key));

/** 桌面工具菜单剔除集合，剩余项自动按用途分组。 */
export const TOPBAR_TOOLS_EXCLUDED_KEYS: ReadonlySet<string> = PRIMARY_NAV_KEYS;

/** 全局搜索空态直达的高频工具列表，与页面登记表同源。 */
export const SEARCH_QUICK_SECTIONS: readonly Section[] = resolveSections(SEARCH_QUICK_KEYS, '全局搜索快捷入口');

/** 移动抽屉常用工具首区，首行三项核心推演主入口。 */
export const DRAWER_QUICK_KEYS = ['sandbox', 'duel', 'formations', 'production', 'strategy', 'eco-payoff'] as const;
export const DRAWER_QUICK_SECTIONS: readonly Section[] = resolveSections(DRAWER_QUICK_KEYS, '抽屉常用工具');
export const DRAWER_QUICK_KEY_SET: ReadonlySet<string> = new Set(DRAWER_QUICK_KEYS);

/** 次行高频常用工具，严格从抽屉常用区剔除三主项。 */
export const QUICK_TOOL_SECTIONS: readonly Section[] = DRAWER_QUICK_SECTIONS.filter((s) => !TOPBAR_DIRECT_KEY_SET.has(s.key));
export const QUICK_TOOL_KEYS: readonly string[] = QUICK_TOOL_SECTIONS.map((section) => section.key);

/** 首页快捷行；手机端过滤已置顶三主项，避免重复焦点副本。 */
export const HOME_QUICK_KEYS = ['formations', 'strategy', 'production'] as const;
export const HOME_QUICK_SECTIONS: readonly Section[] = resolveSections(HOME_QUICK_KEYS, '首页快捷入口');

export interface FilteredNavGroup {
  readonly group: NavGroup;
  readonly sections: readonly Section[];
}

/** 桌面工具分组差集，空组自动隐藏。 */
export function getDesktopToolGroups(groups: readonly NavGroup[] = TOOL_GROUPS): readonly FilteredNavGroup[] {
  return groups
    .map((group) => ({ group, sections: group.sections.filter((s) => !TOPBAR_TOOLS_EXCLUDED_KEYS.has(s.key)) }))
    .filter((entry) => entry.sections.length > 0);
}

export interface DrawerMoreNavGroup extends FilteredNavGroup {
  readonly open: boolean;
}

/** 移动抽屉更多工具分组差集，剔除百科与常用工具后自动隐藏空组，并展开当前组。 */
export function getDrawerMoreGroups(currentPath = '', groups: readonly NavGroup[] = TOOL_GROUPS): readonly DrawerMoreNavGroup[] {
  const active = ALL.find((section) => section.match.test(currentPath));
  return groups
    .map((group) => ({
      group,
      sections: group.sections.filter((s) => !WIKI_MENU_KEYS.has(s.key) && !DRAWER_QUICK_KEY_SET.has(s.key)),
      open: Boolean(active && active.group === group.key && !WIKI_MENU_KEYS.has(active.key) && !DRAWER_QUICK_KEY_SET.has(active.key)),
    }))
    .filter((entry) => entry.sections.length > 0);
}

export const sectionOf = (path: string) => ALL.find((s) => s.match.test(path));

export type NavPlacement =
  { type: 'home' } | { type: 'none' } | { type: 'wiki' | 'primary' | 'quick'; section: Section } | { type: 'detail'; section: Section; group: SectionGroup };

/** 导航归属唯一状态机：先求 section，再按一级百科、一级直达、高频工具、折叠组分类。 */
export function navPlacement(pathname: string): NavPlacement {
  if (pathname === '/') return { type: 'home' };
  const section = sectionOf(pathname);
  if (!section) return { type: 'none' };
  if (WIKI_MENU_KEYS.has(section.key)) return { type: 'wiki', section };
  if (TOPBAR_DIRECT_KEY_SET.has(section.key)) return { type: 'primary', section };
  if (QUICK_TOOL_KEYS.includes(section.key)) return { type: 'quick', section };
  return { type: 'detail', section, group: section.group };
}
