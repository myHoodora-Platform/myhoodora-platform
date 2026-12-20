"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { CLAIM_STATUSES, PRIZE_TYPE_NAMES, PRIZE_TYPES, type ClaimStatus, type PrizeType, type RewardClaimAdmin } from "@myhoodora/api-contract/rewards";
import { Button } from "@myhoodora/ui/button";
import { ActionDialog } from "@/components/admin/action-dialog";
import { AdminToolbar, FilterSelect, SearchBox, StatusTabs } from "@/components/admin/admin-toolbar";
import { DataTable, Pager, countLabel } from "@/components/admin/data-table";
import { useAuth } from "@/context/AuthContext";
import { errorMessage } from "@/lib/api/client";
import { startInboxConversation } from "@/lib/api/admin/support";
import { decideClaim, downloadClaimsCsv, getClaims } from "@/lib/api/rewards";
import { lagosLabel } from "../seasons/lagos-time";
import { useAdminSession } from "../session";
import { useAdminQuery } from "../use-admin-query";

const STATUS_LABEL: Record<ClaimStatus, string> = { pending: "Pending", approved: "Approved", rejected: "Rejected", fulfilled: "Fulfilled", expired: "Expired" };
type Decision = "approved" | "rejected" | "fulfilled";
const DECIDE: Record<Decision, { title: string; label: string; consequence: string; reasons: string[]; destructive?: boolean }> = {
  approved: { title: "Approve this claim", label: "Approve", consequence: "You've checked the winner and their details. Nothing is paid by the app: mark it fulfilled once it has been sent.", reasons: ["Identity and details checked", "Spoke to the winner"] },
  rejected: { title: "Reject this claim", label: "Reject", destructive: true, consequence: "The winner sees “Not approved”. Their details are deleted on the retention date.", reasons: ["Details don't match the account", "Duplicate or fraudulent account", "Not eligible under the rules", "Winner withdrew"] },
  fulfilled: { title: "Mark as fulfilled", label: "Mark fulfilled", consequence: "Record that the prize has been sent. The winner sees “Sent”.", reasons: ["Airtime or data sent", "Voucher sent", "Delivered", "Collected in person"] },
};

/** Admin → Festive hub → Winners (contract §57): every prize claim, checked by staff before anything is sent. */
export function WinnersPanel() {
  const { user } = useAuth();
  const { role } = useAdminSession();
  const router = useRouter();
  const [status, setStatus] = useState<ClaimStatus | "all">("pending");
  const [prizeType, setPrizeType] = useState<PrizeType | "">("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [acting, setActing] = useState<{ c: RewardClaimAdmin; d: Decision } | null>(null);
  const [messaging, setMessaging] = useState<RewardClaimAdmin | null>(null);
  const query = { status, prizeType: prizeType || undefined, q: q || undefined, page, pageSize: 25 };
  const list = useAdminQuery((u) => getClaims(u, query), `winners:${JSON.stringify(query)}`);

  const csv = async () => {
    if (!user) return;
    try {
      await downloadClaimsCsv(user, query);
      toast.success("Downloaded. The export is recorded in the audit log.");
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <div className="space-y-4">
      <StatusTabs<ClaimStatus | "all">
        tabs={[...CLAIM_STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] })), { value: "all" as const, label: "All" }]}
        active={status}
        onChange={(s) => {
          setStatus(s);
          setPage(1);
        }}
      />
      <AdminToolbar count={countLabel(list.data, "claim")}>
        <SearchBox value={q} onSearch={(v) => (setQ(v), setPage(1))} placeholder="Search by name" />
        <FilterSelect label="Prize" value={prizeType} options={PRIZE_TYPES.map((t) => ({ value: t, label: PRIZE_TYPE_NAMES[t] }))} onChange={(v) => (setPrizeType(v as PrizeType | ""), setPage(1))} />
        <Button variant="outline" onClick={() => void csv()}>
          <Download className="size-4" aria-hidden /> CSV
        </Button>
      </AdminToolbar>
      <DataTable<RewardClaimAdmin>
        page={list.data}
        loading={list.loading}
        refreshing={list.refreshing}
        error={list.error}
        onRetry={list.refetch}
        rowKey={(c) => c.id}
        primary={(c) => (
          <>
            <span className="font-semibold">{c.displayName}</span>
            <span className="block text-xs text-muted-foreground">
              {c.prize} · ₦{c.valueNaira.toLocaleString("en-NG")}
            </span>
          </>
        )}
        columns={[
          { header: "Winner", cell: (c) => <span className="font-medium">{c.displayName}</span> },
          { header: "Prize", cell: (c) => `${c.prize} (₦${c.valueNaira.toLocaleString("en-NG")})`, mobile: true },
          { header: "Status", cell: (c) => STATUS_LABEL[c.status] + (c.status === "pending" ? (c.submittedAt ? ", form in" : ", no form yet") : ""), mobile: true },
          {
            header: "Details",
            cell: (c) => (c.detailsDeleted ? <span className="text-muted-foreground">Deleted</span> : c.details ? `${c.details.fullName}${c.details.phone ? ` · ${c.details.phone}` : ""}${c.details.email ? ` · ${c.details.email}` : ""}` : <span className="text-muted-foreground">Not sent</span>),
            mobile: true,
          },
          { header: "Won", cell: (c) => lagosLabel(c.wonAt) },
          { header: "Claim by", cell: (c) => lagosLabel(c.expiresAt) },
          { header: "Last decision", cell: (c) => { const d = c.decisions.at(-1); return d ? `${STATUS_LABEL[d.status]}: ${d.reason}` : "–"; } },
        ]}
        actions={[
          { label: "Approve", onSelect: (c) => setActing({ c, d: "approved" }), hidden: (c) => c.status !== "pending" || !c.submittedAt },
          { label: "Mark fulfilled", onSelect: (c) => setActing({ c, d: "fulfilled" }), hidden: (c) => c.status !== "approved" },
          { label: "Message the winner", onSelect: (c) => setMessaging(c) },
          { label: "Reject", destructive: true, onSelect: (c) => setActing({ c, d: "rejected" }), hidden: (c) => c.status !== "pending" && c.status !== "approved" },
        ]}
        empty={<p className="p-8 text-center text-sm text-muted-foreground">No claims here.</p>}
      />
      {list.data && <Pager page={list.data} onPage={setPage} />}

      {acting && (
        <ActionDialog
          open
          onOpenChange={(x) => !x && setActing(null)}
          title={DECIDE[acting.d].title}
          consequence={
            <>
              <strong>{acting.c.displayName}</strong>, {acting.c.prize}. {DECIDE[acting.d].consequence}
            </>
          }
          reasons={DECIDE[acting.d].reasons}
          destructive={DECIDE[acting.d].destructive}
          confirmLabel={DECIDE[acting.d].label}
          onConfirm={async ({ reason, note }) => {
            if (!user) return;
            await decideClaim(user, acting.c.id, acting.d, [reason, note].filter(Boolean).join(": "));
            toast.success("Recorded in the audit log.");
            void list.refetch();
          }}
        />
      )}
      {messaging && (
        <ActionDialog
          open
          onOpenChange={(x) => !x && setMessaging(null)}
          title="Message the winner"
          consequence={`Opens a support conversation with ${messaging.displayName} in the inbox, about their claim.`}
          confirmLabel="Start conversation"
          requireReason={false}
          onConfirm={async () => {
            if (!user) return;
            const thread = await startInboxConversation(
              user,
              { uid: messaging.uid, subject: "About your festive surprise claim", body: `Hello ${messaging.displayName}, this is the myHoodora team about your claim for ${messaging.prize}.` },
              role,
            );
            router.push(`/admin/inbox/${thread.id}`);
          }}
        />
      )}
    </div>
  );
}
