/**
 * 旧圣物收益独立页（/relic-income）一步零二跳重定向契约（issue 2626）。
 * 严格按优先序区分裸链、损坏/越界/不确定 4 类异常与确定性合法 v=1 书签，
 * 确定性出口额外要求旧解码器 errors.length === 0。
 */
import { decodeRelicIncome } from './relicIncome';

export const RELIC_REDIRECT_BARE_NOTICE =
  '圣物收益已移至造价与金流看板。选择下方示例，去持续生产查看村民抵扣。';
export const RELIC_REDIRECT_INVALID_NOTICE =
  '原链接参数无效或版本不受支持，未按确定收益折算。请从下方重新选择示例。';
export const RELIC_REDIRECT_ATHEISM_NOTICE =
  '原链接中的无神论状态不确定，未按确定收益折算。请从下方重新选择示例。';
export const RELIC_REDIRECT_COUNT_NOTICE =
  '原链接中的圣物数量应为 0 至 20 件的整数，未按确定收益折算。请从下方重新选择示例。';
export const RELIC_REDIRECT_GTR_NOTICE =
  '原链接中的大干道与文明不符，未按确定收益折算。请从下方重新选择示例。';
export const RELIC_REDIRECT_PRODUCTION_NOTICE =
  '圣物收益已移至持续生产。已沿用文明、件数和科技条件。自定时长与自由目标已下线，当前为默认产线，请按需选兵。';

export const RELIC_DASHBOARD_FALLBACK_PATH = '/dashboards/gold-and-cost';

export type RelicRedirectTarget =
  | { readonly kind: 'dashboard'; readonly to: typeof RELIC_DASHBOARD_FALLBACK_PATH; readonly notice: string }
  | { readonly kind: 'production'; readonly to: string; readonly notice: string };

export function isRelicIncomeLegacyPath(pathname: string): boolean {
  const withSlash = pathname.startsWith('/') ? pathname : `/${pathname}`;
  const stripped = withSlash.length > 1 ? withSlash.replace(/\/+$/u, '') : withSlash;
  return stripped.toLowerCase() === '/relic-income';
}

export function resolveLegacyRelicIncomeRedirect(rawSearch: string): RelicRedirectTarget {
  if (!rawSearch || rawSearch === '?') {
    return { kind: 'dashboard', to: RELIC_DASHBOARD_FALLBACK_PATH, notice: RELIC_REDIRECT_BARE_NOTICE };
  }
  const decoded = decodeRelicIncome(rawSearch);
  const { config } = decoded;
  const nonSpecificErrors = decoded.errors.filter(
    (err) => !err.startsWith('圣物数量须为') && !err.startsWith('大干道仅适用于'),
  );
  if (decoded.structuralErrors.length > 0 || nonSpecificErrors.length > 0) {
    return { kind: 'dashboard', to: RELIC_DASHBOARD_FALLBACK_PATH, notice: RELIC_REDIRECT_INVALID_NOTICE };
  }
  if (config.atheism === 'unknown' || config.atheism === 'changing' || config.atheism === 'multiple') {
    return { kind: 'dashboard', to: RELIC_DASHBOARD_FALLBACK_PATH, notice: RELIC_REDIRECT_ATHEISM_NOTICE };
  }
  if (
    typeof config.count !== 'string' ||
    config.count.length > 32 ||
    !/^\d+$/.test(config.count) ||
    !Number.isSafeInteger(Number(config.count)) ||
    Number(config.count) > 20
  ) {
    return { kind: 'dashboard', to: RELIC_DASHBOARD_FALLBACK_PATH, notice: RELIC_REDIRECT_COUNT_NOTICE };
  }
  if (config.grandTrunkRoad === true && config.civ !== 'Hindustanis') {
    return { kind: 'dashboard', to: RELIC_DASHBOARD_FALLBACK_PATH, notice: RELIC_REDIRECT_GTR_NOTICE };
  }
  // 兜底 Fail-Closed：任何其余旧解码器拒绝的输入一律回看板，禁止折算。
  if (decoded.errors.length > 0) {
    return { kind: 'dashboard', to: RELIC_DASHBOARD_FALLBACK_PATH, notice: RELIC_REDIRECT_INVALID_NOTICE };
  }
  const params = new URLSearchParams({
    civ: config.civ,
    age: '3',
    sup: '1',
    relics: String(Number(config.count)),
  });
  if (config.atheism === 'one') params.set('ath', '1');
  if (config.civ === 'Hindustanis' && config.grandTrunkRoad) {
    params.set('techs', '506');
    params.set('gtr', '1');
  }
  return {
    kind: 'production',
    to: `/production?${params.toString()}`,
    notice: RELIC_REDIRECT_PRODUCTION_NOTICE,
  };
}
