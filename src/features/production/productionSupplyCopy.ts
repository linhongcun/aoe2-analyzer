import { formatProductionNumber as num } from '../../domain/formatTime';
import type { ProductionConfig } from '../../domain/production';
import { activeChurchAura, isCivSupplyTechActive } from '../../domain/productionCivSupply';
import { parseSupplyCount, productionRelicRates } from '../../domain/productionSupply';
import { SUPPLY_URL_NOTICE } from '../../domain/productionSupplyCodec';
import type { FoodGatherTask, ProductionSupplyConfig, SupplyFieldErrors } from '../../domain/productionSupplyTypes';
import type { RelicIncomeData } from '../../domain/relicIncome';

export const SUPPLY_PANEL_TITLE = '多元供给与采集修正';
export const SUPPLY_ENABLE_LABEL = '启用多元供给与文明采集修正';
export const SUPPLY_ENABLE_HELP = '填入圣物、渔船或切换非农田食物方式时自动开启；单独开启（0 圣物、0 渔船）即可验算文明采集与副产修正。';
export const SUPPLY_NOTICE = SUPPLY_URL_NOTICE;
export const SUPPLY_COUNT_ERRORS = {
  relics: '圣物数量须为 0–20 的整数。',
  ships: '捕鱼船数量须为 0–100 的整数。',
  feitoria: '大商站座数须为 0–10 的整数。',
  millSheep: '绵羊类数量须为 0–30 的整数。',
  millCows: '牛类数量须为 0–30 的整数。',
  tuntianSoldiers: '合资格陆军存量须为 0–200 的整数。',
} as const;
export const FOOD_TASK_LABELS: Record<FoodGatherTask, string> = {
  farm: '农田',
  berries: '浆果丛',
  sheep: '牧羊',
  hunt: '狩猎',
  fish: '村民岸鱼',
};
export const FISH_SOURCE_LABELS = {
  deep: '深海鱼（×1.75）',
  trap: '养鱼场（×1.45）',
  shore: '岸鱼（×1.0）',
} as const;

export type RelicSurfaceState = 'pending' | 'loading' | 'retrying' | 'error';
export type RelicReadinessState = 'not-required' | 'ready' | RelicSurfaceState;

export interface RelicDataPhase {
  data: RelicIncomeData | null;
  status: 'idle' | 'loading' | 'retrying' | 'ready' | 'error';
  loading: boolean;
  error: boolean;
}

export interface RelicReadiness {
  count: number | null;
  state: RelicReadinessState;
}

/** 只有启用且合法圣物数大于 0 时，净账才必须等待圣物固定数据；其他供给输入错误仍先走原校验。 */
export function relicSupplyReadiness(supply: ProductionSupplyConfig | undefined, relic: RelicDataPhase, supplyInputValid: boolean): RelicReadiness {
  if (!supply?.enabled || !supplyInputValid) return { count: null, state: 'not-required' };
  const count = parseSupplyCount(supply.relics);
  if (count === null || count <= 0) return { count: null, state: 'not-required' };
  if (relic.data) return { count, state: 'ready' };
  if (relic.error || relic.status === 'error') return { count, state: 'error' };
  if (relic.status === 'retrying') return { count, state: 'retrying' };
  if (relic.loading || relic.status === 'loading') return { count, state: 'loading' };
  return { count, state: 'pending' };
}

export const SUPPLY_RELIC_STATE_COPY: Record<RelicSurfaceState, { title: string; strip: string; short: string; body: (count: number) => string }> = {
  pending: {
    title: '圣物数据待加载',
    strip: '圣物数据待加载 · 暂不能分民',
    short: '待加载',
    body: (count) => `${count} 件圣物尚未计入。加载完成后会按最新设置自动计算。`,
  },
  loading: {
    title: '正在加载圣物数据…',
    strip: '正在加载圣物数据 · 暂不能分民',
    short: '加载中',
    body: (count) => `${count} 件圣物尚未计入。加载完成后会按最新设置自动计算。`,
  },
  retrying: {
    title: '正在重新加载圣物数据…',
    strip: '正在重新加载圣物数据 · 暂不能分民',
    short: '重试中',
    body: (count) => `${count} 件圣物尚未计入。加载完成后会按最新设置自动计算。`,
  },
  error: {
    title: '圣物数据加载失败',
    strip: '圣物数据加载失败 · 暂不能分民',
    short: '加载失败',
    body: (count) => `${count} 件圣物尚未计入。设置已保留。清零圣物数量可保留其他供给，关闭多元供给可恢复基础方案。`,
  },
};

export const SUPPLY_RELIC_ZERO_ERROR_NOTE = '当前方案不使用圣物，计算不受影响。';
export const SUPPLY_RELIC_RETRY_LABEL = '重新加载圣物数据';
export const SUPPLY_RELIC_RETRYING_LABEL = '正在重新加载…';
export const SUPPLY_PENDING_BADGE = '暂不能分民';

export const ARMY_SUPPLY_TECH_NOTE = '军团模式供给科技（钓线、刺网、大干道、大乘佛教及文明专属供给科技）仅按显式勾选生效，不将文明可研自动当作已研。';

export function supplyHeadBadge(
  config: ProductionConfig,
  supply: ProductionSupplyConfig,
  fieldErrors: SupplyFieldErrors,
  totalErrorCount: number,
  relicsCounted = false,
): string {
  if (!supply.enabled) return '未启用 · 基础基线';
  const errCount = Object.keys(fieldErrors).length || totalErrorCount;
  if (errCount > 0) return `存在 ${errCount} 项输入错误`;
  const parts: string[] = [];
  const relics = parseSupplyCount(supply.relics) ?? 0;
  const ships = parseSupplyCount(supply.ships) ?? 0;
  const selected = new Set(config.techs);
  const cs = supply.civSpecific;
  if (relics > 0) parts.push(relicsCounted ? `${relics} 件圣物已计入` : `${relics} 件圣物`);
  if (ships > 0) parts.push(`${ships} 渔船`);
  if (supply.foodTask !== 'farm') parts.push(FOOD_TASK_LABELS[supply.foodTask]);
  if (supply.mahayana && config.civ === 'Bengalis' && config.age >= 4) parts.push('0.9 人口');
  if (ships > 0 && config.civ === 'Varangians') parts.push('副产金');
  const feitoria = config.civ === 'Portuguese' && config.age === 4 ? (parseSupplyCount(cs?.feitoria ?? '0') ?? 0) : 0;
  if (feitoria > 0) parts.push(`${feitoria} 大商站`);
  if (isCivSupplyTechActive('vineyards', config.civ, config.age, selected, cs)) parts.push('葡萄园');
  if (isCivSupplyTechActive('paperMoney', config.civ, config.age, selected, cs)) parts.push('纸币');
  const aura = activeChurchAura(config.civ, config.age, cs);
  if (aura.length > 0) parts.push(`教堂光环 ${aura.length} 项`);
  if (config.civ === 'Gurjaras') {
    const livestock = (parseSupplyCount(cs?.millSheep ?? '0') ?? 0) + (parseSupplyCount(cs?.millCows ?? '0') ?? 0);
    if (livestock > 0) parts.push(`${livestock} 只牲畜`);
  }
  if (isCivSupplyTechActive('tuntian', config.civ, config.age, selected, cs)) {
    const soldiers = parseSupplyCount(cs?.tuntianSoldiers ?? '0') ?? 0;
    parts.push(soldiers > 0 ? `屯田 ${soldiers} 兵` : '屯田');
  }
  if (config.civ === 'Khitans' && supply.foodTask === 'farm') parts.push('牧场按农田估算');
  if (!parts.length) return '已启用 · 仅采集修正';
  return `已启用 · ${parts.join(' · ')}`;
}

export function relicBadgeText(
  config: ProductionConfig,
  supply: ProductionSupplyConfig,
  data: RelicIncomeData | null,
  error: boolean,
  state?: RelicSurfaceState,
  invalid = false,
): string {
  if (invalid) return '待修正';
  if (error) return '加载失败';
  if (!data) return (state && SUPPLY_RELIC_STATE_COPY[state].short) ?? '待加载';
  const gtr = config.civ === 'Hindustanis' && config.age >= 3 && (supply.grandTrunkRoad === true || config.techs.includes(506));
  const rates = productionRelicRates(config.civ, gtr, supply.atheism, data);
  const parts: string[] = [];
  if (rates.Gold) parts.push(`+${num(rates.Gold)} 金`);
  if (rates.Food) parts.push(`+${num(rates.Food)} 食`);
  return parts.length ? `每件 ${parts.join(' ')}/分` : '每件 0 / 分';
}

export function fishingBadgeText(shipsInvalid: boolean, foodPerShip: number, goldPerShip: number): string {
  if (shipsInvalid) return '待修正船数';
  if (goldPerShip > 0) return `单船 ${num(foodPerShip)} 食 + ${num(goldPerShip)} 金/分`;
  return `单船 ${num(foodPerShip)} 食/分`;
}

export function relicCivHints(config: ProductionConfig, supply: ProductionSupplyConfig, data: RelicIncomeData | null): string[] {
  if (!data) return [];
  const hints: string[] = [];
  const count = parseSupplyCount(supply.relics) ?? 0;
  const gtr = config.civ === 'Hindustanis' && config.age >= 3 && (supply.grandTrunkRoad === true || config.techs.includes(506));
  const rates = productionRelicRates(config.civ, gtr, supply.atheism, data);
  if (config.civ === 'Burgundians' && rates.Food !== undefined && rates.Gold !== undefined) {
    hints.push(
      count > 0
        ? `已自动套用勃艮第团队加成：每件圣物额外产出 +${num(rates.Food)} 食物/分（${count} 件共抵扣 +${num(rates.Gold * count)} 金/分、+${num(rates.Food * count)} 食/分）。`
        : `已自动套用勃艮第团队加成：每件圣物额外产出 +${num(rates.Food)} 食物/分。`,
    );
  }
  if (config.civ === 'Aztecs' && rates.Gold !== undefined) {
    const mul = data.modifiers.aztecs.displayValue.toFixed(2);
    hints.push(`已自动套用阿兹特克团队加成：圣物产金 ×${mul}（约 ${num(rates.Gold)} 金/分/件）。`);
  }
  if (config.civ === 'Hindustanis' && config.age >= 3 && rates.Gold !== undefined) {
    const mul = data.modifiers.grandTrunkRoad.displayValue.toFixed(2);
    hints.push(gtr ? `已计入大干道：圣物产金 ×${mul}（${num(rates.Gold)} 金/分/件）。` : `勾选「大干道」后圣物产金 ×${mul}。`);
  }
  if (config.civ === 'Armenians' && count > 0) {
    hints.push('亚美尼亚免费圣物如已存放，请直接计入上方数量，系统不另加 1 件。');
  }
  return hints;
}

export function fishingCivHints(config: ProductionConfig, ratioGold: number): string[] {
  const hints: string[] = [];
  if (config.civ === 'Burgundians') hints.push('勃艮第可提前一个时代研究码头渔船科技（黑暗时代解锁钓线，封建时代解锁刺网）。');
  if (config.civ === 'Japanese') hints.push('已自动套用日本捕鱼船时代工作速度加成（黑暗/封建/城堡/帝王分别提升）。');
  if (config.civ === 'Dravidians') hints.push('已自动套用达罗毗荼捕鱼船携带量 +15，正航程下降低往返折损。');
  if (config.civ === 'Danes') hints.push('已自动套用丹麦捕鱼船食物存放加成（×1.0501）。');
  if (config.civ === 'Berbers') hints.push('已自动套用柏柏尔船舰移动速度 +10%，正航程下降低往返耗时。');
  if (config.civ === 'Mayans') hints.push('已自动套用玛雅捕鱼工作率与资源产量配对净效率（储量与耗尽未模拟）。');
  if (config.civ === 'Varangians' && ratioGold > 0) hints.push(`已自动套用瓦兰吉捕鱼副产黄金（+${num(ratioGold * 100)}%），仅在外供账本入账一次。`);
  return hints;
}

export function villagerCivNotes(config: ProductionConfig, supply: ProductionSupplyConfig): string[] {
  const notes: string[] = [];
  if (config.civ === 'Aztecs') notes.push('阿兹特克村民携带量 +3 已计入，正走距下减少往返折损。');
  if (config.civ === 'Danes') notes.push('丹麦村民食物存放加成（×1.0501）已计入，不作用于圣物食物。');
  if (config.civ === 'Khmer' && supply.foodTask === 'farm')
    notes.push('高棉农田免回仓按固定数据工作率连续估算（不受田距与推车影响，固定数据已含 0.95 倍率）。');
  if (config.civ === 'Malians') notes.push('马里采金工存放黄金 +10% 已计入，不作用于圣物黄金。');
  if (config.civ === 'Mayans')
    notes.push(
      '玛雅启用多元供给后，农田等采集按固定数据工作率与资源产量配对净效率（0.81 × 1.15 = 0.9315）估算，单农略慢于未启用多元供给时的基础基线；储量多持续 15% 与补田未模拟。',
    );
  if (config.civ === 'Poles') notes.push('波兰石矿工副产黄金（+33.33%）已按净采石流量计入；大庄园机制仍未模拟。');
  if (config.civ === 'Portuguese')
    notes.push(supply.foodTask === 'berries' ? '葡萄牙采果副产木材（+33.33%）已计入。' : '葡萄牙采果副产木材仅在村民食物来源为浆果丛时计入。');
  if (config.civ === 'Shu') notes.push('蜀伐木工副产食物（+7%）已按净伐木流量计入。');
  if (config.civ === 'Dravidians') notes.push('达罗毗荼渔夫携带量 +15 已计入（选择村民岸鱼时生效）。');
  if (config.civ === 'Mapuche') notes.push('马普切采果工存放食物 +25% 已计入（仅在浆果丛生效）。');
  if (config.civ === 'Goths') notes.push('哥特狩猎携带量与产量按配对估算计入，储量与持续时间未模拟。');
  if (config.civ === 'Britons' && supply.foodTask === 'sheep') notes.push('不列颠羊倌工作速度 +25% 已计入。');
  if (config.civ === 'Franks' && supply.foodTask === 'berries') notes.push('法兰克采果工工作速度 +15% 已计入。');
  if (config.civ === 'Mongols' && supply.foodTask === 'hunt') notes.push('蒙古猎人工作速度 +40% 已计入。');
  if (config.civ === 'Tatars' && supply.foodTask === 'sheep') notes.push('鞑靼牧羊产量与工作率按配对估算计入，储量未模拟。');
  if (config.civ === 'Varangians')
    notes.push(
      ['sheep', 'hunt', 'fish'].includes(supply.foodTask)
        ? '瓦兰吉合格采食副产黄金（+10.01%）已计入。'
        : '瓦兰吉村民采食副产黄金仅适用于牧羊、狩猎或村民岸鱼，改农田或浆果时为 0。',
    );
  return notes;
}

export function foodTaskOptionText(config: ProductionConfig, task: FoodGatherTask, compact = false): string {
  const near = task === 'farm' || task === 'berries' || task === 'sheep';
  if (task === 'farm' && config.civ === 'Khmer') return '农田（高棉免回仓）';
  const distance = near ? `${compact ? '近点' : '沿用近点'} ${config.farm} 格` : `${compact ? '远点' : '沿用远点'} ${config.walk} 格`;
  return `${FOOD_TASK_LABELS[task]}（${task === 'farm' ? '默认 · ' : ''}${distance}）`;
}
