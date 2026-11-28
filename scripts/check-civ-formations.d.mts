export const FORMATIONS_FILE: string;
export const FORMATION_CONTRACT_FILE: string;

export const GARRISON_LINK_UNIT_RULES: {
  readonly disabledIds: readonly number[];
  readonly suppressedHerdableIds: readonly number[];
  readonly unconditionalSecondaryToPrimary: Readonly<Record<number, number>>;
  readonly feudalOnlySecondaryToPrimary: Readonly<Record<number, number>>;
};

export interface FormationProblem {
  path: string;
  message: string;
}

export interface FormationCatalogIds {
  unit: ReadonlySet<number>;
  building: ReadonlySet<number>;
  tech: ReadonlySet<number>;
}

export function garrisonLinkProblems(href: unknown, path?: string): FormationProblem[];
export function formationProblems(content: unknown, contract: unknown, catalogIds?: FormationCatalogIds): FormationProblem[];
