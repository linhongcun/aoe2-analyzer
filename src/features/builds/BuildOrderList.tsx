import { useEffect, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { civByEn } from '../../data';
import { Breadcrumbs } from '../../shared/ui/layout';
import FeedbackLink from '../../shared/ui/FeedbackLink';
import { Icon } from '../../shared/ui/Icon';
import '../../shared/ui/toolPageHeader.css';
import { SandboxEnvStep } from './SandboxEnvStep';
import { SandboxScienceFooter } from './SandboxScienceFooter';
import CustomBuildLoader from './custom/CustomBuildLoader';
import { forwardPendingLegacyAutoPreviewCancel, markSandboxAutoPreviewCancelled } from './custom/sandboxHistoryStore';
import {
  buildCleanedSandboxSearchParams,
  hasPendingSandboxLegacyClean,
  SANDBOX_CUSTOM_TARGET_KEYS,
  SANDBOX_LEGACY_AB_B_KEYS,
  willCleanToStrictEmptySandboxSearch,
} from './sandboxLegacyKeys';
import './sandboxPrimitives.css';

type SandboxLocationState = { readonly sandboxLegacyNotice?: string } | null;

/** #/sandbox：单一自由推演工作区与旧方案对比/经典开局链接优雅降级（父壳仅清洗已退役参数，严禁删改地图或开局参数）。 */
export default function BuildOrderList() {
  const [sp, setSp] = useSearchParams();
  const location = useLocation();
  const activeCiv = civByEn(sp.get('civ') ?? '');
  const locState = location.state as SandboxLocationState;
  const hasMapParam = Boolean(sp.get('map')?.trim());
  const [coldCancelled, setColdCancelled] = useState(false);

  const isLegacyAbMode = sp.get('mode') === 'ab';
  const hasLegacyAbBKeys = SANDBOX_LEGACY_AB_B_KEYS.some((k) => sp.has(k));
  const hasLegacyClassicBKeys = sp.has('b_bo') || sp.has('b_kind');
  const hasLegacyAb = isLegacyAbMode || hasLegacyAbBKeys || hasLegacyClassicBKeys;
  const hasLegacyBo = sp.has('bo');
  const hasLegacyOtherMode = sp.has('mode') && sp.get('mode') !== 'custom' && sp.get('mode') !== 'ab';
  const hasLegacyView = sp.has('view');
  const hasLegacyClassicNotice = hasLegacyBo || hasLegacyOtherMode || hasLegacyView;
  const needCleanLegacy = hasPendingSandboxLegacyClean(sp);
  const hasCustomTargetKeys = SANDBOX_CUSTOM_TARGET_KEYS.some((k) => sp.has(k));
  const hasPreservedSideA = hasCustomTargetKeys || Boolean(activeCiv) || hasMapParam;

  const pendingLegacyText = hasLegacyAb
    ? hasPreservedSideA
      ? '方案对比功能已下线，已保留方案 A 配置并进入自由推演；如需对比多套方案，可打开两个标签页。'
      : '方案对比功能已下线，已为您进入自由推演；如需对比多套方案，可打开两个标签页。'
    : hasLegacyClassicNotice
      ? activeCiv || hasMapParam
        ? '经典开局预设已下线，已保留文明与地图环境并进入自由推演。'
        : '经典开局预设已下线，已为您进入自由推演。'
      : null;

  useEffect(() => {
    if (!needCleanLegacy) {
      forwardPendingLegacyAutoPreviewCancel(location.key);
      return;
    }
    const nextState: Record<string, unknown> = { ...((location.state as Record<string, unknown> | null) ?? {}) };
    if (pendingLegacyText) nextState.sandboxLegacyNotice = pendingLegacyText;
    else delete nextState.sandboxLegacyNotice;
    setSp((prev) => buildCleanedSandboxSearchParams(prev), {
      replace: true,
      state: Object.keys(nextState).length ? nextState : undefined,
    });
  }, [needCleanLegacy, pendingLegacyText, setSp, location.state, location.key]);

  const handleCancelColdAutoPreview = () => {
    setColdCancelled(true);
    markSandboxAutoPreviewCancelled(location.key, needCleanLegacy);
  };

  const showAutoPreviewShell = !coldCancelled && willCleanToStrictEmptySandboxSearch(sp);

  const legacyNotice = pendingLegacyText ?? locState?.sandboxLegacyNotice ?? null;

  const selectCiv = (en: string) => {
    if ((sp.get('civ') ?? '') === en) return;
    setSp(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (en) next.set('civ', en);
        else next.delete('civ');
        return next;
      },
      { replace: true },
    );
  };

  return (
    <section className="pane" id="builds">
      <header className="tool-head bo-catalog-head sbx-hero">
        <Breadcrumbs />
        <h1 className="page-heading bo-catalog-title tool-page-title">沙盘</h1>
        <p className="bo-catalog-lede tool-page-lead">选好文明与地图，按目标自由推演开局流程与经济曲线。</p>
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
          environment={<SandboxEnvStep activeCiv={activeCiv} onSelectCiv={selectCiv} />}
          expectAutoPreview={showAutoPreviewShell}
          autoPreviewCancelled={coldCancelled}
          onCancelAutoPreview={handleCancelColdAutoPreview}
        />
        <SandboxScienceFooter />
      </div>
      <p className="bo-feedback-empty">
        <FeedbackLink kind="data" />
      </p>
    </section>
  );
}
