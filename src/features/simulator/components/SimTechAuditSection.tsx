import { useMemo, useRef, useState, type RefObject } from 'react';
import { civByEn } from '../../../data';
import type { Families, FamilyEntry } from '../../../domain/family';
import { AGE_ZH } from '../../../domain/ratings';
import { formatAuditOppSpec, runSimTechAudit, type AuditBucket, type ResolvedAuditOpponent } from '../../../domain/simTechAudit';
import type { SimContext } from '../../../domain/simulator';
import type { SimReadyState } from '../../../domain/simWorkbench';
import { parseAuditOppToken } from '../../../domain/simWorkbenchCodec';
import type { Tech, Unit } from '../../../domain/types';
import { UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { SimTechAuditPicker } from './SimTechAuditPicker';
import { BUDGET_NOTICE_ID, hasBudgetEquiv, hasExtra2dLink, SimTechAuditPrereqRow, SimTechAuditRow, type AuditRowMatchup } from './SimTechAuditRow';
import './simTechAudit.css';

const BUCKET_META: readonly { key: AuditBucket; title: string; desc: string }[] = [
  { key: 'upgrade', title: '攻防跨档', desc: '按每百实付资源的交换比提升排序。' },
  { key: 'trap', title: '0-HTK 建议缓点', desc: '只看当前对位。伤害变化不一定能改变击杀或承伤次数。' },
  { key: 'other', title: '非 HTK 收益', desc: '还有次数以外的收益。' },
  { key: 'special', title: '特殊 / 未建模', desc: '静态单挑 HTK 未计入该机制，不作 0-HTK 判定，建议进 2D PK 或实战核验。' },
];

export interface SimTechAuditSectionProps {
  ctx: SimContext;
  state: SimReadyState;
  unitList: readonly FamilyEntry[];
  unitById: Record<number, Unit>;
  techById: Record<number, Tech>;
  fam: Families;
  buildingById?: Readonly<Record<number, { zh: string }>>;
  opponent: ResolvedAuditOpponent;
  activeOppParam: string | null;
  entryNotice?: string | null;
  headingRef: RefObject<HTMLHeadingElement>;
  nValue: number;
  onChangeNValue: (next: number) => void;
  onSelectOpp: (oppParam: string, notice?: string) => void;
  onClearOpp: () => void;
}

export function SimTechAuditSection({
  ctx, state, unitList, unitById, techById, fam, buildingById, opponent, activeOppParam, entryNotice, headingRef, nValue, onChangeNValue, onSelectOpp, onClearOpp,
}: SimTechAuditSectionProps) {
  const [nText, setNText] = useState(() => String(nValue));
  const [prevNValue, setPrevNValue] = useState(nValue);
  if (prevNValue !== nValue) {
    setPrevNValue(nValue);
    setNText(String(nValue));
  }
  const [nError, setNError] = useState<string | null>(null);
  const [nNotice, setNNotice] = useState<string | null>(null);
  const [pickerNotice, setPickerNotice] = useState<string | null>(null);
  const selectTabRef = useRef<HTMLButtonElement>(null);

  const audit = useMemo(() => {
    if (opponent.status !== 'ready') return null;
    return runSimTechAudit({ ctx, unitById, techById, buildingById, state, opponent, requestedN: nValue });
  }, [ctx, unitById, techById, buildingById, state, opponent, nValue]);

  const commitN = (raw: string) => {
    const trimmed = raw.trim();
    if (!/^-?\d+$/.test(trimmed)) {
      setNError('请输入 1 至 120 的整数。');
      setNNotice(null);
      return;
    }
    const num = Number(trimmed);
    if (!Number.isSafeInteger(num)) {
      setNError('请输入 1 至 120 的整数。');
      setNNotice(null);
      return;
    }
    const clamped = Math.max(1, Math.min(120, num));
    setNError(null);
    onChangeNValue(clamped);
    setNText(String(clamped));
    setNNotice(clamped !== num ? `已按范围调整为 ${clamped} 名。` : null);
  };

  const handleSelectOpp = (oppParam: string, notice?: string) => {
    setPickerNotice(notice ?? null);
    onSelectOpp(oppParam, notice);
  };

  const handleClearOpp = () => {
    setPickerNotice(null);
    onClearOpp();
    requestAnimationFrame(() => selectTabRef.current?.focus());
  };

  const myCivZh = civByEn(state.civ)?.zh ?? state.civ;
  const oppCivZh = opponent.status === 'ready' ? (civByEn(opponent.spec.civ)?.zh ?? opponent.spec.civ) : '';
  const oppAgeLabel = opponent.status === 'ready' ? (AGE_ZH[opponent.spec.age] ?? '') : '';
  const oppTechLabel = opponent.status === 'ready'
    ? opponent.spec.techs === 'f' || opponent.spec.techs === 'c'
      ? '满科'
      : opponent.selectedTechIds.length === 0
        ? '未点科技'
        : `已点 ${opponent.selectedTechIds.length} 项`
    : '';
  const myTechLabel = state.sel.size === 0 ? '未点科技' : `已点 ${state.sel.size} 项`;
  const pairAdjusted = Boolean(audit && audit.myTrainCount > 1 && audit.effectiveN !== nValue);
  const nInvalid = Boolean(nError);
  const oppHpRounded = opponent.status === 'ready' ? Math.round(opponent.stats.hp * 10) / 10 : 0;
  // 按四桶当前渲染顺序定位首个实际可补兵项；无补兵链接但有等值读数时兜底至首个等值行（issue 2694）。
  const orderedRows = audit ? BUCKET_META.flatMap((meta) => audit.buckets[meta.key]) : [];
  const noticeTechId = audit
    ? (orderedRows.find((r) => hasExtra2dLink(r, nInvalid))?.tech.id ??
        orderedRows.find((r) => hasBudgetEquiv(r, nInvalid))?.tech.id ??
        null)
    : null;
  const rowMatchup: AuditRowMatchup | null =
    audit && opponent.status === 'ready'
      ? { myCivZh, myUnitZh: audit.myUnit.zh, oppCivZh, oppUnitZh: opponent.resolved.unit.zh, oppHp: oppHpRounded }
      : null;

  const errorCopy = opponent.status === 'error'
    ? opponent.code === 'untrainable'
      ? { title: '当前文明无法训练这个单位', desc: '请更换对手文明或单位。' }
      : opponent.code === 'age-too-low'
        ? { title: `这个时代还不能训练${opponent.unit?.zh ?? '该单位'}`, desc: `请改选${AGE_ZH[opponent.earliestAge ?? 2] ?? ''}，或重新选择对手。` }
        : opponent.code === 'invalid-techs'
          ? { title: '对手科技与单位、文明或时代不符', desc: '保留我方方案，请改用当前时代满科或清除无效对手。' }
          : { title: '无法识别链接中的对手', desc: '保留我方方案，请重选或清除对手。' }
    : null;

  return (
    <section id="sim-tech-audit" aria-labelledby="sim-tech-audit-heading" data-testid="sim-tech-audit">
      <div className="sta-head">
        <div className="sta-title-wrap">
          <Icon name="heart-pulse" className="ic sta-title-ic" />
          <h3 ref={headingRef} id="sim-tech-audit-heading" tabIndex={-1} className="sta-heading">
            对手科技体检
          </h3>
        </div>
        {(opponent.status === 'ready' || opponent.status === 'error') && (
          <button type="button" className="sta-btn" onClick={handleClearOpp}>
            <Icon name="x" />
            清除对手
          </button>
        )}
      </div>

      {opponent.status === 'empty' && (
        <p className="sta-intro">选一名对手，看看哪项科技能让你少打一下或多扛一下。也可以省下研费，换算能多造多少兵。</p>
      )}

      {entryNotice && opponent.status === 'ready' && (
        <div className="sta-alert is-info" role="status">
          <div className="sta-alert-copy">
            <Icon name="info" className="ic" />
            <span>{entryNotice}</span>
          </div>
        </div>
      )}

      {pickerNotice && (
        <div className="sta-alert is-info" role="status">
          <div className="sta-alert-copy">
            <Icon name="info" className="ic" />
            <span>{pickerNotice}</span>
          </div>
        </div>
      )}

      <SimTechAuditPicker
        myAge={state.age}
        unitList={unitList}
        unitById={unitById}
        techById={techById}
        fam={fam}
        opponent={opponent}
        activeOppParam={activeOppParam}
        onSelectOpp={handleSelectOpp}
        focusSelectRef={selectTabRef}
      />

      {opponent.status === 'error' && errorCopy && (
        <div className="sta-alert is-bad" role="alert" data-t="sta-opp-error">
          <div className="sta-alert-copy">
            <Icon name="circle-alert" className="ic" />
            <div>
              <strong>{errorCopy.title}</strong>
              <p className="sta-note">{errorCopy.desc}</p>
            </div>
          </div>
          <div className="sta-alert-actions">
            {opponent.code === 'age-too-low' && opponent.unit && opponent.civ && opponent.earliestAge && (
              <button
                type="button"
                className="sta-btn is-primary"
                onClick={() => {
                  const parsed = activeOppParam ? parseAuditOppToken(activeOppParam) : null;
                  const keptTechs = parsed?.ok
                    ? Array.isArray(parsed.spec.techs)
                      ? parsed.spec.techs
                      : parsed.spec.techs === 'f' && opponent.earliestAge! < 4
                        ? 'c'
                        : parsed.spec.techs
                    : [];
                  handleSelectOpp(
                    formatAuditOppSpec({ uid: opponent.unit!.id, civ: opponent.civ!, age: opponent.earliestAge! as 1 | 2 | 3 | 4, techs: keptTechs }),
                    Array.isArray(keptTechs) && keptTechs.length > 0 ? '已切换时代并保留原自选科技。' : undefined,
                  );
                }}
              >
                改为{AGE_ZH[opponent.earliestAge]}
              </button>
            )}
            {opponent.code === 'invalid-techs' && opponent.unit && opponent.civ && opponent.age && (
              <button
                type="button"
                className="sta-btn is-primary"
                onClick={() => handleSelectOpp(`${opponent.unit!.id}.${opponent.civ!}.${opponent.age!}.c`, '已改用当前时代满科。')}
              >
                改用当前时代满科
              </button>
            )}
            <button type="button" className="sta-btn" onClick={handleClearOpp}>
              清除无效对手
            </button>
          </div>
        </div>
      )}

      {audit && opponent.status === 'ready' && rowMatchup && (
        <>
          <div className="sta-summary-grid" data-t="sta-summary">
            <div className="sta-side-card">
              <div className="sta-side-head">
                <UnitIcon u={audit.myUnit} />
                <div>
                  <div className="sta-side-title">我方 · {myCivZh}{audit.myUnit.zh}</div>
                  <div className="sta-side-sub">{AGE_ZH[audit.myAge]} · {myTechLabel}</div>
                </div>
              </div>
              <div className="sta-side-stats">
                <span>生命 <strong className="num nw">{Math.round(audit.myStats.hp * 10) / 10}</strong></span>
                <span>攻击 <strong className="num nw">{Math.round(audit.myStats.atk * 10) / 10}</strong></span>
                <span>近防 <strong className="num nw">{audit.myStats.ma}</strong></span>
                <span>远防 <strong className="num nw">{audit.myStats.pa}</strong></span>
                <span>单价 <strong className="num nw">{audit.myUnitTotalCost}</strong>{audit.myIsCostEstimate ? '（估算）' : ''}</span>
              </div>
              {audit.myIsSubform && (
                <p className="sta-note">按原单位造价折算（原单位：{audit.myOwner.zh}）。</p>
              )}
              {audit.myTrainCount > 1 && (
                <p className="sta-note">按对训练，每对 <span className="num nw">{audit.myUnitTotalCost} 资源</span>。</p>
              )}
            </div>

            <div className="sta-side-card">
              <div className="sta-side-head">
                <UnitIcon u={opponent.resolved.unit} />
                <div>
                  <div className="sta-side-title">对手 · {oppCivZh}{opponent.resolved.unit.zh}</div>
                  <div className="sta-side-sub">{oppAgeLabel} · {oppTechLabel}</div>
                </div>
              </div>
              <div className="sta-side-stats">
                <span>生命 <strong className="num nw">{Math.round(opponent.stats.hp * 10) / 10}</strong></span>
                <span>攻击 <strong className="num nw">{Math.round(opponent.stats.atk * 10) / 10}</strong></span>
                <span>近防 <strong className="num nw">{opponent.stats.ma}</strong></span>
                <span>远防 <strong className="num nw">{opponent.stats.pa}</strong></span>
                <span>单价 <strong className="num nw">{opponent.unitTotalCost}</strong>{opponent.isCostEstimate ? '（估算）' : ''}</span>
              </div>
              {opponent.resolved.isSubform && (
                <p className="sta-note">按原单位造价折算（原单位：{opponent.resolved.owner.zh}）。</p>
              )}
              {opponent.trainCount > 1 && (
                <p className="sta-note">按对训练，每对 <span className="num nw">{opponent.unitTotalCost} 资源</span>。</p>
              )}
            </div>
          </div>

          <div className="sta-budget-bar">
            <label className="sta-label" htmlFor="sta-base-n">验真基准兵力</label>
            <div className="sta-seg" role="group" aria-label="快捷兵力">
              {[10, 20, 30].map((val) => (
                <button
                  key={val}
                  type="button"
                  className="sta-btn"
                  aria-pressed={nValue === val && !nError}
                  onClick={() => { onChangeNValue(val); setNText(String(val)); setNError(null); setNNotice(null); }}
                >
                  <span className="num nw">{val}</span>
                </button>
              ))}
            </div>
            <input
              id="sta-base-n"
              className="sta-input sta-input-n"
              type="text"
              inputMode="numeric"
              value={nText}
              aria-invalid={nError ? true : undefined}
              aria-describedby={nError ? 'sta-n-error' : undefined}
              onChange={(e) => setNText(e.target.value)}
              onBlur={() => commitN(nText)}
              onKeyDown={(e) => { if (e.key === 'Enter') commitN(nText); }}
            />
            <p className="sta-budget-note">
              总预算为我方训练费加一次研费。两局对手人数相同，每方最多 <span className="num nw">120 名</span>。
            </p>
          </div>

          {nError && (
            <div id="sta-n-error" className="sta-alert is-bad" role="alert">
              <span className="sta-alert-copy"><Icon name="circle-alert" className="ic" />{nError}</span>
              <button type="button" className="sta-btn" onClick={() => { onChangeNValue(20); setNText('20'); setNError(null); setNNotice(null); }}>
                恢复 20 名
              </button>
            </div>
          )}
          {nNotice && <p className="sta-note" role="status">{nNotice}</p>}
          {pairAdjusted && !nError && (
            <p className="sta-note" role="status">按整对训练，已调整为 <span className="num nw">{audit.effectiveN} 名</span>。</p>
          )}

          {audit.bothNoAttack ? (
            <div className="sta-alert is-warn" role="status">
              <div className="sta-alert-copy">
                <Icon name="circle-alert" className="ic" />
                <span><strong>双方都无法攻击</strong>：当前对位不适用。请选择能攻击的单位。</span>
              </div>
            </div>
          ) : (
            <>
              {!audit.myCanAttack && <p className="sta-note" role="status">我方无法攻击，只比较承伤。</p>}
              {!audit.oppCanAttack && <p className="sta-note" role="status">对手无法攻击，只比较击杀。</p>}

              <div className="sta-bucket-chips" role="status" aria-live="polite" aria-atomic="true" data-t="sta-status">
                <span className="sr-only">
                  {myCivZh}{audit.myUnit.zh}对{oppCivZh}{opponent.resolved.unit.zh}，
                  攻防跨档 {audit.buckets.upgrade.length} 项，
                  建议缓点 {audit.buckets.trap.length} 项，
                  非 HTK 收益 {audit.buckets.other.length} 项，
                  特殊或未建模 {audit.buckets.special.length} 项。
                </span>
                {BUCKET_META.map((b) => (
                  <span key={b.key} className={`sta-chip is-${b.key}`}>
                    {b.title} <span className="num nw">{audit.buckets[b.key].length}</span>
                  </span>
                ))}
              </div>

              {audit.totalCandidateCount === 0 ? (
                <div className="sta-alert is-info" role="status">
                  <span className="sta-alert-copy"><Icon name="info" className="ic" />当前时代没有待研究的科技。可切换时代或取消部分已选科技。</span>
                </div>
              ) : audit.directRows.length === 0 ? (
                <div className="sta-alert is-info" role="status">
                  <span className="sta-alert-copy"><Icon name="info" className="ic" />没有可直接研究的科技。可查看前置要求，或回到上方调整已选科技。</span>
                </div>
              ) : (
                BUCKET_META.map((meta) => {
                  const rows = audit.buckets[meta.key];
                  if (!rows.length) return null;
                  return (
                    <section key={meta.key} className="sta-bucket" aria-labelledby={`sta-b-${meta.key}`}>
                      <div className="sta-bucket-head">
                        <h4 id={`sta-b-${meta.key}`} className="sta-bucket-title">{meta.title}</h4>
                        <p className="sta-bucket-desc">{meta.desc}</p>
                      </div>
                      <div className="sta-rows">
                        {rows.map((row) => (
                          <SimTechAuditRow
                            key={row.tech.id}
                            row={row}
                            matchup={rowMatchup}
                            myRanged={audit.myStats.rng > 1}
                            oppRanged={opponent.stats.rng > 1}
                            nInvalid={nInvalid}
                            showBudgetNotice={noticeTechId === row.tech.id}
                            budgetNoticeId={BUDGET_NOTICE_ID}
                          />
                        ))}
                      </div>
                    </section>
                  );
                })
              )}

              {audit.prereqRows.length > 0 && (
                <details className="ds-disclosure" data-t="sta-prereq-disclosure">
                  <summary>
                    <span className="ds-disclosure-lead">
                      <span className="ds-disclosure-title">需先点前置科技</span>
                    </span>
                    <span className="ds-disclosure-end">
                      <span className="sta-badge is-special num nw">{audit.prereqRows.length} 项</span>
                      <Icon name="chevron-down" className="ic ds-disclosure-chevron" />
                    </span>
                  </summary>
                  <div className="sta-prereq-list">
                    {audit.prereqRows.map((row) => (
                      <SimTechAuditPrereqRow key={row.tech.id} row={row} myRanged={audit.myStats.rng > 1} oppRanged={opponent.stats.rng > 1} />
                    ))}
                  </div>
                </details>
              )}

              <p className="sta-disclosure-note">
                全中指每击都命中，期望出手计入命中率。交换比只看全命中次数的相对变化。2D 单局仅供参考。
              </p>
            </>
          )}
        </>
      )}
    </section>
  );
}
