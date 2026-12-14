import { useEffect, useState } from 'react';

/** 跟踪表单输入聚焦，并在移动可视视口变化时保持当前控件可见。 */
export function useSandboxInputFocusVisibility(): boolean {
  const [inputFocused, setInputFocused] = useState(false);

  useEffect(() => {
    const editable = () => document.activeElement instanceof HTMLElement && document.activeElement.matches('input, textarea, select');
    const onFocusIn = (event: FocusEvent) => {
      if (event.target instanceof HTMLElement && event.target.matches('input, textarea, select')) setInputFocused(true);
    };
    const onFocusOut = () => requestAnimationFrame(() => setInputFocused(editable()));
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    return () => {
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
    };
  }, []);

  useEffect(() => {
    if (!inputFocused || !window.visualViewport) return;
    const keepFocusedControlVisible = () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.scrollIntoView({ block: 'center' });
    };
    window.visualViewport.addEventListener('resize', keepFocusedControlVisible);
    return () => {
      window.visualViewport?.removeEventListener('resize', keepFocusedControlVisible);
    };
  }, [inputFocused]);

  return inputFocused;
}
