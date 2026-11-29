import { Link } from 'react-router-dom';
import { Icon } from '../../shared/ui/Icon';
import type { Section } from '../../shared/nav/sections';

export function NavItem({ s, path }: { s: Section; path: string }) {
  const current = s.match.test(path);
  return (
    <Link to={s.navTo ?? s.path} state={s.navState} className={`nitem${current ? ' on' : ''}`} aria-current={current ? 'page' : undefined} data-t={s.key}>
      <Icon name={s.icon} />
      {s.label}
    </Link>
  );
}
