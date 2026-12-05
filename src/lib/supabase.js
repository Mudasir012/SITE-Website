import { createClient } from '@supabase/supabase-js';
import { apiFetch } from './api.js';
import {
  sendBroadcastEmail,
} from './email.js';

const projectUrl = __SUPABASE_URL__;
const supabaseAnonKey = __SUPABASE_ANON_KEY__;

// The deployment's Content-Security-Policy allows `connect-src 'self'`, so the
// browser cannot reach the Supabase host directly. The backend exposes the
// Supabase Auth and REST APIs at <base>/api/supabase, which Nginx proxies.
const BASE_PATH = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '');
const supabaseUrl = projectUrl
  ? `${window.location.origin}${BASE_PATH}/api/supabase`
  : projectUrl;

export const isSupabaseConfigured = Boolean(
  projectUrl && 
  supabaseAnonKey && 
  projectUrl.startsWith('http') && 
  !projectUrl.includes('your-project-id')
);

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

// PostgREST .or() filters treat commas/parentheses as syntax. Strip them from
// free-text input so a search box cannot change the shape of the query.
const safeFilterText = (value) => String(value || '').trim().replace(/[,()\\]/g, ' ');

// Keep exported cells inert in Excel/Sheets (CSV formula injection).
const escapeCsvCell = (value) => {
  let cell = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(cell)) cell = `'${cell}`;
  return `"${cell.replace(/"/g, '""')}"`;
};

/**
 * Turn a typed team reference into every plausible stored form.
 *
 * "t1", "T1", "T-001", "t-1" and "001" should all find T-001, so a person does
 * not have to remember the exact padding. Returns an empty list when the term
 * is not reference-shaped, so ordinary name searches skip the extra query.
 */
function referenceSearchPatterns(term) {
  const text = String(term || '').trim();
  const match = text.match(/^([TtPp])?\s*-?\s*(\d{1,4})$/);
  if (!match) return [];

  const [, rawPrefix, digits] = match;
  const prefix = rawPrefix ? rawPrefix.toUpperCase() : null;
  const padded = digits.padStart(3, '0');

  if (prefix) return [`${prefix}-${padded}`];
  // Unprefixed numbers are ambiguous, so try both kinds.
  return [`T-${padded}`, `P-${padded}`];
}

/**
 * Resolve a search term to team ids. Teams are matched on their stored
 * reference (T-001) and on the lead's name/email, so "T-001" and "Huzaifa's
 * team" both work. Registrations only store `team_id`, which is why this has to
 * happen in a separate query.
 */
async function resolveTeamIdsForSearch(searchTerm) {
  if (!supabase) return [];

  const patterns = referenceSearchPatterns(searchTerm);
  const clauses = [`leader_email.ilike.%${searchTerm}%`];

  // Exact-ish reference matches, plus loose text matching for partial refs.
  patterns.forEach((pattern) => clauses.push(`reference.eq.${pattern}`));
  clauses.push(`reference.ilike.%${searchTerm}%`);

  const { data, error } = await supabase
    .from('teams')
    .select('id')
    .is('deleted_at', null)
    .or(clauses.join(','))
    .limit(200);

  if (error) {
    // A failed lookup must never break the main search.
    console.warn('Team reference lookup failed:', error.message);
    return [];
  }

  return (data || []).map((row) => row.id);
}

/** True when the term looks like a reference, used by the UI for hints. */
export function looksLikeReference(term) {
  return referenceSearchPatterns(term).length > 0;
}

export async function getAccessToken() {
  if (!supabase) return null;
  const {
    data: { session },
  } = await supabase.auth.getSession();
  return session?.access_token || null;
}

const getAdminAccessToken = getAccessToken;

/**
 * Ask the backend to email an approved participant or team lead. Delivery
 * always happens server-side; the browser only holds the user's own token.
 * Failures are logged, never surfaced as a failed approval.
 */
async function notifyDecision(registrationId) {
  try {
    const accessToken = await getAdminAccessToken();
    if (!accessToken) return false;

    await apiFetch('/api/notifications/decision', {
      method: 'POST',
      accessToken,
      body: JSON.stringify({ registrationId }),
    });
    return true;
  } catch (err) {
    console.warn('[Decision Email Error]:', err?.message || err);
    return false;
  }
}

/**
 * Send at most one confirmation per registration. Without this an admin who
 * clicks Approve repeatedly (or re-approves after a status change) mails the
 * same person over and over.
 */
async function notifyDecisionOnce(registrationId) {
  if (!supabase || !registrationId) return false;

  const { data: existing } = await supabase
    .from('email_deliveries')
    .select('id')
    .eq('related_type', 'registration_decision')
    .eq('related_id', String(registrationId))
    .eq('status', 'sent')
    .limit(1)
    .maybeSingle();

  if (existing) return false;

  return notifyDecision(registrationId);
}

// The teams table stores the lead's registration id; fall back to looking it up.
async function resolveTeamLeadRegistrationId(teamId) {
  if (!supabase || !teamId) return null;
  const { data: team } = await supabase
    .from('teams')
    .select('leader_registration_id')
    .eq('id', teamId)
    .maybeSingle();

  if (team?.leader_registration_id) return team.leader_registration_id;

  const { data: lead } = await supabase
    .from('registrations')
    .select('id')
    .eq('team_id', teamId)
    .eq('is_leader', true)
    .is('deleted_at', null)
    .maybeSingle();

  return lead?.id || null;
}

// Helper to log audit trail directly into Supabase audit_logs table
async function logAudit(actor_email, action, entity_type, entity_id = null, details = {}) {
  if (!supabase) return;
  try {
    await supabase.from('audit_logs').insert([
      {
        actor_email: actor_email || 'admin@cite.org',
        action,
        entity_type,
        entity_id: String(entity_id || ''),
        details,
      },
    ]);
  } catch (err) {
    console.warn('Audit log write error:', err);
  }
}

// ── Public site services ─────────────────────────────────────────────────────
// These call SECURITY DEFINER RPCs so the anon key can list approved
// ambassadors and submit a validated registration without table access.
export const publicService = {
  async getSettings() {
    if (!supabase) return { registration_open: false };
    const { data, error } = await supabase.rpc('get_public_settings');
    if (error) throw error;
    const row = Array.isArray(data) ? data[0] : data;
    return { registration_open: Boolean(row?.registration_open) };
  },

  async getAmbassadors() {
    if (!supabase) return [];
    const { data, error } = await supabase.rpc('list_public_ambassadors');
    if (error) throw error;
    return data || [];
  },

  // Admin-authored overrides for the 18 public event-page tracks. Returns raw
  // rows; src/lib/tracks.js merges them over the static defaults.
  async getTracks() {
    if (!supabase) return [];
    const { data, error } = await supabase.rpc('get_public_tracks');
    if (error) throw error;
    return data || [];
  },

  // Institutions become selectable only through an approved ambassador, which
  // gives admins a trustworthy university filter later on.
  async getInstitutions() {
    if (!supabase) return [];
    const { data, error } = await supabase.rpc('list_public_institutions');
    if (error) throw error;
    return (data || []).map((row) => row.university).filter(Boolean);
  },

  async registerForEvent({
    fullName,
    email,
    phone,
    cnic,
    referralCode,
    eventSlug,
    eventName,
    university,
  }) {
    if (!supabase) {
      throw new Error('Registration is temporarily unavailable. Please try again shortly.');
    }

    const { data, error } = await supabase.rpc('register_for_event', {
      p_full_name: fullName,
      p_user_email: email,
      p_phone: phone,
      p_cnic: cnic,
      p_referral_code: referralCode || null,
      p_event_slug: eventSlug,
      p_event_name: eventName,
      p_university: university || null,
    });

    if (error) throw error;
    return data;
  },

  async registerTeamForEvent({ university, referralCode, eventSlug, eventName, lead, members }) {
    if (!supabase) {
      throw new Error('Registration is temporarily unavailable. Please try again shortly.');
    }

    // The RPC reads snake_case keys. The form uses camelCase, so normalise here
    // rather than in the SQL — one place to reason about, and a caller typo
    // cannot silently half-work.
    const toPerson = (person) => ({
      full_name: String(person?.fullName || '').trim(),
      email: String(person?.email || '').trim(),
      phone: person?.phone || '',
      cnic: person?.cnic || '',
    });

    const { data, error } = await supabase.rpc('register_team_for_event', {
      p_payload: {
        university,
        referral_code: referralCode || null,
        event_slug: eventSlug,
        event_name: eventName,
        lead: toPerson(lead),
        members: (members || []).map(toPerson),
      },
    });

    if (error) throw error;
    const row = Array.isArray(data) ? data[0] : data;
    return row || null;
  },
};

// ── Ambassador portal ────────────────────────────────────────────────────────
// Accounts are created from an admin email invitation. All profile and
// registration reads are SECURITY DEFINER RPCs scoped to auth.uid().
export const ambassadorService = {
  async getCurrentUser() {
    if (!supabase) return null;
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();
    if (error) return null;
    return user || null;
  },

  async verifyInviteToken(tokenHash) {
    if (!supabase) {
      throw new Error('The ambassador portal is temporarily unavailable.');
    }

    const { data, error } = await supabase.auth.verifyOtp({
      token_hash: String(tokenHash || ''),
      type: 'invite',
    });

    if (error) throw error;
    return data?.user || null;
  },

  async verifyResetToken(tokenHash) {
    if (!supabase) {
      throw new Error('The ambassador portal is temporarily unavailable.');
    }

    const { data, error } = await supabase.auth.verifyOtp({
      token_hash: String(tokenHash || ''),
      type: 'recovery',
    });

    if (error) throw error;
    return data?.user || null;
  },

  async signIn(email, password) {
    if (!supabase) throw new Error('The ambassador portal is temporarily unavailable.');
    const { data, error } = await supabase.auth.signInWithPassword({
      email: String(email || '').trim(),
      password,
    });
    if (error) throw error;
    return data.user;
  },

  async requestPasswordReset(email) {
    if (!supabase) {
      throw new Error('The ambassador portal is temporarily unavailable.');
    }

    await apiFetch('/api/ambassadors/reset-password', {
      method: 'POST',
      body: JSON.stringify({ email: String(email || '').trim() }),
    });
    return true;
  },

  async updatePassword(password) {
    if (!supabase) throw new Error('The ambassador portal is temporarily unavailable.');
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw error;
    return true;
  },

  async completeSetup({ fullName, phone, cnic, university, password }) {
    if (!supabase) throw new Error('The ambassador portal is temporarily unavailable.');

    const { error: passwordError } = await supabase.auth.updateUser({ password });
    if (passwordError) throw passwordError;

    const { data, error } = await supabase.rpc('complete_ambassador_setup', {
      p_full_name: fullName,
      p_phone: phone,
      p_cnic: cnic,
      p_university: university,
    });
    if (error) throw error;
    return Array.isArray(data) ? data[0] : data;
  },

  async getAccount() {
    if (!supabase) throw new Error('The ambassador portal is temporarily unavailable.');
    const { data, error } = await supabase.rpc('get_ambassador_account');
    if (error) throw error;
    return Array.isArray(data) ? data[0] : data;
  },

  async getDashboard() {
    if (!supabase) throw new Error('The ambassador portal is temporarily unavailable.');
    const { data, error } = await supabase.rpc('get_ambassador_dashboard');
    if (error) throw error;
    return Array.isArray(data) ? data[0] : data;
  },

  async getReferrals() {
    if (!supabase) return [];
    const { data, error } = await supabase.rpc('get_ambassador_referrals');
    if (error) throw error;
    return data || [];
  },

  async reviewReferral(registrationId, decision) {
    if (!supabase) throw new Error('The ambassador portal is temporarily unavailable.');
    if (!['approved', 'rejected'].includes(decision)) {
      throw new Error('Review decision must be approved or rejected.');
    }

    const { data, error } = await supabase.rpc('ambassador_review_referral', {
      p_registration_id: registrationId,
      p_decision: decision,
    });
    if (error) throw error;

    // Endorsements do NOT email — the confirmation goes out only after admin
    // approval. Returning the row lets the UI show the right state.
    return Array.isArray(data) ? data[0] : data;
  },

  async getTeams() {
    if (!supabase) return [];
    const { data, error } = await supabase.rpc('get_ambassador_teams');
    if (error) throw error;
    return data || [];
  },

  async reviewTeam(teamId, decision) {
    if (!supabase) throw new Error('The ambassador portal is temporarily unavailable.');
    if (!['approved', 'rejected'].includes(decision)) {
      throw new Error('Review decision must be approved or rejected.');
    }

    const { data, error } = await supabase.rpc('ambassador_review_team', {
      p_team_id: teamId,
      p_decision: decision,
    });
    if (error) throw error;

    // Endorsements do NOT email — admin approval triggers the confirmation.
    return Array.isArray(data) ? data[0] : data;
  },

  async logout() {
    if (!supabase) return;
    await supabase.auth.signOut();
  },
};

export const adminService = {
  // ── Authentication & Sessions ──
  async getCurrentAdmin() {
    if (!supabase) return null;
    // getUser() validates the token with the auth server; getSession() only
    // reads local storage and must never be used to gate privileged UI.
    const { data: { user }, error } = await supabase.auth.getUser();
    if (error || !user) return null;

    // Fetch admin profile
    const { data: profile, error: profileErr } = await supabase
      .from('admin_profiles')
      .select('*')
      .eq('id', user.id)
      .maybeSingle();

    if (profileErr) {
      console.warn('Could not load admin profile:', profileErr.message);
      return null;
    }

    // A Supabase session alone is not admin access. The profile row is the
    // source of truth, so never fabricate one here.
    return profile || null;
  },

  async login(email, password, expectedRole = null) {
    if (!supabase) {
      throw new Error('The admin portal is temporarily unavailable. Please try again shortly.');
    }
    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error) throw error;

    const { data: profile, error: profileErr } = await supabase
      .from('admin_profiles')
      .select('*')
      .eq('id', data.user.id)
      .maybeSingle();

    if (profileErr) throw profileErr;

    if (!profile) {
      await supabase.auth.signOut();
      throw new Error(
        'This account is not registered as an administrator. Contact the Super Admin.'
      );
    }

    // The selected role must match the database role exactly.
    if (expectedRole && profile.role !== expectedRole) {
      await supabase.auth.signOut();
      throw new Error(
        expectedRole === 'super_admin'
          ? 'Access denied. This account does not have Super Admin privileges.'
          : 'Access denied. This account does not have Event Admin privileges.'
      );
    }

    await logAudit(profile.email, 'ADMIN_LOGIN', 'auth', profile.id, {
      email: profile.email,
      role: profile.role,
      signedInAs: expectedRole || profile.role,
    });
    return profile;
  },

  async logout() {
    if (!supabase) return;
    const { data: { session } } = await supabase.auth.getSession();
    if (session?.user?.email) {
      await logAudit(session.user.email, 'ADMIN_LOGOUT', 'auth', session.user.id);
    }
    await supabase.auth.signOut();
  },

  async resetPassword(email) {
    if (!supabase) throw new Error('The admin portal is temporarily unavailable. Please try again shortly.');
    const basePath = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '');
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}${basePath}/admin`,
    });
    if (error) throw error;
    await logAudit(email, 'PASSWORD_RESET_REQUESTED', 'auth', email, { email });
    return true;
  },

  // ── Admin Accounts Management (Super Admin only) ──
  async getAdmins() {
    if (!supabase) return [];

    const { data, error } = await supabase
      .from('admin_profiles')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) throw error;
    return data || [];
  },

  async removeAdmin(adminId) {
    if (!supabase) throw new Error('The admin portal is temporarily unavailable. Please try again shortly.');
    const curAdmin = await this.getCurrentAdmin();

    const { error } = await supabase
      .from('admin_profiles')
      .delete()
      .eq('id', adminId);
    if (error) throw error;
    await logAudit(curAdmin?.email, 'REMOVE_ADMIN', 'admin', adminId);
    return true;
  },

  // ── Dashboard Statistics ──
  async getDashboardStats() {
    if (!supabase) {
      return {
        counts: { total: 0, pending: 0, endorsed: 0, approved: 0, rejected: 0, waitlisted: 0, teams: 0, approvedTeams: 0, activeEvents: 0, ambassadors: 0, totalReferrals: 0 },
        trend: [],
        eventCapacities: [],
        recentActivity: [],
        registrationOpen: false,
      };
    }

    const [
      { data: regs },
      { data: tracks },
      { data: teams },
      { data: ambassadors },
      { data: auditLogs },
      { data: settings },
    ] = await Promise.all([
      supabase.from('registrations').select('*').is('deleted_at', null),
      supabase.from('event_tracks').select('slug, title, capacity').is('deleted_at', null),
      supabase.from('teams').select('*').is('deleted_at', null),
      supabase.from('ambassadors').select('*').is('deleted_at', null),
      supabase.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(8),
      supabase.from('site_settings').select('registration_open').eq('id', 1).maybeSingle(),
    ]);

    const regList = regs || [];
    const trackList = tracks || [];
    const teamList = teams || [];
    const ambList = ambassadors || [];

    const counts = {
      total: regList.length,
      pending: regList.filter(r => r.status === 'pending').length,
      endorsed: regList.filter(r => r.status === 'endorsed').length,
      approved: regList.filter(r => r.status === 'approved').length,
      rejected: regList.filter(r => r.status === 'rejected').length,
      waitlisted: regList.filter(r => r.status === 'waitlisted').length,
      teams: teamList.length,
      approvedTeams: teamList.filter(t => t.status === 'approved').length,
      activeEvents: trackList.length,
      ambassadors: ambList.length,
      totalReferrals: ambList.reduce((acc, a) => acc + (a.referral_count || 0), 0),
    };

    // 10-day time series registration trend
    const trend = [];
    const now = new Date();
    for (let i = 9; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      const dateStr = d.toISOString().split('T')[0];
      const count = regList.filter(r => r.created_at && r.created_at.startsWith(dateStr)).length;
      trend.push({
        date: dateStr,
        label: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
        count,
      });
    }

    // Capacity gauges — only tracks an admin has given a capacity limit to.
    const eventCapacities = trackList
      .filter((track) => track.capacity)
      .map((track) => {
        const approvedCount = regList.filter(
          (r) => r.event_slug === track.slug && r.status === 'approved'
        ).length;
        const totalRegistered = regList.filter((r) => r.event_slug === track.slug).length;
        const pct = Math.min(100, Math.round((approvedCount / track.capacity) * 100));
        return {
          id: track.slug,
          title: track.title || track.slug,
          capacity: track.capacity,
          approvedCount,
          totalRegistered,
          percentage: pct,
          isFull: approvedCount >= track.capacity,
        };
      });

    return {
      counts,
      trend,
      eventCapacities,
      recentActivity: auditLogs || [],
      registrationOpen: Boolean(settings?.registration_open),
    };
  },

  // ── Admin review queue ──
  /** Entries an ambassador endorsed that still need an admin decision. */
  async getEndorsedCount() {
    if (!supabase) return 0;
    const { data, error } = await supabase.rpc('admin_endorsed_count');
    if (error) return 0;
    return Number(data) || 0;
  },

  // ── Global registration window ──
  async getRegistrationOpen() {
    if (!supabase) return false;
    const { data, error } = await supabase
      .from('site_settings')
      .select('registration_open')
      .eq('id', 1)
      .maybeSingle();
    if (error) throw error;
    return Boolean(data?.registration_open);
  },

  async setRegistrationOpen(open) {
    if (!supabase) throw new Error('The admin portal is temporarily unavailable. Please try again shortly.');
    const admin = await this.getCurrentAdmin();
    if (!admin) throw new Error('Your admin session has expired. Please sign in again.');

    const { error } = await supabase
      .from('site_settings')
      .update({ registration_open: open, updated_at: new Date().toISOString() })
      .eq('id', 1);
    if (error) throw error;

    await logAudit(admin.email, open ? 'REGISTRATION_OPENED' : 'REGISTRATION_CLOSED', 'settings', '1', {
      registration_open: open,
    });
    return true;
  },

  // ── Registrations Management ──
  async getRegistrations({ search = '', status = 'all', eventSlug = 'all', university = 'all', entryType = 'all', page = 1, limit = 10, sortBy = 'created_at', sortOrder = 'desc', showDeleted = false } = {}) {
    if (!supabase) return { items: [], total: 0, page: 1, totalPages: 1 };

    let query = supabase.from('registrations').select('*', { count: 'exact' });

    if (!showDeleted) {
      query = query.is('deleted_at', null);
    } else {
      query = query.not('deleted_at', 'is', null);
    }

    if (status !== 'all') {
      query = query.eq('status', status);
    }

    // Public registrations are keyed by event_slug, not the legacy event_id.
    if (eventSlug !== 'all') {
      query = query.eq('event_slug', eventSlug);
    }

    // University filter — case-insensitive exact match (ilike with no wildcards)
    if (university !== 'all') {
      query = query.ilike('university', university);
    }

    // Entry type filter.
    // Always exclude non-leader team members from the main listing — they appear
    // in the detail panel. This keeps the count accurate: 1 row = 1 entry.
    if (entryType === 'solo') {
      query = query.is('team_id', null);
    } else if (entryType === 'team') {
      query = query.not('team_id', 'is', null).eq('is_leader', true);
    } else {
      // 'all' — show one row per entry: solo rows + team leader rows only
      query = query.or('team_id.is.null,is_leader.eq.true');
    }

    const searchTerm = safeFilterText(search);
    if (searchTerm) {
      // Two-stage search. A team reference (T-001) lives on the teams table, so
      // it can never match a registration row directly — resolve team ids first,
      // then include them in the registration filter.
      const teamIds = await resolveTeamIdsForSearch(searchTerm);

      // "t1", "T-1" and "T-001" should all find T-001, so the padded form is
      // searched too. Without this only the exact stored string would match.
      const referenceForms = referenceSearchPatterns(searchTerm);

      const clauses = [
        `full_name.ilike.%${searchTerm}%`,
        `user_email.ilike.%${searchTerm}%`,
        `university.ilike.%${searchTerm}%`,
        `roll_number.ilike.%${searchTerm}%`,
        `cnic.ilike.%${searchTerm}%`,
        `event_name.ilike.%${searchTerm}%`,
        `reference.ilike.%${searchTerm}%`,
      ];

      referenceForms.forEach((form) => clauses.push(`reference.ilike.%${form}%`));

      // Only team LEADERS are listed in the table, so a team match resolves to
      // its lead row rather than every member.
      if (teamIds.length > 0) {
        clauses.push(`team_id.in.(${teamIds.join(',')})`);
      }

      query = query.or(clauses.join(','));
    }

    query = query.order(sortBy, { ascending: sortOrder === 'asc' });

    const from = (page - 1) * limit;
    const to = from + limit - 1;
    query = query.range(from, to);

    const { data, count, error } = await query;
    if (error) throw error;

    return {
      items: data || [],
      total: count || 0,
      page,
      totalPages: Math.ceil((count || 0) / limit) || 1,
    };
  },

  async updateRegistrationStatus(id, newStatus, customNotes = '') {
    if (!supabase) throw new Error('The admin portal is temporarily unavailable. Please try again shortly.');
    const curAdmin = await this.getCurrentAdmin();

    // Check capacity before approving
    if (newStatus === 'approved') {
      const { data: reg } = await supabase
        .from('registrations')
        .select('event_slug, event_name, full_name, user_email')
        .eq('id', id)
        .single();

      if (reg?.event_slug) {
        const { data: track } = await supabase
          .from('event_tracks')
          .select('capacity')
          .eq('slug', reg.event_slug)
          .is('deleted_at', null)
          .maybeSingle();

        const { count: approvedCount } = await supabase
          .from('registrations')
          .select('*', { count: 'exact', head: true })
          .eq('event_slug', reg.event_slug)
          .eq('status', 'approved')
          .is('deleted_at', null);

        if (track?.capacity && (approvedCount || 0) >= track.capacity) {
          newStatus = 'waitlisted';
          customNotes = (customNotes ? `${customNotes}\n` : '') + `[Auto-waitlisted: Event reached maximum capacity (${track.capacity})]`;
        }
      }
    }

    const updates = {
      status: newStatus,
      updated_at: new Date().toISOString(),
    };
    if (customNotes) updates.notes = customNotes;

    const { data, error } = await supabase
      .from('registrations')
      .update(updates)
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;

    // Confirmation email is delivered server-side so the browser never holds
    // mail credentials. Only approved entries receive one.
    if (newStatus === 'approved') {
      await notifyDecisionOnce(id);
    }

    await logAudit(curAdmin?.email, 'UPDATE_REGISTRATION_STATUS', 'registration', id, { newStatus, notes: customNotes });
    return data;
  },

  async bulkUpdateRegistrations(ids, newStatus) {
    if (!supabase || !ids.length) return [];
    const curAdmin = await this.getCurrentAdmin();

    const { data, error } = await supabase
      .from('registrations')
      .update({ status: newStatus, updated_at: new Date().toISOString() })
      .in('id', ids)
      .select();

    if (error) throw error;
    await logAudit(curAdmin?.email, 'BULK_UPDATE_REGISTRATIONS', 'registration', 'bulk', { count: ids.length, newStatus });
    return data || [];
  },

  async softDeleteRegistration(id) {
    if (!supabase) return false;
    const curAdmin = await this.getCurrentAdmin();
    const { error } = await supabase
      .from('registrations')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', id);
    if (error) throw error;
    await logAudit(curAdmin?.email, 'SOFT_DELETE_REGISTRATION', 'registration', id);
    return true;
  },

  async restoreRegistration(id) {
    if (!supabase) return false;
    const curAdmin = await this.getCurrentAdmin();
    const { error } = await supabase
      .from('registrations')
      .update({ deleted_at: null })
      .eq('id', id);
    if (error) throw error;
    await logAudit(curAdmin?.email, 'RESTORE_REGISTRATION', 'registration', id);
    return true;
  },

  // ── Teams Management ──
  // Teams still key off the legacy events table; there is no event_slug column,
  // so the event filter was removed rather than left querying a dead join.
  async getTeams({ search = '', status = 'all', showDeleted = false } = {}) {
    if (!supabase) return [];

    // Teams are keyed by event_slug (public registrations never set event_id),
    // so the legacy events(title) join is useless here.
    let query = supabase.from('teams').select('*');

    if (!showDeleted) {
      query = query.is('deleted_at', null);
    } else {
      query = query.not('deleted_at', 'is', null);
    }

    if (status !== 'all') query = query.eq('status', status);
    const searchTerm = safeFilterText(search);
    if (searchTerm) {
      query = query.or(`leader_email.ilike.%${searchTerm}%,university.ilike.%${searchTerm}%`);
    }

    const { data: teams, error } = await query.order('created_at', { ascending: false });
    if (error) throw error;

    // Members + track titles in parallel.
    const [{ data: members }, { data: trackRows }] = await Promise.all([
      supabase
        .from('registrations')
        .select('*')
        .is('deleted_at', null)
        .not('team_id', 'is', null),
      supabase.from('event_tracks').select('slug, title').is('deleted_at', null),
    ]);

    const memberList = members || [];
    const trackTitles = new Map((trackRows || []).map((row) => [row.slug, row.title]));

    return (teams || []).map(t => {
      const tmMembers = memberList.filter(m => m.team_id === t.id);
      return {
        ...t,

        eventTitle: trackTitles.get(t.event_slug) || t.event_slug || 'Track Event',
        members: tmMembers,
        memberCount: tmMembers.length,
      };
    });
  },

  async updateTeamStatus(teamId, status, notes = '') {
    if (!supabase) throw new Error('The admin portal is temporarily unavailable. Please try again shortly.');
    const curAdmin = await this.getCurrentAdmin();

    const updates = { status, updated_at: new Date().toISOString() };
    if (notes) updates.notes = notes;

    const { data, error } = await supabase
      .from('teams')
      .update(updates)
      .eq('id', teamId)
      .select()
      .single();

    if (error) throw error;

    // Cascade team status to member registrations
    if (status === 'approved' || status === 'disqualified') {
      const regStatus = status === 'approved' ? 'approved' : 'rejected';
      await supabase
        .from('registrations')
        .update({ status: regStatus, updated_at: new Date().toISOString() })
        .eq('team_id', teamId);
    }

    await logAudit(curAdmin?.email, 'UPDATE_TEAM_STATUS', 'team', teamId, { status });
    return data;
  },

  async removeTeamMember(teamId, registrationId) {
    if (!supabase) return false;
    const curAdmin = await this.getCurrentAdmin();
    const { error } = await supabase
      .from('registrations')
      .update({ team_id: null, is_leader: false, updated_at: new Date().toISOString() })
      .eq('id', registrationId);
    if (error) throw error;
    await logAudit(curAdmin?.email, 'REMOVE_TEAM_MEMBER', 'team', teamId, { registrationId });
    return true;
  },

  async softDeleteTeam(teamId) {
    if (!supabase) return false;
    const curAdmin = await this.getCurrentAdmin();
    const { error } = await supabase
      .from('teams')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', teamId);
    if (error) throw error;
    await logAudit(curAdmin?.email, 'SOFT_DELETE_TEAM', 'team', teamId);
    return true;
  },

  // ── Public event-page tracks (src/data/tracks.js overrides) ──
  /**
   * Read only the fields that differ from the shipped defaults so the editor
   * does not store a full copy of every track on first save.
   */
  async getTrackOverrides() {
    if (!supabase) return [];
    const { data, error } = await supabase
      .from('event_tracks')
      .select('*')
      .is('deleted_at', null)
      .order('slug', { ascending: true });
    if (error) throw error;
    return data || [];
  },

  async getTrackStats() {
    if (!supabase) return [];
    const { data, error } = await supabase.rpc('admin_track_stats');
    if (error) throw error;
    return data || [];
  },

  // ── Teams (admin) ──
  /** Lightweight id → reference lookup for team rows in other screens. */
  async getTeamReferences() {
    if (!supabase) return [];
    const { data, error } = await supabase
      .from('teams')
      .select('id, reference')
      .is('deleted_at', null);
    if (error) throw error;
    return data || [];
  },

  async getTeamMembers(teamId) {
    if (!supabase || !teamId) return [];
    const { data, error } = await supabase
      .from('registrations')
      .select('*')
      .eq('team_id', teamId)
      .is('deleted_at', null)
      .order('is_leader', { ascending: false });
    if (error) throw error;
    return data || [];
  },

  async getTeamRoster() {
    if (!supabase) return [];
    const [{ data: teamRows, error: teamError }, { data: regRows }] = await Promise.all([
      supabase
        .from('teams')
        .select('*')
        .is('deleted_at', null)
        .order('created_at', { ascending: false }),
      supabase.from('registrations').select('*').is('deleted_at', null).not('team_id', 'is', null),
    ]);

    if (teamError) throw teamError;

    const members = regRows || [];
    return (teamRows || []).map((team) => {
      const roster = members.filter((m) => m.team_id === team.id);
      return {
        ...team,
        members: roster,
        leader: roster.find((m) => m.is_leader) || null,
        memberCount: roster.length,
      };
    });
  },

  /**
   * Approve, waitlist or reject an entire team. Every member registration is
   * moved with the team so counts and emails stay consistent.
   */
  async reviewTeamAsAdmin(teamId, status, notes = '') {
    if (!supabase) throw new Error('The admin portal is temporarily unavailable. Please try again shortly.');
    if (!['approved', 'rejected', 'waitlisted'].includes(status)) {
      throw new Error('Only approve, waitlist or reject is allowed here.');
    }

    const curAdmin = await this.getCurrentAdmin();

    const { data: team } = await supabase
      .from('teams')
      .select('*')
      .eq('id', teamId)
      .maybeSingle();

    if (!team) throw new Error('Team not found.');

    let finalStatus = status;
    let autoNote = '';

    // Team approval is capacity-gated exactly like a single participant.
    if (status === 'approved' && team.event_slug) {
      const { data: track } = await supabase
        .from('event_tracks')
        .select('capacity')
        .eq('slug', team.event_slug)
        .is('deleted_at', null)
        .maybeSingle();

      const { count: approvedCount } = await supabase
        .from('registrations')
        .select('*', { count: 'exact', head: true })
        .eq('event_slug', team.event_slug)
        .eq('status', 'approved')
        .is('deleted_at', null);

      const size = Number(team.member_count) || 1;

      if (track?.capacity && (approvedCount || 0) + size > track.capacity) {
        finalStatus = 'waitlisted';
        autoNote = `[Auto-waitlisted: Event reached maximum capacity (${track.capacity})]`;
      }
    }

    const updates = { status: finalStatus, updated_at: new Date().toISOString() };
    const combinedNotes = [notes, autoNote].filter(Boolean).join('\n');
    if (combinedNotes) updates.notes = combinedNotes;

    const { error } = await supabase.from('teams').update(updates).eq('id', teamId);
    if (error) throw error;

    const { data: members } = await supabase
      .from('registrations')
      .update({ status: finalStatus, updated_at: new Date().toISOString() })
      .eq('team_id', teamId)
      .is('deleted_at', null)
      .select();

    await logAudit(curAdmin?.email, 'UPDATE_TEAM_STATUS', 'team', teamId, {
      status: finalStatus,
      requestedStatus: status,
      team: team.reference || null,
      members: (members || []).length,
    });

    // Only the team lead receives the decision email — server-side delivery.
    if (finalStatus === 'approved') {
      const lead = (members || []).find((m) => m.is_leader) || (members || [])[0];
      if (lead?.id) await notifyDecisionOnce(lead.id);
    }

    return { ...team, ...updates };
  },

  /**
   * Approve, waitlist or reject an individual team member (used when a new
   * member is added to an existing team after initial team review).
   */
  async reviewTeamMemberAsAdmin(teamId, memberId, status) {
    if (!supabase) throw new Error('The admin portal is temporarily unavailable. Please try again shortly.');
    if (!['approved', 'rejected', 'waitlisted'].includes(status)) {
      throw new Error('Only approve, waitlist or reject is allowed here.');
    }

    const updated = await this.updateRegistrationStatus(memberId, status);

    const { count } = await supabase
      .from('registrations')
      .select('*', { count: 'exact', head: true })
      .eq('team_id', teamId)
      .is('deleted_at', null)
      .neq('status', 'rejected');

    await supabase
      .from('teams')
      .update({ member_count: Math.max(1, count || 1), updated_at: new Date().toISOString() })
      .eq('id', teamId);

    return updated;
  },

  /**
   * Upsert only the admin-edited fields for a track. Passing `registration_open`
   * alone is enough to pause or resume a single public event page.
   */
  async saveTrackOverride(slug, values) {
    if (!supabase) throw new Error('The admin portal is temporarily unavailable. Please try again shortly.');
    if (!slug) throw new Error('A track slug is required.');

    const curAdmin = await this.getCurrentAdmin();

    const payload = {
      slug,
      ...values,
      deleted_at: null,
      updated_at: new Date().toISOString(),
    };

    // Empty strings from cleared text inputs should fall back to the static
    // defaults, so store null instead of an empty override.
    Object.keys(payload).forEach((key) => {
      if (typeof payload[key] === 'string' && payload[key].trim() === '') payload[key] = null;
    });

    const { data, error } = await supabase
      .from('event_tracks')
      .upsert(payload, { onConflict: 'slug' })
      .select()
      .single();

    if (error) throw error;

    await logAudit(curAdmin?.email, 'SAVE_TRACK_OVERRIDE', 'event_track', slug, {
      title: data?.title || null,
      registration_open: data?.registration_open,
      capacity: data?.capacity ?? null,
    });
    return data;
  },

  async resetTrackOverride(slug) {
    if (!supabase) return false;
    const curAdmin = await this.getCurrentAdmin();
    const { error } = await supabase
      .from('event_tracks')
      .update({ deleted_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq('slug', slug);
    if (error) throw error;
    await logAudit(curAdmin?.email, 'RESET_TRACK_OVERRIDE', 'event_track', slug);
    return true;
  },

  /**
   * Open or close every public event page in a single statement. Tracks without
   * a row yet get one created, so the bulk action applies to all 18.
   */
  async setAllTracksRegistrationOpen(slugs, isOpen) {
    if (!supabase) throw new Error('The admin portal is temporarily unavailable. Please try again shortly.');
    if (!Array.isArray(slugs) || slugs.length === 0) {
      throw new Error('No event tracks were found to update.');
    }

    const curAdmin = await this.getCurrentAdmin();
    const now = new Date().toISOString();

    const rows = slugs.map((slug) => ({
      slug,
      registration_open: Boolean(isOpen),
      updated_at: now,
    }));

    const { data, error } = await supabase
      .from('event_tracks')
      .upsert(rows, { onConflict: 'slug' })
      .select();

    if (error) throw error;

    await logAudit(
      curAdmin?.email,
      isOpen ? 'OPEN_ALL_TRACKS' : 'CLOSE_ALL_TRACKS',
      'event_track',
      'all',
      { registration_open: Boolean(isOpen), count: rows.length }
    );
    return data || [];
  },
  // ── Ambassadors Management ──
  async getAmbassadors({ status = 'all', search = '', showDeleted = false } = {}) {
    if (!supabase) return [];
    let query = supabase.from('ambassadors').select('*');

    if (!showDeleted) query = query.is('deleted_at', null);
    else query = query.not('deleted_at', 'is', null);

    if (status !== 'all') query = query.eq('status', status);
    const searchTerm = safeFilterText(search);
    if (searchTerm) {
      query = query.or(`full_name.ilike.%${searchTerm}%,email.ilike.%${searchTerm}%,university.ilike.%${searchTerm}%,cnic.ilike.%${searchTerm}%,referral_code.ilike.%${searchTerm}%`);
    }

    const { data: ambassadors, error } = await query.order('referral_count', { ascending: false });
    if (error) throw error;

    // Dynamically calculate referral count from verified registrations
    const { data: regs } = await supabase
      .from('registrations')
      .select('referral_code')
      .is('deleted_at', null)
      .not('referral_code', 'is', null);

    const regList = regs || [];

    return (ambassadors || []).map(a => {
      const actualCount = regList.filter(
        r => r.referral_code && r.referral_code.toUpperCase() === a.referral_code.toUpperCase()
      ).length;
      return {
        ...a,
        referral_count: Math.max(a.referral_count || 0, actualCount),
      };
    });
  },

  async updateAmbassadorStatus(id, status) {
    if (!supabase) return null;
    if (!['approved', 'rejected'].includes(status)) {
      throw new Error('Only approval or rejection is allowed from this action.');
    }

    const curAdmin = await this.getCurrentAdmin();
    const { data: current } = await supabase
      .from('ambassadors')
      .select('status, signup_completed_at, full_name, email')
      .eq('id', id)
      .maybeSingle();

    if (!current) throw new Error('Ambassador account not found.');
    if (!current.signup_completed_at) {
      throw new Error('This ambassador has not created an account yet. Only completed accounts can be reviewed.');
    }

    const { data, error } = await supabase
      .from('ambassadors')
      .update({
        status,
        reviewed_at: new Date().toISOString(),
        reviewed_by: curAdmin?.email || 'admin@cite.org',
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;

    await logAudit(curAdmin?.email, 'UPDATE_AMBASSADOR_STATUS', 'ambassador', id, {
      previousStatus: current.status,
      status,
      email: current.email,
    });
    return data;
  },

  async inviteAmbassador(email) {
    if (!supabase) throw new Error('The admin portal is temporarily unavailable.');
    const accessToken = await getAdminAccessToken();
    if (!accessToken) throw new Error('Your admin session has expired. Please sign in again.');

    return apiFetch('/api/ambassadors/invite', {
      method: 'POST',
      accessToken,
      body: JSON.stringify({ email }),
    });
  },

  async deleteAmbassadorAccount(id) {
    if (!supabase) throw new Error('The admin portal is temporarily unavailable.');
    const accessToken = await getAdminAccessToken();
    if (!accessToken) throw new Error('Your admin session has expired. Please sign in again.');

    return apiFetch(`/api/ambassadors/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      accessToken,
    });
  },

  // ── Communication & Announcements ──
  async previewRecipientCount(targetGroup, eventSlug = 'all') {
    if (!supabase) return 0;
    let query = supabase.from('registrations').select('*', { count: 'exact', head: true }).is('deleted_at', null);

    if (targetGroup === 'approved') query = query.eq('status', 'approved');
    else if (targetGroup === 'endorsed') query = query.eq('status', 'endorsed');
    else if (targetGroup === 'pending') query = query.eq('status', 'pending');
    else if (targetGroup === 'waitlisted') query = query.eq('status', 'waitlisted');
    else if (targetGroup === 'leaders') query = query.eq('is_leader', true);
    else if (targetGroup === 'ambassadors') {
      const { count } = await supabase.from('ambassadors').select('*', { count: 'exact', head: true }).is('deleted_at', null).eq('status', 'approved');
      return count || 0;
    }

    if (targetGroup === 'event' && eventSlug !== 'all') {
      query = query.eq('event_slug', eventSlug);
    }

    const { count, error } = await query;
    if (error) return 0;
    return count || 0;
  },

  async getRecipientEmails(targetGroup, eventSlug = 'all') {
    if (!supabase) return [];
    let query = supabase.from('registrations').select('user_email').is('deleted_at', null);

    if (targetGroup === 'approved') query = query.eq('status', 'approved');
    else if (targetGroup === 'pending') query = query.eq('status', 'pending');
    else if (targetGroup === 'waitlisted') query = query.eq('status', 'waitlisted');
    else if (targetGroup === 'leaders') query = query.eq('is_leader', true);
    else if (targetGroup === 'ambassadors') {
      const { data } = await supabase.from('ambassadors').select('email').is('deleted_at', null).eq('status', 'approved');
      return (data || []).map(a => a.email).filter(Boolean);
    }

    if (targetGroup === 'event' && eventSlug !== 'all') {
      query = query.eq('event_slug', eventSlug);
    }

    const { data } = await query;
    return (data || []).map(r => r.user_email).filter(Boolean);
  },

  async sendAnnouncement({ subject, body, targetGroup, eventSlug = 'all', isTest = false, testRecipient = '' }) {
    if (!supabase) throw new Error('The admin portal is temporarily unavailable. Please try again shortly.');
    const curAdmin = await this.getCurrentAdmin();
    const accessToken = await getAdminAccessToken();
    if (!accessToken) throw new Error('Your admin session has expired. Please sign in again.');
    const count = isTest ? 1 : await this.previewRecipientCount(targetGroup, eventSlug);

    const announcement = {
      subject,
      body,
      target_group: isTest ? `Test (${testRecipient})` : targetGroup,
      recipient_count: count,
      sent_by: curAdmin?.email || 'admin@cite.org',
      is_test: isTest,
      test_recipient: testRecipient || null,
    };

    const { data, error } = await supabase
      .from('announcements')
      .insert([announcement])
      .select()
      .single();

    if (error) throw error;

    // Deliver through the backend email service.
    let emailsSent = 0;
    let emailError = null;

    if (isTest && testRecipient) {
      try {
        await sendBroadcastEmail({
          to: testRecipient.trim(),
          subject,
          body,
          accessToken,
        });
        emailsSent = 1;
      } catch (deliveryErr) {
        console.error('[Test Email Delivery Error]:', deliveryErr);
        throw deliveryErr;
      }
    } else if (!isTest) {
      const emailList = await this.getRecipientEmails(targetGroup, eventSlug);
      if (emailList.length > 0) {
        for (const recipient of emailList) {
          try {
            await sendBroadcastEmail({
              to: recipient,
              subject,
              body,
              accessToken,
            });
            emailsSent++;
          } catch (err) {
            console.warn(`Failed to dispatch email to ${recipient}:`, err);
            emailError = err.message;
          }
        }
      }
    }

    await logAudit(curAdmin?.email, isTest ? 'SEND_TEST_EMAIL' : 'SEND_ANNOUNCEMENT', 'announcement', data?.id, {
      subject,
      recipient_count: count,
      emails_sent: emailsSent,
      email_error: emailError,
    });
    return data;
  },

  async getAnnouncements() {
    if (!supabase) return [];
    const { data, error } = await supabase
      .from('announcements')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw error;
    return data || [];
  },

  // ── Safety & Audit Logs ──
  async getAuditLogs({ limit = 100, entityType = 'all' } = {}) {
    if (!supabase) return [];
    let query = supabase.from('audit_logs').select('*');
    if (entityType !== 'all') query = query.eq('entity_type', entityType);
    const { data, error } = await query.order('created_at', { ascending: false }).limit(limit);
    if (error) throw error;
    return data || [];
  },

  async getTrashItems() {
    if (!supabase) return [];
    const [
      { data: regs },
      { data: teams },
    ] = await Promise.all([
      supabase.from('registrations').select('*').not('deleted_at', 'is', null),
      supabase.from('teams').select('*').not('deleted_at', 'is', null),
    ]);

    const deletedRegs = (regs || []).map(r => ({ ...r, item_type: 'registration', title: `${r.full_name} (${r.user_email})` }));
    const deletedTeams = (teams || []).map(t => ({ ...t, item_type: 'team', title: `Team ${t.reference || 'unknown'}` }));

    return [...deletedRegs, ...deletedTeams];
  },

  async restoreItem(itemType, id) {
    if (!supabase) return false;
    const curAdmin = await this.getCurrentAdmin();
    const table = itemType === 'registration' ? 'registrations' : 'teams';
    const { error } = await supabase
      .from(table)
      .update({ deleted_at: null })
      .eq('id', id);
    if (error) throw error;
    await logAudit(curAdmin?.email, 'RESTORE_ITEM', itemType, id);
    return true;
  },
};
