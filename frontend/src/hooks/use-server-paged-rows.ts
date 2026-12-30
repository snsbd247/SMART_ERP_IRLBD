import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { dataClient } from "@/integrations/data/client";

export type ServerFilter = {
  col: string;
  /** Matches the bridge's filter operators. */
  op: "eq" | "neq" | "gt" | "gte" | "lt" | "lte" | "like" | "ilike" | "in" | "is";
  val: unknown;
};

export type ServerPagedOptions = {
  /** Table to read, as the generic /api/v1/db endpoint names it. */
  table: string;
  /** Column projection; leave undefined for every column. */
  select?: string;
  /** Sort, applied by the database so page 2 means the same rows every time. */
  orderBy?: { col: string; ascending?: boolean }[];
  /** Filters applied by the database, not the browser. */
  filters?: ServerFilter[];
  initialPageSize?: number;
  /** Set false to hold the query back until a prerequisite has loaded. */
  enabled?: boolean;
};

/**
 * Server-side pagination: one page of rows at a time, plus a total count.
 *
 * The client-side sibling, usePagedRows, fetches every row and slices it in
 * the browser — fine for a few hundred rows, ruinous for a voucher table that
 * grows every day. This hook sends the filter, the sort and the page window to
 * the database instead, so a list screen's cost stops depending on how long
 * the company has been using the software.
 *
 * It returns the same field names as usePagedRows (paged, page, setPage,
 * pageSize, setPageSize, totalPages, total) so a page can be moved over by
 * swapping the hook and feeding it the filters it used to apply in the browser.
 */
export function useServerPagedRows<T = Record<string, unknown>>(options: ServerPagedOptions) {
  const {
    table, select, orderBy, filters, initialPageSize = 20, enabled = true,
  } = options;

  const [rows, setRows] = useState<T[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSizeState] = useState(initialPageSize);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);

  // Serialised so a caller can rebuild the arrays inline on every render
  // without the effect below firing on each one.
  const filterKey = JSON.stringify(filters ?? []);
  const orderKey = JSON.stringify(orderBy ?? []);

  // Identifies the newest request, so a slow earlier page cannot overwrite a
  // later one that has already arrived.
  const requestRef = useRef(0);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const fetchPage = useCallback(async () => {
    if (!enabled) { setLoading(false); return; }
    const request = ++requestRef.current;
    setLoading(true);
    setError(null);

    const parsedFilters: ServerFilter[] = JSON.parse(filterKey);
    const parsedOrders: { col: string; ascending?: boolean }[] = JSON.parse(orderKey);

    const applyFilters = (query: any) => {
      for (const f of parsedFilters) {
        if (f.val === undefined) continue;
        query = (query as any)[f.op](f.col, f.val);
      }
      return query;
    };

    let rowQuery = applyFilters(dataClient.from(table).select(select ?? "*"));
    for (const o of parsedOrders) rowQuery = rowQuery.order(o.col, { ascending: o.ascending !== false });
    const from = (page - 1) * pageSize;

    const [rowResult, countResult] = await Promise.all([
      rowQuery.range(from, from + pageSize - 1),
      applyFilters(dataClient.from(table).select("id")).count(),
    ]);

    if (request !== requestRef.current) return;   // a newer page won

    if (rowResult?.error) {
      setError(rowResult.error.message ?? "Could not load the rows");
      setRows([]);
    } else {
      setRows((rowResult?.data ?? []) as T[]);
    }
    if (!countResult?.error) setTotal(countResult.count);
    setLoading(false);
  }, [enabled, table, select, filterKey, orderKey, page, pageSize]);

  useEffect(() => { void fetchPage(); }, [fetchPage]);

  // A new filter or page size makes the current page number meaningless.
  useEffect(() => { setPage(1); }, [filterKey, pageSize, table]);

  // A deletion can empty the last page; step back rather than show nothing.
  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const setPageSize = useCallback((n: number) => { setPageSizeState(n); setPage(1); }, []);

  return useMemo(() => ({
    paged: rows,
    page,
    setPage,
    pageSize,
    setPageSize,
    totalPages,
    total,
    loading,
    error,
    refresh: fetchPage,
  }), [rows, page, pageSize, setPageSize, totalPages, total, loading, error, fetchPage]);
}

/**
 * Server-side pagination for a list that is not a plain table read.
 *
 * The sales workflow lists hydrate their rows (customer names, items, payments)
 * through sales-workflow-api, so they cannot hand this file a query builder.
 * They pass a loader instead: it is given one page window and answers with that
 * window's rows and the number of rows the filters match in total. Everything
 * else — page state, resetting on a filter change, ignoring a slow earlier page
 * — behaves exactly as useServerPagedRows, and the returned field names are the
 * same, so a page converts by swapping the hook.
 */
export function useServerPagedList<T = Record<string, unknown>>(options: {
  /** Reads one window. `limit`/`offset` go straight to the database. */
  load: (range: { limit: number; offset: number }) => Promise<{ data: T[]; count: number; error?: unknown }>;
  /** Anything the loader closes over that should restart paging when it changes. */
  deps?: unknown[];
  initialPageSize?: number;
  enabled?: boolean;
}) {
  const { load, deps, initialPageSize = 20, enabled = true } = options;

  const [rows, setRows] = useState<T[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSizeState] = useState(initialPageSize);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);

  // The loader is rebuilt on every render, so it is reached through a ref and
  // left out of the effect's dependencies; depsKey is what actually decides
  // when the list has to be read again.
  const loadRef = useRef(load);
  loadRef.current = load;
  const depsKey = JSON.stringify(deps ?? []);

  const requestRef = useRef(0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const fetchPage = useCallback(async () => {
    if (!enabled) { setLoading(false); return; }
    const request = ++requestRef.current;
    setLoading(true);
    setError(null);
    try {
      const result = await loadRef.current({ limit: pageSize, offset: (page - 1) * pageSize });
      if (request !== requestRef.current) return;   // a newer page won
      if (result?.error) {
        setError((result.error as any)?.message ?? "Could not load the rows");
        setRows([]);
      } else {
        setRows(result?.data ?? []);
        setTotal(Number(result?.count ?? 0));
      }
    } catch (e: any) {
      if (request !== requestRef.current) return;
      setError(e?.message ?? "Could not load the rows");
      setRows([]);
    }
    setLoading(false);
  }, [enabled, depsKey, page, pageSize]);

  useEffect(() => { void fetchPage(); }, [fetchPage]);
  useEffect(() => { setPage(1); }, [depsKey, pageSize]);
  useEffect(() => { if (page > totalPages) setPage(totalPages); }, [page, totalPages]);

  const setPageSize = useCallback((n: number) => { setPageSizeState(n); setPage(1); }, []);

  return useMemo(() => ({
    paged: rows,
    page,
    setPage,
    pageSize,
    setPageSize,
    totalPages,
    total,
    loading,
    error,
    refresh: fetchPage,
  }), [rows, page, pageSize, setPageSize, totalPages, total, loading, error, fetchPage]);
}
