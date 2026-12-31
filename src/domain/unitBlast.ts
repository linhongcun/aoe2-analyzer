export type BlastModifierKind = 'safe' | 'friendly' | 'decay';

export interface BlastModifier {
  readonly kind: BlastModifierKind;
  readonly label: string;
}

export interface DecodedBlastLevel {
  readonly primary: string;
  readonly modifiers: readonly BlastModifier[];
}

const BASE_LABELS = ['含资源', '含树木', '周边单位', '仅主目标'] as const;
const FLAG_SAFE = 4;
const FLAG_FRIENDLY = 8;
const FLAG_CONE = 32;
const FLAG_DECAY = 64;
const FLAG_DIRECTIONAL = 128;

export function decodeBlastAttackLevel(level: number | undefined): DecodedBlastLevel | null {
  if (typeof level !== 'number' || !Number.isSafeInteger(level) || level < 0) return null;
  if (level <= 3) return { primary: BASE_LABELS[level]!, modifiers: [] };

  const hasDirectional = (level & FLAG_DIRECTIONAL) !== 0;
  const hasCone = (level & FLAG_CONE) !== 0;
  const hasFriendly = (level & FLAG_FRIENDLY) !== 0;
  const hasSafe = !hasFriendly && (level & FLAG_SAFE) !== 0;
  const hasDecay = (level & FLAG_DECAY) !== 0;

  const modifiers: BlastModifier[] = [];
  if (hasFriendly) modifiers.push({ kind: 'friendly', label: '含友军误伤' });
  else if (hasSafe) modifiers.push({ kind: 'safe', label: '免友军误伤' });
  if (hasDecay) modifiers.push({ kind: 'decay', label: '随距离衰减' });

  const primary = hasDirectional
    ? hasCone ? '前向扇形溅射' : '前向直线穿透'
    : modifiers.length > 0 ? '周边单位' : '范围溅射';
  return { primary, modifiers };
}
