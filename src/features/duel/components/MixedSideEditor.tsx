import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { civByEn, type Core } from '../../../data';
import { militaryTechAge } from '../../../domain/availabilityAge';
import { isDuelExcludedUnit } from '../../../domain/duelBudget';
import { civRelicBonus } from '../../../domain/effects';
import type { MixedSideInput } from '../../../domain/mixedDuelParams';
import { toggleTech } from '../../../domain/prereq';
import { parseRelicCount } from '../../../domain/relicParams';
import type { SimContext } from '../../../domain/simulator';
import type { Unit } from '../../../domain/types';
import { unitOptionLabel } from '../../../domain/unitOptionLabel';
import { AgePicker, buildAgeOptions } from '../../../shared/ui/AgePicker';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { CivArtLayer } from '../../../shared/ui/CivArtLayer';
import { Icon } from '../../../shared/ui/Icon';
import { RelicCountSelector } from '../../../shared/ui/RelicCountSelector';
import { resolveSideArtCiv } from '../../../shared/utils/civBackgrounds';
import {
  isPresetSelectableMixedTech,
  mixedSideRelicMatchedUnits,
  resolveActiveMixedPreset,
  resolveMixedSide,
  stripIneligibleMixedRelics,
  type MixedSideView,
  type MixedTechOption,
} from '../logic/mixedDuel';
import { duelMixedQtySourceText, mixedQtyIssueText, type DuelModeMemory } from '../logic/duelModeMemory';
import { computeMixedSideEntityTotal } from '../logic/mixedBuildings';
import { canonicalizeSideBuildingGarrisons } from '../logic/mixedBuildingsSanitize';
import { mixedSideCanKite, mixedSideHasMeleeFront } from '../logic/duelKiteView';
import { buildMixedRowMoveFeedback, computeMixedRowRoleTags, isMixedAnalyticFallback, sideHasFieldRowIssue } from '../logic/mixedFormationView';
import type { MixedTechIssueAnalysis } from '../logic/mixedInvalidTechs';
import type { MixedTrainingTransfer } from '../logic/mixedTrainingTransfer';
import { MixedBuildingsSection } from './MixedBuildingsSection';
import { MixedRowCard } from './MixedRowCard';
import { MixedTechOptionContent, type MixedTechReceiptContext } from './MixedTechReceipt';
import { MixedTrainingAction } from './MixedTrainingAction';
import { computeMixedOwnTeam, MixedOwnTeamSummary, MixedTeamChecklist } from './MixedTeamSection';
import { MixedTechIssuePanel } from './MixedTechIssuePanel';
import { RangedModeToggle } from './RangedModeToggle';
import '../unmodeled-notes.css';

export function formatMixedTechEffectText(opt: MixedTechOption): ReactNode {
  if (opt.rows.length === 0) {
    if (opt.buildingNumeric) return '防御建筑战斗数值计入';
    if (opt.buildingBallistics) return '防御建筑 2D 弹道预判计入';
    if (opt.buildingGarrison) return '防御建筑驻军火力计入';
    if (opt.buildingSpecial) return '防御建筑特色机制计入';
    if (opt.garrisonBuildingIndices?.length) return '弹出驻军战斗数值计入';
  }
  if (opt.splashRows?.length && opt.unmodeledRows?.length) {
    const splashNums = opt.splashRows.map((i) => i + 1).join('、');
    const unmNums = opt.unmodeledRows.map((i) => i + 1).join('、');
    return (
      <>
        <span className="num nw">第 {splashNums} 行</span>
        {opt.numeric ? '数值与远程溅射' : '远程溅射'}计入，
        <span className="num nw">第 {unmNums} 行</span>未计入战斗
      </>
    );
  }
  if (opt.splashRows?.length || opt.rangedSplash) {
    return opt.numeric ? '匹配行数值与远程溅射计入' : '匹配行远程溅射计入';
  }
  if (opt.passThroughRows?.length && opt.unmodeledRows?.length) {
    const ptNums = opt.passThroughRows.map((i) => i + 1).join('、');
    const unmNums = opt.unmodeledRows.map((i) => i + 1).join('、');
    return (
      <>
        <span className="num nw">第 {ptNums} 行</span>
        {opt.numeric ? '数值与直线穿透' : '直线穿透'}计入，
        <span className="num nw">第 {unmNums} 行</span>未计入战斗
      </>
    );
  }
  if (opt.passThroughRows?.length || opt.passThrough) {
    return opt.numeric ? '匹配行数值与直线穿透计入' : '匹配行直线穿透计入';
  }
  if (opt.numeric && opt.trample) return '匹配行数值与近战践踏计入';
  if (opt.trample) return '匹配行近战践踏计入';
  if (opt.numeric) return '匹配行数值计入';
  if (opt.ballistics) return '匹配行 2D 弹道预判计入';
  if (opt.partial) return '部分费用已解码，另含未解码效果（不影响混编战果；带入训练费用按估算折算）';
  if (opt.cost) return '仅费用记录，不影响混编战果';
  return '文本效果未计入战斗';
}

export function MixedSideEditor({
  side,
  input,
  view,
  core,
  ctx,
  units,
  formatUnitLabel,
  transfer,
  focusField,
  receiptCtx,
  techAnalysis,
  techObjectHint,
  modeMemory,
  pending = false,
  onChange,
}: {
  side: 'a' | 'b';
  input: MixedSideInput;
  view: MixedSideView;
  core: Core;
  ctx: SimContext;
  units?: { u: Unit }[];
  formatUnitLabel?: (unit: Unit) => string;
  transfer: MixedTrainingTransfer;
  focusField: (id: string) => void;
  receiptCtx?: MixedTechReceiptContext;
  techAnalysis?: MixedTechIssueAnalysis;
  techObjectHint?: string | null;
  modeMemory?: DuelModeMemory;
  pending?: boolean;
  onChange: (next: MixedSideInput, announcement?: string, opts?: { preserveSeed?: boolean }) => void;
}) {
  const prefix = `mix-${side}`,
    label = `${side.toUpperCase()} 方`;
  const fallbackUnits = useMemo(
    () => (units && formatUnitLabel ? [] : core.units.filter((u) => u.civs.length && !isDuelExcludedUnit(u.id))),
    [core, units, formatUnitLabel],
  );
  const resolvedUnits = useMemo(() => units ?? fallbackUnits.map((u) => ({ u })), [units, fallbackUnits]);
  const resolvedFormatUnitLabel = useMemo(
    () => formatUnitLabel ?? ((unit: Unit) => unitOptionLabel({ core }, unit, fallbackUnits)),
    [formatUnitLabel, core, fallbackUnits],
  );
  const activePreset = resolveActiveMixedPreset(input, view);
  const validAge = /^[1-4]$/.test(input.age) ? +input.age : null;
  const age = validAge ?? +input.age;
  const focusRafRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (focusRafRef.current !== null) cancelAnimationFrame(focusRafRef.current);
    },
    [],
  );
  const focus = (id: string) => {
    if (focusRafRef.current !== null) cancelAnimationFrame(focusRafRef.current);
    focusRafRef.current = requestAnimationFrame(() => {
      focusRafRef.current = null;
      const el = document.getElementById(id);
      if (el && !('disabled' in el && (el as HTMLButtonElement).disabled)) el.focus();
    });
  };
  const emitChange = (next: MixedSideInput, announcement?: string) => {
    let out = canonicalizeSideBuildingGarrisons({ core, trees: ctx.trees }, stripIneligibleMixedRelics(core, next));
    if (out.kite === true && !mixedSideCanKite(resolveMixedSide(ctx, core, out, side))) {
      const { kite: _droppedKite, ...rest } = out;
      void _droppedKite;
      out = rest;
    }
    onChange(out, announcement);
  };
  const relicBonus = civRelicBonus(input.civ);
  const relicMatchedUnits = relicBonus ? mixedSideRelicMatchedUnits(input.civ, view.rows) : [];
  const changeRow = (index: number, value: Partial<MixedSideInput['rows'][number]>) =>
    emitChange({ ...input, rows: input.rows.map((r, i) => (i === index ? { ...r, ...value } : r)) });
  const errors = (field: string) => view.errors.filter((e) => e.field === `${prefix}-${field}`);
  const fieldErrors = (field: string) =>
    errors(field).length ? (
      <p id={`${prefix}-${field}-error`} className="mix-field-error">
        {errors(field)
          .map((e) => e.message)
          .join('；')}
      </p>
    ) : null;
  const preset = (scope: 'none' | 'current' | 'full') => {
    const targetAge = scope === 'full' ? 4 : age;
    const nextWithAge = canonicalizeSideBuildingGarrisons({ core, trees: ctx.trees }, { ...input, age: String(targetAge) });
    const options = resolveMixedSide(ctx, core, nextWithAge, side).techs;
    const selected =
      scope === 'none'
        ? []
        : options
            .filter((t) => isPresetSelectableMixedTech(t) && militaryTechAge(input.civ, t.t.id, t.t.age) <= targetAge)
            .map((t) => String(t.t.id));
    onChange(
      { ...nextWithAge, techs: selected },
      `${label}已应用${scope === 'none' ? '无科技' : scope === 'full' ? '帝王时代满科技' : '当前时代科技'}预设`,
    );
  };
  const numeric = input.techs.filter((id) => view.techs.some((o) => String(o.t.id) === id && Boolean(o.numeric || o.buildingNumeric))).length;
  const entityCounts = view.entityCounts ?? computeMixedSideEntityTotal(view.total ?? 0, input.buildings);
  const hasBuildings = (input.buildings?.length ?? 0) > 0;
  const jumpToBuildingTech = (buildingIndex: number, hasMurderHoles: boolean) => {
    const targetId =
      hasMurderHoles && view.techs.some((o) => o.t.id === 322)
        ? `${prefix}-tech-322`
        : (() => {
            const firstMatch = view.techs.find((o) => o.buildingIndices?.includes(buildingIndex));
            return firstMatch ? `${prefix}-tech-${firstMatch.t.id}` : `${prefix}-techs`;
          })();
    focusField(targetId);
  };
  const firstQtyMeta = modeMemory?.mixedQty?.[side] ?? null;
  const percentage = (qty: string) =>
    view.total !== null && view.total > 0 && input.rows.every((r) => /^[1-9]\d*$/.test(r.qty) && Number.isSafeInteger(+r.qty))
      ? `${((+qty / view.total) * 100).toFixed(1)}%`
      : '—';
  const isAnalyticFallback = isMixedAnalyticFallback(receiptCtx);
  const sideFieldInvalid = sideHasFieldRowIssue(view, side);
  const rowRoleTags = computeMixedRowRoleTags(view, side, isAnalyticFallback);
  const move = (index: number, delta: number) => {
    const next = [...input.rows],
      target = index + delta;
    [next[index], next[target]] = [next[target]!, next[index]!];
    const feedback = buildMixedRowMoveFeedback({ label, view, index, target, analyticFallback: isAnalyticFallback, sideFieldInvalid });
    onChange({ ...input, rows: next }, feedback.announcement, { preserveSeed: feedback.preserveSeed });
    const direction = delta < 0 ? (target > 0 ? 'up' : 'down') : target < next.length - 1 ? 'down' : 'up';
    focus(`${prefix}-${direction}-${target}`);
  };
  const civObj = civByEn(input.civ);
  const artCiv = resolveSideArtCiv([civObj?.en]);
  const ownTeam = computeMixedOwnTeam(input.civ, view.rows);
  return (
    <section className={`mix-side side-${side} civ-art-host`} aria-labelledby={`${prefix}-title`}>
      <CivArtLayer civ={artCiv} side={side} variant="head-band" mirror={side === 'b'} />
      <header className="mix-side-head">
        <div className="mix-side-head-main">
          <h2 id={`${prefix}-title`}>
            <span className={`ds-pill civ-side-badge is-${side}`}>{side.toUpperCase()} 方</span>
            <span>配置</span>
          </h2>
        </div>
      </header>
      <div className="mix-context">
        <div>
          <label htmlFor={`${prefix}-civ`}>文明</label>
          <CivPicker
            id={`${prefix}-civ`}
            label={`${label}文明`}
            value={input.civ}
            emptyText="选择文明"
            compactTrigger
            onChange={(civ) => emitChange({ ...input, civ })}
          />
          {!pending && fieldErrors('civ')}
        </div>
        <div>
          <label htmlFor={`${prefix}-age`}>本方共用时代</label>
          <AgePicker
            variant="popover"
            id={`${prefix}-age`}
            label={`${label}本方共用时代`}
            value={input.age}
            options={buildAgeOptions()}
            invalid={!/^[1-4]$/.test(input.age) || errors('age').length > 0}
            invalidText={`无效时代：${input.age || '空'}`}
            describedBy={errors('age').length ? `${prefix}-age-error` : undefined}
            onChange={(v) => emitChange({ ...input, age: v })}
          />
          {fieldErrors('age')}
        </div>
      </div>
      <div className="bar mix-presets" aria-label={`${label}科技预设`}>
        {(
          [
            ['none', '无科技'],
            ['current', '当前时代科技'],
            ['full', '满科技'],
          ] as const
        ).map(([scope, text]) => (
          <button
            key={scope}
            type="button"
            className={activePreset === scope ? 'on' : undefined}
            aria-pressed={activePreset === scope}
            onClick={() => preset(scope)}
          >
            {text}
          </button>
        ))}
      </div>
      {input.rows.length > 1 &&
        (isAnalyticFallback ? (
          <p className="note mix-queue-note">快速解析按填写顺序估算交锋，调换行序可能改变结果。</p>
        ) : (
          <p className="note mix-order-callout">
            <strong>2D 布阵时，近战自动排在远程前。</strong>
            近战之间、远程之间，都按填写顺序从前往后排。
          </p>
        ))}
      <div id={`${prefix}-rows`} tabIndex={-1}>
        {!pending && fieldErrors('rows')}
        {input.rows.map((row, i) => (
          <MixedRowCard
            key={i}
            side={side}
            index={i}
            rowCount={input.rows.length}
            row={row}
            state={view.rows[i]}
            sideView={view}
            input={input}
            core={core}
            ctx={ctx}
            age={age}
            receiptCtx={receiptCtx}
            units={resolvedUnits}
            formatUnitLabel={resolvedFormatUnitLabel}
            percentage={percentage(row.qty)}
            qtySourceText={i === 0 && firstQtyMeta ? duelMixedQtySourceText(firstQtyMeta.source) : undefined}
            qtyIssueText={i === 0 && firstQtyMeta ? mixedQtyIssueText(side.toUpperCase() as 'A' | 'B', firstQtyMeta.issue ?? null, row.qty) : null}
            hasSideErrors={!!view.errors.length}
            hasUnitError={!!errors(`unit-${i}`).length}
            hasQtyError={!!errors(`qty-${i}`).length}
            unitErrorNode={fieldErrors(`unit-${i}`)}
            qtyErrorNode={fieldErrors(`qty-${i}`)}
            rowRoleTag={rowRoleTags[i] ?? null}
            onMove={(delta) => move(i, delta)}
            onDelete={() => {
              emitChange({ ...input, rows: input.rows.filter((_, n) => n !== i) }, `${label}已删除第 ${i + 1} 行`);
              focus(input.rows.length > 1 ? `${prefix}-unit-${Math.min(i, input.rows.length - 2)}` : `${prefix}-add`);
            }}
            onChangeRow={(value) => changeRow(i, value)}
          />
        ))}
      </div>
      {!pending && !input.rows.length && (
        <p className="mix-info">
          {hasBuildings
            ? '当前为纯建筑守波配置（0 行野战兵）；如需野战协同可点击下方「添加兵种」。'
            : '野战部队与防御建筑均为空，请至少添加一行单位或一座防御建筑。'}
        </p>
      )}
      <footer className="mix-add">
        <button
          type="button"
          id={`${prefix}-add`}
          disabled={input.rows.length >= 3}
          onClick={() => {
            onChange({ ...input, rows: [...input.rows, { uid: '', qty: '1' }] }, `${label}已添加空白单位行`);
            focus(`${prefix}-unit-${input.rows.length}`);
          }}
        >
          <Icon name="plus" />
          添加兵种
        </button>
        <span className="note">
          {input.rows.length >= 3 ? (
            '已达 3 行上限；更换单位请在现有行选择'
          ) : (
            <>
              <span className="num nw">0–3 行</span>野战兵 · 每侧至少 <span className="num nw">1</span> 参战实体
            </>
          )}
        </span>
      </footer>
      <MixedBuildingsSection
        side={side}
        input={input}
        core={core}
        trees={ctx.trees}
        buildingViews={view.buildings ?? []}
        entityCounts={entityCounts}
        onChangeBuildings={(nextBuildings, announcement) => {
          const nextSide: MixedSideInput = nextBuildings?.length
            ? { ...input, buildings: nextBuildings }
            : (() => {
                const { buildings: _dropped, ...rest } = input;
                void _dropped;
                return rest;
              })();
          emitChange(nextSide, announcement);
        }}
        onJumpTech={jumpToBuildingTech}
      />
      {relicBonus && relicMatchedUnits.length > 0 && (
        <RelicCountSelector
          variant="mixed"
          side={side}
          value={parseRelicCount(input.relics, relicBonus.maxRelics)}
          maxRelics={relicBonus.maxRelics}
          perRelicAtk={relicBonus.perRelicAtk}
          maxAtk={relicBonus.maxAtk}
          ageLocked={validAge === null || validAge < relicBonus.minAge}
          matchedUnits={relicMatchedUnits}
          onChange={(n) => {
            if (n > 0) onChange({ ...input, relics: String(n) });
            else {
              const { relics: _dropped, ...rest } = input;
              void _dropped;
              onChange(rest);
            }
          }}
        />
      )}
      {mixedSideCanKite(view) && (
        <RangedModeToggle
          side={side}
          active={input.kite === true}
          hasMeleeFront={!isAnalyticFallback && mixedSideHasMeleeFront(view)}
          analyticFallback={isAnalyticFallback}
          onChange={(k) => onChange(k ? { ...input, kite: true } : { ...input, kite: undefined })}
        />
      )}
      <MixedOwnTeamSummary side={side} own={ownTeam} />
      <div className="mix-card-foot">
        {techAnalysis && <MixedTechIssuePanel side={side} input={input} core={core} analysis={techAnalysis} objectHint={techObjectHint} onChange={onChange} />}
        <details className="mix-techs">
          <summary id={`${prefix}-tech-summary`} tabIndex={-1}>
            <span>自选科技</span>
            <span className="num nw">（数值科技 {numeric} 项）</span>
            <Icon name="chevron-down" className="ic mix-techs-chevron" />
          </summary>
          <p className="note mix-techs-intro">本方常驻团队加成已自动计入；下方仅按需勾选共用科技，修改上下文不会自动替换单位或删除科技。</p>
          <div id={`${prefix}-techs`} tabIndex={-1} className="mix-checklist" aria-label={`${label}共用科技`}>
            <h3>共用科技</h3>
            <p className="note">按本方各行适用科技取并集，效果只作用于匹配单位；选中自动补齐可选前置，取消级联移除后继。</p>
            {fieldErrors('techs')}
            {view.techs.map((opt) => {
              const { t } = opt;
              return (
                <label key={t.id} className="mix-check">
                  <input
                    id={`${prefix}-tech-${t.id}`}
                    type="checkbox"
                    checked={input.techs.includes(String(t.id))}
                    disabled={militaryTechAge(input.civ, t.id, t.age) > age && !input.techs.includes(String(t.id))}
                    onChange={() =>
                      onChange({
                        ...input,
                        techs: [
                          ...toggleTech(
                            t.id,
                            new Set(input.techs.map(Number)),
                            view.techs.filter((o) => militaryTechAge(input.civ, o.t.id, o.t.age) <= age).map((o) => o.t),
                            core.techById,
                          ),
                        ].map(String),
                      })
                    }
                  />
                  <MixedTechOptionContent
                    ctx={ctx}
                    side={side}
                    opt={opt}
                    input={input}
                    sideView={view}
                    receiptCtx={receiptCtx}
                    formatLegacyEffect={formatMixedTechEffectText}
                  />
                </label>
              );
            })}
            {!view.techs.length && <p className="note">选择有效单位与文明后显示适用科技。</p>}
          </div>
          <MixedTeamChecklist prefix={prefix} label={label} own={ownTeam} />
        </details>
        <MixedTrainingAction side={side} input={input} transfer={transfer} focusField={focusField} pending={pending} />
      </div>
    </section>
  );
}
