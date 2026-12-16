// Lezer's narrow types for foliate-js epub.js: only what src/ uses. See UPSTREAM.md.
export interface TocItem {
  label?: string | null;
  href?: string | null;
  subitems?: TocItem[] | null;
}

export interface Section {
  /** Path of the spine item inside the EPUB, resolved against the OPF. */
  id: string;
  /** Spine step, e.g. `/6/10`. */
  cfi: string;
  linear?: string | null;
  createDocument(): Promise<Document>;
}

export interface ManifestItem {
  href: string;
  id: string;
  mediaType: string;
}

export interface Loader {
  loadText(name: string): Promise<string | null> | string | null;
  loadBlob(name: string, type?: string): Promise<Blob | null> | Blob | null;
  getSize(name: string): number;
}

export class EPUB {
  constructor(loader: Loader);
  init(): Promise<this>;
  sections: Section[];
  toc?: TocItem[] | null;
  /** Language maps and contributor objects as foliate parses them from the OPF. */
  metadata: Record<string, unknown>;
  resources: { cover?: ManifestItem; getItemByHref(href: string): ManifestItem | undefined };
}
