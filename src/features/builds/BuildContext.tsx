import { Link } from 'react-router-dom';
import { civByEn } from '../../data';
import { buildsPath } from '../../domain/buildRoute';
import { buildsFocusState } from './buildsFocus';
import '../../shared/ui/contextLinks.css';

export function BuildContext({ params }: { params: URLSearchParams }) {
  const civ = civByEn(params.get('civ') ?? '');
  const hasBo = Boolean(params.get('bo'));
  if (!civ && !hasBo) return null;
  return (
    <nav className="ctx-bar" aria-label="对阵相关入口">
      {civ && (
        <Link className="community-tool-entry" to={`/civ/${civ.en}`}>
          {civ.zh}
        </Link>
      )}
      {hasBo && (
        <Link className="community-tool-entry" to={buildsPath(civ?.en)} state={buildsFocusState(params.get('bo') ?? '')}>
          查看全部开局
        </Link>
      )}
    </nav>
  );
}
