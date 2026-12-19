/** 沙盘「1 初始情况」可编辑开局条件区：五档开局、来源展开、起始单位与库存步进、错误与恢复提示。 */
import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import type { Core } from '../../../data';
import { START_FIELD_BOUNDS, START_PRESET_METAS, type ResolvedOpeningState, type StartConditionPresetId } from '../../../domain/sandboxStartConfig';
import { BuildingIcon, StatIcon, UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { radioKeyboard } from '../../../shared/ui/radioKeyboard';
import type { CustomBuildDraft, OpeningDecodeError } from './customBuildCodec';
import { naturalFoodConfigFromDraft } from './plannerAdapter';
import { SandboxStartFieldInput } from './SandboxStartFieldInput';
import { buildOpeningSourceViewModel, formatNonZeroStockParts, OVERRIDE_FIELD_LABEL_ZH } from './sandboxStartState';
import { RES_META, SandboxNoticeBox } from './sandboxUiParts';
import type { useSandboxStartFlow } from './useSandboxStartFlow';

type StartFlow = ReturnType<typeof useSandboxStartFlow>;

export function SandboxStartEditor({
  draft,
  opening,
  openingDecodeError,
  core,
  flow,
  suppressAlert = false,
  onAdoptNomadStart,
  onGoAutoHouses,
}: {
  readonly draft: CustomBuildDraft;
  readonly opening: ResolvedOpeningState;
  readonly openingDecodeError: OpeningDecodeError | null;
  readonly core: Core;
  readonly flow: StartFlow;
  readonly suppressAlert?: boolean;
  readonly onAdoptNomadStart?: () => void;
  readonly onGoAutoHouses?: () => void;
}) {
  const [sourceOpen, setSourceOpen] = useState(false);
  const presetRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const sourceVm = useMemo(() => buildOpeningSourceViewModel(opening), [opening]);
  const food = useMemo(() => naturalFoodConfigFromDraft(draft), [draft]);
  const tcBuilding = core.buildingById[109];
  const villagerUnit = core.unitById[83];
  const scoutUnit = opening.scoutUnitId !== null ? core.unitById[opening.scoutUnitId] : undefined;
  const tcOverridden = draft.opening.overrides.townCenterCount !== undefined;
  const baselineTcZh = opening.civBaseline.townCenterCount === 1 ? '有城' : '无城';
  const allZeroStock = RES_META.every((r) => opening.stock[r.key] === 0);
  const firstTcCostText = formatNonZeroStockParts(opening.firstTcEffectiveCost);
  const alertRole = suppressAlert ? 'status' : 'alert';

  const onPresetKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    const last = START_PRESET_METAS.length - 1;
    const nextIdx =
      e.key === 'ArrowRight' || e.key === 'ArrowDown' ? (idx === last ? 0 : idx + 1)
        : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? (idx === 0 ? last : idx - 1)
          : e.key === 'Home' ? 0 : e.key === 'End' ? last : -1;
    if (nextIdx >= 0) {
      e.preventDefault();
      presetRefs.current[START_PRESET_METAS[nextIdx]!.id]?.focus();
    }
  };
  const focusCurrentPreset = () => presetRefs.current[draft.opening.preset]?.focus({ preventScroll: true });
  const popBadgeText = flow.hasDraftErrors ? '人口待修正' : opening.popCap === 0 ? `人口 ${opening.popUsed} · 暂无住房` : `人口 ${opening.popUsed} / ${opening.popCap}`;
  const errorFieldNames = flow.errorFields.map((f) => OVERRIDE_FIELD_LABEL_ZH[f]).join('、');
  const showDecodeBanner = openingDecodeError !== null && openingDecodeError.code !== 'map_conflict';
  const fieldHandlers = {
    onChange: flow.handleNumericChange,
    onCompositionStart: flow.handleCompositionStart,
    onCompositionEnd: flow.handleCompositionEnd,
    onStep: flow.handleStep,
    onReset: flow.handleResetField,
  };

  return (
    <div className="cbo-start-editor" data-testid="cbo-start-editor">
      <div className="cbo-start-block">
        <div className="cbo-start-subhead">
          <h4>开局条件</h4>
          {opening.isCustomized && (
            <button type="button" className="cbo-start-restore-preset nw" data-testid="cbo-start-reset-preset" onClick={() => flow.handleResetPreset(focusCurrentPreset)}>
              <Icon name="rotate-ccw" /> 恢复本档
            </button>
          )}
        </div>

        <div className="cbo-preset-grid" role="group" aria-label="开局条件" data-testid="cbo-preset-group">
          {START_PRESET_METAS.map((meta, idx) => {
            const active = draft.opening.preset === meta.id;
            return (
              <button
                key={meta.id}
                ref={(el) => { presetRefs.current[meta.id] = el; }}
                type="button"
                className={`cbo-preset-btn${active ? ' is-on' : ''}`}
                data-testid={`cbo-preset-${meta.id}`}
                aria-pressed={active}
                onKeyDown={(e) => onPresetKeyDown(e, idx)}
                onClick={(e) => flow.handleSelectPreset(meta.id as StartConditionPresetId, e.currentTarget)}
              >
                <span className="cbo-preset-top">
                  <Icon name={meta.icon} />
                  <strong className="nw">{meta.labelZh}</strong>
                </span>
                <small className="cbo-preset-badge">{meta.sourceBadgeZh}</small>
              </button>
            );
          })}
        </div>

        <div className="cbo-source-bar">
          <p className="cbo-source-summary">{sourceVm.collapsedLineZh}</p>
          <button type="button" className="cbo-source-toggle nw" data-testid="cbo-source-toggle" aria-expanded={sourceOpen} aria-controls="cbo-source-panel" onClick={() => setSourceOpen((v) => !v)}>
            <span>查看来源</span>
            <Icon name="chevron-down" className={`ic cbo-source-chev${sourceOpen ? ' is-open' : ''}`} />
          </button>
        </div>

        {sourceOpen && (
          <div id="cbo-source-panel" className="cbo-source-panel" data-testid="cbo-source-panel">
            <ul>
              {sourceVm.expandedLinesZh.map((line) => <li key={line}>{line}</li>)}
              {sourceVm.civMechanismNoteZh && <li>{sourceVm.civMechanismNoteZh}</li>}
            </ul>
            {opening.isCustomized && (
              <button type="button" className="cbo-start-restore-preset nw" onClick={() => flow.handleResetPreset(focusCurrentPreset)}>
                <Icon name="rotate-ccw" /> 恢复本档
              </button>
            )}
          </div>
        )}
      </div>

      <div className="cbo-start-block">
        <div className="cbo-start-subhead">
          <h4>起始单位与建筑</h4>
          <span className={`cbo-pop-pill num nw${flow.hasDraftErrors ? ' is-err' : opening.overPop ? ' is-warn' : ''}`} data-testid="cbo-start-pop-pill">{popBadgeText}</span>
        </div>

        <div className="cbo-start-entities-grid">
          <div className={`cbo-start-field cbo-start-tc-field${tcOverridden ? ' is-overridden' : ''}`} data-testid="cbo-start-field-townCenterCount" data-overridden={tcOverridden ? 'true' : 'false'}>
            <div className="cbo-start-field-head">
              <span className="cbo-start-field-label" id="cbo-start-tc-label">
                {tcBuilding ? <BuildingIcon b={tcBuilding} /> : null}
                <span>城镇中心</span>
              </span>
              <span className="cbo-start-field-tags">
                {tcOverridden && <span className="cbo-start-tag is-custom nw">手改</span>}
                {tcOverridden && (
                  <button
                    type="button"
                    className="cbo-start-reset-one nw"
                    data-testid="cbo-start-reset-townCenterCount"
                    aria-label={`城镇中心，手改 还原 ${baselineTcZh}`}
                    onClick={() => flow.handleResetField('townCenterCount', () => document.getElementById(`cbo-start-tc-${opening.civBaseline.townCenterCount}`)?.focus({ preventScroll: true }))}
                  >
                    <Icon name="rotate-ccw" /> 还原 {baselineTcZh}
                  </button>
                )}
              </span>
            </div>
            <div className="cbo-tc-radio-group" role="radiogroup" aria-labelledby="cbo-start-tc-label" onKeyDown={radioKeyboard}>
              {([1, 0] as const).map((tcVal) => {
                const checked = opening.townCenterCount === tcVal;
                return (
                  <button
                    key={tcVal}
                    id={`cbo-start-tc-${tcVal}`}
                    type="button"
                    role="radio"
                    aria-checked={checked}
                    tabIndex={checked ? 0 : -1}
                    className={`cbo-tc-radio${checked ? ' is-on' : ''}`}
                    data-testid={`cbo-start-tc-${tcVal}`}
                    onClick={() => flow.handleToggleTc(tcVal)}
                  >
                    {tcVal === 1 ? <>有 <span className="num nw">1 座</span></> : '无'}
                  </button>
                );
              })}
            </div>
          </div>

          {(
            [
              { field: 'scouts' as const, labelZh: scoutUnit?.zh ?? '初始侦察单位', unitZh: '个', icon: scoutUnit ? <UnitIcon u={scoutUnit} /> : <Icon name="compass" />, value: opening.scouts, base: opening.civBaseline.scouts },
              { field: 'villagers' as const, labelZh: '村民', unitZh: '人', icon: villagerUnit ? <UnitIcon u={villagerUnit} /> : <Icon name="users" />, value: opening.villagers, base: opening.civBaseline.villagers },
            ] as const
          ).map((f) => (
            <SandboxStartFieldInput
              key={f.field}
              field={f.field}
              labelZh={f.labelZh}
              unitZh={f.unitZh}
              icon={f.icon}
              value={f.value}
              rawDraft={flow.rawDraft[f.field]}
              baselineValue={f.base}
              isOverridden={draft.opening.overrides[f.field] !== undefined}
              min={START_FIELD_BOUNDS[f.field].min}
              max={START_FIELD_BOUNDS[f.field].max}
              step={START_FIELD_BOUNDS[f.field].step}
              error={flow.fieldErrors[f.field]}
              {...fieldHandlers}
            />
          ))}
        </div>

        {opening.startingBuildings.length > 0 && (
          <p className="cbo-start-extra ds-muted-xs" data-testid="cbo-start-extra-buildings">
            额外起始建筑：
            {opening.startingBuildings.map((bid, idx) => (
              <span key={`${bid}-${idx}`}>{idx > 0 ? ' · ' : ''}{core.buildingById[bid]?.zh ?? `建筑 ${bid}`} <span className="num nw">×1</span></span>
            ))}
          </p>
        )}
        {!sourceOpen && sourceVm.civMechanismNoteZh && <p className="cbo-start-extra ds-muted-xs">{sourceVm.civMechanismNoteZh}</p>}
      </div>

      <div className="cbo-start-block">
        <div className="cbo-start-subhead">
          <h4>起始库存 · 扣费前</h4>
          <span className="ds-muted-xs nw">可输入整数，每次增减 <span className="num nw">100</span></span>
        </div>

        <div className="cbo-start-stock-grid" aria-label="起始库存 · 扣费前">
          {RES_META.map((item) => (
            <SandboxStartFieldInput
              key={item.key}
              field={item.key}
              labelZh={item.zh}
              unitZh={item.zh}
              icon={<StatIcon k={item.key} t={item.zh} />}
              value={Math.round(opening.stock[item.key])}
              rawDraft={flow.rawDraft[item.key]}
              baselineValue={Math.round(opening.civBaseline.stock[item.key])}
              isOverridden={draft.opening.overrides[item.key] !== undefined}
              min={START_FIELD_BOUNDS[item.key].min}
              max={START_FIELD_BOUNDS[item.key].max}
              step={START_FIELD_BOUNDS[item.key].step}
              error={flow.fieldErrors[item.key]}
              toneClass={`is-${item.key}`}
              {...fieldHandlers}
            />
          ))}
        </div>

        <p className="cbo-map-food ds-muted-xs">
          地图食源：<span className="num nw">{food.sheep} {food.herd === 'cow' ? '牛' : '羊'}</span> · <span className="num nw">{food.boar} 野猪</span> ·{' '}
          <span className="num nw">{food.berries} 浆果丛</span>
          {food.deerCount > 0 && <> · 另设 <span className="num nw">{food.deerCount} 鹿</span>推回</>}
        </p>
      </div>

      {flow.hasDraftErrors && (
        <div className="cbo-start-notice is-bad" role={alertRole} data-testid="cbo-start-validation-alert">
          <Icon name="circle-alert" />
          <div className="cbo-start-notice-body">
            <strong>有 <span className="num nw">{flow.errorFields.length} 项</span>开局条件需要修正</strong>
            <p>请先检查{errorFieldNames}。修正前不能生成或分享。</p>
          </div>
          {flow.firstErrorField && (
            <button type="button" className="cbo-start-notice-btn nw" data-testid="cbo-start-fix-first" onClick={() => flow.focusField(flow.firstErrorField!)}>去修正</button>
          )}
        </div>
      )}

      {!flow.hasDraftErrors && showDecodeBanner && openingDecodeError && (
        <SandboxNoticeBox
          tone="bad"
          icon="circle-alert"
          role={alertRole}
          testId="cbo-start-decode-error"
          title="无法还原开局条件"
          body={`${openingDecodeError.messageZh}已保留文明和目标，未自动生成。`}
          actions={
            <>
              <button type="button" className="cbo-start-notice-btn nw" onClick={focusCurrentPreset}>重新选择开局</button>
              <button type="button" className="cbo-start-notice-btn is-primary nw" data-testid="cbo-decode-recover-standard" onClick={() => flow.handleRecoverGenericStandard(false)}>恢复通用标准</button>
            </>
          }
        />
      )}

      {!flow.hasDraftErrors && !showDecodeBanner && opening.playability.kind === 'restricted_nomad' && (
        <SandboxNoticeBox
          tone="warn"
          icon="map"
          role="status"
          testId="cbo-nomad-restricted"
          title="游牧暂不能推演"
          body={opening.playability.reasonZh}
          actions={
            <>
              <Link className="cbo-start-notice-btn nw" to="/maps?map=nomad">查看地图</Link>
              <button type="button" className="cbo-start-notice-btn is-primary nw" data-testid="cbo-nomad-recover-standard" onClick={() => flow.handleRecoverGenericStandard(false)}>恢复通用标准</button>
            </>
          }
        />
      )}

      {!flow.hasDraftErrors && !showDecodeBanner && opening.playability.kind === 'map_conflict' && (
        <SandboxNoticeBox
          tone="bad"
          icon="triangle-alert"
          role={alertRole}
          testId="cbo-start-map-conflict"
          title="开局条件与地图不符"
          body={opening.playability.reasonZh}
          actions={
            <>
              {opening.playability.conflictKind === 'nomad_requires_3v_0s_0tc' && onAdoptNomadStart && (
                <button type="button" className="cbo-start-notice-btn is-primary nw" data-testid="cbo-conflict-adopt-nomad" onClick={onAdoptNomadStart}>采用游牧起点</button>
              )}
              <button type="button" className="cbo-start-notice-btn nw" data-testid="cbo-conflict-reset-preset" onClick={() => flow.handleResetPreset(focusCurrentPreset)}>恢复本档</button>
              <button type="button" className="cbo-start-notice-btn is-primary nw" data-testid="cbo-conflict-to-generic" onClick={(e) => flow.handleConvertToGenericKeepingOverrides(e.currentTarget)}>保留手改值转通用</button>
            </>
          }
        />
      )}

      {!flow.hasDraftErrors && !showDecodeBanner && opening.playability.kind === 'missing_evidence' && (
        <SandboxNoticeBox
          tone="warn"
          icon="triangle-alert"
          role="status"
          testId="cbo-start-missing-evidence"
          title={opening.playability.headlineZh ?? '缺少试算依据'}
          body={opening.playability.missingItemsZh[0]}
          actions={
            <>
              {opening.playability.canManualStockFill && (
                <button type="button" className="cbo-start-notice-btn is-primary nw" data-testid="cbo-missing-fill-stock" onClick={() => flow.focusField('food')}>填写库存</button>
              )}
              {opening.playability.canViewFranksExample && (
                <button type="button" className="cbo-start-notice-btn is-primary nw" data-testid="cbo-missing-franks-example" onClick={(e) => flow.handleViewFranksNomadExample(e.currentTarget)}>查看法兰克算例</button>
              )}
              <Link className="cbo-start-notice-btn nw" to="/maps?map=nomad">查看原资料</Link>
              <button type="button" className="cbo-start-notice-btn nw" onClick={() => flow.handleRecoverGenericStandard(false)}>恢复通用标准</button>
            </>
          }
        />
      )}

      {!flow.hasDraftErrors && opening.playability.kind === 'playable' && opening.playability.mode === 'generic_zero_tc_full' && opening.townCenterCount === 0 && (
        <SandboxNoticeBox
          tone="info"
          icon="info"
          testId="cbo-zero-tc-hint"
          title="通用无城试算"
          body={<>村民已在建城点，无游牧补给。首城开工需 <span className="num nw">{firstTcCostText}</span>，建成后才能交存到城镇中心并训练村民。</>}
        />
      )}

      {!flow.hasDraftErrors && opening.playability.kind === 'playable' && opening.townCenterCount === 1 && allZeroStock && (
        <SandboxNoticeBox tone="info" icon="info" testId="cbo-zero-stock-hint" title="先采集，再支付" body="开局没有可用库存。村民先采集并交存，攒够后才能盖房或训练。" />
      )}

      {!flow.hasDraftErrors && opening.townCenterCount > 0 && opening.overPop && (
        <SandboxNoticeBox
          tone="warn"
          icon="triangle-alert"
          testId="cbo-overpop-hint"
          title="住房不足，暂缓训练"
          body={draft.house ? `保留现有 ${opening.popUsed} 人。自动造房已开启，住房足够后再训练村民。` : `保留现有 ${opening.popUsed} 人。请开启自动造房或调整开局人数。`}
          actions={!draft.house && onGoAutoHouses ? <button type="button" className="cbo-start-notice-btn nw" onClick={onGoAutoHouses}>去设置自动造房</button> : undefined}
        />
      )}
    </div>
  );
}
