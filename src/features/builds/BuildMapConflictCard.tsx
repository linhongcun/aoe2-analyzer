/**
 * 无水体地图与水体依赖模板冲突阻断卡与双一键纠偏（issue 1868）。
 * 严格阻断误导性渔船时间线与分享卡，提供无死路一键恢复出口（热区 >= 44px）。
 */
import type { WaterDependencyCheck } from '../../domain/buildMapEnv';
import { Icon } from '../../shared/ui/Icon';
import './buildMapEnv.css';

export interface BuildMapConflictCardProps {
  readonly orderNameZh: string;
  readonly mapName: string;
  readonly isOpenMap?: boolean;
  readonly waterCheck: WaterDependencyCheck;
  readonly onSwitchToGeneric: () => void;
  readonly onSwitchToFastCastle: () => void;
}

export function BuildMapConflictCard({
  orderNameZh,
  mapName,
  isOpenMap = false,
  waterCheck,
  onSwitchToGeneric,
  onSwitchToFastCastle,
}: BuildMapConflictCardProps) {
  const rulesText = waterCheck.labelsZh.join(' · ') || '水体资源与船坞动作';
  return (
    <section className="bo-conflict-card" role="alert" aria-labelledby="bo-conflict-title" data-testid="build-map-conflict-card">
      <div className="bo-conflict-head">
        <Icon name="circle-alert" />
        <h2 id="bo-conflict-title">
          当前模板依赖水体，{mapName} <span className="num nw">1v1</span> 无法执行
        </h2>
      </div>
      <p className="bo-conflict-body">
        「{orderNameZh}」包含{waterCheck.labelsZh.join('、') || '船坞与渔船'}步骤；{mapName} <span className="num nw">1v1</span> 物理模型为
        {isOpenMap ? '开放无水体陆图' : '封闭无水体陆图'}，继续模拟会产生误导性的渔船食物收入与到达时间，已暂停输出时间线与分享卡。
      </p>
      <div className="bo-conflict-pills">
        <span className="bo-map-pill is-bad nw">命中规则：{rulesText}</span>
        <span className="bo-map-pill nw">当前环境：{mapName} 1v1（无水体）</span>
        <span className="bo-map-pill is-warn nw">分享卡已禁用（防产出误导图）</span>
      </div>
      <div className="bo-conflict-actions">
        <button type="button" className="bo-conflict-btn is-primary" onClick={onSwitchToGeneric}>
          切回通用标准陆图并载入
        </button>
        <button type="button" className="bo-conflict-btn is-secondary" onClick={onSwitchToFastCastle}>
          改用{mapName}速城暴经济场景
        </button>
      </div>
    </section>
  );
}
