// Lezer's narrow types for the zip.js bundle foliate-js ships. See ../UPSTREAM.md.
export interface Entry {
  filename: string;
  directory: boolean;
  uncompressedSize: number;
  compressedSize: number;
  getData(writer: { writable: WritableStream<Uint8Array> }): Promise<unknown>;
}

export class BlobReader {
  constructor(blob: Blob);
}

export class ZipReader {
  constructor(reader: BlobReader);
  getEntries(): Promise<Entry[]>;
  /** One entry at a time, so a caller can stop before the whole directory is in memory. */
  getEntriesGenerator(): AsyncGenerator<Entry>;
  close(): Promise<void>;
}

export function configure(options: { useWebWorkers?: boolean }): void;
