"use client";
import { useMemo } from "react";
import { ChartNoAxesCombined, Settings2, Sparkles, Wallet } from "lucide-react";
import { dateLabel, money, type Dashboard } from "@/lib/api";
import { RowLink, categoryIcon, iconColor } from "./common";
const ratio = (a: bigint, b: bigint) =>
  b ? Number((a * 10000n) / b) / 10000 : 0;
export default function Coach({
  dashboard: d,
  full,
  onOpen,
  onEdit,
  canEdit,
}: {
  dashboard: Dashboard;
  full?: boolean;
  onOpen: () => void;
  onEdit: () => void;
  canEdit: boolean;
}) {
  const a = d.analytics,
    b = d.budget;
  const notices = a.nudges?.length ? a.nudges : a.alerts;
  const limit = BigInt(b.budget),
    spend = BigInt(a.spend),
    percent = Math.round(ratio(spend, limit) * 100);
  const graph = useMemo(() => {
    const days = a.days || 1;
    const start = Date.parse(b.start + "T00:00:00Z");
    const values = new Map<number, bigint>();
    for (const h of a.history) {
      const ix =
        Math.floor((Date.parse(h.date + "T00:00:00Z") - start) / 86400000) + 1;
      values.set(ix, (values.get(ix) ?? 0n) + BigInt(h.total));
    }
    const max = [limit, spend, 1n].reduce((x, y) => (x > y ? x : y));
    const step = [...values].sort((x, y) => x[0] - y[0]);
    const x = (n: number) => 4 + (284 * n) / days;
    const y = (n: bigint) => 96 - 84 * ratio(n, max);
    let sum = 0n;
    const points = ["4,96"];
    for (const [i, cost] of step) {
      sum += cost;
      points.push(x(i) + "," + y(sum));
    }
    if (a.elapsed > 0) points.push(x(a.elapsed) + "," + y(sum));
    return {
      line: points.join(" "),
      area: points.join(" ") + " " + x(a.elapsed) + ",96",
      limitY: y(limit),
      endX: x(a.elapsed),
      endY: y(sum),
    };
  }, [a, b.start, limit, spend]);
  return (
    <section className={"panel coach " + (full ? "full" : "")}>
      <header className="panel-header">
        <div className="heading-icon">
          <span className="coach-icon">
            <ChartNoAxesCombined size={20} />
          </span>
          <h2>Budget coach</h2>
        </div>
        {full && canEdit ? (
          <button
            className="icon-button"
            aria-label="Edit budget"
            onClick={onEdit}
          >
            <Settings2 size={17} />
          </button>
        ) : (
          !full && <RowLink onClick={onOpen}>Details</RowLink>
        )}
      </header>
      <div className="coach-body">
        <div className="coach-stat">
          <b>{money(a.spend)}</b>
          <span>of {money(b.budget)} budget</span>
        </div>
        <div className="progress" aria-label={percent + "% of budget used"}>
          <i style={{ width: Math.max(0, Math.min(100, percent)) + "%" }} />
        </div>
        <div className="chart-label">
          <span>{limit > 0n ? percent + "% used" : "No budget set"}</span>
          <span>
            Day {a.elapsed} of {a.days}
          </span>
        </div>
        <svg
          className="chart"
          viewBox="0 0 292 105"
          preserveAspectRatio="none"
          role="img"
          aria-label={
            "Cumulative spend " +
            money(a.spend) +
            " against planned " +
            money(a.planned)
          }
        >
          <defs>
            <linearGradient id="graphFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#85c2a3" stopOpacity=".43" />
              <stop offset="100%" stopColor="#85c2a3" stopOpacity=".03" />
            </linearGradient>
          </defs>
          {[13, 41, 69, 96].map((y) => (
            <line
              key={y}
              x1="4"
              x2="288"
              y1={y}
              y2={y}
              stroke="#e3eae4"
              strokeDasharray="3 4"
            />
          ))}
          <line
            x1="4"
            y1="96"
            x2="288"
            y2={graph.limitY}
            stroke="#b6b7ac"
            strokeWidth="1.9"
            strokeDasharray="5 4"
          />
          <polygon points={graph.area} fill="url(#graphFill)" />
          <polyline
            points={graph.line}
            fill="none"
            stroke="#297957"
            strokeWidth="3"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          <circle
            cx={graph.endX}
            cy={graph.endY}
            r="3.5"
            stroke="white"
            strokeWidth="1.5"
            fill="#297957"
          />
        </svg>
        <div className="chart-label">
          <span>{dateLabel(b.start)}</span>
          <span>{dateLabel(b.end)}</span>
        </div>
        <div className="legend">
          <span>
            <i />
            Actual spend
          </span>
          <span>
            <i />
            Planned
          </span>
        </div>
        {full && (
          <>
            <div className="metrics">
              <div>
                <span>Daily burn</span>
                <b>{money(a.burn)}</b>
              </div>
              <div>
                <span>Planned to date</span>
                <b>{money(a.planned)}</b>
              </div>
              <div>
                <span>Projected total</span>
                <b>{money(a.forecast)}</b>
              </div>
              <div>
                <span>Remaining</span>
                <b>{money(a.remaining)}</b>
              </div>
            </div>
            <h3>Spending by category</h3>
            {Object.entries(a.byCategory).length === 0 ? (
              <p className="hint">No spending during the trip dates yet.</p>
            ) : (
              Object.entries(a.byCategory).map(([s, v]) => {
                const I = categoryIcon(s);
                return (
                  <div key={s} className="data-row">
                    <span className={"expense-icon " + iconColor(s)}>
                      <I size={18} />
                    </span>
                    <div className="row-main">
                      <strong>{s}</strong>
                      {b.caps?.[s] && <small>Cap {money(b.caps[s])}</small>}
                    </div>
                    <b>{money(v)}</b>
                  </div>
                );
              })
            )}
            <small className="hint">
              As of {dateLabel(a.asOf, true)} · {b.timezone}
            </small>
          </>
        )}
        {notices.length > 0 &&
          (full ? notices : notices.slice(0, 1)).map((alert) => (
            <div className="coach-note" key={alert}>
              <Sparkles size={16} />
              {alert}
            </div>
          ))}
      </div>
    </section>
  );
}
