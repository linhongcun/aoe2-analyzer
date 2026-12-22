import { useId } from 'react';
import { Link } from 'react-router-dom';
import { damageByClass } from '../../../domain/duel';
import { AGE_ZH } from '../../../domain/ratings';
import type { Unit } from '../../../domain/types';
import { UnitIcon } from '../../../shared/ui/art';
import { DetailSection } from '../../../shared/ui/DetailBlocks';
import { DATA_SOURCES } from '../../../shared/utils/dataInfo';

type Contribution = { state: 'ready'; attack: number; armor: number; damage: number } | { state: 'pending' | 'no-bonus' | 'unmatched' };

interface CounterColConfig {
  age: number;
  targets: readonly number[];
}

interface CounterRowConfig {
  key: string;
  label: string;
  attackersByAge: Readonly<Record<number, readonly number[]>>;
}

interface LineConfig {
  category: string;
  caption: string;
  lead: readonly [string, string, string];
  cols: readonly CounterColConfig[];
  rows: readonly CounterRowConfig[];
}

interface PairResult {
  a: number;
  d: number;
  key: string;
  defender: Unit | undefined;
  result: Contribution;
}

interface AttackerEntry {
  a: number;
  attacker: Unit | undefined;
  carryOver: string | undefined;
  pairs: PairResult[];
  merged: boolean;
  allReady: boolean;
}

const KNIGHT_LINE: LineConfig = {
  category: '骑兵',
  caption: '攻方兵种线对各时代目标的骑兵类加成贡献',
  lead: [
    '常规目录固定基础值不含科技、文明及团队加成，',
    '仅列骑兵类加成贡献，不代表单次总伤害或胜负，',
    '特殊形态未列，实际可用性与升级见科技树。',
  ],
  cols: [
    { age: 3, targets: [38] },
    { age: 4, targets: [283, 569] },
  ],
  rows: [
    { key: 'spear', label: '枪兵线', attackersByAge: { 3: [358], 4: [359] } },
    { key: 'camel', label: '骆驼兵线', attackersByAge: { 3: [329], 4: [330] } },
  ],
};

const LONGBOW_LINE: LineConfig = {
  category: '弓手',
  caption: '攻方兵种线对各时代目标的弓手类加成贡献',
  lead: [
    '常规目录固定基础值不含科技、文明及团队加成，',
    '仅列弓手类加成贡献，不代表单次总伤害或胜负，',
    '特殊形态未列，实际可用性与升级见科技树。',
  ],
  cols: [
    { age: 3, targets: [8] },
    { age: 4, targets: [530] },
  ],
  rows: [{ key: 'skirm', label: '掷矛手线', attackersByAge: { 3: [7, 6], 4: [6] } }],
};

const tupleList = (value: unknown): value is [string, number][] =>
  Array.isArray(value) &&
  value.every((item) => Array.isArray(item) && item.length === 2 && typeof item[0] === 'string' && item[0].length > 0 && Number.isFinite(item[1]));

function contribution(a: Unit | undefined, d: Unit | undefined, category: string): Contribution {
  if (!a || !d || !tupleList(a.atks) || !tupleList(d.armc)) return { state: 'pending' };
  const attack = a.atks.filter(([name]) => name === category);
  const armor = d.armc.filter(([name]) => name === category);
  if (attack.length > 1 || armor.length > 1) return { state: 'pending' };
  if (!attack.length) return { state: 'no-bonus' };
  if (!armor.length) return { state: 'unmatched' };
  const result = damageByClass({ attack: { [category]: attack[0]![1] } }, { armor: { [category]: armor[0]![1] } })[0]!;
  return Number.isFinite(result.damage) ? { state: 'ready', attack: result.attack, armor: result.armor, damage: result.damage } : { state: 'pending' };
}

function sameContribution(a: Contribution, b: Contribution): boolean {
  if (a.state !== b.state) return false;
  if (a.state === 'ready' && b.state === 'ready') {
    return a.attack === b.attack && a.armor === b.armor && a.damage === b.damage;
  }
  return true;
}

const cleanNum = (n: number) => (Object.is(n, -0) ? 0 : n);
const formatContribution = (n: number) => {
  const value = cleanNum(n);
  return value > 0 ? `+${value}` : String(value);
};
const contributionTone = (n: number) => {
  const value = cleanNum(n);
  return value > 0 ? 'is-pos' : value < 0 ? 'is-neg' : 'is-zero';
};
const statusLabel = (state: 'pending' | 'no-bonus' | 'unmatched') =>
  state === 'pending' ? '数据待确认' : state === 'no-bonus' ? '无该类加成' : '不匹配，不参与该类别伤害';

function TargetNames({
  targets,
  currentUnitId,
  unitById,
}: {
  targets: readonly { id: number; unit: Unit | undefined }[];
  currentUnitId: number;
  unitById: Readonly<Record<number, Unit>>;
}) {
  return (
    <span className="ud-ac-target-phrase">
      对
      {targets.map((target, index) => {
        const name = target.unit?.zh ?? unitById[target.id]?.zh ?? '目标资料待确认';
        const isCurrent = target.id === currentUnitId;
        const sep = index < targets.length - 1 ? '、' : '';
        return (
          <span key={target.id} className="ud-ac-target-item">
            {isCurrent ? (
              <span className="ud-ac-target-current">
                {name}
                <span className="sr-only">（当前页）</span>
              </span>
            ) : (
              name
            )}
            {sep}
          </span>
        );
      })}
    </span>
  );
}

function ResultContent({ result, detailed }: { result: Contribution; detailed: boolean }) {
  if (result.state !== 'ready') {
    return <span className="ud-ac-status">{statusLabel(result.state)}</span>;
  }
  if (!detailed) {
    return <span className={`ud-ac-val num nw ${contributionTone(result.damage)}`}>{formatContribution(result.damage)}</span>;
  }
  return (
    <dl className="ud-ac-detail">
      <div>
        <dt>攻击加成</dt>
        <dd>
          <span className="num nw">{cleanNum(result.attack)}</span>
        </dd>
      </div>
      <div>
        <dt>目标类别护甲</dt>
        <dd>
          <span className="num nw">{cleanNum(result.armor)}</span>
        </dd>
      </div>
      <div className="ud-ac-detail-final">
        <dt>最终贡献</dt>
        <dd>
          <span className={`ud-ac-val num nw ${contributionTone(result.damage)}`}>{formatContribution(result.damage)}</span>
        </dd>
      </div>
    </dl>
  );
}

/** 有限基础目录示例，独立于当前文明、科技与PK总伤害模型。 */
export function AgeCounterBonuses({ unitId, unitById }: { unitId: number; unitById: Readonly<Record<number, Unit>> }) {
  const isKnight = [38, 283, 569].includes(unitId);
  const isLongbow = [8, 530].includes(unitId);
  const baseId = useId();
  if (!isKnight && !isLongbow) return null;

  const config = isKnight ? KNIGHT_LINE : LONGBOW_LINE;
  const leadId = `${baseId}-lead`;
  const footId = `${baseId}-foot`;

  const rowData = config.rows.map((row) => ({
    row,
    cells: config.cols.map((col) => {
      const attackerIds = row.attackersByAge[col.age] ?? [];
      const entries: AttackerEntry[] = attackerIds.map((a) => {
        const attacker = unitById[a];
        const pairs: PairResult[] = col.targets.map((d) => {
          const defender = unitById[d];
          return {
            a,
            d,
            key: `${a}-${d}`,
            defender,
            result: contribution(attacker, defender, config.category),
          };
        });
        const merged = pairs.length > 1 && pairs.every((pair) => sameContribution(pair.result, pairs[0]!.result));
        const allReady = pairs.every((pair) => pair.result.state === 'ready');
        const carryOver = attacker && Number.isFinite(attacker.age) && attacker.age < col.age ? AGE_ZH[attacker.age]?.replace('时代', '') : undefined;
        return { a, attacker, carryOver, pairs, merged, allReady };
      });
      return { col, entries };
    }),
  }));

  const colMeta = config.cols.map((col, colIndex) => {
    const entries = rowData.flatMap((r) => r.cells[colIndex]!.entries);
    const hasSplit = col.targets.length > 1 && entries.some((entry) => !entry.merged);
    const allSame = col.targets.length > 1 && entries.length > 0 && entries.every((entry) => entry.allReady && entry.merged);
    return { col, hasSplit, allSame };
  });

  const allResults = rowData.flatMap((r) => r.cells.flatMap((c) => c.entries.flatMap((e) => e.pairs.map((p) => p.result))));
  const allReadyZeroArmor = allResults.length > 0 && allResults.every((res) => res.state === 'ready' && cleanNum(res.armor) === 0);
  const detailed = !allReadyZeroArmor;
  const buildLabel = DATA_SOURCES.patch?.build;

  return (
    <DetailSection title="按时代类别加成对照" className="ud-ac">
      <div className="ud-ac-body">
        <p id={leadId} className="ud-ac-lead">
          {config.lead.map((seg, i) => (
            <span key={i} className="ud-ac-lead-seg">
              {seg}
            </span>
          ))}
        </p>
        <table className={`ud-ac-table${detailed ? ' is-detailed' : ''}`} aria-describedby={`${leadId} ${footId}`}>
          <caption className="sr-only">{config.caption}</caption>
          <colgroup>
            <col className="ud-ac-col-line" />
            <col className="ud-ac-col-castle" />
            <col className="ud-ac-col-imperial" />
          </colgroup>
          <thead>
            <tr>
              <th scope="col" className="ud-ac-th-line">
                攻方线
              </th>
              {colMeta.map(({ col, allSame }) => (
                <th key={col.age} scope="col" className="ud-ac-th-age">
                  <span className="ud-ac-age-label">{AGE_ZH[col.age]}</span>
                  <span className="ud-ac-age-targets">
                    <TargetNames targets={col.targets.map((id) => ({ id, unit: unitById[id] }))} currentUnitId={unitId} unitById={unitById} />
                    {allSame && <span className="ud-ac-same-note">两者相同</span>}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rowData.map(({ row, cells }) => (
              <tr key={row.key}>
                <th scope="row" className="ud-ac-row-head">
                  {row.label}
                </th>
                {cells.map(({ entries }, colIndex) => {
                  const { hasSplit } = colMeta[colIndex]!;
                  return (
                    <td key={colMeta[colIndex]!.col.age} className="ud-ac-cell">
                      <div className="ud-ac-entries">
                        {entries.map((entry) => {
                          const attackerName = entry.attacker?.zh ?? '攻方资料待确认';
                          const showIcon = Boolean(entry.attacker && entry.attacker.pic);
                          return (
                            <div
                              key={entry.a}
                              className={`ud-ac-entry${detailed ? ' is-detailed' : ''}`}
                              data-pairs={entry.merged || entry.pairs.length === 1 ? entry.pairs.map((p) => p.key).join(' ') : undefined}
                            >
                              <div className="ud-ac-attacker">
                                {showIcon && <UnitIcon u={entry.attacker!} />}
                                <div className="ud-ac-attacker-copy">
                                  <span className="ud-ac-attacker-name">{attackerName}</span>
                                  {entry.carryOver && <span className="ud-ac-carry">{entry.carryOver}形态沿用</span>}
                                </div>
                              </div>
                              {hasSplit && !entry.merged ? (
                                <div className="ud-ac-splits">
                                  {entry.pairs.map((pair) => (
                                    <div key={pair.key} className={`ud-ac-split${detailed ? ' is-detailed' : ''}`} data-pairs={pair.key}>
                                      <span className="ud-ac-split-target">
                                        <TargetNames targets={[{ id: pair.d, unit: pair.defender }]} currentUnitId={unitId} unitById={unitById} />
                                      </span>
                                      <ResultContent result={pair.result} detailed={detailed} />
                                    </div>
                                  ))}
                                </div>
                              ) : hasSplit && entry.merged ? (
                                <div className={`ud-ac-merged${detailed ? ' is-detailed' : ''}`}>
                                  <span className="ud-ac-split-target">
                                    <TargetNames targets={entry.pairs.map((pair) => ({ id: pair.d, unit: pair.defender }))} currentUnitId={unitId} unitById={unitById} />
                                  </span>
                                  <ResultContent result={entry.pairs[0]!.result} detailed={detailed} />
                                </div>
                              ) : (
                                <ResultContent result={entry.pairs[0]!.result} detailed={detailed} />
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        <div id={footId} className={`ud-ac-foot${allReadyZeroArmor ? ' is-with-zero' : ''}`}>
          {allReadyZeroArmor && (
            <p className="ud-ac-zero-note">
              各目标类别护甲均为 <span className="num nw">0</span>，最终类别贡献等于攻击加成。
            </p>
          )}
          <div className="ud-ac-source-row">
            <span className="ud-ac-source">
              <span className="nw">来源：aoe2techtree</span>{' '}
              <span className="ud-ac-source-tail">
                目录攻击加成与护甲类别，<span className="num nw">DE {buildLabel}</span>
              </span>
            </span>
            <Link className="ud-ac-data-link" to="/about-data">
              数据说明
            </Link>
          </div>
        </div>
      </div>
    </DetailSection>
  );
}
