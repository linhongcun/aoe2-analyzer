import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { formatCombatNumber, type BreakpointCard } from '../../../domain/dashboardCombatBreakpoints';
import { formatBdrPercent } from '../../../domain/damageCore';
import { buildAgeOptions } from '../../../shared/ui/AgePicker';
import { Icon } from '../../../shared/ui/Icon';
import { UnitIcon } from '../../../shared/ui/art';
import { DashboardAgeSegmented, DashboardCivName, DashboardSegmented } from '../components/DashboardPrimitives';

const AGE_LABEL: Readonly<Record<number, string>> = Object.freeze({ 2: '封建', 3: '城堡', 4: '帝王' });

type EraFilter = 0 | 2 | 3 | 4;
type ResultFilter = 'all' | 'crossed' | 'unchanged';

function conclusion(card: BreakpointCard): { key: 'crossed' | 'raised' | 'unchanged'; label: string } {
  if (card.after.hitThreshold < card.before.hitThreshold) return { key: 'crossed', label: '攻击少打' };
  if (card.after.hitThreshold > card.before.hitThreshold) return { key: 'raised', label: card.kind === 'bdr' ? '防守更耐打' : '防守更耐打' };
  return { key: 'unchanged', label: '次数不变' };
}

function hitWord(card: BreakpointCard): string {
  return card.after.attacker.ranged ? '箭' : '击';
}

function TechNames({ card }: { card: BreakpointCard }) {
  const side = card.simSide === 'afterA' ? card.after.attacker : card.after.defender;
  if (!side.techIds.length) return <span className="combat-muted">无额外科技</span>;
  return <span className="num nw">{side.techIds.length} 项科技已计入</span>;
}

function BreakpointMetric({ label, before, after, unit }: { label: string; before: number; after: number; unit: string }) {
  const changed = before !== after;
  return (
    <div className={`combat-metric ${changed ? 'changed' : ''}`}>
      <span className="combat-metric-label ds-text2-xs">{label}</span>
      <span className="combat-metric-values ds-row">
        <span className="num nw">
          {formatCombatNumber(before)}
          {unit}
        </span>
        <Icon name="arrow-right" />
        <strong className="num nw">
          {formatCombatNumber(after)}
          {unit}
        </strong>
      </span>
    </div>
  );
}

function BreakpointCardView({ card }: { card: BreakpointCard }) {
  const result = conclusion(card);
  const word = hitWord(card);
  const attacker = card.after.attacker;
  const defender = card.after.defender;
  return (
    <article className="combat-card combat-breakpoint-card" data-breakpoint-id={card.id} data-conclusion={result.key}>
      <header className="combat-card-head">
        <div className="combat-card-icons ds-row" aria-hidden="true">
          <UnitIcon u={attacker.unit} />
          <span className="combat-vs">×</span>
          <UnitIcon u={defender.unit} />
        </div>
        <div className="combat-card-titlebox">
          <div className="combat-card-eyebrow ds-row-wrap ds-field-label">
            <span>{AGE_LABEL[card.era]}</span>
            <span className={`combat-result-pill ${result.key}`}>{result.label}</span>
          </div>
          <h3>{card.title}</h3>
        </div>
      </header>

      <div className="combat-pairline ds-wrap ds-text2-sm">
        <span>
          {attacker.unit.zh} · <DashboardCivName en={attacker.spec.civ} icon={false} />
        </span>
        <span className="combat-muted">攻击</span>
        <span>
          {defender.unit.zh} · <DashboardCivName en={defender.spec.civ} icon={false} />
        </span>
        <span className="combat-muted">防守</span>
      </div>

      <div className="combat-metrics-grid ds-grid-2">
        <BreakpointMetric label="全命中所需次数（100% 命中）" before={card.before.hitThreshold} after={card.after.hitThreshold} unit={` ${word}`} />
        <BreakpointMetric label="计入命中率的期望出手（对齐 PK 结果表）" before={card.before.expectedHits} after={card.after.expectedHits} unit=" 次" />
        <BreakpointMetric label="每次伤害" before={card.before.damagePerHit} after={card.after.damagePerHit} unit=" 点" />
        <BreakpointMetric label="含命中率平均伤害" before={card.before.expectedDamage} after={card.after.expectedDamage} unit=" 点" />
      </div>

      {card.meleeSureHit && <p className="combat-inline-note ds-text2-sm">近战必中，两口径一致。</p>}
      {!card.meleeSureHit && attacker.accPercent < 100 && (
        <p className="combat-acc-align ds-row">
          <Icon name="info" />
          <span>
            攻击方命中率 <span className="num nw">{attacker.accPercent}%</span>；「含命中率期望出手」与单位 PK 结果表的「击杀所需次数」完全一致（本例{' '}
            <span className="num nw">{formatCombatNumber(card.before.expectedHits)}</span> 至{' '}
            <span className="num nw">{formatCombatNumber(card.after.expectedHits)} 次</span>）。
          </span>
        </p>
      )}
      {card.after.bdr.netPositive && (
        <p className="combat-inline-note combat-bdr-note ds-text2-sm">
          额外伤害减免 <span className="num nw">{formatBdrPercent(card.after.bdr.rate)}</span> 已作用于非基础类别加伤。
        </p>
      )}
      <p className="combat-change-summary ds-text2-sm">{card.changeSummary}</p>

      <dl className="combat-mini-stats ds-grid-2-sm">
        <div>
          <dt>防守血量</dt>
          <dd className="num nw">{formatCombatNumber(defender.hp)}</dd>
        </div>
        <div>
          <dt>近防 / 远防</dt>
          <dd className="num nw">
            {defender.ma} / {defender.pa}
          </dd>
        </div>
        <div>
          <dt>命中率</dt>
          <dd className="num nw">{attacker.accPercent}%</dd>
        </div>
        <div>
          <dt>对比侧科技</dt>
          <dd>
            <TechNames card={card} />
          </dd>
        </div>
      </dl>

      <div className="combat-actions ds-wrap" aria-label={`${card.title} 复核入口`}>
        <Link className="combat-action" to={card.duelBefore1v1Href}>
          变化前 PK
        </Link>
        <Link className="combat-action primary" to={card.duel1v1Href}>
          变化后 PK
        </Link>
        <Link className="combat-action" to={card.duel5v5Href}>
          5v5
        </Link>
        <Link className="combat-action" to={card.duelBudgetHref}>
          资源 1000
        </Link>
        <Link className="combat-action" to={card.simHref}>
          属性模拟器
        </Link>
        {card.bonusDetailHref && (
          <Link className="combat-action" to={card.bonusDetailHref}>
            加成证据
          </Link>
        )}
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
      cards.filter((card) => {
        if (era !== 0 && card.era !== era) return false;
        if (result === 'crossed') return card.after.hitThreshold < card.before.hitThreshold;
        if (result === 'unchanged') return card.after.hitThreshold >= card.before.hitThreshold;
        return true;
      }),
    [cards, era, result],
  );
  return (
    <section className="dash-topic combat-topic" id="dash-combat-breakpoints" aria-labelledby="combat-breakpoints-title" data-testid="combat-breakpoints">
      <header className="dash-topic-head">
        <div>
          <p className="ds-kicker">
            <span className="ds-diamond" aria-hidden="true" />
            01 BREAKPOINTS
          </p>
          <h2 id="combat-breakpoints-title">关键升级少打几下</h2>
          <p>
            只改一项科技、团队加成或防守条件，对比「全命中少打几下」与「算上命中率平均要打几次」。<strong>单挑次数不能直接推演成群胜负。</strong>
          </p>
        </div>
      </header>
      <div className="combat-redline" role="note">
        <Icon name="triangle-alert" />
        <p>单挑次数只看一对一打死对手要几下；实战里移速、射程、拉扯、数量与造价都会改变结果，建议点卡片下方 5v5 或 1000 资源 PK 复测。</p>
      </div>
      <div className="combat-filter-panel" aria-label="断点筛选">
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
          显示{' '}
          <span className="num nw">
            {filtered.length} / {cards.length}
          </span>{' '}
          张对比卡
        </p>
      </div>
      {filtered.length ? (
        <div className="combat-card-grid combat-breakpoint-grid ds-grid-2">
          {filtered.map((card) => (
            <BreakpointCardView key={card.id} card={card} />
          ))}
        </div>
      ) : (
        <p className="combat-empty" role="status">
          当前筛选没有对比卡片。
        </p>
      )}
    </section>
  );
}
