import { useCallback, useEffect, useMemo, useState } from "react";
import {
  productionApi,
  type ProdEntry, type ProdSection, type ProdShift, type ProdMachine,
  type ProdMould, type ProdRoute, type StageType,
} from "@/lib/production-api";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { DateInput } from "@/components/ui/date-input";
import { toast } from "sonner";
import { Plus, Trash2, CheckCircle, XCircle, ClipboardList } from "lucide-react";

const today = () => new Date().toISOString().split("T")[0];
const err = (e: unknown) => toast.error(e instanceof Error ? e.message : "কাজটি করা গেল না");

interface LineForm {
  machine_id: string; mould_id: string; route_id: string; route_stage_id: string;
  quantity_good: number; quantity_reject: number;
  running_minutes: number; downtime_minutes: number; remarks: string;
  cycle_seconds?: number; cavity?: number; pieces_per_minute?: number;
}

const blankLine = (): LineForm => ({
  machine_id: "", mould_id: "", route_id: "", route_stage_id: "",
  quantity_good: 0, quantity_reject: 0, running_minutes: 0, downtime_minutes: 0, remarks: "",
});

const ShiftEntryPage = () => {
  const [entries, setEntries] = useState<ProdEntry[]>([]);
  const [sections, setSections] = useState<ProdSection[]>([]);
  const [shifts, setShifts] = useState<ProdShift[]>([]);
  const [machines, setMachines] = useState<ProdMachine[]>([]);
  const [moulds, setMoulds] = useState<ProdMould[]>([]);
  const [routes, setRoutes] = useState<ProdRoute[]>([]);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState({ date_from: "", date_to: "", status: "", section_id: "" });

  const [dlg, setDlg] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [head, setHead] = useState({ entry_date: today(), shift_id: "", section_id: "", stage_type: "moulding" as StageType, notes: "" });
  const [lines, setLines] = useState<LineForm[]>([blankLine()]);
  const [saving, setSaving] = useState(false);

  const loadEntries = useCallback(async () => {
    setLoading(true);
    try { setEntries(await productionApi.entries.list(filters)); } catch (e) { err(e); }
    setLoading(false);
  }, [filters]);

  useEffect(() => {
    (async () => {
      try {
        const [sec, shf, mac, mld, rts, mine] = await Promise.all([
          productionApi.sections.list(), productionApi.shifts.list(),
          productionApi.machines.list(), productionApi.moulds.list(), productionApi.routes.list(),
          productionApi.incharges.mine().catch(() => []),
        ]);
        // A mapped shift in-charge only sees his own sections/shifts; anyone with
        // no mapping (admin, manager) keeps the full list.
        const mySec = new Set((mine as any[]).map((m) => m.section_id));
        const myShf = new Set((mine as any[]).map((m) => m.shift_id));
        setSections(mySec.size ? sec.filter((x) => mySec.has(x.id)) : sec);
        setShifts(myShf.size ? shf.filter((x) => myShf.has(x.id)) : shf);
        setMachines(mac); setMoulds(mld); setRoutes(rts);
      } catch (e) { err(e); }
    })();
  }, []);

  useEffect(() => { loadEntries(); }, [loadEntries]);

  /** Machines of the chosen stage class, limited to the chosen section when set. */
  const stageMachines = useMemo(() => machines.filter((m) =>
    (head.stage_type === "printing" ? m.machine_class === "printing" : m.machine_class === "moulding")
    && (!head.section_id || m.section_id === head.section_id)
  ), [machines, head.stage_type, head.section_id]);

  const setLine = (i: number, patch: Partial<LineForm>) =>
    setLines((ls) => ls.map((l, ix) => (ix === i ? { ...l, ...patch } : l)));

  /** Pull cycle time + resolve the route stage whenever machine or mould changes. */
  const refreshCapacity = async (i: number, l: LineForm) => {
    try {
      const cap = await productionApi.cycleTimes.lookup({
        machine_id: l.machine_id || undefined,
        mould_id: l.mould_id || undefined,
      });
      if (cap) setLine(i, { cycle_seconds: cap.cycle_seconds, cavity: cap.cavity, pieces_per_minute: cap.pieces_per_minute });
      else setLine(i, { cycle_seconds: undefined, pieces_per_minute: undefined });
    } catch { /* capacity is advisory only */ }
  };

  const target = (l: LineForm) => (l.pieces_per_minute ? Math.round(l.pieces_per_minute * (l.running_minutes || 0)) : 0);
  const effPct = (l: LineForm) => { const t = target(l); return t > 0 ? ((l.quantity_good / t) * 100).toFixed(1) : "—"; };

  const openNew = () => {
    setEditId(null);
    setHead({ entry_date: today(), shift_id: shifts[0]?.id || "", section_id: "", stage_type: "moulding", notes: "" });
    setLines([blankLine()]);
    setDlg(true);
  };

  const openEdit = async (e: ProdEntry) => {
    try {
      const full = await productionApi.entries.get(e.id);
      setEditId(full.id);
      setHead({ entry_date: full.entry_date?.slice(0, 10) || today(), shift_id: full.shift_id || "", section_id: full.section_id || "", stage_type: full.stage_type, notes: full.notes || "" });
      setLines((full.lines || []).map((l) => ({
        machine_id: l.machine_id || "", mould_id: l.mould_id || "",
        route_id: l.route_id || "", route_stage_id: l.route_stage_id || "",
        quantity_good: Number(l.quantity_good), quantity_reject: Number(l.quantity_reject),
        running_minutes: Number(l.running_minutes), downtime_minutes: Number(l.downtime_minutes),
        remarks: l.remarks || "",
        cycle_seconds: l.cycle_seconds ? Number(l.cycle_seconds) : undefined,
        cavity: l.cavity_count ? Number(l.cavity_count) : undefined,
        pieces_per_minute: l.cycle_seconds && Number(l.cycle_seconds) > 0
          ? (60 / Number(l.cycle_seconds)) * Number(l.cavity_count || 1) : undefined,
      })));
      setDlg(true);
    } catch (e2) { err(e2); }
  };

  const save = async () => {
    if (!head.shift_id || !head.section_id) { toast.error("শিফট ও সেকশন দিন"); return; }
    const payloadLines = lines
      .filter((l) => l.machine_id && (l.quantity_good > 0 || l.quantity_reject > 0))
      .map((l) => ({
        machine_id: l.machine_id,
        mould_id: l.mould_id || null,
        route_id: l.route_id || null,
        route_stage_id: l.route_stage_id || null,
        quantity_good: l.quantity_good,
        quantity_reject: l.quantity_reject,
        running_minutes: l.running_minutes,
        downtime_minutes: l.downtime_minutes,
        remarks: l.remarks || null,
      }));
    if (!payloadLines.length) { toast.error("অন্তত একটি মেশিন লাইন দিন"); return; }
    setSaving(true);
    try {
      const payload = { ...head, lines: payloadLines };
      if (editId) await productionApi.entries.update(editId, payload);
      else await productionApi.entries.create(payload);
      toast.success("প্রোডাকশন এন্ট্রি সংরক্ষিত"); setDlg(false); loadEntries();
    } catch (e) { err(e); }
    setSaving(false);
  };

  const act = async (fn: (id: string) => Promise<unknown>, id: string, msg: string, confirmMsg?: string) => {
    if (confirmMsg && !window.confirm(confirmMsg)) return;
    try { await fn(id); toast.success(msg); loadEntries(); } catch (e) { err(e); }
  };

  const statusBadge = (s: string) =>
    s === "approved" ? <Badge>অনুমোদিত</Badge>
      : s === "cancelled" ? <Badge variant="destructive">বাতিল</Badge>
        : <Badge variant="outline">খসড়া</Badge>;

  const routeStages = (routeId: string) => routes.find((r) => r.id === routeId)?.stages || [];

  return (
    <div className="space-y-4 p-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <ClipboardList className="h-5 w-5" />
          <h1 className="text-xl font-semibold">শিফট প্রোডাকশন এন্ট্রি</h1>
        </div>
        <Button onClick={openNew}><Plus className="mr-1 h-4 w-4" /> নতুন এন্ট্রি</Button>
      </div>

      <Card><CardContent className="grid grid-cols-1 gap-3 pt-4 md:grid-cols-4">
        <div><Label className="text-xs">তারিখ থেকে</Label><DateInput value={filters.date_from} onChange={(v: string) => setFilters({ ...filters, date_from: v })} /></div>
        <div><Label className="text-xs">তারিখ পর্যন্ত</Label><DateInput value={filters.date_to} onChange={(v: string) => setFilters({ ...filters, date_to: v })} /></div>
        <div>
          <Label className="text-xs">সেকশন</Label>
          <Select value={filters.section_id || "all"} onValueChange={(v) => setFilters({ ...filters, section_id: v === "all" ? "" : v })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="all">সব</SelectItem>{sections.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div>
          <Label className="text-xs">স্ট্যাটাস</Label>
          <Select value={filters.status || "all"} onValueChange={(v) => setFilters({ ...filters, status: v === "all" ? "" : v })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">সব</SelectItem><SelectItem value="draft">খসড়া</SelectItem>
              <SelectItem value="approved">অনুমোদিত</SelectItem><SelectItem value="cancelled">বাতিল</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </CardContent></Card>

      <Card><CardContent className="pt-4">
        <Table>
          <TableHeader><TableRow>
            <TableHead>এন্ট্রি নং</TableHead><TableHead>তারিখ</TableHead><TableHead>শিফট</TableHead>
            <TableHead>সেকশন</TableHead><TableHead>ধাপ</TableHead>
            <TableHead className="text-right">ভালো</TableHead><TableHead className="text-right">রিজেক্ট</TableHead>
            <TableHead>স্ট্যাটাস</TableHead><TableHead></TableHead>
          </TableRow></TableHeader>
          <TableBody>
            {entries.map((e) => {
              const good = (e.lines || []).reduce((s, l) => s + Number(l.quantity_good || 0), 0);
              const rej = (e.lines || []).reduce((s, l) => s + Number(l.quantity_reject || 0), 0);
              return (
                <TableRow key={e.id}>
                  <TableCell className="font-mono">{e.entry_no}</TableCell>
                  <TableCell>{e.entry_date?.slice(0, 10)}</TableCell>
                  <TableCell>{e.shift?.name || "—"}</TableCell>
                  <TableCell>{e.section?.name || "—"}</TableCell>
                  <TableCell>{e.stage_type === "printing" ? "প্রিন্টিং" : "মোল্ডিং"}</TableCell>
                  <TableCell className="text-right">{good.toLocaleString()}</TableCell>
                  <TableCell className="text-right">{rej.toLocaleString()}</TableCell>
                  <TableCell>{statusBadge(e.status)}</TableCell>
                  <TableCell className="space-x-1 text-right">
                    {e.status === "draft" && (
                      <>
                        <Button size="sm" variant="outline" onClick={() => openEdit(e)}>সম্পাদনা</Button>
                        <Button size="sm" onClick={() => act(productionApi.entries.approve, e.id, "অনুমোদিত")}>
                          <CheckCircle className="mr-1 h-3 w-3" /> অনুমোদন
                        </Button>
                      </>
                    )}
                    {e.status === "approved" && (
                      <Button size="sm" variant="outline" onClick={() => act(productionApi.entries.cancel, e.id, "বাতিল করা হয়েছে", "এই এন্ট্রি বাতিল করবেন?")}>
                        <XCircle className="mr-1 h-3 w-3" /> বাতিল
                      </Button>
                    )}
                    {e.status === "draft" && (
                      <Button size="icon" variant="ghost" onClick={() => act(productionApi.entries.remove, e.id, "মুছে ফেলা হয়েছে", "মুছে ফেলবেন?")}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
            {!entries.length && <TableRow><TableCell colSpan={9} className="text-center text-muted-foreground">{loading ? "লোড হচ্ছে…" : "কোনো এন্ট্রি নেই"}</TableCell></TableRow>}
          </TableBody>
        </Table>
      </CardContent></Card>

      <Dialog open={dlg} onOpenChange={setDlg}>
        <DialogContent className="max-w-6xl">
          <DialogHeader><DialogTitle>{editId ? "এন্ট্রি সম্পাদনা" : "শিফট প্রোডাকশন এন্ট্রি"}</DialogTitle></DialogHeader>

          <div className="grid grid-cols-4 gap-3">
            <div><Label>তারিখ</Label><DateInput value={head.entry_date} onChange={(v: string) => setHead({ ...head, entry_date: v })} /></div>
            <div>
              <Label>শিফট</Label>
              <Select value={head.shift_id} onValueChange={(v) => setHead({ ...head, shift_id: v })}>
                <SelectTrigger><SelectValue placeholder="শিফট" /></SelectTrigger>
                <SelectContent>{shifts.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div>
              <Label>সেকশন</Label>
              <Select value={head.section_id} onValueChange={(v) => setHead({ ...head, section_id: v })}>
                <SelectTrigger><SelectValue placeholder="সেকশন" /></SelectTrigger>
                <SelectContent>{sections.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div>
              <Label>ধাপ</Label>
              <Select value={head.stage_type} onValueChange={(v) => setHead({ ...head, stage_type: v as StageType })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="moulding">মোল্ডিং</SelectItem><SelectItem value="printing">প্রিন্টিং</SelectItem></SelectContent>
              </Select>
            </div>
          </div>

          <div className="mt-2 space-y-2">
            <div className="flex items-center justify-between">
              <Label>মেশিনভিত্তিক উৎপাদন</Label>
              <Button size="sm" variant="outline" onClick={() => setLines([...lines, blankLine()])}><Plus className="mr-1 h-3 w-3" /> লাইন যোগ</Button>
            </div>
            <div className="max-h-[45vh] overflow-auto">
              <Table>
                <TableHeader><TableRow>
                  <TableHead className="w-[14%]">মেশিন</TableHead>
                  {head.stage_type === "moulding" && <TableHead className="w-[14%]">মোল্ড</TableHead>}
                  <TableHead className="w-[16%]">রাউট / ধাপ</TableHead>
                  <TableHead className="w-[9%]">রান (মি.)</TableHead>
                  <TableHead className="w-[9%]">ডাউনটাইম</TableHead>
                  <TableHead className="w-[10%]">ভালো পিস</TableHead>
                  <TableHead className="w-[9%]">রিজেক্ট</TableHead>
                  <TableHead className="w-[10%] text-right">টার্গেট</TableHead>
                  <TableHead className="w-[7%] text-right">দক্ষতা</TableHead>
                  <TableHead></TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {lines.map((l, i) => (
                    <TableRow key={i}>
                      <TableCell>
                        <Select value={l.machine_id} onValueChange={(v) => { setLine(i, { machine_id: v }); refreshCapacity(i, { ...l, machine_id: v }); }}>
                          <SelectTrigger><SelectValue placeholder="মেশিন" /></SelectTrigger>
                          <SelectContent>{stageMachines.map((m) => <SelectItem key={m.id} value={m.id}>{m.code}</SelectItem>)}</SelectContent>
                        </Select>
                      </TableCell>
                      {head.stage_type === "moulding" && (
                        <TableCell>
                          <Select value={l.mould_id} onValueChange={(v) => { setLine(i, { mould_id: v }); refreshCapacity(i, { ...l, mould_id: v }); }}>
                            <SelectTrigger><SelectValue placeholder="মোল্ড" /></SelectTrigger>
                            <SelectContent>{moulds.map((m) => <SelectItem key={m.id} value={m.id}>{m.code}</SelectItem>)}</SelectContent>
                          </Select>
                        </TableCell>
                      )}
                      <TableCell>
                        <Select value={l.route_id} onValueChange={(v) => setLine(i, { route_id: v, route_stage_id: "" })}>
                          <SelectTrigger><SelectValue placeholder="রাউট" /></SelectTrigger>
                          <SelectContent>{routes.map((r) => <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>)}</SelectContent>
                        </Select>
                        {l.route_id && (
                          <Select value={l.route_stage_id} onValueChange={(v) => setLine(i, { route_stage_id: v })}>
                            <SelectTrigger className="mt-1"><SelectValue placeholder="ধাপ" /></SelectTrigger>
                            <SelectContent>
                              {routeStages(l.route_id).map((s) => (
                                <SelectItem key={s.id} value={s.id!}>
                                  {s.seq}. {s.stage_type === "printing" ? "প্রিন্টিং" : "মোল্ডিং"}{s.is_final ? " (ফাইনাল)" : ""}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        )}
                      </TableCell>
                      <TableCell><Input type="number" value={l.running_minutes} onChange={(e) => setLine(i, { running_minutes: Number(e.target.value) })} /></TableCell>
                      <TableCell><Input type="number" value={l.downtime_minutes} onChange={(e) => setLine(i, { downtime_minutes: Number(e.target.value) })} /></TableCell>
                      <TableCell><Input type="number" value={l.quantity_good} onChange={(e) => setLine(i, { quantity_good: Number(e.target.value) })} /></TableCell>
                      <TableCell><Input type="number" value={l.quantity_reject} onChange={(e) => setLine(i, { quantity_reject: Number(e.target.value) })} /></TableCell>
                      <TableCell className="text-right text-sm">
                        {target(l) ? target(l).toLocaleString() : "—"}
                        {l.pieces_per_minute ? <div className="text-xs text-muted-foreground">{l.pieces_per_minute.toFixed(1)} পিস/মি.</div> : null}
                      </TableCell>
                      <TableCell className="text-right text-sm font-medium">{effPct(l)}{target(l) ? "%" : ""}</TableCell>
                      <TableCell>
                        <Button size="icon" variant="ghost" onClick={() => setLines(lines.filter((_, ix) => ix !== i))}><Trash2 className="h-4 w-4" /></Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <div><Label>মন্তব্য</Label><Textarea rows={2} value={head.notes} onChange={(e) => setHead({ ...head, notes: e.target.value })} /></div>
            <p className="text-xs text-muted-foreground">
              এই এন্ট্রিতে কোনো স্টক নড়বে না। কাঁচামাল কনজিউম হবে স্টোর যখন ফিনিশড গুডস রিসিভ করবে তখন।
            </p>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setDlg(false)}>বাতিল</Button>
            <Button onClick={save} disabled={saving}>{saving ? "সংরক্ষণ হচ্ছে…" : "সংরক্ষণ"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default ShiftEntryPage;
