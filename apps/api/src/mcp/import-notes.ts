import type { JobPostingFields } from 'src/application/ai.service';

/**
 * Notes for an application added from a link, in the same shape as the apps
 * make them (packages/shared buildImportNotes), so it looks the same:
 *   <short summary>
 *   Hybrid · Full-time · Amsterdam
 *   Added from link
 */
const WORK_MODE_LABELS = {
  remote: 'Remote',
  hybrid: 'Hybrid',
  onsite: 'On-site',
};
const EMPLOYMENT_TYPE_LABELS = {
  'full-time': 'Full-time',
  'part-time': 'Part-time',
  contract: 'Contract',
  internship: 'Internship',
  temporary: 'Temporary',
};
export const ADDED_FROM_LINK_NOTE = 'Added from link';
const DETAILS_LINE_LIMIT = 150;

const shortenAtWord = (text: string, room: number): string => {
  if (text.length <= room) return text;
  if (room <= 1) return '';
  const cut = text.slice(0, room - 1);
  return `${cut.replace(/\s+\S*$/, '') || cut}…`;
};

export const buildImportNotes = (
  fields: Pick<
    JobPostingFields,
    'workMode' | 'employmentType' | 'location' | 'summary'
  >,
  limit = 500,
): string => {
  const parts = [
    fields.workMode && WORK_MODE_LABELS[fields.workMode],
    fields.employmentType && EMPLOYMENT_TYPE_LABELS[fields.employmentType],
    fields.location,
  ];
  const details = shortenAtWord(
    parts.filter(Boolean).join(' · '),
    Math.min(DETAILS_LINE_LIMIT, limit - ADDED_FROM_LINK_NOTE.length - 1),
  );
  const tail = [details, ADDED_FROM_LINK_NOTE].filter(Boolean).join('\n');
  const summary = shortenAtWord(
    fields.summary?.trim() ?? '',
    limit - tail.length - 1,
  );
  return [summary, tail].filter(Boolean).join('\n');
};
