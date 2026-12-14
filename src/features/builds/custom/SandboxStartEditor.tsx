/**
 * 沙盘「1 初始情况」可编辑开局条件区：
 * - 五档开局选择（键盘方向键 + Home/End、唯一按下态）；
 * - 来源说明与「查看来源」原位展开 + 「恢复本档」；
 * - 起始单位与建筑（TC 有/无单选、侦察 0–3、村民 1–10、实时人口）；
 * - 起始库存 · 扣费前（食/木/金/石 0–3000，±100 步进）；
 * - 受限游牧 / 地图冲突 / 坏链 / 草稿校验汇总提示与恢复入口。
 */
import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import type { Core } from '../../../data';
import type { Res } from '../../../domain/buildSim';
import {
  START_FIELD_BOUNDS,
  START_PRESET_METAS,
  type ResolvedOpeningState,
  type StartConditionPresetId,
} from '../../../domain/sandboxStartConfig';
import { BuildingIcon, StatIcon, UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { radioKeyboard } from '../../../shared/ui/radioKeyboard';
import type { CustomBuildDraft, OpeningDecodeError } from './customBuildCodec';
import { naturalFoodConfigFromDraft } from './plannerAdapter';
import { SandboxStartFieldInput } from './SandboxStartFieldInput';
import {
  buildOpeningSourceViewModel,
  formatNonZeroStockParts,
  OVERRIDE_FIELD_LABEL_ZH,
} from './sandboxStartState';
import type { useSandboxStartFlow } from './useSandboxStartFlow';

const RES_ITEMS: readonly { readonly field: Res; readonly labelZh: string; readonly iconKey: string }[] = [
  { field: 'food', labelZh: '食物', iconKey: 'food' },
  { field: 'wood', labelZh: '木材', iconKey: 'wood' },
  { field: 'gold', labelZh: '黄金', iconKey: 'gold' },
  { field: 'stone', labelZh: '石料', iconKey: 'stone' },
];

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
  const herdName = food.herd === 'cow' ? '牛' : '羊';

  const tcBuilding = core.buildingById[109];
  const villagerUnit = core.unitById[83];
  const scoutUnit = opening.scoutUnitId !== null ? core.unitById[opening.scoutUnitId] : undefined;
  const scoutLabelZh = scoutUnit?.zh ?? '初始侦察单位';

  const tcOverridden = draft.opening.overrides.townCenterCount !== undefined;
  const baselineTcZh = opening.civBaseline.townCenterCount === 1 ? '有城' : '无城';
  const allZeroStock =
    opening.stock.food === 0 && opening.stock.wood === 0 && opening.stock.gold === 0 && opening.stock.stone === 0;
  const firstTcCostText = formatNonZeroStockParts(opening.firstTcEffectiveCost);

  const onPresetKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    const last = START_PRESET_METAS.length - 1;
    let nextIdx = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') nextIdx = idx === last ? 0 : idx + 1;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') nextIdx = idx === 0 ? last : idx - 1;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = last;
    if (nextIdx >= 0) {
      e.preventDefault();
      const targetId = START_PRESET_METAS[nextIdx]!.id;
      presetRefs.current[targetId]?.focus();
    }
  };

  const focusCurrentPreset = () => {
    presetRefs.current[draft.opening.preset]?.focus({ preventScroll: true });
  };

  const popBadgeText = flow.hasDraftErrors
    ? '人口待修正'
    : opening.popCap === 0
      ? `人口 ${opening.popUsed} · 暂无住房`
      : `人口 ${opening.popUsed} / ${opening.popCap}`;

  const errorFieldNames = flow.errorFields.map((f) => OVERRIDE_FIELD_LABEL_ZH[f]).join('、');
  const showDecodeBanner = openingDecodeError !== null && openingDecodeError.code !== 'map_conflict';

  return (
    <div className="cbo-start-editor" data-testid="cbo-start-editor">
      {/* 1) 五档开局条件选择 */}
      <div className="cbo-start-block">
        <div className="cbo-start-subhead">
          <h4>开局条件</h4>
          {opening.isCustomized && (
            <button
              type="button"
              className="cbo-start-restore-preset nw"
              data-testid="cbo-start-reset-preset"
              onClick={() => flow.handleResetPreset(focusCurrentPreset)}
            >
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
                ref={(el) => {
                  presetRefs.current[meta.id] = el;
                }}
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
          <button
            type="button"
            className="cbo-source-toggle nw"
            data-testid="cbo-source-toggle"
            aria-expanded={sourceOpen}
            aria-controls="cbo-source-panel"
            onClick={() => setSourceOpen((v) => !v)}
          >
            <span>查看来源</span>
            <Icon name="chevron-down" className={`ic cbo-source-chev${sourceOpen ? ' is-open' : ''}`} />
          </button>
        </div>

        {sourceOpen && (
          <div id="cbo-source-panel" className="cbo-source-panel" data-testid="cbo-source-panel">
            <ul>
              {sourceVm.expandedLinesZh.map((line) => (
                <li key={line}>{line}</li>
              ))}
              {sourceVm.civMechanismNoteZh && <li>{sourceVm.civMechanismNoteZh}</li>}
            </ul>
            {opening.isCustomized && (
              <button
                type="button"
                className="cbo-start-restore-preset nw"
                onClick={() => flow.handleResetPreset(focusCurrentPreset)}
              >
                <Icon name="rotate-ccw" /> 恢复本档
              </button>
            )}
          </div>
        )}
      </div>

      {/* 2) 起始单位与建筑 */}
      <div className="cbo-start-block">
        <div className="cbo-start-subhead">
          <h4>起始单位与建筑</h4>
          <span
            className={`cbo-pop-pill num nw${flow.hasDraftErrors ? ' is-err' : opening.overPop ? ' is-warn' : ''}`}
            data-testid="cbo-start-pop-pill"
          >
            {popBadgeText}
          </span>
        </div>

        <div className="cbo-start-entities-grid">
          <div
            className={`cbo-start-field cbo-start-tc-field${tcOverridden ? ' is-overridden' : ''}`}
            data-testid="cbo-start-field-townCenterCount"
            data-overridden={tcOverridden ? 'true' : 'false'}
          >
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
                    onClick={() =>
                      flow.handleResetField('townCenterCount', () =>
                        document.getElementById(`cbo-start-tc-${opening.civBaseline.townCenterCount}`)?.focus({ preventScroll: true }),
                      )
                    }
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
                    {tcVal === 1 ? (
                      <>
                        有 <span className="num nw">1 座</span>
                      </>
                    ) : (
                      '无'
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <SandboxStartFieldInput
            field="scouts"
            labelZh={scoutLabelZh}
            unitZh="个"
            icon={scoutUnit ? <UnitIcon u={scoutUnit} /> : <Icon name="compass" />}
            value={opening.scouts}
            rawDraft={flow.rawDraft.scouts}
            baselineValue={opening.civBaseline.scouts}
            isOverridden={draft.opening.overrides.scouts !== undefined}
            min={START_FIELD_BOUNDS.scouts.min}
            max={START_FIELD_BOUNDS.scouts.max}
            step={START_FIELD_BOUNDS.scouts.step}
            error={flow.fieldErrors.scouts}
            onChange={flow.handleNumericChange}
            onCompositionStart={flow.handleCompositionStart}
            onCompositionEnd={flow.handleCompositionEnd}
            onStep={flow.handleStep}
            onReset={flow.handleResetField}
          />

          <SandboxStartFieldInput
            field="villagers"
            labelZh="村民"
            unitZh="人"
            icon={villagerUnit ? <UnitIcon u={villagerUnit} /> : <Icon name="users" />}
            value={opening.villagers}
            rawDraft={flow.rawDraft.villagers}
            baselineValue={opening.civBaseline.villagers}
            isOverridden={draft.opening.overrides.villagers !== undefined}
            min={START_FIELD_BOUNDS.villagers.min}
            max={START_FIELD_BOUNDS.villagers.max}
            step={START_FIELD_BOUNDS.villagers.step}
            error={flow.fieldErrors.villagers}
            onChange={flow.handleNumericChange}
            onCompositionStart={flow.handleCompositionStart}
            onCompositionEnd={flow.handleCompositionEnd}
            onStep={flow.handleStep}
            onReset={flow.handleResetField}
          />
        </div>

        {opening.startingBuildings.length > 0 && (
          <p className="cbo-start-extra ds-muted-xs" data-testid="cbo-start-extra-buildings">
            额外起始建筑：
            {opening.startingBuildings.map((bid, idx) => (
              <span key={`${bid}-${idx}`}>
                {idx > 0 ? ' · ' : ''}
                {core.buildingById[bid]?.zh ?? `建筑 ${bid}`} <span className="num nw">×1</span>
              </span>
            ))}
          </p>
        )}
        {!sourceOpen && sourceVm.civMechanismNoteZh && (
          <p className="cbo-start-extra ds-muted-xs">{sourceVm.civMechanismNoteZh}</p>
        )}
      </div>

      {/* 3) 起始库存 · 扣费前 */}
      <div className="cbo-start-block">
        <div className="cbo-start-subhead">
          <h4>起始库存 · 扣费前</h4>
          <span className="ds-muted-xs nw">可输入整数，每次增减 <span className="num nw">100</span></span>
        </div>

        <div className="cbo-start-stock-grid" aria-label="起始库存 · 扣费前">
          {RES_ITEMS.map((item) => (
            <SandboxStartFieldInput
              key={item.field}
              field={item.field}
              labelZh={item.labelZh}
              unitZh={item.labelZh}
              icon={<StatIcon k={item.iconKey} t={item.labelZh} />}
              value={Math.round(opening.stock[item.field])}
              rawDraft={flow.rawDraft[item.field]}
              baselineValue={Math.round(opening.civBaseline.stock[item.field])}
              isOverridden={draft.opening.overrides[item.field] !== undefined}
              min={START_FIELD_BOUNDS[item.field].min}
              max={START_FIELD_BOUNDS[item.field].max}
              step={START_FIELD_BOUNDS[item.field].step}
              error={flow.fieldErrors[item.field]}
              toneClass={`is-${item.field}`}
              onChange={flow.handleNumericChange}
              onCompositionStart={flow.handleCompositionStart}
              onCompositionEnd={flow.handleCompositionEnd}
              onStep={flow.handleStep}
              onReset={flow.handleResetField}
            />
          ))}
        </div>

        <p className="cbo-map-food ds-muted-xs">
          地图食源：<span className="num nw">{food.sheep} {herdName}</span> · <span className="num nw">{food.boar} 野猪</span> ·{' '}
          <span className="num nw">{food.berries} 浆果丛</span>
          {food.deerCount > 0 && (
            <>
              {' '}
              · 另设 <span className="num nw">{food.deerCount} 鹿</span>推回
            </>
          )}
        </p>
      </div>

      {/* 4) 状态说明与错误/受限/冲突恢复条 */}
      {flow.hasDraftErrors && (
        <div
          className="cbo-start-notice is-bad"
          role={suppressAlert ? 'status' : 'alert'}
          data-testid="cbo-start-validation-alert"
        >
          <Icon name="circle-alert" />
          <div className="cbo-start-notice-body">
            <strong>
              有 <span className="num nw">{flow.errorFields.length} 项</span>开局条件需要修正
            </strong>
            <p>请先检查{errorFieldNames}。修正前不能生成或分享。</p>
          </div>
          {flow.firstErrorField && (
            <button
              type="button"
              className="cbo-start-notice-btn nw"
              data-testid="cbo-start-fix-first"
              onClick={() => flow.focusField(flow.firstErrorField!)}
            >
              去修正
            </button>
          )}
        </div>
      )}

      {!flow.hasDraftErrors && showDecodeBanner && openingDecodeError && (
        <div
          className="cbo-start-notice is-bad"
          role={suppressAlert ? 'status' : 'alert'}
          data-testid="cbo-start-decode-error"
        >
          <Icon name="circle-alert" />
          <div className="cbo-start-notice-body">
            <strong>无法还原开局条件</strong>
            <p>
              {openingDecodeError.messageZh}已保留文明和目标，未自动生成。
            </p>
            <div className="cbo-start-notice-actions">
              <button
                type="button"
                className="cbo-start-notice-btn nw"
                onClick={focusCurrentPreset}
              >
                重新选择开局
              </button>
              <button
                type="button"
                className="cbo-start-notice-btn is-primary nw"
                data-testid="cbo-decode-recover-standard"
                onClick={() => flow.handleRecoverGenericStandard(false)}
              >
                恢复通用标准
              </button>
            </div>
          </div>
        </div>
      )}

      {!flow.hasDraftErrors && !showDecodeBanner && opening.playability.kind === 'restricted_nomad' && (
        <div className="cbo-start-notice is-warn" role="status" data-testid="cbo-nomad-restricted">
          <Icon name="map" />
          <div className="cbo-start-notice-body">
            <strong>游牧暂不能推演</strong>
            <p>{opening.playability.reasonZh}</p>
            <div className="cbo-start-notice-actions">
              <Link className="cbo-start-notice-btn nw" to="/maps?map=nomad">
                查看地图
              </Link>
              <button
                type="button"
                className="cbo-start-notice-btn is-primary nw"
                data-testid="cbo-nomad-recover-standard"
                onClick={() => flow.handleRecoverGenericStandard(false)}
              >
                恢复通用标准
              </button>
            </div>
          </div>
        </div>
      )}

      {!flow.hasDraftErrors && !showDecodeBanner && opening.playability.kind === 'map_conflict' && (
        <div
          className="cbo-start-notice is-bad"
          role={suppressAlert ? 'status' : 'alert'}
          data-testid="cbo-start-map-conflict"
        >
          <Icon name="triangle-alert" />
          <div className="cbo-start-notice-body">
            <strong>开局条件与地图不符</strong>
            <p>{opening.playability.reasonZh}</p>
            <div className="cbo-start-notice-actions">
              {opening.playability.conflictKind === 'nomad_requires_3v_0s_0tc' && onAdoptNomadStart && (
                <button
                  type="button"
                  className="cbo-start-notice-btn is-primary nw"
                  data-testid="cbo-conflict-adopt-nomad"
                  onClick={onAdoptNomadStart}
                >
                  采用游牧起点
                </button>
              )}
              <button
                type="button"
                className="cbo-start-notice-btn nw"
                data-testid="cbo-conflict-reset-preset"
                onClick={() => flow.handleResetPreset(focusCurrentPreset)}
              >
                恢复本档
              </button>
              <button
                type="button"
                className="cbo-start-notice-btn is-primary nw"
                data-testid="cbo-conflict-to-generic"
                onClick={(e) => flow.handleConvertToGenericKeepingOverrides(e.currentTarget)}
              >
                保留手改值转通用
              </button>
            </div>
          </div>
        </div>
      )}

      {!flow.hasDraftErrors && !showDecodeBanner && opening.playability.kind === 'missing_evidence' && (
        <div className="cbo-start-notice is-warn" role="status" data-testid="cbo-start-missing-evidence">
          <Icon name="triangle-alert" />
          <div className="cbo-start-notice-body">
            <strong>{opening.playability.headlineZh ?? '缺少试算依据'}</strong>
            <p>{opening.playability.missingItemsZh[0]}</p>
            <div className="cbo-start-notice-actions">
              {opening.playability.canManualStockFill && (
                <button
                  type="button"
                  className="cbo-start-notice-btn is-primary nw"
                  data-testid="cbo-missing-fill-stock"
                  onClick={() => flow.focusField('food')}
                >
                  填写库存
                </button>
              )}
              {opening.playability.canViewFranksExample && (
                <button
                  type="button"
                  className="cbo-start-notice-btn is-primary nw"
                  data-testid="cbo-missing-franks-example"
                  onClick={(e) => flow.handleViewFranksNomadExample(e.currentTarget)}
                >
                  查看法兰克算例
                </button>
              )}
              <Link className="cbo-start-notice-btn nw" to="/maps?map=nomad">
                查看原资料
              </Link>
              <button
                type="button"
                className="cbo-start-notice-btn nw"
                onClick={() => flow.handleRecoverGenericStandard(false)}
              >
                恢复通用标准
              </button>
            </div>
          </div>
        </div>
      )}

      {!flow.hasDraftErrors &&
        opening.playability.kind === 'playable' &&
        opening.playability.mode === 'generic_zero_tc_full' &&
        opening.townCenterCount === 0 && (
          <div className="cbo-start-notice is-info" data-testid="cbo-zero-tc-hint">
            <Icon name="info" />
            <div className="cbo-start-notice-body">
              <strong>通用无城试算</strong>
              <p>
                村民已在建城点，无游牧补给。首城开工需 <span className="num nw">{firstTcCostText}</span>，建成后才能交存到城镇中心并训练村民。
              </p>
            </div>
          </div>
        )}

      {!flow.hasDraftErrors &&
        opening.playability.kind === 'playable' &&
        opening.townCenterCount === 1 &&
        allZeroStock && (
          <div className="cbo-start-notice is-info" data-testid="cbo-zero-stock-hint">
            <Icon name="info" />
            <div className="cbo-start-notice-body">
              <strong>先采集，再支付</strong>
              <p>开局没有可用库存。村民先采集并交存，攒够后才能盖房或训练。</p>
            </div>
          </div>
        )}

      {!flow.hasDraftErrors && opening.townCenterCount > 0 && opening.overPop && (
        <div className="cbo-start-notice is-warn" data-testid="cbo-overpop-hint">
          <Icon name="triangle-alert" />
          <div className="cbo-start-notice-body">
            <strong>住房不足，暂缓训练</strong>
            <p>
              {draft.house
                ? `保留现有 ${opening.popUsed} 人。自动造房已开启，住房足够后再训练村民。`
                : `保留现有 ${opening.popUsed} 人。请开启自动造房或调整开局人数。`}
            </p>
            {!draft.house && onGoAutoHouses && (
              <div className="cbo-start-notice-actions">
                <button type="button" className="cbo-start-notice-btn nw" onClick={onGoAutoHouses}>
                  去设置自动造房
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
