/** 构建后生成真实 HTML 文件：爬虫无需 JS 即可读取每页 head，浏览器保留 HashRouter。 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
const pages = JSON.parse(readFileSync('data/game/page-metadata.json', 'utf8'));
const dataBuild = JSON.parse(readFileSync('data/sources/data_sources.json', 'utf8')).patch.build;
const template = readFileSync('dist/index.html', 'utf8');
const site = new URL(process.env.SITE_URL ?? 'https://linhongcun.github.io/aoe2-analyzer/');
if (!site.pathname.endsWith('/')) site.pathname += '/';
const escape = (x) => String(x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const imageKey = (key, meta) => (key === '/' ? 'default' : meta.kind === 'civ' ? key.slice(1).replaceAll('/', '-') : 'default');
mkdirSync('dist/og', { recursive: true });
if (process.env.CI_SKIP_PLAYWRIGHT === '1') {
  console.log('跳过 OG 截图：pull_request 且 browser=false，未安装 Playwright chromium。');
} else {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1, colorScheme: 'light' });
    const tokens = readFileSync('src/shared/styles/tokens.css', 'utf8');
    for (const [key, meta] of Object.entries(pages)) {
      const image = imageKey(key, meta);
      if (image === 'default' && key !== '/') continue;
      let icon = '';
      if (meta.icon && existsSync(path.join('public', meta.icon)))
        icon = `<img alt="" src="data:image/webp;base64,${readFileSync(path.join('public', meta.icon)).toString('base64')}">`;
      await page.setContent(
        `<!doctype html><html lang="zh-CN"><head><style>${tokens}\nbody{margin:0;background:var(--color-bg);color:var(--color-text);font-family:var(--font-sans);box-sizing:border-box;padding:60px;width:1200px;height:630px}header{color:var(--color-muted);font-size:28px}h1{font-size:52px;margin:55px 0 35px;display:flex;align-items:center;gap:24px}img{width:96px;height:96px}p{font-size:28px;line-height:1.7;margin:0;max-height:190px;overflow:hidden}footer{position:absolute;bottom:50px;font-size:24px;color:var(--color-muted)}</style></head><body><header>帝国时代 II 分析器</header><h1>${icon}${escape(meta.title)}</h1><p>${escape(meta.description)}</p><footer>DE ${dataBuild} · 文明 · 单位 · 科技 · 沙盘</footer></body></html>`,
      );
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `dist/og/${image}.png` });
    }
  } finally {
    await browser.close();
  }
}
const urls = [];
for (const [key, meta] of Object.entries(pages)) {
  const rel = key === '/' ? '' : key.slice(1) + '/';
  const url = new URL(rel, site).href;
  urls.push(url);
  const depth = rel.split('/').filter(Boolean).length;
  const base = depth ? '../'.repeat(depth) : './';
  // #775：首页静态页标题就是站点名，不再重复拼接品牌。
  const siteName = '帝国时代 II 分析器';
  const title = meta.title === siteName ? siteName : `${meta.title} | ${siteName}`;
  const image = new URL(`og/${imageKey(key, meta)}.png`, site).href;
  const route = meta.route ?? key;
  // 无默认参数的页面保留原始查询，重复参数和损坏编码交由各页严格校验，不能在进入路由前洗成正常链接。
  // 静态开局页仍合并其默认 bo；不使用重定向，保留实体页的 HTTP 200 与 head。
  // 仅对 9 个 /dashboards/* 文档补全已知看板章节锚（#dash- / #thresholds-），根页及非看板页保持原有早退（issue 2643）。
  const isDashDoc = key.startsWith('/dashboards/');
  const boot = isDashDoc
    ? `(()=>{const h=location.hash;const isDashAnchor=/^#(?:dash-|thresholds-)/i.test(h);if(h&&!isDashAnchor)return;const route=${JSON.stringify(route)};const [p,q]=route.split('?');let search=location.search;if(q){const params=new URLSearchParams(q);new URLSearchParams(location.search).forEach((v,k)=>{if(k==='bo')params.set(k,v);else params.append(k,v);});search=params.size?'?'+params:'';}history.replaceState(null,'',location.pathname+location.search+'#'+p+search+(isDashAnchor?h:''));})();`
    : `(()=>{if(location.hash)return;const route=${JSON.stringify(route)};const [p,q]=route.split('?');let search=location.search;if(q){const params=new URLSearchParams(q);new URLSearchParams(location.search).forEach((v,k)=>{if(k==='bo')params.set(k,v);else params.append(k,v);});search=params.size?'?'+params:'';}history.replaceState(null,'',location.pathname+location.search+'#'+p+search);})();`;
  const head = `${depth ? `<base href="${base}">` : ''}\n<meta name="description" content="${escape(meta.description)}">\n<link rel="canonical" href="${escape(url)}">\n<meta property="og:type" content="website">\n<meta property="og:title" content="${escape(title)}">\n<meta property="og:description" content="${escape(meta.description)}">\n<meta property="og:url" content="${escape(url)}">\n<meta property="og:image" content="${escape(image)}">\n<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">\n<meta name="twitter:card" content="summary_large_image">\n<script>${boot}</script>\n`;
  const html = template.replace(/<title>[^<]*<\/title>/, `<title>${escape(title)}</title>`).replace('<head>', '<head>\n' + head);
  const dir = path.join('dist', rel);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'index.html'), html);
}
// issue 1953 / issue 2012：保留历史兼容轨 dist/builds/（HTTP 200、noindex、canonical 指向 /sandbox/，不入 sitemap.xml）。
let legacyCount = 0;
for (const [key, meta] of Object.entries(pages)) {
  if (key !== '/sandbox') continue;
  const legacyKey = key.replace(/^\/sandbox/, '/builds');
  const legacyRel = legacyKey.slice(1) + '/';
  const canonicalRel = key.slice(1) + '/';
  const canonicalUrl = new URL(canonicalRel, site).href;
  const depth = legacyRel.split('/').filter(Boolean).length;
  const base = depth ? '../'.repeat(depth) : './';
  const siteName = '帝国时代 II 分析器';
  const title = meta.title === siteName ? siteName : `${meta.title} | ${siteName}`;
  const image = new URL(`og/${imageKey(key, meta)}.png`, site).href;
  const route = meta.route ?? key;
  const boot = `(()=>{if(location.hash)return;const route=${JSON.stringify(route)};const [p,q]=route.split('?');let search=location.search;if(q){const params=new URLSearchParams(q);new URLSearchParams(location.search).forEach((v,k)=>{if(k==='bo')params.set(k,v);else params.append(k,v);});search=params.size?'?'+params:'';}history.replaceState(null,'',location.pathname+location.search+'#'+p+search);})();`;
  const head = `${depth ? `<base href="${base}">` : ''}\n<meta name="robots" content="noindex">\n<meta name="description" content="${escape(meta.description)}">\n<link rel="canonical" href="${escape(canonicalUrl)}">\n<meta property="og:type" content="website">\n<meta property="og:title" content="${escape(title)}">\n<meta property="og:description" content="${escape(meta.description)}">\n<meta property="og:url" content="${escape(canonicalUrl)}">\n<meta property="og:image" content="${escape(image)}">\n<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">\n<meta name="twitter:card" content="summary_large_image">\n<script>${boot}</script>\n`;
  const html = template.replace(/<title>[^<]*<\/title>/, `<title>${escape(title)}</title>`).replace('<head>', '<head>\n' + head);
  const dir = path.join('dist', legacyRel);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'index.html'), html);
  legacyCount += 1;
}
// issue 2643：保留旧看板兼容页 dist/dashboard/（HTTP 200、noindex、canonical 指向 /dashboards/civ-model/，不入 sitemap.xml）。
const dashModelMeta = pages['/dashboards/civ-model'];
if (dashModelMeta) {
  const legacyRel = 'dashboard/';
  const canonicalUrl = new URL('dashboards/civ-model/', site).href;
  const siteName = '帝国时代 II 分析器';
  const title = dashModelMeta.title === siteName ? siteName : `${dashModelMeta.title} | ${siteName}`;
  const image = new URL(`og/${imageKey('/dashboards/civ-model', dashModelMeta)}.png`, site).href;
  const route = '/dashboard';
  const boot = `(()=>{const h=location.hash;const isDashAnchor=/^#(?:dash-|thresholds-)/i.test(h);if(h&&!isDashAnchor)return;const route=${JSON.stringify(route)};const [p,q]=route.split('?');let search=location.search;if(q){const params=new URLSearchParams(q);new URLSearchParams(location.search).forEach((v,k)=>{if(k==='bo')params.set(k,v);else params.append(k,v);});search=params.size?'?'+params:'';}history.replaceState(null,'',location.pathname+location.search+'#'+p+search+(isDashAnchor?h:''));})();`;
  const head = `<base href="../">\n<meta name="robots" content="noindex">\n<meta name="description" content="${escape(dashModelMeta.description)}">\n<link rel="canonical" href="${escape(canonicalUrl)}">\n<meta property="og:type" content="website">\n<meta property="og:title" content="${escape(title)}">\n<meta property="og:description" content="${escape(dashModelMeta.description)}">\n<meta property="og:url" content="${escape(canonicalUrl)}">\n<meta property="og:image" content="${escape(image)}">\n<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">\n<meta name="twitter:card" content="summary_large_image">\n<script>${boot}</script>\n`;
  const html = template.replace(/<title>[^<]*<\/title>/, `<title>${escape(title)}</title>`).replace('<head>', '<head>\n' + head);
  const dir = path.join('dist', legacyRel);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'index.html'), html);
  legacyCount += 1;
}
// issue 2626：保留旧圣物收益与驻军回血兼容页（HTTP 200、noindex、不入 sitemap.xml），完整保留 query 交给 LegacyToolRedirect。
const legacyToolCompat = [
  { legacyRel: 'relic-income/', canonicalRel: 'dashboards/gold-and-cost/', route: '/relic-income', metaKey: '/dashboards/gold-and-cost' },
  { legacyRel: 'garrison-healing/', canonicalRel: 'building/109/', route: '/garrison-healing', metaKey: '/building/109' },
  { legacyRel: 'garrison/', canonicalRel: 'building/109/', route: '/garrison-healing', metaKey: '/building/109' },
  { legacyRel: 'garrison-general/', canonicalRel: 'building/109/', route: '/garrison-healing', metaKey: '/building/109' },
];
for (const entry of legacyToolCompat) {
  const compatMeta = pages[entry.metaKey];
  if (!compatMeta) continue;
  const canonicalUrl = new URL(entry.canonicalRel, site).href;
  const siteName = '帝国时代 II 分析器';
  const title = compatMeta.title === siteName ? siteName : `${compatMeta.title} | ${siteName}`;
  const image = new URL(`og/${imageKey(entry.metaKey, compatMeta)}.png`, site).href;
  const boot = `(()=>{if(location.hash)return;history.replaceState(null,'',location.pathname+location.search+'#'+${JSON.stringify(entry.route)}+location.search);})();`;
  const head = `<base href="../">\n<meta name="robots" content="noindex">\n<meta name="description" content="${escape(compatMeta.description)}">\n<link rel="canonical" href="${escape(canonicalUrl)}">\n<meta property="og:type" content="website">\n<meta property="og:title" content="${escape(title)}">\n<meta property="og:description" content="${escape(compatMeta.description)}">\n<meta property="og:url" content="${escape(canonicalUrl)}">\n<meta property="og:image" content="${escape(image)}">\n<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">\n<meta name="twitter:card" content="summary_large_image">\n<script>${boot}</script>\n`;
  const html = template.replace(/<title>[^<]*<\/title>/, `<title>${escape(title)}</title>`).replace('<head>', '<head>\n' + head);
  const dir = path.join('dist', entry.legacyRel);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'index.html'), html);
  legacyCount += 1;
}
writeFileSync(
  'dist/sitemap.xml',
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((url) => `<url><loc>${escape(url)}</loc></url>`).join('')}</urlset>\n`,
);
console.log(`静态页面 ${urls.length} 个（另含历史兼容页 ${legacyCount} 个）；OG 图片与 sitemap 已生成。`);
