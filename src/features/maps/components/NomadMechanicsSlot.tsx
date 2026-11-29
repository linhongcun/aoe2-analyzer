/** Issue 1649：游牧专属机制动态分包入口（仅依赖主包 civByEn，零 eco.json 体积） */
import { nomadReveal } from '../nomadReveal';
import { NomadRevealView } from './NomadReveal';

export default function NomadMechanicsSlot({ civ }: { civ: string }) {
  const card = nomadReveal(civ);
  if (!card) return null;
  return <NomadRevealView card={card} />;
}
