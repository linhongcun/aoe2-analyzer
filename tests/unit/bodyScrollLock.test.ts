import { afterEach, expect, it } from 'vitest';
import { lockBodyScroll } from '../../src/shared/utils/bodyScrollLock';

const originalDocument = globalThis.document;

function installBody(): { readonly style: { overflow: string } } {
  const body = { style: { overflow: '' } };
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { body } });
  return body;
}

afterEach(() => {
  Object.defineProperty(globalThis, 'document', { configurable: true, value: originalDocument });
});

it('restores the original body overflow exactly once after nested overlays close in any order', () => {
  const body = installBody();
  body.style.overflow = 'hidden';
  const first = lockBodyScroll();
  const second = lockBodyScroll();
  first();
  expect(body.style.overflow).toBe('hidden');
  second();
  expect(body.style.overflow).toBe('hidden');
});

it('restores the pre-lock overflow after all nested overlays close', () => {
  const body = installBody();
  const first = lockBodyScroll();
  const second = lockBodyScroll();
  second();
  expect(body.style.overflow).toBe('hidden');
  first();
  expect(body.style.overflow).toBe('');
});
