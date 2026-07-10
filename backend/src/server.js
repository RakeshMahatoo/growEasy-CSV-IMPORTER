require("dotenv").config();
const express = require("express");
const cors = require("cors");
const uploadRouter = require("./routes/upload");
const extractRouter = require("./routes/extract");

const app = express();
app.use(cors());
app.use(express.json({ limit: "15mb" }));

app.get("/health", (req, res) => res.json({ status: "ok" }));
app.use("/api/upload", uploadRouter);
app.use("/api/extract", extractRouter);

const PORT = process.env.PORT || 8080;
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));