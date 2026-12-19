import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { civByEn } from '../../../data';
import { fighterCanAttack } from '../../../domain/duel';
import { decodeDuelRelics } from '../../../domain/duelParams';
import { fmtSide, parseUpgradeSide } from '../../../domain/duelState';
import { unitRelicBonus } from '../../../domain/effects';
import { formatHp } from '../../../domain/hpFormat';
import type { SimContext } from '../../../domain/simulator';
import type { Tech, Unit } from '../../../domain/types';
import { resolveUnitOrFormFromMap } from '../../../domain/unitForm';
import { upgradeCombatAvailable, upgradeComparison, upgradePlan, type UpgradeSide } from '../../../domain/upgradeComparison';
import { CostView, TechLink } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { useShareLink } from '../../../shared/ui/useShareLink';
import { DATA_SOURCES, versionLabel } from '../../../shared/utils/dataInfo';
import '../duel-extras.css';

const fmt = (n: number | null) => (n === null || !Number.isFinite(n) ? '—' : String(Number(n.toFixed(3))));
const showHp = (key: string, n: number | null) => ((key === 'a-hp' || key === 'remaining') && n !== null && Number.isFinite(n) ? formatHp(n) : fmt(n));
const MODEL = '1v1 近似模型：首击同时发生，常规远程按命中率取期望（目录准确度 0% 的特殊远程按每击命中主目标估算）；未模拟移速、射程、弹道、走位、地形和特殊能力的实战价值。结果不变不代表科技无用。';
const COST_NOTE = '基础研究费用：文明科研折扣、免费科技、返金与研究速度加成未计入；研究时长为逐项合计，不模拟并行研究。';
const AGE_LABELS = ['', '黑暗时代', '封建时代', '城堡时代', '帝王时代'] as const;
const STAT_ROWS = [['hp', '生命值'], ['atk', '攻击'], ['ma', '近战护甲'], ['pa', '穿刺护甲'], ['rof', '攻击间隔'], ['acc', '命中率'], ['rng', '射程（未模拟）'], ['spd', '移速（未模拟）']] as const;
const DIR_ROWS = [['dmg', '每击伤害'], ['expDmg', '期望每击'], ['hits', '击杀次数'], ['time', '击杀用时'], ['dps', 'DPS']] as const;

type Plan = Extract<ReturnType<typeof upgradePlan>, { ok: true }>;

function SideSummary({ plan }: { plan: Plan }) {
  const base = `${civByEn(plan.spec.civ)?.zh ?? plan.spec.civ} · ${plan.u.zh} · ${AGE_LABELS[plan.spec.age]}`;
  return plan.spec.relics && plan.spec.relics > 0 ? <>{base} · 驻守 <span className="num nw">{plan.spec.relics} 件</span>圣物</> : <>{base}</>;
}

const techList = (items: Tech[], empty = '无') =>
  items.length ? <ul className="upgrade-tech-list ds-wrap">{items.map((t) => <li key={t.id}><TechLink t={t} /></li>)}</ul> : <p className="note">{empty}</p>;

function PlanCard({ label, plan, opponent, testId }: { label: string; plan: Plan; opponent: Plan; testId: string }) {
  const ra = plan.spec.relics && plan.spec.relics > 0 ? `&ra=${plan.spec.relics}` : '';
  const rb = opponent.spec.relics && opponent.spec.relics > 0 ? `&rb=${opponent.spec.relics}` : '';
  return (
    <section className="upgrade-plan ds-surface-2" data-t={testId} aria-label={label}>
      <h3 className="upgrade-subtitle">{label}</h3>
      <p><SideSummary plan={plan} /></p>
      <p className="note">完整科技（{plan.techs.length} 项）</p>
      {techList(plan.techs, '无科技')}
      <p>{plan.u.formOrigin ? '原单位训练费用（基础价）：' : '单位训练费用（基础价）：'}<CostView c={plan.u.formOrigin ? plan.u.formOrigin.ownerCost : plan.u.cost} /></p>
      <p className="note">数据版本：{versionLabel(DATA_SOURCES)}</p>
      <p className="note">{MODEL}</p>
      <Link className="ulink" to={`/duel?a=${fmtSide(plan.spec)}&b=${fmtSide(opponent.spec)}&m=1${ra}${rb}`}>打开{label}独立 PK</Link>
    </section>
  );
}

export function UpgradeComparison({
  ctx, byId, params, onSave, onClear, onNormalize, available,
}: {
  ctx: SimContext; byId: Record<number, Unit>; params: URLSearchParams;
  onSave: (a: UpgradeSide, b: UpgradeSide) => void; onClear: () => void; onNormalize: (values: Record<string, string>) => void; available: boolean;
}) {
  const { copy: copyLink, status, manualLink, statusProps } = useShareLink({
    stateKey: params.toString(),
    successMessage: '比较链接已复制。',
    failureMessage: '自动复制不可用，请选中下面的完整链接手动复制。',
  });
  const rawRelics = decodeDuelRelics(params);
  const relicBonusOf = (side: UpgradeSide) => {
    const u = resolveUnitOrFormFromMap(byId, side.uid)?.unit;
    return u ? unitRelicBonus(side.civ, u) : null;
  };
  const attachRelics = (side: UpgradeSide | null, count: number): UpgradeSide | null => {
    if (!side || count <= 0) return side;
    const rb = relicBonusOf(side);
    return rb ? { ...side, relics: Math.min(rb.maxRelics, count) } : side;
  };
  const attachSavedRelics = (side: UpgradeSide | null, key: 'baser' | 'fixedr'): UpgradeSide | null => {
    if (!side) return null;
    const rawAll = params.getAll(key);
    if (!rawAll.length) return side;
    if (rawAll.length > 1 || !/^[1-9]\d*$/.test(rawAll[0]!)) return null;
    const count = Number(rawAll[0]!);
    const rb = relicBonusOf(side);
    return rb && count <= rb.maxRelics ? { ...side, relics: count } : null;
  };

  const a = attachRelics(parseUpgradeSide(params.get('a')), rawRelics.a);
  const b = attachRelics(parseUpgradeSide(params.get('b')), rawRelics.b);
  const base = attachSavedRelics(parseUpgradeSide(params.get('base'), false), 'baser');
  const fixed = attachSavedRelics(parseUpgradeSide(params.get('fixed'), false), 'fixedr');
  const hasBase = ['base', 'fixed', 'basev', 'baser', 'fixedr'].some((k) => params.has(k));
  const one = params.get('m') === '1';
  const currentA = a ? upgradePlan(ctx, byId, a) : null;
  const currentB = b ? upgradePlan(ctx, byId, b) : null;
  const canSave = available && one && currentA?.ok && currentB?.ok;
  const result = hasBase && base && fixed && a && b && one && available && params.get('basev') === String(DATA_SOURCES.patch.build)
    ? upgradeComparison(ctx, byId, base, a, fixed, b)
    : null;
  const invalid = !available ? '双方必须选择该文明可用的单位。'
    : !one ? '升级比较仅支持 1v1；模式已改变，请重新保存基准。'
      : hasBase && params.get('basev') !== String(DATA_SOURCES.patch.build) ? '数据版本已改变或缺失，请重新保存基准。'
        : hasBase && (!base || !fixed || !a || !b) ? '比较链接包含非法或不完整配置，请重新保存基准。'
          : result && !result.ok ? result.reason
            : currentA && !currentA.ok ? currentA.reason
              : currentB && !currentB.ok ? currentB.reason
                : !a || !b ? '等待完整对局配置。' : '';

  const comparison = result?.ok ? result : null;
  const combatAvailable = comparison ? upgradeCombatAvailable(comparison) : false;
  const bothNoAttack = Boolean(comparison && comparison.beforeResult.outcome === 'both-no-attack' && comparison.currentResult.outcome === 'both-no-attack');
  const canonicalString = comparison
    ? JSON.stringify({ a: fmtSide(comparison.current.spec), b: fmtSide(comparison.opponent.spec), base: fmtSide(comparison.before.spec), fixed: fmtSide(comparison.opponent.spec) })
    : '';
  useEffect(() => {
    if (!canonicalString) return;
    const values = JSON.parse(canonicalString) as Record<string, string>;
    if (Object.entries(values).some(([k, v]) => params.get(k) !== v)) onNormalize(values);
  }, [canonicalString, params, onNormalize]);

  type Row = { key: string; label: string; before: number | null; after: number | null; unit?: string; unavailableLabel?: string };
  const rows: Row[] = comparison
    ? [
        ...STAT_ROWS.map(([key, label]) => {
          const isAtk = key === 'atk' || key === 'rof' || key === 'acc';
          const beforeCan = !isAtk || fighterCanAttack(comparison.before.F);
          const afterCan = !isAtk || fighterCanAttack(comparison.current.F);
          return { key: `a-${key}`, label: `A ${label}`, before: beforeCan ? comparison.before.S[key] : null, after: afterCan ? comparison.current.S[key] : null, unit: key === 'rof' ? '秒' : key === 'acc' ? '%' : '', unavailableLabel: isAtk && !beforeCan && !afterCan ? '无普通攻击' : undefined };
        }),
        ...(['ab', 'ba'] as const).flatMap((dir) => {
          const bDir = comparison.beforeResult[dir], aDir = comparison.currentResult[dir];
          const noAtk = !bDir.canAttack && !aDir.canAttack;
          return DIR_ROWS.map(([key, label]) => ({
            key: `${dir}-${key === 'expDmg' ? 'exp' : key}`, label: `${dir === 'ab' ? 'A 打 B' : 'B 打 A'} ${label}`,
            before: bDir.canAttack ? bDir[key] : null, after: aDir.canAttack ? aDir[key] : null,
            unit: key === 'time' ? '秒' : '', unavailableLabel: noAtk ? '无普通攻击' : undefined,
          }));
        }),
        { key: 'duration', label: '战斗时长', before: combatAvailable ? comparison.beforeResult.duration : null, after: combatAvailable ? comparison.currentResult.duration : null, unit: '秒', unavailableLabel: bothNoAttack ? '无普通攻击' : undefined },
        { key: 'remaining', label: '胜者剩余生命', before: combatAvailable ? comparison.beforeResult.remaining : null, after: combatAvailable ? comparison.currentResult.remaining : null, unavailableLabel: bothNoAttack ? '无普通攻击' : undefined },
      ]
    : [];
  const winner = (w: 'a' | 'b' | 'draw') => (w === 'draw' ? '平局' : `${w.toUpperCase()} 获胜`);

  return (
    <details className="upgrade-comparison posbox" data-t="upgrade-comparison" aria-label="升级前后对比" open={hasBase ? true : undefined}>
      <summary className="upgrade-summary">
        <h2 className="upgrade-title">升级前后对比</h2>
        <Icon name="chevron-down" className="ic upgrade-chevron" />
      </summary>
      <p className="note">保存当前 A 为升级前，固定 B；在上方 A 的科技详情选择方案。同一单位形态、文明、时代、本方常驻团队加成与圣物数，仅比较 1v1。</p>
      <div className="upgrade-actions ds-wrap">
        <button type="button" disabled={!canSave} onClick={() => canSave && currentA?.ok && currentB?.ok && onSave(currentA.spec, currentB.spec)}>{hasBase ? '重新保存基准' : '保存为升级前'}</button>
        {hasBase && <button type="button" onClick={onClear}>清除比较</button>}
        {comparison && <button type="button" onClick={() => copyLink(window.location.href)}>复制比较链接</button>}
      </div>
      {comparison && status && (
        <div className="upgrade-copy" data-t="upgrade-copy-status" {...statusProps}>
          <p className="note">{status}</p>
          {manualLink && <input aria-label="手动复制比较链接" readOnly value={manualLink} onFocus={(e) => e.target.select()} />}
        </div>
      )}
      {!comparison ? (
        <p role="status" data-t="upgrade-status" className={hasBase || invalid ? 'upgrade-invalid' : 'note'}>{invalid || '尚未保存基准。先设置本方科技，再保存为升级前。'}</p>
      ) : (
        <>
          <p className="note">固定 B：<SideSummary plan={comparison.opponent} />；科技：{comparison.opponent.techs.map((t) => t.zh).join('、') || '无'}；双方数量：1 / 1。</p>
          <div className="upgrade-plans ds-grid-2">
            <PlanCard label="升级前" plan={comparison.before} opponent={comparison.opponent} testId="upgrade-before" />
            <PlanCard label="当前方案" plan={comparison.current} opponent={comparison.opponent} testId="upgrade-current" />
          </div>
          <table className="stat upgrade-table">
            <thead><tr><th scope="col">指标</th><th scope="col">升级前</th><th scope="col">当前方案 / 变化</th></tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.key} data-metric={row.key}>
                  <th scope="row">{row.label}</th>
                  <td><span className="upgrade-number" data-t="upgrade-value">{showHp(row.key, row.before)}{row.before === null || !Number.isFinite(row.before) ? '' : row.unit}</span></td>
                  <td>
                    <span className="upgrade-number" data-t="upgrade-value">{showHp(row.key, row.after)}{row.after === null || !Number.isFinite(row.after) ? '' : row.unit}</span>
                    <small className="upgrade-delta">
                      {row.before === null || row.after === null || !Number.isFinite(row.before) || !Number.isFinite(row.after)
                        ? (row.unavailableLabel ?? '未模拟')
                        : row.after === row.before ? '不变' : `变化 ${row.after > row.before ? '+' : ''}${showHp(row.key, row.after - row.before)}${row.unit ?? ''}`}
                    </small>
                  </td>
                </tr>
              ))}
              <tr data-metric="winner">
                <th scope="row">胜负</th>
                <td><span data-t="upgrade-value">{combatAvailable ? winner(comparison.beforeResult.winner) : '—'}</span></td>
                <td>
                  <span data-t="upgrade-value">{combatAvailable ? winner(comparison.currentResult.winner) : '—'}</span>
                  <small className="upgrade-delta">{!combatAvailable ? (bothNoAttack ? '无普通攻击' : '未模拟') : comparison.beforeResult.winner === comparison.currentResult.winner ? '不变' : '胜负改变'}</small>
                </td>
              </tr>
            </tbody>
          </table>
          {!combatAvailable && <p className="note">双方无普通攻击、爆炸单位缺少攻击间隔或无法完成击杀，无法比较胜负、战斗时长与剩余生命；保留可计算的每击指标。</p>}
          {!comparison.added.length && !comparison.removed.length && <p className="note">尚无科技变化。</p>}
          <div className="upgrade-investment ds-grid-2">
            {([['upgrade-added', '新增科技', comparison.added], ['upgrade-prerequisites', '其中新增前置', comparison.addedPrerequisites], ['upgrade-removed', '取消科技（不退款）', comparison.removed]] as const).map(([tid, title, list]) => (
              <section key={tid} data-t={tid}><h3 className="upgrade-subtitle">{title}</h3>{techList(list)}</section>
            ))}
          </div>
          {comparison.removed.length > 0 && <p className="note">取消项仅用于方案比较，游戏中不能撤销已研究科技。</p>}
          <p data-t="upgrade-added-cost">新增研究基础费用：{comparison.added.length ? <CostView c={comparison.cost} /> : <span>0</span>}；<span className="upgrade-number">研究时长合计 {fmt(comparison.time)}秒</span></p>
          <p className="note">{COST_NOTE}</p>
          <p className="note">{MODEL}</p>
        </>
      )}
    </details>
  );
}
