import type { Core } from '../../../data';
import type { Res } from '../../../domain/buildSim';
import { CostView, StatIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import type { CustomBuildDraft } from './customBuildCodec';
import { pureTrainingVillagersCeil, type previewSteadyState } from './plannerAdapter';

const RES_ZH: Record<Res, string> = { food: '食物', wood: '木材', gold: '黄金', stone: '石料' };
const RES_SHORT: Record<Res, string> = { food: '食', wood: '木', gold: '金', stone: '石' };
const RES_ICON: Record<Res, string> = { food: 'food', wood: 'wood', gold: 'gold', stone: 'stone' };
const fmt = (n: number) => String(Math.round(n));
type Preview = ReturnType<typeof previewSteadyState>;

/** 右侧吸顶落地稳态分民参考卡。 */
export function SteadyStateCard({
  draft,
  preview,
  core,
  dirty,
  solving,
  onGenerate,
  hasResult,
}: {
  draft: CustomBuildDraft;
  preview: Preview;
  core: Core;
  dirty: boolean;
  solving: boolean;
  hasResult: boolean;
  onGenerate: () => void;
}) {
  const steady = preview.ok ? preview.steady : null;
  const pureVils = steady ? pureTrainingVillagersCeil(steady) : null;
  const maintWoodPerMin = steady ? steady.houseMaintenancePerMin.wood + steady.farmReseedMaintenancePerMin.wood : 0;
  const maintWoodDelta = steady && pureVils ? Math.max(0, steady.requiredVillagersCeil.wood - pureVils.wood) : 0;
  const totalBuildings = draft.buildings.reduce((s, x) => s + x.count, 0);
  return (
    <aside className="cbo-steady" aria-labelledby="cbo-steady-title">
      <div className="cbo-steady-head">
        <h3 id="cbo-steady-title">落地稳态分民参考</h3>
        {steady && <span className="cbo-pill num nw">共 {steady.requiredTotalVillagers} 人</span>}
      </div>
      {!steady && (
        <p className="cbo-inline-error">
          {(preview as { errors?: string[] }).errors?.[0] ?? '当前目标暂无法估算，请调整配置。'}
        </p>
      )}
      {steady && pureVils && (
        <>
          <div className="cbo-res-grid">
            {(['food', 'wood', 'gold', 'stone'] as Res[]).map((res) => (
              <div className={`cbo-res is-${res}`} key={res}>
                <span className="cbo-res-name">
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
          <dl className="cbo-steady-lines">
            <div>
              <dt>
                纯训练基准（<span className="num nw">{draft.dist} 格</span> / <span className="num nw">田 2 格</span>）
              </dt>
              <dd className="num nw">
                {(['food', 'wood', 'gold', 'stone'] as Res[]).map((r) => `${pureVils[r]}${RES_SHORT[r]}`).join(' ')}
              </dd>
            </div>
            <div>
              <dt>房屋与续田维护增量</dt>
              <dd>
                {draft.maintenance ? (
                  <>
                    木材 <span className="num nw">+{fmt(maintWoodPerMin)}/分</span>
                    {maintWoodDelta > 0 && (
                      <>
                        （<span className="num nw">+{maintWoodDelta} 木民</span>）
                      </>
                    )}
                  </>
                ) : (
                  '已关闭维护估算，与持续生产页同参一致'
                )}
              </dd>
            </div>
            <div>
              <dt>落地一次性建筑</dt>
              <dd>
                {totalBuildings === 0
                  ? '无额外一次性建筑'
                  : draft.buildings.map((row) => {
                      const b = core.buildingById[row.buildingId]!;
                      return (
                        <span key={row.buildingId} className="cbo-one-build">
                          {b.zh} <span className="num nw">×{row.count}</span>（<CostView c={b.cost} />）
                        </span>
                      );
                    })}
              </dd>
            </div>
          </dl>
          <p className="note">稳态不含一次性拍建筑资源；关闭维护开关时与持续生产页同参口径一致。</p>
        </>
      )}
      {dirty && (
        <p className="cbo-dirty" role="status">
          目标已变更，点击重新生成刷新时间线。
        </p>
      )}
      <button type="button" className="cbo-generate" disabled={solving || !steady} onClick={onGenerate}>
        <Icon name={solving ? 'refresh-cw' : 'play'} />
        {solving ? '正在实算…' : hasResult ? '重新生成方案' : '生成开局方案'}
      </button>
    </aside>
  );
}
