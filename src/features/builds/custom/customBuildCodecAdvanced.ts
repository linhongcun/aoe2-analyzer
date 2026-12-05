/** 自定义开局 URL 编解码 3 期扩展：ft= 封建军事过渡与 mkt= 市场买卖批次（issue 1846）。 */
import type { CustomMarketGoal, CustomMarketOrder, FeudalTransitionGoal, MarketTradeTiming } from '../../../domain/customBuildPlanner';

import type { CustomBuildPreset } from './customBuildCatalog';

export const ADVANCED_CUSTOM_PRESETS: CustomBuildPreset[] = [
  {
    id: 'turks-fast-imp',
    title: '土耳其 · 直帝火枪手推炮',
    sub: '帝王 · 免费化学 · 1 靶场 1 攻城',
    civ: 'Turks',
    age: 4,
    buildings: [
      { buildingId: 87, count: 1 },
      { buildingId: 49, count: 1 },
    ],
    production: [
      { unitId: 5, buildingId: 87, count: 1 },
      { unitId: 36, buildingId: 49, count: 1 },
    ],
    ecoTechs: [202, 203],
  },
  {
    id: 'franks-scouts-castle',
    title: '法兰克 · 4 斥候转双厩骑士',
    sub: '封建 4 斥候 · 转城堡 2 马厩',
    civ: 'Franks',
    age: 3,
    buildings: [{ buildingId: 101, count: 2 }],
    production: [{ unitId: 38, buildingId: 101, count: 2 }],
    ecoTechs: [202, 14],
    feudalTransition: { unitId: 448, buildingId: 101, buildingCount: 1, count: 4 },
  },
  {
    id: 'saracens-sell-stone-fc',
    title: '萨拉森 · 卖石买食抢升城',
    sub: '城堡 · 5% 费率 · 2 马厩骑士',
    civ: 'Saracens',
    age: 3,
    buildings: [{ buildingId: 101, count: 2 }],
    production: [{ unitId: 38, buildingId: 101, count: 2 }],
    ecoTechs: [202],
    market: { strategy: 'sell-stone-fast-castle', sellStoneLots: 2, buyFoodLots: 1 },
  },
];

export const FEUDAL_TRANSITION_BUILDING_IDS = new Set([101, 87, 12]);
export const FEUDAL_TRANSITION_UNIT_IDS = [448, 1755, 4, 7, 74, 75, 751, 2550, 2588, 93, 1699] as const;
export const FEUDAL_TRANSITION_DEFAULT_COUNT: Record<number, number> = { 448: 4, 4: 6, 7: 6 };

export const DEFAULT_CUSTOM_MARKET: CustomMarketGoal = { strategy: 'none' };

const TIMING_TO_CODE: Record<MarketTradeTiming, string> = {
  'feudal-market': 'fm',
  'castle-research': 'cr',
  'castle-arrival': 'ca',
};
const CODE_TO_TIMING: Record<string, MarketTradeTiming> = {
  fm: 'feudal-market',
  cr: 'castle-research',
  ca: 'castle-arrival',
};
const RES_TO_CODE = { Food: 'f', Wood: 'w', Stone: 's' } as const;
const CODE_TO_RES: Record<string, 'Food' | 'Wood' | 'Stone'> = { f: 'Food', w: 'Wood', s: 'Stone' };

export function cloneMarketGoal(market: CustomMarketGoal | undefined): CustomMarketGoal {
  if (!market || market.strategy === 'none') return { strategy: 'none' };
  return {
    strategy: market.strategy,
    ...(market.buyStoneLots !== undefined ? { buyStoneLots: market.buyStoneLots } : {}),
    ...(market.sellStoneLots !== undefined ? { sellStoneLots: market.sellStoneLots } : {}),
    ...(market.buyFoodLots !== undefined ? { buyFoodLots: market.buyFoodLots } : {}),
    ...(market.orders ? { orders: market.orders.map((o) => ({ ...o })) } : {}),
  };
}

export function cloneFeudalTransition(ft: FeudalTransitionGoal | null | undefined): FeudalTransitionGoal | null {
  return ft ? { ...ft } : null;
}

export interface MarketDraftLimitCheck {
  overItems: boolean;
  overLots: boolean;
  invalid: boolean;
  itemCount: number;
  totalLots: number;
  alertTitle: string | null;
  alertBody: string | null;
  inlineError: string | null;
}

/** 表单层就近校验：自定义市场最多 4 项、全方案合计 <= 10 手。 */
export function checkCustomMarketLimits(market: CustomMarketGoal): MarketDraftLimitCheck {
  if (market.strategy !== 'custom') {
    return { overItems: false, overLots: false, invalid: false, itemCount: 0, totalLots: 0, alertTitle: null, alertBody: null, inlineError: null };
  }
  const orders = market.orders ?? [];
  const itemCount = orders.length;
  const totalLots = orders.reduce((s, o) => s + (Number.isFinite(o.lots) ? o.lots : 0), 0);
  const overItems = itemCount > 4;
  const overLots = totalLots > 10;
  const invalid = overItems || overLots;
  if (!invalid) {
    return { overItems: false, overLots: false, invalid: false, itemCount, totalLots, alertTitle: null, alertBody: null, inlineError: null };
  }
  return {
    overItems,
    overLots,
    invalid: true,
    itemCount,
    totalLots,
    alertTitle: overLots ? '交易总手数超出上限' : '交易批次项数超出上限',
    alertBody: '全方案合计上限 10 手（最多 4 项），请减少批次手数后再生成。',
    inlineError: overLots ? `当前累计 ${totalLots} 手，请至少减少 ${totalLots - 10} 手。` : `当前已配 ${itemCount} 项，最多仅支持 4 项交易批次。`,
  };
}

export function encodeFeudalTransitionParam(ft: FeudalTransitionGoal | null | undefined, targetAge: 2 | 3 | 4): string | null {
  if (!ft || targetAge !== 3) return null;
  return `${ft.unitId}:${ft.buildingId}:${ft.buildingCount}:${ft.count}`;
}

export function decodeFeudalTransitionParam(
  raw: string | null,
  targetAge: 2 | 3 | 4,
  isAllowed: (unitId: number, buildingId: number) => boolean,
  notices: string[],
): FeudalTransitionGoal | null {
  if (!raw) return null;
  if (targetAge !== 3) {
    notices.push('仅城堡时代目标支持封建军事过渡，链接中的封建过渡项已自动移除。');
    return null;
  }
  const m = /^(\d+):(\d+):(\d+):(\d+)$/.exec(raw.trim());
  if (!m) {
    notices.push('链接中的封建军事过渡格式无效，已忽略。');
    return null;
  }
  const unitId = Number(m[1]);
  const buildingId = Number(m[2]);
  const rawBld = Number(m[3]);
  const rawCount = Number(m[4]);
  if ((buildingId !== 12 && buildingId !== 87 && buildingId !== 101) || !isAllowed(unitId, buildingId)) {
    notices.push('链接中的封建过渡兵种在当前文明不可用，已自动移除。');
    return null;
  }
  const buildingCount = Math.max(1, Math.min(2, rawBld)) as 1 | 2;
  const count = Math.max(2, Math.min(10, rawCount));
  if (buildingCount !== rawBld || count !== rawCount) notices.push('链接中的封建过渡数量越界，已自动下夹至合法范围。');
  return { unitId, buildingId, buildingCount, count };
}

export function encodeMarketParam(market: CustomMarketGoal | undefined): string | null {
  if (!market || market.strategy === 'none') return null;
  if (market.strategy === 'buy-stone-castle') {
    const lots = market.buyStoneLots;
    return lots !== undefined ? `buy-stone:${lots}` : 'buy-stone';
  }
  if (market.strategy === 'sell-stone-fast-castle') {
    const sell = market.sellStoneLots ?? 2;
    const buyFood = market.buyFoodLots ?? 0;
    return buyFood > 0 ? `sell-stone:${sell}:${buyFood}` : `sell-stone:${sell}`;
  }
  const orders = (market.orders ?? []).slice(0, 4);
  if (!orders.length) return null;
  const rows = orders.map((o) => `${TIMING_TO_CODE[o.timing]}.${o.direction === 'buy' ? 'b' : 's'}.${RES_TO_CODE[o.resource]}.${o.lots}`);
  return `c:${rows.join(',')}`;
}

export function decodeMarketParam(raw: string | null, notices: string[]): CustomMarketGoal {
  if (!raw || raw === 'none') return { strategy: 'none' };
  const text = raw.trim();
  if (text === 'buy-stone' || text.startsWith('buy-stone:')) {
    const part = text.slice('buy-stone'.length + 1);
    if (!part) return { strategy: 'buy-stone-castle' };
    const n = /^\d+$/.test(part) ? Number(part) : NaN;
    if (!Number.isInteger(n) || n < 1 || n > 3) {
      notices.push('市场买石手数越界，已下夹至 1–3 手。');
      return { strategy: 'buy-stone-castle', buyStoneLots: Math.max(1, Math.min(3, Number.isFinite(n) ? Math.round(n) : 2)) as 1 | 2 | 3 };
    }
    return { strategy: 'buy-stone-castle', buyStoneLots: n as 1 | 2 | 3 };
  }
  if (text === 'sell-stone' || text.startsWith('sell-stone:')) {
    const parts = text.split(':').slice(1);
    const sellRaw = parts[0] ? Number(parts[0]) : 2;
    const buyRaw = parts[1] ? Number(parts[1]) : 0;
    const sellStoneLots = Math.max(1, Math.min(2, Number.isInteger(sellRaw) ? sellRaw : 2)) as 1 | 2;
    const buyFoodLots = Math.max(0, Math.min(1, Number.isInteger(buyRaw) ? buyRaw : 0)) as 0 | 1;
    if ((parts[0] && sellStoneLots !== sellRaw) || (parts[1] && buyFoodLots !== buyRaw)) {
      notices.push('卖初始石手数越界，已自动下夹。');
    }
    return { strategy: 'sell-stone-fast-castle', sellStoneLots, ...(buyFoodLots > 0 ? { buyFoodLots } : {}) };
  }
  if (text.startsWith('c:')) {
    const rawRows = text
      .slice(2)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const orders: CustomMarketOrder[] = [];
    let totalLots = 0;
    let truncated = false;
    for (const row of rawRows) {
      if (orders.length >= 4) {
        truncated = true;
        break;
      }
      const m = /^(fm|cr|ca)\.(b|s)\.(f|w|s)\.(\d+)$/.exec(row);
      if (!m) {
        truncated = true;
        continue;
      }
      const timing = CODE_TO_TIMING[m[1]!]!;
      const direction = m[2] === 'b' ? 'buy' : 'sell';
      const resource = CODE_TO_RES[m[3]!]!;
      const rawLots = Number(m[4]);
      if (rawLots < 1 || rawLots > 5) truncated = true;
      const clamped = Math.max(1, Math.min(5, rawLots));
      const allow = Math.min(clamped, 10 - totalLots);
      if (allow <= 0) {
        truncated = true;
        break;
      }
      if (allow < clamped) truncated = true;
      orders.push({ timing, direction, resource, lots: allow });
      totalLots += allow;
    }
    if (truncated) notices.push('链接中的自定义市场批次超出 4 项或 10 手上限（或含无效项），已自动截断保留合法部分。');
    return orders.length ? { strategy: 'custom', orders } : { strategy: 'none' };
  }
  notices.push('链接中的市场策略无效，已回落为不使用市场。');
  return { strategy: 'none' };
}
