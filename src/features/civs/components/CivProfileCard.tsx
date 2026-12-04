/* issue 1829：文明详情右栏吸顶「文明档案」卡片（去重聚焦套件速览与均衡快捷工具，零 core.ts / RealCost / SimPanel 导入）。 */
import { Link } from 'react-router-dom';
import type { Civ } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';
import './civ-profile-card.css';

interface CivProfileCardProps {
  readonly civ: Civ;
  readonly uniqueUnitNames: readonly string[];
  readonly uniqueTechNames: readonly string[];
  readonly kitPending: boolean;
  readonly kitError: boolean;
}

export function CivProfileCard({ civ, uniqueUnitNames, uniqueTechNames, kitPending, kitError }: CivProfileCardProps) {
  const kitReady = !kitPending && !kitError;
  return (
    <section className="ds-card civ-profile-card" aria-labelledby="civ-profile-title" data-testid="civ-profile-card">
      <h2 id="civ-profile-title" className="ds-card-title">
        文明档案
      </h2>
      <dl className="civ-profile-list">
        <div className={kitError ? 'civ-profile-row' : 'civ-profile-row civ-profile-summary-row'}>
          <dt>特色套件</dt>
          <dd data-testid="civ-profile-kit-count">
            {kitPending ? (
              <span className="civ-profile-pending">正在统计…</span>
            ) : kitError ? (
              <span className="civ-profile-kit-error" data-testid="civ-profile-kit-error" role="status">
                <Icon name="triangle-alert" className="ic civ-profile-kit-error-ic" />
                <span>套件暂未加载，可在下方重试</span>
              </span>
            ) : (
              <>
                <span className="num nw">
                  <strong className="civ-profile-count-num">{uniqueUnitNames.length}</strong> 单位
                </span>
                <span className="civ-profile-sep" aria-hidden="true">
                  {' · '}
                </span>
                <span className="num nw">
                  <strong className="civ-profile-count-num">{uniqueTechNames.length}</strong> 科技
                </span>
              </>
            )}
          </dd>
        </div>
        {kitReady && uniqueUnitNames.length > 0 && (
          <div className="civ-profile-row">
            <dt>独特单位</dt>
            <dd className="civ-profile-chips" data-testid="civ-profile-unique-units">
              {uniqueUnitNames.map((name) => (
                <span key={name} className="civ-profile-chip">
                  {name}
                </span>
              ))}
            </dd>
          </div>
        )}
        {kitReady && uniqueTechNames.length > 0 && (
          <div className="civ-profile-row">
            <dt>独特科技</dt>
            <dd className="civ-profile-chips" data-testid="civ-profile-unique-techs">
              {uniqueTechNames.map((name) => (
                <span key={name} className="civ-profile-chip">
                  {name}
                </span>
              ))}
            </dd>
          </div>
        )}
      </dl>
      <div className="civ-profile-tools-wrap">
        <p id="civ-profile-tools-title" className="civ-profile-tools-title">
          快捷工具
        </p>
        <div className="civ-profile-tools" role="group" aria-labelledby="civ-profile-tools-title">
          <Link className="ds-cta-secondary" data-testid="civ-profile-tool-builds" to={`/builds?civ=${civ.en}`}>
            开局流程
          </Link>
          <Link className="ds-cta-secondary" data-testid="civ-profile-tool-production" to={`/production?civ=${civ.en}`}>
            持续生产
          </Link>
          <Link className="ds-cta-secondary" data-testid="civ-profile-tool-train-total" to={`/production?mode=train-total&civ=${civ.en}`}>
            训练总价
          </Link>
          <Link className="ds-cta-secondary civ-profile-compare" data-testid="civ-profile-tool-compare" to={`/compare?a=${civ.en}`}>
            文明对比
          </Link>
        </div>
      </div>
    </section>
  );
}
