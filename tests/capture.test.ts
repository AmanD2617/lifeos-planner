import assert from 'node:assert/strict';
import test from 'node:test';
import { channels, stages, type Job } from '../lib/contract';
import {
  CAPTURE_GMAIL_QUERY,
  CAPTURE_KEYWORDS,
  CAPTURE_MAX_BODY_BYTES,
  CAPTURE_TOKEN_PREFIX,
  captureJobSchema,
  extractJobFromEmail,
  isValidCaptureTokenFormat,
  mergeCapturedJob,
} from '../lib/capture';

test('captureJobSchema accepts all 7 LifeOS stages and 3 channels and trims inputs', () => {
  for (const stage of stages) {
    for (const channel of channels) {
      const parsed = captureJobSchema.parse({
        company: '  CloudKeeper  ',
        role: '  DevOps  ',
        stage,
        channel,
        applied: '2027-01-02',
        next: '2027-01-10',
        note: '  Campus shortlist  ',
      });
      assert.deepEqual(parsed, {
        company: 'CloudKeeper',
        role: 'DevOps',
        stage,
        channel,
        applied: '2027-01-02',
        next: '2027-01-10',
        note: 'Campus shortlist',
      });
    }
  }
});

test('captureJobSchema rejects unknown fields, invalid stages/channels, pre-cutoff dates, and NUL/surrogates', () => {
  assert.equal(captureJobSchema.safeParse({ company: 'Acme', role: 'SWE', ownerId: 'forged' }).success, false);
  assert.equal(captureJobSchema.safeParse({ company: 'Acme', role: 'SWE', rawBody: 'full email' }).success, false);
  assert.equal(captureJobSchema.safeParse({ company: 'Acme', role: 'SWE', stage: 'Resume Shortlisting' }).success, false);
  assert.equal(captureJobSchema.safeParse({ company: 'Acme', role: 'SWE', channel: 'Referral' }).success, false);
  assert.equal(captureJobSchema.safeParse({ company: 'Acme', role: 'SWE', applied: '2026-11-20' }).success, false);
  assert.equal(captureJobSchema.safeParse({ company: '   ', role: 'SWE' }).success, false);
  assert.equal(captureJobSchema.safeParse({ company: 'Acme', role: 'SWE', note: 'bad\0text' }).success, false);
  assert.equal(captureJobSchema.safeParse({ company: 'Acme', role: 'SWE', note: 'x'.repeat(4001) }).success, false);
  assert.equal(CAPTURE_MAX_BODY_BYTES, 32 * 1024);
});

test('isValidCaptureTokenFormat validates prefixed high-entropy tokens and rejects malformed strings', () => {
  const good = `${CAPTURE_TOKEN_PREFIX}${'A'.repeat(43)}`;
  assert.equal(isValidCaptureTokenFormat(good), true);
  assert.equal(isValidCaptureTokenFormat(`${CAPTURE_TOKEN_PREFIX}short`), false);
  assert.equal(isValidCaptureTokenFormat('wrong_prefix_' + 'A'.repeat(43)), false);
  assert.equal(isValidCaptureTokenFormat(`${CAPTURE_TOKEN_PREFIX}${'A'.repeat(40)} bad`), false);
  assert.equal(isValidCaptureTokenFormat(''), false);
});

test('extractJobFromEmail parses structured campus placement tables and corporate confirmations', () => {
  const placement = extractJobFromEmail(
    'Applied List : Campus Drive : CloudKeeper',
    'Dear Students,\nCompany\nCloudKeeper\nRole: DevOps\nStatus: Resume Shortlisting\nCareer Development Cell',
    '2027-01-02',
  );
  assert.equal(placement.company, 'CloudKeeper');
  assert.equal(placement.role, 'DevOps');
  assert.equal(placement.stage, 'Processing');
  assert.equal(placement.channel, 'On-campus');
  assert.equal(placement.applied, '2027-01-02');

  const corporate = extractJobFromEmail(
    'Interview invitation for Software Engineer at Stripe',
    'Thank you for applying for Software Engineer at Stripe via Greenhouse. Your technical round is scheduled.\nNext: 2027-01-12',
    '2027-01-02',
  );
  assert.equal(corporate.company, 'Stripe');
  assert.equal(corporate.role, 'Software Engineer');
  assert.equal(corporate.stage, 'Interview');
  assert.equal(corporate.channel, 'Off-campus');
  assert.equal(corporate.next, '2027-01-12');

  const assessment = extractJobFromEmail(
    'Online Test Invitation',
    'Company: Atlassian\nPosition: Backend Intern\nPlease complete the coding test on HackerRank.',
    '2027-01-02',
  );
  assert.equal(assessment.stage, 'Assessment');
  assert.equal(assessment.company, 'Atlassian');
  assert.equal(assessment.role, 'Backend Intern');
});

test('mergeCapturedJob deduplicates by normalized company and role while preserving existing channel and notes', () => {
  const existing: Job[] = [
    {
      company: 'CloudKeeper',
      role: 'DevOps',
      stage: 'Applied',
      channel: 'On-campus',
      applied: '2027-01-01',
      next: '',
      note: 'Submitted resume',
    },
  ];
  const updated = mergeCapturedJob(existing, {
    company: '  cloudkeeper ',
    role: 'devops',
    stage: 'Interview',
    channel: 'Unknown',
    applied: '2027-01-02',
    next: '2027-01-08',
    note: 'Round 1 link',
  });
  assert.equal(updated.action, 'updated');
  assert.equal(updated.jobs.length, 1);
  assert.equal(updated.job.stage, 'Interview');
  assert.equal(updated.job.channel, 'On-campus');
  assert.equal(updated.job.applied, '2027-01-01');
  assert.equal(updated.job.next, '2027-01-08');
  assert.equal(updated.job.note, 'Submitted resume\nRound 1 link');

  const added = mergeCapturedJob(updated.jobs, {
    company: 'Vercel',
    role: 'Frontend Engineer',
    stage: 'Applied',
    channel: 'Off-campus',
    applied: '2027-01-02',
    next: '',
    note: '',
  });
  assert.equal(added.action, 'added');
  assert.equal(added.jobs.length, 2);
  assert.equal(added.jobs[0].company, 'Vercel');
});

test('corporate and placement capture keyword list and Gmail query include core recruiting signals', () => {
  for (const kw of ['application', 'interview', 'assessment', 'shortlisted', 'screening', 'campus drive', 'placement', 'workday', 'greenhouse', 'superset']) {
    assert.ok((CAPTURE_KEYWORDS as readonly string[]).includes(kw), `Expected keyword ${kw}`);
  }
  assert.match(CAPTURE_GMAIL_QUERY, /-label:"LifeOS\/Synced"/);
  assert.match(CAPTURE_GMAIL_QUERY, /newer_than:7d/);
});
