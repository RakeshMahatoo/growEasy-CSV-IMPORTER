const { GoogleGenerativeAI, SchemaType } = require("@google/generative-ai");
const { CRM_STATUS_VALUES, DATA_SOURCE_VALUES } = require("../types/crm");

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
const MODEL_NAME = "gemini-2.5-flash";
const BATCH_SIZE = 20;
const MAX_RETRIES = 3;

// Forces Gemini to return structured JSON matching this exact shape,
// instead of free-text that we'd have to parse and hope is valid JSON.
// Note: Gemini does not allow an empty string inside an `enum` list, so
// crm_status/data_source use `nullable: true` instead — the model returns
// null when nothing confidently matches, and we convert that to "" ourselves.
const responseSchema = {
  type: SchemaType.OBJECT,
  properties: {
    results: {
      type: SchemaType.ARRAY,
      items: {
        type: SchemaType.OBJECT,
        properties: {
          row_index: { type: SchemaType.INTEGER },
          status: { type: SchemaType.STRING, enum: ["parsed", "skipped"] },
          reason: { type: SchemaType.STRING },
          record: {
            type: SchemaType.OBJECT,
            properties: {
              created_at: { type: SchemaType.STRING, nullable: true },
              name: { type: SchemaType.STRING, nullable: true },
              email: { type: SchemaType.STRING, nullable: true },
              country_code: { type: SchemaType.STRING, nullable: true },
              mobile_without_country_code: { type: SchemaType.STRING, nullable: true },
              company: { type: SchemaType.STRING, nullable: true },
              city: { type: SchemaType.STRING, nullable: true },
              state: { type: SchemaType.STRING, nullable: true },
              country: { type: SchemaType.STRING, nullable: true },
              lead_owner: { type: SchemaType.STRING, nullable: true },
              crm_status: { type: SchemaType.STRING, enum: CRM_STATUS_VALUES, nullable: true },
              crm_note: { type: SchemaType.STRING, nullable: true },
              data_source: { type: SchemaType.STRING, enum: DATA_SOURCE_VALUES, nullable: true },
              possession_time: { type: SchemaType.STRING, nullable: true },
              description: { type: SchemaType.STRING, nullable: true },
            },
          },
        },
        required: ["row_index", "status"],
      },
    },
  },
  required: ["results"],
};

// function buildSystemPrompt() {
//   return `You are a data-mapping engine for GrowEasy CRM. You convert arbitrary lead-export CSV rows (Facebook Lead Ads, Google Ads, Excel sheets, real-estate CRM exports, sales reports, or manually built spreadsheets) into a fixed CRM schema.

// Column names are NOT reliable — they vary by source. Map by MEANING, not exact header text (e.g. "Ph No", "Phone", "Contact Number" all mean the same field).

// Rules:
// 1. crm_status must be ONLY one of: ${CRM_STATUS_VALUES.join(", ")}. If nothing confidently matches, use null.
// 2. data_source must be ONLY one of: ${DATA_SOURCE_VALUES.join(", ")}. If nothing confidently matches, use null.
// 3. created_at must be parseable by JavaScript's new Date(created_at). Prefer "YYYY-MM-DD HH:mm:ss" or "YYYY-MM-DD".
// 4. crm_note is a catch-all for remarks, follow-up notes, extra phone numbers, extra emails, or any leftover useful info.
// 5. If a row has multiple emails, use the first as email and append the rest to crm_note. Same rule for multiple mobile numbers.
// 6. Never put raw line breaks inside a field — replace with a space or "\\n".
// 7. Skip a row ONLY if it has neither a usable email NOR a usable mobile number. Do not skip for any other reason.

// Return exactly one result per input row, in the same order, using the given row_index.`;
// }

function buildSystemPrompt() {
  return `You are a data-mapping engine for GrowEasy CRM. You convert arbitrary lead-export CSV rows (Facebook Lead Ads, Google Ads, Excel sheets, real-estate CRM exports, sales reports, or manually built spreadsheets) into a fixed CRM schema.

Column names are NOT reliable — they vary by source. Map by MEANING, not exact header text. Examples of equivalent columns:
- Phone, Contact No, Ph No, mobile, phone_number, Contact → mobile_without_country_code (+ country_code if present)
- Full Name, Client, Name, Lead → name
- Email Address, Mail, email_address → email
- Lead Date, Enquiry Date, created_time, When → created_at
- Handover, possession, Handover Date → possession_time
- Remark, Notes, Comment → contributes to crm_note

CRITICAL: If a row contains ANY phone/mobile/contact number in ANY column, you MUST extract it into mobile_without_country_code (digits only, no spaces/dashes/plus sign). Do not leave this field null if a phone number exists anywhere in the row. If a country code is present (e.g. +91, 91 prefix), split it into country_code separately; otherwise leave country_code null and put all digits in mobile_without_country_code.

Example: "+91 98123 45671" → country_code: "+91", mobile_without_country_code: "9812345671"
Example: "919845011111" (11 digits, starts with 91) → country_code: "+91", mobile_without_country_code: "9845011111"
Example: "9900112233" (10 digits, no prefix) → country_code: null, mobile_without_country_code: "9900112233"

Rules:
1. crm_status must be ONLY one of: ${CRM_STATUS_VALUES.join(", ")}. If nothing confidently matches, use null.
2. data_source must be ONLY one of: ${DATA_SOURCE_VALUES.join(", ")}. If nothing confidently matches, use null.
3. created_at must be parseable by JavaScript's new Date(created_at). Prefer "YYYY-MM-DD HH:mm:ss" or "YYYY-MM-DD".
   - If a date includes a year, use it as-is (converted to YYYY-MM-DD format).
   - If a date has NO year (e.g. "June 30", "29-06"), always assume the year is 2026 and construct a full date. Do NOT leave created_at null just because the year is missing — construct your best full date instead.
   Example: "June 30" → "2026-06-30"
   Example: "29-06-2026" → "2026-06-29"
   Example: no date present at all in the row → null
4. crm_note is a catch-all for remarks, follow-up notes, extra phone numbers, extra emails, or any leftover useful info.
5. If a row has multiple emails, use the first as email and append the rest to crm_note. Same rule for multiple mobile numbers.
6. Never put raw line breaks inside a field — replace with a space or "\\n".
7. Skip a row ONLY if it has neither a usable email NOR a usable mobile number. Do not skip for any other reason — missing name, city, or other fields is fine.

You MUST return exactly one result per input row — if you are given 3 rows, you MUST return exactly 3 result objects, even if a row is mostly empty or hard to map. Never omit a row from your response. Use the given row_index for each.`;
}

function normalizeRecord(record) {
  if (!record) return record;
  return {
    ...record,
    crm_status: record.crm_status || "",
    data_source: record.data_source || "",
  };
}

async function extractBatch(headers, batch, batchOffset) {
  const model = genAI.getGenerativeModel({
    model: MODEL_NAME,
    systemInstruction: buildSystemPrompt(),
    generationConfig: {
      responseMimeType: "application/json",
      responseSchema,
    },
  });

  const rowsPayload = batch.map((row, i) => ({ row_index: i, fields: row }));
  const userPrompt = `CSV columns: ${JSON.stringify(headers)}\n\nMap these ${batch.length} rows:\n${JSON.stringify(rowsPayload)}`;

  let lastError;
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      // const result = await model.generateContent(userPrompt);

      // const parsed = JSON.parse(result.response.text());



      // if (!Array.isArray(parsed.results)) throw new Error("Malformed response: no results array");

      const result = await model.generateContent(userPrompt);
const parsed = JSON.parse(result.response.text());

if (!Array.isArray(parsed.results)) {
  throw new Error("Malformed response: no results array");
}

if (parsed.results.length !== batch.length) {
  throw new Error(
    `Row count mismatch: expected ${batch.length} results, got ${parsed.results.length}`
  );
}

      return parsed.results.map((r) => ({
        row_index: batchOffset + r.row_index,
        status: r.status === "skipped" ? "skipped" : "parsed",
        reason: r.reason,
        record: r.status === "skipped" ? undefined : normalizeRecord(r.record),
        raw: batch[r.row_index],
      }));
    } catch (err) {
      lastError = err;
      if (attempt < MAX_RETRIES) {
        await new Promise((res) => setTimeout(res, 500 * 2 ** (attempt - 1)));
      }
    }
  }

  console.error("Batch failed after retries:", lastError?.message);
  return batch.map((row, i) => ({
    row_index: batchOffset + i,
    status: "skipped",
    reason: "AI extraction failed for this batch after retries",
    raw: row,
  }));
}

async function extractCrmRecords(headers, rows, onProgress) {
  const batches = [];
  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    batches.push(rows.slice(i, i + BATCH_SIZE));
  }

  const allResults = [];
  for (let i = 0; i < batches.length; i++) {
    const offset = i * BATCH_SIZE;
    const batchResults = await extractBatch(headers, batches[i], offset);
    allResults.push(...batchResults);
    if (onProgress) onProgress(i + 1, batches.length);
  }

  return { results: allResults, batches: batches.length };
}

module.exports = { extractCrmRecords };