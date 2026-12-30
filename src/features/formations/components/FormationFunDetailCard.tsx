import { Fragment, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { CivFormationRoute, FormationCatalog } from '../../../domain/civFormations';
import type { FunFormationPreview } from '../../../domain/formationFunDuel';
import {
  FUN_CATEGORY_META,
  FUN_MAX_FIELD_INPUT,
  FUN_SIM2D_CAP,
  parseFunFieldCountDraft,
} from '../../../domain/formationFunScale';
import { formationAnchor } from '../../../domain/formationRoute';
import { BuildingIcon, UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { fmtInt } from '../logic/formationQueryParams';
import '../formations-fun-detail.css';

const RES_ZH: Readonly<Record<string, string>> = { Food: '食', Wood: '木', Gold: '金', Stone: '石' };
const NUM_UNIT_RE = /(\d+(?:\.\d+)?\s*(?:格|名|件|座|项|秒|人口))/g;

function renderCost(cost: Readonly<Record<string, number>>) {
  const parts: string[] = [];
  for (const key of ['Food', 'Wood', 'Gold', 'Stone'] as const) {
    const val = cost[key] ?? 0;
    if (val > 0) parts.push(`${Number.isInteger(val) ? fmtInt(val) : String(val)} ${RES_ZH[key]}`);
  }
  if (!parts.length) return <span>无</span>;
  return (
    <span className="fm-fun-cost-values">
      {parts.map((part, idx) => (
        <Fragment key={part}>
          {idx > 0 && '、'}
          <span className="num nw">{part}</span>
        </Fragment>
      ))}
    </span>
  );
}

function renderWithUnits(text: string) {
  const segments = text.split(NUM_UNIT_RE);
  if (segments.length <= 1) return text;
  return segments.map((seg, idx) => (idx % 2 === 1 ? <span key={idx} className="num nw">{seg}</span> : seg));
}

function revealBelowTopbar(el: HTMLElement | null, companion?: HTMLElement | null) {
  if (!el) return;
  const safeTop = (document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0) + 12;
  const safeBottom = window.innerHeight - 12;
  const rect = el.getBoundingClientRect();
  if (companion) {
    const cr = companion.getBoundingClientRect();
    const top = Math.min(rect.top, cr.top);
    const bottom = Math.max(rect.bottom, cr.bottom);
    if (bottom - top <= safeBottom - safeTop) {
      if (top < safeTop) window.scrollBy({ top: top - safeTop });
      else if (bottom > safeBottom) window.scrollBy({ top: bottom - safeBottom });
      return;
    }
  }
  if (rect.top < safeTop) window.scrollBy({ top: rect.top - safeTop });
  else if (rect.bottom > safeBottom) window.scrollBy({ top: rect.bottom - safeBottom });
}

interface FormationFunDetailCardProps {
  readonly civ: string;
  readonly civZh: string;
  readonly preview: FunFormationPreview;
  readonly previewPending?: boolean;
  readonly catalog: FormationCatalog;
  readonly sameTopicRoute?: CivFormationRoute;
  readonly rawNParam: string | null;
  readonly onCommitFieldCount: (nextN: number | null) => void;
  readonly onDraftValidityChange?: (valid: boolean) => void;
}

/** 趣味玩法版阵地详情卡：前置玩法与风险、试打前常显限制、科技默认收起并保留全部核费与缩编行为（issue 2635, issue 2698）。 */
export function FormationFunDetailCard({
  civ,
  civZh,
  preview,
  previewPending = false,
  catalog,
  sameTopicRoute,
  rawNParam,
  onCommitFieldCount,
  onDraftValidityChange,
}: FormationFunDetailCardProps) {
  const navigate = useNavigate();
  const countInputRef = useRef<HTMLInputElement>(null);
  const scaleBtnRef = useRef<HTMLButtonElement>(null);
  const fieldSectionRef = useRef<HTMLElement>(null);
  const routeKey = `${civ}|${preview.route.id}`;
  const urlSyncKey = `${routeKey}|${rawNParam ?? ''}`;
  // P1-1 / P1-3：按 routeKey + editing + dirtyInvalid 维持输入草稿稳定，
  // 防止逐键输入或失焦（如输入 0 后 Tab+Enter、输入 201 后点缩编预览）丢失本地草稿。
  const [editing, setEditing] = useState(false);
  const [draftState, setDraftState] = useState<{
    readonly routeKey: string;
    readonly urlSyncKey: string;
    readonly value: string;
    readonly dirtyInvalid: boolean;
  }>(() => ({
    routeKey,
    urlSyncKey,
    value: rawNParam ?? String(preview.targetFieldTotal),
    dirtyInvalid: false,
  }));
  const [techState, setTechState] = useState<{ readonly routeKey: string; readonly open: boolean }>({ routeKey: '', open: false });
  const techOpen = techState.routeKey === routeKey && techState.open;
  const sameRoute = draftState.routeKey === routeKey;
  const keepLocal = sameRoute && (editing || (draftState.dirtyInvalid && draftState.urlSyncKey === urlSyncKey));
  const draft = keepLocal ? draftState.value : (rawNParam ?? String(preview.targetFieldTotal));
  const setDraft = (value: string, dirtyInvalid: boolean, nextUrlSyncKey = urlSyncKey) =>
    setDraftState({ routeKey, urlSyncKey: nextUrlSyncKey, value, dirtyInvalid });
  const [previewState, setPreviewState] = useState<{ readonly syncKey: string; readonly open: boolean }>({ syncKey: '', open: false });
  const previewOpen = previewState.syncKey === urlSyncKey && previewState.open;
  const setPreviewOpen = (open: boolean) => setPreviewState({ syncKey: urlSyncKey, open });

  const focusScaleBtn = () => {
    scaleBtnRef.current?.focus({ preventScroll: true });
    requestAnimationFrame(() => revealBelowTopbar(scaleBtnRef.current));
  };

  useEffect(() => {
    if (!previewOpen) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        setPreviewState({ syncKey: '', open: false });
        focusScaleBtn();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [previewOpen]);

  const parsed = parseFunFieldCountDraft(draft, preview.minFieldTotal);
  const draftIsEmpty = draft.trim() === '';
  const draftInvalid = draftIsEmpty || !parsed.valid;
  const draftOverMax = !draftIsEmpty && parsed.overMax;
  const canOpenScalePreview = draftOverMax || (!draftInvalid && preview.overSim2dCap);
  const showScalePreview = previewOpen && canOpenScalePreview && !previewPending;
  const actionBlocked = draftInvalid || previewPending;

  useEffect(() => {
    onDraftValidityChange?.(!draftInvalid);
  }, [draftInvalid, onDraftValidityChange]);

  const commitDraft = (nextRaw: string) => {
    const check = parseFunFieldCountDraft(nextRaw, preview.minFieldTotal);
    const isValidDraft = nextRaw.trim() !== '' && check.valid && check.value !== null;
    setDraft(nextRaw, !isValidDraft);
    const nextCanPreview = check.overMax || (isValidDraft && check.value + preview.fixedEntityCount > FUN_SIM2D_CAP);
    if (!nextCanPreview) setPreviewOpen(false);
    if (isValidDraft) {
      onCommitFieldCount(check.value === preview.baseFieldTotal ? null : check.value);
    }
  };

  const stepBy = (delta: number) => {
    const base = parsed.valid && parsed.value !== null ? parsed.value : preview.targetFieldTotal;
    const next = Math.max(preview.minFieldTotal, Math.min(FUN_MAX_FIELD_INPUT, base + delta));
    setDraft(String(next), false);
    setPreviewOpen(false);
    onCommitFieldCount(next === preview.baseFieldTotal ? null : next);
  };

  const handleReset = () => {
    setPreviewOpen(false);
    setDraft(String(preview.baseFieldTotal), false, `${routeKey}|`);
    onCommitFieldCount(null);
    requestAnimationFrame(() => {
      countInputRef.current?.focus({ preventScroll: true });
      revealBelowTopbar(countInputRef.current, fieldSectionRef.current);
    });
  };

  const catLabel = preview.route.funCategory ? FUN_CATEGORY_META[preview.route.funCategory].label : '趣味玩法';
  const headingId = formationAnchor(preview.route.id);
  const { scalePlan } = preview;
  const previewBeforeFromRecommended = draftOverMax || scalePlan.beforeFromRecommended;
  const previewBeforeRows = previewBeforeFromRecommended
    ? preview.baseRows.map((r) => ({ uid: r.uid, baseQty: r.qty, qty: r.qty, baseRatioPct: Math.round((r.qty / preview.baseFieldTotal) * 1000) / 10 }))
    : scalePlan.beforeRows;
  const errorHintId = draftInvalid ? 'fm-fun-count-error' : undefined;
  const describedBy = ['fm-fun-count-hint', errorHintId].filter(Boolean).join(' ');
  const hasExtension = Boolean(preview.route.keepOrStop || preview.route.next || sameTopicRoute);

  return (
    <article className="fm-fun-detail" aria-labelledby={headingId} data-testid="fm-fun-detail-card">
      <header className="fm-fun-detail-head">
        <div className="fm-fun-detail-badges">
          <span className="fm-fun-badge">趣味玩法</span>
          <span className="fm-fun-badge">{catLabel}</span>
          <span className="fm-fun-meta">帝王时代（只读） · {civZh}</span>
        </div>
        <h2 id={headingId} className="fm-fun-detail-title" tabIndex={-1} data-testid="fm-fun-detail-title">
          {preview.route.title}
        </h2>
      </header>

      <section className="fm-fun-lead" aria-label="核心玩法与主要风险" data-testid="fm-fun-lead">
        {preview.route.when && (
          <div className="fm-fun-lead-item" data-testid="fm-fun-when">
            <Icon name="lightbulb" className="ic fm-fun-lead-icon" />
            <p><strong>何时好玩：</strong>{renderWithUnits(preview.route.when)}</p>
          </div>
        )}
        <div className="fm-fun-lead-item is-risk" data-testid="fm-fun-weakness">
          <Icon name="shield" className="ic fm-fun-lead-icon" />
          <p><strong>怕什么与应对：</strong>{renderWithUnits(preview.route.weakness)}</p>
        </div>
      </section>

      <div className="fm-fun-detail-grid">
        <div className="fm-fun-col">
          <section ref={fieldSectionRef} className="fm-fun-subcard" aria-label="野战部队与单批训练费">
            <h3>野战部队（<span className="num nw">{fmtInt(preview.targetFieldTotal)} 名</span>）</h3>
            <div className="fm-fun-row-list">
              {preview.fieldRows.map((row) => {
                const unit = catalog.core.unitById[row.uid];
                return (
                  <div key={row.uid} className="fm-fun-row" data-testid={`fm-fun-field-row-${row.uid}`}>
                    <span className="fm-fun-row-who">
                      {unit && <UnitIcon u={unit} />}
                      <Link className="fm-fun-row-link" to={`/unit/${row.uid}?civ=${encodeURIComponent(civ)}`}>
                        {unit?.zh ?? `单位 ${row.uid}`}
                      </Link>
                    </span>
                    <span className="num nw"><b>{fmtInt(row.qty)}</b> 名</span>
                  </div>
                );
              })}
            </div>
            {draftInvalid ? (
              <p className="fm-fun-meta">当前草稿超出允许范围，暂不出总费。</p>
            ) : preview.trainTotalError || !preview.trainTotal ? (
              <p className="fm-fun-err-text" data-testid="fm-fun-cost-error">暂时无法核费，请重试。</p>
            ) : (
              <div className="fm-fun-cost-line" data-testid="fm-fun-train-total">
                <span>单批训练费：</span>
                {renderCost(preview.trainTotal.total)}
              </div>
            )}
            <p className="fm-fun-meta">仅计野战兵单批训练费，不含研究、建筑与驻军。</p>
            {preview.includesChemistryAuto && (
              <p className="fm-fun-meta" data-testid="fm-fun-chem-note">
                已自动含化学，研究费 <span className="num nw">300 食</span> <span className="num nw">200 金</span>另计。
              </p>
            )}
          </section>

          <section className="fm-fun-subcard" aria-label="防御建筑与驻军">
            <h3>防御建筑与驻军</h3>
            {!preview.hasBuildings ? (
              <p className="fm-fun-meta" data-testid="fm-fun-no-buildings">纯野战 · 无固定建筑</p>
            ) : (
              <div className="fm-fun-row-list">
                {preview.buildings.map((slot) => {
                  const bld = catalog.core.buildingById[slot.bid];
                  return (
                    <div key={`${slot.bid}-${slot.slotIndex}`} className="fm-fun-slot" data-testid={`fm-fun-slot-${slot.slotIndex}`}>
                      <div className="fm-fun-slot-head">
                        <span className="fm-fun-row-who">
                          {bld && <BuildingIcon b={bld} />}
                          <span>槽 <span className="num nw">{slot.slotIndex + 1}</span> · {slot.zh}（{slot.posZh}）</span>
                        </span>
                        <span className="fm-fun-meta">基础参考价：{renderCost(slot.baseCost)}</span>
                      </div>
                      {slot.garrison.length === 0 ? (
                        <p className="fm-fun-meta">无驻军（保持默认炮弹/箭矢）</p>
                      ) : (
                        <div className="fm-fun-row-list">
                          {slot.garrison.map((g) => (
                            <p key={g.uid} className="fm-fun-meta">
                              {g.isRelic ? (
                                <>存放 <strong className="num nw">{g.qty} 件圣物</strong>（圣物不计士兵数与 2D 实体上限。）</>
                              ) : (
                                <>驻扎 <strong className="num nw">{g.qty} 名</strong> {g.zh}（固定不随野战缩放）</>
                              )}
                            </p>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        <div className="fm-fun-col">
          <section className="fm-fun-subcard" aria-label="野战规模微调与 2D 实体校验">
            <h3>调整野战规模（推荐 <span className="num nw">{preview.baseFieldTotal} 名</span>）</h3>
            <p id="fm-fun-count-hint" className="fm-fun-meta">仅缩放野战部队，建筑、驻军与圣物保持固定。</p>
            <div className="fm-fun-stepper">
              <button
                type="button"
                className="fm-fun-step-btn"
                data-testid="fm-fun-dec"
                aria-label="减少野战人数"
                disabled={parsed.valid && parsed.value !== null ? parsed.value <= preview.minFieldTotal : preview.targetFieldTotal <= preview.minFieldTotal}
                onClick={() => stepBy(-1)}
              >
                -
              </button>
              <input
                ref={countInputRef}
                type="text"
                inputMode="numeric"
                className="fm-fun-count-input num"
                data-testid="fm-fun-count-input"
                aria-label="野战总人数"
                aria-invalid={draftInvalid ? 'true' : undefined}
                aria-describedby={describedBy}
                value={draft}
                onFocus={() => setEditing(true)}
                onBlur={() => setEditing(false)}
                onChange={(e) => commitDraft(e.target.value)}
              />
              <button
                type="button"
                className="fm-fun-step-btn"
                data-testid="fm-fun-inc"
                aria-label="增加野战人数"
                disabled={draftOverMax || (parsed.valid && parsed.value !== null ? parsed.value >= FUN_MAX_FIELD_INPUT : preview.targetFieldTotal >= FUN_MAX_FIELD_INPUT)}
                onClick={() => stepBy(1)}
              >
                +
              </button>
              <button type="button" className="fm-fun-action-btn fm-fun-reset-btn" data-testid="fm-fun-reset-count" onClick={handleReset}>
                恢复推荐规模
              </button>
            </div>

            {draftInvalid && (
              <p id="fm-fun-count-error" className="fm-fun-count-error" role="alert" data-testid="fm-fun-count-error">
                <Icon name="triangle-alert" className="ic fm-fun-err-icon" />
                <span>请输入 <span className="num nw">{preview.minFieldTotal}</span> 至 <span className="num nw">200</span> 的整数。</span>
              </p>
            )}

            <div className="fm-fun-meta" data-testid="fm-fun-entity-readout">
              {!draftInvalid && !preview.overSim2dCap ? (
                <span className="fm-fun-status-ok">
                  <Icon name="check" />
                  <span>2D 阵地实体：<span className="num nw">{preview.entityCounts.entityTotal} / {FUN_SIM2D_CAP}</span></span>
                </span>
              ) : (
                <span>
                  当前 2D 实体：<span className="num nw">{preview.entityCounts.entityTotal} / {FUN_SIM2D_CAP}</span>（含固定 <span className="num nw">{preview.fixedEntityCount}</span> 个，圣物不计）
                </span>
              )}
            </div>

            <section id="fm-fun-sim-limits" className="fm-fun-limits" aria-labelledby="fm-fun-sim-limits-title" data-testid="fm-fun-sim-limits">
              <p id="fm-fun-sim-limits-title" className="fm-fun-limits-title">
                <Icon name="info" className="ic fm-fun-limits-icon" />
                <strong>本次 2D 试打限制</strong>
              </p>
              <ul className="fm-fun-limits-list">
                <li>仅带我方（A 方），进 PK 后另配 B 方。</li>
                <li>不含前线施工窗口与战中维修。</li>
                <li>随机弹道掷骰时，默认单局使用固定种子，结果可能与多局均值不同。</li>
                <li>理论 2D 预览不等同实战胜率或整局收益。</li>
              </ul>
            </section>

            {canOpenScalePreview && (
              <div className="fm-fun-warn-box" data-testid="fm-fun-over-cap-warn">
                {preview.hasBuildings ? (
                  <>
                    <strong>快速解析不模拟建筑</strong>
                    <span>超过 2D 120 实体上限，直接进入将退回快速解析，不会模拟防御建筑与驻军。</span>
                  </>
                ) : (
                  <>
                    <strong>超过 2D 120 实体上限</strong>
                    <span>直接进入将按原规模退回快速解析。</span>
                  </>
                )}
              </div>
            )}

            <div className="fm-fun-actions">
              {canOpenScalePreview ? (
                <>
                  <button
                    ref={scaleBtnRef}
                    type="button"
                    className="fm-fun-action-btn is-primary"
                    data-testid="fm-fun-scale-preview-btn"
                    aria-describedby="fm-fun-sim-limits"
                    disabled={previewPending || (draftInvalid && !draftOverMax)}
                    onClick={() => setPreviewOpen(!previewOpen)}
                  >
                    {preview.hasBuildings
                      ? `按比例缩野战至 ≤${scalePlan.afterTotal} 名（保 2D 阵地仿真）`
                      : `按比例缩至 ≤120 看 2D`}
                  </button>
                  {!draftOverMax && !draftInvalid && (
                    previewPending ? (
                      <button type="button" className="fm-fun-action-btn" data-testid="fm-fun-duel-analytic-link" aria-describedby="fm-fun-sim-limits" disabled>
                        正在更新配置…
                      </button>
                    ) : (
                      <Link to={preview.duelHref} className="fm-fun-action-btn" data-testid="fm-fun-duel-analytic-link" aria-describedby="fm-fun-sim-limits">
                        {preview.hasBuildings ? '按原规模进快速解析（不模拟建筑）' : `按原规模进快速解析（${preview.targetFieldTotal} 名）`}
                      </Link>
                    )
                  )}
                </>
              ) : actionBlocked ? (
                <button type="button" className="fm-fun-action-btn is-primary" data-testid="fm-fun-duel-link" aria-describedby="fm-fun-sim-limits" disabled>
                  <Icon name="swords" />
                  <span>{previewPending ? '正在更新阵地配置…' : '一键带阵地进单位 PK（仅带我方）'}</span>
                </button>
              ) : (
                <Link to={preview.duelHref} className="fm-fun-action-btn is-primary" data-testid="fm-fun-duel-link" aria-describedby="fm-fun-sim-limits">
                  <Icon name="swords" />
                  <span>一键带阵地进单位 PK（仅带我方）</span>
                </Link>
              )}
            </div>

            {showScalePreview && (
              <div className="fm-fun-preview-box" data-testid="fm-fun-scale-preview-panel">
                <strong>
                  缩编预览（{previewBeforeFromRecommended ? '当前草稿超上限，按推荐比例' : `由 ${scalePlan.beforeTotal} 名`}缩至 <span className="num nw">{scalePlan.afterTotal} 名</span>）
                </strong>
                <div className="fm-fun-row-list">
                  {previewBeforeRows.map((beforeRow, idx) => {
                    const afterRow = scalePlan.afterRows[idx]!;
                    const zh = catalog.core.unitById[beforeRow.uid]?.zh ?? `单位 ${beforeRow.uid}`;
                    return (
                      <p key={beforeRow.uid} className="fm-fun-meta" data-testid={`fm-fun-scale-row-${beforeRow.uid}`}>
                        {zh}：<span className="num nw">{previewBeforeFromRecommended ? '推荐 ' : '当前 '}{beforeRow.qty} 名，缩至 {afterRow.qty} 名</span><span className="nw">（原占比 <span className="num">{beforeRow.baseRatioPct}%</span>）</span>
                      </p>
                    );
                  })}
                </div>
                <p className="fm-fun-meta">
                  保留全部固定建筑与驻军（<span className="num nw">{preview.fixedEntityCount} 个</span>），<span className="nw">缩后总实体 <span className="num">{scalePlan.afterEntityTotal} / {FUN_SIM2D_CAP}</span>。</span>
                </p>
                <p className="fm-fun-meta">仅本次带入缩编后的数量，不修改当前阵容。</p>
                <div className="fm-fun-preview-actions">
                  <button
                    type="button"
                    className="fm-fun-action-btn is-primary fm-fun-preview-btn"
                    data-testid="fm-fun-scale-confirm"
                    onClick={() => {
                      const check = parseFunFieldCountDraft(draft, preview.minFieldTotal);
                      const validConfirm = !previewPending && (check.overMax || (draft.trim() !== '' && check.valid && check.value !== null && check.value + preview.fixedEntityCount > FUN_SIM2D_CAP));
                      if (!validConfirm) { setPreviewOpen(false); return; }
                      setPreviewOpen(false);
                      navigate(scalePlan.duelHref);
                    }}
                  >
                    确认缩编并进 PK
                  </button>
                  <button
                    type="button"
                    className="fm-fun-action-btn fm-fun-preview-btn"
                    data-testid="fm-fun-scale-cancel"
                    onClick={() => {
                      setPreviewOpen(false);
                      focusScaleBtn();
                    }}
                  >
                    取消
                  </button>
                </div>
              </div>
            )}
          </section>

          <details
            key={routeKey}
            className="fm-fun-tech-details ds-disclosure"
            data-testid="fm-fun-tech-details"
            open={techOpen}
            onToggle={(e) => setTechState({ routeKey, open: e.currentTarget.open })}
          >
            <summary data-testid="fm-fun-tech-summary">
              <span className="fm-fun-tech-head">
                <strong className="fm-fun-tech-title">将带入科技（<span className="num nw">{preview.aTechIds.length} 项</span>）</strong>
                <span className="fm-fun-meta">与单位 PK「帝王满科」同源</span>
              </span>
              <span className="ds-disclosure-end fm-fun-tech-end">
                <span>{techOpen ? '收起' : '展开'}</span>
                <Icon name="chevron-down" className="ic ds-disclosure-chevron" />
              </span>
            </summary>
            <div className="fm-fun-tech-body">
              <ul className="fm-fun-tech-list" data-testid="fm-fun-tech-list">
                {preview.aTechNames.map((name, idx) => (
                  <li key={`${preview.aTechIds[idx]}-${idx}`} className="fm-fun-tech-chip">{name}</li>
                ))}
              </ul>
            </div>
          </details>
        </div>
      </div>

      {hasExtension && (
        <section className="fm-fun-guidance" aria-label="延伸节奏与常规对照" data-testid="fm-fun-extension">
          {preview.route.keepOrStop && <p data-testid="fm-fun-keep"><strong>节奏提醒：</strong>{renderWithUnits(preview.route.keepOrStop)}</p>}
          {preview.route.next && <p data-testid="fm-fun-next"><strong>进阶参考：</strong>{renderWithUnits(preview.route.next)}</p>}
          {sameTopicRoute && (
            <div>
              <Link
                to={`/formations?civ=${encodeURIComponent(civ)}&age=${sameTopicRoute.age}&route=${encodeURIComponent(sameTopicRoute.id)}`}
                className="fm-fun-topic-link"
                data-testid="fm-fun-same-topic-link"
              >
                <span>对照同题常规路线（{sameTopicRoute.age === 3 ? '城堡时代' : '帝王时代'} · {sameTopicRoute.title}）</span>
                <Icon name="chevron-right" />
              </Link>
            </div>
          )}
        </section>
      )}
    </article>
  );
}
