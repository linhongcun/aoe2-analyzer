/**
 * 沙盘开局条件 URL 分享参数组（sv / sp / so_*）编解码、严格正则校验与 7 类坏链整组 Fail-Closed。
 * 不复用 tc/b_tc 透传键或旧案例键；显式标准无覆盖自动规范化回旧 v=1 链。
 */
import {
  DEFAULT_INITIAL_SETUP_CONFIG,
  isDefaultStandardOpening,
  START_CONFIG_SCHEMA_VERSION,
  START_FIELD_BOUNDS,
  STRICT_NON_NEG_INT_RE,
  type CustomStartOverrides,
  type InitialSetupConfig,
  type StartConditionPresetId,
  type StartOverrideField,
} from '../../../domain/sandboxStartConfig';

export const SANDBOX_START_KEYS = Object.freeze([
  'sv',
  'sp',
  'so_tc',
  'so_sc',
  'so_v',
  'so_f',
  'so_w',
  'so_g',
  'so_s',
] as const);

const PRESET_TO_CODE: Readonly<Record<StartConditionPresetId, string>> = {
  standard: 'std',
  medium: 'mid',
  high: 'high',
  zero: 'zero',
  nomad: 'nomad',
};

const CODE_TO_PRESET: Readonly<Record<string, StartConditionPresetId>> = {
  std: 'standard',
  mid: 'medium',
  high: 'high',
  zero: 'zero',
  nomad: 'nomad',
};

const OVERRIDE_KEY_SPECS: readonly (readonly [string, StartOverrideField, string])[] = [
  ['so_tc', 'townCenterCount', '城镇中心'],
  ['so_sc', 'scouts', '初始侦察'],
  ['so_v', 'villagers', '村民'],
  ['so_f', 'food', '食物'],
  ['so_w', 'wood', '木材'],
  ['so_g', 'gold', '黄金'],
  ['so_s', 'stone', '石料'],
];

const OVERRIDE_KEY_MAP = new Map<string, readonly [StartOverrideField, string]>(
  OVERRIDE_KEY_SPECS.map(([k, field, label]) => [k, [field, label] as const]),
);

const KEY_LABEL_ZH: Readonly<Record<string, string>> = {
  sv: '开局版本',
  sp: '开局档位',
  ...Object.fromEntries(OVERRIDE_KEY_SPECS.map(([k, , label]) => [k, label])),
};

export interface OpeningDecodeError {
  readonly code:
    | 'missing_version_or_preset'
    | 'unknown_version_or_preset'
    | 'duplicate_key'
    | 'unknown_override_key'
    | 'invalid_override_value'
    | 'map_conflict';
  readonly messageZh: string;
  readonly fieldLabelZh?: string;
  readonly conflictKind?: 'map_requires_tc' | 'nomad_requires_3v_0s_0tc';
  readonly mapId?: string | null;
}

export interface DecodedStartQueryGroup {
  readonly opening: InitialSetupConfig;
  readonly error: OpeningDecodeError | null;
  readonly hasStartGroup: boolean;
}

export function isSandboxStartParamKey(key: string): boolean {
  return key === 'sv' || key === 'sp' || key.startsWith('so_');
}

export function decodeStartQueryGroup(sp: URLSearchParams, effectiveMapId: string | null): DecodedStartQueryGroup {
  const seenKeys = new Set<string>();
  const startKeysInUrl: string[] = [];
  for (const [k] of sp.entries()) {
    if (isSandboxStartParamKey(k) && !seenKeys.has(k)) {
      seenKeys.add(k);
      startKeysInUrl.push(k);
    }
  }

  if (startKeysInUrl.length === 0) {
    if (effectiveMapId === 'nomad') {
      return {
        opening: { version: START_CONFIG_SCHEMA_VERSION, preset: 'nomad', overrides: {} },
        error: null,
        hasStartGroup: false,
      };
    }
    return { opening: DEFAULT_INITIAL_SETUP_CONFIG, error: null, hasStartGroup: false };
  }

  // 1) 重复字段检查（含 sv / sp / so_*）
  for (const key of startKeysInUrl) {
    if (sp.getAll(key).length > 1) {
      const label = KEY_LABEL_ZH[key] ?? key;
      return {
        opening: DEFAULT_INITIAL_SETUP_CONFIG,
        error: { code: 'duplicate_key', fieldLabelZh: label, messageZh: `链接里的${label}出现了两次。` },
        hasStartGroup: true,
      };
    }
  }

  // 2) 未知组内字段（任意 so_* 不在 7 键白名单）
  for (const key of startKeysInUrl) {
    if (key.startsWith('so_') && !OVERRIDE_KEY_MAP.has(key)) {
      return {
        opening: DEFAULT_INITIAL_SETUP_CONFIG,
        error: { code: 'unknown_override_key', fieldLabelZh: key, messageZh: `链接里的${key}无效。` },
        hasStartGroup: true,
      };
    }
  }

  // 3) 缺版本或缺档位
  const rawSv = sp.get('sv');
  const rawSp = sp.get('sp');
  if (rawSv === null || rawSp === null || rawSv === '' || rawSp === '') {
    return {
      opening: DEFAULT_INITIAL_SETUP_CONFIG,
      error: { code: 'missing_version_or_preset', messageZh: '链接缺少开局版本或档位。' },
      hasStartGroup: true,
    };
  }

  // 4) 版本或档位不识别
  const preset = CODE_TO_PRESET[rawSp];
  if (rawSv !== String(START_CONFIG_SCHEMA_VERSION) || !preset) {
    return {
      opening: DEFAULT_INITIAL_SETUP_CONFIG,
      error: { code: 'unknown_version_or_preset', messageZh: '无法识别链接中的开局版本或档位。' },
      hasStartGroup: true,
    };
  }

  // 5) 严格非负整数与边界校验（拒空串、前导零、负号、小数、科学计数法、越界）
  const overrides: Record<string, number> = {};
  for (const [key, field, label] of OVERRIDE_KEY_SPECS) {
    if (!sp.has(key)) continue;
    const raw = sp.get(key) ?? '';
    if (!STRICT_NON_NEG_INT_RE.test(raw)) {
      return {
        opening: DEFAULT_INITIAL_SETUP_CONFIG,
        error: { code: 'invalid_override_value', fieldLabelZh: label, messageZh: `链接里的${label}无效。` },
        hasStartGroup: true,
      };
    }
    const val = Number(raw);
    const bounds = START_FIELD_BOUNDS[field];
    if (!Number.isSafeInteger(val) || val < bounds.min || val > bounds.max) {
      return {
        opening: DEFAULT_INITIAL_SETUP_CONFIG,
        error: { code: 'invalid_override_value', fieldLabelZh: label, messageZh: `链接里的${label}无效。` },
        hasStartGroup: true,
      };
    }
    overrides[field] = val;
  }

  const opening: InitialSetupConfig = {
    version: START_CONFIG_SCHEMA_VERSION,
    preset,
    overrides: overrides as CustomStartOverrides,
  };

  // 6) 地图与开局条件冲突（保留原请求供用户一键转通用或恢复本档，但阻止自动重放）
  if (effectiveMapId === 'nomad') {
    const tcEff = opening.overrides.townCenterCount ?? (preset === 'nomad' ? 0 : 1);
    const vilsEff = opening.overrides.villagers ?? 3;
    const scoutsEff = opening.overrides.scouts ?? (preset === 'nomad' ? 0 : 1);
    if (preset !== 'nomad' || tcEff !== 0 || vilsEff !== 3 || scoutsEff !== 0) {
      return {
        opening,
        error: {
          code: 'map_conflict',
          conflictKind: 'nomad_requires_3v_0s_0tc',
          mapId: 'nomad',
          messageZh: '标准游牧需要 3 名散民、0 斥候、无城镇中心。',
        },
        hasStartGroup: true,
      };
    }
  } else if (effectiveMapId !== null) {
    const tcEff = opening.overrides.townCenterCount ?? (preset === 'nomad' ? 0 : 1);
    if (preset === 'nomad' || tcEff === 0) {
      return {
        opening,
        error: {
          code: 'map_conflict',
          conflictKind: 'map_requires_tc',
          mapId: effectiveMapId,
          messageZh: '这张地图需要 1 座城镇中心。可换通用地图继续用无城起点。',
        },
        hasStartGroup: true,
      };
    }
  }

  return { opening, error: null, hasStartGroup: true };
}

/** 按固定键序编码开局组；显式标准无覆盖时完整省略，保持旧 v=1 链逐字节一致。 */
export function encodeStartQueryGroup(sp: URLSearchParams, opening: InitialSetupConfig): void {
  if (isDefaultStandardOpening(opening)) return;
  sp.set('sv', String(opening.version));
  sp.set('sp', PRESET_TO_CODE[opening.preset]);
  for (const [key, field] of OVERRIDE_KEY_SPECS) {
    const v = opening.overrides[field];
    if (v !== undefined) sp.set(key, String(v));
  }
}
