/** Pinned complete Khmer raw families, separate from the simulation logic. */
import { datCmd, disableTechCmds, rawDatTech, stdFarmPhysical, type RawDatTeam, type RawDatTech, type RawDatTree, type RawFarmPhysical } from './civEcoSourceHelpers';

const HOUSES = [70, 463, 464, 465];

export const KHMER_FIXED_SOURCE: {
  khmerFarm: RawFarmPhysical;
  tree: RawDatTree;
  team: RawDatTeam;
  techs: Record<string, RawDatTech>;
  names: Record<string, string>;
} = {
  khmerFarm: stdFarmPhysical(28),
  tree: {
    civId: 28,
    treeId: 646,
    commands: [
      ...disableTechCmds([264, 215, 265, 437, 244, 54, 64, 608, 319, 230, 439, 320, 77, 15, 221, 373, 188, 716, 875, 1138, 1142, 910]),
      datCmd(8, 630, 12, -1, 1),
      datCmd(8, 631, 12, -1, 1),
    ],
  },
  team: {
    civId: 28,
    teamId: 647,
    commands: [279, 542].flatMap((u) => [1, 12, 23].map((c) => datCmd(4, u, -1, c, 1))),
  },
  techs: {
    638: rawDatTech(638, 28, -1),
    654: rawDatTech(654, 28, 690, [], 0, [datCmd(1, 33, 0, -1, 50), ...[214, 259].map((u) => datCmd(5, u, -1, 13, Math.fround(0.95)))]),
    657: rawDatTech(657, 28, 693, [], 0, [...HOUSES.map((u) => datCmd(4, u, -1, 2, 5)), ...HOUSES.map((u) => datCmd(0, u, -1, 30, 1))]),
    672: rawDatTech(672, 28, 703, [], 0, [1132, 1134].map((u) => datCmd(5, u, -1, 5, Math.fround(1.1)))),
  },
  names: {
    638: 'Khmer requirement',
    654: 'C-Bonus, Instant Farmers',
    657: 'C-Bonus, Houses garrison',
    672: 'C-Bonus, Battle Ele 10% faster',
  },
};
