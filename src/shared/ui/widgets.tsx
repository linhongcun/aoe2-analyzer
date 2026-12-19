import { Fragment, type CompositionEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useCore } from '../../data/hooks';
import { linkify } from '../../domain/linker';
import { Icon } from './Icon';

const SIGN_OR_MUL = String.raw`(?:[#+＋−-]\s*|×\s*)?`;
const NUM_ATOM = String.raw`${SIGN_OR_MUL}\d+(?:\.\d+)?`;
const NUM_PART = String.raw`${NUM_ATOM}(?:\s*\/\s*${NUM_ATOM}|\s*[–—]\s*${NUM_ATOM}|-(?=\d)${NUM_ATOM})*`;
const UNIT_PART = String.raw`%|HP\/min\b|DPS\b|HP\/游戏分钟|HP\/游戏秒|HP\/分|HP\b|金\/分|食\/分|食物\/秒|个村民|名村民|人口空间|人口|生命值|每分钟|秒|分钟|木材|食物|黄金|石料|资源|头绵羊|个模板|艘渔船|艘|格溅射|格范围内|格范围|射程|攻击力|攻击|护甲|格|片果树丛|片|个单位|个|项|枚圣物|枚|箭|攻|甲|木|食|金|倍|维|轴|国|种|档`;
const NUM_UNIT_RE = new RegExp(`(${NUM_PART}(?:\\s*(?:${UNIT_PART}))?)`, 'g');

/** 按捕获组正则切分文本，奇数段包裹 .num.nw；可选自定义每段渲染。 */
export function SplitNumText({ text, pattern = NUM_UNIT_RE, renderPart }: { text: string; pattern?: RegExp; renderPart?: (part: string) => ReactNode }) {
  return (
    <>
      {text.split(pattern).map((part, index) => {
        const content = renderPart ? renderPart(part) : part;
        return index % 2 ? <span className="num nw" key={index}>{content}</span> : <Fragment key={index}>{content}</Fragment>;
      })}
    </>
  );
}

/** 将文本中的符号/斜杠数值与「数字+单位」包裹 .num.nw，避免窄屏折行。 */
export function NumWrappedText({ text }: { text: string }) {
  return <SplitNumText text={text} />;
}

/** 自动链接单位/科技名称；nl=true 时把换行渲染为 <br>；wrapNums=true 时对非链接文本包裹 .num.nw */
export function Linked({ text, nl, wrapNums = false }: { text: string; nl?: boolean; wrapNums?: boolean }) {
  const core = useCore();
  const segs = core ? linkify(text, core.linker) : [{ text }];
  const renderLine = (line: string) => (wrapNums ? <NumWrappedText text={line} /> : line);
  const br = (s: string) =>
    nl ? s.split('\n').map((p, i) => <Fragment key={i}>{i > 0 && <br />}{renderLine(p)}</Fragment>) : renderLine(s);
  return (
    <>
      {segs.map((s, i) =>
        s.href ? (
          <Link key={i} className={s.kind === 'tech' ? 'ulink tlink' : 'ulink'} to={'/' + s.href}>{s.text}</Link>
        ) : (
          <Fragment key={i}>{br(s.text)}</Fragment>
        ),
      )}
    </>
  );
}

export function Join({ items, sep }: { items: ReactNode[]; sep: ReactNode }) {
  return <>{items.map((x, i) => <Fragment key={i}>{i > 0 && sep}{x}</Fragment>)}</>;
}

export function SearchInput({
  id, value, onChange, placeholder, describedBy, label,
  onCompositionStart, onCompositionEnd, onKeyDown,
}: {
  id: string; value: string; onChange: (v: string) => void; placeholder: string; describedBy?: string; label?: string;
  onCompositionStart?: (e: CompositionEvent<HTMLInputElement>) => void;
  onCompositionEnd?: (e: CompositionEvent<HTMLInputElement>) => void;
  onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void;
}) {
  return (
    <span className="sw">
      <Icon name="search" className="ic sic" />
      <input
        id={id}
        value={value}
        placeholder={placeholder}
        aria-label={label}
        aria-describedby={describedBy}
        onChange={(e) => onChange(e.target.value)}
        onCompositionStart={onCompositionStart}
        onCompositionEnd={onCompositionEnd}
        onKeyDown={onKeyDown}
      />
    </span>
  );
}
export const Loading = () => <p className="note">加载中…</p>;
