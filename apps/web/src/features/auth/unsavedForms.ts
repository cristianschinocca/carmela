// Se conserva solamente qué formulario fue editado, nunca sus valores.
const edited = new Set<HTMLFormElement>();
const contexts = new Set<() => boolean>();

export function trackUnsavedForms() {
  const track = (event: Event) => {
    const field = event.target;
    if (!(field instanceof HTMLInputElement || field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement)) return;
    const form = field.form;
    if (!form || form.closest(".pos-account-backdrop") || field.type === "search") return;
    edited.add(form);
  };
  const trackToggle = (event: Event) => {
    const target = event.target;
    const button = target instanceof Element ? target.closest('button[aria-pressed]') : null;
    if (!(button instanceof HTMLButtonElement) || !button.form || button.form.closest(".pos-account-backdrop")) return;
    edited.add(button.form);
  };
  document.addEventListener("input", track, true);
  document.addEventListener("change", track, true);
  document.addEventListener("click", trackToggle, true);
  return () => {
    document.removeEventListener("input", track, true);
    document.removeEventListener("change", track, true);
    document.removeEventListener("click", trackToggle, true);
    edited.clear();
  };
}

export function hasUnsavedForms() {
  for (const form of edited) {
    if (!form.isConnected) edited.delete(form);
  }
  return edited.size > 0 || [...contexts].some((isDirty) => isDirty());
}

export function trackUnsavedContext(isDirty: () => boolean) {
  contexts.add(isDirty);
  return () => { contexts.delete(isDirty); };
}

export function clearUnsavedForm(form: HTMLFormElement) {
  edited.delete(form);
}
