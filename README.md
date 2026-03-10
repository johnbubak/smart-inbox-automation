# 🤖 Smart Inbox Automation

**Self-learning Gmail automation. Zero inbox. No API keys. 100% privacy.**

Developed collaboratively by a human + Claude + Gemini.

## Features
- **Scoring Engine** – every mail scored against rule sets, highest wins
- **Zero Inbox** – all mails leave inbox after sorting
- **Bootstrap Onboarding** – scans your inbox, suggests personal categories
- **Self-Learning** – learns from your manual sorting every night at 03:00
- **Orphan Catcher** – finds unlabeled mails in your 25-year archive
- **analyzeLabel()** – deep-clean any label folder, auto-sort + suggest new categories
- **Bulk Operations** – minimal API calls, no rate-limit crashes
- **Community Dictionary** – domains/keywords loaded from this repo at bootstrap

## Base Categories
| Label | Archive | Description |
|-------|---------|-------------|
| 🗑️ Shredder | ✅ | Bounces, spam, verification noise |
| 🛡️ Logins & Codes | ❌ | 2FA, password resets, account security |
| 📦 Shopping & Logistik | ❌ | Orders, parcels, tracking |
| 🧾 Verträge & Finanzen | ✅ | Invoices, contracts, banking |
| ⚙️ IT & Smart Home | ✅ | GitHub, servers, cloud alerts |
| 📰 Updates | ✅ | Newsletters, digests |
| 🩺 Gesundheit & Therapie | ❌ | Medical appointments |
| 🎯 Fokus | ❌ | Everything else – your real inbox |

## Quick Start
1. Open [Google Apps Script](https://script.google.com)
2. New project → paste `SmartInbox_v6.js`
3. Run in order:
   ```
   bootstrapOnboarding()   → analyze inbox, suggest categories
   acceptSuggestions()     → activate suggestions
   setupTrigger()          → start automation
   ```
4. Done. Auto-pilot runs every 5 minutes.

## Key Functions
```
analyzeFokus()           → auto-sort Fokus backlog + suggest new labels
catchOrphans()           → find unlabeled mails in archive
archiveAlreadyLabeled()  → clear inbox of already-sorted mails
reprocessAll()           → reset all labels, re-score everything
showLastScores()         → last 50 scoring decisions
showLearnedSenders()     → what the system has learned
learnFromManualSorting() → run the nightly learning pass manually
```

## Architecture
```
runStateMachine()  [every 5 min]
  ├── Step 1: Shredder  (query-based, instant)
  └── Step 2: Scoring Engine
        signals → score → winner → label + archive (bulk ops)

learnFromManualSorting()  [daily 03:00]
  └── scans label folders → learns new senders

catchOrphans()  [manual]
  └── scans entire archive for unlabeled mails
```

## Contributing to categories.json
Add domains or keywords via PR. Format:
```json
{
  "keywords": { "mietvertrag": { "label": "🏠 Wohnen", "archive": true } },
  "domains":  { "stadtwerke.de": { "label": "🏛️ Behörden", "archive": true } }
}
```

## License
MIT
