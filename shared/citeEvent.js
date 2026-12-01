// Single source of truth for CITE 2026 identity.
//
// Imported by the public site (src/data/event.js) AND by the email backend so a
// confirmation email can never quote a stale venue, date, or contact address.

export const citeEvent = {
  name: 'CITE Hackathon',
  shortName: 'CITE',
  edition: '2026',
  tagline: 'Pakistan’s National Student Hackathon',
  durationLabel: 'One-Day National Hackathon',

  // ISO 8601 with timezone (+05:00 = Pakistan Standard Time).
  startDate: '2026-12-12T09:00:00+05:00',
  endDate: '2026-12-12T17:00:00+05:00',
  timeZone: 'Asia/Karachi',

  dateLabel: 'December 12, 2026',
  registrationDeadlineLabel: 'December 6, 2026',
  prizePool: 'PKR 200,000',

  venue: 'COMSATS University Islamabad, Abbottabad, Dhamtour Campus',
  venueShort: 'CUI Abbottabad Dhamtour Campus',
  city: 'Abbottabad, Pakistan',

  // Canonical public address. Used for links inside emails so they always point
  // at the official event site, even when the mail is sent from a preview build.
  officialUrl: 'https://dcs.cuiatd.edu.pk/cite/',

  contact: {
    email: 'cite@cuiatd.edu.pk',
    phone: '+92 992 0000000',
    address: 'CUI Abbotabad, Dhamtour (SUB-CAMPUS), Abbottabad, Pakistan',
  },

  socials: [
    { label: 'Instagram', href: 'https://www.instagram.com/cite.comsats/', icon: 'Instagram' },
  ],
};

export default citeEvent;
