import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';

export interface ReleaseSpec {
  key: 'v0.208.1' | 'v0.208.2';
  version: string;
  commit: string;
  shortCommit: string;
  asset: string;
  sha256: string;
  size: number;
}

export interface PreparedRelease extends ReleaseSpec {
  directory: string;
  zipPath: string;
  zipBytes: number;
  zipSource: 'downloaded' | 'validated-cache';
  sumsText: string;
  fileCount: number;
  evidence: { shortCommitFiles: string[]; versionFiles: string[]; manifestPresent: boolean };
}

export const D2_RELEASES: ReleaseSpec[] = [
  {
    key: 'v0.208.1',
    version: 'v0.208.1',
    commit: 'a151b4574f724fec55e7c1435618f3a0b1645cdc',
    shortCommit: 'a151b45',
    asset: 'aoe2-analyzer-site-v0.208.1.zip',
    sha256: 'ee52e827a8ab364a207cac5a1e93de60a916a2f1f035e12b99e10edac8849f82',
    size: 18_592_998,
  },
  {
    key: 'v0.208.2',
    version: 'v0.208.2',
    commit: 'e03a8d46c1a3218f8f0fbba18d8ad56fbd968d2a',
    shortCommit: 'e03a8d4',
    asset: 'aoe2-analyzer-site-v0.208.2.zip',
    sha256: '89b55f938d3d4029988a0aed82fc0d9f0998f7a2a1aca18d62200ef64c3ff72b',
    size: 18_595_089,
  },
];

function sha256File(file: string): string {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

function optionalFileSha256(file: string): string {
  try {
    return sha256File(file);
  } catch {
    return 'unavailable';
  }
}

function run(command: string, args: string[], timeoutMs = 25_000): string {
  return execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: timeoutMs, maxBuffer: 1024 * 1024 }).trim();
}

function filesUnder(directory: string, prefix = ''): string[] {
  const out: string[] = [];
  for (const name of readdirSync(join(directory, prefix)).sort()) {
    const relative = prefix ? `${prefix}/${name}` : name;
    const info = statSync(join(directory, relative));
    if (info.isDirectory()) out.push(...filesUnder(directory, relative));
    else if (info.isFile()) out.push(relative);
  }
  return out;
}

function scanEvidence(directory: string, release: ReleaseSpec): PreparedRelease['evidence'] {
  const shortCommitFiles: string[] = [];
  const versionFiles: string[] = [];
  const plainVersion = release.version.slice(1);
  for (const file of filesUnder(directory).filter((name) => name.startsWith('assets/') && name.endsWith('.js'))) {
    const text = readFileSync(join(directory, file), 'utf8');
    if (text.includes(release.shortCommit)) shortCommitFiles.push(file);
    if (text.includes(plainVersion)) versionFiles.push(file);
  }
  return {
    shortCommitFiles: shortCommitFiles.slice(0, 8),
    versionFiles: versionFiles.slice(0, 8),
    manifestPresent: existsSync(join(directory, 'build-evidence.json')),
  };
}

export function prepareRelease(release: ReleaseSpec, root: string): PreparedRelease {
  const directory = join(root, release.version);
  const zipPath = join(root, release.asset);
  const sumsPath = join(root, `${release.asset}.SHA256SUMS.txt`);
  const cacheRoot = join(tmpdir(), 'aoe2-2169-release-cache');
  const cacheZipPath = join(cacheRoot, release.asset);
  const cacheSumsPath = join(cacheRoot, `${release.asset}.SHA256SUMS.txt`);
  mkdirSync(directory, { recursive: true });
  mkdirSync(cacheRoot, { recursive: true });
  const base = `https://github.com/linhongcun/aoe2-analyzer/releases/download/${release.version}`;
  const expectedSums = `${release.sha256}  ${release.asset}`;
  const cachedZipValid = existsSync(cacheZipPath) && statSync(cacheZipPath).size === release.size && sha256File(cacheZipPath) === release.sha256;
  const zipSource: PreparedRelease['zipSource'] = cachedZipValid ? 'validated-cache' : 'downloaded';
  if (!cachedZipValid) {
    run('curl', ['--fail', '--location', '--silent', '--show-error', '--max-time', '25', `${base}/${release.asset}`, '--output', cacheZipPath]);
  }
  copyFileSync(cacheZipPath, zipPath);
  const cachedSumsValid = existsSync(cacheSumsPath) && readFileSync(cacheSumsPath, 'utf8').trim() === expectedSums;
  if (!cachedSumsValid) {
    run('curl', ['--fail', '--location', '--silent', '--show-error', '--max-time', '25', `${base}/SHA256SUMS.txt`, '--output', cacheSumsPath]);
  }
  copyFileSync(cacheSumsPath, sumsPath);
  const actualSha = sha256File(zipPath);
  const zipBytes = statSync(zipPath).size;
  const sumsText = readFileSync(sumsPath, 'utf8').trim();
  if (actualSha !== release.sha256) throw new Error(`${release.version} ZIP SHA256 ${actualSha} != ${release.sha256}`);
  if (zipBytes !== release.size) throw new Error(`${release.version} ZIP size ${zipBytes} != ${release.size}`);
  if (sumsText !== expectedSums) throw new Error(`${release.version} SHA256SUMS mismatch: ${sumsText}`);
  run('unzip', ['-q', zipPath, '-d', directory]);
  const fileCount = filesUnder(directory).length;
  const evidence = scanEvidence(directory, release);
  if (!evidence.shortCommitFiles.length || !evidence.versionFiles.length) throw new Error(`${release.version} extracted assets lack version/commit evidence`);
  return { ...release, directory, zipPath, zipBytes, zipSource, sumsText, fileCount, evidence };
}

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
  '.xml': 'application/xml; charset=utf-8',
};

export interface StaticSite {
  server: Server;
  url: string;
  close: () => Promise<void>;
}

export async function serveStaticSite(directoryInput: string): Promise<StaticSite> {
  const directory = resolve(directoryInput);
  const server = createServer((request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://127.0.0.1/').pathname);
      if (pathname.includes('\0')) throw new Error('bad path');
      let file = resolve(directory, `.${pathname}`);
      if (!(file === directory || file.startsWith(directory + sep))) throw new Error('bad path');
      if (!existsSync(file) || statSync(file).isDirectory()) file = join(file, 'index.html');
      if (!existsSync(file) || !statSync(file).isFile()) {
        response.writeHead(404).end();
        return;
      }
      response.writeHead(200, {
        'content-type': types[file.slice(file.lastIndexOf('.'))] ?? 'application/octet-stream',
        'content-length': statSync(file).size,
        'cache-control': 'no-store',
      });
      createReadStream(file).pipe(response);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise<void>((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(0, '127.0.0.1', () => resolveListen());
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('static server did not bind a loopback port');
  return {
    server,
    url: `http://127.0.0.1:${address.port}/`,
    close: () => new Promise<void>((resolveClose) => server.close(() => resolveClose())),
  };
}

function safeProbe(command: string, args: string[]): string {
  try {
    return run(command, args);
  } catch (error) {
    return `unavailable: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`;
  }
}

const requireModule = createRequire(import.meta.url);

function packageVersion(name: string): string {
  try {
    const path = requireModule.resolve(`${name}/package.json`);
    return String(JSON.parse(readFileSync(path, 'utf8')).version ?? 'unknown');
  } catch {
    return 'unknown';
  }
}

export function collectHostEnvironment() {
  const osRelease = safeProbe('sh', ['-c', '. /etc/os-release 2>/dev/null; printf %s "${PRETTY_NAME:-unknown}"']);
  const fontLines = safeProbe('sh', ['-c', 'fc-list : family file 2>/dev/null | sort -u']);
  const fontPackages = safeProbe('sh', ['-c', "dpkg-query -W -f='${Package} ${Version}\\n' 'fonts-*' 2>/dev/null | sort"]);
  return {
    osRelease,
    kernel: safeProbe('uname', ['-srmo']),
    runner: {
      os: process.env.RUNNER_OS ?? 'unknown',
      arch: process.env.RUNNER_ARCH ?? 'unknown',
      imageOS: process.env.ImageOS ?? 'unknown',
      imageVersion: process.env.ImageVersion ?? 'unknown',
      name: process.env.RUNNER_NAME ?? 'unknown',
    },
    github: {
      workflow: process.env.GITHUB_WORKFLOW ?? '',
      job: process.env.GITHUB_JOB ?? '',
      runId: process.env.GITHUB_RUN_ID ?? '',
      runAttempt: process.env.GITHUB_RUN_ATTEMPT ?? '',
      sha: process.env.GITHUB_SHA ?? '',
      ref: process.env.GITHUB_REF ?? '',
      eventName: process.env.GITHUB_EVENT_NAME ?? '',
    },
    node: process.version,
    npm: safeProbe('npm', ['--version']),
    playwright: packageVersion('playwright'),
    playwrightTest: packageVersion('@playwright/test'),
    packageJsonSha256: optionalFileSha256('package.json'),
    packageLockSha256: optionalFileSha256('package-lock.json'),
    fontconfig: fontLines ? fontLines.split('\n').filter(Boolean).slice(0, 240) : [],
    fontPackageLines: fontPackages ? fontPackages.split('\n').filter(Boolean).slice(0, 120) : [],
  };
}
