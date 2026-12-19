export const VRAAGMODELLEN = ['standaard', 'astra', 'fable', 'opus', 'sol'] as const;

export type Vraagmodel = (typeof VRAAGMODELLEN)[number];

export interface VraagmodelInstelling {
  model: Vraagmodel;
  standaard: string;
  modellen: Vraagmodel[];
}

export function isVraagmodel(waarde: unknown): waarde is Vraagmodel {
  return VRAAGMODELLEN.some((model) => model === waarde);
}
