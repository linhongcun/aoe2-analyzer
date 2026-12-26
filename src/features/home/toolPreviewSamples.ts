/** 首页四张工具卡的纯静态可复核样例（零 React、零领域算法、零 JSON 导入）。 */

export type ToolPreviewKey = 'sandbox' | 'duel' | 'formations' | 'strategy' | 'production';

export interface PreviewEntityIcon {
  readonly kind: 'unit' | 'building';
  readonly entityId: number;
  readonly pic: number;
  readonly fallback: string;
}

export interface PreviewResourceWorker {
  readonly resource: 'food' | 'wood' | 'gold' | 'stone';
  readonly label: string;
  readonly workers: number;
  readonly fallback: string;
}

export interface SandboxPreviewSample {
  readonly key: 'sandbox';
  readonly condition: string;
  readonly arrivalLabel: string;
  readonly villagersLabel: string;
  readonly arrivalSec: number;
  readonly totalVillagers: number;
  readonly foodWorkers: number;
  readonly woodWorkers: number;
  readonly icons: readonly [PreviewEntityIcon, PreviewEntityIcon];
  readonly series: {
    readonly food: readonly number[];
    readonly wood: readonly number[];
    readonly total: readonly number[];
  };
}

export interface DuelSideSample {
  readonly icon: PreviewEntityIcon;
  readonly civ: string;
  readonly age: 1 | 2 | 3 | 4;
  readonly hp: number;
  readonly maxHp: number;
}

export interface DuelPreviewSample {
  readonly key: 'duel';
  readonly condition: string;
  readonly eventSec: number;
  readonly sampleSec: number;
  readonly left: DuelSideSample;
  readonly right: DuelSideSample;
}

export interface FormationUnitSample {
  readonly icon: PreviewEntityIcon;
  readonly name: string;
  readonly count: number;
}

export interface FormationsPreviewSample {
  readonly key: 'formations';
  readonly condition: string;
  readonly civ: string;
  readonly age: 1 | 2 | 3 | 4;
  readonly goldTier: 'balanced';
  readonly routeId: string;
  readonly totalCount: number;
  readonly units: readonly [FormationUnitSample, FormationUnitSample];
}

export interface ProductionPreviewSample {
  readonly key: 'production';
  readonly condition: string;
  readonly civ: string;
  readonly age: 1 | 2 | 3 | 4;
  readonly walk: number;
  readonly farm: number;
  readonly rows: readonly { readonly unitId: number; readonly buildingId: number; readonly count: number }[];
  readonly totalWorkers: number;
  readonly resources: readonly [PreviewResourceWorker, PreviewResourceWorker, PreviewResourceWorker, PreviewResourceWorker];
}

export interface StrategyPreviewSample {
  readonly key: 'strategy';
  readonly condition: string;
  readonly topics: readonly [string, string, ...string[]];
}

export interface ToolPreviewSamples {
  readonly sandbox: SandboxPreviewSample;
  readonly duel: DuelPreviewSample;
  readonly formations: FormationsPreviewSample;
  readonly strategy: StrategyPreviewSample;
  readonly production: ProductionPreviewSample;
}

/** 按游戏实体 pic 字段生成站内 WebP 相对路径；显式允许 pic=0，仅缺失或非法值返回 null。 */
export function previewIconPath(icon: Pick<PreviewEntityIcon, 'kind' | 'pic'> | null | undefined): string | null {
  if (!icon || typeof icon.pic !== 'number' || !Number.isInteger(icon.pic) || icon.pic < 0) return null;
  const folder = icon.kind === 'building' ? 'buildings' : 'units';
  return `${folder}/${icon.pic}.webp`;
}

export function previewResourcePath(resource: PreviewResourceWorker['resource']): string {
  return `stats/${resource}.webp`;
}

export const TOOL_PREVIEW_SAMPLES: ToolPreviewSamples = {
  sandbox: {
    key: 'sandbox',
    condition: '到达城堡 17:51 · 33 村民',
    arrivalLabel: '到达城堡 17:51',
    villagersLabel: '33 村民',
    arrivalSec: 1071.5,
    totalVillagers: 33,
    foodWorkers: 18,
    woodWorkers: 15,
    icons: [
      { kind: 'unit', entityId: 83, pic: 15, fallback: '民' },
      { kind: 'building', entityId: 70, pic: 34, fallback: '房' },
    ],
    series: {
      food: [2, 4, 6, 7, 9, 12, 13, 13, 15, 14, 14, 14, 17, 20, 18, 17, 18],
      wood: [0, 0, 2, 3, 3, 4, 6, 6, 7, 9, 9, 7, 9, 9, 14, 15, 15],
      total: [3, 5, 8, 11, 13, 16, 19, 21, 24, 25, 25, 26, 28, 31, 33, 33, 33],
    },
  },
  duel: {
    key: 'duel',
    condition: '近战接敌 · 0.5 秒',
    eventSec: 0.45,
    sampleSec: 0.5,
    left: {
      icon: { kind: 'unit', entityId: 569, pic: 2, fallback: '游' },
      civ: 'Franks',
      age: 4,
      hp: 155,
      maxHp: 192,
    },
    right: {
      icon: { kind: 'unit', entityId: 359, pic: 104, fallback: '戟' },
      civ: 'Japanese',
      age: 4,
      hp: 45,
      maxHp: 60,
    },
  },
  formations: {
    key: 'formations',
    condition: '法兰克 · 帝王稳态',
    civ: 'Franks',
    age: 4,
    goldTier: 'balanced',
    routeId: 'franks-paladin-skirmisher',
    totalCount: 88,
    units: [
      { icon: { kind: 'unit', entityId: 569, pic: 2, fallback: '游' }, name: '游侠', count: 44 },
      { icon: { kind: 'unit', entityId: 6, pic: 21, fallback: '矛' }, name: '精锐掷矛手', count: 44 },
    ],
  },
  strategy: {
    key: 'strategy',
    condition: '竞技场',
    topics: ['墙外圣物', '隔墙拍堡', '直帝'],
  },
  production: {
    key: 'production',
    condition: '持续生产村民和弩手',
    civ: 'Franks',
    age: 3,
    walk: 3,
    farm: 1,
    rows: [
      { unitId: 83, buildingId: 109, count: 1 },
      { unitId: 24, buildingId: 87, count: 1 },
    ],
    totalWorkers: 15,
    resources: [
      { resource: 'food', label: '食物', workers: 5, fallback: '食' },
      { resource: 'wood', label: '木材', workers: 4, fallback: '木' },
      { resource: 'gold', label: '黄金', workers: 6, fallback: '金' },
      { resource: 'stone', label: '石料', workers: 0, fallback: '石' },
    ],
  },
};

export function isToolPreviewKey(key: string): key is ToolPreviewKey {
  return key === 'sandbox' || key === 'duel' || key === 'formations' || key === 'strategy' || key === 'production';
}
