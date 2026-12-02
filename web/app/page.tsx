"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Banknote,
  CalendarDays,
  ChartNoAxesCombined,
  ChevronDown,
  ChevronRight,
  CircleDollarSign,
  Coins,
  FolderOpen,
  Inbox,
  LayoutDashboard,
  LogOut,
  Menu,
  MessagesSquare,
  Mic,
  NotebookTabs,
  Palmtree,
  Plus,
  ReceiptText,
  RefreshCw,
  Search,
  Settings2,
  Sparkles,
  Tag,
  Upload,
  UserRound,
  UserRoundPlus,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { io, type Socket } from "socket.io-client";
import {
  api,
  apiBase,
  ApiError,
  dateLabel,
  first,
  groupPath,
  message,
  money,
  readFile,
  type Dashboard,
  type Expense,
  type Group,
  type Transfer,
} from "@/lib/api";
import { Avatar, ErrorNote } from "@/components/common";
import { ExpenseList as Expenses, Modal, RowLink } from "@/components/common";
import { Brand, Login, type Session } from "@/components/session";
import { Compose } from "@/components/editor";
import { InboxList, Inspect } from "@/components/inbox";
import {
  ExpenseDetail,
  UtilityForm,
  type Utility,
} from "@/components/settings";
import Coach from "@/components/coach";
import { Button } from "@/components/ui/button";
const nav = [
  ["Overview", LayoutDashboard],
  ["Expenses", ReceiptText],
  ["Receipt inbox", Inbox],
  ["Balances", ArrowLeftRight],
  ["Budget coach", ChartNoAxesCombined],
  ["Members", Users],
] as const;
type View = (typeof nav)[number][0];
function viewFromHash(): View {
  return (
    nav.find(([v]) => v === decodeURIComponent(location.hash.slice(1)))?.[0] ??
    "Overview"
  );
}
export default function Page() {
  const [session, setSession] = useState<Session | null>(null);
  const [mode, setMode] = useState("");
  const [login, setLogin] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [group, setGroup] = useState("");
  const [d, setD] = useState<Dashboard | null>(null);
  const [view, setView] = useState<View>("Overview");
  const [socket, setSocket] = useState<Socket | null>(null);
  const [mobile, setMobile] = useState(false);
  const [profile, setProfile] = useState(false);
  const [compose, setCompose] = useState<
    "manual" | "command" | "upload" | null
  >(null);
  const [inspect, setInspect] = useState("");
  const [expense, setExpense] = useState<Expense | null>(null);
  const [utility, setUtility] = useState<Utility | null>(null);
  const [transfer, setTransfer] = useState<Transfer | null>(null);
  const [keyword, setKeyword] = useState("");
  const [command, setCommand] = useState("");
  const [notice, setNotice] = useState("");
  const [authEpoch, setAuthEpoch] = useState(0);
  const activeGroup = useRef("");
  const auth = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const h = await api<{ mode: string }>("/health");
      setMode(h.mode);
      let s: Session;
      try {
        s = await api<Session>("/session");
        if (!s.user) throw new ApiError(401, "Sign in");
      } catch (e) {
        if (
          e instanceof ApiError &&
          e.status === 401 &&
          h.mode === "demo" &&
          !sessionStorage.getItem("signed-out")
        ) {
          await api("/auth/demo", "POST", { name: "Rohan" });
          s = await api<Session>("/session");
        } else if (e instanceof ApiError && e.status === 401) {
          setSession(null);
          setLogin(true);
          return;
        } else throw e;
      }
      setSession(s);
      setLogin(false);
      setGroup((g) =>
        s.groups.some((v) => v.id === (g || localStorage.getItem("group-id")))
          ? g || localStorage.getItem("group-id")!
          : (s.groups[0]?.id ?? ""),
      );
      setAuthEpoch((v) => v + 1);
    } catch (e) {
      setError(message(e));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void auth();
    setView(viewFromHash());
    const update = () => setView(viewFromHash());
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, [auth]);
  const refresh = useCallback(async () => {
    if (!group) return;
    const snap = await api<Dashboard>(groupPath(group));
    if (activeGroup.current === group) setD(snap);
  }, [group]);
  useEffect(() => {
    activeGroup.current = group;
    setD(null);
    setError("");
    if (!group) return;
    localStorage.setItem("group-id", group);
    void refresh().catch((e) => setError(message(e)));
    const endpoint =
      process.env.NEXT_PUBLIC_SOCKET_URL ||
      (process.env.NEXT_PUBLIC_API_BASE_URL
        ? new URL(apiBase, location.href).origin
        : undefined);
    const s = io(endpoint, {
      path: "/api/realtime",
      withCredentials: true,
      transports: ["polling", "websocket"],
    });
    setSocket(s);
    const join = () => {
      s.emit("group:join", group);
      void refresh().catch(() => {});
    };
    const changed = () => void refresh().catch(() => {});
    s.on("connect", join);
    s.on("group:changed", changed);
    const timer = setInterval(changed, 18000);
    return () => {
      clearInterval(timer);
      s.disconnect();
      setSocket(null);
    };
  }, [group, refresh, authEpoch]);
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      const image = Array.from(e.clipboardData?.items ?? [])
        .find((f) => f.type.startsWith("image/"))
        ?.getAsFile();
      if (!image || !group || !session) return;
      e.preventDefault();
      void (async () => {
        try {
          await api(groupPath(group) + "/upload", "POST", {
            data: await readFile(image),
            mime: image.type,
            name: image.name,
          });
          setNotice("Pasted receipt added to the inbox.");
          await refresh();
        } catch (e) {
          setError(message(e));
        }
      })();
    };
    window.addEventListener("paste", paste);
    return () => window.removeEventListener("paste", paste);
  }, [group, session, refresh]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 4500);
    return () => clearTimeout(timer);
  }, [notice]);
  const navigate = (v: View) => {
    setView(v);
    setMobile(false);
    setProfile(false);
    location.hash = encodeURIComponent(v);
    window.scrollTo({ top: 0 });
  };
  const selectGroup = (g: string) => {
    if (g !== group) {
      setD(null);
      setGroup(g);
    }
    setInspect("");
    setKeyword("");
    navigate("Overview");
  };
  const done = async (g?: string) => {
    if (g) {
      const a = await api<Session>("/session");
      setSession(a);
      selectGroup(g);
      if (g === group) await refresh();
    } else await refresh();
    setNotice("Changes saved.");
  };
  const me = session?.user;
  const admin = d?.members.find((m) => m.id === me?.id)?.role;
  const canEdit = admin === "admin" || admin === "owner";
  const balance = d && me ? BigInt(d.balances[me.id] ?? "0") : 0n;
  const next = d?.analytics.next;
  const nextName = d?.members.find((m) => m.id === next?.id)?.name ?? "";
  const nameOf = (id: string) =>
    d?.members.find((m) => m.id === id)?.name ?? "Member";
  const goa = d?.group.name.toLowerCase().includes("goa");
  const groupName =
    d?.group.name ??
    session?.groups.find((g) => g.id === group)?.name ??
    "Groups";
  if (login)
    return (
      <Login
        mode={mode}
        success={async () => {
          sessionStorage.removeItem("signed-out");
          await auth();
        }}
        initialError={error}
      />
    );
  if (!session)
    return (
      <main className="boot">
        <Brand />
        {loading ? (
          <p role="status">Opening your workspace…</p>
        ) : (
          <>
            <ErrorNote text={error || "Unable to load the workspace."} />
            <Button onClick={() => void auth()}>Retry connection</Button>
          </>
        )}
      </main>
    );
  const closeCompose = () => {
    setCompose(null);
    setCommand("");
  };
  const links = nav.map(([label, I]) => (
    <button
      key={label}
      className={"nav-link " + (view === label ? "current" : "")}
      aria-current={view === label ? "page" : undefined}
      onClick={() => navigate(label)}
    >
      <I size={18} />
      <span>{label}</span>
      {label === "Receipt inbox" && !!d?.inbox.length && (
        <small>{d.inbox.length}</small>
      )}
    </button>
  ));
  const totals = d ? (
    <div className="stats">
      <Stat
        icon={Wallet}
        tint="mint"
        label="Trip spend"
        value={money(d.analytics.spend)}
        detail={
          d.expenses.filter((e) => !e.reversed).length + " recorded expenses"
        }
      />
      <Stat
        icon={balance < 0n ? ArrowUpRight : ArrowDownLeft}
        tint="peach"
        label="Your balance"
        value={money(balance < 0n ? -balance : balance)}
        detail={
          balance > 0n
            ? "You are owed"
            : balance < 0n
              ? "You owe the group"
              : "You are settled up"
        }
      />
      <Stat
        icon={UserRound}
        tint="violet"
        label="Next payer"
        value={next ? first(nextName) : "Settled up"}
        detail={
          next
            ? money(-BigInt(next.net)) + " behind on payments"
            : "Everyone is even"
        }
      />
    </div>
  ) : null;
  return (
    <div className="shell">
      {mobile && (
        <button
          className="scrim"
          aria-label="Close navigation"
          onClick={() => setMobile(false)}
        />
      )}
      <aside className={"sidebar " + (mobile ? "show" : "")}>
        <div className="sidebar-brand">
          <Brand />
          <button
            className="icon-button mobile-close"
            aria-label="Close navigation"
            onClick={() => setMobile(false)}
          >
            <X size={19} />
          </button>
        </div>
        <div className="side-section">
          <div className="eyebrow">WORKSPACE</div>
          <nav aria-label="Workspace">{links}</nav>
        </div>
        <div className="side-section group-section">
          <div className="side-heading">
            <span className="eyebrow">YOUR GROUPS</span>
            <button
              className="icon-button mini"
              aria-label="Create group"
              onClick={() => setUtility("new-group")}
            >
              <Plus size={15} />
            </button>
          </div>
          {session.groups.map((g) => (
            <button
              key={g.id}
              className={"group-link " + (g.id === group ? "picked" : "")}
              onClick={() => selectGroup(g.id)}
            >
              <span
                className={
                  "group-chip " +
                  (g.name.toLowerCase().includes("goa") ? "beach" : "")
                }
              >
                {g.name.toLowerCase().includes("goa") ? (
                  <Palmtree size={16} />
                ) : (
                  <Users size={15} />
                )}
              </span>
              <span>{g.name}</span>
              {g.id === group && <span className="group-dot" />}
            </button>
          ))}
          <button
            className="nav-link muted"
            onClick={() => setUtility("friend")}
          >
            <UserRoundPlus size={17} />
            Add a friend
          </button>
        </div>
        <div className="profile-area">
          {process.env.NEXT_PUBLIC_SOURCE_DOWNLOAD && (
            <a href="/downloads/Splitwisely.zip" className="source-link">
              Download project
            </a>
          )}
          {profile && (
            <div className="profile-pop">
              <button
                onClick={async () => {
                  try {
                    await api("/auth/logout", "POST", {});
                    sessionStorage.setItem("signed-out", "1");
                    setSession(null);
                    setGroup("");
                    setLogin(true);
                    setProfile(false);
                  } catch (e) {
                    setError(message(e));
                  }
                }}
              >
                <LogOut size={16} />
                Sign out
              </button>
            </div>
          )}
          <button
            onClick={() => setProfile(!profile)}
            className="profile-button"
            aria-expanded={profile}
          >
            <Avatar name={session.user.name} index={3} />
            <span>
              <strong>{session.user.name}</strong>
              <small>{mode === "demo" ? "Demo account" : "My account"}</small>
            </span>
            <ChevronDown size={16} />
          </button>
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <button
            className="icon-button menu-open"
            onClick={() => setMobile(true)}
            aria-label="Open navigation"
          >
            <Menu size={21} />
          </button>
          <div className="crumb">
            <FolderOpen size={16} />
            <span>Groups</span>
            <ChevronRight size={13} />
            <strong>{groupName}</strong>
          </div>
          <div className="top-actions">
            {mode === "demo" && (
              <span className="demo-label">
                <i />
                Demo workspace
              </span>
            )}
            <Button onClick={() => setCompose("manual")} disabled={!d}>
              <Plus size={17} />
              Add expense
            </Button>
            <button
              className="icon-button mobile-profile"
              aria-label="Open account menu"
              onClick={() => {
                setMobile(true);
                setProfile(true);
              }}
            >
              <UserRound size={17} />
            </button>
          </div>
        </header>
        <main className="content">
          <ErrorNote text={error} />
          {error && (
            <button
              className="text-action"
              onClick={() =>
                void refresh()
                  .then(() => setError(""))
                  .catch((e) => setError(message(e)))
              }
            >
              <RefreshCw size={14} />
              Retry
            </button>
          )}
          {!group ? (
            <div className="panel empty">
              <Users size={30} />
              <h2>Create your first group</h2>
              <Button onClick={() => setUtility("new-group")}>
                Create group
              </Button>
            </div>
          ) : !d ? (
            <div className="loading-panel" role="status">
              Loading {groupName}…
            </div>
          ) : (
            <>
              {view === "Overview" ? (
                <>
                  <section
                    className={"hero " + (goa ? "goa" : "")}
                    aria-label="Group cover"
                  >
                    <div className="hero-copy">
                      <span className="hero-tag">
                        {goa ? <Palmtree size={14} /> : <Users size={14} />}{" "}
                        {goa ? "Trip group" : "Shared group"}
                      </span>
                      <h1>{d.group.name}</h1>
                      <div className="hero-meta">
                        <span>
                          <CalendarDays size={15} />
                          {dateLabel(d.budget.start)} –{" "}
                          {dateLabel(d.budget.end, true)}
                        </span>
                        <i />
                        <button onClick={() => navigate("Members")}>
                          <Users size={15} />
                          {d.members.length} members
                        </button>
                      </div>
                    </div>
                    <div className="avatars">
                      {d.members.slice(0, 4).map((m, i) => (
                        <Avatar small key={m.id} name={m.name} index={i} />
                      ))}
                      {d.members.length > 4 && (
                        <span className="avatar small">
                          +{d.members.length - 4}
                        </span>
                      )}
                    </div>
                  </section>
                  <div className="title-row">
                    <h2>Group overview</h2>
                    <span className="asof">
                      As of {dateLabel(d.analytics.asOf)}
                    </span>
                  </div>
                  {totals}
                  <div className="columns">
                    <section className="panel">
                      <header className="panel-header">
                        <h2>Recent expenses</h2>
                        <RowLink onClick={() => navigate("Expenses")}>
                          View all
                        </RowLink>
                      </header>
                      <Expenses
                        rows={d.expenses.slice(0, 5)}
                        roster={d.members}
                        onOpen={setExpense}
                      />
                    </section>
                    <Coach
                      dashboard={d}
                      onOpen={() => navigate("Budget coach")}
                      onEdit={() => setUtility("settings")}
                      canEdit={canEdit}
                    />
                  </div>
                  <div className="columns lower">
                    <section className="panel">
                      <header className="panel-header">
                        <div className="heading-icon">
                          <Inbox size={19} />
                          <h2>Receipt inbox</h2>
                        </div>
                        <RowLink onClick={() => navigate("Receipt inbox")}>
                          Open inbox
                        </RowLink>
                      </header>
                      <InboxList
                        items={d.inbox.slice(0, 3)}
                        open={setInspect}
                      />
                    </section>
                    <section className="smart-card">
                      <Sparkles size={21} />
                      <h2>Smart entry</h2>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          setCompose("command");
                        }}
                      >
                        <label htmlFor="quick-command">
                          Describe a shared expense
                        </label>
                        <textarea
                          id="quick-command"
                          placeholder="e.g. Rohan paid ₹900 for lunch…"
                          value={command}
                          onChange={(e) => setCommand(e.target.value)}
                        />
                        <Button variant="outline" type="submit">
                          Start draft
                        </Button>
                      </form>
                    </section>
                  </div>
                </>
              ) : (
                <>
                  <div className="page-head">
                    <div className="eyebrow">{groupName}</div>
                    <div className="title-row">
                      <h1>{view}</h1>
                      {view === "Balances" && (
                        <Button
                          variant="outline"
                          onClick={() => {
                            setTransfer(null);
                            setUtility("settle");
                          }}
                        >
                          <ArrowLeftRight size={17} />
                          Settle up
                        </Button>
                      )}
                      {view === "Members" && canEdit && (
                        <Button
                          variant="outline"
                          onClick={() => setUtility("member")}
                        >
                          <Plus size={16} />
                          Add member
                        </Button>
                      )}
                      {view === "Receipt inbox" && (
                        <Button
                          variant="outline"
                          onClick={() => setCompose("upload")}
                        >
                          <Upload size={16} />
                          Upload receipt
                        </Button>
                      )}
                    </div>
                  </div>
                  {view === "Expenses" && (
                    <div className="panel">
                      <header className="panel-header">
                        <h2>Expense ledger</h2>
                        <label className="search">
                          <Search size={16} />
                          <input
                            aria-label="Search expenses"
                            placeholder="Search expenses"
                            value={keyword}
                            onChange={(e) => setKeyword(e.target.value)}
                          />
                        </label>
                      </header>
                      <Expenses
                        rows={d.expenses.filter((e) =>
                          (
                            e.merchant +
                            " " +
                            e.category +
                            " " +
                            nameOf(e.payer)
                          )
                            .toLowerCase()
                            .includes(keyword.toLowerCase()),
                        )}
                        roster={d.members}
                        onOpen={setExpense}
                      />
                    </div>
                  )}
                  {view === "Receipt inbox" && (
                    <section className="panel">
                      <header className="panel-header">
                        <h2>Pending review</h2>
                        <small>{d.inbox.length} receipts</small>
                      </header>
                      <InboxList items={d.inbox} open={setInspect} />
                      <div className="panel-foot">
                        <span>
                          Drop a receipt or paste an image from your clipboard.
                        </span>
                        {canEdit && (
                          <button
                            className="text-action"
                            onClick={() => setUtility("channels")}
                          >
                            Link a channel
                          </button>
                        )}
                      </div>
                    </section>
                  )}
                  {view === "Balances" && (
                    <>
                      <div className="columns">
                        <section className="panel">
                          <header className="panel-header">
                            <h2>Member balances</h2>
                          </header>
                          {d.members.map((m, i) => {
                            const n = BigInt(d.balances[m.id] ?? 0);
                            return (
                              <div className="data-row" key={m.id}>
                                <Avatar index={i} name={m.name} />
                                <span className="row-main">
                                  <strong>{m.name}</strong>
                                  <small>
                                    {n < 0n
                                      ? "Owes the group"
                                      : n > 0n
                                        ? "Gets back"
                                        : "Settled up"}
                                  </small>
                                </span>
                                <b className={n < 0n ? "negative" : "positive"}>
                                  {money(n < 0n ? -n : n)}
                                </b>
                              </div>
                            );
                          })}
                        </section>
                        <section className="panel">
                          <header className="panel-header">
                            <h2>Suggested payments</h2>
                          </header>
                          {d.analytics.transfers.length ? (
                            d.analytics.transfers.map((t) => (
                              <div key={t.from + t.to} className="data-row">
                                <div className="row-main">
                                  <strong>
                                    {first(nameOf(t.from))} pays{" "}
                                    {first(nameOf(t.to))}
                                  </strong>
                                  <small>{money(t.amount)}</small>
                                </div>
                                <Button
                                  variant="outline"
                                  onClick={() => {
                                    setTransfer(t);
                                    setUtility("settle");
                                  }}
                                >
                                  Record
                                </Button>
                              </div>
                            ))
                          ) : (
                            <p className="empty">Everyone is settled up.</p>
                          )}
                        </section>
                      </div>
                      <section className="panel">
                        <header className="panel-header">
                          <h2>Settlement history</h2>
                        </header>
                        {d.settlements.length ? (
                          d.settlements.map((s) => (
                            <div key={s.id} className="data-row">
                              <span className="expense-icon mint">
                                <Banknote size={18} />
                              </span>
                              <span className="row-main">
                                <strong>
                                  {first(nameOf(s.from))} paid{" "}
                                  {first(nameOf(s.to))}
                                </strong>
                                <small>{dateLabel(s.created_at, true)}</small>
                              </span>
                              <b>{money(s.amount)}</b>
                            </div>
                          ))
                        ) : (
                          <p className="empty">No settlements recorded.</p>
                        )}
                      </section>
                    </>
                  )}
                  {view === "Budget coach" && (
                    <Coach
                      full
                      dashboard={d}
                      onOpen={() => {}}
                      onEdit={() => setUtility("settings")}
                      canEdit={canEdit}
                    />
                  )}
                  {view === "Members" && (
                    <section className="panel">
                      <header className="panel-header">
                        <h2>Group members</h2>
                        <small>{d.members.length} members</small>
                      </header>
                      {d.members.map((m, i) => (
                        <div className="data-row" key={m.id}>
                          <Avatar name={m.name} index={i} />
                          <div className="row-main">
                            <strong>
                              {m.name}
                              {m.id === me?.id ? " (you)" : ""}
                            </strong>
                            <small>{m.email}</small>
                          </div>
                          <span className="pill plain">{m.role}</span>
                        </div>
                      ))}
                    </section>
                  )}
                </>
              )}
            </>
          )}
        </main>
      </div>
      {compose && d && me && (
        <Compose
          initial={compose}
          initialText={command}
          group={group}
          user={me.id}
          roster={d.members}
          mode={mode}
          onClose={closeCompose}
          onInspect={(id) => {
            closeCompose();
            setInspect(id);
          }}
          onChange={refresh}
        />
      )}
      {inspect && d && me && (
        <Inspect
          id={inspect}
          group={group}
          groups={session.groups}
          user={me.id}
          roster={d.members}
          socket={socket}
          onRefresh={refresh}
          onClose={() => setInspect("")}
        />
      )}
      {utility && me && (
        <UtilityForm
          kind={utility}
          user={me.id}
          dashboard={d}
          transfer={transfer}
          done={done}
          onClose={() => setUtility(null)}
        />
      )}
      {expense && d && (
        <ExpenseDetail
          expense={expense}
          dashboard={d}
          canReverse={canEdit || expense.payer === me?.id}
          onClose={() => setExpense(null)}
          done={refresh}
        />
      )}
      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
    </div>
  );
}
function Stat({
  icon: I,
  tint,
  label,
  value,
  detail,
}: {
  icon: typeof Wallet;
  tint: string;
  label: string;
  value: string;
  detail: string;
}) {
  return (
    <section className="stat">
      <div className="stat-top">
        <span>{label}</span>
        <span className={"stat-icon " + tint}>
          <I size={17} />
        </span>
      </div>
      <strong>{value}</strong>
      <small>{detail}</small>
    </section>
  );
}
