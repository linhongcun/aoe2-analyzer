/** issue 2154：一键降至 2D 上限按钮的数字化文本（数字与单位独立不换行）。 */
import type { ReactNode } from 'react';
import type { DuelCapGearValid } from '../../../domain/duelCapCompare';

function Num({ children }: { readonly children: ReactNode }) {
  return <span className="num nw">{children}</span>;
}

export function CapActionText({ gear }: { readonly gear: DuelCapGearValid }) {
  if (gear.mode === 'n') {
    return (
      <>
        切至 <Num>{gear.refA}</Num> vs <Num>{gear.refB}</Num> 查看 2D
      </>
    );
  }
  if (gear.mode === 'r' || gear.mode === 'w') {
    return (
      <>
        一键降至 2D 上限（<Num>{gear.fitBud}</Num>）
      </>
    );
  }
  if (gear.patch.min !== undefined) {
    return (
      <>
        一键降至 2D 上限（<Num>1 村民</Num> × <Num>{gear.fitMins} 分钟</Num>）
      </>
    );
  }
  return (
    <>
      一键降至 2D 上限（<Num>{gear.fitVils} 村民</Num>）
    </>
  );
}
