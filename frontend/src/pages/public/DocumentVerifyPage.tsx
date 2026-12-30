/**
 * What a scanned gate pass, challan or issue-slip QR opens. Public: it shows
 * only the number, date, party and current status, enough to tell a genuine
 * document from a copied one.
 */
import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { getApiBaseUrl } from "@/lib/laravel-auth";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { CheckCircle2, XCircle, ShieldCheck } from "lucide-react";

interface VerifyData {
  doc_type: string;
  number: string;
  status: string;
  details: { label: string; value: string }[];
  line_count: number | null;
  total_qty: number | null;
  company_name: string | null;
  company_logo_url: string | null;
  verified_at: string;
}

const STATUS_COLORS: Record<string, string> = {
  approved: "bg-blue-100 text-blue-800",
  out: "bg-amber-100 text-amber-800",
  returned: "bg-green-100 text-green-800",
  issued: "bg-green-100 text-green-800",
  pending: "bg-amber-100 text-amber-800",
  rejected: "bg-red-100 text-red-800",
  cancelled: "bg-red-100 text-red-800",
};

const DocumentVerifyPage = () => {
  const { type, number } = useParams<{ type: string; number: string }>();
  const [data, setData] = useState<VerifyData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const run = async () => {
      setLoading(true);
      setError(null);
      try {
        const base = getApiBaseUrl() || "";
        const res = await fetch(`${base}/v1/public/doc-verify/${type}/${encodeURIComponent(number || "")}`);
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json?.data) throw new Error(json?.message || "Document not found");
        setData(json.data);
      } catch (err: any) {
        setError(err.message || "Document not found");
      } finally {
        setLoading(false);
      }
    };
    if (type && number) run();
  }, [type, number]);

  return (
    <div className="min-h-screen bg-muted/30 flex items-start justify-center p-4 pt-10">
      <Card className="w-full max-w-md">
        <CardContent className="p-6 space-y-4">
          {data?.company_logo_url && (
            <img src={data.company_logo_url} alt="" className="h-10 mx-auto object-contain" />
          )}
          <div className="text-center">
            <p className="text-sm text-muted-foreground">{data?.company_name || "Document verification"}</p>
          </div>

          {loading ? (
            <p className="text-center text-muted-foreground py-6">Checking…</p>
          ) : error ? (
            <div className="text-center py-6 space-y-2">
              <XCircle className="w-10 h-10 text-destructive mx-auto" />
              <p className="font-medium">{error}</p>
              <p className="text-xs text-muted-foreground font-mono">{number}</p>
            </div>
          ) : data ? (
            <div className="space-y-4">
              <div className="text-center space-y-2">
                <CheckCircle2 className="w-10 h-10 text-green-600 mx-auto" />
                <p className="text-sm text-muted-foreground">{data.doc_type}</p>
                <p className="text-xl font-semibold font-mono">{data.number}</p>
                <Badge className={STATUS_COLORS[data.status] || "bg-muted"} variant="secondary">
                  {data.status}
                </Badge>
              </div>

              <div className="divide-y text-sm border-t border-b">
                {data.details.map((d) => (
                  <div key={d.label} className="flex justify-between py-1.5">
                    <span className="text-muted-foreground">{d.label}</span>
                    <span className="font-medium text-right">{d.value}</span>
                  </div>
                ))}
                {data.line_count !== null && (
                  <div className="flex justify-between py-1.5">
                    <span className="text-muted-foreground">Items</span>
                    <span className="font-medium">{data.line_count} line(s) · {data.total_qty} qty</span>
                  </div>
                )}
              </div>

              <p className="text-[11px] text-muted-foreground flex items-center justify-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5" />
                Verified against the ERP record
              </p>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
};

export default DocumentVerifyPage;
