/**
 * 旧驻军回血三路径（/garrison-healing、/garrison、/garrison-general）一步零二跳重定向契约（issue 2626）。
 * 显式 hv=1 门控 + 候选驻留资格校验（严禁非法 deposit 误放行），
 * 三键短链对全部 20 座宿主先行保留（不加候选或正速率门槛）。
 */
import { civByEn } from '../data';
import {
  isHealingCandidateEntryLegal,
  readHealingConfig,
  resolveBuildingHealingHandoff,
  type HealingContext,
} from './garrisonHealing';
import { GARRISON_HEALING_DATA } from './garrisonHealingData';

export const GARRISON_HEALING_FALLBACK_PATH = '/building/109?tab=garrison&gmode=heal&civ=Britons&age=3';
export const GARRISON_REDIRECT_BARE_NOTICE = '驻军回血已移至建筑详情，当前使用城镇中心的默认条件。';
export const GARRISON_REDIRECT_INVALID_NOTICE = '原链接参数无效，已改用城镇中心的默认条件。';

export interface GarrisonRedirectTarget {
  readonly kind: 'bare' | 'handoff' | 'bookmark' | 'invalid';
  readonly to: string;
  readonly notice: string;
}

const HOST_ID_SET = new Set<number>(GARRISON_HEALING_DATA.hostIds);

function hasBadEncoding(raw: string): boolean {
  try {
    if (/%(?![\da-f]{2})/i.test(raw)) return true;
    decodeURIComponent(raw.replace(/\+/g, ' '));
    return false;
  } catch {
    return true;
  }
}

export function resolveLegacyGarrisonHealingRedirect(rawSearch: string, ctx: HealingContext): GarrisonRedirectTarget {
  if (!rawSearch || rawSearch === '?') {
    return { kind: 'bare', to: GARRISON_HEALING_FALLBACK_PATH, notice: GARRISON_REDIRECT_BARE_NOTICE };
  }
  const trimmed = rawSearch.startsWith('?') ? rawSearch.slice(1) : rawSearch;
  if (!trimmed || trimmed.length > 4096 || hasBadEncoding(trimmed)) {
    return { kind: 'invalid', to: GARRISON_HEALING_FALLBACK_PATH, notice: GARRISON_REDIRECT_INVALID_NOTICE };
  }
  const params = new URLSearchParams(trimmed);
  for (const [key, value] of params) {
    if (key.includes('\uFFFD') || value.includes('\uFFFD')) {
      return { kind: 'invalid', to: GARRISON_HEALING_FALLBACK_PATH, notice: GARRISON_REDIRECT_INVALID_NOTICE };
    }
  }

  // 分支 2：合法三键旧建筑短链（全部 20 宿主先行校验，不加候选或正速率门槛）。
  if (!params.has('hv') && params.get('from') === 'building') {
    const keys = [...params.keys()];
    const exactThreeKeys =
      keys.length === 3 &&
      keys.every((k) => k === 'from' || k === 'b' || k === 'civ') &&
      params.getAll('from').length === 1 &&
      params.getAll('b').length === 1 &&
      params.getAll('civ').length === 1;
    if (exactThreeKeys && trimmed.length <= 512) {
      const bRaw = params.get('b') ?? '';
      const civ = params.get('civ') ?? '';
      if (/^[1-9]\d*$/.test(bRaw)) {
        const bid = Number(bRaw);
        const building = ctx.core.buildingById[bid];
        if (building && HOST_ID_SET.has(bid) && building.civs.includes(civ)) {
          const civZh = civByEn(civ)?.zh ?? civ;
          const resolved = resolveBuildingHealingHandoff(trimmed, ctx);
          if (resolved.kind === 'resolved') {
            return {
              kind: 'handoff',
              to: `/building/${bid}?${resolved.canonicalParams.toString()}`,
              notice: `已沿用${building.zh}和${civZh}，其余使用默认条件。`,
            };
          }
          const next = new URLSearchParams({ tab: 'garrison', gmode: 'heal', civ });
          return {
            kind: 'handoff',
            to: `/building/${bid}?${next.toString()}`,
            notice: `已沿用${building.zh}和${civZh}，其余使用默认条件。`,
          };
        }
      }
    }
    return { kind: 'invalid', to: GARRISON_HEALING_FALLBACK_PATH, notice: GARRISON_REDIRECT_INVALID_NOTICE };
  }

  // 分支 3：显式 hv=1 完整书签（防止 ?&& 等空序列化串被旧解析器视作默认配置），并额外校验驻留资格。
  if (params.get('hv') !== '1') {
    return { kind: 'invalid', to: GARRISON_HEALING_FALLBACK_PATH, notice: GARRISON_REDIRECT_INVALID_NOTICE };
  }
  const decoded = readHealingConfig(params, ctx, trimmed);
  if (decoded.errors.length > 0 || !isHealingCandidateEntryLegal(ctx, decoded.config)) {
    return { kind: 'invalid', to: GARRISON_HEALING_FALLBACK_PATH, notice: GARRISON_REDIRECT_INVALID_NOTICE };
  }
  const c = decoded.config;
  const building = ctx.core.buildingById[c.buildingId];
  const next = new URLSearchParams({
    tab: 'garrison',
    gmode: 'heal',
    hv: '1',
    civ: c.civ,
    age: String(c.age),
    u: String(c.unitId),
    entry: c.entry,
    htechs: [...new Set(c.techs)].sort((a, b) => a - b).join(','),
    current: c.currentHp,
    target: c.targetHp,
  });
  return {
    kind: 'bookmark',
    to: `/building/${c.buildingId}?${next.toString()}`,
    notice: `已从旧链接恢复${building?.zh ?? `建筑 ${c.buildingId}`}驻军回血条件。`,
  };
}
