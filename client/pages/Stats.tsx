import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Activity,
  Users,
  Eye,
  Timer,
  MousePointerClick,
  Globe2,
  Radio,
  FileText,
  Laptop,
  Languages,
  RefreshCw,
} from "lucide-react";
import { apiUrl } from "@/lib/api";

// ── Types ────────────────────────────────────────────────────────────
type NC = { name: string; count: number };
type Overview = {
  range: string;
  since: string;
  totals: { pageviews: number; visitors: number; sessions: number; avgSessionSeconds: number; bounceRate: number };
  timeseries: { label: string; pageviews: number; visitors: number }[];
  topPages: NC[];
  topCountries: NC[];
  topSources: NC[];
  devices: NC[];
  languages: NC[];
  recent: { path: string; country: string | null; source: string | null; device: string | null; duration: number; created_at: string }[];
  note?: string;
};

const RANGES: { key: string; label: string }[] = [
  { key: "day", label: "Ημέρα" },
  { key: "week", label: "Εβδομάδα" },
  { key: "month", label: "Μήνας" },
  { key: "all", label: "Όλα" },
];

const PIE_COLORS = ["#0ea5e9", "#22c55e", "#f59e0b", "#a855f7", "#ef4444", "#14b8a6", "#eab308", "#64748b"];

const LANG_LABELS: Record<string, string> = { en: "English", fr: "Français", de: "Deutsch", el: "Ελληνικά" };
function langLabel(code: string): string {
  if (!code || code === "Unknown") return "—";
  const base = code.toLowerCase().split("-")[0];
  return LANG_LABELS[base] || code;
}

function fmtDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec || 0));
  if (s < 60) return `${s}δ`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}λ ${String(r).padStart(2, "0")}δ`;
}

function fmtTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString("el-GR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  } catch {
    return iso;
  }
}

// ── Small building blocks ────────────────────────────────────────────
function Kpi({ icon, label, value, sub }: { icon: ReactNode; label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/5 p-5 backdrop-blur">
      <div className="flex items-center gap-2 text-slate-400">
        {icon}
        <span className="text-xs font-medium uppercase tracking-wide">{label}</span>
      </div>
      <div className="mt-2 text-3xl font-bold text-white tabular-nums">{value}</div>
      {sub && <div className="mt-1 text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

function RankList({ title, icon, rows, total, unit }: { title: string; icon: ReactNode; rows: NC[]; total: number; unit?: string }) {
  const max = rows.reduce((m, r) => Math.max(m, r.count), 0) || 1;
  return (
    <div className="rounded-2xl border border-white/10 bg-white/5 p-5">
      <div className="mb-4 flex items-center gap-2 text-slate-300">
        {icon}
        <h3 className="text-sm font-semibold">{title}</h3>
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-slate-500">Χωρίς δεδομένα ακόμη</p>
      ) : (
        <ul className="space-y-2.5">
          {rows.map((r) => (
            <li key={r.name}>
              <div className="mb-1 flex items-center justify-between text-sm">
                <span className="truncate pr-3 text-slate-200" title={r.name}>{r.name}</span>
                <span className="shrink-0 tabular-nums text-slate-400">
                  {r.count}{unit ? ` ${unit}` : ""}
                  {total > 0 && <span className="ml-2 text-slate-600">{Math.round((r.count / total) * 100)}%</span>}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/5">
                <div className="h-full rounded-full bg-sky-500/70" style={{ width: `${(r.count / max) * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ── Page ─────────────────────────────────────────────────────────────
export default function Stats() {
  const [range, setRange] = useState("week");
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);

  const load = useCallback(async (r: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(apiUrl(`/api/stats/overview?range=${r}`));
      const json = await res.json();
      if (!json?.success) throw new Error(json?.error || "Αποτυχία φόρτωσης");
      setData(json.data as Overview);
      setUpdatedAt(new Date());
    } catch (e: any) {
      setError(e?.message || "Σφάλμα");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(range);
  }, [range, load]);

  // Auto-refresh every 30s
  useEffect(() => {
    const id = setInterval(() => load(range), 30000);
    return () => clearInterval(id);
  }, [range, load]);

  useEffect(() => {
    document.title = "Στατιστικά Επισκεψιμότητας · Leonidion Houses";
  }, []);

  const t = data?.totals;
  const deviceData = useMemo(() => (data?.devices || []).map((d) => ({ name: d.name === "Unknown" ? "Άγνωστο" : d.name, value: d.count })), [data]);
  const languageData = useMemo(() => {
    const m: Record<string, number> = {};
    for (const l of data?.languages || []) {
      const k = langLabel(l.name);
      m[k] = (m[k] || 0) + l.count;
    }
    return Object.entries(m).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
  }, [data]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        {/* Header */}
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-sky-400">
              <Activity className="h-5 w-5" />
              <span className="text-xs font-semibold uppercase tracking-widest">Analytics</span>
            </div>
            <h1 className="mt-1 text-2xl font-bold text-white sm:text-3xl">Στατιστικά Επισκεψιμότητας</h1>
            <p className="mt-1 text-sm text-slate-400">
              leonidionhouses.com
              {updatedAt && <span className="ml-2 text-slate-600">· ενημ. {updatedAt.toLocaleTimeString("el-GR")}</span>}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex rounded-xl border border-white/10 bg-white/5 p-1">
              {RANGES.map((r) => (
                <button
                  key={r.key}
                  onClick={() => setRange(r.key)}
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                    range === r.key ? "bg-sky-500 text-white" : "text-slate-400 hover:text-white"
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
            <button
              onClick={() => load(range)}
              className="rounded-xl border border-white/10 bg-white/5 p-2 text-slate-300 transition hover:text-white"
              title="Ανανέωση"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>

        {error && (
          <div className="mb-6 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</div>
        )}
        {data?.note && (
          <div className="mb-6 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-300">
            Ο πίνακας analytics δεν έχει δημιουργηθεί ακόμη στη βάση. Τρέξε το <code>analytics-page-visits.sql</code> στο Supabase.
          </div>
        )}

        {/* KPIs */}
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
          <Kpi icon={<Eye className="h-4 w-4" />} label="Προβολές" value={String(t?.pageviews ?? 0)} />
          <Kpi icon={<Users className="h-4 w-4" />} label="Επισκέπτες" value={String(t?.visitors ?? 0)} sub="μοναδικοί" />
          <Kpi icon={<MousePointerClick className="h-4 w-4" />} label="Συνεδρίες" value={String(t?.sessions ?? 0)} />
          <Kpi icon={<Timer className="h-4 w-4" />} label="Μ.Ο. χρόνου" value={fmtDuration(t?.avgSessionSeconds ?? 0)} sub="ανά συνεδρία" />
          <Kpi icon={<Activity className="h-4 w-4" />} label="Bounce" value={`${t?.bounceRate ?? 0}%`} sub="1 σελίδα/συνεδρία" />
        </div>

        {/* Traffic chart */}
        <div className="mt-6 rounded-2xl border border-white/10 bg-white/5 p-5">
          <h3 className="mb-4 text-sm font-semibold text-slate-300">Κίνηση στο χρόνο</h3>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data?.timeseries || []} margin={{ top: 6, right: 12, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="gPv" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0ea5e9" stopOpacity={0.5} />
                    <stop offset="95%" stopColor="#0ea5e9" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="gVis" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#22c55e" stopOpacity={0.4} />
                    <stop offset="95%" stopColor="#22c55e" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                <XAxis dataKey="label" tick={{ fill: "#94a3b8", fontSize: 11 }} tickLine={false} axisLine={false} minTickGap={24} />
                <YAxis tick={{ fill: "#94a3b8", fontSize: 11 }} tickLine={false} axisLine={false} allowDecimals={false} width={40} />
                <Tooltip
                  contentStyle={{ background: "#0f172a", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 12, color: "#e2e8f0" }}
                  labelStyle={{ color: "#94a3b8" }}
                />
                <Area type="monotone" dataKey="pageviews" name="Προβολές" stroke="#0ea5e9" strokeWidth={2} fill="url(#gPv)" />
                <Area type="monotone" dataKey="visitors" name="Επισκέπτες" stroke="#22c55e" strokeWidth={2} fill="url(#gVis)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Breakdown grid */}
        <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-3">
          <RankList title="Χώρες" icon={<Globe2 className="h-4 w-4" />} rows={data?.topCountries || []} total={t?.pageviews ?? 0} />
          <RankList title="Πηγές επισκεψιμότητας" icon={<Radio className="h-4 w-4" />} rows={data?.topSources || []} total={t?.pageviews ?? 0} />
          <RankList title="Δημοφιλείς σελίδες" icon={<FileText className="h-4 w-4" />} rows={data?.topPages || []} total={t?.pageviews ?? 0} />
        </div>

        <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-3">
          {/* Devices pie */}
          <div className="rounded-2xl border border-white/10 bg-white/5 p-5">
            <div className="mb-4 flex items-center gap-2 text-slate-300">
              <Laptop className="h-4 w-4" />
              <h3 className="text-sm font-semibold">Συσκευές</h3>
            </div>
            {deviceData.length === 0 ? (
              <p className="text-sm text-slate-500">Χωρίς δεδομένα ακόμη</p>
            ) : (
              <div className="flex items-center gap-4">
                <div className="h-40 w-40 shrink-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={deviceData} dataKey="value" nameKey="name" innerRadius={38} outerRadius={64} paddingAngle={2}>
                        {deviceData.map((_, i) => (
                          <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip contentStyle={{ background: "#0f172a", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 12, color: "#e2e8f0" }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <ul className="space-y-2 text-sm">
                  {deviceData.map((d, i) => (
                    <li key={d.name} className="flex items-center gap-2 text-slate-300">
                      <span className="inline-block h-3 w-3 rounded-sm" style={{ background: PIE_COLORS[i % PIE_COLORS.length] }} />
                      <span className="capitalize">{d.name}</span>
                      <span className="tabular-nums text-slate-500">{d.value}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Languages bar */}
          <div className="rounded-2xl border border-white/10 bg-white/5 p-5">
            <div className="mb-4 flex items-center gap-2 text-slate-300">
              <Languages className="h-4 w-4" />
              <h3 className="text-sm font-semibold">Γλώσσες</h3>
            </div>
            {languageData.length === 0 ? (
              <p className="text-sm text-slate-500">Χωρίς δεδομένα ακόμη</p>
            ) : (
              <div className="h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={languageData} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
                    <XAxis dataKey="name" tick={{ fill: "#94a3b8", fontSize: 11 }} tickLine={false} axisLine={false} />
                    <YAxis tick={{ fill: "#94a3b8", fontSize: 11 }} tickLine={false} axisLine={false} allowDecimals={false} width={32} />
                    <Tooltip cursor={{ fill: "rgba(255,255,255,0.04)" }} contentStyle={{ background: "#0f172a", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 12, color: "#e2e8f0" }} />
                    <Bar dataKey="count" name="Επισκέψεις" fill="#a855f7" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Recent visits */}
          <div className="rounded-2xl border border-white/10 bg-white/5 p-5">
            <div className="mb-4 flex items-center gap-2 text-slate-300">
              <MousePointerClick className="h-4 w-4" />
              <h3 className="text-sm font-semibold">Πρόσφατες επισκέψεις</h3>
            </div>
            <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
              {(data?.recent || []).length === 0 ? (
                <p className="text-sm text-slate-500">Χωρίς δεδομένα ακόμη</p>
              ) : (
                (data?.recent || []).map((r, i) => (
                  <div key={i} className="flex items-center justify-between gap-2 border-b border-white/5 pb-2 text-xs last:border-0">
                    <span className="truncate text-slate-200" title={r.path}>{r.path}</span>
                    <span className="flex shrink-0 items-center gap-2 text-slate-500">
                      <span>{r.country || "—"}</span>
                      <span className="text-slate-700">·</span>
                      <span>{fmtDuration(r.duration)}</span>
                      <span className="text-slate-700">·</span>
                      <span>{fmtTime(r.created_at)}</span>
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        <p className="mt-8 text-center text-xs text-slate-600">
          Ιδιωτικότητα: δεν αποθηκεύονται διευθύνσεις IP ή προσωπικά δεδομένα — μόνο ανώνυμα, συγκεντρωτικά στατιστικά.
        </p>
      </div>
    </div>
  );
}
