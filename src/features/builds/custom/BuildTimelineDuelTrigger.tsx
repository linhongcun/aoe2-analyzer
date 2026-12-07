/**
 * 经典预置时间线（BuildTimelineView）顶部操作条的「送入单位 PK」延迟加载触发器（issue 1959）。
 * 严守零冷载增量：静态白名单绝不引入 sandboxDuelExport / SandboxDuelExportModal / trees.json / datEffects。
 */
import { useCallback, useEffect, useRef, useState, type ComponentType, type MouseEvent } from 'react';
import { loadTrees } from '../../../data';
import { CORE } from '../../../data/core';
import type { BuildTimeline } from '../../../domain/buildSim';
import type { SandboxSnapshotLookup } from '../../../domain/sandboxSnapshot';
import type { Trees } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';
import type { SandboxDuelExportModalProps } from './SandboxDuelExportModal';

export interface BuildTimelineDuelTriggerProps {
  readonly timeline: BuildTimeline;
  readonly civ: string;
  readonly labelZh: string;
  readonly disabled?: boolean;
}

interface LoadedBundle {
  readonly trees: Trees;
  readonly Modal: ComponentType<SandboxDuelExportModalProps>;
  readonly lookup: SandboxSnapshotLookup;
}

export function BuildTimelineDuelTrigger({ timeline, civ, labelZh, disabled = false }: BuildTimelineDuelTriggerProps) {
  const [open, setOpen] = useState(false);
  const [prevCtx, setPrevCtx] = useState({ timeline, civ });
  if (prevCtx.timeline !== timeline || prevCtx.civ !== civ) {
    setPrevCtx({ timeline, civ });
    if (open) setOpen(false);
  }
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [loaded, setLoaded] = useState<LoadedBundle | null>(null);
  const [triggerEl, setTriggerEl] = useState<HTMLButtonElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const startLoadAndOpen = async () => {
    if (loaded) {
      setLoadError(false);
      setOpen(true);
      return;
    }
    setLoading(true);
    setLoadError(false);
    try {
      const [trees, modalMod, lookupMod, datMod] = await Promise.all([
        loadTrees(),
        import('./SandboxDuelExportModal'),
        import('../../../domain/sandboxSnapshotLookup'),
        import('../../../domain/datEffects'),
      ]);
      if (!mountedRef.current) return;
      const lookup = lookupMod.buildSnapshotDataLookup(CORE, datMod.DAT.civs);
      setLoaded({ trees, Modal: modalMod.SandboxDuelExportModal, lookup });
      setOpen(true);
    } catch {
      if (!mountedRef.current) return;
      setLoadError(true);
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  };

  const handleClick = (e: MouseEvent<HTMLButtonElement>) => {
    if (disabled || loading) return;
    triggerRef.current = e.currentTarget;
    setTriggerEl(e.currentTarget);
    void startLoadAndOpen();
  };

  const handleClose = useCallback((restoreFocus: boolean) => {
    setOpen(false);
    const target = triggerRef.current;
    if (restoreFocus && target && target.isConnected) {
      requestAnimationFrame(() => target.focus({ preventScroll: true }));
    }
  }, []);

  return (
    <>
      <button type="button" className="tl-duel-btn ds-row" data-t="tl-launch-duel" data-testid="tl-launch-duel" disabled={disabled || loading} onClick={handleClick}>
        <Icon name="swords" />
        <span>{loading ? '加载单位 PK 导出中…' : '取某时刻部队送入单位 PK'}</span>
      </button>
      {loadError && (
        <div className="tl-duel-err ds-row ds-tone-bad" role="alert" data-testid="tl-duel-load-error">
          <Icon name="circle-alert" />
          <span>科技树与单位 PK 导出组件加载失败，请重试。</span>
          <button type="button" className="tl-duel-retry ds-row-sm" onClick={() => void startLoadAndOpen()}>
            <Icon name="refresh-cw" />
            <span>重试加载</span>
          </button>
        </div>
      )}
      {open && loaded && (
        <loaded.Modal
          open
          mode="single"
          core={CORE}
          trees={loaded.trees}
          lookup={loaded.lookup}
          timelineA={timeline}
          civA={civ}
          labelA={labelZh}
          triggerEl={triggerEl}
          onClose={handleClose}
        />
      )}
    </>
  );
}
