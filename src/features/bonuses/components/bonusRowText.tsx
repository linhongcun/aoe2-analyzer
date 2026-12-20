import { Fragment } from 'react';
import type { CivBonusEnt } from '../../../domain/civBonus';
import { BonusText } from '../../../shared/ui/BonusBody';

const KEY_PHRASE_RE = /(提前一个时代|免费)/g;

/** 目录行效果正文：含数字复用非链接 BonusText（CSS 强调 .num）；无数字仅强调原文明示的「提前一个时代」「免费」。 */
export function BonusRowText({ b }: { b: CivBonusEnt }) {
  if (/\d/.test(b.zh)) return <BonusText b={b} linked={false} />;
  const parts = b.zh.split(KEY_PHRASE_RE);
  if (parts.length === 1) return <BonusText b={b} linked={false} />;
  return (
    <>
      {parts.map((part, index) =>
        index % 2 ? (
          <span key={index} className="bg-key nw">
            {part}
          </span>
        ) : (
          <Fragment key={index}>{part}</Fragment>
        ),
      )}
    </>
  );
}
