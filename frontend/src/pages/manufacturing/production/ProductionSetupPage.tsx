import { useEffect, useMemo, useState } from "react";
import { dataClient } from "@/integrations/data/client";
import {
  productionApi,
  type ProdSection, type ProdShift, type ProdMachine, type ProdMould,
  type ProdIncharge, type ProdCycleTime, type ProdRoute, type ProdRouteStage,
} from "@/lib/production-api";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";
import { Plus, Pencil, Trash2, Settings2 } from "lucide-react";
import MasterImportCard from "./MasterImportCard";

interface Opt { id: string; label: string }

const err = (e: unknown) => toast.error(e instanceof Error ? e.message : "The action could not be completed");

const ProductionSetupPage = () => {
  const [sections, setSections] = useState<ProdSection[]>([]);
  const [shifts, setShifts] = useState<ProdShift[]>([]);
  const [machines, setMachines] = useState<ProdMachine[]>([]);
  const [moulds, setMoulds] = useState<ProdMould[]>([]);
  const [incharges, setIncharges] = useState<ProdIncharge[]>([]);
  const [cycles, setCycles] = useState<ProdCycleTime[]>([]);
  const [routes, setRoutes] = useState<ProdRoute[]>([]);
  const [items, setItems] = useState<Opt[]>([]);
  const [customers, setCustomers] = useState<Opt[]>([]);
  const [users, setUsers] = useState<Opt[]>([]);
  const [boms, setBoms] = useState<Opt[]>([]);
  const [loading, setLoading] = useState(true);

  const reload = async () => {
    setLoading(true);
    try {
      const [sec, shf, mac, mld, inc, cyc, rts] = await Promise.all([
        productionApi.sections.list(), productionApi.shifts.list(), productionApi.machines.list(),
        productionApi.moulds.list(), productionApi.incharges.list(), productionApi.cycleTimes.list(),
        productionApi.routes.list(),
      ]);
      setSections(sec); setShifts(shf); setMachines(mac); setMoulds(mld);
      setIncharges(inc); setCycles(cyc); setRoutes(rts);
    } catch (e) { err(e); }
    setLoading(false);
  };

  useEffect(() => {
    reload();
    (async () => {
      const [it, cu, us, bm] = await Promise.all([
        dataClient.from("item_master").select("id, item_name, item_code").eq("status", "active").order("item_name"),
        dataClient.from("customers").select("id, name").order("name"),
        productionApi.incharges.users(),
        dataClient.from("bill_of_materials").select("id, name").order("name"),
      ]);
      setItems(((it.data || []) as any[]).map((r) => ({ id: r.id, label: `${r.item_code} — ${r.item_name}` })));
      setCustomers(((cu.data || []) as any[]).map((r) => ({ id: r.id, label: r.name })));
      setUsers((us as any[]).map((r) => ({ id: r.id, label: r.name || r.username })));
      setBoms(((bm.data || []) as any[]).map((r) => ({ id: r.id, label: r.name })));
    })();
  }, []);

  const itemName = (id?: string | null) => items.find((i) => i.id === id)?.label || "—";

  /* ── Sections ───────────────────────────────────────────────── */
  const [secDlg, setSecDlg] = useState(false);
  const [secEdit, setSecEdit] = useState<string | null>(null);
  const [secForm, setSecForm] = useState({ code: "", name: "", notes: "" });
  const saveSection = async () => {
    try {
      if (secEdit) await productionApi.sections.update(secEdit, secForm);
      else await productionApi.sections.create(secForm);
      toast.success("Section saved"); setSecDlg(false); reload();
    } catch (e) { err(e); }
  };

  /* ── Shifts ─────────────────────────────────────────────────── */
  const [shfDlg, setShfDlg] = useState(false);
  const [shfEdit, setShfEdit] = useState<string | null>(null);
  const [shfForm, setShfForm] = useState({ code: "", name: "", start_time: "08:00", end_time: "20:00" });
  const saveShift = async () => {
    try {
      if (shfEdit) await productionApi.shifts.update(shfEdit, shfForm);
      else await productionApi.shifts.create(shfForm);
      toast.success("Shift saved"); setShfDlg(false); reload();
    } catch (e) { err(e); }
  };

  /* ── Machines ───────────────────────────────────────────────── */
  const [macDlg, setMacDlg] = useState(false);
  const [macEdit, setMacEdit] = useState<string | null>(null);
  const [macForm, setMacForm] = useState({ code: "", name: "", machine_class: "moulding", machine_type: "ibm", section_id: "" });
  const saveMachine = async () => {
    try {
      const payload = { ...macForm, section_id: macForm.section_id || null };
      if (macEdit) await productionApi.machines.update(macEdit, payload);
      else await productionApi.machines.create(payload);
      toast.success("Machine saved"); setMacDlg(false); reload();
    } catch (e) { err(e); }
  };

  /* ── Moulds ─────────────────────────────────────────────────── */
  const [mldDlg, setMldDlg] = useState(false);
  const [mldEdit, setMldEdit] = useState<string | null>(null);
  const [mldForm, setMldForm] = useState({ code: "", name: "", ownership: "own", customer_id: "", cavity_count: 1, product_id: "", machine_ids: [] as string[] });
  const saveMould = async () => {
    try {
      const payload = {
        ...mldForm,
        customer_id: mldForm.ownership === "customer" ? mldForm.customer_id || null : null,
        product_id: mldForm.product_id || null,
      };
      if (mldEdit) await productionApi.moulds.update(mldEdit, payload);
      else await productionApi.moulds.create(payload);
      toast.success("Mould saved"); setMldDlg(false); reload();
    } catch (e) { err(e); }
  };

  /* ── In-charges ─────────────────────────────────────────────── */
  const [incDlg, setIncDlg] = useState(false);
  const [incForm, setIncForm] = useState({ section_id: "", shift_id: "", user_id: "" });
  const saveIncharge = async () => {
    try { await productionApi.incharges.create(incForm); toast.success("In-charge added"); setIncDlg(false); reload(); }
    catch (e) { err(e); }
  };

  /* ── Cycle times ────────────────────────────────────────────── */
  const [cycDlg, setCycDlg] = useState(false);
  const [cycEdit, setCycEdit] = useState<string | null>(null);
  const [cycForm, setCycForm] = useState({ machine_id: "", mould_id: "", product_id: "", cycle_seconds: 0, cavity_override: "" });
  const savecycle = async () => {
    try {
      const payload = {
        machine_id: cycForm.machine_id || null,
        mould_id: cycForm.mould_id || null,
        product_id: cycForm.product_id || null,
        cycle_seconds: Number(cycForm.cycle_seconds),
        cavity_override: cycForm.cavity_override === "" ? null : Number(cycForm.cavity_override),
      };
      if (cycEdit) await productionApi.cycleTimes.update(cycEdit, payload);
      else await productionApi.cycleTimes.create(payload);
      toast.success("Cycle time saved"); setCycDlg(false); reload();
    } catch (e) { err(e); }
  };
  const ppm = (c: ProdCycleTime) => {
    const cav = c.cavity_override ?? c.mould?.cavity_count ?? 1;
    return c.cycle_seconds > 0 ? ((60 / c.cycle_seconds) * cav).toFixed(1) : "—";
  };

  /* ── Routes ─────────────────────────────────────────────────── */
  const [rtDlg, setRtDlg] = useState(false);
  const [rtEdit, setRtEdit] = useState<string | null>(null);
  const [rtForm, setRtForm] = useState({ name: "", product_id: "" });
  const [rtStages, setRtStages] = useState<ProdRouteStage[]>([]);
  const openRoute = async (r?: ProdRoute) => {
    if (r) {
      setRtEdit(r.id); setRtForm({ name: r.name, product_id: r.product_id || "" });
      try { const full = await productionApi.routes.get(r.id); setRtStages(full.stages || []); } catch (e) { err(e); }
    } else {
      setRtEdit(null); setRtForm({ name: "", product_id: "" });
      setRtStages([{ seq: 1, stage_type: "moulding", input_item_id: null, output_item_id: null, bom_id: null, is_final: false }]);
    }
    setRtDlg(true);
  };
  const setStage = (i: number, patch: Partial<ProdRouteStage>) =>
    setRtStages((s) => s.map((st, ix) => (ix === i ? { ...st, ...patch } : st)));
  const addStage = () =>
    setRtStages((s) => [...s, { seq: s.length + 1, stage_type: "printing", input_item_id: s[s.length - 1]?.output_item_id ?? null, output_item_id: null, bom_id: null, is_final: true }]);
  const saveRoute = async () => {
    try {
      const payload = {
        name: rtForm.name,
        product_id: rtForm.product_id || null,
        stages: rtStages.map((s, i) => ({ ...s, seq: i + 1 })),
      };
      if (rtEdit) await productionApi.routes.update(rtEdit, payload);
      else await productionApi.routes.create(payload);
      toast.success("Route saved"); setRtDlg(false); reload();
    } catch (e) { err(e); }
  };

  const del = async (fn: (id: string) => Promise<void>, id: string) => {
    if (!window.confirm("Delete this?")) return;
    try { await fn(id); toast.success("Deleted"); reload(); } catch (e) { err(e); }
  };

  const machineOpts = useMemo(() => machines.map((m) => ({ id: m.id, label: `${m.code} — ${m.name}` })), [machines]);

  return (
    <div className="space-y-4 p-4">
      <div className="flex items-center gap-2">
        <Settings2 className="h-5 w-5" />
        <h1 className="text-xl font-semibold">Production Setup</h1>
        {loading && <span className="text-sm text-muted-foreground">Loading…</span>}
      </div>

      <Tabs defaultValue="machines">
        <TabsList className="flex-wrap">
          <TabsTrigger value="machines">Machines</TabsTrigger>
          <TabsTrigger value="moulds">Moulds</TabsTrigger>
          <TabsTrigger value="cycles">Cycle Times</TabsTrigger>
          <TabsTrigger value="routes">Routes</TabsTrigger>
          <TabsTrigger value="sections">Sections</TabsTrigger>
          <TabsTrigger value="shifts">Shifts</TabsTrigger>
          <TabsTrigger value="incharges">Shift In-charge</TabsTrigger>
          <TabsTrigger value="import">CSV Import</TabsTrigger>
        </TabsList>

        {/* Machines */}
        <TabsContent value="machines">
          <Card><CardContent className="pt-4">
            <div className="mb-3 flex justify-end">
              <Button onClick={() => { setMacEdit(null); setMacForm({ code: "", name: "", machine_class: "moulding", machine_type: "ibm", section_id: "" }); setMacDlg(true); }}>
                <Plus className="mr-1 h-4 w-4" /> New Machine
              </Button>
            </div>
            <Table>
              <TableHeader><TableRow>
                <TableHead>Code</TableHead><TableHead>Name</TableHead><TableHead>Class</TableHead>
                <TableHead>Type</TableHead><TableHead>Section</TableHead><TableHead></TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {machines.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell className="font-mono">{m.code}</TableCell>
                    <TableCell>{m.name}</TableCell>
                    <TableCell><Badge variant={m.machine_class === "printing" ? "secondary" : "default"}>{m.machine_class === "printing" ? "Printing" : "Moulding"}</Badge></TableCell>
                    <TableCell className="uppercase">{m.machine_type}</TableCell>
                    <TableCell>{m.section?.name || "—"}</TableCell>
                    <TableCell className="text-right">
                      <Button size="icon" variant="ghost" onClick={() => { setMacEdit(m.id); setMacForm({ code: m.code, name: m.name, machine_class: m.machine_class, machine_type: m.machine_type, section_id: m.section_id || "" }); setMacDlg(true); }}><Pencil className="h-4 w-4" /></Button>
                      <Button size="icon" variant="ghost" onClick={() => del(productionApi.machines.remove, m.id)}><Trash2 className="h-4 w-4" /></Button>
                    </TableCell>
                  </TableRow>
                ))}
                {!machines.length && <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">No machines</TableCell></TableRow>}
              </TableBody>
            </Table>
          </CardContent></Card>
        </TabsContent>

        {/* Moulds */}
        <TabsContent value="moulds">
          <Card><CardContent className="pt-4">
            <div className="mb-3 flex justify-end">
              <Button onClick={() => { setMldEdit(null); setMldForm({ code: "", name: "", ownership: "own", customer_id: "", cavity_count: 1, product_id: "", machine_ids: [] }); setMldDlg(true); }}>
                <Plus className="mr-1 h-4 w-4" /> New Mould
              </Button>
            </div>
            <Table>
              <TableHeader><TableRow>
                <TableHead>Code</TableHead><TableHead>Name</TableHead><TableHead>Ownership</TableHead>
                <TableHead className="text-right">Cavity</TableHead><TableHead>Product</TableHead><TableHead></TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {moulds.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell className="font-mono">{m.code}</TableCell>
                    <TableCell>{m.name}</TableCell>
                    <TableCell>{m.ownership === "own" ? <Badge>Own</Badge> : <Badge variant="secondary">{m.customer?.name || "Customer"}</Badge>}</TableCell>
                    <TableCell className="text-right">{m.cavity_count}</TableCell>
                    <TableCell>{m.product?.item_name || itemName(m.product_id)}</TableCell>
                    <TableCell className="text-right">
                      <Button size="icon" variant="ghost" onClick={() => { setMldEdit(m.id); setMldForm({ code: m.code, name: m.name, ownership: m.ownership, customer_id: m.customer_id || "", cavity_count: m.cavity_count, product_id: m.product_id || "", machine_ids: (m.machines || []).map((x) => x.id) }); setMldDlg(true); }}><Pencil className="h-4 w-4" /></Button>
                      <Button size="icon" variant="ghost" onClick={() => del(productionApi.moulds.remove, m.id)}><Trash2 className="h-4 w-4" /></Button>
                    </TableCell>
                  </TableRow>
                ))}
                {!moulds.length && <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">No moulds</TableCell></TableRow>}
              </TableBody>
            </Table>
          </CardContent></Card>
        </TabsContent>

        {/* Cycle times */}
        <TabsContent value="cycles">
          <Card><CardContent className="pt-4">
            <div className="mb-3 flex justify-end">
              <Button onClick={() => { setCycEdit(null); setCycForm({ machine_id: "", mould_id: "", product_id: "", cycle_seconds: 0, cavity_override: "" }); setCycDlg(true); }}>
                <Plus className="mr-1 h-4 w-4" /> New Cycle Time
              </Button>
            </div>
            <Table>
              <TableHeader><TableRow>
                <TableHead>Machine</TableHead><TableHead>Mould</TableHead><TableHead>Product</TableHead>
                <TableHead className="text-right">Cycle (sec)</TableHead><TableHead className="text-right">Pcs/Minute</TableHead><TableHead></TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {cycles.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell>{c.machine ? `${c.machine.code}` : "Any"}</TableCell>
                    <TableCell>{c.mould?.code || "—"}</TableCell>
                    <TableCell>{c.product?.item_name || itemName(c.product_id)}</TableCell>
                    <TableCell className="text-right">{c.cycle_seconds}</TableCell>
                    <TableCell className="text-right font-medium">{c.pieces_per_minute ?? ppm(c)}</TableCell>
                    <TableCell className="text-right">
                      <Button size="icon" variant="ghost" onClick={() => { setCycEdit(c.id); setCycForm({ machine_id: c.machine_id || "", mould_id: c.mould_id || "", product_id: c.product_id || "", cycle_seconds: c.cycle_seconds, cavity_override: c.cavity_override?.toString() ?? "" }); setCycDlg(true); }}><Pencil className="h-4 w-4" /></Button>
                      <Button size="icon" variant="ghost" onClick={() => del(productionApi.cycleTimes.remove, c.id)}><Trash2 className="h-4 w-4" /></Button>
                    </TableCell>
                  </TableRow>
                ))}
                {!cycles.length && <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">No cycle times</TableCell></TableRow>}
              </TableBody>
            </Table>
          </CardContent></Card>
        </TabsContent>

        {/* Routes */}
        <TabsContent value="routes">
          <Card><CardContent className="pt-4">
            <div className="mb-3 flex justify-end">
              <Button onClick={() => openRoute()}><Plus className="mr-1 h-4 w-4" /> New Route</Button>
            </div>
            <Table>
              <TableHeader><TableRow>
                <TableHead>Name</TableHead><TableHead>Final Product</TableHead><TableHead>Stages</TableHead><TableHead></TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {routes.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell>{r.name}</TableCell>
                    <TableCell>{r.product?.item_name || itemName(r.product_id)}</TableCell>
                    <TableCell>{(r.stages || []).map((s) => (s.stage_type === "moulding" ? "Moulding" : "Printing")).join(" → ") || "—"}</TableCell>
                    <TableCell className="text-right">
                      <Button size="icon" variant="ghost" onClick={() => openRoute(r)}><Pencil className="h-4 w-4" /></Button>
                      <Button size="icon" variant="ghost" onClick={() => del(productionApi.routes.remove, r.id)}><Trash2 className="h-4 w-4" /></Button>
                    </TableCell>
                  </TableRow>
                ))}
                {!routes.length && <TableRow><TableCell colSpan={4} className="text-center text-muted-foreground">No routes</TableCell></TableRow>}
              </TableBody>
            </Table>
          </CardContent></Card>
        </TabsContent>

        {/* Sections */}
        <TabsContent value="sections">
          <Card><CardContent className="pt-4">
            <div className="mb-3 flex justify-end">
              <Button onClick={() => { setSecEdit(null); setSecForm({ code: "", name: "", notes: "" }); setSecDlg(true); }}><Plus className="mr-1 h-4 w-4" /> New Section</Button>
            </div>
            <Table>
              <TableHeader><TableRow><TableHead>Code</TableHead><TableHead>Name</TableHead><TableHead></TableHead></TableRow></TableHeader>
              <TableBody>
                {sections.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell className="font-mono">{s.code}</TableCell>
                    <TableCell>{s.name}</TableCell>
                    <TableCell className="text-right">
                      <Button size="icon" variant="ghost" onClick={() => { setSecEdit(s.id); setSecForm({ code: s.code, name: s.name, notes: s.notes || "" }); setSecDlg(true); }}><Pencil className="h-4 w-4" /></Button>
                      <Button size="icon" variant="ghost" onClick={() => del(productionApi.sections.remove, s.id)}><Trash2 className="h-4 w-4" /></Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent></Card>
        </TabsContent>

        {/* Shifts */}
        <TabsContent value="shifts">
          <Card><CardContent className="pt-4">
            <div className="mb-3 flex justify-end">
              <Button onClick={() => { setShfEdit(null); setShfForm({ code: "", name: "", start_time: "08:00", end_time: "20:00" }); setShfDlg(true); }}><Plus className="mr-1 h-4 w-4" /> New Shift</Button>
            </div>
            <Table>
              <TableHeader><TableRow><TableHead>Code</TableHead><TableHead>Name</TableHead><TableHead>Time</TableHead><TableHead></TableHead></TableRow></TableHeader>
              <TableBody>
                {shifts.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell className="font-mono">{s.code}</TableCell>
                    <TableCell>{s.name}</TableCell>
                    <TableCell>{s.start_time?.slice(0, 5)} – {s.end_time?.slice(0, 5)}</TableCell>
                    <TableCell className="text-right">
                      <Button size="icon" variant="ghost" onClick={() => { setShfEdit(s.id); setShfForm({ code: s.code, name: s.name, start_time: s.start_time?.slice(0, 5) || "", end_time: s.end_time?.slice(0, 5) || "" }); setShfDlg(true); }}><Pencil className="h-4 w-4" /></Button>
                      <Button size="icon" variant="ghost" onClick={() => del(productionApi.shifts.remove, s.id)}><Trash2 className="h-4 w-4" /></Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent></Card>
        </TabsContent>

        {/* In-charges */}
        <TabsContent value="incharges">
          <Card><CardContent className="pt-4">
            <div className="mb-3 flex justify-end">
              <Button onClick={() => { setIncForm({ section_id: "", shift_id: "", user_id: "" }); setIncDlg(true); }}><Plus className="mr-1 h-4 w-4" /> Add In-charge</Button>
            </div>
            <Table>
              <TableHeader><TableRow><TableHead>Section</TableHead><TableHead>Shift</TableHead><TableHead>In-charge</TableHead><TableHead></TableHead></TableRow></TableHeader>
              <TableBody>
                {incharges.map((i) => (
                  <TableRow key={i.id}>
                    <TableCell>{i.section?.name || "—"}</TableCell>
                    <TableCell>{i.shift?.name || "—"}</TableCell>
                    <TableCell>{i.user?.name || i.user?.username || "—"}</TableCell>
                    <TableCell className="text-right">
                      <Button size="icon" variant="ghost" onClick={() => del(productionApi.incharges.remove, i.id)}><Trash2 className="h-4 w-4" /></Button>
                    </TableCell>
                  </TableRow>
                ))}
                {!incharges.length && <TableRow><TableCell colSpan={4} className="text-center text-muted-foreground">No in-charge mappings</TableCell></TableRow>}
              </TableBody>
            </Table>
          </CardContent></Card>
        </TabsContent>

        {/* Bulk master-data import */}
        <TabsContent value="import">
          <MasterImportCard onImported={reload} />
        </TabsContent>
      </Tabs>

      {/* ── Dialogs ──────────────────────────────────────────────── */}

      <Dialog open={macDlg} onOpenChange={setMacDlg}>
        <DialogContent>
          <DialogHeader><DialogTitle>{macEdit ? "Edit Machine" : "New Machine"}</DialogTitle></DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div><Label>Code</Label><Input value={macForm.code} onChange={(e) => setMacForm({ ...macForm, code: e.target.value })} /></div>
            <div><Label>Name</Label><Input value={macForm.name} onChange={(e) => setMacForm({ ...macForm, name: e.target.value })} /></div>
            <div>
              <Label>Class</Label>
              <Select value={macForm.machine_class} onValueChange={(v) => setMacForm({ ...macForm, machine_class: v, machine_type: v === "printing" ? "printing" : "ibm" })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="moulding">Moulding</SelectItem><SelectItem value="printing">Printing</SelectItem></SelectContent>
              </Select>
            </div>
            <div>
              <Label>Type</Label>
              <Select value={macForm.machine_type} onValueChange={(v) => setMacForm({ ...macForm, machine_type: v })} disabled={macForm.machine_class === "printing"}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {macForm.machine_class === "printing"
                    ? <SelectItem value="printing">Printing</SelectItem>
                    : <><SelectItem value="ebm">EBM</SelectItem><SelectItem value="ibm">IBM</SelectItem><SelectItem value="injection">Injection</SelectItem></>}
                </SelectContent>
              </Select>
            </div>
            <div className="col-span-2">
              <Label>Section</Label>
              <Select value={macForm.section_id} onValueChange={(v) => setMacForm({ ...macForm, section_id: v })}>
                <SelectTrigger><SelectValue placeholder="Select a section" /></SelectTrigger>
                <SelectContent>{sections.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter><Button onClick={saveMachine}>Save</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={mldDlg} onOpenChange={setMldDlg}>
        <DialogContent>
          <DialogHeader><DialogTitle>{mldEdit ? "Edit Mould" : "New Mould"}</DialogTitle></DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div><Label>Code</Label><Input value={mldForm.code} onChange={(e) => setMldForm({ ...mldForm, code: e.target.value })} /></div>
            <div><Label>Name</Label><Input value={mldForm.name} onChange={(e) => setMldForm({ ...mldForm, name: e.target.value })} /></div>
            <div>
              <Label>Ownership</Label>
              <Select value={mldForm.ownership} onValueChange={(v) => setMldForm({ ...mldForm, ownership: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="own">Own</SelectItem><SelectItem value="customer">Customer's</SelectItem></SelectContent>
              </Select>
            </div>
            <div><Label>Cavity</Label><Input type="number" min={1} value={mldForm.cavity_count} onChange={(e) => setMldForm({ ...mldForm, cavity_count: Number(e.target.value) })} /></div>
            {mldForm.ownership === "customer" && (
              <div className="col-span-2">
                <Label>Customer</Label>
                <Select value={mldForm.customer_id} onValueChange={(v) => setMldForm({ ...mldForm, customer_id: v })}>
                  <SelectTrigger><SelectValue placeholder="Select a customer" /></SelectTrigger>
                  <SelectContent>{customers.map((c) => <SelectItem key={c.id} value={c.id}>{c.label}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            )}
            <div className="col-span-2">
              <Label>Product (output)</Label>
              <Select value={mldForm.product_id} onValueChange={(v) => setMldForm({ ...mldForm, product_id: v })}>
                <SelectTrigger><SelectValue placeholder="Select a product" /></SelectTrigger>
                <SelectContent>{items.map((i) => <SelectItem key={i.id} value={i.id}>{i.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="col-span-2">
              <Label>Runs on machines</Label>
              <div className="mt-1 flex max-h-32 flex-wrap gap-2 overflow-auto rounded border p-2">
                {machineOpts.map((m) => {
                  const on = mldForm.machine_ids.includes(m.id);
                  return (
                    <Badge key={m.id} variant={on ? "default" : "outline"} className="cursor-pointer"
                      onClick={() => setMldForm({ ...mldForm, machine_ids: on ? mldForm.machine_ids.filter((x) => x !== m.id) : [...mldForm.machine_ids, m.id] })}>
                      {m.label}
                    </Badge>
                  );
                })}
              </div>
            </div>
          </div>
          <DialogFooter><Button onClick={saveMould}>Save</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={cycDlg} onOpenChange={setCycDlg}>
        <DialogContent>
          <DialogHeader><DialogTitle>{cycEdit ? "Edit Cycle Time" : "New Cycle Time"}</DialogTitle></DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2">
              <Label>Machine (optional)</Label>
              <Select value={cycForm.machine_id} onValueChange={(v) => setCycForm({ ...cycForm, machine_id: v })}>
                <SelectTrigger><SelectValue placeholder="Any machine" /></SelectTrigger>
                <SelectContent>{machineOpts.map((m) => <SelectItem key={m.id} value={m.id}>{m.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="col-span-2">
              <Label>Mould (for moulding)</Label>
              <Select value={cycForm.mould_id} onValueChange={(v) => setCycForm({ ...cycForm, mould_id: v, product_id: "" })}>
                <SelectTrigger><SelectValue placeholder="Select a mould" /></SelectTrigger>
                <SelectContent>{moulds.map((m) => <SelectItem key={m.id} value={m.id}>{m.code} — {m.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="col-span-2">
              <Label>Product (for printing)</Label>
              <Select value={cycForm.product_id} onValueChange={(v) => setCycForm({ ...cycForm, product_id: v, mould_id: "" })}>
                <SelectTrigger><SelectValue placeholder="Select a product" /></SelectTrigger>
                <SelectContent>{items.map((i) => <SelectItem key={i.id} value={i.id}>{i.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div><Label>Cycle (seconds)</Label><Input type="number" step="0.1" value={cycForm.cycle_seconds} onChange={(e) => setCycForm({ ...cycForm, cycle_seconds: Number(e.target.value) })} /></div>
            <div><Label>Cavity Override</Label><Input type="number" value={cycForm.cavity_override} onChange={(e) => setCycForm({ ...cycForm, cavity_override: e.target.value })} placeholder="From mould" /></div>
          </div>
          <DialogFooter><Button onClick={savecycle}>Save</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={rtDlg} onOpenChange={setRtDlg}>
        <DialogContent className="max-w-3xl">
          <DialogHeader><DialogTitle>{rtEdit ? "Edit Route" : "New Route"}</DialogTitle></DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div><Label>Route Name</Label><Input value={rtForm.name} onChange={(e) => setRtForm({ ...rtForm, name: e.target.value })} /></div>
            <div>
              <Label>Final Product</Label>
              <Select value={rtForm.product_id} onValueChange={(v) => setRtForm({ ...rtForm, product_id: v })}>
                <SelectTrigger><SelectValue placeholder="Select a product" /></SelectTrigger>
                <SelectContent>{items.map((i) => <SelectItem key={i.id} value={i.id}>{i.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <div className="mt-2 space-y-2">
            <div className="flex items-center justify-between">
              <Label>Stages</Label>
              <Button size="sm" variant="outline" onClick={addStage}><Plus className="mr-1 h-3 w-3" /> Add Stage</Button>
            </div>
            {rtStages.map((s, i) => (
              <div key={i} className="grid grid-cols-12 items-end gap-2 rounded border p-2">
                <div className="col-span-1"><Label className="text-xs">Seq</Label><Input value={i + 1} readOnly /></div>
                <div className="col-span-2">
                  <Label className="text-xs">Stage</Label>
                  <Select value={s.stage_type} onValueChange={(v) => setStage(i, { stage_type: v as any })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="moulding">Moulding</SelectItem><SelectItem value="printing">Printing</SelectItem></SelectContent>
                  </Select>
                </div>
                <div className="col-span-3">
                  <Label className="text-xs">Input</Label>
                  <Select value={s.input_item_id || ""} onValueChange={(v) => setStage(i, { input_item_id: v })}>
                    <SelectTrigger><SelectValue placeholder="—" /></SelectTrigger>
                    <SelectContent>{items.map((it) => <SelectItem key={it.id} value={it.id}>{it.label}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="col-span-3">
                  <Label className="text-xs">Output</Label>
                  <Select value={s.output_item_id || ""} onValueChange={(v) => setStage(i, { output_item_id: v })}>
                    <SelectTrigger><SelectValue placeholder="—" /></SelectTrigger>
                    <SelectContent>{items.map((it) => <SelectItem key={it.id} value={it.id}>{it.label}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="col-span-2">
                  <Label className="text-xs">BOM</Label>
                  <Select value={s.bom_id || ""} onValueChange={(v) => setStage(i, { bom_id: v })}>
                    <SelectTrigger><SelectValue placeholder="—" /></SelectTrigger>
                    <SelectContent>{boms.map((b) => <SelectItem key={b.id} value={b.id}>{b.label}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="col-span-1 flex items-center gap-1 pb-2">
                  <Badge variant={s.is_final ? "default" : "outline"} className="cursor-pointer"
                    onClick={() => setRtStages((st) => st.map((x, ix) => ({ ...x, is_final: ix === i })))}>Final</Badge>
                </div>
              </div>
            ))}
            <p className="text-xs text-muted-foreground">The last stage must be the final one — the final stage's product is what goes to the store as finished goods.</p>
          </div>
          <DialogFooter><Button onClick={saveRoute}>Save</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={secDlg} onOpenChange={setSecDlg}>
        <DialogContent>
          <DialogHeader><DialogTitle>{secEdit ? "Edit Section" : "New Section"}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div><Label>Code</Label><Input value={secForm.code} onChange={(e) => setSecForm({ ...secForm, code: e.target.value })} /></div>
            <div><Label>Name</Label><Input value={secForm.name} onChange={(e) => setSecForm({ ...secForm, name: e.target.value })} /></div>
          </div>
          <DialogFooter><Button onClick={saveSection}>Save</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={shfDlg} onOpenChange={setShfDlg}>
        <DialogContent>
          <DialogHeader><DialogTitle>{shfEdit ? "Edit Shift" : "New Shift"}</DialogTitle></DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div><Label>Code</Label><Input value={shfForm.code} onChange={(e) => setShfForm({ ...shfForm, code: e.target.value })} /></div>
            <div><Label>Name</Label><Input value={shfForm.name} onChange={(e) => setShfForm({ ...shfForm, name: e.target.value })} /></div>
            <div><Label>Start</Label><Input type="time" value={shfForm.start_time} onChange={(e) => setShfForm({ ...shfForm, start_time: e.target.value })} /></div>
            <div><Label>End</Label><Input type="time" value={shfForm.end_time} onChange={(e) => setShfForm({ ...shfForm, end_time: e.target.value })} /></div>
          </div>
          <DialogFooter><Button onClick={saveShift}>Save</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={incDlg} onOpenChange={setIncDlg}>
        <DialogContent>
          <DialogHeader><DialogTitle>Shift In-charge</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>Section</Label>
              <Select value={incForm.section_id} onValueChange={(v) => setIncForm({ ...incForm, section_id: v })}>
                <SelectTrigger><SelectValue placeholder="Section" /></SelectTrigger>
                <SelectContent>{sections.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div>
              <Label>Shift</Label>
              <Select value={incForm.shift_id} onValueChange={(v) => setIncForm({ ...incForm, shift_id: v })}>
                <SelectTrigger><SelectValue placeholder="Shift" /></SelectTrigger>
                <SelectContent>{shifts.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div>
              <Label>In-charge (user)</Label>
              <Select value={incForm.user_id} onValueChange={(v) => setIncForm({ ...incForm, user_id: v })}>
                <SelectTrigger><SelectValue placeholder="User" /></SelectTrigger>
                <SelectContent>{users.map((u) => <SelectItem key={u.id} value={u.id}>{u.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter><Button onClick={saveIncharge}>Save</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default ProductionSetupPage;
