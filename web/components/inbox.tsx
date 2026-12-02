"use client";
import { useCallback, useEffect, useState } from "react";
import {
  Check,
  Copy,
  ExternalLink,
  FileImage,
  FileText,
  Inbox,
  Paperclip,
  ReceiptText,
  Users,
} from "lucide-react";
import type { Socket } from "socket.io-client";
import {
  api,
  dateLabel,
  first,
  groupPath,
  message,
  money,
  type Draft,
  type DraftBody,
  type Group,
  type InboxItem,
  type Member,
} from "@/lib/api";
import { ErrorNote, Modal, statusText, tone } from "./common";
import { Button } from "./ui/button";
import { RuleEditor, Summary } from "./editor";
export function InboxList({
  items,
  open,
}: {
  items: InboxItem[];
  open: (id: string) => void;
}) {
  return (
    <>
      {items.length ? (
        items.map((item) => (
          <button
            className="expense-row inbox-row"
            key={item.id}
            onClick={() => open(item.id)}
          >
            <span
              className={
                "expense-icon " +
                (item.status === "DUPLICATE_WARNING" ? "peach" : "mint")
              }
            >
              <ReceiptText size={19} />
            </span>
            <span className="row-main">
              <strong>{item.merchant || "Incoming receipt"}</strong>
              <small>
                {item.source.replaceAll("_", " ")}{" "}
                {item.total_paise !== null && "· " + money(item.total_paise)}
              </small>
            </span>
            <span className={"pill " + tone(item.status)}>
              {statusText(item.status)}
            </span>
          </button>
        ))
      ) : (
        <div className="empty">
          <Inbox size={25} />
          <p>Your receipt inbox is clear.</p>
        </div>
      )}
    </>
  );
}
function ProofLink({
  group,
  id,
  channel,
  onError,
  thumbnail = false,
}: {
  group: string;
  id: string;
  channel: string;
  onError: (s: string) => void;
  thumbnail?: boolean;
}) {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const sign = useCallback(async () => {
    setBusy(true);
    try {
      const proof = await api<{ url: string }>(
        groupPath(group) + "/proof/" + id + "/url",
      );
      setUrl(proof.url);
    } catch (e) {
      onError(message(e));
    } finally {
      setBusy(false);
    }
  }, [group, id, onError]);
  useEffect(() => {
    if (thumbnail) void sign();
  }, [thumbnail, sign]);
  return (
    <div className="proof-link">
      {url ? (
        <a href={url} target="_blank" rel="noopener noreferrer">
          {thumbnail && (
            <img
              src={url}
              alt={channel + " receipt proof"}
              className="proof-thumb"
            />
          )}
          Open {channel} proof <ExternalLink size={13} />
        </a>
      ) : (
        <button className="text-action" disabled={busy} onClick={sign}>
          <Paperclip size={14} />
          {busy ? "Loading…" : "View " + channel + " proof"}
        </button>
      )}
    </div>
  );
}
function ReceiptCard({
  body,
  title,
  proofs,
  group,
  onError,
}: {
  body: DraftBody;
  title: string;
  proofs: Draft["proofs"];
  group: string;
  onError: (s: string) => void;
}) {
  return (
    <div className="receipt-card">
      <small>{title}</small>
      <strong>{body.merchant}</strong>
      <b>{money(body.declared ?? body.rule.subtotal)}</b>
      <span>{dateLabel(body.occurred, true)}</span>
      <span>Reference · {body.reference || "None"}</span>
      {proofs.map((p) => (
        <ProofLink
          key={p.id}
          thumbnail
          {...p}
          group={group}
          onError={onError}
        />
      ))}
    </div>
  );
}
export function Inspect({
  id,
  group,
  groups,
  user,
  roster,
  socket,
  onRefresh,
  onClose,
}: {
  id: string;
  group: string;
  groups: Group[];
  user: string;
  roster: Member[];
  socket: Socket | null;
  onRefresh: () => Promise<void>;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [edit, setEdit] = useState<DraftBody | null>(null);
  const [err, setErr] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [destination, setDestination] = useState("");
  const path = groupPath(group) + "/draft/" + id;
  const load = useCallback(async () => {
    const d = await api<Draft>(path);
    setDraft(d);
  }, [path]);
  useEffect(() => {
    void load().catch((e) => setErr(message(e)));
    const refetch = () => void load().catch((e) => setErr(message(e)));
    const join = () => socket?.emit("claim:join", { group, draft: id });
    join();
    socket?.on("connect", join);
    socket?.on("group:changed", refetch);
    socket?.on("claim:changed", refetch);
    const timer = setInterval(refetch, 6000);
    return () => {
      clearInterval(timer);
      socket?.off("connect", join);
      socket?.off("group:changed", refetch);
      socket?.off("claim:changed", refetch);
    };
  }, [load, socket, group, id]);
  async function act(action: () => Promise<unknown>, close = false) {
    if (busy) return;
    setErr("");
    setBusy(true);
    try {
      await action();
      await onRefresh();
      if (close) onClose();
      else await load();
    } catch (e) {
      setErr(message(e));
      await load().catch(() => {});
    } finally {
      setBusy(false);
    }
  }
  const claimsFor = (i: string) => {
    const c = draft?.claims as unknown;
    if (Array.isArray(c))
      return c
        .filter((v) => (v.item ?? v.item_id) === i)
        .map((v) => String(v.user ?? v.user_id));
    return (c as Record<string, string[]> | null)?.[i] ?? [];
  };
  return (
    <Modal
      wide={draft?.status === "DUPLICATE_WARNING"}
      title={
        draft?.status === "DUPLICATE_WARNING"
          ? "Compare receipts"
          : draft?.body?.merchant || "Review receipt"
      }
      onClose={onClose}
    >
      <ErrorNote text={err} />
      {!draft ? (
        <p className="hint">Loading receipt…</p>
      ) : (
        <>
          <div className="section-row room-head">
            <span className={"pill " + tone(draft.status)}>
              {statusText(draft.status)}
            </span>
            <small>Revision {draft.version}</small>
          </div>
          {edit ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void act(async () => {
                  await api(path, "PUT", {
                    draft: edit,
                    version: draft.version,
                  });
                  setEdit(null);
                });
              }}
            >
              <RuleEditor body={edit} roster={roster} change={setEdit} />
              <div className="modal-actions">
                <Button variant="ghost" onClick={() => setEdit(null)}>
                  Cancel editing
                </Button>
                <Button type="submit" disabled={busy}>
                  Save changes
                </Button>
              </div>
            </form>
          ) : draft.status === "DUPLICATE_WARNING" && draft.match ? (
            <>
              <p>
                {draft.match_kind === "hard" || draft.match_kind === "exact"
                  ? "Both receipts share a payment reference. Merge their proofs to keep a single charge."
                  : "Review the merchant, amount and payment details before recording a second charge."}
              </p>
              <div className="compare">
                <ReceiptCard
                  title="Incoming receipt"
                  body={draft.body}
                  proofs={draft.proofs}
                  group={group}
                  onError={setErr}
                />
                <ReceiptCard
                  title="Existing record"
                  body={draft.match.body}
                  proofs={draft.match.proofs}
                  group={group}
                  onError={setErr}
                />
              </div>
              <label>
                Reason for keeping both
                <input
                  placeholder="Explain how these are different purchases"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </label>
              <div className="modal-actions">
                {!["hard", "exact", "HARD"].includes(
                  draft.match_kind ?? "",
                ) && (
                  <Button
                    variant="outline"
                    disabled={busy || !reason.trim()}
                    onClick={() =>
                      void act(() =>
                        api(path + "/resolve", "POST", {
                          version: draft.version,
                          action: "keep",
                          reason,
                        }),
                      )
                    }
                  >
                    Keep both
                  </Button>
                )}
                <Button
                  disabled={busy}
                  onClick={() =>
                    void act(
                      () =>
                        api(path + "/resolve", "POST", {
                          version: draft.version,
                          action: "merge",
                          reason,
                        }),
                      true,
                    )
                  }
                >
                  Merge proofs
                </Button>
              </div>
            </>
          ) : !draft.body ? (
            <>
              <p className="hint">
                {draft.failure ??
                  draft.error ??
                  "Your receipt is being processed."}
              </p>
              {draft.status === "FAILED" && (
                <Button
                  onClick={() =>
                    void act(() => api(path + "/retry", "POST", {}))
                  }
                >
                  Retry extraction
                </Button>
              )}
            </>
          ) : (
            <>
              <div className="detail-amount">
                {money(draft.body.declared ?? draft.body.rule.subtotal)}
              </div>
              <p className="hint">
                {dateLabel(draft.body.occurred, true)} · Paid by{" "}
                {roster.find((m) => m.id === draft.body.payer)?.name ??
                  "Member"}
              </p>
              {draft.body.rule.items.length > 0 && (
                <>
                  <h3>Claim your items</h3>
                  <div className="claim-list">
                    {draft.body.rule.items.map((i) => {
                      const ids = claimsFor(i.id);
                      const mine = ids.includes(user);
                      return (
                        <button
                          key={i.id}
                          disabled={busy || draft.status !== "CLAIMING"}
                          className={"claim " + (mine ? "mine" : "")}
                          onClick={() =>
                            void act(async () => {
                              const mutation = {
                                draft: id,
                                item: i.id,
                                version: draft.version,
                                mutation: crypto.randomUUID(),
                                desired: !mine,
                              };
                              if (!socket?.connected)
                                return api(
                                  groupPath(group) + "/claim",
                                  "POST",
                                  mutation,
                                );
                              const ack = await socket
                                .timeout(4000)
                                .emitWithAck("claim:toggle", {
                                  ...mutation,
                                  group,
                                });
                              if (ack?.error || ack?.ok === false)
                                throw Error(
                                  ack.message ??
                                    ack.error ??
                                    "Claim was rejected. Refresh and retry.",
                                );
                            })
                          }
                        >
                          <span className="choice">
                            {mine && <Check size={13} />}
                          </span>
                          <span className="row-main">
                            <strong>{i.name}</strong>
                            <small>
                              {i.quantity} × {money(i.unit)} ·{" "}
                              {ids.length
                                ? ids
                                    .map((id) =>
                                      first(
                                        roster.find((m) => m.id === id)?.name ??
                                          "Member",
                                      ),
                                    )
                                    .join(", ")
                                : "Unclaimed"}
                            </small>
                          </span>
                          <b>{money(BigInt(i.unit) * BigInt(i.quantity))}</b>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
              {draft.preview && draft.body.rule.items.length > 0 && (
                <Summary value={draft.preview} roster={roster} />
              )}
              {draft.proofs?.map((p) => (
                <ProofLink key={p.id} {...p} group={group} onError={setErr} />
              ))}
              {["READY", "CLAIMING", "FAILED"].includes(draft.status) && (
                <div className="modal-actions">
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() => setEdit(draft.body)}
                  >
                    Edit details
                  </Button>
                  {draft.status === "FAILED" ? (
                    <Button
                      disabled={busy}
                      onClick={() =>
                        void act(() => api(path + "/retry", "POST", {}))
                      }
                    >
                      Retry extraction
                    </Button>
                  ) : (
                    <Button
                      disabled={
                        busy ||
                        (draft.status === "CLAIMING" &&
                          (user !== draft.body.payer ||
                            draft.body.rule.items.some(
                              (i) => !claimsFor(i.id).length,
                            )))
                      }
                      onClick={() =>
                        void act(
                          () =>
                            api(path + "/confirm", "POST", {
                              version: draft.version,
                            }),
                          true,
                        )
                      }
                    >
                      {draft.status === "CLAIMING"
                        ? "Finalize claims"
                        : "Approve expense"}
                    </Button>
                  )}
                </div>
              )}
              {draft.status === "CLAIMING" && user !== draft.body.payer && (
                <p className="hint">
                  The payer finalizes this receipt when each item has been
                  claimed.
                </p>
              )}
              {groups.length > 1 &&
                ["CLAIMING", "READY", "DUPLICATE_WARNING", "FAILED"].includes(
                  draft.status,
                ) && (
                  <details>
                    <summary>Move to another group</summary>
                    <div className="form-content inset">
                      <label>
                        Destination
                        <select
                          value={destination}
                          onChange={(e) => setDestination(e.target.value)}
                        >
                          <option value="">Choose a group</option>
                          {groups
                            .filter((g) => g.id !== group)
                            .map((g) => (
                              <option key={g.id} value={g.id}>
                                {g.name}
                              </option>
                            ))}
                        </select>
                      </label>
                      <Button
                        variant="outline"
                        disabled={!destination || busy}
                        onClick={() =>
                          void act(
                            () =>
                              api(path + "/move", "POST", {
                                group: destination,
                                version: draft.version,
                              }),
                            true,
                          )
                        }
                      >
                        Move receipt
                      </Button>
                    </div>
                  </details>
                )}
            </>
          )}
        </>
      )}
    </Modal>
  );
}
