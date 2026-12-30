/**
 * Printable barcode labels for items. Pick the items, set how many labels each
 * needs, print on a sheet of stickers and the store can scan a bin instead of
 * reading a code off a page.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { dataClient } from "@/integrations/data/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Barcode as BarcodeIcon, Printer } from "lucide-react";
import JsBarcode from "jsbarcode";

interface Item { id: string; item_code: string; item_name: string; }

const LabelBarcode = ({ code }: { code: string }) => {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (!ref.current || !code) return;
    try {
      JsBarcode(ref.current, code, { format: "CODE128", displayValue: false, height: 32, width: 1.3, margin: 0 });
    } catch {
      /* skip unprintable codes */
    }
  }, [code]);
  return <svg ref={ref} />;
};

const BarcodeLabelsPage = () => {
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [copies, setCopies] = useState(1);

  useEffect(() => {
    (async () => {
      const { data } = await dataClient
        .from("item_master" as any)
        .select("id,item_code,item_name")
        .order("item_name")
        .limit(2000);
      setItems((data || []) as any);
      setLoading(false);
    })();
  }, []);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter((i) => `${i.item_code} ${i.item_name}`.toLowerCase().includes(q));
  }, [items, search]);

  const chosen = items.filter((i) => selected[i.id]);
  const labels = chosen.flatMap((i) => Array.from({ length: Math.max(1, copies) }, () => i));

  return (
    <div className="p-4 md:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <div className="flex items-center gap-2">
          <BarcodeIcon className="w-5 h-5 text-primary" />
          <h1 className="text-xl font-semibold">Barcode Labels</h1>
        </div>
        <div className="flex items-end gap-2">
          <div className="space-y-1">
            <Label className="text-xs">Labels per item</Label>
            <Input className="w-28" type="number" min={1} value={copies} onChange={(e) => setCopies(Number(e.target.value) || 1)} />
          </div>
          <Button size="sm" disabled={labels.length === 0} onClick={() => window.print()}>
            <Printer className="w-4 h-4 mr-1" />Print {labels.length || ""}
          </Button>
        </div>
      </div>

      <Card className="print:hidden">
        <CardContent className="p-4 space-y-3">
          <Input placeholder="Search item code or name…" value={search} onChange={(e) => setSearch(e.target.value)} />
          <div className="max-h-80 overflow-y-auto">
            <Table>
              <TableHeader><TableRow>
                <TableHead className="w-10"></TableHead>
                <TableHead>Code</TableHead>
                <TableHead>Item</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow><TableCell colSpan={3} className="text-center text-muted-foreground">Loading…</TableCell></TableRow>
                ) : visible.length === 0 ? (
                  <TableRow><TableCell colSpan={3} className="text-center text-muted-foreground">No items</TableCell></TableRow>
                ) : visible.slice(0, 300).map((i) => (
                  <TableRow key={i.id}>
                    <TableCell>
                      <Checkbox
                        checked={!!selected[i.id]}
                        onCheckedChange={(v) => setSelected((s) => ({ ...s, [i.id]: !!v }))}
                      />
                    </TableCell>
                    <TableCell className="font-mono text-xs">{i.item_code}</TableCell>
                    <TableCell>{i.item_name}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {labels.length > 0 && (
        <div className="grid grid-cols-3 md:grid-cols-4 gap-2 print:grid-cols-4">
          {labels.map((i, idx) => (
            <div key={`${i.id}-${idx}`} className="border rounded p-2 flex flex-col items-center text-center break-inside-avoid">
              <span className="text-[11px] font-medium leading-tight line-clamp-2">{i.item_name}</span>
              <LabelBarcode code={i.item_code} />
              <span className="font-mono text-[10px]">{i.item_code}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default BarcodeLabelsPage;
