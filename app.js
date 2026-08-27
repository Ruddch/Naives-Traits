const CID = "bafybeihvjufwwrl42rjjoqkh6ksqranilri2dj7le7yggch7toxima5f4i";
const GATEWAYS = [
  `https://verse-public-gateway.myfilebase.com/ipfs/${CID}/index.html`,
  `https://ipfs.io/ipfs/${CID}/index.html`,
];
const GEN_URL = GATEWAYS[0];
const THRESHOLDS = [
  { name: "legendary", min: 53.49 },
  { name: "epic", min: 48.97 },
  { name: "rare", min: 45.02 },
  { name: "uncommon", min: 41.86 },
  { name: "common", min: 0 },
];
const SCORE_CAP = 60;

const $ = (id) => document.getElementById(id);

function log(msg, cls) {
  const box = $("log");
  const d = document.createElement("div");
  if (cls) d.className = cls;
  d.textContent = new Date().toLocaleTimeString() + "  " + msg;
  box.insertBefore(d, box.firstChild);
  while (box.children.length > 40) box.removeChild(box.lastChild);
}

function setPill(text, cls) {
  const el = $("enginePill");
  el.textContent = text;
  el.className = "pill " + (cls || "dim");
}

function parseOne(raw) {
  let s = String(raw || "").trim();
  if (!s) return null;

  if (/^https?:\/\//i.test(s) || s.startsWith("data:")) {
    try {
      const u = new URL(s);
      const payload = u.searchParams.get("payload");
      const hash = u.searchParams.get("hash");
      if (payload) {
        const j = JSON.parse(atob(payload));
        s = j.hash || "";
      } else if (hash) {
        s = hash;
      }
    } catch {
      throw new Error("не разобрал URL: " + raw.slice(0, 48));
    }
  } else if (!s.startsWith("0x") && /^[A-Za-z0-9+/=]+$/.test(s) && s.length > 80) {
    try {
      const j = JSON.parse(atob(s));
      if (j && j.hash) s = j.hash;
    } catch {}
  }

  s = s.replace(/^0x/i, "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(s)) {
    throw new Error("это не hash: " + String(raw).slice(0, 40));
  }
  return "0x" + s;
}

function parseMany(text) {
  const parts = String(text || "")
    .split(/[\s,;]+/)
    .map((x) => x.trim())
    .filter(Boolean);
  const out = [];
  const seen = new Set();
  for (const p of parts) {
    const h = parseOne(p);
    if (!h || seen.has(h)) continue;
    seen.add(h);
    out.push(h);
  }
  return out;
}

function nextTier(score) {
  const n = Number(score);
  for (let i = THRESHOLDS.length - 1; i >= 0; i--) {
    const cur = THRESHOLDS[i];
    const better = THRESHOLDS[i - 1];
    if (n >= cur.min) {
      if (!better) return "max tier";
      const gap = (better.min - n).toFixed(2);
      return `до ${better.name} ещё ${gap}`;
    }
  }
  return "";
}

function pct(p) {
  const n = Number(p);
  if (!Number.isFinite(n)) return "—";
  return (n * 100).toFixed(2) + "%";
}

let patchedSource = null;
let enginePromise = null;

function extractMainScript(html) {
  const blocks = [...html.matchAll(/<script>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
  if (!blocks.length) throw new Error("в HTML нет <script>");
  return blocks.sort((a, b) => b.length - a.length)[0];
}

function patchGenerator(script) {
  const injected =
    'var wr0z=new URLSearchParams(window.__NAIVES_SEARCH||window.location["search"]);';
  script = script.replace(
    'var wr0z=new URLSearchParams(window.location["search"]);',
    injected,
  );
  if (!script.includes("window.__NAIVES_SEARCH")) {
    throw new Error("не смог подменить location.search");
  }
  const start = script.indexOf("var mdcc;if(!u16r)");
  const end = script.indexOf('lq31["style"]["height"]=""');
  if (start < 0 || end < 0 || end < start) throw new Error("генератор изменился — не нашёл rbqe bootstrap");
  const newBlock =
    "var mdcc;{const e9xx=n3xd(__cm_s(579)+al82);mdcc={traits:rbqe(new ycp2(e9xx))}};";
  script = script.slice(0, start) + newBlock + script.slice(end);
  script = script.replace(
    'window["$artifact"]={features:nth8,aspectRatio:1};',
    'window["$artifact"]={features:nth8,aspectRatio:1};window.__meta=mdcc.traits.meta;',
  );
  if (!script.includes("window.__meta")) throw new Error("не смог экспортировать meta");
  return script;
}

async function fetchText(url) {
  const r = await fetch(url, { mode: "cors" });
  if (!r.ok) throw new Error("HTTP " + r.status + " " + url);
  return r.text();
}

async function loadEngine() {
  if (patchedSource) return patchedSource;
  if (enginePromise) return enginePromise;
  enginePromise = (async () => {
    setPill("loading engine", "dim");
    log("качаю генератор с IPFS…");
    let html = null;
    let last = null;
    for (const url of GATEWAYS) {
      try {
        html = await fetchText(url);
        log("generator: " + url.replace("https://", ""), "ok");
        break;
      } catch (e) {
        last = e;
        log(String(e.message || e), "err");
      }
    }
    if (!html) throw last || new Error("не скачал генератор");
    patchedSource = patchGenerator(extractMainScript(html));
    setPill("engine ready", "ok");
    log("engine ready · " + (patchedSource.length / 1024).toFixed(0) + " KB", "ok");
    return patchedSource;
  })().catch((e) => {
    enginePromise = null;
    setPill("engine failed", "bad");
    throw e;
  });
  return enginePromise;
}

function runHash(hash) {
  return new Promise((resolve, reject) => {
    const iframe = document.createElement("iframe");
    iframe.style.cssText = "position:absolute;width:0;height:0;border:0;opacity:0;pointer-events:none";
    const js =
      `window.__naivesBoot=1;` +
      `window.onerror=function(m){window.__naivesErr=String(m)};` +
      `window.__NAIVES_SEARCH=${JSON.stringify("?hash=" + hash)};` +
      patchedSource +
      `;window.__naivesEnd=1;`;
    let done = false;
    const cleanup = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      iframe.remove();
    };
    const finishErr = (e) => {
      if (done) return;
      cleanup();
      reject(e instanceof Error ? e : new Error(String(e)));
    };
    const timer = setTimeout(() => finishErr(new Error("timeout " + hash.slice(0, 10))), 12000);
    iframe.addEventListener("load", () => {
      try {
        const doc = iframe.contentDocument;
        const w = iframe.contentWindow;
        if (!doc || !w) throw new Error("no iframe document");
        w.eval(js);
        if (w.__naivesErr) throw new Error(w.__naivesErr);
        const features = w.$artifact && w.$artifact.features;
        const raw = w.__meta;
        if (!features || !raw) {
          throw new Error(
            "генератор не вернул $artifact · boot=" +
              w.__naivesBoot +
              " done=" +
              w.__done +
              " keys=" +
              Object.keys(w).filter((k) => /artifact|meta|cm_s|done|naives/i.test(k)).join(","),
          );
        }
        cleanup();
        resolve({
          hash,
          features,
          meta: {
            score: raw.score,
            tier: raw.tier,
            rarest: raw.rarest,
            rarestTier: raw.rarestTier,
            attributes: raw.attributes,
          },
        });
      } catch (e) {
        finishErr(e);
      }
    }, { once: true });
    iframe.srcdoc = "<!DOCTYPE html><canvas id=c></canvas>";
    document.body.appendChild(iframe);
  });
}

function previewSrc(hash) {
  return `${GEN_URL}?hash=${encodeURIComponent(hash)}&size=760`;
}

function renderResult(item, withPreview) {
  const { hash, features, meta } = item;
  const tier = String((meta && meta.tier) || (features && features.tier) || "—").toLowerCase();
  const score = meta && meta.score != null ? Number(meta.score) : null;
  const width = score == null ? 0 : Math.min(100, (score / SCORE_CAP) * 100);
  const attrs = (meta && meta.attributes) || [];
  const rows = attrs
    .map(
      (a) => `<tr>
        <td>${esc(a.trait_type)}</td>
        <td class="val">${esc(a.value)}</td>
        <td class="pct">${esc(pct(a.p))}</td>
        <td class="ptier ${esc(String(a.tier || "").toLowerCase())}">${esc(a.tier || "")}</td>
      </tr>`,
    )
    .join("");

  const preview = withPreview
    ? `<div class="preview"><iframe title="preview" src="${esc(previewSrc(hash))}" loading="lazy"></iframe></div>`
    : "";

  return `<article class="card">
    <div class="card-head">
      <div>
        <div class="tier-badge ${esc(tier)}">${esc(tier)}</div>
        <div class="hash">${esc(hash)}</div>
      </div>
    </div>
    <div class="score-row">
      <div class="score-meta">
        <span>score ${score == null ? "—" : score.toFixed(2)}</span>
        <span>${esc(nextTier(score))} · rarest ${meta && meta.rarest != null ? Number(meta.rarest).toFixed(2) + "%" : "—"} (${esc((meta && meta.rarestTier) || "—")})</span>
      </div>
      <div class="bar ${esc(tier)}"><i style="width:${width}%"></i></div>
    </div>
    <div class="layout">
      <table>
        <thead><tr><th>trait</th><th>value</th><th>freq</th><th>tier</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      ${preview}
    </div>
    <div class="card-actions">
      <button type="button" class="btn tiny" data-copy="${esc(hash)}">Copy JSON</button>
      <a class="btn tiny" href="${esc(previewSrc(hash))}" target="_blank" rel="noreferrer">Open generator</a>
    </div>
  </article>`;
}

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const cache = new Map();

async function check() {
  let hashes;
  try {
    hashes = parseMany($("hashIn").value);
  } catch (e) {
    log(String(e.message || e), "err");
    return;
  }
  if (!hashes.length) {
    log("вставь hash", "err");
    return;
  }
  $("checkBtn").disabled = true;
  try {
    await loadEngine();
    const withPreview = $("previewOn").checked && hashes.length === 1;
    const items = [];
    for (const hash of hashes) {
      if (!cache.has(hash)) {
        log("считаю " + hash.slice(0, 10) + "…");
        cache.set(hash, await runHash(hash));
      }
      items.push(cache.get(hash));
    }
    $("results").innerHTML = items.map((it) => renderResult(it, withPreview)).join("");
    $("results").querySelectorAll("[data-copy]").forEach((btn) => {
      btn.onclick = () => {
        const it = cache.get(btn.dataset.copy);
        navigator.clipboard.writeText(JSON.stringify(it, null, 2));
        log("скопировал JSON", "ok");
      };
    });
    log("готово · " + items.length, "ok");
  } catch (e) {
    log(String(e.message || e), "err");
  } finally {
    $("checkBtn").disabled = false;
  }
}

$("checkBtn").onclick = check;
$("clearBtn").onclick = () => {
  $("hashIn").value = "";
  $("results").innerHTML = `<div class="empty">Вставь hash и нажми Проверить</div>`;
};
$("hashIn").addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === "Enter") check();
});

const boot = new URLSearchParams(location.search).get("hash") || location.hash.replace(/^#/, "");
if (boot) {
  $("hashIn").value = boot;
  check();
} else {
  loadEngine().catch((e) => log(String(e.message || e), "err"));
}
