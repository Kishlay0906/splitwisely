"use client";
import { useState } from "react";
import {
  api,
  categories,
  dateLabel,
  groupPath,
  message,
  money,
  paise,
  rupees,
  ymd,
  type Dashboard,
  type Expense,
  type Transfer,
} from "@/lib/api";
import { Avatar, ErrorNote, Modal } from "./common";
import { Button } from "./ui/button";
export type Utility =
  | "new-group"
  | "friend"
  | "member"
  | "settings"
  | "settle"
  | "channels";
export function UtilityForm({
  kind,
  dashboard: d,
  user,
  transfer,
  onClose,
  done,
}: {
  kind: Utility;
  dashboard: Dashboard | null;
  user: string;
  transfer?: Transfer | null;
  onClose: () => void;
  done: (group?: string) => Promise<void>;
}) {
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const b = d?.budget;
  const [key] = useState(() => crypto.randomUUID());
  const [channel, setChannel] = useState("email");
  const title = {
    "new-group": "Create a group",
    friend: "Add a friend",
    member: "Add member",
    settings: "Budget settings",
    settle: "Record settlement",
    channels: "Link receipt channel",
  }[kind];
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      const f = new FormData(e.currentTarget);
      const s = (key: string) => String(f.get(key) ?? "");
      const p = groupPath(d?.group.id ?? "");
      let group: string | undefined;
      if (kind === "new-group") {
        const r = await api<{ id?: string; group?: { id: string } }>(
          "/groups",
          "POST",
          { name: s("name"), start: s("start"), end: s("end") },
        );
        group = r.id ?? r.group?.id;
      } else if (kind === "friend") {
        const r = await api<{ id?: string; group?: { id: string } }>(
          "/friends",
          "POST",
          { email: s("email") },
        );
        group = r.id ?? r.group?.id;
      } else if (kind === "member")
        await api(p + "/members", "POST", {
          email: s("email"),
          role: s("role"),
          alias: s("alias"),
        });
      else if (kind === "channels")
        await api(p + "/channels", "POST", {
          channel,
          identity: s("identity"),
          user: s("user"),
        });
      else if (kind === "settle")
        await api(p + "/settle", "POST", {
          from: s("from"),
          to: s("to"),
          amount: paise(s("amount")),
          key,
        });
      else if (kind === "settings") {
        const caps = Object.fromEntries(
          categories.filter((c) => s(c).trim()).map((c) => [c, paise(s(c))]),
        );
        await api(p + "/budget", "PUT", {
          budget: paise(s("budget")),
          start: s("start"),
          end: s("end"),
          timezone: s("timezone"),
          caps,
        });
      }
      await done(group);
      onClose();
    } catch (e) {
      setErr(message(e));
    } finally {
      setBusy(false);
    }
  }
  const roster = d?.members ?? [];
  return (
    <Modal title={title} onClose={onClose}>
      <form className="form-content" onSubmit={submit}>
        {kind === "new-group" && (
          <label>
            Group name
            <input
              name="name"
              required
              maxLength={100}
              placeholder="e.g. Goa getaway"
            />
          </label>
        )}
        {(kind === "new-group" || kind === "settings") && (
          <div className="two-fields">
            <label>
              Start date
              <input
                required
                type="date"
                name="start"
                defaultValue={kind === "settings" ? b?.start : ymd()}
              />
            </label>
            <label>
              End date
              <input
                required
                type="date"
                name="end"
                defaultValue={kind === "settings" ? b?.end : ymd()}
              />
            </label>
          </div>
        )}
        {kind === "settings" && (
          <>
            <div className="two-fields">
              <label>
                Trip budget (₹)
                <input
                  required
                  inputMode="decimal"
                  name="budget"
                  defaultValue={rupees(b?.budget)}
                />
              </label>
              <label>
                Time zone
                <input required name="timezone" defaultValue={b?.timezone} />
              </label>
            </div>
            <h4>Category caps</h4>
            <div className="two-fields">
              {categories.map((c) => (
                <label key={c}>
                  {c} (₹)
                  <input
                    name={c}
                    inputMode="decimal"
                    placeholder="No cap"
                    defaultValue={
                      b?.caps?.[c] !== undefined ? rupees(b.caps[c]) : ""
                    }
                  />
                </label>
              ))}
            </div>
          </>
        )}
        {(kind === "friend" || kind === "member") && (
          <label>
            Member email
            <input
              required
              type="email"
              name="email"
              autoComplete="email"
              placeholder="friend@example.com"
            />
          </label>
        )}
        {kind === "member" && (
          <div className="two-fields">
            <label>
              Role
              <select name="role">
                <option value="member">Member</option>
                <option value="admin">Admin</option>
              </select>
            </label>
            <label>
              Alias
              <input name="alias" placeholder="Optional nickname" />
            </label>
          </div>
        )}
        {kind === "channels" && (
          <>
            <label>
              Channel
              <select
                value={channel}
                onChange={(e) => setChannel(e.target.value)}
              >
                <option value="email">Inbound email</option>
                <option value="telegram">Telegram</option>
              </select>
            </label>
            <label>
              {channel === "email"
                ? "Verified sender email"
                : "Telegram sender and chat identity"}
              <input
                name="identity"
                required
                placeholder={
                  channel === "email" ? "you@example.com" : "sender-id:chat-id"
                }
              />
            </label>
            <label>
              Member
              <select name="user" defaultValue={user}>
                {roster.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        {kind === "settle" && (
          <>
            <p className="hint">Record a payment that has already been made.</p>
            <div className="two-fields">
              <label>
                Paid by
                <select name="from" defaultValue={transfer?.from ?? user}>
                  {roster.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Paid to
                <select
                  name="to"
                  defaultValue={
                    transfer?.to ?? roster.find((m) => m.id !== user)?.id
                  }
                >
                  {roster.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              Amount (₹)
              <input
                name="amount"
                required
                inputMode="decimal"
                defaultValue={transfer ? rupees(transfer.amount) : ""}
              />
            </label>
          </>
        )}
        <ErrorNote text={err} />
        <div className="modal-actions">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? "Saving…" : kind === "settings" ? "Save budget" : title}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
export function ExpenseDetail({
  expense: e,
  dashboard: d,
  canReverse,
  onClose,
  done,
}: {
  expense: Expense;
  dashboard: Dashboard;
  canReverse: boolean;
  onClose: () => void;
  done: () => Promise<void>;
}) {
  const [reverse, setReverse] = useState(false);
  const [reason, setReason] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const payer = d.members.find((m) => m.id === e.payer)?.name ?? "Member";
  return (
    <Modal title={e.merchant} onClose={onClose}>
      <div className="detail-amount">{money(e.total_paise)}</div>
      <p className="hint">
        {e.category} · {dateLabel(e.occurred_at, true)} · {payer} paid
      </p>
      {e.reversed && <span className="pill warn">Reversed</span>}
      <h3>Expense split</h3>
      {e.shares?.map((s) => (
        <div key={s.user} className="data-row">
          <Avatar
            small
            name={d.members.find((m) => m.id === s.user)?.name ?? "Member"}
            index={d.members.findIndex((m) => m.id === s.user)}
          />
          <span className="row-main">
            {d.members.find((m) => m.id === s.user)?.name}
          </span>
          <b>{money(s.owed)}</b>
        </div>
      ))}
      {canReverse && !e.reversed && (
        <div className="reversal">
          {reverse ? (
            <>
              <label>
                Reason for reversal
                <input
                  required
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </label>
              <Button
                variant="outline"
                disabled={busy || !reason.trim()}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await api(
                      groupPath(d.group.id) + "/expense/" + e.id + "/reverse",
                      "POST",
                      { reason },
                    );
                    await done();
                    onClose();
                  } catch (e) {
                    setErr(message(e));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Confirm reversal
              </Button>
            </>
          ) : (
            <button className="text-action" onClick={() => setReverse(true)}>
              Reverse expense
            </button>
          )}
        </div>
      )}
      <ErrorNote text={err} />
    </Modal>
  );
}
