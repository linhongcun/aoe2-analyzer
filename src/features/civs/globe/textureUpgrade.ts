import type { Texture, WebGLRenderer } from 'three';

export const HIGH_RES_DAY_ALTITUDE_THRESHOLD = 1;
export const HIGH_RES_DAY_MAX_TEXTURE_SIZE = 4096;
export const MAX_GL_ERROR_DRAIN_ATTEMPTS = 8;

export function canLoadHighResolutionDay(altitude: number, maxTextureSize: number, saveData: boolean): boolean {
  return altitude <= HIGH_RES_DAY_ALTITUDE_THRESHOLD && maxTextureSize >= HIGH_RES_DAY_MAX_TEXTURE_SIZE && !saveData;
}

export function disposeOwnedTexture(texture: Texture, ownedTextures: Set<Texture>): boolean {
  const wasOwned = ownedTextures.delete(texture);
  if (wasOwned) texture.dispose();
  texture.image = null as unknown as typeof texture.image;
  return wasOwned;
}

export type CandidateTexturePreparation =
  | { kind: 'ready' }
  | { kind: 'disposed' | 'context-lost' }
  | { kind: 'gl-errors'; phase: 'preexisting' | 'upload'; errors: readonly number[]; drained: boolean }
  | { kind: 'error-check-threw'; phase: 'preexisting' | 'upload'; error: unknown }
  | { kind: 'init-threw'; error: unknown };

type WebGLContext = WebGLRenderingContext | WebGL2RenderingContext;

interface ErrorDrainResult {
  errors: number[];
  drained: boolean;
  contextLost: boolean;
  error?: unknown;
}

function drainGlErrors(gl: WebGLContext): ErrorDrainResult {
  const errors: number[] = [];
  for (let attempt = 0; attempt < MAX_GL_ERROR_DRAIN_ATTEMPTS; attempt++) {
    if (gl.isContextLost()) return { errors, drained: false, contextLost: true };
    try {
      const error = gl.getError();
      if (error === gl.NO_ERROR) return { errors, drained: true, contextLost: false };
      errors.push(error);
    } catch (error) {
      return { errors, drained: false, contextLost: gl.isContextLost(), error };
    }
  }
  return { errors, drained: false, contextLost: gl.isContextLost() };
}

export function prepareCandidateTexture(
  renderer: Pick<WebGLRenderer, 'initTexture'>,
  gl: WebGLContext,
  texture: Texture,
  isAlive: () => boolean,
): CandidateTexturePreparation {
  if (!isAlive()) return { kind: 'disposed' };
  if (gl.isContextLost()) return { kind: 'context-lost' };

  const before = drainGlErrors(gl);
  if (before.contextLost || gl.isContextLost()) return { kind: 'context-lost' };
  if (before.error !== undefined) return { kind: 'error-check-threw', phase: 'preexisting', error: before.error };
  if (before.errors.length > 0 || !before.drained) {
    return { kind: 'gl-errors', phase: 'preexisting', errors: before.errors, drained: before.drained };
  }
  if (!isAlive()) return { kind: 'disposed' };

  try {
    renderer.initTexture(texture);
  } catch (error) {
    if (gl.isContextLost()) return { kind: 'context-lost' };
    if (!isAlive()) return { kind: 'disposed' };
    return { kind: 'init-threw', error };
  }

  if (!isAlive()) return { kind: 'disposed' };
  if (gl.isContextLost()) return { kind: 'context-lost' };

  const after = drainGlErrors(gl);
  if (after.contextLost || gl.isContextLost()) return { kind: 'context-lost' };
  if (after.error !== undefined) return { kind: 'error-check-threw', phase: 'upload', error: after.error };
  if (after.errors.length > 0 || !after.drained) {
    return { kind: 'gl-errors', phase: 'upload', errors: after.errors, drained: after.drained };
  }

  return { kind: 'ready' };
}

export function prepareAndSwapMaterialMap(
  renderer: Pick<WebGLRenderer, 'initTexture'>,
  gl: WebGLContext,
  material: { map: Texture | null },
  texture: Texture,
  isAlive: () => boolean,
): CandidateTexturePreparation {
  const result = prepareCandidateTexture(renderer, gl, texture, isAlive);
  if (result.kind !== 'ready') return result;
  if (!isAlive()) return { kind: 'disposed' };
  if (gl.isContextLost()) return { kind: 'context-lost' };
  material.map = texture;
  return result;
}
