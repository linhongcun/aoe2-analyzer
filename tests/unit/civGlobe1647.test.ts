// Issue 1647: 3D 历史地球投影、透视地平线剔除、AABB 碰撞避让与 2K 纹理资产离线单测
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { buildGlobeCivItems, CIV_GEOGRAPHY, DEFAULT_GLOBE_POSE, GLOBE_REGIONS } from '../../src/features/civs/globe/geoData';
import { CLUSTER_ALTITUDE_THRESHOLD, computeGlobeMarkers, resolvePinCollisions } from '../../src/features/civs/globe/layout';
import {
  dotVec3,
  findMatchingRegion,
  focusPoseForCard,
  horizonDotThreshold,
  interpolatePose,
  latLngToUnitVec3,
  projectPointPure,
  unitVec3ToLatLng,
} from '../../src/features/civs/globe/math';
import type { SinglePinLayout } from '../../src/features/civs/globe/types';

const ALL_ITEMS = buildGlobeCivItems(civs);
const ALL_EN = new Set(civs.map((civ) => civ.en));
const HITBOX = 44;

function countHitboxOverlaps(pins: readonly SinglePinLayout[], size = HITBOX): number {
  let overlaps = 0;
  for (let i = 0; i < pins.length; i++) {
    const a = pins[i]!;
    for (let j = i + 1; j < pins.length; j++) {
      const b = pins[j]!;
      if (Math.abs(a.x - b.x) < size - 0.01 && Math.abs(a.y - b.y) < size - 0.01) {
        overlaps++;
      }
    }
  }
  return overlaps;
}

describe('Issue 1647 球面数学与 Three.js SphereGeometry UV 对齐', () => {
  it('四个基准经纬坐标与右手坐标系精确对齐且可逆', () => {
    const prime = latLngToUnitVec3(0, 0);
    expect(prime.x).toBeCloseTo(1, 6);
    expect(prime.y).toBeCloseTo(0, 6);
    expect(prime.z).toBeCloseTo(0, 6);

    const east90 = latLngToUnitVec3(0, 90);
    expect(east90.x).toBeCloseTo(0, 6);
    expect(east90.y).toBeCloseTo(0, 6);
    expect(east90.z).toBeCloseTo(-1, 6);

    const west90 = latLngToUnitVec3(0, -90);
    expect(west90.x).toBeCloseTo(0, 6);
    expect(west90.y).toBeCloseTo(0, 6);
    expect(west90.z).toBeCloseTo(1, 6);

    const northPole = latLngToUnitVec3(90, 0);
    expect(northPole.x).toBeCloseTo(0, 6);
    expect(northPole.y).toBeCloseTo(1, 6);
    expect(northPole.z).toBeCloseTo(0, 6);

    for (const item of ALL_ITEMS) {
      const roundTrip = unitVec3ToLatLng(item.unitVec);
      expect(roundTrip.lat, item.civ.en).toBeCloseTo(item.geo.lat, 5);
      expect(roundTrip.lng, item.civ.en).toBeCloseTo(item.geo.lng, 5);
    }
  });

  it('跨日界线球面插值走最短经度弧，且选卡偏置镜头保持合法范围', () => {
    const mid = interpolatePose({ lat: 30, lng: 170, altitude: 2.0 }, { lat: 30, lng: -170, altitude: 1.5 }, 0.5);
    expect(Math.abs(mid.lng)).toBeGreaterThan(170);

    const desktopFocus = focusPoseForCard(34.26, 108.94, false);
    expect(desktopFocus.lng).toBeGreaterThan(108.94);
    expect(desktopFocus.altitude).toBeLessThanOrEqual(CLUSTER_ALTITUDE_THRESHOLD);

    const mobileFocus = focusPoseForCard(51.06, -1.31, true);
    expect(mobileFocus.lat).toBeLessThan(51.06);
    expect(mobileFocus.altitude).toBeLessThanOrEqual(CLUSTER_ALTITUDE_THRESHOLD);
  });
});

describe('Issue 1647 透视地平线背面剔除（7 视角 0 幽灵盾牌）', () => {
  it('默认视角及全部 6 大区视角均满足 dot > 1/(1+altitude) 且本区成员 100% 可见，默认全球态不误高亮大区', () => {
    expect(ALL_ITEMS).toHaveLength(56);
    expect(GLOBE_REGIONS).toHaveLength(6);
    expect(findMatchingRegion(DEFAULT_GLOBE_POSE, GLOBE_REGIONS)).toBeNull();

    const views = [
      { id: 'default', pose: DEFAULT_GLOBE_POSE, regionId: null as string | null },
      ...GLOBE_REGIONS.map((region) => ({ id: region.id, pose: region.camera, regionId: region.id })),
    ];

    for (const view of views) {
      const camUnit = latLngToUnitVec3(view.pose.lat, view.pose.lng);
      const exactHorizon = 1 / (1 + view.pose.altitude);
      const markers = computeGlobeMarkers(ALL_ITEMS, view.pose, { width: 1200, height: 540 }, ALL_EN, false, null);

      const surfacedCivs = new Set<string>();
      for (const marker of markers) {
        const ens = marker.kind === 'pin' ? [marker.en] : marker.members;
        for (const en of ens) {
          surfacedCivs.add(en);
          const geo = CIV_GEOGRAPHY.civs[en]!;
          const dot = dotVec3(latLngToUnitVec3(geo.lat, geo.lng), camUnit);
          expect(dot, `${view.id} -> ${en} 背面幽灵漏出`).toBeGreaterThan(exactHorizon);
          expect(dot, `${view.id} -> ${en} 应高于含安全边际地平线`).toBeGreaterThan(horizonDotThreshold(view.pose.altitude));
        }
      }

      if (view.regionId) {
        const ownCivs = ALL_ITEMS.filter((item) => item.geo.region === view.regionId).map((item) => item.civ.en);
        for (const en of ownCivs) {
          expect(surfacedCivs.has(en), `${view.id} 缺少本区文明 ${en}`).toBe(true);
        }
        expect(findMatchingRegion(view.pose, GLOBE_REGIONS)?.id).toBe(view.regionId);
      }
    }
  });
});

describe('Issue 1647 AABB 48x48 最小穿透轴分离与远景聚类', () => {
  it('西欧与北欧（含不列颠-撒克逊人 96.1 km）及东亚近景在桌面与手机视口均 0 重叠', () => {
    const westEurope = GLOBE_REGIONS.find((r) => r.id === 'west-north-europe')!;
    const eastAsia = GLOBE_REGIONS.find((r) => r.id === 'east-asia')!;

    const cases = [
      { label: '西欧桌面 1200x540', region: westEurope, stage: { width: 1200, height: 540 } },
      { label: '西欧手机 328x420', region: westEurope, stage: { width: 328, height: 420 } },
      { label: '东亚桌面 1200x540', region: eastAsia, stage: { width: 1200, height: 540 } },
      { label: '东亚手机 328x420', region: eastAsia, stage: { width: 328, height: 420 } },
    ];

    for (const c of cases) {
      expect(c.region.camera.altitude).toBeLessThanOrEqual(CLUSTER_ALTITUDE_THRESHOLD);
      const markers = computeGlobeMarkers(ALL_ITEMS, c.region.camera, c.stage, ALL_EN, false, null);
      expect(
        markers.every((m) => m.kind === 'pin'),
        `${c.label} 近景应全部展开`,
      ).toBe(true);

      const pins = markers as SinglePinLayout[];
      expect(countHitboxOverlaps(pins, HITBOX), `${c.label} 存在 44x44 重叠`).toBe(0);

      for (const pin of pins) {
        expect(pin.x, `${c.label} ${pin.en} x 越界`).toBeGreaterThanOrEqual(24);
        expect(pin.x, `${c.label} ${pin.en} x 越界`).toBeLessThanOrEqual(c.stage.width - 24);
        expect(pin.y, `${c.label} ${pin.en} y 越界`).toBeGreaterThanOrEqual(24);
        const maxBottom = c.stage.height >= 460 ? c.stage.height - 104 : c.stage.height - 24;
        expect(pin.y, `${c.label} ${pin.en} y 越界`).toBeLessThanOrEqual(maxBottom + 0.01);
      }

      if (c.region.id === 'west-north-europe') {
        const britons = pins.find((p) => p.en === 'Britons')!;
        const saxons = pins.find((p) => p.en === 'Saxons')!;
        expect(britons).toBeDefined();
        expect(saxons).toBeDefined();
        const separated = Math.abs(britons.x - saxons.x) >= HITBOX - 0.01 || Math.abs(britons.y - saxons.y) >= HITBOX - 0.01;
        expect(separated, `${c.label} Britons-Saxons 重叠`).toBe(true);
      }
    }
  });

  it('完全重合输入坐标在确定性黄金角扰动下也能完全分离且 0 重叠', () => {
    const stacked: SinglePinLayout[] = ['A', 'B', 'C', 'D', 'E', 'F'].map((en) => ({
      kind: 'pin',
      id: en,
      en,
      anchorX: 300,
      anchorY: 220,
      x: 300,
      y: 220,
      matched: true,
      selected: false,
      leader: false,
    }));
    const resolved = resolvePinCollisions(stacked, { width: 600, height: 480 });
    expect(countHitboxOverlaps(resolved, HITBOX)).toBe(0);
    expect(resolved.some((pin) => pin.leader)).toBe(true);
  });

  it('远景动态聚合计数与筛选 matched/total 同步，唯一命中保持独立不吞没', () => {
    const defaultMarkers = computeGlobeMarkers(ALL_ITEMS, DEFAULT_GLOBE_POSE, { width: 1200, height: 540 }, ALL_EN, false, null);
    const clusters = defaultMarkers.filter((m) => m.kind === 'cluster');
    expect(clusters.length).toBeGreaterThan(0);

    const subset = new Set(['Franks', 'Chinese', 'Byzantines', 'Britons']);
    const filteredMarkers = computeGlobeMarkers(ALL_ITEMS, DEFAULT_GLOBE_POSE, { width: 1200, height: 540 }, subset, true, null);
    const filteredClusters = filteredMarkers.filter((m) => m.kind === 'cluster');
    for (const cluster of filteredClusters) {
      const expectedMatched = cluster.members.filter((en) => subset.has(en)).length;
      expect(cluster.matchedCount).toBe(expectedMatched);
      expect(cluster.totalCount).toBe(cluster.members.length);
    }

    const solo = new Set(['Franks']);
    const soloMarkers = computeGlobeMarkers(ALL_ITEMS, DEFAULT_GLOBE_POSE, { width: 1200, height: 540 }, solo, true, null);
    const franksPin = soloMarkers.find((m) => m.kind === 'pin' && m.en === 'Franks');
    expect(franksPin).toBeDefined();

    // 验证纯函数投影在默认视角对正面中心附近点输出合理屏幕坐标
    const projected = projectPointPure(latLngToUnitVec3(30, 35), DEFAULT_GLOBE_POSE, 1200, 540);
    expect(projected.x).toBeCloseTo(600, 1);
    expect(projected.y).toBeCloseTo(270, 1);
    expect(projected.dot).toBeCloseTo(1, 5);
  });
});

describe('Issue 1647 2K 公有领域纹理资产离线核验', () => {
  it('public/img/globe/ 下 4 张 WebP 均存在、头字节合法且总包不超过 819,200 B', () => {
    const files = ['earth-day.webp', 'earth-bump.webp', 'earth-specular.webp', 'earth-clouds.webp'];
    let totalBytes = 0;

    for (const file of files) {
      const full = join(process.cwd(), 'public', 'img', 'globe', file);
      const stat = statSync(full);
      expect(stat.size, file).toBeGreaterThan(1024);
      totalBytes += stat.size;

      const header = readFileSync(full).subarray(0, 12);
      expect(header.subarray(0, 4).toString('ascii'), `${file} RIFF`).toBe('RIFF');
      expect(header.subarray(8, 12).toString('ascii'), `${file} WEBP`).toBe('WEBP');
    }

    expect(totalBytes).toBeLessThanOrEqual(819_200);
  });
});
