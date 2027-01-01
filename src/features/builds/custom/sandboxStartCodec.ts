/** 沙盘开局条件 URL 分享参数组（sv / sp / so_*）编解码、严格正则校验与 7 类坏链整组 Fail-Closed。 */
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
import { parseIntParam } from '../../../shared/utils/queryCodec';

export const SANDBOX_START_KEYS = Object.freeze(['sv', 'sp', 'so_tc', 'so_sc', 'so_v', 'so_f', 'so_w', 'so_g', 'so_s'] as const);

const PRESET_TO_CODE: Readonly<Record<StartConditionPresetId, string>> = {
  standard: 'std', medium: 'mid', high: 'high', zero: 'zero', nomad: 'nomad',
};
const CODE_TO_PRESET: Readonly<Record<string, StartConditionPresetId>> = {
  std: 'standard', mid: 'medium', high: 'high', zero: 'zero', nomad: 'nomad',
};
const OVERRIDE_KEY_SPECS: readonly (readonly [string, StartOverrideField, string])[] = [
  ['so_tc', 'townCenterCount', '城镇中心'], ['so_sc', 'scouts', '初始侦察'], ['so_v', 'villagers', '村民'],
  ['so_f', 'food', '食物'], ['so_w', 'wood', '木材'], ['so_g', 'gold', '黄金'], ['so_s', 'stone', '石料'],
];
const OVERRIDE_KEY_SET = new Set<string>(OVERRIDE_KEY_SPECS.map(([k]) => k));
const KEY_LABEL_ZH: Readonly<Record<string, string>> = {
  sv: '开局版本', sp: '开局档位', ...Object.fromEntries(OVERRIDE_KEY_SPECS.map(([k, , label]) => [k, label])),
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

export const isSandboxStartParamKey = (key: string): boolean => key === 'sv' || key === 'sp' || key.startsWith('so_');

const failStart = (error: OpeningDecodeError, opening: InitialSetupConfig = DEFAULT_INITIAL_SETUP_CONFIG): DecodedStartQueryGroup => ({
  opening, error, hasStartGroup: true,
});

export function decodeStartQueryGroup(sp: URLSearchParams, effectiveMapId: string | null): DecodedStartQueryGroup {
  const startKeysInUrl = [...new Set([...sp.keys()].filter(isSandboxStartParamKey))];
  if (startKeysInUrl.length === 0) {
    return {
      opening: effectiveMapId === 'nomad' ? { version: START_CONFIG_SCHEMA_VERSION, preset: 'nomad', overrides: {} } : DEFAULT_INITIAL_SETUP_CONFIG,
      error: null,
      hasStartGroup: false,
    };
  }
  for (const key of startKeysInUrl) {
    if (sp.getAll(key).length > 1) {
      const label = (Object.hasOwn(KEY_LABEL_ZH, key) ? KEY_LABEL_ZH[key] : undefined) ?? key;
      return failStart({ code: 'duplicate_key', fieldLabelZh: label, messageZh: `链接里的${label}出现了两次。` });
    }
  }
  for (const key of startKeysInUrl) {
    if (key.startsWith('so_') && !OVERRIDE_KEY_SET.has(key)) {
      return failStart({ code: 'unknown_override_key', fieldLabelZh: key, messageZh: `链接里的${key}无效。` });
    }
  }
  const rawSv = sp.get('sv'), rawSp = sp.get('sp');
  if (!rawSv || !rawSp) return failStart({ code: 'missing_version_or_preset', messageZh: '链接缺少开局版本或档位。' });
  const preset = Object.hasOwn(CODE_TO_PRESET, rawSp) ? CODE_TO_PRESET[rawSp] : undefined;
  if (rawSv !== String(START_CONFIG_SCHEMA_VERSION) || !preset) {
    return failStart({ code: 'unknown_version_or_preset', messageZh: '无法识别链接中的开局版本或档位。' });
  }

  const overrides: Record<string, number> = {};
  for (const [key, field, label] of OVERRIDE_KEY_SPECS) {
    if (!sp.has(key)) continue;
    const raw = sp.get(key) ?? '';
    const bounds = START_FIELD_BOUNDS[field];
    const val = STRICT_NON_NEG_INT_RE.test(raw) ? parseIntParam(raw, bounds.min, bounds.max, -1) : -1;
    if (val < 0) return failStart({ code: 'invalid_override_value', fieldLabelZh: label, messageZh: `链接里的${label}无效。` });
    overrides[field] = val;
  }

  const opening: InitialSetupConfig = { version: START_CONFIG_SCHEMA_VERSION, preset, overrides: overrides as CustomStartOverrides };
  const tcEff = opening.overrides.townCenterCount ?? (preset === 'nomad' ? 0 : 1);
  if (effectiveMapId === 'nomad') {
    const vilsEff = opening.overrides.villagers ?? 3;
    const scoutsEff = opening.overrides.scouts ?? (preset === 'nomad' ? 0 : 1);
    if (preset !== 'nomad' || tcEff !== 0 || vilsEff !== 3 || scoutsEff !== 0) {
      return failStart({ code: 'map_conflict', conflictKind: 'nomad_requires_3v_0s_0tc', mapId: 'nomad', messageZh: '标准游牧需要 3 名散民、0 斥候、无城镇中心。' }, opening);
    }
  } else if (effectiveMapId !== null && (preset === 'nomad' || tcEff === 0)) {
    return failStart({ code: 'map_conflict', conflictKind: 'map_requires_tc', mapId: effectiveMapId, messageZh: '这张地图需要 1 座城镇中心。可换通用地图继续用无城起点。' }, opening);
  }
  return { opening, error: null, hasStartGroup: true };
}

/** 按固定键序编码开局组；显式标准无覆盖时完整省略，保持旧 v=1 链逐字节一致。 */
export function encodeStartQueryGroup(sp: URLSearchParams, opening: InitialSetupConfig): void {
  if (isDefaultStandardOpening(opening)) return;
  sp.set('sv', String(opening.version));
  sp.set('sp', Object.hasOwn(PRESET_TO_CODE, opening.preset) ? PRESET_TO_CODE[opening.preset] : PRESET_TO_CODE.standard);
  for (const [key, field] of OVERRIDE_KEY_SPECS) {
    const v = opening.overrides[field];
    if (v !== undefined) sp.set(key, String(v));
  }
}
