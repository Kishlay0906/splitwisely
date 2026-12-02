import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "Splitwisely · Group expenses",
  description: "Shared expenses, receipts and budgets for your group.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
