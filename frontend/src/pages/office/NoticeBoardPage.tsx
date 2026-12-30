/**
 * Notice board and office notes. Circulars are published once and each reader
 * leaves a read receipt, so the paper notice on the wall and the signature
 * sheet beside it are no longer needed. Office notes are signed off from the
 * Digital Approvals inbox.
 */
import { useEffect, useMemo, useState } from "react";
import { dataClient } from "@/integrations/data/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { Megaphone, Plus, Pin, Check, Archive, FileText } from "lucide-react";
import { ListPagination } from "@/components/sales-workflow/ListPagination";
import { useServerPagedRows, type ServerFilter } from "@/hooks/use-server-paged-rows";
import { useDebounced } from "@/hooks/use-debounced";
import {
  acknowledgeNotice,
  createNotice,
  createOfficeNote,
  getNotice,
  getNoticeBoard,
  setNoticeStatus,
  NOTICE_CATEGORIES,
  NOTICE_PRIORITIES,
  NOTE_TYPES,
  type Notice,
  type NoticeDetail,
  type OfficeNote,
} from "@/lib/notice-api";

const PRIORITY_COLORS: Record<string, string> = {
  normal: "bg-slate-100 text-slate-700",
  high: "bg-amber-100 text-amber-800",
  urgent: "bg-red-100 text-red-800",
};
const NOTE_STATUS_COLORS: Record<string, string> = {
  pending: "bg-amber-100 text-amber-800",
  approved: "bg-green-100 text-green-800",
  rejected: "bg-red-100 text-red-800",
  closed: "bg-slate-100 text-slate-700",
};

const NoticeBoardPage = () => {
  const { toast } = useToast();
  const [notices, setNotices] = useState<Notice[]>([]);
  const [pendingAck, setPendingAck] = useState(0);
  const [pendingNotes, setPendingNotes] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const term = useDebounced(search);

  const [noticeOpen, setNoticeOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [detail, setDetail] = useState<NoticeDetail | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);

  const [noticeForm, setNoticeForm] = useState({
    title: "",
    body: "",
    category: "general",
    priority: "normal",
    department: "",
    publish_until: "",
    is_pinned: false,
    ack_required: false,
  });
  const [noteForm, setNoteForm] = useState({
    subject: "",
    body: "",
    note_type: "note",
    to_name: "",
    department: "",
    reference_no: "",
  });

  const load = async () => {
    setLoading(true);
    try {
      const board = await getNoticeBoard();
      setNotices(board.items);
      setPendingAck(board.pending_ack);
    } catch {
      setNotices([]);
    }
    const { data } = await dataClient.from("office_notes" as any).select("status");
    setPendingNotes(((data as any[]) || []).filter((n) => n.status === "pending").length);
    await refreshNotes();
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  // Office notes are read one page at a time, and the note number is searched
  // by the database rather than in the browser.
  const noteFilters = useMemo<ServerFilter[]>(
    () => (term.trim() ? [{ col: "note_no", op: "ilike", val: `%${term.trim()}%` }] : []),
    [term],
  );

  const {
    paged: visibleNotes, page: notePage, setPage: setNotePage, pageSize: notePageSize,
    setPageSize: setNotePageSize, totalPages: noteTotalPages, total: noteTotal, refresh: refreshNotes,
  } = useServerPagedRows<OfficeNote>({
    table: "office_notes",
    orderBy: [{ col: "created_at", ascending: false }],
    filters: noteFilters,
    initialPageSize: 50,
  });

  const visibleNotices = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return notices;
    return notices.filter((n) => `${n.notice_no} ${n.title} ${n.category}`.toLowerCase().includes(q));
  }, [notices, search]);

  const handleNotice = async () => {
    if (!noticeForm.title.trim()) {
      toast({ title: "A title is required", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      await createNotice({
        title: noticeForm.title.trim(),
        body: noticeForm.body || null,
        category: noticeForm.category,
        priority: noticeForm.priority,
        department: noticeForm.department || null,
        publish_until: noticeForm.publish_until || null,
        is_pinned: noticeForm.is_pinned,
        ack_required: noticeForm.ack_required,
      });
      toast({ title: "Notice published" });
      setNoticeOpen(false);
      setNoticeForm({ title: "", body: "", category: "general", priority: "normal", department: "", publish_until: "", is_pinned: false, ack_required: false });
      await load();
    } catch (e: any) {
      toast({ title: "Could not publish", description: e.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const handleNote = async () => {
    if (!noteForm.subject.trim()) {
      toast({ title: "A subject is required", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      await createOfficeNote({
        subject: noteForm.subject.trim(),
        body: noteForm.body || null,
        note_type: noteForm.note_type,
        to_name: noteForm.to_name || null,
        department: noteForm.department || null,
        reference_no: noteForm.reference_no || null,
      });
      toast({ title: "Note sent", description: "It now waits in the Digital Approvals inbox." });
      setNoteOpen(false);
      setNoteForm({ subject: "", body: "", note_type: "note", to_name: "", department: "", reference_no: "" });
      await load();
    } catch (e: any) {
      toast({ title: "Could not send", description: e.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const handleAck = async (id: string) => {
    try {
      await acknowledgeNotice(id);
      toast({ title: "Read receipt recorded" });
      await load();
    } catch (e: any) {
      toast({ title: "Could not record", description: e.message, variant: "destructive" });
    }
  };

  const handleArchive = async (id: string) => {
    try {
      await setNoticeStatus(id, "archived");
      toast({ title: "Notice taken off the board" });
      await load();
    } catch (e: any) {
      toast({ title: "Could not archive", description: e.message, variant: "destructive" });
    }
  };

  const openDetail = async (id: string) => {
    try {
      setDetail(await getNotice(id));
      setDetailOpen(true);
    } catch (e: any) {
      toast({ title: "Could not open", description: e.message, variant: "destructive" });
    }
  };

  return (
    <div className="p-6 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2"><Megaphone className="h-6 w-6" /> Notice Board & Office Notes</h1>
          <p className="text-sm text-muted-foreground">Circulars with read receipts, and internal notes that are signed off on screen.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setNoteOpen(true)}><FileText className="h-4 w-4 mr-1" /> New Note</Button>
          <Button onClick={() => setNoticeOpen(true)}><Plus className="h-4 w-4 mr-1" /> New Notice</Button>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">Notices on the board</div><div className="text-2xl font-semibold">{notices.length}</div></CardContent></Card>
        <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">Waiting for your read receipt</div><div className="text-2xl font-semibold">{pendingAck}</div></CardContent></Card>
        <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">Notes awaiting sign-off</div><div className="text-2xl font-semibold">{pendingNotes}</div></CardContent></Card>
      </div>

      <Input className="max-w-sm" placeholder="Search notices, or note #" value={search} onChange={(e) => setSearch(e.target.value)} />

      <Tabs defaultValue="board">
        <TabsList>
          <TabsTrigger value="board">Notice Board</TabsTrigger>
          <TabsTrigger value="notes">Office Notes</TabsTrigger>
        </TabsList>

        <TabsContent value="board" className="space-y-3">
          {loading ? (
            <p className="text-sm text-muted-foreground py-6">Loading…</p>
          ) : visibleNotices.length === 0 ? (
            <p className="text-sm text-muted-foreground py-6">Nothing is on the board right now.</p>
          ) : (
            visibleNotices.map((n) => (
              <Card key={n.id} className={n.is_pinned ? "border-primary/50" : ""}>
                <CardContent className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        {Boolean(n.is_pinned) && <Pin className="h-4 w-4 text-primary" />}
                        <span className="font-semibold">{n.title}</span>
                        <Badge className={PRIORITY_COLORS[n.priority] || ""}>{n.priority}</Badge>
                        <Badge variant="outline">{n.category}</Badge>
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {n.notice_no} · {(n.notice_date || "").slice(0, 10)}
                        {n.published_by_name ? ` · ${n.published_by_name}` : ""}
                        {n.department ? ` · ${n.department}` : ""}
                        {n.publish_until ? ` · until ${n.publish_until.slice(0, 10)}` : ""}
                      </div>
                    </div>
                    <div className="flex shrink-0 gap-2">
                      {Boolean(n.ack_required) && !n.acknowledged && (
                        <Button size="sm" onClick={() => handleAck(n.id)}><Check className="h-4 w-4 mr-1" /> I have read this</Button>
                      )}
                      {n.acknowledged && <Badge className="bg-green-100 text-green-800">Read receipt given</Badge>}
                      <Button size="sm" variant="outline" onClick={() => openDetail(n.id)}>Receipts</Button>
                      <Button size="sm" variant="ghost" onClick={() => handleArchive(n.id)} title="Take off the board"><Archive className="h-4 w-4" /></Button>
                    </div>
                  </div>
                  {n.body && <p className="text-sm whitespace-pre-wrap">{n.body}</p>}
                </CardContent>
              </Card>
            ))
          )}
        </TabsContent>

        <TabsContent value="notes">
          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Note No</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Subject</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>From</TableHead>
                    <TableHead>To</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {noteTotal === 0 ? (
                    <TableRow><TableCell colSpan={7} className="text-center py-8 text-muted-foreground">No office notes yet.</TableCell></TableRow>
                  ) : (
                    visibleNotes.map((n) => (
                      <TableRow key={n.id}>
                        <TableCell className="font-medium">{n.note_no}</TableCell>
                        <TableCell>{(n.note_date || "").slice(0, 10)}</TableCell>
                        <TableCell>{n.subject}</TableCell>
                        <TableCell>{n.note_type}</TableCell>
                        <TableCell>{n.from_name || "—"}</TableCell>
                        <TableCell>{n.to_name || "—"}</TableCell>
                        <TableCell><Badge className={NOTE_STATUS_COLORS[n.status] || ""}>{n.status}</Badge></TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
              <ListPagination page={notePage} totalPages={noteTotalPages} total={noteTotal} pageSize={notePageSize} onPageChange={setNotePage} onPageSizeChange={setNotePageSize} />
            </CardContent>
          </Card>
          <p className="text-xs text-muted-foreground mt-2">A note waits in the Digital Approvals inbox until it is signed off.</p>
        </TabsContent>
      </Tabs>

      <Dialog open={noticeOpen} onOpenChange={setNoticeOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader><DialogTitle>Publish a Notice</DialogTitle></DialogHeader>
          <div className="grid gap-3">
            <div><Label>Title</Label><Input value={noticeForm.title} onChange={(e) => setNoticeForm((f) => ({ ...f, title: e.target.value }))} /></div>
            <div><Label>Body</Label><Textarea rows={5} value={noticeForm.body} onChange={(e) => setNoticeForm((f) => ({ ...f, body: e.target.value }))} /></div>
            <div className="grid gap-3 md:grid-cols-3">
              <div>
                <Label>Category</Label>
                <Select value={noticeForm.category} onValueChange={(v) => setNoticeForm((f) => ({ ...f, category: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{NOTICE_CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div>
                <Label>Priority</Label>
                <Select value={noticeForm.priority} onValueChange={(v) => setNoticeForm((f) => ({ ...f, priority: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{NOTICE_PRIORITIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div><Label>Department</Label><Input value={noticeForm.department} onChange={(e) => setNoticeForm((f) => ({ ...f, department: e.target.value }))} /></div>
            </div>
            <div className="grid gap-3 md:grid-cols-3 items-end">
              <div><Label>Show until</Label><Input type="date" value={noticeForm.publish_until} onChange={(e) => setNoticeForm((f) => ({ ...f, publish_until: e.target.value }))} /></div>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={noticeForm.is_pinned} onCheckedChange={(v) => setNoticeForm((f) => ({ ...f, is_pinned: Boolean(v) }))} /> Pin to the top
              </label>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={noticeForm.ack_required} onCheckedChange={(v) => setNoticeForm((f) => ({ ...f, ack_required: Boolean(v) }))} /> Ask for a read receipt
              </label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNoticeOpen(false)}>Cancel</Button>
            <Button onClick={handleNotice} disabled={saving}>{saving ? "Saving…" : "Publish"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={noteOpen} onOpenChange={setNoteOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader><DialogTitle>New Office Note</DialogTitle></DialogHeader>
          <div className="grid gap-3">
            <div><Label>Subject</Label><Input value={noteForm.subject} onChange={(e) => setNoteForm((f) => ({ ...f, subject: e.target.value }))} /></div>
            <div><Label>Body</Label><Textarea rows={5} value={noteForm.body} onChange={(e) => setNoteForm((f) => ({ ...f, body: e.target.value }))} /></div>
            <div className="grid gap-3 md:grid-cols-4">
              <div>
                <Label>Type</Label>
                <Select value={noteForm.note_type} onValueChange={(v) => setNoteForm((f) => ({ ...f, note_type: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{NOTE_TYPES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div><Label>To</Label><Input value={noteForm.to_name} onChange={(e) => setNoteForm((f) => ({ ...f, to_name: e.target.value }))} /></div>
              <div><Label>Department</Label><Input value={noteForm.department} onChange={(e) => setNoteForm((f) => ({ ...f, department: e.target.value }))} /></div>
              <div><Label>Reference</Label><Input value={noteForm.reference_no} onChange={(e) => setNoteForm((f) => ({ ...f, reference_no: e.target.value }))} /></div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNoteOpen(false)}>Cancel</Button>
            <Button onClick={handleNote} disabled={saving}>{saving ? "Saving…" : "Send for sign-off"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{detail?.notice.title}</DialogTitle></DialogHeader>
          {detail && (
            <div className="space-y-3">
              <div className="text-xs text-muted-foreground">
                {detail.notice.notice_no} · {(detail.notice.notice_date || "").slice(0, 10)} · {detail.notice.status}
              </div>
              {detail.notice.body && <p className="text-sm whitespace-pre-wrap">{detail.notice.body}</p>}
              <Table>
                <TableHeader>
                  <TableRow><TableHead>Read by</TableHead><TableHead>When</TableHead><TableHead>Remarks</TableHead></TableRow>
                </TableHeader>
                <TableBody>
                  {detail.acknowledgements.length === 0 ? (
                    <TableRow><TableCell colSpan={3} className="text-center py-6 text-muted-foreground">No read receipts yet.</TableCell></TableRow>
                  ) : (
                    detail.acknowledgements.map((a) => (
                      <TableRow key={a.id}>
                        <TableCell>{a.person_name || "—"}</TableCell>
                        <TableCell>{(a.acknowledged_at || "").slice(0, 16).replace("T", " ")}</TableCell>
                        <TableCell>{a.remarks || "—"}</TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          )}
          <DialogFooter><Button variant="outline" onClick={() => setDetailOpen(false)}>Close</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default NoticeBoardPage;
