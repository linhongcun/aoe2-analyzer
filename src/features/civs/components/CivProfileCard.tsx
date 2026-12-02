/* issue 1779：文明详情右栏吸顶「文明档案」卡片（纯展示，零 core.ts / RealCost / SimPanel 导入）。 */
import { Link } from 'react-router-dom';
import { DLCS } from '../../../domain/dlc';
import { TYPE_ZH } from '../../../domain/ratings';
import type { Civ } from '../../../domain/types';
import { DlcImg } from '../../../shared/ui/art';
import './civ-profile-card.css';

interface CivProfileCardProps {
  readonly civ: Civ;
  readonly uniqueUnitCount: number;
  readonly uniqueTechCount: number;
  readonly kitPending: boolean;
}

export function CivProfileCard({ civ, uniqueUnitCount, uniqueTechCount, kitPending }: CivProfileCardProps) {
  const dlc = civ.dlc != null ? DLCS[civ.dlc] : undefined;
  return (
    <section className="ds-card civ-profile-card" aria-labelledby="civ-profile-title" data-testid="civ-profile-card">
      <h2 id="civ-profile-title" className="ds-card-title">
        文明档案
      </h2>
      <dl className="civ-profile-list">
        <div className="civ-profile-row">
          <dt>官方定位</dt>
          <dd>{civ.desc}</dd>
        </div>
        <div className="civ-profile-row">
          <dt>首发版本</dt>
          <dd className="civ-profile-dlc">
            {civ.dlc != null && <DlcImg i={civ.dlc} />}
            <span>{dlc ? dlc.zh : '基础版本'}</span>
          </dd>
        </div>
        {civ.ty.length > 0 && (
          <div className="civ-profile-row">
            <dt>文明标签</dt>
            <dd className="civ-profile-tags">
              {civ.ty.map((type) => (
                <span key={type} className="tag">
                  {TYPE_ZH[type]}
                </span>
              ))}
            </dd>
          </div>
        )}
        <div className="civ-profile-row">
          <dt>特色套件</dt>
          <dd data-testid="civ-profile-kit-count">
            {kitPending ? (
              '正在统计…'
            ) : (
              <>
                <span className="num nw">{uniqueUnitCount} 单位</span> · <span className="num nw">{uniqueTechCount} 科技</span>
              </>
            )}
          </dd>
        </div>
      </dl>
      <div className="civ-profile-tools" aria-label="快捷工具入口">
        <Link className="ds-cta-secondary" data-testid="civ-profile-tool-builds" to={`/builds?civ=${civ.en}`}>
          开局流程
        </Link>
        <Link className="ds-cta-secondary" data-testid="civ-profile-tool-production" to={`/production?civ=${civ.en}`}>
          持续生产
        </Link>
        <Link className="ds-cta-secondary" data-testid="civ-profile-tool-train-total" to={`/production?mode=train-total&civ=${civ.en}`}>
          训练总价
        </Link>
        <Link className="ds-cta-primary civ-profile-compare" data-testid="civ-profile-tool-compare" to={`/compare?a=${civ.en}`}>
          文明对比
        </Link>
      </div>
    </section>
  );
}
