/**
 * Copy a topic (with its questions) in the booklet editor, then paste it into any booklet as a new
 * topic, or merge it into an existing topic. Kept while the app is open.
 */
import { useSyncExternalStore } from 'react';

import type { Mcq, Topic } from '@/data/types';

export type CopiedTopic = { topic: Topic; mcqs: Mcq[]; from: string };

let copied: CopiedTopic | null = null;
const listeners = new Set<() => void>();

export function copyTopic(c: CopiedTopic | null) {
  copied = c;
  listeners.forEach((l) => l());
}

export function useCopiedTopic() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => copied,
    () => copied,
  );
}
