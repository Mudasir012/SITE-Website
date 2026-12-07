import { useState, useEffect } from 'react';
import { LogIn, RefreshCw, Users, CheckCircle, Trophy, Eye, EyeOff } from 'lucide-react';
import { supabase } from '../lib/supabase.js';
import { summarizeEventLeadParticipants } from '../lib/eventLead.js';

// ── Credentials — one account per event lead ─────────────────────────────────
// username = email-style string (not a real email, never sent anywhere)
// password = plain string compared locally only — never stored in the database
const EVENT_LEADS = [
  { username: 'lead.aiml@cite26',           password: 'CITE@AiMl26',       slug: 'ai-ml',                          name: 'AI ML' },
  { username: 'lead.programming@cite26',    password: 'CITE@Prog26',        slug: 'on-spot-programming',            name: 'On-Spot Programming' },
  { username: 'lead.webdev@cite26',         password: 'CITE@Web26',         slug: 'web-development',                name: 'Web Development' },
  { username: 'lead.mobileapp@cite26',      password: 'CITE@Mobile26',      slug: 'mobile-application-development', name: 'Mobile Application Development' },
  { username: 'lead.uiux@cite26',           password: 'CITE@UiUx26',        slug: 'ui-ux-design',                   name: 'UI/UX Design' },
  { username: 'lead.poster@cite26',         password: 'CITE@Poster26',      slug: 'poster-designing',               name: 'Poster Designing' },
  { username: 'lead.techquiz@cite26',       password: 'CITE@Quiz26',        slug: 'tech-quiz',                      name: 'Tech Quiz' },
  { username: 'lead.ideas@cite26',          password: 'CITE@Ideas26',       slug: 'idea-pitching',                  name: 'Idea Pitching' },
  { username: 'lead.reel@cite26',           password: 'CITE@Reel26',        slug: 'reel-making',                    name: 'Thematic Reel Making' },
  { username: 'lead.babyshark@cite26',      password: 'CITE@Shark26',       slug: 'baby-shark',                     name: 'Baby Shark' },
  { username: 'lead.mafia@cite26',          password: 'CITE@Mafia26',       slug: 'mafia-wars',                     name: 'Mafia Wars' },
  { username: 'lead.debate@cite26',         password: 'CITE@Debate26',      slug: 'english-debate',                 name: 'Parliamentary Debates' },
  { username: 'lead.mindmatter@cite26',     password: 'CITE@Mind26',        slug: 'mind-over-matter',               name: 'Mind over Matter' },
  { username: 'lead.pubg@cite26',           password: 'CITE@Pubg26',        slug: 'pubg',                           name: 'PUBG' },
  { username: 'lead.tekken@cite26',         password: 'CITE@Tekken26',      slug: 'tekken-8',                       name: 'Tekken 8' },
  { username: 'lead.fifa@cite26',           password: 'CITE@Fifa26',        slug: 'fc-fifa',                        name: 'FC (FIFA)' },
  { username: 'lead.gta@cite26',            password: 'CITE@Gta26',         slug: 'gta-6',                          name: 'GTA VI Showdown' },
  { username: 'lead.autoshow@cite26',       password: 'CITE@Auto26',        slug: 'auto-show',                      name: 'Auto Show' },
];

const SESSION_KEY = 'cite_lead_slug';

function saveSession(slug) {
  try { sessionStorage.setItem(SESSION_KEY, slug); } catch { /* ignore */ }
}
function loadSession() {
  try { return sessionStorage.getItem(SESSION_KEY); } catch { return null; }
}
function clearSession() {
  try { sessionStorage.removeItem(SESSION_KEY); } catch { /* ignore */ }
}

// ── Login screen ─────────────────────────────────────────────────────────────
function LoginScreen({ onLogin }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    const match = EVENT_LEADS.find(
      (l) =>
        l.username.toLowerCase() === username.trim().toLowerCase() &&
        l.password === password
    );

    setTimeout(() => {
      setLoading(false);
      if (match) {
        onLogin(match);
      } else {
        setError('Invalid username or password.');
      }
    }, 400);
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <img
            src={`${import.meta.env.BASE_URL}CUI%20Logo.png`}
            alt="COMSATS University Islamabad"
            className="h-14 w-14 object-contain mx-auto mb-4"
          />
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">Event Lead Portal</h1>
          <p className="text-xs text-slate-500 mt-1">CITE 2026 · CUI Abbottabad</p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-7">
          {error && (
            <div className="mb-5 rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs font-semibold text-rose-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                Username
              </label>
              <input
                type="text"
                required
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="lead.aiml@cite26"
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder-slate-300 shadow-sm focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
              />
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                Password
              </label>
              <div className="relative">
                <input
                  type={showPw ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 pr-10 text-sm text-slate-900 placeholder-slate-300 shadow-sm focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                />
                <button
                  type="button"
                  onClick={() => setShowPw((v) => !v)}
                  className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-700"
                  tabIndex={-1}
                >
                  {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-slate-900 py-2.5 text-sm font-bold text-white shadow-sm transition-colors hover:bg-slate-700 disabled:opacity-60"
            >
              {loading ? (
                <RefreshCw className="h-4 w-4 animate-spin" />
              ) : (
                <>
                  <LogIn className="h-4 w-4" />
                  Sign in
                </>
              )}
            </button>
          </form>
        </div>

        <p className="mt-5 text-center text-[11px] text-slate-400">
          Department of Computer Science · COMSATS University Islamabad, Abbottabad
        </p>
      </div>
    </div>
  );
}

// ── Dashboard screen ──────────────────────────────────────────────────────────
function Dashboard({ lead, onLogout }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [stats, setStats] = useState(null);
  const [participants, setParticipants] = useState([]);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      if (!supabase) throw new Error('Database unavailable.');

      const { data, error: err } = await supabase
        .rpc('get_event_lead_participants', { p_event_slug: lead.slug });

      if (err) throw err;

      const rows = data || [];
      setStats(summarizeEventLeadParticipants(rows));
      setParticipants(rows);
    } catch (e) {
      setError(e.message || 'Could not load data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [lead.slug]);

  const formatDate = (v) => {
    if (!v) return '—';
    return new Date(v).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  };

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900">
      {/* Header */}
      <header className="sticky top-0 z-10 bg-white border-b border-slate-200 shadow-sm px-4 py-3 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-3">
          <img
            src={`${import.meta.env.BASE_URL}CUI%20Logo.png`}
            alt="CUI"
            className="h-8 w-8 shrink-0 object-contain"
          />
          <div className="min-w-0">
            <div className="truncate text-sm font-bold text-slate-900 leading-tight">{lead.name}</div>
            <div className="text-[10px] text-slate-500 font-medium">CITE 2026 · Event Lead View</div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            onClick={load}
            className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-500 transition-colors"
            title="Refresh"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            onClick={onLogout}
            className="px-3 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold hover:bg-rose-100 transition-colors"
          >
            Logout
          </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto p-4 sm:p-6 space-y-5">

        {/* Stat cards */}
        {!loading && stats && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
            {[
              { label: 'Total Approved', value: stats.total, icon: CheckCircle, accent: 'text-emerald-600', bg: 'bg-emerald-50 border-emerald-200' },
              { label: 'Solo Entries', value: stats.solos, icon: Users, accent: 'text-slate-600', bg: 'bg-slate-50 border-slate-200' },
              { label: 'Teams', value: stats.teamCount, icon: Trophy, accent: 'text-blue-600', bg: 'bg-blue-50 border-blue-200' },
              { label: 'Team Members', value: stats.teamMembers, icon: Users, accent: 'text-violet-600', bg: 'bg-violet-50 border-violet-200' },
            ].map(({ label, value, icon: Icon, accent, bg }) => (
              <div key={label} className={`rounded-2xl border p-4 sm:p-5 shadow-sm ${bg}`}>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{label}</span>
                  <Icon className={`h-4 w-4 shrink-0 ${accent}`} />
                </div>
                <div className={`text-2xl sm:text-3xl font-black tabular-nums ${accent}`}>{value}</div>
              </div>
            ))}
          </div>
        )}

        {/* Participant table */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-4 sm:px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900 flex flex-wrap items-center gap-2">
              <span>Approved Participants</span>
              {stats && (
                <>
                  <span className="text-xs font-mono font-bold bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full border border-slate-200">
                    {stats.total}
                  </span>
                  {stats.entries !== stats.total && (
                    <span className="text-xs font-mono font-semibold bg-slate-50 text-slate-500 px-2 py-0.5 rounded-full border border-slate-200">
                      {stats.entries} {stats.entries === 1 ? 'Entry' : 'Entries'}
                    </span>
                  )}
                </>
              )}
            </h2>
          </div>

          {loading ? (
            <div className="py-16 flex flex-col items-center gap-3 text-slate-400">
              <RefreshCw className="h-5 w-5 animate-spin" />
              <span className="text-xs font-semibold">Loading…</span>
            </div>
          ) : error ? (
            <div className="py-12 text-center">
              <p className="text-sm text-rose-600 font-semibold">{error}</p>
              <button onClick={load} className="mt-3 text-xs font-bold text-slate-600 underline">Try again</button>
            </div>
          ) : participants.length === 0 ? (
            <div className="py-16 text-center text-slate-400 text-sm">
              No approved participants yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs min-w-[780px]">
                <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="px-4 py-3">#</th>
                    <th className="px-4 py-3">Ref</th>
                    <th className="px-4 py-3">Name</th>
                    <th className="px-4 py-3">Email</th>
                    <th className="px-4 py-3">Phone</th>
                    <th className="px-4 py-3">University</th>
                    <th className="px-4 py-3">Entry</th>
                    <th className="px-4 py-3">Team Members</th>
                    <th className="px-4 py-3">Registered</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {participants.map((p, idx) => {
                    const members = Array.isArray(p.team_members) ? p.team_members : [];
                    return (
                    <tr key={p.id} className="hover:bg-slate-50/60 transition-colors">
                      <td className="px-4 py-3 text-slate-400 font-mono">{idx + 1}</td>
                      <td className="px-4 py-3 font-mono font-bold text-slate-500">{p.reference || '—'}</td>
                      <td className="px-4 py-3 font-semibold text-slate-900">
                        {p.full_name}
                        {p.is_leader && (
                          <span className="ml-1.5 inline-block rounded bg-amber-100 px-1 py-0.5 text-[9px] font-bold text-amber-700">Lead</span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-500">{p.user_email}</td>
                      <td className="px-4 py-3 font-mono text-slate-600 whitespace-nowrap">{p.phone || '—'}</td>
                      <td className="px-4 py-3 text-slate-600">{p.university || '—'}</td>
                      <td className="px-4 py-3">
                        {p.team_id ? (
                          <span className="rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-700">Team</span>
                        ) : (
                          <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-bold text-slate-500">Solo</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-600 max-w-[220px]">
                        {members.length > 0 ? (
                          <div className="flex flex-col gap-1">
                            {members.map((m, i) => {
                              const isRowLead =
                                m.reference && p.reference
                                  ? m.reference === p.reference
                                  : m.full_name === p.full_name && m.phone === p.phone;
                              return (
                                <div key={i} className="text-[11px]">
                                  <span className="font-semibold text-slate-700">
                                    {m.reference && <span className="font-mono text-slate-400 mr-1">{m.reference}</span>}
                                    {m.full_name}
                                  </span>
                                  {m.phone && !isRowLead && (
                                    <span className="ml-1.5 font-mono text-slate-400">{m.phone}</span>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-400">{formatDate(p.created_at)}</td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <p className="text-center text-[10px] text-slate-300 pb-4">
          CITE 2026 · Department of Computer Science · COMSATS University Islamabad, Abbottabad
        </p>
      </main>
    </div>
  );
}

// ── Root ──────────────────────────────────────────────────────────────────────
export default function EventLeadPortal() {
  const [lead, setLead] = useState(() => {
    const slug = loadSession();
    return EVENT_LEADS.find((l) => l.slug === slug) || null;
  });

  const handleLogin = (matched) => {
    saveSession(matched.slug);
    setLead(matched);
  };

  const handleLogout = () => {
    clearSession();
    setLead(null);
  };

  if (!lead) return <LoginScreen onLogin={handleLogin} />;
  return <Dashboard lead={lead} onLogout={handleLogout} />;
}
