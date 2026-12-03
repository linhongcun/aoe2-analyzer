import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatCombatNumber, type BreakpointCard } from '../../../domain/dashboardCombatBreakpoints';
import { formatBdrPercent } from '../../../domain/damageCore';
import { Icon } from '../../../shared/ui/Icon';
import { UnitIcon } from '../../../shared/ui/art';
import { DashboardCivName, DashboardSegmented } from '../components/DashboardPrimitives';

const AGE_LABEL: Readonly<Record<number, string>> = Object.freeze({ 2: '封建', 3: '城堡', 4: '帝王' });

type EraFilter = 0 | 2 | 3 | 4;
type ResultFilter = 'all' | 'crossed' | 'unchanged';

function conclusion(card: BreakpointCard): { key: 'crossed' | 'raised' | 'unchanged'; label: string } {
  if (card.after.hitThreshold < card.before.hitThreshold) return { key: 'crossed', label: '攻击跨档' };
  if (card.after.hitThreshold > card.before.hitThreshold) return { key: 'raised', label: card.kind === 'bdr' ? '减伤抬档' : '防守抬档' };
  return { key: 'unchanged', label: '未跨档' };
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
      <span className="combat-metric-label">{label}</span>
      <span className="combat-metric-values">
        <span className="num nw">{formatCombatNumber(before)}{unit}</span>
        <Icon name="arrow-right" />
        <strong className="num nw">{formatCombatNumber(after)}{unit}</strong>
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
        <div className="combat-card-icons" aria-hidden="true">
          <UnitIcon u={attacker.unit} />
          <span className="combat-vs">×</span>
          <UnitIcon u={defender.unit} />
        </div>
        <div className="combat-card-titlebox">
          <div className="combat-card-eyebrow">
            <span>{AGE_LABEL[card.era]}</span>
            <span className={`combat-result-pill ${result.key}`}>{result.label}</span>
          </div>
          <h3>{card.title}</h3>
        </div>
      </header>

      <div className="combat-pairline">
        <span>
          {attacker.unit.zh} · <DashboardCivName en={attacker.spec.civ} icon={false} />
        </span>
        <span className="combat-muted">攻击</span>
        <span>
          {defender.unit.zh} · <DashboardCivName en={defender.spec.civ} icon={false} />
        </span>
        <span className="combat-muted">防守</span>
      </div>

      <div className="combat-metrics-grid">
        <BreakpointMetric label={`单发命中阈值（100% 命中）`} before={card.before.hitThreshold} after={card.after.hitThreshold} unit={` ${word}`} />
        <BreakpointMetric label="PK 期望攻击次数（含命中率）" before={card.before.expectedHits} after={card.after.expectedHits} unit=" 次" />
        <BreakpointMetric label="单发伤害" before={card.before.damagePerHit} after={card.after.damagePerHit} unit=" 点" />
        <BreakpointMetric label="期望单发伤害" before={card.before.expectedDamage} after={card.after.expectedDamage} unit=" 点" />
      </div>

      {card.meleeSureHit && <p className="combat-inline-note">近战必中，两口径一致。</p>}
      {card.after.bdr.netPositive && (
        <p className="combat-inline-note combat-bdr-note">
          额外伤害减免 <span className="num nw">{formatBdrPercent(card.after.bdr.rate)}</span> 已作用于非基础类别加伤。
        </p>
      )}
      <p className="combat-change-summary">{card.changeSummary}</p>

      <dl className="combat-mini-stats">
        <div><dt>防守生命</dt><dd className="num nw">{formatCombatNumber(defender.hp)}</dd></div>
        <div><dt>近防 / 远防</dt><dd className="num nw">{defender.ma} / {defender.pa}</dd></div>
        <div><dt>命中率</dt><dd className="num nw">{attacker.accPercent}%</dd></div>
        <div><dt>预填侧</dt><dd><TechNames card={card} /></dd></div>
      </dl>

      <div className="combat-actions" aria-label={`${card.title} 复核入口`}>
        <Link className="combat-action primary" to={card.duel1v1Href}>PK 1v1</Link>
        <Link className="combat-action" to={card.duel5v5Href}>5v5</Link>
        <Link className="combat-action" to={card.duelBudgetHref}>资源 1000</Link>
        <Link className="combat-action" to={card.simHref}>属性模拟器</Link>
        {card.bonusDetailHref && <Link className="combat-action" to={card.bonusDetailHref}>加成证据</Link>}
      </div>
    </article>
  );
}

export function CombatBreakpointsSection({ cards }: { cards: readonly BreakpointCard[] }) {
  const [era, setEra] = useState<EraFilter>(0);
  const [result, setResult] = useState<ResultFilter>('all');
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
          <p className="ds-kicker"><span className="ds-diamond" aria-hidden="true" />01 BREAKPOINTS</p>
          <h2 id="combat-breakpoints-title">关键击杀阈值断点</h2>
          <p>
            固定其余条件，只切换一项科技、团队加成或防御状态，比较 100% 命中阈值与 PK 期望攻击次数。<strong>这些数字不外推成群胜负。</strong>
          </p>
        </div>
      </header>
      <div className="combat-redline" role="note">
        <Icon name="triangle-alert" />
        <p>
          单挑击杀次数只是单体/单轮命中阈值；兵种速度、射程、走位、数量与资源效率都可能改变实战结论。请用每张卡片的 5v5 与资源预算入口复测。
        </p>
      </div>
      <div className="combat-filter-panel" aria-label="断点筛选">
        <DashboardSegmented<EraFilter>
          label="时代"
          value={era}
          options={[
            { value: 0, label: '全部' },
            { value: 2, label: '封建' },
            { value: 3, label: '城堡' },
            { value: 4, label: '帝王' },
          ]}
          onChange={setEra}
        />
        <DashboardSegmented<ResultFilter>
          label="结论"
          value={result}
          options={[
            { value: 'all', label: `全部 ${cards.length}` },
            { value: 'crossed', label: '只看跨档' },
            { value: 'unchanged', label: '未降阈值/防守抬档' },
          ]}
          onChange={setResult}
        />
        <span className="combat-count" role="status">显示 <span className="num nw">{filtered.length} / {cards.length}</span> 张断点卡</span>
      </div>
      {filtered.length ? (
        <div className="combat-card-grid combat-breakpoint-grid">
          {filtered.map((card) => <BreakpointCardView key={card.id} card={card} />)}
        </div>
      ) : (
        <p className="combat-empty" role="status">当前筛选没有断点卡片。</p>
      )}
    </section>
  );
}
