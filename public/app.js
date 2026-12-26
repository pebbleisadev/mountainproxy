const $ = (id) => document.getElementById(id);
const STORE = "mountain-proxy-v1";
const defaults = { bookmarks: [], history: [], theme: "dark", search: "duck", confirmClear: true };
let state = loadState();
let tabs = [{ id: 1, title: "New tab", url: "" }];
let activeTab = 1;
let adminToken = sessionStorage.getItem("mp-admin-token") || "";

function loadState() {
  try { return { ...defaults, ...JSON.parse(localStorage.getItem(STORE) || "{}") }; }
  catch { return { ...defaults }; }
}
function saveState() { localStorage.setItem(STORE, JSON.stringify(state)); }
function active() { return tabs.find((tab) => tab.id === activeTab); }
function displayTitle(url) {
  try { return new URL(url).hostname; } catch { return "New tab"; }
}
function renderTabs() {
  $("tabs").innerHTML = "";
  tabs.forEach((tab) => {
    const button = document.createElement("button");
    button.className = "tab" + (tab.id === activeTab ? " active" : "");
    button.textContent = tab.title;
    if (tabs.length > 1) {
      const close = document.createElement("span");
      close.className = "close-tab";
      close.textContent = "×";
      close.addEventListener("click", (event) => {
        event.stopPropagation();
        tabs = tabs.filter((item) => item.id !== tab.id);
        if (activeTab === tab.id) activeTab = tabs[Math.max(0, tabs.length - 1)].id;
        renderTabs();
        showTab();
      });
      button.append(close);
    }
    button.addEventListener("click", () => { activeTab = tab.id; renderTabs(); showTab(); });
    $("tabs").append(button);
  });
}
function showTab() {
  const tab = active();
  $("addressInput").value = tab.url || "";
  $("currentAddress").textContent = tab.url || "Ready for a new destination";
  $("welcome").style.display = tab.url ? "none" : "flex";
  $("browserFrame").style.display = tab.url ? "block" : "none";
  $("browserFrame").src = tab.url ? "/api/proxy?url=" + encodeURIComponent(tab.url) : "about:blank";
  $("bookmarkButton").textContent = state.bookmarks.some((item) => item.url === tab.url) ? "★" : "☆";
}
function normaliseInput(value) {
  const input = value.trim();
  if (!input) return null;
  if (/^https?:\/\//i.test(input)) return input;
  if (/^[a-z0-9.-]+\.[a-z]{2,}(?::\d+)?(?:\/.*)?$/i.test(input)) return "https://" + input;
  const provider = state.search === "google" ? "https://www.google.com/search?q=" : "https://html.duckduckgo.com/html/?q=";
  return provider + encodeURIComponent(input);
}
function navigate(value) {
  const destination = normaliseInput(value);
  if (!destination) return;
  let parsed;
  try { parsed = new URL(destination); } catch { showError("Please enter a valid URL or search term."); return; }
  if (!["http:", "https:"].includes(parsed.protocol)) { showError("Only HTTP and HTTPS destinations are supported."); return; }
  const tab = active();
  tab.url = parsed.href;
  tab.title = displayTitle(parsed.href);
  tab.visitedAt = Date.now();
  state.history = [{ url: parsed.href, title: tab.title, visitedAt: tab.visitedAt }, ...state.history.filter((item) => item.url !== parsed.href)].slice(0, 150);
  saveState();
  $("errorPanel").hidden = true;
  $("loading").style.display = "flex";
  renderTabs();
  showTab();
  setTimeout(() => { $("loading").style.display = "none"; }, 1300);
}
function showError(message) {
  $("errorPanel").hidden = false;
  $("errorPanel").textContent = message;
  $("browserFrame").style.display = "none";
  $("welcome").style.display = "none";
}
function openInBrowser(url) {
  showView("browser");
  navigate(url);
}
function showView(name) {
  document.querySelectorAll(".view").forEach((view) => view.classList.toggle("active", view.id === "view-" + name));
  document.querySelectorAll(".side-action").forEach((button) => button.classList.toggle("active", button.dataset.view === name));
  $("crumb").textContent = ({ browser: "Browser", bookmarks: "Bookmarks", history: "History", settings: "Settings", admin: "Admin panel" })[name] || name;
  $("sidebar").classList.remove("open");
  if (name === "bookmarks") renderSaved("bookmarkList", state.bookmarks, "No bookmarks yet. Save a page using the ☆ button in the browser.");
  if (name === "history") renderSaved("historyList", state.history, "No browsing history yet.");
  if (name === "settings") syncSettings();
  if (name === "admin") syncAdmin();
}
function renderSaved(target, items, emptyText) {
  const root = $(target);
  root.innerHTML = "";
  if (!items.length) { root.innerHTML = '<div class="empty-state"></div>'; root.firstChild.textContent = emptyText; return; }
  items.forEach((item) => {
    const row = document.createElement("div");
    row.className = "saved-item";
    const icon = document.createElement("div"); icon.className = "saved-icon"; icon.textContent = target === "historyList" ? "◷" : "☆";
    const info = document.createElement("div"); info.className = "saved-info";
    const title = document.createElement("strong"); title.textContent = item.title || displayTitle(item.url);
    const url = document.createElement("small"); url.textContent = item.url;
    info.append(title, url);
    const open = document.createElement("button"); open.textContent = "Open"; open.addEventListener("click", () => openInBrowser(item.url));
    row.append(icon, info, open);
    if (target === "bookmarkList") {
      const remove = document.createElement("button"); remove.className = "remove"; remove.textContent = "Remove";
      remove.addEventListener("click", () => { state.bookmarks = state.bookmarks.filter((entry) => entry.url !== item.url); saveState(); renderSaved(target, state.bookmarks, emptyText); });
      row.append(remove);
    }
    root.append(row);
  });
}
function syncSettings() {
  $("themeSelect").value = state.theme;
  $("searchSelect").value = state.search;
  $("confirmClear").checked = state.confirmClear;
}
function setTheme(theme) {
  state.theme = theme;
  const light = theme === "light" || (theme === "system" && matchMedia("(prefers-color-scheme: light)").matches);
  document.body.classList.toggle("light", light);
  saveState();
}
function syncAdmin() {
  $("adminLogin").hidden = Boolean(adminToken);
  $("adminContent").hidden = !adminToken;
  if (adminToken) loadAdminHosts();
}
async function adminRequest(path, options = {}) {
  const response = await fetch(path, { ...options, headers: { "content-type": "application/json", authorization: "Bearer " + adminToken, ...(options.headers || {}) } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Request failed");
  return data;
}
async function loadAdminHosts() {
  try {
    const data = await adminRequest("/api/admin/hosts");
    $("hostEditor").value = data.hosts.join("\n");
    $("hostCount").textContent = data.hosts.length;
    $("storageMode").textContent = data.persistent ? "KV persistent" : "Read only";
    $("adminMessage").textContent = "";
  } catch (error) {
    adminToken = ""; sessionStorage.removeItem("mp-admin-token");
    $("adminLogin").hidden = false; $("adminContent").hidden = true;
    $("adminMessage").textContent = error.message; $("adminMessage").classList.add("error");
  }
}
document.querySelectorAll(".side-action").forEach((button) => button.addEventListener("click", () => showView(button.dataset.view)));
$("addressForm").addEventListener("submit", (event) => { event.preventDefault(); navigate($("addressInput").value); });
$("newTabButton").addEventListener("click", () => { const id = Math.max(...tabs.map((tab) => tab.id)) + 1; tabs.push({ id, title: "New tab", url: "" }); activeTab = id; renderTabs(); showTab(); });
$("reloadButton").addEventListener("click", () => { const tab = active(); if (tab.url) { $("browserFrame").src = "/api/proxy?url=" + encodeURIComponent(tab.url); } });
$("backButton").addEventListener("click", () => { try { $("browserFrame").contentWindow.history.back(); } catch {} });
$("forwardButton").addEventListener("click", () => { try { $("browserFrame").contentWindow.history.forward(); } catch {} });
$("bookmarkButton").addEventListener("click", () => {
  const tab = active(); if (!tab.url) return;
  const exists = state.bookmarks.some((item) => item.url === tab.url);
  state.bookmarks = exists ? state.bookmarks.filter((item) => item.url !== tab.url) : [{ url: tab.url, title: tab.title, savedAt: Date.now() }, ...state.bookmarks];
  saveState(); $("bookmarkButton").textContent = exists ? "☆" : "★";
});
document.querySelectorAll("[data-url]").forEach((button) => button.addEventListener("click", () => navigate(button.dataset.url)));
$("menuButton").addEventListener("click", () => $("sidebar").classList.toggle("open"));
$("adminShortcut").addEventListener("click", () => showView("admin"));
$("themeSelect").addEventListener("change", (event) => setTheme(event.target.value));
$("searchSelect").addEventListener("change", (event) => { state.search = event.target.value; saveState(); });
$("confirmClear").addEventListener("change", (event) => { state.confirmClear = event.target.checked; saveState(); });
$("clearHistory").addEventListener("click", () => {
  if (state.confirmClear && !confirm("Clear all browsing history on this device?")) return;
  state.history = []; saveState(); renderSaved("historyList", [], "No browsing history yet.");
});
$("clearLocal").addEventListener("click", () => {
  if (!confirm("Clear bookmarks, history and local settings?")) return;
  state = { ...defaults }; saveState(); setTheme("dark"); syncSettings();
});
$("adminLoginForm").addEventListener("submit", async (event) => {
  event.preventDefault(); adminToken = $("adminPassword").value;
  try { await loadAdminHosts(); if (adminToken) { sessionStorage.setItem("mp-admin-token", adminToken); $("adminLogin").hidden = true; $("adminContent").hidden = false; } }
  catch { $("adminMessage").textContent = "Sign in failed."; }
});
$("adminLogout").addEventListener("click", () => { adminToken = ""; sessionStorage.removeItem("mp-admin-token"); syncAdmin(); });
$("saveHosts").addEventListener("click", async () => {
  const hosts = $("hostEditor").value.split("\n").map((host) => host.trim()).filter(Boolean);
  try {
    const data = await adminRequest("/api/admin/hosts", { method: "PUT", body: JSON.stringify({ hosts }) });
    $("hostCount").textContent = data.hosts.length;
    $("saveMessage").textContent = "Allowlist saved successfully.";
    $("saveMessage").classList.remove("error");
  } catch (error) { $("saveMessage").textContent = error.message; $("saveMessage").classList.add("error"); }
});
setTheme(state.theme);
renderTabs();
showTab();
