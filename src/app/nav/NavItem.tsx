import { Link } from 'react-router-dom';
import { Icon } from '../../shared/ui/Icon';
import type { Section } from '../../shared/nav/sections';

export function NavItem({ s, path }: { s: Section; path: string }) {
  const current = s.match.test(path);
  return (
    <Link to={s.path} className={`nitem${current ? ' on' : ''}${s.isModel ? ' is-model-entry' : ''}`} aria-current={current ? 'page' : undefined} data-t={s.key}>
      <Icon name={s.icon} />
      <span className="nitem-label">{s.label}</span>
      {s.isModel && <span className="nav-model-badge" aria-hidden="true">模型</span>}
    </Link>
  );
}
