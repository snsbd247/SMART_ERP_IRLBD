import { useCallback, useEffect, useState } from "react";
import { productionApi, type ProdSection, type ProdShift } from "@/lib/production-api";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DateInput } from "@/components/ui/date-input";
import { DownloadCloud, BarChart3, Printer } from "lucide-react";
import { toast } from "sonner";

type Row = Record<string, unknown>;

const err = (e: unknown) => toast.error(e instanceof Error ? e.message : "রিপোর্ট আনা গেল না");
const n = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : Number(v).toLocaleString(undefined, { maximumFractionDigits: 3 }));
const t = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : String(v));

interface Col { key: string; label: string; numeric?: boolean }

const REPORTS: Array<{ id: string; label: string; fetch: (p: Record<string, unknown>) => Promise<Row[]>; cols: Col[] }> = [
  {
    id: "daily", label: "দৈনিক প্রোডাকশন", fetch: (p) => productionApi.reports.daily(p),
    cols: [
      { key: "entry_date", label: "তারিখ" }, { key: "entry_no", label: "এন্ট্রি নং" },
      { key: "shift_name", label: "শিফট" }, { key: "section_name", label: "সেকশন" },
      { key: "machine_code", label: "মেশিন" }, { key: "mould_code", label: "মোল্ড" },
      { key: "product_name", label: "পণ্য" },
      { key: "quantity_good", label: "ভালো", numeric: true }, { key: "quantity_reject", label: "রিজেক্ট", numeric: true },
      { key: "target_qty", label: "টার্গেট", numeric: true }, { key: "efficiency_pct", label: "দক্ষতা %", numeric: true },
      { key: "status", label: "স্ট্যাটাস" },
    ],
  },
  {
    id: "machine", label: "মেশিনভিত্তিক", fetch: (p) => productionApi.reports.byMachine(p),
    cols: [
      { key: "machine_code", label: "মেশিন" }, { key: "machine_name", label: "নাম" },
      { key: "machine_class", label: "শ্রেণি" }, { key: "section_name", label: "সেকশন" },
      { key: "total_good", label: "মোট ভালো", numeric: true }, { key: "total_reject", label: "রিজেক্ট", numeric: true },
      { key: "total_target", label: "টার্গেট", numeric: true }, { key: "avg_efficiency", label: "গড় দক্ষতা %", numeric: true },
    ],
  },
  {
    id: "mould", label: "মোল্ডভিত্তিক", fetch: (p) => productionApi.reports.byMould(p),
    cols: [
      { key: "mould_code", label: "মোল্ড" }, { key: "mould_name", label: "নাম" },
      { key: "ownership", label: "মালিকানা" }, { key: "customer_name", label: "কাস্টমার" },
      { key: "cavity_count", label: "ক্যাভিটি", numeric: true }, { key: "run_count", label: "রান", numeric: true },
      { key: "total_good", label: "মোট ভালো", numeric: true }, { key: "total_reject", label: "রিজেক্ট", numeric: true },
    ],
  },
  {
    id: "shift", label: "শিফটভিত্তিক", fetch: (p) => productionApi.reports.byShift(p),
    cols: [
      { key: "shift_name", label: "শিফট" }, { key: "section_name", label: "সেকশন" },
      { key: "total_good", label: "মোট ভালো", numeric: true }, { key: "total_reject", label: "রিজেক্ট", numeric: true },
      { key: "avg_efficiency", label: "গড় দক্ষতা %", numeric: true },
    ],
  },
  {
    id: "pending", label: "ফ্লোরে অবশিষ্ট", fetch: (p) => productionApi.reports.pendingBalance(p),
    cols: [
      { key: "section_name", label: "সেকশন" }, { key: "product_name", label: "পণ্য" },
      { key: "is_final_stage", label: "ফাইনাল ধাপ" }, { key: "pending_qty", label: "অবশিষ্ট", numeric: true },
    ],
  },
  {
    id: "consumption", label: "কাঁচামাল কনজাম্পশন", fetch: (p) => productionApi.reports.consumption(p),
    cols: [
      { key: "product_name", label: "পণ্য" }, { key: "material_name", label: "কাঁচামাল" },
      { key: "stage_type", label: "ধাপ" }, { key: "total_qty", label: "পরিমাণ", numeric: true },
      { key: "total_amount", label: "টাকা", numeric: true },
    ],
  },
  {
    id: "store", label: "স্টোর রিসিভ", fetch: (p) => productionApi.reports.storeReceipts(p),
    cols: [
      { key: "receipt_no", label: "রিসিভ নং" }, { key: "receipt_date", label: "তারিখ" },
      { key: "from_section", label: "সেকশন" }, { key: "warehouse_name", label: "গুদাম" },
      { key: "product_name", label: "পণ্য" }, { key: "qty_received", label: "রিসিভ", numeric: true },
      { key: "material_cost", label: "মেটেরিয়াল খরচ", numeric: true }, { key: "unit_cost", label: "ইউনিট খরচ", numeric: true },
      { key: "status", label: "স্ট্যাটাস" },
    ],
  },
  {
    id: "rejection", label: "রিজেকশন", fetch: (p) => productionApi.reports.rejection(p),
    cols: [
      { key: "machine_code", label: "মেশিন" }, { key: "product_name", label: "পণ্য" },
      { key: "stage_type", label: "ধাপ" }, { key: "total_good", label: "ভালো", numeric: true },
      { key: "total_reject", label: "রিজেক্ট", numeric: true }, { key: "reject_pct", label: "রিজেক্ট %", numeric: true },
    ],
  },
];

const ProductionReportsPage = () => {
  const [tab, setTab] = useState("daily");
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);
  const [sections, setSections] = useState<ProdSection[]>([]);
  const [shifts, setShifts] = useState<ProdShift[]>([]);
  const [filters, setFilters] = useState({ date_from: "", date_to: "", section_id: "", shift_id: "" });

  const report = REPORTS.find((r) => r.id === tab)!;

  const run = useCallback(async () => {
    setLoading(true);
    try {
      const params: Record<string, unknown> = { ...filters };
      Object.keys(params).forEach((k) => { if (!params[k]) delete params[k]; });
      setRows(await REPORTS.find((r) => r.id === tab)!.fetch(params));
    } catch (e) { err(e); }
    setLoading(false);
  }, [tab, filters]);

  useEffect(() => {
    (async () => {
      try {
        const [sec, shf] = await Promise.all([productionApi.sections.list(), productionApi.shifts.list()]);
        setSections(sec); setShifts(shf);
      } catch (e) { err(e); }
    })();
  }, []);

  useEffect(() => { run(); }, [run]);

  const exportCsv = () => {
    const head = report.cols.map((c) => c.label).join(",");
    const body = rows.map((r) => report.cols.map((c) => `"${String(r[c.key] ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob(["\uFEFF" + head + "\n" + body], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `production-${report.id}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  };

  /** Print / save as PDF: the browser's own print dialog on a plain table. */
  const printReport = () => {
    const esc = (v: unknown) =>
      String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const head = report.cols.map((c) => `<th>${esc(c.label)}</th>`).join("");
    const body = rows
      .map((r) => `<tr>${report.cols.map((c) => `<td>${esc(r[c.key])}</td>`).join("")}</tr>`)
      .join("");
    const period = [filters.date_from, filters.date_to].filter(Boolean).join(" — ") || "সব তারিখ";

    const w = window.open("", "_blank", "width=1024,height=720");
    if (!w) { toast.error("প্রিন্ট উইন্ডো খোলা যায়নি (পপ-আপ ব্লক?)"); return; }
    w.document.write(`<!doctype html><html lang="bn"><head><meta charset="utf-8">
      <title>${esc(report.label)}</title>
      <style>
        body{font-family:'Noto Sans Bengali','Segoe UI',sans-serif;margin:24px;color:#111}
        h1{font-size:18px;margin:0 0 2px}
        .meta{font-size:12px;color:#555;margin-bottom:12px}
        table{border-collapse:collapse;width:100%;font-size:12px}
        th,td{border:1px solid #bbb;padding:4px 6px;text-align:left}
        th{background:#f2f2f2}
        footer{margin-top:14px;font-size:11px;color:#666}
        @media print{@page{margin:12mm}}
      </style></head><body>
      <h1>IR Limited — ${esc(report.label)}</h1>
      <div class="meta">সময়কাল: ${esc(period)} · প্রিন্ট: ${new Date().toLocaleString("bn-BD")}</div>
      <table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>
      <footer>Sync and Solutions IT</footer>
      </body></html>`);
    w.document.close();
    w.focus();
    w.print();
  };

  return (
    <div className="space-y-4 p-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <BarChart3 className="h-5 w-5" />
          <h1 className="text-xl font-semibold">প্রোডাকশন রিপোর্ট</h1>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={exportCsv} disabled={!rows.length}>
            <DownloadCloud className="mr-1 h-4 w-4" /> CSV
          </Button>
          <Button variant="outline" onClick={printReport} disabled={!rows.length}>
            <Printer className="mr-1 h-4 w-4" /> প্রিন্ট / PDF
          </Button>
        </div>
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
          <Label className="text-xs">শিফট</Label>
          <Select value={filters.shift_id || "all"} onValueChange={(v) => setFilters({ ...filters, shift_id: v === "all" ? "" : v })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="all">সব</SelectItem>{shifts.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      </CardContent></Card>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="flex-wrap">
          {REPORTS.map((r) => <TabsTrigger key={r.id} value={r.id}>{r.label}</TabsTrigger>)}
        </TabsList>
        {REPORTS.map((r) => (
          <TabsContent key={r.id} value={r.id}>
            <Card><CardContent className="pt-4">
              <div className="max-h-[65vh] overflow-auto">
                <Table>
                  <TableHeader><TableRow>
                    {r.cols.map((c) => <TableHead key={c.key} className={c.numeric ? "text-right" : ""}>{c.label}</TableHead>)}
                  </TableRow></TableHeader>
                  <TableBody>
                    {rows.map((row, i) => (
                      <TableRow key={i}>
                        {r.cols.map((c) => (
                          <TableCell key={c.key} className={c.numeric ? "text-right" : ""}>
                            {c.numeric ? n(row[c.key]) : t(row[c.key])}
                          </TableCell>
                        ))}
                      </TableRow>
                    ))}
                    {!rows.length && <TableRow><TableCell colSpan={r.cols.length} className="text-center text-muted-foreground">{loading ? "লোড হচ্ছে…" : "কোনো তথ্য নেই"}</TableCell></TableRow>}
                  </TableBody>
                </Table>
              </div>
            </CardContent></Card>
          </TabsContent>
        ))}
      </Tabs>
    </div>
  );
};

export default ProductionReportsPage;
