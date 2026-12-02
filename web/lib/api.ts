export type Member = {
  id: string;
  name: string;
  email?: string;
  role?: string;
  alias?: string;
};
export type Group = {
  id: string;
  name: string;
  slug?: string;
  start?: string;
  end?: string;
  timezone?: string;
  budget?: string;
  category_caps?: Record<string, string>;
};
export type Session = { mode: string; user: Member | null; groups: Group[] };
export type Item = { id: string; name: string; quantity: number; unit: string };
export type Rule = {
  subtotal: string;
  taxBps: number;
  inclusive: boolean;
  fixed: { user: string; amount: string; note: string }[];
  rest: string[];
  items: Item[];
  adjustments: { label: string; amount: string }[];
};
export type DraftBody = {
  merchant: string;
  category: string;
  payer: string;
  occurred: string;
  reference: string | null;
  declared: string | null;
  rule: Rule;
};
export type Proof = { id: string; channel: string };
export type Draft = {
  id: string;
  status: string;
  body: DraftBody;
  version: number;
  claims: Record<string, string[]>;
  proofs: Proof[];
  match: { id: string; body: DraftBody; proofs: Proof[] } | null;
  preview?: Preview | null;
  match_kind?: string;
  reason?: string;
  error?: string;
  failure?: string;
};
export type Expense = {
  id: string;
  merchant: string;
  category: string;
  payer: string;
  occurred_at: string;
  source_draft: string;
  total_paise: string;
  reference?: string | null;
  reversed?: boolean;
  shares?: { user: string; owed: string }[];
};
export type InboxItem = {
  id: string;
  merchant: string;
  status: string;
  source: string;
  total_paise: string | null;
  version: number;
};
export type Transfer = { from: string; to: string; amount: string };
export type Payment = {
  id: string;
  from: string;
  to: string;
  amount: string;
  created_at: string;
};
export type Preview = {
  total: string;
  subtotal: string;
  tax: string;
  shares: { user: string; base: string; tax: string; owed: string }[];
};
export type Budget = {
  budget: string;
  start: string;
  end: string;
  timezone: string;
  caps: Record<string, string>;
};
export type Coach = {
  spend: string;
  remaining: string;
  forecast: string;
  burn: string;
  planned: string;
  asOf: string;
  days: number;
  elapsed: number;
  next: { id: string; net: string } | null;
  transfers: Transfer[];
  alerts: string[];
  nudges?: string[];
  byCategory: Record<string, string>;
  history: { date: string; category: string; total: string }[];
};
export type Dashboard = {
  group: Group;
  members: Member[];
  expenses: Expense[];
  inbox: InboxItem[];
  balances: Record<string, string>;
  settlements: Payment[];
  analytics: Coach;
  budget: Budget;
};
export const apiBase =
  (process.env.NEXT_PUBLIC_API_BASE_URL ?? "").replace(/\/$/, "") + "/api";
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export async function api<T>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const result = await fetch(apiBase + path, {
    method,
    credentials: "include",
    cache: "no-store",
    headers: body !== undefined ? { "Content-Type": "application/json" } : {},
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await result.json().catch(() => ({}));
  if (!result.ok)
    throw new ApiError(
      result.status,
      String(
        data.message ?? data.error ?? "The request failed. Please try again.",
      ),
    );
  return data as T;
}
export const groupPath = (id: string) => "/g/" + encodeURIComponent(id);
export function paise(s: string) {
  if (!/^\d+(?:\.\d{1,2})?$/.test(s.trim()))
    throw Error(
      "Enter a positive rupee amount with at most two decimal places.",
    );
  const [whole, fraction = ""] = s.trim().split(".");
  return (BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"))).toString();
}
export function rupees(s: string | number | bigint | null | undefined) {
  const n = BigInt(s ?? 0);
  const v = n < 0n ? -n : n;
  return (
    (n < 0n ? "-" : "") +
    String(v / 100n) +
    "." +
    String(v % 100n).padStart(2, "0")
  );
}
export function money(s: string | number | bigint | null | undefined) {
  const n = BigInt(s ?? 0);
  const v = n < 0n ? -n : n;
  const fraction = v % 100n;
  return (
    (n < 0n ? "−" : "") +
    "₹" +
    (v / 100n).toLocaleString("en-IN") +
    (fraction ? "." + String(fraction).padStart(2, "0") : "")
  );
}
export const dateLabel = (v: string | undefined, year = false) => {
  if (!v) return "—";
  const d = new Date(v);
  return Number.isNaN(+d)
    ? "—"
    : d.toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        ...(year ? { year: "numeric" as const } : {}),
      });
};
export const ymd = (date = new Date()) => date.toISOString().slice(0, 10);
export const first = (name: string) => name.split(/\s+/)[0];
export function message(e: unknown) {
  return e instanceof Error
    ? e.message
    : "Something went wrong. Please try again.";
}
export const categories = [
  "Food",
  "Transport",
  "Stay",
  "Shopping",
  "Activities",
  "Other",
];
export function blankDraft(user: string, roster: Member[]): DraftBody {
  return {
    merchant: "",
    category: "Food",
    payer: user,
    occurred: new Date().toISOString(),
    reference: null,
    declared: null,
    rule: {
      subtotal: "0",
      taxBps: 0,
      inclusive: false,
      fixed: [],
      rest: roster.map((m) => m.id),
      items: [],
      adjustments: [],
    },
  };
}
export async function readFile(file: Blob) {
  if (file.size > 8 * 1024 * 1024) throw Error("Use a file smaller than 8 MB.");
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(Error("Unable to read this file."));
    reader.readAsDataURL(file);
  });
}
