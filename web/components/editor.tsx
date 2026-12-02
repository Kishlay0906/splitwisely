"use client";
import { useEffect, useRef, useState } from "react";
import {
  Check,
  Plus,
  ReceiptText,
  Sparkles,
  Trash2,
  Upload,
  FilePenLine,
} from "lucide-react";
import {
  api,
  blankDraft,
  categories,
  groupPath,
  message,
  money,
  paise,
  readFile,
  rupees,
  type Draft,
  type DraftBody,
  type Member,
  type Preview,
} from "@/lib/api";
import { ErrorNote, Modal } from "./common";
import { Button } from "./ui/button";
import Recorder from "./recorder";

function Amount({
  title,
  value,
  change,
  signed = false,
}: {
  title: string;
  value: string;
  change: (v: string) => void;
  signed?: boolean;
}) {
  const [text, setText] = useState(() => rupees(value));
  const last = useRef(value);
  useEffect(() => {
    if (last.current !== value) {
      last.current = value;
      setText(rupees(value));
    }
  }, [value]);
  return (
    <label>
      {title}
      <span className="money-field">
        <i>₹</i>
        <input
          required
          inputMode="decimal"
          value={text}
          pattern={
            signed ? "-?[0-9]+([.][0-9]{1,2})?" : "[0-9]+([.][0-9]{1,2})?"
          }
          onChange={(e) => {
            const s = e.target.value;
            setText(s);
            try {
              const sign = signed && s.startsWith("-") ? -1n : 1n;
              const parsed = String(
                sign * BigInt(paise(s.replace(signed ? /^-/ : /^$/, ""))),
              );
              last.current = parsed;
              change(parsed);
            } catch {
              last.current = "0";
              change("0");
            }
          }}
        />
      </span>
    </label>
  );
}
export function RuleEditor({
  body,
  roster,
  change,
}: {
  body: DraftBody;
  roster: Member[];
  change: (body: DraftBody) => void;
}) {
  const rule = body.rule;
  const patch = (p: Partial<DraftBody>) => change({ ...body, ...p });
  const rules = (p: Partial<DraftBody["rule"]>) =>
    patch({ rule: { ...rule, ...p } });
  const fixedIds = rule.fixed.map((f) => f.user);
  return (
    <div className="form-content">
      <label>
        Description
        <input
          required
          autoComplete="off"
          value={body.merchant}
          placeholder="e.g. Dinner at the beach"
          onChange={(e) => patch({ merchant: e.target.value })}
        />
      </label>
      <div className="two-fields">
        <Amount
          title={rule.inclusive ? "Bill including tax" : "Subtotal"}
          value={rule.subtotal}
          change={(subtotal) => rules({ subtotal })}
        />
        <label>
          Paid by
          <select
            value={body.payer}
            onChange={(e) => patch({ payer: e.target.value })}
          >
            {roster.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="two-fields">
        <label>
          Category
          <select
            value={body.category}
            onChange={(e) => patch({ category: e.target.value })}
          >
            {[...new Set([...categories, body.category])]
              .filter(Boolean)
              .map((c) => (
                <option key={c}>{c}</option>
              ))}
          </select>
        </label>
        <label>
          Date
          <input
            required
            type="date"
            value={body.occurred.slice(0, 10)}
            onChange={(e) => {
              if (e.target.value)
                patch({
                  occurred: new Date(
                    e.target.value + "T12:00:00Z",
                  ).toISOString(),
                });
            }}
          />
        </label>
      </div>
      {!rule.items.length && (
        <fieldset>
          <legend>Split remaining amount equally between</legend>
          <div className="chips">
            {roster
              .filter((m) => !fixedIds.includes(m.id))
              .map((m) => (
                <label
                  key={m.id}
                  className={
                    "chip " + (rule.rest.includes(m.id) ? "selected" : "")
                  }
                >
                  <input
                    type="checkbox"
                    checked={rule.rest.includes(m.id)}
                    onChange={(e) =>
                      rules({
                        rest: e.target.checked
                          ? [...rule.rest, m.id]
                          : rule.rest.filter((id) => id !== m.id),
                      })
                    }
                  />
                  {rule.rest.includes(m.id) && <Check size={13} />} {m.name}
                </label>
              ))}
          </div>
        </fieldset>
      )}
      <details
        open={
          rule.fixed.length > 0 ||
          rule.items.length > 0 ||
          rule.adjustments.length > 0 ||
          rule.taxBps > 0 ||
          !!body.reference
        }
      >
        <summary>Split details, tax and payment reference</summary>
        <div className="form-content inset">
          <div className="two-fields">
            <label>
              GST (%)
              <input
                type="number"
                step=".01"
                min="0"
                max="100"
                value={rule.taxBps / 100}
                onChange={(e) =>
                  rules({ taxBps: Math.round(+e.target.value * 100) })
                }
              />
            </label>
            <label className="inline-check">
              <input
                type="checkbox"
                checked={rule.inclusive}
                onChange={(e) => rules({ inclusive: e.target.checked })}
              />{" "}
              Tax included in amount
            </label>
          </div>
          <label>
            Payment reference
            <input
              value={body.reference ?? ""}
              placeholder="Optional UPI or order ID"
              onChange={(e) => patch({ reference: e.target.value || null })}
            />
          </label>
          {rule.items.length === 0 && (
            <div>
              <h4>Fixed shares</h4>
              {rule.fixed.map((f, i) => (
                <div className="fixed-line" key={f.user}>
                  <span>{roster.find((m) => m.id === f.user)?.name}</span>
                  <Amount
                    title="Fixed amount"
                    value={f.amount}
                    change={(amount) =>
                      rules({
                        fixed: rule.fixed.map((v, j) =>
                          j === i ? { ...v, amount } : v,
                        ),
                      })
                    }
                  />
                  <button
                    type="button"
                    className="icon-button"
                    aria-label="Remove fixed share"
                    onClick={() =>
                      rules({
                        fixed: rule.fixed.filter((_, j) => j !== i),
                        rest: [...new Set([...rule.rest, f.user])],
                      })
                    }
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
              <select
                aria-label="Add fixed share for"
                value=""
                onChange={(e) => {
                  const user = e.target.value;
                  if (user)
                    rules({
                      fixed: [...rule.fixed, { user, amount: "0", note: "" }],
                      rest: rule.rest.filter((id) => id !== user),
                    });
                }}
              >
                <option value="">Add a fixed share…</option>
                {roster
                  .filter((m) => !fixedIds.includes(m.id))
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
              </select>
            </div>
          )}
          {rule.items.length > 0 && (
            <div>
              <h4>Receipt items</h4>
              {rule.items.map((item, i) => (
                <div className="line-fields" key={item.id}>
                  <label>
                    Item
                    <input
                      required
                      value={item.name}
                      onChange={(e) =>
                        rules({
                          items: rule.items.map((v, j) =>
                            j === i ? { ...v, name: e.target.value } : v,
                          ),
                        })
                      }
                    />
                  </label>
                  <label>
                    Qty
                    <input
                      type="number"
                      min="1"
                      required
                      value={item.quantity}
                      onChange={(e) =>
                        rules({
                          items: rule.items.map((v, j) =>
                            j === i
                              ? { ...v, quantity: Number(e.target.value) }
                              : v,
                          ),
                        })
                      }
                    />
                  </label>
                  <Amount
                    title="Unit price"
                    value={item.unit}
                    change={(unit) =>
                      rules({
                        items: rule.items.map((v, j) =>
                          j === i ? { ...v, unit } : v,
                        ),
                      })
                    }
                  />
                </div>
              ))}
            </div>
          )}
          {rule.adjustments.map((a, i) => (
            <Amount
              signed
              key={i}
              title={a.label}
              value={a.amount}
              change={(amount) =>
                rules({
                  adjustments: rule.adjustments.map((v, j) =>
                    j === i ? { ...v, amount } : v,
                  ),
                })
              }
            />
          ))}
          {body.declared !== null && (
            <Amount
              title="Printed receipt total"
              value={body.declared}
              change={(declared) => patch({ declared })}
            />
          )}
        </div>
      </details>
    </div>
  );
}
export function Summary({
  value,
  roster,
}: {
  value: Preview;
  roster: Member[];
}) {
  return (
    <div className="preview">
      <div className="section-row">
        <h4>Split preview</h4>
        <b>{money(value.total)}</b>
      </div>
      <div className="preview-row key">
        <span>Member</span>
        <span>Before tax</span>
        <span>Tax</span>
        <span>Owes</span>
      </div>
      {value.shares.map((s) => (
        <div className="preview-row" key={s.user}>
          <strong>{roster.find((m) => m.id === s.user)?.name}</strong>
          <span>{money(s.base)}</span>
          <span>{money(s.tax)}</span>
          <b>{money(s.owed)}</b>
        </div>
      ))}
    </div>
  );
}
export function UploadBox({
  group,
  onDone,
  onError,
  demo,
}: {
  group: string;
  onDone: () => void;
  onError: (s: string) => void;
  demo: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  async function upload(file: File | undefined) {
    if (!file || busy) return;
    onError("");
    setBusy(true);
    try {
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type))
        throw Error("Choose a JPEG, PNG or WebP image.");
      await api(groupPath(group) + "/upload", "POST", {
        mime: file.type,
        name: file.name,
        data: await readFile(file),
      });
      onDone();
    } catch (e) {
      onError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div
      className={"dropzone " + (over ? "over" : "")}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        void upload(e.dataTransfer.files[0]);
      }}
    >
      <span className="upload-symbol">
        <Upload size={24} />
      </span>
      <h3>{busy ? "Uploading receipt…" : "Drop your receipt here"}</h3>
      <p>Upload a receipt or UPI screenshot, or paste an image.</p>
      <input
        ref={input}
        type="file"
        aria-label="Receipt image"
        accept="image/png,image/jpeg,image/webp"
        onChange={(e) => void upload(e.target.files?.[0])}
      />
      <Button
        variant="outline"
        disabled={busy}
        onClick={() => input.current?.click()}
      >
        Choose image
      </Button>
      <small>JPEG, PNG or WebP · Up to 8 MB</small>
      {demo && (
        <details className="sample-receipts">
          <summary>Try a sample receipt</summary>
          <div className="chips">
            {[
              ["simple", "Taxi"],
              ["itemized", "Itemized meal"],
              ["hard", "Matching reference"],
              ["soft", "Similar merchant"],
            ].map(([key, label]) => (
              <button
                className="chip"
                type="button"
                key={key}
                disabled={busy}
                onClick={async () => {
                  try {
                    const r = await fetch("/sample-receipts/" + key + ".png");
                    if (!r.ok) throw Error("Sample receipt is unavailable.");
                    await upload(
                      new File([await r.blob()], key + ".png", {
                        type: "image/png",
                      }),
                    );
                  } catch (e) {
                    onError(message(e));
                  }
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
export function Compose({
  group,
  user,
  roster,
  mode,
  initial,
  initialText = "",
  onClose,
  onChange,
  onInspect,
}: {
  group: string;
  user: string;
  roster: Member[];
  mode: string;
  initial: "manual" | "command" | "upload";
  initialText?: string;
  onClose: () => void;
  onChange: () => Promise<void>;
  onInspect: (id: string) => void;
}) {
  const [tab, setTab] = useState(initial);
  const [body, setBody] = useState(() => blankDraft(user, roster));
  const [text, setText] = useState(initialText);
  const [sample, setSample] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const latestBody = useRef(body);
  const [clarify, setClarify] = useState("");
  const [editing, setEditing] = useState(initial === "manual");
  const key = useRef(crypto.randomUUID());
  const staged = useRef<Draft | null>(null);
  const stagedInput = useRef("");
  const path = groupPath(group);
  useEffect(() => {
    if (!reviewing || preview || !editing) return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const next = await api<Preview>(path + "/preview", "POST", {
          draft: body,
        });
        if (active && latestBody.current === body) setPreview(next);
      } catch (error) {
        if (active) setErr(message(error));
      }
    }, 350);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [body, editing, reviewing, preview, path]);
  const update = (b: DraftBody) => {
    latestBody.current = b;
    setBody(b);
    setPreview(null);
    setErr("");
  };
  async function parse() {
    setBusy(true);
    setErr("");
    setClarify("");
    try {
      const r = await api<{ draft?: DraftBody; clarification?: string }>(
        path + "/command",
        "POST",
        { text },
      );
      if (r.clarification) setClarify(r.clarification);
      else if (r.draft) {
        update(r.draft);
        setEditing(true);
      } else throw Error("The command returned no draft.");
    } catch (e) {
      setErr(message(e));
    } finally {
      setBusy(false);
    }
  }
  async function submit() {
    setBusy(true);
    setErr("");
    try {
      if (!preview) {
        const result = await api<Preview>(path + "/preview", "POST", {
          draft: body,
        });
        setReviewing(true);
        if (latestBody.current === body) setPreview(result);
        return;
      }
      let held = staged.current;
      const input = JSON.stringify(body);
      if (!held) {
        held = await api<Draft>(path + "/drafts", "POST", {
          draft: body,
          key: key.current,
        });
        staged.current = held;
        stagedInput.current = input;
      } else if (stagedInput.current !== input) {
        held = await api<Draft>(path + "/draft/" + held.id, "PUT", {
          draft: body,
          version: held.version,
        });
        staged.current = held;
        stagedInput.current = input;
      }
      if (
        held.status === "DUPLICATE_WARNING" ||
        held.status === "CLAIMING" ||
        held.status === "PROCESSING"
      ) {
        await onChange();
        onInspect(held.id);
        return;
      }
      await api(path + "/draft/" + held.id + "/confirm", "POST", {
        version: held.version,
      });
      await onChange();
      onClose();
    } catch (e) {
      setErr(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="Add expense" onClose={onClose}>
      <div className="segmented">
        {(
          [
            ["manual", FilePenLine, "Manual"],
            ["command", Sparkles, "Smart entry"],
            ["upload", ReceiptText, "Receipt"],
          ] as const
        ).map(([t, I, label]) => (
          <button
            key={t}
            type="button"
            className={tab === t ? "active" : ""}
            onClick={() => {
              setTab(t);
              setEditing(t === "manual");
              setErr("");
              setClarify("");
              setPreview(null);
            }}
          >
            <I size={16} />
            {label}
          </button>
        ))}
      </div>
      {tab === "upload" ? (
        <UploadBox
          demo={mode === "demo"}
          group={group}
          onDone={() => {
            void onChange();
            onClose();
          }}
          onError={setErr}
        />
      ) : tab === "command" && !editing ? (
        <div className="form-content">
          <label>
            Describe the expense
            <textarea
              rows={4}
              placeholder="Rohan paid ₹1,200 for lunch, split equally with everyone."
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          <Recorder
            group={group}
            onError={setErr}
            onText={(s, sample) => {
              setText(s);
              setSample(sample);
            }}
          />
          {(mode === "demo" || sample) && (
            <small className="hint">
              Demo uses synthetic speech and parser fixtures.
            </small>
          )}
          {clarify && (
            <p role="status" className="notice">
              {clarify}
            </p>
          )}
          <Button disabled={busy || !text.trim()} onClick={parse}>
            <Sparkles size={16} />
            {busy ? "Reading…" : "Create draft"}
          </Button>
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <RuleEditor body={body} roster={roster} change={update} />
          {preview && <Summary value={preview} roster={roster} />}
          <div className="modal-actions">
            {tab === "command" && (
              <Button
                variant="ghost"
                onClick={() => {
                  setEditing(false);
                  setPreview(null);
                }}
              >
                Edit command
              </Button>
            )}
            <Button type="submit" disabled={busy}>
              {busy ? "Saving…" : preview ? "Confirm expense" : "Preview split"}
            </Button>
          </div>
        </form>
      )}
      <ErrorNote text={err} />
    </Modal>
  );
}
