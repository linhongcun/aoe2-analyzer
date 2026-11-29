/** Issue 1681：地图专题三态（战术+机制 / 纯战术 / 纯机制）展示文案唯一来源。 */
export interface MapTacticsPresentationInput {
  readonly mapId: string;
  readonly mapNameZh: string;
  readonly hasTactics: boolean;
  readonly mechanicsCount: number;
}

export interface MapTacticsPresentation {
  readonly kind: 'dual' | 'tactics-only' | 'mechanics-only';
  readonly title: string;
  readonly subtitle: string;
  readonly intro: string;
  readonly mechanicsTitle: string;
  readonly mechanicsCountLabel: string;
  readonly mechanicsDescription: string;
}

export function getMapTacticsPresentation({ mapId, mapNameZh, hasTactics, mechanicsCount }: MapTacticsPresentationInput): MapTacticsPresentation {
  const hasMechanics = mechanicsCount > 0;
  const kind = hasTactics && hasMechanics ? 'dual' : hasTactics ? 'tactics-only' : 'mechanics-only';
  const title = kind === 'dual' ? `${mapNameZh}战术与专属机制` : kind === 'tactics-only' ? `${mapNameZh}战术库` : `${mapNameZh}文明专属机制`;
  const subtitle =
    kind === 'dual'
      ? '按文明查看本图专属机制、主流路线与奇招反制。'
      : kind === 'tactics-only'
        ? '按文明、战术层级与时代筛选本图的主流路线和针对性变招。'
        : '选择文明，查看本图的专属机制与适用条件。';
  const intro =
    kind === 'dual'
      ? `更多打法与反制见下方「${mapNameZh}战术与专属机制」，可按文明查看。`
      : kind === 'tactics-only'
        ? '更多打法与反制见下方战术库，可按文明查看。'
        : '下方收录本图的文明专属机制，可按文明查看。';
  const mechanicsDescription =
    mapId === 'arena'
      ? '选择文明，查看不挖金直城的黄金收支。'
      : mapId === 'arabia'
        ? '选择文明，查看开局资源、采集或升时代条件。'
        : mapId === 'nomad'
          ? '选择文明，查看开局定位、资源到账或建造条件。'
          : '选择文明，查看本图的专属机制与适用条件。';
  return {
    kind,
    title,
    subtitle,
    intro,
    mechanicsTitle: `${mapNameZh}文明专属机制`,
    mechanicsCountLabel: `${mechanicsCount} 项`,
    mechanicsDescription,
  };
}
