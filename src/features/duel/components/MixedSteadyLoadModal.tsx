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
import { Icon } from '../../../shared/ui/Icon';
import {
  computeMixedSteadyPairPreview,
  isReseedApplicableForCiv,
  listFormalImperialOptions,
  loadMixedSteadyEngine,
  matchInitialRouteOption,
  type MixedSteadyEngine,
  type MixedSteadyPreviewResult,
} from '../logic/mixedSteadyLoad';

const PACE_OPTIONS: ReadonlyArray<{ readonly value: FormationSteadyPace; readonly label: string }> = [
  { value: 4.5, label: '稳健 4.5 分' },
  { value: 3, label: '常规 3.0 分' },
  { value: 2, label: '激战 2.0 分' },
];

export interface MixedSteadyLoadModalProps {
  readonly open: boolean;
  readonly core: Core;
  readonly ctx: SimContext;
  readonly trees: Trees;
  readonly initialA: MixedSideInput;
  readonly initialB: MixedSideInput;
  readonly triggerRef: RefObject<HTMLButtonElement>;
  readonly onClose: () => void;
  readonly onConfirm: (preview: Extract<MixedSteadyPreviewResult, { ok: true }>) => void;
}

export function MixedSteadyLoadModal({
  open,
  core,
  ctx,
  trees,
  initialA,
  initialB,
  triggerRef,
  onClose,
  onConfirm,
}: MixedSteadyLoadModalProps) {
  const [engine, setEngine] = useState<MixedSteadyEngine | null>(null);
  const [loadStatus, setLoadStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [aCiv, setACiv] = useState(initialA.civ);
  const [bCiv, setBCiv] = useState(initialB.civ);
  const [aKey, setAKey] = useState('');
  const [bKey, setBKey] = useState('');
  const [paceMinutes, setPaceMinutes] = useState<FormationSteadyPace>(3);
  const [closeFarmReseed, setCloseFarmReseed] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const dialogRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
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
  const aCivZh = civByEn(aCiv)?.zh ?? aCiv;
  const bCivZh = civByEn(bCiv)?.zh ?? bCiv;
  const aReseed = isReseedApplicableForCiv(aCiv);
  const bReseed = isReseedApplicableForCiv(bCiv);
  const bothReseedDisabled = !aReseed.applicable && !bReseed.applicable;

  const preview: MixedSteadyPreviewResult | null = useMemo(() => {
    if (!open || !engine || !aOption || !bOption) return null;
    return computeMixedSteadyPairPreview({
      engine,
      ctx,
      core,
      trees,
      aCiv,
      aCivZh,
      aOption,
      bCiv,
      bCivZh,
      bOption,
      paceMinutes,
      closeFarmReseed: bothReseedDisabled ? false : closeFarmReseed,
    });
  }, [aCiv, aCivZh, aOption, bCiv, bCivZh, bOption, bothReseedDisabled, closeFarmReseed, core, ctx, engine, open, paceMinutes, trees]);

  if (!open) return null;

  const closeAndRestore = () => {
    const capturedSession = sessionRef.current;
    onClose();
    requestAnimationFrame(() => {
      if (mountedRef.current && sessionRef.current === capturedSession && triggerRef.current?.isConnected) {
        triggerRef.current.focus({ preventScroll: true });
      }
    });
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      // 若内层 CivPicker 弹层打开，先由内层消费 Esc，外层不关闭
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

  const handleConfirm = () => {
    if (!preview?.ok || submitting) return;
    setSubmitting(true);
    onConfirm(preview);
  };

  const renderSide = (side: 'a' | 'b') => {
    const isA = side === 'a';
    const label = isA ? 'A 方文明' : 'B 方文明';
    const civ = isA ? aCiv : bCiv;
    const key = isA ? aKey : bKey;
    const options = isA ? aOptions : bOptions;
    const reseedInfo = isA ? aReseed : bReseed;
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
          <select
            id={routeInputId}
            data-testid={`mix-steady-route-${side}`}
            value={key}
            disabled={loadStatus !== 'ready' || options.length === 0}
            onChange={(e) => (isA ? setAKey(e.target.value) : setBKey(e.target.value))}
          >
            <option value="">
              {options.length === 0 && loadStatus === 'ready' ? '没有可用的正式搭配，请更换文明。' : '请选择帝王搭配'}
            </option>
            {options.map((opt) => (
              <option key={opt.key} value={opt.key}>{opt.label}</option>
            ))}
          </select>
        </div>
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
          <h2 id="mix-steady-modal-title" ref={titleRef} tabIndex={-1}>200 人口稳态对决</h2>
          <button type="button" className="mix-steady-close" aria-label="关闭弹窗" onClick={closeAndRestore}>
            <Icon name="x" />
          </button>
        </div>

        <div className="mix-steady-body">
          {loadStatus === 'loading' && (
            <p className="mix-steady-state" aria-busy="true" data-testid="mix-steady-loading">正在加载帝王搭配…</p>
          )}
          {loadStatus === 'error' && (
            <div className="mix-steady-err" role="alert" data-testid="mix-steady-load-error">
              <p><strong>帝王搭配加载失败</strong> · 现有双方配置已保留。</p>
              <button type="button" onClick={() => { setLoadStatus('loading'); runLoad(sessionRef.current, true); }}>重试</button>
            </div>
          )}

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
        </div>

        <div className="mix-steady-foot">
          <button type="button" data-testid="mix-steady-cancel" onClick={closeAndRestore}>取消</button>
          <button
            type="button"
            className="pri"
            data-testid="mix-steady-confirm"
            disabled={!preview?.ok || loadStatus !== 'ready' || submitting}
            onClick={handleConfirm}
          >
            载入并计算
          </button>
        </div>
      </div>
    </div>
  );
}
