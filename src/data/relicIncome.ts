import raw from '../../data/game/relic_income.json';

/** 调用方仍须用 validRelicIncomeData 校验后读取。 */
export const RELIC_INCOME_RAW: unknown = raw;

/** 仅供本数据分包的调用方在校验失败后构造同源 cache-busting 重试地址，不改变冷载或分包边界。 */
export const RELIC_INCOME_MODULE_URL = import.meta.url;
