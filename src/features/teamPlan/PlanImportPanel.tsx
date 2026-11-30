import { civByEn } from '../../data';
import type { ProductionContext } from '../../domain/production';
import { POSITION_NAMES, TASK_NAMES, TASK_STATUS_NAMES, planTaskStatus, type PlanAge, type TaskKind, type TeamPlan } from '../../domain/teamPlan';
import type { TeamPlanImportPreview } from '../../domain/teamPlanImport';
import type { TeamPlanEntryState } from '../../domain/teamTransfer';
import type { TeamPlanNoticeState } from '../../shared/utils/teamPlanEntryState';
import { AGE_NAMES } from './teamPlanLabels';

const civilization = (civ: string) => civByEn(civ)?.zh ?? (civ || '未选择');
const title = (plan: TeamPlan) => `「${plan.title || '未命名计划'}」`;
function taskOutcome(plan: TeamPlan, age: PlanAge, kind: TaskKind) {
  const task = plan.phases.find((p) => p.age === age)?.tasks.find((t) => t.kind === kind);
  if (!task) return '';
  return `${AGE_NAMES[age]}阶段「${TASK_NAMES[kind]}」${task.owners.length ? `仍由 ${task.owners.map((o) => o.toUpperCase()).join('、')} 承担` : TASK_STATUS_NAMES[planTaskStatus(task)]}。${task.note ? `任务备注「${task.note}」已保留。` : ''}`;
}
export function planNoticeText(plan: TeamPlan, notice: TeamPlanNoticeState) {
  switch (notice.kind) {
    case 'kept':
      return `已保留原草稿。继续编辑${title(plan)}。`;
    case 'reverted':
      return `已恢复导入前的计划。${title(plan)}的原玩家、出兵与任务认领已恢复。`;
    case 'same-resolved':
      return '当前分工草稿已使用这组文明，已直接恢复原草稿。';
    case 'imported':
      return `已使用这组文明。${title(plan)}的地图与三阶段约定已保留。${notice.removedPlayers.map((p) => `已移除 ${p.id.toUpperCase()}（${civilization(p.civ)}）。`).join('')}${notice.affectedTasks.map((t) => taskOutcome(plan, t.age, t.kind)).join('')}浏览器后退一步可恢复导入前的计划。`;
  }
}
export function PlanImportPanel({
  plan,
  entry,
  preview,
  ctx,
  confirm,
  cancel,
}: {
  plan: TeamPlan;
  entry: Extract<TeamPlanEntryState, { kind: 'pending' }>;
  preview: TeamPlanImportPreview;
  ctx: ProductionContext | null;
  confirm: () => void;
  cancel: () => void;
}) {
  const blocked = preview.blocked.length > 0;
  const claims = (id: string) =>
    plan.phases.flatMap((p) => p.tasks.filter((t) => t.owners.some((o) => o === id)).map((t) => `${AGE_NAMES[p.age]}「${TASK_NAMES[t.kind]}」`)).join('、');
  return (
    <section className="tp-import" aria-labelledby="tp-import-heading" data-testid="team-plan-import-confirm">
      <p>来自{entry.source === 'team-fit' ? '文明搭配' : '团队加成'}</p>
      <h2 tabIndex={-1} id="tp-import-heading">
        {blocked ? '暂时无法新增玩家' : '要把这组文明用于当前计划吗？'}
      </h2>
      <div role="status" aria-live="polite">
        <p>
          将导入：
          {entry.roster.map((civ, i) => (
            <span key={i} className="nw">
              P{i + 1} {civilization(civ)}　
            </span>
          ))}
        </p>
        <div className="tp-import-columns">
          <div>
            <h3>原计划保留</h3>
            <ul>
              <li>
                计划{title(plan)}、{plan.map.name || '未填写地图'}
                {plan.map.conditions && `（${plan.map.conditions}）`}、当前{AGE_NAMES[plan.activeAge]}阶段。
              </li>
              <li>
                三阶段的支援、会合、撤退约定。
                {plan.phases
                  .map((p) => [p.supportTrigger, p.rally, p.retreat, p.notApplicable].filter(Boolean).join('；'))
                  .filter(Boolean)
                  .join('。')}
              </li>
              {preview.slots
                .filter((s) => s.kind === 'unchanged')
                .map((s) => {
                  const details = plan.phases.flatMap((p) => {
                    const r = p.players.find((row) => row.playerId === s.playerId);
                    return [r?.main, r?.secondary].flatMap((f) =>
                      f ? [`${AGE_NAMES[p.age]}${ctx?.core.unitById[f.unitId]?.zh ?? '出兵'}、${ctx?.core.buildingById[f.buildingId]?.zh ?? '生产建筑'}`] : [],
                    );
                  });
                  return (
                    <li key={s.playerId}>
                      {s.playerId.toUpperCase()} {s.name}（{civilization(s.toCiv)}）保留三阶段出兵、前置确认、自报与认领。
                      {[...details, claims(s.playerId)].filter(Boolean).join('、')}
                    </li>
                  );
                })}
            </ul>
          </div>
          <div>
            <h3>确认后变动</h3>
            <ul>
              {preview.slots
                .filter((s) => s.kind !== 'unchanged')
                .map((s) => (
                  <li key={s.playerId}>
                    {s.kind === 'added'
                      ? `新增 ${s.playerId.toUpperCase()} ${civilization(s.toCiv)}。独立玩家，出兵、前置确认和任务认领留空。`
                      : `${s.playerId.toUpperCase()} ${s.name}：${civilization(s.fromCiv)} → ${civilization(s.toCiv)}。保留称呼、${POSITION_NAMES[plan.players[s.slot - 1]!.position]}与${claims(s.playerId) || '原任务'}认领。清空三阶段主副兵种、建筑与升级确认、兵力自报及备注。`}
                  </li>
                ))}
              {preview.removedPlayers.map((p) => (
                <li key={p.id}>
                  移除 {p.id.toUpperCase()} {p.name}（{civilization(p.civ)}）及其三阶段出兵。
                </li>
              ))}
              {preview.affectedTasks.map((t) => (
                <li key={`${t.age}-${t.kind}`}>
                  解除 {t.removedOwners.map((o) => o.toUpperCase()).join('、')} 的认领。{preview.merged && taskOutcome(preview.merged, t.age, t.kind)}
                </li>
              ))}
              {preview.exampleCleared && <li>解除范例标记。导入后作为自己的分工计划继续编辑。</li>}
            </ul>
          </div>
        </div>
        {blocked && (
          <ul id="tp-blocked">
            {preview.blocked.map((t) => (
              <li key={`${t.age}-${t.kind}-${t.owner}`}>
                {AGE_NAMES[t.age]}阶段「{TASK_NAMES[t.kind]}」仍由已移除的 {t.owner.toUpperCase()} 认领。请先在原计划取消该认领，再带入这组文明。
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="tp-actions">
        <button className="btn" disabled={!preview.merged} aria-describedby={blocked ? 'tp-blocked' : undefined} onClick={confirm}>
          使用这组文明
        </button>
        <button className="btn" onClick={cancel}>
          取消 / 保留原草稿
        </button>
      </div>
    </section>
  );
}
