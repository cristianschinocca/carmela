import { useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { Popover } from "radix-ui";
import { Button } from "../ui/button";

export const dateKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const dateLabel = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "short", year: "numeric" });
const monthLabel = new Intl.DateTimeFormat("es-AR", { month: "long", year: "numeric" });
const fullLabel = new Intl.DateTimeFormat("es-AR", { dateStyle: "full" });

export function ReportDatePicker({ label, value, onChange }: { label: string; value: Date; onChange: (date: Date) => void }) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(() => new Date(value.getFullYear(), value.getMonth(), 1));
  const firstDay = (month.getDay() + 6) % 7;
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const today = dateKey(new Date());
  return <Popover.Root open={open} onOpenChange={(next) => { setOpen(next); if (next) setMonth(new Date(value.getFullYear(), value.getMonth(), 1)); }}>
    <Popover.Trigger asChild><Button type="button" variant="outline" aria-label={`${label}: ${dateLabel.format(value)}`} className="!h-[42px] w-full min-w-[170px] justify-start !rounded-lg !border !border-solid !border-[var(--border)] !bg-[var(--bg)] !px-3 !text-xs !font-medium !text-[var(--text)] !shadow-none transition-colors duration-150 hover:!bg-[var(--brand-soft)] motion-reduce:transition-none"><CalendarDays className="text-[var(--muted)]" /> <span>{dateLabel.format(value)}</span></Button></Popover.Trigger>
    <Popover.Portal><Popover.Content align="start" sideOffset={8} className="z-[100] w-[290px] rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-[var(--text)] shadow-xl outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0" aria-label={`Calendario: ${label}`}>
      <div className="mb-4 flex items-center justify-between"><Button type="button" variant="ghost" size="icon-sm" aria-label="Mes anterior" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}><ChevronLeft /></Button><strong className="text-sm font-semibold capitalize">{monthLabel.format(month)}</strong><Button type="button" variant="ghost" size="icon-sm" aria-label="Mes siguiente" disabled={month.getFullYear() * 12 + month.getMonth() >= new Date().getFullYear() * 12 + new Date().getMonth()} onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}><ChevronRight /></Button></div>
      <div className="grid grid-cols-7 text-center text-xs text-[var(--muted)]">{["Lu", "Ma", "Mi", "Ju", "Vi", "Sá", "Do"].map(day => <span key={day} className="py-2">{day}</span>)}</div>
      <div className="grid grid-cols-7 gap-y-1">{Array.from({ length: firstDay }, (_, index) => <span key={`empty-${index}`} />)}{Array.from({ length: days }, (_, index) => { const day = new Date(month.getFullYear(), month.getMonth(), index + 1); const key = dateKey(day); return <button key={key} type="button" aria-label={fullLabel.format(day)} aria-pressed={key === dateKey(value)} disabled={key > today} onClick={() => { onChange(day); setOpen(false); }} className={`mx-auto grid size-8 place-items-center rounded-md text-xs transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)] disabled:opacity-30 ${key === dateKey(value) ? "bg-[var(--brand)] font-semibold text-white" : "hover:bg-[var(--brand-wash)]"}`}>{index + 1}</button>; })}</div>
    </Popover.Content></Popover.Portal>
  </Popover.Root>;
}
