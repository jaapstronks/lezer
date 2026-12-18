/** Availability of the built-in features, independent of stored model preferences. */
export interface AiBeschikbaarheid {
  vraag: boolean;
  opzoeken: boolean;
  inhoud: boolean;
}

export const AI_CONTEXT = Symbol('lezer-ai');
