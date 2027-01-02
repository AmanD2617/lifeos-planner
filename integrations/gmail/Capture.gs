const DEFAULT_CAPTURE_URL = 'https://lifeos-planner-aman.vercel.app/api/capture';
const STAGES = ['Applied', 'Processing', 'Assessment', 'Interview', 'Offer', 'Closed', 'Verify'];
const CHANNELS = ['On-campus', 'Off-campus', 'Unknown'];
const CUTOFF_DATE = '2026-11-21';
const SYNCED_LABEL = 'LifeOS/Synced';
const CAPTURE_PROP_KEY = 'LIFEOS_CAPTURE_TOKEN';
const AUTO_SYNC_PROPERTY = 'LIFEOS_AUTO_SYNC_ENABLED';
const AUTO_SYNC_HANDLER = 'autoSyncJobEmails';
const AUTO_SYNC_BATCH_LIMIT = 15;
const MAX_BODY_CHARS = 12000;
const TOKEN_PATTERN = /^lifeos_cap_[A-Za-z0-9_-]{32,128}$/;

const AUTO_SYNC_QUERY =
  'in:inbox -label:"LifeOS/Synced" newer_than:7d (' +
  '"application" OR "interview" OR "assessment" OR "shortlist" OR "shortlisted" OR ' +
  '"screening" OR "campus drive" OR "placement" OR "coding test" OR "online test" OR ' +
  '"technical round" OR "hr round" OR "offer letter" OR "talent acquisition" OR ' +
  '"recruiter" OR "candidature" OR "workday" OR "greenhouse" OR "lever" OR "ashby" OR ' +
  '"smartrecruiters" OR "icims" OR "superset" OR "naukri" OR "internshala" OR "unstop" OR "wellfound"' +
  ')';

function cleanValue_(raw, maxLen) {
  if (!raw) return '';
  const limit = maxLen || 256;
  return String(raw).replace(/\0/g, '').replace(/\s+/g, ' ').trim().slice(0, limit);
}

function cleanCompanyValue_(raw) {
  const cleaned = cleanValue_(raw, 256);
  if (!cleaned) return '';
  return cleaned
    .replace(
      /\s+(?:via|on|through)\s+(?:greenhouse|workday|lever|ashby|linkedin|smartrecruiters|icims|superset|naukri|internshala|unstop|wellfound)\b.*$/i,
      ''
    )
    .trim();
}

function isValidIsoDate_(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parts = value.split('-');
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function normalizeIsoDate_(raw) {
  const candidate = String(raw || '').trim().slice(0, 10);
  return isValidIsoDate_(candidate) ? candidate : '';
}

function formatDateIso_(date) {
  if (!(date instanceof Date) || isNaN(date.getTime())) return '';
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return year + '-' + month + '-' + day;
}

function findLabeledField_(sample, labels) {
  for (let i = 0; i < labels.length; i += 1) {
    const label = labels[i];
    const inline = new RegExp('^' + label + '[ \\t]*[:\\-\\t][ \\t]*([^\\r\\n]{1,256})', 'im').exec(sample);
    if (inline && inline[1] && inline[1].trim()) {
      return cleanValue_(inline[1], 256);
    }

    const nextLine = new RegExp('^' + label + '[ \\t]*\\r?\\n[ \\t]*([^\\r\\n]{1,256})', 'im').exec(sample);
    if (
      nextLine &&
      nextLine[1] &&
      nextLine[1].trim() &&
      !/^(website|about|role|profile|position|stage|location|ctc|stipend)\b/i.test(nextLine[1].trim())
    ) {
      return cleanValue_(nextLine[1], 256);
    }
  }
  return '';
}

function detectStage_(sample) {
  const explicit = findLabeledField_(sample, ['Stage', 'Status']);
  if (explicit) {
    const lower = explicit.toLowerCase();
    for (let i = 0; i < STAGES.length; i += 1) {
      if (STAGES[i].toLowerCase() === lower) return STAGES[i];
    }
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

function detectChannel_(sample) {
  const explicit = findLabeledField_(sample, ['Channel']);
  if (explicit) {
    const lower = explicit.toLowerCase();
    for (let i = 0; i < CHANNELS.length; i += 1) {
      if (CHANNELS[i].toLowerCase() === lower) return CHANNELS[i];
    }
  }
  if (/\bon[- ]?campus\b|\bcampus\s+drive\b|\bplacement\s+cell\b|\bcareer\s+development\b|\bsuperset\b|\btpo\b|\bcollege\s+placement\b/i.test(sample)) {
    return 'On-campus';
  }
  if (/\boff[- ]?campus\b|\blinkedin\b|\bworkday\b|\bgreenhouse\b|\blever\b|\bashby\b|\bsmartrecruiters\b|\bicims\b|\bnaukri\b|\binternshala\b|\bunstop\b|\bwellfound\b/i.test(sample)) {
    return 'Off-campus';
  }
  return 'Unknown';
}

function extractFromMessage_(subject, body, receivedIso) {
  const safeSubject = String(subject || '');
  const sample = (safeSubject + '\n' + String(body || '')).slice(0, MAX_BODY_CHARS);
  const phrase = /(?:applying for|application for|interview for|shortlisted for)\s+(?:the\s+)?([^\r\n]{1,160}?)\s+(?:at|with)\s+([^\r\n.!?]{1,160})/i.exec(sample);
  const campusSubject = /campus\s+drive\s*[:\-]\s*([^\r\n|—–]{1,160})/i.exec(safeSubject);

  const company =
    findLabeledField_(sample, ['Company Name', 'Company', 'Organization', 'Organisation', 'Employer']) ||
    cleanCompanyValue_(phrase && phrase[2]) ||
    cleanValue_(campusSubject && campusSubject[1], 256);

  const role =
    findLabeledField_(sample, ['Job Role', 'Role', 'Job Title', 'Position', 'Profile', 'Designation']) ||
    cleanValue_(phrase && phrase[1], 256);

  const explicitApplied = normalizeIsoDate_(findLabeledField_(sample, ['Applied', 'Application date']));
  const fallbackApplied = normalizeIsoDate_(receivedIso);
  const chosenApplied = explicitApplied || fallbackApplied;
  const applied = chosenApplied && chosenApplied >= CUTOFF_DATE ? chosenApplied : '';

  const next = normalizeIsoDate_(findLabeledField_(sample, ['Next', 'Interview date', 'Follow-up', 'Deadline']));

  return {
    company: company,
    role: role,
    stage: detectStage_(sample),
    channel: detectChannel_(sample),
    applied: applied,
    next: next,
    note: '',
  };
}

function getUserToken_() {
  const raw = PropertiesService.getUserProperties().getProperty(CAPTURE_PROP_KEY);
  return raw ? raw.trim() : '';
}

function maskToken_(token) {
  if (!token) return 'Not configured';
  return 'Configured (••••' + token.slice(-4) + ')';
}

function hasAutoSyncTrigger_() {
  try {
    const triggers = ScriptApp.getProjectTriggers();
    for (let i = 0; i < triggers.length; i += 1) {
      if (triggers[i].getHandlerFunction() === AUTO_SYNC_HANDLER) return true;
    }
    return false;
  } catch (err) {
    return PropertiesService.getUserProperties().getProperty(AUTO_SYNC_PROPERTY) === 'true';
  }
}

function deleteAutoSyncTriggers_() {
  const triggers = ScriptApp.getProjectTriggers();
  for (let i = 0; i < triggers.length; i += 1) {
    if (triggers[i].getHandlerFunction() === AUTO_SYNC_HANDLER) {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }
}

function isAutoSyncEnabled_() {
  const enabledProp = PropertiesService.getUserProperties().getProperty(AUTO_SYNC_PROPERTY) === 'true';
  return enabledProp && hasAutoSyncTrigger_();
}

function getOrCreateSyncedLabel_() {
  return GmailApp.getUserLabelByName(SYNCED_LABEL) || GmailApp.createLabel(SYNCED_LABEL);
}

function applySyncedLabel_(thread) {
  try {
    if (!thread) return false;
    thread.addLabel(getOrCreateSyncedLabel_());
    return true;
  } catch (err) {
    return false;
  }
}

function getParam_(e, name) {
  if (e && e.parameters && e.parameters[name] != null) return String(e.parameters[name]);
  if (
    e &&
    e.commonEventObject &&
    e.commonEventObject.parameters &&
    e.commonEventObject.parameters[name] != null
  ) {
    return String(e.commonEventObject.parameters[name]);
  }
  return '';
}

function getFormValue_(e, name) {
  if (e && e.formInput && e.formInput[name] != null) {
    const val = e.formInput[name];
    return Array.isArray(val) ? String(val[0] || '') : String(val);
  }
  if (
    e &&
    e.commonEventObject &&
    e.commonEventObject.formInputs &&
    e.commonEventObject.formInputs[name] &&
    e.commonEventObject.formInputs[name].stringInputs &&
    e.commonEventObject.formInputs[name].stringInputs.value
  ) {
    return String(e.commonEventObject.formInputs[name].stringInputs.value[0] || '');
  }
  return '';
}

function notify_(message) {
  return CardService.newActionResponseBuilder()
    .setNotification(CardService.newNotification().setText(message))
    .build();
}

function notifyAndUpdateCard_(message, card) {
  return CardService.newActionResponseBuilder()
    .setNotification(CardService.newNotification().setText(message))
    .setNavigation(CardService.newNavigation().updateCard(card))
    .build();
}

function postCapturePayload_(payload, token) {
  let response;
  try {
    response = UrlFetchApp.fetch(DEFAULT_CAPTURE_URL, {
      method: 'post',
      contentType: 'application/json',
      headers: {
        Authorization: 'Bearer ' + token,
      },
      payload: JSON.stringify(payload),
      muteHttpExceptions: true,
    });
  } catch (err) {
    return {
      ok: false,
      status: 0,
      data: null,
      error: 'Network error while contacting LifeOS — try again.',
    };
  }

  const status = response.getResponseCode();
  let data = null;
  try {
    const raw = response.getContentText();
    if (raw) data = JSON.parse(raw);
  } catch (err) {
    data = null;
  }

  if (status === 200) {
    return { ok: true, status: status, data: data, error: '' };
  }
  if (status === 401 || status === 403) {
    return {
      ok: false,
      status: status,
      data: data,
      error: 'Token invalid or revoked — generate a new token in LifeOS Connections.',
    };
  }
  if (status === 400 || status === 422) {
    return {
      ok: false,
      status: status,
      data: data,
      error: 'Check Company, Role, and date format (YYYY-MM-DD, applied >= 2026-11-21).',
    };
  }
  if (status === 429) {
    return {
      ok: false,
      status: status,
      data: data,
      error: 'Too many requests — wait a moment and try again.',
    };
  }
  if (status >= 500) {
    return {
      ok: false,
      status: status,
      data: data,
      error: 'LifeOS is temporarily unavailable — try again shortly.',
    };
  }
  return {
    ok: false,
    status: status,
    data: data,
    error: 'Could not sync to LifeOS (HTTP ' + status + ').',
  };
}

function showCapture() {
  const token = getUserToken_();
  const autoSyncOn = isAutoSyncEnabled_();

  const reviewAction = CardService.newAction().setFunctionName('captureSelected');
  const settingsAction = CardService.newAction()
    .setFunctionName('showSettings')
    .setParameters({ nav: 'push' });

  const section = CardService.newCardSection()
    .addWidget(
      CardService.newTextParagraph().setText(
        'Extract suggested company, role, stage, channel, and dates from this message. Review before adding to LifeOS.'
      )
    )
    .addWidget(
      CardService.newTextParagraph().setText(
        'Token: ' + maskToken_(token) + '\n15-min auto-sync: ' + (autoSyncOn ? 'ON' : 'OFF')
      )
    )
    .addWidget(
      CardService.newTextButton()
        .setText('Review & add to LifeOS')
        .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
        .setOnClickAction(reviewAction)
    )
    .addWidget(
      CardService.newTextButton()
        .setText('Token & auto-sync settings')
        .setOnClickAction(settingsAction)
    );

  return [
    CardService.newCardBuilder()
      .setHeader(CardService.newCardHeader().setTitle('LifeOS Capture'))
      .addSection(section)
      .build(),
  ];
}

function buildDropdown_(fieldName, title, options, selected) {
  const input = CardService.newSelectionInput()
    .setType(CardService.SelectionInputType.DROPDOWN)
    .setFieldName(fieldName)
    .setTitle(title);

  let matched = false;
  for (let i = 0; i < options.length; i += 1) {
    const option = options[i];
    const isSelected = option === selected;
    if (isSelected) matched = true;
    input.addItem(option, option, isSelected);
  }
  if (!matched && options.length > 0) {
    input.addItem(options[0], options[0], true);
  }
  return input;
}

function captureSelected(e) {
  GmailApp.setCurrentMessageAccessToken(e.gmail.accessToken);
  const messageId = e.gmail.messageId;
  const message = GmailApp.getMessageById(messageId);
  const receivedIso = formatDateIso_(message.getDate());
  const parsed = extractFromMessage_(
    message.getSubject(),
    message.getPlainBody().slice(0, MAX_BODY_CHARS),
    receivedIso
  );

  const summary = [
    'Company: ' + parsed.company,
    'Role: ' + parsed.role,
    'Stage: ' + parsed.stage,
    'Channel: ' + parsed.channel,
    'Applied: ' + parsed.applied,
    'Next: ' + parsed.next,
  ].join('\n');

  const submitAction = CardService.newAction()
    .setFunctionName('submitCapture')
    .setParameters({ messageId: String(messageId || '') });
  const settingsAction = CardService.newAction()
    .setFunctionName('showSettings')
    .setParameters({ nav: 'push' });

  const formSection = CardService.newCardSection()
    .setHeader('Review application details')
    .addWidget(
      CardService.newTextInput()
        .setFieldName('company')
        .setTitle('Company')
        .setValue(parsed.company)
    )
    .addWidget(
      CardService.newTextInput()
        .setFieldName('role')
        .setTitle('Role')
        .setValue(parsed.role)
    )
    .addWidget(buildDropdown_('stage', 'Stage', STAGES, parsed.stage))
    .addWidget(buildDropdown_('channel', 'Channel', CHANNELS, parsed.channel))
    .addWidget(
      CardService.newTextInput()
        .setFieldName('applied')
        .setTitle('Applied date (YYYY-MM-DD)')
        .setValue(parsed.applied)
    )
    .addWidget(
      CardService.newTextInput()
        .setFieldName('next')
        .setTitle('Follow-up / interview date (YYYY-MM-DD, optional)')
        .setValue(parsed.next)
    )
    .addWidget(
      CardService.newTextInput()
        .setFieldName('note')
        .setTitle('Note (optional)')
        .setMultiline(true)
        .setValue('')
    )
    .addWidget(
      CardService.newTextButton()
        .setText('Add to LifeOS')
        .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
        .setOnClickAction(submitAction)
    )
    .addWidget(
      CardService.newTextButton()
        .setText('Token & auto-sync settings')
        .setOnClickAction(settingsAction)
    );

  const fallbackSection = CardService.newCardSection()
    .setHeader('Manual copy fallback')
    .setCollapsible(true)
    .setNumUncollapsibleWidgets(0)
    .addWidget(
      CardService.newTextInput()
        .setFieldName('summary')
        .setMultiline(true)
        .setTitle('Copy into LifeOS Connections')
        .setValue(summary)
    );

  const card = CardService.newCardBuilder()
    .setHeader(CardService.newCardHeader().setTitle('LifeOS Capture'))
    .addSection(formSection)
    .addSection(fallbackSection)
    .build();

  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().pushCard(card))
    .build();
}

function submitCapture(e) {
  const token = getUserToken_();
  if (!token) {
    return notify_('No Capture Token saved — open Token & auto-sync settings and paste your token from LifeOS Connections.');
  }

  const company = cleanValue_(getFormValue_(e, 'company'), 256);
  const role = cleanValue_(getFormValue_(e, 'role'), 256);
  const stageRaw = getFormValue_(e, 'stage').trim();
  const channelRaw = getFormValue_(e, 'channel').trim();
  const applied = getFormValue_(e, 'applied').trim();
  const next = getFormValue_(e, 'next').trim();
  const note = String(getFormValue_(e, 'note') || '').replace(/\0/g, '').trim().slice(0, 4000);

  if (!company || !role) {
    return notify_('Check Company and Role — both are required before adding to LifeOS.');
  }
  if (applied && (!isValidIsoDate_(applied) || applied < CUTOFF_DATE)) {
    return notify_('Check Applied date — use YYYY-MM-DD on or after ' + CUTOFF_DATE + '.');
  }
  if (next && !isValidIsoDate_(next)) {
    return notify_('Check Follow-up / interview date — use YYYY-MM-DD.');
  }

  const stage = STAGES.indexOf(stageRaw) !== -1 ? stageRaw : 'Verify';
  const channel = CHANNELS.indexOf(channelRaw) !== -1 ? channelRaw : 'Unknown';

  const payload = {
    company: company,
    role: role,
    stage: stage,
    channel: channel,
    applied: applied,
    next: next,
    note: note,
  };

  const result = postCapturePayload_(payload, token);
  if (!result.ok) {
    return notify_(result.error);
  }

  try {
    const messageId =
      getParam_(e, 'messageId') ||
      (e && e.gmail && e.gmail.messageId ? String(e.gmail.messageId) : '');
    if (messageId) {
      if (e && e.gmail && e.gmail.accessToken) {
        GmailApp.setCurrentMessageAccessToken(e.gmail.accessToken);
      }
      const message = GmailApp.getMessageById(messageId);
      if (message) {
        applySyncedLabel_(message.getThread());
      }
    }
  } catch (err) {
    // Labeling is best-effort after a successful LifeOS sync.
  }

  const isUpdated = result.data && result.data.action === 'updated';
  return notify_(isUpdated ? 'Updated in LifeOS Jobs!' : 'Added to LifeOS Jobs!');
}

function buildSettingsCard_() {
  const token = getUserToken_();
  const autoSyncOn = isAutoSyncEnabled_();

  const authSection = CardService.newCardSection()
    .setHeader('LifeOS Capture Token')
    .addWidget(
      CardService.newTextParagraph().setText(
        'Status: ' + maskToken_(token) + '\nGenerate a personal token in LifeOS → Connections → Gmail capture.'
      )
    )
    .addWidget(
      CardService.newTextInput()
        .setFieldName('token')
        .setTitle('Paste Capture Token')
        .setHint('Starts with lifeos_cap_ (stored per-user, never echoed back)')
        .setValue('')
    )
    .addWidget(
      CardService.newTextButton()
        .setText('Save token')
        .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
        .setOnClickAction(CardService.newAction().setFunctionName('saveSettings'))
    );

  if (token) {
    authSection.addWidget(
      CardService.newTextButton()
        .setText('Clear saved token')
        .setOnClickAction(CardService.newAction().setFunctionName('clearToken'))
    );
  }

  const toggleAction = CardService.newAction()
    .setFunctionName('toggleAutoSync')
    .setParameters({ enable: autoSyncOn ? 'false' : 'true' });

  const syncSection = CardService.newCardSection()
    .setHeader('Automated Gmail sync (optional)')
    .addWidget(
      CardService.newTextParagraph().setText(
        '15-minute auto-sync: ' +
          (autoSyncOn ? 'ON' : 'OFF') +
          '\nScans up to 15 matching inbox threads every 15 minutes (newer than 7 days, excluding "' +
          SYNCED_LABEL +
          '"), skips non-job threads missing company or role, and labels synced threads "' +
          SYNCED_LABEL +
          '".'
      )
    )
    .addWidget(
      CardService.newTextButton()
        .setText(autoSyncOn ? 'Turn off 15-min auto-sync' : 'Turn on 15-min auto-sync')
        .setOnClickAction(toggleAction)
    )
    .addWidget(
      CardService.newTextButton()
        .setText('Sync matching emails now')
        .setOnClickAction(CardService.newAction().setFunctionName('runAutoSyncNow'))
    );

  const infoSection = CardService.newCardSection()
    .setHeader('Endpoint')
    .addWidget(
      CardService.newTextParagraph().setText(
        'Outbound requests are restricted by urlFetchWhitelist to:\n' + DEFAULT_CAPTURE_URL
      )
    );

  return CardService.newCardBuilder()
    .setHeader(CardService.newCardHeader().setTitle('LifeOS Capture Settings'))
    .addSection(authSection)
    .addSection(syncSection)
    .addSection(infoSection)
    .build();
}

function showSettings(e) {
  const card = buildSettingsCard_();
  if (getParam_(e, 'nav') === 'push') {
    return CardService.newActionResponseBuilder()
      .setNavigation(CardService.newNavigation().pushCard(card))
      .build();
  }
  return CardService.newUniversalActionResponseBuilder()
    .displayAddOnCards([card])
    .build();
}

function saveSettings(e) {
  const token = getFormValue_(e, 'token').trim();
  if (!token) {
    return notify_('Paste a LifeOS Capture Token before saving.');
  }
  if (!TOKEN_PATTERN.test(token)) {
    return notify_('Invalid token format — copy the full lifeos_cap_ token from LifeOS Connections.');
  }

  PropertiesService.getUserProperties().setProperty(CAPTURE_PROP_KEY, token);
  return notifyAndUpdateCard_('Saved token (' + maskToken_(token) + ').', buildSettingsCard_());
}

function clearToken() {
  const props = PropertiesService.getUserProperties();
  props.deleteProperty(CAPTURE_PROP_KEY);
  props.setProperty(AUTO_SYNC_PROPERTY, 'false');
  try {
    deleteAutoSyncTriggers_();
  } catch (err) {
    // Ignore trigger cleanup errors when clearing token.
  }
  return notifyAndUpdateCard_('Capture Token cleared and auto-sync turned off.', buildSettingsCard_());
}

function toggleAutoSync(e) {
  const enableParam = getParam_(e, 'enable');
  const shouldEnable = enableParam ? enableParam === 'true' : !isAutoSyncEnabled_();
  const props = PropertiesService.getUserProperties();

  if (shouldEnable) {
    if (!getUserToken_()) {
      return notify_('Save your LifeOS Capture Token before turning on auto-sync.');
    }
    deleteAutoSyncTriggers_();
    ScriptApp.newTrigger(AUTO_SYNC_HANDLER).timeBased().everyMinutes(15).create();
    props.setProperty(AUTO_SYNC_PROPERTY, 'true');
    return notifyAndUpdateCard_('15-minute automatic Gmail sync enabled.', buildSettingsCard_());
  }

  deleteAutoSyncTriggers_();
  props.setProperty(AUTO_SYNC_PROPERTY, 'false');
  return notifyAndUpdateCard_('15-minute automatic Gmail sync disabled.', buildSettingsCard_());
}

function runAutoSyncNow() {
  if (!getUserToken_()) {
    return notify_('Save your LifeOS Capture Token in settings first.');
  }

  const summary = autoSyncJobEmails();
  const message =
    'Auto-sync complete: ' +
    summary.synced +
    ' synced, ' +
    summary.skipped +
    ' skipped' +
    (summary.failed ? ', ' + summary.failed + ' failed' : '') +
    '.';
  return notifyAndUpdateCard_(message, buildSettingsCard_());
}

function autoSyncJobEmails() {
  const token = getUserToken_();
  if (!token || !TOKEN_PATTERN.test(token)) {
    return { synced: 0, skipped: 0, failed: 0, reason: 'missing_token' };
  }

  const threads = GmailApp.search(AUTO_SYNC_QUERY, 0, AUTO_SYNC_BATCH_LIMIT);
  let synced = 0;
  let skipped = 0;
  let failed = 0;

  for (let i = 0; i < threads.length; i += 1) {
    const thread = threads[i];
    const messages = thread.getMessages();
    if (!messages || messages.length === 0) {
      skipped += 1;
      continue;
    }

    const latest = messages[messages.length - 1];
    const receivedIso = formatDateIso_(latest.getDate());
    const parsed = extractFromMessage_(
      latest.getSubject(),
      latest.getPlainBody().slice(0, MAX_BODY_CHARS),
      receivedIso
    );

    if (!parsed.company || !parsed.role) {
      skipped += 1;
      continue;
    }

    const result = postCapturePayload_(parsed, token);
    if (result.ok) {
      applySyncedLabel_(thread);
      synced += 1;
    } else {
      failed += 1;
      if (result.status === 401 || result.status === 403 || result.status === 429) {
        break;
      }
    }
  }

  return { synced: synced, skipped: skipped, failed: failed };
}
