import type { Houder } from './lib/server/auth.ts';

declare global {
  namespace App {
    interface Locals {
      /** Set by hooks.server.ts for every /api route except /api/koppel. */
      houder?: Houder;
    }
  }
}

export {};
