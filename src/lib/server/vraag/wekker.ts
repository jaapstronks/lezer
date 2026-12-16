// The bell between a new task and the worker. annotaties.ts rings it after the transaction that
// wrote a question and its task (LZ-6), import.ts after one that wrote a contents task (LZ-72).
// The worker hangs itself on it when it starts. No worker (tests, a CLI process): ringing does
// nothing, the task waits in the table.
let bel: (() => void) | null = null;

export function wekWerker(): void {
  bel?.();
}

export function hangAanBel(f: (() => void) | null): void {
  bel = f;
}
