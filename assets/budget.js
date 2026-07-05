/* BizOps AI · Budget Variance Analyst — frontend logic. No dependencies. */
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const analyzeBtn = $("analyze");
  const errorBox = $("error");
  const errorText = $("errorText");
  const results = $("results");

  const esc = (s) =>
    String(s == null ? "" : s).replace(/[&<>"]/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])
    );

  const EXAMPLE = `Marketing | 50000 | 68000
Engineering | 180000 | 172000
Sales | 90000 | 104000
Customer Success | 60000 | 59200
Facilities | 45000 | 38000
G&A | 55000 | 71500`;

  // Pre-baked analysis — renders instantly (no API call) for demos and is the
  // graceful fallback if a live analysis can't complete.
  const SAMPLE_RESULT = {
    summary:
      "The department is $33k (6.8%) over budget on $480k of plan, driven almost entirely by three lines: Marketing, Sales, and G&A. Engineering and Facilities came in under, and Customer Success landed on plan. The overspend is concentrated in demand-generation and one-off G&A costs, not across-the-board creep.",
    totals: { budget: "$480k", actual: "$513k", variance: "+$33k", variance_pct: 6.8 },
    lines: [
      {
        category: "Marketing",
        budget: "$50k",
        actual: "$68k",
        variance: "+$18k",
        variance_pct: 36.0,
        direction: "over",
        explanation:
          "36% over — the single biggest overspend. An extra $18k went out the door, consistent with pulling campaign or event spend forward.",
        flag: true,
      },
      {
        category: "Engineering",
        budget: "$180k",
        actual: "$172k",
        variance: "-$8k",
        variance_pct: -4.4,
        direction: "under",
        explanation:
          "4.4% under, or $8k saved — likely an open headcount req or delayed tooling/cloud spend rather than a cut.",
        flag: false,
      },
      {
        category: "Sales",
        budget: "$90k",
        actual: "$104k",
        variance: "+$14k",
        variance_pct: 15.6,
        direction: "over",
        explanation:
          "15.6% over by $14k. If it tracks with higher bookings this is healthy; if not, it is commission or travel running ahead of plan.",
        flag: true,
      },
      {
        category: "Customer Success",
        budget: "$60k",
        actual: "$59.2k",
        variance: "-$0.8k",
        variance_pct: -1.3,
        direction: "on_track",
        explanation:
          "Within 1.3% of plan — effectively on budget and well controlled. No action needed here.",
        flag: false,
      },
      {
        category: "Facilities",
        budget: "$45k",
        actual: "$38k",
        variance: "-$7k",
        variance_pct: -15.6,
        direction: "under",
        explanation:
          "15.6% under, saving $7k — consistent with reduced office usage or a deferred maintenance/lease cost.",
        flag: false,
      },
      {
        category: "G&A",
        budget: "$55k",
        actual: "$71.5k",
        variance: "+$16.5k",
        variance_pct: 30.0,
        direction: "over",
        explanation:
          "30% over by $16.5k — a large jump for a support function. Likely a one-off (legal, audit, or software true-up) worth confirming.",
        flag: true,
      },
    ],
    risks: [
      "Three lines (Marketing, Sales, G&A) account for ~$48.5k of gross overspend; the net miss is only masked by underspend elsewhere.",
      "G&A jumping 30% may signal an unbudgeted recurring cost rather than a one-time item.",
      "Engineering and Facilities underspend could reverse next period (delayed hires, deferred costs), removing the offset.",
    ],
    recommendations: [
      "Confirm whether Marketing and Sales overspend is tied to pipeline/bookings before treating it as a problem — reforecast if it is structural.",
      "Get a line-item breakdown of the $16.5k G&A overage to separate one-offs from new run-rate costs.",
      "Reallocate part of the Engineering and Facilities underspend to cover the controllable overages, and update the full-year forecast.",
    ],
  };

  $("loadExample").addEventListener("click", () => {
    $("lines").value = EXAMPLE;
    hideError();
    $("lines").focus();
  });

  function hideError() { errorBox.style.display = "none"; }
  function showError(msg) { errorText.textContent = msg; errorBox.style.display = "flex"; }
  function setLoading(on) {
    analyzeBtn.disabled = on;
    analyzeBtn.innerHTML = on ? '<span class="spinner"></span> Analyzing…' : "Analyze variance";
  }

  analyzeBtn.addEventListener("click", run);
  $("sample").addEventListener("click", () => { hideError(); renderResult(SAMPLE_RESULT, null, true); });

  function fallbackToSample(reason) {
    console.warn("Live analysis unavailable, showing sample:", reason);
    renderResult(SAMPLE_RESULT, null, true);
  }

  async function run() {
    hideError();
    const lines = $("lines").value.trim();
    if (lines.length < 12) { showError("Add some budget lines first — each line as 'Category | Budget | Actual'."); return; }
    setLoading(true);
    results.classList.remove("show");
    try {
      const resp = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lines }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) { fallbackToSample(data.error || `HTTP ${resp.status}`); return; }
      renderResult(data.result, data.usage, false);
    } catch (e) {
      fallbackToSample("network error");
    } finally {
      setLoading(false);
    }
  }

  const DIR = (d) => (["over", "under", "on_track"].includes(d) ? d : "on_track");
  const fmtPct = (n) => {
    const v = Number(n);
    if (!isFinite(v)) return "—";
    return (v > 0 ? "+" : "") + v.toFixed(1) + "%";
  };

  function totalDir(t) {
    const v = Number(t.variance_pct);
    if (!isFinite(v) || Math.abs(v) <= 2) return "muted";
    return v > 0 ? "over" : "under";
  }

  function row(l) {
    const dir = DIR(l.direction);
    const flagged = l.flag === true;
    return `<tr class="${flagged ? "flagged" : ""}">
      <td class="cat">
        <div class="name">${esc(l.category)}${flagged ? '<span class="flag-dot">FLAG</span>' : ""}</div>
        <div class="why">${esc(l.explanation)}</div>
      </td>
      <td class="num">${esc(l.budget)}</td>
      <td class="num">${esc(l.actual)}</td>
      <td class="var-cell ${dir}">${esc(l.variance)}</td>
      <td class="pct ${dir}">${fmtPct(l.variance_pct)}</td>
    </tr>`;
  }

  function renderResult(r, usage, isSample) {
    if (!r || typeof r !== "object" || !Array.isArray(r.lines)) {
      showError("The analysis came back empty. Please try again.");
      return;
    }
    const t = r.totals || {};
    const vdir = totalDir(t);

    results.innerHTML = `
      <div class="res-head">
        <h2>Variance analysis</h2>${isSample ? '<span class="sample-tag">Sample</span>' : ""}
      </div>
      <p class="res-summary">${esc(r.summary)}</p>

      <div class="tiles">
        <div class="tile">
          <div class="t-lab">Total budget</div>
          <div class="t-val">${esc(t.budget || "—")}</div>
        </div>
        <div class="tile">
          <div class="t-lab">Total actual</div>
          <div class="t-val">${esc(t.actual || "—")}</div>
        </div>
        <div class="tile">
          <div class="t-lab">Total variance</div>
          <div class="t-val ${vdir}">${esc(t.variance || "—")}</div>
          <div class="t-sub ${vdir}">${fmtPct(t.variance_pct)} vs budget</div>
        </div>
      </div>

      <div class="sec">
        <h3>By category</h3>
        <div class="table-wrap">
          <table class="var">
            <thead>
              <tr>
                <th class="l">Category</th>
                <th>Budget</th>
                <th>Actual</th>
                <th>Variance</th>
                <th>%</th>
              </tr>
            </thead>
            <tbody>${r.lines.map(row).join("")}</tbody>
          </table>
        </div>
      </div>

      <div class="cols">
        <div class="sec"><h3>Top risks</h3>${liList(r.risks, "risk")}</div>
        <div class="sec"><h3>Recommendations</h3>${liList(r.recommendations, "rec")}</div>
      </div>

      ${usage ? `<div class="usage">Analyzed with Claude · ${usage.input_tokens} in / ${usage.output_tokens} out tokens</div>` : ""}`;

    results.classList.add("show");
    results.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function liList(items, cls) {
    if (!Array.isArray(items) || !items.length) return '<div class="hint">None noted.</div>';
    return `<ul class="clean ${cls || ""}">${items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
  }

  window.renderResult = renderResult;
})();
