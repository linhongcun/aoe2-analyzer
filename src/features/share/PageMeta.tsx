import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { coreCache, loadCore } from '../../data';
import { PRODUCTION_MODE_LABELS } from '../../domain/productionModeLabels';
import { canonicalMetaKey, isEntityMetaKey, resolvePageMetaSync, sharePageUrl, SITE_NAME, type ResolvedPageMeta } from '../../domain/shareUrl';

const notFoundMeta: ResolvedPageMeta = {
  title: '找不到该页',
  description: '这个地址没有对应的页面，请检查链接，或通过全局搜索查找内容。',
};

function applyHeadMeta(effectiveKey: string, meta: ResolvedPageMeta, pathname: string, search: string, docTitle?: string, skipTitle = false): string {
  // issue 775：首页 metaTitle 就是站点名，不能拼成「帝国时代 II 分析器 | 帝国时代 II 分析器」。
  const canonicalTitle = meta.title === SITE_NAME ? SITE_NAME : `${meta.title} | ${SITE_NAME}`;
  if (!skipTitle) document.title = docTitle ?? canonicalTitle;
  const set = (name: string, content: string, property = false) => {
    const attr = property ? 'property' : 'name';
    let tag = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${name}"]`);
    if (!tag) {
      tag = document.createElement('meta');
      tag.setAttribute(attr, name);
      document.head.append(tag);
    }
    tag.content = content;
  };
  set('description', meta.description);
  set('og:title', canonicalTitle, true);
  set('og:description', meta.description, true);
  set('og:url', sharePageUrl(pathname, search, document.baseURI, effectiveKey), true);
  let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!canonical) {
    canonical = document.createElement('link');
    canonical.rel = 'canonical';
    document.head.append(canonical);
  }
  canonical.href = new URL(effectiveKey === '/' ? './' : `.${effectiveKey}/`, document.baseURI).href;
  const image = ['civ', 'build'].includes(meta.kind ?? '') ? effectiveKey.slice(1).replaceAll('/', '-') : 'default';
  set('og:image', new URL(`og/${image}.png`, document.baseURI).href, true);
  return canonicalTitle;
}

export default function PageMeta({
  notFound = false,
  pattern,
}: {
  notFound?: boolean;
  /** 匹配上的路由 pattern（登记表 path），不是地址栏原文 */
  pattern?: string;
}) {
  const { pathname, search } = useLocation();
  const reqSeqRef = useRef(0);
  const rawKey = notFound ? '/' : canonicalMetaKey(pattern, pathname, search);

  useEffect(() => {
    const seq = ++reqSeqRef.current;
    let live = true;
    const isActive = () => live && reqSeqRef.current === seq;
    if (!notFound && document.documentElement.dataset.notFoundPage === 'true') return () => { live = false; reqSeqRef.current += 1; };

    if (notFound) {
      applyHeadMeta('/', notFoundMeta, pathname, search);
      return () => {
        live = false;
        reqSeqRef.current += 1;
      };
    }

    const sync = resolvePageMetaSync(rawKey, coreCache);
    // 生产页待懒加载模式模块解析或回退后再写一次 document.title，避免双次写入（issue 2624）。
    const canonicalTitle = applyHeadMeta(sync.key, sync.meta, pathname, search, undefined, rawKey === '/production');

    if (rawKey === '/production') {
      void import('../../domain/productionMode')
        .then(({ productionMode, selectedProductionMode }) => {
          if (!isActive()) return;
          document.title = `${PRODUCTION_MODE_LABELS[selectedProductionMode(productionMode(search))]} | ${SITE_NAME}`;
        })
        .catch(() => {
          if (isActive()) document.title = canonicalTitle;
        });
    } else if (!sync.resolved && isEntityMetaKey(rawKey)) {
      void loadCore()
        .then((core) => {
          if (!isActive()) return;
          const finalMeta = resolvePageMetaSync(rawKey, core);
          applyHeadMeta(finalMeta.key, finalMeta.meta, pathname, search);
        })
        .catch(() => {
          // 加载失败保留当前回退头信息，不抛未捕获拒绝。
        });
    }

    return () => {
      live = false;
      reqSeqRef.current += 1;
    };
  }, [notFound, pathname, search, rawKey]);
  return null;
}
