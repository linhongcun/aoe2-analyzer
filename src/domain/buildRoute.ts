import type { DistanceTier } from './mapModelTypes';

/** 沙盘路径：按文明与可选地图环境构造 /sandbox 查询。 */
export function buildsPath(civ?: string, mapEnv?: { readonly mapId?: string | null; readonly tier?: DistanceTier } | null): string {
  const trimmed = civ?.trim();
  const params = new URLSearchParams();
  if (trimmed) params.set('civ', trimmed);
  const mapId = mapEnv?.mapId?.trim();
  if (mapId) {
    params.set('map', mapId);
    if (mapEnv?.tier && mapEnv.tier !== 'typical') params.set('tier', mapEnv.tier);
  }
  return '/sandbox' + (params.size ? `?${params}` : '');
}

/** 从预置经典场景目录或时间线直达 A/B 实验台（零 CORE 依赖，完整透传环境与设置）。 */
export function sandboxClassicAbPath(input: {
  readonly boId: string;
  readonly civ?: string | null;
  readonly mapId?: string | null;
  readonly tier?: DistanceTier;
  readonly dist?: number;
  readonly house?: boolean;
  readonly ev?: string | null;
  readonly bEv?: string | null;
}): string {
  const params = new URLSearchParams();
  params.set('mode', 'ab');
  params.set('v', '1');
  params.set('bo', input.boId);
  const civ = input.civ?.trim();
  if (civ && civ !== 'Generic') params.set('civ', civ);
  const mapId = input.mapId?.trim();
  if (mapId) {
    params.set('map', mapId);
    if (input.tier && input.tier !== 'typical') params.set('tier', input.tier);
  }
  if (input.dist !== undefined && input.dist !== 4) params.set('dist', String(input.dist));
  if (input.house === false) params.set('house', '0');
  if (input.ev) params.set('ev', input.ev);
  if (input.bEv !== undefined && input.bEv !== null) params.set('b_ev', input.bEv);
  return `/sandbox?${params}`;
}
