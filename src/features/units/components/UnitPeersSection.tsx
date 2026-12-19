/** 单位详情「同类实战对照」区块外壳，明确基础表与雷达样本隔离口径。 */
import { Link } from 'react-router-dom';
import type { PeerComparisonResult } from '../../../domain/unitPeers';
import type { Unit } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';
import { UnitPeersPkBar } from './UnitPeersPkBar';
import { UnitPeersTable } from './UnitPeersTable';
import './unit-peer-radar.css';

export function UnitPeersSection({
  data,
  unitById,
  contextCiv,
  cz,
}: {
  data: PeerComparisonResult;
  unitById: Readonly<Record<number, Unit>>;
  contextCiv?: string;
  cz: (en: string) => string | undefined;
}) {
  const notice = data.confusableNotice;
  return (
    <section className="ud-section upeers-section" id="unit-peers" aria-labelledby="unit-peers-heading" data-t="peers-section">
      <div className="upeers-heading-row">
        <div className="upeers-heading-main">
          <p className="ds-kicker upeers-kicker ds-row">
            <span className="ds-diamond" aria-hidden="true" />
            PEER COMPARISON
          </p>
          <h2 id="unit-peers-heading">同类实战对照</h2>
          <p className="upeers-subtitle ds-muted-sm">{data.archetypeZh} · 基础属性 · 未计文明和科技</p>
        </div>
        <span className="upeers-scope-pill ds-field-label">选择 PK 对手不改变雷达样本</span>
      </div>
      {notice && (
        <div className="upeers-confusable ds-row" data-t="peers-confusable">
          <Icon name="info" />
          <div className="upeers-confusable-copy">
            <strong>{notice.title}</strong>
            <p>{notice.reason}</p>
          </div>
          <Link className="upeers-confusable-link" to={`/unit/${notice.otherId}`} data-t="peers-confusable-link">
            {notice.ctaLabel}
            <Icon name="arrow-right" />
          </Link>
        </div>
      )}
      {data.isMultiform && (
        <p className="upeers-form-note">
          <Icon name="move-horizontal" />
          另一形态保留在表中，雷达只计当前形态。含「变化」微标的格表示另一形态与原单位目录值不同；造价始终归属原单位。
        </p>
      )}
      {data.isDismountSubform && (
        <p className="upeers-form-note" data-t="peers-dismount-note">
          <Icon name="info" />
          阵亡单向生成，不可重新上马；训练建筑与造价归属骑乘原单位。
        </p>
      )}
      <p className="upeers-scroll-hint">
        <Icon name="move-horizontal" />
        属性较多，可横向滑动查看全部对照单位
      </p>
      <UnitPeersTable data={data} cz={cz} />
      <UnitPeersPkBar data={data} unitById={unitById} contextCiv={contextCiv} cz={cz} />
      <div className="upeers-footnotes ds-stack-md ds-muted-xs">
        <p>
          <Icon name="info" />
          选择 PK 对手不改变雷达样本。目录基础值未计文明被动与科技，不代表等资源实战结果。
        </p>
        {data.trebuchetFootnote && <p>巨型投石机目录护甲与移速为打包态记录，攻击与射程为展开态记录。</p>}
      </div>
    </section>
  );
}
