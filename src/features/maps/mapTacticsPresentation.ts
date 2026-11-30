/** Issue 1681：地图专题三态（战术+机制 / 纯战术 / 纯机制）展示文案唯一来源。 */
import { civByEn } from '../../data';
import type { MapCivMechanicMeta } from '../../data/mapTacticsIndex';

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

export function getPureSingleMechanic(hasTactics: boolean, mechanics: readonly MapCivMechanicMeta[]): MapCivMechanicMeta | null {
  return !hasTactics && mechanics.length === 1 ? (mechanics[0] ?? null) : null;
}

export function mechanicCivZh(mechanic: MapCivMechanicMeta): string {
  return civByEn(mechanic.civEn)?.zh ?? mechanic.civEn;
}

/** Issue 1685：地图目录专题徽标纯派生；无专题时返回空数组且不渲染节点。 */
export function getMapTopicBadges(input: { hasTactics: boolean; tacticsCount: number; mechanics: readonly MapCivMechanicMeta[] }): string[] {
  const mechanicsCount = input.mechanics.length;
  if (input.hasTactics && mechanicsCount > 0) return [`${input.tacticsCount} 战术 · ${mechanicsCount} 机制`];
  if (input.hasTactics) return [`${input.tacticsCount} 战术`];
  const single = getPureSingleMechanic(input.hasTactics, input.mechanics);
  if (single) return [`${mechanicCivZh(single)}专属机制`];
  if (mechanicsCount > 0) return [`${mechanicsCount} 项机制`];
  return [];
}

/** Issue 1685：详情标题直达按钮完整可见名；pure-single 使用文明中文名 + chipHint，无字段扩展。 */
export function getMapDetailJumpLabel(input: { hasTactics: boolean; tacticsCount: number; mechanics: readonly MapCivMechanicMeta[] }): string | null {
  const mechanicsCount = input.mechanics.length;
  if (input.hasTactics && mechanicsCount > 0) return `直达战术与机制（${input.tacticsCount} 条 · ${mechanicsCount} 项）`;
  if (input.hasTactics) return `直达战术库（${input.tacticsCount} 条）`;
  const single = getPureSingleMechanic(input.hasTactics, input.mechanics);
  if (single) return `直达文明机制（${mechanicCivZh(single)}：${single.chipHint}）`;
  if (mechanicsCount > 0) return `直达文明机制（${mechanicsCount} 项）`;
  return null;
}

export function getMapTacticsPresentation({ mapId, mapNameZh, hasTactics, mechanicsCount }: MapTacticsPresentationInput): MapTacticsPresentation {
  const hasMechanics = mechanicsCount > 0;
  const kind = hasTactics && hasMechanics ? 'dual' : hasTactics ? 'tactics-only' : 'mechanics-only';
  const title = kind === 'dual' ? `${mapNameZh}战术与专属机制` : kind === 'tactics-only' ? `${mapNameZh}战术库` : `${mapNameZh}文明专属机制`;
  const subtitle =
    kind === 'dual'
      ? '可按层级或时代筛选，选择文明后可切换攻防视角。'
      : kind === 'tactics-only'
        ? '可按层级或时代筛选，选择文明后可切换攻防视角。'
        : '可按层级或时代筛选，选择文明后可切换攻防视角。';
  const intro =
    kind === 'dual'
      ? '以上文明适合练习本图开局。'
      : kind === 'tactics-only'
        ? '以上文明适合练习本图开局。'
        : '以上文明适合练习本图开局。';
  const mechanicsDescription =
    mapId === 'arena'
      ? '比较不挖金直城时，各文明的黄金收入与支出。'
      : mapId === 'arabia'
        ? '比较各文明的开局资源、采集与升时代条件。'
        : mapId === 'nomad'
          ? '比较各文明的开局定位、资源到账与建造条件。'
          : '比较各文明在本图的专属机制与适用条件。';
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
