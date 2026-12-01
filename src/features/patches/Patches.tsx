import { Navigate, useLocation, useParams } from 'react-router-dom';
import { parseLegacyHistoryBookmark } from '../../domain/patches';
import { LegacyCatalogRedirect } from './LegacyCatalogRedirect';

export default function Patches() {
  const { id } = useParams();
  const { search } = useLocation();
  if (id !== undefined) return <Navigate to="/" replace />;
  const target = parseLegacyHistoryBookmark(new URLSearchParams(search));
  return target ? <LegacyCatalogRedirect target={target} /> : <Navigate to="/" replace />;
}
