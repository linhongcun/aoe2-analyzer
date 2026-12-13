/// <reference types="vitest/config" />
import { execSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { buildFamilies, unitCount } from './src/domain/family';
import type { Unit } from './src/domain/types';

const sha = (() => {
  try {
    // Git's automatic abbreviation grows with repository object count; the footer contract is seven digits.
    return execSync('git rev-parse HEAD').toString().trim().slice(0, 7);
  } catch {
    return 'dev';
  }
})();
const dat = (
  JSON.parse(readFileSync('data/game/effects.json', 'utf8')) as { meta: { sources: { id: string; commit: string; patch: string }[] } }
).meta.sources.find((s) => s.id === 'DAT');

const appVersion = (JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }).version;
const pins = JSON.parse(readFileSync('data/sources/data_sources.json', 'utf8')) as unknown;
const notes = readdirSync('data/patch-notes')
  .filter((f) => f.endsWith('.json'))
  .map((f) => f.replace(/\.json$/, ''))
  .sort((a, b) => +b - +a);

// #14：首页单位数在构建时从数据算出（首页不加载 units.json），口径与列表页同一个函数
const units = JSON.parse(readFileSync('data/game/units.json', 'utf8')) as Unit[];
const UNIT_COUNT = unitCount(units, buildFamilies(units, Object.fromEntries(units.map((u) => [u.id, u]))));
const civRows = JSON.parse(readFileSync('data/game/civs.json', 'utf8')) as { bon?: unknown[]; tb?: unknown }[];
const CATALOG_COUNTS = {
  civs: civRows.length,
  units: UNIT_COUNT,
  techs: (JSON.parse(readFileSync('data/game/techs.json', 'utf8')) as unknown[]).length,
  buildings: (JSON.parse(readFileSync('data/game/buildings.json', 'utf8')) as unknown[]).length,
  builds: readdirSync('data/game/build-orders').filter((f) => f.endsWith('.json')).length,
  maps: (JSON.parse(readFileSync('data/game/mapCatalog.json', 'utf8')) as { maps: unknown[] }).maps.length,
  // issue 1778：加成目录计数与运行时 allCivBonuses 同口径，团队加成存在时计 1 条。
  bonuses: civRows.reduce((total, civ) => total + (civ.bon?.length ?? 0) + (civ.tb ? 1 : 0), 0),
};

function retiredComparePreview404(): Plugin {
  return {
    name: 'retired-compare-preview-404',
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') return next();
        const pathname = new URL(req.url ?? '/', 'http://preview.invalid').pathname;
        const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
        if (normalized === '/compare' || normalized === '/aoe2-analyzer/compare') {
          res.statusCode = 404;
          res.setHeader('content-type', 'text/plain; charset=utf-8');
          res.end('Not Found\n');
          return;
        }
        if (req.url === '/aoe2-analyzer') req.url = '/';
        else if (req.url?.startsWith('/aoe2-analyzer/')) req.url = req.url.slice('/aoe2-analyzer'.length);
        next();
      });
    },
  };
}

// base './'：GitHub Pages 子路径 /aoe2-analyzer/ 与本地预览都可用（配合 HashRouter）
export default defineConfig({
  base: './',
  plugins: [react(), retiredComparePreview404()],
  define: {
    __UNIT_COUNT__: JSON.stringify(UNIT_COUNT),
    __CATALOG_COUNTS__: JSON.stringify(CATALOG_COUNTS),
    __APP_VERSION__: JSON.stringify(appVersion),
    __BUILD__: JSON.stringify(sha),
    __DATA_SOURCES__: JSON.stringify(pins),
    __PATCH_NOTES__: JSON.stringify(notes),
    __DATA_VERSION__: JSON.stringify(dat ? `${dat.patch}；.dat auto-mods@${dat.commit}` : 'unknown'),
  },
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        // Keep src/domain/relicIncome.ts out of the assets/relicIncome-*.js namespace so the lazy data chunk src/data/relicIncome.ts remains unique.
        manualChunks(id) {
          const norm = id.replace(/\\/g, '/');
          if (norm.endsWith('/src/domain/relicIncome.ts')) return 'relic-logic';
        },
      },
    },
  },
  test: { include: ['tests/unit/**/*.test.ts'], environment: 'node', setupFiles: ['tests/setup/yieldEventLoop.ts'] },
});
