import { useMemo, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { civByEn } from '../../../data';
import { useCore } from '../../../data/hooks';
import { militaryTechAge } from '../../../domain/availabilityAge';
import { BALLISTICS_TECH_ID, ballisticsScope } from '../../../domain/ballistics';
import { DPS_UNAVAILABLE_REASON, fighterCanAttack, fighterCycleRof, fighterUsesAssumeHit, mainAttackType, NO_NORMAL_ATTACK_REASON } from '../../../domain/duel';
import type { SideSpec } from '../../../domain/duelState';
import { applicableUnmodeledTechIds } from '../../../domain/duelUnmodeled';
import { TEAM_BONUSES, type CivRelicBonus } from '../../../domain/effects';
import { baseUnit, isElite, type collapse } from '../../../domain/family';
import { formatHp } from '../../../domain/hpFormat';
import type { ProductionContext } from '../../../domain/production';
import { fmtTrim } from '../../../domain/shared/formatNumbers';
import { duelToTrainTotal } from '../../../domain/productionTransfer';
import { baseStats, civBonusNotes, makeSimContext, type SimContext } from '../../../domain/simulator';
import { unitTrainCount } from '../../../domain/trainBatch';
import { encodeTrainTotal } from '../../../domain/trainTotal';
import type { Unit } from '../../../domain/types';
import { unitAvailable } from '../../../domain/unitAvailability';
import { subformBudgetNote } from '../../../domain/unitForm';
import { unitOptionLabel } from '../../../domain/unitOptionLabel';
import { AgePicker, buildAgeOptions } from '../../../shared/ui/AgePicker';
import { StatIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import '../../../shared/ui/productionTransfer.css';
import { RangeB } from '../../../shared/ui/RangeB';
import { RealCostBlock } from '../../../shared/ui/RealCost';
import { RelicCountSelector } from '../../../shared/ui/RelicCountSelector';
import SimPanel, { type StatRow } from '../../../shared/ui/sim/SimPanel';
import { NumWrappedText } from '../../../shared/ui/widgets';
import { productionTransferState } from '../../../shared/utils/productionTransferState';
import { SIM_ROWS } from '../../../shared/utils/simFormat';
import {
  filterExplicitTechsForAge,
  isUnavail,
  r1,
  switchSideCivWithFallback,
  switchSideForm,
  switchSideUnit,
  type DuelAutoSwitchInfo,
  type DuelNoticeAction,
  type SideState,
} from '../logic/duelSide';
import { EMPTY_TRAINING_TECH } from '../logic/trainingCostView';
import '../duel-result.css';
import '../duel-extras.css';
import { CostDiscountBlock } from './CostDiscount';
import { DuelFormToggle } from './DuelFormToggle';
import { DuelSideHead, DuelSidePickers, UnavailSide } from './DuelUnavailSide';
import { PkCost } from './PkCost';
import { radioKeyboard } from './radioKeyboard';
import { RangedModeToggle } from './RangedModeToggle';
import { TrainingPrice } from './TrainingPrice';

const AGES = [1, 2, 3, 4] as const;

export function Side({
  k,
  side,
  ctx,
  fams,
  onChange,
  count,
  batches,
  bud,
  budgetMode = 'r',
  time,
  hideTimeCount = false,
  context,
  canKite = false,
  kite = false,
  onKiteChange,
  relicBonus = null,
  relics = 0,
  onRelicsChange,
  autoSwitchNotice = null,
  onDismissAutoSwitch,
  hideHead = false,
  hideTransfer = false,
  heroBlockedBudget = false,
}: {
  k: 'a' | 'b';
  side: SideState;
  ctx?: SimContext;
  fams: ReturnType<typeof collapse>;
  onChange: (s: SideSpec, noticeAction?: DuelNoticeAction) => void;
  count: number | null;
  batches?: number | null;
  bud: number;
  budgetMode?: 'r' | 'w';
  time: [number, number] | null;
  hideTimeCount?: boolean;
  context: ProductionContext;
  canKite?: boolean;
  kite?: boolean;
  onKiteChange?: (kite: boolean) => void;
  relicBonus?: CivRelicBonus | null;
  relics?: number;
  onRelicsChange?: (relics: number) => void;
  autoSwitchNotice?: DuelAutoSwitchInfo | null;
  onDismissAutoSwitch?: () => void;
  hideHead?: boolean;
  hideTransfer?: boolean;
  heroBlockedBudget?: boolean;
}) {
  const core = useCore()!;
  const simCtx = useMemo(() => ctx ?? makeSimContext(context.core.techs, context.trees), [ctx, context.core.techs, context.trees]);
  const fullUnits = useMemo(() => fams.map((entry) => entry.u), [fams]);
  const formatUnitLabel = useMemo(() => (unit: Unit) => unitOptionLabel(context, unit, fullUnits), [context, fullUnits]);
  const displayCount = count ?? 0;
  const transfer = useMemo(
    () =>
      count !== null && count >= 1
        ? duelToTrainTotal(context, { side: k, unit: side.owner, civ: side.civ, age: side.age, count, techs: side.spec.techs, selected: isUnavail(side) ? undefined : side.sel })
        : null,
    [context, k, side, count],
  );
  const transferLink = !hideTransfer && transfer ? (
    <Link className="duel-transfer-link" to={'/production?' + encodeTrainTotal(transfer.config)} state={productionTransferState(transfer.notice)} replace={false}>
      <Icon name="calculator" />
      <span>算 {k.toUpperCase()} 方{side.isSubform ? '原单位' : ''}训练总价</span>
      {displayCount > 1 && <span className="num nw">（× {displayCount}）</span>}
      <Icon name="arrow-right" />
    </Link>
  ) : null;
  if (isUnavail(side)) return <UnavailSide k={k} side={side} ctx={simCtx} fams={fams} formatUnitLabel={formatUnitLabel} onChange={onChange} transferLink={transferLink} context={context} hideHead={hideHead} />;

  const { u, owner, isSubform, spec } = side;
  const tc = unitTrainCount(owner);
  const base = baseUnit(owner, core.fam);
  const elite = core.fam.eliteOf[base.id];
  const eliteSelected = isElite(owner, core.fam);
  const preset = Array.isArray(spec.techs) ? (spec.techs.length ? '' : 'none') : spec.techs === 'f' && side.age < 4 ? 'c' : spec.techs;
  const rows: StatRow[] = SIM_ROWS.map(([kk, n, ic]) => [kk, n, ic === null ? (mainAttackType(u) === '穿刺' ? 'patk' : 'atk') : ic]);
  const civZh = civByEn(side.civ)?.zh ?? side.civ;
  const ownTeamLabels = TEAM_BONUSES.filter(([teamCiv, , f]) => teamCiv === side.civ && f(u)).map(([, label]) => label);
  const selectTier = (targetTier: Unit) => {
    const nextUid = isSubform ? (targetTier.form?.id ?? targetTier.id) : targetTier.id;
    onChange(isSubform ? switchSideForm(simCtx, core.unitById, spec, nextUid) : switchSideUnit(core.techById, spec, nextUid, targetTier.chargeType ?? 0, targetTier.cls), 'clear');
  };

  const secVolley = side.F.secondaryVolley;
  const isBurst = secVolley?.isBurstSequential === true;
  const cycleRof = fighterCycleRof(side.F);
  const burstExtraSeconds = isBurst ? secVolley.count * secVolley.burstStepSeconds : 0;
  const primaryAccPct = Math.round(side.F.acc * 100);
  const secondaryAccPct = secVolley ? Math.round(secVolley.acc * 100) : primaryAccPct;
  const splitAcc = Boolean(secVolley && Math.abs(secVolley.acc - side.F.acc) > 1e-9);

  const statCells: readonly (readonly [string, string, ReactNode])[] = [
    ['hp', '生命值', <span className="num nw">{formatHp(side.F.hp)}</span>],
    [
      fighterCanAttack(side.F) && mainAttackType(u) === '穿刺' ? 'patk' : 'atk',
      '攻击',
      fighterCanAttack(side.F) ? (
        <span className="duel-atk-val">
          <span className="nw"><span className="num">{r1(side.S.atk)}</span>{`（${mainAttackType(u)}）`}</span>
          {(side.F.projectiles ?? 1) > 1 && (
            <span className="duel-proj-pill num nw" data-t={`pk-proj-stat-${k}`} title={`每轮发出 ${side.F.projectiles} 发同型满额弹丸（已计入伤害）`}>每轮 ×{side.F.projectiles}</span>
          )}
          {secVolley && secVolley.count > 0 && (
            <span className="duel-proj-pill num nw" data-t={`pk-sec-proj-stat-${k}`} title={`每轮主弹外附加 ${secVolley.count} 枚独立副弹丸（已计入伤害）`}>1 + {secVolley.count} 副弹</span>
          )}
        </span>
      ) : (
        <span data-t={`pk-no-atk-${k}`}>{NO_NORMAL_ATTACK_REASON}</span>
      ),
    ],
    ['marm', '护甲', <span className="num nw">{`${r1(side.S.ma)} / ${r1(side.S.pa)}`}</span>],
    [
      'rof',
      isBurst ? '实效周期' : '攻击间隔',
      !fighterCanAttack(side.F) ? (
        <span>{NO_NORMAL_ATTACK_REASON}</span>
      ) : side.S.rof > 0 ? (
        <span className="duel-rof-val">
          <span className="num nw">{isBurst ? `${fmtTrim(cycleRof, 3)} 秒` : `${Math.round(side.S.rof * 100) / 100}s`}</span>
          {isBurst && (
            <small className="note duel-rof-sub" data-t={`pk-burst-rof-sub-${k}`}>含连射 <span className="num nw">{fmtTrim(burstExtraSeconds, 3)} 秒</span></small>
          )}
        </span>
      ) : (
        <>—<small className="note rof-reason" data-t="rof-reason">{DPS_UNAVAILABLE_REASON}</small></>
      ),
    ],
    ['range', '射程', <><span className="num nw">{r1(side.S.rng)}</span><RangeB u={side.S} compact /></>],
    !fighterCanAttack(side.F)
      ? ['acc', '本场命中口径', <span data-t={`pk-no-atk-acc-${k}`}>{NO_NORMAL_ATTACK_REASON}</span>]
      : fighterUsesAssumeHit(side.F)
        ? [
            'acc',
            '本场命中口径',
            <span className="duel-acc-assume" data-t={`pk-assume-hit-stat-${k}`}>
              <span className="pk-acc-pill nw">按每击命中估算</span>
              <small className="note duel-acc-sub">目录准确度 <span className="num nw">0%</span></small>
            </span>,
          ]
        : splitAcc
          ? [
              'acc',
              '命中率',
              <span className="duel-acc-split" data-t={`pk-split-acc-stat-${k}`}>
                <span className="nw">主弹 <span className="num">{primaryAccPct}%</span></span>
                <span className="nw">副弹 <span className="num">{secondaryAccPct}%</span></span>
              </span>,
            ]
          : ['acc', '命中率', <span className="num nw">{`${primaryAccPct}%`}</span>],
  ];

  return (
    <div className={`duel-side side-${k} civ-art-host`} id={`duel-${k}`}>
      {!hideHead && (
        <DuelSideHead
          k={k}
          u={u}
          civ={side.civ}
          age={side.age}
          titleExtra={displayCount > 1 && <span className="tag duel-count-pill num nw">× {displayCount}</span>}
          metaExtra={
            <span className="duel-meta-price">
              {isSubform && <span className="duel-cost-origin nw" data-t={`duel-cost-origin-${k}`}>原单位造价</span>}
              <PkCost cost={side.training.price.cost} base={side.training.before} showPairTag={(bud > 0 || time !== null) && tc > 1} />
            </span>
          }
        />
      )}
      <DuelSidePickers
        k={k}
        owner={owner}
        civ={side.civ}
        fams={fams}
        formatUnitLabel={formatUnitLabel}
        onUnitChange={(x) => onChange(switchSideUnit(core.techById, spec, x.id, x.chargeType ?? 0, x.cls), 'clear')}
        onCivChange={(nextCiv) => {
          const res = switchSideCivWithFallback(
            simCtx,
            { units: context.core.units, byId: context.core.unitById, techById: context.core.techById, trees: context.trees, fam: context.core.fam },
            spec,
            owner,
            isSubform,
            nextCiv,
          );
          onChange(res.spec, res.switched ?? 'clear');
        }}
        unitExtra={
          elite && (
            <span className="eseg" role="radiogroup" aria-label="普通/精锐" onKeyDown={radioKeyboard}>
              <button type="button" role="radio" aria-checked={owner.id === base.id} tabIndex={owner.id === base.id ? 0 : -1} className={owner.id === base.id ? 'on' : undefined} onClick={() => selectTier(base)}>普通</button>
              <button type="button" role="radio" aria-checked={eliteSelected} tabIndex={eliteSelected ? 0 : -1} className={eliteSelected ? 'on' : undefined} onClick={() => selectTier(elite)}>精锐</button>
            </span>
          )
        }
      />
      {autoSwitchNotice && (
        <div className="duel-autoswitch-notice" role="status" aria-live="polite" aria-atomic="true" data-t={`duel-autoswitch-${k}`}>
          <Icon name="info" className="ic duel-autoswitch-ic" />
          <span className="duel-autoswitch-text">
            {autoSwitchNotice.exitedSubform
              ? `${autoSwitchNotice.civZh}无法训练「${autoSwitchNotice.fromUnitZh}」，已退出子形态并自动切换为「${autoSwitchNotice.toUnitZh}」（可在上方单位选择器改选其他兵种）。`
              : `${autoSwitchNotice.civZh}无法训练「${autoSwitchNotice.fromUnitZh}」，已自动切换为「${autoSwitchNotice.toUnitZh}」（可在上方单位选择器改选其他兵种）。`}
          </span>
          {onDismissAutoSwitch && (
            <button type="button" className="duel-autoswitch-close" aria-label="关闭提示" onClick={onDismissAutoSwitch}>
              <Icon name="x" />
            </button>
          )}
        </div>
      )}
      {owner.form && (
        <DuelFormToggle owner={owner} activeSubform={isSubform} ariaLabel={`${k.toUpperCase()} 方形态`} onSelect={(nextUid) => onChange(switchSideForm(simCtx, core.unitById, spec, nextUid), 'clear')} />
      )}
      <div className="duel-age-presets">
        <AgePicker
          variant="popover"
          id={`duel-${k}-age`}
          label={`${k.toUpperCase()} 方时代`}
          widthMode="auto"
          value={String(side.age)}
          options={buildAgeOptions(AGES, { isDisabled: (age) => !unitAvailable(context, side.civ, owner.id, age) })}
          onChange={(v) => {
            const nextAge = Number(v);
            const nextTechs: SideSpec['techs'] = Array.isArray(spec.techs)
              ? filterExplicitTechsForAge(spec.techs, core.techById, side.civ, nextAge)
              : spec.techs === 'f' && nextAge < 4
                ? 'c'
                : spec.techs;
            onChange({ ...spec, age: nextAge, ageSet: true, techs: nextTechs });
          }}
        />
        <div className="duel-presets" role="radiogroup" aria-label="科技预设" onKeyDown={radioKeyboard}>
          {(
            [
              ['none', '无科技', () => onChange({ ...spec, techs: [] })],
              ['c', '当前时代满', () => onChange({ ...spec, techs: 'c' })],
              ['f', '帝王满科技', () => onChange({ ...spec, techs: 'f', age: 4, ageSet: true })],
            ] as const
          ).map(([id, l, f]) => (
            <button key={id} type="button" role="radio" aria-checked={preset === id} tabIndex={preset === id || (!preset && id === 'none') ? 0 : -1} className={preset === id ? 'on' : undefined} onClick={f}>
              {l}
            </button>
          ))}
        </div>
      </div>
      {canKite && onKiteChange && <RangedModeToggle side={k} active={kite} onChange={onKiteChange} />}
      {relicBonus && onRelicsChange && (
        <RelicCountSelector variant="duel" side={k} value={relics} maxRelics={relicBonus.maxRelics} perRelicAtk={relicBonus.perRelicAtk} maxAtk={relicBonus.maxAtk} ageLocked={side.age < relicBonus.minAge} onChange={onRelicsChange} />
      )}
      <div data-t={`pk-cost-${k}`}>
        <TrainingPrice quote={side.training} sel={side.sel} bud={bud} budgetMode={budgetMode} count={count} batches={batches} trainCount={tc} formOrigin={u.formOrigin} hideOutcome={heroBlockedBudget} />
        <CostDiscountBlock unit={owner.zh} civ={civZh} d={side.disc} />
      </div>
      {time && (
        <RealCostBlock
          headingLevel={3}
          k={k}
          civ={side.civ}
          civZh={civZh}
          age={side.age}
          d={{ ...side.disc, cost: side.training.price.cost, exact: side.training.price.exact }}
          vils={time[0]}
          min={time[1]}
          trainCount={tc}
          hideCount={hideTimeCount}
          originNote={u.formOrigin ? subformBudgetNote(u.formOrigin) : undefined}
        />
      )}
      <dl className={secVolley ? 'duel-stats duel-stats--multi-proj' : 'duel-stats'}>
        {statCells.map(([ic, n, v]) => (
          <div className="duel-stat-cell" key={n}>
            <dt><StatIcon k={ic} t={n} />{n}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {ownTeamLabels.length > 0 && (
        <p className="duel-own-team" data-t={`duel-own-team-${k}`}>
          <Icon name="check" className="ic sim-team-own-ic" />
          <span>本方常驻团队加成（已自动计入）：<NumWrappedText text={ownTeamLabels.join('；')} /></span>
        </p>
      )}
      <div className="duel-card-foot">
        <details className="duel-tech">
          <summary>
            <span className="duel-tech-label">
              科技详情（已选 <span className="num nw">{side.sel.size} 项</span>）
            </span>
            <Icon name="chevron-down" className="ic duel-tech-chevron" />
          </summary>
          {!side.training.costs.length && <p className="note">{EMPTY_TRAINING_TECH}</p>}
          <SimPanel
            hideAge
            headingLevel={2}
            embedded={`duel-${k}`}
            civs={owner.civs}
            minAge={AGES.find((a) => unitAvailable(context, side.civ, owner.id, a)) ?? owner.age}
            civ={side.civ}
            age={side.age}
            sel={side.sel}
            cmp=""
            avail={[...side.avail, ...side.training.costs.filter((item) => !side.avail.some((row) => row.t.id === item.tech.id)).map((item) => ({ t: item.tech, ef: null }))]}
            selectableWithoutEffect={
              new Set([
                ...side.training.costs.map((item) => item.tech.id),
                ...applicableUnmodeledTechIds(side.avail, u.id, u.combatAbility ?? 0, u.chargeType ?? 0, u.cls),
                ...(ballisticsScope(u.id) === 'normal' ? [BALLISTICS_TECH_ID] : []),
                ...side.sel,
              ])
            }
            presetExtra={(scope) => {
              const limit = scope === 'all' ? 4 : scope;
              const unmodeled = applicableUnmodeledTechIds(side.avail, u.id, u.combatAbility ?? 0, u.chargeType ?? 0, u.cls);
              const includeBallistics = ballisticsScope(u.id) === 'normal';
              return new Set([
                ...side.training.costs.filter((item) => item.supported && militaryTechAge(side.civ, item.tech.id, item.tech.age) <= limit).map((item) => item.tech.id),
                ...side.avail
                  .filter(
                    (row) =>
                      (unmodeled.has(row.t.id) || (includeBallistics && row.t.id === BALLISTICS_TECH_ID)) &&
                      militaryTechAge(side.civ, row.t.id, row.t.age) <= limit,
                  )
                  .map((row) => row.t.id),
              ]);
            }}
            techById={core.techById}
            rows={rows}
            base={baseStats(u)}
            cur={side.S}
            cmpStats={null}
            civNotes={civBonusNotes(u, side.civ)}
            armorClasses={Object.entries(side.S.armc)}
            teamBonuses={TEAM_BONUSES.map(([civ, label, f]) => ({ civ, label, ok: f(u) }))}
            go={(civ, age, sel) => onChange({ uid: u.id, civ, age, ageSet: true, techs: [...sel] })}
            setCmp={() => {}}
          />
        </details>
        {transferLink}
      </div>
    </div>
  );
}
