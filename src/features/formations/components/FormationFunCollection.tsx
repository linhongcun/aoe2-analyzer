import { Link } from 'react-router-dom';
import { civByEn } from '../../../data';
import type { FormationCatalog, FunFormationCollectionItem } from '../../../domain/civFormations';
import type { FunCategoryFilter } from '../../../domain/formationRoute';
import { img } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { radioKeyboard } from '../../../shared/ui/radioKeyboard';

const FUN_CATEGORY_ZH: Readonly<Record<'tower-push' | 'fort-tc-push' | 'mobile-quirk', string>> = {
  'tower-push': '塔防推进',
  'fort-tc-push': '堡垒与 TC 前推',
  'mobile-quirk': '移动堡垒与奇兵',
};

const FILTER_ITEMS: readonly { readonly id: FunCategoryFilter; readonly label: string }[] = [
  { id: 'all', label: '全部（10）' },
  { id: 'tower-push', label: '塔防推进（4）' },
  { id: 'fort-tc-push', label: '堡垒与 TC 前推（4）' },
  { id: 'mobile-quirk', label: '移动堡垒与奇兵（2）' },
];

interface FormationFunCollectionProps {
  readonly items: readonly FunFormationCollectionItem[];
  readonly catalog: FormationCatalog | null;
  readonly activeFilter: FunCategoryFilter;
  readonly filterInvalid?: boolean;
  readonly heading?: string;
  readonly onSelectFilter: (next: FunCategoryFilter) => void;
  readonly onSelectCard?: (item: FunFormationCollectionItem, cardDomId: string, href: string) => void;
}

function summarizeBuildings(item: FunFormationCollectionItem, catalog: FormationCatalog | null): string {
  const blds = item.route.duelBuildings;
  if (!blds?.length) return '纯野战 · 无固定建筑';
  const parts = blds.map((slot) => {
    const bZh = catalog?.core.buildingById[slot.bid]?.zh ?? `建筑 ${slot.bid}`;
    if (!slot.garrison?.length) return bZh;
    const gar = slot.garrison
      .map((g) => {
        if (g.uid === 285 || g.entry === 'deposit') return `存 ${g.qty} 圣物`;
        return `驻 ${g.qty} ${catalog?.core.unitById[g.uid]?.zh ?? `单位 ${g.uid}`}`;
      })
      .join('、');
    return `${bZh}（${gar}）`;
  });
  return parts.join(' ＋ ');
}

function summarizeField(item: FunFormationCollectionItem, catalog: FormationCatalog | null): string {
  const rows = item.route.funFieldRows ?? [];
  return rows.map((r) => `${r.qty} ${catalog?.core.unitById[r.uid]?.zh ?? `单位 ${r.uid}`}`).join(' ＋ ');
}

/** 跨文明「趣味玩法合集」：4 线索单选筛选（键盘循环）+ 10 国阵地卡网格（issue 2635）。 */
export function FormationFunCollection({
  items,
  catalog,
  activeFilter,
  filterInvalid = false,
  heading = '趣味玩法合集（10 国）',
  onSelectFilter,
  onSelectCard,
}: FormationFunCollectionProps) {
  const filtered = activeFilter === 'all' ? items : items.filter((it) => it.route.funCategory === activeFilter);
  const activeFilterLabel = FILTER_ITEMS.find((f) => f.id === activeFilter)?.label ?? '全部';

  return (
    <section className="fm-fun-collection" aria-labelledby="fm-fun-collection-title" data-testid="fm-fun-collection">
      <div className="fm-fun-collection-head">
        <h2 id="fm-fun-collection-title">{heading}</h2>
        <span className="fm-fun-meta" role="status" aria-live="polite" data-testid="fm-fun-collection-status">
          当前筛选：{activeFilterLabel}，共 <span className="num nw">{filtered.length} 套</span>
        </span>
      </div>

      {filterInvalid && (
        <p className="fm-fun-notice-bar" role="status" data-testid="fm-fun-filter-invalid">
          无法识别筛选条件，已显示全部玩法。
        </p>
      )}

      <div
        className="fm-fun-filter-group"
        role="radiogroup"
        aria-label="按玩法线索筛选趣味阵地"
        data-testid="fm-fun-filter-group"
        onKeyDown={radioKeyboard}
      >
        {FILTER_ITEMS.map((item) => {
          const checked = activeFilter === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="radio"
              aria-checked={checked}
              className="fm-fun-filter-btn"
              data-testid={`fm-fun-filter-${item.id}`}
              onClick={() => onSelectFilter(item.id)}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      <div className="fm-fun-grid" data-testid="fm-fun-grid">
        {filtered.map((item) => {
          const civMeta = civByEn(item.civ);
          const cardDomId = `fm-fun-card-${item.route.id}`;
          const href = `/formations?civ=${encodeURIComponent(item.civ)}&mode=fun&route=${encodeURIComponent(item.route.id)}`;
          const catZh = item.route.funCategory ? FUN_CATEGORY_ZH[item.route.funCategory] : '趣味玩法';
          return (
            <Link
              key={item.route.id}
              id={cardDomId}
              to={href}
              className="fm-fun-card"
              data-testid={cardDomId}
              onClick={(event) => {
                if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                if (onSelectCard) {
                  event.preventDefault();
                  onSelectCard(item, cardDomId, href);
                }
              }}
            >
              <div className="fm-fun-card-top">
                <span className="fm-fun-card-civ">
                  <img src={img(`civs/${item.civ.toLowerCase()}.webp`)} alt="" aria-hidden="true" draggable={false} />
                  <span>{civMeta?.zh ?? item.civ}</span>
                </span>
                <span className="fm-fun-badge">{catZh}</span>
              </div>
              <h3 className="fm-fun-card-title">{item.route.title}</h3>
              <p className="fm-fun-card-line"><strong>建筑与驻军：</strong>{summarizeBuildings(item, catalog)}</p>
              <p className="fm-fun-card-line"><strong>推荐野战：</strong>{summarizeField(item, catalog)}</p>
              <p className="fm-fun-card-line"><strong>怕什么：</strong>{item.route.weakness}</p>
              <span className="fm-fun-meta" aria-hidden="true">查看阵地并带入单位 PK <Icon name="chevron-right" /></span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
