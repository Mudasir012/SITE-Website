import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Award,
  Building2,
  Car,
  CheckCircle2,
  CreditCard,
  Loader2,
  Mail,
  Minus,
  Phone,
  Plus,
  Trash2,
  User,
  Users,
} from 'lucide-react';
import { publicService } from '../lib/supabase.js';
import PagePanel from './PagePanel.jsx';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const EMPTY_PERSON = { fullName: '', email: '', phone: '', cnic: '' };
const EMPTY_FORM = {
  mode: 'solo',
  university: '',
  referralCode: '',
  ...EMPTY_PERSON,
};
const EMPTY_VEHICLE = {
  model: '',
  registrationNumber: '',
  category: 'Car',
  color: '',
  year: '',
  modifications: '',
};

const formatCnic = (value) => {
  const digits = String(value || '').replace(/\D/g, '').slice(0, 13);
  if (digits.length <= 5) return digits;
  if (digits.length <= 12) return `${digits.slice(0, 5)}-${digits.slice(5)}`;
  return `${digits.slice(0, 5)}-${digits.slice(5, 12)}-${digits.slice(12)}`;
};

const formatPhone = (value) => {
  let digits = String(value || '').replace(/\D/g, '');
  if (digits.startsWith('0092')) digits = `0${digits.slice(4)}`;
  else if (digits.startsWith('92')) digits = `0${digits.slice(2)}`;
  digits = digits.slice(0, 11);
  if (digits.length <= 4) return digits;
  return `${digits.slice(0, 4)}-${digits.slice(4)}`;
};

const digitsOnly = (value) => String(value || '').replace(/\D/g, '');

const validatePerson = (person, label) => {
  const errors = {};
  const name = String(person.fullName || '').trim();

  if (name.length < 3) errors.fullName = `${label}: enter a full name.`;
  else if (/\d/.test(name)) errors.fullName = `${label}: name cannot contain numbers.`;

  if (!EMAIL_RE.test(String(person.email || '').trim())) {
    errors.email = `${label}: enter a valid email address.`;
  }
  if (String(person.cnic || '').replace(/\D/g, '').length !== 13) {
    errors.cnic = `${label}: CNIC must be 13 digits.`;
  }
  if (!/^03\d{9}$/.test(String(person.phone || '').replace(/\D/g, ''))) {
    errors.phone = `${label}: enter a valid mobile number (03XX-XXXXXXX).`;
  }
  return errors;
};

const inputClass = (hasError) =>
  `w-full border bg-arcade-ink px-3.5 py-3 font-display text-sm text-arcade-bone placeholder:text-arcade-mute/60 transition-colors focus:outline-none ${
    hasError
      ? 'border-red-500/70 focus:border-red-400'
      : 'border-white/15 focus:border-arcade-lime'
  }`;

function Field({ id, label, icon: Icon, error, hint, required, children }) {
  return (
    <div className="min-w-0">
      <label
        htmlFor={id}
        className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.18em] text-arcade-mute"
      >
        {Icon && <Icon className="h-3 w-3 text-arcade-lime" aria-hidden="true" />}
        {label}
        {required && <span className="text-arcade-lime">*</span>}
      </label>
      <div className="mt-2">{children}</div>
      {error ? (
        <p className="mt-1.5 flex items-start gap-1 text-[11px] font-semibold text-red-400">
          <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1.5 text-[11px] leading-relaxed text-arcade-mute">{hint}</p>
      ) : null}
    </div>
  );
}

function SummaryRow({ label, value, mono = false }) {
  return (
    <div className="flex items-start justify-between gap-4 py-3">
      <dt className="shrink-0 text-[10px] font-bold uppercase tracking-[0.18em] text-arcade-mute">{label}</dt>
      <dd
        className={`min-w-0 break-words text-right text-sm font-semibold text-arcade-bone ${
          mono ? 'font-mono text-xs tracking-[0.08em]' : ''
        }`}
      >
        {value}
      </dd>
    </div>
  );
}

/**
 * In-page registration form. Renders inside the event page instead of a modal,
 * so long team forms scroll naturally and the browser back action is real.
 */
export default function RegistrationPanel({ event, onBack }) {
  const formRef = useRef(null);

  const [form, setForm] = useState(EMPTY_FORM);
  const [members, setMembers] = useState([]);
  const [errors, setErrors] = useState({});
  const [status, setStatus] = useState('idle');
  const [serverError, setServerError] = useState('');
  const [reference, setReference] = useState('');
  const [ambassadors, setAmbassadors] = useState([]);
  const [institutions, setInstitutions] = useState([]);
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [vehicle, setVehicle] = useState(EMPTY_VEHICLE);

  const isTrackA = event?.code === 'A';
  const accentText = isTrackA ? 'text-arcade-violet' : 'text-arcade-limeHot';

  const maxMembers = Number(event?.maxTeamSize) || 4;
  const minMembers = Number(event?.minTeamSize) || 1;
  const isVehicleEntry = Boolean(event?.vehicleEntry) || event?.slug === 'auto-show';
  const isTeam = form.mode === 'team';
  const totalPeople = 1 + members.length;

  // The backend returns a readable reference (T-001 for teams, P-001 for solo).
  const displayReference = useMemo(() => String(reference || '').trim(), [reference]);

  const selectedAmbassador = useMemo(
    () => ambassadors.find((a) => a.referral_code === form.referralCode) || null,
    [ambassadors, form.referralCode]
  );

  // An ambassador belongs to exactly one institution, so only that campus's
  // ambassadors are offered. No fallback to the full list: choosing an
  // ambassador from another university would break both the admin's
  // institution filter and the ambassador's scoped review.
  const availableAmbassadors = useMemo(() => {
    if (!form.university) return [];
    const key = form.university.trim().toLowerCase();
    return ambassadors.filter(
      (a) => String(a.university || '').trim().toLowerCase() === key
    );
  }, [ambassadors, form.university]);

  useEffect(() => {
    let cancelled = false;
    setOptionsLoading(true);

    Promise.all([
      publicService.getAmbassadors().catch(() => []),
      publicService.getInstitutions().catch(() => []),
    ])
      .then(([ambassadorList, institutionList]) => {
        if (cancelled) return;
        setAmbassadors(ambassadorList);
        setInstitutions(institutionList);
      })
      .catch((err) => console.warn('Could not load registration options:', err))
      .finally(() => {
        if (!cancelled) setOptionsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const clearFieldError = (key) =>
    setErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev));

  const updateField = (key) => (e) => {
    const value = e.target.value;
    setForm((prev) => {
      const next = { ...prev, [key]: value };
      if (key === 'university' && prev.university !== value) next.referralCode = '';
      return next;
    });
    clearFieldError(key);
  };

  const updateFormattedField = (key, formatter) => (e) => {
    setForm((prev) => ({ ...prev, [key]: formatter(e.target.value) }));
    clearFieldError(key);
  };

  const updateVehicle = (key) => (e) => {
    setVehicle((prev) => ({ ...prev, [key]: e.target.value }));
    if (key === 'model') clearFieldError('vehicleModel');
    if (key === 'registrationNumber') clearFieldError('vehicleRegistration');
  };

  const setMode = (mode) => {
    setForm((prev) => ({ ...prev, mode }));
    setErrors({});
    if (mode === 'solo') setMembers([]);
  };

  const addMember = () => {
    if (totalPeople >= maxMembers) return;
    setMembers((prev) => [...prev, { ...EMPTY_PERSON }]);
  };

  const removeMember = (index) =>
    setMembers((prev) => prev.filter((_, i) => i !== index));

  const updateMember = (index, key, value) => {
    setMembers((prev) =>
      prev.map((member, i) => (i === index ? { ...member, [key]: value } : member))
    );
    clearFieldError(`member-${index}-${key}`);
  };

  const validateAll = () => {
    const nextErrors = {};
    Object.assign(nextErrors, validatePerson(form, isTeam ? 'Team lead' : 'Your details'));

    if (!form.university.trim()) nextErrors.university = 'Select your institution.';
    if (!form.referralCode) nextErrors.referralCode = 'Select your ambassador.';

    if (isVehicleEntry) {
      if (!vehicle.model.trim()) nextErrors.vehicleModel = 'Enter the vehicle model.';
      if (!vehicle.registrationNumber.trim()) {
        nextErrors.vehicleRegistration = 'Enter the vehicle registration number.';
      }
    }

    if (isTeam) {
      if (totalPeople < minMembers) {
        nextErrors.members = `This event needs at least ${minMembers} people including the lead.`;
      }
      members.forEach((member, index) => {
        const personErrors = validatePerson(member, `Member ${index + 2}`);
        Object.keys(personErrors).forEach((key) => {
          nextErrors[`member-${index}-${key}`] = personErrors[key];
        });
      });

      const emails = [form.email, ...members.map((m) => m.email)]
        .map((email) => String(email || '').trim().toLowerCase())
        .filter(Boolean);
      if (new Set(emails).size !== emails.length) {
        nextErrors.members = 'Each team member must have a different email address.';
      }
    }

    return nextErrors;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (status === 'submitting') return;

    const nextErrors = validateAll();
    setErrors(nextErrors);

    if (Object.keys(nextErrors).length > 0) {
      const firstKey = Object.keys(nextErrors)[0];
      document.getElementById(`reg-${firstKey}`)?.focus();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    setStatus('submitting');
    setServerError('');

    try {
      if (isTeam) {
        const result = await publicService.registerTeamForEvent({
          university: form.university.trim(),
          referralCode: form.referralCode || null,
          eventSlug: event.slug,
          eventName: event.name,
          lead: {
            fullName: form.fullName.trim(),
            email: form.email.trim(),
            phone: digitsOnly(form.phone),
            cnic: digitsOnly(form.cnic),
          },
          members: members.map((member) => ({
            fullName: member.fullName.trim(),
            email: member.email.trim(),
            phone: digitsOnly(member.phone),
            cnic: digitsOnly(member.cnic),
          })),
        });
        setReference(result?.reference || result?.team_id || '');
      } else {
        const id = await publicService.registerForEvent({
          fullName: form.fullName.trim(),
          email: form.email.trim(),
          phone: digitsOnly(form.phone),
          cnic: digitsOnly(form.cnic),
          university: form.university.trim(),
          referralCode: form.referralCode || null,
          eventSlug: event.slug,
          eventName: event.name,
          vehicleDetails: isVehicleEntry
            ? {
                model: vehicle.model.trim(),
                registrationNumber: vehicle.registrationNumber.trim().toUpperCase(),
                category: vehicle.category,
                color: vehicle.color.trim(),
                year: vehicle.year.trim(),
                modifications: vehicle.modifications.trim(),
              }
            : null,
        });
        setReference(id || '');
      }

      setStatus('success');
      window.scrollTo({ top: 0, behavior: 'auto' });
    } catch (err) {
      console.error('Registration failed:', err);
      const message = String(err?.message || '');
      setStatus('idle');

      if (/could not find the function|schema cache|does not exist|permission denied/i.test(message)) {
        setServerError(
          'Online registration is being set up right now. Please try again shortly or email cite@cuiatd.edu.pk.'
        );
      } else if (/already registered|at most|at least|select|valid|required|missing/i.test(message)) {
        setServerError(message);
      } else {
        setServerError('We could not submit your registration. Please check your connection and try again.');
      }

      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const breadcrumb = [
    { label: 'Events', onClick: onBack },
    { label: event?.name || 'Event' },
    { label: 'Register' },
  ];

  if (status === 'success') {
    return (
      <PagePanel
        tone="dark"
        onBack={onBack}
        backLabel={`Back to ${event?.name || 'event'}`}
        breadcrumb={breadcrumb}
        meta="Registration received"
        title={isTeam ? displayReference || form.fullName : form.fullName}
        subtitle={
          isTeam
            ? `Your team entry is registered for ${event?.name}. Keep the reference above — every member is listed below.`
            : `You are on the list for ${event?.name}.`
        }
      >
        <div className="mx-auto max-w-2xl">
          <div className="flex items-start gap-3 border border-arcade-lime/40 bg-arcade-lime/10 p-4">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-arcade-lime" aria-hidden="true" />
            <p className="text-sm leading-relaxed text-arcade-bone/85">
              {selectedAmbassador ? (
                <>
                  <strong className="text-arcade-bone">{selectedAmbassador.full_name}</strong> will
                  review your entry first. The CITE committee then confirms your{' '}
                  {isTeam ? 'seats' : 'seat'}.{' '}
                </>
              ) : (
                <>Your entry is queued for review. </>
              )}
              We will email <span className="text-arcade-bone">{form.email.trim()}</span>
              {isTeam ? ' — the team lead is the point of contact.' : '.'}
            </p>
          </div>

          <dl className="mt-6 divide-y divide-white/10 border-y border-white/10">
            {displayReference && (
              <SummaryRow
                label={isTeam ? 'Team reference' : 'Reference'}
                value={displayReference}
                mono
              />
            )}
            <SummaryRow label="Event" value={event?.name} />
            <SummaryRow label="Entry type" value={isTeam ? 'Team' : 'Solo'} />
            {isTeam && (
              <SummaryRow label="Members" value={`${totalPeople} of max ${maxMembers}`} />
            )}
            <SummaryRow label="Institution" value={form.university} />
            {isVehicleEntry && (
              <SummaryRow
                label="Vehicle"
                value={[vehicle.model, vehicle.registrationNumber].filter(Boolean).join(' · ')}
              />
            )}
            <SummaryRow label="Status" value="Pending review" />
            {selectedAmbassador && (
              <SummaryRow label="Ambassador" value={selectedAmbassador.full_name} />
            )}
          </dl>

          {isTeam && (
            <div className="mt-6">
              <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-arcade-mute">
                Team roster
              </p>
              <ul className="mt-3 divide-y divide-white/10 border-y border-white/10">
                {[{ ...form, isLeader: true }, ...members].map((person, index) => (
                  <li key={index} className="flex flex-wrap items-center justify-between gap-2 py-3">
                    <span className="min-w-0 text-sm font-semibold text-arcade-bone">
                      {person.fullName}
                      {person.isLeader && (
                        <span className="ml-2 border border-arcade-lime/50 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.12em] text-arcade-lime">
                          Lead
                        </span>
                      )}
                    </span>
                    <span className="min-w-0 break-all font-mono text-[11px] text-arcade-mute">{person.email}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-8 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-2 bg-arcade-lime px-5 py-3.5 text-[11px] font-bold uppercase tracking-[0.18em] text-arcade-ink transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-arcade-bone focus-visible:ring-offset-2 focus-visible:ring-offset-arcade-ink"
            >
              Back to event
              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </PagePanel>
    );
  }

  return (
    <div ref={formRef}>
      <PagePanel
        tone="dark"
        onBack={onBack}
        backLabel={`Back to ${event?.name || 'event'}`}
        breadcrumb={breadcrumb}
        meta={`${event?.eventCode || ''} · ${event?.category || 'CITE 2026'}${
          maxMembers > 1 ? ` · up to ${maxMembers} members` : ' · solo event'
        }`}
        title={event?.name}
        subtitle="Enter your details to reserve a spot. Fields marked * are required."
      >
        <form onSubmit={handleSubmit} noValidate className="max-w-3xl">
          {serverError && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-2 border border-red-500/40 bg-red-500/10 px-3.5 py-3 text-xs font-semibold leading-relaxed text-red-300"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{serverError}</span>
            </div>
          )}

          {/* Solo / Team */}
          <fieldset>
            <legend className="text-[10px] font-bold uppercase tracking-[0.18em] text-arcade-mute">
              I am registering as
            </legend>
            <div className="mt-2 grid grid-cols-2 gap-px border border-white/15 bg-white/15">
              {[
                { value: 'solo', label: 'Solo', icon: User, note: 'Just me' },
                {
                  value: 'team',
                  label: 'Team',
                  icon: Users,
                  note: maxMembers > 1 ? `Up to ${maxMembers}` : 'Not available',
                },
              ].map(({ value, label, icon: Icon, note }) => {
                const disabled = value === 'team' && maxMembers <= 1;
                const active = form.mode === value;
                return (
                  <button
                    key={value}
                    type="button"
                    disabled={disabled}
                    onClick={() => setMode(value)}
                    aria-pressed={active}
                    className={`flex flex-col items-start gap-1 px-4 py-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-arcade-lime ${
                      active
                        ? 'bg-arcade-lime text-arcade-ink'
                        : 'bg-arcade-ink text-arcade-bone hover:bg-white/5'
                    } ${disabled ? 'cursor-not-allowed opacity-40' : ''}`}
                  >
                    <span className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em]">
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      {label}
                    </span>
                    <span
                      className={`text-[10px] font-semibold uppercase tracking-[0.12em] ${
                        active ? 'text-arcade-ink/70' : 'text-arcade-mute'
                      }`}
                    >
                      {note}
                    </span>
                  </button>
                );
              })}
            </div>
          </fieldset>

          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <div className="min-w-0 sm:col-span-2">
              <Field
                id="reg-university"
                label="Institution"
                icon={Building2}
                required
                error={errors.university}
                hint={
                  institutions.length === 0 && !optionsLoading
                    ? 'No institutions are listed yet — an approved ambassador adds one automatically.'
                    : 'Only institutions with an approved campus ambassador are listed.'
                }
              >
                <select
                  id="reg-university"
                  value={form.university}
                  onChange={updateField('university')}
                  disabled={optionsLoading}
                  style={{ colorScheme: 'dark' }}
                  aria-invalid={Boolean(errors.university)}
                  className={inputClass(Boolean(errors.university))}
                >
                  <option value="">
                    {optionsLoading ? 'Loading institutions…' : 'Select your institution'}
                  </option>
                  {institutions.map((university) => (
                    <option key={university} value={university}>
                      {university}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          </div>

          {/* Lead / solo */}
          <div className="mt-6 border-t border-white/10 pt-5">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-arcade-lime">
              {isTeam ? 'Team lead details' : 'Your details'}
            </p>

            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Field id="reg-fullName" label="Full name" icon={User} required error={errors.fullName}>
                  <input
                    id="reg-fullName"
                    type="text"
                    autoComplete="name"
                    value={form.fullName}
                    onChange={updateField('fullName')}
                    placeholder="e.g. Ayesha Khan"
                    aria-invalid={Boolean(errors.fullName)}
                    className={inputClass(Boolean(errors.fullName))}
                  />
                </Field>
              </div>
              <div className="sm:col-span-2">
                <Field id="reg-email" label="Email address" icon={Mail} required error={errors.email}>
                  <input
                    id="reg-email"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    value={form.email}
                    onChange={updateField('email')}
                    placeholder="you@example.com"
                    aria-invalid={Boolean(errors.email)}
                    className={inputClass(Boolean(errors.email))}
                  />
                </Field>
              </div>
              <Field id="reg-cnic" label="CNIC number" icon={CreditCard} required error={errors.cnic}>
                <input
                  id="reg-cnic"
                  type="text"
                  inputMode="numeric"
                  value={form.cnic}
                  onChange={updateFormattedField('cnic', formatCnic)}
                  placeholder="12345-1234567-1"
                  maxLength={15}
                  aria-invalid={Boolean(errors.cnic)}
                  className={`${inputClass(Boolean(errors.cnic))} font-mono tabular-nums`}
                />
              </Field>
              <Field id="reg-phone" label="Contact number" icon={Phone} required error={errors.phone}>
                <input
                  id="reg-phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  value={form.phone}
                  onChange={updateFormattedField('phone', formatPhone)}
                  placeholder="0300-1234567"
                  maxLength={12}
                  aria-invalid={Boolean(errors.phone)}
                  className={`${inputClass(Boolean(errors.phone))} font-mono tabular-nums`}
                />
              </Field>
            </div>
          </div>

          {/* Vehicle details (Auto Show) */}
          {isVehicleEntry && (
            <div className="mt-6 border-t border-white/10 pt-5">
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-arcade-lime">
                Vehicle details
              </p>
              <p className="mt-2 text-[11px] leading-relaxed text-arcade-mute">
                One exhibitor, one vehicle. Cars and bikes are both welcome.
              </p>

              <div className="mt-3 grid gap-4 sm:grid-cols-2">
                <Field
                  id="reg-vehicle-model"
                  label="Vehicle model"
                  icon={Car}
                  required
                  error={errors.vehicleModel}
                >
                  <input
                    id="reg-vehicle-model"
                    type="text"
                    value={vehicle.model}
                    onChange={updateVehicle('model')}
                    placeholder="e.g. Toyota Supra MK4"
                    aria-invalid={Boolean(errors.vehicleModel)}
                    className={inputClass(Boolean(errors.vehicleModel))}
                  />
                </Field>

                <Field
                  id="reg-vehicle-registration"
                  label="Registration number"
                  required
                  error={errors.vehicleRegistration}
                >
                  <input
                    id="reg-vehicle-registration"
                    type="text"
                    value={vehicle.registrationNumber}
                    onChange={updateVehicle('registrationNumber')}
                    placeholder="e.g. ABC-1234"
                    aria-invalid={Boolean(errors.vehicleRegistration)}
                    className={`${inputClass(Boolean(errors.vehicleRegistration))} font-mono uppercase`}
                  />
                </Field>

                <Field id="reg-vehicle-category" label="Vehicle type">
                  <select
                    id="reg-vehicle-category"
                    value={vehicle.category}
                    onChange={updateVehicle('category')}
                    style={{ colorScheme: 'dark' }}
                    className={inputClass(false)}
                  >
                    <option value="Car">Car</option>
                    <option value="Bike">Bike</option>
                    <option value="Other">Other</option>
                  </select>
                </Field>

                <Field id="reg-vehicle-color" label="Colour">
                  <input
                    id="reg-vehicle-color"
                    type="text"
                    value={vehicle.color}
                    onChange={updateVehicle('color')}
                    placeholder="e.g. Midnight blue"
                    className={inputClass(false)}
                  />
                </Field>

                <Field id="reg-vehicle-year" label="Model year">
                  <input
                    id="reg-vehicle-year"
                    type="text"
                    inputMode="numeric"
                    value={vehicle.year}
                    onChange={updateVehicle('year')}
                    placeholder="e.g. 1998"
                    maxLength={4}
                    className={`${inputClass(false)} font-mono tabular-nums`}
                  />
                </Field>

                <div className="sm:col-span-2">
                  <Field id="reg-vehicle-modifications" label="Modifications / notable details">
                    <textarea
                      id="reg-vehicle-modifications"
                      rows={3}
                      value={vehicle.modifications}
                      onChange={updateVehicle('modifications')}
                      placeholder="Engine, exhaust, body kit, audio, awards…"
                      className={inputClass(false)}
                    />
                  </Field>
                </div>
              </div>
            </div>
          )}

          {/* Members */}
          {isTeam && (
            <div className="mt-6 border-t border-white/10 pt-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-arcade-lime">
                  Team members
                </p>
                <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-arcade-mute">
                  {totalPeople} / {maxMembers} people
                  {minMembers > 1 ? ` · min ${minMembers}` : ''}
                </span>
              </div>

              {errors.members && (
                <p className="mt-2 flex items-start gap-1 text-[11px] font-semibold text-red-400">
                  <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
                  {errors.members}
                </p>
              )}

              <p className="mt-2 text-[11px] leading-relaxed text-arcade-mute">
                You are the team lead. Add everyone else here — the lead receives the result email.
              </p>

              <div className="mt-4 space-y-4">
                {members.map((member, index) => {
                  const label = `Member ${index + 2}`;
                  return (
                    <div key={index} className="border border-white/12 bg-arcade-ink/60 p-4">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-arcade-bone">
                          {label}
                        </span>
                        <button
                          type="button"
                          onClick={() => removeMember(index)}
                          className="inline-flex items-center gap-1 border border-white/15 px-2 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-arcade-mute transition-colors hover:border-red-400/60 hover:text-red-300"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                          Remove
                        </button>
                      </div>

                      <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        <div className="sm:col-span-2">
                          <input
                            id={`reg-member-${index}-fullName`}
                            type="text"
                            value={member.fullName}
                            onChange={(e) => updateMember(index, 'fullName', e.target.value)}
                            placeholder="Full name"
                            aria-label={`${label} full name`}
                            className={inputClass(Boolean(errors[`member-${index}-fullName`]))}
                          />
                          {errors[`member-${index}-fullName`] && (
                            <p className="mt-1 text-[11px] font-semibold text-red-400">
                              {errors[`member-${index}-fullName`]}
                            </p>
                          )}
                        </div>
                        <div className="sm:col-span-2">
                          <input
                            id={`reg-member-${index}-email`}
                            type="email"
                            value={member.email}
                            onChange={(e) => updateMember(index, 'email', e.target.value)}
                            placeholder="Email address"
                            aria-label={`${label} email`}
                            className={inputClass(Boolean(errors[`member-${index}-email`]))}
                          />
                          {errors[`member-${index}-email`] && (
                            <p className="mt-1 text-[11px] font-semibold text-red-400">
                              {errors[`member-${index}-email`]}
                            </p>
                          )}
                        </div>
                        <div>
                          <input
                            id={`reg-member-${index}-cnic`}
                            type="text"
                            inputMode="numeric"
                            value={member.cnic}
                            onChange={(e) => updateMember(index, 'cnic', formatCnic(e.target.value))}
                            placeholder="CNIC 12345-1234567-1"
                            maxLength={15}
                            aria-label={`${label} CNIC`}
                            className={`${inputClass(Boolean(errors[`member-${index}-cnic`]))} font-mono tabular-nums`}
                          />
                          {errors[`member-${index}-cnic`] && (
                            <p className="mt-1 text-[11px] font-semibold text-red-400">
                              {errors[`member-${index}-cnic`]}
                            </p>
                          )}
                        </div>
                        <div>
                          <input
                            id={`reg-member-${index}-phone`}
                            type="tel"
                            inputMode="tel"
                            value={member.phone}
                            onChange={(e) => updateMember(index, 'phone', formatPhone(e.target.value))}
                            placeholder="0300-1234567"
                            maxLength={12}
                            aria-label={`${label} phone`}
                            className={`${inputClass(Boolean(errors[`member-${index}-phone`]))} font-mono tabular-nums`}
                          />
                          {errors[`member-${index}-phone`] && (
                            <p className="mt-1 text-[11px] font-semibold text-red-400">
                              {errors[`member-${index}-phone`]}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={addMember}
                disabled={totalPeople >= maxMembers}
                className="mt-4 inline-flex w-full items-center justify-center gap-2 border border-dashed border-white/25 px-4 py-3 text-[10px] font-bold uppercase tracking-[0.16em] text-arcade-bone transition-colors hover:border-arcade-lime hover:text-arcade-lime disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-white/25 disabled:hover:text-arcade-bone"
              >
                {totalPeople >= maxMembers ? (
                  <>
                    <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                    Maximum team size reached
                  </>
                ) : (
                  <>
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    Add team member ({totalPeople}/{maxMembers})
                  </>
                )}
              </button>
            </div>
          )}

          {/* Ambassador — required */}
          <div className="mt-6 border-t border-white/10 pt-5">
            <Field
              id="reg-referralCode"
              label="Select your ambassador"
              icon={Award}
              required
              error={errors.referralCode}
              hint={
                !form.university
                  ? 'Select your institution first to see its ambassadors.'
                  : availableAmbassadors.length === 0
                    ? 'No approved ambassador is listed for this institution yet. Contact the CITE team — every entry needs one.'
                    : 'Required. Your ambassador reviews the entry before the committee confirms it.'
              }
            >
              <select
                id="reg-referralCode"
                value={form.referralCode}
                onChange={updateField('referralCode')}
                disabled={optionsLoading || !form.university}
                style={{ colorScheme: 'dark' }}
                aria-invalid={Boolean(errors.referralCode)}
                aria-describedby={errors.referralCode ? 'reg-referralCode-error' : undefined}
                className={inputClass(Boolean(errors.referralCode))}
              >
                <option value="">
                  {optionsLoading
                    ? 'Loading ambassadors…'
                    : form.university
                      ? 'Select an ambassador'
                      : 'Select an institution first'}
                </option>
                {availableAmbassadors.map((ambassador) => (
                  <option key={ambassador.id} value={ambassador.referral_code}>
                    {[
                      ambassador.referral_code,
                      ambassador.full_name,
                      ambassador.university,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <div className="mt-7 flex flex-col gap-3 border-t border-white/10 pt-5 sm:flex-row sm:flex-wrap sm:items-center">
            <button
              type="submit"
              disabled={status === 'submitting'}
              className="group inline-flex w-full items-center justify-center gap-2 bg-arcade-lime px-6 py-4 text-[11px] font-bold uppercase tracking-[0.18em] text-arcade-ink transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-arcade-bone focus-visible:ring-offset-2 focus-visible:ring-offset-arcade-ink disabled:cursor-not-allowed disabled:opacity-70 disabled:hover:translate-y-0 sm:w-auto"
            >
              {status === 'submitting' ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Submitting…
                </>
              ) : (
                <>
                  {isTeam ? `Register Team (${totalPeople})` : 'Register Now'}
                  <ArrowUpRight
                    className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                    aria-hidden="true"
                  />
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center justify-center border border-white/20 px-5 py-4 text-[11px] font-bold uppercase tracking-[0.18em] text-arcade-bone transition-colors hover:border-arcade-lime hover:text-arcade-lime"
            >
              Cancel
            </button>
          </div>

          <p className="mt-4 text-[10px] leading-relaxed text-arcade-mute">
            Your details are shared only with the CITE organizing committee and your selected
            ambassador.
          </p>
        </form>
      </PagePanel>
    </div>
  );
}
