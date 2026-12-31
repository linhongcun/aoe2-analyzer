/**
 * 混编「从 200 人口稳态载入双侧对决」轻弹窗（issue 2584）。
 * 挂载在 #duel 内，CivPicker 使用兄弟 label（禁包裹），双层 Esc、草稿隔离与安全异步聚焦守卫。
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { civByEn } from '../../../data';
import type { Core } from '../../../data/core';
import type { FormationSteadyPace } from '../../../domain/formationSteadyRoute';
import type { MixedSideInput } from '../../../domain/mixedDuelParams';
import type { SimContext } from '../../../domain/simulator';
import type { Trees } from '../../../domain/types';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { EntityOptionPicker } from '../../../shared/ui/EntityOptionPicker';
import { Icon } from '../../../shared/ui/Icon';
import {
  buildSingleBASnapshot,
  computeMixedSingleBPreview,
  computeMixedSteadyPairPreview,
  listFormalAgeOptions,
  listFormalImperialOptions,
  loadMixedSteadyEngine,
  matchInitialRouteOption,
  resolveDynamicReseedAvailability,
  type MixedSingleBPreviewResult,
  type MixedSingleBScaleMode,
  type MixedSteadyAge,
  type MixedSteadyEngine,
  type MixedSteadyModalMode,
  type MixedSteadyPreviewResult,
} from '../logic/mixedSteadyLoad';
import type { MixedSideView } from '../logic/mixedDuel';
import { buildMixedSteadyRouteOptions } from './mixedSteadyRouteOptions';
import { MixedSteadySinglePanel } from './MixedSteadySinglePanel';

const PACE_OPTIONS: ReadonlyArray<{ readonly value: FormationSteadyPace; readonly label: string }> = [
  { value: 4.5, label: '稳健 4.5 分' },
  { value: 3, label: '常规 3.0 分' },
  { value: 2, label: '激战 2.0 分' },
];

export interface MixedSteadyLoadModalProps {
  readonly open: boolean;
  readonly mode: MixedSteadyModalMode;
  readonly onChangeMode: (mode: MixedSteadyModalMode) => void;
  readonly openedRaw: string;
  readonly currentRaw: string;
  readonly core: Core;
  readonly ctx: SimContext;
  readonly trees: Trees;
  readonly initialA: MixedSideInput;
  readonly initialB: MixedSideInput;
  readonly viewA?: MixedSideView | null;
  readonly triggerRef?: RefObject<HTMLButtonElement>;
  readonly onClose: () => void;
  readonly onConfirmPair: (preview: Extract<MixedSteadyPreviewResult, { ok: true }>) => void;
  readonly onConfirmSingleB: (preview: Extract<MixedSingleBPreviewResult, { ok: true }>) => boolean;
}

export function MixedSteadyLoadModal({
  open,
  mode,
  onChangeMode,
  openedRaw,
  currentRaw,
  core,
  ctx,
  trees,
  initialA,
  initialB,
  viewA,
  onClose,
  onConfirmPair,
  onConfirmSingleB,
}: MixedSteadyLoadModalProps) {
  const [engine, setEngine] = useState<MixedSteadyEngine | null>(null);
  const [loadStatus, setLoadStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  // 双侧模式独立草稿
  const [aCiv, setACiv] = useState(initialA.civ);
  const [bCiv, setBCiv] = useState(initialB.civ);
  const [aKey, setAKey] = useState('');
  const [bKey, setBKey] = useState('');
  const [paceMinutes, setPaceMinutes] = useState<FormationSteadyPace>(3);
  const [closeFarmReseed, setCloseFarmReseed] = useState(false);
  // 单侧 B 模式独立草稿（绝不代选 B 文明）
  const aSnapshot = useMemo(() => buildSingleBASnapshot(core, ctx, initialA, viewA), [core, ctx, initialA, viewA]);
  const defaultSingleBAge: MixedSteadyAge = aSnapshot.isDarkAge ? 2 : aSnapshot.age >= 2 && aSnapshot.age <= 4 ? (aSnapshot.age as MixedSteadyAge) : 4;
  const [sbCiv, setSbCiv] = useState('');
  const [sbAge, setSbAge] = useState<MixedSteadyAge>(defaultSingleBAge);
  const [sbKey, setSbKey] = useState('');
  const [sbScaleMode, setSbScaleMode] = useState<MixedSingleBScaleMode>('steady');
  const [sbPace, setSbPace] = useState<FormationSteadyPace>(3);
  const [sbReseed, setSbReseed] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const dialogRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const footerRef = useRef<HTMLDivElement>(null);
  const backdropDownRef = useRef(false);
  const loadSeqRef = useRef(0);
  const sessionRef = useRef(1);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const runLoad = (capturedSession: number, applyInitialMatch: boolean) => {
    const seq = ++loadSeqRef.current;
    void loadMixedSteadyEngine().then(
      (eng) => {
        if (!mountedRef.current || sessionRef.current !== capturedSession || loadSeqRef.current !== seq) return;
        setEngine(eng);
        setLoadStatus('ready');
        if (applyInitialMatch) {
          const matchA = matchInitialRouteOption(initialA, listFormalImperialOptions(initialA.civ, core, eng.civFormations));
          const matchB = matchInitialRouteOption(initialB, listFormalImperialOptions(initialB.civ, core, eng.civFormations));
          if (matchA) setAKey(matchA.key);
          if (matchB) setBKey(matchB.key);
        }
      },
      () => {
        if (!mountedRef.current || sessionRef.current !== capturedSession || loadSeqRef.current !== seq) return;
        setLoadStatus('error');
      },
    );
  };

  useEffect(() => {
    if (!open) return;
    const capturedSession = ++sessionRef.current;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusTimer = requestAnimationFrame(() => {
      if (mountedRef.current && sessionRef.current === capturedSession && titleRef.current?.isConnected) {
        titleRef.current.focus({ preventScroll: true });
      }
    });
    runLoad(capturedSession, true);
    return () => {
      cancelAnimationFrame(focusTimer);
      document.body.style.overflow = prevOverflow;
    };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const aOptions = useMemo(
    () => (engine ? listFormalImperialOptions(aCiv, core, engine.civFormations) : []),
    [aCiv, core, engine],
  );
  const bOptions = useMemo(
    () => (engine ? listFormalImperialOptions(bCiv, core, engine.civFormations) : []),
    [bCiv, core, engine],
  );

  const aOption = useMemo(() => aOptions.find((o) => o.key === aKey) ?? null, [aKey, aOptions]);
  const bOption = useMemo(() => bOptions.find((o) => o.key === bKey) ?? null, [bKey, bOptions]);
  const aRouteItems = useMemo(() => buildMixedSteadyRouteOptions(aOptions, core.unitById), [aOptions, core.unitById]);
  const bRouteItems = useMemo(() => buildMixedSteadyRouteOptions(bOptions, core.unitById), [bOptions, core.unitById]);
  const aCivZh = civByEn(aCiv)?.zh ?? aCiv;
  const bCivZh = civByEn(bCiv)?.zh ?? bCiv;
  const aPopCap = engine ? Math.floor(engine.steady.resolveImperialSteadyPopCapMilli(aCiv) / 1000) : 200;
  const bPopCap = engine ? Math.floor(engine.steady.resolveImperialSteadyPopCapMilli(bCiv) / 1000) : 200;
  const aReseed = useMemo(() => resolveDynamicReseedAvailability(engine, core, trees, aCiv), [aCiv, core, engine, trees]);
  const bReseed = useMemo(() => resolveDynamicReseedAvailability(engine, core, trees, bCiv), [bCiv, core, engine, trees]);
  const bothReseedDisabled = !aReseed.applicable && !bReseed.applicable;

  const rawChanged = currentRaw !== openedRaw;
  const staleRawError = useMemo(() => {
    if (!rawChanged) return null;
    const openedMa = new URLSearchParams(openedRaw).get('ma');
    const curMa = new URLSearchParams(currentRaw).get('ma');
    return openedMa !== curMa ? 'A 方已变化，请关闭后重新选择。' : '当前对决配置已变化，请关闭后重新选择。';
  }, [currentRaw, openedRaw, rawChanged]);

  const sbOptions = useMemo(
    () => (engine && sbCiv ? listFormalAgeOptions(sbCiv, sbAge, core, engine.civFormations) : []),
    [core, engine, sbAge, sbCiv],
  );
  const sbOption = useMemo(() => sbOptions.find((o) => o.key === sbKey) ?? null, [sbKey, sbOptions]);
  const sbCivZh = civByEn(sbCiv)?.zh ?? sbCiv;
  const sbPopCap = engine && sbCiv && sbAge === 4 ? Math.floor(engine.steady.resolveImperialSteadyPopCapMilli(sbCiv) / 1000) : 200;
  const sbReseedInfo = useMemo(() => resolveDynamicReseedAvailability(engine, core, trees, sbCiv), [core, engine, sbCiv, trees]);

  const preview: MixedSteadyPreviewResult | null = useMemo(() => {
    if (!open || mode !== 'pair' || !engine || !aOption || !bOption) return null;
    return computeMixedSteadyPairPreview({
      engine, ctx, core, trees, aCiv, aCivZh, aOption, bCiv, bCivZh, bOption,
      paceMinutes, closeFarmReseed: bothReseedDisabled ? false : closeFarmReseed,
    });
  }, [aCiv, aCivZh, aOption, bCiv, bCivZh, bOption, bothReseedDisabled, closeFarmReseed, core, ctx, engine, mode, open, paceMinutes, trees]);

  const singleBPreview: MixedSingleBPreviewResult | null = useMemo(() => {
    if (!open || mode !== 'single-b' || !aSnapshot.valid || rawChanged || !engine || !sbCiv || !sbOption) return null;
    return computeMixedSingleBPreview({
      engine, ctx, core, trees, aSnapshot, bCiv: sbCiv, bCivZh: sbCivZh, bAge: sbAge, bOption: sbOption,
      scaleMode: sbScaleMode, paceMinutes: sbPace, closeFarmReseed: sbReseedInfo.applicable ? sbReseed : false,
    });
  }, [aSnapshot, core, ctx, engine, mode, open, rawChanged, sbAge, sbCiv, sbCivZh, sbOption, sbPace, sbReseed, sbReseedInfo.applicable, sbScaleMode, trees]);

  if (!open) return null;

  const closeAndRestore = () => { onClose(); };

  const handleConfirm = () => {
    if (submitting || loadStatus !== 'ready') return;
    if (mode === 'single-b') {
      if (!aSnapshot.valid || rawChanged || !singleBPreview?.ok || singleBPreview.overHardCap || singleBPreview.staticFallbackBlocked) return;
      setSubmitting(true);
      if (!onConfirmSingleB(singleBPreview)) setSubmitting(false);
      return;
    }
    if (!preview?.ok) return;
    setSubmitting(true);
    onConfirmPair(preview);
  };

  const confirmDisabled =
    loadStatus !== 'ready' ||
    submitting ||
    (mode === 'pair'
      ? !preview?.ok
      : !aSnapshot.valid || rawChanged || !singleBPreview?.ok || singleBPreview.overHardCap || singleBPreview.staticFallbackBlocked);

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      if (document.querySelector('.cp-panel')) return;
      e.preventDefault();
      e.stopPropagation();
      closeAndRestore();
      return;
    }
    if (e.key === 'Tab' && dialogRef.current) {
      if (document.querySelector('.cp-panel')) return;
      const focusables = [...dialogRef.current.querySelectorAll<HTMLElement>(
        'button:not(:disabled), select:not(:disabled), input:not(:disabled), [tabindex]:not([tabindex="-1"])',
      )].filter((el) => el.isConnected && el.offsetParent !== null);
      if (focusables.length === 0) return;
      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey && (active === first || active === titleRef.current || !dialogRef.current.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    }
  };

  const renderSide = (side: 'a' | 'b') => {
    const isA = side === 'a';
    const label = isA ? 'A 方文明' : 'B 方文明';
    const civ = isA ? aCiv : bCiv;
    const key = isA ? aKey : bKey;
    const options = isA ? aOptions : bOptions;
    const reseedInfo = isA ? aReseed : bReseed;
    const popCap = isA ? aPopCap : bPopCap;
    const civInputId = `mix-steady-civ-${side}`;
    const routeInputId = `mix-steady-route-${side}`;

    return (
      <div className={`mix-steady-side is-${side}`}>
        <div className="mix-steady-field">
          <label htmlFor={civInputId}>{label}</label>
          <CivPicker
            id={civInputId}
            value={civ}
            label={label}
            onChange={(nextEn) => {
              if (!nextEn) return;
              if (isA) {
                if (nextEn !== aCiv) { setACiv(nextEn); setAKey(''); }
              } else {
                if (nextEn !== bCiv) { setBCiv(nextEn); setBKey(''); }
              }
            }}
          />
        </div>
        <div className="mix-steady-field">
          <label htmlFor={routeInputId}>帝王搭配</label>
          <EntityOptionPicker
            id={routeInputId}
            testId={`mix-steady-route-${side}`}
            label={isA ? 'A 方帝王搭配' : 'B 方帝王搭配'}
            dialogTitle={isA ? '选择 A 方帝王搭配' : '选择 B 方帝王搭配'}
            searchable={false}
            popoverPreset="route"
            inModal
            modalFooterRef={footerRef}
            placeholder={options.length === 0 && loadStatus === 'ready' ? '没有可用的正式搭配，请更换文明。' : '请选择帝王搭配'}
            placeholderIcon="swords"
            emptyOptionsText="没有可用的正式搭配，请更换文明。"
            value={key}
            disabled={loadStatus !== 'ready' || options.length === 0}
            options={isA ? aRouteItems : bRouteItems}
            onChange={(nextKey) => (isA ? setAKey(nextKey) : setBKey(nextKey))}
          />
        </div>
        {popCap > 200 && (
          <p className="mix-steady-side-note"><span className="num nw">{popCap} 人口上限</span></p>
        )}
        {!reseedInfo.applicable && (
          <p className="mix-steady-side-note">{isA ? 'A 方' : 'B 方'}暂不估算补种木耗。{reseedInfo.reason}</p>
        )}
      </div>
    );
  };

  return (
    <div
      className="mix-steady-backdrop"
      data-testid="mix-steady-modal-backdrop"
      onPointerDown={(e) => { backdropDownRef.current = e.target === e.currentTarget; }}
      onPointerUp={(e) => {
        if (backdropDownRef.current && e.target === e.currentTarget) closeAndRestore();
        backdropDownRef.current = false;
      }}
      onKeyDown={handleKeyDown}
    >
      <div
        ref={dialogRef}
        className="mix-steady-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="mix-steady-modal-title"
        data-testid="mix-steady-modal"
      >
        <div className="mix-steady-head">
          <h2 id="mix-steady-modal-title" ref={titleRef} tabIndex={-1}>
            {mode === 'single-b' ? '只配 B 方对手' : '帝王稳态对决'}
          </h2>
          <button type="button" className="mix-steady-close" aria-label="关闭弹窗" onClick={closeAndRestore}>
            <Icon name="x" />
          </button>
        </div>

        <div className="mix-steady-mode-tabs" role="tablist" aria-label="选阵模式">
          <button
            type="button"
            role="tab"
            id="mix-steady-tab-pair"
            data-testid="mix-steady-tab-pair"
            aria-selected={mode === 'pair'}
            onClick={() => onChangeMode('pair')}
          >
            双侧帝王稳态（替换双方）
          </button>
          <button
            type="button"
            role="tab"
            id="mix-steady-tab-single"
            data-testid="mix-steady-tab-single"
            aria-selected={mode === 'single-b'}
            onClick={() => onChangeMode('single-b')}
          >
            只配 B 方对手
          </button>
        </div>

        <div className="mix-steady-body">
          {loadStatus === 'loading' && (
            <p className="mix-steady-state" aria-busy="true" data-testid="mix-steady-loading">正在加载推荐搭配…</p>
          )}
          {loadStatus === 'error' && (
            <div className="mix-steady-err" role="alert" data-testid="mix-steady-load-error">
              <p><strong>推荐搭配加载失败</strong> · 现有配置已保留。</p>
              <button type="button" onClick={() => { setLoadStatus('loading'); runLoad(sessionRef.current, true); }}>重试</button>
            </div>
          )}

          {mode === 'single-b' ? (
            <MixedSteadySinglePanel
              loadStatus={loadStatus}
              unitById={core.unitById}
              modalFooterRef={footerRef}
              aSnapshot={aSnapshot}
              staleRawError={staleRawError}
              bCiv={sbCiv}
              bPopCap={sbPopCap}
              bAge={sbAge}
              bKey={sbKey}
              bOptions={sbOptions}
              scaleMode={sbScaleMode}
              paceMinutes={sbPace}
              closeFarmReseed={sbReseed}
              reseedApplicable={sbReseedInfo.applicable}
              reseedReason={sbReseedInfo.reason}
              preview={singleBPreview}
              onChangeBCiv={(nextEn) => {
                if (nextEn === sbCiv) return;
                setSbCiv(nextEn);
                const opts = engine ? listFormalAgeOptions(nextEn, sbAge, core, engine.civFormations) : [];
                setSbKey(opts[0]?.key ?? '');
              }}
              onChangeBAge={(nextAge) => {
                if (nextAge === sbAge) return;
                setSbAge(nextAge);
                const opts = engine && sbCiv ? listFormalAgeOptions(sbCiv, nextAge, core, engine.civFormations) : [];
                setSbKey(opts[0]?.key ?? '');
              }}
              onChangeBKey={setSbKey}
              onChangeScaleMode={setSbScaleMode}
              onChangePace={setSbPace}
              onChangeReseed={setSbReseed}
            />
          ) : (
            <>
              <div className="mix-steady-sides-grid">
                {renderSide('a')}
                {renderSide('b')}
              </div>

              <div className="mix-steady-controls">
                <div className="mix-steady-pace-block">
                  <span className="mix-steady-lbl">双方战损节奏</span>
                  <div className="mix-steady-pace-group" role="group" aria-label="双方战损节奏">
                    {PACE_OPTIONS.map((opt) => (
                      <button
                        key={String(opt.value)}
                        type="button"
                        data-testid={`mix-steady-pace-${String(opt.value).replace('.', '-')}`}
                        aria-pressed={paceMinutes === opt.value}
                        onClick={() => setPaceMinutes(opt.value)}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="mix-steady-reseed-check">
                  <input
                    type="checkbox"
                    data-testid="mix-steady-reseed"
                    checked={!bothReseedDisabled && closeFarmReseed}
                    disabled={bothReseedDisabled}
                    onChange={(e) => setCloseFarmReseed(e.target.checked)}
                  />
                  <span>计入农田补种闭环</span>
                </label>
              </div>

              {preview && !preview.ok && (
                <p className="mix-steady-err" role="alert" data-testid="mix-steady-preview-error">{preview.message}</p>
              )}

              {preview?.ok && (
                <div className="mix-steady-preview" data-testid="mix-steady-preview">
                  <p className="mix-steady-preview-model">
                    <strong>{preview.scaled ? '等比共缩编 · 2D 逐单位仿真' : '原规模 2D · 未缩编'}</strong>
                    {!preview.scaled && <span> · 双方均未超过 120 名，按原规模参战。</span>}
                  </p>
                  <div className="mix-steady-preview-stats">
                    <p>
                      <span>A 方：{preview.a.civZh}</span>
                      <span className="num nw">原编 {preview.aOrigTotal} 名 <Icon name="arrow-right" className="ic mix-steady-arrow" /> 实编 {preview.aScaledTotal} 名</span>
                    </p>
                    <p>
                      <span>B 方：{preview.b.civZh}</span>
                      <span className="num nw">原编 {preview.bOrigTotal} 名 <Icon name="arrow-right" className="ic mix-steady-arrow" /> 实编 {preview.bScaledTotal} 名</span>
                    </p>
                    {preview.scaled && (
                      <p className="mix-steady-ratio-row">
                        <span className="num nw">统一缩放 ×{preview.scaleFactor.toFixed(4).replace(/\.?0+$/, '')}</span>
                        <span className="num nw">原兵力比 {preview.origRatio}∶1</span>
                        <span className="num nw">取整后 {preview.scaledRatio}∶1</span>
                      </p>
                    )}
                  </div>
                  {preview.a.trebExcluded && <p className="mix-steady-note">A 方已忽略巨型投石机。</p>}
                  {preview.b.trebExcluded && <p className="mix-steady-note">B 方已忽略巨型投石机。</p>}
                  <p className="mix-steady-note">
                    帝王满战斗科技（A 方 <span className="num nw">{preview.a.techCount} 项</span>、B 方 <span className="num nw">{preview.b.techCount} 项</span>） · 载入将替换双方配置，清除建筑和拉扯。
                  </p>
                </div>
              )}
            </>
          )}
        </div>

        <div ref={footerRef} className="mix-steady-foot">
          <p className="mix-steady-foot-note">
            {mode === 'single-b'
              ? singleBPreview?.ok && singleBPreview.trebExcluded
                ? '仅写入 B 方，保留 A 方、种子与环境。巨投不参战。'
                : '仅写入 B 方，完整保留 A 方、种子与环境。'
              : preview?.ok && (preview.a.trebExcluded || preview.b.trebExcluded)
                ? '已选搭配含巨型投石机，PK 结算自动忽略；将替换双方并清除建筑与拉扯。'
                : '将替换双方配置，清除建筑和拉扯。'}
          </p>
          <button type="button" data-testid="mix-steady-cancel" onClick={closeAndRestore}>取消</button>
          <button
            type="button"
            className="pri"
            data-testid="mix-steady-confirm"
            disabled={confirmDisabled}
            onClick={handleConfirm}
          >
            {mode === 'single-b' ? '填入 B 方并计算' : '替换双方并计算'}
          </button>
        </div>
      </div>
    </div>
  );
}
