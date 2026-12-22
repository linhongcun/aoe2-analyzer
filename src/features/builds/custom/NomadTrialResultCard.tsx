/** 标准游牧 1v1 首名新训村民试算结果卡：青色首民摘要、事件序列、精准恢复卡与录像对照。 */
import { useEffect } from 'react';
import { civByEn } from '../../../data';
import type { Stock } from '../../../domain/buildSim';
import { formatNomadClockSec, NOMAD_TIER_LABELS, type NomadFirstVillagerTrialResult } from '../../../domain/nomadTrial';
import type { StartOverrideField } from '../../../domain/sandboxStartConfig';
import { Icon } from '../../../shared/ui/Icon';
import { useShareLink } from '../../../shared/ui/useShareLink';
import { customBuildShareUrl, type CustomBuildDraft } from './customBuildCodec';
import { buildSandboxReturnMapHref, formatOriginBannerZh } from './sandboxMapCodec';
import { SandboxNoticeBox, SandboxOriginBanner, SandboxStaleBanner } from './sandboxUiParts';

const fmtStock = (s: Readonly<Stock>) => `${Math.round(s.food)} / ${Math.round(s.wood)} / ${Math.round(s.gold)} / ${Math.round(s.stone)}`;
const fmtSec2 = (sec: number) => (Math.round(sec * 100 + 1e-9) / 100).toFixed(2);

export function NomadTrialResultCard({
  draft,
  result,
  shareQuery,
  isDirty,
  isSolving,
  solverError,
  previewOk,
  suppressAlert = false,
  onGenerate,
  onEditStart,
  onAdjustStartField,
  onResetPreset,
  onRecoverStandard,
}: {
  readonly draft: CustomBuildDraft;
  readonly result: NomadFirstVillagerTrialResult;
  readonly shareQuery: string;
  readonly isDirty: boolean;
  readonly isSolving: boolean;
  readonly solverError: boolean;
  readonly previewOk: boolean;
  readonly suppressAlert?: boolean;
  readonly onGenerate: () => void;
  readonly onEditStart: () => void;
  readonly onAdjustStartField: (field: StartOverrideField) => void;
  readonly onResetPreset: () => void;
  readonly onRecoverStandard: (triggerEl: HTMLElement | null) => void;
}) {
  const civZh = civByEn(result.civ)?.zh ?? '通用文明';
  const tierZh = NOMAD_TIER_LABELS[result.tier];
  const canShare = result.status === 'completed' && !isDirty && !isSolving && !solverError && previewOk;
  const share = useShareLink({
    stateKey: canShare ? shareQuery : 'blocked',
    maxLength: 1000,
    successMessage: '已复制标准游牧 1v1 试算，只到首名新训村民。',
    failureMessage: '未能自动复制。标准游牧 1v1 仅算至首名新训村民完成，不含升城卡点分析。已选中完整链接，请手动复制。',
  });
  const { reset: shareReset, copied: shareCopied } = share;
  useEffect(() => {
    if (!canShare) shareReset();
  }, [canShare, shareReset]);
  useEffect(() => {
    if (!shareCopied) return;
    const timer = setTimeout(shareReset, 2400);
    return () => clearTimeout(timer);
  }, [shareCopied, shareReset]);

  const copyTrialLink = () => {
    if (canShare) void share.copy(customBuildShareUrl(shareQuery, document.baseURI));
  };
  const originBanner = formatOriginBannerZh(draft.mapOrigin ?? null, draft.mapId);
  const originHref = draft.mapOrigin ? buildSandboxReturnMapHref({ origin: draft.mapOrigin, mapId: draft.mapId }) : null;
  const alertRole = suppressAlert ? 'status' : 'alert';

  const dropDeficitHeadline =
    result.status === 'cannot_drop_tc'
      ? `无法落基 · ${result.deficits.map((d) => `缺 ${Math.round(d.shortfall)} ${d.res === 'wood' ? '木' : '石'}`).join('、')}`
      : result.status === 'cannot_train_food'
        ? `首民未入列 · 缺 ${Math.round(result.deficits[0]?.shortfall ?? 0)} 食`
        : result.status === 'cannot_train_pop'
          ? '人口已满，无法入列'
          : result.blockedReason?.headlineZh ?? '首民试算完成';
  const statusBadgeText = solverError ? '生成失败' : isDirty ? '方案已过期' : result.status === 'completed' ? '首民试算完成' : dropDeficitHeadline;

  return (
    <section
      className={`cbo-result sbx-nomad-result${isDirty ? ' is-stale' : ''}`}
      aria-labelledby="cbo-result-heading"
      data-testid="nomad-trial-result"
      data-nomad-status={result.status}
    >
      <header className="cbo-result-head ds-row-wrap">
        <div>
          <h3 id="cbo-result-heading" tabIndex={-1}>
            {civZh} · 标准游牧 <span className="num nw">1v1</span> · {tierZh}
          </h3>
          <p className="note">
            <span className="num nw">3 名</span>散民 · <span className="num nw">0 斥候</span> · 首民条件试算 · 数据{' '}
            <span className="num nw">DE {__DATA_SOURCES__.patch.build}</span>
            {result.walkToTcMaxTiles !== null && <> · 汇合最远可走 <span className="num nw">{result.walkToTcMaxTiles.toFixed(2)} 格</span></>}
          </p>
        </div>
        <span className="cbo-basis-badge ds-field-label" data-testid="nomad-trial-basis">标准游牧 1v1 · 仅算至首名新训村民完成，不含升城卡点分析</span>
        <span className={`cbo-status ${isDirty ? 'is-stale' : result.status === 'completed' ? 'is-good' : 'is-bad'}`} data-testid="nomad-trial-status-badge">
          {statusBadgeText}
        </span>
        <div className="cbo-actions sbx-trial-actions">
          <button type="button" className="cbo-edit" onClick={onEditStart}>
            <Icon name="filter" /> 修改起点
          </button>
          <button
            type="button"
            className="cbo-copy"
            data-testid="nomad-copy-trial-link"
            disabled={!canShare}
            aria-describedby={!canShare ? 'nomad-share-disabled-note' : undefined}
            onClick={copyTrialLink}
          >
            <Icon name={shareCopied ? 'check' : 'copy'} /> {shareCopied ? '已复制' : '复制试算链接'}
          </button>
        </div>
      </header>

      <SandboxOriginBanner banner={originBanner} href={originHref} testId="nomad-result-origin-banner" />

      {isDirty && (
        <SandboxStaleBanner
          title="条件已变更，旧结果已过期。"
          body="刷新会还原链接中的方案。"
          bodyId="nomad-share-disabled-note"
          buttonLabel={isSolving ? '正在实算…' : '重新算至首民'}
          disabled={isSolving || !previewOk}
          onRegenerate={onGenerate}
        />
      )}
      {!isDirty && !canShare && (
        <p id="nomad-share-disabled-note" className="note">当前试算尚未到达首名新训村民完成，修正起点并重算通过后可复制试算链接。</p>
      )}
      {canShare && share.status && <p {...share.statusProps} className="cbo-share-status" data-testid="nomad-share-status">{share.status}</p>}
      {canShare && share.manualLink && (
        <textarea aria-label="手动复制开局链接" data-testid="nomad-manual-copy" readOnly value={share.manualLink} onFocus={(e) => e.currentTarget.select()} />
      )}

      <div className={`cbo-result-body${isDirty ? ' is-stale' : ''}`} data-testid="cbo-result-body">
        {result.status === 'completed' && result.firstVilCompleteAtSec !== null && result.tcCompleteAtSec !== null && (
          <div className="sbx-nomad-hero" data-testid="nomad-completed-summary">
            <div className="sbx-nomad-hero-main">
              <span>首名新训村民完成</span>
              <strong className="num nw" data-testid="nomad-first-vil-time">{formatNomadClockSec(result.firstVilCompleteAtSec)}</strong>
            </div>
            <div className="sbx-nomad-hero-sub">
              {(
                [
                  ['首城建成', 'nomad-tc-done-time', formatNomadClockSec(result.tcCompleteAtSec)],
                  ['人数变化', 'nomad-pop-change', `${result.startVillagers} 至 ${result.endVillagers} 民`],
                  ['结束时库存（食/木/金/石）', 'nomad-end-stock', fmtStock(result.endStock)],
                ] as const
              ).map(([label, testId, val]) => (
                <div key={testId}>
                  <span>{label}</span>
                  <strong className="num nw" data-testid={testId}>{val}</strong>
                </div>
              ))}
            </div>
          </div>
        )}

        {result.status === 'cannot_drop_tc' && (
          <SandboxNoticeBox
            tone="bad"
            icon="circle-alert"
            role={alertRole}
            testId="nomad-cannot-drop-tc"
            title={dropDeficitHeadline}
            body="汇合期间不采集。首城未开工，未扣建造费，尚不能训练村民。"
            actions={
              <>
                {result.deficits.some((d) => d.res === 'wood') && (
                  <button type="button" className="cbo-start-notice-btn is-primary nw" data-testid="nomad-fix-wood" onClick={() => onAdjustStartField('wood')}>调整木材</button>
                )}
                {result.deficits.some((d) => d.res === 'stone') && (
                  <button type="button" className="cbo-start-notice-btn is-primary nw" data-testid="nomad-fix-stone" onClick={() => onAdjustStartField('stone')}>调整石料</button>
                )}
                <button type="button" className="cbo-start-notice-btn nw" data-testid="nomad-reset-preset" onClick={onResetPreset}>恢复本档</button>
              </>
            }
          />
        )}
        {result.status === 'cannot_train_food' && (
          <SandboxNoticeBox
            tone="bad"
            icon="circle-alert"
            role={alertRole}
            testId="nomad-cannot-train-food"
            title={dropDeficitHeadline}
            body="首城已建成，食物不足。未付训练费，暂无出民时刻。"
            actions={
              <>
                <button type="button" className="cbo-start-notice-btn is-primary nw" data-testid="nomad-fix-food" onClick={() => onAdjustStartField('food')}>调整食物</button>
                <button type="button" className="cbo-start-notice-btn nw" onClick={onResetPreset}>恢复本档</button>
              </>
            }
          />
        )}
        {result.status === 'cannot_train_pop' && (
          <SandboxNoticeBox
            tone="bad"
            icon="circle-alert"
            role={alertRole}
            testId="nomad-cannot-train-pop"
            title="人口已满，无法入列"
            body="首城已建成。尚无新增住房，未付训练费，暂无出民时刻。"
            actions={
              <>
                <button type="button" className="cbo-start-notice-btn is-primary nw" onClick={onEditStart}>去修正</button>
                <button type="button" className="cbo-start-notice-btn nw" onClick={(e) => onRecoverStandard(e.currentTarget)}>恢复通用标准</button>
              </>
            }
          />
        )}

        {result.loomSkippedReasonZh && <p className="sbx-bf-note" role="status">{result.loomSkippedReasonZh}</p>}

        {result.milestones.length > 0 && (
          <section className="sbx-nomad-timeline" aria-labelledby="sbx-nomad-tl-title" data-testid="nomad-milestones">
            <div className="sbx-bf-card-head">
              <h4 id="sbx-nomad-tl-title"><Icon name="list-ordered" /><span>汇合到首民</span></h4>
              <span className="ds-muted-xs nw">库存按 食 / 木 / 金 / 石</span>
            </div>
            <ol className="sbx-nomad-steps">
              {result.milestones.map((m, idx) => (
                <li key={`${m.kind}-${idx}`} className={`sbx-nomad-step is-${m.kind}`} data-nomad-milestone={m.kind}>
                  <span className="sbx-nomad-step-time num nw">{m.atSec === 0 ? '0:00.00' : formatNomadClockSec(m.atSec)}</span>
                  <div className="sbx-nomad-step-main">
                    <strong>{m.labelZh}</strong>
                    <p>{m.detailZh}</p>
                  </div>
                  <div className="sbx-nomad-step-stock">
                    <span className="num nw">{fmtStock(m.afterStock)}</span>
                    <small className="num nw">人口 {m.popUsed}/{m.popCap}</small>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        )}

        {result.replayReference && (
          <details className="sbx-nomad-ref ds-disclosure ds-disclosure--inset" data-testid="nomad-replay-reference">
            <summary>
              <span className="ds-disclosure-lead">
                <Icon name="database" />
                <span>查看汇合依据与录像统计</span>
              </span>
              <span className="ds-disclosure-end">
                <span className="bo-map-pill num nw">{result.replayReference.sampleMatchCount} 局 · {result.replayReference.observationCount} 观测</span>
                <Icon name="chevron-down" className="ic ds-disclosure-chevron" />
              </span>
            </summary>
            <div className="sbx-nomad-ref-body">
              <p>
                假设：<span className="num nw">3 名</span>散民均能到达同一落城点，到齐同建，期间不采集；移速按{' '}
                <span className="num nw">{result.villagerSpeedTilesPerSec ?? 0.8} 格/秒</span> 计。
              </p>
              <div className="sbx-nomad-ref-grid">
                {(
                  [
                    ['排位录像 · 落基时刻（中位 / P10–P90）', result.replayReference.tcDropFoundationSec],
                    ['排位录像 · 首名村民入列（中位 / P10–P90）', result.replayReference.tcFirstVillagerQueueSec],
                  ] as const
                ).map(([label, stat]) => (
                  <div key={label}>
                    <span>{label}</span>
                    <strong className="num nw">{fmtSec2(stat.p50)} 秒（{fmtSec2(stat.p10)}–{fmtSec2(stat.p90)} 秒）</strong>
                  </div>
                ))}
              </div>
              <p className="sbx-bf-note">{result.replayReference.upperBoundCaveatZh}</p>
            </div>
          </details>
        )}

        <p className="cbo-provenance ds-muted-xs" data-testid="nomad-preserved-goal-note">{result.preservedGoalNoteZh}</p>
      </div>

      <div className={`cbo-mobile-actions${isDirty ? ' is-stale' : ''}`} data-testid="nomad-mobile-bar">
        <button type="button" className="cbo-mobile-secondary" onClick={onEditStart}>
          修改起点<small>返回初始情况</small>
        </button>
        {isDirty ? (
          <button type="button" className="cbo-mobile-primary" disabled={isSolving || !previewOk} onClick={onGenerate}>
            <Icon name="refresh-cw" /> 重新算至首民
          </button>
        ) : (
          <button type="button" className="cbo-mobile-primary" disabled={!canShare} onClick={copyTrialLink}>
            <Icon name={shareCopied ? 'check' : 'copy'} /> {shareCopied ? '已复制' : '复制试算链接'}
          </button>
        )}
      </div>
    </section>
  );
}
