import type { DistanceTier } from './mapModelTypes';

/** 开局流程路径：按文明与可选地图环境构造 /builds 查询。 */
export function buildsPath(civ?: string, mapEnv?: { readonly mapId?: string | null; readonly tier?: DistanceTier } | null): string {
  const trimmed = civ?.trim();
  const params = new URLSearchParams();
  if (trimmed) params.set('civ', trimmed);
  const mapId = mapEnv?.mapId?.trim();
  if (mapId) {
    params.set('map', mapId);
    if (mapEnv?.tier && mapEnv.tier !== 'typical') params.set('tier', mapEnv.tier);
  }
  return '/builds' + (params.size ? `?${params}` : '');
}
