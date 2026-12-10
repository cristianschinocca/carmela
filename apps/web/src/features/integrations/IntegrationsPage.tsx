import { Download, Monitor, Printer } from "lucide-react";

export function IntegrationsPage() {
  return (
    <section className="max-w-3xl rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-7" aria-labelledby="printer-heading">
      <div className="flex items-start gap-4">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[var(--brand-soft)] text-[var(--brand)]"><Printer size={20} /></span>
        <div>
          <h2 id="printer-heading" className="text-base font-semibold text-[var(--text)]">Impresoras de comandas</h2>
          <p className="mt-1 text-sm text-[var(--muted)]">Probá una impresora instalada en la computadora del local.</p>
        </div>
      </div>
      <div className="mt-6 border-t border-[var(--border)] pt-5">
        <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-[var(--text)]"><Monitor size={16} /> Utilidad para Windows</div>
        <ol className="mt-3 list-inside list-decimal space-y-2 text-sm leading-6 text-[var(--muted)]">
          <li>Instalá la impresora y su controlador en Windows.</li>
          <li>Descargá y extraé el archivo; abrí <strong>Abrir-Mistro.bat</strong>.</li>
          <li>Elegí la impresora y enviá una comanda de prueba.</li>
        </ol>
        <p className="mt-4 text-xs leading-5 text-[var(--muted)]">Esta versión permite probar la impresión. La conexión automática con el punto de venta todavía no está disponible.</p>
        <a className="button primary mt-5 inline-flex" href="/downloads/mistro-impresion-windows.zip" download><Download size={16} /> Descargar para Windows</a>
      </div>
    </section>
  );
}
