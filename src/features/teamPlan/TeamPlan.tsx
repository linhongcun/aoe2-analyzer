import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { civByEn, loadCore, loadTrees } from '../../data';
import type { ProductionContext } from '../../domain/production';
import { decodeTeamPlan, defaultTeamPlan, encodeTeamPlan, teamPlanShareUrl, type TeamPlan } from '../../domain/teamPlan';
import { previewTeamPlanRosterImport } from '../../domain/teamPlanImport';
import { sameRoster, teamBonusesHrefFromRoster, teamFitHrefFromRoster } from '../../domain/teamTransfer';
import { CalcDock } from '../../shared/ui/CalcDock';
import { TeamSections } from '../../shared/ui/TeamSections';
import { ToolPageHeader } from '../../shared/ui/ToolPageHeader';
import { ToolFooter } from '../../shared/ui/ToolShell';
import { PlanEditor } from './PlanEditor';
import { PrintPlan } from './PrintPlan';
import { useShareLink } from '../../shared/ui/useShareLink';
import { handleDynamicImportError, reloadAfterManualReset } from '../../shared/utils/chunkRecoveryBrowser';
import { markTeamPlanReset, readTeamPlanDraft, saveTeamPlanDraft } from '../../shared/utils/teamPlanDrafts';
import { readTeamViewSearch, rememberTeamViewSearch } from '../../shared/utils/teamViewState';
import { stripTeamViewSearch, teamViewHref } from '../../shared/utils/teamViewRoute';
import { PlanImportPanel, planNoticeText } from './PlanImportPanel';
import { NumWrappedText } from '../../shared/ui/widgets';
import {
  isTeamPlanEntryConsumed,
  markTeamPlanEntryConsumed,
  readTeamPlanEntry,
  readTeamPlanNotice,
  stripNoticeKeepEntry,
  withoutTeamPlanEntryNotice,
} from '../../shared/utils/teamPlanEntryState';
import './teamPlan.css';

export { unitOptionLabel } from './teamPlanLabels';

const focusedEntries = new Set<string>();
const asRecord = (state: unknown): Record<string, unknown> =>
  state && typeof state === 'object' && !Array.isArray(state) ? (state as Record<string, unknown>) : {};

export default function TeamPlanPage() {
  const location = useLocation(),
    navigate = useNavigate();
  const domainSearch = stripTeamViewSearch(location.search);
  const decoded = useMemo(() => decodeTeamPlan(domainSearch), [domainSearch]);
  const [ctx, setContext] = useState<ProductionContext | null>(null),
    [loadError, setLoadError] = useState('');
  const [failure, setFailure] = useState<{ key: string; text: string } | null>(null);
  const editError = failure?.key === location.key ? failure.text : '';
  const setEditError = (text: string) => setFailure(text ? { key: location.key, text } : null);
  const returnFocus = useRef(false);
  const focusPlanTitle = useRef(false);
  const focusSharedEditorAfterLoad = useRef(false);
  const skipDraftSaveSearch = useRef<string | null>(null);
  const [replaceConfirmationOpen, setReplaceConfirmationOpen] = useState(false);
  const replaceDialog = useRef<HTMLDialogElement>(null);
  const replaceCancelButton = useRef<HTMLButtonElement>(null);
  const noticeKey = useRef(location.search);
  const entry = decoded.plan ? readTeamPlanEntry(location.state) : null;
  const entryNotice = decoded.plan ? readTeamPlanNotice(location.state) : null;
  const entryConsumed = entry?.kind === 'pending' && isTeamPlanEntryConsumed(location.key);
  useEffect(() => {
    noticeKey.current = location.search;
  }, [location.search]);
  const {
    copy,
    status: notice,
    manualLink,
    reset: resetShare,
    announce,
  } = useShareLink({
    stateKey: location.search,
    successMessage: '链接已复制，包含全部三个阶段与备注。',
    failureMessage: '自动复制失败，请手动复制下方完整链接。',
  });
  useEffect(() => {
    let active = true;
    void Promise.all([loadCore(), loadTrees()])
      .then(([core, trees]) => {
        if (active) setContext({ core, trees });
      })
      .catch((error: unknown) => {
        if (active) handleDynamicImportError(error, () => active && setLoadError('单位资料加载失败，请刷新页面重试。'), { shouldProceed: () => active });
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!ctx || !focusSharedEditorAfterLoad.current) return;
    focusSharedEditorAfterLoad.current = false;
    document.querySelector<HTMLTextAreaElement>('.tp-map [aria-label="计划名称"]')?.focus();
  }, [ctx]);

  const plan = decoded.plan;
  const savedDraft = readTeamPlanDraft();
  const planSearch = plan ? encodeTeamPlan(plan) : null;
  const planParams = new URLSearchParams(domainSearch);
  const domainQuery = domainSearch.startsWith('?') ? domainSearch.slice(1) : domainSearch;
  const isExternalShare = Boolean(plan && !entry && planParams.get('version') === '1' && planParams.has('plan'));
  const hasShareConflict = Boolean(isExternalShare && savedDraft && planSearch !== savedDraft.search);
  const [acceptedShareSearch, setAcceptedShareSearch] = useState<string | null>(() => (hasShareConflict ? null : domainQuery));
  const shareNeedsDecision = Boolean(hasShareConflict && acceptedShareSearch !== domainQuery);
  const localDraft = savedDraft ? decodeTeamPlan('?' + savedDraft.search).plan : null;
  useEffect(() => {
    if (!plan) return;
    if (skipDraftSaveSearch.current === domainQuery) {
      skipDraftSaveSearch.current = null;
      return;
    }
    if (shareNeedsDecision) return;
    saveTeamPlanDraft(plan);
  }, [domainQuery, location.key, plan, planSearch, shareNeedsDecision]);
  useEffect(() => {
    if (plan) rememberTeamViewSearch('plan', domainSearch);
  }, [domainSearch, plan]);
  useEffect(() => {
    const dialog = replaceDialog.current;
    if (replaceConfirmationOpen) {
      if (dialog && !dialog.open) dialog.showModal();
      replaceCancelButton.current?.focus();
    } else if (dialog?.open) dialog.close();
  }, [replaceConfirmationOpen]);
  useEffect(() => {
    if (replaceDialog.current?.open) replaceDialog.current.close();
  }, [location.key]);
  const resolved =
    entry?.kind === 'pending' &&
    plan &&
    sameRoster(
      entry.roster,
      plan.players.map((p) => p.civ),
    );
  const pending = entry?.kind === 'pending' && !entryConsumed && !resolved ? entry : null;
  const focusId = pending?.entryInstanceId;
  useLayoutEffect(() => {
    if (focusId && !focusedEntries.has(focusId)) {
      focusedEntries.add(focusId);
      document.getElementById('tp-import-heading')?.focus({ preventScroll: true });
    } else if (returnFocus.current) {
      returnFocus.current = false;
      document.querySelector<HTMLElement>('[aria-label="团队能力"] [aria-current="page"]')?.focus({ preventScroll: true });
    } else if (focusPlanTitle.current) {
      focusPlanTitle.current = false;
      document.getElementById('tp-title')?.focus({ preventScroll: true });
    }
  }, [focusId, location.key]);

  useEffect(() => {
    if (!entryConsumed && !resolved) return;
    navigate(
      { pathname: '/team-fit', search: location.search },
      {
        replace: true,
        state: { ...asRecord(withoutTeamPlanEntryNotice(location.state)), teamPlanNotice: { v: 1, kind: entryConsumed ? 'reverted' : 'same-resolved' } },
      },
    );
  }, [entryConsumed, resolved, location.key, location.search, location.state, navigate]);

  const update = (nextPlan: TeamPlan, push = false) => {
    try {
      const href = teamViewHref('plan', encodeTeamPlan(nextPlan));
      const targetSearch = new URL(href, 'https://local.invalid').search;
      if (!shareNeedsDecision) setAcceptedShareSearch(encodeTeamPlan(nextPlan));
      navigate(href, push ? { state: undefined } : { replace: true, state: stripNoticeKeepEntry(location.state) });
      noticeKey.current = targetSearch;
      resetShare();
      setEditError('');
      return true;
    } catch (error) {
      setEditError(error instanceof Error ? error.message : '本次修改超出范围，原计划已保留。');
      return false;
    }
  };
  const share = async () => {
    if (!plan) return;
    let url: string;
    try {
      url = teamPlanShareUrl(plan, document.baseURI);
    } catch (error) {
      setEditError(error instanceof Error ? error.message : '无法生成完整链接。');
      return;
    }
    await copy(url);
  };

  const returnToLocalDraft = () => {
    const localSearch = savedDraft?.search ?? '';
    const href = teamViewHref('plan', localSearch);
    skipDraftSaveSearch.current = localSearch;
    setAcceptedShareSearch(localSearch);
    focusPlanTitle.current = true;
    setReplaceConfirmationOpen(false);
    navigate(href, { replace: true, state: undefined });
  };

  const replaceLocalDraft = () => {
    if (!plan || !shareNeedsDecision) return;
    markTeamPlanReset();
    saveTeamPlanDraft(plan);
    setAcceptedShareSearch(domainQuery);
    setReplaceConfirmationOpen(false);
    announce('已用分享计划替换本地草稿。', location.search);
  };
  const continueEditingSharedPlan = () => {
    const titleField = document.querySelector<HTMLTextAreaElement>('.tp-map [aria-label="计划名称"]');
    if (titleField) titleField.focus();
    else focusSharedEditorAfterLoad.current = true;
  };

  const validCivs = plan ? plan.players.map((player) => player.civ).filter((civ) => civByEn(civ) !== undefined) : [];
  const civsReady = plan !== null && plan.players.length > 0 && plan.players.every((player) => civByEn(player.civ) !== undefined);
  const fitSearch = readTeamViewSearch('fit');
  const bonusesSearch = readTeamViewSearch('bonuses');
  const planViewSearch = readTeamViewSearch('plan');
  const destinations = {
    fit: { to: fitSearch === null ? teamFitHrefFromRoster(validCivs) : teamViewHref('fit', fitSearch) },
    bonuses: {
      to:
        bonusesSearch !== null
          ? teamViewHref('bonuses', bonusesSearch)
          : civsReady && plan
          ? teamBonusesHrefFromRoster(
              plan.players.map((player) => player.civ),
              plan.activeAge,
            )
          : '/team-fit?view=bonuses',
      state: civsReady ? { tbRosterExplicit: true } : undefined,
    },
    plan: { to: teamViewHref('plan', planViewSearch ?? domainSearch) },
  };
  const importPreview = plan && pending ? previewTeamPlanRosterImport(plan, pending.roster) : null;

  const confirmImport = () => {
    if (!pending || !importPreview) return;
    const merged = importPreview.merged;
    if (!merged) {
      setEditError('暂时无法新增玩家：仍有已移除玩家被任务引用。请先取消或重新分配这些认领。');
      return;
    }
    let search: string;
    try {
      search = encodeTeamPlan(merged);
      const roundtrip = decodeTeamPlan('?' + search);
      if (!roundtrip.plan) throw new Error('导入结果无法完整编码。');
    } catch (error) {
      setEditError(error instanceof Error ? error.message : '导入结果无法完整编码。');
      return;
    }
    const preview = importPreview;
    markTeamPlanEntryConsumed(location.key);
    const href = teamViewHref('plan', search);
    saveTeamPlanDraft(merged);
    navigate(
      href,
      {
        state: {
          teamPlanNotice: {
            v: 1,
            kind: 'imported',
            removedPlayers: preview.removedPlayers.map((player) => ({ id: player.id, civ: player.civ })),
            affectedTasks: preview.affectedTasks.map((task) => ({ age: task.age, kind: task.kind })),
          },
        },
      },
    );
    resetShare();
    setEditError('');
  };
  const cancelImport = () => {
    if (!pending) return;
    returnFocus.current = true;
    navigate(
      { pathname: '/team-fit', search: location.search },
      { replace: true, state: { ...asRecord(withoutTeamPlanEntryNotice(location.state)), teamPlanNotice: { v: 1, kind: 'kept' } } },
    );
  };

  return (
    <section className="pane team-plan-page" data-testid="team-plan-page">
      <ToolPageHeader
        className="tp-screen"
        crumb="团战分工"
        title="团战分工计划"
        titleId="tp-title"
        titleTabIndex={-1}
        description="记录谁出兵、谁承担任务、何时会合；各阶段按玩家各自到达的时代约定。"
        subnav={<TeamSections destinations={destinations} roster={validCivs} rosterNote={validCivs.length ? 'normal' : 'empty'} step="plan" />}
        dock={
          <CalcDock
            note={notice}
            resultId={plan && ctx ? 'tp-phase-heading' : undefined}
            actions={[
              { label: '复制完整计划', icon: 'copy', disabled: !plan, onClick: () => void share() },
              { label: '打印全部阶段', icon: 'printer', disabled: !plan || !ctx, onClick: () => window.print() },
            ]}
          />
        }
        more={[
          {
            label: '重置计划',
            icon: 'rotate-ccw',
            onClick: () => {
              markTeamPlanReset();
              update(defaultTeamPlan(), Boolean(plan));
            },
          },
        ]}
      />
      <div className="tp-screen">
        {shareNeedsDecision && plan && (
          <section className="tp-panel" data-testid="team-plan-share-conflict" aria-labelledby="tp-share-conflict-title">
            <h2 id="tp-share-conflict-title">分享计划与本地草稿分开保存</h2>
            {localDraft ? (
              <p>
                分享计划 A「{plan.title}」{planSearch === savedDraft?.search ? '与' : '不同于'}本地草稿 B「{localDraft.title}」。你可以继续查看、编辑、复制和打印 A；确认前不会写入 B。
              </p>
            ) : (
              <p>当前没有本地计划草稿。你可以继续查看、编辑、复制和打印 A；确认前不会将 A 保存为草稿。</p>
            )}
            <div className="tp-share-actions tp-share-conflict-actions">
              <button className="btn tp-share-continue" type="button" onClick={continueEditingSharedPlan}>
                继续编辑（保留草稿）
              </button>
              <button className="btn tp-share-replace" type="button" onClick={() => setReplaceConfirmationOpen(true)}>
                保存分享计划为本地草稿
              </button>
              <button className="btn tp-share-return" type="button" onClick={returnToLocalDraft}>
                返回本地草稿
              </button>
            </div>
          </section>
        )}
        <dialog
          ref={replaceDialog}
          className="tp-share-confirm"
          aria-labelledby="tp-share-confirm-title"
          onClose={() => setReplaceConfirmationOpen(false)}
          onCancel={(event) => {
            event.preventDefault();
            returnToLocalDraft();
          }}
          onClick={(event) => {
            if (event.target === event.currentTarget) returnToLocalDraft();
          }}
        >
          <h2 id="tp-share-confirm-title">替换本地草稿？</h2>
          <p>
            {localDraft
              ? `确认后，分享计划 A「${plan?.title ?? ''}」将替换本地草稿 B「${localDraft.title}」。`
              : `确认后，分享计划 A「${plan?.title ?? ''}」将保存为本地草稿。`}
          </p>
          <div className="tp-share-actions">
            <button ref={replaceCancelButton} className="btn" type="button" onClick={returnToLocalDraft}>
              取消并返回本地草稿
            </button>
            <button className="btn" type="button" onClick={replaceLocalDraft}>
              确认替换
            </button>
          </div>
        </dialog>
        {plan && !pending && (entryNotice || (entry && entry.kind !== 'pending')) && (
          <p className="tp-entry-note" role="status" aria-live="polite">
            {entryNotice ? (
              <NumWrappedText text={planNoticeText(plan, entryNotice)} />
            ) : entry?.kind === 'create' ? (
              <>
                已从{entry.source === 'team-fit' ? '文明搭配' : '团队加成'}带入 <span className="num nw">{entry.roster.length} 名玩家</span>
                。文明已按原顺序填入。出兵、前置确认与任务认领待填写。
              </>
            ) : entry?.kind === 'same' ? (
              '当前分工草稿已使用这组文明，已直接恢复原草稿。'
            ) : (
              '已恢复上次的分工草稿。'
            )}
          </p>
        )}
        {plan && pending && importPreview && (
          <PlanImportPanel plan={plan} entry={pending} preview={importPreview} ctx={ctx} confirm={confirmImport} cancel={cancelImport} />
        )}
        {!!editError && (
          <p role="alert" className="tp-error">
            {editError}未截断或替换原计划。
          </p>
        )}
        {!!manualLink && (
          <label className="tp-field">
            手动复制计划链接
            <textarea aria-label="手动复制计划链接" readOnly value={manualLink} onFocus={(e) => e.target.select()} rows={4} />
          </label>
        )}
        {!plan ? (
          <div role="alert" className="tp-error">
            <h2>计划链接无法完整恢复</h2>
            <p>{decoded.errors.join(' ')}</p>
            <label className="tp-field">
              原始计划参数
              <textarea aria-label="原始计划参数" readOnly value={location.search} onFocus={(e) => e.target.select()} rows={4} />
            </label>
          </div>
        ) : !ctx ? (
          <div role={loadError ? 'alert' : 'status'} className="tp-panel">
            <p>{loadError || '正在加载文明、单位与前置资料。'}</p>
            {!!loadError && (
              <button className="btn" onClick={() => reloadAfterManualReset()}>
                刷新重试
              </button>
            )}
          </div>
        ) : (
          <PlanEditor ctx={ctx} plan={plan} update={update} notice={(message) => announce(message, noticeKey.current)} />
        )}
      </div>
      {plan && ctx && <PrintPlan ctx={ctx} plan={plan} />}
      <ToolFooter>
        {plan && ctx && <p>只核对固定数据与玩家明确确认的形态升级、解锁和生产建筑。未核对资源、人口、兵力或队友实际支援；任务认领仅表示约定。</p>}
      </ToolFooter>
    </section>
  );
}
