import { Fragment } from 'react';
import { NumWrappedText } from '../../../shared/ui/widgets';

/** 文明详情页加成正文：默认与共享 NumWrappedText 一致；emphasis 仅对卡片启用，「免费」整词以强调色高亮且不折行。 */
export function CivBonusText({ text, emphasis = false }: { text: string; emphasis?: boolean }) {
  if (!emphasis) return <NumWrappedText text={text} />;
  const parts = text.split('免费');
  return (
    <>
      {parts.map((part, index) => (
        <Fragment key={index}>
          {index > 0 && <span className="nw civ-bonus-free">免费</span>}
          <NumWrappedText text={part} />
        </Fragment>
      ))}
    </>
  );
}
