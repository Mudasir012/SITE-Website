// ---------------------------------------------------------------------------
// Central event configuration for CITE Competition 2026
//
// Identity (dates, venue, contact) lives in shared/citeEvent.js so the email
// backend quotes exactly the same values as the website.
// ---------------------------------------------------------------------------
import { citeEvent } from '../../shared/citeEvent.js';

export const event = {
  ...citeEvent,

  registrationUrl:
    'https://docs.google.com/forms/d/e/1FAIpQLSexY_oBWawkkl_VnpwFKj1serx18AtJO_a5HVt4Ex9Z-6oLpw/viewform',

  stats: [
    { value: 800, suffix: '+', label: 'Participants' },
    { value: 150, suffix: '+', label: 'Teams' },
    { value: 8, suffix: ' hrs', label: 'Full-Day Competition' },
    { value: '200,000', prefix: 'PKR ', label: 'Prize Pool' },
  ],

  university: {
    name: 'COMSATS University Islamabad',
    campus: 'Abbottabad Dhamtour Campus',
    shortName: 'CUI Abbottabad',
    established: '2001',
    department: 'Department of Computer Science',
    society: 'CITE Society',
    facts: [
      {
        icon: 'GraduationCap',
        title: 'Department of Computer Science',
        description: 'Home of the CITE Society and one of the campus’s largest computing cohorts.',
      },
      {
        icon: 'Landmark',
        title: 'Established 2001',
        description: 'A HEC-recognized COMSATS campus nestled in the mountain foothills of Abbottabad.',
      },
      {
        icon: 'Award',
        title: 'NCEAC-Accredited Programs',
        description: 'Computing degrees accredited by the National Computing Education Accreditation Council.',
      },
    ],
  },
};
