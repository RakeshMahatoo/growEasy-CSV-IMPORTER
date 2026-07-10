const { parse } = require("csv-parse/sync");

function parseCsv(fileBuffer) {
  let text = fileBuffer.toString("utf-8");
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1); // strip BOM

  const rows = parse(text, {
    columns: (header) => header.map((h, i) => (h && h.trim() ? h.trim() : `column_${i + 1}`)),
    skip_empty_lines: true,
    trim: true,
    relax_column_count: true,
  });

  const headers = rows.length > 0 ? Object.keys(rows[0]) : [];
  return { headers, rows };
}

module.exports = { parseCsv };