/**
 * Expense claims and petty cash: an employee files the bills, accounts approves
 * from the inbox and the money is paid out of a petty cash box whose balance
 * the server keeps. No more paper vouchers in a drawer.
 */
import { useEffect, useMemo, useState } from "react";
import { dataClient } from "@/integrations/data/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { Receipt, Plus, Wallet, Printer } from "lucide-react";
import { ListPagination } from "@/components/sales-workflow/ListPagination";
import { useServerPagedRows, type ServerFilter } from "@/hooks/use-server-paged-rows";
import { useDebounced } from "@/hooks/use-debounced";
import {
  createExpenseClaim,
  getExpenseClaim,
  payExpenseClaim,
  recordPettyCashEntry,
  getPettyCashSummary,
  PETTY_CASH_TYPES,
  type ExpenseClaim,
  type ExpenseClaimDetail,
  type PettyCashFundRow,
} from "@/lib/expense-api";

const STATUS_COLORS: Record<string, string> = {
  pending: "bg-amber-100 text-amber-800",
  approved: "bg-blue-100 text-blue-800",
  paid: "bg-green-100 text-green-800",
  rejected: "bg-red-100 text-red-800",
};
const num = (v: unknown) => Number(v || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

interface ItemLine { expense_date: string; expense_head: string; description: string; bill_no: string; amount: string; vat_amount: string; }
const emptyItem = (): ItemLine => ({ expense_date: new Date().toISOString().slice(0, 10), expense_head: "", description: "", bill_no: "", amount: "", vat_amount: "" });

const ExpenseClaimPage = () => {
  const { toast } = useToast();
  const [funds, setFunds] = useState<PettyCashFundRow[]>([]);
  const [pendingTotal, setPendingTotal] = useState(0);
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const term = useDebounced(search);

  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    claim_date: new Date().toISOString().slice(0, 10),
    employee_name: "",
    department: "",
    purpose: "",
    advance_adjustment: "",
    remarks: "",
  });
  const [items, setItems] = useState<ItemLine[]>([emptyItem()]);

  const [detail, setDetail] = useState<ExpenseClaimDetail | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [acting, setActing] = useState(false);
  const [payForm, setPayForm] = useState({ fund_id: "", payment_date: new Date().toISOString().slice(0, 10), reference_no: "" });

  const [cashOpen, setCashOpen] = useState(false);
  const [cashForm, setCashForm] = useState({ fund_id: "", txn_date: new Date().toISOString().slice(0, 10), txn_type: "replenish", amount: "", expense_head: "", description: "", reference_no: "" });

  // The status and the search are applied by the database, so the list no
  // longer stops at a fixed number of rows.
  const listFilters = useMemo<ServerFilter[]>(() => {
    const list: ServerFilter[] = [];
    if (statusFilter !== "all") list.push({ col: "status", op: "eq", val: statusFilter });
    if (term.trim()) list.push({ col: "claim_no", op: "ilike", val: `%${term.trim()}%` });
    return list;
  }, [statusFilter, term]);

  const {
    paged: visible, page, setPage, pageSize, setPageSize, totalPages, total, loading, refresh: refreshList,
  } = useServerPagedRows<ExpenseClaim>({
    table: "expense_claims",
    orderBy: [{ col: "created_at", ascending: false }],
    filters: listFilters,
    initialPageSize: 50,
  });

  // The pending total covers every claim, not the page on screen, so it is
  // read separately with only the two columns it needs.
  const loadStats = async () => {
    const { data } = await dataClient.from("expense_claims" as any).select("status,payable_amount");
    setPendingTotal(
      ((data as any[]) || [])
        .filter((r) => r.status === "pending")
        .reduce((s, r) => s + Number(r.payable_amount || 0), 0),
    );
  };

  const loadFunds = async () => {
    try { setFunds(await getPettyCashSummary()); } catch { setFunds([]); }
  };

  const load = async () => { await Promise.all([loadFunds(), loadStats(), refreshList()]); };

  useEffect(() => { loadFunds(); loadStats(); }, []);
  const cashBalance = useMemo(() => funds.reduce((s, f) => s + Number(f.balance || 0), 0), [funds]);

  const formTotal = useMemo(
    () => items.reduce((s, i) => s + Number(i.amount || 0) + Number(i.vat_amount || 0), 0),
    [items],
  );

  const setField = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));
  const setItem = (i: number, k: keyof ItemLine, v: string) =>
    setItems((p) => p.map((row, idx) => (idx === i ? { ...row, [k]: v } : row)));

  const handleCreate = async () => {
    const lines = items.filter((i) => Number(i.amount || 0) > 0);
    if (lines.length === 0) {
      toast({ title: "Add at least one bill with an amount", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      await createExpenseClaim({
        claim_date: form.claim_date,
        employee_name: form.employee_name || null,
        department: form.department || null,
        purpose: form.purpose || null,
        advance_adjustment: form.advance_adjustment ? Number(form.advance_adjustment) : null,
        remarks: form.remarks || null,
        items: lines.map((i) => ({
          expense_date: i.expense_date || null,
          expense_head: i.expense_head || null,
          description: i.description || null,
          bill_no: i.bill_no || null,
          amount: Number(i.amount),
          vat_amount: i.vat_amount ? Number(i.vat_amount) : null,
        })),
      });
      toast({ title: "Claim filed", description: "It is waiting in the approvals inbox." });
      setCreateOpen(false);
      setItems([emptyItem()]);
      setForm((f) => ({ ...f, purpose: "", advance_adjustment: "", remarks: "" }));
      await load();
    } catch (e: any) {
      toast({ title: "Could not file the claim", description: e.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const openDetail = async (id: string) => {
    try {
      const d = await getExpenseClaim(id);
      setDetail(d);
      setPayForm({ fund_id: funds[0]?.id || "", payment_date: new Date().toISOString().slice(0, 10), reference_no: "" });
      setDetailOpen(true);
    } catch (e: any) {
      toast({ title: "Could not open the claim", description: e.message, variant: "destructive" });
    }
  };

  const handlePay = async () => {
    if (!detail) return;
    if (!payForm.fund_id) {
      toast({ title: "Pick the petty cash box", variant: "destructive" });
      return;
    }
    setActing(true);
    try {
      const d = await payExpenseClaim(detail.claim.id, {
        fund_id: payForm.fund_id,
        payment_date: payForm.payment_date,
        reference_no: payForm.reference_no || null,
      });
      setDetail(d);
      toast({ title: "Claim paid" });
      await load();
    } catch (e: any) {
      toast({ title: "Could not pay", description: e.message, variant: "destructive" });
    } finally {
      setActing(false);
    }
  };

  const handleCashEntry = async () => {
    if (!cashForm.fund_id || !cashForm.amount) {
      toast({ title: "Pick a box and an amount", variant: "destructive" });
      return;
    }
    setActing(true);
    try {
      await recordPettyCashEntry({
        fund_id: cashForm.fund_id,
        txn_date: cashForm.txn_date,
        txn_type: cashForm.txn_type,
        amount: Number(cashForm.amount),
        expense_head: cashForm.expense_head || null,
        description: cashForm.description || null,
        reference_no: cashForm.reference_no || null,
      });
      toast({ title: "Petty cash entry recorded" });
      setCashOpen(false);
      setCashForm((f) => ({ ...f, amount: "", expense_head: "", description: "", reference_no: "" }));
      await load();
    } catch (e: any) {
      toast({ title: "Could not record", description: e.message, variant: "destructive" });
    } finally {
      setActing(false);
    }
  };

  return (
    <div className="p-6 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2"><Receipt className="h-6 w-6" /> Expense Claims &amp; Petty Cash</h1>
          <p className="text-sm text-muted-foreground">File bills, get them approved and pay out of the petty cash box.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => { setCashForm((f) => ({ ...f, fund_id: funds[0]?.id || "" })); setCashOpen(true); }}>
            <Wallet className="h-4 w-4 mr-1" /> Petty Cash Entry
          </Button>
          <Button onClick={() => setCreateOpen(true)}><Plus className="h-4 w-4 mr-1" /> New Claim</Button>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">Claims awaiting approval</div><div className="text-2xl font-semibold">{num(pendingTotal)}</div></CardContent></Card>
        <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">Petty cash in hand</div><div className="text-2xl font-semibold">{num(cashBalance)}</div></CardContent></Card>
        <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">Cash boxes</div><div className="text-2xl font-semibold">{funds.length}</div></CardContent></Card>
      </div>

      {funds.length > 0 && (
        <Card>
          <CardContent className="p-4">
            <div className="text-sm font-medium mb-2">Petty cash boxes</div>
            <div className="flex flex-wrap gap-2">
              {funds.map((f) => (
                <Badge key={f.id} variant="outline" className="font-normal">
                  {f.name}{f.custodian_name ? ` · ${f.custodian_name}` : ""} · balance {num(f.balance)}
                </Badge>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <div className="flex flex-wrap gap-2">
        <Input className="max-w-xs" placeholder="Search claim #" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="pending">Pending</SelectItem>
            <SelectItem value="approved">Approved</SelectItem>
            <SelectItem value="paid">Paid</SelectItem>
            <SelectItem value="rejected">Rejected</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Claim No</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Employee</TableHead>
                <TableHead>Purpose</TableHead>
                <TableHead className="text-right">Claimed</TableHead>
                <TableHead className="text-right">Payable</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow><TableCell colSpan={7} className="text-center py-8 text-muted-foreground">Loading…</TableCell></TableRow>
              ) : total === 0 ? (
                <TableRow><TableCell colSpan={7} className="text-center py-8 text-muted-foreground">No claims yet.</TableCell></TableRow>
              ) : (
                visible.map((r) => (
                  <TableRow key={r.id} className="cursor-pointer" onClick={() => openDetail(r.id)}>
                    <TableCell className="font-medium">{r.claim_no}</TableCell>
                    <TableCell>{(r.claim_date || "").slice(0, 10)}</TableCell>
                    <TableCell>{r.employee_name || "—"}</TableCell>
                    <TableCell className="max-w-[18rem] truncate">{r.purpose || "—"}</TableCell>
                    <TableCell className="text-right">{num(r.total_amount)}</TableCell>
                    <TableCell className="text-right">{num(r.payable_amount)}</TableCell>
                    <TableCell><Badge className={STATUS_COLORS[r.status] || ""}>{r.status}</Badge></TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
          <ListPagination page={page} totalPages={totalPages} total={total} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={setPageSize} />
        </CardContent>
      </Card>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>New Expense Claim</DialogTitle></DialogHeader>
          <div className="grid gap-3 md:grid-cols-2">
            <div><Label>Claim date</Label><Input type="date" value={form.claim_date} onChange={(e) => setField("claim_date", e.target.value)} /></div>
            <div><Label>Employee</Label><Input value={form.employee_name} onChange={(e) => setField("employee_name", e.target.value)} /></div>
            <div><Label>Department</Label><Input value={form.department} onChange={(e) => setField("department", e.target.value)} /></div>
            <div><Label>Advance adjustment</Label><Input type="number" value={form.advance_adjustment} onChange={(e) => setField("advance_adjustment", e.target.value)} /></div>
            <div className="md:col-span-2"><Label>Purpose</Label><Textarea rows={2} value={form.purpose} onChange={(e) => setField("purpose", e.target.value)} /></div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Bills</Label>
              <Button size="sm" variant="outline" onClick={() => setItems((p) => [...p, emptyItem()])}>Add bill</Button>
            </div>
            {items.map((it, i) => (
              <div key={i} className="grid gap-2 md:grid-cols-6">
                <Input type="date" value={it.expense_date} onChange={(e) => setItem(i, "expense_date", e.target.value)} />
                <Input placeholder="Head" value={it.expense_head} onChange={(e) => setItem(i, "expense_head", e.target.value)} />
                <Input placeholder="Description" value={it.description} onChange={(e) => setItem(i, "description", e.target.value)} />
                <Input placeholder="Bill no" value={it.bill_no} onChange={(e) => setItem(i, "bill_no", e.target.value)} />
                <Input type="number" placeholder="Amount" value={it.amount} onChange={(e) => setItem(i, "amount", e.target.value)} />
                <Input type="number" placeholder="VAT" value={it.vat_amount} onChange={(e) => setItem(i, "vat_amount", e.target.value)} />
              </div>
            ))}
            <div className="text-right text-sm">
              Claimed total: <span className="font-semibold">{num(formTotal)}</span>
              {form.advance_adjustment ? <> · Payable: <span className="font-semibold">{num(formTotal - Number(form.advance_adjustment || 0))}</span></> : null}
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button onClick={handleCreate} disabled={saving}>{saving ? "Saving…" : "File claim"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={cashOpen} onOpenChange={setCashOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader><DialogTitle>Petty Cash Entry</DialogTitle></DialogHeader>
          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <Label>Cash box</Label>
              <Select value={cashForm.fund_id} onValueChange={(v) => setCashForm((f) => ({ ...f, fund_id: v }))}>
                <SelectTrigger><SelectValue placeholder="Pick a box" /></SelectTrigger>
                <SelectContent>{funds.map((f) => <SelectItem key={f.id} value={f.id}>{f.name} ({num(f.balance)})</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div><Label>Date</Label><Input type="date" value={cashForm.txn_date} onChange={(e) => setCashForm((f) => ({ ...f, txn_date: e.target.value }))} /></div>
            <div>
              <Label>Type</Label>
              <Select value={cashForm.txn_type} onValueChange={(v) => setCashForm((f) => ({ ...f, txn_type: v }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{PETTY_CASH_TYPES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div><Label>Amount</Label><Input type="number" value={cashForm.amount} onChange={(e) => setCashForm((f) => ({ ...f, amount: e.target.value }))} /></div>
            <div><Label>Head</Label><Input value={cashForm.expense_head} onChange={(e) => setCashForm((f) => ({ ...f, expense_head: e.target.value }))} /></div>
            <div><Label>Reference no</Label><Input value={cashForm.reference_no} onChange={(e) => setCashForm((f) => ({ ...f, reference_no: e.target.value }))} /></div>
            <div className="md:col-span-2"><Label>Description</Label><Input value={cashForm.description} onChange={(e) => setCashForm((f) => ({ ...f, description: e.target.value }))} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCashOpen(false)}>Cancel</Button>
            <Button onClick={handleCashEntry} disabled={acting}>{acting ? "Saving…" : "Record"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {detail?.claim.claim_no}
              {detail && <Badge className={STATUS_COLORS[detail.claim.status] || ""}>{detail.claim.status}</Badge>}
            </DialogTitle>
          </DialogHeader>

          {detail && (
            <div className="space-y-4">
              <div className="grid gap-2 md:grid-cols-3 text-sm">
                <div><span className="text-muted-foreground">Date: </span>{(detail.claim.claim_date || "").slice(0, 10)}</div>
                <div><span className="text-muted-foreground">Employee: </span>{detail.claim.employee_name || "—"}</div>
                <div><span className="text-muted-foreground">Department: </span>{detail.claim.department || "—"}</div>
                <div className="md:col-span-3"><span className="text-muted-foreground">Purpose: </span>{detail.claim.purpose || "—"}</div>
              </div>

              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Head</TableHead>
                    <TableHead>Description</TableHead>
                    <TableHead>Bill No</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead className="text-right">VAT</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {detail.items.map((it) => (
                    <TableRow key={it.id}>
                      <TableCell>{(it.expense_date || "").slice(0, 10) || "—"}</TableCell>
                      <TableCell>{it.expense_head || "—"}</TableCell>
                      <TableCell>{it.description || "—"}</TableCell>
                      <TableCell>{it.bill_no || "—"}</TableCell>
                      <TableCell className="text-right">{num(it.amount)}</TableCell>
                      <TableCell className="text-right">{num(it.vat_amount)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>

              <div className="text-right text-sm space-y-1">
                <div>Claimed: <span className="font-semibold">{num(detail.claim.total_amount)}</span></div>
                <div>Advance adjusted: {num(detail.claim.advance_adjustment)}</div>
                <div>Payable: <span className="font-semibold">{num(detail.claim.payable_amount)}</span></div>
              </div>

              {detail.claim.status === "approved" && (
                <div className="border rounded-md p-3 space-y-3">
                  <div className="text-sm font-medium">Pay from petty cash</div>
                  <div className="grid gap-3 md:grid-cols-3">
                    <div>
                      <Label>Cash box</Label>
                      <Select value={payForm.fund_id} onValueChange={(v) => setPayForm((f) => ({ ...f, fund_id: v }))}>
                        <SelectTrigger><SelectValue placeholder="Pick a box" /></SelectTrigger>
                        <SelectContent>{funds.map((f) => <SelectItem key={f.id} value={f.id}>{f.name} ({num(f.balance)})</SelectItem>)}</SelectContent>
                      </Select>
                    </div>
                    <div><Label>Payment date</Label><Input type="date" value={payForm.payment_date} onChange={(e) => setPayForm((f) => ({ ...f, payment_date: e.target.value }))} /></div>
                    <div><Label>Reference no</Label><Input value={payForm.reference_no} onChange={(e) => setPayForm((f) => ({ ...f, reference_no: e.target.value }))} /></div>
                  </div>
                  <div className="flex justify-end">
                    <Button onClick={handlePay} disabled={acting}><Wallet className="h-4 w-4 mr-1" /> Pay {num(detail.claim.payable_amount)}</Button>
                  </div>
                </div>
              )}

              {detail.payments.length > 0 && (
                <div className="text-sm">
                  <div className="font-medium mb-1">Payments</div>
                  {detail.payments.map((p) => (
                    <div key={p.id} className="text-muted-foreground">
                      {p.txn_no} · {(p.txn_date || "").slice(0, 10)} · {num(p.amount)} · balance after {num(p.balance_after)}
                    </div>
                  ))}
                </div>
              )}

              {detail.claim.status === "pending" && (
                <p className="text-xs text-muted-foreground">Accounts approves this claim from the Digital Approvals inbox.</p>
              )}
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => window.print()}><Printer className="h-4 w-4 mr-1" /> Print</Button>
            <Button variant="outline" onClick={() => setDetailOpen(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default ExpenseClaimPage;
