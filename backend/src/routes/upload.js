const express = require("express");
const multer = require("multer");
const { parseCsv } = require("../services/csvService");

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

router.post("/", upload.single("file"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "No file uploaded" });

  try {
    const { headers, rows } = parseCsv(req.file.buffer);
    if (rows.length === 0) return res.status(400).json({ error: "CSV has no data rows" });

    res.json({ fileName: req.file.originalname, headers, totalRows: rows.length, rows });
  } catch (err) {
    res.status(400).json({ error: "Could not parse CSV", detail: err.message });
  }
});

module.exports = router;