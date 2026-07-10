"use client";

import { useState, useCallback } from "react";
import { useDropzone } from "react-dropzone";

const API_URL = "https://groweasy-backend-g1nh.onrender.com";

export default function Home() {
  const [stage, setStage] = useState("upload"); // upload -> preview -> extracting -> result
  const [fileName, setFileName] = useState("");
  const [headers, setHeaders] = useState([]);
  const [rows, setRows] = useState([]);
  const [error, setError] = useState("");
  const [isUploading, setIsUploading] = useState(false);

  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [summary, setSummary] = useState(null);
  const [results, setResults] = useState([]);
  const [resultTab, setResultTab] = useState("imported");

  const onDrop = useCallback(async (acceptedFiles) => {
    const file = acceptedFiles[0];
    if (!file) return;

    setError("");
    setIsUploading(true);

    try {
      const formData = new FormData();
      formData.append("file", file);

      const res = await fetch(`${API_URL}/api/upload`, {
        method: "POST",
        body: formData,
      });

      const data = await res.json();

      if (!res.ok) {
        setError(data.error || "Upload failed");
        return;
      }

      setFileName(data.fileName);
      setHeaders(data.headers);
      setRows(data.rows);
      setStage("preview");
    } catch (err) {
      setError("Could not reach the server. Is the backend running?");
    } finally {
      setIsUploading(false);
    }
  }, []);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: { "text/csv": [".csv"] },
    multiple: false,
    disabled: stage !== "upload",
  });

  async function handleConfirm() {
    setError("");
    setStage("extracting");
    setProgress({ done: 0, total: 0 });

    try {
      const res = await fetch(`${API_URL}/api/extract`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ headers, rows }),
      });

      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || "Extraction failed");
        setStage("preview");
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop();

        for (const line of lines) {
          if (!line.trim()) continue;
          const event = JSON.parse(line);

          if (event.type === "progress") {
            setProgress({ done: event.done, total: event.total });
          } else if (event.type === "result") {
            setSummary(event.summary);
            setResults(event.results);
            setStage("result");
          } else if (event.type === "error") {
            setError(event.error);
            setStage("preview");
          }
        }
      }
    } catch (err) {
      setError("Extraction request failed. Is the backend running?");
      setStage("preview");
    }
  }

  function handleReset() {
    setStage("upload");
    setFileName("");
    setHeaders([]);
    setRows([]);
    setSummary(null);
    setResults([]);
    setError("");
  }

  const imported = results.filter((r) => r.status === "parsed");
  const skipped = results.filter((r) => r.status === "skipped");
  const crmColumns = [
    "created_at", "name", "email", "country_code", "mobile_without_country_code",
    "company", "city", "state", "country", "lead_owner",
    "crm_status", "crm_note", "data_source", "possession_time", "description",
  ];

  return (
    <main className="max-w-6xl mx-auto my-12 px-4 pb-16 font-sans text-gray-200 antialiased">
      <header className="mb-8">
        <h1 className="text-3xl font-bold tracking-tight text-white">GrowEasy Lead Importer</h1>
      </header>

      {stage === "upload" && (
        <div
          {...getRootProps()}
          className={`border-2 border-dashed rounded-xl p-16 text-center cursor-pointer transition-all duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500 ${
            isDragActive
              ? "border-amber-500 bg-amber-500/10"
              : "border-gray-700 bg-gray-900/30 hover:border-gray-500 hover:bg-gray-800/50"
          }`}
        >
          <input {...getInputProps()} />
          <div className="flex flex-col items-center gap-3">
            <svg className="w-10 h-10 text-gray-400" fill="none" strokeWidth="1.5" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 16.5V9.75m0 0l3 3m-3-3l-3 3M6.75 19.5a4.5 4.5 0 01-1.41-8.775 5.25 5.25 0 0110.233-2.33 3 3 0 013.758 3.848A3.752 3.752 0 0118 19.5H6.75z" />
            </svg>
            <p className="text-lg font-medium text-gray-300">
              {isUploading ? "Uploading..." : "Drop a CSV file here, or click to select"}
            </p>
          </div>
        </div>
      )}

      {error && (
        <div className="mt-6 p-4 rounded-lg bg-red-950/40 border border-red-900/50 text-red-400 text-sm font-medium">
          {error}
        </div>
      )}

      {stage === "preview" && (
        <div className="mt-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
            <div>
              <h3 className="text-xl font-semibold text-white">{fileName}</h3>
              <p className="text-sm text-gray-400 mt-1">
                {rows.length} rows, {headers.length} columns &middot; Pre-processing preview
              </p>
            </div>
            <div className="flex gap-3">
              <button onClick={handleReset} className={btnSecondary}>Cancel</button>
              <button onClick={handleConfirm} className={btnPrimary}>Confirm &amp; Map with AI</button>
            </div>
          </div>

          <DataTable headers={headers} rows={rows} getCell={(row, h) => row[h]} />
        </div>
      )}

      {stage === "extracting" && (
        <div className="mt-12 text-center p-16 border border-gray-800 rounded-xl bg-gray-900/30">
          <div className="inline-block animate-spin w-8 h-8 border-4 border-gray-700 border-t-amber-500 rounded-full mb-6"></div>
          <p className="text-xl font-medium text-white">Mapping your leads to the CRM schema…</p>
          <p className="text-gray-400 mt-2">
            Processing batch {Math.min(progress.done + 1, progress.total || 1)} of {progress.total || "?"}
          </p>
        </div>
      )}

      {stage === "result" && summary && (
        <div className="mt-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
            <div>
              <h3 className="text-2xl font-semibold text-white">Import Complete</h3>
              <p className="text-sm text-gray-400 mt-1">{fileName}</p>
            </div>
            <button onClick={handleReset} className={btnPrimary}>Import another file</button>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
            <StatCard label="Total rows found" value={summary.totalRows} />
            <StatCard label="Successfully imported" value={summary.totalImported} colorClass="text-emerald-400" />
            <StatCard label="Skipped rows" value={summary.totalSkipped} colorClass="text-rose-400" />
            <StatCard label="AI batches processed" value={summary.batches} />
          </div>

          <div className="flex gap-2 border-b border-gray-800 mb-6">
            <button
              onClick={() => setResultTab("imported")}
              className={resultTab === "imported" ? tabActive : tabInactive}
            >
              Imported Leads ({imported.length})
            </button>
            <button
              onClick={() => setResultTab("skipped")}
              className={resultTab === "skipped" ? tabActive : tabInactive}
            >
              Skipped ({skipped.length})
            </button>
          </div>

          {resultTab === "imported" ? (
            <DataTable
              headers={crmColumns}
              rows={imported}
              getCell={(row, h) => row.record?.[h]}
            />
          ) : (
            <div className="border border-gray-800 rounded-xl overflow-hidden bg-gray-900/20 shadow-sm">
              {skipped.length === 0 ? (
                <div className="p-10 text-center text-gray-400">Nothing was skipped.</div>
              ) : (
                <ul className="divide-y divide-gray-800/80">
                  {skipped.map((r) => (
                    <li key={r.row_index} className="px-5 py-4 text-sm text-gray-300 hover:bg-gray-800/20 transition-colors">
                      <strong className="text-white mr-2">Row {r.row_index + 1}:</strong> 
                      <span className="text-rose-400/90">{r.reason}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </main>
  );
}

function DataTable({ headers, rows, getCell }) {
  return (
    <div className="max-h-[500px] overflow-auto border border-gray-800 rounded-xl shadow-sm bg-gray-900/20">
      <table className="w-full text-sm text-left border-collapse min-w-max">
        <thead className="bg-gray-900/90 text-gray-300 sticky top-0 backdrop-blur-md z-10 shadow-sm">
          <tr>
            {headers.map((h) => (
              <th key={h} className="px-5 py-3.5 font-medium border-b border-gray-700/80">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-800/80">
          {rows.map((row, i) => (
            <tr key={i} className="hover:bg-gray-800/30 transition-colors group">
              {headers.map((h) => {
                const val = getCell(row, h);
                return (
                  <td key={h} className="px-5 py-3 text-gray-300 group-hover:text-gray-200">
                    {val || <span className="text-gray-600">—</span>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function StatCard({ label, value, colorClass = "text-white" }) {
  return (
    <div className="bg-gray-900/40 border border-gray-800 rounded-xl p-5 shadow-sm flex flex-col justify-center">
      <div className={`text-3xl font-bold tracking-tight ${colorClass}`}>{value}</div>
      <div className="text-sm font-medium text-gray-400 mt-1">{label}</div>
    </div>
  );
}

const btnPrimary = "bg-amber-500 hover:bg-amber-400 text-gray-950 px-5 py-2.5 rounded-lg font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500";
const btnSecondary = "bg-transparent border border-gray-700 hover:bg-gray-800 text-gray-200 px-5 py-2.5 rounded-lg font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-400";

const tabActive = "border-b-2 border-amber-500 text-amber-500 px-5 py-2.5 font-medium transition-colors focus-visible:outline-none focus-visible:bg-gray-800/50 rounded-t-lg";
const tabInactive = "border-b-2 border-transparent text-gray-400 hover:text-gray-200 hover:border-gray-600 px-5 py-2.5 font-medium transition-colors focus-visible:outline-none focus-visible:bg-gray-800/50 rounded-t-lg";