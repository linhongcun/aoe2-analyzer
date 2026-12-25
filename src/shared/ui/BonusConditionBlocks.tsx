import { Link } from 'react-router-dom';
import { civByEn } from '../../data';
import type { CivBonusEnt, Example, TechExampleBlock } from '../../domain/civBonus';
import type { CivRelicBonus } from '../../domain/effects';
import { AGE_ZH } from '../../domain/ratings';
import type { NumStat } from '../../domain/types';
import { fmtStat } from '../utils/simFormat';
import { StatIcon, UnitIcon } from './art';
import { Icon } from './Icon';
import { NumWrappedText } from './widgets';

const STAT_ZH: Record<string, [string, string]> = {
  hp: ['生命值', 'hp'], atk: ['攻击', 'atk'], ma: ['近战护甲', 'marm'], pa: ['穿刺护甲', 'parm'],
  rng: ['射程', 'range'], spd: ['移动速度', 'speed'], los: ['视野', 'los'], rof: ['攻击间隔', 'rof'],
  gar: ['驻扎容量', 'gar'], bt: ['建造/生产时间', 'time'], minr: ['最小射程', 'minr'],
};

const ageTxt = (a: number[]) => a.map((x) => AGE_ZH[x]!.slice(0, 2)).join('/');
const signed = (n: number) => (n >= 0 ? `+${n}` : String(n));
const isArmorPair = (stats: readonly NumStat[]) => stats.length === 2 && stats[0] === 'ma' && stats[1] === 'pa';
const fmtGroup = (stats: readonly NumStat[], vals: readonly number[]) => stats.map((k, i) => fmtStat(k, vals[i]!)).join('/');
const fmtDelta = (stats: readonly NumStat[], base: readonly number[], after: readonly number[], isMul: boolean) =>
  isMul && stats.length === 1 && base[0]! > 0
    ? `${signed(Math.round((after[0]! / base[0]! - 1) * 100))}%`
    : stats.map((_, i) => signed(Math.round((after[i]! - base[i]!) * 100) / 100)).join('/');
const statLabel = (stats: readonly NumStat[]) => (isArmorPair(stats) ? '近战 / 穿刺护甲' : stats.map((s) => STAT_ZH[s]?.[0] ?? s).join(' / '));
const chainColLabel = (unitZh: string, stats: readonly NumStat[]) => (isArmorPair(stats) ? `${unitZh}护甲（近/穿）` : `${unitZh}${statLabel(stats)}`);
const wrapCountUnits = (text: string) =>
  text.split(/(\d+\s*项)/g).map((part, i) => (i % 2 ? <span className="num nw" key={i}>{part}</span> : <NumWrappedText key={i} text={part} />));

const StatIcons = ({ stats }: { stats: readonly NumStat[] }) => (
  <>{stats.map((s) => <StatIcon key={s} k={STAT_ZH[s]?.[1] ?? ''} t={STAT_ZH[s]?.[0] ?? s} />)}</>
);
const UnitHeadLink = ({ unit }: { unit: TechExampleBlock['unit'] }) => (
  <Link className="ulink bex-unit-link" to={`/unit/${unit.id}`}><UnitIcon u={unit} /><span>{unit.zh}</span></Link>
);
const DelayPill = ({ age, full }: { age: number; full?: boolean }) => (
  <span className="bonus-tech-delay ds-pill ds-tone-warn">{full ? AGE_ZH[age] : AGE_ZH[age]!.slice(0, 2)}起</span>
);
const ArrowVal = ({ stats, base, after }: { stats: readonly NumStat[]; base: readonly number[]; after: readonly number[] }) => (
  <span className="bex-arrow-val ds-inline-sm">
    <span className="num nw">{fmtGroup(stats, base)}</span> <Icon name="arrow-right" /> <b className="up num nw">{fmtGroup(stats, after)}</b>
  </span>
);

/** issue 1383：立陶宛圣物加攻条件计入说明块（加成百科与文明页弹窗共用）。 */
export function RelicConditionCallout({ relicFx }: { relicFx: CivRelicBonus }) {
  return (
    <div className="bonus-cond-note" data-t="bonus-relic-condition-note">
      <p>
        <strong>条件计入</strong>：每在修道院驻守 <span className="num nw">1 件</span>圣物，骑士系和烈堤司攻击{' '}
        <span className="num nw">+{relicFx.perRelicAtk}</span>，最多 <span className="num nw">+{relicFx.maxAtk}</span>。本站默认按{' '}
        <span className="num nw">0 件</span>计算，不自动叠加；在
        <Link className="ulink" to="/unit/569/Lithuanians/4/?civ=Lithuanians&tab=sim">科技模拟器</Link>和
        <Link className="ulink" to="/duel?a=569.Lithuanians.4.f&b=569.Franks.4.f&m=1">单位 PK</Link>{' '}
        里可选 <span className="num nw">0–{relicFx.maxRelics} 件</span>，城堡时代起生效。
      </p>
    </div>
  );
}

/** 科技触发型数值示例卡片（详情页与文明页「作用与依据」弹层共用，issue 1513）。 */
function TechExampleCard({ block, civZh }: { block: TechExampleBlock; civZh: string }) {
  const { kind, unit, stats, delayAge, rows } = block;
  const isEnhance = kind === 'enhance';
  const isChain = kind === 'chain';
  const isStack = kind === 'stack';
  const headers = isEnhance
    ? [{ label: '研究阶段' }, { label: '普通文明' }, { label: civZh }]
    : isChain
      ? [{ label: '研究阶段' }, { label: chainColLabel(unit.zh, stats) }]
      : [{ label: isStack ? '研究进度' : '触发科技' }, { label: '属性', cls: 'bex-stat-col' }, { label: '数值变化' }];

  return (
    <article className="bex-tech-card ds-subcard" data-t="bonus-tech-example-card" data-tech-example-kind={kind} data-example-unit={unit.id}>
      <div className="bex-tech-head ds-row-wrap">
        {isChain ? (
          <>
            <div className="bex-tech-title bex-chain-title"><StatIcons stats={stats} /><span>{statLabel(stats)}链</span></div>
            {delayAge && <DelayPill age={delayAge} full />}
          </>
        ) : (
          <>
            <div className="bex-tech-title"><UnitHeadLink unit={unit} /></div>
            <div className="bex-tech-meta ds-inline-sm ds-muted-sm">
              {isEnhance || isStack ? <><StatIcons stats={stats} /><span>{statLabel(stats)}</span></> : <span>基础值变化</span>}
            </div>
          </>
        )}
      </div>
      <table className="stat bextab bextab-tech">
        <thead><tr>{headers.map((h) => <th key={h.label} className={h.cls}>{h.label}</th>)}</tr></thead>
        <tbody>
          {rows.map((row, idx) => (
            <tr key={idx} className={row.isBase ? 'bex-base-row' : undefined}>
              <td>
                {isEnhance || isChain ? <span>{row.label}</span> : wrapCountUnits(row.label)}
                {row.delayAge && <DelayPill age={row.delayAge} />}
              </td>
              {isEnhance ? (
                <>
                  <td>
                    {row.isBase ? <span className="num nw">{fmtGroup(row.stats, row.baseValues)}</span> : (
                      <span className="bex-val-pair">
                        <span className="bex-val num nw">{fmtGroup(row.stats, row.normalValues ?? row.baseValues)}</span>
                        <span className="bex-delta num nw">{fmtDelta(row.stats, row.baseValues, row.normalValues ?? row.baseValues, row.isMul)}</span>
                      </span>
                    )}
                  </td>
                  <td>
                    {row.isBase ? <span className="num nw">{fmtGroup(row.stats, row.baseValues)}</span> : (
                      <span className="bex-val-pair">
                        <b className="up num nw">{fmtGroup(row.stats, row.civValues)}</b>
                        <span className="bex-delta up num nw">{fmtDelta(row.stats, row.baseValues, row.civValues, row.isMul)}</span>
                      </span>
                    )}
                  </td>
                </>
              ) : isChain ? (
                <td>{row.isBase ? <span className="num nw">{fmtGroup(row.stats, row.baseValues)}</span> : <ArrowVal stats={row.stats} base={row.baseValues} after={row.civValues} />}</td>
              ) : (
                <>
                  <td className="bex-stat-col"><StatIcons stats={row.stats} /><span>{statLabel(row.stats)}</span></td>
                  <td>
                    {row.isBase ? (
                      <span className="bex-base-val"><span className="num nw">{fmtGroup(row.stats, row.baseValues)}</span><span>（基础）</span></span>
                    ) : (
                      <ArrowVal stats={row.stats} base={row.baseValues} after={row.civValues} />
                    )}
                  </td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </article>
  );
}

function TechExampleNote({ ex, civZh }: { ex: Example; civZh: string }) {
  const blocks = ex.techBlocks ?? [];
  if (!blocks.length) return null;
  const first = blocks[0]!;
  if (ex.techMode === 'enhance') {
    const unavail = ex.unavailableTechs ?? [];
    const tail = unavail.length ? `${civZh}无法研究${unavail.map((t) => t.zh).join('、')}，未计入。` : '不含其他科技与团队加成。';
    return <p className="note bex-tech-footnote">{`注：${civZh}总值已包含普通科技本身，不再重复相加；${tail}`}</p>;
  }
  if (ex.techMode === 'chain') {
    const delays = blocks.map((blk) => blk.delayAge).filter((a): a is number => a !== null);
    const maxDelay = delays.length ? Math.max(...delays) : null;
    return <p className="note bex-tech-footnote">{maxDelay ? `注：均以${AGE_ZH[maxDelay]}起生效计算；不含其他科技与团队加成。` : '注：仅计所列科技与本加成；不含其他科技与团队加成。'}</p>;
  }
  if (ex.techMode === 'independent') {
    return <p className="note bex-tech-footnote">注：仅计所列科技对{first.unit.zh}的触发效果；不含其他科技与团队加成。</p>;
  }
  const ov = first.selfOverlap;
  if (ov) {
    const statName = STAT_ZH[ov.stat]?.[0] ?? ov.stat;
    const pool = ov.buildingZh ? `${ov.buildingZh}科技` : '触发科技';
    const full = ov.buildingZh ? `满${ov.buildingZh}科技` : '满触发科技';
    const selfParts = ov.selfTechs.map((s) => `「${s.tech.zh}」自身 ${signed(s.delta)} ${statName}`).join('、');
    const text = `仅计本加成（每项${pool} ${signed(ov.perTechAdd)}）；若同时计入${selfParts}，${full}${first.unit.zh}为 ${fmtStat(ov.stat, ov.combinedTotal)} ${statName}。`;
    return <p className="note bex-tech-self-note" data-t="bonus-tech-self-note"><Icon name="info" className="ic" /><span><NumWrappedText text={text} /></span></p>;
  }
  return <p className="note bex-tech-footnote">注：仅计本加成；不含其他科技与团队加成。</p>;
}

/** 详情页与文明页弹层共用的数值示例完整区块（兼容常规、圣物条件与科技触发三种形态）。 */
export function BonusExampleSection({
  b,
  ex,
  variant,
  entityAge,
}: {
  b: CivBonusEnt;
  ex: Example;
  variant: 'default' | 'evidence';
  entityAge?: number;
}) {
  const civZh = civByEn(b.civ)?.zh ?? b.civ;
  const wrapEvidence = (body: JSX.Element) =>
    variant === 'evidence' ? <section className="bonus-evidence-section"><h4>数值示例</h4>{body}</section> : body;

  if (ex.techBlocks?.length) {
    const firstUnit = ex.techBlocks[0]!.unit;
    const sub = ex.techMode === 'enhance' ? `（普通文明与${civZh}对比，均含科技本身）` : ex.techMode === 'stack' ? '（基础值，仅计本加成）' : '（基础值，仅计所列科技与本加成）';
    return wrapEvidence(
      <div className="bex" data-t="bonus-tech-example">
        {variant === 'default' && (
          <h4 className="bex-tech-heading ds-row-wrap">
            {ex.techMode === 'chain' ? <>数值示例：<UnitHeadLink unit={firstUnit} /></> : '数值示例'}
            <small className="note">{sub}</small>
          </h4>
        )}
        {variant === 'evidence' && ex.techMode === 'chain' && <h5 className="bex-chain-unit"><UnitHeadLink unit={firstUnit} /></h5>}
        <div className={ex.techBlocks.length > 1 ? 'bex-tech-grid multi ds-grid-2' : 'bex-tech-grid ds-grid-2'}>
          {ex.techBlocks.map((block, i) => <TechExampleCard key={`${block.unit.id}-${block.stats.join('-')}-${i}`} block={block} civZh={civZh} />)}
        </div>
        <TechExampleNote ex={ex} civZh={civZh} />
      </div>,
    );
  }

  const subtitle = ex.relicRows?.length ? '（基础值，仅计这一条加成；按驻守圣物件数，城堡时代起）' : '（基础值，仅计这一条加成）';
  const link = <Link className="ulink" to={ex.kind === 'unit' ? `/unit/${ex.id}` : `/building/${ex.id}`}>{ex.name}</Link>;
  return wrapEvidence(
    <div className="bex">
      {variant === 'evidence' ? <h5>{link}<small className="note">{subtitle}</small></h5> : <h4>数值示例：{link}<small className="note">{subtitle}</small></h4>}
      <BonusExampleTable b={b} ex={ex} />
      {!b.team && !ex.relicRows?.length && ex.rows.length > 0 && entityAge != null && AGE_ZH[entityAge] && (
        <p className="note bex-age-note">
          表中时代指加成生效时间。{ex.name}属于{AGE_ZH[entityAge]}。
        </p>
      )}
    </div>,
  );
}

/** 加成详情页与文明页「作用与依据」弹窗共用的数值示例表（含条件触发圣物 0–4 件模式）。 */
function BonusExampleTable({ b, ex }: { b: CivBonusEnt; ex: Example }) {
  if (ex.relicRows?.length) {
    return (
      <table className="stat bextab" data-t="bonus-relic-example-table">
        <tbody>
          {ex.relicRows.map((row) => (
            <tr key={row.relics}>
              <td className="num nw">驻守 {row.relics} 件</td>
              <td><StatIcon k={STAT_ZH[row.stat]?.[1] ?? ''} t={STAT_ZH[row.stat]?.[0]} />{STAT_ZH[row.stat]?.[0] ?? row.stat}</td>
              <td className="num nw">
                {row.relics === 0 ? <>{fmtStat(row.stat, row.before)}（默认）</> : <>{fmtStat(row.stat, row.before)} <Icon name="arrow-right" /> <b className="up">{fmtStat(row.stat, row.after)}</b></>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
  return (
    <table className="stat bextab">
      <tbody>
        {ex.rows.map(([ages, k, a, v], i) => (
          <tr key={i}>
            {!b.team && <td>{ageTxt(ages)}</td>}
            <td><StatIcon k={STAT_ZH[k]?.[1] ?? ''} t={STAT_ZH[k]?.[0]} />{STAT_ZH[k]?.[0] ?? k}</td>
            <td>{fmtStat(k, a)} <Icon name="arrow-right" /> <b className="up">{fmtStat(k, v)}</b></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
