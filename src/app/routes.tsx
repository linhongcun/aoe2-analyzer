import { lazy, Suspense, useEffect } from 'react';
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { civs } from '../data';
import { clearChunkReloadMarker } from '../domain/chunkRecovery';
import { catalogCivByRouteEn } from '../domain/civRoute';
import { getCurrentHashPath, getSafeSessionStorage } from '../shared/utils/chunkRecoveryBrowser';
import { PAGE_REGISTRY, type RegisteredPage } from './pageRegistry';

const PageMeta = lazy(() => import('../features/share/PageMeta'));
const NotFound = lazy(() => import('../features/notFound/NotFound'));
const TeamHubRoute = lazy(() => import('./TeamHub'));

/** 当前路由的页面与元数据分包均提交后，清理已完成的自动重载标记（Issue 1278）。 */
function ChunkRecoveryClearer() {
  const { pathname, search } = useLocation();
  useEffect(() => {
    clearChunkReloadMarker(getSafeSessionStorage(), getCurrentHashPath());
  }, [pathname, search]);
  return null;
}

/** /tree/:civ 换成该文明详情的科技树章节。大小写按文明英文名对齐；认不出的名字交给文明详情。 */
function TreeCivRedirect() {
  const { civ = '' } = useParams();
  const known = catalogCivByRouteEn(civs, civ);
  return <Navigate to={`/civ/${known?.en ?? civ}?tab=techtree`} replace />;
}

/** 元数据跟随登记表里的路由 pattern，不看地址栏里的大小写或编码。 */
function RegisteredRoute({ page }: { page: RegisteredPage }) {
  const location = useLocation();
  if (page.redirectCivTree) return <TreeCivRedirect />;
  if (page.key === 'team-bonuses' || page.key === 'team-plan')
    return (
      <>
        <TeamHubRoute />
        <Suspense fallback={null}>
          <PageMeta pattern={page.path} omitShareSearch />
          <ChunkRecoveryClearer />
        </Suspense>
      </>
    );
  if (page.redirectTo) return <Navigate to={page.redirectKeepSearch ? { pathname: page.redirectTo, search: location.search } : page.redirectTo} replace />;
  const Page = page.Component;
  if (!Page) return null;
  return (
    <>
      <Page />
      <Suspense fallback={null}>
        <PageMeta pattern={page.path} omitShareSearch={page.omitShareSearch === true} />
        <ChunkRecoveryClearer />
      </Suspense>
    </>
  );
}

/** 兼容旧版所有 hash 路由：#civ/X #unit/id/... #tech/id #tree/X #dlc #units #techs #compare #matchup #list→#civs */
export function AppRoutes() {
  return (
    <Routes>
      {PAGE_REGISTRY.map((page) => (
        <Route key={page.path} path={page.path} element={<RegisteredRoute page={page} />} />
      ))}
      <Route
        path="*"
        element={
          <>
            <NotFound />
            <Suspense fallback={null}>
              <PageMeta notFound />
              <ChunkRecoveryClearer />
            </Suspense>
          </>
        }
      />
    </Routes>
  );
}
