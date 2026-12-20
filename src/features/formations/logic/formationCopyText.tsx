import type { ReactNode } from 'react';

const NUM_UNIT_SRC = String.raw`\d+(?:[.,]\d+)?\s*(?:食|木|金|石|名|批|座|级|秒|格|点|血|%)`;
const PROTECTED_PHRASES = [
  '训练 0 金',
  '研究后训练免金',
  '精锐黑檀木步弓手',
  '精锐瓦兰吉卫队',
  '精锐马扎尔骠骑',
  '精锐草原枪兵',
  '重型火箭推车',
  '精锐贵族铁骑',
  '精锐飞刀女兵',
  '精锐蔷琵战士',
  '精锐骆驼射手',
  '精锐马穆鲁克',
  '科维尼安军队',
  '马扎尔骠骑',
  '波斯步弓手',
  '精锐掷矛手',
  '精锐掷斧兵',
  '精锐莫纳斯帕',
  '帝王骆驼兵',
  '重装骆驼兵',
  '重装骑射手',
  '重型投石车',
  '中型投石车',
  '重型弩炮',
  '精锐古拉姆',
  '精锐豹勇士',
  '精锐象兵',
  '冠军剑士',
  '轻型骑兵',
  '重装骑士',
  '木材和食物',
  '双线耗金',
  '占城堡队列',
  '仍耗金',
];

const TOKEN_RE = new RegExp(
  `(${NUM_UNIT_SRC}|${PROTECTED_PHRASES.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`,
  'g',
);

const IS_NUM_TOKEN_RE = /^\d|^训练 0 金$/u;

/** 仅保护数字+单位与关键短语不拆行，保留原字符串 textContent 逐字不变。 */
export function renderProtectedCopy(text: string): ReactNode {
  const parts = text.split(TOKEN_RE);
  if (parts.length === 1) return text;
  return parts.map((part, i) => {
    if (!part || i % 2 === 0) return part;
    const cls = IS_NUM_TOKEN_RE.test(part) ? 'num nw' : 'nw';
    return (
      <span key={`${i}-${part}`} className={cls}>
        {part}
      </span>
    );
  });
}
