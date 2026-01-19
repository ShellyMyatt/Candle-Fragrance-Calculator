import React, { useEffect, useMemo, useRef, useState } from "react";
import html2pdf from "html2pdf.js";

/**
 * Candle Fragrance Calculator
 * - Supports multi-fragrance blends (% split of total FO)
 * - Works with any container size using water-fill grams + wax factor
 * - Persists blends and settings in localStorage
 */

type FragranceLine = {
  id: string;
  name: string;
  pct: number; // percent of total fragrance oil blend (0..100)
};

type SavedBlend = {
  id: string;
  name: string;
  lines: FragranceLine[];
  createdAt: number;
  updatedAt: number;
};

const STORAGE_KEYS = {
  blends: "cfc_blends_v1",
  settings: "cfc_settings_v1",
};

function uid() {
  return Math.random().toString(16).slice(2) + Date.now().toString(16);
}

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}

function round(n: number, places = 2) {
  const p = Math.pow(10, places);
  return Math.round(n * p) / p;
}

function safeNumber(value: string): number {
  // Accept empty as NaN so validation can show
  const n = Number(value);
  return Number.isFinite(n) ? n : NaN;
}

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function saveJson(key: string, value: unknown) {
  localStorage.setItem(key, JSON.stringify(value));
}

const DEFAULT_LINES: FragranceLine[] = [
  { id: uid(), name: "Sweet Orange", pct: 45 },
  { id: uid(), name: "Lemongrass", pct: 25 },
  { id: uid(), name: "Rosemary", pct: 20 },
  { id: uid(), name: "Light Honey", pct: 10 },
];

const DEFAULT_SETTINGS = {
  waterFillG: 150,
  waxFactor: 0.86,
  fragranceLoadPct: 10,
  autoNormalize: false,
  decimalPlaces: 2,
};

export default function App() {
  const [settings, setSettings] = useState(() =>
    loadJson(STORAGE_KEYS.settings, DEFAULT_SETTINGS)
  );

  const [lines, setLines] = useState<FragranceLine[]>(() => {
    // If user has no saved blends, start with an example
    return DEFAULT_LINES;
  });

  const [blends, setBlends] = useState<SavedBlend[]>(() =>
    loadJson<SavedBlend[]>(STORAGE_KEYS.blends, [])
  );

  const [selectedBlendId, setSelectedBlendId] = useState<string>("");

  // Recipe card (export/print/share)
  const recipeRef = useRef<HTMLDivElement | null>(null);
  const [recipeTitle, setRecipeTitle] = useState<string>("My Candle Recipe");
  const [recipeWaxType, setRecipeWaxType] = useState<string>("");
  const [recipeNotes, setRecipeNotes] = useState<string>("");

  // Persist settings and blends
  useEffect(() => saveJson(STORAGE_KEYS.settings, settings), [settings]);
  useEffect(() => saveJson(STORAGE_KEYS.blends, blends), [blends]);

  // If user selects a saved blend, load it
  useEffect(() => {
    if (!selectedBlendId) return;
    const b = blends.find((x) => x.id === selectedBlendId);
    if (!b) return;
    // ensure fresh IDs so editing doesn’t mutate saved object reference patterns
    setLines(b.lines.map((l) => ({ ...l, id: uid() })));
  }, [selectedBlendId, blends]);

  const pctSum = useMemo(
    () => lines.reduce((acc, l) => acc + (Number.isFinite(l.pct) ? l.pct : 0), 0),
    [lines]
  );

  const normalizedLines = useMemo(() => {
    if (!settings.autoNormalize) return lines;

    const sum = pctSum;
    if (sum <= 0) return lines;
    return lines.map((l) => ({
      ...l,
      pct: (l.pct / sum) * 100,
    }));
  }, [lines, pctSum, settings.autoNormalize]);

  const waterFillG = Number.isFinite(settings.waterFillG)
    ? settings.waterFillG
    : NaN;

  const waxFactor = Number.isFinite(settings.waxFactor)
    ? settings.waxFactor
    : NaN;

  const fragranceLoadPct = Number.isFinite(settings.fragranceLoadPct)
    ? settings.fragranceLoadPct
    : NaN;

  const waxG = useMemo(() => {
    if (!Number.isFinite(waterFillG) || !Number.isFinite(waxFactor)) return NaN;
    return waterFillG * waxFactor;
  }, [waterFillG, waxFactor]);

  const totalFOG = useMemo(() => {
    if (!Number.isFinite(waxG) || !Number.isFinite(fragranceLoadPct)) return NaN;
    return waxG * (fragranceLoadPct / 100);
  }, [waxG, fragranceLoadPct]);

  const rows = useMemo(() => {
    const dp = settings.decimalPlaces;
    if (!Number.isFinite(totalFOG)) {
      return normalizedLines.map((l) => ({
        ...l,
        grams: NaN,
        gramsRounded: "",
      }));
    }

    return normalizedLines.map((l) => {
      const pct = Number.isFinite(l.pct) ? l.pct : 0;
      const grams = totalFOG * (pct / 100);
      const gramsRounded = Number.isFinite(grams) ? round(grams, dp).toFixed(dp) : "";
      return { ...l, grams, gramsRounded };
    });
  }, [normalizedLines, totalFOG, settings.decimalPlaces]);

  const waxGRounded = Number.isFinite(waxG)
    ? round(waxG, settings.decimalPlaces).toFixed(settings.decimalPlaces)
    : "";

  const totalFORounded = Number.isFinite(totalFOG)
    ? round(totalFOG, settings.decimalPlaces).toFixed(settings.decimalPlaces)
    : "";

  const pctSumRounded = round(pctSum, 4);

  const validation = useMemo(() => {
    const issues: string[] = [];

    if (!Number.isFinite(waterFillG) || waterFillG <= 0) {
      issues.push("Water-fill grams must be a number greater than 0.");
    }
    if (!Number.isFinite(waxFactor) || waxFactor <= 0 || waxFactor > 2) {
      issues.push("Wax factor should be > 0 (commonly around 0.80–0.95).");
    }
    if (!Number.isFinite(fragranceLoadPct) || fragranceLoadPct <= 0 || fragranceLoadPct > 20) {
      issues.push("Fragrance load % should be > 0 and typically <= 20.");
    }

    const hasBlankName = normalizedLines.some((l) => !l.name.trim());
    if (hasBlankName) issues.push("Each fragrance must have a name.");

    const anyNegative = normalizedLines.some((l) => !Number.isFinite(l.pct) || l.pct < 0);
    if (anyNegative) issues.push("Blend percentages must be numbers ≥ 0.");

    if (!settings.autoNormalize) {
      // Allow tiny floating error
      if (Math.abs(pctSum - 100) > 0.0001) {
        issues.push(`Blend percentages must total 100%. Current total: ${pctSumRounded}%.`);
      }
    } else {
      if (pctSum <= 0) {
        issues.push("Auto-normalize is on, but your blend total is 0%. Add some percentages.");
      }
    }

    if (normalizedLines.length === 0) issues.push("Add at least one fragrance line.");

    return issues;
  }, [
    fragranceLoadPct,
    normalizedLines,
    pctSum,
    pctSumRounded,
    settings.autoNormalize,
    waterFillG,
    waxFactor,
  ]);

  const canExport = validation.length === 0 && Number.isFinite(waxG) && Number.isFinite(totalFOG);

  function buildRecipeFilename(ext: "pdf" | "html" = "pdf") {
    const base = (recipeTitle || "candle-recipe").trim() || "candle-recipe";
    const safe = base
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64);
    const stamp = new Date().toISOString().slice(0, 10);
    return `${safe || "candle-recipe"}-${stamp}.${ext}`;
  }

  async function downloadRecipePdf() {
    const el = recipeRef.current;
    if (!el) return;
    if (!canExport) {
      alert("Please fix validation issues before exporting a recipe card.");
      return;
    }

    const options = {
      margin: 18,
      filename: buildRecipeFilename("pdf"),
      image: { type: "jpeg", quality: 0.98 },
      html2canvas: { scale: 2, useCORS: true },
      jsPDF: { unit: "pt", format: "letter", orientation: "portrait" },
      pagebreak: { mode: ["avoid-all", "css", "legacy"] },
    };

    // html2pdf saves directly to the user's downloads.
    await html2pdf().set(options).from(el).save();
  }

  async function shareRecipePdf() {
    const el = recipeRef.current;
    if (!el) return;
    if (!canExport) {
      alert("Please fix validation issues before sharing a recipe card.");
      return;
    }

    // Web Share API with files is not supported everywhere.
    const navAny = navigator as unknown as {
      share?: (data: { title?: string; text?: string; files?: File[] }) => Promise<void>;
      canShare?: (data: { files: File[] }) => boolean;
    };

    const options = {
      margin: 18,
      image: { type: "jpeg", quality: 0.98 },
      html2canvas: { scale: 2, useCORS: true },
      jsPDF: { unit: "pt", format: "letter", orientation: "portrait" },
      pagebreak: { mode: ["avoid-all", "css", "legacy"] },
    };

    try {
      // Try to create a PDF Blob
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const worker: any = html2pdf().set(options).from(el).toPdf();

      // Different html2pdf builds expose different output helpers.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const blob: Blob = (await (worker.outputPdf ? worker.outputPdf("blob") : worker.output("blob"))) as Blob;

      const file = new File([blob], buildRecipeFilename("pdf"), {
        type: "application/pdf",
      });

      if (navAny.share && (!navAny.canShare || navAny.canShare({ files: [file] }))) {
        await navAny.share({
          title: recipeTitle || "Candle Recipe",
          text: "Candle recipe card PDF",
          files: [file],
        });
        return;
      }

      // Fallback: download if sharing isn't supported
      await html2pdf().set({ ...options, filename: buildRecipeFilename("pdf") }).from(el).save();
      alert("Sharing isn't supported in this browser. Downloaded the PDF instead.");
    } catch (err) {
      console.error(err);
      alert("Could not generate/share the PDF in this browser. Try downloading instead.");
    }
  }

  function printRecipeCard() {
    const el = recipeRef.current;
    if (!el) return;
    if (!canExport) {
      alert("Please fix validation issues before printing a recipe card.");
      return;
    }

    // Print just the recipe card by rendering it into a new window.
    const win = window.open("", "_blank", "noopener,noreferrer");
    if (!win) {
      alert("Popup blocked. Allow popups to print the recipe card.");
      return;
    }

    const html = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${(recipeTitle || "Candle Recipe").replace(/</g, "&lt;")}</title>
    <style>
      body { font-family: system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif; padding: 24px; }
      @page { margin: 18mm; }
      * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    </style>
  </head>
  <body>${el.outerHTML}</body>
</html>`;

    win.document.open();
    win.document.write(html);
    win.document.close();
    win.focus();
    // Give the browser a moment to render
    setTimeout(() => {
      win.print();
      win.close();
    }, 250);
  }

  function addLine() {
    setLines((prev) => [...prev, { id: uid(), name: "", pct: 0 }]);
  }

  function removeLine(id: string) {
    setLines((prev) => prev.filter((l) => l.id !== id));
  }

  function updateLine(id: string, patch: Partial<FragranceLine>) {
    setLines((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  }

  function saveCurrentBlend() {
    const name = prompt("Name this blend (e.g., Lowcountry Citrus Grove):")?.trim();
    if (!name) return;

    const now = Date.now();
    const newBlend: SavedBlend = {
      id: uid(),
      name,
      lines: lines.map((l) => ({ ...l })), // store as-is (not normalized) so you keep intent
      createdAt: now,
      updatedAt: now,
    };

    setBlends((prev) => [newBlend, ...prev]);
    setSelectedBlendId(newBlend.id);
  }

  function overwriteSelectedBlend() {
    if (!selectedBlendId) return;
    const existing = blends.find((b) => b.id === selectedBlendId);
    if (!existing) return;

    const confirmed = confirm(`Overwrite "${existing.name}" with current lines?`);
    if (!confirmed) return;

    setBlends((prev) =>
      prev.map((b) =>
        b.id === selectedBlendId
          ? { ...b, lines: lines.map((l) => ({ ...l })), updatedAt: Date.now() }
          : b
      )
    );
  }

  function deleteSelectedBlend() {
    if (!selectedBlendId) return;
    const existing = blends.find((b) => b.id === selectedBlendId);
    if (!existing) return;

    const confirmed = confirm(`Delete "${existing.name}"? This cannot be undone.`);
    if (!confirmed) return;

    setBlends((prev) => prev.filter((b) => b.id !== selectedBlendId));
    setSelectedBlendId("");
  }

  function resetToExample() {
    setLines(DEFAULT_LINES.map((l) => ({ ...l, id: uid() })));
    setSelectedBlendId("");
  }

  return (
    <div style={styles.page}>
      <div style={styles.container}>
        <header style={styles.header}>
          <div>
            <h1 style={styles.h1}>Candle Fragrance Blend Calculator</h1>
            <p style={styles.sub}>
              Enter container fill, wax factor, fragrance load, and a multi-oil blend. Get wax grams,
              total fragrance oil grams, and grams per oil.
            </p>
          </div>
        </header>

        <section style={styles.card}>
          <h2 style={styles.h2}>Inputs</h2>

          <div style={styles.grid}>
            <label style={styles.field}>
              <span style={styles.label}>Water-fill grams (to pour line)</span>
              <input
                style={styles.input}
                inputMode="decimal"
                value={String(settings.waterFillG)}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, waterFillG: safeNumber(e.target.value) }))
                }
                placeholder="e.g., 150"
              />
              <span style={styles.help}>We’ll compute wax grams using the wax factor.</span>
            </label>

            <label style={styles.field}>
              <span style={styles.label}>Wax factor</span>
              <input
                style={styles.input}
                inputMode="decimal"
                value={String(settings.waxFactor)}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, waxFactor: safeNumber(e.target.value) }))
                }
                placeholder="e.g., 0.86"
              />
              <span style={styles.help}>Example: 150 × 0.86 = 129g wax.</span>
            </label>

            <label style={styles.field}>
              <span style={styles.label}>Fragrance load %</span>
              <input
                style={styles.input}
                inputMode="decimal"
                value={String(settings.fragranceLoadPct)}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, fragranceLoadPct: safeNumber(e.target.value) }))
                }
                placeholder="e.g., 10"
              />
              <span style={styles.help}>Total Fragrance Oil = wax grams × (load% / 100)</span>
            </label>

            <label style={styles.field}>
              <span style={styles.label}>Decimal places</span>
              <select
                style={styles.input}
                value={String(settings.decimalPlaces)}
                onChange={(e) =>
                  setSettings((s) => ({
                    ...s,
                    decimalPlaces: clamp(parseInt(e.target.value, 10), 0, 4),
                  }))
                }
              >
                <option value="0">0</option>
                <option value="1">1</option>
                <option value="2">2</option>
                <option value="3">3</option>
                <option value="4">4</option>
              </select>
              <span style={styles.help}>Rounding for grams outputs.</span>
            </label>

            <label style={{ ...styles.field, ...styles.checkboxField }}>
              <input
                type="checkbox"
                checked={settings.autoNormalize}
                onChange={(e) => setSettings((s) => ({ ...s, autoNormalize: e.target.checked }))}
              />
              <span style={styles.checkboxText}>
                Auto-normalize blend % (if total ≠ 100)
              </span>
            </label>

            <div style={styles.field}>
              <span style={styles.label}>Saved blends</span>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <select
                  style={{ ...styles.input, flex: 1, minWidth: 240 }}
                  value={selectedBlendId}
                  onChange={(e) => setSelectedBlendId(e.target.value)}
                >
                  <option value="">— Select a saved blend —</option>
                  {blends.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
                <button style={styles.btn} onClick={saveCurrentBlend}>
                  Save new
                </button>
                <button
                  style={styles.btn}
                  onClick={overwriteSelectedBlend}
                  disabled={!selectedBlendId}
                  title={!selectedBlendId ? "Select a saved blend first" : ""}
                >
                  Overwrite
                </button>
                <button
                  style={{ ...styles.btn, ...styles.btnDanger }}
                  onClick={deleteSelectedBlend}
                  disabled={!selectedBlendId}
                >
                  Delete
                </button>
                <button style={styles.btn} onClick={resetToExample}>
                  Example
                </button>
              </div>
              <span style={styles.help}>Blends are stored locally in your browser (localStorage).</span>
            </div>
          </div>
        </section>

        <section style={styles.card}>
          <div style={styles.cardHeaderRow}>
            <h2 style={styles.h2}>Blend</h2>
            <div style={{ display: "flex", gap: 8 }}>
              <button style={styles.btn} onClick={addLine}>
                + Add fragrance
              </button>
            </div>
          </div>

          <div style={styles.tableWrap}>
            <table style={styles.table}>
              <thead>
                <tr>
                  <th style={styles.th}>Fragrance</th>
                  <th style={styles.th}>Blend %</th>
                  <th style={styles.th}>Grams</th>
                  <th style={styles.th}></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((l) => (
                  <tr key={l.id}>
                    <td style={styles.td}>
                      <input
                        style={styles.input}
                        value={l.name}
                        onChange={(e) => updateLine(l.id, { name: e.target.value })}
                        placeholder="e.g., Sweet Orange"
                      />
                    </td>
                    <td style={styles.td}>
                      <input
                        style={styles.input}
                        inputMode="decimal"
                        value={Number.isFinite(l.pct) ? String(round(l.pct, 6)) : ""}
                        onChange={(e) => updateLine(l.id, { pct: safeNumber(e.target.value) })}
                        placeholder="e.g., 45"
                      />
                    </td>
                    <td style={styles.td}>
                      <div style={styles.gramsCell}>
                        {Number.isFinite(totalFOG) ? l.gramsRounded : "—"}
                      </div>
                    </td>
                    <td style={styles.td}>
                      <button style={{ ...styles.btn, ...styles.btnSmall }} onClick={() => removeLine(l.id)}>
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
                <tr>
                  <td style={{ ...styles.td, fontWeight: 700 }}>Total</td>
                  <td style={{ ...styles.td, fontWeight: 700 }}>
                    {settings.autoNormalize ? `${pctSumRounded}% (auto)` : `${pctSumRounded}%`}
                  </td>
                  <td style={{ ...styles.td, fontWeight: 700 }}>
                    {Number.isFinite(totalFOG) ? totalFORounded : "—"}
                  </td>
                  <td style={styles.td}></td>
                </tr>
              </tbody>
            </table>
          </div>

          {validation.length > 0 && (
            <div style={styles.alert}>
              <strong>Fix these to calculate accurately:</strong>
              <ul style={{ marginTop: 8, marginBottom: 0 }}>
                {validation.map((v) => (
                  <li key={v}>{v}</li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <section style={styles.card}>
          <h2 style={styles.h2}>Results</h2>
          <div style={styles.resultsGrid}>
            <div style={styles.resultBox}>
              <div style={styles.resultLabel}>Wax grams</div>
              <div style={styles.resultValue}>{waxGRounded || "—"}</div>
            </div>

            <div style={styles.resultBox}>
              <div style={styles.resultLabel}>Total fragrance oil (FO) grams</div>
              <div style={styles.resultValue}>{totalFORounded || "—"}</div>
            </div>

            <div style={styles.resultBox}>
              <div style={styles.resultLabel}>Formula</div>
              <div style={styles.resultMono}>
                wax = waterFill × waxFactor<br />
                totalFO = wax × (load% / 100)<br />
                eachFO = totalFO × (blend% / 100)
              </div>
            </div>
          </div>

          <div style={{ height: 16 }} />

          <div style={styles.recipeCardWrap}>
            <div style={styles.cardHeaderRow}>
              <h3 style={styles.h3}>Recipe Card</h3>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button style={styles.btn} onClick={printRecipeCard} disabled={!canExport}>
                  Print
                </button>
                <button style={styles.btn} onClick={downloadRecipePdf} disabled={!canExport}>
                  Download PDF
                </button>
                <button style={styles.btn} onClick={shareRecipePdf} disabled={!canExport}>
                  Share PDF
                </button>
              </div>
            </div>

            <div style={styles.recipeInputsGrid}>
              <label style={styles.field}>
                <span style={styles.label}>Recipe title</span>
                <input
                  style={styles.input}
                  value={recipeTitle}
                  onChange={(e) => setRecipeTitle(e.target.value)}
                  placeholder="e.g., Lowcountry Citrus Grove"
                />
              </label>

              <label style={styles.field}>
                <span style={styles.label}>Wax type (optional)</span>
                <input
                  style={styles.input}
                  value={recipeWaxType}
                  onChange={(e) => setRecipeWaxType(e.target.value)}
                  placeholder="e.g., Soy 464"
                />
              </label>

              <label style={{ ...styles.field, gridColumn: "1 / -1" }}>
                <span style={styles.label}>Notes (optional)</span>
                <textarea
                  style={{ ...styles.input, minHeight: 90, resize: "vertical" as const }}
                  value={recipeNotes}
                  onChange={(e) => setRecipeNotes(e.target.value)}
                  placeholder="e.g., Pour at 135°F. Cure 10–14 days."
                />
              </label>
            </div>

            {/* This element is what we export/print */}
            <div ref={recipeRef} style={styles.recipeCard}>
              <div style={styles.recipeHeader}>
                <div>
                  <div style={styles.recipeTitle}>{recipeTitle || "Candle Recipe"}</div>
                  <div style={styles.recipeMeta}>
                    {recipeWaxType ? <span style={styles.pill}>Wax: {recipeWaxType}</span> : null}
                    <span style={styles.pill}>Water fill: {Number.isFinite(waterFillG) ? round(waterFillG, 2) : "—"} g</span>
                    <span style={styles.pill}>Wax factor: {Number.isFinite(waxFactor) ? round(waxFactor, 4) : "—"}</span>
                    <span style={styles.pill}>Load: {Number.isFinite(fragranceLoadPct) ? round(fragranceLoadPct, 2) : "—"}%</span>
                    <span style={styles.pill}>Blend total: {pctSumRounded}%{settings.autoNormalize ? " (auto)" : ""}</span>
                  </div>
                </div>
                <div style={styles.recipeStamp}>
                  {new Date().toLocaleDateString()}
                </div>
              </div>

              <div style={styles.recipeSummaryGrid}>
                <div style={styles.summaryBox}>
                  <div style={styles.summaryLabel}>Wax grams</div>
                  <div style={styles.summaryValue}>{waxGRounded || "—"}</div>
                </div>
                <div style={styles.summaryBox}>
                  <div style={styles.summaryLabel}>Total FO grams</div>
                  <div style={styles.summaryValue}>{totalFORounded || "—"}</div>
                </div>
                <div style={styles.summaryBox}>
                  <div style={styles.summaryLabel}>Formula</div>
                  <div style={styles.summaryMono}>
                    wax = waterFill × waxFactor
                    <br />
                    totalFO = wax × (load% / 100)
                    <br />
                    eachFO = totalFO × (blend% / 100)
                  </div>
                </div>
              </div>

              <div style={styles.recipeTableWrap}>
                <table style={styles.recipeTable}>
                  <thead>
                    <tr>
                      <th style={styles.recipeTh}>Fragrance</th>
                      <th style={styles.recipeThRight}>Blend %</th>
                      <th style={styles.recipeThRight}>Grams</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id}>
                        <td style={styles.recipeTd}>{r.name || "—"}</td>
                        <td style={styles.recipeTdRight}>{Number.isFinite(r.pct) ? round(r.pct, 4) : "—"}</td>
                        <td style={styles.recipeTdRight}>{Number.isFinite(totalFOG) ? r.gramsRounded : "—"}</td>
                      </tr>
                    ))}
                    <tr>
                      <td style={{ ...styles.recipeTd, fontWeight: 800 }}>Total</td>
                      <td style={{ ...styles.recipeTdRight, fontWeight: 800 }}>{pctSumRounded}%</td>
                      <td style={{ ...styles.recipeTdRight, fontWeight: 800 }}>{totalFORounded || "—"}</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {recipeNotes.trim() ? (
                <div style={styles.recipeNotes}>
                  <div style={styles.notesLabel}>Notes</div>
                  <div style={styles.notesText}>{recipeNotes}</div>
                </div>
              ) : null}

              <div style={styles.recipeFooter}>
                Saved locally in your browser • Exported as PDF for sharing/printing
              </div>
            </div>

            {!canExport && (
              <div style={styles.help}>
                Fix validation issues above to enable Print / Download / Share.
              </div>
            )}
          </div>

        </section>
      </div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  page: {
    minHeight: "100vh",
    background: "#0b0f17",
    color: "#e9eef7",
    padding: "28px 16px",
    fontFamily:
      'ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, "Helvetica Neue", Arial, "Noto Sans", "Liberation Sans", sans-serif',
  },
  container: { maxWidth: 1000, margin: "0 auto" },
  header: {
    display: "flex",
    gap: 16,
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 16,
  },
  h1: { margin: 0, fontSize: 28, letterSpacing: 0.2 },
  sub: { margin: "8px 0 0", opacity: 0.85, lineHeight: 1.4 },
  h2: { margin: 0, fontSize: 18 },
  card: {
    background: "#051841",
    border: "1px solid rgba(255,255,255,0.08)",
    borderRadius: 14,
    padding: 16,
    marginTop: 12,
    boxShadow: "0 6px 22px rgba(0,0,0,0.25)",
  },
  cardHeaderRow: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
    marginBottom: 12,
  },
  grid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
    gap: 12,
    marginTop: 12,
  },
  field: { display: "flex", flexDirection: "column", gap: 6 },
  label: { fontSize: 13, opacity: 0.9 },
  help: { fontSize: 12, opacity: 0.7, lineHeight: 1.3 },
  input: {
    width: "90%",
    padding: "10px 12px",
    borderRadius: 10,
    border: "1px solid rgba(255,255,255,0.12)",
    background: "#010c23",
    color: "#e9eef7",
    outline: "none",
  },
  checkboxField: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 22,
  },
  checkboxText: { fontSize: 13, opacity: 0.9 },
  tableWrap: { overflowX: "auto", marginTop: 10 },
  table: { width: "100%", borderCollapse: "separate", borderSpacing: 0 },
  th: {
    textAlign: "left",
    fontSize: 12,
    opacity: 0.75,
    padding: "10px 8px",
    borderBottom: "1px solid rgba(255,255,255,0.08)",
  },
  td: {
    padding: "10px 8px",
    borderBottom: "1px solid rgba(255,255,255,0.06)",
    verticalAlign: "middle",
  },
  gramsCell: {
    fontVariantNumeric: "tabular-nums",
    padding: "10px 12px",
    borderRadius: 10,
    background: "rgba(255,255,255,0.04)",
    border: "1px solid rgba(255,255,255,0.06)",
    minWidth: 90,
  },
  btn: {
    padding: "10px 12px",
    borderRadius: 10,
    border: "1px solid rgba(255,255,255,0.14)",
    background: "#0b1220",
    color: "#e9eef7",
    cursor: "pointer",
    fontSize: 13,
  },
  btnSmall: { padding: "8px 10px", fontSize: 12 },
  btnDanger: { borderColor: "rgba(255,70,70,0.5)" },
  alert: {
    marginTop: 12,
    padding: 12,
    borderRadius: 12,
    background: "rgba(255,180,0,0.08)",
    border: "1px solid rgba(255,180,0,0.25)",
    color: "#ffd38a",
  },
  resultsGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
    gap: 12,
    marginTop: 12,
  },
  resultBox: {
    padding: 14,
    borderRadius: 14,
    background: "rgba(255,255,255,0.04)",
    border: "1px solid rgba(255,255,255,0.06)",
  },
  resultLabel: { fontSize: 12, opacity: 0.75, marginBottom: 6 },
  resultValue: { fontSize: 22, fontWeight: 700, fontVariantNumeric: "tabular-nums" },
  resultMono: {
    fontFamily:
      'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
    fontSize: 12,
    opacity: 0.85,
    lineHeight: 1.5,
  },
  h3: { margin: 0, fontSize: 16 },

  recipeCardWrap: {
    padding: 14,
    borderRadius: 14,
    background: "rgba(255,255,255,0.03)",
    border: "1px solid rgba(255,255,255,0.06)",
  },
  recipeInputsGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
    gap: 12,
    marginBottom: 14,
  },
  recipeCard: {
    background: "#ffffff",
    color: "#0f172a",
    borderRadius: 16,
    border: "1px solid #e5e7eb",
    padding: 18,
    boxShadow: "0 10px 22px rgba(0,0,0,0.12)",
  },
  recipeHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 12,
    borderBottom: "1px solid #eef2f7",
    paddingBottom: 12,
    marginBottom: 12,
  },
  recipeTitle: { fontSize: 18, fontWeight: 800, marginBottom: 8 },
  recipeMeta: { display: "flex", gap: 8, flexWrap: "wrap" },
  pill: {
    fontSize: 11,
    background: "#f3f4f6",
    border: "1px solid #e5e7eb",
    padding: "6px 8px",
    borderRadius: 999,
  },
  recipeStamp: {
    fontSize: 11,
    color: "#475569",
    background: "#f8fafc",
    border: "1px solid #e2e8f0",
    padding: "6px 8px",
    borderRadius: 10,
    whiteSpace: "nowrap",
  },
  recipeSummaryGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
    gap: 10,
    marginBottom: 12,
  },
  summaryBox: {
    border: "1px solid #e5e7eb",
    borderRadius: 12,
    padding: 10,
    background: "#ffffff",
  },
  summaryLabel: { fontSize: 11, color: "#64748b", marginBottom: 4 },
  summaryValue: { fontSize: 16, fontWeight: 800, fontVariantNumeric: "tabular-nums" },
  summaryMono: {
    fontFamily:
      'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
    fontSize: 11,
    color: "#0f172a",
    lineHeight: 1.5,
  },
  recipeTableWrap: { overflowX: "auto" },
  recipeTable: { width: "100%", borderCollapse: "collapse" as const, marginTop: 6 },
  recipeTh: {
    textAlign: "left",
    fontSize: 11,
    color: "#334155",
    padding: "8px 6px",
    borderBottom: "1px solid #e5e7eb",
  },
  recipeThRight: {
    textAlign: "right",
    fontSize: 11,
    color: "#334155",
    padding: "8px 6px",
    borderBottom: "1px solid #e5e7eb",
  },
  recipeTd: {
    padding: "8px 6px",
    borderBottom: "1px solid #f1f5f9",
    fontSize: 12,
  },
  recipeTdRight: {
    padding: "8px 6px",
    borderBottom: "1px solid #f1f5f9",
    fontSize: 12,
    textAlign: "right",
    fontVariantNumeric: "tabular-nums",
  },
  recipeNotes: {
    marginTop: 12,
    paddingTop: 12,
    borderTop: "1px solid #eef2f7",
  },
  notesLabel: { fontSize: 11, color: "#64748b", marginBottom: 6, fontWeight: 700 },
  notesText: { fontSize: 12, color: "#0f172a", whiteSpace: "pre-wrap" as const },
  recipeFooter: { marginTop: 12, fontSize: 10, color: "#64748b" },
  footerNote: { marginTop: 12, opacity: 0.8, lineHeight: 1.5, fontSize: 13 },
};

