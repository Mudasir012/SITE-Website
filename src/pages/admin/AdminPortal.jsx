import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  LayoutDashboard,
  Users,
  Shield,
  CreditCard,
  Mail,
  BarChart3,
  Award,
  Layers,
  ShieldCheck,
  ShieldAlert,
  LogOut,
  ExternalLink,
  Menu,
  X,
  Search,
} from 'lucide-react';
import AdminAuth from './AdminAuth';
import AdminDashboard from './AdminDashboard';
import AdminRegistrations from './AdminRegistrations';
import AdminTeams from './AdminTeams';
import AdminFinance from './AdminFinance';
import AdminCommunication from './AdminCommunication';
import AdminReports from './AdminReports';
import AdminAmbassadors from './AdminAmbassadors';
import AdminTracks from './AdminTracks';
import AdminUsers from './AdminUsers';
import AdminAuditLogs from './AdminAuditLogs';
import { adminService, supabase } from '../../lib/supabase';
import { AdminToastProvider } from './ui/Toast';

const ADMIN_TABS = [
  'dashboard',
  'registrations',
  'teams',
  'finance',
  'tracks',
  'communication',
  'reports',
  'ambassadors',
  'users',
  'audit',
];

/** Read the active module (and simple filter params) from the URL. */
function readAdminRoute() {
  const params = new URLSearchParams(window.location.search);
  const requested = params.get('tab');
  const tab = ADMIN_TABS.includes(requested) ? requested : 'dashboard';
  return {
    tab,
    params: { status: params.get('status') || 'all' },
  };
}

/** Build the admin URL for a module without touching the public routing. */
function adminUrl(tab, params = {}) {
  const query = new URLSearchParams();
  query.set('tab', tab);
  if (params.status && params.status !== 'all') query.set('status', params.status);
  const search = query.toString();
  return search ? `${window.location.pathname}?${search}` : window.location.pathname;
}

function buildNavGroups(isSuperAdmin) {
  return [
    {
      label: 'Overview',
      items: [{ id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard }],
    },
    {
      label: 'Admissions',
      items: [
        { id: 'registrations', label: 'Registrations', icon: Users, badgeKey: 'pending' },
        { id: 'teams', label: 'Teams', icon: Shield },
        { id: 'ambassadors', label: 'Campus Ambassadors', icon: Award },
      ],
    },
    {
      label: 'Operations',
      items: [
        { id: 'tracks', label: 'Event Page Tracks', icon: Layers },
        { id: 'finance', label: 'Team Finance', icon: CreditCard },
        { id: 'communication', label: 'Communication Hub', icon: Mail },
      ],
    },
    {
      label: 'Insights',
      items: [
        { id: 'reports', label: 'Reports', icon: BarChart3 },
        { id: 'audit', label: 'Audit & Safety', icon: ShieldAlert },
      ],
    },
    ...(isSuperAdmin
      ? [
          {
            label: 'System',
            items: [{ id: 'users', label: 'Admin Accounts', icon: ShieldCheck }],
          },
        ]
      : []),
  ];
}

export default function AdminPortal({ onBackToSite }) {
  const initialRoute = useMemo(() => readAdminRoute(), []);
  const [currentAdmin, setCurrentAdmin] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [currentTab, setCurrentTab] = useState(initialRoute.tab);
  const [tabParams, setTabParams] = useState(initialRoute.params);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [queueCounts, setQueueCounts] = useState({ pending: 0, endorsed: 0 });
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');
  const mainRef = useRef(null);
  const paletteInputRef = useRef(null);

  const isSuperAdmin = currentAdmin?.role === 'super_admin';

  useEffect(() => {
    let isMounted = true;

    const checkSession = async () => {
      try {
        const admin = await adminService.getCurrentAdmin();
        if (isMounted) {
          setCurrentAdmin(admin);
        }
      } catch (err) {
        console.error('Session check error:', err);
      } finally {
        if (isMounted) {
          setAuthLoading(false);
        }
      }
    };

    checkSession();

    if (supabase) {
      const { data: authListener } = supabase.auth.onAuthStateChange(async (event, session) => {
        if (session?.user) {
          const admin = await adminService.getCurrentAdmin();
          if (isMounted) setCurrentAdmin(admin);
        } else {
          if (isMounted) setCurrentAdmin(null);
        }
      });

      return () => {
        isMounted = false;
        authListener?.subscription?.unsubscribe();
      };
    }

    return () => {
      isMounted = false;
    };
  }, []);

  // Keep browser back/forward in sync with the active module.
  useEffect(() => {
    const handlePopState = () => {
      const route = readAdminRoute();
      setCurrentTab(route.tab);
      setTabParams(route.params);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Any RPC that discovers an expired token broadcasts this so we return the
  // admin to sign-in instead of showing a cryptic PostgREST error.
  useEffect(() => {
    const handleSessionExpired = () => {
      setCurrentAdmin(null);
      setPaletteOpen(false);
    };
    window.addEventListener('admin:session-expired', handleSessionExpired);
    return () => window.removeEventListener('admin:session-expired', handleSessionExpired);
  }, []);

  // Normalise the URL once so a refresh lands back on the same module.
  useEffect(() => {
    const target = adminUrl(initialRoute.tab, initialRoute.params);
    if (`${window.location.pathname}${window.location.search}` !== target) {
      window.history.replaceState(window.history.state, '', target);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A non-super admin must never render the admin-accounts screen via a URL.
  useEffect(() => {
    if (currentAdmin && !isSuperAdmin && currentTab === 'users') {
      setCurrentTab('dashboard');
      window.history.replaceState(window.history.state, '', adminUrl('dashboard'));
    }
  }, [currentAdmin, isSuperAdmin, currentTab]);

  // Lightweight queue badges. Fetch once on mount, then refresh only when the
  // admin lands on a review-oriented screen so switching tabs stays free.
  const countsLoadedRef = useRef(false);
  useEffect(() => {
    if (!currentAdmin) return undefined;
    const shouldRefresh =
      !countsLoadedRef.current || currentTab === 'dashboard' || currentTab === 'registrations';
    if (!shouldRefresh) return undefined;
    countsLoadedRef.current = true;
    let active = true;

    (async () => {
      try {
        const [facets, endorsed] = await Promise.all([
          adminService.getRegistrationFacets(),
          adminService.getEndorsedCount(),
        ]);
        if (!active) return;
        setQueueCounts({
          pending: Number(facets?.counts?.pending) || 0,
          endorsed: Number(endorsed) || 0,
        });
      } catch (err) {
        console.warn('Could not load queue counts:', err);
      }
    })();

    return () => {
      active = false;
    };
  }, [currentAdmin, currentTab]);

  // ⌘K / Ctrl-K opens the module palette; "/" does too when not typing.
  useEffect(() => {
    const handleKeyDown = (event) => {
      const tag = event.target?.tagName;
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || event.target?.isContentEditable;

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((open) => !open);
        setPaletteQuery('');
      } else if (event.key === 'Escape' && paletteOpen) {
        setPaletteOpen(false);
        setPaletteQuery('');
      } else if (event.key === '/' && !typing && !paletteOpen) {
        event.preventDefault();
        setPaletteOpen(true);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [paletteOpen]);

  useEffect(() => {
    if (!paletteOpen) return undefined;
    const timer = setTimeout(() => paletteInputRef.current?.focus(), 0);
    return () => clearTimeout(timer);
  }, [paletteOpen]);

  const handleLogout = async () => {
    try {
      await adminService.logout();
    } catch (err) {
      console.warn('Sign out failed, clearing the local session anyway:', err);
    } finally {
      setCurrentAdmin(null);
    }
  };

  const handleNavigateTab = useCallback((tabId, params = {}) => {
    setCurrentTab(tabId);
    setTabParams(params);
    setMobileMenuOpen(false);
    setPaletteOpen(false);
    setPaletteQuery('');

    const next = adminUrl(tabId, params);
    if (`${window.location.pathname}${window.location.search}` !== next) {
      window.history.pushState({ adminTab: tabId }, '', next);
    }
    // Move focus to the content so keyboard users do not stay on the sidebar.
    requestAnimationFrame(() => mainRef.current?.focus());
  }, []);

  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-slate-800">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-2 border-slate-900 border-t-transparent rounded-full animate-spin" />
          <span className="text-xs font-mono font-semibold text-slate-500 uppercase tracking-wider">
            Loading Admin Session...
          </span>
        </div>
      </div>
    );
  }

  if (!currentAdmin) {
    return (
      <AdminAuth
        onLoginSuccess={(admin) => setCurrentAdmin(admin)}
        onBackToSite={onBackToSite}
      />
    );
  }

  const navGroups = buildNavGroups(isSuperAdmin);
  const paletteItems = navGroups.flatMap((group) =>
    group.items.map((item) => ({ ...item, group: group.label }))
  );
  const normalizedQuery = paletteQuery.trim().toLowerCase();
  const filteredPaletteItems = paletteItems.filter(
    (item) =>
      !normalizedQuery ||
      item.label.toLowerCase().includes(normalizedQuery) ||
      item.group.toLowerCase().includes(normalizedQuery)
  );
  const activeLabel =
    paletteItems.find((item) => item.id === currentTab)?.label || 'Dashboard';

  const renderCurrentTab = () => {
    switch (currentTab) {
      case 'registrations':
        return (
          <AdminRegistrations
            initialFilterStatus={tabParams.status || 'all'}
            onNavigateToReports={() => handleNavigateTab('reports')}
          />
        );
      case 'teams':
        return <AdminTeams />;
      case 'finance':
        return <AdminFinance />;
      case 'tracks':
        return <AdminTracks />;
      case 'communication':
        return <AdminCommunication />;
      case 'reports':
        return <AdminReports />;
      case 'ambassadors':
        return <AdminAmbassadors />;
      case 'users':
        return isSuperAdmin ? <AdminUsers currentAdmin={currentAdmin} /> : <AdminDashboard onNavigateTab={handleNavigateTab} />;
      case 'audit':
        return <AdminAuditLogs />;
      case 'dashboard':
      default:
        return <AdminDashboard onNavigateTab={handleNavigateTab} />;
    }
  };

  return (
    <AdminToastProvider>
      <div className="admin-theme flex h-screen flex-col overflow-hidden bg-slate-50 text-slate-900 font-sans selection:bg-cite-blue selection:text-white">
        <a
          href="#admin-main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-[80] focus:rounded-lg focus:bg-slate-900 focus:px-3 focus:py-2 focus:text-xs focus:font-bold focus:text-white"
        >
          Skip to content
        </a>

        {/* Top Navbar */}
        <header className="shrink-0 bg-white border-b border-slate-200 z-40 px-4 lg:px-6 py-2.5 flex items-center justify-between shadow-sm">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="lg:hidden p-1.5 text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors"
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>

            <div className="flex items-center gap-2.5">
              <img
                src={`${import.meta.env.BASE_URL}CUI%20Logo.png`}
                alt="COMSATS University Islamabad"
                className="h-9 w-9 object-contain"
              />
              <div>
                <div className="font-bold text-slate-900 text-sm tracking-tight flex items-center gap-2">
                  <span>CITE Admin Portal</span>
                  <span className="hidden sm:inline text-[10px] uppercase tracking-widest text-slate-400 font-mono font-semibold border-l border-slate-200 pl-2">
                    CITE &apos;26
                  </span>
                </div>
                <p className="text-[10px] text-slate-500 font-medium hidden sm:block">Department of Computer Science • CUI Abbottabad</p>
              </div>
            </div>
          </div>

          {/* Right Action Cluster */}
          <div className="flex items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="hidden md:flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-500 hover:bg-slate-50 hover:text-slate-800 transition-colors"
              aria-label="Open module search"
            >
              <Search className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Search</span>
              <kbd className="rounded border border-slate-200 bg-slate-50 px-1 font-mono text-[10px] text-slate-500">⌘K</kbd>
            </button>

            {/* Current Admin Pill */}
            <div className="hidden sm:flex items-center gap-2 bg-slate-100/90 px-2.5 py-1 rounded-lg border border-slate-200">
              <div className="w-6 h-6 rounded-md bg-slate-900 text-white flex items-center justify-center text-xs font-bold">
                {currentAdmin.full_name?.charAt(0) || 'A'}
              </div>
              <div className="text-left text-xs">
                <div className="font-bold text-slate-900 leading-tight truncate max-w-[120px]">
                  {currentAdmin.full_name}
                </div>
                <div className="text-[10px] text-slate-500 font-medium capitalize">
                  {currentAdmin.role?.replace('_', ' ')}
                </div>
              </div>
            </div>

            <button
              onClick={onBackToSite}
              className="p-1.5 sm:px-3 sm:py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold flex items-center gap-1.5 transition-colors border border-slate-200 shadow-sm"
              title="Return to Public Website"
            >
              <ExternalLink className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
              <span className="hidden sm:inline">Public Site</span>
            </button>

            <button
              onClick={handleLogout}
              className="p-1.5 sm:px-3 sm:py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold flex items-center gap-1.5 transition-colors border border-rose-200"
              title="Sign out of portal"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </header>

        {/* Main Body */}
        <div className="relative flex min-h-0 flex-1 min-w-0 overflow-x-clip">
          {mobileMenuOpen && (
            <div
              onClick={() => setMobileMenuOpen(false)}
              aria-hidden="true"
              className="fixed inset-0 top-[57px] z-20 bg-slate-900/40 backdrop-blur-[1px] lg:hidden"
            />
          )}

          {/* Sidebar */}
          <aside
            aria-label="Admin navigation"
            className={`fixed lg:static inset-y-0 left-0 z-30 w-64 shrink-0 overflow-y-auto bg-white border-r border-slate-200 p-4 flex flex-col justify-between transform transition-transform duration-200 ease-in-out ${
              mobileMenuOpen ? 'translate-x-0 top-[57px]' : '-translate-x-full lg:translate-x-0'
            }`}
          >
            <nav className="space-y-4">
              {navGroups.map((group) => (
                <div key={group.label}>
                  <div className="px-3 pb-1 text-[10px] font-bold text-slate-400 uppercase tracking-widest font-mono">
                    {group.label}
                  </div>
                  <div className="space-y-0.5">
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const isActive = currentTab === item.id;
                      const count = item.badgeKey ? Number(queueCounts[item.badgeKey]) || 0 : 0;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleNavigateTab(item.id)}
                          aria-current={isActive ? 'page' : undefined}
                          className={`group relative w-full flex items-center gap-3 rounded-lg px-3 py-2 text-[13px] transition-colors ${
                            isActive
                              ? 'bg-cite-blue/[0.08] font-semibold text-cite-blue'
                              : 'font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                          }`}
                        >
                          {isActive && (
                            <span
                              className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-cite-blue"
                              aria-hidden="true"
                            />
                          )}
                          <Icon
                            className={`w-4 h-4 ${isActive ? 'text-cite-blue' : 'text-slate-400 group-hover:text-slate-600'}`}
                            aria-hidden="true"
                          />
                          <span className="flex-1 text-left">{item.label}</span>
                          {count > 0 && (
                            <span
                              className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                                isActive ? 'bg-cite-blue text-white' : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {count}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </nav>

            <div className="pt-4 border-t border-slate-200">
              <div className="px-1">
                <div className="text-[10px] font-bold text-slate-400 uppercase tracking-widest font-mono">
                  CITE &apos;26
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5 font-medium">
                  12 December 2026 · Abbottabad
                </div>
              </div>
            </div>
          </aside>

          {/* Content Viewport */}
          <main
            id="admin-main"
            ref={mainRef}
            tabIndex={-1}
            aria-label={`${activeLabel} module`}
            className="flex-1 min-w-0 min-h-0 overflow-y-auto p-4 sm:p-6 lg:p-8 bg-slate-50 outline-none"
          >
            <p className="sr-only" aria-live="polite">
              {activeLabel} module
            </p>
            <div className="max-w-7xl mx-auto">{renderCurrentTab()}</div>
          </main>
        </div>

        {/* Command palette */}
        {paletteOpen && (
          <div
            className="fixed inset-0 z-[60] flex items-start justify-center bg-slate-900/40 p-4 pt-[12vh] backdrop-blur-sm"
            onClick={() => setPaletteOpen(false)}
          >
            <div
              className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
              onClick={(event) => event.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-label="Module search"
            >
              <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
                <Search className="h-4 w-4 text-slate-400" aria-hidden="true" />
                <input
                  ref={paletteInputRef}
                  type="text"
                  value={paletteQuery}
                  onChange={(event) => setPaletteQuery(event.target.value)}
                  placeholder="Jump to a module…"
                  className="flex-1 bg-transparent text-sm text-slate-900 placeholder-slate-400 focus:outline-none"
                />
                <kbd className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] text-slate-500">
                  Esc
                </kbd>
              </div>
              <ul className="max-h-80 overflow-y-auto p-2">
                {filteredPaletteItems.length === 0 ? (
                  <li className="px-3 py-6 text-center text-xs text-slate-400">No matching module.</li>
                ) : (
                  filteredPaletteItems.map((item) => {
                    const Icon = item.icon;
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => handleNavigateTab(item.id)}
                          className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50 focus:bg-slate-50 focus:outline-none"
                        >
                          <Icon className="h-4 w-4 text-slate-400" aria-hidden="true" />
                          <span className="flex-1 font-semibold">{item.label}</span>
                          <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                            {item.group}
                          </span>
                        </button>
                      </li>
                    );
                  })
                )}
              </ul>
            </div>
          </div>
        )}
      </div>
    </AdminToastProvider>
  );
}
