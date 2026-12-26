import { Fragment, useMemo } from 'react';
import { Link } from 'react-router-dom';
import type { BreakpointCard } from '../../../domain/dashboardCombatBreakpoints';
import { buildAgeOptions } from '../../../shared/ui/AgePicker';
import { UnitIcon } from '../../../shared/ui/art';
import { SectionFrame } from '../../../shared/ui/DashboardSectionShell';
import { Icon } from '../../../shared/ui/Icon';
import { DashboardAgeSegmented, DashboardSegmented } from '../components/DashboardPrimitives';
import {
  BREAKPOINT_PK_NOTE,
  buildBreakpointCardViewModel,
  isBreakpointCrossed,
  type BreakpointCardViewModel,
  type BreakpointMetricDisplay,
  type TextSegment,
} from './combatBreakpointsModel';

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

function SplitHitCell({ metric }: { metric: BreakpointMetricDisplay }) {
  return (
    <li className="combat-bp-split-item is-hits">
      <span className="sr-only">{metric.srText}</span>
      <div className="combat-bp-split-visual" aria-hidden="true">
        <span className="combat-bp-label">{metric.label}</span>
        <div className="combat-bp-hit-line">
          <span className="combat-bp-vals">
            <span className={metric.beforeNumeric ? 'combat-bp-val-before num nw' : 'combat-bp-val-before nw'}>
              {metric.beforeText}
            </span>
            <Icon name="arrow-right" className="ic combat-bp-arrow" />
            <strong className={metric.afterNumeric ? 'combat-bp-val-after num nw' : 'combat-bp-val-after nw'}>
              {metric.afterText}
            </strong>
          </span>
          {metric.deltaSegments && (
            <span className={`combat-bp-delta ${metric.deltaTone === 'muted' ? 'is-muted' : ''}`}>
              <RenderSegments segments={metric.deltaSegments} />
            </span>
          )}
        </div>
      </div>
    </li>
  );
}

function BreakpointMetrics({ vm }: { vm: BreakpointCardViewModel }) {
  if (vm.shared) {
    return (
      <div className="combat-bp-metrics is-shared">
        <p className="combat-bp-caption">
          <span>近战必中，两种口径一致。</span>
          <span className="combat-bp-dir-hint" aria-hidden="true">
            变化前 <Icon name="arrow-right" className="ic combat-bp-arrow-sm" /> 变化后
          </span>
        </p>
        <ul className="sr-only">
          <li>{vm.fullHits.srText}</li>
          <li>{vm.expectedHits.srText}</li>
          <li>{vm.damagePerHit.srText}</li>
          <li>{vm.expectedDamage.srText}</li>
        </ul>
        <div className="combat-bp-shared" aria-hidden="true">
          <div className="combat-bp-shared-row is-hits">
            <span className="combat-bp-label">{vm.sharedHitsLabel}</span>
            <div className="combat-bp-shared-right">
              <span className="combat-bp-vals">
                <span className="combat-bp-val-before num nw">{vm.sharedHitsBefore}</span>
                <Icon name="arrow-right" className="ic combat-bp-arrow" />
                <strong className="combat-bp-val-after num nw">{vm.sharedHitsAfter}</strong>
              </span>
              {vm.sharedHitsDeltaSegments && (
                <span className="combat-bp-delta">
                  <RenderSegments segments={vm.sharedHitsDeltaSegments} />
                </span>
              )}
            </div>
          </div>
          <div className="combat-bp-shared-row is-dmg">
            <span className="combat-bp-label">{vm.sharedDamageLabel}</span>
            <div className="combat-bp-shared-right">
              <span className="combat-bp-vals">
                <span className="combat-bp-dmg-val num nw">{vm.damagePerHit.beforeText}</span>
                <Icon name="arrow-right" className="ic combat-bp-arrow-sm" />
                <strong className="combat-bp-dmg-val num nw">{vm.damagePerHit.afterText}</strong>
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="combat-bp-metrics is-split">
      <p className="combat-bp-caption" aria-hidden="true">
        <span className="combat-bp-dir-hint">
          变化前 <Icon name="arrow-right" className="ic combat-bp-arrow-sm" /> 变化后
        </span>
      </p>
      <ul className="combat-bp-split">
        <SplitHitCell metric={vm.fullHits} />
        <SplitHitCell metric={vm.expectedHits} />
        <li className="combat-bp-split-item is-dmg">
          <span className="sr-only">{vm.damagePerHit.srText}</span>
          <div className="combat-bp-split-visual" aria-hidden="true">
            <span className="combat-bp-label">{vm.damagePerHit.label}</span>
            <span className="combat-bp-vals">
              <span className={vm.damagePerHit.beforeNumeric ? 'combat-bp-dmg-val num nw' : 'combat-bp-dmg-val nw'}>
                {vm.damagePerHit.beforeText}
              </span>
              <Icon name="arrow-right" className="ic combat-bp-arrow-sm" />
              <strong className={vm.damagePerHit.afterNumeric ? 'combat-bp-dmg-val num nw' : 'combat-bp-dmg-val nw'}>
                {vm.damagePerHit.afterText}
              </strong>
            </span>
          </div>
        </li>
        <li className="combat-bp-split-item is-dmg">
          <span className="sr-only">{vm.expectedDamage.srText}</span>
          <div className="combat-bp-split-visual" aria-hidden="true">
            <span className="combat-bp-label">{vm.expectedDamage.label}</span>
            <span className="combat-bp-vals">
              <span className={vm.expectedDamage.beforeNumeric ? 'combat-bp-dmg-val num nw' : 'combat-bp-dmg-val nw'}>
                {vm.expectedDamage.beforeText}
              </span>
              <Icon name="arrow-right" className="ic combat-bp-arrow-sm" />
              <strong className={vm.expectedDamage.afterNumeric ? 'combat-bp-dmg-val num nw' : 'combat-bp-dmg-val nw'}>
                {vm.expectedDamage.afterText}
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
      <header className="combat-card-head combat-bp-head">
        <div className="combat-card-icons combat-bp-icons ds-row" aria-hidden="true">
          <UnitIcon u={attacker.unit} />
          <span className="combat-vs">×</span>
          <UnitIcon u={defender.unit} />
        </div>
        <div className="combat-card-titlebox">
          <p className="combat-bp-meta">{vm.pairMeta}</p>
          <h3 className="combat-bp-title">
            <RenderSegments segments={vm.titleSegments} />
          </h3>
        </div>
      </header>

      <div className="combat-bp-summary">
        <p className={`combat-bp-conclusion ${vm.conclusionKey === 'unverified' ? 'is-muted' : ''}`}>{vm.conclusionText}</p>
        <p className="combat-bp-acc">
          {vm.accuracy.changed ? (
            <>
              <span className="sr-only">{vm.accuracy.srText}</span>
              <span className="combat-bp-acc-visual" aria-hidden="true">
                攻击方命中率{' '}
                <span className={vm.accuracy.beforeNumeric ? 'num nw' : 'nw'}>{vm.accuracy.beforeText}</span>
                <Icon name="arrow-right" className="ic combat-bp-arrow-sm" />
                <span className={vm.accuracy.afterNumeric ? 'num nw' : 'nw'}>{vm.accuracy.afterText}</span>
              </span>
            </>
          ) : (
            <>
              攻击方命中率 <span className={vm.accuracy.afterNumeric ? 'num nw' : 'nw'}>{vm.accuracy.afterText}</span>
            </>
          )}
        </p>
      </div>

      <BreakpointMetrics vm={vm} />

      <p className="combat-bp-pk-note">{BREAKPOINT_PK_NOTE}</p>
      <p className="combat-bp-control-note">
        <RenderSegments segments={vm.controlNoteSegments} />
        {card.bonusDetailHref && (
          <>
            {' '}
            <Link className="combat-bp-evidence-link" to={card.bonusDetailHref}>
              加成证据
            </Link>
          </>
        )}
      </p>

      <div className="combat-bp-basis">
        <strong className="combat-bp-basis-head">变化后</strong>
        <span className="combat-bp-basis-item">
          防守 <span className={vm.defenderHpNumeric ? 'num nw' : 'nw'}>{vm.defenderHpText}</span>
        </span>
        <span className="combat-bp-basis-item">
          近防 / 远防 <span className="num nw">{vm.defenderArmorText}</span>
        </span>
        <span className="combat-bp-basis-item">
          {vm.techSideLabel}{' '}
          {vm.techCount > 0 ? <span className="num nw">{vm.techCount} 项</span> : <span>无额外科技</span>}
        </span>
      </div>

      <div className="combat-actions combat-bp-actions" aria-label={vm.actionsAriaLabel}>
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
    <SectionFrame
      id="dash-combat-breakpoints"
      titleId="combat-breakpoints-title"
      className="dash-topic combat-topic"
      headClassName="dash-topic-head"
      kicker="BREAKPOINTS"
      title="关键升级少打几下"
      desc={
        <>
          只改一项科技、团队加成或防守条件，对比「全命中少打几下」与「算上命中率平均要打几次」。<strong>单挑次数不能直接推演成群胜负。</strong>
        </>
      }
      controls={
        <Link className="btn btn-secondary combat-bp-cta" to="/simulator" state={{ focusAudit: true }}>
          去科技模拟器体检任意对位
        </Link>
      }
    >
      <div className="combat-redline" role="note" data-testid="combat-breakpoints">
        <Icon name="triangle-alert" />
        <p>单挑次数只看一对一打死对手要几下；实战里移速、射程、拉扯、数量与造价都会改变结果，建议点卡片下方 5v5 或 1000 资源 PK 复测。</p>
      </div>
      <div className="combat-filter-panel" role="group" aria-label="断点筛选">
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
        <p className="combat-count" role="status">
          显示 <span className="num nw">{filtered.length} / {cards.length}</span> 张对比卡
        </p>
      </div>
      {filtered.length ? (
        <div className="combat-card-grid combat-breakpoint-grid ds-grid-2">
          {filtered.map((card) => (
            <BreakpointCardView key={card.id} card={card} />
          ))}
        </div>
      ) : (
        <p className="combat-empty" role="status">当前筛选没有对比卡片。</p>
      )}
    </SectionFrame>
  );
}
