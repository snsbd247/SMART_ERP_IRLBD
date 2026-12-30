/**
 * Digital Approvals — one inbox for every document waiting for approval.
 *
 * Built to work on a phone: cards, big buttons, no wide table. Approving calls
 * the generic backend endpoint, which forwards to the module's own approve(),
 * so nothing a module used to do on approval is skipped.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle2, History, Loader2, RefreshCw, ShieldCheck, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import {
  approvalHistory,
  approvalSettings,
  decideApproval,
  listPendingApprovals,
  type ApprovalLogRow,
  type PendingDoc,
} from "@/lib/approvals-api";

function formatAmount(value: string | number | null): string {
  if (value === null || value === undefined || value === "") return "";
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export default function ApprovalsPage() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<PendingDoc[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [filter, setFilter] = useState<string>("all");
  const [hasPin, setHasPin] = useState(false);
  const [decision, setDecision] = useState<{ doc: PendingDoc; action: "approve" | "reject" } | null>(null);
  const [note, setNote] = useState("");
  const [pin, setPin] = useState("");
  const [working, setWorking] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [history, setHistory] = useState<ApprovalLogRow[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await listPendingApprovals();
      setItems(res.items);
      setCounts(res.counts);
    } catch (e: any) {
      toast({ title: "Could not load approvals", description: e?.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
    approvalSettings().then((s) => setHasPin(s.has_pin)).catch(() => undefined);
  }, [load]);

  const groups = useMemo(() => {
    const labels = new Map<string, string>();
    items.forEach((i) => labels.set(i.entity_type, i.entity_label));
    return Array.from(labels.entries());
  }, [items]);

  const visible = useMemo(
    () => (filter === "all" ? items : items.filter((i) => i.entity_type === filter)),
    [items, filter],
  );

  const openDecision = (doc: PendingDoc, action: "approve" | "reject") => {
    setNote("");
    setPin("");
    setDecision({ doc, action });
  };

  const submitDecision = async () => {
    if (!decision) return;
    setWorking(true);
    try {
      const res = await decideApproval(decision.doc.entity_type, decision.doc.id, decision.action, {
        note: note.trim() || undefined,
        pin: pin.trim() || undefined,
      });
      toast({
        title: decision.action === "approve" ? "Approved" : "Rejected",
        description: `${decision.doc.entity_label} ${decision.doc.doc_no || ""} — recorded as ${res.status}`.trim(),
      });
      setDecision(null);
      await load();
    } catch (e: any) {
      toast({ title: "Could not complete", description: e?.message, variant: "destructive" });
    } finally {
      setWorking(false);
    }
  };

  const openHistory = async () => {
    setShowHistory(true);
    try {
      setHistory(await approvalHistory({ limit: 100 }));
    } catch (e: any) {
      toast({ title: "Could not load history", description: e?.message, variant: "destructive" });
    }
  };

  return (
    <div className="space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold md:text-2xl">Digital Approvals</h1>
          <p className="text-sm text-muted-foreground">
            Everything waiting for your approval, in one place.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={openHistory}>
            <History className="mr-1 h-4 w-4" /> History
          </Button>
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`mr-1 h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Refresh
          </Button>
        </div>
      </div>

      {hasPin && (
        <div className="flex items-center gap-2 rounded-md border border-dashed p-2 text-xs text-muted-foreground">
          <ShieldCheck className="h-4 w-4" /> Your approval PIN is active — you will be asked for it on every decision.
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <Button variant={filter === "all" ? "default" : "outline"} size="sm" onClick={() => setFilter("all")}>
          All <Badge variant="secondary" className="ml-2">{items.length}</Badge>
        </Button>
        {groups.map(([key, label]) => (
          <Button key={key} variant={filter === key ? "default" : "outline"} size="sm" onClick={() => setFilter(key)}>
            {label} <Badge variant="secondary" className="ml-2">{counts[key] ?? 0}</Badge>
          </Button>
        ))}
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-16 text-muted-foreground">
          <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading…
        </div>
      ) : visible.length === 0 ? (
        <Card className="p-8 text-center text-muted-foreground">
          <CheckCircle2 className="mx-auto mb-2 h-8 w-8 text-green-600" />
          Nothing is waiting for your approval.
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {visible.map((doc) => (
            <Card key={`${doc.entity_type}-${doc.id}`} className="flex flex-col gap-3 p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate font-medium">{doc.doc_no || doc.party || doc.id.slice(0, 8)}</div>
                  <div className="text-xs text-muted-foreground">{doc.entity_label}</div>
                </div>
                <Badge variant="outline" className="shrink-0 capitalize">{doc.status}</Badge>
              </div>

              <div className="space-y-1 text-sm">
                {doc.doc_date && (
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Date</span>
                    <span>{String(doc.doc_date).slice(0, 10)}</span>
                  </div>
                )}
                {doc.party && (
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Party</span>
                    <span className="truncate text-right">{doc.party}</span>
                  </div>
                )}
                {doc.amount !== null && (
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Amount</span>
                    <span className="font-medium">{formatAmount(doc.amount)}</span>
                  </div>
                )}
                {doc.extra && (
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Type</span>
                    <span className="capitalize">{String(doc.extra).replace(/_/g, " ")}</span>
                  </div>
                )}
                {doc.requested_by && (
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Created by</span>
                    <span className="truncate text-right">{doc.requested_by}</span>
                  </div>
                )}
              </div>

              <div className="mt-auto flex gap-2">
                <Button className="flex-1" size="sm" onClick={() => openDecision(doc, "approve")}>
                  <CheckCircle2 className="mr-1 h-4 w-4" /> Approve
                </Button>
                <Button className="flex-1" size="sm" variant="outline" onClick={() => openDecision(doc, "reject")}>
                  <XCircle className="mr-1 h-4 w-4" /> Reject
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={!!decision} onOpenChange={(open) => !open && setDecision(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {decision?.action === "approve" ? "Approve" : "Reject"} {decision?.doc.entity_label}{" "}
              {decision?.doc.doc_no || ""}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-sm font-medium">Note (optional)</label>
              <Textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Any remark to keep with this decision"
                rows={3}
              />
            </div>
            {hasPin && (
              <div>
                <label className="mb-1 block text-sm font-medium">Approval PIN</label>
                <Input
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  placeholder="Enter your PIN"
                />
              </div>
            )}
            <p className="text-xs text-muted-foreground">
              Your name, the time and your IP address are recorded with this decision.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDecision(null)} disabled={working}>
              Cancel
            </Button>
            <Button onClick={() => void submitDecision()} disabled={working}>
              {working && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
              {decision?.action === "approve" ? "Approve" : "Reject"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={showHistory} onOpenChange={setShowHistory}>
        <DialogContent className="max-h-[80vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Approval History</DialogTitle>
          </DialogHeader>
          {history.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No approvals recorded yet.</p>
          ) : (
            <div className="space-y-2">
              {history.map((h) => (
                <div key={h.id} className="rounded-md border p-2 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">
                      {h.entity_label} {h.entity_no || ""}
                    </span>
                    <Badge variant={h.action === "approve" ? "default" : "destructive"} className="capitalize">
                      {h.action}
                    </Badge>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {h.actor_name} · {h.created_at} · {h.before_status} → {h.after_status}
                    {h.evidence ? ` · ${h.evidence}` : ""}
                  </div>
                  {h.note && <div className="mt-1 text-xs">{h.note}</div>}
                </div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
