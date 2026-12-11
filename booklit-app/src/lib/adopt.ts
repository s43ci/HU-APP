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
 * Did someone else publish since this device last agreed with the server?
 * With a record: the server version differs. Without one (older copies): the published copy is not the one this
 * device published (its own edit time differs from the one saved when this device published).
 */
function serverMovedOn(base: { server: number; local: number } | undefined, fromHere: number | undefined, pub: ImportedBooklet, entry: PublishedEntry) {
  if (base) return base.server !== entry.updatedAt;
  return fromHere !== undefined ? (pub.updatedAt ?? 0) !== fromHere : true;
}

/** A separate draft (My Files) with the edits this device had not published, so nothing is lost when the update arrives. */
function backupOf(local: ImportedBooklet, suffix: string): ImportedBooklet {
  const id = `${local.id}-mine${Date.now().toString(36)}`;
  const re = (x: string) => (x.startsWith(`${local.id}--`) ? `${id}--${x.slice(local.id.length + 2)}` : x);
  const now = Date.now();
  return {
    ...local,
    id,
    title: `${local.title}${suffix}`,
    subjectId: undefined,
    serverAt: undefined,
    createdAt: now,
    updatedAt: now,
    topics: local.topics.map((t) => ({ ...t, id: re(t.id), bookletId: id })),
    mcqs: local.mcqs.map((q) => ({ ...q, id: re(q.id), topicId: re(q.topicId) })),
  };
}

/**
 * The latest published version must show for everyone. A device that holds its own copy of a published booklet
 * (the admin who made it, or a moderator who edited it) used to keep showing that copy for ever, so a later edit
 * by someone else reached only new accounts. Now, whenever the server moved on, the published version replaces the
 * local copy. If that copy had edits that were never published, they are first saved as a separate draft.
 * Returns the changes to save, or null.
 */
export function adoptPublished(
  st: AdoptState,
  entries: PublishedEntry[],
  backupSuffix = ' (my copy before the update)',
): (Pick<AdoptState, 'importedBooklets' | 'publishedMeta' | 'baseline'> & { backedUp: number }) | null {
  const published = new Map(st.published.booklets.map((b) => [b.id, b]));
  const listed = new Map(entries.map((e) => [e.id, e]));
  const publishedMeta = { ...st.publishedMeta };
  const baseline = { ...st.baseline };
  const backups: ImportedBooklet[] = [];
  let changed = false;
  const importedBooklets = st.importedBooklets.map((local) => {
    const entry = listed.get(local.id);
    const pub = published.get(local.id);
    if (!entry || !pub) return local;
    // The stored published copy must be the version the server lists now.
    if (st.published.versions[local.id] !== entry.updatedAt) return local;
    const base = baseline[local.id];
    const fromHere = publishedMeta[local.id];
    if (!serverMovedOn(base, fromHere, pub, entry)) return local;
    // Edits made on this device since it last agreed with the server (older copies without a record fall back to the old checks).
    const localAt = local.updatedAt ?? 0;
    const dirty = !(base ? base.local === localAt : fromHere !== undefined ? fromHere === localAt : localAt <= entry.updatedAt);
    if (dirty) backups.push(backupOf(local, backupSuffix));
    changed = true;
    publishedMeta[local.id] = pub.updatedAt ?? 0;
    baseline[local.id] = { server: entry.updatedAt, local: pub.updatedAt ?? 0 };
    return pub;
  });
  return changed ? { importedBooklets: [...importedBooklets, ...backups], publishedMeta, baseline, backedUp: backups.length } : null;
}
