/** 持续生产与经济科技收益双向轻量上下文透传（civ + age + 木金石/农田两项单程距离；issue 1760 / issue 2614）。 */
import { civByEn } from '../data';
import { AGE_ZH } from './ratings';

export interface CivAgeHandoffLink {
  readonly to?: string;
  readonly label: string;
  /** true 表示当前条件非法，已降级为默认链接；消费端须据此附加「（默认条件）」后缀。 */
  readonly fallback?: boolean;
}

function parseDistance(raw: number | string | undefined): string | null {
  if (raw === undefined) return null;
  const str = typeof raw === 'number' ? String(raw) : raw.trim();
  if (!str) return null;
  const n = Number(str);
  if (!Number.isFinite(n) || n < 0 || n > 10) return null;
  return Object.is(n, -0) ? '0' : str;
}

export function civAgeRelatedItems(
  pathname: '/eco-payoff' | '/production',
  label: string,
  civ: string,
  age: number,
  valid: boolean,
  distances?: { walk: number | string; farm: number | string },
): CivAgeHandoffLink[] {
  const matched = valid && [1, 2, 3, 4].includes(age) ? civByEn(civ) : undefined;
  const walkStr = distances ? parseDistance(distances.walk) : null;
  const farmStr = distances ? parseDistance(distances.farm) : null;
  const hasValidDistances = !distances || (walkStr !== null && farmStr !== null);
  if (!matched || !hasValidDistances) {
    return [
      { to: pathname, label, fallback: true },
      { label: '当前条件有误，改用默认条件。', fallback: true },
    ];
  }
  if (distances && walkStr !== null && farmStr !== null) {
    const params =
      pathname === '/production'
        ? new URLSearchParams({ civ: matched.en, age: String(age), walk: walkStr, farm: farmStr })
        : new URLSearchParams({ civ: matched.en, age: String(age), distance: walkStr, farm: farmStr });
    return [
      { to: `${pathname}?${params.toString()}`, label, fallback: false },
      {
        label: `沿用${matched.zh}、${AGE_ZH[age]}和两项单程距离（木金石 ${walkStr} 格，农田 ${farmStr} 格）。不带入科技、人数或生产队列。`,
        fallback: false,
      },
    ];
  }
  return [
    { to: `${pathname}?${new URLSearchParams({ civ: matched.en, age: String(age) })}`, label, fallback: false },
    { label: `沿用当前文明与时代（${matched.zh} · ${AGE_ZH[age]}），不迁移科技与采集距离`, fallback: false },
  ];
}
