import { playAnalytics } from "./analytics";

// Static, CSP-hashed picker script. Remote names are always inserted as text.
export const searchScript = String.raw`
${playAnalytics}
const field = document.getElementById("search");
const clear = document.getElementById("clear");
const statusLine = document.getElementById("status");
const results = document.getElementById("results");
const featured = document.getElementById("featured");
const shortcuts = [...featured.querySelectorAll("a")];
const retry = document.getElementById("retry");
const counts = new Intl.NumberFormat("en", { notation:"compact", maximumFractionDigits:1 });
let timer, request;

function show(hits) {
  const seen = new Set();
  const rows = [];
  for (const {id, name, fans} of hits) {
    if (!Number.isSafeInteger(id) || id < 1 || seen.has(id)) continue;
    seen.add(id);
    const row = document.createElement("a");
    const shortcut = shortcuts.find(link => Number(link.dataset.id) === id);
    row.href = shortcut ? shortcut.href : "/play/artist/" + id;
    const photo = document.createElement("img");
    photo.src = "https://api.deezer.com/artist/" + id + "/image?size=medium";
    photo.alt = "";
    photo.onerror = () => photo.hidden = true;
    const label = document.createElement("span");
    label.textContent = name;
    if (fans) {
      const info = document.createElement("small");
      info.textContent = counts.format(fans) + " fans";
      label.append(info);
    }
    row.append(photo, label);
    rows.push(row);
  }
  results.replaceChildren(...rows);
}

function search() {
  clearTimeout(timer);
  request?.abort();
  request = null;
  const term = field.value.trim();
  clear.hidden = !field.value;
  retry.hidden = true;
  featured.hidden = !!term;
  results.hidden = !term;
  statusLine.textContent = "";
  if (!term) {
    results.replaceChildren();
    return;
  }

  const local = shortcuts.filter(a => a.dataset.name.toLowerCase().includes(term.toLowerCase()))
    .map(a => ({id:Number(a.dataset.id), name:a.dataset.name}));
  show(local);
  statusLine.textContent = "Searching…";
  timer = setTimeout(async () => {
    const controller = new AbortController();
    request = controller;
    const timeout = setTimeout(() => controller.abort(), 9500);
    try {
      const response = await fetch("/api/play/artists?q=" + encodeURIComponent(term), {
        signal:controller.signal, credentials:"omit"
      });
      if (!response.ok) throw new Error();
      const {artists} = await response.json();
      if (controller !== request) return;
      show([...artists, ...local]);
      if (!results.childElementCount) measure("search_failed", {reason:"empty"});
      statusLine.textContent = results.childElementCount ? "" : "No artists found. Try a different spelling.";
    } catch {
      if (controller !== request) return;
      measure("search_failed", {reason:"error"});
      statusLine.textContent = "Couldn’t search right now.";
      retry.hidden = false;
    } finally {
      clearTimeout(timeout);
    }
  }, 280);
}

field.addEventListener("input", search);
field.addEventListener("keydown", event => {
  if (event.key === "Enter" && !event.isComposing) field.blur();
});
clear.onclick = () => {
  field.value = "";
  search();
  field.focus();
};
retry.onclick = search;
window.addEventListener("pageshow", () => {
  if (field.value && !results.childElementCount) search();
});
`;
