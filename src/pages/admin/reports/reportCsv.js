// CSV export for every report.
//
// Cells are quoted and prefixes are neutralised so a name like "=cmd" cannot
// run as a formula when the file is opened in Excel or Sheets.

const cell = (value) => {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
};

const dateLabel = (value) => {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toISOString().slice(0, 19).replace('T', ' ');
};

const download = (filename, headers, rows) => {
  const csv = [headers.map(cell).join(','), ...rows.map((row) => row.map(cell).join(','))].join(
    '\r\n'
  );
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

const stamp = () => new Date().toISOString().slice(0, 10);

const STATUS_LABEL = {
  pending: 'Pending',
  endorsed: 'Endorsed by ambassador',
  approved: 'Approved',
  waitlisted: 'Waitlisted',
  rejected: 'Rejected',
};

export function exportCsv(reportId, result) {
  if (!result || (Array.isArray(result) && result.length === 0)) {
    // Still produce a file with headers so the failure is obvious but harmless.
    download(`CITE_${reportId}_empty_${stamp()}.csv`, ['No rows'], []);
    return false;
  }

  if (reportId === 'master') {
    const totalEntries = result.length;
    const totalTeams = result.filter((r) => r.role === 'Team').length;
    const totalSolos = result.filter((r) => r.role === 'Solo').length;
    const totalMembers = result.reduce((acc, r) => acc + (r.role === 'Team' ? (r.teamSize || 1) : 1), 0);

    const headers = [
      'Index',
      'Participant ID',
      'Team Ref',
      'Lead / Participant',
      'Email',
      'Phone',
      'CNIC',
      'Institution',
      'Track',
      'Entry Type',
      'Team Size',
      'Team Members',
      'Member Emails',
      'Ambassador',
      'Status',
      'Reviewed At',
      'Registered At',
    ];

    const dataRows = result.map((row, idx) => [
      idx + 1,
      row.reference,
      row.teamReference || '',
      row.participant,
      row.email,
      row.phone,
      row.cnic,
      row.institution,
      row.track,
      row.role,
      row.role === 'Team' ? row.teamSize : 1,
      row.memberNames || '',
      row.memberEmails || '',
      row.ambassador,
      STATUS_LABEL[row.status] || row.status,
      dateLabel(row.endorsedAt),
      dateLabel(row.registeredAt),
    ]);

    // Summary rows at the bottom
    dataRows.push([]);
    dataRows.push(['SUMMARY', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '']);
    dataRows.push(['Total Entries', totalEntries, '', '', '', '', '', '', '', '', '', '', '', '', '', '', '']);
    dataRows.push(['Total Teams', totalTeams, '', '', '', '', '', '', '', '', '', '', '', '', '', '', '']);
    dataRows.push(['Total Solos', totalSolos, '', '', '', '', '', '', '', '', '', '', '', '', '', '', '']);
    dataRows.push(['Total Members (all individuals)', totalMembers, '', '', '', '', '', '', '', '', '', '', '', '', '', '', '']);

    download(`CITE_Registrations_${stamp()}.csv`, headers, dataRows);
    return true;
  }

  if (reportId === 'capacity') {
    download(
      `CITE_Capacity_${stamp()}.csv`,
      [
        'Track',
        'Category',
        'Capacity',
        'Approved',
        'Endorsed',
        'Pending',
        'Waitlisted',
        'Rejected',
        'Remaining',
        'Fill %',
        'Status',
        'Deadline',
        'Days left',
        'Registration open',
      ],
      result.map((row) => [
        row.title,
        row.category,
        row.capacity ?? 'No limit',
        row.approved,
        row.endorsed,
        row.pending,
        row.waitlisted,
        row.rejected,
        row.remaining ?? 'Unlimited',
        row.fillPct ?? '',
        row.headline,
        dateLabel(row.deadline),
        row.deadlineDays ?? '',
        row.registrationOpen ? 'Yes' : 'No',
      ])
    );
    return true;
  }

  if (reportId === 'institutions') {
    download(
      `CITE_Institutions_${stamp()}.csv`,
      [
        'Institution',
        'Ambassadors',
        'Total registrations',
        'Approved',
        'Endorsed',
        'Pending',
        'Waitlisted',
        'Rejected',
        'Teams',
        'Conversion %',
      ],
      result.map((row) => [
        row.university,
        row.ambassadors,
        row.total,
        row.approved,
        row.endorsed,
        row.pending,
        row.waitlisted,
        row.rejected,
        row.teams,
        row.conversionPct,
      ])
    );
    return true;
  }

  if (reportId === 'ambassadors') {
    download(
      `CITE_Ambassadors_${stamp()}.csv`,
      [
        'Ambassador',
        'Institution',
        'Referral code',
        'Referred',
        'Endorsed',
        'Confirmed',
        'Pending',
        'Waitlisted',
        'Rejected',
        'Approval %',
        'Endorsement %',
        'Rank',
      ],
      result.map((row) => [
        row.name,
        row.university,
        row.referralCode,
        row.referred,
        row.endorsed,
        row.confirmed,
        row.pending,
        row.waitlisted,
        row.rejected,
        row.approvalRatePct,
        row.endorsedRatePct,
        row.rank ?? '',
      ])
    );
    return true;
  }

  if (reportId === 'funnel') {
    download(
      `CITE_Funnel_${stamp()}.csv`,
      ['Stage', 'Count', 'Drop-off', 'Drop-off %'],
      result.stages.map((stage) => [
        stage.label,
        stage.value,
        stage.dropOff ?? '',
        stage.dropPct ?? '',
      ])
    );
    return true;
  }

  return false;
}
