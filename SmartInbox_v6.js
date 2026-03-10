/**
 * ============================================================
 * Ultimate Smart Inbox Automation
 * Version: 6.3.0
 * ============================================================
 *
 * ERSTE SCHRITTE (Reihenfolge einhalten!):
 *  1. bootstrapOnboarding()  → Posteingang analysieren, Kategorien vorschlagen
 *  2. acceptSuggestions()    → Vorgeschlagene Kategorien aktivieren
 *  3. setupTrigger()         → Automatisierung starten
 *
 * LAUFZEIT-FUNKTIONEN (automatisch):
 *  runStateMachine()         → alle 5 Min: Scoring + Archivierung
 *  learnFromManualSorting()  → täglich 03:00 Uhr: Selbstlernen
 *
 * WARTUNG:
 *  showLastScores()          → Letzte Scoring-Entscheidungen anzeigen
 *  showLearnedSenders()      → Gelernte Absender anzeigen
 *  showStatus()              → Aktuellen State + Stats anzeigen
 *  resetLearnedSenders(key)  → Falsch Gelerntes zurücksetzen ('ALL' für alles)
 *
 * EINMALIGE AKTIONEN (Neustart / Aufräumen):
 *  catchOrphans()            → "Der Nachtwächter": Findet archivierte Mails ohne Label
 *  archiveAlreadyLabeled()   → Archiviert alle bereits gelabelten Mails (leert Inbox)
 *  reprocessAll()            → Entfernt alle Labels → Scoring läuft neu drüber
 *
 * LEGACY-KOMPATIBILITÄT:
 *  runSmartInboxLive()       → Alias für runStateMachine (alter Trigger läuft weiter)
 *
 * HINWEIS GMAIL-TABS: Social, Promotions, Updates, Forums in Gmail-Settings
 *  deaktivieren! → Einstellungen → Posteingang → Kategorien → alle aus.
 *  Sie kämpfen sonst gegen dieses System.
 * ============================================================
 */


// ============================================================
// SYSTEM-KONFIGURATION
// ============================================================

// Semantic versioning – wird bei jedem git-Tag automatisch referenziert
const VERSION = '6.3.0';

const CFG = {
  TIMEOUT_MS:           5 * 60 * 1000, // 5 Min aktives Limit
  BATCH_SIZE:           40,            // Threads pro Scoring-Runde
  ORPHAN_BATCH:         100,           // Threads pro Nachtwächter-Runde
  MIN_SCORE:            15,            // Unter diesem Score → Fokus
  LEARNED_EXACT_SCORE:  65,            // Exakt gelernte Adresse
  LEARNED_DOMAIN_SCORE: 35,            // Gelernte Domain
  BOOTSTRAP_SCAN:       300,           // Mails beim Onboarding analysieren
  BOOTSTRAP_MIN_COUNT:  4,             // Mind. X Mails für Kategorie-Vorschlag
  BOOTSTRAP_MAX_CATS:   3,             // Max. persönliche Kategorien
  STATE_KEY:            'SM_STEP_V6',
  AUDIT_KEY:            'SCORE_AUDIT_V6',
  SUGGESTIONS_KEY:      'BOOTSTRAP_SUGGESTIONS',
  DYN_CATS_KEY:         'DYNAMIC_CATEGORIES',
  ARCHIVE_ALL:          true,          // true = Zero Inbox (alles verlässt Posteingang)
};

const FREEMAIL_DOMAINS = new Set([
  'gmail.com','googlemail.com','web.de','gmx.de','gmx.net','gmx.at',
  'gmx.ch','hotmail.com','hotmail.de','outlook.com','outlook.de',
  'yahoo.com','yahoo.de','icloud.com','me.com','mac.com','t-online.de',
  'freenet.de','posteo.de','mailbox.org','protonmail.com','proton.me'
]);


// ============================================================
// BASIS-KATEGORIEN
// ============================================================

const BASE_CATEGORIES = {

  purge: {
    labelName: '🗑️ Shredder',
    archive:   true,
    dynamic:   false,
    rules: [
      { type: 'from_domain',      value: 'libify.com',                                       score: 100 },
      { type: 'subject_regex',    value: /\b(zugestellt|storniert)\b/i,                      score: 100 },
      { type: 'subject_regex',    value: /\b(verify|verification)\b/i,                       score:  80, maxAgeDays: 1 },
      { type: 'from_username',    value: /mailer-daemon|postmaster|bounce/i,                 score:  95 },
    ]
  },

  codes: {
    labelName: '🛡️ Logins & Codes',
    archive:   false,
    dynamic:   false,
    rules: [
      { type: 'from_exact',       value: 'appleid@id.apple.com',                             score: 100 },
      { type: 'from_domain',      value: 'steampowered.com',                                 score: 100 },
      { type: 'from_domain',      value: 'discord.com',                                      score:  90 },
      { type: 'from_domain',      value: 'account.netflix.com',                              score: 100 },
      { type: 'from_domain',      value: 'verify.signin.aws',                                score: 100 },
      { type: 'subject_regex',    value: /\b(2fa|otp|einmalpasswort|sicherheitscode|bestätigungscode|authentifizierung)\b/i, score: 80 },
      { type: 'subject_regex',    value: /\b(passwort|password|reset|zurücksetzen|anmeldeversuch)\b/i, score: 60 },
      { type: 'from_username',    value: /security|auth|verify|login|signin|account/i,       score:  30 },
    ]
  },

  honey: {
    labelName: '🐝 Telliger Honig',
    archive:   false,
    dynamic:   false,
    rules: [
      { type: 'subject_regex',    value: /honigbestellung/i,                                 score: 100 },
      { type: 'from_domain',      value: 'telliger.de',                                      score: 100 },
    ]
  },

  shopping: {
    labelName: '📦 Shopping & Logistik',
    archive:   false,
    dynamic:   false,
    rules: [
      { type: 'from_domain',      value: 'amazon.de',                                        score: 100 },
      { type: 'from_domain',      value: 'amazon.com',                                       score: 100 },
      { type: 'from_domain',      value: 'dhl.de',                                           score:  90 },
      { type: 'from_domain',      value: 'dpd.de',                                           score:  90 },
      { type: 'from_domain',      value: 'hermes.de',                                        score:  90 },
      { type: 'from_domain',      value: 'ups.com',                                          score:  90 },
      { type: 'from_domain',      value: 'fedex.com',                                        score:  90 },
      { type: 'from_domain',      value: 'gls-group.eu',                                     score:  90 },
      { type: 'from_domain',      value: 'ebay.de',                                          score:  85 },
      { type: 'from_domain',      value: 'audible.de',                                       score:  85 },
      { type: 'from_domain',      value: 'audible.com',                                      score:  85 },
      { type: 'from_domain',      value: 'paypal.de',                                        score:  70 },
      { type: 'from_domain',      value: 'paypal.com',                                       score:  70 },
      { type: 'subject_regex',    value: /\b(bestellung|versandbestätigung|versand|lieferung|paket|tracking|sendung|order confirmed)\b/i, score: 60 },
      { type: 'from_username',    value: /shop|order|versand|shipping/i,                     score:  25 },
      { type: 'header_x_mailer',  value: /magento|shopify|woocommerce/i,                     score:  40 },
    ]
  },

  finance: {
    labelName: '🧾 Verträge & Finanzen',
    archive:   true,
    dynamic:   false,
    rules: [
      { type: 'from_exact',       value: 'payments-noreply@google.com',                      score: 100 },
      { type: 'from_domain',      value: 'check24.de',                                       score: 100 },
      { type: 'from_domain',      value: 'tibber.com',                                       score: 100 },
      { type: 'from_domain',      value: 'surfshark.com',                                    score: 100 },
      { type: 'from_domain',      value: 'elster.de',                                        score: 100 },
      { type: 'from_domain',      value: 'anthropic.com',                                    score:  90 },
      { type: 'subject_regex',    value: /\b(rechnung|invoice|lastschrift|steuer|versicherung|beitrag|abrechnung|kontoauszug|kündigung|vertrag)\b/i, score: 65 },
      { type: 'from_username',    value: /billing|invoice|payment|rechnung|finance/i,        score:  35 },
      { type: 'header_list_id',   value: /billing|invoice|payment|finance/i,                 score:  30 },
    ]
  },

  it: {
    labelName: '⚙️ IT & Smart Home',
    archive:   true,
    dynamic:   false,
    rules: [
      { type: 'from_domain',      value: 'github.com',                                       score: 100 },
      { type: 'from_domain',      value: 'amazonaws.com',                                    score: 100 },
      { type: 'from_domain',      value: 'tuya.com',                                         score: 100 },
      { type: 'from_domain',      value: 'homematic-forum.de',                               score: 100 },
      { type: 'from_domain',      value: 'blinkforhome.com',                                 score: 100 },
      { type: 'from_domain',      value: 'gitlab.com',                                       score:  90 },
      { type: 'from_domain',      value: 'docker.com',                                       score:  90 },
      { type: 'from_domain',      value: 'cloudflare.com',                                   score:  90 },
      { type: 'from_domain',      value: 'hetzner.com',                                      score:  90 },
      { type: 'from_domain',      value: 'netcup.de',                                        score:  90 },
      { type: 'subject_regex',    value: /\b(alert|warning|error|failed|deployment|pipeline|build|commit|pull request|merge|issue|server|ssl|cert|expir|monitor)\b/i, score: 55 },
      { type: 'from_username',    value: /noreply|alert|monitor|system|admin|ops/i,          score:  20 },
      { type: 'from_username',    value: /cloudplatform|appspot|firebase|cloudbuild/i,       score:  70 },
      { type: 'header_x_mailer',  value: /github|gitlab|jenkins|travis|circleci/i,           score:  50 },
    ]
  },

  updates: {
    labelName: '📰 Updates',
    archive:   true,
    dynamic:   false,
    rules: [
      { type: 'from_domain',      value: 'gelbe-liste.de',                                   score: 100 },
      { type: 'from_exact',       value: 'notify-noreply@google.com',                        score: 100 },
      { type: 'from_domain',      value: 'alleangeln.de',                                    score: 100 },
      { type: 'header_present',   header: 'List-Unsubscribe',                                score:  45 },
      { type: 'header_present',   header: 'List-ID',                                         score:  40 },
      { type: 'header_precedence',value: 'bulk',                                             score:  35 },
      { type: 'from_username',    value: /newsletter|news|update|info|digest|weekly|daily/i, score:  40 },
      { type: 'subject_regex',    value: /\b(newsletter|digest|weekly|rundschreiben|ausgabe)\b/i, score: 35 },
      { type: 'header_x_mailer',  value: /mailchimp|klaviyo|sendgrid|brevo|sendinblue|hubspot/i, score: 50 },
    ]
  },

  health: {
    labelName: '🩺 Gesundheit & Therapie',
    archive:   false,
    dynamic:   false,
    rules: [
      { type: 'from_exact',       value: 'juergen.schichterich@googlemail.com',              score: 100 },
      { type: 'from_domain',      value: 'salus-bad-nauheim.de',                             score: 100 },
      { type: 'from_domain',      value: 'bloomwell.de',                                     score: 100 },
      { type: 'subject_regex',    value: /\b(termin|behandlung|therapie|rezept|arzt|klinik|praxis|kranken|apotheke)\b/i, score: 50 },
    ]
  }
};


// ============================================================
// BOOTSTRAP: KEYWORD- UND DOMAIN-DICTIONARY (lokaler Fallback)
// Community-Version wird beim Bootstrap von GitHub geladen.
// ============================================================

const KEYWORD_DICT = {
  miete:          { label: '🏠 Wohnen',          archive: true  },
  nebenkosten:    { label: '🏠 Wohnen',          archive: true  },
  hausverwaltung: { label: '🏠 Wohnen',          archive: true  },
  mietvertrag:    { label: '🏠 Wohnen',          archive: true  },
  immobilien:     { label: '🏠 Wohnen',          archive: true  },
  wohnung:        { label: '🏠 Wohnen',          archive: true  },
  kita:           { label: '👨‍👩‍👧 Familie',       archive: false },
  schule:         { label: '👨‍👩‍👧 Familie',       archive: false },
  kindergarten:   { label: '👨‍👩‍👧 Familie',       archive: false },
  eltern:         { label: '👨‍👩‍👧 Familie',       archive: false },
  verein:         { label: '⚽ Vereine & Sport', archive: false },
  tennis:         { label: '⚽ Vereine & Sport', archive: false },
  fussball:       { label: '⚽ Vereine & Sport', archive: false },
  sport:          { label: '⚽ Vereine & Sport', archive: false },
  training:       { label: '⚽ Vereine & Sport', archive: false },
  mitgliedschaft: { label: '⚽ Vereine & Sport', archive: true  },
  flug:           { label: '✈️ Reise',           archive: false },
  hotel:          { label: '✈️ Reise',           archive: false },
  buchung:        { label: '✈️ Reise',           archive: false },
  reise:          { label: '✈️ Reise',           archive: false },
  urlaub:         { label: '✈️ Reise',           archive: false },
  behörde:        { label: '🏛️ Behörden',        archive: true  },
  amt:            { label: '🏛️ Behörden',        archive: true  },
  finanzamt:      { label: '🏛️ Behörden',        archive: true  },
  gemeinde:       { label: '🏛️ Behörden',        archive: true  },
  bescheid:       { label: '🏛️ Behörden',        archive: true  },
  bewerbung:      { label: '💼 Arbeit',          archive: false },
  stellenangebot: { label: '💼 Arbeit',          archive: false },
  gehalt:         { label: '💼 Arbeit',          archive: true  },
  lohnabrechnung: { label: '💼 Arbeit',          archive: true  },
};

const DOMAIN_DICT = {
  'immobilienscout24.de': { label: '🏠 Wohnen',          archive: true  },
  'immowelt.de':          { label: '🏠 Wohnen',          archive: true  },
  'elternnachricht.de':   { label: '👨‍👩‍👧 Familie',       archive: false },
  'booking.com':          { label: '✈️ Reise',           archive: false },
  'airbnb.com':           { label: '✈️ Reise',           archive: false },
  'ryanair.com':          { label: '✈️ Reise',           archive: false },
  'lufthansa.de':         { label: '✈️ Reise',           archive: false },
  'db.de':                { label: '✈️ Reise',           archive: false },
  'bahn.de':              { label: '✈️ Reise',           archive: false },
  'linkedin.com':         { label: '💼 Arbeit',          archive: true  },
  'xing.com':             { label: '💼 Arbeit',          archive: true  },
};

const LEARNABLE_LABELS = [
  { name: '⚙️ IT & Smart Home',      key: 'LEARNED_IT'       },
  { name: '🧾 Verträge & Finanzen',   key: 'LEARNED_FINANCE'  },
  { name: '📦 Shopping & Logistik',   key: 'LEARNED_SHOPPING' },
  { name: '📰 Updates',               key: 'LEARNED_UPDATES'  },
  { name: '🩺 Gesundheit & Therapie', key: 'LEARNED_HEALTH'   },
  { name: '🛡️ Logins & Codes',       key: 'LEARNED_CODES'    },
  { name: '🐝 Telliger Honig',        key: 'LEARNED_HONEY'    },
];


// ============================================================
// LEGACY-KOMPATIBILITÄT
// ============================================================

function runSmartInboxLive() {
  Logger.log('Legacy-Aufruf → runStateMachine()');
  runStateMachine();
}


// ============================================================
// STATE MACHINE (alle 5 Minuten)
// ============================================================

function runStateMachine() {
  const startTime = Date.now();
  const props     = PropertiesService.getUserProperties();
  const labels    = getAllLabels(props);
  let   step      = parseInt(props.getProperty(CFG.STATE_KEY) || '1');

  const stepNames = { 1: 'Shredder', 2: 'Scoring Engine' };
  Logger.log('════════════════════════════════════════');
  Logger.log('▶ Smart Inbox v' + VERSION + ' – Schritt ' + step + ': ' + stepNames[step]);
  Logger.log('   Zeit: ' + new Date().toLocaleTimeString('de-DE'));

  while (step <= 2 && !isTimedOut(startTime)) {
    const done = step === 1
      ? runShredder(labels, startTime)
      : runScoringEngine(labels, props, startTime);

    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    if (done) {
      Logger.log('✓ Schritt ' + step + ' (' + stepNames[step] + ') fertig – ' + elapsed + 's');
      step = step === 2 ? 1 : step + 1;
      props.setProperty(CFG.STATE_KEY, String(step));
      Logger.log('   → Nächster Schritt: ' + step + ' (' + stepNames[step] + ')');
    } else {
      Logger.log('⏱ Timeout nach ' + elapsed + 's – Schritt ' + step + ' läuft im nächsten Trigger weiter.');
      break;
    }
  }
  Logger.log('════════════════════════════════════════');
}


// ============================================================
// SCHRITT 1: SHREDDER
// ============================================================

function runShredder(labels, startTime) {
  const queries = [
    { q: 'in:inbox (from:libify.com OR subject:zugestellt OR subject:storniert)', archive: true },
    { q: 'in:inbox (subject:verify OR subject:verification) older_than:1d',       archive: true },
  ];

  Logger.log('🗑️  Shredder läuft (' + queries.length + ' Queries)...');
  let allEmpty = true;
  for (const { q, archive } of queries) {
    if (isTimedOut(startTime)) { Logger.log('   ⏱ Shredder unterbrochen (Timeout)'); return false; }
    if (batchProcess(q, labels.purge, archive)) allEmpty = false;
  }
  if (allEmpty) Logger.log('   ✓ Shredder: Nichts zu tun.');
  return allEmpty;
}


// ============================================================
// SCHRITT 2: SCORING ENGINE – BULK OPTIMIERT
// ============================================================

function runScoringEngine(labels, props, startTime) {
  const learnedMap  = buildLearnedMap(props);
  const dynamicCats = loadDynamicCategories(props);
  const allCats     = mergeCategories(dynamicCats);
  const audit       = [];

  const excludes = buildExcludeQuery(labels);
  const threads  = GmailApp.search('in:inbox ' + excludes, 0, CFG.BATCH_SIZE);

  if (threads.length === 0) {
    Logger.log('📭 Posteingang leer – nichts zu tun.');
    return true;
  }

  Logger.log('📬 ' + threads.length + ' Thread(s) im Batch (max ' + CFG.BATCH_SIZE + ')');

  const bulkLabels  = {};
  const bulkArchive = [];
  let scoredCount   = 0;
  let fokusCount    = 0;
  let timedOut      = false;

  for (const thread of threads) {
    if (isTimedOut(startTime)) { timedOut = true; break; }

    try {
      const signals = extractSignals(thread);
      const scores  = scoreThread(signals, allCats, learnedMap);
      const winner  = pickWinner(scores);
      const catKey  = winner ? winner.key : 'fokus';
      if (catKey === 'fokus') fokusCount++;

      if (!bulkLabels[catKey]) bulkLabels[catKey] = [];
      bulkLabels[catKey].push(thread);

      const shouldArchive = CFG.ARCHIVE_ALL || (winner && (allCats[winner.key] || {}).archive);
      if (shouldArchive) bulkArchive.push(thread);

      const scoreStr = winner ? winner.score + 'pt via ' + winner.breakdown.slice(0,3).join('+') : '–';
      Logger.log('   ' + catKey.padEnd(12) + ' | ' + scoreStr.padEnd(30) + ' | ' + signals.fullEmail);

      audit.push({
        from:    signals.fullEmail,
        subject: signals.subjectRaw.substring(0, 55),
        category:catKey,
        score:   winner ? winner.score : 0,
        signals: winner ? winner.breakdown.slice(0, 5) : ['no_match→fokus']
      });
      scoredCount++;

    } catch (e) {
      Logger.log('   FEHLER: ' + e.message);
    }
  }

  Logger.log('─────────────────────────────────────────');
  Logger.log('📊 Ergebnis: ' + scoredCount + ' gescort, ' + fokusCount + ' → Fokus, ' + bulkArchive.length + ' → Archiv');
  const labelSummary = Object.entries(bulkLabels).map(([k,v]) => k + ':' + v.length).join('  ');
  Logger.log('   Verteilung: ' + labelSummary);

  Logger.log('💾 Schreibe Labels...');
  for (const [key, tArr] of Object.entries(bulkLabels)) {
    if (tArr.length === 0) continue;
    const labelObj  = labels[key] || labels.fokus;
    const labelName = labelObj.getName();
    chunkArray(tArr, 100).forEach(batch => labelObj.addToThreads(batch));
    Logger.log('   ✓ ' + labelName + ' ← ' + tArr.length + ' Thread(s)');
  }

  if (bulkArchive.length > 0) {
    chunkArray(bulkArchive, 100).forEach(batch => GmailApp.moveThreadsToArchive(batch));
    Logger.log('   ✓ Archiviert: ' + bulkArchive.length + ' Thread(s)');
  }

  saveAuditLog(props, audit);

  if (timedOut) Logger.log('⏱ Batch nach ' + scoredCount + '/' + threads.length + ' Mails unterbrochen – wird fortgesetzt.');
  return !timedOut && threads.length < CFG.BATCH_SIZE;
}


// ============================================================
// SIGNAL-EXTRAKTION
// ============================================================

function extractSignals(thread) {
  const msg     = thread.getMessages()[0];
  const fromRaw = msg.getFrom();
  const subject = msg.getSubject() || '';
  const date    = msg.getDate();

  const emailMatch = fromRaw.match(/<([^>]+)>/);
  const fullEmail  = (emailMatch ? emailMatch[1] : fromRaw.trim()).toLowerCase();
  const atIdx      = fullEmail.indexOf('@');
  const username   = atIdx > -1 ? fullEmail.substring(0, atIdx) : fullEmail;
  const domain     = atIdx > -1 ? fullEmail.substring(atIdx + 1) : '';

  const returnPath   = getHeaderSafe(msg, 'Return-Path').toLowerCase();
  const rpMatch      = returnPath.match(/@([^>]+)>?/);
  const returnDomain = rpMatch ? rpMatch[1] : '';

  return {
    fullEmail, username, domain, returnDomain,
    subject:         subject.toLowerCase(),
    subjectRaw:      subject,
    ageDays:         (Date.now() - date.getTime()) / 86400000,
    listUnsubscribe: !!getHeaderSafe(msg, 'List-Unsubscribe'),
    listId:          getHeaderSafe(msg, 'List-ID').toLowerCase(),
    precedence:      getHeaderSafe(msg, 'Precedence').toLowerCase(),
    xMailer:         getHeaderSafe(msg, 'X-Mailer').toLowerCase(),
    // Lazy: Body nur laden wenn eine Regel ihn wirklich braucht
    getBody: () => { try { return msg.getPlainBody().toLowerCase(); } catch(e) { return ''; } }
  };
}


// ============================================================
// SCORING
// ============================================================

function scoreThread(signals, allCats, learnedMap) {
  const results = {};
  for (const [key, cat] of Object.entries(allCats)) {
    let total = 0;
    const breakdown = [];
    for (const rule of (cat.rules || [])) {
      if (rule.maxAgeDays !== undefined && signals.ageDays <= rule.maxAgeDays) continue;
      if (rule.minAgeDays !== undefined && signals.ageDays  < rule.minAgeDays) continue;
      const hit = evalRule(rule, signals);
      if (hit > 0) { total += hit; breakdown.push(rule.type + '(' + hit + ')'); }
    }
    const learned = learnedMap[key] || { exact: [], domains: [] };
    if (learned.exact.includes(signals.fullEmail)) {
      total += CFG.LEARNED_EXACT_SCORE;
      breakdown.push('learned_exact(' + CFG.LEARNED_EXACT_SCORE + ')');
    } else if (signals.domain && learned.domains.some(d => signals.domain.includes(d))) {
      total += CFG.LEARNED_DOMAIN_SCORE;
      breakdown.push('learned_domain(' + CFG.LEARNED_DOMAIN_SCORE + ')');
    }
    if (total > 0) results[key] = { total, breakdown };
  }
  return results;
}

function evalRule(rule, signals) {
  switch (rule.type) {
    case 'from_exact':        return signals.fullEmail === rule.value.toLowerCase() ? rule.score : 0;
    case 'from_domain':       return (signals.domain.includes(rule.value) || signals.returnDomain.includes(rule.value)) ? rule.score : 0;
    case 'from_username':     return rule.value.test(signals.username)  ? rule.score : 0;
    case 'subject_regex':     return rule.value.test(signals.subject)   ? rule.score : 0;
    case 'header_present':
      if (rule.header === 'List-Unsubscribe') return signals.listUnsubscribe ? rule.score : 0;
      if (rule.header === 'List-ID')          return signals.listId          ? rule.score : 0;
      return 0;
    case 'header_list_id':    return rule.value.test(signals.listId)    ? rule.score : 0;
    case 'header_precedence': return signals.precedence.includes(rule.value) ? rule.score : 0;
    case 'header_x_mailer':   return rule.value.test(signals.xMailer)   ? rule.score : 0;
    case 'body_regex':        return rule.value.test(signals.getBody())  ? rule.score : 0;
    default: return 0;
  }
}

function pickWinner(scores) {
  let best = null;
  for (const [key, data] of Object.entries(scores)) {
    if (data.total < CFG.MIN_SCORE) continue;
    if (!best || data.total > best.score) best = { key, score: data.total, breakdown: data.breakdown };
  }
  return best;
}


// ============================================================
// BOOTSTRAP ONBOARDING
// ============================================================

function bootstrapOnboarding() {
  Logger.log('════════════════════════════════════════');
  Logger.log('🔍 Bootstrap Onboarding gestartet...');
  Logger.log('   Ziel: Finde persönliche Cluster in den letzten ' + CFG.BOOTSTRAP_SCAN + ' Mails.');
  Logger.log('   (Nur Metadaten – kein Mailinhalt verlässt deinen Account)');

  const props = PropertiesService.getUserProperties();

  // Community-Dictionary von GitHub laden, lokaler Fallback wenn nicht erreichbar
  let activeKeywordDict = KEYWORD_DICT;
  let activeDomainDict  = DOMAIN_DICT;
  try {
    const resp = UrlFetchApp.fetch(
      'https://raw.githubusercontent.com/johnbubak/smart-inbox-automation/main/categories.json',
      { muteHttpExceptions: true }
    );
    if (resp.getResponseCode() === 200) {
      const remote = JSON.parse(resp.getContentText());
      if (remote.keywords) activeKeywordDict = Object.assign({}, KEYWORD_DICT, remote.keywords);
      if (remote.domains)  activeDomainDict  = Object.assign({}, DOMAIN_DICT,  remote.domains);
      Logger.log('   ✓ Community-Dictionary von GitHub geladen (' +
        Object.keys(activeKeywordDict).length + ' Keywords, ' +
        Object.keys(activeDomainDict).length  + ' Domains)');
    }
  } catch (e) {
    Logger.log('   ℹ️ Community-Dict nicht erreichbar – nutze lokales Fallback. (' + e.message + ')');
  }

  Logger.log('   Lade ' + CFG.BOOTSTRAP_SCAN + ' Mails aus dem Posteingang...');
  const threads  = GmailApp.search('in:inbox', 0, CFG.BOOTSTRAP_SCAN);
  const clusters = {};

  // Nur From + Subject – keine getHeader()-Calls (spart ~1.200 API-Calls)
  threads.forEach(thread => {
    try {
      const msg        = thread.getMessages()[0];
      const fromRaw    = msg.getFrom();
      const subject    = (msg.getSubject() || '').toLowerCase();
      const emailMatch = fromRaw.match(/<([^>]+)>/);
      const fullEmail  = (emailMatch ? emailMatch[1] : fromRaw.trim()).toLowerCase();
      const domain     = fullEmail.includes('@') ? fullEmail.split('@')[1] : '';

      const isBaseCategory = Object.values(BASE_CATEGORIES).some(cat =>
        (cat.rules || []).some(r =>
          (r.type === 'from_domain' && domain.includes(r.value)) ||
          (r.type === 'from_exact'  && fullEmail === r.value)
        )
      );
      if (isBaseCategory) return;

      const clusterKey = FREEMAIL_DOMAINS.has(domain) ? fullEmail : domain;
      if (!clusterKey) return;

      if (!clusters[clusterKey]) clusters[clusterKey] = { count: 0, subjects: [], domain };
      clusters[clusterKey].count++;
      if (clusters[clusterKey].subjects.length < 10) clusters[clusterKey].subjects.push(subject);
    } catch (e) {}
  });

  const topClusters = Object.entries(clusters)
    .filter(([, v]) => v.count >= CFG.BOOTSTRAP_MIN_COUNT)
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 10);

  if (topClusters.length === 0) {
    Logger.log('   ℹ️ Keine unbekannten Cluster gefunden – Basis-Kategorien decken alles ab.');
    Logger.log('════════════════════════════════════════');
    return;
  }

  Logger.log('   Mappe ' + topClusters.length + ' Cluster auf Kategorien...');
  const suggestions = [];
  const usedLabels  = new Set();
  const stopwords   = new Set(['re','fwd','aw','wg','ihr','ihre','sie','und','der','die','das','für','mit','von','bei','auf','ist','ein','eine','an','des','dem','den','zu','im','am','aus','als','oder','auch','wie','wird','hat','kann','dein','deine','wir','uns','ich']);

  for (const [clusterKey, data] of topClusters) {
    if (suggestions.length >= CFG.BOOTSTRAP_MAX_CATS) break;
    let bestMatch = null;

    if (activeDomainDict[data.domain]) bestMatch = activeDomainDict[data.domain];

    if (!bestMatch) {
      const wordFreq = {};
      data.subjects.forEach(subj => {
        subj.split(/[\s,.:;!?()[\]]/g).forEach(word => {
          const w = word.replace(/[^a-züöäß]/g, '');
          if (w.length > 3 && !stopwords.has(w)) wordFreq[w] = (wordFreq[w] || 0) + 1;
        });
      });
      const topWords = Object.entries(wordFreq).sort((a,b) => b[1]-a[1]).slice(0,8).map(e => e[0]);
      for (const word of topWords) {
        if (activeKeywordDict[word] && !usedLabels.has(activeKeywordDict[word].label)) {
          bestMatch = activeKeywordDict[word];
          break;
        }
      }
    }

    if (bestMatch && !usedLabels.has(bestMatch.label)) {
      usedLabels.add(bestMatch.label);
      suggestions.push({
        labelName: bestMatch.label,
        archive:   bestMatch.archive,
        clusterKey, count: data.count, domains: [data.domain]
      });
    }
  }

  props.setProperty(CFG.SUGGESTIONS_KEY, JSON.stringify(suggestions));

  Logger.log('\n✅ Bootstrap abgeschlossen!');
  Logger.log('════════════════════════════════════════');
  if (suggestions.length === 0) {
    Logger.log('   Keine zusätzlichen Kategorien nötig.');
  } else {
    Logger.log('   Vorgeschlagene persönliche Kategorien:\n');
    suggestions.forEach((s, i) => {
      Logger.log('   ' + (i+1) + '. ' + s.labelName);
      Logger.log('      Absender: ' + s.clusterKey + ' (' + s.count + ' Mails)');
      Logger.log('      Archivieren: ' + (s.archive ? 'ja' : 'nein'));
    });
    Logger.log('\n   → Führe acceptSuggestions() aus um zu aktivieren.');
  }
  Logger.log('════════════════════════════════════════');
}

function acceptSuggestions() {
  const props       = PropertiesService.getUserProperties();
  const suggestions = JSON.parse(props.getProperty(CFG.SUGGESTIONS_KEY) || '[]');
  Logger.log('════════════════════════════════════════');

  if (suggestions.length === 0) {
    Logger.log('❌ Keine Vorschläge gefunden. Erst bootstrapOnboarding() ausführen.');
    Logger.log('════════════════════════════════════════');
    return;
  }

  const existing = loadDynamicCategories(props);
  let added = 0;

  suggestions.forEach(s => {
    const key = 'dyn_' + s.labelName.replace(/[^a-zA-Z0-9]/g, '_').toLowerCase();
    if (existing[key]) { Logger.log('   ℹ️ Bereits aktiv: ' + s.labelName); return; }
    existing[key] = {
      labelName: s.labelName, archive: s.archive, dynamic: true,
      rules: s.domains.map(d => ({ type: 'from_domain', value: d, score: 80 }))
    };
    getOrCreateLabel(s.labelName);
    added++;
    Logger.log('   ✓ Aktiviert: ' + s.labelName);
  });

  saveDynamicCategories(props, existing);
  props.deleteProperty(CFG.SUGGESTIONS_KEY);
  Logger.log('\n✅ ' + added + ' Kategorie(n) aktiviert → jetzt setupTrigger() ausführen.');
  Logger.log('════════════════════════════════════════');
}


// ============================================================
// LERN-FUNKTION (täglich 03:00 Uhr) – BULK OPTIMIERT
// ============================================================

function learnFromManualSorting() {
  Logger.log('════════════════════════════════════════');
  Logger.log('🧠 Lernlauf gestartet (Self-Learning)');
  const props   = PropertiesService.getUserProperties();
  const allCats = mergeCategories(loadDynamicCategories(props));
  let total     = 0;

  const learnTargets = [
    ...LEARNABLE_LABELS,
    ...Object.entries(loadDynamicCategories(props)).map(([key, cat]) => ({
      name: cat.labelName, key: 'LEARNED_' + key.toUpperCase()
    }))
  ];

  Logger.log('   Prüfe ' + learnTargets.length + ' Ordner auf manuell verschobene Mails...');

  learnTargets.forEach(config => {
    try {
      const gmailLabel = GmailApp.getUserLabelByName(config.name);
      if (!gmailLabel) return;

      const catKey       = config.key.replace('LEARNED_', '').toLowerCase();
      const catConfig    = allCats[catKey] || {};
      const knownDomains = (catConfig.rules || [])
        .filter(r => r.type === 'from_domain' || r.type === 'from_exact')
        .map(r => r.value);

      let learned = loadLearnedSenders(props, config.key);
      const threads = gmailLabel.getThreads(0, 50);
      if (threads.length === 0) return;

      // BULK FETCH: 1 API-Call für alle 50 Threads
      const allMessages    = GmailApp.getMessagesForThreads(threads);
      let learnedThisRound = 0;

      threads.forEach((thread, idx) => {
        try {
          const msg        = allMessages[idx][0];
          const fromRaw    = msg.getFrom();
          const emailMatch = fromRaw.match(/<([^>]+)>/);
          const email      = (emailMatch ? emailMatch[1] : fromRaw.trim()).toLowerCase();

          if (!email.includes('@') || knownDomains.some(d => email.includes(d)) || learned.includes(email)) return;

          learned.push(email);
          total++;
          learnedThisRound++;
          Logger.log('   + Gelernt [' + config.name + ']: ' + email);
        } catch (e) {}
      });

      if (learnedThisRound > 0) saveLearnedSenders(props, config.key, learned);
    } catch (e) { Logger.log('   FEHLER learn (' + config.name + '): ' + e.message); }
  });

  Logger.log('✅ Lernlauf abgeschlossen: ' + total + ' neue Absender gespeichert.');
  Logger.log('════════════════════════════════════════');
}


// ============================================================
// INSTALLATION
// ============================================================

function setupTrigger() {
  Logger.log('════════════════════════════════════════');
  Logger.log('⚙️  Installation wird vorbereitet...');

  const ownFunctions = [
    'runStateMachine', 'runSmartInboxLive',
    'step1_Shredder', 'step2_Sichtbar', 'step3_SkipInbox',
    'step4_Gelernt', 'step5_Fokus', 'learnFromManualSorting'
  ];
  ScriptApp.getProjectTriggers().forEach(t => {
    if (ownFunctions.includes(t.getHandlerFunction())) ScriptApp.deleteTrigger(t);
  });
  Logger.log('   ✓ Alte Trigger entfernt.');

  PropertiesService.getUserProperties().setProperty(CFG.STATE_KEY, '1');

  ScriptApp.newTrigger('runStateMachine')
    .timeBased().everyMinutes(5).create();
  Logger.log('   ✓ Scoring Engine (5-Min-Takt) aktiviert.');

  ScriptApp.newTrigger('learnFromManualSorting')
    .timeBased().everyDays(1).atHour(3).create();
  Logger.log('   ✓ Lernlauf (täglich 03:00 Uhr) aktiviert.');

  Logger.log('✅ v' + VERSION + ' installiert. Auto-Pilot ist SCHARF!');
  Logger.log('════════════════════════════════════════');
}


// ============================================================
// HILFSFUNKTIONEN
// ============================================================

function getAllLabels(props) {
  const base = {
    health:   getOrCreateLabel('🩺 Gesundheit & Therapie'),
    it:       getOrCreateLabel('⚙️ IT & Smart Home'),
    finance:  getOrCreateLabel('🧾 Verträge & Finanzen'),
    shopping: getOrCreateLabel('📦 Shopping & Logistik'),
    honey:    getOrCreateLabel('🐝 Telliger Honig'),
    codes:    getOrCreateLabel('🛡️ Logins & Codes'),
    updates:  getOrCreateLabel('📰 Updates'),
    fokus:    getOrCreateLabel('🎯 Fokus'),
    purge:    getOrCreateLabel('🗑️ Shredder'),
  };
  Object.entries(loadDynamicCategories(props)).forEach(([key, cat]) => {
    base[key] = getOrCreateLabel(cat.labelName);
  });
  return base;
}

function getOrCreateLabel(name) {
  return GmailApp.getUserLabelByName(name) || GmailApp.createLabel(name);
}

function mergeCategories(dynCats) {
  return Object.assign({}, BASE_CATEGORIES, dynCats);
}

function buildExcludeQuery(labels) {
  return Object.values(labels)
    .filter(l => l && typeof l.getName === 'function')
    .map(l => '-label:"' + l.getName() + '"')
    .join(' ');
}

function loadDynamicCategories(props) {
  try { return JSON.parse(props.getProperty(CFG.DYN_CATS_KEY) || '{}'); } catch(e) { return {}; }
}

function saveDynamicCategories(props, cats) {
  props.setProperty(CFG.DYN_CATS_KEY, JSON.stringify(cats));
}

function buildLearnedMap(props) {
  const map = {};
  LEARNABLE_LABELS.forEach(config => {
    const key    = config.key.replace('LEARNED_', '').toLowerCase();
    const emails = loadLearnedSenders(props, config.key);
    map[key] = {
      exact:   emails,
      domains: [...new Set(emails.map(e => { const i = e.indexOf('@'); return i>-1?e.substring(i+1):''; }).filter(Boolean))]
    };
  });
  return map;
}

function saveLearnedSenders(props, key, senders) {
  let i = 0;
  while (props.getProperty(key+'_'+i) !== null) { props.deleteProperty(key+'_'+i); i++; }
  chunkArray(senders, 100).forEach((chunk, idx) => props.setProperty(key+'_'+idx, JSON.stringify(chunk)));
  props.setProperty(key+'_COUNT', String(Math.ceil(senders.length / 100)));
}

function loadLearnedSenders(props, key) {
  const count = parseInt(props.getProperty(key+'_COUNT') || '0');
  let result = [];
  for (let i = 0; i < count; i++) result = result.concat(JSON.parse(props.getProperty(key+'_'+i) || '[]'));
  const legacy = props.getProperty(key);
  if (legacy && count === 0) { try { result = JSON.parse(legacy); } catch(e) {} }
  return result;
}

function batchProcess(query, labelObj, archive) {
  try {
    const threads = GmailApp.search(query, 0, 500);
    if (threads.length === 0) return false;
    chunkArray(threads, 100).forEach(batch => {
      labelObj.addToThreads(batch);
      if (archive) GmailApp.moveThreadsToArchive(batch);
    });
    Logger.log('   → ' + threads.length + ' Mails: ' + query.substring(0, 50) + '...');
    return true;
  } catch (e) { Logger.log('FEHLER batchProcess: ' + e.message); return false; }
}

function getHeaderSafe(msg, name) {
  try { return msg.getHeader(name) || ''; } catch(e) { return ''; }
}

function isTimedOut(startTime) {
  return (Date.now() - startTime) >= CFG.TIMEOUT_MS;
}

function chunkArray(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

function saveAuditLog(props, entries) {
  if (!entries.length) return;
  let log = [];
  try { log = JSON.parse(props.getProperty(CFG.AUDIT_KEY) || '[]'); } catch(e) {}
  try { props.setProperty(CFG.AUDIT_KEY, JSON.stringify(entries.concat(log).slice(0, 50))); } catch(e) {}
}


// ============================================================
// WARTUNGS-FUNKTIONEN
// ============================================================

function showStatus() {
  const props   = PropertiesService.getUserProperties();
  const dynCats = loadDynamicCategories(props);
  Logger.log('════════════════════════════════════════');
  Logger.log('=== Smart Inbox v' + VERSION + ' – Status ===');
  Logger.log('Aktueller Schritt:  ' + (props.getProperty(CFG.STATE_KEY) || '1'));
  Logger.log('Zero-Inbox-Modus:   ' + (CFG.ARCHIVE_ALL ? 'AN' : 'AUS'));
  Logger.log('Basis-Kategorien:   ' + Object.keys(BASE_CATEGORIES).length);
  Logger.log('Dyn. Kategorien:    ' + Object.keys(dynCats).length);
  if (Object.keys(dynCats).length > 0) Object.values(dynCats).forEach(c => Logger.log('  → ' + c.labelName));
  Logger.log('════════════════════════════════════════');
}

function showLastScores() {
  const props = PropertiesService.getUserProperties();
  let log = [];
  try { log = JSON.parse(props.getProperty(CFG.AUDIT_KEY) || '[]'); } catch(e) {}
  Logger.log('=== Letzte ' + log.length + ' Scoring-Entscheidungen ===\n');
  log.forEach((e, i) => {
    Logger.log(
      (i+1) + '. [' + e.category.toUpperCase() + '] Score: ' + e.score + '\n' +
      '   Von:     ' + e.from + '\n' +
      '   Betreff: ' + e.subject + '\n' +
      '   Signale: ' + (e.signals||[]).join(', ') + '\n'
    );
  });
}

function showLearnedSenders() {
  const props = PropertiesService.getUserProperties();
  Logger.log('=== Gelernte Absender ===');
  LEARNABLE_LABELS.forEach(config => {
    const s = loadLearnedSenders(props, config.key);
    Logger.log('\n' + config.name + ' (' + s.length + '):');
    s.forEach(e => Logger.log('  ' + e));
  });
}

function resetLearnedSenders(key) {
  const props = PropertiesService.getUserProperties();
  const keys  = key === 'ALL' ? LEARNABLE_LABELS.map(l => l.key) : [key];
  keys.forEach(k => {
    let i = 0;
    while (props.getProperty(k+'_'+i) !== null) { props.deleteProperty(k+'_'+i); i++; }
    props.deleteProperty(k+'_COUNT');
    props.deleteProperty(k);
    Logger.log('Reset: ' + k);
  });
}


// ============================================================
// EINMALIGE AKTIONEN (MANUELLE REPARATUR-TOOLS)
// ============================================================

/**
 * catchOrphans() – "Der Nachtwächter"
 * ─────────────────────────────────────────────────────────────
 * Sucht im gesamten Archiv nach Mails die kein Label haben
 * (weder von uns noch von Gmail), berechnet den Score neu
 * und vergibt Labels.
 * Mails die nicht zuzuordnen sind → 🎯 Fokus + zurück in Inbox.
 * Mehrfach ausführen bis "Dein Archiv ist makellos!" erscheint.
 */
function catchOrphans() {
  const startTime = Date.now();
  Logger.log('════════════════════════════════════════');
  Logger.log('🕵️  Nachtwächter gestartet: Suche Mails ohne Label...');

  const props      = PropertiesService.getUserProperties();
  const labels     = getAllLabels(props);
  const learnedMap = buildLearnedMap(props);
  const allCats    = mergeCategories(loadDynamicCategories(props));

  // Archivierte Mails ohne jegliches User-Label (kein Sent, Spam, Draft, Chat)
  const orphanQuery = '-in:inbox has:nouserlabels -in:sent -in:draft -in:trash -in:spam -in:chats';
  const threads     = GmailApp.search(orphanQuery, 0, CFG.ORPHAN_BATCH);

  if (threads.length === 0) {
    Logger.log('✅ Keine Waisenkinder gefunden. Dein Archiv ist makellos!');
    Logger.log('════════════════════════════════════════');
    return;
  }

  Logger.log('📬 ' + threads.length + ' Waisenkinder gefunden. Analysiere...');

  const bulkLabels  = {};
  const bulkToInbox = []; // Fokus-Mails zurück in Inbox
  let scoredCount   = 0;

  for (const thread of threads) {
    if (isTimedOut(startTime)) { Logger.log('⏱ Timeout – nochmal ausführen!'); break; }

    try {
      const signals = extractSignals(thread);
      const scores  = scoreThread(signals, allCats, learnedMap);
      const winner  = pickWinner(scores);
      const catKey  = winner ? winner.key : 'fokus';

      if (!bulkLabels[catKey]) bulkLabels[catKey] = [];
      bulkLabels[catKey].push(thread);

      // Ratlos → zurück in Inbox damit du es siehst
      if (catKey === 'fokus') bulkToInbox.push(thread);

      const scoreStr = winner ? winner.score + 'pt' : 'Fokus (0pt)';
      Logger.log('   ' + catKey.padEnd(12) + ' | ' + scoreStr.padEnd(14) + ' | ' + signals.fullEmail);
      scoredCount++;
    } catch (e) {
      Logger.log('   FEHLER: ' + e.message);
    }
  }

  Logger.log('─────────────────────────────────────────');
  Logger.log('💾 Ordne neu zu...');
  for (const [key, tArr] of Object.entries(bulkLabels)) {
    if (tArr.length === 0) continue;
    const labelObj = labels[key] || labels.fokus;
    chunkArray(tArr, 100).forEach(batch => labelObj.addToThreads(batch));
    Logger.log('   ✓ ' + labelObj.getName() + ' ← ' + tArr.length + ' Thread(s)');
  }

  if (bulkToInbox.length > 0) {
    chunkArray(bulkToInbox, 100).forEach(batch => GmailApp.moveThreadsToInbox(batch));
    Logger.log('   🚨 ' + bulkToInbox.length + ' "Fokus"-Mail(s) zurück in Inbox – bitte prüfen!');
  }

  Logger.log('\n✅ Nachtwächter-Batch: ' + scoredCount + ' bearbeitet.');
  Logger.log('   → Einfach nochmal ausführen bis "Archiv makellos" erscheint.');
  Logger.log('════════════════════════════════════════');
}

/**
 * archiveAlreadyLabeled()
 * ─────────────────────────────────────────────────────────────
 * Archiviert alle Mails die bereits ein Label haben aber noch
 * im Posteingang kleben. Erster Schritt beim Neustart.
 * Mehrfach ausführen bis alle Kategorien "Inbox bereits leer" melden.
 */
function archiveAlreadyLabeled() {
  const startTime = Date.now();
  const props     = PropertiesService.getUserProperties();
  const allCats   = mergeCategories(loadDynamicCategories(props));
  let totalMoved  = 0;

  Logger.log('════════════════════════════════════════');
  Logger.log('🗂️  archiveAlreadyLabeled() gestartet');
  Logger.log('   Archiviert Mails mit Label die noch im Posteingang kleben.');

  for (const [key, cat] of Object.entries(allCats)) {
    if (isTimedOut(startTime)) { Logger.log('   ⏱ Timeout – bitte nochmal ausführen!'); break; }

    try {
      const gmailLabel = GmailApp.getUserLabelByName(cat.labelName);
      if (!gmailLabel) continue;

      const threads = GmailApp.search('in:inbox label:"' + cat.labelName + '"', 0, 500);
      if (threads.length === 0) {
        Logger.log('   ✓ ' + cat.labelName + ' – Inbox bereits leer');
        continue;
      }

      chunkArray(threads, 100).forEach(batch => GmailApp.moveThreadsToArchive(batch));
      totalMoved += threads.length;
      Logger.log('   ✓ ' + cat.labelName + ' → ' + threads.length + ' archiviert');
    } catch (e) {
      Logger.log('   FEHLER (' + cat.labelName + '): ' + e.message);
    }
  }

  Logger.log('─────────────────────────────────────────');
  Logger.log('✅ Gesamt archiviert: ' + totalMoved);
  if (totalMoved > 0) Logger.log('   Falls noch Mails übrig: Einfach nochmal ausführen.');
  Logger.log('════════════════════════════════════════');
}

/**
 * reprocessAll()
 * ─────────────────────────────────────────────────────────────
 * Entfernt alle unsere Labels und schiebt alles zurück in den
 * Posteingang. Scoring Engine verarbeitet dann neu.
 * ⚠️ Bei großen Postfächern mehrfach ausführen bis "Nichts mehr zu tun".
 */
function reprocessAll() {
  const startTime = Date.now();
  const props     = PropertiesService.getUserProperties();
  const allCats   = mergeCategories(loadDynamicCategories(props));
  let totalReset  = 0;

  Logger.log('════════════════════════════════════════');
  Logger.log('🔄 reprocessAll() – Der große Reset-Knopf');
  Logger.log('   Entfernt Labels + schiebt alles zurück in die Inbox-Queue.');
  Logger.log('   ⚠️  Bei großem Postfach mehrfach ausführen!');

  for (const [key, cat] of Object.entries(allCats)) {
    if (isTimedOut(startTime)) { Logger.log('   ⏱ Timeout – bitte nochmal ausführen!'); break; }
    if (key === 'fokus') continue; // Fokus nicht reprocessen

    try {
      const gmailLabel = GmailApp.getUserLabelByName(cat.labelName);
      if (!gmailLabel) continue;

      const threads = GmailApp.search('label:"' + cat.labelName + '"', 0, 200);
      if (threads.length === 0) {
        Logger.log('   ✓ ' + cat.labelName + ' – bereits leer');
        continue;
      }

      chunkArray(threads, 100).forEach(batch => {
        gmailLabel.removeFromThreads(batch);
        GmailApp.moveThreadsToInbox(batch);
      });
      totalReset += threads.length;
      Logger.log('   🔄 ' + cat.labelName + ' → ' + threads.length + ' zurückgesetzt');
    } catch (e) {
      Logger.log('   FEHLER (' + cat.labelName + '): ' + e.message);
    }
  }

  Logger.log('─────────────────────────────────────────');
  if (totalReset === 0) {
    Logger.log('✅ Nichts mehr zu tun – alle Labels sind leer.');
    Logger.log('   Trigger läuft jetzt durch den Posteingang.');
  } else {
    Logger.log('✅ ' + totalReset + ' Thread(s) zurückgesetzt.');
    Logger.log('   → Bei großen Postfächern nochmal ausführen bis "Nichts mehr zu tun".');
    Logger.log('   → Dann läuft runStateMachine() automatisch durch.');
  }
  Logger.log('════════════════════════════════════════');
}


// ============================================================
// LABEL-ANALYSE (Szenario B: Neue Kategorien aus Fokus lernen)
// ============================================================

/**
 * analyzeLabel(labelName)
 * ─────────────────────────────────────────────────────────────
 * Wie bootstrapOnboarding(), aber für ein beliebiges Label –
 * typischerweise '🎯 Fokus'.
 *
 * Was passiert:
 *  1. Liest bis zu 300 Threads aus dem Label
 *  2. Überspringt was Basis-Kategorien bereits erklären
 *  3. Clustert Rest nach Domain / exakter Adresse (Freemail)
 *  4. Mappt Top-Cluster gegen Keyword- und Domain-Dictionary
 *  5. Schlägt bis zu 3 neue Kategorien vor
 *  6. Speichert Vorschläge → acceptSuggestions() aktiviert sie
 *
 * Aufruf: analyzeLabel('🎯 Fokus')
 */
function analyzeLabel(labelName) {
  if (!labelName) { Logger.log('❌ Kein Label angegeben. Beispiel: analyzeLabel("🎯 Fokus")'); return; }

  Logger.log('════════════════════════════════════════');
  Logger.log('🔬 analyzeLabel("' + labelName + '") gestartet');
  Logger.log('   Scanne bis zu ' + CFG.BOOTSTRAP_SCAN + ' Threads...');

  const props = PropertiesService.getUserProperties();

  // Community-Dictionary laden, lokaler Fallback
  let activeKeywordDict = KEYWORD_DICT;
  let activeDomainDict  = DOMAIN_DICT;
  try {
    const resp = UrlFetchApp.fetch(
      'https://raw.githubusercontent.com/johnbubak/smart-inbox-automation/main/categories.json',
      { muteHttpExceptions: true }
    );
    if (resp.getResponseCode() === 200) {
      const remote = JSON.parse(resp.getContentText());
      if (remote.keywords) activeKeywordDict = Object.assign({}, KEYWORD_DICT, remote.keywords);
      if (remote.domains)  activeDomainDict  = Object.assign({}, DOMAIN_DICT,  remote.domains);
      Logger.log('   ✓ Community-Dictionary geladen.');
    }
  } catch (e) {
    Logger.log('   ℹ️ Lokales Fallback-Dictionary wird verwendet.');
  }

  const gmailLabel = GmailApp.getUserLabelByName(labelName);
  if (!gmailLabel) {
    Logger.log('❌ Label "' + labelName + '" nicht gefunden.');
    Logger.log('════════════════════════════════════════');
    return;
  }

  const threads  = gmailLabel.getThreads(0, CFG.BOOTSTRAP_SCAN);
  Logger.log('   ' + threads.length + ' Threads gefunden.');

  const clusters = {};
  const allCats  = mergeCategories(loadDynamicCategories(props));

  threads.forEach(thread => {
    try {
      const msg        = thread.getMessages()[0];
      const fromRaw    = msg.getFrom();
      const subject    = (msg.getSubject() || '').toLowerCase();
      const emailMatch = fromRaw.match(/<([^>]+)>/);
      const fullEmail  = (emailMatch ? emailMatch[1] : fromRaw.trim()).toLowerCase();
      const domain     = fullEmail.includes('@') ? fullEmail.split('@')[1] : '';

      // Bereits durch Basis-Kategorien erklärbar → überspringen
      const isBaseCategory = Object.values(allCats).some(cat =>
        (cat.rules || []).some(r =>
          (r.type === 'from_domain' && domain.includes(r.value)) ||
          (r.type === 'from_exact'  && fullEmail === r.value)
        )
      );
      if (isBaseCategory) return;

      const clusterKey = FREEMAIL_DOMAINS.has(domain) ? fullEmail : domain;
      if (!clusterKey) return;

      if (!clusters[clusterKey]) clusters[clusterKey] = { count: 0, subjects: [], domain };
      clusters[clusterKey].count++;
      if (clusters[clusterKey].subjects.length < 10) clusters[clusterKey].subjects.push(subject);
    } catch (e) {}
  });

  // Alle Cluster im Log anzeigen (ab 2 Mails) – zur Orientierung
  const allClusters = Object.entries(clusters)
    .filter(([, v]) => v.count >= 2)
    .sort((a, b) => b[1].count - a[1].count);

  Logger.log('\n📋 Alle Cluster (≥2 Mails):');
  allClusters.forEach(([key, data]) => {
    Logger.log('   ' + String(data.count).padStart(4) + 'x  ' + key);
  });

  // Top-Cluster für Kategorie-Mapping
  const topClusters = allClusters
    .filter(([, v]) => v.count >= CFG.BOOTSTRAP_MIN_COUNT)
    .slice(0, 10);

  if (topClusters.length === 0) {
    Logger.log('\nℹ️ Keine Cluster mit ≥' + CFG.BOOTSTRAP_MIN_COUNT + ' Mails gefunden.');
    Logger.log('   Tipp: Ziehe Mails manuell in das richtige Label → learnFromManualSorting() lernt sie.');
    Logger.log('════════════════════════════════════════');
    return;
  }

  // Kategorie-Vorschläge
  const suggestions = [];
  const usedLabels  = new Set();
  const stopwords   = new Set(['re','fwd','aw','wg','ihr','ihre','sie','und','der','die','das','für','mit','von','bei','auf','ist','ein','eine','an','des','dem','den','zu','im','am','aus','als','oder','auch','wie','wird','hat','kann','dein','deine','wir','uns','ich']);

  // Bereits aktive Label-Namen sammeln – keine Duplikate vorschlagen
  const existingLabels = new Set(Object.values(allCats).map(c => c.labelName));

  for (const [clusterKey, data] of topClusters) {
    if (suggestions.length >= CFG.BOOTSTRAP_MAX_CATS) break;

    let bestMatch = null;

    // 1. Domain-Dictionary
    if (activeDomainDict[data.domain]) bestMatch = activeDomainDict[data.domain];

    // 2. Keyword-Extraktion
    if (!bestMatch) {
      const wordFreq = {};
      data.subjects.forEach(subj => {
        subj.split(/[\s,.:;!?()[\]]/g).forEach(word => {
          const w = word.replace(/[^a-züöäß]/g, '');
          if (w.length > 3 && !stopwords.has(w)) wordFreq[w] = (wordFreq[w] || 0) + 1;
        });
      });
      const topWords = Object.entries(wordFreq).sort((a,b) => b[1]-a[1]).slice(0,8).map(e => e[0]);
      Logger.log('\n   Top-Keywords für "' + clusterKey + '": ' + topWords.join(', '));
      for (const word of topWords) {
        if (activeKeywordDict[word] && !usedLabels.has(activeKeywordDict[word].label)) {
          bestMatch = activeKeywordDict[word];
          break;
        }
      }
    }

    // 3. Kein Match → generischer Vorschlag mit Domain als Label-Name
    if (!bestMatch) {
      const genericLabel = '📂 ' + (data.domain || clusterKey).replace(/\..+$/, ''); // z.B. "📂 truenas"
      if (!usedLabels.has(genericLabel) && !existingLabels.has(genericLabel)) {
        bestMatch = { label: genericLabel, archive: true };
        Logger.log('   ℹ️ Kein Dictionary-Match für "' + clusterKey + '" → generisches Label: ' + genericLabel);
      }
    }

    if (bestMatch && !usedLabels.has(bestMatch.label) && !existingLabels.has(bestMatch.label)) {
      usedLabels.add(bestMatch.label);
      suggestions.push({
        labelName: bestMatch.label,
        archive:   bestMatch.archive,
        clusterKey,
        count:     data.count,
        domains:   [data.domain]
      });
    }
  }

  // Vorschläge speichern
  props.setProperty(CFG.SUGGESTIONS_KEY, JSON.stringify(suggestions));

  Logger.log('\n✅ Analyse abgeschlossen!');
  Logger.log('════════════════════════════════════════');
  if (suggestions.length === 0) {
    Logger.log('Keine neuen Kategorien erkannt.');
    Logger.log('Tipp: Mails manuell in bestehende Labels ziehen → Lernlauf erledigt den Rest.');
  } else {
    Logger.log('Vorgeschlagene neue Kategorien:\n');
    suggestions.forEach((s, i) => {
      Logger.log((i+1) + '. ' + s.labelName);
      Logger.log('   Absender: ' + s.clusterKey + ' (' + s.count + ' Mails)');
      Logger.log('   Archivieren: ' + (s.archive ? 'ja' : 'nein'));
    });
    Logger.log('\n→ acceptSuggestions() ausführen um zu aktivieren.');
    Logger.log('→ Dann reprocessLabel("' + labelName + '") um den Fokus-Stapel neu zu bewerten.');
  }
  Logger.log('════════════════════════════════════════');
}

/**
 * reprocessLabel(labelName)
 * ─────────────────────────────────────────────────────────────
 * Nach acceptSuggestions(): Nimmt alle Threads aus einem Label,
 * entfernt das alte Label und wirft sie zurück in die Inbox-Queue.
 * Die Scoring Engine verteilt sie dann neu mit den neuen Kategorien.
 *
 * Aufruf: reprocessLabel('🎯 Fokus')
 */
function reprocessLabel(labelName) {
  if (!labelName) { Logger.log('❌ Kein Label angegeben.'); return; }

  Logger.log('════════════════════════════════════════');
  Logger.log('🔄 reprocessLabel("' + labelName + '")');

  const gmailLabel = GmailApp.getUserLabelByName(labelName);
  if (!gmailLabel) { Logger.log('❌ Label nicht gefunden.'); return; }

  const startTime = Date.now();
  let total = 0;

  while (!isTimedOut(startTime)) {
    const threads = gmailLabel.getThreads(0, 200);
    if (threads.length === 0) break;

    chunkArray(threads, 100).forEach(batch => {
      gmailLabel.removeFromThreads(batch);
      GmailApp.moveThreadsToInbox(batch);
    });
    total += threads.length;
    Logger.log('   🔄 ' + threads.length + ' Threads zurückgesetzt (gesamt: ' + total + ')');
  }

  if (isTimedOut(startTime)) {
    Logger.log('⏱ Timeout – nochmal ausführen bis Label leer ist!');
  } else {
    Logger.log('✅ Fertig! ' + total + ' Threads zurück in Inbox-Queue.');
    Logger.log('   Trigger verteilt sie jetzt automatisch neu.');
  }
  Logger.log('════════════════════════════════════════');
}


// ============================================================
// TRIGGER-ÜBERSICHT
// ============================================================

/**
 * showTriggers()
 * Zeigt alle aktiven Trigger dieses Projekts im Log.
 */
function showTriggers() {
  Logger.log('════════════════════════════════════════');
  Logger.log('⏰ Aktive Trigger dieses Skripts:\n');

  const triggers = ScriptApp.getProjectTriggers();
  if (triggers.length === 0) {
    Logger.log('   ❌ Keine Trigger gefunden!');
    Logger.log('   → setupTrigger() ausführen.');
  } else {
    triggers.forEach((t, i) => {
      const type = t.getEventType();
      const handler = t.getHandlerFunction();
      let schedule = '';
      try {
        // Zeitbasierte Trigger haben getTriggerSource CLOCK
        if (t.getTriggerSource() === ScriptApp.TriggerSource.CLOCK) {
          schedule = ' [Zeit-Trigger]';
        }
      } catch(e) {}
      Logger.log('   ' + (i+1) + '. ' + handler + schedule);
    });
  }

  Logger.log('\n════════════════════════════════════════');
}


// ============================================================
// LABEL-ANALYSE + WRAPPER-FUNKTIONEN
// ============================================================

/**
 * analyzeLabel(labelName)
 * ─────────────────────────────────────────────────────────────
 * Analysiert ein beliebiges Label (typisch '🎯 Fokus') und:
 *  1. Sortiert alles was die Scoring Engine sicher erkennt
 *     direkt in die richtige Kategorie (Auto-Cleanup)
 *  2. Clustert den Rest nach Domain + Keywords
 *  3. Schlägt neue Dynamic Labels vor (acceptSuggestions() danach)
 *
 * Nach dem Lauf: acceptSuggestions() ausführen um neue
 * Kategorien zu aktivieren.
 */
function analyzeLabel(labelName) {
  const startTime = Date.now();
  Logger.log('════════════════════════════════════════');
  Logger.log('🔬 analyzeLabel("' + labelName + '") gestartet');

  const props      = PropertiesService.getUserProperties();
  const labels     = getAllLabels(props);
  const learnedMap = buildLearnedMap(props);
  const allCats    = mergeCategories(loadDynamicCategories(props));

  const gmailLabel = GmailApp.getUserLabelByName(labelName);
  if (!gmailLabel) {
    Logger.log('❌ Label "' + labelName + '" nicht gefunden.');
    Logger.log('════════════════════════════════════════');
    return;
  }

  const threads = gmailLabel.getThreads(0, 200);
  if (threads.length === 0) {
    Logger.log('✅ "' + labelName + '" ist bereits leer – nichts zu tun.');
    Logger.log('════════════════════════════════════════');
    return;
  }

  Logger.log('📬 ' + threads.length + ' Threads in "' + labelName + '" gefunden.');
  Logger.log('─────────────────────────────────────────');
  Logger.log('Phase 1: Auto-Sorting (Score ≥ 50pt wird direkt verschoben)...');

  const autoMoved   = {};  // { catKey: [threads] }
  const remaining   = [];  // Threads die unbekannt bleiben
  const clusters    = {};  // Für Vorschläge aus dem Rest
  const MIN_AUTO    = 50;  // Mindest-Score für automatisches Verschieben

  for (const thread of threads) {
    if (isTimedOut(startTime)) { Logger.log('⏱ Timeout – nochmal ausführen!'); break; }

    try {
      const signals = extractSignals(thread);
      const scores  = scoreThread(signals, allCats, learnedMap);
      const winner  = pickWinner(scores);

      if (winner && winner.score >= MIN_AUTO) {
        // Sicher erkannt → direkt verschieben
        if (!autoMoved[winner.key]) autoMoved[winner.key] = [];
        autoMoved[winner.key].push(thread);
        Logger.log('   ✓ ' + winner.key.padEnd(12) + ' | ' + winner.score + 'pt | ' + signals.fullEmail);
      } else {
        // Unbekannt → für Clustering merken
        remaining.push({ thread, signals });

        const domain     = signals.domain;
        const clusterKey = FREEMAIL_DOMAINS.has(domain) ? signals.fullEmail : domain;
        if (!clusterKey) continue;

        if (!clusters[clusterKey]) clusters[clusterKey] = { count: 0, subjects: [], domain, emails: new Set() };
        clusters[clusterKey].count++;
        clusters[clusterKey].emails.add(signals.fullEmail);
        if (clusters[clusterKey].subjects.length < 10) clusters[clusterKey].subjects.push(signals.subject);
      }
    } catch (e) {
      Logger.log('   FEHLER: ' + e.message);
    }
  }

  // Auto-Move ausführen: Label entfernen + richtiges Label setzen + ggf. archivieren
  Logger.log('─────────────────────────────────────────');
  Logger.log('💾 Verschiebe erkannte Threads...');
  let autoTotal = 0;
  for (const [key, tArr] of Object.entries(autoMoved)) {
    if (tArr.length === 0) continue;
    const targetLabel = labels[key] || labels.fokus;
    const catConfig   = allCats[key] || {};

    chunkArray(tArr, 100).forEach(batch => {
      gmailLabel.removeFromThreads(batch);   // Aus Fokus entfernen
      targetLabel.addToThreads(batch);        // In Ziel-Label
      if (CFG.ARCHIVE_ALL || catConfig.archive) GmailApp.moveThreadsToArchive(batch);
    });

    autoTotal += tArr.length;
    Logger.log('   ✓ ' + targetLabel.getName() + ' ← ' + tArr.length + ' Thread(s) verschoben');
  }

  Logger.log('─────────────────────────────────────────');
  Logger.log('📊 Auto-Sorted: ' + autoTotal + ' | Verbleiben: ' + remaining.length);

  // Phase 2: Clustering der unbekannten Mails
  if (remaining.length === 0) {
    Logger.log('🎉 "' + labelName + '" vollständig aufgeräumt!');
    Logger.log('════════════════════════════════════════');
    return;
  }

  Logger.log('─────────────────────────────────────────');
  Logger.log('Phase 2: Clustering der verbleibenden ' + remaining.length + ' Threads...');

  const topClusters = Object.entries(clusters)
    .filter(([, v]) => v.count >= 2)
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 10);

  if (topClusters.length === 0) {
    Logger.log('   Keine wiederkehrenden Absender gefunden – alle Einzelfälle.');
    Logger.log('════════════════════════════════════════');
    return;
  }

  Logger.log('   Top-Absender im "' + labelName + '"-Stapel:');
  topClusters.forEach(([key, data], i) => {
    Logger.log('   ' + (i+1) + '. ' + key + ' (' + data.count + 'x)');
  });

  // Keyword-Mapping für Vorschläge
  const stopwords = new Set(['re','fwd','aw','wg','ihr','ihre','sie','und','der','die','das','für','mit','von','bei','auf','ist','ein','eine','an','des','dem','den','zu','im','am','aus','als','oder','auch','wie','wird','hat','kann','dein','deine','wir','uns','ich']);
  const suggestions  = [];
  const usedLabels   = new Set();

  for (const [clusterKey, data] of topClusters) {
    if (suggestions.length >= CFG.BOOTSTRAP_MAX_CATS) break;
    let bestMatch = null;

    if (DOMAIN_DICT[data.domain]) bestMatch = DOMAIN_DICT[data.domain];

    if (!bestMatch) {
      const wordFreq = {};
      data.subjects.forEach(subj => {
        subj.split(/[\s,.:;!?()[\]]/g).forEach(word => {
          const w = word.replace(/[^a-züöäß]/g, '');
          if (w.length > 3 && !stopwords.has(w)) wordFreq[w] = (wordFreq[w] || 0) + 1;
        });
      });
      const topWords = Object.entries(wordFreq).sort((a,b) => b[1]-a[1]).slice(0,8).map(e => e[0]);
      for (const word of topWords) {
        if (KEYWORD_DICT[word] && !usedLabels.has(KEYWORD_DICT[word].label)) {
          bestMatch = KEYWORD_DICT[word];
          break;
        }
      }
    }

    if (bestMatch && !usedLabels.has(bestMatch.label)) {
      usedLabels.add(bestMatch.label);
      suggestions.push({ labelName: bestMatch.label, archive: bestMatch.archive, clusterKey, count: data.count, domains: [data.domain] });
    }
  }

  // Handlungsempfehlung für unbekannte Top-Absender
  Logger.log('
─────────────────────────────────────────');
  Logger.log('💡 Handlungsempfehlung für unbekannte Absender:
');

  const knownBaseKeys = Object.keys(allCats);
  topClusters.forEach(([key, data]) => {
    // Prüfen ob dieser Absender gut zu einer bestehenden Kategorie passt (Score 15-49)
    const sampleThread = remaining.find(r => {
      const ck = FREEMAIL_DOMAINS.has(r.signals.domain) ? r.signals.fullEmail : r.signals.domain;
      return ck === key;
    });
    if (sampleThread) {
      const scores = scoreThread(sampleThread.signals, allCats, learnedMap);
      const best   = Object.entries(scores).sort((a,b) => b[1].total - a[1].total)[0];
      if (best && best[1].total >= 10) {
        Logger.log('   → ' + key + ' (' + data.count + 'x)');
        Logger.log('     Ziehe ein paar in "' + (allCats[best[0]] || {}).labelName + '" – Lernlauf übernimmt den Rest.');
      } else {
        Logger.log('   → ' + key + ' (' + data.count + 'x) – kein Match, neues Label nötig');
      }
    }
  });

  if (suggestions.length > 0) {
    Logger.log('
─────────────────────────────────────────');
    Logger.log('🆕 Vorschläge für neue Dynamic Labels:
');
    suggestions.forEach((s, i) => {
      Logger.log('   ' + (i+1) + '. ' + s.labelName + ' ← ' + s.clusterKey + ' (' + s.count + 'x)');
    });
    Logger.log('
   → acceptSuggestions() ausführen um diese Labels zu aktivieren.');

    const props2 = PropertiesService.getUserProperties();
    const existing = JSON.parse(props2.getProperty(CFG.SUGGESTIONS_KEY) || '[]');
    props2.setProperty(CFG.SUGGESTIONS_KEY, JSON.stringify(existing.concat(suggestions)));
  } else {
    Logger.log('
   Keine automatischen Vorschläge – manuelles Eingreifen nötig.');
    Logger.log('   Ziehe einzelne Mails per Hand in das passende Label.');
    Logger.log('   Lernlauf (03:00 Uhr) übernimmt die Absender dann automatisch.');
  }

  Logger.log('
✅ Analyse abgeschlossen.');
  Logger.log('   Auto-Sorted: ' + autoTotal + ' | Unbekannt: ' + remaining.length);
  Logger.log('════════════════════════════════════════');
}


// ── Wrapper-Funktionen (direkt im Dropdown ausführbar) ───────

function analyzeFokus()    { analyzeLabel('🎯 Fokus');                  }
function analyzeShredder() { analyzeLabel('🗑️ Shredder');               }
function analyzeCodes()    { analyzeLabel('🛡️ Logins & Codes');         }
function analyzeHoney()    { analyzeLabel('🐝 Telliger Honig');         }
function analyzeShopping() { analyzeLabel('📦 Shopping & Logistik');    }
function analyzeFinance()  { analyzeLabel('🧾 Verträge & Finanzen');    }
function analyzeIT()       { analyzeLabel('⚙️ IT & Smart Home');        }
function analyzeUpdates()  { analyzeLabel('📰 Updates');                }
function analyzeHealth()   { analyzeLabel('🩺 Gesundheit & Therapie'); }
