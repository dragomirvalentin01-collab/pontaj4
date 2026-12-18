import { firebaseConfig } from "./firebase-config.js";

const $ = (selector) => document.querySelector(selector);
const DAYS = ["Luni", "Marți", "Miercuri", "Joi", "Vineri", "Sâmbătă", "Duminică"];
const STATUSES = [
  ["lucru", "💼 Lucru"],
  ["concediu", "🌿 Concediu"],
  ["liber", "☀️ Liber"],
  ["medical", "🏥 Medical"],
];
const WORKPLACES = ["MultiGrow", "Multifresa Grashoek", "Multifresa Meijel"];
const DEFAULT_TARGET = 38;
const IMPORT_URL = "https://www.gstatic.com/firebasejs/11.10.0";

let firebase;
let auth;
let db;
let currentUser = null;
let weekStart = mondayOf(new Date());
let weekData = emptyWeek();
let activeWeekId = "";
let saveTimer;
let saveGeneration = 0;
let authMode = "signin";
let targetHours = Number(localStorage.getItem("pontaj:target")) || DEFAULT_TARGET;

function mondayOf(date) {
  const result = new Date(date);
  result.setHours(0, 0, 0, 0);
  result.setDate(result.getDate() - ((result.getDay() + 6) % 7));
  return result;
}

function weekId(date) {
  const thursday = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  thursday.setUTCDate(thursday.getUTCDate() + 3 - ((thursday.getUTCDay() + 6) % 7));
  const firstThursday = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 4));
  firstThursday.setUTCDate(firstThursday.getUTCDate() + 3 - ((firstThursday.getUTCDay() + 6) % 7));
  const number = 1 + Math.round((thursday - firstThursday) / 604800000);
  return `${thursday.getUTCFullYear()}-W${String(number).padStart(2, "0")}`;
}

function emptyDay() {
  return { status: "lucru", start: "", pause: "", end: "", workplace: "" };
}

function emptyWeek() {
  return Array.from({ length: 7 }, emptyDay);
}

function sanitizeWeek(raw) {
  if (!Array.isArray(raw)) return emptyWeek();
  return emptyWeek().map((_, index) => {
    const day = raw[index] && typeof raw[index] === "object" ? raw[index] : {};
    return {
      status: STATUSES.some(([key]) => key === day.status) ? day.status : "lucru",
      start: typeof day.start === "string" && /^\d{2}:\d{2}$/.test(day.start) ? day.start : "",
      pause: Number.isFinite(Number(day.pause)) && Number(day.pause) >= 0 ? String(day.pause) : "",
      end: typeof day.end === "string" && /^\d{2}:\d{2}$/.test(day.end) ? day.end : "",
      workplace: WORKPLACES.includes(day.workplace) ? day.workplace : "",
    };
  });
}

function minutes(time) {
  if (!/^\d{2}:\d{2}$/.test(time || "")) return null;
  const [hours, mins] = time.split(":").map(Number);
  return hours * 60 + mins;
}

function dayMinutes(day) {
  if (day.status !== "lucru") return 0;
  const start = minutes(day.start);
  const end = minutes(day.end);
  if (start === null || end === null) return 0;
  let total = end - start;
  if (total < 0) total += 1440;
  return Math.max(0, total - Math.min(600, Number(day.pause) || 0));
}

function formatHours(hours) {
  return `${hours.toLocaleString("ro-RO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} h`;
}

function formatMinutes(total) {
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

function dateLabel(date, options = { day: "2-digit", month: "2-digit" }) {
  return date.toLocaleDateString("ro-RO", options);
}

function show(element, visible) {
  element.hidden = !visible;
}

function setAuthMessage(message, type = "error") {
  const error = $("#auth-error");
  const info = $("#auth-info");
  error.textContent = "";
  info.textContent = "";
  show(error, type === "error" && Boolean(message));
  show(info, type === "info" && Boolean(message));
  (type === "error" ? error : info).textContent = message;
}

function setSaveStatus(text, isError = false) {
  const status = $("#save-status");
  status.textContent = text;
  status.classList.toggle("error", isError);
}

function showSignedOut() {
  show($("#loading-card"), false);
  show($("#setup-card"), false);
  show($("#app-content"), false);
  show($("#footer-note"), false);
  show($("#auth-card"), true);
  show($("#user-email"), false);
  show($("#btn-logout"), false);
}

function showSignedIn(user) {
  currentUser = user;
  show($("#loading-card"), false);
  show($("#setup-card"), false);
  show($("#auth-card"), false);
  show($("#app-content"), true);
  show($("#footer-note"), true);
  show($("#user-email"), true);
  show($("#btn-logout"), true);
  $("#user-email").textContent = user.email || "Cont autentificat";
}

function updateAuthMode() {
  const signingUp = authMode === "signup";
  $("#tab-signin").classList.toggle("active", !signingUp);
  $("#tab-signup").classList.toggle("active", signingUp);
  $("#tab-signin").setAttribute("aria-selected", String(!signingUp));
  $("#tab-signup").setAttribute("aria-selected", String(signingUp));
  $("#auth-submit").textContent = signingUp ? "Creează cont" : "Intră în cont";
  $("#auth-password").autocomplete = signingUp ? "new-password" : "current-password";
  $("#reset-password").hidden = signingUp;
}

function renderWeek() {
  const end = new Date(weekStart);
  end.setDate(end.getDate() + 6);
  const id = weekId(weekStart);
  $("#week-range").textContent = `${dateLabel(weekStart)} – ${dateLabel(end)}`;
  $("#week-number").textContent = `Săptămâna ${Number(id.slice(-2))} · ${id.slice(0, 4)}`;
  $("#week-label").textContent = id;
  const today = new Date().toDateString();
  const container = $("#days");
  container.replaceChildren();

  weekData.forEach((day, index) => {
    const date = new Date(weekStart);
    date.setDate(date.getDate() + index);
    const card = document.createElement("article");
    card.className = `day${date.toDateString() === today ? " today" : ""}`;
    card.dataset.day = String(index);

    const heading = document.createElement("div");
    heading.className = "day-heading";
    const title = document.createElement("div");
    const name = document.createElement("strong");
    name.textContent = DAYS[index];
    const dateText = document.createElement("span");
    dateText.className = "day-date";
    dateText.textContent = dateLabel(date);
    title.append(name, dateText);
    const total = document.createElement("span");
    total.className = "day-total";
    total.dataset.total = "";
    heading.append(title, total);

    const statuses = document.createElement("div");
    statuses.className = "status-row";
    statuses.setAttribute("role", "group");
    statuses.setAttribute("aria-label", `Status ${DAYS[index]}`);
    for (const [status, label] of STATUSES) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `status-button${day.status === status ? " active" : ""}`;
      button.textContent = label;
      button.setAttribute("aria-pressed", String(day.status === status));
      button.addEventListener("click", () => {
        weekData[index].status = status;
        renderWeek();
        scheduleSave();
      });
      statuses.append(button);
    }

    const fields = document.createElement("div");
    fields.className = "time-grid";
    fields.hidden = day.status !== "lucru";
    fields.append(
      makeInput("Început", "time", "start", day.start, index),
      makeInput("Pauză (min)", "number", "pause", day.pause, index),
      makeInput("Sfârșit", "time", "end", day.end, index),
    );

    const workplaceLabel = document.createElement("label");
    workplaceLabel.className = "workplace";
    workplaceLabel.textContent = "Locul de muncă";
    const workplace = document.createElement("select");
    workplace.dataset.field = "workplace";
    workplace.dataset.day = String(index);
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Alege locul de muncă";
    workplace.append(placeholder);
    for (const option of WORKPLACES) {
      const item = document.createElement("option");
      item.value = option;
      item.textContent = option;
      workplace.append(item);
    }
    workplace.value = day.workplace;
    workplace.addEventListener("change", onDayInput);
    workplaceLabel.append(workplace);
    fields.append(workplaceLabel);
    card.append(heading, statuses, fields);
    container.append(card);
  });
  updateTotals();
}

function makeInput(labelText, type, field, value, dayIndex) {
  const label = document.createElement("label");
  label.textContent = labelText;
  const input = document.createElement("input");
  input.type = type;
  input.dataset.field = field;
  input.dataset.day = String(dayIndex);
  input.value = value;
  if (type === "number") {
    input.min = "0";
    input.max = "600";
    input.step = "5";
    input.placeholder = "30";
    input.inputMode = "numeric";
  }
  input.addEventListener("input", onDayInput);
  label.append(input);
  return label;
}

function onDayInput(event) {
  const input = event.currentTarget;
  const day = Number(input.dataset.day);
  weekData[day][input.dataset.field] = input.value;
  updateTotals();
  scheduleSave();
}

function updateTotals() {
  let total = 0;
  let workedDays = 0;
  weekData.forEach((day, index) => {
    const minutesWorked = dayMinutes(day);
    total += minutesWorked;
    if (minutesWorked > 0) workedDays++;
    const output = document.querySelector(`[data-day="${index}"] [data-total]`);
    if (output) output.textContent = minutesWorked ? formatMinutes(minutesWorked) : "";
  });
  $("#total-hours").textContent = formatHours(total / 60);
  $("#total-detail").textContent = `${formatMinutes(total)} · ${workedDays} ${workedDays === 1 ? "zi lucrată" : "zile lucrate"}`;
  $("#target-label").textContent = `${(total / 60).toLocaleString("ro-RO", { maximumFractionDigits: 2 })} / ${targetHours} h`;
  $("#progress-fill").style.width = `${Math.min(100, (total / 60 / targetHours) * 100)}%`;
}

function scheduleSave() {
  if (!currentUser) return;
  setSaveStatus("Se salvează…");
  window.clearTimeout(saveTimer);
  const generation = ++saveGeneration;
  const uid = currentUser.uid;
  const week = activeWeekId;
  const days = structuredClone(weekData);
  saveTimer = window.setTimeout(() => {
    saveTimer = null;
    persistWeek(uid, week, days, generation);
  }, 450);
}

async function persistWeek(uid, week, days, generation) {
  try {
    const reference = firebase.doc(db, "users", uid, "weeks", week);
    await firebase.setDoc(reference, { days, updatedAt: firebase.serverTimestamp() }, { merge: true });
    if (generation === saveGeneration && activeWeekId === week) setSaveStatus("Salvat în cloud");
    if (currentUser?.uid === uid) await loadHistory();
  } catch (error) {
    console.error("Firestore save failed", error);
    if (generation === saveGeneration) setSaveStatus("Salvarea a eșuat. Verifică internetul și regulile Firestore.", true);
  }
}

async function openWeek() {
  if (saveTimer) {
    window.clearTimeout(saveTimer);
    saveTimer = null;
    persistWeek(currentUser.uid, activeWeekId, structuredClone(weekData), saveGeneration);
  }
  activeWeekId = weekId(weekStart);
  const requestedWeek = activeWeekId;
  weekData = emptyWeek();
  renderWeek();
  setSaveStatus("Se încarcă…");
  try {
    const reference = firebase.doc(db, "users", currentUser.uid, "weeks", requestedWeek);
    const snapshot = await firebase.getDoc(reference);
    if (activeWeekId !== requestedWeek) return;
    if (snapshot.exists()) weekData = sanitizeWeek(snapshot.data().days);
    renderWeek();
    setSaveStatus("Conectat");
  } catch (error) {
    console.error("Firestore load failed", error);
    setSaveStatus("Nu s-au putut încărca datele. Verifică internetul și regulile Firestore.", true);
  }
  await loadHistory();
}

async function loadHistory() {
  const list = $("#history");
  try {
    const reference = firebase.collection(db, "users", currentUser.uid, "weeks");
    const result = await firebase.getDocs(reference);
    const records = result.docs
      .map((item) => ({ id: item.id, days: sanitizeWeek(item.data().days) }))
      .filter((item) => /^\d{4}-W\d{2}$/.test(item.id))
      .sort((a, b) => b.id.localeCompare(a.id))
      .slice(0, 16);
    list.replaceChildren();
    if (!records.length) {
      const empty = document.createElement("li");
      empty.className = "muted";
      empty.textContent = "Nicio săptămână salvată încă.";
      list.append(empty);
      return;
    }
    records.forEach((record) => {
      const item = document.createElement("li");
      item.className = "history-item";
      const detail = document.createElement("span");
      const title = document.createElement("strong");
      title.textContent = record.id;
      const mins = record.days.reduce((sum, day) => sum + dayMinutes(day), 0);
      const summary = document.createElement("small");
      summary.className = "muted";
      summary.textContent = `${formatHours(mins / 60)} · ${formatMinutes(mins)}`;
      detail.append(title, summary);
      const open = document.createElement("button");
      open.type = "button";
      open.className = "button button-quiet small";
      open.textContent = "Deschide";
      open.addEventListener("click", () => {
        const [year, week] = record.id.split("-W").map(Number);
        weekStart = mondayFromWeek(year, week);
        openWeek();
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
      item.append(detail, open);
      list.append(item);
    });
  } catch (error) {
    console.error("Firestore history load failed", error);
    list.replaceChildren();
    const failure = document.createElement("li");
    failure.className = "muted";
    failure.textContent = "Istoricul nu s-a putut încărca. Verifică conexiunea și regulile Firestore.";
    list.append(failure);
  }
}

function mondayFromWeek(year, week) {
  const jan4 = new Date(year, 0, 4);
  const monday = mondayOf(jan4);
  monday.setDate(monday.getDate() + (week - 1) * 7);
  return monday;
}

function exportCsv() {
  const rows = [["Zi", "Data", "Status", "Început", "Pauză (min)", "Sfârșit", "Loc de muncă", "Ore"]];
  weekData.forEach((day, index) => {
    const date = new Date(weekStart);
    date.setDate(date.getDate() + index);
    rows.push([DAYS[index], dateLabel(date, { day: "2-digit", month: "2-digit", year: "numeric" }), day.status, day.start, day.pause, day.end, day.workplace, formatMinutes(dayMinutes(day))]);
  });
  const csv = rows.map((row) => row.map((field) => `"${String(field).replaceAll('"', '""')}"`).join(";")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `pontaj-${activeWeekId}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

function showSetupError(message) {
  show($("#loading-card"), false);
  show($("#auth-card"), false);
  show($("#setup-card"), true);
  const detail = document.createElement("p");
  detail.className = "notice notice-error";
  detail.textContent = message;
  $("#setup-card").append(detail);
}

async function initialize() {
  const requiredKeys = ["apiKey", "authDomain", "projectId", "appId"];
  if (requiredKeys.some((key) => !firebaseConfig[key])) {
    showSetupError("firebase-config.js nu este configurat încă.");
    return;
  }

  try {
    const [appModule, authModule, firestoreModule] = await Promise.all([
      import(`${IMPORT_URL}/firebase-app.js`),
      import(`${IMPORT_URL}/firebase-auth.js`),
      import(`${IMPORT_URL}/firebase-firestore.js`),
    ]);
    firebase = { ...authModule, ...firestoreModule };
    const app = appModule.initializeApp(firebaseConfig);
    auth = authModule.getAuth(app);
    try {
      db = firestoreModule.initializeFirestore(app, {
        localCache: firestoreModule.persistentLocalCache({
          tabManager: firestoreModule.persistentMultipleTabManager(),
        }),
      });
    } catch (cacheError) {
      console.warn("Persistent Firestore cache is unavailable; using in-memory cache.", cacheError);
      db = firestoreModule.getFirestore(app);
    }

    authModule.onAuthStateChanged(auth, async (user) => {
      if (!user) {
        currentUser = null;
        showSignedOut();
        return;
      }
      showSignedIn(user);
      await openWeek();
    });
  } catch (error) {
    console.error("Firebase initialization failed", error);
    showSetupError(`Firebase nu a putut porni: ${error.message || "verifică setările proiectului și conexiunea."}`);
  }
}

$("#auth-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  setAuthMessage("");
  const email = $("#auth-email").value.trim();
  const password = $("#auth-password").value;
  const button = $("#auth-submit");
  button.disabled = true;
  try {
    if (authMode === "signup") {
      await firebase.createUserWithEmailAndPassword(auth, email, password);
      setAuthMessage("Cont creat. Pontajul tău va fi salvat în acest cont.", "info");
    } else {
      await firebase.signInWithEmailAndPassword(auth, email, password);
    }
  } catch (error) {
    console.error("Firebase authentication failed", error);
    const messages = {
      "auth/email-already-in-use": "Există deja un cont cu această adresă de email.",
      "auth/invalid-email": "Adresa de email nu este validă.",
      "auth/invalid-credential": "Emailul sau parola nu sunt corecte.",
      "auth/weak-password": "Alege o parolă de cel puțin 6 caractere.",
      "auth/too-many-requests": "Prea multe încercări. Așteaptă puțin și încearcă din nou.",
      "auth/operation-not-allowed": "Activează autentificarea Email/Password în Firebase Console.",
    };
    setAuthMessage(messages[error.code] || `Autentificarea a eșuat: ${error.message}`);
  } finally {
    button.disabled = false;
  }
});

$("#tab-signin").addEventListener("click", () => { authMode = "signin"; updateAuthMode(); setAuthMessage(""); });
$("#tab-signup").addEventListener("click", () => { authMode = "signup"; updateAuthMode(); setAuthMessage(""); });
$("#reset-password").addEventListener("click", async () => {
  const email = $("#auth-email").value.trim();
  if (!email) {
    setAuthMessage("Introdu adresa de email pentru a primi linkul de resetare.");
    $("#auth-email").focus();
    return;
  }
  try {
    await firebase.sendPasswordResetEmail(auth, email);
    setAuthMessage("Dacă adresa are un cont, vei primi un email cu pașii de resetare.", "info");
  } catch (error) {
    console.error("Password reset failed", error);
    setAuthMessage(`Emailul de resetare nu a putut fi trimis: ${error.message}`);
  }
});

$("#btn-logout").addEventListener("click", async () => {
  try {
    if (saveTimer) {
      window.clearTimeout(saveTimer);
      saveTimer = null;
      await persistWeek(currentUser.uid, activeWeekId, structuredClone(weekData), saveGeneration);
    }
    await firebase.signOut(auth);
  } catch (error) {
    console.error("Sign-out failed", error);
    setSaveStatus("Deconectarea a eșuat.", true);
  }
});
$("#prev-week").addEventListener("click", () => { weekStart.setDate(weekStart.getDate() - 7); openWeek(); });
$("#next-week").addEventListener("click", () => { weekStart.setDate(weekStart.getDate() + 7); openWeek(); });
$("#week-current").addEventListener("click", () => { weekStart = mondayOf(new Date()); openWeek(); });
$("#refresh-history").addEventListener("click", loadHistory);
$("#export-csv").addEventListener("click", exportCsv);
$("#print-week").addEventListener("click", () => window.print());
$("#edit-target").addEventListener("click", () => {
  const value = window.prompt("Ținta săptămânală de ore (între 1 și 80):", String(targetHours));
  if (value === null) return;
  const parsed = Number(value.replace(",", "."));
  if (!Number.isFinite(parsed) || parsed < 1 || parsed > 80) {
    window.alert("Introdu o valoare între 1 și 80.");
    return;
  }
  targetHours = parsed;
  localStorage.setItem("pontaj:target", String(targetHours));
  updateTotals();
});
$("#theme-toggle").addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  localStorage.setItem("pontaj:theme", next);
});
document.documentElement.dataset.theme = localStorage.getItem("pontaj:theme") || "dark";

let deferredInstallPrompt = null;
const installButton = $("#btn-install");
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  deferredInstallPrompt = event;
  show(installButton, true);
});
installButton.addEventListener("click", async () => {
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  await deferredInstallPrompt.userChoice;
  deferredInstallPrompt = null;
  show(installButton, false);
});
window.addEventListener("appinstalled", () => {
  deferredInstallPrompt = null;
  show(installButton, false);
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./service-worker.js").catch((error) => {
      console.error("Service worker registration failed", error);
    });
  });
}

updateAuthMode();
initialize();
