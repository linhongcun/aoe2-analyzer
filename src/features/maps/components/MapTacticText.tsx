/**
 * Issue 1571：行内数值与「数字+单位」自动包裹 .num.nw，确保 360px 窄屏（294px 净宽）零折行且不溢出。
 */
import { Fragment, type ReactNode } from 'react';

const NUM = String.raw`[+\-−]?\d+(?:\.\d+)?`;
const UNIT = String.raw`(?:%|HP|TC|游戏分钟|建筑甲|近防|远防|资源|村民|石|木|金|肉|格|农|座|件|国|条|名|只|击|轮|攻|伤|血|s)(?:\/(?:格|座|分|击))?`;
const PAIR_NUM = String.raw`${NUM}(?:–${NUM})?(?:\s*${UNIT})?`;
const TACTIC_TOKENS = new RegExp(
  [
    String.raw`\bDE(?:\s+Update)?\s+\d+\b`,
    String.raw`\d{4}-\d{2}-\d{2}`,
    String.raw`\+\d+(?:\/\d+)+%`,
    String.raw`\+\d+\/\+\d+`,
    String.raw`\d+TC(?:\s*(?:\/|–)\s*\d+TC)+`,
    String.raw`${NUM}\s*击\s*\/\s*${NUM}s`,
    String.raw`${NUM}\s*\/\s*${NUM}\s*(?:石|木|金|肉|HP)`,
    String.raw`${NUM}(?:–${NUM})?\s*${UNIT}`,
    String.raw`${PAIR_NUM}`,
  ].join('|'),
  'gu',
);

export function MapTacticText({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let cursor = 0;

  for (const match of text.matchAll(TACTIC_TOKENS)) {
    const token = match[0];
    const index = match.index;
    if (!token || index === undefined) continue;
    if (index > cursor) parts.push(<Fragment key={`t-${cursor}`}>{text.slice(cursor, index)}</Fragment>);
    parts.push(
      <span className="num nw" key={`n-${index}`}>
        {token}
      </span>,
    );
    cursor = index + token.length;
  }

  if (cursor < text.length) parts.push(<Fragment key={`t-${cursor}`}>{text.slice(cursor)}</Fragment>);
  return <>{parts}</>;
}
