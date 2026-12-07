const signalKey = "mistro.auth.session-change";
const safeguards = new Set<() => Promise<void>>();

export function notifySessionChange() {
  localStorage.setItem(signalKey, crypto.randomUUID());
}

export function subscribeSessionChange(listener: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.storageArea === localStorage && event.key === signalKey && event.newValue) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => window.removeEventListener("storage", onStorage);
}

export function protectSessionChange(safeguard: () => Promise<void>) {
  safeguards.add(safeguard);
  return () => { safeguards.delete(safeguard); };
}

export async function preserveSessionChanges() {
  for (const safeguard of [...safeguards]) await safeguard();
}
