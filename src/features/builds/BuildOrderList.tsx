import { useEffect, useMemo, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { civByEn } from '../../data';
import { getSandboxMapPhysicalModel, isSandboxSupportedMapId, resolveBuildMapEnv, type ResolvedBuildMapEnv } from '../../domain/buildMapEnv';
import { hasMapHerdChoice } from '../../domain/mapHerdPresets';
import type { DistanceTier, MapHerdPresetId } from '../../domain/mapModelTypes';
import { Breadcrumbs } from '../../shared/ui/layout';
import FeedbackLink from '../../shared/ui/FeedbackLink';
import { Icon } from '../../shared/ui/Icon';
import { BuildModeBar, type BuildMode } from './BuildModeBar';
import { SandboxEnvStep } from './SandboxEnvStep';
import { SandboxScienceFooter } from './SandboxScienceFooter';
import CustomBuildLoader from './custom/CustomBuildLoader';
import { SANDBOX_AB_B_KEYS, SANDBOX_LEGACY_CLASSIC_KEYS, type SandboxMode } from './custom/sandboxAbTypes';
import { useBuildMapNotice } from './useBuildMapNotice';
import './sandboxPrimitives.css';

type LatchedLegacyNotice = { readonly cleanSearch: string; readonly text: string };

const CUSTOM_TARGET_KEYS = ['age', 'bld', 'tech', 'loom', 'prod', 'ft', 'mkt', 'maint', 'deer', 'ov', 'ev', 'hz'] as const;

function buildCleanedSearchParams(
  prev: URLSearchParams,
  opts: {
    hasLegacyBo: boolean;
    hasLegacyMode: boolean;
    needCleanMap: boolean;
    mapEnv: ResolvedBuildMapEnv;
    hasCustomTargetKeys: boolean;
  },
): URLSearchParams {
  const next = new URLSearchParams(prev);
  for (const key of SANDBOX_LEGACY_CLASSIC_KEYS) next.delete(key);
  if (opts.hasLegacyMode) next.delete('mode');
  if (opts.hasLegacyBo && !opts.hasCustomTargetKeys) {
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

/** #/sandbox：默认直达自由推演，二模式切换（自由推演 / 方案对比）与旧经典开局链接优雅降级（issue 2012）。 */
export default function BuildOrderList() {
  const [sp, setSp] = useSearchParams();
  const location = useLocation();
  const isAbMode = sp.get('mode') === 'ab';
  const activeMode: SandboxMode = isAbMode ? 'ab' : 'custom';
  const rawSearch = sp.toString();

  const mapEnv = useMemo(() => resolveBuildMapEnv(sp.get('map'), sp.get('tier')), [sp]);
  const activeCiv = civByEn(sp.get('civ') ?? '');
  const locState = location.state as { buildsInvalidMapNotice?: string } | null;
  const { mapStatusNotice, clearUnmodeledNotice, clearAllMapNotices } = useBuildMapNotice(mapEnv, locState?.buildsInvalidMapNotice ?? null);

  const hasLegacyBo = !isAbMode && sp.has('bo');
  const hasLegacyMode = !isAbMode && sp.has('mode') && sp.get('mode') !== 'custom' && sp.get('mode') !== 'ab';
  const hasLegacyView = !isAbMode && sp.has('view');
  const hasLegacyVar = !isAbMode && sp.has('var');
  const hasLegacyBKeys = !isAbMode && (sp.has('b_bo') || sp.has('b_kind'));
  const needCleanLegacy = hasLegacyBo || hasLegacyMode || hasLegacyView || hasLegacyVar || hasLegacyBKeys;
  const needCleanMap = !isAbMode && mapEnv.shouldCleanUrl;
  const hasCustomTargetKeys = CUSTOM_TARGET_KEYS.some((k) => sp.has(k));

  const pendingLegacyText =
    !isAbMode && (hasLegacyBo || hasLegacyMode || hasLegacyView)
      ? activeCiv || mapEnv.kind === 'modeled'
        ? '经典开局预设已下线，已保留文明与地图环境并进入自由推演。'
        : '经典开局预设已下线，已为您进入自由推演。'
      : null;

  const expectedCleanSearch = useMemo(
    () =>
      needCleanLegacy || needCleanMap
        ? buildCleanedSearchParams(sp, { hasLegacyBo, hasLegacyMode, needCleanMap, mapEnv, hasCustomTargetKeys }).toString()
        : rawSearch,
    [sp, needCleanLegacy, needCleanMap, hasLegacyBo, hasLegacyMode, mapEnv, hasCustomTargetKeys, rawSearch],
  );

  const [latchedLegacy, setLatchedLegacy] = useState<LatchedLegacyNotice | null>(null);
  if (!isAbMode && pendingLegacyText) {
    if (!latchedLegacy || latchedLegacy.cleanSearch !== expectedCleanSearch || latchedLegacy.text !== pendingLegacyText) {
      setLatchedLegacy({ cleanSearch: expectedCleanSearch, text: pendingLegacyText });
    }
  } else if (latchedLegacy && (isAbMode || (!needCleanLegacy && rawSearch !== latchedLegacy.cleanSearch))) {
    setLatchedLegacy(null);
  }

  useEffect(() => {
    if (isAbMode || (!needCleanLegacy && !needCleanMap)) return;
    const nextState: Record<string, unknown> = { ...((location.state as Record<string, unknown> | null) ?? {}) };
    if (mapEnv.kind === 'unknown' && mapEnv.notice) nextState.buildsInvalidMapNotice = mapEnv.notice;
    setSp(
      (prev) => buildCleanedSearchParams(prev, { hasLegacyBo, hasLegacyMode, needCleanMap, mapEnv, hasCustomTargetKeys }),
      { replace: true, state: Object.keys(nextState).length ? nextState : location.state },
    );
  }, [isAbMode, needCleanLegacy, needCleanMap, hasLegacyBo, hasLegacyMode, mapEnv, hasCustomTargetKeys, setSp, location.state]);

  const legacyNotice = !isAbMode
    ? (pendingLegacyText ?? (latchedLegacy && rawSearch === latchedLegacy.cleanSearch ? latchedLegacy.text : null))
    : null;

  const selectCiv = (en: string) => {
    setLatchedLegacy(null);
    clearUnmodeledNotice();
    const next = new URLSearchParams(sp);
    if (en) next.set('civ', en);
    else next.delete('civ');
    setSp(next, { replace: true });
  };

  const selectMap = (mapId: string | null) => {
    setLatchedLegacy(null);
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
    setLatchedLegacy(null);
    const next = new URLSearchParams(sp);
    next.set('map', mapEnv.mapId);
    if (tier === 'typical') next.delete('tier');
    else next.set('tier', tier);
    setSp(next, { replace: true });
  };

  const setMode = (mode: BuildMode) => {
    setLatchedLegacy(null);
    const next = new URLSearchParams(sp);
    next.delete('view');
    next.delete('step');
    if (mode === 'ab') {
      next.set('mode', 'ab');
    } else {
      next.delete('mode');
      for (const k of SANDBOX_AB_B_KEYS) next.delete(k);
      for (const k of SANDBOX_LEGACY_CLASSIC_KEYS) next.delete(k);
      if (!CUSTOM_TARGET_KEYS.some((k) => next.has(k))) next.delete('v');
      if (mapEnv.kind !== 'modeled' || !hasMapHerdChoice(mapEnv.model)) next.delete('herd');
    }
    setSp(next, { replace: false });
  };

  const activeHerd: MapHerdPresetId =
    !isAbMode && mapEnv.kind === 'modeled' && hasMapHerdChoice(mapEnv.model) && sp.get('herd')?.trim() === 'cow' ? 'cow' : 'sheep';

  return (
    <section className="pane" id="builds">
      <Breadcrumbs />
      <header className="bo-catalog-head">
        <p className="ds-kicker">
          <span className="ds-diamond" aria-hidden="true" />
          <span>SANDBOX · DE {__DATA_SOURCES__.patch.build}</span>
        </p>
        <h1 className="page-heading bo-catalog-title">沙盘</h1>
        <p className="bo-catalog-lede">选好文明与地图，按目标自由推演开局流程，或对比两套方案的差距。</p>
      </header>
      <div className="sbx-shell">
        {legacyNotice && (
          <p className="bo-legacy-notice note" role="status" data-testid="bo-legacy-notice">
            <Icon name="info" />
            <span>{legacyNotice}</span>
          </p>
        )}
        <SandboxEnvStep
          isAbMode={isAbMode}
          activeCiv={activeCiv}
          mapEnv={mapEnv}
          activeHerd={activeHerd}
          mapStatusNotice={mapStatusNotice}
          onSelectCiv={selectCiv}
          onSelectMap={selectMap}
          onSelectTier={selectTier}
        />
        <h2 className="sr-only">{activeMode === 'custom' ? '自由推演配置' : '方案对比工作台'}</h2>
        <BuildModeBar mode={activeMode} onChange={setMode} />
        <div id={`bo-panel-${activeMode}`} role="tabpanel" aria-labelledby={`bo-tab-${activeMode}`}>
          <CustomBuildLoader activeMode={activeMode} />
        </div>
        <SandboxScienceFooter />
      </div>
      <p className="bo-feedback-empty">
        <FeedbackLink kind="data" />
      </p>
    </section>
  );
}
