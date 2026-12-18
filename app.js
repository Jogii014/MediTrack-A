/* MediTrack – data is saved in this browser's localStorage (demo). */
const TYPES = ["Tablet","Capsule","Syrup","Injection","Ointment","Drops","Inhaler","Powder"];
const UNITS = ["tablets","capsules","strips","bottles","ml","vials","tubes","sachets","boxes"];
const EXPIRY_DAYS = 30;
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];

const load = (k, d) => { try { return JSON.parse(localStorage.getItem("mt_" + k)) ?? d; } catch { return d; } };
const save = (k, v) => localStorage.setItem("mt_" + k, JSON.stringify(v));
const uid = () => Math.random().toString(36).slice(2, 9);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const fmtDate = d => new Date(d).toLocaleDateString(undefined, {day:"2-digit", month:"short", year:"numeric"});
const daysLeft = d => Math.ceil((new Date(d + "T23:59:59") - new Date()) / 864e5);

let users = load("users", []);
let user = load("session", null);
let meds = load("meds", null);
let history = load("history", []);
let settings = load("settings", {theme: matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light", notify: false});

if (!meds) {
  const in10 = new Date(Date.now() + 10 * 864e5).toISOString().slice(0, 10);
  const in1y = new Date(Date.now() + 365 * 864e5).toISOString().slice(0, 10);
  const past = new Date(Date.now() - 20 * 864e5).toISOString().slice(0, 10);
  meds = [
    {id: uid(), name:"Paracetamol 500mg", code:"8901234567890", type:"Tablet", unit:"strips", qty:80, min:20, exp:in1y},
    {id: uid(), name:"Amoxicillin 250mg", code:"8901111111111", type:"Capsule", unit:"capsules", qty:8, min:15, exp:in1y},
    {id: uid(), name:"Cough Syrup", code:"8902222222222", type:"Syrup", unit:"bottles", qty:0, min:5, exp:in1y},
    {id: uid(), name:"Insulin Vial", code:"8903333333333", type:"Injection", unit:"vials", qty:25, min:10, exp:in10},
    {id: uid(), name:"Antiseptic Ointment", code:"8904444444444", type:"Ointment", unit:"tubes", qty:12, min:5, exp:past},
  ];
  save("meds", meds);
}

/* ---------- Status ---------- */
function status(m) {
  if (m.qty <= 0) return "out";
  if (daysLeft(m.exp) < 0) return "expired";
  if (daysLeft(m.exp) <= EXPIRY_DAYS) return "expiring";
  if (m.qty <= m.min) return "low";
  return "ok";
}
const LABEL = {ok:"In stock", low:"Low stock", out:"Out of stock", expiring:"Expiring soon", expired:"Expired"};
const badge = m => `<span class="badge ${status(m)}">${LABEL[status(m)]}</span>`;

/* ---------- Toast & notifications ---------- */
function toast(msg) {
  const t = document.createElement("div");
  t.className = "toast"; t.textContent = msg;
  $("#toasts").append(t);
  setTimeout(() => t.remove(), 4000);
}
function alertsList() {
  return meds.filter(m => status(m) !== "ok").map(m => ({m, s: status(m)}));
}
function notifyAlerts() {
  if (!settings.notify) return;
  const list = alertsList();
  if (!list.length) return;
  const text = `${list.length} medicine(s) need attention: ` + list.slice(0, 3).map(a => `${a.m.name} (${LABEL[a.s]})`).join(", ");
  toast(text);
  if ("Notification" in window && Notification.permission === "granted") new Notification("MediTrack", {body: text});
}

/* ---------- Theme ---------- */
function applyTheme() {
  document.documentElement.dataset.theme = settings.theme;
  $("#themeToggle").checked = settings.theme === "dark";
  $("#notifyToggle").checked = settings.notify;
}
$("#themeToggle").onchange = e => { settings.theme = e.target.checked ? "dark" : "light"; save("settings", settings); applyTheme(); };
$("#notifyToggle").onchange = async e => {
  settings.notify = e.target.checked;
  if (settings.notify && "Notification" in window && Notification.permission === "default") await Notification.requestPermission();
  save("settings", settings);
  toast(settings.notify ? "Notifications on" : "Notifications off");
  notifyAlerts();
};

/* ---------- Auth ---------- */
let mode = "login";
const hash = s => btoa(unescape(encodeURIComponent(s)));
$$("#authTabs button").forEach(b => b.onclick = () => {
  mode = b.dataset.mode;
  $$("#authTabs button").forEach(x => x.classList.toggle("active", x === b));
  $("#nameRow").hidden = mode === "login";
  $("#authBtn").textContent = mode === "login" ? "Sign in" : "Create account";
  $("#authErr").textContent = "";
});
$("#authForm").onsubmit = e => {
  e.preventDefault();
  const email = $("#aEmail").value.trim().toLowerCase(), pass = hash($("#aPass").value);
  if (mode === "register") {
    if (users.some(u => u.email === email)) return $("#authErr").textContent = "That email already has an account. Sign in instead.";
    users.push({email, pass, name: $("#aName").value.trim() || email});
    save("users", users);
  }
  const found = users.find(u => u.email === email && u.pass === pass);
  if (!found) return $("#authErr").textContent = "Email or password is wrong. Check both or create an account.";
  user = {email: found.email, name: found.name};
  save("session", user);
  enter();
};
$("#logout").onclick = () => { stopScan(); user = null; localStorage.removeItem("mt_session"); $("#app").hidden = true; $("#auth").hidden = false; };
function enter() { $("#auth").hidden = true; $("#app").hidden = false; render(); notifyAlerts(); }

/* ---------- Navigation ---------- */
const TITLES = {dashboard:"Dashboard", inventory:"Inventory", scanner:"Scan QR / barcode", history:"Stock history"};
$$("#nav button").forEach(b => b.onclick = () => show(b.dataset.view));
function show(v) {
  $$("#nav button").forEach(b => b.classList.toggle("active", b.dataset.view === v));
  $$(".view").forEach(s => s.hidden = s.id !== "view-" + v);
  $("#title").textContent = TITLES[v];
  if (v !== "scanner") stopScan();
  render();
}

/* ---------- Render ---------- */
function render() {
  renderDashboard(); renderInventory(); renderHistory();
}
function renderDashboard() {
  const c = s => meds.filter(m => status(m) === s).length;
  const cards = [
    ["Medicines", meds.length, "--brand"], ["In stock", c("ok"), "--ok"], ["Low stock", c("low"), "--low"],
    ["Out of stock", c("out"), "--out"], ["Expiring soon", c("expiring"), "--exp"], ["Expired", c("expired"), "--exp"],
  ];
  $("#stats").innerHTML = cards.map(([l, n, v]) => `<div class="stat" style="--c:var(${v})"><b>${n}</b><span>${l}</span></div>`).join("");
  const al = alertsList();
  $("#alerts").innerHTML = al.length ? al.map(({m, s}) =>
    `<div class="row"><span>${esc(m.name)}<br><small class="muted">${m.qty} ${m.unit} · expires ${fmtDate(m.exp)}</small></span><span class="badge ${s}">${LABEL[s]}</span></div>`).join("")
    : `<p class="empty">All stock looks healthy.</p>`;
  $("#recent").innerHTML = history.length ? history.slice(0, 6).map(h =>
    `<div class="row"><span>${esc(h.name)}<br><small class="muted">${fmtDate(h.date)} · ${esc(h.note || h.type)}</small></span><span class="${h.change >= 0 ? "pos" : "neg"}">${h.change > 0 ? "+" : ""}${h.change}</span></div>`).join("")
    : `<p class="empty">No stock changes yet. Update a medicine's stock to start the log.</p>`;
}
function renderInventory() {
  const q = $("#search").value.toLowerCase(), t = $("#fType").value, s = $("#fStatus").value;
  const rows = meds.filter(m => (!q || m.name.toLowerCase().includes(q) || (m.code || "").includes(q)) && (!t || m.type === t) && (!s || status(m) === s));
  $("#medBody").innerHTML = rows.length ? rows.map(m => `
    <tr><td><b>${esc(m.name)}</b><br><small class="muted">${esc(m.code || "No barcode")}</small></td>
    <td>${m.type}</td><td>${m.qty} ${m.unit}</td><td>${fmtDate(m.exp)}</td><td>${badge(m)}</td>
    <td class="cell-actions">
      <button class="btn sm" onclick="openStock('${m.id}')">Stock</button>
      <button class="btn sm" onclick="openMed('${m.id}')">Edit</button>
      <button class="btn sm" onclick="delMed('${m.id}')">Delete</button></td></tr>`).join("")
    : `<tr><td colspan="6" class="empty">No medicines match. Clear the filters or add a medicine.</td></tr>`;
}
function renderHistory() {
  const f = $("#hType").value;
  const rows = history.filter(h => !f || h.type === f);
  $("#histBody").innerHTML = rows.length ? rows.map(h => `
    <tr><td>${new Date(h.date).toLocaleString()}</td><td>${esc(h.name)}</td>
    <td class="${h.change >= 0 ? "pos" : "neg"}">${h.change > 0 ? "+" : ""}${h.change} ${h.unit}</td>
    <td>${h.balance}</td><td>${esc(h.note || "-")}</td><td>${esc(h.by)}</td></tr>`).join("")
    : `<tr><td colspan="6" class="empty">No history yet.</td></tr>`;
}
["#search", "#fType", "#fStatus"].forEach(s => $(s).oninput = renderInventory);
$("#hType").onchange = renderHistory;
$("#fType").innerHTML = `<option value="">All types</option>` + TYPES.map(t => `<option>${t}</option>`).join("");
$("#mType").innerHTML = TYPES.map(t => `<option>${t}</option>`).join("");
$("#mUnit").innerHTML = UNITS.map(u => `<option>${u}</option>`).join("");

/* ---------- Medicine CRUD ---------- */
let editId = null;
function openMed(id, prefill = {}) {
  editId = id;
  const m = meds.find(x => x.id === id) || {name:"", code:"", type:TYPES[0], unit:UNITS[0], qty:0, min:10, exp:"", ...prefill};
  $("#medTitle").textContent = id ? "Edit medicine" : "Add medicine";
  $("#mName").value = m.name; $("#mCode").value = m.code; $("#mType").value = m.type; $("#mUnit").value = m.unit;
  $("#mQty").value = m.qty; $("#mMin").value = m.min; $("#mExp").value = m.exp;
  $("#mQty").disabled = !!id; // change quantity through stock updates so history stays accurate
  $("#medDlg").showModal();
}
$("#addBtn").onclick = () => openMed(null);
$("#medForm").onsubmit = () => {
  const data = {name: $("#mName").value.trim(), code: $("#mCode").value.trim(), type: $("#mType").value, unit: $("#mUnit").value,
    min: +$("#mMin").value, exp: $("#mExp").value};
  if (editId) Object.assign(meds.find(m => m.id === editId), data);
  else {
    const m = {id: uid(), qty: +$("#mQty").value, ...data};
    meds.unshift(m);
    if (m.qty) log(m, "in", m.qty, "Opening stock");
  }
  save("meds", meds); render(); toast("Medicine saved");
};
function delMed(id) {
  const m = meds.find(x => x.id === id);
  if (confirm(`Delete ${m.name}? Its history stays in the log.`)) { meds = meds.filter(x => x.id !== id); save("meds", meds); render(); toast("Medicine deleted"); }
}

/* ---------- Stock updates ---------- */
let stockId = null;
function openStock(id) {
  stockId = id; const m = meds.find(x => x.id === id);
  $("#stockTitle").textContent = m.name;
  $("#stockInfo").textContent = `Current stock: ${m.qty} ${m.unit}`;
  $("#sAmt").value = 1; $("#sNote").value = ""; $("#sAction").value = "in";
  $("#stockDlg").showModal();
}
$("#stockForm").onsubmit = () => {
  const m = meds.find(x => x.id === stockId), a = $("#sAction").value, n = Math.max(0, +$("#sAmt").value);
  let change = a === "in" ? n : a === "out" ? -Math.min(n, m.qty) : n - m.qty;
  m.qty += change;
  log(m, a, change, $("#sNote").value.trim());
  save("meds", meds); render();
  toast(`${m.name}: ${m.qty} ${m.unit} left`);
  if (settings.notify && status(m) !== "ok") toast(`${m.name} is now ${LABEL[status(m)].toLowerCase()}`);
};
function log(m, type, change, note) {
  history.unshift({id: uid(), date: new Date().toISOString(), medId: m.id, name: m.name, unit: m.unit, type, change, balance: m.qty, note, by: user?.name || "System"});
  save("history", history);
}
$$("[data-close]").forEach(b => b.onclick = () => b.closest("dialog").close());

/* ---------- Scanner ---------- */
let stream = null, timer = null;
async function startScan() {
  if (!("BarcodeDetector" in window)) { $("#scanMsg").textContent = "This browser can't scan from the camera. Use Chrome or Edge, or type the code below."; return; }
  try {
    stream = await navigator.mediaDevices.getUserMedia({video: {facingMode: "environment"}});
    $("#video").srcObject = stream; await $("#video").play();
    $("#scanMsg").textContent = "Point the camera at a QR code or barcode.";
    const det = new BarcodeDetector({formats: ["qr_code", "ean_13", "ean_8", "upc_a", "code_128", "code_39"]});
    timer = setInterval(async () => {
      try { const r = await det.detect($("#video")); if (r.length) { stopScan(); handleCode(r[0].rawValue); } } catch {}
    }, 300);
  } catch { $("#scanMsg").textContent = "Camera access was blocked. Allow camera permission in your browser, or type the code below."; }
}
function stopScan() {
  clearInterval(timer); timer = null;
  if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
  $("#video").srcObject = null;
}
function handleCode(code) {
  code = code.trim(); if (!code) return;
  const m = meds.find(x => x.code === code);
  if (m) { $("#scanMsg").textContent = `Found ${m.name}.`; openStock(m.id); }
  else if (confirm(`No medicine uses code "${code}". Add it now?`)) openMed(null, {code});
  else $("#scanMsg").textContent = `No match for ${code}.`;
}
$("#scanStart").onclick = startScan;
$("#scanStop").onclick = () => { stopScan(); $("#scanMsg").textContent = "Camera is off."; };
$("#manualBtn").onclick = () => handleCode($("#manualCode").value);

/* ---------- Init ---------- */
applyTheme();
if (user) enter();
