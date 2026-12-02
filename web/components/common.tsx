"use client";
import { useEffect, useRef, useId } from "react";
import {
  AlertCircle,
  Banknote,
  BedDouble,
  Camera,
  CarFront,
  ChevronRight,
  CircleDollarSign,
  Coffee,
  FileText,
  Landmark,
  Mountain,
  ReceiptText,
  ShoppingBag,
  Utensils,
  X,
} from "lucide-react";
import { dateLabel, first, money, type Expense, type Member } from "@/lib/api";
export const categoryIcon = (s: string) => {
  const c = s.toLowerCase();
  if (/food|drink|meal|restaurant|dining/.test(c)) return Utensils;
  if (/stay|lodg|hotel|accommodation|rent/.test(c)) return BedDouble;
  if (/taxi|transport|travel|ride/.test(c)) return CarFront;
  if (/shop|grocer/.test(c)) return ShoppingBag;
  if (/activity|activities|tour|event/.test(c)) return Camera;
  return ReceiptText;
};
export const iconColor = (s: string) => {
  const icon = categoryIcon(s);
  return icon === Utensils
    ? "peach"
    : icon === BedDouble
      ? "violet"
      : icon === CarFront
        ? "blue"
        : icon === ShoppingBag
          ? "rose"
          : icon === Camera
            ? "mint"
            : "sand";
};
export const statusText = (s: string) =>
  ({
    DUPLICATE_WARNING: "Possible duplicate",
    CLAIMING: "Claim items",
    PROCESSING: "Processing",
    READY: "Ready to review",
    FAILED: "Needs retry",
    MERGED: "Merged",
    COMMITTED: "Committed",
  })[s] ?? s.toLowerCase().replaceAll("_", " ");
export const tone = (s: string) =>
  s === "DUPLICATE_WARNING" || s === "FAILED"
    ? "warn"
    : s === "READY"
      ? "good"
      : s === "CLAIMING"
        ? "lilac"
        : "plain";
export function Avatar({
  name,
  index = 0,
  small = false,
}: {
  name: string;
  index?: number;
  small?: boolean;
}) {
  return (
    <span
      aria-hidden="true"
      className={"avatar av" + (index % 6) + (small ? " small" : "")}
    >
      {name
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((n) => n[0])
        .join("")
        .toUpperCase()}
    </span>
  );
}
export function Modal({
  title,
  children,
  onClose,
  wide = false,
}: {
  title: string;
  children: React.ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const label = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const focus = document.activeElement as HTMLElement | null;
    dialog.showModal();
    return () => {
      dialog.close();
      focus?.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={label}
      className={"modal " + (wide ? "wide" : "")}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="modal-body">
        <header className="modal-head">
          <h2 id={label}>{title}</h2>
          <button
            aria-label="Close dialog"
            className="icon-button"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
export function ErrorNote({ text }: { text: string }) {
  return text ? (
    <div role="alert" className="error-note">
      <AlertCircle size={17} />
      {text}
    </div>
  ) : null;
}
export function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div className="empty">
      <FileText size={23} />
      <span>{children}</span>
    </div>
  );
}
export function ExpenseList({
  rows,
  roster,
  onOpen,
}: {
  rows: Expense[];
  roster: Member[];
  onOpen: (expense: Expense) => void;
}) {
  return rows.length ? (
    <div className="expense-list">
      {rows.map((e) => {
        const Icon = categoryIcon(e.category || "Other");
        return (
          <button key={e.id} className="expense-row" onClick={() => onOpen(e)}>
            <span
              className={"expense-icon " + iconColor(e.category || "Other")}
            >
              <Icon size={19} />
            </span>
            <span className="row-main">
              <strong>{e.merchant}</strong>
              <small>
                {first(roster.find((m) => m.id === e.payer)?.name ?? "Member")}{" "}
                paid · {dateLabel(e.occurred_at)}
              </small>
            </span>
            <span className={"row-amount " + (e.reversed ? "reversed" : "")}>
              {money(e.total_paise)}
              {e.reversed && <small>Reversed</small>}
            </span>
          </button>
        );
      })}
    </div>
  ) : (
    <Empty>No expenses yet. Add the first shared expense.</Empty>
  );
}
export function RowLink({
  onClick,
  children,
}: {
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button className="link-button" onClick={onClick}>
      {children}
      <ChevronRight size={15} />
    </button>
  );
}
