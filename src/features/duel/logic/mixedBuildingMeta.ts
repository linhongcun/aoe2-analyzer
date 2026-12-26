/** 零依赖混编防御建筑部署位次展示常量（切断默认 1v1 Duel 对 garrisonGeneral 的静态依赖，issue 2624）。 */
import type { MixedBuildingPlacement } from '../../../domain/mixedDuelParams';

export const BUILDING_PLACEMENT_META: Readonly<Record<MixedBuildingPlacement, { label: string; desc: string }>> = {
  front: { label: '阵前抗伤', desc: '位于野战兵前方，优先承伤吸引火力' },
  middle: { label: '居中护兵', desc: '与野战兵并排交错，兼顾抗伤与掩护' },
  rear: { label: '阵后火力', desc: '位于野战兵后方，由前排挡拆持续输出' },
};
