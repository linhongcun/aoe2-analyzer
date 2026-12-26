import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { CivFormationRoute, FormationCatalog } from '../../../domain/civFormations';
import type { FunFormationPreview } from '../../../domain/formationFunDuel';
import {
  FUN_CATEGORY_META,
  FUN_MAX_FIELD_INPUT,
  FUN_SIM2D_CAP,
  parseFunFieldCountDraft,
  scaleFunFieldRows,
} from '../../../domain/formationFunScale';
import { formationAnchor } from '../../../domain/formationRoute';
import { BuildingIcon, UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { fmtInt } from '../logic/formationQueryParams';

const RES_ZH: Readonly<Record<string, string>> = { Food: '食', Wood: '木', Gold: '金', Stone: '石' };

function fmtCost(cost: Readonly<Record<string, number>>): string {
  const parts: string[] = [];
  for (const key of ['Food', 'Wood', 'Gold', 'Stone'] as const) {
    const val = cost[key] ?? 0;
    if (val > 0) parts.push(`${Number.isInteger(val) ? fmtInt(val) : String(val)} ${RES_ZH[key]}`);
  }
  return parts.length ? parts.join('、') : '无';
}

interface FormationFunDetailCardProps {
  readonly civ: string;
  readonly civZh: string;
  readonly preview: FunFormationPreview;
  readonly catalog: FormationCatalog;
  readonly sameTopicRoute?: CivFormationRoute;
  readonly rawNParam: string | null;
  readonly onCommitFieldCount: (nextN: number | null) => void;
  readonly onDraftValidityChange?: (valid: boolean) => void;
}

/** 趣味玩法版阵地详情卡：四块分离核费、固定建筑/驻军/圣物、仅缩放野战、超 120 警示与缩编预览（issue 2635）。 */
export function FormationFunDetailCard({
  civ,
  civZh,
  preview,
  catalog,
  sameTopicRoute,
  rawNParam,
  onCommitFieldCount,
  onDraftValidityChange,
}: FormationFunDetailCardProps) {
  const navigate = useNavigate();
  const countInputRef = useRef<HTMLInputElement>(null);
  const scaleBtnRef = useRef<HTMLButtonElement>(null);
  const syncKey = `${preview.route.id}|${rawNParam ?? ''}|${preview.targetFieldTotal}`;
  const [draftState, setDraftState] = useState<{ readonly key: string; readonly value: string }>(() => ({
    key: syncKey,
    value: rawNParam ?? String(preview.targetFieldTotal),
  }));
  const draft = draftState.key === syncKey ? draftState.value : (rawNParam ?? String(preview.targetFieldTotal));
  const setDraft = (value: string) => setDraftState({ key: syncKey, value });
  const [previewOpen, setPreviewOpen] = useState(false);

  useEffect(() => {
    if (!previewOpen) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        setPreviewOpen(false);
        scaleBtnRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [previewOpen]);

  const parsed = parseFunFieldCountDraft(draft, preview.minFieldTotal);
  const draftIsEmpty = draft.trim() === '';
  const draftInvalid = draftIsEmpty || !parsed.valid;
  const draftOverMax = !draftIsEmpty && parsed.overMax;
  const canOpenScalePreview = draftOverMax || preview.overSim2dCap;

  useEffect(() => {
    onDraftValidityChange?.(!draftInvalid);
  }, [draftInvalid, onDraftValidityChange]);

  const commitDraft = (nextRaw: string) => {
    setDraft(nextRaw);
    const check = parseFunFieldCountDraft(nextRaw, preview.minFieldTotal);
    if (nextRaw.trim() !== '' && check.valid && check.value !== null) {
      onCommitFieldCount(check.value === preview.baseFieldTotal ? null : check.value);
    }
  };

  const stepBy = (delta: number) => {
    const base = parsed.valid && parsed.value !== null ? parsed.value : preview.targetFieldTotal;
    const next = Math.max(preview.minFieldTotal, Math.min(FUN_MAX_FIELD_INPUT, base + delta));
    setDraft(String(next));
    setPreviewOpen(false);
    onCommitFieldCount(next === preview.baseFieldTotal ? null : next);
  };

  const handleReset = () => {
    setPreviewOpen(false);
    setDraft(String(preview.baseFieldTotal));
    onCommitFieldCount(null);
    requestAnimationFrame(() => countInputRef.current?.focus());
  };

  const catLabel = preview.route.funCategory ? FUN_CATEGORY_META[preview.route.funCategory].label : '趣味玩法';
  const headingId = formationAnchor(preview.route.id);
  const scaledRows = scaleFunFieldRows(preview.baseRows, preview.max2dFieldTotal);
  const scaledEntityTotal = preview.max2dFieldTotal + preview.fixedEntityCount;
  const errorHintId = draftInvalid ? 'fm-fun-count-error' : undefined;
  const describedBy = ['fm-fun-count-hint', errorHintId].filter(Boolean).join(' ');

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

      <div className="fm-fun-detail-grid">
        <div className="fm-fun-col">
          <section className="fm-fun-subcard" aria-label="野战部队与单批训练费">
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
                <span className="num nw">{fmtCost(preview.trainTotal.total)}</span>
              </div>
            )}
            <p className="fm-fun-meta">仅计野战兵单批训练费，不含研究、建筑与驻军。</p>
            {preview.includesChemistryAuto && (
              <p className="fm-fun-meta" data-testid="fm-fun-chem-note">已自动含化学，研究费 300 食 200 金另计。</p>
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
                          <span>槽 <span className="num">{slot.slotIndex + 1}</span> · {slot.zh}（{slot.posZh}）</span>
                        </span>
                        <span className="fm-fun-meta num nw">基础参考价：{fmtCost(slot.baseCost)}</span>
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
              <button
                type="button"
                className="fm-fun-action-btn"
                data-testid="fm-fun-reset-count"
                style={{ width: 'auto' }}
                onClick={handleReset}
              >
                恢复推荐规模
              </button>
            </div>

            {draftInvalid && (
              <p id="fm-fun-count-error" className="fm-fun-err-text" role="alert" data-testid="fm-fun-count-error">
                请输入 <span className="num">{preview.minFieldTotal}</span> 至 <span className="num">200</span> 的整数。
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
                    disabled={draftInvalid && !draftOverMax}
                    onClick={() => setPreviewOpen((o) => !o)}
                  >
                    {preview.hasBuildings
                      ? `按比例缩野战至 ≤${preview.max2dFieldTotal} 名（保 2D 阵地仿真）`
                      : `按比例缩至 ≤120 看 2D`}
                  </button>
                  {!draftOverMax && !draftInvalid && (
                    <Link to={preview.duelHref} className="fm-fun-action-btn" data-testid="fm-fun-duel-analytic-link">
                      {preview.hasBuildings
                        ? '按原规模进快速解析（不模拟建筑）'
                        : `按原规模进快速解析（${preview.targetFieldTotal} 名）`}
                    </Link>
                  )}
                </>
              ) : (
                <Link
                  to={preview.duelHref}
                  className="fm-fun-action-btn is-primary"
                  data-testid="fm-fun-duel-link"
                  aria-disabled={draftInvalid || undefined}
                >
                  <Icon name="swords" />
                  <span>一键带阵地进单位 PK（仅带我方）</span>
                </Link>
              )}
            </div>

            {previewOpen && canOpenScalePreview && (
              <div className="fm-fun-preview-box" data-testid="fm-fun-scale-preview-panel">
                <strong>缩编预览（野战缩至 <span className="num nw">{preview.max2dFieldTotal} 名</span>）</strong>
                <div className="fm-fun-row-list">
                  {scaledRows.map((row) => {
                    const zh = catalog.core.unitById[row.uid]?.zh ?? `单位 ${row.uid}`;
                    return (
                      <p key={row.uid} className="fm-fun-meta">
                        {zh}：<span className="num nw">原 {row.baseQty} 名，缩至 {row.qty} 名</span>（原占比 <span className="num nw">{row.baseRatioPct}%</span>）
                      </p>
                    );
                  })}
                </div>
                <p className="fm-fun-meta">
                  保留全部固定建筑与驻军（<span className="num nw">{preview.fixedEntityCount} 个</span>），缩后总实体 <span className="num nw">{scaledEntityTotal} / {FUN_SIM2D_CAP}</span>。
                </p>
                <p className="fm-fun-meta">仅本次带入缩编后的数量，不修改当前阵容。</p>
                <div className="fm-fun-preview-actions">
                  <button
                    type="button"
                    className="fm-fun-action-btn is-primary"
                    style={{ width: 'auto' }}
                    data-testid="fm-fun-scale-confirm"
                    onClick={() => navigate(preview.scaledTo2dDuelHref)}
                  >
                    确认缩编并进 PK
                  </button>
                  <button
                    type="button"
                    className="fm-fun-action-btn"
                    style={{ width: 'auto' }}
                    data-testid="fm-fun-scale-cancel"
                    onClick={() => {
                      setPreviewOpen(false);
                      scaleBtnRef.current?.focus();
                    }}
                  >
                    取消
                  </button>
                </div>
              </div>
            )}
          </section>

          <section className="fm-fun-subcard" aria-label="将带入单位 PK 的科技">
            <h3>将带入科技（<span className="num nw">{preview.aTechIds.length} 项</span>）</h3>
            <p className="fm-fun-meta">与单位 PK「帝王满科」同源，仅带入我方阵地，进 PK 后自选对手。</p>
            <ul className="fm-fun-tech-list" data-testid="fm-fun-tech-list">
              {preview.aTechNames.map((name, idx) => (
                <li key={preview.aTechIds[idx]} className="fm-fun-tech-chip">{name}</li>
              ))}
            </ul>
          </section>
        </div>
      </div>

      <section className="fm-fun-guidance" aria-label="玩法说明与边界">
        {preview.route.when && <p><strong>何时好玩：</strong>{preview.route.when}</p>}
        <p><strong>怕什么与应对：</strong>{preview.route.weakness}</p>
        {preview.route.keepOrStop && <p><strong>节奏提醒：</strong>{preview.route.keepOrStop}</p>}
        {preview.route.next && <p><strong>进阶参考：</strong>{preview.route.next}</p>}
        <p className="fm-fun-meta">
          模型边界：理论 2D 预览不含前线施工窗口与战中维修，不等同实战胜率；含随机弹道掷骰的对局默认单局种子与多局均值可能存在自然差异。
        </p>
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
    </article>
  );
}
