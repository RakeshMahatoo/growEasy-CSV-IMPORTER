# GrowEasy AI-Powered CSV Lead Importer

An AI-powered tool that ingests **any** CSV lead export — Facebook Ads, Google Ads,
Excel sheets, real estate CRM exports, sales reports, or manually built spreadsheets —
and maps it into GrowEasy's fixed CRM schema, regardless of the original column names
or layout.

**Live app:** https://grow-easy-csv-importer-xi.vercel.app/
**Backend API:** https://groweasy-backend-g1nh.onrender.com

> **Note on first load:** the backend is hosted on Render's free tier, which spins
> down after ~15 minutes of inactivity. The first request after idle time can take
> 30-60 seconds to wake up. If an upload seems stuck on first try, wait a minute and
> retry — subsequent requests will be fast.

---

## How it works

1. **Upload** — drag & drop or browse for any `.csv` file.
2. **Preview** — the file is parsed and shown in a table exactly as uploaded, with
   sticky headers and scroll support. No AI processing happens at this stage.
3. **Confirm** — only after you click "Confirm & Map with AI" does the app call the
   backend and spend an AI request.
4. **AI Mapping** — the backend batches the rows (~20 per batch) and sends them to
   Gemini with a forced JSON schema, so the model can only return the exact CRM
   record shape — no free-text parsing, no guessing at malformed JSON.
5. **Results** — a tabbed view of successfully imported records (mapped to the CRM
   schema) and skipped records (with a reason for each), plus summary counts.

The interesting engineering problem here isn't parsing CSVs — it's getting an LLM to
reliably and consistently map arbitrary, messy, differently-named columns to a fixed
schema, in batches, without silently dropping or corrupting data.

---

## Tech stack

- **Frontend:** Next.js (App Router), Tailwind CSS, react-dropzone
- **Backend:** Node.js, Express
- **AI:** Google Gemini (`gemini-2.5-flash`) via `@google/generative-ai`, using
  structured/schema-constrained output

Plain JavaScript throughout (no TypeScript) — chosen deliberately for velocity given
the assignment deadline, with runtime validation used in place of compile-time types
where it matters most (request bodies, AI response shape).

---

## Architecture

```
groweasy-csv-importer/
├── backend/
│   └── src/
│       ├── server.js              # Express app, route mounting, CORS
│       ├── routes/
│       │   ├── upload.js          # POST /api/upload — structural CSV parsing only
│       │   └── extract.js         # POST /api/extract — AI batch extraction, streams progress
│       ├── services/
│       │   ├── csvService.js      # csv-parse wrapper, no CRM knowledge
│       │   └── aiExtractor.js     # Batching, prompt, schema, retries
│       └── types/
│           └── crm.js             # CRM field list + locked enum values
├── frontend/
│   └── src/app/
│       └── page.js                # Upload → Preview → Confirm → Results state machine
└── samples/                        # Sample CSVs in different real-world formats, for testing
```

### Key design decisions

- **Stateless backend.** No database — the frontend holds the parsed CSV rows in
  memory and sends them to `/api/extract` on confirm. Keeps the service simple and
  matches the assignment's "database optional" note.
- **Structured AI output.** Gemini is called with `responseSchema` set, forcing the
  model to return JSON matching the exact CRM record shape rather than free text that
  would need fragile parsing.
- **Batch validation + retry.** Each batch's response is checked for a row-count
  match against the input. If the AI returns fewer results than rows sent (which
  does happen occasionally), the batch is retried up to 3 times with exponential
  backoff before those rows are marked as skipped — this was found and fixed during
  testing, since an early version silently dropped rows on a partial AI response.
- **Streaming progress.** `/api/extract` streams newline-delimited JSON progress
  events as batches complete, so the frontend can show live batch progress instead
  of one opaque spinner for large files.

---

## AI extraction rules

The system prompt encodes the seven extraction rules from the assignment brief:

1. `crm_status` restricted to `GOOD_LEAD_FOLLOW_UP`, `DID_NOT_CONNECT`, `BAD_LEAD`,
   `SALE_DONE` — left blank if nothing confidently matches.
2. `data_source` restricted to `leads_on_demand`, `meridian_tower`, `eden_park`,
   `varah_swamy`, `sarjapur_plots` — left blank if nothing confidently matches.
3. `created_at` must be parseable by `new Date(created_at)`.
4. `crm_note` catches remarks, follow-ups, and any leftover useful info that doesn't
   fit a dedicated field.
5. Multiple emails/mobile numbers: first one wins the dedicated field, the rest is
   appended to `crm_note`.
6. No raw line breaks inside a field.
7. A row is skipped **only** if it has neither a usable email nor a usable mobile
   number — missing name, city, or other fields does not cause a skip.

### Known limitation

Dates with no year specified (e.g. "June 30") are meant to default to the current
year, but the model is inconsistent about this — it sometimes guesses a different
year. The date returned is always still valid and parseable, just occasionally off
by a year on ambiguous input. Left as-is rather than over-engineered given time
constraints; worth tightening further with a deterministic pre-processing pass
(regex-based partial-date detection before the AI call) in a future iteration.

---

## Running locally

### Backend

```bash
cd backend
npm install
cp .env.example .env
# then add your own GEMINI_API_KEY to .env
node src/server.js
```

Runs on `http://localhost:8080`.

### Frontend

```bash
cd frontend
npm install
npm run dev
```

Runs on `http://localhost:3000`. Update `API_URL` in `src/app/page.js` if your
backend isn't on `localhost:8080`.

### Environment variables (backend)

| Variable | Required | Description |
|---|---|---|
| `GEMINI_API_KEY` | Yes | Google AI Studio API key |
| `PORT` | No | Defaults to `8080` |

---

## Testing

The `samples/` folder includes CSVs in several real-world shapes, used to validate
the AI mapping against ambiguous/varied column names:

- `test.csv` — baseline Facebook-style export
- `test_google_ads.csv` — ISO timestamps, a row with no name/email (phone only)
- `test_real_estate_crm.csv` — unusual column names ("Client", "Contact No",
  "Handover"), tests `data_source` and `possession_time` mapping
- `test_manual_sheet.csv` — minimal headers, partial dates, a row missing a name

All were manually verified against `/api/upload` and `/api/extract` during
development.

---

## Bonus features implemented

- Drag & drop upload
- Progress indicator during AI batch processing (streamed, not simulated)
- Retry mechanism for failed AI batches (exponential backoff, 3 attempts)
- Deployed on Render (backend) + Vercel (frontend)
- Well-written README (this file)

---

## Submission

**Position applied for:** Software Developer Intern
