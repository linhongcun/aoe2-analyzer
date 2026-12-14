/**
 * 沙盘开局条件交互状态流：草稿字符串、IME 组字保护、严格校验、切档/游牧确认弹窗与恢复入口。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { civByEn } from '../../../data';
import {
  DEFAULT_INITIAL_SETUP_CONFIG,
  listOverriddenFields,
  START_CONFIG_SCHEMA_VERSION,
  START_FIELD_BOUNDS,
  START_PRESET_META_BY_ID,
  STRICT_NON_NEG_INT_RE,
  type CustomStartOverrides,
  type InitialSetupConfig,
  type ResolvedOpeningState,
  type StartConditionPresetId,
  type StartOverrideField,
} from '../../../domain/sandboxStartConfig';
import { customBuildConfigKey, type CustomBuildDraft } from './customBuildCodec';
import { OVERRIDE_FIELD_LABEL_ZH } from './sandboxStartState';

export type NumericStartField = Exclude<StartOverrideField, 'townCenterCount'>;

export const NUMERIC_START_FIELDS: readonly NumericStartField[] = [
  'scouts',
  'villagers',
  'food',
  'wood',
  'gold',
  'stone',
] as const;

export interface PendingStartSwitch {
  readonly titleZh: string;
  readonly targetLineZh: string;
  readonly keepNoteZh: string;
  readonly replacedDetailsZh: readonly string[];
  readonly confirmLabelZh: string;
  readonly triggerEl: HTMLElement | null;
  readonly apply: () => void;
}

const FIELD_ERR_ZH: Readonly<Record<NumericStartField, string>> = {
  villagers: '请填 1–10 的整数',
  scouts: '请填 0–3 的整数',
  food: '请填 0–3000 的整数',
  wood: '请填 0–3000 的整数',
  gold: '请填 0–3000 的整数',
  stone: '请填 0–3000 的整数',
};

function validateNumericRaw(field: NumericStartField, raw: string): { ok: true; value: number } | { ok: false; error: string } {
  if (!STRICT_NON_NEG_INT_RE.test(raw)) return { ok: false, error: FIELD_ERR_ZH[field] };
  const n = Number(raw);
  const b = START_FIELD_BOUNDS[field];
  if (!Number.isSafeInteger(n) || n < b.min || n > b.max) return { ok: false, error: FIELD_ERR_ZH[field] };
  return { ok: true, value: n };
}

function baselineValueOf(opening: ResolvedOpeningState, field: NumericStartField): number {
  if (field === 'scouts') return opening.civBaseline.scouts;
  if (field === 'villagers') return opening.civBaseline.villagers;
  return Math.round(opening.civBaseline.stock[field]);
}

export function effectiveNumericValueOf(opening: ResolvedOpeningState, field: NumericStartField): number {
  if (field === 'scouts') return opening.scouts;
  if (field === 'villagers') return opening.villagers;
  return Math.round(opening.stock[field]);
}

export function useSandboxStartFlow(params: {
  readonly draft: CustomBuildDraft;
  readonly opening: ResolvedOpeningState;
  readonly updateDraft: (
    fn: (d: CustomBuildDraft) => CustomBuildDraft,
    opts?: { autosolve?: boolean; message?: string; debounceMs?: number },
  ) => void;
  readonly syncMapInUrl?: (mapId: string | null) => void;
  readonly clearMapRequestError?: () => void;
  readonly clearOpeningDecodeError: () => void;
  readonly externalSyncSeq?: number;
  readonly guardIntent?: (apply: () => void) => void;
}) {
  const { draft, opening, updateDraft, syncMapInUrl, clearMapRequestError, clearOpeningDecodeError, externalSyncSeq, guardIntent } = params;
  const [rawDraft, setRawDraft] = useState<Partial<Record<NumericStartField, string>>>({});
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<NumericStartField, string>>>({});
  const [pendingSwitch, setPendingSwitch] = useState<PendingStartSwitch | null>(null);
  const composingRef = useRef<Partial<Record<NumericStartField, boolean>>>({});

  const errorFields = useMemo(
    () => NUMERIC_START_FIELDS.filter((f) => Boolean(fieldErrors[f])),
    [fieldErrors],
  );
  const hasDraftErrors = errorFields.length > 0;
  const firstErrorField = errorFields[0] ?? null;

  const clearLocalDrafts = useCallback(() => {
    setRawDraft({});
    setFieldErrors({});
    setPendingSwitch(null);
    composingRef.current = {};
  }, []);

  const clearNumericFieldDraft = useCallback((field: NumericStartField) => {
    setRawDraft((prev) => {
      if (prev[field] === undefined) return prev;
      const copy = { ...prev };
      delete copy[field];
      return copy;
    });
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const copy = { ...prev };
      delete copy[field];
      return copy;
    });
  }, []);

  const lastExternalSyncSeq = useRef(externalSyncSeq ?? 0);
  useEffect(() => {
    const nextSeq = externalSyncSeq ?? 0;
    if (nextSeq === lastExternalSyncSeq.current) return;
    lastExternalSyncSeq.current = nextSeq;
    clearLocalDrafts();
  }, [externalSyncSeq, clearLocalDrafts]);

  const applyOpeningMutation = useCallback(
    (mutate: (prev: CustomBuildDraft) => CustomBuildDraft, message?: string, nextMapId?: string | null, localApply?: () => void) => {
      const apply = () => {
        localApply?.();
        clearOpeningDecodeError();
        if (nextMapId !== undefined && clearMapRequestError) clearMapRequestError();
        updateDraft(mutate, { message });
        if (nextMapId !== undefined && syncMapInUrl) syncMapInUrl(nextMapId);
      };
      const changesConfig = customBuildConfigKey(mutate(draft)) !== customBuildConfigKey(draft);
      if (changesConfig && guardIntent) guardIntent(apply);
      else apply();
    },
    [draft, guardIntent, clearOpeningDecodeError, clearMapRequestError, updateDraft, syncMapInUrl],
  );

  const commitFieldValue = useCallback(
    (field: StartOverrideField, value: number, localApply?: () => void) => {
      const baseVal =
        field === 'townCenterCount'
          ? opening.civBaseline.townCenterCount
          : baselineValueOf(opening, field);
      applyOpeningMutation((d) => {
        const nextOv: Record<string, number | undefined> = { ...d.opening.overrides };
        if (value === baseVal) delete nextOv[field];
        else nextOv[field] = value;
        return {
          ...d,
          opening: {
            version: START_CONFIG_SCHEMA_VERSION,
            preset: d.opening.preset,
            overrides: nextOv as CustomStartOverrides,
          },
        };
      }, undefined, undefined, localApply);
    },
    [opening, applyOpeningMutation],
  );

  const handleToggleTc = useCallback(
    (nextTc: 0 | 1) => {
      commitFieldValue('townCenterCount', nextTc);
    },
    [commitFieldValue],
  );

  const handleNumericChange = useCallback(
    (field: NumericStartField, raw: string) => {
      if (composingRef.current[field]) {
        setRawDraft((prev) => ({ ...prev, [field]: raw }));
        return;
      }
      const checked = validateNumericRaw(field, raw);
      if (!checked.ok) {
        const applyInvalidDraft = () => {
          setRawDraft((prev) => ({ ...prev, [field]: raw }));
          setFieldErrors((prev) => ({ ...prev, [field]: checked.error }));
        };
        if (guardIntent) guardIntent(applyInvalidDraft);
        else applyInvalidDraft();
        return;
      }
      commitFieldValue(field, checked.value, () => clearNumericFieldDraft(field));
    },
    [commitFieldValue, clearNumericFieldDraft, guardIntent],
  );

  const handleCompositionStart = useCallback((field: NumericStartField) => {
    composingRef.current[field] = true;
  }, []);

  const handleCompositionEnd = useCallback(
    (field: NumericStartField, raw: string) => {
      composingRef.current[field] = false;
      handleNumericChange(field, raw);
    },
    [handleNumericChange],
  );

  const handleStep = useCallback(
    (field: NumericStartField, delta: number) => {
      if (fieldErrors[field]) return;
      const b = START_FIELD_BOUNDS[field];
      const cur = effectiveNumericValueOf(opening, field);
      const next = Math.max(b.min, Math.min(b.max, cur + delta));
      commitFieldValue(field, next, () => clearNumericFieldDraft(field));
    },
    [fieldErrors, opening, commitFieldValue, clearNumericFieldDraft],
  );

  const handleResetField = useCallback(
    (field: StartOverrideField, focusBack?: () => void) => {
      const localApply = () => {
        if (field !== 'townCenterCount') clearNumericFieldDraft(field);
        if (focusBack) requestAnimationFrame(focusBack);
      };
      applyOpeningMutation((d) => {
        const nextOv: Record<string, number | undefined> = { ...d.opening.overrides };
        delete nextOv[field];
        return {
          ...d,
          opening: {
            version: START_CONFIG_SCHEMA_VERSION,
            preset: d.opening.preset,
            overrides: nextOv as CustomStartOverrides,
          },
        };
      }, `已还原${OVERRIDE_FIELD_LABEL_ZH[field]}，目标未变。`, undefined, localApply);
    },
    [applyOpeningMutation, clearNumericFieldDraft],
  );

  const handleResetPreset = useCallback(
    (focusBack?: () => void) => {
      const civZh = civByEn(draft.civ)?.zh ?? '通用文明';
      const label = START_PRESET_META_BY_ID[draft.opening.preset].labelZh;
      const localApply = () => {
        clearLocalDrafts();
        if (focusBack) requestAnimationFrame(focusBack);
      };
      applyOpeningMutation(
        (d) => ({
          ...d,
          opening: { version: START_CONFIG_SCHEMA_VERSION, preset: d.opening.preset, overrides: {} },
        }),
        `已恢复${civZh}的${label}，目标未变。`,
        undefined,
        localApply,
      );
    },
    [draft.civ, draft.opening.preset, clearLocalDrafts, applyOpeningMutation],
  );

  const selectPresetImmediate = useCallback(
    (preset: StartConditionPresetId) => {
      const prevCount = listOverriddenFields(draft.opening.overrides).length;
      const meta = START_PRESET_META_BY_ID[preset];
      const nextMapId = preset === 'nomad' ? 'nomad' : draft.mapId === 'nomad' ? null : draft.mapId;
      const nextOpening: InitialSetupConfig = { version: START_CONFIG_SCHEMA_VERSION, preset, overrides: {} };
      const msg =
        prevCount > 0 ? `已清除 ${prevCount} 项手改值，目标未变。` : `已切换至${meta.labelZh}，目标未变。`;
      applyOpeningMutation(
        (d) => ({
          ...d,
          mapId: nextMapId,
          tier: nextMapId === null || nextMapId === 'nomad' ? 'typical' : d.tier,
          herd: nextMapId === null || nextMapId === 'nomad' ? 'sheep' : d.herd,
          opening: nextOpening,
        }),
        msg,
        nextMapId,
        clearLocalDrafts,
      );
    },
    [draft.opening.overrides, draft.mapId, clearLocalDrafts, applyOpeningMutation],
  );

  const handleSelectPreset = useCallback(
    (preset: StartConditionPresetId, triggerEl: HTMLElement | null) => {
      const currentPreset = draft.opening.preset;
      const isEnteringNomad = preset === 'nomad' && (currentPreset !== 'nomad' || draft.mapId !== 'nomad');
      const isLeavingNomad = (currentPreset === 'nomad' || draft.mapId === 'nomad') && preset !== 'nomad';
      if (isEnteringNomad || isLeavingNomad) {
        const meta = START_PRESET_META_BY_ID[preset];
        const prevOv = listOverriddenFields(draft.opening.overrides);
        const replacedDetails: string[] = [];
        if (isEnteringNomad) {
          replacedDetails.push('城镇中心：无（0 座）、初始侦察：0 个、村民：3 名散民');
          replacedDetails.push('起始库存按当前文明标准加首城建造费补给');
        } else {
          replacedDetails.push(`城镇中心：有 1 座、初始侦察：1 个、起始库存切换为${meta.labelZh}`);
        }
        if (prevOv.length > 0) {
          replacedDetails.push(`将清除 ${prevOv.length} 项手改标记（${prevOv.map((f) => OVERRIDE_FIELD_LABEL_ZH[f]).join('、')}）`);
        }
        setPendingSwitch({
          titleZh: isEnteringNomad ? '改用标准游牧？' : '更换开局条件？',
          targetLineZh: `地图改为${isEnteringNomad ? '标准游牧 1v1' : '通用标准陆图'}，采用${meta.labelZh}。`,
          keepNoteZh: prevOv.length > 0 ? '保留文明和目标。本次会清除手改标记。' : '保留文明和目标。',
          replacedDetailsZh: replacedDetails,
          confirmLabelZh: isEnteringNomad ? '采用游牧起点' : '确认更换',
          triggerEl,
          apply: () => selectPresetImmediate(preset),
        });
        return;
      }
      selectPresetImmediate(preset);
    },
    [draft.opening.preset, draft.opening.overrides, draft.mapId, selectPresetImmediate],
  );

  const handleRecoverGenericStandard = useCallback(
    (confirmFirst = false, triggerEl: HTMLElement | null = null) => {
      const run = () => {
        const civZh = civByEn(draft.civ)?.zh ?? '通用文明';
        applyOpeningMutation(
          (d) => ({
            ...d,
            mapId: null,
            tier: 'typical',
            herd: 'sheep',
            opening: DEFAULT_INITIAL_SETUP_CONFIG,
          }),
          `已恢复${civZh}的标准开局，目标未变。`,
          null,
          clearLocalDrafts,
        );
      };
      if (confirmFirst) {
        setPendingSwitch({
          titleZh: '更换开局条件？',
          targetLineZh: '地图改为通用标准陆图，采用标准开局。',
          keepNoteZh: '保留文明和目标。本次会清除手改标记。',
          replacedDetailsZh: ['城镇中心：有 1 座、初始侦察与村民按当前文明标准恢复', '起始库存恢复标准开局'],
          confirmLabelZh: '确认更换',
          triggerEl,
          apply: run,
        });
        return;
      }
      run();
    },
    [draft.civ, clearLocalDrafts, applyOpeningMutation],
  );

  const handleConvertToGenericKeepingOverrides = useCallback(
    (triggerEl: HTMLElement | null = null) => {
      const nextPreset: StartConditionPresetId = draft.opening.preset === 'nomad' ? 'standard' : draft.opening.preset;
      const meta = START_PRESET_META_BY_ID[nextPreset];
      setPendingSwitch({
        titleZh: '更换开局条件？',
        targetLineZh: `地图改为通用标准陆图，采用${meta.labelZh}（保留手改值）。`,
        keepNoteZh: '保留文明和目标。手改值不变。',
        replacedDetailsZh: ['清理专用地图与档位参数，未手改项按通用标准陆图重取', '已手改字段（含 0 与无城镇中心）原样保留'],
        confirmLabelZh: '转通用地图',
        triggerEl,
        apply: () => {
          applyOpeningMutation(
            (d) => ({
              ...d,
              mapId: null,
              tier: 'typical',
              herd: 'sheep',
              opening: {
                version: START_CONFIG_SCHEMA_VERSION,
                preset: d.opening.preset === 'nomad' ? 'standard' : d.opening.preset,
                overrides: { ...d.opening.overrides },
              },
            }),
            `已保留 ${listOverriddenFields(draft.opening.overrides).length} 项手改值。`,
            null,
          );
        },
      });
    },
    [draft.opening.preset, draft.opening.overrides, applyOpeningMutation],
  );

  const confirmSwitch = useCallback(() => {
    if (!pendingSwitch) return;
    const action = pendingSwitch.apply;
    const triggerEl = pendingSwitch.triggerEl;
    setPendingSwitch(null);
    if (triggerEl?.isConnected) triggerEl.focus({ preventScroll: true });
    action();
  }, [pendingSwitch]);

  const cancelSwitch = useCallback(() => {
    const el = pendingSwitch?.triggerEl;
    setPendingSwitch(null);
    if (el && el.isConnected) requestAnimationFrame(() => el.focus({ preventScroll: true }));
  }, [pendingSwitch]);

  const focusField = useCallback((field: StartOverrideField) => {
    const id = field === 'townCenterCount' ? 'cbo-start-tc-1' : `cbo-start-input-${field}`;
    requestAnimationFrame(() => {
      const el = document.getElementById(id);
      el?.scrollIntoView({ block: 'center' });
      el?.focus({ preventScroll: true });
    });
  }, []);

  const requestSwitchConfirm = useCallback((pending: PendingStartSwitch) => {
    setPendingSwitch(pending);
  }, []);

  const handleViewFranksNomadExample = useCallback(
    (triggerEl: HTMLElement | null = null) => {
      setPendingSwitch({
        titleZh: '查看法兰克游牧算例？',
        targetLineZh: '文明改为法兰克，地图保持标准游牧 1v1，采用游牧开局中档。',
        keepNoteZh: '确认后将替换当前文明与起始库存覆盖。',
        replacedDetailsZh: ['文明：切换为法兰克', '起点：3 名散民、0 斥候、无城、200/475/100/300'],
        confirmLabelZh: '查看法兰克算例',
        triggerEl,
        apply: () => {
          applyOpeningMutation(
            (d) => ({
              ...d,
              civ: 'Franks',
              mapId: 'nomad',
              tier: 'typical',
              herd: 'sheep',
              opening: { version: START_CONFIG_SCHEMA_VERSION, preset: 'nomad', overrides: {} },
            }),
            '已切换至法兰克标准游牧 1v1 算例，请确认后生成。',
            'nomad',
            clearLocalDrafts,
          );
        },
      });
    },
    [clearLocalDrafts, applyOpeningMutation],
  );

  return {
    rawDraft,
    fieldErrors,
    errorFields,
    hasDraftErrors,
    firstErrorField,
    pendingSwitch,
    requestSwitchConfirm,
    handleViewFranksNomadExample,
    handleSelectPreset,
    handleToggleTc,
    handleNumericChange,
    handleCompositionStart,
    handleCompositionEnd,
    handleStep,
    handleResetField,
    handleResetPreset,
    handleRecoverGenericStandard,
    handleConvertToGenericKeepingOverrides,
    confirmSwitch,
    cancelSwitch,
    focusField,
    clearLocalDrafts,
  };
}
