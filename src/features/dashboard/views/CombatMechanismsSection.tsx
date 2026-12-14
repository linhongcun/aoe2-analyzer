import { useRef } from 'react';
import { Link } from 'react-router-dom';
import type { HighCounterCatalog, HighCounterEntry, NegativeArmorCatalog } from '../../../domain/dashboardCombatCounters';
import type { InsightGroup, SpecialMechanismCatalog } from '../../../domain/dashboardCombatMechanisms';
import type { InsightPart } from '../../../domain/insights';
import { formatCombatNumber } from '../../../domain/dashboardCombatBreakpoints';
import { Icon } from '../../../shared/ui/Icon';
import { UnitIcon } from '../../../shared/ui/art';
import { DashboardCivName, DashboardCivNames } from '../components/DashboardPrimitives';
import { useDashboardEntryState, useDashboardExpandFocus } from '../components/useDashboardFocus';

function ratioText(value: number): string {
  return `${value.toFixed(2).replace(/(\.\d)0$/, '$1')}×`;
}

function CounterLinks({ entry }: { entry: HighCounterEntry }) {
  return (
    <span className="combat-table-actions">
      <Link className="combat-action compact primary" to={entry.duelHref}>
        PK
      </Link>
      <Link className="combat-action compact" to={entry.unitHref}>
        单位详情
      </Link>
    </span>
  );
}

function CounterTableRows({ entries }: { entries: readonly HighCounterEntry[] }) {
  return (
    <>
      {entries.map((entry) => (
        <tr key={entry.key} data-dash-row data-dash-return-scope={`counter:${entry.key}`}>
          <td>
            <span className="combat-unit-cell ds-row">
              <UnitIcon u={entry.unit} />
              {entry.unit.zh}
            </span>
            {entry.lineMemberCount > 1 && (
              <span className="combat-muted block">
                同线 <span className="num nw">{entry.lineMemberCount} 形态</span>
              </span>
            )}
          </td>
          <td>{entry.category}</td>
          <td className="num nw">
            +{entry.bonus} / {entry.baseAtk}
          </td>
          <td className="num nw">{ratioText(entry.ratio)}</td>
          <td>
            <span className="combat-unit-cell ds-row">
              <UnitIcon u={entry.targetUnit} />
              {entry.targetUnit.zh}
            </span>
            <span className="combat-muted block">
              <DashboardCivName en={entry.targetCiv} icon={false} />
            </span>
          </td>
          <td>
            <CounterLinks entry={entry} />
          </td>
        </tr>
      ))}
    </>
  );
}

function HighCounterExplorer({ catalog }: { catalog: HighCounterCatalog }) {
  const [expanded, setExpanded] = useDashboardEntryState('combat.counters.expanded', false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const expandFocus = useDashboardExpandFocus();
  const peakRows = catalog.groups.map((group) => group.peak);
  const rows = expanded ? catalog.groups.flatMap((group) => group.members) : peakRows;
  const mobileRows = expanded ? rows : peakRows.slice(0, 8);
  return (
    <div ref={wrapRef} className="combat-subsection" id="dash-combat-counters">
      <div className="combat-subhead">
        <div>
          <h3>2A 高倍克制排行</h3>
          <p>
            非建筑、树木、船只与掠食动物类别中，类别加伤达到基础攻击 <span className="num nw">2.0×</span> 及以上的规范化条目；默认合并升级线，展开后逐形态核对。
          </p>
        </div>
        <button
          type="button"
          className="btn btn-secondary dash-expand-btn"
          aria-expanded={expanded}
          onClick={(event) => {
            expandFocus({ resolveContainer: () => wrapRef.current, expanded, viaKeyboard: event.detail === 0 });
            setExpanded((value) => !value);
          }}
        >
          {expanded ? (
            <>
              收起至默认视图
              <Icon name="chevron-up" />
            </>
          ) : (
            <>
              展开全部 <span className="num nw">{catalog.entryCount} 条</span>
              <Icon name="chevron-down" />
            </>
          )}
        </button>
      </div>
      <div className="combat-table-wrap ds-surface">
        <table className="combat-table">
          <caption className="sr-only">高倍类别克制清单</caption>
          <thead>
            <tr>
              <th>攻击单位</th>
              <th>克制对象</th>
              <th>额外伤 / 基础攻</th>
              <th>额外倍数</th>
              <th>对照目标</th>
              <th>核对</th>
            </tr>
          </thead>
          <tbody>
            <CounterTableRows entries={rows} />
          </tbody>
        </table>
      </div>
      <div className="combat-mobile-list">
        {mobileRows.map((entry) => (
          <article key={entry.key} className="combat-mini-card" data-dash-row data-dash-return-scope={`counter:${entry.key}`}>
            <div className="combat-mini-title">
              <UnitIcon u={entry.unit} />
              <strong>{entry.unit.zh}</strong>
              <span className="num nw">{ratioText(entry.ratio)}</span>
            </div>
            <p>
              克制 {entry.category}：
              <span className="num nw">
                +{entry.bonus} / {entry.baseAtk}
              </span>
              {entry.lineMemberCount > 1 && (
                <span className="combat-muted">
                  {' '}
                  · 同线 <span className="num nw">{entry.lineMemberCount} 形态</span>
                </span>
              )}
            </p>
            <p>
              对照目标：{entry.targetUnit.zh} · <DashboardCivName en={entry.targetCiv} icon={false} />
            </p>
            <CounterLinks entry={entry} />
          </article>
        ))}
      </div>
      <p className="combat-footnote ds-text2-sm">对照目标优先选择对应类别护甲不超过 0 的中性单位；战象对照目标自动避开带额外伤害减免的文明。</p>
    </div>
  );
}

function NegativeArmorExplorer({
  catalog,
  mode,
  onModeChange,
}: {
  catalog: NegativeArmorCatalog;
  mode: 'melee' | 'all';
  onModeChange: (mode: 'melee' | 'all') => void;
}) {
  return (
    <div className="combat-subsection" id="dash-combat-negative-armor">
      <div className="combat-subhead">
        <div>
          <h3>2B 自带负护甲的单位</h3>
          <p>负护甲让对应类别加伤或近战主攻击产生「咬伤」。提供严格近战口径与全类别口径双切。</p>
        </div>
        <div className="dash-segmented" role="group" aria-label="负护甲口径">
          <button type="button" className={mode === 'melee' ? 'on' : ''} aria-pressed={mode === 'melee'} onClick={() => onModeChange('melee')}>
            负近战护甲 <span className="num nw">({catalog.meleeCount})</span>
          </button>
          <button type="button" className={mode === 'all' ? 'on' : ''} aria-pressed={mode === 'all'} onClick={() => onModeChange('all')}>
            任意类别负甲 <span className="num nw">({catalog.allCount})</span>
          </button>
        </div>
      </div>
      {mode === 'melee' ? (
        <div className="combat-unit-chip-grid ds-grid-2-sm">
          {catalog.meleeRows.map((row) => (
            <Link key={`${row.unit.id}-${row.category}`} className="combat-unit-chip" to={row.unitHref}>
              <UnitIcon u={row.unit} />
              <span>{row.unit.zh}</span>
              <span className="num nw">
                {row.category} {row.value}
              </span>
            </Link>
          ))}
        </div>
      ) : (
        <div className="combat-negative-groups">
          {catalog.categoryGroups.map((group) => (
            <section key={group.category} className="combat-negative-group" aria-label={`${group.category} 负护甲`}>
              <h4>
                {group.category} <span className="num nw">({group.rows.length})</span>
              </h4>
              <div className="combat-unit-chip-grid ds-grid-2-sm">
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
    if ('num' in part)
      return (
        <span key={index} className="num">
          {part.num}
        </span>
      );
    return (
      <span key={index} className="nw">
        <InsightParts parts={part.nw} />
      </span>
    );
  });
}

function InsightGroupCard({ group }: { group: InsightGroup }) {
  return (
    <article className="combat-mini-card combat-insight-card">
      <h4>{group.title}</h4>
      <ul>
        {group.items.map((item) => (
          <li key={item.id}>
            <InsightParts parts={item.parts} />
          </li>
        ))}
      </ul>
      <div className="combat-actions compact-row ds-wrap">
        {group.links.map((link) => (
          <Link key={link.href + link.label} className="combat-action compact" to={link.href}>
            {link.label}
          </Link>
        ))}
      </div>
    </article>
  );
}

function SpecialMechanisms({ catalog }: { catalog: SpecialMechanismCatalog }) {
  const chu = catalog.chuKoNuBoundary;
  const rh = catalog.royalHeirsClass39;
  const tt = catalog.tractionTrebRamArmor;
  const sampleText = rh.sampleUnitNames.join('、');
  return (
    <div className="combat-subsection" id="dash-combat-special">
      <div className="combat-subhead">
        <div>
          <h3>2C 特殊战斗机制与工具边界</h3>
          <p>左栏是 PK 已按共享伤害核心建模的机制，右栏是仍需人工注意的工具尚未完全模拟的边界。</p>
        </div>
      </div>
      <div className="combat-special-grid ds-grid-2">
        <section className="combat-special-pane" aria-labelledby="combat-modeled-title">
          <h4 id="combat-modeled-title">单挑工具已算入</h4>
          <div className="combat-mini-stack ds-grid">
            <article className="combat-mini-card" data-mechanism-id="royal-heirs-class39">
              <div className="combat-mini-title">
                <strong>护甲类 39（{rh.armorClassName}）不受无视护甲穿透</strong>
                <span className="num nw">{rh.affectedUnitIds.length} 个单位</span>
              </div>
              <p>
                {`埃塞俄比亚「${rh.techZh}」为${sampleText}等 `}
                <span className="num nw">{rh.affectedUnitIds.length} 个单位</span>
                {' 赋予 '}
                <span className="num nw">{rh.armorDelta} 点</span>
                类别 39 护甲；烈堤司等「无视护甲」仅跳过常规近/远防，此类别仍单独扣伤。
              </p>
              <div className="combat-actions compact-row ds-wrap">
                <Link className="combat-action compact primary" to={rh.duelHref}>
                  PK：2 圣物烈堤司 vs 重骆
                </Link>
                <Link className="combat-action compact" to={rh.techHref}>
                  {rh.techZh}科技详情
                </Link>
              </div>
            </article>
            <article className="combat-mini-card" data-mechanism-id="traction-treb-ram-armor">
              <div className="combat-mini-title">
                <strong>隐藏护甲类：{tt.tractionUnitZh}携带「冲车」甲</strong>
                <span className="combat-bad-pill num nw">{tt.efficiencyRatio.toFixed(2)}× 拆毁效率</span>
              </div>
              <p>
                {tt.tractionUnitZh}（<span className="num nw">{tt.tractionHp} HP</span>）在底层带有「冲车」护甲类（值{' '}
                <span className="num nw">{tt.ramArmorValue}</span>），而普通{tt.ordinaryUnitZh}（<span className="num nw">{tt.ordinaryHp} HP</span>
                ）不含。满科法兰克工兵村民对前者吃到对冲车加伤，拆毁快 <span className="num nw">{tt.efficiencyRatio.toFixed(2)} 倍</span>。
              </p>
              <div className="combat-mech-compare ds-grid-2">
                <div className="combat-mech-compare-box highlight ds-surface">
                  <span>工兵村民打{tt.tractionUnitZh}</span>
                  <strong className="num nw">
                    {formatCombatNumber(tt.sappersVsTractionDamage)} 伤 / {tt.sappersVsTractionHits} 击
                  </strong>
                </div>
                <div className="combat-mech-compare-box ds-surface">
                  <span>工兵村民打普通巨投</span>
                  <strong className="num nw">
                    {formatCombatNumber(tt.sappersVsOrdinaryDamage)} 伤 / {tt.sappersVsOrdinaryHits} 击
                  </strong>
                </div>
              </div>
              <div className="combat-actions compact-row ds-wrap">
                <Link className="combat-action compact primary" to={tt.duelTractionHref}>
                  PK：打牵引抛石机
                </Link>
                <Link className="combat-action compact" to={tt.duelOrdinaryHref}>
                  PK：打普通巨投
                </Link>
                <Link className="combat-action compact" to={tt.unitHref}>
                  牵引抛石机详情
                </Link>
              </div>
            </article>
            {catalog.bonusDamageReductions.map((item) => (
              <article key={item.civEn} className="combat-mini-card">
                <div className="combat-mini-title">
                  <strong>{item.civZh}额外伤害减免</strong>
                  <span className="num nw">-{item.reductionLabel}</span>
                </div>
                <p>
                  {item.scopeLabel}共 <span className="num nw">{item.targetCount}</span> 个目录目标命中；非基础类别加伤先扣对应类别护甲，再按比例减免。
                </p>
                <div className="combat-actions compact-row ds-wrap">
                  {item.duelHref && (
                    <Link className="combat-action compact primary" to={item.duelHref}>
                      PK 验证
                    </Link>
                  )}
                  <Link className="combat-action compact" to={item.civHref}>
                    文明详情
                  </Link>
                  {item.bonusHref && (
                    <Link className="combat-action compact" to={item.bonusHref}>
                      加成证据
                    </Link>
                  )}
                </div>
              </article>
            ))}
            {catalog.ignoreArmorLines.map((line) => (
              <article key={line.rootId} className="combat-mini-card">
                <div className="combat-mini-title">
                  <strong>{line.lineName}线无视护甲</strong>
                  <span className="combat-result-pill crossed">自带穿甲</span>
                </div>
                <p>
                  {line.units.map((unit) => unit.zh).join(' / ')} · <DashboardCivNames ens={line.civEns} />
                </p>
                {line.alsoResistsIgnoreArmor && <p className="combat-inline-note ds-text2-sm">同线单位也能抵挡敌方的「无视护甲」攻击。</p>}
                <div className="combat-actions compact-row ds-wrap">
                  {line.duelHref && (
                    <Link className="combat-action compact primary" to={line.duelHref}>
                      PK 验证
                    </Link>
                  )}
                  <Link className="combat-action compact" to={line.unitHref}>
                    单位详情
                  </Link>
                </div>
              </article>
            ))}
            {catalog.ignoreArmorTechs.map((tech) => (
              <article key={tech.techId} className="combat-mini-card">
                <div className="combat-mini-title">
                  <strong>
                    {tech.civZh}
                    {tech.techZh}
                  </strong>
                  <span className="combat-result-pill crossed">科技赋予</span>
                </div>
                <p>
                  研发后让 <span className="num nw">{tech.affectedUnitCount}</span> 个单位获得「无视护甲」效果，结算时与常规护甲一起判定。
                </p>
                <div className="combat-actions compact-row ds-wrap">
                  {tech.duelHref && (
                    <Link className="combat-action compact primary" to={tech.duelHref}>
                      PK 验证
                    </Link>
                  )}
                  <Link className="combat-action compact" to={`/civ/${tech.civEn}`}>
                    文明详情
                  </Link>
                </div>
              </article>
            ))}
            <article className="combat-mini-card">
              <div className="combat-mini-title">
                <strong>能挡住「无视护甲」的单位</strong>
                <span className="num nw">{catalog.resistIgnoreArmorCount} 个单位</span>
              </div>
              <p>攻城武器、部分舰船与特定单位即使受到「无视护甲」攻击，仍会保留原本的护甲结算。</p>
              <div className="combat-actions compact-row ds-wrap">
                <Link className="combat-action compact primary" to="/duel?a=1802.Armenians.4.f&b=548.Celts.4.f&m=1">
                  复合弓打冲车
                </Link>
              </div>
            </article>
          </div>
        </section>
        <section className="combat-special-pane" aria-labelledby="combat-unmodeled-title">
          <h4 id="combat-unmodeled-title">工具尚未完全模拟</h4>
          <div className="combat-mini-stack ds-grid">
            <article className="combat-mini-card combat-warning-card">
              <div className="combat-mini-title">
                <strong>精锐诸葛弩 vs 重型冲车</strong>
                <span className="num nw">主箭 {formatCombatNumber(chu.mainArrowDamage)} 伤</span>
              </div>
              <p>
                重型冲车远防 <span className="num nw">{chu.defenderArmor}</span>，主箭被夹到最低伤害；次级弹丸与多箭机制不能只按面板主攻击推断。
              </p>
              <div className="combat-pills ds-wrap">
                {chu.mechanisms.slice(0, 4).map((mechanism) => (
                  <span key={mechanism.pill} className="combat-pill" title={mechanism.detail}>
                    {mechanism.pill}
                  </span>
                ))}
              </div>
              <div className="combat-actions compact-row ds-wrap">
                <Link className="combat-action compact primary" to={chu.duelHref}>
                  PK 验证
                </Link>
                <Link className="combat-action compact" to={chu.attackerHref}>
                  诸葛弩
                </Link>
                <Link className="combat-action compact" to={chu.defenderHref}>
                  冲车
                </Link>
              </div>
            </article>
            <div className="combat-insight-grid ds-grid">
              {catalog.insightGroups.map((group) => (
                <InsightGroupCard key={group.key} group={group} />
              ))}
            </div>
            <p className="combat-footnote ds-text2-sm">
              统一收录 <span className="num nw">{catalog.insightGroups.length}</span> 个锚点组、<span className="num nw">{catalog.insightUniqueCount}</span>{' '}
              条去重短句；这些提醒来自站内既有机制资料，不写成胜率结论。
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}

export function CombatMechanismsSection({
  highCounters,
  negativeArmor,
  specialMechanisms,
  armorMode,
  onArmorModeChange,
}: {
  highCounters: HighCounterCatalog;
  negativeArmor: NegativeArmorCatalog;
  specialMechanisms: SpecialMechanismCatalog;
  armorMode: 'melee' | 'all';
  onArmorModeChange: (mode: 'melee' | 'all') => void;
}) {
  return (
    <section className="dash-topic combat-topic" id="dash-combat-mechanisms" aria-labelledby="combat-mechanisms-title" data-testid="combat-mechanisms">
      <header className="dash-topic-head">
        <div>
          <p className="ds-kicker">
            <span className="ds-diamond" aria-hidden="true" />
            02 MECHANISMS
          </p>
          <h2 id="combat-mechanisms-title">高倍克制、负护甲与特殊机制</h2>
          <p>整理只看面板攻防容易看走眼的实战机制：高倍克制加伤、负护甲易伤、无视护甲与特殊减伤，并标明单挑工具已算与未算全的边界。</p>
        </div>
      </header>
      <HighCounterExplorer catalog={highCounters} />
      <NegativeArmorExplorer catalog={negativeArmor} mode={armorMode} onModeChange={onArmorModeChange} />
      <SpecialMechanisms catalog={specialMechanisms} />
    </section>
  );
}
