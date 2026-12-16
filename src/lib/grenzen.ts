// Every limit the API, import and CLI enforce, in one place (docs/reference/api.md § Grenzen).
// Loose copies of these numbers stay out of the rest of src/.

export const GRENZEN = {
  /** Upload body: the EPUB file itself. */
  uploadBytes: 100 * 1024 * 1024,
  /** Sum of the uncompressed sizes of every entry in the EPUB. */
  uitgepaktBytes: 500 * 1024 * 1024,
  /** Entries in the EPUB's zip directory. */
  zipItems: 10_000,
  /**
   * One text document that goes into the parser (a spine item, the OPF, nav, NCX, encryption.xml),
   * uncompressed. A whole book in one XHTML file is a few MB.
   */
  tekstdocumentBytes: 16 * 1024 * 1024,
  /**
   * Sum of the spine's text documents, uncompressed, as the zip declares them. Every one goes
   * through jsdom and its text is held until the import is written, so the book as a whole needs
   * a cap of its own; a long real book is a few tens of MB at most.
   */
  tekstTotaalBytes: 64 * 1024 * 1024,
  /**
   * How deep elements may nest in one parsed document (OPF, nav, NCX, a section), measured
   * before jsdom builds it (server/nesting.ts). jsdom's cost grows with the square of the depth;
   * real books stay under 20 (LZ-9).
   */
  nestingDiepte: 256,
  /**
   * Elements the parser may build from one document beyond one per character. Only HTML's
   * rebuilding of formatting elements gets anywhere near that.
   */
  elementenMarge: 10_000,
  /** Book title, author and language as stored and listed; longer is cut off. */
  titelTekens: 500,
  auteurTekens: 500,
  taalTekens: 35,
  /** Table of contents: entries in total, nesting depth and title length; the rest is dropped. */
  inhoudItems: 5_000,
  inhoudDiepte: 8,
  inhoudTitelTekens: 500,
  /**
   * A contents of our own (LZ-70): headings per book, how deep they nest, the request body, and
   * how many refused headings one answer lists.
   */
  eigenInhoudKoppen: 2_000,
  eigenInhoudNiveaus: 6,
  eigenInhoudBytes: 1024 * 1024,
  eigenInhoudFouten: 25,
  /** Characters per `lees` page. */
  leesMax: 20_000,
  leesStandaard: 8_000,
  /** Search hits per request. */
  zoekTreffers: 20,
  zoekVraagTekens: 200,
  citaatTekens: 1_000,
  /** `voor`/`na` a caller may send with a quote. */
  contextTekens: 64,
  /** Context the server stores and shows around a quote, per side. */
  contextOpslagTekens: 40,
  /** Candidates listed with citaat_dubbel. */
  kandidaten: 5,
  /**
   * Hits whose CFI is compared with the one the reader sent, when a quote occurs more often.
   * A reader selects a few words at least; more hits than this and it must send voor/na.
   */
  dubbelMetCfi: 200,
  /**
   * Hits the server counts when it anchors a quote, over the whole book and again with voor/na.
   * Above this it stops and says "more than"; one letter on a 21 MB book used to list 3.6 million
   * hits and some 565 MB of heap (LZ-10). Above dubbelMetCfi.
   */
  trefferPlafond: 1_000,
  /** A CFI the reader sends along; real ones are a few hundred characters at most. */
  cfiTekens: 2_000,
  notitieTekens: 20_000,
  /** The opening words of the page a bookmark stores, for the list in the reader (LZ-26). */
  fragmentTekens: 200,
  /** Rows per sync page. */
  syncStandaard: 500,
  syncMax: 1_000,
  /** JSON request bodies other than uploads. */
  jsonBytes: 64 * 1024,
  apparaatNaamTekens: 64,
  /**
   * Annotation ids one `wijzig` or `verwijder` of the CLI or MCP takes (LZ-33). The client sends
   * one request per id, so this bounds a call's duration, not a server cost.
   */
  bulkAnnotaties: 100,
  /** Messages the task of one question may place in its thread (LZ-6). */
  taakBerichten: 3,
  /** Hard time limit of one question's agent, then SIGTERM; SIGKILL after the grace period. */
  taakTijdMs: 5 * 60 * 1000,
  taakNadoodMs: 10 * 1000,
  /**
   * The contents of an imported book (LZ-72, server/inhoudtaak/beoordeling.ts). Below
   * inhoudtaakMinTekens of text a book needs none. More than half of the text in stretches over
   * inhoudStukTekens (some 12,000 words) without a heading is no good. The agent that then looks
   * for the headings has a whole book to go through, so it gets longer than a question.
   */
  inhoudtaakMinTekens: 20_000,
  inhoudStukTekens: 70_000,
  inhoudtaakTijdMs: 15 * 60 * 1000,
  /** Book text around the quote that goes into the question's prompt. */
  taakContextTekens: 1_500,
  /**
   * A lookup (LZ-62): the selection, the book text the reader sends per side (it aims at
   * opzoekRondTekens), the answer, and the time limit of its `claude` before SIGTERM, then SIGKILL.
   */
  opzoekSelectieTekens: 300,
  opzoekRondTekens: 400,
  opzoekContextTekens: 600,
  opzoekAntwoordTekens: 600,
  opzoekTijdMs: 20 * 1000,
  opzoekNadoodMs: 2 * 1000,
  /** Lookups running at once; one more gets 429 `even_wachten`. */
  opzoekTegelijk: 2,
  /** POST /api/koppel attempts per minute, all callers together. */
  koppelPogingenPerMinuut: 5,
  /** Minimum length of LEZER_AGENT_TOKEN and LEZER_PAIR_TOKEN. */
  tokenTekens: 32,
} as const;

export type Grenzen = typeof GRENZEN;
