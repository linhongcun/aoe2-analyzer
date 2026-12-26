import { civByEn, civs } from '../../src/data';
import { TECH_AKA, UNIT_ALIASES } from '../../src/data/aliases';
import { CORE } from '../../src/data/core';
import { MAP_CATALOG } from '../../src/data/mapCatalog';
import { allCivBonuses } from '../../src/domain/civBonus';
import { collapse } from '../../src/domain/family';
import { mapCatalogToSearchItems } from '../../src/domain/mapSearchMeta';
import { PRODUCTION_MODE_LABELS, TRAIN_COMPARE_ENTRY } from '../../src/domain/productionMode';
import { TYPE_ZH } from '../../src/domain/ratings';
import { withSearchPy, type SearchItem } from '../../src/domain/search';
import { PAGE_SEARCH_EXTRAS, SEARCH_SUB_TASKS } from '../../src/domain/searchSubTasks';
import { cleanBuildingName } from '../../src/domain/unitOrder';
import { PAGES } from '../../src/shared/nav/pageRegistry';
import { ALL } from '../../src/shared/nav/sections';

export function buildFullSearchIndex(): SearchItem[] {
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
  const searchEntries: SearchItem[] = PAGES.filter((page) => page.searchEntry).map((page) => ({
    kind: 'page',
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
      py: c.py,
      pyi: c.pyi,
    }),
  );
  collapse(CORE.units, CORE.fam).forEach(({ u, elite }) => {
    const site = cleanBuildingName(u.bz);
    items.push({
      kind: 'unit',
      id: String(u.id),
      zh: u.zh,
      en: u.en,
      href: `/unit/${u.id}`,
      sub: elite ? `${site} · 含精锐` : site,
      alt: elite ? [elite.zh, elite.en.toLowerCase()] : undefined,
      aliases: UNIT_ALIASES[u.id],
      keywords: [...new Set([...u.armc, ...(elite?.armc ?? [])].map(([name]) => name).filter((name) => !/^类别\d+$/.test(name)))],
      py: u.py,
      pyi: u.pyi,
      altPy: elite ? [{ py: elite.py, pyi: elite.pyi }] : undefined,
    });
  });
  CORE.techs.forEach((t) =>
    items.push({
      kind: 'tech',
      id: String(t.id),
      zh: t.zh,
      en: t.en,
      href: `/tech/${t.id}`,
      sub: t.bz,
      alt: TECH_AKA[t.id],
      py: t.py,
      pyi: t.pyi,
    }),
  );
  CORE.buildings.forEach((b) =>
    items.push({
      kind: 'building',
      id: String(b.id),
      zh: b.zh,
      en: b.en,
      href: `/building/${b.id}`,
      sub: '建筑',
      py: b.py,
      pyi: b.pyi,
    }),
  );
  items.push(...mapCatalogToSearchItems(MAP_CATALOG.maps));
  allCivBonuses(civs).forEach((b) =>
    items.push({
      kind: 'bonus',
      id: b.id,
      zh: b.zh,
      en: b.en,
      href: `/civ/${b.civ}/bonus/${b.idx}`,
      sub: `${civByEn(b.civ)!.zh} · ${b.team ? '团队加成' : '文明加成'}`,
      alt: [civByEn(b.civ)!.zh + b.zh],
    }),
  );
  const modeTasks: SearchItem[] = [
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
  return [...items, ...searchEntries, ...modeTasks, ...SEARCH_SUB_TASKS].map(withSearchPy);
}
