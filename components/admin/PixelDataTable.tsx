import { cn } from "@/lib/utils";

export interface PixelColumn<T> {
  key: string;
  header: string;
  render: (row: T) => React.ReactNode;
  align?: "left" | "right";
  /**
   * Where the column goes when rows stack into cards on a narrow screen.
   * "heading" leads the card without a label, "actions" is a full-width button
   * row, "field" is a labelled line. Defaults: the first column is the heading,
   * a right-aligned one is actions, the rest are fields.
   */
  card?: "heading" | "field" | "actions";
}

// Below 52rem of table width (a phone, or a tablet or small laptop beside the
// sidebar) each row becomes a card, two abreast from 36rem. Scrolling sideways to
// the buttons used to push the row's name off screen, so admins couldn't see whom
// they were approving or deleting. Every table must fit in 52rem without scrolling.
const CARD_CELL = {
  heading:
    "@max-[52rem]:order-first @max-[52rem]:text-left @max-[52rem]:text-sm @max-[52rem]:[&>div]:max-w-none @max-[52rem]:[&_.truncate]:whitespace-normal",
  field:
    "@max-[52rem]:flex @max-[52rem]:items-center @max-[52rem]:justify-between @max-[52rem]:gap-4 @max-[52rem]:text-right",
  actions:
    "@max-[52rem]:mt-auto @max-[52rem]:pt-2 @max-[52rem]:[&>div]:flex-wrap @max-[52rem]:[&_button]:flex-auto",
};

export function PixelDataTable<T>({
  data,
  columns,
  empty = "NO RECORDS",
  rowKey,
  onRowClick,
  dense = false,
}: {
  data: T[];
  columns: PixelColumn<T>[];
  empty?: string;
  /**
   * Stable identity per row. Defaults to `row.id` when present, falling back to
   * the array index. Keying by index alone made React reuse the DOM of a
   * deleted row for its successor, so a pending `<Select>` or focused input
   * could carry over onto a different record after a refresh.
   */
  rowKey?: (row: T, index: number) => string | number;
  /** Makes the whole row clickable. Mouse convenience only: the row must
   *  also hold a real button doing the same, which is the keyboard path. */
  onRowClick?: (row: T) => void;
  /** Tighter cells, for a table with many columns. */
  dense?: boolean;
}) {
  const keyOf =
    rowKey ??
    ((row: T, i: number) => {
      const id = (row as { id?: unknown }).id;
      return typeof id === "string" || typeof id === "number" ? id : i;
    });

  if (data.length === 0) {
    return (
      <div className="retro border-2 border-white/10 px-5 py-10 text-center text-[9px] text-zinc-400">
        {empty}
      </div>
    );
  }
  const slotOf = (c: PixelColumn<T>, i: number) =>
    c.card ?? (i === 0 ? "heading" : c.align === "right" ? "actions" : "field");

  return (
    <div className="@container">
      <div className="overflow-x-auto border-2 border-white/10 @max-[52rem]:overflow-y-hidden">
        <table className="w-full border-collapse @max-[52rem]:block">
          <thead className="@max-[52rem]:hidden">
            <tr className="border-b-2 border-white/10">
              {columns.map((c) => (
                <th
                  key={c.key}
                  className={cn(
                    "retro text-[8px] tracking-widest text-zinc-400",
                    dense ? "px-1.5 py-2" : "px-1.5 py-3 @4xl:px-4",
                    c.align === "right" ? "text-right" : "text-left",
                  )}
                >
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="@max-[52rem]:-mb-0.5 @max-[52rem]:grid @max-[52rem]:@xl:grid-cols-2">
            {data.map((row, i) => (
              <tr
                key={keyOf(row, i)}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                className={cn(
                  "border-b border-white/5 last:border-0 hover:bg-white/[0.02]",
                  "@max-[52rem]:flex @max-[52rem]:flex-col @max-[52rem]:gap-2 @max-[52rem]:border-b-2 @max-[52rem]:border-white/10 @max-[52rem]:p-4 @max-[52rem]:@xl:odd:border-r-2",
                  onRowClick && "cursor-pointer hover:bg-white/[0.04]",
                )}
              >
                {columns.map((c, ci) => (
                  <td
                    key={c.key}
                    className={cn(
                      "text-xs text-white",
                      dense ? "px-1.5 py-2" : "px-1.5 py-3 @4xl:px-4",
                      c.align === "right" && "text-right",
                      // 44px buttons: these are tapped with a thumb.
                      "@max-[52rem]:min-w-0 @max-[52rem]:p-0 @max-[52rem]:wrap-anywhere @max-[52rem]:[&_button]:min-h-11",
                      CARD_CELL[slotOf(c, ci)],
                    )}
                  >
                    {slotOf(c, ci) === "field" && (
                      <span className="retro hidden shrink-0 text-[8px] tracking-widest text-zinc-400 @max-[52rem]:inline">
                        {c.header}
                      </span>
                    )}
                    {c.render(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
