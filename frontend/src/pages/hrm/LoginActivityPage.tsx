import { useState, useEffect, useCallback } from "react";
import { dataClient } from "@/integrations/data/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Search, Activity, RefreshCw } from "lucide-react";
import { ListPagination } from "@/components/sales-workflow/ListPagination";
import { useServerPagedList } from "@/hooks/use-server-paged-rows";
import { useDebounced } from "@/hooks/use-debounced";
import { format } from "date-fns";

interface LoginLog {
  id: string;
  user_id: string;
  ip_address: string | null;
  user_agent: string | null;
  login_time: string;
  logout_time: string | null;
  user_name?: string;
  username?: string;
}

export default function LoginActivityPage() {
  const [search, setSearch] = useState("");
  const term = useDebounced(search);

  /**
   * One page of logins at a time.
   *
   * The search is answered by the database, not by filtering rows already in
   * the browser: an address-looking term is matched against ip_address, and
   * anything else is looked up in profiles first, then the logins of the people
   * it found are fetched. Only the page on screen is hydrated with names, so
   * the screen no longer stops at the two hundredth login.
   */
  const loadPage = useCallback(async ({ limit, offset }: { limit: number; offset: number }) => {
    const needle = term.trim();
    const isAddress = needle !== "" && /^[0-9.:]+$/.test(needle);
    let userIds: string[] | null = null;

    if (needle && !isAddress) {
      const [byName, byUsername] = await Promise.all([
        dataClient.from("profiles").select("id").ilike("name", `%${needle}%`).limit(500),
        dataClient.from("profiles").select("id").ilike("username", `%${needle}%`).limit(500),
      ]);
      const ids = new Set<string>();
      [...((byName.data || []) as any[]), ...((byUsername.data || []) as any[])]
        .forEach((p: any) => ids.add(p.id));
      // No one matches, so no login can: an impossible id keeps the query empty.
      userIds = ids.size ? [...ids] : ["\u0000none"];
    }

    const build = () => {
      let q: any = dataClient.from("login_logs" as any).select("*").order("login_time", { ascending: false });
      if (userIds) q = q.in("user_id", userIds);
      if (isAddress) q = q.ilike("ip_address", `%${needle}%`);
      return q;
    };

    const [rowRes, countRes] = await Promise.all([
      build().range(offset, offset + limit - 1),
      build().count(),
    ]);

    const logRows = ((rowRes?.data || []) as any[]);
    let enriched: LoginLog[] = logRows as any;
    if (logRows.length) {
      const pageUserIds = [...new Set(logRows.map((l: any) => l.user_id))];
      const { data: profiles } = await dataClient
        .from("profiles")
        .select("id, name, username")
        .in("id", pageUserIds);
      const profileMap: Record<string, { name: string; username: string }> = {};
      (profiles || []).forEach((pr: any) => { profileMap[pr.id] = { name: pr.name, username: pr.username }; });
      enriched = logRows.map((l: any) => ({
        ...l,
        user_name: profileMap[l.user_id]?.name || "Unknown",
        username: profileMap[l.user_id]?.username || "-",
      }));
    }

    return {
      data: enriched,
      count: countRes?.error ? 0 : Number(countRes?.count ?? 0),
      error: rowRes?.error ?? null,
    };
  }, [term]);

  const {
    paged: filtered, page, setPage, pageSize, setPageSize, totalPages, total, loading, refresh: fetchLogs,
  } = useServerPagedList<LoginLog>({ load: loadPage, deps: [term], initialPageSize: 50 });

  const formatTime = (ts: string | null) => {
    if (!ts) return "-";
    try { return format(new Date(ts), "dd MMM yyyy, hh:mm a"); } catch { return ts; }
  };

  const getBrowser = (ua: string | null) => {
    if (!ua) return "-";
    if (ua.includes("Chrome")) return "Chrome";
    if (ua.includes("Firefox")) return "Firefox";
    if (ua.includes("Safari")) return "Safari";
    if (ua.includes("Edge")) return "Edge";
    return "Other";
  };

  return (
    <div className="p-4 lg:p-6 space-y-6 max-w-[1600px] mx-auto">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
            <Activity className="w-6 h-6" /> Login Activity
          </h1>
          <p className="text-muted-foreground">Track employee login and logout activity</p>
        </div>
        <Button variant="outline" onClick={fetchLogs} disabled={loading}>
          <RefreshCw className={`w-4 h-4 mr-2 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-4">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input placeholder="Search by name, username, or IP..." value={search} onChange={e => setSearch(e.target.value)} className="pl-9" />
            </div>
            <Badge variant="secondary">{total} records</Badge>
          </div>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>User</TableHead>
                <TableHead>Username</TableHead>
                <TableHead>Login Time</TableHead>
                <TableHead>Logout Time</TableHead>
                <TableHead>Duration</TableHead>
                <TableHead>IP Address</TableHead>
                <TableHead>Browser</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map(log => {
                let duration = "-";
                if (log.login_time && log.logout_time) {
                  const diff = new Date(log.logout_time).getTime() - new Date(log.login_time).getTime();
                  const mins = Math.round(diff / 60000);
                  duration = mins < 60 ? `${mins}m` : `${Math.floor(mins / 60)}h ${mins % 60}m`;
                }
                return (
                  <TableRow key={log.id}>
                    <TableCell className="font-medium">{log.user_name}</TableCell>
                    <TableCell><code className="text-xs bg-muted px-1.5 py-0.5 rounded">{log.username}</code></TableCell>
                    <TableCell className="text-sm">{formatTime(log.login_time)}</TableCell>
                    <TableCell className="text-sm">
                      {log.logout_time ? formatTime(log.logout_time) : (
                        <Badge variant="default" className="text-xs">Active</Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">{duration}</TableCell>
                    <TableCell className="font-mono text-xs">{log.ip_address || "-"}</TableCell>
                    <TableCell className="text-sm">{getBrowser(log.user_agent)}</TableCell>
                  </TableRow>
                );
              })}
              {total === 0 && (
                <TableRow>
                  <TableCell colSpan={7} className="text-center text-muted-foreground py-8">
                    {loading ? "Loading..." : "No login activity found"}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
          <ListPagination page={page} totalPages={totalPages} total={total} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={setPageSize} />
        </CardContent>
      </Card>
    </div>
  );
}
