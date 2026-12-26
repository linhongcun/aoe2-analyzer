import { useCallback, useMemo } from 'react';
import { civs, civByEn, coreCache, loadCore, loadMapCatalog, mapCatalogCache } from '../../data';
import { withSearchPy, type SearchItem } from '../../domain/search';
import { mapCatalogToSearchItems } from '../../domain/mapSearchMeta';
import { ALL } from '../../shared/nav/sections';
import { PAGES } from '../../shared/nav/pageRegistry';
import { collapse } from '../../domain/family';
import { allCivBonuses } from '../../domain/civBonus';
import { TYPE_ZH } from '../../domain/ratings';
import { TECH_AKA, UNIT_ALIASES } from '../../data/aliases';
import { civNote, dupIdsIn } from '../../domain/dupNames';
import { cleanBuildingName } from '../../domain/unitOrder';
import { PRODUCTION_MODE_LABELS, TRAIN_COMPARE_ENTRY } from '../../domain/productionModeLabels';
import { PAGE_SEARCH_EXTRAS, SEARCH_SUB_TASKS } from '../../domain/searchSubTasks';
import { useLazyResource } from '../../shared/utils/useCoreTrees';

export { TECH_AKA } from '../../data/aliases';

const MODE_TASKS: SearchItem[] = [
  {
    kind: 'page',
    id: 'production-legacy',
    zh: PRODUCTION_MODE_LABELS.legacy,
    en: 'Continuous Production',
    py: 'chixushengchan',
    pyi: 'cxsc',
    href: '/production',
    sub: '生产与费用 · 计算连续训练所需的资源供给。',
    badge: '子模式',
  },
  {
    kind: 'page',
    id: 'production-train-total',
    zh: PRODUCTION_MODE_LABELS.total,
    en: 'Training Total',
    py: 'xunlianzongjia',
    pyi: 'xlzj',
    href: '/production?mode=train-total',
    sub: '生产与费用 · 合计这批单位的训练费用。',
    aliases: ['固定兵量费用', '造兵费用', '练兵费用', '训练费用'],
    badge: '子模式',
  },
  {
    kind: 'page',
    id: 'production-army-cost',
    zh: PRODUCTION_MODE_LABELS.army,
    en: 'Additional Army Cost',
    py: 'zhenrongxinzengfeiyong',
    pyi: 'zrxzfy',
    href: '/production?mode=army-cost',
    sub: '生产与费用 · 计算新增训练和未完成研究的费用。',
    aliases: ['研究费用'],
    badge: '子模式',
  },
  {
    kind: 'page',
    id: 'production-train-compare',
    zh: PRODUCTION_MODE_LABELS.compare,
    en: 'Training Comparison',
    py: 'kuawenmingxunlianduizhao',
    pyi: 'kwmxldz',
    href: TRAIN_COMPARE_ENTRY,
    sub: '生产与费用 · 对照各文明的训练间隔与费用。',
    badge: '子模式',
  },
  {
    kind: 'page',
    id: 'duel-mixed',
    zh: '混编对战',
    en: 'Mixed Duel',
    py: 'hunbianduizhan',
    pyi: 'hbdz',
    href: '/duel?m=mix',
    sub: '单位 PK · 模拟两边混编部队的交战结果。',
    aliases: ['混编', '混编 PK', '多兵种对拼', 'mixed duel'],
    badge: '子模式',
  },
  {
    kind: 'page',
    id: 'formations-fun',
    zh: '趣味玩法合集',
    en: 'Fun Formations',
    py: 'quweiwanfaheji',
    pyi: 'qwwfhj',
    href: '/formations?mode=fun',
    sub: '阵容推荐 · 浏览首批 10 国趣味阵地并一键带建筑进 PK。',
    alt: ['趣味阵容'],
    aliases: ['趣味玩法', '趣味阵容', 'fun formations'],
    badge: '子模式',
  },
];

export interface SearchIndexResult {
  readonly items: readonly SearchItem[];
  readonly ready: boolean;
  readonly loading: boolean;
  readonly error: boolean;
  readonly retry: () => void;
}

export function useSearchIndex(needEntities: boolean): SearchIndexResult {
  const coreRes = useLazyResource(coreCache, loadCore, needEntities);
  const mapRes = useLazyResource(mapCatalogCache, loadMapCatalog, needEntities);
  const core = coreRes.data;
  const mapCatalog = mapRes.data;
  const items = useMemo(() => {
    const items: SearchItem[] = ALL.filter((s) => !s.status).map((s) => {
      const extra = PAGE_SEARCH_EXTRAS[s.key];
      const mergedAliases = [...(s.searchAliases ?? []), ...(extra?.aliases ?? [])];
      return {
        kind: 'page',
        id: s.key,
        zh: s.label,
        en: s.en,
        href: s.path,
        sub: extra?.sub ?? s.searchSub ?? s.desc,
        aliases: mergedAliases.length ? mergedAliases : undefined,
        badge: s.group === 'dashboard' ? '看板' : s.lane === 'wiki' ? '百科' : '工具',
      };
    });
    const searchEntries = PAGES.filter((page) => page.searchEntry).map((page) => ({
      kind: 'page' as const,
      id: page.key,
      zh: page.label!,
      en: page.en!,
      href: page.path,
      sub: page.desc!,
      aliases: page.searchAliases ? [...page.searchAliases] : undefined,
      badge: '子页',
    }));
    civs.forEach((c) =>
      items.push({
        kind: 'civ',
        id: c.en,
        zh: c.zh,
        en: c.en,
        href: `/civ/${c.en}`,
        sub: c.ty.map((t) => TYPE_ZH[t]).join(' / '),
        img: `civs/${c.en.toLowerCase()}.webp`,
        py: c.py,
        pyi: c.pyi,
      }),
    );
    const fams = core ? collapse(core.units, core.fam) : [];
    const dup = dupIdsIn(fams.map((x) => x.u));
    if (core)
      fams.forEach(({ u, elite }) => {
        const site = cleanBuildingName(u.bz);
        items.push({
          kind: 'unit',
          id: String(u.id),
          zh: u.zh,
          en: u.en,
          href: `/unit/${u.id}`,
          sub: elite ? `${site} · 含精锐` : site,
          img: `units/${u.pic}.webp`,
          alt: elite ? [elite.zh, elite.en.toLowerCase()] : undefined,
          aliases: UNIT_ALIASES[u.id],
          keywords: [...new Set([...u.armc, ...(elite?.armc ?? [])].map(([name]) => name).filter((name) => !/^类别\d+$/.test(name)))],
          py: u.py,
          pyi: u.pyi,
          altPy: elite ? [{ py: elite.py, pyi: elite.pyi }] : undefined,
          civNote: dup.has(u.id) ? civNote(u, (en) => civByEn(en)?.zh) : undefined,
        });
      });
    core?.techs.forEach((t) =>
      items.push({
        kind: 'tech',
        id: String(t.id),
        zh: t.zh,
        en: t.en,
        href: `/tech/${t.id}`,
        sub: t.bz,
        img: `techs/${t.pic}.webp`,
        alt: TECH_AKA[t.id],
        py: t.py,
        pyi: t.pyi,
      }),
    );
    core?.buildings.forEach((b) =>
      items.push({
        kind: 'building',
        id: String(b.id),
        zh: b.zh,
        en: b.en,
        href: `/building/${b.id}`,
        sub: '建筑',
        img: `buildings/${b.pic}.webp`,
        py: b.py,
        pyi: b.pyi,
      }),
    );
    if (mapCatalog) items.push(...mapCatalogToSearchItems(mapCatalog.maps));
    allCivBonuses(civs).forEach((b) =>
      items.push({
        kind: 'bonus',
        id: b.id,
        zh: b.zh,
        en: b.en,
        href: `/civ/${b.civ}/bonus/${b.idx}`,
        sub: `${civByEn(b.civ)!.zh} · ${b.team ? '团队加成' : '文明加成'}`,
        img: `civs/${b.civ.toLowerCase()}.webp`,
        alt: [civByEn(b.civ)!.zh + b.zh],
      }),
    );
    return [...items, ...searchEntries, ...MODE_TASKS, ...SEARCH_SUB_TASKS].map(withSearchPy);
  }, [core, mapCatalog]);
  const error = needEntities && ((coreRes.error && !core) || (mapRes.error && !mapCatalog));
  const ready = !needEntities || (Boolean(core) && Boolean(mapCatalog));
  const loading = needEntities && !ready && !error;
  const retryCore = coreRes.retry;
  const retryMaps = mapRes.retry;
  const retry = useCallback(() => {
    if (!core) retryCore();
    if (!mapCatalog) retryMaps();
  }, [core, mapCatalog, retryCore, retryMaps]);
  return {
    items,
    ready,
    loading,
    error,
    retry,
  };
}
