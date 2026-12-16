"use strict";
/* 우리 가족 방학 계획표 - 가족용 링크 버전 */

const MEMBERS = [
  { id: "dad",  name: "아빠", tag: "대표 · 부모", face: "아", color: "#1cb0f6", parent: true },
  { id: "mom",  name: "엄마", tag: "부모",        face: "엄", color: "#ff86c8", parent: true },
  { id: "kid1", name: "첫째", tag: "초등학교 6학년", face: "1", color: "#58cc02" },
  { id: "kid2", name: "둘째", tag: "초등학교 4학년", face: "2", color: "#ffc800" },
  { id: "kid3", name: "셋째", tag: "초등학교 1학년", face: "3", color: "#ce82ff" }
];
const KIDS = ["kid1", "kid2", "kid3"];
const GRADES = [
  { id: "best",  label: "매우잘함", dollars: 10 },
  { id: "good",  label: "잘함",     dollars: 7 },
  { id: "ok",    label: "보통",     dollars: 4 },
  { id: "bad",   label: "못함",     dollars: 1 },
  { id: "worst", label: "매우못함", dollars: 0 },
  { id: "none",  label: "안함",     dollars: 0 }
];
const SHOP = [
  { id: "tv1",   emoji: "📺", title: "TV 단편 1개 시청권", shared: [6, 4, 2] },
  { id: "tv2",   emoji: "📺", title: "TV 단편 2개 시청권", shared: [10, 6, 3] },
  { id: "movie", emoji: "🎬", title: "영화 1편 시청권",    shared: [12, 8, 4] },
  { id: "game30", emoji: "🎮", title: "게임 쿠폰 30분", price: 15 },
  { id: "game60", emoji: "🕹️", title: "게임 쿠폰 1시간", price: 25 },
  { id: "karaoke", emoji: "🎤", title: "노래방 이용권", price: 90 },
  { id: "theater", emoji: "🍿", title: "극장 영화 관람권", price: 110 },
  { id: "catcafe", emoji: "🐱", title: "고양이카페 이용권", price: 120 },
  { id: "baseball", emoji: "⚾", title: "스크린야구권", price: 150 }
];
const SAVING_PLANS = [
  { days: 3, rate: 0.01 }, { days: 7, rate: 0.03 },
  { days: 14, rate: 0.08 }, { days: 30, rate: 0.20 }
];
const DOW = ["일", "월", "화", "수", "목", "금", "토"];

/* ---------------- 상태 ---------------- */
function defaultState() {
  const members = {}, vacation = {}, timetable = {};
  MEMBERS.forEach(m => {
    members[m.id] = { pinHash: "", balance: 0, badges: [] };
    vacation[m.id] = { start: "", end: "" };
    timetable[m.id] = { 0: [], 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };
  });
  return {
    members, vacation, timetable,
    events: [],          // {id,date,title,memberId}
    checks: {},          // "날짜|멤버|시간표id" -> true
    evaluations: {},     // "날짜|아이" -> {grade,by,dollars}
    coupons: [],         // {id,itemId,title,owners:[],used:{},date}
    savings: [],         // {id,memberId,amount,days,rate,start,status}
    goals: [],           // {id,title,target,contributions:{},done}
    stickers: []         // {id,memberId,emoji,by,date}
  };
}
let state = defaultState();
let serverVersion = 0;
let me = null;                 // 로그인한 멤버 id
let tab = "today";
let syncState = { kind: "idle", text: "" }; // idle|ok|bad|local
let dirty = false, saving = false, saveTimer = null;

/* ---------------- 저장소/연결 설정 ---------------- */
const LS = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} }
};
function getApiUrl() {
  const q = new URLSearchParams(location.search).get("api");
  if (q) { LS.set("fvp_api", q); return q; }
  return LS.get("fvp_api") || (window.APP_CONFIG && window.APP_CONFIG.apiUrl) || "";
}
let apiUrl = getApiUrl();
let familyCode = LS.get("fvp_code") || "";
let localMode = LS.get("fvp_local") === "1" && !apiUrl;

/* ---------------- 유틸 ---------------- */
const $ = sel => document.querySelector(sel);
const esc = s => String(s == null ? "" : s)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;");
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const memberOf = id => MEMBERS.find(m => m.id === id);
const isParent = id => !!(memberOf(id) && memberOf(id).parent);
const fmt$ = n => "$" + (Math.round(n * 100) / 100).toString().replace(/\.0+$/, "");
function todayStr(d) {
  d = d || new Date();
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") +
    "-" + String(d.getDate()).padStart(2, "0");
}
function addDays(dateStr, n) {
  const d = new Date(dateStr + "T00:00:00");
  d.setDate(d.getDate() + n);
  return todayStr(d);
}
function daysBetween(a, b) {
  return Math.round((new Date(b + "T00:00:00") - new Date(a + "T00:00:00")) / 86400000);
}
async function sha256(text) {
  if (window.crypto && crypto.subtle) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, "0")).join("");
  }
  let h = 5381; // 보안 컨텍스트가 아닐 때의 약한 대체 해시
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) >>> 0;
  return "weak" + h.toString(16);
}
let toastTimer = null;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 3200);
}
function beep(freq, dur) {
  try {
    const ctx = beep.ctx || (beep.ctx = new (window.AudioContext || window.webkitAudioContext)());
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = freq || 880; o.type = "sine";
    g.gain.setValueAtTime(0.15, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (dur || 0.18));
    o.connect(g); g.connect(ctx.destination);
    o.start(); o.stop(ctx.currentTime + (dur || 0.18));
  } catch (e) {}
}
function confetti() {
  const colors = ["#58cc02", "#1cb0f6", "#ffc800", "#ff86c8", "#ce82ff"];
  for (let i = 0; i < 40; i++) {
    const el = document.createElement("div");
    el.className = "confetti";
    el.style.left = Math.random() * 100 + "vw";
    el.style.background = colors[i % colors.length];
    el.style.animationDelay = (Math.random() * 0.4) + "s";
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 2400);
  }
  beep(880, 0.15); setTimeout(() => beep(1174, 0.2), 140);
}

/* ---------------- 서버 통신 ---------------- */
async function apiGet(action) {
  const res = await fetch(apiUrl + "?action=" + encodeURIComponent(action));
  return res.json();
}
async function apiPost(payload) {
  // CORS preflight 회피: text/plain 으로 보냄
  const res = await fetch(apiUrl, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(payload)
  });
  return res.json();
}
function setSync(kind, text) {
  syncState = { kind, text };
  document.querySelectorAll(".sync").forEach(el => {
    el.className = "sync" + (kind === "ok" ? " ok" : kind === "bad" ? " bad" : "");
    el.textContent = text;
  });
}
function syncHtml() {
  const cls = syncState.kind === "ok" ? " ok" : syncState.kind === "bad" ? " bad" : "";
  return '<div class="sync' + cls + '">' + esc(syncState.text || "…") + "</div>";
}
function persistLocal() {
  LS.set("fvp_state", JSON.stringify(state));
  LS.set("fvp_version", String(serverVersion));
}
function markDirty() {
  dirty = true;
  persistLocal();
  if (localMode || !apiUrl) {
    setSync("local", "이 기기에만 저장 중 (서버 미연결)");
    return;
  }
  setSync("idle", "저장 중…");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveToServer, 600);
}
async function saveToServer() {
  if (saving || !dirty || !apiUrl || localMode) return;
  saving = true;
  try {
    const r = await apiPost({
      action: "save", code: familyCode,
      baseVersion: serverVersion, state: state
    });
    if (r.ok) {
      serverVersion = r.version;
      dirty = false;
      persistLocal();
      const now = new Date();
      setSync("ok", "서버에 저장됨 " +
        String(now.getHours()).padStart(2, "0") + ":" +
        String(now.getMinutes()).padStart(2, "0"));
    } else if (r.error === "conflict") {
      serverVersion = r.version;
      if (r.state) state = normalizeState(r.state);
      dirty = false;
      persistLocal();
      setSync("bad", "다른 가족이 먼저 저장해서 최신 기록을 불러왔어요");
      toast("다른 가족이 먼저 저장했어요. 최신 기록을 불러왔으니 방금 변경은 다시 해주세요.");
      render();
    } else if (r.error === "bad_code") {
      setSync("bad", "가족 코드가 맞지 않아 서버 저장 실패");
    } else {
      setSync("bad", "서버 저장 실패 — 이 기기에만 저장됨");
    }
  } catch (e) {
    setSync("bad", "연결 실패 — 이 기기에만 저장됨 (연결되면 다시 저장)");
  } finally {
    saving = false;
    if (dirty && apiUrl && !localMode) {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(saveToServer, 4000);
    }
  }
}
window.addEventListener("online", () => { if (dirty) saveToServer(); });

function normalizeState(s) {
  const base = defaultState();
  if (!s || typeof s !== "object") return base;
  MEMBERS.forEach(m => {
    if (s.members && s.members[m.id]) Object.assign(base.members[m.id], s.members[m.id]);
    if (s.vacation && s.vacation[m.id]) Object.assign(base.vacation[m.id], s.vacation[m.id]);
    if (s.timetable && s.timetable[m.id]) {
      for (let d = 0; d < 7; d++) {
        if (Array.isArray(s.timetable[m.id][d])) base.timetable[m.id][d] = s.timetable[m.id][d];
      }
    }
  });
  ["events", "coupons", "savings", "goals", "stickers"].forEach(k => {
    if (Array.isArray(s[k])) base[k] = s[k];
  });
  if (s.checks && typeof s.checks === "object") base.checks = s.checks;
  if (s.evaluations && typeof s.evaluations === "object") base.evaluations = s.evaluations;
  return base;
}

/* ---------------- 시작 / 인증 ---------------- */
let bootStage = "loading"; // loading|setupApi|initCode|enterCode|profiles|app
let bootError = "";

async function boot() {
  render();
  if (localMode) {
    const saved = LS.get("fvp_state");
    if (saved) { try { state = normalizeState(JSON.parse(saved)); } catch (e) {} }
    setSync("local", "이 기기에만 저장 중 (서버 미연결)");
    bootStage = "profiles"; render(); return;
  }
  if (!apiUrl) { bootStage = "setupApi"; render(); return; }
  try {
    const st = await apiGet("status");
    if (!st.ok) throw new Error("status");
    if (!st.initialized) { bootStage = "initCode"; render(); return; }
    if (!familyCode) { bootStage = "enterCode"; render(); return; }
    await loadFromServer();
  } catch (e) {
    // 오프라인: 마지막으로 받은 기록으로 열되, 서버 저장 안 됨을 표시
    const saved = LS.get("fvp_state");
    if (saved) {
      try { state = normalizeState(JSON.parse(saved)); } catch (err) {}
      serverVersion = Number(LS.get("fvp_version") || 0);
      dirty = true;
      setSync("bad", "서버 연결 실패 — 이 기기의 마지막 기록으로 열었어요");
      bootStage = "profiles"; render();
    } else {
      bootError = "서버에 연결하지 못했어요. 인터넷과 배포 URL을 확인해 주세요.";
      bootStage = "setupApi"; render();
    }
  }
}
async function loadFromServer() {
  const r = await apiPost({ action: "load", code: familyCode });
  if (r.ok) {
    serverVersion = r.version;
    state = normalizeState(r.state);
    dirty = false;
    persistLocal();
    setSync("ok", "서버와 연결됨 · 최신 기록 불러옴");
    bootStage = "profiles"; render();
  } else if (r.error === "bad_code") {
    LS.del("fvp_code"); familyCode = "";
    bootError = "가족 코드가 맞지 않아요. 다시 입력해 주세요.";
    bootStage = "enterCode"; render();
  } else {
    bootError = "기록을 불러오지 못했어요.";
    bootStage = "enterCode"; render();
  }
}

function shareUrl() {
  const base = location.origin + location.pathname;
  return apiUrl ? base + "?api=" + encodeURIComponent(apiUrl) : base;
}
async function shareApp() {
  const url = shareUrl();
  const text = "우리 가족 방학 계획표예요. 링크를 열고 가족 코드를 입력한 뒤 자기 프로필로 들어가세요.";
  if (navigator.share) {
    try { await navigator.share({ title: "우리 가족 방학 계획표", text, url }); return; }
    catch (e) { if (e && e.name === "AbortError") return; }
  }
  try {
    await navigator.clipboard.writeText(text + "\n" + url);
    toast("공유 링크를 복사했어요. 카톡 등에 붙여넣어 보내세요.");
  } catch (e) {
    prompt("아래 링크를 복사해서 가족에게 보내세요.", url);
  }
}

function render() {
  const app = $("#app");
  if (bootStage === "loading") {
    app.innerHTML = "<h1>🌴 우리 가족 방학 계획표</h1><p class='sub'>불러오는 중…</p>";
  } else if (bootStage === "setupApi") app.innerHTML = viewSetupApi();
  else if (bootStage === "initCode") app.innerHTML = viewInitCode();
  else if (bootStage === "enterCode") app.innerHTML = viewEnterCode();
  else if (bootStage === "profiles") app.innerHTML = viewProfiles();
  else if (bootStage === "app") app.innerHTML = viewApp();
  bind();
}

function viewSetupApi() {
  return `
  <h1>🌴 우리 가족 방학 계획표</h1>
  <p class="sub">가족 폰에서 같은 기록을 보려면 먼저 서버(구글 시트) 연결이 필요해요.</p>
  ${bootError ? `<div class="card" style="border-color:var(--red)">${esc(bootError)}</div>` : ""}
  <div class="card">
    <h3>아빠가 한 번만 설정해 주세요</h3>
    <p class="muted">Apps Script 웹 앱 배포 URL(https://script.google.com/macros/s/…/exec)을 붙여넣으세요.
    배포 방법은 README를 참고하세요. 설정 후 공유 버튼으로 가족에게 링크를 보내면
    가족 폰에서는 이 단계가 자동으로 건너뛰어져요.</p>
    <input id="apiInput" placeholder="https://script.google.com/macros/s/.../exec" value="${esc(apiUrl)}">
    <button class="btn" id="saveApi">연결하기</button>
  </div>
  <button class="btn ghost" id="localOnly">서버 없이 이 기기에서만 먼저 써보기</button>
  <p class="muted">이 기기에서만 쓰면 가족 폰과 동기화되지 않아요.</p>`;
}
function viewInitCode() {
  return `
  <h1>🌴 우리 가족 방학 계획표</h1>
  <p class="sub">처음 한 번, 아빠가 가족 코드를 정해 주세요. 가족은 이 코드를 입력해야 들어올 수 있어요.</p>
  ${bootError ? `<div class="card" style="border-color:var(--red)">${esc(bootError)}</div>` : ""}
  <div class="card">
    <label>가족 코드 (4자 이상)</label>
    <input id="code1" type="password" autocomplete="new-password" placeholder="예: 우리집2026">
    <label>한 번 더 입력</label>
    <input id="code2" type="password" autocomplete="new-password">
    <button class="btn" id="doInit">가족 코드 정하고 시작하기</button>
    <p class="muted">코드는 서버에 해시로만 저장돼요. 잊으면 시트에서 직접 초기화해야 하니 기억해 두세요.</p>
  </div>`;
}
function viewEnterCode() {
  return `
  <h1>🌴 우리 가족 방학 계획표</h1>
  <p class="sub">가족 코드를 입력해 주세요. 한 번 입력하면 이 기기에 저장돼요.</p>
  ${bootError ? `<div class="card" style="border-color:var(--red)">${esc(bootError)}</div>` : ""}
  <div class="card">
    <label>가족 코드</label>
    <input id="codeInput" type="password" autocomplete="current-password">
    <button class="btn" id="doEnterCode">들어가기</button>
  </div>`;
}
function viewProfiles() {
  const cards = MEMBERS.map(m => `
    <div class="profile" data-profile="${m.id}">
      <div class="face" style="background:${m.color}">${m.face}</div>
      <div class="name">${m.name}</div>
      <div class="tag">${m.tag}</div>
      ${KIDS.includes(m.id) ? `<div class="tag">💵 ${fmt$(state.members[m.id].balance)}</div>` : ""}
    </div>`).join("");
  return `
  <h1>🌴 우리 가족 방학 계획표</h1>
  <p class="sub">누구세요? 자기 프로필을 눌러 주세요.</p>
  ${syncHtml()}
  <button class="btn blue" id="shareBtn">📤 가족에게 공유하기</button>
  <p class="muted" style="text-align:center">링크를 받은 가족은 자기 폰에서 각자 일정을 입력할 수 있어요.<br>(가족 코드는 링크에 들어 있지 않으니 따로 알려주세요)</p>
  <div class="profiles">${cards}</div>
  ${pinPromptHtml()}`;
}
let pinTarget = null;
function pinPromptHtml() {
  if (!pinTarget) return "";
  const m = memberOf(pinTarget);
  const hasPin = !!state.members[pinTarget].pinHash;
  return `
  <div class="card" id="pinCard">
    <h3>${m.name} ${hasPin ? "비밀번호(PIN) 입력" : "비밀번호(PIN) 정하기"}</h3>
    <p class="muted">${hasPin
      ? "자기 PIN 4~8자리를 입력하세요."
      : "처음이라 PIN을 정해요. 4~8자리 숫자로 정하면 다른 가족이 내 프로필로 들어올 수 없어요."}</p>
    <input id="pinInput" type="password" inputmode="numeric" maxlength="8" placeholder="PIN 4~8자리">
    ${hasPin ? "" : '<input id="pinInput2" type="password" inputmode="numeric" maxlength="8" placeholder="한 번 더 입력">'}
    <button class="btn" id="doPin">${hasPin ? "들어가기" : "PIN 정하고 들어가기"}</button>
    <button class="btn ghost" id="cancelPin">취소</button>
  </div>`;
}
async function submitPin() {
  const pin = $("#pinInput").value.trim();
  if (!/^\d{4,8}$/.test(pin)) { toast("PIN은 숫자 4~8자리로 입력해 주세요."); return; }
  const hash = await sha256(pinTarget + ":" + pin);
  if (!state.members[pinTarget].pinHash) {
    if (pin !== $("#pinInput2").value.trim()) { toast("두 번 입력한 PIN이 달라요."); return; }
    state.members[pinTarget].pinHash = hash;
    markDirty();
    toast(memberOf(pinTarget).name + " PIN을 정했어요.");
  } else if (state.members[pinTarget].pinHash !== hash) {
    toast("PIN이 맞지 않아요.");
    beep(220, 0.2);
    return;
  }
  me = pinTarget; pinTarget = null; tab = "today";
  beep(880, 0.12);
  bootStage = "app"; render();
}

/* ---------------- 앱 화면 ---------------- */
let calCursor = todayStr().slice(0, 7); // YYYY-MM
let calSelected = todayStr();
let ttMember = null, ttDow = new Date().getDay();
let evalDate = todayStr();
let shopPick = {}; // itemId -> [kidIds]

function viewApp() {
  const m = memberOf(me);
  const tabs = [
    ["today", "🏠", "오늘"], ["calendar", "📅", "달력"],
    ["timetable", "🕘", "시간표"], ["shop", "🛒", "상점"],
    ["bank", "🏦", "은행"], ["family", "👨‍👩‍👧‍👦", "가족"]
  ];
  let body = "";
  if (tab === "today") body = viewToday();
  else if (tab === "calendar") body = viewCalendar();
  else if (tab === "timetable") body = viewTimetable();
  else if (tab === "shop") body = viewShop();
  else if (tab === "bank") body = viewBank();
  else if (tab === "family") body = viewFamily();
  return `
  <div class="topbar">
    <div class="face" style="width:42px;height:42px;border-radius:50%;background:${m.color};
      color:#fff;font-weight:800;display:flex;align-items:center;justify-content:center">${m.face}</div>
    <div class="who">${m.name} <span class="muted" style="font-size:13px">${m.tag}</span></div>
    ${KIDS.includes(me) ? `<div class="balance">💵 ${fmt$(state.members[me].balance)}</div>` : ""}
    <button class="btn ghost small" id="logout">프로필 바꾸기</button>
  </div>
  ${syncHtml()}
  ${body}
  <nav class="tabs">${tabs.map(t =>
    `<button data-tab="${t[0]}" class="${tab === t[0] ? "on" : ""}">
       <span class="ic">${t[1]}</span>${t[2]}</button>`).join("")}
  </nav>`;
}

function ddayText(id) {
  const v = state.vacation[id];
  const today = todayStr();
  if (v.start && today < v.start) return "방학까지 D-" + daysBetween(today, v.start);
  if (v.start && v.end && today >= v.start && today <= v.end)
    return "방학 중! 개학까지 D-" + daysBetween(today, v.end);
  if (v.end && today > v.end) return "개학했어요 🎒";
  return "";
}

function viewToday() {
  const today = todayStr();
  const dow = new Date().getDay();
  const dateLabel = today.slice(5).replace("-", "월 ") + "일 (" + DOW[dow] + ")";
  let html = `<h2>오늘 ${dateLabel}</h2>`;

  // 내 퀘스트 (아이) / 아이들 퀘스트 (부모)
  const questKids = KIDS.includes(me) ? [me] : KIDS;
  questKids.forEach(kid => {
    const entries = (state.timetable[kid][dow] || []).slice()
      .sort((a, b) => a.time.localeCompare(b.time));
    const done = entries.filter(e => state.checks[today + "|" + kid + "|" + e.id]).length;
    html += `<div class="card"><h3>${memberOf(kid).name}의 오늘 퀘스트
      <span class="muted">${done}/${entries.length}</span></h3>`;
    if (!entries.length) {
      html += `<p class="muted">오늘 시간표가 비어 있어요. 시간표 탭에서 계획을 넣어 보세요.</p>`;
    }
    entries.forEach(e => {
      const key = today + "|" + kid + "|" + e.id;
      const isDone = !!state.checks[key];
      html += `<div class="item">
        <button class="check ${isDone ? "done" : ""}" data-check="${esc(key)}">${isDone ? "✓" : ""}</button>
        <div class="grow"><div class="title">${esc(e.title)}</div>
        <div class="meta">${esc(e.time)}부터 30분</div></div></div>`;
    });
    if (entries.length) {
      html += `<div class="progress"><div style="width:${entries.length ? done / entries.length * 100 : 0}%"></div></div>`;
    }
    html += `</div>`;
  });

  // 부모 평가
  if (isParent(me)) {
    html += `<div class="card"><h3>오늘 하루 평가하기 (부모)</h3>
      <p class="muted">${me === "dad"
        ? "아빠 평가는 기준 금액 그대로 지급돼요."
        : "엄마 평가는 아빠 기준의 절반이 지급돼요."}</p>
      <label>평가 날짜</label>
      <input type="date" id="evalDate" value="${evalDate}">`;
    KIDS.forEach(kid => {
      const ev = state.evaluations[evalDate + "|" + kid];
      html += `<h3>${memberOf(kid).name}
        ${ev ? `<span class="muted">· ${esc(GRADES.find(g => g.id === ev.grade).label)}
          (${memberOf(ev.by).name} 평가, ${fmt$(ev.dollars)} 지급)</span>` : ""}</h3>
        <div class="grades">${GRADES.map(g => {
          const dollars = me === "dad" ? g.dollars : g.dollars / 2;
          return `<div class="grade ${ev && ev.grade === g.id ? "on" : ""}"
            data-eval="${kid}|${g.id}">${g.label}<small>${fmt$(dollars)}</small></div>`;
        }).join("")}</div>`;
    });
    html += `</div>`;
  } else {
    const ev = state.evaluations[today + "|" + me];
    html += `<div class="card"><h3>오늘의 평가</h3><p class="muted">${
      ev ? memberOf(ev.by).name + "가 '" + GRADES.find(g => g.id === ev.grade).label +
           "'로 평가해서 " + fmt$(ev.dollars) + " 받았어요 💵"
         : "아직 평가 전이에요. 퀘스트를 열심히 해 보세요!"}</p></div>`;
  }

  // 오늘 가족 일정
  const todays = state.events.filter(e => e.date === today);
  if (todays.length) {
    html += `<div class="card"><h3>오늘 가족 일정</h3>` + todays.map(e =>
      `<div class="item"><div class="grow"><div class="title">${esc(e.title)}</div>
       <div class="meta">${e.memberId === "all" ? "가족 모두" : memberOf(e.memberId).name}</div></div></div>`
    ).join("") + `</div>`;
  }
  return html;
}

function viewCalendar() {
  const [y, mo] = calCursor.split("-").map(Number);
  const first = new Date(y, mo - 1, 1);
  const startDow = first.getDay();
  const daysInMonth = new Date(y, mo, 0).getDate();
  const today = todayStr();
  let cells = DOW.map(d => `<div class="dow">${d}</div>`).join("");
  for (let i = 0; i < startDow; i++) cells += `<div class="day dim"></div>`;
  for (let d = 1; d <= daysInMonth; d++) {
    const ds = calCursor + "-" + String(d).padStart(2, "0");
    const evs = state.events.filter(e => e.date === ds);
    const dots = evs.slice(0, 4).map(e =>
      `<span class="dot" style="background:${e.memberId === "all" ? "#ff4b4b" : memberOf(e.memberId).color}"></span>`).join("");
    cells += `<div class="day ${ds === today ? "today" : ""} ${ds === calSelected ? "sel" : ""}"
      data-day="${ds}">${d}<div class="dots">${dots}</div></div>`;
  }
  const selEvents = state.events.filter(e => e.date === calSelected);
  return `
  <h2>가족 달력</h2>
  <div class="card">
    <div class="cal-head">
      <button class="btn ghost small" id="calPrev">◀</button>
      <strong>${y}년 ${mo}월</strong>
      <button class="btn ghost small" id="calNext">▶</button>
    </div>
    <div class="cal">${cells}</div>
  </div>
  <div class="card">
    <h3>${calSelected} 일정</h3>
    ${selEvents.length ? selEvents.map(e => `
      <div class="item"><div class="grow"><div class="title">${esc(e.title)}</div>
      <div class="meta">${e.memberId === "all" ? "가족 모두" : memberOf(e.memberId).name}</div></div>
      ${(isParent(me) || e.memberId === me)
        ? `<button class="btn ghost small" data-del-event="${e.id}">삭제</button>` : ""}
      </div>`).join("") : `<p class="muted">일정이 없어요.</p>`}
    <label>새 일정</label>
    <input id="evTitle" placeholder="예: 스키장 가기, 학원 보강">
    <div class="row">
      <select id="evMember">
        <option value="all">가족 모두</option>
        ${MEMBERS.map(m => `<option value="${m.id}" ${m.id === me ? "selected" : ""}>${m.name}</option>`).join("")}
      </select>
      <button class="btn small" id="addEvent" style="flex:none">추가</button>
    </div>
  </div>`;
}

function editableMembers() {
  if (isParent(me)) return [me].concat(KIDS);
  return [me];
}
function viewTimetable() {
  if (!ttMember || !editableMembers().includes(ttMember)) ttMember = me;
  const entries = (state.timetable[ttMember][ttDow] || []).slice()
    .sort((a, b) => a.time.localeCompare(b.time));
  const times = [];
  for (let h = 6; h <= 23; h++) {
    times.push(String(h).padStart(2, "0") + ":00");
    times.push(String(h).padStart(2, "0") + ":30");
  }
  return `
  <h2>요일별 시간표 <span class="muted" style="font-size:14px">(30분 단위)</span></h2>
  <div class="chips">${editableMembers().map(id =>
    `<button class="chip ${ttMember === id ? "on" : ""}" data-tt-member="${id}">${memberOf(id).name}</button>`).join("")}
  </div>
  <div class="chips">${DOW.map((d, i) =>
    `<button class="chip ${ttDow === i ? "on" : ""}" data-tt-dow="${i}">${d}요일</button>`).join("")}
  </div>
  <div class="card">
    <h3>${memberOf(ttMember).name} · ${DOW[ttDow]}요일</h3>
    ${entries.length ? entries.map(e => `
      <div class="item"><div class="grow"><div class="title">${esc(e.title)}</div>
      <div class="meta">${esc(e.time)}부터 30분</div></div>
      <button class="btn ghost small" data-del-tt="${e.id}">삭제</button></div>`).join("")
      : `<p class="muted">아직 계획이 없어요. 아래에서 넣어 보세요.</p>`}
    <div class="row">
      <select id="ttTime">${times.map(t => `<option>${t}</option>`).join("")}</select>
      <input id="ttTitle" placeholder="예: 수학 숙제, 수영 학원">
    </div>
    <button class="btn" id="addTt">계획 추가하기</button>
  </div>`;
}

function viewShop() {
  const isKid = KIDS.includes(me);
  let html = `<h2>상점</h2>`;
  if (!isKid) {
    html += `<p class="sub">구매는 아이 프로필로 들어가서 해요. 가격은 아래와 같아요.</p>`;
  } else {
    html += `<p class="sub">내 잔액 <strong>${fmt$(state.members[me].balance)}</strong> ·
      TV·영화는 형제자매와 함께 보면 1인당 싸져요!</p>`;
  }
  html += `<div class="shop">` + SHOP.map(item => {
    let priceHtml, pickHtml = "";
    if (item.shared) {
      priceHtml = `혼자 ${fmt$(item.shared[0])}`;
      pickHtml = `<div class="meta">2명 각 ${fmt$(item.shared[1])} · 3명 각 ${fmt$(item.shared[2])}</div>`;
      if (isKid) {
        const picked = shopPick[item.id] || [me];
        pickHtml += `<div class="chips" style="justify-content:center">` + KIDS.map(k =>
          `<button class="chip ${picked.includes(k) ? "on" : ""}"
            data-pick="${item.id}|${k}">${memberOf(k).name}</button>`).join("") + `</div>
          <div class="meta">함께 볼 사람을 고르세요 (각자 ${fmt$(item.shared[picked.length - 1])})</div>`;
      }
    } else {
      priceHtml = fmt$(item.price);
      pickHtml = `<div class="meta">&nbsp;</div>`;
    }
    return `<div class="card">
      <div class="emoji">${item.emoji}</div>
      <div class="title" style="font-weight:800">${item.title}</div>
      <div class="price">${priceHtml}</div>
      ${pickHtml}
      ${isKid ? `<button class="btn small" data-buy="${item.id}">구매하기</button>` : ""}
    </div>`;
  }).join("") + `</div>`;

  const myCoupons = state.coupons.filter(c =>
    isKid ? c.owners.includes(me) : true);
  html += `<div class="card"><h3>🎟️ 쿠폰 보관함 ${isKid ? "(내 것)" : "(아이들 전체)"}</h3>`;
  if (!myCoupons.length) html += `<p class="muted">아직 쿠폰이 없어요.</p>`;
  myCoupons.slice().reverse().forEach(c => {
    const usedByMe = isKid && c.used[me];
    html += `<div class="item"><div class="grow">
      <div class="title">${esc(c.title)}</div>
      <div class="meta">${c.date} 구매 · ${c.owners.map(o => memberOf(o).name).join(", ")}
      ${isKid && usedByMe ? " · 사용 완료" : ""}</div></div>
      ${isKid && !usedByMe ? `<button class="btn ghost small" data-use-coupon="${c.id}">사용하기</button>` : ""}
      </div>`;
  });
  html += `</div>`;
  return html;
}

function savingStatus(s) {
  const elapsed = daysBetween(s.start, todayStr());
  const matured = elapsed >= s.days;
  const interest = matured
    ? Math.round(s.amount * s.rate * 100) / 100
    : Math.round(s.amount * 0.001 * Math.max(elapsed, 0) * 100) / 100;
  return { elapsed, matured, interest };
}
function viewBank() {
  const isKid = KIDS.includes(me);
  let html = `<h2>우리집 은행 🏦</h2>
    <p class="sub">적금에 넣고 만기까지 기다리면 이자와 인내 배지를 받아요.
    중간에 깨면 하루 0.1% 이자만 받아요.</p>`;
  if (isKid) {
    html += `<div class="card"><h3>적금 가입하기 (잔액 ${fmt$(state.members[me].balance)})</h3>
      <label>금액 ($)</label>
      <input id="saveAmount" type="number" min="1" placeholder="예: 20">
      <label>기간</label>
      <select id="savePlan">${SAVING_PLANS.map((p, i) =>
        `<option value="${i}">${p.days}일 · 이자 ${p.rate * 100}%</option>`).join("")}</select>
      <button class="btn" id="doSave">적금 가입하기</button></div>`;
  }
  const mine = state.savings.filter(s => isKid ? s.memberId === me : true);
  html += `<div class="card"><h3>${isKid ? "내 적금" : "아이들 적금"}</h3>`;
  if (!mine.length) html += `<p class="muted">아직 적금이 없어요.</p>`;
  mine.slice().reverse().forEach(s => {
    const st = savingStatus(s);
    html += `<div class="item"><div class="grow">
      <div class="title">${memberOf(s.memberId).name} · ${fmt$(s.amount)} · ${s.days}일 적금</div>
      <div class="meta">${s.start} 가입 · ${s.status === "closed"
        ? "해지 완료"
        : st.matured
          ? "만기! 이자 " + fmt$(st.interest) + " + 인내 보너스 $1"
          : st.elapsed + "일째 · 만기까지 " + (s.days - st.elapsed) +
            "일 · 지금 깨면 이자 " + fmt$(st.interest)}</div></div>
      ${isKid && s.status === "open"
        ? `<button class="btn ${st.matured ? "" : "ghost"} small" data-close-saving="${s.id}">
             ${st.matured ? "만기 받기 🎉" : "중도 해지"}</button>` : ""}
      </div>`;
  });
  html += `</div>`;
  const badgeKids = isKid ? [me] : KIDS;
  badgeKids.forEach(k => {
    const badges = state.members[k].badges || [];
    if (badges.length) {
      html += `<div class="card"><h3>${memberOf(k).name}의 인내 배지</h3>
        <div class="stickers">${"🏅".repeat(badges.length)}</div>
        <p class="muted">적금 만기 ${badges.length}번 달성!</p></div>`;
    }
  });
  return html;
}

function viewFamily() {
  let html = `<h2>우리 가족</h2>
    <button class="btn blue" id="shareBtn2">📤 가족에게 공유하기</button>`;

  // 방학·개학일
  html += `<div class="card"><h3>🌴 방학 · 개학일</h3>`;
  MEMBERS.forEach(m => {
    const v = state.vacation[m.id];
    const canEdit = me === m.id || (isParent(me) && KIDS.includes(m.id));
    html += `<div class="item"><div class="grow">
      <div class="title">${m.name} <span class="dday">${ddayText(m.id)}</span></div>
      <div class="meta">${v.start || "방학일 미정"} ~ ${v.end || "개학일 미정"}</div></div></div>`;
    if (canEdit) {
      html += `<div class="row">
        <input type="date" id="vacStart-${m.id}" value="${v.start}">
        <input type="date" id="vacEnd-${m.id}" value="${v.end}">
        <button class="btn small" style="flex:none" data-save-vac="${m.id}">저장</button>
      </div>`;
    }
  });
  html += `</div>`;

  // 공동 목표
  html += `<div class="card"><h3>🎯 형제자매 공동 목표</h3>`;
  if (!state.goals.length) html += `<p class="muted">셋이 함께 모아서 여는 목표를 만들어 보세요.</p>`;
  state.goals.forEach(g => {
    const sum = KIDS.reduce((a, k) => a + (g.contributions[k] || 0), 0);
    const pct = Math.min(100, g.target ? sum / g.target * 100 : 0);
    html += `<div class="item"><div class="grow">
      <div class="title">${esc(g.title)} ${sum >= g.target ? "🎉 달성!" : ""}</div>
      <div class="meta">${fmt$(sum)} / ${fmt$(g.target)} ·
        ${KIDS.map(k => memberOf(k).name + " " + fmt$(g.contributions[k] || 0)).join(" · ")}</div>
      <div class="progress"><div style="width:${pct}%"></div></div></div>
      ${isParent(me) ? `<button class="btn ghost small" data-del-goal="${g.id}">삭제·환불</button>` : ""}
      </div>`;
    if (KIDS.includes(me) && sum < g.target) {
      html += `<div class="row">
        <input type="number" min="1" id="goalAmt-${g.id}" placeholder="보탤 금액 $">
        <button class="btn small" style="flex:none" data-contrib="${g.id}">보태기</button>
      </div>`;
    }
  });
  if (isParent(me)) {
    html += `<label>새 공동 목표</label>
      <input id="goalTitle" placeholder="예: 가족 외식, 스키장 가기">
      <div class="row">
        <input type="number" min="1" id="goalTarget" placeholder="목표 금액 $">
        <button class="btn small" style="flex:none" id="addGoal">만들기</button>
      </div>`;
  }
  html += `</div>`;

  // 칭찬 스티커
  html += `<div class="card"><h3>⭐ 칭찬 스티커판</h3>`;
  KIDS.forEach(k => {
    const list = state.stickers.filter(s => s.memberId === k);
    html += `<div class="item"><div class="grow">
      <div class="title">${memberOf(k).name} <span class="muted">${list.length}개</span></div>
      <div class="stickers">${list.slice(-20).map(s => esc(s.emoji)).join("") || "<span class='muted' style='font-size:14px'>아직 없어요</span>"}</div>
      </div>
      ${isParent(me) ? `<button class="btn small" data-sticker="${k}">스티커 주기</button>` : ""}
      </div>`;
  });
  html += `</div>`;

  // 주간 리포트
  html += `<div class="card"><h3>📊 주간 가족 리포트 (최근 7일)</h3>`;
  KIDS.forEach(k => {
    let evalCount = 0, dollars = 0, checks = 0;
    for (let i = 0; i < 7; i++) {
      const ds = addDays(todayStr(), -i);
      const ev = state.evaluations[ds + "|" + k];
      if (ev) { evalCount++; dollars += ev.dollars; }
      checks += Object.keys(state.checks).filter(key =>
        key.startsWith(ds + "|" + k + "|") && state.checks[key]).length;
    }
    const stickers = state.stickers.filter(s =>
      s.memberId === k && daysBetween(s.date, todayStr()) < 7).length;
    html += `<div class="item"><div class="grow">
      <div class="title">${memberOf(k).name}</div>
      <div class="meta">퀘스트 체크 ${checks}개 · 평가 ${evalCount}일 ·
        받은 달러 ${fmt$(dollars)} · 칭찬 스티커 ${stickers}개 ·
        잔액 ${fmt$(state.members[k].balance)}</div></div></div>`;
  });
  html += `</div>`;

  // 설정
  html += `<div class="card"><h3>⚙️ 설정</h3>`;
  if (me === "dad") {
    html += `<p class="muted">PIN을 잊은 가족이 있으면 초기화할 수 있어요. 다음 입장 때 새로 정하게 돼요.</p>
      <div class="chips">${MEMBERS.filter(m => m.id !== "dad").map(m =>
        `<button class="chip" data-reset-pin="${m.id}">${m.name} PIN 초기화</button>`).join("")}</div>`;
  }
  if (apiUrl && !localMode) {
    html += `<p class="muted">서버 연결됨. 공유 링크를 받은 가족은 자동으로 연결돼요.</p>
      <button class="btn ghost" id="retrySync">지금 다시 동기화하기</button>`;
  } else {
    html += `<p class="muted">지금은 이 기기에만 저장 중이에요. 서버를 연결하면 가족과 동기화돼요.</p>
      <input id="apiInput2" placeholder="Apps Script 배포 URL">
      <button class="btn" id="saveApi2">서버 연결하기</button>`;
  }
  html += `</div>`;
  return html;
}

/* ---------------- 이벤트 ---------------- */
function on(sel, ev, fn) {
  document.querySelectorAll(sel).forEach(el => el.addEventListener(ev, () => fn(el)));
}
function bind() {
  on("#shareBtn, #shareBtn2", "click", shareApp);
  on("[data-profile]", "click", el => {
    pinTarget = el.dataset.profile; render();
    const c = $("#pinCard"); if (c) c.scrollIntoView({ behavior: "smooth" });
    const i = $("#pinInput"); if (i) i.focus();
  });
  on("#doPin", "click", submitPin);
  on("#cancelPin", "click", () => { pinTarget = null; render(); });
  on("#logout", "click", () => { me = null; bootStage = "profiles"; render(); });
  on("[data-tab]", "click", el => { tab = el.dataset.tab; render(); window.scrollTo(0, 0); });

  on("#saveApi, #saveApi2", "click", async () => {
    const input = $("#apiInput") || $("#apiInput2");
    const url = (input.value || "").trim();
    if (!/^https:\/\/script\.google\.com\//.test(url)) {
      toast("Apps Script 배포 URL(https://script.google.com/…)을 붙여넣어 주세요.");
      return;
    }
    apiUrl = url; LS.set("fvp_api", url);
    LS.del("fvp_local"); localMode = false;
    bootError = ""; bootStage = "loading"; render();
    await boot();
  });
  on("#localOnly", "click", () => {
    localMode = true; LS.set("fvp_local", "1");
    const saved = LS.get("fvp_state");
    if (saved) { try { state = normalizeState(JSON.parse(saved)); } catch (e) {} }
    setSync("local", "이 기기에만 저장 중 (서버 미연결)");
    bootStage = "profiles"; render();
  });
  on("#doInit", "click", async () => {
    const c1 = $("#code1").value.trim(), c2 = $("#code2").value.trim();
    if (c1.length < 4) { toast("가족 코드는 4자 이상으로 정해 주세요."); return; }
    if (c1 !== c2) { toast("두 번 입력한 코드가 달라요."); return; }
    try {
      const r = await apiPost({ action: "init", code: c1 });
      if (r.ok) {
        familyCode = c1; LS.set("fvp_code", c1);
        serverVersion = r.version; state = defaultState();
        markDirty(); // 초기 상태를 서버에 저장
        setSync("ok", "서버와 연결됨");
        toast("가족 코드를 정했어요. 이제 공유 버튼으로 가족에게 링크를 보내세요.");
        bootStage = "profiles"; render();
      } else if (r.error === "already_initialized") {
        bootError = "이미 가족 코드가 정해져 있어요. 그 코드를 입력해 주세요.";
        bootStage = "enterCode"; render();
      } else toast("설정에 실패했어요. 다시 시도해 주세요.");
    } catch (e) { toast("서버 연결에 실패했어요."); }
  });
  on("#doEnterCode", "click", async () => {
    const code = $("#codeInput").value.trim();
    if (!code) { toast("가족 코드를 입력해 주세요."); return; }
    familyCode = code; LS.set("fvp_code", code);
    bootError = ""; bootStage = "loading"; render();
    try { await loadFromServer(); }
    catch (e) {
      bootError = "서버에 연결하지 못했어요.";
      bootStage = "enterCode"; render();
    }
  });
  on("#retrySync", "click", async () => {
    dirty = true; await saveToServer(); render();
  });

  // 오늘
  on("[data-check]", "click", el => {
    const key = el.dataset.check;
    state.checks[key] = !state.checks[key];
    if (state.checks[key]) beep(990, 0.12);
    markDirty(); render();
  });
  const evalDateInput = $("#evalDate");
  if (evalDateInput) evalDateInput.addEventListener("change", () => {
    evalDate = evalDateInput.value || todayStr(); render();
  });
  on("[data-eval]", "click", el => {
    const [kid, gradeId] = el.dataset.eval.split("|");
    const grade = GRADES.find(g => g.id === gradeId);
    const dollars = me === "dad" ? grade.dollars : grade.dollars / 2;
    const key = evalDate + "|" + kid;
    const prev = state.evaluations[key];
    if (prev) state.members[kid].balance -= prev.dollars; // 재평가 시 차액 조정
    state.members[kid].balance += dollars;
    state.evaluations[key] = { grade: gradeId, by: me, dollars };
    markDirty(); confetti();
    toast(memberOf(kid).name + " " + grade.label + "! " + fmt$(dollars) + " 지급했어요.");
    render();
  });

  // 달력
  on("#calPrev", "click", () => { shiftMonth(-1); });
  on("#calNext", "click", () => { shiftMonth(1); });
  on("[data-day]", "click", el => { calSelected = el.dataset.day; render(); });
  on("#addEvent", "click", () => {
    const title = $("#evTitle").value.trim();
    if (!title) { toast("일정 내용을 입력해 주세요."); return; }
    state.events.push({ id: uid(), date: calSelected, title, memberId: $("#evMember").value });
    markDirty(); render();
  });
  on("[data-del-event]", "click", el => {
    state.events = state.events.filter(e => e.id !== el.dataset.delEvent);
    markDirty(); render();
  });

  // 시간표
  on("[data-tt-member]", "click", el => { ttMember = el.dataset.ttMember; render(); });
  on("[data-tt-dow]", "click", el => { ttDow = Number(el.dataset.ttDow); render(); });
  on("#addTt", "click", () => {
    const title = $("#ttTitle").value.trim();
    if (!title) { toast("계획 내용을 입력해 주세요."); return; }
    state.timetable[ttMember][ttDow].push(
      { id: uid(), time: $("#ttTime").value, title });
    markDirty(); beep(880, 0.1); render();
  });
  on("[data-del-tt]", "click", el => {
    state.timetable[ttMember][ttDow] =
      state.timetable[ttMember][ttDow].filter(e => e.id !== el.dataset.delTt);
    markDirty(); render();
  });

  // 상점
  on("[data-pick]", "click", el => {
    const [itemId, kid] = el.dataset.pick.split("|");
    let picked = shopPick[itemId] || [me];
    if (picked.includes(kid)) {
      if (kid === me) { toast("구매하는 본인은 빠질 수 없어요."); return; }
      picked = picked.filter(k => k !== kid);
    } else picked = picked.concat(kid);
    shopPick[itemId] = picked;
    render();
  });
  on("[data-buy]", "click", el => buyItem(el.dataset.buy));
  on("[data-use-coupon]", "click", el => {
    const c = state.coupons.find(x => x.id === el.dataset.useCoupon);
    if (c) { c.used[me] = true; markDirty(); toast("쿠폰을 사용했어요. 즐겁게 보세요!"); render(); }
  });

  // 은행
  on("#doSave", "click", () => {
    const amount = Number($("#saveAmount").value);
    const plan = SAVING_PLANS[Number($("#savePlan").value)];
    if (!amount || amount <= 0) { toast("금액을 입력해 주세요."); return; }
    if (state.members[me].balance < amount) { toast("잔액이 부족해요."); return; }
    state.members[me].balance -= amount;
    state.savings.push({
      id: uid(), memberId: me, amount, days: plan.days, rate: plan.rate,
      start: todayStr(), status: "open"
    });
    markDirty(); confetti();
    toast(plan.days + "일 적금에 " + fmt$(amount) + " 넣었어요!");
    render();
  });
  on("[data-close-saving]", "click", el => {
    const s = state.savings.find(x => x.id === el.dataset.closeSaving);
    if (!s || s.status !== "open") return;
    const st = savingStatus(s);
    if (!st.matured && !confirm("아직 만기가 아니에요. 지금 깨면 이자는 " +
        fmt$(st.interest) + "만 받아요. 해지할까요?")) return;
    let payout = s.amount + st.interest;
    if (st.matured) {
      payout += 1; // 인내 보너스
      state.members[me].badges.push(todayStr());
      confetti();
    }
    state.members[me].balance += payout;
    s.status = "closed";
    markDirty();
    toast(fmt$(payout) + " 받았어요!" + (st.matured ? " 인내 배지도 받았어요 🏅" : ""));
    render();
  });

  // 가족
  on("[data-save-vac]", "click", el => {
    const id = el.dataset.saveVac;
    state.vacation[id] = {
      start: $("#vacStart-" + id).value, end: $("#vacEnd-" + id).value
    };
    markDirty(); toast(memberOf(id).name + " 방학·개학일을 저장했어요."); render();
  });
  on("#addGoal", "click", () => {
    const title = $("#goalTitle").value.trim();
    const target = Number($("#goalTarget").value);
    if (!title || !target) { toast("목표 이름과 금액을 입력해 주세요."); return; }
    state.goals.push({ id: uid(), title, target, contributions: {} });
    markDirty(); render();
  });
  on("[data-contrib]", "click", el => {
    const g = state.goals.find(x => x.id === el.dataset.contrib);
    const amount = Number($("#goalAmt-" + g.id).value);
    if (!amount || amount <= 0) { toast("금액을 입력해 주세요."); return; }
    if (state.members[me].balance < amount) { toast("잔액이 부족해요."); return; }
    state.members[me].balance -= amount;
    g.contributions[me] = (g.contributions[me] || 0) + amount;
    const sum = KIDS.reduce((a, k) => a + (g.contributions[k] || 0), 0);
    markDirty();
    if (sum >= g.target) { confetti(); toast("공동 목표 달성! 🎉 " + g.title); }
    else toast(fmt$(amount) + " 보탰어요!");
    render();
  });
  on("[data-del-goal]", "click", el => {
    const g = state.goals.find(x => x.id === el.dataset.delGoal);
    if (g) KIDS.forEach(k => {
      state.members[k].balance += g.contributions[k] || 0;
    });
    state.goals = state.goals.filter(x => x.id !== el.dataset.delGoal);
    markDirty(); toast("목표를 지우고 보탠 돈을 돌려줬어요."); render();
  });
  on("[data-sticker]", "click", el => {
    const emojis = ["⭐", "🌟", "💖", "🏆", "🌈", "🍀"];
    const emoji = emojis[Math.floor(Math.random() * emojis.length)];
    state.stickers.push({
      id: uid(), memberId: el.dataset.sticker, emoji, by: me, date: todayStr()
    });
    markDirty(); confetti();
    toast(memberOf(el.dataset.sticker).name + "에게 칭찬 스티커 " + emoji);
    render();
  });
  on("[data-reset-pin]", "click", el => {
    const id = el.dataset.resetPin;
    if (!confirm(memberOf(id).name + " PIN을 초기화할까요? 다음 입장 때 새로 정하게 돼요.")) return;
    state.members[id].pinHash = "";
    markDirty(); toast(memberOf(id).name + " PIN을 초기화했어요."); render();
  });
}
function shiftMonth(n) {
  const [y, mo] = calCursor.split("-").map(Number);
  const d = new Date(y, mo - 1 + n, 1);
  calCursor = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
  render();
}
function buyItem(itemId) {
  const item = SHOP.find(i => i.id === itemId);
  let owners, priceEach;
  if (item.shared) {
    owners = (shopPick[itemId] || [me]).slice();
    if (!owners.includes(me)) owners.push(me);
    priceEach = item.shared[owners.length - 1];
  } else {
    owners = [me]; priceEach = item.price;
  }
  const lacking = owners.filter(k => state.members[k].balance < priceEach);
  if (lacking.length) {
    toast(lacking.map(k => memberOf(k).name).join(", ") + " 잔액이 부족해요 (각자 " + fmt$(priceEach) + " 필요).");
    return;
  }
  owners.forEach(k => { state.members[k].balance -= priceEach; });
  state.coupons.push({
    id: uid(), itemId, title: item.title, owners,
    used: {}, date: todayStr()
  });
  markDirty(); confetti();
  toast(item.title + " 구매 완료! 쿠폰 보관함에 넣었어요.");
  render();
}

boot();
