import { cameraPositionFromPose, clamp, clampPose, dotVec3, GLOBE_FOV_DEG, interpolatePose, latLngToUnitVec3, MAX_ALTITUDE, MIN_ALTITUDE } from './math';
import { ATMOSPHERE_FRAGMENT_SHADER, ATMOSPHERE_VERTEX_SHADER, createStarfieldBuffers, readGlobePalette } from './shaders';
import type { CameraPose, GlobeSceneCallbacks, GlobeSceneHandle, GlobeTextureUrls, ProjectedPoint, Vec3 } from './types';

/** 零依赖同步探测 WebGL 支持；无 WebGL 时不下载 three 与贴图。 */
export function detectWebGLSupport(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl') ?? canvas.getContext('experimental-webgl');
    if (!gl) return false;
    const webgl = gl as WebGLRenderingContext;
    if (typeof webgl.getExtension === 'function') {
      webgl.getExtension('WEBGL_lose_context')?.loseContext();
    }
    return true;
  } catch {
    return false;
  }
}

interface FlyState {
  from: CameraPose;
  to: CameraPose;
  startMs: number;
  durationMs: number;
}

export async function mountGlobeScene(
  container: HTMLElement,
  options: {
    initialPose: CameraPose;
    reducedMotion: boolean;
    getInitialAutoRotate?: () => boolean;
    textureUrls: GlobeTextureUrls;
    callbacks: GlobeSceneCallbacks;
  },
): Promise<GlobeSceneHandle> {
  const {
    AdditiveBlending,
    AmbientLight,
    BackSide,
    BufferGeometry,
    Color,
    DirectionalLight,
    Float32BufferAttribute,
    Mesh,
    MeshLambertMaterial,
    MeshPhongMaterial,
    NoColorSpace,
    PerspectiveCamera,
    Points,
    PointsMaterial,
    Scene,
    ShaderMaterial,
    SphereGeometry,
    SRGBColorSpace,
    TextureLoader,
    Vector3,
    WebGLRenderer,
  } = await import('three');

  const palette = readGlobePalette();
  const width = Math.max(1, container.clientWidth);
  const height = Math.max(1, container.clientHeight);

  const renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(width, height, false);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.setClearColor(new Color(palette.spaceDeep[0], palette.spaceDeep[1], palette.spaceDeep[2]), 1);

  const canvas = renderer.domElement;
  canvas.className = 'civ-globe-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  container.appendChild(canvas);

  const scene = new Scene();
  const camera = new PerspectiveCamera(GLOBE_FOV_DEG, width / height, 0.1, 100);

  const starData = createStarfieldBuffers(palette, 1400, 18);
  const starGeo = new BufferGeometry();
  starGeo.setAttribute('position', new Float32BufferAttribute(starData.positions, 3));
  starGeo.setAttribute('color', new Float32BufferAttribute(starData.colors, 3));
  const starMat = new PointsMaterial({ size: 0.15, vertexColors: true, transparent: true, opacity: 0.88, depthWrite: false });
  const stars = new Points(starGeo, starMat);
  scene.add(stars);

  let disposed = false;
  let contextLost = false;
  const onTextureError = () => {
    if (!disposed) options.callbacks.onError();
  };

  const loader = new TextureLoader();
  const maxAniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  const dayTex = loader.load(options.textureUrls.day, undefined, undefined, onTextureError);
  dayTex.colorSpace = SRGBColorSpace;
  dayTex.anisotropy = maxAniso;

  const bumpTex = loader.load(options.textureUrls.bump, undefined, undefined, onTextureError);
  bumpTex.colorSpace = NoColorSpace;
  bumpTex.anisotropy = maxAniso;

  const specTex = loader.load(options.textureUrls.specular, undefined, undefined, onTextureError);
  specTex.colorSpace = NoColorSpace;

  const cloudsTex = loader.load(options.textureUrls.clouds, undefined, undefined, onTextureError);
  cloudsTex.colorSpace = NoColorSpace;

  const earthGeo = new SphereGeometry(1, 64, 48);
  const earthMat = new MeshPhongMaterial({
    map: dayTex,
    bumpMap: bumpTex,
    bumpScale: 0.025,
    specularMap: specTex,
    specular: new Color(palette.atmoInner[0] * 0.38, palette.atmoInner[1] * 0.38, palette.atmoInner[2] * 0.38),
    shininess: 22,
  });
  const earthMesh = new Mesh(earthGeo, earthMat);
  scene.add(earthMesh);

  const cloudGeo = new SphereGeometry(1.012, 48, 36);
  const cloudMat = new MeshLambertMaterial({
    color: new Color(palette.ink[0], palette.ink[1], palette.ink[2]),
    alphaMap: cloudsTex,
    transparent: true,
    opacity: 0.38,
    depthWrite: false,
  });
  const cloudMesh = new Mesh(cloudGeo, cloudMat);
  scene.add(cloudMesh);

  const atmoGeo = new SphereGeometry(1.12, 48, 36);
  const lightDir = new Vector3(1, 0.45, 0.7).normalize();
  const atmoMat = new ShaderMaterial({
    vertexShader: ATMOSPHERE_VERTEX_SHADER,
    fragmentShader: ATMOSPHERE_FRAGMENT_SHADER,
    uniforms: {
      uInnerColor: { value: new Color(palette.atmoInner[0], palette.atmoInner[1], palette.atmoInner[2]) },
      uOuterColor: { value: new Color(palette.atmoOuter[0], palette.atmoOuter[1], palette.atmoOuter[2]) },
      uLightDir: { value: lightDir },
    },
    side: BackSide,
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false,
  });
  const atmoMesh = new Mesh(atmoGeo, atmoMat);
  scene.add(atmoMesh);

  const ambient = new AmbientLight(new Color(palette.ink[0], palette.ink[1], palette.ink[2]), 0.68);
  scene.add(ambient);

  const keyLight = new DirectionalLight(new Color(palette.ink[0], palette.ink[1], palette.ink[2]), 1.9);
  scene.add(keyLight);

  const rimLight = new DirectionalLight(new Color(palette.atmoInner[0], palette.atmoInner[1], palette.atmoInner[2]), 0.45);
  scene.add(rimLight);

  let pose: CameraPose = clampPose(options.initialPose);
  let reducedMotion = options.reducedMotion;
  let autoRotate = !reducedMotion && (options.getInitialAutoRotate ? options.getInitialAutoRotate() : true);
  let hoverPaused = false;
  let flyState: FlyState | null = null;
  let velLat = 0;
  let velLng = 0;
  let stageW = width;
  let stageH = height;
  let rafId = 0;
  let lastTimeMs = performance.now();

  const activePointers = new Map<number, { x: number; y: number }>();
  let lastPinchDist: number | null = null;
  const scratchVec = new Vector3();

  const stopMotionByUser = () => {
    flyState = null;
    if (autoRotate) {
      autoRotate = false;
      options.callbacks.onUserInteract();
    }
  };

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    canvas.setPointerCapture(event.pointerId);
    activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    velLat = 0;
    velLng = 0;
    stopMotionByUser();
    if (activePointers.size === 2) {
      const pts = [...activePointers.values()];
      lastPinchDist = Math.hypot(pts[1]!.x - pts[0]!.x, pts[1]!.y - pts[0]!.y);
    } else {
      lastPinchDist = null;
    }
  };

  const onPointerMove = (event: PointerEvent) => {
    const prev = activePointers.get(event.pointerId);
    if (!prev) return;
    const dx = event.clientX - prev.x;
    const dy = event.clientY - prev.y;
    activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (activePointers.size === 1) {
      const speed = 0.14 + pose.altitude * 0.08;
      const dLng = -dx * speed;
      const dLat = dy * speed;
      pose = clampPose({ lat: pose.lat + dLat, lng: pose.lng + dLng, altitude: pose.altitude });
      velLng = dLng;
      velLat = dLat;
    } else if (activePointers.size === 2) {
      const pts = [...activePointers.values()];
      const dist = Math.hypot(pts[1]!.x - pts[0]!.x, pts[1]!.y - pts[0]!.y);
      if (lastPinchDist !== null && dist > 1) {
        const ratio = lastPinchDist / dist;
        pose = clampPose({ lat: pose.lat, lng: pose.lng, altitude: clamp(pose.altitude * ratio, MIN_ALTITUDE, MAX_ALTITUDE) });
      }
      lastPinchDist = dist;
    }
  };

  const releasePointer = (event: PointerEvent) => {
    activePointers.delete(event.pointerId);
    if (activePointers.size < 2) lastPinchDist = null;
  };

  const onWheel = (event: WheelEvent) => {
    event.preventDefault();
    stopMotionByUser();
    const step = clamp(event.deltaY * 0.0014, -0.35, 0.35);
    pose = clampPose({ lat: pose.lat, lng: pose.lng, altitude: pose.altitude + step });
  };

  const onContextLost = (event: Event) => {
    event.preventDefault();
    contextLost = true;
    cancelAnimationFrame(rafId);
    rafId = 0;
    options.callbacks.onContextLost();
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', releasePointer);
  canvas.addEventListener('pointercancel', releasePointer);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('webglcontextlost', onContextLost);

  const resize = () => {
    const nextW = Math.max(1, container.clientWidth);
    const nextH = Math.max(1, container.clientHeight);
    if (nextW === stageW && nextH === stageH) return;
    stageW = nextW;
    stageH = nextH;
    camera.aspect = stageW / stageH;
    camera.updateProjectionMatrix();
    renderer.setSize(stageW, stageH, false);
  };

  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize);
  observer?.observe(container);

  const syncCameraAndLights = () => {
    const camPos = cameraPositionFromPose(pose);
    camera.position.set(camPos.x, camPos.y, camPos.z);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();

    const sunPos = cameraPositionFromPose(clampPose({ lat: pose.lat + 18, lng: pose.lng + 32, altitude: 5 }));
    keyLight.position.set(sunPos.x, sunPos.y, sunPos.z);
    lightDir.set(sunPos.x, sunPos.y, sunPos.z).normalize();

    const rimPos = cameraPositionFromPose(clampPose({ lat: -pose.lat * 0.5, lng: pose.lng - 140, altitude: 4 }));
    rimLight.position.set(rimPos.x, rimPos.y, rimPos.z);
  };

  const projectPoint = (point: Vec3): ProjectedPoint => {
    const camUnit = latLngToUnitVec3(pose.lat, pose.lng);
    scratchVec.set(point.x, point.y, point.z).project(camera);
    return {
      x: (scratchVec.x * 0.5 + 0.5) * stageW,
      y: (-scratchVec.y * 0.5 + 0.5) * stageH,
      ndcZ: scratchVec.z,
      dot: dotVec3(point, camUnit),
    };
  };

  const tick = (nowMs: number) => {
    if (disposed || contextLost) return;
    const dtSec = clamp((nowMs - lastTimeMs) / 1000, 0, 0.1);
    lastTimeMs = nowMs;

    if (flyState) {
      const elapsed = nowMs - flyState.startMs;
      const progress = flyState.durationMs <= 0 ? 1 : elapsed / flyState.durationMs;
      pose = interpolatePose(flyState.from, flyState.to, progress);
      if (progress >= 1) flyState = null;
    } else if (activePointers.size === 0) {
      if (!reducedMotion && (Math.abs(velLat) > 0.005 || Math.abs(velLng) > 0.005)) {
        pose = clampPose({ lat: pose.lat + velLat, lng: pose.lng + velLng, altitude: pose.altitude });
        const damping = Math.pow(0.88, dtSec * 60);
        velLat *= damping;
        velLng *= damping;
      } else {
        velLat = 0;
        velLng = 0;
        if (autoRotate && !reducedMotion && !hoverPaused) {
          pose = clampPose({ lat: pose.lat, lng: pose.lng + dtSec * 2.6, altitude: pose.altitude });
        }
      }
    }

    if (!reducedMotion) {
      cloudMesh.rotation.y += dtSec * 0.008;
    }

    syncCameraAndLights();
    renderer.render(scene, camera);
    options.callbacks.onFrame(pose, projectPoint, { width: stageW, height: stageH }, { interacting: activePointers.size > 0, flying: flyState !== null });
    rafId = requestAnimationFrame(tick);
  };

  syncCameraAndLights();
  renderer.render(scene, camera);
  options.callbacks.onFrame(pose, projectPoint, { width: stageW, height: stageH }, { interacting: false, flying: false });
  options.callbacks.onReady();
  rafId = requestAnimationFrame(tick);

  return {
    flyTo(target, opts) {
      const next = clampPose(target);
      velLat = 0;
      velLng = 0;
      if (opts?.instant || reducedMotion) {
        flyState = null;
        pose = next;
        return;
      }
      flyState = {
        from: { ...pose },
        to: next,
        startMs: performance.now(),
        durationMs: opts?.durationMs ?? 720,
      };
    },
    zoomBy(deltaAltitude) {
      flyState = null;
      pose = clampPose({ lat: pose.lat, lng: pose.lng, altitude: pose.altitude + deltaAltitude });
    },
    setAutoRotate(enabled) {
      autoRotate = enabled && !reducedMotion;
    },
    setHoverPaused(paused) {
      hoverPaused = paused;
    },
    setReducedMotion(nextReduced) {
      reducedMotion = nextReduced;
      if (reducedMotion) {
        autoRotate = false;
        velLat = 0;
        velLng = 0;
        if (flyState) {
          pose = flyState.to;
          flyState = null;
        }
      }
    },
    isInteracting() {
      return activePointers.size > 0;
    },
    getPose() {
      return { ...pose };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(rafId);
      observer?.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', releasePointer);
      canvas.removeEventListener('pointercancel', releasePointer);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      starGeo.dispose();
      starMat.dispose();
      earthGeo.dispose();
      earthMat.dispose();
      cloudGeo.dispose();
      cloudMat.dispose();
      atmoGeo.dispose();
      atmoMat.dispose();
      dayTex.dispose();
      bumpTex.dispose();
      specTex.dispose();
      cloudsTex.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}
