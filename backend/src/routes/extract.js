const express = require("express");
const { extractCrmRecords } = require("../services/aiExtractor");

const router = express.Router();

// POST /api/extract
// Streams progress as newline-delimited JSON, then sends the final result.
router.post("/", async (req, res) => {
  const { headers, rows } = req.body;

  if (!Array.isArray(headers) || !Array.isArray(rows) || rows.length === 0) {
    return res.status(400).json({ error: "Request must include 'headers' and non-empty 'rows'." });
  }

  res.writeHead(200, {
    "Content-Type": "application/x-ndjson",
    "Cache-Control": "no-cache",
  });

  const send = (obj) => res.write(JSON.stringify(obj) + "\n");

  try {
    const { results, batches } = await extractCrmRecords(headers, rows, (done, total) => {
      send({ type: "progress", done, total });
    });

    const totalImported = results.filter((r) => r.status === "parsed").length;
    const totalSkipped = results.filter((r) => r.status === "skipped").length;

    send({
      type: "result",
      summary: {
        totalRows: rows.length,
        totalImported,
        totalSkipped,
        batches,
      },
      results,
    });
    res.end();
  } catch (err) {
    send({ type: "error", error: err.message || "Extraction failed" });
    res.end();
  }
});

module.exports = router;