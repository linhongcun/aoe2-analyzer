import { useEffect, useMemo } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { civByEn } from '../../data';
import { getSandboxMapPhysicalModel, isSandboxSupportedMapId, resolveBuildMapEnv, type ResolvedBuildMapEnv } from '../../domain/buildMapEnv';
import { hasMapHerdChoice } from '../../domain/mapHerdPresets';
import type { DistanceTier, MapHerdPresetId } from '../../domain/mapModelTypes';
import { Breadcrumbs } from '../../shared/ui/layout';
import FeedbackLink from '../../shared/ui/FeedbackLink';
import { Icon } from '../../shared/ui/Icon';
import { SandboxEnvStep } from './SandboxEnvStep';
import { SandboxScienceFooter } from './SandboxScienceFooter';
import CustomBuildLoader from './custom/CustomBuildLoader';
import {
  hasPendingSandboxLegacyClean,
  SANDBOX_CUSTOM_TARGET_KEYS,
  SANDBOX_LEGACY_AB_B_KEYS,
  SANDBOX_LEGACY_CLASSIC_KEYS,
} from './sandboxLegacyKeys';
import { useBuildMapNotice } from './useBuildMapNotice';
import './sandboxPrimitives.css';
import './sandbox-d2.css';

type SandboxLocationState = { readonly buildsInvalidMapNotice?: string; readonly sandboxLegacyNotice?: string } | null;

function buildCleanedSearchParams(
  prev: URLSearchParams,
  opts: {
    hasLegacyAb: boolean;
    hasLegacyBo: boolean;
    hasLegacyOtherMode: boolean;
    needCleanMap: boolean;
    mapEnv: ResolvedBuildMapEnv;
    hasCustomTargetKeys: boolean;
  },
): URLSearchParams {
  const next = new URLSearchParams(prev);
  for (const key of SANDBOX_LEGACY_AB_B_KEYS) next.delete(key);
  for (const key of SANDBOX_LEGACY_CLASSIC_KEYS) next.delete(key);
  if (opts.hasLegacyAb || opts.hasLegacyOtherMode) next.delete('mode');
  if ((opts.hasLegacyAb || opts.hasLegacyBo) && !opts.hasCustomTargetKeys) {
    next.delete('step');
    next.delete('v');
  }
  if (opts.needCleanMap) {
    if (opts.mapEnv.kind === 'unknown') next.delete('map');
    next.delete('tier');
    if (opts.mapEnv.kind !== 'modeled') next.delete('herd');
  }
  return next;
}

/** #/sandbox：单一自由推演工作区与旧方案对比/经典开局链接优雅降级（issue 2012 / issue 2014 / issue 2146）。 */
export default function BuildOrderList() {
  const [sp, setSp] = useSearchParams();
  const location = useLocation();

  const rawMapParam = sp.get('map')?.trim() ?? '';
  const isNomadMap = rawMapParam === 'nomad';
  const mapEnv = useMemo<ResolvedBuildMapEnv>(
    () =>
      isNomadMap
        ? {
            kind: 'generic',
            mapId: null,
            tier: 'typical',
            model: null,
            rawMapParam: 'nomad',
            unmodeledCatalogMap: null,
            notice: null,
            shouldCleanUrl: false,
          }
        : resolveBuildMapEnv(sp.get('map'), sp.get('tier')),
    [sp, isNomadMap],
  );
  const activeCiv = civByEn(sp.get('civ') ?? '');
  const locState = location.state as SandboxLocationState;
  const { mapStatusNotice, clearUnmodeledNotice, clearAllMapNotices } = useBuildMapNotice(mapEnv, locState?.buildsInvalidMapNotice ?? null);

  const isLegacyAbMode = sp.get('mode') === 'ab';
  const hasLegacyAbBKeys = SANDBOX_LEGACY_AB_B_KEYS.some((k) => sp.has(k));
  const hasLegacyClassicBKeys = sp.has('b_bo') || sp.has('b_kind');
  const hasLegacyAb = isLegacyAbMode || hasLegacyAbBKeys || hasLegacyClassicBKeys;
  const hasLegacyBo = sp.has('bo');
  const hasLegacyOtherMode = sp.has('mode') && sp.get('mode') !== 'custom' && sp.get('mode') !== 'ab';
  const hasLegacyView = sp.has('view');
  const hasLegacyClassicNotice = hasLegacyBo || hasLegacyOtherMode || hasLegacyView;
  const needCleanLegacy = hasPendingSandboxLegacyClean(sp);
  const needCleanMap = mapEnv.shouldCleanUrl;
  const hasCustomTargetKeys = SANDBOX_CUSTOM_TARGET_KEYS.some((k) => sp.has(k));
  const hasPreservedSideA = hasCustomTargetKeys || Boolean(activeCiv) || mapEnv.kind === 'modeled';

  const pendingLegacyText = hasLegacyAb
    ? hasPreservedSideA
      ? '方案对比功能已下线，已保留方案 A 配置并进入自由推演；如需对比多套方案，可打开两个标签页。'
      : '方案对比功能已下线，已为您进入自由推演；如需对比多套方案，可打开两个标签页。'
    : hasLegacyClassicNotice
      ? activeCiv || mapEnv.kind === 'modeled'
        ? '经典开局预设已下线，已保留文明与地图环境并进入自由推演。'
        : '经典开局预设已下线，已为您进入自由推演。'
      : null;

  useEffect(() => {
    if (!needCleanLegacy && !needCleanMap) return;
    const nextState: Record<string, unknown> = { ...((location.state as Record<string, unknown> | null) ?? {}) };
    if (mapEnv.kind === 'unknown' && mapEnv.notice) nextState.buildsInvalidMapNotice = mapEnv.notice;
    if (pendingLegacyText) nextState.sandboxLegacyNotice = pendingLegacyText;
    else delete nextState.sandboxLegacyNotice;
    setSp(
      (prev) => buildCleanedSearchParams(prev, { hasLegacyAb, hasLegacyBo, hasLegacyOtherMode, needCleanMap, mapEnv, hasCustomTargetKeys }),
      { replace: true, state: Object.keys(nextState).length ? nextState : undefined },
    );
  }, [needCleanLegacy, needCleanMap, hasLegacyAb, hasLegacyBo, hasLegacyOtherMode, mapEnv, hasCustomTargetKeys, pendingLegacyText, setSp, location.state]);

  const legacyNotice = pendingLegacyText ?? locState?.sandboxLegacyNotice ?? null;

  const selectCiv = (en: string) => {
    clearUnmodeledNotice();
    const next = new URLSearchParams(sp);
    if (en) next.set('civ', en);
    else next.delete('civ');
    setSp(next, { replace: true });
  };

  const selectMap = (mapId: string | null) => {
    clearAllMapNotices();
    const next = new URLSearchParams(sp);
    if (mapId && isSandboxSupportedMapId(mapId)) {
      next.set('map', mapId);
      if (!hasMapHerdChoice(getSandboxMapPhysicalModel(mapId))) next.delete('herd');
    } else {
      next.delete('map');
      next.delete('tier');
      next.delete('herd');
    }
    setSp(next, { replace: true });
  };

  const selectTier = (tier: DistanceTier) => {
    if (!mapEnv.mapId) return;
    const next = new URLSearchParams(sp);
    next.set('map', mapEnv.mapId);
    if (tier === 'typical') next.delete('tier');
    else next.set('tier', tier);
    setSp(next, { replace: true });
  };

  const activeHerd: MapHerdPresetId =
    mapEnv.kind === 'modeled' && hasMapHerdChoice(mapEnv.model) && sp.get('herd')?.trim() === 'cow' ? 'cow' : 'sheep';

  return (
    <section className="pane" id="builds">
      <Breadcrumbs />
      <header className="bo-catalog-head sbx-hero">
        <h1 className="page-heading bo-catalog-title">沙盘</h1>
        <p className="bo-catalog-lede">选好文明与地图，按目标自由推演开局流程与经济曲线。</p>
      </header>
      <div className="sbx-shell">
        {legacyNotice && (
          <p className="bo-legacy-notice note" role="status" data-testid="bo-legacy-notice">
            <Icon name="info" />
            <span>{legacyNotice}</span>
          </p>
        )}
        <h2 className="sr-only">自由推演配置</h2>
        <CustomBuildLoader
          environment={
            <SandboxEnvStep
              activeCiv={activeCiv}
              mapEnv={mapEnv}
              nomadActive={isNomadMap}
              activeHerd={activeHerd}
              mapStatusNotice={mapStatusNotice}
              onSelectCiv={selectCiv}
              onSelectMap={selectMap}
              onSelectTier={selectTier}
            />
          }
        />
        <SandboxScienceFooter />
      </div>
      <p className="bo-feedback-empty">
        <FeedbackLink kind="data" />
      </p>
    </section>
  );
}
