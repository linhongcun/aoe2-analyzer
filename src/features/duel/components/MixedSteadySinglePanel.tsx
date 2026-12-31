/** 混编「只配 B 方对手（保留当前 A 方）」面板（issue 2615）。 */
import { useMemo, type RefObject } from 'react';
import { AGE_ZH } from '../../../domain/ratings';
import type { Core } from '../../../data/core';
import type { FormationSteadyPace } from '../../../domain/formationSteadyRoute';
import { fmtTrim } from '../../../domain/shared/formatNumbers';
import { AgePicker, buildAgeOptions } from '../../../shared/ui/AgePicker';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { EntityOptionPicker } from '../../../shared/ui/EntityOptionPicker';
import type {
  MixedSingleBASnapshot,
  MixedSingleBPreviewResult,
  MixedSingleBScaleMode,
  MixedSteadyAge,
  MixedSteadyRouteOption,
} from '../logic/mixedSteadyLoad';
import { buildMixedSteadyRouteOptions } from './mixedSteadyRouteOptions';

const PACE_OPTIONS: ReadonlyArray<{ readonly value: FormationSteadyPace; readonly label: string }> = [
  { value: 4.5, label: '稳健 4.5 分' },
  { value: 3, label: '常规 3.0 分' },
  { value: 2, label: '激战 2.0 分' },
];

function renderBudgetNotice(notice: string) {
  const match = notice.match(/^(.*?)(\d+(?:\.\d+)? 人口(?:配兵)?。)$/);
  if (!match) return notice;
  return (
    <>
      {match[1]}
      <span className="num nw">{match[2]}</span>
    </>
  );
}

export interface MixedSteadySinglePanelProps {
  readonly loadStatus: 'loading' | 'ready' | 'error';
  readonly unitById: Core['unitById'];
  readonly modalFooterRef?: RefObject<HTMLElement>;
  readonly aSnapshot: MixedSingleBASnapshot;
  readonly staleRawError: string | null;
  readonly bCiv: string;
  readonly bPopCap?: number;
  readonly bAge: MixedSteadyAge;
  readonly bKey: string;
  readonly bOptions: readonly MixedSteadyRouteOption[];
  readonly scaleMode: MixedSingleBScaleMode;
  readonly paceMinutes: FormationSteadyPace;
  readonly closeFarmReseed: boolean;
  readonly reseedApplicable: boolean;
  readonly reseedReason: string | null;
  readonly preview: MixedSingleBPreviewResult | null;
  readonly onChangeBCiv: (civEn: string) => void;
  readonly onChangeBAge: (age: MixedSteadyAge) => void;
  readonly onChangeBKey: (key: string) => void;
  readonly onChangeScaleMode: (mode: MixedSingleBScaleMode) => void;
  readonly onChangePace: (pace: FormationSteadyPace) => void;
  readonly onChangeReseed: (next: boolean) => void;
}

export function MixedSteadySinglePanel({
  loadStatus,
  unitById,
  modalFooterRef,
  aSnapshot,
  staleRawError,
  bCiv,
  bPopCap = 200,
  bAge,
  bKey,
  bOptions,
  scaleMode,
  paceMinutes,
  closeFarmReseed,
  reseedApplicable,
  reseedReason,
  preview,
  onChangeBCiv,
  onChangeBAge,
  onChangeBKey,
  onChangeScaleMode,
  onChangePace,
  onChangeReseed,
}: MixedSteadySinglePanelProps) {
  const showSteadyControls = bAge === 4 && scaleMode === 'steady';
  // issue 2741：按成功预览返回的 effective scaleMode 展示同人口口径，避免未生效按钮状态误示。
  const showMatchPopScope = Boolean(preview?.ok && preview.scaleMode === 'match-pop' && aSnapshot.fieldPopMilli > 0);
  const aPopText = `${fmtTrim(aSnapshot.fieldPopMilli / 1000, 1)} 人口`;
  const aInvalid = !aSnapshot.valid;
  const controlsDisabled = loadStatus !== 'ready' || aInvalid;
  const routeItems = useMemo(() => buildMixedSteadyRouteOptions(bOptions, unitById), [bOptions, unitById]);

  return (
    <div className="mix-single-panel" data-testid="mix-steady-single-panel">
      <div className="mix-single-a-card" data-testid="mix-single-a-snapshot">
        <div className="mix-single-a-head">
          <span className="ds-pill civ-side-badge is-a">A 方 · 只读保留</span>
          <strong>{aSnapshot.civZh} · {AGE_ZH[aSnapshot.age] ?? '帝王时代'}</strong>
        </div>
        <p className="mix-single-a-meta">
          {aSnapshot.rows.length > 0 ? (
            aSnapshot.rows.map((r, i) => (
              <span key={`${r.uid}-${i}`} className="mix-single-a-unit">
                {r.unitZh} <span className="num nw">×{r.qty}</span>
              </span>
            ))
          ) : (
            <span>纯防御建筑配置</span>
          )}
          <span className="num nw">野战 {aSnapshot.totalQty} 名 / {aPopText}</span>
          <span className="num nw">科技 {aSnapshot.techCount} 项</span>
          {aSnapshot.buildingCount > 0 && (
            <strong className="num nw">
              建筑 {aSnapshot.buildingCount} 座 · {aSnapshot.combatGarrisonCount > 0 ? `驻军 ${aSnapshot.combatGarrisonCount} 名` : '无驻军'}
            </strong>
          )}
          {aSnapshot.buildingRelicCount > 0 && <strong className="num nw">教堂圣物 {aSnapshot.buildingRelicCount} 件</strong>}
          {aSnapshot.ramGarrisonTotal > 0 && <strong className="num nw">冲车乘员 {aSnapshot.ramGarrisonTotal} 名</strong>}
          {aSnapshot.hasKite && <span>含拉扯</span>}
          {aSnapshot.relics > 0 && <span className="num nw">圣物 {aSnapshot.relics} 件</span>}
        </p>
        {aSnapshot.isDarkAge && (
          <p className="mix-steady-side-note">A 方为黑暗时代，已默认切到封建搭配。</p>
        )}
      </div>

      {aInvalid && (
        <p className="mix-steady-err" role="alert" data-testid="mix-single-a-invalid">
          A 方配置无效，请先修正 A 方后再只配 B 方对手。
        </p>
      )}

      {staleRawError && (
        <p className="mix-steady-err" role="alert" data-testid="mix-steady-stale-error">
          {staleRawError}
        </p>
      )}

      <div className="mix-steady-side is-b">
        <div className="mix-steady-field">
          <label htmlFor="mix-single-b-civ">B 方文明</label>
          <CivPicker
            id="mix-single-b-civ"
            value={bCiv}
            label="B 方文明"
            emptyText="选择文明"
            disabled={aInvalid}
            onChange={(nextEn) => {
              if (nextEn) onChangeBCiv(nextEn);
            }}
          />
        </div>

        <div className="mix-steady-field">
          <span className="mix-steady-lbl">B 方时代</span>
          <AgePicker
            variant="inline"
            inlineStyle="segmented"
            compact
            label="B 方时代"
            testId="mix-single-b-age"
            value={String(bAge)}
            disabled={aInvalid}
            options={buildAgeOptions([2, 3, 4], { short: true })}
            onChange={(val) => {
              const n = Number(val);
              if (n === 2 || n === 3 || n === 4) onChangeBAge(n);
            }}
          />
        </div>

        <div className="mix-steady-field">
          <label htmlFor="mix-single-b-route">推荐搭配</label>
          <EntityOptionPicker
            id="mix-single-b-route"
            testId="mix-single-b-route"
            label="B 方搭配"
            dialogTitle="选择 B 方搭配"
            searchable={false}
            popoverPreset="route"
            inModal
            modalFooterRef={modalFooterRef}
            placeholder={
              !bCiv
                ? '请先选择文明'
                : bOptions.length === 0 && loadStatus === 'ready'
                  ? '没有可用的正式搭配，请更换文明。'
                  : '请选择搭配'
            }
            placeholderIcon="swords"
            emptyOptionsText="没有可用的正式搭配，请更换文明。"
            value={bKey}
            disabled={controlsDisabled || !bCiv || bOptions.length === 0}
            options={routeItems}
            onChange={onChangeBKey}
          />
        </div>

        {bCiv && bPopCap > 200 && showSteadyControls && (
          <p className="mix-steady-side-note"><span className="num nw">{bPopCap} 人口上限</span></p>
        )}
        {bCiv && !reseedApplicable && showSteadyControls && (
          <p className="mix-steady-side-note">B 方暂不估算补种木耗。{reseedReason}</p>
        )}
      </div>

      {bAge === 4 && (
        <div className="mix-steady-controls">
          <div className="mix-steady-pace-block">
            <span className="mix-steady-lbl">
              {showMatchPopScope ? 'B 方规模 · 按 A 方野战人口匹配，驻军另计' : 'B 方规模'}
            </span>
            <div className="mix-steady-pace-group" role="group" aria-label="B 方规模">
              <button
                type="button"
                data-testid="mix-single-b-scale-steady"
                aria-pressed={scaleMode === 'steady'}
                onClick={() => onChangeScaleMode('steady')}
              >
                帝王稳态
              </button>
              <button
                type="button"
                data-testid="mix-single-b-scale-match"
                aria-pressed={scaleMode === 'match-pop'}
                disabled={!aSnapshot.matchPopAllowed}
                onClick={() => onChangeScaleMode('match-pop')}
              >
                按 A 方同人口
              </button>
            </div>
            {!aSnapshot.matchPopAllowed && (
              <span className="mix-steady-side-note">
                {aSnapshot.fieldPopMilli <= 0 ? 'A 方无野战人口，同人口已禁用。' : 'A 方超过 200 人口，同人口已禁用。'}
              </span>
            )}
          </div>
        </div>
      )}

      {showSteadyControls && (
        <div className="mix-steady-controls">
          <div className="mix-steady-pace-block">
            <span className="mix-steady-lbl">B 方战损节奏</span>
            <div className="mix-steady-pace-group" role="group" aria-label="B 方战损节奏">
              {PACE_OPTIONS.map((opt) => (
                <button
                  key={String(opt.value)}
                  type="button"
                  data-testid={`mix-single-b-pace-${String(opt.value).replace('.', '-')}`}
                  aria-pressed={paceMinutes === opt.value}
                  onClick={() => onChangePace(opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <label className="mix-steady-reseed-check">
            <input
              type="checkbox"
              data-testid="mix-single-b-reseed"
              checked={reseedApplicable && closeFarmReseed}
              disabled={!reseedApplicable}
              onChange={(e) => onChangeReseed(e.target.checked)}
            />
            <span>计入农田补种闭环</span>
          </label>
        </div>
      )}

      {!aInvalid && !staleRawError && preview && !preview.ok && (
        <p className="mix-steady-err" role="alert" data-testid="mix-single-b-error">{preview.message}</p>
      )}

      {!aInvalid && !staleRawError && preview?.ok && (
        <div
          className={`mix-steady-preview${preview.overHardCap || preview.staticFallbackBlocked ? ' is-blocked' : ''}`}
          data-testid="mix-single-b-preview"
          data-fallback-tier={preview.fallbackTier}
        >
          <p className="mix-steady-preview-model">
            <strong>
              {preview.bCivZh} · {AGE_ZH[preview.bAge]} ·{' '}
              {preview.scaleMode === 'steady' ? (
                '帝王稳态'
              ) : aSnapshot.fieldPopMilli <= 0 ? (
                <span className="num nw">默认 {fmtTrim(preview.budgetPop ?? 0, 1)} 人口</span>
              ) : (
                <span className="num nw">同人口 {fmtTrim(preview.budgetPop ?? 0, 1)}</span>
              )}
            </strong>
            {' · '}
            <span className="num nw">共 {preview.bTotal} 名</span>
          </p>
          <p className="mix-single-b-units" data-testid="mix-single-b-units">
            {preview.bUnitRows.map((r) => (
              <span key={r.uid} className="mix-single-a-unit">
                {r.unitZh} <span className="num nw">×{r.qty}</span>
              </span>
            ))}
          </p>
          {preview.budgetNotice && <p className="mix-steady-note">{renderBudgetNotice(preview.budgetNotice)}</p>}
          {preview.fallbackNotice && (
            <p
              className={preview.overHardCap || preview.staticFallbackBlocked ? 'mix-steady-err' : 'mix-steady-note'}
              role={preview.overHardCap || preview.staticFallbackBlocked ? 'alert' : undefined}
              data-testid="mix-single-b-fallback-notice"
            >
              {preview.fallbackNotice}
            </p>
          )}
          {preview.trebExcluded && <p className="mix-steady-note">B 方已忽略巨型投石机。</p>}
          <p className="mix-steady-note">
            {showMatchPopScope && preview.bAge !== 4 ? (
              <>
                按 A 方野战人口匹配，驻军另计。{' '}
                <span className="nw">
                  {AGE_ZH[preview.bAge]}满战斗科技（<span className="num nw">{preview.techCount} 项</span>）
                </span>
              </>
            ) : (
              <>
                {AGE_ZH[preview.bAge]}满战斗科技（<span className="num nw">{preview.techCount} 项</span>）
              </>
            )}
          </p>
        </div>
      )}
    </div>
  );
}
