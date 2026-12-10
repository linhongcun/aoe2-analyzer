import type { Core } from '../../../data';
import type { Res } from '../../../domain/buildSim';
import { StatIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import type { CustomBuildDraft } from './customBuildCodec';
import type { previewSteadyState } from './plannerAdapter';

const RES_ZH: Record<Res, string> = { food: '食物', wood: '木材', gold: '黄金', stone: '石料' };
const RES_ICON: Record<Res, string> = { food: 'food', wood: 'wood', gold: 'gold', stone: 'stone' };
const fmt = (n: number) => String(Math.round(n));
type Preview = ReturnType<typeof previewSteadyState>;

/** 右侧吸顶精简落地分民参考卡（食/木/金/石 4 格 + 建筑简注 + 主生成 CTA，issue 2004）。 */
export function SteadyStateCard({
  draft,
  preview,
  core,
  dirty,
  solving,
  hasInvalidHorizon = false,
  onGenerate,
  hasResult,
}: {
  draft: CustomBuildDraft;
  preview: Preview;
  core: Core;
  dirty: boolean;
  solving: boolean;
  hasInvalidHorizon?: boolean;
  hasResult: boolean;
  onGenerate: () => void;
}) {
  const steady = preview.ok ? preview.steady : null;
  const maintWoodPerMin = steady ? steady.houseMaintenancePerMin.wood + steady.farmReseedMaintenancePerMin.wood : 0;
  const totalBuildings = draft.buildings.reduce((s, x) => s + x.count, 0);
  const generateDescribedBy = [!steady ? 'cbo-steady-preview-err' : '', hasInvalidHorizon ? 'cbo-steady-horizon-err' : '']
    .filter(Boolean)
    .join(' ') || undefined;

  return (
    <aside className="cbo-steady" aria-labelledby="cbo-steady-title">
      <div className="cbo-steady-head ds-row-wrap-between">
        <h3 id="cbo-steady-title">落地分民参考</h3>
        {steady && <span className="sbx-pill num nw">共 {steady.requiredTotalVillagers} 人</span>}
      </div>
      {!steady && (
        <p id="cbo-steady-preview-err" className="cbo-inline-error">
          {(preview as { errors?: string[] }).errors?.[0] ?? '当前目标暂无法估算，请调整配置。'}
        </p>
      )}
      {steady && (
        <>
          <div className="cbo-res-grid ds-grid-2">
            {(['food', 'wood', 'gold', 'stone'] as Res[]).map((res) => (
              <div className={`ds-inset cbo-res is-${res}`} key={res}>
                <span className="cbo-res-name ds-inline-sm ds-muted-xs">
                  <StatIcon k={RES_ICON[res]} t={RES_ZH[res]} /> {RES_ZH[res]}
                </span>
                <strong className="num nw">{steady.requiredVillagersCeil[res]} 人</strong>
                <span className="num nw cbo-res-rate">
                  {res === 'wood' && draft.maintenance
                    ? `${fmt(steady.trainingSpendPerMin.wood)}+${fmt(maintWoodPerMin)}/分`
                    : `${fmt(steady.totalSpendPerMin[res])}/分`}
                </span>
              </div>
            ))}
          </div>
          <p className="cbo-steady-bld ds-muted-xs">
            {totalBuildings === 0 ? (
              '落地建筑：无额外建筑'
            ) : (
              <>
                落地建筑：
                {draft.buildings.map((row, idx) => (
                  <span key={row.buildingId}>
                    {idx > 0 ? ' · ' : ''}
                    {core.buildingById[row.buildingId]?.zh ?? `建筑 ${row.buildingId}`}{' '}
                    <span className="num nw">×{row.count}</span>
                  </span>
                ))}
              </>
            )}
          </p>
        </>
      )}
      {dirty && (
        <p className="cbo-dirty" role="status">
          <Icon name="clock" />
          <span>条件已变更，下方旧结果已过期；点击重新生成刷新方案与导出链接。</span>
        </p>
      )}
      {hasInvalidHorizon && (
        <p id="cbo-steady-horizon-err" className="cbo-inline-error">
          推演观察终点参数有误，请先在高级设置中修正或收起高级设置。
        </p>
      )}
      <button
        type="button"
        className="cbo-generate"
        disabled={solving || !steady || hasInvalidHorizon}
        aria-describedby={generateDescribedBy}
        onClick={onGenerate}
      >
        <Icon name={solving ? 'refresh-cw' : 'play'} />
        {solving ? '正在实算…' : hasResult ? '重新生成方案' : '生成开局方案'}
      </button>
    </aside>
  );
}
