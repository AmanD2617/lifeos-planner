import { z } from 'zod';
import { channels, cutoff, stages, type Job } from './contract';

export const CAPTURE_TOKEN_PREFIX = 'lifeos_cap_';
export const CAPTURE_MAX_BODY_BYTES = 32 * 1024;
export const CAPTURE_TOKEN_ENDPOINT = '/api/capture/token';
export const CAPTURE_ENDPOINT = '/api/capture';

export const CAPTURE_KEYWORDS = [
  'application',
  'applied',
  'applying',
  'interview',
  'assessment',
  'shortlist',
  'shortlisted',
  'resume shortlisting',
  'screening',
  'offer',
  'campus drive',
  'placement',
  'coding test',
  'online test',
  'technical round',
  'hr round',
  'recruiter',
  'talent acquisition',
  'hiring',
  'candidature',
  'candidate',
  'job portal',
  'workday',
  'greenhouse',
  'lever',
  'ashby',
  'smartrecruiters',
  'icims',
  'superset',
  'naukri',
  'internshala',
  'unstop',
  'wellfound',
] as const;

export const CAPTURE_GMAIL_QUERY =
  'in:inbox -label:"LifeOS/Synced" newer_than:7d (' +
  '"application" OR "interview" OR "assessment" OR "shortlist" OR "shortlisted" OR ' +
  '"screening" OR "campus drive" OR "placement" OR "coding test" OR "online test" OR ' +
  '"technical round" OR "hr round" OR "offer letter" OR "talent acquisition" OR ' +
  '"recruiter" OR "candidature" OR "workday" OR "greenhouse" OR "lever" OR "ashby" OR ' +
  '"smartrecruiters" OR "icims" OR "superset" OR "naukri" OR "internshala" OR "unstop" OR "wellfound"' +
  ')';

export type CaptureTokenStatus = {
  configured: boolean;
  createdAt: string | null;
};

export type CaptureTokenCreated = {
  token: string;
  createdAt: string;
};

export type CaptureResult = {
  ok: true;
  action: 'added' | 'updated';
  revision: number;
  job: Job;
};

const safeText = (limit: number) =>
  z.string().max(limit).refine(s => !s.includes('\0') && !/[\uD800-\uDFFF]/u.test(s));

const trimmedName = z
  .string()
  .trim()
  .pipe(safeText(256))
  .refine(s => s.length > 0);

const optionalDate = z.union([z.literal(''), z.iso.date()]);

export const captureJobSchema = z
  .strictObject({
    company: trimmedName,
    role: trimmedName,
    stage: z.enum(stages).default('Verify'),
    channel: z.enum(channels).default('Unknown'),
    applied: optionalDate.refine(date => !date || date >= cutoff).default(''),
    next: optionalDate.default(''),
    note: safeText(4000).default(''),
  })
  .transform(
    ({ company, role, stage, channel, applied, next, note }): Job => ({
      company,
      role,
      stage,
      channel,
      applied,
      next,
      note: note.trim(),
    }),
  );

export function isValidCaptureTokenFormat(token: string): boolean {
  return /^lifeos_cap_[A-Za-z0-9_-]{32,128}$/.test(token);
}

function cleanValue(raw: string | undefined): string {
  if (!raw) return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, 256);
}

function findLabeledField(sample: string, labels: string[]): string {
  for (const label of labels) {
    const inline = new RegExp(`^${label}[ \\t]*[:\\-\\t][ \\t]*([^\\r\\n]{1,256})`, 'im').exec(sample);
    if (inline?.[1]?.trim()) return cleanValue(inline[1]);

    const nextLine = new RegExp(`^${label}[ \\t]*\\r?\\n[ \\t]*([^\\r\\n]{1,256})`, 'im').exec(sample);
    if (nextLine?.[1]?.trim() && !/^(website|about|role|profile|position|stage|location|ctc|stipend)\b/i.test(nextLine[1].trim())) {
      return cleanValue(nextLine[1]);
    }
  }
  return '';
}

function detectStage(sample: string): Job['stage'] {
  const explicit = findLabeledField(sample, ['Stage', 'Status']);
  if (explicit) {
    const exact = stages.find(s => s.toLowerCase() === explicit.toLowerCase());
    if (exact) return exact;
  }
  if (/\boffer\s+letter\b|\bpleased\s+to\s+offer\b|\bjob\s+offer\b|\bcongratulations.*offer\b/i.test(sample)) {
    return 'Offer';
  }
  if (/\bnot\s+moving\s+forward\b|\bunfortunately\b|\bposition\s+has\s+been\s+filled\b|\brejected\b|\bapplication\s+closed\b/i.test(sample)) {
    return 'Closed';
  }
  if (/\binterview\b|\btechnical\s+round\b|\bhr\s+round\b/i.test(sample)) {
    return 'Interview';
  }
  if (/\bassessment\b|\bcoding\s+test\b|\bonline\s+test\b|\bhackerrank\b|\bcodility\b|\bmettl\b/i.test(sample)) {
    return 'Assessment';
  }
  if (/\bshortlist(?:ed|ing)?\b|\bscreening\b|\bunder\s+review\b|\bprocessing\b|\bin\s+progress\b/i.test(sample)) {
    return 'Processing';
  }
  if (/thank(?:s| you)\s+for\s+applying|received\s+your\s+application|\bapplied\s+list\b|\bapplication\s+received\b|\bapplication\s+submitted\b/i.test(sample)) {
    return 'Applied';
  }
  return 'Verify';
}

function detectChannel(sample: string): Job['channel'] {
  const explicit = findLabeledField(sample, ['Channel']);
  if (explicit) {
    const exact = channels.find(c => c.toLowerCase() === explicit.toLowerCase());
    if (exact) return exact;
  }
  if (/\bon[- ]?campus\b|\bcampus\s+drive\b|\bplacement\s+cell\b|\bcareer\s+development\b|\bsuperset\b|\btpo\b|\bcollege\s+placement\b/i.test(sample)) {
    return 'On-campus';
  }
  if (/\boff[- ]?campus\b|\blinkedin\b|\bworkday\b|\bgreenhouse\b|\blever\b|\bashby\b|\bsmartrecruiters\b|\bicims\b|\bnaukri\b|\binternshala\b|\bunstop\b|\bwellfound\b/i.test(sample)) {
    return 'Off-campus';
  }
  return 'Unknown';
}

function normalizeIsoDate(raw: string): string {
  const candidate = raw.trim().slice(0, 10);
  return z.iso.date().safeParse(candidate).success ? candidate : '';
}

export function extractJobFromEmail(subject: string, body: string, receivedDate = ''): Job {
  const sample = `${subject}\n${body}`.slice(0, 12_000);
  const phrase = /(?:applying for|application for|interview for|shortlisted for)\s+(?:the\s+)?([^\r\n]{1,160}?)\s+(?:at|with)\s+([^\r\n.!?]{1,160})/i.exec(sample);
  const campusSubject = /campus\s+drive\s*[:\-]\s*([^\r\n|—–]{1,160})/i.exec(subject);

  const phraseCompany = cleanValue(phrase?.[2]?.replace(/\s+(?:via|on|through)\s+[A-Za-z0-9._ -]+$/i, ''));
  const company =
    findLabeledField(sample, ['Company Name', 'Company', 'Organization', 'Organisation', 'Employer']) ||
    phraseCompany ||
    cleanValue(campusSubject?.[1]);

  const role =
    findLabeledField(sample, ['Job Role', 'Role', 'Job Title', 'Position', 'Profile', 'Designation']) ||
    cleanValue(phrase?.[1]);

  const explicitApplied = normalizeIsoDate(findLabeledField(sample, ['Applied', 'Application date']));
  const fallbackApplied = normalizeIsoDate(receivedDate);
  const chosenApplied = explicitApplied || fallbackApplied;
  const applied = chosenApplied && chosenApplied >= cutoff ? chosenApplied : '';

  const next = normalizeIsoDate(findLabeledField(sample, ['Next', 'Interview date', 'Follow-up', 'Deadline']));

  return {
    company,
    role,
    stage: detectStage(sample),
    channel: detectChannel(sample),
    applied,
    next,
    note: '',
  };
}

function normalizeKey(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function mergeCapturedJob(
  existingJobs: Job[],
  incoming: Job,
): { jobs: Job[]; action: 'added' | 'updated'; job: Job } {
  const targetCompany = normalizeKey(incoming.company);
  const targetRole = normalizeKey(incoming.role);
  const idx = existingJobs.findIndex(
    j => normalizeKey(j.company) === targetCompany && normalizeKey(j.role) === targetRole,
  );

  if (idx === -1) {
    return {
      jobs: [incoming, ...existingJobs],
      action: 'added',
      job: incoming,
    };
  }

  const prev = existingJobs[idx];
  const mergedNote =
    incoming.note && (!prev.note || !prev.note.includes(incoming.note))
      ? prev.note
        ? `${prev.note}\n${incoming.note}`.slice(0, 16_000)
        : incoming.note
      : prev.note;

  const updated: Job = {
    company: prev.company,
    role: prev.role,
    stage: incoming.stage,
    channel: prev.channel !== 'Unknown' ? prev.channel : incoming.channel,
    applied: prev.applied || incoming.applied,
    next: incoming.next || prev.next,
    note: mergedNote,
  };

  const nextJobs = existingJobs.map((item, i) => (i === idx ? updated : item));
  return {
    jobs: nextJobs,
    action: 'updated',
    job: updated,
  };
}
