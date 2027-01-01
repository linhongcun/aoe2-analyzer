/** 混编对战单行兵种编辑器（内置行内形态切换与生效属性核对）。 */
import type { ReactNode } from 'react';
import { civByEn, type Core } from '../../../data';
import { fighterCanAttack, fighterCycleRof, fighterUsesAssumeHit, mainAttackType, NO_NORMAL_ATTACK_REASON } from '../../../domain/duel';
import { formatHp } from '../../../domain/hpFormat';
import { isModeledMeleeTrampleTech } from '../../../domain/meleeTrample';
import type { MixedSideInput } from '../../../domain/mixedDuelParams';
import { isRamUnitId } from '../../../domain/ramGarrison';
import { isModeledPassThroughTech, isModeledRangedSplashTech } from '../../../domain/rangedAoe';
import { SIM2D_MAX_PER_SIDE } from '../../../domain/sim2d/types';
import { civBonusNotes, type SimContext } from '../../../domain/simulator';
import { batchesForQty, unitTrainCount } from '../../../domain/trainBatch';
import type { Unit } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';
import { PairHintLine } from '../../../shared/ui/PairTrainingHint';
import { UnitPicker } from '../../../shared/ui/UnitPicker';
import { NumWrappedText } from '../../../shared/ui/widgets';
import { mixedRowCivElevationNotes } from '../logic/duelEnvView';
import { clampSingleHeroEnterQty, getMixedHeroTrainLimit, isHeroExhaustedElsewhere, remainingMixedHeroQuota } from '../logic/mixedHeroPolicy';
import { selectedTechsOf } from '../logic/duelSide';
import { formatMixedIdentitySubtitle, type MixedRowView, type MixedSideView } from '../logic/mixedDuel';
import type { MixedAuraFrontlineHint, MixedRowRoleTag } from '../logic/mixedFormationView';
import type { MixedRowTechCountView } from '../logic/mixedTechCounts';
import { DuelFormToggle } from './DuelFormToggle';
import { NumericStepper } from './DuelSharedParts';
import { MixedRamGarrisonControl } from './MixedRamGarrisonControl';
import { formatMixedRowTeamEffects } from './MixedTeamSection';
import { MixedRowTechReceiptGroup, type MixedTechReceiptContext } from './MixedTechReceipt';
import '../duel-env-stagger.css';

export function MixedRowCard({
  side, index, rowCount, row, state, sideView, input, core, ctx, age, receiptCtx, units, formatUnitLabel,
  percentage, qtySourceText, qtyIssueText, hasSideErrors, hasUnitError, hasQtyError, unitErrorNode, qtyErrorNode,
  rowRoleTag, rowTechCountView, auraHint, onMove, onMoveTo, onDelete, onChangeRow,
}: {
  side: 'a' | 'b'; index: number; rowCount: number; row: MixedSideInput['rows'][number];
  state: MixedRowView | undefined; sideView?: MixedSideView; input: MixedSideInput; core: Core; ctx?: SimContext;
  age: number; receiptCtx?: MixedTechReceiptContext; units: { u: Unit }[]; formatUnitLabel: (unit: Unit) => string;
  percentage: string; qtySourceText?: string; qtyIssueText?: string | null;
  hasSideErrors: boolean; hasUnitError: boolean; hasQtyError: boolean; unitErrorNode: ReactNode; qtyErrorNode: ReactNode;
  rowRoleTag?: MixedRowRoleTag | null; rowTechCountView?: MixedRowTechCountView | null; auraHint?: MixedAuraFrontlineHint | null;
  onMove: (delta: number) => void; onMoveTo?: (target: number, unitName: string) => void; onDelete: () => void;
  onChangeRow: (value: Partial<MixedSideInput['rows'][number]>) => void;
}) {
  const prefix = `mix-${side}`;
  const label = `${side.toUpperCase()} 方`;
  const u = state?.unit;
  const owner = state?.owner ?? u;
  const r = state?.resolved;
  const numericIds = new Set(r?.avail.filter((o) => o.ef).map((o) => o.t.id));
  const trampleIds = new Set(r ? r.avail.filter((o) => isModeledMeleeTrampleTech(r.u, o.t)).map((o) => o.t.id) : []);
  const splashIds = new Set(r ? r.avail.filter((o) => isModeledRangedSplashTech(r.u, o.t)).map((o) => o.t.id) : []);
  const passThroughIds = new Set(r ? r.avail.filter((o) => isModeledPassThroughTech(r.u, o.t, r.civ)).map((o) => o.t.id) : []);
  const battleIds = new Set([...numericIds, ...trampleIds, ...splashIds, ...passThroughIds]);
  const battleTechLabel = r && [...r.sel].some((id) => splashIds.has(id))
    ? '本行数值与溅射科技：'
    : r && [...r.sel].some((id) => passThroughIds.has(id))
      ? '本行数值与穿透科技：'
      : r && [...r.sel].some((id) => trampleIds.has(id))
        ? '本行数值与践踏科技：'
        : '本行数值科技：';
  const tc = owner ? unitTrainCount(owner) : 1;
  const heroLim = getMixedHeroTrainLimit(owner);
  const heroRem = heroLim !== null ? remainingMixedHeroQuota(core, input, owner, { kind: 'field', rowIndex: index }) : null;
  const ramGarHeroLim = state?.ramGarrison?.unit ? getMixedHeroTrainLimit(state.ramGarrison.unit) : null;
  const qtyMax = heroLim !== null && heroRem !== null ? Math.max(1, heroRem) : ramGarHeroLim !== null ? ramGarHeroLim : 200;
  const filteredUnits = units.filter((item) => item.u.id === owner?.id || !isHeroExhaustedElsewhere(core, input, item.u, { kind: 'field', rowIndex: index }));
  const statRows: readonly [string, ReactNode, string?][] = r
    ? [
        ['生命值', formatHp(r.F.hp), 'num nw'],
        ['攻击力', fighterCanAttack(r.F) ? `${formatHp(r.S.atk)}（${mainAttackType(r.u)}）` : NO_NORMAL_ATTACK_REASON, fighterCanAttack(r.F) ? 'num nw' : undefined],
        ['护甲（近战 / 穿刺）', `${formatHp(r.S.ma)} / ${formatHp(r.S.pa)}`, 'num nw'],
        ['攻击间隔', !fighterCanAttack(r.F) ? NO_NORMAL_ATTACK_REASON : fighterCycleRof(r.F) > 0 ? `${formatHp(fighterCycleRof(r.F))} 游戏秒` : '—', fighterCanAttack(r.F) && fighterCycleRof(r.F) > 0 ? 'num nw' : undefined],
      ]
    : [];

  return (
    <div className="mix-row" data-testid={`${prefix}-row-${index}`}>
      <div className="mix-row-head">
        <div className="mix-row-label">
          <strong className="mix-row-index num nw">第 {index + 1} 行</strong>
          {rowRoleTag && (
            <span className="mix-row-role">
              {rowRoleTag.kind === 'group' ? <>{rowRoleTag.cls}第 <span className="num nw">{rowRoleTag.groupIndex}</span> 组</> : rowRoleTag.label}
            </span>
          )}
        </div>
        <div className="mix-row-actions">
          <button type="button" id={`${prefix}-up-${index}`} className="mix-row-move" disabled={index === 0} aria-label={`${label}第 ${index + 1} 行上移`} onClick={() => onMove(-1)}><Icon name="arrow-up" /></button>
          <button type="button" id={`${prefix}-down-${index}`} className="mix-row-move" disabled={index === rowCount - 1} aria-label={`${label}第 ${index + 1} 行下移`} onClick={() => onMove(1)}><Icon name="arrow-down" /></button>
          <button type="button" aria-label={`删除${label}第 ${index + 1} 行`} onClick={onDelete}>删除</button>
        </div>
      </div>
      <div className="mix-row-inputs">
        <div className="mix-unit-control">
          <UnitPicker
            id={`${prefix}-unit-${index}`}
            label={`${label}第 ${index + 1} 行单位`}
            value={owner}
            civ={input.civ}
            unavailableGroupTitle={civByEn(input.civ) ? `${civByEn(input.civ)!.zh}不可用（选择后需修改本方文明）` : undefined}
            list={filteredUnits}
            formatLabel={formatUnitLabel}
            invalid={hasUnitError}
            describedBy={hasUnitError ? `${prefix}-unit-${index}-error` : `${prefix}-identity-${index}`}
            onChange={(unit) => {
              const unitTc = unitTrainCount(unit);
              const nextHeroLim = getMixedHeroTrainLimit(unit);
              const nextQty = nextHeroLim !== null
                ? String(clampSingleHeroEnterQty(unit, Number(row.qty) || 1))
                : unitTc > 1 && (row.qty === '' || row.qty === '1') ? String(unitTc) : undefined;
              const clearGar = row.garrison && !isRamUnitId(unit.id);
              onChangeRow({
                uid: String(unit.id),
                ...(nextQty ? { qty: nextQty } : {}),
                ...(clearGar ? { garrison: undefined } : {}),
              });
            }}
          />
        </div>
        <label className="mix-qty" htmlFor={`${prefix}-qty-${index}`}>
          数量
          <NumericStepper
            wrapClass="mix-qty-stepper"
            inputId={`${prefix}-qty-${index}`}
            inputClass="num"
            value={row.qty}
            min={1}
            max={qtyMax}
            decLabel={`减少${label}第 ${index + 1} 行数量`}
            incLabel={`增加${label}第 ${index + 1} 行数量`}
            inputAriaLabel={`${label}第 ${index + 1} 行数量`}
            invalid={hasQtyError}
            describedBy={hasQtyError ? `${prefix}-qty-${index}-error` : undefined}
            onChange={(qty) => onChangeRow({ qty })}
          />
        </label>
        {qtySourceText && <small className="mix-qty-source" data-t={`${prefix}-qty-source-${index}`}>来源：{qtySourceText}</small>}
        <div className="mix-ratio"><small>单位数占比</small><strong className="num nw">{percentage}</strong></div>
      </div>
      {owner?.form && (
        <DuelFormToggle owner={owner} activeSubform={u?.id === owner.form.id} ariaLabel={`${label}第 ${index + 1} 行形态`} variant="mixed" onSelect={(nextUid) => onChangeRow({ uid: String(nextUid) })} />
      )}
      {owner && tc > 1 && (
        <PairHintLine dataT={`${prefix}-pair-hint-${index}`}>
          每次训练 <span className="num nw">{tc} 只</span>；
          {/^[1-9]\d*$/.test(row.qty) && Number(row.qty) <= 200
            ? <>计算训练费用时 <span className="num nw">{Number(row.qty)} 只</span>按 <span className="num nw">{batchesForQty(Number(row.qty), tc)} 对</span>计费。</>
            : '计算训练费用时按整对向上计费。'}
        </PairHintLine>
      )}
      <p id={`${prefix}-identity-${index}`} className="note mix-identity">{formatMixedIdentitySubtitle(u, row.uid, formatUnitLabel, age, input.civ)}</p>
      {heroLim !== null && !hasQtyError && (
        <p className="note mix-hero-cap-note">本方{owner!.zh}限 <span className="num nw">{heroLim} 名</span></p>
      )}
      {ramGarHeroLim !== null && state?.ramGarrison?.unit && !hasQtyError && (
        <p className="note mix-hero-cap-note">乘员为{state.ramGarrison.unit.zh}，限 <span className="num nw">{ramGarHeroLim} 台</span>。</p>
      )}
      {unitErrorNode}
      {qtyIssueText && <p className="mix-field-error" data-t={`${prefix}-qty-convert-${index}`}>{qtyIssueText}</p>}
      {qtyErrorNode}
      <MixedRamGarrisonControl
        side={side}
        rowIndex={index}
        ramUnit={u}
        ramQtyRaw={row.qty}
        garrison={row.garrison}
        input={input}
        core={core}
        ctx={ctx}
        age={age}
        units={units}
        formatUnitLabel={formatUnitLabel}
        entityLine={
          (sideView?.errors ?? []).some((e) => e.field.startsWith(`${prefix}-qty-`) || e.field.startsWith(`${prefix}-gar-`) || e.field.startsWith(`${prefix}-unit-`) || e.field.startsWith(`${prefix}-bldg-`))
            ? '配置待修正，修正后核算本方实体数。'
            : sideView?.entityCounts
              ? `野战 ${sideView.entityCounts.fieldTotal} · 驻车 ${sideView.entityCounts.ramGarrisonTotal}${
                  sideView.entityCounts.buildingCount > 0 ? ` · 建筑 ${sideView.entityCounts.buildingCount}` : ''
                }${
                  sideView.entityCounts.combatGarrisonCount > 0 ? ` · 建筑驻军 ${sideView.entityCounts.combatGarrisonCount}` : ''
                } · ${label}实体 ${sideView.entityCounts.entityTotal} / ${SIM2D_MAX_PER_SIDE}`
              : '修正后核算本方实体数。'
        }
        garErrors={(sideView?.errors ?? [])
          .filter((e) => e.field === `${prefix}-gar-${index}` || e.field === `${prefix}-gar-uid-${index}` || e.field === `${prefix}-gar-qty-${index}`)
          .map((e) => e.message)}
        onChangeGarrison={(nextGar) => onChangeRow({ garrison: nextGar })}
      />
      {auraHint && onMoveTo && (
        <div className="mix-aura-hint" role="note" data-t={`${prefix}-aura-hint-${index}`}>
          <div className="mix-aura-hint-copy">
            <span className="mix-aura-hint-title">{auraHint.title}</span>
            <span className="mix-aura-hint-body">{auraHint.body}</span>
          </div>
          <button
            type="button"
            className="mix-aura-hint-btn"
            data-t={`${prefix}-aura-move-${index}`}
            onClick={() => onMoveTo(auraHint.targetRowIndex, auraHint.unitName)}
          >
            {auraHint.actionLabel}
          </button>
        </div>
      )}
      <details className="mix-row-stats">
        <summary>生效属性与未计入效果</summary>
        {r ? (
          <>
            <dl className="mix-stats">
              {statRows.map(([k, v, cls]) => <div key={k}><dt>{k}</dt><dd className={cls}>{v}</dd></div>)}
              {!fighterCanAttack(r.F) ? (
                <div><dt>本场命中口径</dt><dd>{NO_NORMAL_ATTACK_REASON}</dd></div>
              ) : fighterUsesAssumeHit(r.F) ? (
                <div className="mix-acc-row" data-t={`mix-assume-hit-stat-${side}-${index}`}>
                  <dt><span>本场命中口径</span><small className="note mix-acc-sub">目录准确度 <span className="num nw">0%</span></small></dt>
                  <dd><span className="pk-acc-pill nw">按每击命中估算</span></dd>
                </div>
              ) : (
                <div><dt>命中率</dt><dd className="num nw">{`${formatHp(r.F.acc * 100)}%`}</dd></div>
              )}
            </dl>
            {([['实际攻击类别（含附加攻击）', r.F.attack], ['实际护甲类别', r.F.armor]] as const).map(([title, values]) => (
              <div key={title}>
                <h4>{title}</h4>
                <dl className="mix-stats" aria-label={title}>
                  {Object.entries(values).map(([category, value]) => <div key={category}><dt>{category}</dt><dd className="num nw">{formatHp(value)}</dd></div>)}
                </dl>
              </div>
            ))}
            <p className="note">以上类别直接用于逐击伤害；负类别攻击按原公式抵扣，零类别护甲不代表忽略该类攻击。</p>
            {rowTechCountView && (
              <p className="note mix-row-tech-summary" data-t={`${prefix}-row-tech-summary-${index}`}>
                <span className="num nw">{rowTechCountView.sideSummaryText}</span> · {rowTechCountView.rowBreakdownText}
              </p>
            )}
            <p className="note">{battleTechLabel}{[...r.sel].filter((id) => battleIds.has(id)).map((id) => core.techById[id]?.zh).join('、') || '无'}</p>
            {ctx && sideView && <MixedRowTechReceiptGroup ctx={ctx} side={side} rowIndex={index} unit={r.u} input={input} sideView={sideView} receiptCtx={receiptCtx} />}
            <p className="note">本行团队数值效果：<NumWrappedText text={formatMixedRowTeamEffects(r.civ, r.u)} /></p>
            <p className="note">
              常驻文明加成：
              <NumWrappedText
                text={[...civBonusNotes(r.u, r.civ), ...(r.friendlyFire.civReduced ? ['受友军误伤伤害 -50%（2D 仿真生效）'] : []), ...mixedRowCivElevationNotes(r.civ, r.age, selectedTechsOf(r))].join('；') || '无适用条目'}
              />
            </p>
          </>
        ) : (
          <p className="note">请先修正本行单位与共享上下文，暂不展示有效属性。</p>
        )}
        <p className="note">
          2D 仿真中，近战排在远程前，同类按填写顺序布阵。交战时按位置和射程选取目标，行号不决定谁先受击。任一方超过{' '}
          <span className="num nw">{SIM2D_MAX_PER_SIDE} 个实体</span>时，快速解析按填写顺序估算交锋。目录准确度为 <span className="num nw">0%</span> 的特殊远程攻击按每击命中主目标估算。
        </p>
        {index === 0 && hasSideErrors && <p className="mix-field-error">本方配置尚有错误，以上仅供修正时核对；不可据此生成战果。</p>}
      </details>
    </div>
  );
}
