import { ScrollArea } from "@/components/ui/scroll-area";
import type { Estimate } from "@/lib/method";

export type SummaryTableRow = {
  key: string;
  label: string;
  sublabel?: string;
  emphasised?: boolean;
  /** One estimate per column, in column order. */
  estimates: readonly (Estimate | undefined)[];
};

type SummaryTableProps = {
  caption: string;
  /** Heading of the first column, which names the rows. */
  rowHeader: string;
  columns: readonly string[];
  rows: readonly SummaryTableRow[];
  /** Prints one estimate, e.g. "2.51 (2.18 to 2.84)". */
  cell: (estimate: Estimate) => string;
  note: string;
};

/** The numbers behind an interval chart: one row per category, one column per series. */
export function SummaryTable({ caption, rowHeader, columns, rows, cell, note }: SummaryTableProps) {
  return (
    <ScrollArea label={caption}>
      <table className="tabular w-full min-w-[24rem] border-collapse text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="text-muted text-left text-xs">
            <th scope="col" className="py-2 pr-4 font-medium">
              {rowHeader}
            </th>
            {columns.map((column) => (
              <th key={column} scope="col" className="py-2 pl-4 text-right font-medium">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className="border-line border-t align-baseline">
              <th
                scope="row"
                className={row.emphasised ? "text-ink py-2 pr-4 text-left font-semibold" : "text-text py-2 pr-4 text-left font-normal"}
              >
                {row.label}
                {row.sublabel && <span className="text-muted ml-2 text-xs font-normal">{row.sublabel}</span>}
              </th>
              {row.estimates.map((estimate, index) => (
                <td key={columns[index]} className="py-2 pl-4 text-right whitespace-nowrap">
                  {estimate ? cell(estimate) : ""}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-muted mt-3 text-xs">{note}</p>
    </ScrollArea>
  );
}
