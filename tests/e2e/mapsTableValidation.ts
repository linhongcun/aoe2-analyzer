import type { TableStyle } from './staticSweep338';

export interface MapsTableDetail {
  readonly style: TableStyle;
  readonly testId: string | null;
  readonly firstHeader: string;
  readonly tbodyRowCount: number;
  readonly visibleTbodyRowCount: number;
  readonly bodyTrDisplay: string | null;
  readonly bodyTdDisplay: string | null;
}

export interface MapsManifestRequestObservation {
  mode: 'tracked' | 'untracked';
  status: 'unknown' | 'not_observed' | 'pending' | 'responded' | 'failed';
  url?: string;
  httpStatus?: number;
  failureText?: string;
  requestCount: number;
}

export interface MapsDiagContext {
  readonly width: number;
  readonly route: string;
  readonly mapId: string | null;
  readonly matchSize: string | null;
  readonly stage: string;
  readonly detail: string;
  readonly observation: string;
}

const MAPS_DESKTOP_SLOTS = [
  {
    index: 1,
    label: '来源口径',
    expectedCls: 'map-wb-prov-table',
    expectDesc: '首列「数据项」',
    matches: (t: MapsTableDetail) => t.firstHeader === '数据项' && t.testId !== 'map-distance-basis-table' && t.testId !== 'map-manifest-table',
  },
  {
    index: 2,
    label: '距离统计',
    expectedCls: 'map-wb-prov-table',
    expectDesc: '首列「路段 / 指标」或 data-testid="map-distance-basis-table"',
    matches: (t: MapsTableDetail) =>
      (t.firstHeader === '路段 / 指标' || t.testId === 'map-distance-basis-table') &&
      t.firstHeader !== '数据项' &&
      t.firstHeader !== '对局 ID 与日期' &&
      t.testId !== 'map-manifest-table',
  },
  {
    index: 3,
    label: '录像清单',
    expectedCls: 'map-wb-prov-table map-manifest-table',
    expectDesc: '首列「对局 ID 与日期」且 data-testid="map-manifest-table"',
    matches: (t: MapsTableDetail) => t.firstHeader === '对局 ID 与日期' && t.testId === 'map-manifest-table',
  },
] as const;

export function formatMapsDiag(ctx: MapsDiagContext): string {
  const mapLabel = ctx.mapId ?? '未知';
  const sizeLabel = ctx.matchSize ?? '未知';
  return `@${ctx.width} #${ctx.route} [map=${mapLabel} size=${sizeLabel}] [阶段:${ctx.stage}] ${ctx.detail}（最后观测: ${ctx.observation}）`;
}

export function formatRequestObservation(obs: MapsManifestRequestObservation): string {
  if (obs.mode === 'untracked' || obs.status === 'unknown') return '请求状态=未知';
  if (obs.status === 'not_observed') return '请求状态=未观测到清单请求';
  if (obs.status === 'pending') return `请求状态=已发出未返回(count=${obs.requestCount}, url=${obs.url ?? '未知'})`;
  if (obs.status === 'responded') return `请求状态=已返回 HTTP ${obs.httpStatus ?? '未知'}(count=${obs.requestCount}, url=${obs.url ?? '未知'})`;
  return `请求状态=失败(${obs.failureText ?? 'unknown'}, count=${obs.requestCount}, url=${obs.url ?? '未知'})`;
}

function summarizeTables(details: readonly MapsTableDetail[]): string {
  if (details.length === 0) return '0 张表';
  return `${details.length} 张表 [${details
    .map(
      (t, idx) => `${idx + 1}:首列="${t.firstHeader}" cls="${t.style.cls}" testid="${t.testId ?? '无'}" tbodyRows=${t.visibleTbodyRowCount}/${t.tbodyRowCount}`,
    )
    .join('; ')}]`;
}

export function validateMapsTables(params: {
  readonly width: number;
  readonly route: string;
  readonly mapId: string | null;
  readonly matchSize: string | null;
  readonly expected: readonly TableStyle[];
  readonly details: readonly MapsTableDetail[];
}): string[] {
  const { width, route, mapId, matchSize, expected, details } = params;
  const obs = summarizeTables(details);

  if (width < 900) {
    if (expected.length !== 0 || details.length !== 0) {
      return [
        formatMapsDiag({
          width,
          route,
          mapId: mapId ?? 'directory',
          matchSize: matchSize ?? 'none',
          stage: 'maps-mobile-table-check',
          detail: `手机目录预期 ${expected.length} 张表（应为 0），实读 ${details.length} 张表`,
          observation: obs,
        }),
      ];
    }
    return [];
  }

  const issues: string[] = [];
  if (expected.length !== MAPS_DESKTOP_SLOTS.length) {
    issues.push(`基准表数异常：预期 ${MAPS_DESKTOP_SLOTS.length}，基准实配 ${expected.length}`);
  }
  if (details.length < MAPS_DESKTOP_SLOTS.length) {
    issues.push(`表数不足（漏表）：预期 ${MAPS_DESKTOP_SLOTS.length} 张，实读 ${details.length} 张`);
    for (let i = details.length; i < MAPS_DESKTOP_SLOTS.length; i++) {
      const slot = MAPS_DESKTOP_SLOTS[i]!;
      issues.push(`表 ${slot.index}（${slot.label}）缺失：预期 cls="${slot.expectedCls}"（${slot.expectDesc}），实读 无`);
    }
  } else if (details.length > MAPS_DESKTOP_SLOTS.length) {
    issues.push(`表数过多（增表）：预期 ${MAPS_DESKTOP_SLOTS.length} 张，实读 ${details.length} 张`);
    for (let i = MAPS_DESKTOP_SLOTS.length; i < details.length; i++) {
      const extra = details[i]!;
      issues.push(`表 ${i + 1} 多余：预期 无，实读 cls="${extra.style.cls}" 首列="${extra.firstHeader}" testid="${extra.testId ?? '无'}"`);
    }
  }

  const pairCount = Math.min(MAPS_DESKTOP_SLOTS.length, details.length);
  for (let i = 0; i < pairCount; i++) {
    const slot = MAPS_DESKTOP_SLOTS[i]!;
    const got = details[i]!;
    const exp = expected[i];
    if (!slot.matches(got)) {
      issues.push(
        `表 ${slot.index}（预期 ${slot.label}）语义/顺序不符：预期 ${slot.expectDesc}，实读 首列="${got.firstHeader}" data-testid="${got.testId ?? '无'}"`,
      );
    }
    if (got.visibleTbodyRowCount < 1) {
      issues.push(`表 ${slot.index}（${slot.label}）数据行不足：预期 >=1 条可见 tbody 行，实读 ${got.visibleTbodyRowCount}/${got.tbodyRowCount}`);
    }
    const checks: ReadonlyArray<readonly [string, string, string | null]> = [
      ['类名', exp?.cls ?? slot.expectedCls, got.style.cls],
      ['display ', exp?.display ?? 'table', got.style.display],
      ['overflowX ', exp?.overflowX ?? 'visible', got.style.overflowX],
      ['首正文行 tr display ', exp?.tr ?? 'table-row', got.bodyTrDisplay],
      ['首正文格 td/th display ', exp?.td ?? 'table-cell', got.bodyTdDisplay],
    ];
    for (const [label, want, actual] of checks) {
      if (actual !== want) {
        issues.push(`表 ${slot.index}（${slot.label}）${label}不符：预期 "${want}"，实读 "${actual ?? 'null'}"`);
      }
    }
  }

  if (issues.length === 0) return [];
  return [
    formatMapsDiag({
      width,
      route,
      mapId,
      matchSize,
      stage: 'maps-table-check',
      detail: issues.join('；'),
      observation: obs,
    }),
  ];
}
