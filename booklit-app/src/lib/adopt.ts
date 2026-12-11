import type { ImportedBooklet, PublishedEntry } from '@/data/types';

/** The parts of the saved state the rule reads and may change. */
export type AdoptState = {
  importedBooklets: ImportedBooklet[];
  publishedMeta: Record<string, number>;
  /** Server version and local edit time at the last moment this device and the server agreed on a booklet. */
  baseline: Record<string, { server: number; local: number }>;
  published: { booklets: ImportedBooklet[]; versions: Record<string, number> };
};

/**
 * A device that holds its own copy of a published booklet (the admin who made it, or a moderator who edited it)
 * used to keep showing that copy for ever, so a later edit by someone else reached only new accounts.
 * Now the published version replaces the local copy when the server moved on and the local copy has no edits
 * of its own; a copy with unpublished edits is left alone. Returns the changes to save, or null.
 */
export function adoptPublished(st: AdoptState, entries: PublishedEntry[]): Pick<AdoptState, 'importedBooklets' | 'publishedMeta' | 'baseline'> | null {
  const published = new Map(st.published.booklets.map((b) => [b.id, b]));
  const listed = new Map(entries.map((e) => [e.id, e]));
  const publishedMeta = { ...st.publishedMeta };
  const baseline = { ...st.baseline };
  let changed = false;
  const importedBooklets = st.importedBooklets.map((local) => {
    const entry = listed.get(local.id);
    const pub = published.get(local.id);
    if (!entry || !pub) return local;
    // The stored published copy must be the version the server lists now.
    if (st.published.versions[local.id] !== entry.updatedAt) return local;
    const localAt = local.updatedAt ?? 0;
    const base = baseline[local.id];
    const fromHere = publishedMeta[local.id];
    // No edits since the last agreement with the server (older copies without a record fall back to the old checks).
    const clean = base ? base.local === localAt : fromHere !== undefined ? fromHere === localAt : localAt <= entry.updatedAt;
    const movedOn = base ? base.server !== entry.updatedAt : true;
    if (!clean || !movedOn) return local;
    changed = true;
    publishedMeta[local.id] = pub.updatedAt ?? 0;
    baseline[local.id] = { server: entry.updatedAt, local: pub.updatedAt ?? 0 };
    return pub;
  });
  return changed ? { importedBooklets, publishedMeta, baseline } : null;
}
