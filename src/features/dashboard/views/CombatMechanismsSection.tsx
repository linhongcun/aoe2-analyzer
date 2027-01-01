import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { formatCombatNumber } from '../../../domain/dashboardCombatBreakpoints';
import type { HighCounterCatalog, NegativeArmorCatalog } from '../../../domain/dashboardCombatCounters';
import type { SpecialMechanismCatalog } from '../../../domain/dashboardCombatMechanisms';
import type { InsightPart } from '../../../domain/insights';
import { UnitIcon } from '../../../shared/ui/art';
import { SectionFrame } from '../../../shared/ui/DashboardSectionShell';
import { DashboardCivNames } from '../components/DashboardPrimitives';
import { HighCounterExplorer } from './CombatHighCounter';

interface MechanismLink { readonly to: string; readonly label: string; readonly primary?: boolean; }

function MechanismCard({
  id,
  className = '',
  title,
  badge,
  children,
  links,
}: {
  id?: string;
  className?: string;
  title: ReactNode;
  badge?: ReactNode;
  children: ReactNode;
  links?: readonly MechanismLink[];
}) {
  return (
    <article className={`combat-mini-card ${className}`.trim()} data-mechanism-id={id}>
      <div className="combat-mini-title">
        <strong>{title}</strong>
        {badge}
      </div>
      {children}
      {links && links.length > 0 && (
        <div className="combat-actions compact-row ds-wrap">
          {links.map((l) => (
            <Link key={l.to + l.label} className={`combat-action compact${l.primary ? ' primary' : ''}`} to={l.to}>{l.label}</Link>
          ))}
        </div>
      )}
    </article>
  );
}

function NegativeArmorExplorer({ catalog, mode, onModeChange }: { catalog: NegativeArmorCatalog; mode: 'melee' | 'all'; onModeChange: (m: 'melee' | 'all') => void }) {
  const renderChips = (rows: NegativeArmorCatalog['meleeRows'], showCat: boolean) => (
    <div className="combat-unit-chip-grid ds-grid-2-sm">
      {rows.map((row) => (
        <Link key={`${row.unit.id}-${row.category}`} className="combat-unit-chip" to={row.unitHref}>
          <UnitIcon u={row.unit} />
          <span>{row.unit.zh}</span>
          <span className="num nw">{showCat ? `${row.category} ${row.value}` : row.value}</span>
        </Link>
      ))}
    </div>
  );

  return (
    <div className="combat-subsection" id="dash-combat-negative-armor">
      <div className="combat-subhead">
        <div>
          <h3>自带负护甲的单位</h3>
          <p>负护甲让对应类别加伤或近战主攻击产生「咬伤」。提供严格近战口径与全类别口径双切。</p>
        </div>
        <div className="dash-segmented" role="group" aria-label="负护甲口径">
          {([['melee', '负近战护甲', catalog.meleeCount], ['all', '任意类别负甲', catalog.allCount]] as const).map(([key, label, count]) => (
            <button key={key} type="button" className={mode === key ? 'on' : ''} aria-pressed={mode === key} onClick={() => onModeChange(key)}>
              {label} <span className="num nw">({count})</span>
            </button>
          ))}
        </div>
      </div>
      {mode === 'melee' ? (
        renderChips(catalog.meleeRows, true)
      ) : (
        <div className="combat-negative-groups">
          {catalog.categoryGroups.map((g) => (
            <section key={g.category} className="combat-negative-group" aria-label={`${g.category} 负护甲`}>
              <h4>{g.category} <span className="num nw">({g.rows.length})</span></h4>
              {renderChips(g.rows, false)}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function InsightParts({ parts }: { parts: readonly InsightPart[] }) {
  return parts.map((part, idx) =>
    typeof part === 'string' ? <span key={idx}>{part}</span>
    : 'num' in part ? <span key={idx} className="num">{part.num}</span>
    : <span key={idx} className="nw"><InsightParts parts={part.nw} /></span>,
  );
}

function SpecialMechanisms({ catalog }: { catalog: SpecialMechanismCatalog }) {
  const chu = catalog.chuKoNuBoundary;
  const rh = catalog.royalHeirsClass39;
  const tt = catalog.tractionTrebRamArmor;

  return (
    <div className="combat-subsection" id="dash-combat-special">
      <div className="combat-subhead">
        <div>
          <h3>特殊战斗机制与工具边界</h3>
          <p>先看单挑已计入的伤害，再核对仍需留意的模拟边界。</p>
        </div>
      </div>
      <div className="combat-special-grid ds-grid-2">
        <section className="combat-special-pane" aria-labelledby="combat-modeled-title">
          <h4 id="combat-modeled-title">单挑工具已算入</h4>
          <div className="combat-mini-stack ds-grid">
            <MechanismCard
              id="chu-ko-nu-vs-heavy-ram"
              title="精锐诸葛弩 vs 重型冲车"
              badge={<span className="num nw">全中每轮 {formatCombatNumber(chu.totalRowsDamage)} 伤</span>}
              links={[{ to: chu.duelHref, label: 'PK 验证', primary: true }, { to: chu.attackerHref, label: '诸葛弩' }, { to: chu.defenderHref, label: '冲车' }]}
            >
              <p>
                重型冲车的近战护甲为 <span className="num nw">{formatCombatNumber(chu.defenderMeleeArmor)}</span>。主箭和每支副箭各造成{' '}
                <span className="nw"><span className="num">{formatCombatNumber(chu.mainArrowDamage)}</span> 点</span>近战伤害，合计{' '}
                <span className="nw"><span className="num">{formatCombatNumber(chu.mainArrowDamage)}</span></span>{' '}
                <span className="nw">+ <span className="num">{chu.secondaryCount}</span> × <span className="num">{formatCombatNumber(chu.secondarySingleDamage)}</span></span>{' '}
                <span className="nw">= <span className="num">{formatCombatNumber(chu.totalRowsDamage)}</span> 点。</span>
              </p>
            </MechanismCard>

            <MechanismCard
              id="royal-heirs-class39"
              title={`护甲类 39（${rh.armorClassName}）不受无视护甲穿透`}
              badge={<span className="num nw">{rh.affectedUnitIds.length} 个单位</span>}
              links={[{ to: rh.duelHref, label: 'PK：2 圣物烈堤司 vs 重骆', primary: true }, { to: rh.techHref, label: `${rh.techZh}科技详情` }]}
            >
              <p>
                {`埃塞俄比亚「${rh.techZh}」为${rh.sampleUnitNames.join('、')}等 `}<span className="num nw">{rh.affectedUnitIds.length} 个单位</span>
                {' 赋予 '}<span className="num nw">{rh.armorDelta} 点</span>类别 39 护甲；烈堤司等「无视护甲」仅跳过常规近/远防，此类别仍单独扣伤。
              </p>
            </MechanismCard>

            <MechanismCard
              id="traction-treb-ram-armor"
              title={`隐藏护甲类：${tt.tractionUnitZh}携带「冲车」甲`}
              badge={<span className="combat-bad-pill num nw">{tt.efficiencyRatio.toFixed(2)}× 拆毁效率</span>}
              links={[{ to: tt.duelTractionHref, label: 'PK：打牵引抛石机', primary: true }, { to: tt.duelOrdinaryHref, label: 'PK：打普通巨投' }, { to: tt.unitHref, label: '牵引抛石机详情' }]}
            >
              <p>
                {tt.tractionUnitZh}（<span className="num nw">{tt.tractionHp} HP</span>）在底层带有「冲车」护甲类（值 <span className="num nw">{tt.ramArmorValue}</span>），而普通{tt.ordinaryUnitZh}（<span className="num nw">{tt.ordinaryHp} HP</span>）不含。满科不列颠工兵村民对前者吃到对冲车加伤，拆毁快 <span className="num nw">{tt.efficiencyRatio.toFixed(2)} 倍</span>。
              </p>
              <div className="combat-mech-compare ds-grid-2">
                <div className="combat-mech-compare-box highlight ds-surface">
                  <span>工兵村民打{tt.tractionUnitZh}</span>
                  <strong className="num nw">{formatCombatNumber(tt.sappersVsTractionDamage)} 伤 / {tt.sappersVsTractionHits} 击</strong>
                </div>
                <div className="combat-mech-compare-box ds-surface">
                  <span>工兵村民打普通巨投</span>
                  <strong className="num nw">{formatCombatNumber(tt.sappersVsOrdinaryDamage)} 伤 / {tt.sappersVsOrdinaryHits} 击</strong>
                </div>
              </div>
            </MechanismCard>

            {catalog.bonusDamageReductions.map((item) => (
              <MechanismCard
                key={item.civEn}
                title={`${item.civZh}额外伤害减免`}
                badge={<span className="num nw">-{item.reductionLabel}</span>}
                links={[...(item.duelHref ? [{ to: item.duelHref, label: 'PK 验证', primary: true }] : []), { to: item.civHref, label: '文明详情' }, ...(item.bonusHref ? [{ to: item.bonusHref, label: '加成证据' }] : [])]}
              >
                <p>{item.scopeLabel}共 <span className="num nw">{item.targetCount}</span> 个目录目标命中；非基础类别加伤先扣对应类别护甲，再按比例减免。</p>
              </MechanismCard>
            ))}

            {catalog.ignoreArmorLines.map((line) => (
              <MechanismCard
                key={line.rootId}
                title={`${line.lineName}线无视护甲`}
                badge={<span className="combat-result-pill crossed">自带穿甲</span>}
                links={[...(line.duelHref ? [{ to: line.duelHref, label: 'PK 验证', primary: true }] : []), { to: line.unitHref, label: '单位详情' }]}
              >
                <p>{line.units.map((u) => u.zh).join(' / ')} · <DashboardCivNames ens={line.civEns} /></p>
                {line.alsoResistsIgnoreArmor && <p className="combat-inline-note ds-text2-sm">同线单位也能抵挡敌方的「无视护甲」攻击。</p>}
              </MechanismCard>
            ))}

            {catalog.ignoreArmorTechs.map((tech) => (
              <MechanismCard
                key={tech.techId}
                title={`${tech.civZh}${tech.techZh}`}
                badge={<span className="combat-result-pill crossed">科技赋予</span>}
                links={[...(tech.duelHref ? [{ to: tech.duelHref, label: 'PK 验证', primary: true }] : []), { to: `/civ/${tech.civEn}`, label: '文明详情' }]}
              >
                <p>研发后让 <span className="num nw">{tech.affectedUnitCount}</span> 个单位获得「无视护甲」效果，结算时与常规护甲一起判定。</p>
              </MechanismCard>
            ))}

            <MechanismCard
              title="能挡住「无视护甲」的单位"
              badge={<span className="num nw">{catalog.resistIgnoreArmorCount} 个单位</span>}
              links={[{ to: '/duel?a=1802.Armenians.4.f&b=548.Celts.4.f&m=1', label: '复合弓打冲车', primary: true }]}
            >
              <p>攻城武器、部分舰船与特定单位即使受到「无视护甲」攻击，仍会保留原本的护甲结算。</p>
            </MechanismCard>
          </div>
        </section>

        <section className="combat-special-pane" aria-labelledby="combat-unmodeled-title">
          <h4 id="combat-unmodeled-title">工具尚未完全模拟</h4>
          <div className="combat-mini-stack ds-grid">
            <div className="combat-insight-grid ds-grid">
              {catalog.insightGroups.map((group) => (
                <article key={group.key} className="combat-mini-card combat-insight-card">
                  <h4>{group.title}</h4>
                  <ul>{group.items.map((i) => <li key={i.id}><InsightParts parts={i.parts} /></li>)}</ul>
                  <div className="combat-actions compact-row ds-wrap">
                    {group.links.map((l) => <Link key={l.href + l.label} className="combat-action compact" to={l.href}>{l.label}</Link>)}
                  </div>
                </article>
              ))}
            </div>
            <p className="combat-footnote ds-text2-sm">
              统一收录 <span className="num nw">{catalog.insightGroups.length}</span> 个锚点组、<span className="num nw">{catalog.insightUniqueCount}</span> 条去重短句；这些提醒来自站内既有机制资料，不写成胜率结论。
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
    <SectionFrame
      id="dash-combat-mechanisms"
      titleId="combat-mechanisms-title"
      className="dash-topic combat-topic"
      headClassName="dash-topic-head"
      kicker="MECHANISMS"
      title="高倍克制、负护甲与特殊机制"
      desc="整理只看面板攻防容易看走眼的实战机制：高倍克制加伤、负护甲易伤、无视护甲与特殊减伤，并标明单挑工具已算与未算全的边界。"
    >
      <HighCounterExplorer catalog={highCounters} />
      <NegativeArmorExplorer catalog={negativeArmor} mode={armorMode} onModeChange={onArmorModeChange} />
      <SpecialMechanisms catalog={specialMechanisms} />
    </SectionFrame>
  );
}
