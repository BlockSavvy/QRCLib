"use client";

import { groupDigits, type BarRow } from "@/lib/blockspace";

const toneClass = {
  brass: "bg-brass",
  brass2: "bg-brass-2",
  alarm: "bg-alarm",
} as const;

function log10(value: number): number {
  return Math.log(value) / Math.LN10;
}

function domain(rows: BarRow[]): { lo: number; hi: number } {
  const values = rows.flatMap((row) => row.marks.map((mark) => Number(mark.value))).filter((value) => value > 0);
  const min = Math.min(...values);
  const max = Math.max(...values);
  return { lo: 10 ** Math.floor(log10(min)), hi: 10 ** Math.ceil(log10(max * 1.001)) };
}

function place(value: number, lo: number, hi: number): number {
  const start = log10(lo);
  const end = log10(hi);
  const pad = (end - start) * 0.08;
  return ((log10(value) - (start - pad)) / (end - start + pad * 2)) * 100;
}

export function BoundsChart({
  rows,
  selectedId,
  title,
  note,
}: {
  rows: BarRow[];
  selectedId?: string;
  title: string;
  note: string;
}) {
  const { lo, hi } = domain(rows);
  const ticks: number[] = [];
  for (let tick = lo; tick <= hi * 1.001; tick *= 10) ticks.push(tick);

  return (
    <figure className="space-y-3">
      <figcaption>
        <p className="text-sm text-paper">{title}</p>
        <p className="mt-1 text-xs leading-relaxed text-muted">{note}</p>
      </figcaption>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted">
        {(
          [
            ["brass", rows.some((row) => row.marks.some((mark) => mark.tone === "brass" && mark.name.includes("universal"))) ? "LB universal" : "LB"],
            ["brass2", "LB structural"],
            ["alarm", "UB"],
          ] as const
        )
          .filter(([tone]) => rows.some((row) => row.marks.some((mark) => mark.tone === tone)))
          .map(([tone, label]) => (
            <span key={tone} className="inline-flex items-center gap-2">
              <span className={`h-2 w-2 ${toneClass[tone]}`} /> {label}
            </span>
          ))}
      </div>
      <div className="space-y-3">
        {rows.map((row) => {
          const positions = row.marks.map((mark) => Number(mark.value)).filter((value) => value > 0);
          const left = place(Math.min(...positions), lo, hi);
          const right = place(Math.max(...positions), lo, hi);
          const selected = row.id === selectedId;
          return (
            <div
              key={row.id}
              className={selected ? "border border-brass bg-ink px-2 py-2" : "border border-line bg-ink px-2 py-2"}
            >
              <div className="grid items-center gap-2 sm:grid-cols-[11rem_1fr]">
                <div className="text-xs text-paper">
                  <span>{row.label}</span>
                  {row.hyp ? <span className="ml-2 font-mono text-[10px] text-alarm">[HYP]</span> : null}
                </div>
                <div>
                  <div className="relative h-8">
                    <div
                      className="absolute top-3 h-2 bg-panel-2"
                      style={{ left: `${left}%`, width: `${Math.max(right - left, 0.4)}%` }}
                    />
                    {row.marks.map((mark) => (
                      <span
                        key={mark.name}
                        title={`${mark.name} ${mark.value}`}
                        className={`absolute top-1 h-6 w-0.5 ${toneClass[mark.tone]}`}
                        style={{ left: `${place(Number(mark.value), lo, hi)}%` }}
                      />
                    ))}
                  </div>
                  <p className="font-mono text-[11px] text-brass-2">{row.caption} d</p>
                </div>
              </div>
            </div>
          );
        })}
        <div className="grid sm:grid-cols-[11rem_1fr]">
          <div className="hidden sm:block" />
          <div className="relative h-6">
            {ticks.map((tick) => (
              <span
                key={tick}
                className="absolute top-0 -translate-x-1/2 font-mono text-[10px] text-muted"
                style={{ left: `${place(tick, lo, hi)}%` }}
              >
                {groupDigits(String(tick))}
              </span>
            ))}
          </div>
        </div>
        <p className="text-[11px] text-muted">Days, log scale. Tick marks are the scale. Labels are the export&apos;s day counts.</p>
      </div>
      <div className="sr-only">
        <table>
          <caption>{title}</caption>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <th scope="row">{row.label}</th>
                {row.marks.map((mark) => (
                  <td key={mark.name}>
                    {mark.name} {mark.value}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
