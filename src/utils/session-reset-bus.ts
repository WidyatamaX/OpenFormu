const listeners = new Set<() => void>();

/**
 * Subscribe to global formulation session reset events (Reset, Preset switch, Recipe load)
 * so uncontrolled/invalid input drafts clear immediately even when the underlying value is unchanged.
 */
export function subscribeSessionReset(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Notify active listeners that the formulation session has been reset or replaced. */
export function notifySessionReset(): void {
  for (const listener of listeners) {
    listener();
  }
}
