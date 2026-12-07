/** Pinned 638 incoming branches and current Khmer building availability witnesses. */
import { datCmd, rawDatTech, type RawDatTech } from './civEcoSourceHelpers';

export const KHMER_FIXED_PREREQUISITES: { civId: number; nodes: Record<string, RawDatTech> } = {
  civId: 28,
  nodes: {
    216: rawDatTech(216, -1, 205, [110, 638, 1357], 1, [datCmd(2, 50, 1, -1, 0), datCmd(2, 1187, 1, -1, 0)]),
    659: rawDatTech(659, -1, -1, [120, 638, 1357], 1),
    660: rawDatTech(660, -1, -1, [135, 638], 1),
    661: rawDatTech(661, -1, -1, [142, 638], 1),
    666: rawDatTech(666, -1, -1, [110, 638, 1357], 1),
    667: rawDatTech(667, -1, -1, [122, 638, 291], 1),
    668: rawDatTech(668, -1, -1, [106, 638], 1),
    25: rawDatTech(25, -1, 466, [101, 667], 2, [datCmd(2, 101, 1, -1, 0)]),
    147: rawDatTech(147, -1, 147, [101, 667], 2, [datCmd(2, 87, 1, -1, 0)]),
    148: rawDatTech(148, -1, 150, [101, 666], 2, [datCmd(2, 84, 1, -1, 0)]),
  },
};
