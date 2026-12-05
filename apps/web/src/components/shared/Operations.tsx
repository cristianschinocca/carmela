import type React from "react";
import { AnimatePresence, motion } from "motion/react";
import { fadeUp } from "../../motion";

export function Metric({
  icon,
  label,
  value,
  detail,
  sub,
}: {
  icon: React.ReactNode;
  label: string;
  value: React.ReactNode;
  detail?: string;
  sub: string;
}) {
  const valueKey =
    typeof value === "string" || typeof value === "number"
      ? String(value)
      : label;
  return (
    <motion.section
      className="min-w-0 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-5 py-5 min-[1600px]:px-6 min-[1600px]:py-6 max-[760px]:px-3.5 max-[760px]:py-4"
      variants={fadeUp}
      initial="hidden"
      animate="visible"
    >
      <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--muted)] max-[1000px]:text-[10px] max-[760px]:text-[11px]">
        <span>{label}</span>
        <span className="grid h-[33px] w-[33px] shrink-0 place-items-center rounded-full bg-[color-mix(in_srgb,var(--text)_5%,var(--surface))] text-[var(--brand-deep)] max-[1000px]:h-[26px] max-[1000px]:w-[26px] max-[1000px]:[&_svg]:h-[15px] max-[1000px]:[&_svg]:w-[15px]">{icon}</span>
      </div>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.strong
          key={valueKey}
          className="mt-3 mb-3 block whitespace-nowrap text-[29px] leading-tight font-semibold tracking-[-0.03em] text-[var(--text)] min-[1600px]:text-[34px] max-[1200px]:text-[25px] max-[1000px]:text-[23px] max-[760px]:text-[clamp(19px,5vw,25px)]"
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -3 }}
        >
          {value}
        </motion.strong>
      </AnimatePresence>
      <div className="flex flex-wrap items-center gap-[7px] text-[10px] text-[var(--muted)]">
        {detail && <span className="trend">↗ {detail}</span>}
        <span>{sub}</span>
      </div>
    </motion.section>
  );
}
