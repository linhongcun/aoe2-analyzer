type RgbTuple = readonly [number, number, number];

interface GlobeColorPalette {
  spaceDeep: RgbTuple;
  atmoInner: RgbTuple;
  atmoOuter: RgbTuple;
  ink: RgbTuple;
  sky: RgbTuple;
  accent: RgbTuple;
}

const FALLBACK_PALETTE: GlobeColorPalette = {
  spaceDeep: [0.016, 0.031, 0.071],
  atmoInner: [0.369, 0.69, 1.0],
  atmoOuter: [0.145, 0.388, 0.769],
  ink: [0.953, 0.969, 0.988],
  sky: [0.486, 0.769, 1.0],
  accent: [0.953, 0.702, 0.361],
};

function parseCssHexToken(raw: string, fallback: RgbTuple): RgbTuple {
  const trimmed = raw.trim();
  if (!trimmed || trimmed[0] !== '#') return fallback;
  const body = trimmed.slice(1);
  if (body.length !== 6 && body.length !== 8) return fallback;
  const r = Number.parseInt(body.slice(0, 2), 16);
  const g = Number.parseInt(body.slice(2, 4), 16);
  const b = Number.parseInt(body.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return fallback;
  return [r / 255, g / 255, b / 255];
}

/** 运行时从 :root 语义令牌读取深空色阶，保证 globe 子模块零硬编码色值。 */
export function readGlobePalette(): GlobeColorPalette {
  if (typeof window === 'undefined' || typeof document === 'undefined') return FALLBACK_PALETTE;
  const style = window.getComputedStyle(document.documentElement);
  return {
    spaceDeep: parseCssHexToken(style.getPropertyValue('--globe-space-deep'), FALLBACK_PALETTE.spaceDeep),
    atmoInner: parseCssHexToken(style.getPropertyValue('--globe-atmo-inner'), FALLBACK_PALETTE.atmoInner),
    atmoOuter: parseCssHexToken(style.getPropertyValue('--globe-atmo-outer'), FALLBACK_PALETTE.atmoOuter),
    ink: parseCssHexToken(style.getPropertyValue('--globe-ink'), FALLBACK_PALETTE.ink),
    sky: parseCssHexToken(style.getPropertyValue('--globe-sky'), FALLBACK_PALETTE.sky),
    accent: parseCssHexToken(style.getPropertyValue('--globe-accent'), FALLBACK_PALETTE.accent),
  };
}

export const ATMOSPHERE_VERTEX_SHADER = /* glsl */ `
varying vec3 vNormalWorld;
varying vec3 vPositionWorld;

void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vPositionWorld = worldPos.xyz;
  vNormalWorld = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

export const ATMOSPHERE_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uInnerColor;
uniform vec3 uOuterColor;
uniform vec3 uLightDir;

varying vec3 vNormalWorld;
varying vec3 vPositionWorld;

void main() {
  vec3 viewDir = normalize(cameraPosition - vPositionWorld);
  vec3 n = normalize(vNormalWorld);
  float rim = clamp(dot(viewDir, -n) / 0.52, 0.0, 1.0);
  float glow = pow(rim, 3.4);
  float sunFactor = smoothstep(-0.45, 0.75, dot(n, normalize(uLightDir)));
  vec3 tint = mix(uOuterColor, uInnerColor, clamp(rim * 0.85 + sunFactor * 0.25, 0.0, 1.0));
  float alpha = clamp(glow * (0.45 + 0.55 * sunFactor), 0.0, 0.82);
  gl_FragColor = vec4(tint, alpha);
}
`;

interface StarfieldBuffers {
  positions: Float32Array;
  colors: Float32Array;
}

/** 确定性 LCG 伪随机深空星空点云，零外部贴图。 */
export function createStarfieldBuffers(palette: GlobeColorPalette, count = 1400, radius = 18): StarfieldBuffers {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  let state = 164701;
  const nextRand = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };

  for (let i = 0; i < count; i++) {
    const u = nextRand();
    const v = nextRand();
    const theta = u * Math.PI * 2;
    const cosPhi = 2 * v - 1;
    const sinPhi = Math.sqrt(Math.max(0, 1 - cosPhi * cosPhi));
    const r = radius + nextRand() * 6;
    positions[i * 3] = r * sinPhi * Math.cos(theta);
    positions[i * 3 + 1] = r * cosPhi;
    positions[i * 3 + 2] = r * sinPhi * Math.sin(theta);

    const tintPick = nextRand();
    const base = tintPick < 0.68 ? palette.ink : tintPick < 0.9 ? palette.sky : palette.accent;
    const bright = 0.45 + nextRand() * 0.55;
    colors[i * 3] = base[0] * bright;
    colors[i * 3 + 1] = base[1] * bright;
    colors[i * 3 + 2] = base[2] * bright;
  }

  return { positions, colors };
}
