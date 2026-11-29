import { createElement as h } from 'react';
import { act, create } from 'react-test-renderer';
import { describe, expect, it } from 'vitest';
import { useTreeNodePreview } from '../../src/features/tree/components/useTreeNodePreview';

function Probe() {
  const preview = useTreeNodePreview({ contextKey: 'node' });
  return h('span', { 'data-active': preview.active ? 'yes' : 'no' }, preview.touchPreferred ? 'touch' : 'not-touch');
}

describe('#1696 node 环境安全降级', () => {
  it('hook 在 Vitest 默认 node 环境不注册 DOM 依赖、不渲染 active，也不抛错', async () => {
    let renderer: ReturnType<typeof create> | undefined;
    await act(async () => {
      renderer = create(h(Probe));
    });
    expect(renderer).toBeDefined();
    expect(renderer!.root.findByType('span').props['data-active']).toBe('no');
    expect(renderer!.root.findByType('span').children).toEqual(['not-touch']);
    await act(async () => renderer!.unmount());
  });
});
