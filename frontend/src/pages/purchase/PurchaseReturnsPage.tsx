import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { dataClient } from "@/integrations/data/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Plus, RotateCcw, Search, Eye } from "lucide-react";
import { ListPagination } from "@/components/sales-workflow/ListPagination";
import { useServerPagedRows, type ServerFilter } from "@/hooks/use-server-paged-rows";
import { useDebounced } from "@/hooks/use-debounced";

const PurchaseReturnsPage = () => {
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [q, setQ] = useState("");
  const search = useDebounced(q);

  // The filters below are applied by the database, not the browser, so the
  // list no longer stops at a fixed number of rows.
  const serverFilters = useMemo<ServerFilter[]>(() => {
    const list: ServerFilter[] = [];
    if (search.trim()) list.push({ col: "return_no", op: "ilike", val: `%${search.trim()}%` });
    return list;
  }, [search]);

  const { paged: filtered, page, setPage, pageSize, setPageSize, totalPages, total, loading } =
    useServerPagedRows<any>({
      table: "purchase_returns_v2",
      orderBy: [{ col: "created_at", ascending: false }],
      filters: serverFilters,
      initialPageSize: 50,
    });

  useEffect(() => {
    dataClient.from("suppliers" as any).select("id,name").then(({ data }: any) => setSuppliers((data || []) as any));
  }, []);
  const supName = (id: string) => suppliers.find((s: any) => s.id === id)?.name || "—";

  return (
    <div className="p-6 space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2"><RotateCcw className="w-5 h-5 text-primary" /><h1 className="text-xl font-semibold">Purchase Returns (Debit Notes)</h1></div>
        <Button size="sm" asChild><Link to="/purchase/returns/new"><Plus className="w-4 h-4 mr-1" />New Return</Link></Button>
      </div>
      <div className="relative max-w-sm">
        <Search className="absolute left-2 top-2.5 w-4 h-4 text-muted-foreground" />
        <Input className="pl-8" placeholder="Search return #…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <Card><CardContent className="p-0">
        <Table>
          <TableHeader><TableRow>
            <TableHead>Return #</TableHead><TableHead>Date</TableHead><TableHead>Supplier</TableHead>
            <TableHead>Reason</TableHead><TableHead className="text-right">Amount</TableHead>
            <TableHead>Status</TableHead><TableHead className="w-16">View</TableHead>
          </TableRow></TableHeader>
          <TableBody>
            {loading ? <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground">Loading…</TableCell></TableRow>
            : total === 0 ? <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground">No returns</TableCell></TableRow>
            : filtered.map((r: any) => (
              <TableRow key={r.id}>
                <TableCell className="font-mono text-xs"><Link to={`/purchase/returns/${r.id}`} className="text-primary hover:underline">{r.return_no}</Link></TableCell>
                <TableCell>{r.return_date}</TableCell>
                <TableCell>{supName(r.supplier_id)}</TableCell>
                <TableCell>{r.reason || "—"}</TableCell>
                <TableCell className="text-right font-mono">{Number(r.grand_total || 0).toLocaleString()}</TableCell>
                <TableCell><Badge variant={r.status === "posted" ? "default" : "outline"}>{r.status}</Badge></TableCell>
                <TableCell><Button asChild variant="ghost" size="icon" className="h-7 w-7"><Link to={`/purchase/returns/${r.id}`}><Eye className="w-3.5 h-3.5" /></Link></Button></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <ListPagination page={page} totalPages={totalPages} total={total} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={setPageSize} />
      </CardContent></Card>
    </div>
  );
};

export default PurchaseReturnsPage;
