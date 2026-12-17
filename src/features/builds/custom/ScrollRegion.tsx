import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

export interface ScrollRegionProps {
  readonly className: string;
  readonly label: string;
  readonly testId?: string;
  readonly resetKey?: string | number | null;
  readonly onEscape?: () => void;
  readonly children: ReactNode;
}

export function ScrollRegion({ className, label, testId, resetKey, onEscape, children }: ScrollRegionProps) {
  const nodeRef = useRef<HTMLDivElement | null>(null);
  const measureRef = useRef<(() => void) | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  const [overflowing, setOverflowing] = useState(false);

  const bindNode = useCallback((node: HTMLDivElement | null) => {
    cleanupRef.current?.();
    cleanupRef.current = null;
    nodeRef.current = node;
    if (!node) return;

    const update = () => {
      const next = node.scrollHeight > node.clientHeight + 1 || node.scrollWidth > node.clientWidth + 1;
      setOverflowing((prev) => (prev === next ? prev : next));
    };
    measureRef.current = update;
    const frame = requestAnimationFrame(update);
    const settle = window.setTimeout(update, 150);
    const resizeObserver = new ResizeObserver(update);
    resizeObserver.observe(node);
    const mutationObserver = new MutationObserver(update);
    mutationObserver.observe(node, { childList: true, subtree: true, characterData: true, attributes: true });
    cleanupRef.current = () => {
      measureRef.current = null;
      cancelAnimationFrame(frame);
      window.clearTimeout(settle);
      resizeObserver.disconnect();
      mutationObserver.disconnect();
    };
  }, []);

  useEffect(
    () => () => {
      cleanupRef.current?.();
      cleanupRef.current = null;
      nodeRef.current = null;
    },
    [],
  );

  useEffect(() => {
    const node = nodeRef.current;
    if (node) node.scrollTop = 0;
    const frame = requestAnimationFrame(() => measureRef.current?.());
    return () => cancelAnimationFrame(frame);
  }, [resetKey]);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' && onEscape) {
      event.preventDefault();
      onEscape();
      return;
    }
    if (event.target !== event.currentTarget) return;
    const node = event.currentTarget;
    const lineStep = 40;
    const pageStep = Math.max(40, node.clientHeight - lineStep);
    let handled = true;
    if (event.key === 'ArrowDown') node.scrollTop += lineStep;
    else if (event.key === 'ArrowUp') node.scrollTop -= lineStep;
    else if (event.key === 'PageDown') node.scrollTop += pageStep;
    else if (event.key === 'PageUp') node.scrollTop -= pageStep;
    else if (event.key === 'Home') node.scrollTop = 0;
    else if (event.key === 'End') node.scrollTop = node.scrollHeight;
    else handled = false;
    if (handled) event.preventDefault();
  };

  return (
    <div
      ref={bindNode}
      className={className}
      role="group"
      aria-label={label}
      data-testid={testId}
      tabIndex={overflowing ? 0 : undefined}
      onKeyDown={handleKeyDown}
    >
      {children}
    </div>
  );
}
