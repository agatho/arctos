"use client";

// [OP-234] @tanstack/react-table 9 rewrote the API around a store and
// composable features. Its `legacy` entry keeps the v8 shape (`useLegacyTable`,
// `LegacyColumnDef`, the `get*RowModel` factories); the state types moved
// to the main entry under their v9 names.
import {
  type ColumnFiltersState,
  type ColumnVisibilityState as VisibilityState,
  type RowData,
  type SortingState,
  flexRender,
} from "@tanstack/react-table";
import {
  type LegacyColumnDef as ColumnDef,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useLegacyTable,
} from "@tanstack/react-table/legacy";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowUpDown, ChevronLeft, ChevronRight } from "lucide-react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "./table";

interface DataTableProps<TData extends RowData> {
  columns: ColumnDef<TData, unknown>[];
  data: TData[];
  searchKey?: string;
  searchPlaceholder?: string;
  pageSize?: number;
  toolbar?: React.ReactNode;
  /**
   * [E2E-TRIAGE-2026-09-02 · C-13] Accessible names for the icon-only
   * pagination buttons.
   *
   * [ARCTOS-FULL-2026-08-31 · OP-070] They are now optional in the literal
   * sense: if the value is missing, it comes from the catalogue
   * (`table.previousPage` / `table.nextPage`) instead of from an English
   * default in the code. The same applies to `searchPlaceholder`.
   */
  previousPageLabel?: string;
  nextPageLabel?: string;
}

export function DataTable<TData extends RowData>({
  columns,
  data,
  searchKey,
  searchPlaceholder,
  pageSize = 10,
  toolbar,
  previousPageLabel,
  nextPageLabel,
}: DataTableProps<TData>) {
  // [ARCTOS-FULL-2026-08-31 · OP-070] The frame of this table was hard-wired
  // in ENGLISH — "No results.", "row(s)", "Page x of y", "Filter..." — in a
  // product whose default language is German. So the defect ran in both
  // directions: the English user saw German, the German user saw English
  // here. 27 files include this component, so the fix lives once here
  // instead of 27 times at the call sites.
  const t = useTranslations("table");
  const [sorting, setSorting] = useState<SortingState>([]);
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});

  const table = useLegacyTable({
    data,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    onSortingChange: setSorting,
    onColumnFiltersChange: setColumnFilters,
    onColumnVisibilityChange: setColumnVisibility,
    state: { sorting, columnFilters, columnVisibility },
    initialState: { pagination: { pageIndex: 0, pageSize } },
  });

  return (
    <div className="space-y-4">
      {/* Toolbar: search + custom actions */}
      <div className="flex items-center justify-between gap-4">
        {searchKey && (
          <input
            placeholder={searchPlaceholder ?? t("filterPlaceholder")}
            value={
              (table.getColumn(searchKey)?.getFilterValue() as string) ?? ""
            }
            onChange={(e) =>
              table.getColumn(searchKey)?.setFilterValue(e.target.value)
            }
            className="max-w-xs rounded-md border border-gray-300 px-3 py-2 text-sm shadow-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
        )}
        {toolbar && <div className="flex items-center gap-2">{toolbar}</div>}
      </div>

      {/* Table */}
      <div className="rounded-md border border-gray-200">
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id}>
                {headerGroup.headers.map((header) => (
                  <TableHead key={header.id}>
                    {header.isPlaceholder
                      ? null
                      : flexRender(
                          header.column.columnDef.header,
                          header.getContext(),
                        )}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.length ? (
              table.getRowModel().rows.map((row) => (
                <TableRow key={row.id}>
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id}>
                      {flexRender(
                        cell.column.columnDef.cell,
                        cell.getContext(),
                      )}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell
                  colSpan={columns.length}
                  className="h-24 text-center text-gray-500"
                >
                  {t("noResults")}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      {/* Pagination */}
      <div className="flex items-center justify-between text-sm text-gray-600">
        <span>
          {t("rowCount", {
            count: String(table.getFilteredRowModel().rows.length),
          })}
        </span>
        <div className="flex items-center gap-2">
          <span>
            {t("pageOf", {
              page: String(table.getState().pagination.pageIndex + 1),
              total: String(table.getPageCount()),
            })}
          </span>
          {/* [E2E-TRIAGE-2026-09-02 · C-13] These two carry an icon and
              nothing else, so their accessible name was empty and axe reports
              `button-name` with impact CRITICAL — a screen-reader user hears
              "button, button" and has no way to page a table. Every list view
              in the product uses this component, so the finding is one line
              here rather than N in the pages. `aria-hidden` on the glyph stops
              the icon font from being announced alongside the label. */}
          <button
            type="button"
            aria-label={previousPageLabel ?? t("previousPage")}
            title={previousPageLabel ?? t("previousPage")}
            onClick={() => table.previousPage()}
            disabled={!table.getCanPreviousPage()}
            className="rounded-md border border-gray-300 p-1.5 disabled:opacity-50 hover:bg-gray-50"
          >
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label={nextPageLabel ?? t("nextPage")}
            title={nextPageLabel ?? t("nextPage")}
            onClick={() => table.nextPage()}
            disabled={!table.getCanNextPage()}
            className="rounded-md border border-gray-300 p-1.5 disabled:opacity-50 hover:bg-gray-50"
          >
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}

/** Helper: sortable column header */
export function SortableHeader({
  column,
  children,
}: {
  column: {
    toggleSorting: (desc?: boolean) => void;
    getIsSorted: () => false | "asc" | "desc";
  };
  children: React.ReactNode;
}) {
  return (
    <button
      // [OP-509] A button resets text-transform; without inheriting it the
      // sortable headers stood in mixed case next to the upper-case ones.
      className="flex items-center gap-1 uppercase tracking-wider hover:text-gray-900"
      onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
    >
      {children}
      <ArrowUpDown size={14} className="text-gray-400" />
    </button>
  );
}
