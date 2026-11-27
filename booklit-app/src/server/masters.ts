/**
 * Master's-degree section: the national exam subjects and the master departments of each university.
 * They are ordinary subjects of the catalog (stage "master"), so booklets, ordering, publishing and
 * locking work as for any subject. A catalog saved before this section existed gets the starter set.
 */
export const MASTER_DEFAULTS = {
  masterUnis: [{ id: 'uni-baghdad', name: 'University of Baghdad' }],
  subjects: [
    { id: 'exam-english', name: 'English', group: 'exam' },
    { id: 'exam-arabic', name: 'Arabic', group: 'exam' },
    { id: 'exam-computer', name: 'Computer', group: 'exam' },
    { id: 'uob-oral-surgery', name: 'Oral & Maxillofacial Surgery', group: 'dept', parentId: 'uni-baghdad' },
    { id: 'uob-prosthodontics', name: 'Prosthodontics', group: 'dept', parentId: 'uni-baghdad' },
    { id: 'uob-conservative', name: 'Conservative Dentistry', group: 'dept', parentId: 'uni-baghdad' },
    { id: 'uob-pedodontics', name: 'Pedodontics', group: 'dept', parentId: 'uni-baghdad' },
  ].map((s) => ({ ...s, stageId: 'master', color: '', icon: 'book', isFree: true, description: '' })),
};

export function withMasterDefaults(catalog: Record<string, unknown>) {
  if (Array.isArray(catalog.masterUnis)) return catalog;
  const subjects = Array.isArray(catalog.subjects) ? catalog.subjects : [];
  return { ...catalog, masterUnis: MASTER_DEFAULTS.masterUnis, subjects: [...subjects, ...MASTER_DEFAULTS.subjects] };
}
