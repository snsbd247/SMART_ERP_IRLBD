import { useEffect, useState, useMemo } from "react";
import { dataClient } from "@/integrations/data/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ScrollText, RefreshCw } from "lucide-react";
import { ListPagination } from "@/components/sales-workflow/ListPagination";
import { useServerPagedRows, type ServerFilter } from "@/hooks/use-server-paged-rows";
import { useDebounced } from "@/hooks/use-debounced";

import { DateInput } from "@/components/ui/date-input";
interface Row {
  id: string;
  user_id: string | null;
  user_name: string | null;
  module: string;
  action: string;
  record_id: string | null;
  details: string | null;
  new_data: any;
  ip_address: string | null;
  created_at: string;
}

const ACCOUNTING_ACTIONS = [
  { value: "all", label: "All actions" },
  { value: "reject_inactive_fy", label: "Rejected: Inactive FY" },
  { value: "create", label: "Create" },
  { value: "edit", label: "Edit" },
  { value: "delete", label: "Delete" },
];

export default function AccountingAuditLogPage() {
  const [action, setAction] = useState("reject_inactive_fy");
  const [q, setQ] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const search = useDebounced(q);

  // Action, dates and the user search are all applied by the database, and only
  // one page is read, so the log no longer stops at the five hundredth entry.
  const listFilters = useMemo<ServerFilter[]>(() => {
    const list: ServerFilter[] = [{ col: "module", op: "eq", val: "accounting" }];
    if (action !== "all") list.push({ col: "action", op: "eq", val: action });
    if (from) list.push({ col: "created_at", op: "gte", val: `${from}T00:00:00` });
    if (to) list.push({ col: "created_at", op: "lte", val: `${to}T23:59:59` });
    if (search.trim()) list.push({ col: "user_name", op: "ilike", val: `%${search.trim()}%` });
    return list;
  }, [action, from, to, search]);

  const {
    paged: filtered, page, setPage, pageSize, setPageSize, totalPages, total, loading, refresh: load,
  } = useServerPagedRows<Row>({
    table: "audit_log",
    select: "id,user_id,user_name,module,action,record_id,details,new_data,ip_address,created_at",
    orderBy: [{ col: "created_at", ascending: false }],
    filters: listFilters,
    initialPageSize: 50,
  });

  return (
    <div className="p-4 lg:p-6 space-y-6 max-w-[1600px] mx-auto">
      <div>
        <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
          <ScrollText className="w-6 h-6" /> Accounting Audit Log
        </h1>
        <p className="text-muted-foreground">Track voucher activity — including rejected posts due to inactive Financial Years.</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Filters</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
            <div>
              <Label>Action</Label>
              <Select value={action} onValueChange={setAction}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {ACCOUNTING_ACTIONS.map((a) => (
                    <SelectItem key={a.value} value={a.value}>{a.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>From</Label>
              <DateInput value={from} onChange={(v) => setFrom(v)} />
            </div>
            <div>
              <Label>To</Label>
              <DateInput value={to} onChange={(v) => setTo(v)} />
            </div>
            <div className="md:col-span-1">
              <Label>Search</Label>
              <Input placeholder="user name" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <Button variant="outline" onClick={load} disabled={loading}>
              <RefreshCw className={`w-4 h-4 mr-2 ${loading ? "animate-spin" : ""}`} /> Refresh
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Entries ({total})</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Time</TableHead>
                  <TableHead>User</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Voucher</TableHead>
                  <TableHead>FY</TableHead>
                  <TableHead>Details</TableHead>
                  <TableHead>IP</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((r) => {
                  const isReject = r.action === "reject_inactive_fy";
                  const nd = r.new_data || {};
                  return (
                    <TableRow key={r.id}>
                      <TableCell className="whitespace-nowrap text-xs">
                        {new Date(r.created_at).toLocaleString("en-GB")}
                      </TableCell>
                      <TableCell>{r.user_name || "—"}</TableCell>
                      <TableCell>
                        <Badge variant={isReject ? "destructive" : "secondary"}>{r.action}</Badge>
                      </TableCell>
                      <TableCell className="text-xs">
                        {nd.voucher_type || "—"}
                        {nd.voucher_date ? <div className="text-muted-foreground">{nd.voucher_date}</div> : null}
                      </TableCell>
                      <TableCell className="text-xs">{nd.financial_year_name || nd.financial_year_id || "—"}</TableCell>
                      <TableCell className="text-xs max-w-md truncate" title={r.details || ""}>
                        {r.details || "—"}
                      </TableCell>
                      <TableCell className="text-xs">{r.ip_address || "—"}</TableCell>
                    </TableRow>
                  );
                })}
                {total === 0 && !loading && (
                  <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground py-8">No entries</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
            <ListPagination page={page} totalPages={totalPages} total={total} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={setPageSize} />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
