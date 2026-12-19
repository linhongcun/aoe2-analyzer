import type { ComponentProps, ReactNode, RefObject } from 'react';
import { CatalogShell } from './CatalogShell';
import { EntityStateBox } from './EntityCatalogParts';

export interface EntityCatalogPageProps {
  /** 页面根锚点 ID（保留 #civs / #units / #buildings / #techs / #maps 等既有 E2E 钩子）。 */
  readonly pageId: string;
  readonly paneClassName?: string;
  readonly rootRef: RefObject<HTMLElement>;
  readonly shell: ComponentProps<typeof CatalogShell>;
  readonly liveNotice?: string;
  readonly hasSidePanel: boolean;
  readonly layoutClassName?: string;
  readonly resultsColClassName?: string;
  readonly resultsHeadingId: string;
  readonly resultsHeadingRef?: RefObject<HTMLHeadingElement>;
  readonly resultsHeadingText: string;
  readonly sortNotice?: ReactNode;
  readonly resultsHint?: ReactNode;
  /** 当处于加载/错误/无效/空集四态时直接渲染统一状态卡，替换 results 主体。 */
  readonly stateBox?: ComponentProps<typeof EntityStateBox> | null;
  readonly results?: ReactNode;
  readonly preview?: ReactNode;
  readonly afterLayout?: ReactNode;
}

const cx = (...parts: readonly (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ');

/** 泛型百科目录页共享渲染骨架：完整透传页面 ID、工具栏、状态卡、桌面右栏/窄屏抽屉速览与 E2E 类钩子。 */
export function EntityCatalogPage({
  pageId,
  paneClassName,
  rootRef,
  shell,
  liveNotice = '',
  hasSidePanel,
  layoutClassName,
  resultsColClassName,
  resultsHeadingId,
  resultsHeadingRef,
  resultsHeadingText,
  sortNotice,
  resultsHint,
  stateBox,
  results,
  preview,
  afterLayout,
}: EntityCatalogPageProps) {
  return (
    <section ref={rootRef} id={pageId} className={cx('pane ec-catalog-pane', paneClassName)}>
      <CatalogShell {...shell} />
      <span className="ec-sr" role="status" aria-live="polite" aria-atomic="true">
        {liveNotice}
      </span>
      <div className={cx('ec-layout', hasSidePanel && 'has-side-panel', layoutClassName)}>
        <section className={cx('ec-results-col', resultsColClassName)} aria-labelledby={resultsHeadingId}>
          <h2 ref={resultsHeadingRef} id={resultsHeadingId} className="ec-sr" tabIndex={-1}>
            {resultsHeadingText}
          </h2>
          {sortNotice}
          {!stateBox && resultsHint}
          {stateBox ? <EntityStateBox {...stateBox} /> : results}
        </section>
        {preview}
      </div>
      {afterLayout}
    </section>
  );
}
