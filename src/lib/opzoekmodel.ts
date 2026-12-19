// The model that answers a lookup (LZ-62), set in Instellingen for every device. Only Claude in
// this version: `claude -p` without tools, so a fast model is enough.
export const OPZOEKMODELLEN = ['standaard', 'haiku', 'sonnet'] as const;

export type Opzoekmodel = (typeof OPZOEKMODELLEN)[number];

export interface OpzoekmodelInstelling {
  model: Opzoekmodel;
  /** The model `standaard` follows now: the server's LEZER_OPZOEK_MODEL, by name. */
  standaard: string;
  modellen: Opzoekmodel[];
}

export function isOpzoekmodel(waarde: unknown): waarde is Opzoekmodel {
  return OPZOEKMODELLEN.some((model) => model === waarde);
}
