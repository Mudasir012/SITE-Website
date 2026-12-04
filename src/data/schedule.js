// ---------------------------------------------------------------------------
// Single-day competition schedule.
// ---------------------------------------------------------------------------
export const eventSchedule = {
  day: 'Saturday',
  date: 'December 12, 2026',
  timeWindow: '8:00 AM — 4:00 PM PKT',
  venue: 'Main Auditorium · CS Block Labs',
  sessions: [
    { time: '8:00 AM', title: 'Reporting Time', location: 'Main Auditorium Lobby', type: 'Ceremony' },
    { time: '8:30 AM', title: 'Registration & Delegate Check-in', location: 'Main Auditorium Lobby', type: 'Ceremony' },
    { time: '9:00 AM', title: 'Opening Ceremony & Briefing', location: 'Main Auditorium', type: 'Ceremony' },
    { time: '9:30 AM', title: 'Events Begin', location: 'CS Block Labs', type: 'Competition' },
    { time: '3:00 PM', title: 'Closing Judging', location: 'CS Block Labs', type: 'Judging' },
    { time: '4:00 PM', title: 'Closing Ceremony & Awards', location: 'Main Auditorium', type: 'Ceremony' },
  ],
};

export const scheduleDays = [eventSchedule];
