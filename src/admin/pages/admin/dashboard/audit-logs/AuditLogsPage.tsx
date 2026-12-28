import { useCallback, useEffect, useMemo, useState } from "react";
import { Eye, History, RefreshCw, Trash2 } from "lucide-react";
import { useAdminAuth } from "@admin/context/AdminAuthContext";
import { useToast } from "@admin/hooks/use-toast";
import { AdminApiError } from "@admin/lib/api";
import {
  deleteAllAuditLogs,
  deleteAuditLog,
  deleteAuditLogs,
  getAuditLogs,
} from "@admin/lib/data";
import type { AuditLog } from "@admin/lib/types";
import { Button } from "@admin/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@admin/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@admin/components/ui/alert-dialog";
import { Input } from "@admin/components/ui/input";
import { Skeleton } from "@admin/components/ui/skeleton";

const PAGE_SIZE = 25;

const TARGET_TABLES = [
  "podcasts",
  "playlists",
  "artists",
  "categories",
  "platforms",
];
const ACTIONS = ["create", "update", "delete", "reorder"];

const actionBadgeClass: Record<string, string> = {
  create: "bg-primary/15 text-primary",
  update: "bg-secondary text-secondary-foreground",
  delete: "bg-destructive/15 text-destructive",
  reorder: "bg-secondary text-secondary-foreground",
};

function formatTimestamp(value: string): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function prettyJson(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function errorCode(error: unknown): string {
  if (error instanceof AdminApiError) return error.code;
  if (error instanceof Error) return error.message;
  return "delete_failed";
}

export default function AuditLogsPage() {
  const { admin } = useAdminAuth();
  const { toast } = useToast();
  const canDelete = admin?.adminRole === "super_admin";

  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [targetTable, setTargetTable] = useState("");
  const [action, setAction] = useState("");

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [detail, setDetail] = useState<AuditLog | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AuditLog | null>(null);
  const [bulkDialogOpen, setBulkDialogOpen] = useState(false);
  const [deleteAllDialogOpen, setDeleteAllDialogOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Debounce the search box so each keystroke does not hit the database.
  useEffect(() => {
    const timer = setTimeout(() => {
      const next = searchInput.trim();
      if (next !== search) {
        setSearch(next);
        setPage(1);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [searchInput, search]);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getAuditLogs({
        page,
        limit: PAGE_SIZE,
        targetTable: targetTable || undefined,
        action: action || undefined,
        search: search || undefined,
      });
      setLogs(data.items);
      setTotal(data.total);

      // Deleting the last row on the current page can leave it out of range.
      if (data.items.length === 0 && page > 1) {
        const lastPage = Math.max(1, Math.ceil(data.total / PAGE_SIZE));
        if (lastPage < page) setPage(lastPage);
      }
    } catch (err) {
      console.error("Failed to load audit logs", err);
      setError(err instanceof Error ? err.message : "load_failed");
      setLogs([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [page, targetTable, action, search]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  // Selection is cleared when the page or filters change. That keeps bulk
  // deletes limited to rows the user actually sees.
  useEffect(() => {
    setSelectedIds(new Set());
  }, [page, targetTable, action, search]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const allOnPageSelected = useMemo(
    () => logs.length > 0 && logs.every((log) => selectedIds.has(log.id)),
    [logs, selectedIds],
  );

  const toggleSelected = (id: string) => {
    setSelectedIds((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAllOnPage = () => {
    setSelectedIds((previous) => {
      const next = new Set(previous);
      if (allOnPageSelected) {
        for (const log of logs) next.delete(log.id);
      } else {
        for (const log of logs) next.add(log.id);
      }
      return next;
    });
  };

  const runDelete = async (work: () => Promise<number>, label: string) => {
    setDeleting(true);
    try {
      const deletedCount = await work();
      toast({ title: "Deleted", description: `${deletedCount} ${label} deleted.` });
      setSelectedIds(new Set());
      await loadLogs();
    } catch (err) {
      const code = errorCode(err);
      toast({
        variant: "destructive",
        title: "Delete failed",
        description:
          code === "delete_not_permitted"
            ? "Database role cannot delete audit logs. Grant DELETE on admin_audit_log to the runtime role."
            : code,
      });
    } finally {
      setDeleting(false);
    }
  };

  const confirmSingleDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    await runDelete(() => deleteAuditLog(target.id), "audit log entry");
  };

  const confirmBulkDelete = async () => {
    const ids = Array.from(selectedIds);
    setBulkDialogOpen(false);
    if (ids.length === 0) return;
    await runDelete(() => deleteAuditLogs(ids), "audit log entries");
  };

  const confirmDeleteAll = async () => {
    setDeleteAllDialogOpen(false);
    await runDelete(() => deleteAllAuditLogs(), "audit log entries");
  };

  const clearFilters = () => {
    setSearchInput("");
    setSearch("");
    setTargetTable("");
    setAction("");
    setPage(1);
  };

  const hasFilters = Boolean(search || targetTable || action);

  return (
    <main className="p-4 sm:p-6 lg:p-8">
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-headline text-3xl font-bold tracking-tight">
            হিস্টরি
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Audit Logs · মোট {total}টি এন্ট্রি
          </p>
        </div>
        {canDelete && (
          <Button
            variant="destructive"
            onClick={() => setDeleteAllDialogOpen(true)}
            disabled={deleting || total === 0}
          >
            <Trash2 className="mr-2 h-4 w-4" />
            সব ডিলিট করুন
          </Button>
        )}
      </div>

      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center">
        <Input
          placeholder="টার্গেট আইডি বা অ্যাকশন খুঁজুন..."
          value={searchInput}
          onChange={(event) => setSearchInput(event.target.value)}
          className="w-full md:max-w-sm"
        />
        <select
          aria-label="Target table"
          value={targetTable}
          onChange={(event) => {
            setTargetTable(event.target.value);
            setPage(1);
          }}
          className="h-10 rounded-md border border-input bg-background px-3 text-sm text-foreground"
        >
          <option value="">সব টেবিল</option>
          {TARGET_TABLES.map((table) => (
            <option key={table} value={table}>
              {table}
            </option>
          ))}
        </select>
        <select
          aria-label="Action"
          value={action}
          onChange={(event) => {
            setAction(event.target.value);
            setPage(1);
          }}
          className="h-10 rounded-md border border-input bg-background px-3 text-sm text-foreground"
        >
          <option value="">সব অ্যাকশন</option>
          {ACTIONS.map((entry) => (
            <option key={entry} value={entry}>
              {entry}
            </option>
          ))}
        </select>
        <div className="flex items-center gap-2 md:ml-auto">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadLogs()}
            disabled={loading || deleting}
          >
            <RefreshCw className="mr-2 h-4 w-4" />
            রিফ্রেশ
          </Button>
          {hasFilters && (
            <Button variant="ghost" size="sm" onClick={clearFilters}>
              ফিল্টার মুছুন
            </Button>
          )}
        </div>
      </div>

      {canDelete && selectedIds.size > 0 && (
        <div className="mb-4 flex flex-col gap-3 rounded-lg border border-destructive/40 bg-card px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-sm text-muted-foreground">
            {selectedIds.size}টি এন্ট্রি নির্বাচিত
          </span>
          <Button
            variant="destructive"
            size="sm"
            onClick={() => setBulkDialogOpen(true)}
            disabled={deleting}
          >
            <Trash2 className="mr-2 h-4 w-4" />
            Delete Selected ({selectedIds.size})
          </Button>
        </div>
      )}

      {!loading && !error && canDelete && logs.length > 0 && (
        <div className="mb-2 flex items-center gap-2 rounded-md border border-border bg-card px-4 py-2 text-sm md:hidden">
          <input
            id="audit-logs-select-all-mobile"
            type="checkbox"
            aria-label="Select all on this page"
            checked={allOnPageSelected}
            onChange={toggleAllOnPage}
            className="h-4 w-4 accent-primary"
          />
          <label htmlFor="audit-logs-select-all-mobile">
            এই পেজের সব নির্বাচন করুন
          </label>
        </div>
      )}

      {loading ? (
        <div
          className="space-y-2"
          aria-busy="true"
          aria-label="Loading audit logs"
        >
          {Array.from({ length: 6 }).map((_, index) => (
            <div
              key={index}
              className="flex items-center gap-4 rounded-lg border border-border bg-card p-4"
            >
              {canDelete && <Skeleton className="h-4 w-4" />}
              <Skeleton className="h-6 w-20 rounded-full" />
              <Skeleton className="h-4 flex-1" />
              <Skeleton className="hidden h-4 w-32 md:block" />
              <Skeleton className="hidden h-4 w-28 md:block" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border px-4 py-12 text-center">
          <p className="text-sm text-muted-foreground">
            হিস্টরি লোড করা যায়নি। ({error})
          </p>
          <Button variant="outline" size="sm" onClick={() => void loadLogs()}>
            আবার চেষ্টা করুন
          </Button>
        </div>
      ) : logs.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border px-4 py-12 text-center">
          <History className="h-10 w-10 text-muted-foreground/40" />
          <div>
            <p className="font-medium">কোনো হিস্টরি পাওয়া যায়নি</p>
            <p className="text-sm text-muted-foreground">
              {hasFilters
                ? "এই ফিল্টারে কোনো এন্ট্রি নেই। ফিল্টার বদলে দেখুন।"
                : "এখনো কোনো অ্যাডমিন কাজের হিস্টরি নেই।"}
            </p>
          </div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-border bg-card">
          <div className="hidden items-center gap-3 border-b border-border px-4 py-3 text-xs font-medium uppercase tracking-wide text-muted-foreground md:flex">
            {canDelete && (
              <input
                type="checkbox"
                aria-label="Select all on this page"
                checked={allOnPageSelected}
                onChange={toggleAllOnPage}
                className="h-4 w-4 accent-primary"
              />
            )}
            <span className="w-24">Action</span>
            <span className="flex-1">Target</span>
            <span className="w-48">Actor</span>
            <span className="w-40">Time</span>
            <span className="w-20 text-right">Actions</span>
          </div>

          {logs.map((log) => (
            <div
              key={log.id}
              className="flex flex-col gap-3 border-b border-border px-4 py-3 last:border-b-0 md:flex-row md:items-center"
            >
              <div className="flex items-start gap-3 md:items-center">
                {canDelete && (
                  <input
                    type="checkbox"
                    aria-label={`Select audit log ${log.id}`}
                    checked={selectedIds.has(log.id)}
                    onChange={() => toggleSelected(log.id)}
                    className="mt-1 h-4 w-4 accent-primary md:mt-0"
                  />
                )}
                <span
                  className={`inline-flex w-fit items-center rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ${
                    actionBadgeClass[log.action] ??
                    "bg-secondary text-secondary-foreground"
                  }`}
                >
                  {log.action || "unknown"}
                </span>
              </div>

              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium">{log.target_table}</div>
                <div
                  className="truncate font-mono text-xs text-muted-foreground"
                  title={log.target_id}
                >
                  {log.target_id}
                </div>
              </div>

              <div className="min-w-0 md:w-48">
                <div className="truncate text-sm">
                  {log.actor_name ||
                    log.actor_email ||
                    log.actor_user_id ||
                    "System"}
                </div>
                {log.actor_email && log.actor_name && (
                  <div className="truncate text-xs text-muted-foreground">
                    {log.actor_email}
                  </div>
                )}
              </div>

              <div className="text-xs text-muted-foreground md:w-40">
                {formatTimestamp(log.created_at)}
              </div>

              <div className="flex items-center gap-1 md:w-20 md:justify-end">
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setDetail(log)}
                  aria-label="View details"
                  title="বিস্তারিত দেখুন"
                >
                  <Eye className="h-4 w-4" />
                </Button>
                {canDelete && (
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => setDeleteTarget(log)}
                    aria-label="Delete entry"
                    title="ডিলিট করুন"
                    disabled={deleting}
                  >
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="mt-4 flex flex-col items-center justify-between gap-3 sm:flex-row">
        <div className="text-sm text-muted-foreground">
          মোট {total}টি এন্ট্রি · পৃষ্ঠা {page} / {totalPages}
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setPage((current) => Math.max(1, current - 1))}
            disabled={page <= 1 || loading}
          >
            আগের
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              setPage((current) => Math.min(totalPages, current + 1))
            }
            disabled={page >= totalPages || loading}
          >
            পরের
          </Button>
        </div>
      </div>

      {/* Details dialog with pretty-printed before/after JSON. */}
      <Dialog
        open={!!detail}
        onOpenChange={(open) => !open && setDetail(null)}
      >
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>হিস্টরি বিস্তারিত</DialogTitle>
            <DialogDescription>
              {detail ? `${detail.action} · ${detail.target_table}` : ""}
            </DialogDescription>
          </DialogHeader>
          {detail && (
            <div className="space-y-4">
              <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-xs text-muted-foreground">ID</dt>
                  <dd className="font-mono">{detail.id}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Action</dt>
                  <dd className="capitalize">{detail.action}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Target</dt>
                  <dd className="break-all font-mono text-xs">
                    {detail.target_table} / {detail.target_id}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Actor</dt>
                  <dd className="break-all">
                    {detail.actor_name || "—"}
                    {detail.actor_email ? ` (${detail.actor_email})` : ""}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Time</dt>
                  <dd>{formatTimestamp(detail.created_at)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Request ID</dt>
                  <dd className="break-all font-mono text-xs">
                    {detail.request_id || "—"}
                  </dd>
                </div>
              </dl>

              <div>
                <h3 className="mb-2 text-sm font-semibold">Before</h3>
                <pre className="max-h-64 overflow-auto rounded-md border border-border bg-background p-3 text-xs">
                  {prettyJson(detail.before_summary)}
                </pre>
              </div>
              <div>
                <h3 className="mb-2 text-sm font-semibold">After</h3>
                <pre className="max-h-64 overflow-auto rounded-md border border-border bg-background p-3 text-xs">
                  {prettyJson(detail.after_summary)}
                </pre>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>এই এন্ট্রি ডিলিট করবেন?</AlertDialogTitle>
            <AlertDialogDescription>
              Audit log #{deleteTarget?.id} ({deleteTarget?.action}{" "}
              {deleteTarget?.target_table}) permanently delete হবে। এটি ফিরিয়ে
              আনা যাবে না।
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>বাতিল</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmSingleDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              ডিলিট করুন
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={bulkDialogOpen} onOpenChange={setBulkDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {selectedIds.size}টি এন্ট্রি ডিলিট করবেন?
            </AlertDialogTitle>
            <AlertDialogDescription>
              নির্বাচিত {selectedIds.size}টি audit log permanently delete হবে।
              এটি ফিরিয়ে আনা যাবে না।
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>বাতিল</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmBulkDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              ডিলিট করুন
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={deleteAllDialogOpen}
        onOpenChange={setDeleteAllDialogOpen}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>সব হিস্টরি ডিলিট করবেন?</AlertDialogTitle>
            <AlertDialogDescription>
              সব audit log এন্ট্রি permanently delete হবে। এই কাজটি ফিরিয়ে
              আনা যাবে না। ফিল্টার যাই থাকুক, সব এন্ট্রি মুছে যাবে।
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>বাতিল</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDeleteAll}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              সব ডিলিট করুন
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  );
}
