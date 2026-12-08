import { renderRadar, svgToPngBlob } from "./radar.js";

const SCALE_MIN = 1;
const SCALE_MAX = 5;

const state = {
  schema: null,
  values: {},
  disabledBausteine: new Set(),
  disabledDimensions: new Set()
};

const PRESETS = {
  frontal: { default: 15, slider: 2 },
  offen:   { default: 85, slider: 4 },
  misch:   { default: 50, slider: 3 }
};

async function loadSchema() {
  const res = await fetch("data/dimensions.json");
  state.schema = await res.json();
}

function defaultValue(dim) {
  if (dim.type === "multi") {
    return { selected: [] };
  }
  return 3;
}

function initState() {
  state.values = {};
  state.disabledBausteine.clear();
  state.disabledDimensions.clear();
  for (const b of state.schema.bausteine) {
    for (const d of b.dimensions) {
      state.values[d.id] = defaultValue(d);
      if (d.subMulti) state.values[d.subMulti.id] = { selected: [] };
    }
  }
}

function applyPreset(name) {
  const p = PRESETS[name];
  if (!p) return;
  for (const b of state.schema.bausteine) {
    for (const d of b.dimensions) {
      if (d.type === "slider") {
        state.values[d.id] = p.slider;
      } else if (d.type === "multi") {
        const all = d.options.map(o => o.id);
        if (p.default >= 75) state.values[d.id] = { selected: all };
        else if (p.default <= 25) state.values[d.id] = { selected: all.slice(0, 1) };
        else state.values[d.id] = { selected: all.slice(0, Math.ceil(all.length / 2)) };
      }
      if (d.subMulti) {
        const all = d.subMulti.options.map(o => o.id);
        if (p.default >= 75) state.values[d.subMulti.id] = { selected: all.slice(0, Math.ceil(all.length * 0.6)) };
        else if (p.default <= 25) state.values[d.subMulti.id] = { selected: [] };
        else state.values[d.subMulti.id] = { selected: all.slice(0, 2) };
      }
    }
  }
}

function dimensionValue(dim) {
  const value = state.values[dim.id];

  if (dim.type !== "multi") {
    return typeof value === "number" ? value : SCALE_MIN;
  }

  if (!value || !Array.isArray(value.selected)) {
    return SCALE_MIN;
  }

  const total = dim.options.length;
  const fraction = total ? value.selected.length / total : 0;
  return SCALE_MIN + (SCALE_MAX - SCALE_MIN) * fraction;
}

function activeDimensions(b) {
  if (state.disabledBausteine.has(b.id)) return [];
  return b.dimensions.filter(d => !state.disabledDimensions.has(d.id));
}

function bausteinValue(b) {
  const values = activeDimensions(b).map(dimensionValue);
  if (!values.length) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function activeBausteinScores() {
  return state.schema.bausteine
    .map(b => ({ b, v: bausteinValue(b) }))
    .filter(({ v }) => v !== null);
}

function overallIndex(scores = activeBausteinScores()) {
  if (!scores.length) return null;
  return scores.reduce((sum, { v }) => sum + v, 0) / scores.length;
}

function formatScore(value) {
  return value === null
    ? "—"
    : value.toLocaleString("de-DE", { maximumFractionDigits: 1 });
}

function inclusionCheckbox(disabled, id, label) {
  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.checked = !disabled.has(id);
  checkbox.setAttribute("aria-label", `${label} einbeziehen`);
  checkbox.addEventListener("click", event => event.stopPropagation());
  checkbox.addEventListener("change", () => {
    if (checkbox.checked) disabled.delete(id);
    else disabled.add(id);
    update();
  });
  return checkbox;
}

function renderInputs() {
  const container = document.getElementById("bausteine");
  container.innerHTML = "";
  for (const b of state.schema.bausteine) {
    const details = document.createElement("details");
    details.className = "baustein";
    details.open = true;
    const summary = document.createElement("summary");
    summary.innerHTML = `<span>${b.title}</span><span class="baustein-val" data-baustein="${b.id}"></span>`;
    summary.querySelector("span").prepend(
      inclusionCheckbox(state.disabledBausteine, b.id, b.title)," "
    );
    details.appendChild(summary);

    const list = document.createElement("div");
    list.className = "dim-list";
    for (const d of b.dimensions) list.appendChild(renderDimension(d));
    details.appendChild(list);
    container.appendChild(details);
  }
}

function renderDimension(d) {
  const wrap = document.createElement("div");
  wrap.className = "dimension";
  wrap.dataset.dimension = d.id;

  const labelRow = document.createElement("div");
  labelRow.className = "dim-label";
  labelRow.innerHTML = `<span class="label">${d.label}</span><span class="value" data-value-for="${d.id}"></span>`;
  labelRow.querySelector(".label").prepend(
    inclusionCheckbox(state.disabledDimensions, d.id, d.label)," "
  );
  wrap.appendChild(labelRow);

  if (d.type === "slider") {
    const input = document.createElement("input");
    input.type = "range";
    input.min = SCALE_MIN;
    input.max = SCALE_MAX;
    input.step = "1";
    input.value = state.values[d.id];
    input.setAttribute("aria-label", d.label);
    input.addEventListener("input", () => {
      state.values[d.id] = Number(input.value);
      update();
    });
    wrap.appendChild(input);

    const poles = document.createElement("div");
    poles.className = "poles";
    poles.innerHTML = `<span class="pole-left">◀ ${d.left}</span><span class="pole-right">${d.right} ▶</span>`;
    wrap.appendChild(poles);
  } else if (d.type === "multi") {
    const opts = document.createElement("div");
    opts.className = "multi-options";
    for (const o of d.options) {
      const lbl = document.createElement("label");
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.value = o.id;
      cb.checked = state.values[d.id].selected.includes(o.id);
      cb.addEventListener("change", () => {
        const cur = new Set(state.values[d.id].selected);
        if (cb.checked) cur.add(o.id); else cur.delete(o.id);
        state.values[d.id] = { selected: [...cur] };
        update();
      });
      lbl.appendChild(cb);
      lbl.appendChild(document.createTextNode(" " + o.label));
      opts.appendChild(lbl);
    }
    wrap.appendChild(opts);

    const poles = document.createElement("div");
    poles.className = "poles";
    poles.innerHTML = `<span class="pole-left">◀ ${d.left}</span><span class="pole-right">${d.right} ▶</span>`;
    wrap.appendChild(poles);
  }

  if (d.subMulti) {
    const sub = document.createElement("div");
    sub.className = "sub-multi";
    const subLabel = document.createElement("div");
    subLabel.className = "sub-multi-label";
    subLabel.textContent = d.subMulti.label;
    sub.appendChild(subLabel);
    const opts = document.createElement("div");
    opts.className = "multi-options";
    for (const o of d.subMulti.options) {
      const lbl = document.createElement("label");
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.value = o.id;
      cb.checked = state.values[d.subMulti.id].selected.includes(o.id);
      cb.addEventListener("change", () => {
        const cur = new Set(state.values[d.subMulti.id].selected);
        if (cb.checked) cur.add(o.id); else cur.delete(o.id);
        state.values[d.subMulti.id] = { selected: [...cur] };
        update();
      });
      lbl.appendChild(cb);
      lbl.appendChild(document.createTextNode(" " + o.label));
      opts.appendChild(lbl);
    }
    sub.appendChild(opts);
    wrap.appendChild(sub);
  }

  return wrap;
}


function updateValueLabels() {
  for (const b of state.schema.bausteine) {
    const score = bausteinValue(b);
    const el = document.querySelector(`[data-baustein="${b.id}"]`);
    if (el) el.textContent = score === null ? "—" : `${formatScore(score)} / 5`;

    const active = new Set(activeDimensions(b).map(d => d.id));
    for (const d of b.dimensions) {
      const el = document.querySelector(`[data-value-for="${d.id}"]`);
      if (el) {
        el.textContent = active.has(d.id) ? formatScore(dimensionValue(d)) : "—";
      }
    }
  }
}

function getRadarAxes() {
  const mode = document.querySelector('input[name="viz-mode"]:checked').value;
  if (mode === "8") {
    return activeBausteinScores().map(({ b, v }) => ({
      label: b.title,
      value: v
    }));
  }

  return state.schema.bausteine.flatMap(b =>
    activeDimensions(b).map(d => ({
      label: d.label,
      value: dimensionValue(d)
    }))
  );
}

function renderProfile() {
  const card = document.getElementById("profile-card");
  const sorted = activeBausteinScores().sort((a, z) => z.v - a.v);
  const idx = overallIndex(sorted);
  if (idx === null) {
    card.textContent = "Keine Dimensionen für die Auswertung ausgewählt.";
    return;
  }
  const top = sorted.slice(0, 2);
  const low = sorted.slice(-2).reverse();
  card.innerHTML = `
    <div class="index">${formatScore(idx)}<span class="unit"> / 5 Gesamtindex</span></div>
    <p style="margin:.4rem 0 .2rem">Stärkste Bausteine</p>
    <ul>${top.map(t => `<li>${t.b.title} – ${formatScore(t.v)}</li>`).join("")}</ul>
    <p style="margin:.4rem 0 .2rem">Bausteine mit Entwicklungspotenzial</p>
    <ul>${low.map(t => `<li>${t.b.title} – ${formatScore(t.v)}</li>`).join("")}</ul>
  `;
}

function update() {
  updateValueLabels();
  renderRadar(document.getElementById("radar-container"), getRadarAxes());
  renderProfile();
  syncURL();
}

// --- URL state (compact) ---
function encodeState() {
  const obj = {};
  for (const [k, v] of Object.entries(state.values)) {
    if (typeof v === "number") {
      obj[k] = v;
    } else if (v && Array.isArray(v.selected) && v.selected.length) {
      obj[k] = v.selected;
    }
  }

  const bytes = new TextEncoder().encode(JSON.stringify({
    formatVersion: 2,
    values: obj,
    disabledBausteine: [...state.disabledBausteine],
    disabledDimensions: [...state.disabledDimensions]
  }));
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

function decodeState(s) {
  try {
    const binary = atob(s);
    const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
    const json = new TextDecoder().decode(bytes);
    return JSON.parse(json);
  } catch {
    return null;
  }
}
function syncURL() {
  const enc = encodeState();
  const url = new URL(location.href);
  url.searchParams.set("s", enc);
  history.replaceState(null, "", url);
}
function loadFromURL() {
  const url = new URL(location.href);
  const s = url.searchParams.get("s");
  if (!s) return;
  const obj = decodeState(s);
  if (!obj) return;
  const currentFormat = obj.formatVersion === 2;
  const values = currentFormat ? (obj.values ?? {}) : obj;
  if (currentFormat) {
    for (const [key, disabled] of [
      ["disabledBausteine", state.disabledBausteine],
      ["disabledDimensions", state.disabledDimensions]
    ]) {
      if (Array.isArray(obj[key])) {
        for (const id of obj[key]) {
          if (typeof id === "string") disabled.add(id);
        }
      }
    }
  }

  // Earlier links used either 0–100 or 1–5 without a format version.
  const legacyScale = !currentFormat && Object.entries(values).some(
    ([id, value]) => typeof state.values[id] === "number"
      && Number.isFinite(value)
      && (value > SCALE_MAX || value === 0)
  );
  const optionIds = new Map();
  for (const b of state.schema.bausteine) {
    for (const d of b.dimensions) {
      if (d.options) optionIds.set(d.id, new Set(d.options.map(o => o.id)));
      if (d.subMulti) {
        optionIds.set(d.subMulti.id, new Set(d.subMulti.options.map(o => o.id)));
      }
    }
  }
  for (const [id, value] of Object.entries(values)) {
    if (!Object.hasOwn(state.values, id)) continue;
    if (typeof state.values[id] === "number" && Number.isFinite(value)) {
      const score = legacyScale ? SCALE_MIN + (SCALE_MAX - SCALE_MIN) * value / 100 : value;
      state.values[id] = Math.max(SCALE_MIN, Math.min(SCALE_MAX, Math.round(score)));
    } else if (Array.isArray(value) && optionIds.has(id)) {
      state.values[id] = { selected: [...new Set(value.filter(o => optionIds.get(id).has(o)))] };
    }
  }
}

// --- Wiring ---
function wireToolbar() {
  document.getElementById("reset-btn").addEventListener("click", () => {
    initState();
    renderInputs();
    update();
  });
  document.querySelectorAll("[data-preset]").forEach(btn => {
    btn.addEventListener("click", () => {
      applyPreset(btn.dataset.preset);
      renderInputs();
      update();
    });
  });
  document.querySelectorAll('input[name="viz-mode"]').forEach(r => {
    r.addEventListener("change", update);
  });
  document.getElementById("copy-link-btn").addEventListener("click", async () => {
    syncURL();
    try {
      await navigator.clipboard.writeText(location.href);
      flash("Link kopiert.");
    } catch {
      flash("Bitte URL aus der Adressleiste kopieren.");
    }
  });
  document.getElementById("export-png-btn").addEventListener("click", async () => {
    const svg = document.querySelector("#radar-container svg");
    if (!svg) return;
    const blob = await svgToPngBlob(svg, 2);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "oep-radar.png";
    a.click();
    URL.revokeObjectURL(url);
  });
  document.getElementById("export-json-btn").addEventListener("click", () => {
    const data = {
      version: state.schema.version,
      generated: new Date().toISOString(),
      scale: { min: SCALE_MIN, max: SCALE_MAX },
      values: state.values,
      disabledBausteine: [...state.disabledBausteine],
      disabledDimensions: [...state.disabledDimensions],
      bausteinScores: Object.fromEntries(
        state.schema.bausteine.map(b => {
          const score = bausteinValue(b);
          return [
            b.id,
            score === null ? null : Math.round(score * 10) / 10
          ];
        })
      ),
      overall: overallIndex()
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "oep-check.json";
    a.click();
    URL.revokeObjectURL(url);
  });
}

let flashTimer = null;
function flash(msg) {
  let el = document.getElementById("flash");
  if (!el) {
    el = document.createElement("div");
    el.id = "flash";
    el.style.cssText = "position:fixed;bottom:1rem;left:50%;transform:translateX(-50%);background:#1a1a1a;color:#fff;padding:.5rem 1rem;border-radius:6px;font-size:.9rem;z-index:1000;";
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.style.opacity = "1";
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => { el.style.opacity = "0"; el.style.transition = "opacity .4s"; }, 1800);
}

(async function init() {
  await loadSchema();
  initState();
  loadFromURL();
  renderInputs();
  wireToolbar();
  update();
})();
