import { createElement, Fragment, lazy, type ComponentType, type LazyExoticComponent, type ReactNode } from 'react';
import { civs } from '../../data';
import type { ToolRelatedLink } from '../../shared/ui/ToolPageHeader';
import { DASHBOARD_RESERVED_LABELS, DASHBOARD_VIEW_PARAMS, type DashboardViewMeta } from '../../domain/dashboardUrl';

export interface DashboardViewParamsOptions {
  readonly replace?: boolean;
  readonly resetEntryKeys?: readonly string[];
}

export interface DashboardViewProps {
  /** Canonical query string after shell normalization. */
  search: string;
  /** Push user-owned view params; replace is reserved for normalization. */
  onViewParamsChange: (params: Record<string, string | undefined>, options?: DashboardViewParamsOptions) => void;
}

export interface DashboardViewDef extends DashboardViewMeta {
  readonly component: ComponentType<DashboardViewProps> | LazyExoticComponent<ComponentType<DashboardViewProps>>;
  /** View-specific plain-language shell copy. */
  readonly headerDesc: ReactNode;
  /** Expanded methodology copy inside the collapsible scope bar. */
  readonly renderScopeDetail: (patch: number) => ReactNode;
  readonly relatedLinks?: readonly ToolRelatedLink[];
}

const LazyWindowsView = lazy(() => import('./views/WindowsView'));
const LazyNoGoldView = lazy(() => import('./views/NoGoldView'));
const LazyCeilingsView = lazy(() => import('./views/CeilingsView'));
const LazyEarlyView = lazy(() => import('./views/EarlyView'));
const LazyEconomyView = lazy(() => import('./views/EconomyView'));
const LazyCombatView = lazy(() => import('./views/CombatView'));

const nw = (text: string) => createElement('span', { className: 'num nw' }, text);
const scope = (...parts: readonly ReactNode[]) => createElement(Fragment, null, ...parts);
const combatRelatedLinks: readonly ToolRelatedLink[] = Object.freeze([
  { to: '/duel', label: '继续验证：单位 PK（1v1 / 群战 / 等资源）' },
  { to: '/bonuses', label: '文明加成总表' },
  { to: '/civs', label: '56 国文明百科' },
  { to: '/formations', label: '阵容推荐（需另选文明）' },
]);

/** Declarative dashboard view registry. Views append entries here without changing the shell or URL coordinator. */
export const DASHBOARD_VIEWS: readonly DashboardViewDef[] = Object.freeze([
  {
    key: 'windows',
    label: DASHBOARD_RESERVED_LABELS.windows,
    shortDesc: '陆战各时代强势期、帝王全能与偏科排行，以及海战各时代领跑',
    ownedParams: DASHBOARD_VIEW_PARAMS.windows,
    component: LazyWindowsView,
    headerDesc: '比较各时代的陆战与海战能力，展开行查看依据。',
    renderScopeDetail: () =>
      scope(
        '陆战按 ',
        nw('7 类能力'),
        '、海战按 ',
        nw('6 类能力'),
        '给 ',
        nw(`${civs.length} 国`),
        '打 ',
        nw('0–10 分'),
        '，反映面板与科技树覆盖度。模型评分仅供参考，不代表实战胜率。点击榜单中的文明链接查看详情。',
      ),
  },
  {
    key: 'nogold',
    label: DASHBOARD_RESERVED_LABELS.nogold,
    shortDesc: '对比有金与没金战力落差，看谁最怕断金、谁靠垃圾兵最能打',
    ownedParams: DASHBOARD_VIEW_PARAMS.nogold,
    component: LazyNoGoldView,
    headerDesc: '看谁掉分最多，谁在缺金时仍有强项。',
    renderScopeDetail: () =>
      scope(
        '陆战按 ',
        nw('7 类能力'),
        '给 ',
        nw(`${civs.length} 国`),
        '分别评估有金与缺金表现，反映面板与垃圾兵体系覆盖度。模型评分不代表实战胜率。点击榜单中的文明链接查看详情。',
      ),
  },
  {
    key: 'ceilings',
    label: DASHBOARD_RESERVED_LABELS.ceilings,
    shortDesc: '同代满科技谁射程最远、各兵种与建筑的单项属性第一',
    ownedParams: DASHBOARD_VIEW_PARAMS.ceilings,
    component: LazyCeilingsView,
    headerDesc: '比较同一时代的满科技射程和单项属性。',
    renderScopeDetail: (patch) =>
      scope('按全游 ', nw('56 国'), ' DE ', nw(String(patch)), ' 数据统计满科技属性；含本方自带团队加成，不含队友加成、贸易单位与建筑驻军额外箭矢。'),
  },
  {
    key: 'early',
    label: DASHBOARD_RESERVED_LABELS.early,
    shortDesc: '哪些文明能比多数文明早一个时代造单位、起建筑或研究科技',
    ownedParams: DASHBOARD_VIEW_PARAMS.early,
    component: LazyEarlyView,
    headerDesc: '按解锁时代和类型，查哪些文明可以更早使用。',
    renderScopeDetail: (patch) =>
      scope('按全游 ', nw('56 国'), ' DE ', nw(String(patch)), ' 科技树与建筑解锁时代统计；含本方自带团队加成，不含贸易单位与单文明专属单位。'),
  },
  {
    key: 'economy',
    label: DASHBOARD_RESERVED_LABELS.economy,
    shortDesc: '无粮兵、免金科技、造价折扣、科技回本、双建筑爆兵、建城、被动产金、200 人口效率与混合图木耗',
    ownedParams: DASHBOARD_VIEW_PARAMS.economy,
    component: LazyEconomyView,
    headerDesc: '从造价、采集到生产，按相同条件复算。',
    renderScopeDetail: () =>
      scope(
        '涵盖 ',
        nw('56 文明'),
        '、',
        nw('248 种单位'),
        '与 ',
        nw('38 种建筑'),
        '；严格按 ',
        nw('1v1'),
        ' 单排计算（无团战商路与队友槽），每条结果均可带参数直达对应计算器复算。',
      ),
  },
  {
    key: 'combat',
    label: DASHBOARD_RESERVED_LABELS.combat,
    shortDesc: '关键升级少打几下、高倍克制与负护甲、1v1 自己也生效的团队加成',
    ownedParams: DASHBOARD_VIEW_PARAMS.combat,
    component: LazyCombatView,
    headerDesc: '查升级前后需要出手几次，再去单位 PK 验算。',
    renderScopeDetail: (patch) =>
      scope('所有击杀次数、高倍克制、负护甲与团队加成均按 DE ', nw(String(patch)), ' 站内伤害公式实时算出，点每张卡片的 PK 或模拟入口即可亲自验证。'),
    relatedLinks: combatRelatedLinks,
  },
]);
