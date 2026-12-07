import { Link } from 'react-router-dom';
import { civByEn } from '../../../data';
import { Icon } from '../../../shared/ui/Icon';

export function tractionSiegeHref(civ: string, techs: readonly number[] = []): string {
  const params = new URLSearchParams();
  params.set('unit', '1942');
  if (civ) params.set('civ', civ);
  if (techs.length) params.set('techs', techs.join(','));
  return `/siege?${params.toString()}`;
}

/** 1942 在单位详情里的攻城拆建筑入口；普通链接，支持键盘 Enter 与新标签页。 */
export function TractionSiegeEntry({
  civ,
  techs,
  techNames,
  overview,
  testId,
}: {
  civ: string;
  techs?: readonly number[];
  techNames?: readonly string[];
  overview?: boolean;
  testId: string;
}) {
  const selectedTechs = techs ?? [];
  const names = techNames?.length ? techNames : [];
  const civText = civ ? (civByEn(civ)?.zh ?? civ) : '不限文明';
  const subtitle = overview ? `${civText} · 不预选攻方科技。` : `${civText} · ${names.length ? `带入${names.join('、')}。` : '不带入攻方科技。'}`;
  return (
    <div className="ud-siege-tool ds-panel ds-row">
      <div className="ud-siege-tool-main">
        <strong>{overview ? '用当前文明拆建筑' : '用牵引抛石机拆建筑'}</strong>
        <span>{subtitle}</span>
      </div>
      <Link className="ud-btn ud-siege-tool-link" to={tractionSiegeHref(civ, selectedTechs)} data-testid={testId}>
        <Icon name="hammer" /> 算拆建筑
      </Link>
    </div>
  );
}
