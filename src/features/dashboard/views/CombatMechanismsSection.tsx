import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { HighCounterCatalog, HighCounterEntry, NegativeArmorCatalog } from '../../../domain/dashboardCombatCounters';
import type { InsightGroup, SpecialMechanismCatalog } from '../../../domain/dashboardCombatMechanisms';
import type { InsightPart } from '../../../domain/insights';
import { formatCombatNumber } from '../../../domain/dashboardCombatBreakpoints';
import { Icon } from '../../../shared/ui/Icon';
import { UnitIcon } from '../../../shared/ui/art';
import { DashboardCivName } from '../components/DashboardPrimitives';

function ratioText(value: number): string {
  return `${value.toFixed(2).replace(/(\.\d)0$/, '$1')}×`;
}

function CounterLinks({ entry }: { entry: HighCounterEntry }) {
  return (
    <span className="combat-table-actions">
      <Link className="combat-action compact primary" to={entry.duelHref}>PK</Link>
      <Link className="combat-action compact" to={entry.unitHref}>单位详情</Link>
    </span>
  );
}

function CounterTableRows({ entries }: { entries: readonly HighCounterEntry[] }) {
  return (
    <>
      {entries.map((entry) => (
        <tr key={entry.key}>
          <td>
            <span className="combat-unit-cell"><UnitIcon u={entry.unit} />{entry.unit.zh}</span>
            {entry.lineMemberCount > 1 && <span className="combat-muted block">同线 <span className="num nw">{entry.lineMemberCount} 形态</span></span>}
          </td>
          <td>{entry.category}</td>
          <td className="num nw">+{entry.bonus} / {entry.baseAtk}</td>
          <td className="num nw">{ratioText(entry.ratio)}</td>
          <td>
            <span className="combat-unit-cell"><UnitIcon u={entry.targetUnit} />{entry.targetUnit.zh}</span>
            <span className="combat-muted block"><DashboardCivName en={entry.targetCiv} icon={false} /></span>
          </td>
          <td><CounterLinks entry={entry} /></td>
        </tr>
      ))}
    </>
  );
}

function HighCounterExplorer({ catalog }: { catalog: HighCounterCatalog }) {
  const [expanded, setExpanded] = useState(false);
  const peakRows = catalog.groups.map((group) => group.peak);
  const rows = expanded ? catalog.groups.flatMap((group) => group.members) : peakRows;
  const mobileRows = expanded ? rows : peakRows.slice(0, 8);
  return (
    <div className="combat-subsection" id="dash-combat-counters">
      <div className="combat-subhead">
        <div>
          <h3>2A 高倍类别克制</h3>
          <p>
            非建筑、树木、船只与掠食动物类别中，类别加伤达到基础攻击 <span className="num nw">2.0×</span> 及以上的规范化条目；默认合并升级线，展开后逐形态核对。
          </p>
        </div>
        <button type="button" className="btn btn-secondary dash-expand-btn" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)}>
          {expanded ? <>收起至默认视图<Icon name="chevron-up" /></> : <>展开全部 <span className="num nw">{catalog.entryCount} 条</span><Icon name="chevron-down" /></>}
        </button>
      </div>
      <div className="combat-table-wrap">
        <table className="combat-table">
          <caption className="sr-only">高倍类别克制清单</caption>
          <thead>
            <tr><th>攻击形态</th><th>克制类别</th><th>加伤 / 基础</th><th>倍率</th><th>代表目标</th><th>复核</th></tr>
          </thead>
          <tbody><CounterTableRows entries={rows} /></tbody>
        </table>
      </div>
      <div className="combat-mobile-list">
        {mobileRows.map((entry) => (
          <article key={entry.key} className="combat-mini-card">
            <div className="combat-mini-title"><UnitIcon u={entry.unit} /><strong>{entry.unit.zh}</strong><span className="num nw">{ratioText(entry.ratio)}</span></div>
            <p>克制 {entry.category}：<span className="num nw">+{entry.bonus} / {entry.baseAtk}</span>{entry.lineMemberCount > 1 && <span className="combat-muted"> · 同线 <span className="num nw">{entry.lineMemberCount} 形态</span></span>}</p>
            <p>代表目标：{entry.targetUnit.zh} · <DashboardCivName en={entry.targetCiv} icon={false} /></p>
            <CounterLinks entry={entry} />
          </article>
        ))}
      </div>
      <p className="combat-footnote">代表目标优先选择对应类别护甲不超过 0 的中性单位；战象代表目标自动避开带额外伤害减免的文明。</p>
    </div>
  );
}

function NegativeArmorExplorer({ catalog }: { catalog: NegativeArmorCatalog }) {
  const [mode, setMode] = useState<'melee' | 'all'>('melee');
  return (
    <div className="combat-subsection" id="dash-combat-negative-armor">
      <div className="combat-subhead">
        <div>
          <h3>2B 负护甲单位</h3>
          <p>负护甲让对应类别加伤或近战主攻击产生「咬伤」。提供严格近战口径与全类别口径双切。</p>
        </div>
        <div className="dash-segmented" role="group" aria-label="负护甲口径">
          <button type="button" className={mode === 'melee' ? 'on' : ''} aria-pressed={mode === 'melee'} onClick={() => setMode('melee')}>负近战护甲 <span className="num nw">({catalog.meleeCount})</span></button>
          <button type="button" className={mode === 'all' ? 'on' : ''} aria-pressed={mode === 'all'} onClick={() => setMode('all')}>任意类别负甲 <span className="num nw">({catalog.allCount})</span></button>
        </div>
      </div>
      {mode === 'melee' ? (
        <div className="combat-unit-chip-grid">
          {catalog.meleeRows.map((row) => (
            <Link key={`${row.unit.id}-${row.category}`} className="combat-unit-chip" to={row.unitHref}>
              <UnitIcon u={row.unit} />
              <span>{row.unit.zh}</span>
              <span className="num nw">{row.category} {row.value}</span>
            </Link>
          ))}
        </div>
      ) : (
        <div className="combat-negative-groups">
          {catalog.categoryGroups.map((group) => (
            <section key={group.category} className="combat-negative-group" aria-label={`${group.category} 负护甲`}>
              <h4>{group.category} <span className="num nw">({group.rows.length})</span></h4>
              <div className="combat-unit-chip-grid">
                {group.rows.map((row) => (
                  <Link key={`${row.unit.id}-${row.category}`} className="combat-unit-chip" to={row.unitHref}>
                    <UnitIcon u={row.unit} />
                    <span>{row.unit.zh}</span>
                    <span className="num nw">{row.value}</span>
                  </Link>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function InsightParts({ parts }: { parts: readonly InsightPart[] }) {
  return parts.map((part, index) => {
    if (typeof part === 'string') return <span key={index}>{part}</span>;
    if ('num' in part) return <span key={index} className="num">{part.num}</span>;
    return <span key={index} className="nw"><InsightParts parts={part.nw} /></span>;
  });
}

function InsightGroupCard({ group }: { group: InsightGroup }) {
  return (
    <article className="combat-mini-card combat-insight-card">
      <h4>{group.title}</h4>
      <ul>
        {group.items.map((item) => <li key={item.id}><InsightParts parts={item.parts} /></li>)}
      </ul>
      <div className="combat-actions compact-row">
        {group.links.map((link) => <Link key={link.href + link.label} className="combat-action compact" to={link.href}>{link.label}</Link>)}
      </div>
    </article>
  );
}

function SpecialMechanisms({ catalog }: { catalog: SpecialMechanismCatalog }) {
  const chu = catalog.chuKoNuBoundary;
  return (
    <div className="combat-subsection" id="dash-combat-special">
      <div className="combat-subhead">
        <div>
          <h3>2C 特殊机制与未完整建模边界</h3>
          <p>左栏是 PK 已按共享伤害核心建模的机制，右栏是仍需人工注意的未完整建模边界。</p>
        </div>
      </div>
      <div className="combat-special-grid">
        <section className="combat-special-pane" aria-labelledby="combat-modeled-title">
          <h4 id="combat-modeled-title">PK 已建模</h4>
          <div className="combat-mini-stack">
            {catalog.bonusDamageReductions.map((item) => (
              <article key={item.civEn} className="combat-mini-card">
                <div className="combat-mini-title"><strong>{item.civZh}额外伤害减免</strong><span className="num nw">-{item.reductionLabel}</span></div>
                <p>{item.scopeLabel}共 <span className="num nw">{item.targetCount}</span> 个目录目标命中；非基础类别加伤先扣对应类别护甲，再按比例减免。</p>
                <div className="combat-actions compact-row">
                  {item.duelHref && <Link className="combat-action compact primary" to={item.duelHref}>PK 验证</Link>}
                  <Link className="combat-action compact" to={item.civHref}>文明详情</Link>
                  {item.bonusHref && <Link className="combat-action compact" to={item.bonusHref}>加成证据</Link>}
                </div>
              </article>
            ))}
            {catalog.ignoreArmorLines.map((line) => (
              <article key={line.rootId} className="combat-mini-card">
                <div className="combat-mini-title"><strong>{line.lineName}线无视护甲</strong><span className="combat-result-pill crossed">bit {line.ignoreBit}</span></div>
                <p>{line.units.map((unit) => unit.zh).join(' / ')} · {line.civEns.map((en, i) => <span key={en}>{i > 0 ? '、' : ''}<DashboardCivName en={en} icon={false} /></span>)}</p>
                {line.alsoResistsIgnoreArmor && <p className="combat-inline-note">同线单位也带 bit 2，可抵抗敌方的无视护甲。</p>}
                <div className="combat-actions compact-row">
                  {line.duelHref && <Link className="combat-action compact primary" to={line.duelHref}>PK 验证</Link>}
                  <Link className="combat-action compact" to={line.unitHref}>单位详情</Link>
                </div>
              </article>
            ))}
            {catalog.ignoreArmorTechs.map((tech) => (
              <article key={tech.techId} className="combat-mini-card">
                <div className="combat-mini-title"><strong>{tech.civZh}{tech.techZh}</strong><span className="combat-result-pill crossed">科技赋予</span></div>
                <p>为 <span className="num nw">{tech.affectedUnitCount}</span> 个目录目标附加 bit 1 无视护甲；结算与普通攻击类别同时检查。</p>
                <div className="combat-actions compact-row">
                  {tech.duelHref && <Link className="combat-action compact primary" to={tech.duelHref}>PK 验证</Link>}
                  <Link className="combat-action compact" to={`/civ/${tech.civEn}`}>文明详情</Link>
                </div>
              </article>
            ))}
            <article className="combat-mini-card">
              <div className="combat-mini-title"><strong>bit 2 抵抗边界</strong><span className="num nw">{catalog.resistIgnoreArmorCount} 个单位</span></div>
              <p>攻城武器、部分舰船与特定单位带抵抗位；即使攻击方无视近战/穿刺护甲，这些单位仍保留护甲结算。</p>
              <div className="combat-actions compact-row">
                <Link className="combat-action compact primary" to="/duel?a=1802.Armenians.4.f&b=548.Celts.4.f&m=1">复合弓打冲车</Link>
              </div>
            </article>
          </div>
        </section>
        <section className="combat-special-pane" aria-labelledby="combat-unmodeled-title">
          <h4 id="combat-unmodeled-title">未完整建模</h4>
          <div className="combat-mini-stack">
            <article className="combat-mini-card combat-warning-card">
              <div className="combat-mini-title"><strong>精锐诸葛弩 vs 重型冲车</strong><span className="num nw">主箭 {formatCombatNumber(chu.mainArrowDamage)} 伤</span></div>
              <p>重型冲车远防 <span className="num nw">{chu.defenderArmor}</span>，主箭被夹到最低伤害；次级弹丸与多箭机制不能只按面板主攻击推断。</p>
              <div className="combat-pills">
                {chu.mechanisms.slice(0, 4).map((mechanism) => <span key={mechanism.pill} className="combat-pill" title={mechanism.detail}>{mechanism.pill}</span>)}
              </div>
              <div className="combat-actions compact-row">
                <Link className="combat-action compact primary" to={chu.duelHref}>PK 验证</Link>
                <Link className="combat-action compact" to={chu.attackerHref}>诸葛弩</Link>
                <Link className="combat-action compact" to={chu.defenderHref}>冲车</Link>
              </div>
            </article>
            <div className="combat-insight-grid">
              {catalog.insightGroups.map((group) => <InsightGroupCard key={group.key} group={group} />)}
            </div>
            <p className="combat-footnote">统一收录 <span className="num nw">{catalog.insightGroups.length}</span> 个锚点组、<span className="num nw">{catalog.insightUniqueCount}</span> 条去重短句；这些提醒来自站内既有机制资料，不写成胜率结论。</p>
          </div>
        </section>
      </div>
    </div>
  );
}

export function CombatMechanismsSection({ highCounters, negativeArmor, specialMechanisms }: { highCounters: HighCounterCatalog; negativeArmor: NegativeArmorCatalog; specialMechanisms: SpecialMechanismCatalog }) {
  return (
    <section className="dash-topic combat-topic" id="dash-combat-mechanisms" aria-labelledby="combat-mechanisms-title" data-testid="combat-mechanisms">
      <header className="dash-topic-head">
        <div>
          <p className="ds-kicker"><span className="ds-diamond" aria-hidden="true" />02 MECHANISMS</p>
          <h2 id="combat-mechanisms-title">反直觉战斗机制</h2>
          <p>系统扫描护甲类别、攻击类别、属性 24 与 combatAbility，把只看基础攻防就会误判的条目集中成可复核目录。</p>
        </div>
      </header>
      <HighCounterExplorer catalog={highCounters} />
      <NegativeArmorExplorer catalog={negativeArmor} />
      <SpecialMechanisms catalog={specialMechanisms} />
    </section>
  );
}
