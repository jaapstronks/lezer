export class LezerFout extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;
  constructor(status: number, code: string, bericht: string, details?: unknown) {
    super(bericht);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
