import { Fragment, useMemo } from 'react';
import { Link } from 'react-router-dom';
import type { BreakpointCard } from '../../../domain/dashboardCombatBreakpoints';
import { buildAgeOptions } from '../../../shared/ui/AgePicker';
import { UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { DashboardAgeSegmented, DashboardSegmented } from '../components/DashboardPrimitives';
import {
  BREAKPOINT_PK_NOTE,
  buildBreakpointCardViewModel,
  isBreakpointCrossed,
  type BreakpointCardViewModel,
  type BreakpointMetricDisplay,
  type BreakpointTechDisplay,
  type TextSegment,
} from './combatBreakpointsModel';
import './combat-breakpoints.css';

type EraFilter = 0 | 2 | 3 | 4;
type ResultFilter = 'all' | 'crossed' | 'unchanged';

function RenderSegments({ segments }: { segments: readonly TextSegment[] }) {
  return (
    <>
      {segments.map((part, idx) =>
        part.numeric ? (
          <span key={idx} className="num nw">
            {part.text}
          </span>
        ) : (
          <Fragment key={idx}>{part.text}</Fragment>
        ),
      )}
    </>
  );
}

function conclusionClassName(conclusionKey: BreakpointCardViewModel['conclusionKey']): string {
  if (conclusionKey === 'unverified' || conclusionKey === 'divergent') return 'combat-bp-conclusion is-warn';
  if (conclusionKey === 'unchanged') return 'combat-bp-conclusion is-neutral';
  return 'combat-bp-conclusion';
}

function DefenderTarget({ vm }: { vm: BreakpointCardViewModel }) {
  const hp = vm.defenderHpRange;
  return (
    <p className="combat-bp-target">
      对 <strong>{vm.defenderLabel}</strong>{' '}
      {hp.changed ? (
        <span className="combat-bp-target-hp">
          <span className="sr-only">
            {hp.beforeNumeric ? `${hp.beforeText} 血` : hp.beforeText} 至 {hp.afterText}
          </span>
          <span className={hp.beforeNumeric ? 'num nw' : 'nw'} aria-hidden="true">{hp.beforeText}</span>
          <Icon name="arrow-right" className="ic combat-bp-arrow-sm" />
          <span className={hp.afterNumeric ? 'num nw' : 'nw'} aria-hidden="true">{hp.afterText}</span>
        </span>
      ) : (
        <span className={hp.afterNumeric ? 'combat-bp-target-hp num nw' : 'combat-bp-target-hp nw'}>{hp.afterText}</span>
      )}
    </p>
  );
}

function TechCountCell({ tech }: { tech: BreakpointTechDisplay }) {
  if (tech.kind === 'none' || tech.kind === 'unknown') return <span>{tech.afterText}</span>;
  if (tech.kind === 'same') return <span className="num nw">{tech.afterText}</span>;
  return (
    <span className="combat-bp-tech-pair nw">
      <span className="num nw">{tech.beforeText}</span>
      <Icon name="arrow-right" className="ic combat-bp-arrow-sm" />
      <span className="num nw">{tech.afterText}</span>
    </span>
  );
}

function SplitHitCell({ metric }: { metric: BreakpointMetricDisplay }) {
  const afterClass = metric.afterInfinite
    ? 'combat-bp-val-after is-infinite nw'
    : metric.afterNumeric
      ? 'combat-bp-val-after num nw'
      : 'combat-bp-val-after is-unknown nw';
  return (
    <li className="combat-bp-split-item is-hits">
      <span className="sr-only">{metric.srText}</span>
      <div className="combat-bp-split-visual" aria-hidden="true">
        <span className="combat-bp-label">{metric.displayLabel}</span>
        <span className="combat-bp-vals">
          <span className={metric.beforeNumeric ? 'combat-bp-val-before num nw' : 'combat-bp-val-before nw'}>
            {metric.displayBeforeText}
          </span>
          <Icon name="arrow-right" className="ic combat-bp-arrow" />
          <strong className={afterClass}>{metric.displayAfterText}</strong>
        </span>
        {metric.shortDeltaSegments && (
          <span className={`combat-bp-delta ${metric.deltaTone === 'muted' ? 'is-muted' : ''}`}>
            <RenderSegments segments={metric.shortDeltaSegments} />
          </span>
        )}
      </div>
    </li>
  );
}

function BreakpointMetrics({ vm }: { vm: BreakpointCardViewModel }) {
  if (vm.shared) {
    return (
      <div className="combat-bp-metrics is-shared">
        <div className="combat-bp-main-row combat-bp-shared-row is-hits">
          <div className="combat-bp-main-left">
            <DefenderTarget vm={vm} />
            <p className={conclusionClassName(vm.conclusionKey)}>
              <RenderSegments segments={vm.displayConclusionSegments} />
            </p>
          </div>
          <ul className="sr-only">
            <li>{vm.fullHits.srText}</li>
            <li>{vm.expectedHits.srText}</li>
            <li>{vm.damagePerHit.srText}</li>
            <li>{vm.expectedDamage.srText}</li>
          </ul>
          <span className="combat-bp-vals" aria-hidden="true">
            <span className="combat-bp-val-before num nw">{vm.sharedHitsBefore}</span>
            <Icon name="arrow-right" className="ic combat-bp-arrow" />
            <strong className="combat-bp-val-after num nw">
              {vm.sharedHitsAfter} <span className="combat-bp-unit">{vm.sharedHitsUnit}</span>
            </strong>
          </span>
        </div>

        {vm.altComparison && (
          <div className="combat-bp-alt-row">
            <div className="combat-bp-alt-left">
              <p className="combat-bp-alt-target">
                {vm.altComparison.targetLabel}{' '}
                <span className={vm.altComparison.hpNumeric ? 'num nw' : 'nw'}>{vm.altComparison.hpText}</span>
              </p>
              <p className="combat-bp-alt-note">
                <RenderSegments segments={vm.altComparison.noteSegments} />
              </p>
            </div>
            <span className="sr-only">
              ，变化前 {vm.altComparison.beforeText} {vm.altComparison.unit}，变化后 {vm.altComparison.afterText} {vm.altComparison.unit}
            </span>
            <span className="combat-bp-vals" aria-hidden="true">
              <span className="combat-bp-val-before num nw">{vm.altComparison.beforeText}</span>
              <Icon name="arrow-right" className="ic combat-bp-arrow" />
              <strong className="combat-bp-val-after num nw">
                {vm.altComparison.afterText} <span className="combat-bp-unit">{vm.altComparison.unit}</span>
              </strong>
            </span>
          </div>
        )}

        <div className="combat-bp-dmg-row combat-bp-shared-row is-dmg" aria-hidden="true">
          <span className="combat-bp-label">{vm.sharedDamageRowLabel}</span>
          <span className="combat-bp-vals">
            <span className={vm.damagePerHit.beforeNumeric ? 'combat-bp-dmg-val num nw' : 'combat-bp-dmg-val is-unknown nw'}>
              {vm.damagePerHit.displayBeforeText}
            </span>
            <Icon name="arrow-right" className="ic combat-bp-arrow-sm" />
            <strong className={vm.damagePerHit.afterNumeric ? 'combat-bp-dmg-val num nw' : 'combat-bp-dmg-val is-unknown nw'}>
              {vm.damagePerHit.afterText}
            </strong>
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="combat-bp-metrics is-split">
      <div className="combat-bp-main-row">
        <div className="combat-bp-main-left">
          <DefenderTarget vm={vm} />
          <p className={conclusionClassName(vm.conclusionKey)}>
            <RenderSegments segments={vm.displayConclusionSegments} />
          </p>
        </div>
      </div>
      <ul className="combat-bp-split">
        <SplitHitCell metric={vm.fullHits} />
        <SplitHitCell metric={vm.expectedHits} />
        <li className="combat-bp-split-item is-dmg">
          <span className="sr-only">{vm.damagePerHit.srText}</span>
          <div className="combat-bp-split-visual" aria-hidden="true">
            <span className="combat-bp-label">{vm.damagePerHit.displayLabel}</span>
            <span className="combat-bp-vals">
              <span className={vm.damagePerHit.beforeNumeric ? 'combat-bp-dmg-val num nw' : 'combat-bp-dmg-val is-unknown nw'}>
                {vm.damagePerHit.displayBeforeText}
              </span>
              <Icon name="arrow-right" className="ic combat-bp-arrow-sm" />
              <strong className={vm.damagePerHit.afterNumeric ? 'combat-bp-dmg-val num nw' : 'combat-bp-dmg-val is-unknown nw'}>
                {vm.damagePerHit.displayAfterText}
              </strong>
            </span>
          </div>
        </li>
        <li className="combat-bp-split-item is-dmg">
          <span className="sr-only">{vm.expectedDamage.srText}</span>
          <div className="combat-bp-split-visual" aria-hidden="true">
            <span className="combat-bp-label">{vm.expectedDamage.displayLabel}</span>
            <span className="combat-bp-vals">
              <span className={vm.expectedDamage.beforeNumeric ? 'combat-bp-dmg-val num nw' : 'combat-bp-dmg-val is-unknown nw'}>
                {vm.expectedDamage.displayBeforeText}
              </span>
              <Icon name="arrow-right" className="ic combat-bp-arrow-sm" />
              <strong className={vm.expectedDamage.afterNumeric ? 'combat-bp-dmg-val num nw' : 'combat-bp-dmg-val is-unknown nw'}>
                {vm.expectedDamage.displayAfterText}
              </strong>
            </span>
          </div>
        </li>
      </ul>
    </div>
  );
}

function BreakpointCardView({ card }: { card: BreakpointCard }) {
  const vm = useMemo(() => buildBreakpointCardViewModel(card), [card]);
  const attacker = card.after.attacker;
  const defender = card.after.defender;
  const links = [
    { to: card.duelBefore1v1Href, label: '变化前单位单挑 PK', ariaLabel: `${card.title} 变化前单位单挑 PK`, key: 'before-1v1' },
    { to: card.duel1v1Href, label: '变化后单位单挑 PK', ariaLabel: `${card.title} 变化后单位单挑 PK`, primary: true, key: 'after-1v1' },
    { to: card.duel5v5Href, label: '5v5', numericLabel: true, key: '5v5' },
    { to: card.duelBudgetHref, label: '资源 1000', key: 'budget' },
    {
      to: card.simAuditHref,
      label: '科技体检',
      key: 'audit',
      state: { focusAudit: true, ...(card.simAuditNotice ? { auditEntryNotice: card.simAuditNotice } : {}) },
    },
  ];

  return (
    <article
      className="combat-card combat-breakpoint-card"
      data-breakpoint-id={card.id}
      data-conclusion={vm.conclusionKey}
      data-metric-layout={vm.shared ? 'shared' : 'split'}
      data-dash-return-scope={`breakpoint:${card.id}`}
    >
      <header className="combat-bp-head">
        <div className="combat-bp-head-top">
          <div className="combat-bp-title-row">
            <span className="combat-bp-era">{vm.eraZh}</span>
            <h3 className="combat-bp-title">
              <RenderSegments segments={vm.titleSegments} />
            </h3>
          </div>
          <div className="combat-card-icons combat-bp-icons" aria-hidden="true">
            <UnitIcon u={attacker.unit} />
            <span className="combat-vs">×</span>
            <UnitIcon u={defender.unit} />
          </div>
        </div>
        <div className="combat-bp-subhead">
          <p className="combat-bp-attacker">
            攻击 <strong>{vm.attackerLabel}</strong>
          </p>
          <p className="combat-bp-acc">
            {vm.accuracy.changed ? (
              <>
                <span className="sr-only">{vm.accuracy.srText}</span>
                <span className="combat-bp-acc-visual" aria-hidden="true">
                  命中率{' '}
                  <span className={vm.accuracy.beforeNumeric ? 'num nw' : 'nw'}>{vm.accuracy.beforeText}</span>
                  <Icon name="arrow-right" className="ic combat-bp-arrow-sm" />
                  <span className={vm.accuracy.afterNumeric ? 'num nw' : 'nw'}>{vm.accuracy.afterText}</span>
                </span>
              </>
            ) : (
              <>
                命中率 <span className={vm.accuracy.afterNumeric ? 'num nw' : 'nw'}>{vm.accuracy.afterText}</span>
              </>
            )}
          </p>
        </div>
      </header>

      <BreakpointMetrics vm={vm} />

      <div className="combat-bp-control-note">
        <span className="combat-bp-control-text">
          <RenderSegments segments={vm.controlNoteSegments} />
        </span>
        {card.bonusDetailHref && (
          <Link className="combat-bp-evidence-link" to={card.bonusDetailHref}>
            加成证据
          </Link>
        )}
      </div>

      <p className="combat-bp-hint">{vm.metricHintText}</p>

      <table className="combat-bp-cond-table">
        <thead>
          <tr>
            <th scope="col">双方</th>
            <th scope="col">变化后近防 / 远防</th>
            <th scope="col">
              <span className="combat-bp-tech-head">
                科技（前 <Icon name="arrow-right" className="ic combat-bp-arrow-sm" /> 后）
              </span>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">攻击方</th>
            <td>
              <span className={vm.attackerArmorNumeric ? 'num nw' : 'nw'}>{vm.attackerArmorText}</span>
            </td>
            <td>
              <TechCountCell tech={vm.attackerTech} />
            </td>
          </tr>
          <tr>
            <th scope="row">防守方</th>
            <td>
              <span className={vm.defenderArmorNumeric ? 'num nw' : 'nw'}>{vm.defenderArmorText}</span>
            </td>
            <td>
              <TechCountCell tech={vm.defenderTech} />
            </td>
          </tr>
        </tbody>
      </table>

      <div className="combat-actions combat-bp-actions" role="group" aria-label={vm.actionsAriaLabel}>
        {links.map((l) => (
          <Link key={l.key} className={l.primary ? 'combat-action primary' : 'combat-action'} to={l.to} state={l.state} aria-label={l.ariaLabel}>
            {l.key === 'budget' || l.numericLabel ? <span className="num nw">{l.label}</span> : l.label}
          </Link>
        ))}
      </div>
    </article>
  );
}

export function CombatBreakpointsSection({
  cards,
  era,
  result,
  onEraChange,
  onResultChange,
}: {
  cards: readonly BreakpointCard[];
  era: EraFilter;
  result: ResultFilter;
  onEraChange: (era: EraFilter) => void;
  onResultChange: (result: ResultFilter) => void;
}) {
  const filtered = useMemo(
    () =>
      cards.filter((c) => {
        if (era !== 0 && c.era !== era) return false;
        if (result === 'crossed') return isBreakpointCrossed(c);
        if (result === 'unchanged') return !isBreakpointCrossed(c);
        return true;
      }),
    [cards, era, result],
  );

  return (
    <section
      id="dash-combat-breakpoints"
      className="dash-section combat-topic combat-bp-section"
      aria-labelledby="combat-breakpoints-title"
    >
      <div className="combat-bp-intro">
        <header className="combat-bp-intro-head">
          <h2 id="combat-breakpoints-title">变化前后对照</h2>
          <Link className="btn btn-secondary combat-bp-cta" to="/simulator" state={{ focusAudit: true }}>
            去科技模拟器体检任意对位
          </Link>
        </header>
        <div className="combat-bp-guide" role="note" data-testid="combat-breakpoints">
          <p>
            <strong className="combat-bp-guide-lead">单挑次数不能预测群战胜负。</strong>
            移速、射程、拉扯、数量和造价都会影响结果，可用 <span className="num nw">5v5</span> 或{' '}
            <span className="num nw">1000 资源</span> PK 复测。
          </p>
          <p>
            {BREAKPOINT_PK_NOTE}节省的费用按总资源折算，不代表实际可训练的数量。
          </p>
        </div>
      </div>

      <div className="combat-filter-panel combat-bp-filters" role="group" aria-label="断点筛选">
        <DashboardAgeSegmented
          label="时代"
          value={String(era)}
          options={[{ value: '0', label: '全部' }, ...buildAgeOptions([2, 3, 4], { short: true })]}
          onChange={(v) => onEraChange(Number(v) as EraFilter)}
        />
        <DashboardSegmented<ResultFilter>
          label="效果"
          value={result}
          options={[
            { value: 'all', label: `全部 ${cards.length}` },
            { value: 'crossed', label: '少打至少 1 下' },
            { value: 'unchanged', label: '没少打 / 防守更耐打' },
          ]}
          onChange={onResultChange}
        />
        <p className="combat-count combat-bp-count" role="status">
          显示 <span className="num nw">{filtered.length} / {cards.length}</span> 张对比卡
        </p>
      </div>

      {filtered.length ? (
        <div className="combat-card-grid combat-breakpoint-grid">
          {filtered.map((card) => (
            <BreakpointCardView key={card.id} card={card} />
          ))}
        </div>
      ) : (
        <p className="combat-empty" role="status">当前筛选没有对比卡片。</p>
      )}
    </section>
  );
}
