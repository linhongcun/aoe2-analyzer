import { Link } from 'react-router-dom';
import { civByEn } from '../../data';
import { resolveBuildMapEnv } from '../../domain/buildMapEnv';
import { buildsPath } from '../../domain/buildRoute';
import { buildsFocusState } from './buildsFocus';
import '../../shared/ui/contextLinks.css';

export function BuildContext({ params }: { params: URLSearchParams }) {
  const civ = civByEn(params.get('civ') ?? '');
  const hasBo = Boolean(params.get('bo'));
  const mapEnv = resolveBuildMapEnv(params.get('map'), params.get('tier'));
  if (!civ && !hasBo) return null;
  return (
    <nav className="ctx-bar ds-surface ds-row-wrap" aria-label="对阵相关入口">
      {civ && (
        <Link className="community-tool-entry" to={`/civ/${civ.en}`}>
          {civ.zh}
        </Link>
      )}
      {hasBo && (
        <Link
          className="community-tool-entry"
          to={buildsPath(civ?.en, mapEnv.mapId ? { mapId: mapEnv.mapId, tier: mapEnv.tier } : null)}
          state={buildsFocusState(params.get('bo') ?? '')}
        >
          查看全部开局
        </Link>
      )}
    </nav>
  );
}
