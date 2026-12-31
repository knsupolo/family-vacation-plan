"use strict";
/* 우리 가족 방학 계획표 - 가족용 링크 버전
 * 역할: 방학 기간 일정·계획표·퀘스트·달러 관리 앱.
 * 학기 중 포함 일상 스케줄·준비물·전화/문자는 가족 대시보드 담당. */

const MEMBERS = [
  { id: "dad",  name: "아빠", tag: "대표 · 부모", face: "아", color: "#1cb0f6", parent: true },
  { id: "mom",  name: "엄마", tag: "부모",        face: "엄", color: "#ff86c8", parent: true },
  { id: "kid1", name: "하민", tag: "초등학교 6학년", face: "민", color: "#58cc02" },
  { id: "kid2", name: "하준", tag: "초등학교 4학년", face: "준", color: "#ffc800" },
  { id: "kid3", name: "하은", tag: "초등학교 1학년", face: "은", color: "#ce82ff" }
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
const AVATAR_CHARS = ["🐻","🐱","🐰","🦊","🐼","🐯","🦁","🐸","🐵","🦄",
  "🐶","🐷","🦉","🐢","🤖","🦸","🥷","🧑‍🚀","👑","⚽","🏀","🎮","🌟","🔥"];
const AVATAR_PHOTO_MAX = 120000; // dataURL 글자 수 상한(약 90KB)
function isPhotoAvatar(a) {
  return typeof a === "string" &&
    /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(a);
}
function avatarHtml(id, cls) {
  const m = memberOf(id);
  const a = (state.members[id] && state.members[id].avatar) || "";
  if (isPhotoAvatar(a))
    return `<span class="face avatar-photo ${cls||""}" style="background:${m.color}"><img src="${a}" alt="${m.name}"></span>`;
  const inner = AVATAR_CHARS.includes(a) ? a : m.face;
  return `<span class="face ${cls||""}" style="background:${m.color}">${inner}</span>`;
}
function canEditAvatar(id) { return me === id || isParent(me); }
const APP_VERSION = "v2.2";
const DEFAULT_API_URL = "https://script.google.com/macros/s/AKfycbw58P4f5eoitPux1tKymg1h38BLDtsKfUrQxwMp9MiYFbjv7noyqCQPKA5fRLN9oaxp/exec";

/* ---------------- 상태 ---------------- */
function defaultState() {
  const members = {}, vacation = {}, timetable = {};
  MEMBERS.forEach(m => {
    members[m.id] = { pinHash: "", balance: 0, badges: [], avatar: "" };
    vacation[m.id] = { start: "", end: "" };
    timetable[m.id] = { 0: [], 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };
  });
  return {
    members, vacation, timetable,
    events: [],          // {id,date,title,memberIds[],start,end,allDay,place,note,
                         //  repeat:{type,weekdays,until},exceptions[],source,gcalId}
                         //  (구버전 {memberId} 일정도 그대로 표시됨)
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
  if (typeof location === "undefined") return "";
  const q = new URLSearchParams(location.search).get("api");
  if (q) { LS.set("fvp_api", q); return q; }
  return LS.get("fvp_api") ||
    (typeof window !== "undefined" && window.APP_CONFIG && window.APP_CONFIG.apiUrl) ||
    DEFAULT_API_URL;
}
let apiUrl = getApiUrl();
let familyCode = LS.get("fvp_code") || "";
// 기본 API가 내장돼 있어 쿼리 없이도 동작. 로컬 전용은 명시적으로 골랐을 때만.
let localMode = LS.get("fvp_local") === "1" &&
  !(typeof location !== "undefined" &&
    new URLSearchParams(location.search).get("api"));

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

/* ---------------- 일정 모델 (반복 확장, 구버전 호환) ---------------- */
// 참여자: 신버전 memberIds[] / 구버전 memberId("all" 또는 멤버 id)
function eventMemberIds(ev) {
  if (Array.isArray(ev.memberIds) && ev.memberIds.length) {
    return ev.memberIds.filter(id => memberOf(id));
  }
  if (ev.memberId === "all") return MEMBERS.map(m => m.id);
  if (ev.memberId && memberOf(ev.memberId)) return [ev.memberId];
  return [];
}
function eventMemberLabel(ev) {
  const ids = eventMemberIds(ev);
  if (ids.length === MEMBERS.length) return "가족 모두";
  return ids.map(id => memberOf(id).name).join(", ") || "가족";
}
function isRecurring(ev) {
  return !!(ev.repeat && ev.repeat.type && ev.repeat.type !== "none");
}
// 반복 종료일: until 없으면 방학 종료일(가장 늦은 값), 그것도 없으면 시작+1년
function vacationCap() {
  const ends = MEMBERS.map(m => state.vacation[m.id] && state.vacation[m.id].end)
    .filter(Boolean).sort();
  return ends.length ? ends[ends.length - 1] : "";
}
function repeatUntil(ev, cap) {
  if (ev.repeat && ev.repeat.until) return ev.repeat.until;
  const c = cap !== undefined ? cap : vacationCap();
  if (c && c >= ev.date) return c;
  return addDays(ev.date, 365);
}
function eventOccursOn(ev, ds, cap) {
  if (!ev || !ev.date || ds < ev.date) return false;
  if (Array.isArray(ev.exceptions) && ev.exceptions.includes(ds)) return false;
  if (!isRecurring(ev)) return ds === ev.date;
  if (ds > repeatUntil(ev, cap)) return false;
  const type = ev.repeat.type;
  if (type === "daily") return true;
  const dow = new Date(ds + "T00:00:00").getDay();
  if (type === "weekly") {
    const days = (Array.isArray(ev.repeat.weekdays) && ev.repeat.weekdays.length)
      ? ev.repeat.weekdays
      : [new Date(ev.date + "T00:00:00").getDay()];
    return days.includes(dow);
  }
  if (type === "monthly") {
    // 시작일과 같은 날짜에 반복 (31일 시작이면 31일 없는 달은 건너뜀)
    return Number(ds.slice(8, 10)) === Number(ev.date.slice(8, 10));
  }
  return ds === ev.date;
}
// 해당 날짜에 발생하는 일정 목록 (반복 펼침, 종일 먼저·시작 시간순)
function eventsOn(ds, events, cap) {
  const list = (events || state.events)
    .filter(ev => eventOccursOn(ev, ds, cap))
    .map(ev => Object.assign({}, ev, {
      occurrenceDate: ds,
      recurring: isRecurring(ev)
    }));
  return list.sort((a, b) => {
    const aAll = a.allDay || !a.start, bAll = b.allDay || !b.start;
    if (aAll !== bAll) return aAll ? -1 : 1;
    const t = String(a.start || "").localeCompare(String(b.start || ""));
    return t !== 0 ? t : String(a.title).localeCompare(String(b.title));
  });
}
// 중복 경고용: 같은 날짜에 제목·시간이 같고 참여자가 겹치는 일정
function findDuplicateEvents(candidate, events, excludeId, cap) {
  const title = String(candidate.title || "").trim().toLowerCase();
  const candIds = eventMemberIds(candidate);
  return eventsOn(candidate.date, events, cap).filter(ev => {
    if (excludeId && ev.id === excludeId) return false;
    if (String(ev.title || "").trim().toLowerCase() !== title) return false;
    const sameTime = (!!ev.allDay || !ev.start) === (!!candidate.allDay || !candidate.start) &&
      String(ev.start || "") === String(candidate.start || "") &&
      String(ev.end || "") === String(candidate.end || "");
    if (!sameTime) return false;
    const ids = eventMemberIds(ev);
    return !candIds.length || !ids.length || candIds.some(id => ids.includes(id));
  });
}
function eventTimeLabel(ev) {
  if (ev.allDay || !ev.start) return "종일";
  return ev.end ? ev.start + "~" + ev.end : ev.start;
}
function repeatLabel(ev) {
  if (!isRecurring(ev)) return "";
  const t = ev.repeat.type;
  if (t === "daily") return "매일 반복";
  if (t === "weekly") {
    const days = (ev.repeat.weekdays || []).slice().sort()
      .map(d => DOW[d]).join("·");
    return "매주 " + (days || DOW[new Date(ev.date + "T00:00:00").getDay()]) + "요일 반복";
  }
  if (t === "monthly") return "매월 " + Number(ev.date.slice(8, 10)) + "일 반복";
  return "";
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
/* ---------------- 소리 (대시보드와 동일: WebAudio 합성) ---------------- */
let soundOn = LS.get("fvp_sound") !== "off"; // 기본 켜짐
let audioCtx = null, audioUnlocked = false;
// iOS 사파리: 첫 사용자 제스처 안에서 AudioContext를 만들고 resume +
// 무음 버퍼를 재생해야 이후 소리가 난다. pointerdown/touchstart에서 unlock.
function ensureAudio() {
  if (!soundOn) return null;
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") audioCtx.resume();
    if (!audioUnlocked) {
      const buf = audioCtx.createBuffer(1, 1, 22050);
      const src = audioCtx.createBufferSource();
      src.buffer = buf; src.connect(audioCtx.destination); src.start(0);
      audioUnlocked = true;
    }
    return audioCtx;
  } catch (e) { return null; }
}
function tone(freq, start, dur, type, vol) {
  const ctx = ensureAudio(); if (!ctx) return;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type || "sine"; o.frequency.value = freq;
  const t = ctx.currentTime + (start || 0);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol || 0.16, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(ctx.destination);
  o.start(t); o.stop(t + dur + 0.03);
}
function sndPop() { tone(620, 0, 0.1, "sine", 0.24); tone(930, 0.02, 0.09, "sine", 0.14); }
function sndClick() { tone(480, 0, 0.07, "triangle", 0.2); }
function sndSuccess() { [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.09, 0.22, "sine", 0.24)); }
function sndError() { tone(220, 0, 0.18, "sawtooth", 0.07); tone(185, 0.1, 0.22, "sawtooth", 0.07); }
function beep(freq, dur) { tone(freq || 880, 0, dur || 0.18, "sine", 0.15); }
if (typeof document !== "undefined") {
  document.addEventListener("gesturestart", e => e.preventDefault());
  document.addEventListener("dblclick", e => e.preventDefault());
  ["pointerdown", "touchstart", "click"].forEach(ev =>
    document.addEventListener(ev, () => ensureAudio(), { capture: true, passive: true }));
  document.addEventListener("pointerdown", e => {
    if (e.target.closest(".pin-pad")) return;
    const el = e.target.closest("button,.profile,.cal .day,.grade,.gcal-cal");
    if (!el || el.disabled) return;
    const r = el.getBoundingClientRect(), sp = document.createElement("span");
    const d = Math.max(r.width, r.height);
    sp.className = "ripple"; sp.style.width = sp.style.height = d + "px";
    sp.style.left = (e.clientX - r.left - d / 2) + "px";
    sp.style.top = (e.clientY - r.top - d / 2) + "px";
    el.appendChild(sp); setTimeout(() => sp.remove(), 500);
  }, true);
  document.addEventListener("click", e => {
    if (e.target.closest(".pin-pad")) return;
    const el = e.target.closest("button,.profile,.cal .day,.grade");
    if (!el || el.disabled) return;
    if (el.hasAttribute("data-check") || el.id === "soundBtn") return;
    sndPop();
  }, true);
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

/* ---------------- 부모 연락처 (이 기기 localStorage에만, 서버 전송 금지) ---------------- */
let contacts = { dad: "", mom: "" };
try { contacts = Object.assign(contacts, JSON.parse(LS.get("fvp_contacts") || "{}")); } catch (e) {}
function saveContacts() { LS.set("fvp_contacts", JSON.stringify(contacts)); }
function normalizeContact(c) {
  c = String(c || "").trim();
  if (c.indexOf("@") > 0) return c;
  return c.replace(/[^+\d]/g, "");
}
function contactLink(kind, contact, body) {
  const c = normalizeContact(contact);
  if (!c) return "";
  if (kind === "video") return "facetime://" + encodeURIComponent(c);
  if (kind === "audio") return "facetime-audio://" + encodeURIComponent(c);
  if (kind === "sms") return "sms:" + encodeURIComponent(c) +
    (body ? "?&body=" + encodeURIComponent(body) : "");
  return "";
}
function maskContact(c) {
  c = String(c || "").trim(); if (!c) return "";
  if (c.indexOf("@") > 0) { const p = c.split("@"); return (p[0].slice(0, 2) || "") + "***@" + p[1]; }
  const d = c.replace(/\D/g, "");
  return d.length > 4 ? "***-****-" + d.slice(-4) : "***";
}
function contactStripHtml() {
  const person = id => `<span class="top-contact">
      <span class="who">${memberOf(id).name}</span>
      <button class="video" data-call="video:${id}" title="${memberOf(id).name} 페이스타임 영상">📹</button>
      <button class="audio" data-call="audio:${id}" title="${memberOf(id).name} 페이스타임 음성">📞</button>
      <button class="sms" data-sms="${id}" title="${memberOf(id).name}에게 문자">💬</button></span>`;
  return `<div class="top-contacts">${person("dad")}${person("mom")}</div>`;
}
function bindContactStrip() {
  on("[data-call]", "click", el => {
    const [kind, id] = el.dataset.call.split(":");
    if (!contacts[id]) { contactGuideModal(id); return; }
    openModal({ type: "callConfirm", kind, id });
  });
  on("[data-sms]", "click", el => {
    const id = el.dataset.sms;
    if (!contacts[id]) { contactGuideModal(id); return; }
    openModal({ type: "sms", id });
  });
}
function contactGuideModal(id) {
  openModal({ type: "contactGuide", id });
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
  LS.set("fvp_dirty", "1");   // 12/29: 서버에 못 올린 채 닫혀도 다음에 열 때 올리도록 표시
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
  if (bgLoading) { clearTimeout(saveTimer); saveTimer = setTimeout(saveToServer, 800); return; }   // 최신본 확인 뒤에 저장
  saving = true;
  try {
    const r = await apiPost({
      action: "save", code: familyCode,
      baseVersion: serverVersion, state: state
    });
    if (r.ok) {
      serverVersion = r.version;
      dirty = false; LS.del("fvp_dirty");
      persistLocal();
      const now = new Date();
      setSync("ok", "서버에 저장됨 " +
        String(now.getHours()).padStart(2, "0") + ":" +
        String(now.getMinutes()).padStart(2, "0"));
    } else if (r.error === "conflict") {
      serverVersion = r.version;
      if (r.state) state = normalizeState(r.state);
      dirty = false; LS.del("fvp_dirty");
      persistLocal();
      setSync("bad", "다른 가족이 먼저 저장해서 최신 기록을 불러왔어요");
      toast("다른 가족이 먼저 저장했어요. 최신 기록을 불러왔으니 방금 변경은 다시 해주세요.");
      render();
    } else if (r.error === "bad_code") {
      setSync("bad", "입장이 끝나 서버 저장 실패 — 비밀번호로 다시 들어와 주세요");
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
if (typeof window !== "undefined") {
  window.addEventListener("online", () => { if (dirty) saveToServer(); });
}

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

let bgLoading = false;
async function boot() {
  render();
  // 12/29 빠르게 열기: 가족 코드와 지난 기록이 이 기기에 있으면 서버를 기다리지 않고 바로 열고,
  // 뒤에서 최신본을 받아요 (status·load 왕복 2번 기다림 → 0번). 최신본 받기 전에 바꾼 건 확인 뒤 저장.
  if (!localMode && apiUrl && familyCode && LS.get("fvp_state")) {
    try { state = normalizeState(JSON.parse(LS.get("fvp_state"))); } catch (e) {}
    serverVersion = Number(LS.get("fvp_version") || 0);
    dirty = LS.get("fvp_dirty") === "1";
    bgLoading = true;
    setSync("idle", "최신 기록 확인 중…");
    bootStage = "profiles"; render();
    apiPost({ action: "load", code: familyCode }).then(r => {
      bgLoading = false;
      if (r.ok) {
        if (r.version !== serverVersion) {
          if (dirty) toast("다른 가족이 바꾼 최신 기록을 받았어요. 방금 바꾼 건 다시 해주세요.");
          state = normalizeState(r.state); serverVersion = r.version; dirty = false; LS.del("fvp_dirty"); persistLocal(); render();
        }
        setSync("ok", "서버와 연결됨 · 최신 기록");
        if (dirty) saveToServer();
      } else if (r.error === "bad_code") {
        LS.del("fvp_code"); familyCode = "";
        bootError = "다시 들어와 주세요. 가족 앱과 같은 비밀번호를 넣어 주세요.";
        bootStage = "enterCode"; modal = { type: "code", mode: "enter" }; render();
      } else setSync("bad", "최신 기록을 못 받았어요 — 이 기기의 마지막 기록으로 열었어요");
    }).catch(() => { bgLoading = false; setSync("bad", "서버 연결 실패 — 이 기기의 마지막 기록으로 열었어요"); });
    return;
  }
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
    if (!st.initialized) { bootStage = "initCode"; modal = { type: "code", mode: "init" }; render(); return; }
    if (!familyCode && await trySilentVac()) { await loadFromServer(); return; }   // 12-31 다른 가족 앱에 들어와 있으면 비밀번호 없이
    if (!familyCode) { bootStage = "enterCode"; modal = { type: "code", mode: "enter" }; render(); return; }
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
// 12-31 이 기기에서 다른 가족 앱에 들어와 있으면 비밀번호 없이 입장권 받기
async function trySilentVac() {
  try {
    if (!window.FamSSO || apiUrl !== DEFAULT_API_URL) return false;
    const t = await FamSSO.silent("vac");
    if (!t || !t.vac) return false;
    const r = await apiPost({ action: "ssoLogin", ticket: t.vac });
    if (!r || !r.ok || !r.code) return false;
    familyCode = r.code; LS.set("fvp_code", r.code);
    return true;
  } catch (e) { return false; }
}
async function loadFromServer() {
  const r = await apiPost({ action: "load", code: familyCode });
  if (r.ok) {
    serverVersion = r.version;
    state = normalizeState(r.state);
    dirty = false; LS.del("fvp_dirty");
    persistLocal();
    setSync("ok", "서버와 연결됨 · 최신 기록 불러옴");
    bootStage = "profiles"; render();
  } else if (r.error === "bad_code") {
    LS.del("fvp_code"); familyCode = "";
    bootError = "다시 들어와 주세요. 가족 앱과 같은 비밀번호를 넣어 주세요.";
    bootStage = "enterCode"; modal = { type: "code", mode: "enter" }; render();
  } else {
    bootError = "기록을 불러오지 못했어요.";
    bootStage = "enterCode"; modal = { type: "code", mode: "enter" }; render();
  }
}

function shareUrl() {
  const base = location.origin + location.pathname;
  // 기본 API 내장이라 평소엔 쿼리 없는 깨끗한 링크. 다른 서버일 때만 ?api= 붙임
  return apiUrl && apiUrl !== DEFAULT_API_URL
    ? base + "?api=" + encodeURIComponent(apiUrl) : base;
}
async function shareApp() {
  const url = shareUrl();
  const text = "우리 가족 방학 계획표예요. 링크를 열고 가족 앱과 같은 비밀번호를 넣은 뒤 자기 프로필로 들어가세요.";
  if (navigator.share) {
    try { await navigator.share({ title: "우리 가족 방학 계획표", text, url }); return; }
    catch (e) { if (e && e.name === "AbortError") return; }
  }
  try {
    await navigator.clipboard.writeText(text + "\n" + url);
    toast("공유 링크를 복사했어요. 카톡 등에 붙여넣어 보내세요.");
  } catch (e) {
    openModal({ type: "share", url });
  }
}

/* ---------------- 모달 (중앙 팝업) ----------------
 * 모든 폼/패널은 하단 펼침이 아니라 중앙 모달로 띄운다.
 * modal = {type, ...} 상태로 두고 render()가 함께 그린다. */
let modal = null;
function openModal(m) { modal = m; render(); }
function closeModal() { modal = null; render(); }
function confirmModal(message, onOk, okLabel, onCancel) {
  modal = { type: "confirm", message, onOk, onCancel, okLabel: okLabel || "확인" };
  render();
}
function modalHtml() {
  if (!modal) return "";
  let inner = "", pinMode = false;
  if (modal.type === "pin") { inner = pinModalHtml(); pinMode = true; }
  else if (modal.type === "code") inner = codeModalHtml();
  else if (modal.type === "confirm") inner = `
    <h2>확인해 주세요</h2>
    <p class="modal-msg">${esc(modal.message).replace(/\n/g, "<br>")}</p>
    <button class="btn" id="modalOk">${esc(modal.okLabel)}</button>
    <button class="btn ghost" id="modalCancel">취소</button>`;
  else if (modal.type === "share") inner = `
    <h2>📤 공유 링크</h2>
    <p class="muted">아래 링크를 복사해서 가족에게 보내세요. 비밀번호는 가족 앱과 같아요.</p>
    <input id="shareLinkInput" readonly value="${esc(modal.url)}" autocomplete="off">
    <button class="btn ghost" id="modalCancel">닫기</button>`;
  else if (modal.type === "eval") inner = evalModalHtml();
  else if (modal.type === "evForm") inner = evFormHtml();
  else if (modal.type === "evScope") inner = scopePanelHtml();
  else if (modal.type === "gcal") inner = gcalPanelHtml();
  else if (modal.type === "buy") inner = buyModalHtml();
  else if (modal.type === "bankSave") inner = bankSaveModalHtml();
  else if (modal.type === "ttAdd") inner = ttAddModalHtml();
  else if (modal.type === "vacEdit") inner = vacEditModalHtml();
  else if (modal.type === "goalAdd") inner = goalAddModalHtml();
  else if (modal.type === "contrib") inner = contribModalHtml();
  else if (modal.type === "settings") inner = settingsModalHtml();
  else if (modal.type === "parentPick") inner = parentPickHtml();
  else if (modal.type === "avatarEdit") inner = avatarEditModalHtml();
  else if (modal.type === "dayEvents") inner = dayEventsModalHtml();
  else if (modal.type === "callConfirm") inner = `
    <div class="pin-head">${avatarHtml(modal.id)}
    <h2>${memberOf(modal.id).name}에게 ${modal.kind === "video" ? "영상통화" : "음성통화"} 걸까요?</h2>
    <p class="muted">페이스타임 앱이 열려요. 끝나면 홈 화면에서 방학 계획표로 돌아와요.</p></div>
    <button class="btn big" id="callGo">📞 걸기</button>
    <button class="btn ghost" id="modalCancel">아니요</button>`;
  else if (modal.type === "sms") inner = `
    <div class="pin-head">${avatarHtml(modal.id)}
    <h2>💬 ${memberOf(modal.id).name}에게 문자</h2></div>
    <div class="quick-phrases">${[memberOf(modal.id).name + ", 전화해줘요", memberOf(modal.id).name + ", 언제 와요?", "집에 잘 있어요 😊", "궁금한 게 있어요"]
      .map(t => `<button data-phrase="${esc(t)}">${esc(t)}</button>`).join("")}</div>
    <textarea id="smsText" rows="3" placeholder="보낼 말을 적어보세요 ✏️"></textarea>
    <p class="muted">전송을 누르면 메시지 앱이 열려요. 거기서 한 번 더 전송을 눌러주세요.</p>
    <button class="btn big" id="smsGo">💬 메시지 앱으로 보내기</button>
    <button class="btn ghost" id="modalCancel">닫기</button>`;
  else if (modal.type === "contactGuide") inner = `
    <h2>📞 연락처가 아직 없어요</h2>
    <p class="muted">${memberOf(modal.id).name} 연락처는 부모가 이 기기에서 한 번 입력해야 해요.
      부모모드로 들어가 ⚙️ 설정에서 아빠·엄마 연락처를 넣어 주세요.
      연락처는 이 기기에만 저장돼요.</p>
    ${isParent(me) ? `<button class="btn big" id="guideSettings">⚙️ 설정에서 입력하기</button>` : ""}
    <button class="btn ghost" id="modalCancel">닫기</button>`;
  return `<div class="modal-back${pinMode ? " pin-mode" : ""}" id="modalBack">
    <div class="modal" role="dialog" aria-modal="true">${inner}</div></div>`;
}
function bindModal() {
  const back = $("#modalBack");
  if (!back) { document.body.classList.remove("modal-open"); return; }
  document.body.classList.add("modal-open");
  back.addEventListener("click", e => {
    if (e.target.id !== "modalBack") return;
    if (modal && (modal.type === "pin" || modal.type === "code")) return; // 인증은 취소 버튼으로만
    cancelModal();
  });
  ["gesturestart", "gesturechange", "dblclick"].forEach(ev =>
    back.addEventListener(ev, e => e.preventDefault()));
  on("#modalCancel", "click", cancelModal);
  on("#modalOk", "click", () => {
    const fn = modal && modal.onOk; modal = null;
    if (fn) fn(); else render();
  });
  bindPinPad();
  bindCodeModal();
  bindEvalModal();
  bindFormModals();
}
function cancelModal() {
  if (!modal) return;
  if (modal.type === "confirm" && modal.onCancel) { const fn = modal.onCancel; modal = null; fn(); return; }
  if (modal.type === "evForm") evForm = null;
  if (modal.type === "evScope") evScope = null;
  if (modal.type === "gcal") gcal.open = false;
  if (modal.type === "pin") pinTarget = null;
  modal = null;
  render();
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
  const mr = $("#modalRoot");
  if (mr) mr.innerHTML = modalHtml();
  bind();
  bindModal();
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
  <p class="muted">이 기기에서만 쓰면 가족 폰과 동기화되지 않아요.</p>
  <div class="version">${APP_VERSION}</div>`;
}
function viewInitCode() {
  return `
  <div class="hero">
    <h1>🌴 우리 가족 방학 계획표</h1>
    <p class="sub">처음 한 번, 아빠가 비밀번호를 정해 주세요.</p>
    <button class="btn big" id="openCodeModal">비밀번호 정하기</button>
    <div class="version">${APP_VERSION}</div>
  </div>`;
}
function viewEnterCode() {
  return `
  <div class="hero">
    <h1>🌴 우리 가족 방학 계획표</h1>
    <p class="sub">가족 앱과 같은 비밀번호를 넣으면 들어갈 수 있어요.</p>
    <button class="btn big" id="openCodeModal">비밀번호 넣기</button>
    <div class="version">${APP_VERSION}</div>
  </div>`;
}
// 가족 코드: type=password를 쓰지 않아 브라우저 '암호 저장?' 프롬프트가 안 뜸.
// CSS -webkit-text-security로 가려서 표시만 비밀번호처럼.
function codeModalHtml() {
  const init = modal.mode === "init";
  return `
  <h2>${init ? "비밀번호 정하기" : "비밀번호"}</h2>
  <p class="muted">${init
    ? "가족은 이 코드를 입력해야 들어올 수 있어요. 코드는 서버에 해시로만 저장돼요."
    : "가족 앱과 같은 비밀번호예요. 한 번 넣으면 이 기기에서 계속 열려요. 비밀번호는 논술홈런·공부방 어른 메뉴에서 바꿔요."}</p>
  ${bootError ? `<div class="notice red">${esc(bootError)}</div>` : ""}
  <label>${init ? "가족 코드 (4자 이상)" : "비밀번호"}</label>
  <input id="code1" class="masked-input" type="text" autocomplete="off"
    autocapitalize="none" autocorrect="off" spellcheck="false"
    name="fvp-family-code" data-lpignore="true" placeholder="${init ? "예: 우리집2026" : ""}">
  ${init ? `<label>한 번 더 입력</label>
  <input id="code2" class="masked-input" type="text" autocomplete="off"
    autocapitalize="none" autocorrect="off" spellcheck="false"
    name="fvp-family-code-2" data-lpignore="true">` : ""}
  <button class="btn big" id="${init ? "doInit" : "doEnterCode"}">${init ? "가족 코드 정하고 시작하기" : "들어가기"}</button>
  <button class="btn ghost" id="modalCancel">닫기</button>`;
}
const DASHBOARD_URL = "https://knsupolo.github.io/family-dashboard/";
function roleBannerHtml() {
  return `<div class="role-banner">
    <div class="role-title">🌴 방학 일정 관리</div>
    <div class="role-desc">이 앱은 방학 기간 일정·계획표·퀘스트·달러용이에요.
      학기 중 일상 스케줄·준비물·엄마아빠 전화/문자는 가족 대시보드에서 해요.</div>
    <a class="btn ghost small" href="${DASHBOARD_URL}" target="_blank" rel="noopener">🏠 가족 대시보드 열기</a>
  </div>`;
}
function viewProfiles() {
  const cards = KIDS.map(id => { const m = memberOf(id); return `
    <div class="profile kid" data-profile="${m.id}">
      ${avatarHtml(m.id)}
      <div class="name">${m.name}</div>
      <div class="tag">${m.tag}</div>
      <div class="tag">💵 ${fmt$(state.members[m.id].balance)}</div>
      <div class="tag dday">${ddayText(m.id)}</div>
    </div>`; }).join("");
  return `
  <div class="profiles-wrap">
    <div class="profiles-top">
      <div>
        <h1>🌴 우리 가족 방학 계획표</h1>
        <p class="sub">누구세요? 자기 이름을 눌러 주세요.</p>
      </div>
      <div class="profiles-top-btns">
        ${syncHtml()}
        <button class="btn purple small" id="parentModeBtn">🔐 부모모드</button>
        <button class="btn ghost small" id="shareBtn">📤 공유</button>
      </div>
    </div>
    ${roleBannerHtml()}
    <div class="profiles kids">${cards}</div>
    <p class="muted center">링크를 받은 가족은 자기 폰에서 각자 일정을 입력할 수 있어요.
      (비밀번호는 가족 앱과 같아요) · ${APP_VERSION}</p>
  </div>`;
}
function parentPickHtml() {
  return `<h2>🔐 부모모드</h2>
    <p class="muted">누구로 들어갈까요?</p>
    <div class="parent-pick">${["dad", "mom"].map(id => { const m = memberOf(id); return `
      <div class="profile" data-profile="${m.id}">
        ${avatarHtml(m.id)}
        <div class="name">${m.name}</div>
        <div class="tag">${m.tag}</div>
        <div class="tag dday">${ddayText(m.id)}</div>
      </div>`; }).join("")}</div>
    <button class="btn ghost" id="modalCancel">취소</button>`;
}
let pinTarget = null;
let pinEntry = "";      // 키패드로 누른 숫자 (input 없음 → 암호 저장 프롬프트 없음)
let pinFirst = null;    // PIN 새로 정할 때 첫 입력 보관
function openPinModal(id) {
  pinTarget = id; pinEntry = ""; pinFirst = null;
  modal = { type: "pin" };
  render();
}
function pinModalHtml() {
  const m = memberOf(pinTarget);
  const hasPin = !!state.members[pinTarget].pinHash;
  const dots = pinEntry.length
    ? Array.from({ length: pinEntry.length }, () =>
        `<span class="pin-dot filled"></span>`).join("")
    : `<span class="pin-dot placeholder"></span>`;
  const keys = ["1","2","3","4","5","6","7","8","9","C","0","⌫"];
  return `
  <div class="pin-head">
    ${avatarHtml(pinTarget)}
    <h2>${m.name} ${hasPin ? "PIN 입력" : (pinFirst === null ? "PIN 정하기" : "PIN 한 번 더")}</h2>
    <p class="muted">${hasPin
      ? "PIN을 눌러 주세요."
      : pinFirst === null
        ? "처음이라 새 PIN을 정해요. 4자리 이상 눌러 주세요."
        : "같은 PIN을 한 번 더 눌러 주세요."}</p>
  </div>
  <div class="pin-dots">${dots}</div>
  <div class="pin-pad">
    ${keys.map(k => `<button type="button" data-pin-key="${k}">${k}</button>`).join("")}
    <button type="button" class="ok wide" id="doPin" ${pinEntry.length < 4 ? "disabled" : ""}>
      ${hasPin ? "들어가기" : (pinFirst === null ? "다음" : "PIN 정하고 들어가기")}</button>
  </div>
  <button class="btn ghost" id="modalCancel">취소</button>`;
}
function bindPinPad() {
  if (!modal || modal.type !== "pin") return;
  document.querySelectorAll("[data-pin-key]").forEach(el =>
    el.addEventListener("click", () => {
      const k = el.dataset.pinKey;
      sndClick();
      if (k === "C") pinEntry = "";
      else if (k === "⌫") pinEntry = pinEntry.slice(0, -1);
      else if (pinEntry.length < 6) pinEntry += k;
      render();
    }));
  on("#doPin", "click", submitPin);
}
async function submitPin() {
  const pin = pinEntry;
  if (!/^\d{4,6}$/.test(pin)) { toast("PIN을 4자리 이상 눌러 주세요."); return; }
  const hasPin = !!state.members[pinTarget].pinHash;
  if (!hasPin && pinFirst === null) {
    pinFirst = pin; pinEntry = ""; render(); return;
  }
  if (!hasPin && pin !== pinFirst) {
    pinFirst = null; pinEntry = "";
    toast("두 번 누른 PIN이 달라요. 처음부터 다시 정해 주세요.");
    sndError(); render(); return;
  }
  const hash = await sha256(pinTarget + ":" + pin);
  if (!hasPin) {
    state.members[pinTarget].pinHash = hash;
    markDirty();
    toast(memberOf(pinTarget).name + " PIN을 정했어요.");
  } else if (state.members[pinTarget].pinHash !== hash) {
    pinEntry = "";
    toast("PIN이 맞지 않아요.");
    sndError(); render(); return;
  }
  me = pinTarget; pinTarget = null; pinEntry = ""; pinFirst = null; tab = "today";
  modal = null;
  sndSuccess();
  bootStage = "app"; render();
  startGcalAutoSync();
}

function avatarEditModalHtml() {
  const id = modal.memberId, m = memberOf(id);
  const cur = state.members[id].avatar || "";
  return `<h2>🎨 ${m.name} 프로필 수정</h2>
    <div class="avatar-preview">${avatarHtml(id, "big")}<div class="name">${m.name}</div></div>
    <label>캐릭터 고르기</label>
    <div class="avatar-grid">${AVATAR_CHARS.map(c =>
      `<button class="avatar-pick ${cur === c ? "on" : ""}" data-avatar-char="${c}">${c}</button>`).join("")}</div>
    <label>사진 등록하기</label>
    <p class="muted">사진을 고르면 작게 줄여서 저장해요. 모든 기기에서 같은 프로필이 보여요.</p>
    <label class="btn blue" for="avatarPhoto">📷 사진 고르기</label>
    <input type="file" id="avatarPhoto" accept="image/*" hidden>
    ${cur ? `<button class="btn ghost" id="avatarClear">기본으로 되돌리기</button>` : ""}
    <button class="btn ghost" id="modalCancel">닫기</button>`;
}
function setAvatar(id, avatar) {
  if (!canEditAvatar(id)) { toast("본인이나 부모만 프로필을 바꿀 수 있어요."); return; }
  state.members[id].avatar = avatar;
  markDirty(); sndSuccess();
  toast(memberOf(id).name + " 프로필을 바꿨어요.");
  render();
}
function handleAvatarPhoto(id, file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      const make = (size, q) => {
        const cv = document.createElement("canvas");
        cv.width = size; cv.height = size;
        const ctx = cv.getContext("2d");
        const side = Math.min(img.width, img.height);
        ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2,
          side, side, 0, 0, size, size);
        return cv.toDataURL("image/jpeg", q);
      };
      let url = make(256, 0.82);
      if (url.length > AVATAR_PHOTO_MAX) url = make(192, 0.72);
      if (url.length > AVATAR_PHOTO_MAX) url = make(128, 0.65);
      if (url.length > AVATAR_PHOTO_MAX) {
        toast("사진이 너무 커요. 다른 사진을 골라 주세요."); sndError(); return;
      }
      setAvatar(id, url);
    };
    img.onerror = () => { toast("사진을 읽지 못했어요."); sndError(); };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
}

/* ---------------- 앱 화면 ---------------- */
let tabsHidden = LS.get("fvp_tabs_hidden") === "1";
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
  <header class="topbar">
    <button class="face-btn" id="myAvatarBtn" title="프로필 수정">${avatarHtml(me)}</button>
    <div class="who">${m.name} <span class="muted tag-hide">${m.tag}</span>
      <span class="version-inline">${APP_VERSION}</span></div>
    ${contactStripHtml()}
    ${syncHtml()}
    ${KIDS.includes(me) ? `<div class="balance">💵 ${fmt$(state.members[me].balance)}</div>` : ""}
    <button class="icon-btn" id="soundBtn" title="소리 켜기/끄기">${soundOn ? "🔊" : "🔇"}</button>
    <a class="icon-btn" href="${DASHBOARD_URL}" target="_blank" rel="noopener" title="가족 대시보드">🏠</a>
    <button class="btn ghost small" id="logout">프로필 바꾸기</button>
  </header>
  <div class="role-strip">🌴 <strong>방학 일정 관리</strong>
    <span class="role-strip-desc">방학 기간 일정·계획표·퀘스트·달러용 · 일상 스케줄·준비물·전화/문자는 가족 대시보드</span>
  </div>
  <main class="view-wrap view-${tab}">${body}</main>
  <nav class="tabs ${tabsHidden ? "hidden" : ""}">
    <button id="tabsToggle" title="메뉴 숨기기/보이기">${tabsHidden ? "⌃" : "⌄"}</button>
    ${tabs.map(t =>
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

/* ---------------- 오늘 / 평가 ---------------- */
function questCardHtml(kid, today, dow) {
  const entries = (state.timetable[kid][dow] || []).slice()
    .sort((a, b) => a.time.localeCompare(b.time));
  const done = entries.filter(e => state.checks[today + "|" + kid + "|" + e.id]).length;
  let html = `<div class="card quest-card"><h3>
    <span class="dot" style="background:${memberOf(kid).color}"></span>
    ${memberOf(kid).name}의 오늘 퀘스트 <span class="muted">${done}/${entries.length}</span></h3>`;
  if (!entries.length) {
    html += `<p class="muted">오늘 시간표가 비어 있어요. 시간표 탭에서 계획을 넣어 보세요.</p>`;
  }
  html += `<div class="scroll-list">`;
  entries.forEach(e => {
    const key = today + "|" + kid + "|" + e.id;
    const isDone = !!state.checks[key];
    html += `<div class="item">
      <button class="check ${isDone ? "done" : ""}" data-check="${esc(key)}">${isDone ? "✓" : ""}</button>
      <div class="grow"><div class="title">${esc(e.title)}</div>
      <div class="meta">${esc(e.time)}부터 30분</div></div></div>`;
  });
  html += `</div>`;
  if (entries.length) {
    html += `<div class="progress"><div style="width:${done / entries.length * 100}%"></div></div>`;
  }
  return html + `</div>`;
}
function viewToday() {
  const today = todayStr();
  const dow = new Date().getDay();
  const dateLabel = today.slice(5).replace("-", "월 ") + "일 (" + DOW[dow] + ")";
  const questKids = KIDS.includes(me) ? [me] : KIDS;
  let side = "";
  if (isParent(me)) {
    side += `<div class="card"><h3>⭐ 오늘 하루 평가하기 (부모)</h3>
      <p class="muted">${me === "dad"
        ? "아빠 평가는 기준 금액 그대로 지급돼요."
        : "엄마 평가는 아빠 기준의 절반이 지급돼요."}</p>`;
    KIDS.forEach(kid => {
      const ev = state.evaluations[evalDate + "|" + kid];
      const g = ev && GRADES.find(x => x.id === ev.grade);
      side += `<div class="item">
        <span class="dot" style="background:${memberOf(kid).color}"></span>
        <div class="grow"><div class="title">${memberOf(kid).name}</div>
        <div class="meta">${ev
          ? esc(g.label) + " · " + memberOf(ev.by).name + " 평가 · " + fmt$(ev.dollars) + " 지급"
          : "아직 평가 전"}</div></div>
        <button class="btn small ${ev ? "ghost" : ""}" data-open-eval="${kid}">${ev ? "다시 평가" : "평가하기"}</button>
      </div>`;
    });
    side += `</div>`;
  } else {
    const ev = state.evaluations[today + "|" + me];
    side += `<div class="card"><h3>⭐ 오늘의 평가</h3><p class="muted">${
      ev ? memberOf(ev.by).name + "가 '" + GRADES.find(g => g.id === ev.grade).label +
           "'로 평가해서 " + fmt$(ev.dollars) + " 받았어요 💵"
         : "아직 평가 전이에요. 퀘스트를 열심히 해 보세요!"}</p></div>`;
  }
  const todays = eventsOn(today);
  side += `<div class="card grow-card"><h3>🌴 오늘 방학 일정</h3>
    <div class="scroll-list">${todays.length
      ? todays.map(e => eventCardHtml(e, false)).join("")
      : `<p class="muted">오늘 일정이 없어요.</p>`}</div></div>`;
  return `<h2 class="view-title">오늘 ${dateLabel}</h2>
  <div class="layout-today">
    <div class="quests-col">${questKids.map(k => questCardHtml(k, today, dow)).join("")}</div>
    <div class="side-col">${side}</div>
  </div>`;
}
const GRADE_COLORS = { best: "#58cc02", good: "#1cb0f6", ok: "#ffc800",
                       bad: "#ff9600", worst: "#ff4b4b", none: "#afafaf" };
function evalModalHtml() {
  const kid = modal.kid;
  const ev = state.evaluations[evalDate + "|" + kid];
  return `
  <h2>⭐ ${memberOf(kid).name} 평가하기</h2>
  <label>평가 날짜</label>
  <input type="date" id="evalDate" value="${evalDate}">
  <p class="muted">${me === "dad" ? "아빠 기준 금액 그대로" : "엄마 평가는 절반"} 지급돼요.
    ${ev ? "이미 평가한 날이라 다시 누르면 차액만 조정돼요." : ""}</p>
  <div class="grade-btns">${GRADES.map(g => {
    const dollars = me === "dad" ? g.dollars : g.dollars / 2;
    return `<button class="grade-btn ${ev && ev.grade === g.id ? "on" : ""}"
      style="background:${GRADE_COLORS[g.id]}" data-eval="${kid}|${g.id}">
      ${g.label}<small>${fmt$(dollars)}</small></button>`;
  }).join("")}</div>
  <button class="btn ghost" id="modalCancel">닫기</button>`;
}
function bindEvalModal() {
  if (!modal || modal.type !== "eval") return;
  const d = $("#evalDate");
  if (d) d.addEventListener("change", () => {
    evalDate = d.value || todayStr(); render();
  });
  on("[data-eval]", "click", el => {
    const [kid, gradeId] = el.dataset.eval.split("|");
    const grade = GRADES.find(g => g.id === gradeId);
    const dollars = me === "dad" ? grade.dollars : grade.dollars / 2;
    const key = evalDate + "|" + kid;
    const prev = state.evaluations[key];
    if (prev) state.members[kid].balance -= prev.dollars;
    state.members[kid].balance += dollars;
    state.evaluations[key] = { grade: gradeId, by: me, dollars };
    markDirty(); confetti();
    toast(memberOf(kid).name + " " + grade.label + "! " + fmt$(dollars) + " 지급했어요.");
    modal = null;
    render();
  });
}


/* ---------------- 달력 / 일정 등록 ---------------- */
let evForm = null;
let evScope = null;
let gcal = { open: false, loading: false, calendars: null, checked: {},
             from: "", to: "", msg: "", preview: null, picked: {}, truncated: false };
/* 구글캘린더 참여자 자동 구분 (대시보드와 동일 규칙, kid3=하은) */
const GCAL_FAMILY_ALL = ["dad", "mom", "kid1", "kid2", "kid3"];
const GCAL_FAMILY_BIRTHDAY_RE = /하민|하준|하은|와이프|엄마|아빠|박운용|아버지|어머니|동생|장모|장인|첫째|둘째|셋째/;
function gcalIsExcluded(title) {
  const t = String(title || "").replace(/\s+/g, "");
  return /생일/.test(t) && !GCAL_FAMILY_BIRTHDAY_RE.test(t);
}
function gcalAutoMembers(title) {
  const t = String(title || "").replace(/\s+/g, "");
  if (/배드민턴/.test(t)) return ["kid1", "kid3"];       // 하민+하은
  if (/박지성|축구/.test(t)) return ["kid2"];            // 하준
  if (/야구/.test(t)) return ["kid1"];                   // 하민
  if (/겨울방학|여름방학|방학|소노벨|비발디|가족여행|가족행사|가족모임|여행|숙박|캠핑|캠팟|바베큐/.test(t))
    return GCAL_FAMILY_ALL.slice();
  if (/카니발|미쉐린|타이어/.test(t)) return ["dad"];
  const ids = [];
  if (/하민|첫째/.test(t)) ids.push("kid1");
  if (/하준|둘째/.test(t)) ids.push("kid2");
  if (/하은|셋째/.test(t)) ids.push("kid3");
  if (/생일/.test(t)) {
    if (/와이프|엄마/.test(t)) return ["mom"];
    if (/아빠|박운용/.test(t)) return ["dad"];
    if (ids.length) return ids;
    return GCAL_FAMILY_ALL.slice();
  }
  if (ids.length) return ids;
  if (/엄마/.test(t) && !/아빠/.test(t)) return ["mom"];
  if (/아빠/.test(t) && !/엄마/.test(t)) return ["dad"];
  return GCAL_FAMILY_ALL.slice();
}
function gcalKey(ev) { return (ev.gcalId || "") + "|" + ev.date; }
function gcalIsDuplicate(ev) {
  if (state.events.some(e => e.gcalId && gcalKey(e) === gcalKey(ev))) return true;
  const norm = t => String(t || "").replace(/\s+/g, "").toLowerCase();
  return state.events.some(e => e.source !== "gcal" && !isRecurring(e) &&
    e.date === ev.date && norm(e.title) === norm(ev.title) &&
    (e.start || "") === (ev.start || ""));
}
function gcalWhoLabel(title) {
  const ids = gcalAutoMembers(title);
  if (ids.length >= MEMBERS.length) return "🏠 가족 모두";
  return ids.map(id => memberOf(id).name).join("·");
}
function gcalToEvent(ev) {
  return {
    id: uid(), date: ev.date, title: ev.title || "(제목 없음)",
    memberIds: gcalAutoMembers(ev.title),
    start: ev.start || "", end: ev.end || "", allDay: !!ev.allDay,
    place: ev.place || "", note: ev.note || "",
    repeat: { type: "none", weekdays: [], until: "" },
    exceptions: [], source: "gcal", gcalId: ev.gcalId,
    calendarId: ev.calendarId || "", calendarName: ev.calendarName || "",
    memberManual: false
  };
}
function canEditEvent(ev) {
  return isParent(me) || eventMemberIds(ev).includes(me) || ev.memberId === me;
}
function memberDotsHtml(ev) {
  return `<span class="member-dots">` + eventMemberIds(ev).map(id =>
    `<span class="dot" style="background:${memberOf(id).color}"></span>`).join("") + `</span>`;
}
function eventCardHtml(e, withActions) {
  const meta = [eventMemberLabel(e), e.place ? "📍 " + e.place : "",
    repeatLabel(e), e.source === "gcal" ? "구글캘린더" : ""]
    .filter(Boolean).join(" · ");
  return `<div class="event-card">
    <div class="time">${esc(eventTimeLabel(e))}</div>
    <div class="grow">
      <div class="title">${memberDotsHtml(e)}${esc(e.title)}
        ${e.recurring ? `<span class="badge blue">반복</span>` : ""}
        ${e.source === "gcal" ? `<span class="badge green">G</span>` : ""}</div>
      <div class="meta">${esc(meta)}</div>
      ${e.note ? `<div class="meta">${esc(e.note)}</div>` : ""}
    </div>
    ${withActions && canEditEvent(e) ? `<div class="actions">
      <button class="btn ghost small" data-edit-event="${e.id}|${e.occurrenceDate}">수정</button>
      <button class="btn ghost small" data-copy-event="${e.id}|${e.occurrenceDate}">복제</button>
      <button class="btn ghost red small" data-del-event="${e.id}|${e.occurrenceDate}">삭제</button>
    </div>` : ""}
  </div>`;
}
function blankEvForm(date) {
  return { id: null, editMode: null, occurrenceDate: date, title: "", date,
    memberIds: [me], start: "", end: "", allDay: true, place: "", note: "",
    repeatType: "none", weekdays: [new Date(date + "T00:00:00").getDay()],
    until: "" };
}
function evFormFromEvent(ev, occurrenceDate, opts) {
  opts = opts || {};
  return {
    id: opts.asNew ? null : ev.id,
    editMode: opts.editMode || null,
    occurrenceDate,
    title: ev.title || "",
    date: opts.asNew || opts.editMode === "single" ? occurrenceDate : ev.date,
    memberIds: eventMemberIds(ev).length ? eventMemberIds(ev) : [me],
    start: ev.start || "", end: ev.end || "",
    allDay: !!ev.allDay || !ev.start,
    place: ev.place || "", note: ev.note || "",
    repeatType: opts.asNew || opts.editMode === "single"
      ? "none" : ((ev.repeat && ev.repeat.type) || "none"),
    weekdays: (ev.repeat && Array.isArray(ev.repeat.weekdays) && ev.repeat.weekdays.length)
      ? ev.repeat.weekdays.slice()
      : [new Date(ev.date + "T00:00:00").getDay()],
    until: (ev.repeat && ev.repeat.until) || ""
  };
}
function evFormHtml() {
  const f = evForm;
  if (!f) return "";
  const heading = f.id
    ? (f.editMode === "single" ? "이 일정만 수정" : "일정 수정")
    : "새 일정 등록";
  return `<h2>📅 ${heading}</h2>
    <label>제목</label>
    <input id="evfTitle" placeholder="예: 스키장 가기, 학원 보강" value="${esc(f.title)}" autocomplete="off">
    <label>참여자 (여러 명 선택 가능)</label>
    <div class="chips">
      <button class="chip ${f.memberIds.length === MEMBERS.length ? "on" : ""}" data-evf-all>가족 전원</button>
      ${MEMBERS.map(m => `<button class="chip ${f.memberIds.includes(m.id) ? "on" : ""}"
        data-evf-member="${m.id}">${m.name}</button>`).join("")}
    </div>
    <div class="row">
      <div><label>날짜</label><input type="date" id="evfDate" value="${f.date}"></div>
      <div><label>시간</label>
        <div class="chips"><button class="chip ${f.allDay ? "on" : ""}" data-evf-allday>종일</button></div>
      </div>
    </div>
    ${f.allDay ? "" : `<div class="row">
      <input type="time" id="evfStart" value="${f.start}">
      <span class="tilde">~</span>
      <input type="time" id="evfEnd" value="${f.end}">
    </div>`}
    <div class="row">
      <div><label>장소</label>
        <input id="evfPlace" placeholder="예: 비발디파크" value="${esc(f.place)}" autocomplete="off"></div>
      <div><label>반복</label>
        <select id="evfRepeat">
          <option value="none" ${f.repeatType === "none" ? "selected" : ""}>반복 없음</option>
          <option value="daily" ${f.repeatType === "daily" ? "selected" : ""}>매일</option>
          <option value="weekly" ${f.repeatType === "weekly" ? "selected" : ""}>매주 (요일 선택)</option>
          <option value="monthly" ${f.repeatType === "monthly" ? "selected" : ""}>매월 같은 날짜</option>
        </select></div>
    </div>
    ${f.repeatType === "weekly" ? `<div class="chips">${DOW.map((d, i) =>
      `<button class="chip ${f.weekdays.includes(i) ? "on" : ""}" data-evf-dow="${i}">${d}요일</button>`).join("")}
    </div>` : ""}
    ${f.repeatType !== "none" ? `<label>반복 종료일 (비우면 방학 끝까지)</label>
      <input type="date" id="evfUntil" value="${f.until}">` : ""}
    <label>메모</label>
    <textarea id="evfNote" placeholder="준비물 등">${esc(f.note)}</textarea>
    <button class="btn big" id="saveEvForm">${f.id ? "수정 저장하기" : "일정 등록하기"}</button>
    <button class="btn ghost" id="modalCancel">취소</button>`;
}
function readEvForm() {
  if (!evForm) return;
  const v = id => { const el = $(id); return el ? el.value : null; };
  if (v("#evfTitle") !== null) evForm.title = v("#evfTitle");
  if (v("#evfDate")) evForm.date = v("#evfDate");
  if (v("#evfStart") !== null) evForm.start = v("#evfStart");
  if (v("#evfEnd") !== null) evForm.end = v("#evfEnd");
  if (v("#evfPlace") !== null) evForm.place = v("#evfPlace");
  if (v("#evfNote") !== null) evForm.note = v("#evfNote");
  if (v("#evfRepeat") !== null) evForm.repeatType = v("#evfRepeat");
  if (v("#evfUntil") !== null) evForm.until = v("#evfUntil");
}
function scopePanelHtml() {
  if (!evScope) return "";
  const ev = state.events.find(e => e.id === evScope.id);
  if (!ev) return "";
  const verb = evScope.action === "edit" ? "수정" : "삭제";
  return `<h2>반복 일정 ${verb}</h2>
    <p class="muted">“${esc(ev.title)}” (${evScope.date}) — 어디까지 ${verb}할까요?</p>
    <button class="btn blue big" data-scope="single">이 일정만 ${verb} (${evScope.date})</button>
    <button class="btn big" data-scope="all">반복 전체 ${verb}</button>
    <button class="btn ghost" data-scope="cancel">취소</button>`;
}
function gcalDefaultRange() {
  const starts = MEMBERS.map(m => state.vacation[m.id].start).filter(Boolean).sort();
  const ends = MEMBERS.map(m => state.vacation[m.id].end).filter(Boolean).sort();
  if (starts.length && ends.length) return { from: starts[0], to: ends[ends.length - 1] };
  return { from: todayStr(), to: addDays(todayStr(), 60) };
}
function gcalPanelHtml() {
  let inner = `<h2>📆 구글캘린더에서 가져오기</h2>
    <p class="muted">가족 캘린더가 기본으로 선택돼요. 미리보기에서 참여자가 제목으로 자동 구분되고,
      이미 있는 일정은 제외돼요. 앱을 열 때 가족 캘린더는 자동으로 동기화돼요.</p>`;
  if (gcal.loading) inner += `<p class="muted">⏳ 불러오는 중…</p>`;
  if (gcal.msg) inner += `<div class="notice">${esc(gcal.msg)}</div>`;
  if (gcal.calendars) {
    inner += `<div class="scroll-list modal-list">` + gcal.calendars.map(c => `
      <label class="gcal-cal">
        <input type="checkbox" data-gcal-cal="${esc(c.id)}" ${gcal.checked[c.id] ? "checked" : ""}>
        <span>${esc(c.name)}${c.name === "가족" ? ` <span class="badge green">가족</span>` : ""}
          ${c.isDefault ? `<span class="badge blue">기본</span>` : ""}</span>
      </label>`).join("") + `</div>`;
    inner += `<label>가져올 기간 (기본: 방학 기간)</label>
      <div class="row">
        <input type="date" id="gcalFrom" value="${gcal.from}">
        <span class="tilde">~</span>
        <input type="date" id="gcalTo" value="${gcal.to}">
      </div>
      <button class="btn blue big" id="doGcalPreview" ${gcal.loading ? "disabled" : ""}>미리보기</button>`;
  }
  if (gcal.preview) {
    if (!gcal.preview.length) {
      inner += `<p class="muted">그 기간에 일정이 없어요.</p>`;
    } else {
      const dupCount = gcal.preview.filter(ev => gcalIsDuplicate(ev)).length;
      const exclCount = gcal.preview.filter(ev => gcalIsExcluded(ev.title)).length;
      inner += `<p class="muted">일정 ${gcal.preview.length}개
        ${dupCount ? "· 이미 있는 " + dupCount + "개는 제외돼요" : ""}
        ${exclCount ? "· 가족 아닌 생일 " + exclCount + "개는 제외돼요" : ""}
        ${gcal.truncated ? "· 너무 많아 일부만 보여요(기간을 줄여 보세요)" : ""}</p>
      <div class="scroll-list modal-list">` + gcal.preview.map((ev, i) => {
        const excl = gcalIsExcluded(ev.title);
        const dup = !excl && gcalIsDuplicate(ev);
        return `<label class="gcal-cal ${dup || excl ? "dup" : ""}">
          <input type="checkbox" data-gcal-ev="${i}"
            ${dup || excl ? "disabled" : (gcal.picked[i] ? "checked" : "")}>
          <span>${esc(ev.date.slice(5))} ${esc(ev.start || "종일")} ${esc(ev.title)}
            ${excl ? `<span class="badge">가족 아님 · 제외</span>`
              : `<span class="gcal-who">${esc(gcalWhoLabel(ev.title))}</span>`}
            ${dup ? `<span class="badge">이미 있음</span>` : ""}
            <span class="muted small">${esc(ev.calendarName || "")}${ev.place ? " · 📍" + esc(ev.place) : ""}</span>
          </span></label>`;
      }).join("") + `</div>
      <p class="muted">참여자는 제목으로 자동 지정돼요. 다르면 가져온 뒤 일정 수정에서 바꾸면
        자동 동기화가 덮어쓰지 않아요.</p>
      <button class="btn big" id="doGcalImport" ${gcal.loading ? "disabled" : ""}>선택한 일정 가져오기 ✅</button>`;
    }
  }
  inner += `<button class="btn ghost" id="modalCancel">닫기</button>`;
  return inner;
}
function viewCalendar() {
  const [y, mo] = calCursor.split("-").map(Number);
  const first = new Date(y, mo - 1, 1);
  const startDow = first.getDay();
  const daysInMonth = new Date(y, mo, 0).getDate();
  const today = todayStr();
  let cells = DOW.map((d, i) =>
    `<div class="dow ${i === 0 ? "sun" : i === 6 ? "sat" : ""}">${d}</div>`).join("");
  for (let i = 0; i < startDow; i++) cells += `<div class="day dim"></div>`;
  for (let d = 1; d <= daysInMonth; d++) {
    const ds = calCursor + "-" + String(d).padStart(2, "0");
    const evs = eventsOn(ds);
    const dots = evs.slice(0, 4).map(e => {
      const ids = eventMemberIds(e);
      const color = ids.length === MEMBERS.length || !ids.length
        ? "#ff4b4b" : memberOf(ids[0]).color;
      return `<span class="dot" style="background:${color}"></span>`;
    }).join("");
    const label = evs.slice(0, 3).map(e =>
      `<div class="day-ev">${e.allDay || !e.start ? "" : esc(e.start) + " "}${esc(e.title)}</div>`).join("") +
      (evs.length > 3 ? `<div class="day-ev more">+${evs.length - 3}개 더</div>` : "");
    cells += `<div class="day ${ds === today ? "today" : ""} ${ds === calSelected ? "sel" : ""}"
      data-day="${ds}"><span class="dnum">${d}</span>${label}<div class="dots">${dots}</div></div>`;
  }
  return `<h2 class="view-title">🌴 방학 달력
      ${isParent(me) ? `<button class="btn purple small cal-gcal-btn" id="openGcal">📆 구글캘린더 가져오기</button>` : ""}</h2>
  <div class="layout-calendar">
    <div class="card cal-card">
      <div class="cal-head">
        <button class="btn ghost small" id="calPrev">◀</button>
        <strong>${y}년 ${mo}월</strong>
        <button class="btn ghost small" id="calNext">▶</button>
      </div>
      <div class="cal">${cells}</div>
    </div>
  </div>
  <button class="fab" data-open-evform title="일정 추가">＋</button>`;
}
function dayEventsModalHtml() {
  const ds = modal.date;
  const evs = eventsOn(ds);
  const d = new Date(ds + "T00:00:00");
  return `<h2>📅 ${ds} (${DOW[d.getDay()]}) 일정</h2>
    <div class="scroll-list modal-list">${evs.length
      ? evs.map(e => eventCardHtml(e, true)).join("")
      : `<p class="muted">일정이 없어요.</p>`}</div>
    <button class="btn big" data-open-evform>＋ 이 날 일정 추가하기</button>
    ${isParent(me) ? `<button class="btn purple" id="openGcal">📆 구글캘린더에서 가져오기</button>` : ""}
    <button class="btn ghost" id="modalCancel">닫기</button>`;
}

/* ---------------- 시간표 ---------------- */
function editableMembers() {
  if (isParent(me)) return [me].concat(KIDS);
  return [me];
}
function viewTimetable() {
  if (!ttMember || !editableMembers().includes(ttMember)) ttMember = me;
  const entries = (state.timetable[ttMember][ttDow] || []).slice()
    .sort((a, b) => a.time.localeCompare(b.time));
  return `<h2 class="view-title">요일별 시간표 <span class="muted small">(30분 단위)</span></h2>
  <div class="layout-tt">
    <div class="card">
      <h3>누구 · 무슨 요일</h3>
      <div class="chips">${editableMembers().map(id =>
        `<button class="chip ${ttMember === id ? "on" : ""}" data-tt-member="${id}">${memberOf(id).name}</button>`).join("")}
      </div>
      <div class="chips">${DOW.map((d, i) =>
        `<button class="chip ${ttDow === i ? "on" : ""}" data-tt-dow="${i}">${d}요일</button>`).join("")}
      </div>
      <button class="btn big" id="openTtAdd">＋ ${memberOf(ttMember).name} ${DOW[ttDow]}요일 계획 추가</button>
      <p class="muted">여기 넣은 계획이 오늘 탭 퀘스트로 나와요.</p>
    </div>
    <div class="card grow-card">
      <h3>${memberOf(ttMember).name} · ${DOW[ttDow]}요일</h3>
      <div class="scroll-list">${entries.length ? entries.map(e => `
        <div class="item"><div class="grow"><div class="title">${esc(e.title)}</div>
        <div class="meta">${esc(e.time)}부터 30분</div></div>
        <button class="btn ghost small" data-del-tt="${e.id}">삭제</button></div>`).join("")
        : `<p class="muted">아직 계획이 없어요. 왼쪽 버튼으로 넣어 보세요.</p>`}</div>
    </div>
  </div>`;
}
function ttAddModalHtml() {
  const times = [];
  for (let h = 6; h <= 23; h++) {
    times.push(String(h).padStart(2, "0") + ":00");
    times.push(String(h).padStart(2, "0") + ":30");
  }
  return `<h2>🕘 계획 추가</h2>
    <p class="muted">${memberOf(ttMember).name} · ${DOW[ttDow]}요일</p>
    <label>시작 시간</label>
    <select id="ttTime">${times.map(t => `<option>${t}</option>`).join("")}</select>
    <label>내용</label>
    <input id="ttTitle" placeholder="예: 수학 숙제, 수영 학원" autocomplete="off">
    <button class="btn big" id="addTt">계획 추가하기</button>
    <button class="btn ghost" id="modalCancel">취소</button>`;
}


/* ---------------- 상점 ---------------- */
function viewShop() {
  const isKid = KIDS.includes(me);
  const myCoupons = state.coupons.filter(c =>
    isKid ? c.owners.includes(me) : true);
  let html = `<h2 class="view-title">상점</h2>
  <div class="layout-shop">
    <div class="shop-main">
      <p class="sub">${isKid
        ? `내 잔액 <strong>${fmt$(state.members[me].balance)}</strong> · TV·영화는 형제자매와 함께 보면 1인당 싸져요!`
        : "구매는 아이 프로필로 들어가서 해요. 가격은 아래와 같아요."}</p>
      <div class="shop">` + SHOP.map(item => {
    const priceHtml = item.shared
      ? `혼자 ${fmt$(item.shared[0])} <span class="meta">· 2명 각 ${fmt$(item.shared[1])} · 3명 각 ${fmt$(item.shared[2])}</span>`
      : fmt$(item.price);
    return `<div class="card shop-item">
      <div class="emoji">${item.emoji}</div>
      <div class="title">${item.title}</div>
      <div class="price">${priceHtml}</div>
      ${isKid ? `<button class="btn small" data-open-buy="${item.id}">구매하기</button>` : ""}
    </div>`;
  }).join("") + `</div></div>
    <details class="card fold coupons-card" open>
      <summary>🎟️ 쿠폰 보관함 ${isKid ? "(내 것)" : "(아이들 전체)"} · ${myCoupons.length}개</summary>
      <div class="scroll-list">${myCoupons.length ? myCoupons.slice().reverse().map(c => {
        const usedByMe = isKid && c.used[me];
        return `<div class="item"><div class="grow">
          <div class="title">${esc(c.title)}</div>
          <div class="meta">${c.date} 구매 · ${c.owners.map(o => memberOf(o).name).join(", ")}
          ${isKid && usedByMe ? " · 사용 완료" : ""}</div></div>
          ${isKid && !usedByMe ? `<button class="btn ghost small" data-use-coupon="${c.id}">사용하기</button>` : ""}
        </div>`;
      }).join("") : `<p class="muted">아직 쿠폰이 없어요.</p>`}</div>
    </details>
  </div>`;
  return html;
}
function buyModalHtml() {
  const item = SHOP.find(i => i.id === modal.itemId);
  const picked = shopPick[item.id] || [me];
  const priceEach = item.shared ? item.shared[picked.length - 1] : item.price;
  return `<h2>${item.emoji} ${item.title}</h2>
    ${item.shared ? `<p class="muted">함께 볼 사람을 고르세요. 함께 볼수록 1인당 싸져요.</p>
    <div class="chips center">${KIDS.map(k =>
      `<button class="chip big-chip ${picked.includes(k) ? "on" : ""}"
        data-pick="${item.id}|${k}">${memberOf(k).name}</button>`).join("")}</div>
    <p class="center big-price">각자 ${fmt$(priceEach)}</p>`
    : `<p class="center big-price">${fmt$(priceEach)}</p>`}
    <p class="muted center">내 잔액 ${fmt$(state.members[me].balance)}</p>
    <button class="btn big" data-buy="${item.id}">구매 확정하기</button>
    <button class="btn ghost" id="modalCancel">취소</button>`;
}

/* ---------------- 은행 ---------------- */
function savingStatus(s) {
  const elapsed = Math.max(daysBetween(s.start, todayStr()), 0);
  const matured = elapsed >= s.days;
  const r2 = n => Math.round(n * 100) / 100;
  const maturityInterest = r2(s.amount * s.rate);
  const dailyInterest = s.amount * s.rate / s.days;      // 매일 쌓이는 이자
  const accrued = r2(Math.min(elapsed, s.days) * dailyInterest); // 오늘까지 쌓인 이자
  const earlyInterest = r2(s.amount * 0.001 * elapsed);   // 중도 해지 시
  const interest = matured ? maturityInterest : earlyInterest;
  return { elapsed, matured, interest, maturityInterest, dailyInterest,
           accrued, earlyInterest };
}
function viewBank() {
  const isKid = KIDS.includes(me);
  const mine = state.savings.filter(s => isKid ? s.memberId === me : true);
  const badgeKids = isKid ? [me] : KIDS;
  return `<h2 class="view-title">우리집 은행 🏦</h2>
  <div class="layout-bank">
    <div class="card">
      <h3>적금이란?</h3>
      <p class="muted">적금에 넣고 만기까지 기다리면 이자와 인내 배지를 받아요.
      중간에 깨면 하루 0.1% 이자만 받아요.</p>
      <div class="plan-list">${SAVING_PLANS.map(p =>
        `<div class="plan"><strong>${p.days}일</strong><span>이자 ${p.rate * 100}%</span></div>`).join("")}
      </div>
      ${isKid ? `<button class="btn big" id="openBankSave">적금 가입하기 (잔액 ${fmt$(state.members[me].balance)})</button>` : ""}
      ${badgeKids.map(k => {
        const badges = state.members[k].badges || [];
        return badges.length ? `<details class="fold inner-fold">
          <summary>🏅 ${memberOf(k).name}의 인내 배지 ${badges.length}개</summary>
          <div class="stickers">${"🏅".repeat(badges.length)}</div></details>` : "";
      }).join("")}
    </div>
    <div class="card grow-card">
      <h3>${isKid ? "내 적금" : "아이들 적금"}</h3>
      <div class="scroll-list">${mine.length ? mine.slice().reverse().map(s => {
        const st = savingStatus(s);
        return `<div class="item"><div class="grow">
          <div class="title">${memberOf(s.memberId).name} · ${fmt$(s.amount)} · ${s.days}일 적금</div>
          <div class="meta">${s.start} 가입 · ${s.status === "closed"
            ? "해지 완료"
            : st.matured
              ? "만기! 이자 " + fmt$(st.maturityInterest) + " + 인내 보너스 $1"
              : st.elapsed + "일째 · 만기까지 " + (s.days - st.elapsed) + "일"}</div>
          ${s.status === "open" ? `<div class="saving-interest">
            🌱 오늘까지 쌓인 이자 <strong>${fmt$(st.accrued)}</strong>
            <span class="muted">(매일 +${fmt$(st.dailyInterest)}씩 · 만기 이자 ${fmt$(st.maturityInterest)}${st.matured ? "" : " · 지금 깨면 " + fmt$(st.earlyInterest)})</span>
          </div>
          <div class="progress"><div style="width:${Math.min(100, st.elapsed / s.days * 100)}%"></div></div>` : ""}
          </div>
          ${isKid && s.status === "open"
            ? `<button class="btn ${st.matured ? "" : "ghost"} small" data-close-saving="${s.id}">
                 ${st.matured ? "만기 받기 🎉" : "중도 해지"}</button>` : ""}
        </div>`;
      }).join("") : `<p class="muted">아직 적금이 없어요.</p>`}</div>
    </div>
  </div>`;
}
function bankSaveModalHtml() {
  return `<h2>🏦 적금 가입하기</h2>
    <p class="muted">잔액 ${fmt$(state.members[me].balance)}</p>
    <label>금액 ($)</label>
    <input id="saveAmount" type="number" min="1" placeholder="예: 20" autocomplete="off">
    <label>기간</label>
    <select id="savePlan">${SAVING_PLANS.map((p, i) =>
      `<option value="${i}">${p.days}일 · 이자 ${p.rate * 100}%</option>`).join("")}</select>
    <button class="btn big" id="doSave">적금 가입하기</button>
    <button class="btn ghost" id="modalCancel">취소</button>`;
}

/* ---------------- 가족 ---------------- */
function viewFamily() {
  let vac = `<div class="card grow-card"><h3>🌴 방학 · 개학일</h3><div class="scroll-list">`;
  MEMBERS.forEach(m => {
    const v = state.vacation[m.id];
    const canEdit = me === m.id || (isParent(me) && KIDS.includes(m.id));
    vac += `<div class="item">
      ${avatarHtml(m.id, "small")}
      <div class="grow"><div class="title">${m.name} <span class="dday">${ddayText(m.id)}</span></div>
      <div class="meta">${v.start || "방학일 미정"} ~ ${v.end || "개학일 미정"}</div></div>
      ${canEditAvatar(m.id) ? `<button class="btn ghost small" data-open-avatar="${m.id}">🎨 프로필</button>` : ""}
      ${canEdit ? `<button class="btn ghost small" data-open-vac="${m.id}">날짜 수정</button>` : ""}
    </div>`;
  });
  vac += `</div>
    <button class="btn blue" id="shareBtn2">📤 가족에게 공유하기</button>
    <button class="btn ghost" id="openSettings">⚙️ 설정</button></div>`;

  let goals = `<div class="card grow-card"><h3>🎯 형제자매 공동 목표</h3><div class="scroll-list">`;
  if (!state.goals.length) goals += `<p class="muted">셋이 함께 모아서 여는 목표를 만들어 보세요.</p>`;
  state.goals.forEach(g => {
    const sum = KIDS.reduce((a, k) => a + (g.contributions[k] || 0), 0);
    const pct = Math.min(100, g.target ? sum / g.target * 100 : 0);
    goals += `<div class="item"><div class="grow">
      <div class="title">${esc(g.title)} ${sum >= g.target ? "🎉 달성!" : ""}</div>
      <div class="meta">${fmt$(sum)} / ${fmt$(g.target)} ·
        ${KIDS.map(k => memberOf(k).name + " " + fmt$(g.contributions[k] || 0)).join(" · ")}</div>
      <div class="progress"><div style="width:${pct}%"></div></div></div>
      <div class="actions-col">
        ${KIDS.includes(me) && sum < g.target
          ? `<button class="btn small" data-open-contrib="${g.id}">보태기</button>` : ""}
        ${isParent(me) ? `<button class="btn ghost small" data-del-goal="${g.id}">삭제·환불</button>` : ""}
      </div></div>`;
  });
  goals += `</div>${isParent(me)
    ? `<button class="btn big" id="openGoalAdd">＋ 새 공동 목표 만들기</button>` : ""}</div>`;

  let stickers = `<div class="card"><h3>⭐ 칭찬 스티커판</h3>`;
  KIDS.forEach(k => {
    const list = state.stickers.filter(s => s.memberId === k);
    stickers += `<div class="item"><div class="grow">
      <div class="title">${memberOf(k).name} <span class="muted">${list.length}개</span></div>
      <div class="stickers">${list.slice(-20).map(s => esc(s.emoji)).join("") ||
        "<span class='muted small'>아직 없어요</span>"}</div></div>
      ${isParent(me) ? `<button class="btn small" data-sticker="${k}">스티커 주기</button>` : ""}
    </div>`;
  });
  stickers += `</div>`;

  let report = `<details class="card fold"><summary>📊 주간 가족 리포트 (최근 7일)</summary>`;
  KIDS.forEach(k => {
    let evalCount = 0, dollars = 0, checks = 0;
    for (let i = 0; i < 7; i++) {
      const ds = addDays(todayStr(), -i);
      const ev = state.evaluations[ds + "|" + k];
      if (ev) { evalCount++; dollars += ev.dollars; }
      checks += Object.keys(state.checks).filter(key =>
        key.startsWith(ds + "|" + k + "|") && state.checks[key]).length;
    }
    const st = state.stickers.filter(s =>
      s.memberId === k && daysBetween(s.date, todayStr()) < 7).length;
    report += `<div class="item"><div class="grow">
      <div class="title">${memberOf(k).name}</div>
      <div class="meta">퀘스트 체크 ${checks}개 · 평가 ${evalCount}일 ·
        받은 달러 ${fmt$(dollars)} · 칭찬 스티커 ${st}개 ·
        잔액 ${fmt$(state.members[k].balance)}</div></div></div>`;
  });
  report += `</details>`;

  return `<h2 class="view-title">우리 가족</h2>
  <div class="layout-family">
    <div class="fam-col">${vac}</div>
    <div class="fam-col">${goals}</div>
    <div class="fam-col">${stickers}${report}</div>
  </div>`;
}
function vacEditModalHtml() {
  const m = memberOf(modal.memberId);
  const v = state.vacation[m.id];
  return `<h2>🌴 ${m.name} 방학 · 개학일</h2>
    <label>방학 시작일</label>
    <input type="date" id="vacStart" value="${v.start}">
    <label>개학일 (방학 마지막 날)</label>
    <input type="date" id="vacEnd" value="${v.end}">
    <button class="btn big" id="saveVac">저장하기</button>
    <button class="btn ghost" id="modalCancel">취소</button>`;
}
function goalAddModalHtml() {
  return `<h2>🎯 새 공동 목표</h2>
    <label>목표 이름</label>
    <input id="goalTitle" placeholder="예: 가족 외식, 스키장 가기" autocomplete="off">
    <label>목표 금액 ($)</label>
    <input id="goalTarget" type="number" min="1" placeholder="예: 100" autocomplete="off">
    <button class="btn big" id="addGoal">만들기</button>
    <button class="btn ghost" id="modalCancel">취소</button>`;
}
function contribModalHtml() {
  const g = state.goals.find(x => x.id === modal.goalId);
  if (!g) return "";
  const sum = KIDS.reduce((a, k) => a + (g.contributions[k] || 0), 0);
  return `<h2>🎯 ${esc(g.title)}</h2>
    <p class="muted">지금 ${fmt$(sum)} / ${fmt$(g.target)} · 내 잔액 ${fmt$(state.members[me].balance)}</p>
    <label>보탤 금액 ($)</label>
    <input id="goalAmt" type="number" min="1" placeholder="예: 5" autocomplete="off">
    <button class="btn big" id="doContrib">보태기</button>
    <button class="btn ghost" id="modalCancel">취소</button>`;
}
function settingsModalHtml() {
  let html = `<h2>⚙️ 설정</h2>
    <p class="muted">앱 버전 ${APP_VERSION}</p>
    <button class="btn ghost" id="soundToggle">${soundOn ? "🔊 소리 끄기" : "🔇 소리 켜기"}</button>
    <label>🎨 프로필 수정 (캐릭터·사진)</label>
    <div class="chips">${MEMBERS.filter(m => canEditAvatar(m.id)).map(m =>
      `<button class="chip" data-open-avatar="${m.id}">${m.name} 프로필</button>`).join("")}</div>`;
  if (isParent(me)) {
    html += `<label>📞 페이스타임·문자 연락처 (이 기기에만 저장)</label>
      <p class="muted">아빠·엄마 전화번호 또는 Apple ID 이메일을 넣으면 상단바 영상·음성·문자 버튼이 동작해요.
        연락처는 서버로 보내지 않고 이 기기에만 저장돼요. 기기마다 한 번씩 입력해야 해요.</p>` +
      ["dad", "mom"].map(id => `
      <div class="row">
        <input id="contact-${id}" placeholder="${memberOf(id).name} 연락처 (전화번호 또는 Apple ID)"
          autocomplete="off" value="">
        <button class="btn blue small" data-contact-save="${id}">저장</button>
        ${contacts[id] ? `<button class="btn ghost small" data-contact-clear="${id}">삭제</button>` : ""}
      </div>
      ${contacts[id] ? `<p class="muted">✅ ${memberOf(id).name} 연락처 저장됨: ${esc(maskContact(contacts[id]))}</p>` : ""}`).join("");
  }
  if (me === "dad") {
    html += `<label>PIN 초기화 (잊은 가족용)</label>
      <p class="muted">초기화하면 다음 입장 때 새로 정하게 돼요.</p>
      <div class="chips">${MEMBERS.filter(m => m.id !== "dad").map(m =>
        `<button class="chip" data-reset-pin="${m.id}">${m.name} PIN 초기화</button>`).join("")}</div>`;
  }
  if (apiUrl && !localMode) {
    html += `<label>서버 연결</label>
      <p class="muted">서버 연결됨. 공유 링크를 받은 가족은 자동으로 연결돼요.</p>
      <button class="btn ghost" id="retrySync">지금 다시 동기화하기</button>`;
  } else {
    html += `<label>서버 연결</label>
      <p class="muted">지금은 이 기기에만 저장 중이에요. 서버를 연결하면 가족과 동기화돼요.</p>
      <input id="apiInput2" placeholder="Apps Script 배포 URL" autocomplete="off">
      <button class="btn" id="saveApi2">서버 연결하기</button>`;
  }
  html += `<button class="btn ghost" id="modalCancel">닫기</button>`;
  return html;
}

function bindCodeModal() {
  on("#openCodeModal", "click", () =>
    openModal({ type: "code", mode: bootStage === "initCode" ? "init" : "enter" }));
  on("#doInit", "click", async () => {
    const c1 = $("#code1").value.trim(), c2 = $("#code2").value.trim();
    if (c1.length < 4) { toast("가족 코드는 4자 이상으로 정해 주세요."); sndError(); return; }
    if (c1 !== c2) { toast("두 번 입력한 코드가 달라요."); sndError(); return; }
    try {
      const r = await apiPost({ action: "init", code: c1 });
      if (r.ok) {
        familyCode = c1; LS.set("fvp_code", c1);
        serverVersion = r.version; state = defaultState();
        markDirty();
        setSync("ok", "서버와 연결됨");
        toast("가족 코드를 정했어요. 이제 공유 버튼으로 가족에게 링크를 보내세요.");
        modal = null; bootStage = "profiles"; render();
      } else if (r.error === "already_initialized") {
        bootError = "이미 비밀번호가 정해져 있어요. 그 비밀번호를 넣어 주세요.";
        bootStage = "enterCode"; modal = { type: "code", mode: "enter" }; render();
      } else toast("설정에 실패했어요. 다시 시도해 주세요.");
    } catch (e) { toast("서버 연결에 실패했어요."); }
  });
  on("#doEnterCode", "click", async () => {   // 12-31 가족 앱과 같은 비밀번호 → 가족앱 서버 통행증 → 이 앱 입장권('sso:…')
    const pw = $("#code1").value;
    if (!pw) { toast("비밀번호를 넣어 주세요."); return; }
    try {
      const tickets = await FamSSO.withPassword("vac", pw, true);
      const r = await apiPost({ action: "ssoLogin", ticket: tickets.vac });
      if (!r || !r.ok || !r.code) throw new Error((r && r.error) || "들어가지 못했어요. 다시 해 주세요.");
      familyCode = r.code; LS.set("fvp_code", r.code);
    } catch (e) { bootError = e.message || "비밀번호를 확인하지 못했어요."; sndError(); render(); return; }
    bootError = ""; modal = null; bootStage = "loading"; render();
    try { await loadFromServer(); }
    catch (e) {
      bootError = "서버에 연결하지 못했어요.";
      bootStage = "enterCode"; modal = { type: "code", mode: "enter" }; render();
    }
  });
}

/* ---------------- 이벤트 ---------------- */
function on(sel, ev, fn) {
  document.querySelectorAll(sel).forEach(el => el.addEventListener(ev, () => fn(el)));
}
function bind() {
  on("#shareBtn, #shareBtn2", "click", shareApp);
  on("[data-profile]", "click", el => openPinModal(el.dataset.profile));
  on("#myAvatarBtn", "click", () => openModal({ type: "avatarEdit", memberId: me }));
  on("[data-open-avatar]", "click", el => {
    if (canEditAvatar(el.dataset.openAvatar))
      openModal({ type: "avatarEdit", memberId: el.dataset.openAvatar });
  });
  on("#tabsToggle", "click", () => {
    tabsHidden = !tabsHidden;
    LS.set("fvp_tabs_hidden", tabsHidden ? "1" : "0");
    sndClick(); render();
  });
  on("#parentModeBtn", "click", () => openModal({ type: "parentPick" }));
  bindContactStrip();
  on("#logout", "click", () => { me = null; modal = null; bootStage = "profiles"; render(); });
  on("#soundBtn", "click", () => {
    soundOn = !soundOn; LS.set("fvp_sound", soundOn ? "on" : "off");
    if (soundOn) sndPop();
    render();
  });
  on("[data-tab]", "click", el => { tab = el.dataset.tab; modal = null; render(); });

  on("#saveApi", "click", async () => {
    const url = ($("#apiInput").value || "").trim();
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

  // 오늘
  on("[data-check]", "click", el => {
    const key = el.dataset.check;
    state.checks[key] = !state.checks[key];
    if (state.checks[key]) sndSuccess(); else sndClick();
    markDirty(); render();
  });
  on("[data-open-eval]", "click", el =>
    openModal({ type: "eval", kid: el.dataset.openEval }));

  // 달력
  on("#calPrev", "click", () => shiftMonth(-1));
  on("#calNext", "click", () => shiftMonth(1));
  on("[data-day]", "click", el => {
    calSelected = el.dataset.day;
    openModal({ type: "dayEvents", date: calSelected });
  });
  on("[data-open-evform]", "click", () => {
    evForm = blankEvForm(calSelected); evScope = null;
    openModal({ type: "evForm" });
  });
  on("[data-edit-event]", "click", el => {
    const [id, date] = el.dataset.editEvent.split("|");
    const ev = state.events.find(e => e.id === id);
    if (!ev) return;
    if (isRecurring(ev)) {
      evScope = { action: "edit", id, date }; evForm = null;
      openModal({ type: "evScope" });
    } else {
      evForm = evFormFromEvent(ev, date); evScope = null;
      openModal({ type: "evForm" });
    }
  });
  on("[data-copy-event]", "click", el => {
    const [id, date] = el.dataset.copyEvent.split("|");
    const ev = state.events.find(e => e.id === id);
    if (!ev) return;
    evForm = evFormFromEvent(ev, date, { asNew: true });
    evScope = null;
    toast("복제했어요. 날짜·내용을 확인하고 등록하세요.");
    openModal({ type: "evForm" });
  });
  on("[data-del-event]", "click", el => {
    const [id, date] = el.dataset.delEvent.split("|");
    const ev = state.events.find(e => e.id === id);
    if (!ev) return;
    if (isRecurring(ev)) {
      evScope = { action: "delete", id, date }; evForm = null;
      openModal({ type: "evScope" });
    } else {
      confirmModal("“" + ev.title + "” 일정을 삭제할까요?", () => {
        state.events = state.events.filter(e => e.id !== id);
        markDirty(); toast("일정을 삭제했어요."); render();
      }, "삭제하기");
    }
  });
  on("#openGcal", "click", openGcal);

  // 시간표
  on("[data-tt-member]", "click", el => { ttMember = el.dataset.ttMember; render(); });
  on("[data-tt-dow]", "click", el => { ttDow = Number(el.dataset.ttDow); render(); });
  on("#openTtAdd", "click", () => openModal({ type: "ttAdd" }));
  on("[data-del-tt]", "click", el => {
    state.timetable[ttMember][ttDow] =
      state.timetable[ttMember][ttDow].filter(e => e.id !== el.dataset.delTt);
    markDirty(); render();
  });

  // 상점
  on("[data-open-buy]", "click", el =>
    openModal({ type: "buy", itemId: el.dataset.openBuy }));
  on("[data-use-coupon]", "click", el => {
    const c = state.coupons.find(x => x.id === el.dataset.useCoupon);
    if (c) {
      c.used[me] = true; markDirty(); sndSuccess();
      toast("쿠폰을 사용했어요. 즐겁게 보세요!"); render();
    }
  });

  // 은행
  on("#openBankSave", "click", () => openModal({ type: "bankSave" }));
  on("[data-close-saving]", "click", el => {
    const s = state.savings.find(x => x.id === el.dataset.closeSaving);
    if (!s || s.status !== "open") return;
    const st = savingStatus(s);
    const doClose = () => {
      let payout = s.amount + st.interest;
      if (st.matured) {
        payout += 1;
        state.members[me].badges.push(todayStr());
        confetti();
      }
      state.members[me].balance += payout;
      s.status = "closed";
      markDirty();
      toast(fmt$(payout) + " 받았어요!" + (st.matured ? " 인내 배지도 받았어요 🏅" : ""));
      render();
    };
    if (!st.matured) {
      confirmModal("아직 만기가 아니에요. 지금 깨면 이자는 " +
        fmt$(st.interest) + "만 받아요. 해지할까요?", doClose, "해지하기");
    } else doClose();
  });

  // 가족
  on("[data-open-vac]", "click", el =>
    openModal({ type: "vacEdit", memberId: el.dataset.openVac }));
  on("#openGoalAdd", "click", () => openModal({ type: "goalAdd" }));
  on("[data-open-contrib]", "click", el =>
    openModal({ type: "contrib", goalId: el.dataset.openContrib }));
  on("[data-del-goal]", "click", el => {
    const g = state.goals.find(x => x.id === el.dataset.delGoal);
    if (!g) return;
    confirmModal("“" + g.title + "” 목표를 지우고 보탠 돈을 돌려줄까요?", () => {
      KIDS.forEach(k => { state.members[k].balance += g.contributions[k] || 0; });
      state.goals = state.goals.filter(x => x.id !== g.id);
      markDirty(); toast("목표를 지우고 보탠 돈을 돌려줬어요."); render();
    }, "삭제·환불");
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
  on("#openSettings", "click", () => openModal({ type: "settings" }));
}

/* 모달 안 폼 바인딩 */
function bindFormModals() {
  if (!modal) return;
  if (modal.type === "avatarEdit") {
    on("[data-avatar-char]", "click", el =>
      setAvatar(modal.memberId, el.dataset.avatarChar));
    on("#avatarClear", "click", () => setAvatar(modal.memberId, ""));
    const fileInput = $("#avatarPhoto");
    if (fileInput) fileInput.addEventListener("change", () =>
      handleAvatarPhoto(modal.memberId, fileInput.files && fileInput.files[0]));
  }
  if (modal.type === "evForm") {
    on("[data-evf-member]", "click", el => {
      readEvForm();
      const id = el.dataset.evfMember;
      evForm.memberIds = evForm.memberIds.includes(id)
        ? evForm.memberIds.filter(x => x !== id)
        : evForm.memberIds.concat(id);
      render();
    });
    on("[data-evf-all]", "click", () => {
      readEvForm();
      evForm.memberIds = evForm.memberIds.length === MEMBERS.length
        ? [me] : MEMBERS.map(m => m.id);
      render();
    });
    on("[data-evf-allday]", "click", () => {
      readEvForm();
      evForm.allDay = !evForm.allDay;
      if (!evForm.allDay && !evForm.start) { evForm.start = "10:00"; evForm.end = "11:00"; }
      render();
    });
    on("[data-evf-dow]", "click", el => {
      readEvForm();
      const d = Number(el.dataset.evfDow);
      evForm.weekdays = evForm.weekdays.includes(d)
        ? evForm.weekdays.filter(x => x !== d)
        : evForm.weekdays.concat(d).sort();
      render();
    });
    const repeatSel = $("#evfRepeat");
    if (repeatSel) repeatSel.addEventListener("change", () => {
      readEvForm(); render();
    });
    on("#saveEvForm", "click", saveEvForm);
  }
  if (modal.type === "evScope") {
    on("[data-scope]", "click", el => {
      const scope = el.dataset.scope;
      if (!evScope || scope === "cancel") { evScope = null; modal = null; render(); return; }
      const { action, id, date } = evScope;
      const ev = state.events.find(e => e.id === id);
      evScope = null;
      if (!ev) { modal = null; render(); return; }
      if (action === "edit") {
        evForm = evFormFromEvent(ev, date, { editMode: scope });
        modal = { type: "evForm" };
        render();
      } else if (scope === "single") {
        ev.exceptions = (ev.exceptions || []).concat(date);
        modal = null;
        markDirty(); toast(date + " 일정만 삭제했어요."); render();
      } else {
        confirmModal("“" + ev.title + "” 반복 일정을 전부 삭제할까요?", () => {
          state.events = state.events.filter(e => e.id !== id);
          markDirty(); toast("반복 일정을 전부 삭제했어요."); render();
        }, "전부 삭제");
      }
    });
  }
  if (modal.type === "gcal") {
    on("[data-gcal-cal]", "change", el => {
      gcal.checked[el.dataset.gcalCal] = el.checked;
      const ids = Object.keys(gcal.checked).filter(id => gcal.checked[id]);
      LS.set("fvp_gcal_cals", JSON.stringify(ids));
    });
    on("[data-gcal-ev]", "change", el => {
      gcal.picked[el.dataset.gcalEv] = el.checked;
    });
    on("#doGcalPreview", "click", doGcalPreview);
    on("#doGcalImport", "click", doGcalImport);
  }
  if (modal.type === "buy") {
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
  }
  if (modal.type === "bankSave") {
    on("#doSave", "click", () => {
      const amount = Number($("#saveAmount").value);
      const plan = SAVING_PLANS[Number($("#savePlan").value)];
      if (!amount || amount <= 0) { toast("금액을 입력해 주세요."); return; }
      if (state.members[me].balance < amount) { toast("잔액이 부족해요."); sndError(); return; }
      state.members[me].balance -= amount;
      state.savings.push({
        id: uid(), memberId: me, amount, days: plan.days, rate: plan.rate,
        start: todayStr(), status: "open"
      });
      modal = null;
      markDirty(); confetti();
      toast(plan.days + "일 적금에 " + fmt$(amount) + " 넣었어요!");
      render();
    });
  }
  if (modal.type === "ttAdd") {
    on("#addTt", "click", () => {
      const title = $("#ttTitle").value.trim();
      if (!title) { toast("계획 내용을 입력해 주세요."); return; }
      state.timetable[ttMember][ttDow].push(
        { id: uid(), time: $("#ttTime").value, title });
      modal = null;
      markDirty(); sndSuccess(); render();
    });
  }
  if (modal.type === "vacEdit") {
    on("#saveVac", "click", () => {
      const id = modal.memberId;
      state.vacation[id] = { start: $("#vacStart").value, end: $("#vacEnd").value };
      modal = null;
      markDirty(); toast(memberOf(id).name + " 방학·개학일을 저장했어요."); render();
    });
  }
  if (modal.type === "goalAdd") {
    on("#addGoal", "click", () => {
      const title = $("#goalTitle").value.trim();
      const target = Number($("#goalTarget").value);
      if (!title || !target) { toast("목표 이름과 금액을 입력해 주세요."); return; }
      state.goals.push({ id: uid(), title, target, contributions: {} });
      modal = null;
      markDirty(); render();
    });
  }
  if (modal.type === "contrib") {
    on("#doContrib", "click", () => {
      const g = state.goals.find(x => x.id === modal.goalId);
      const amount = Number($("#goalAmt").value);
      if (!amount || amount <= 0) { toast("금액을 입력해 주세요."); return; }
      if (state.members[me].balance < amount) { toast("잔액이 부족해요."); sndError(); return; }
      state.members[me].balance -= amount;
      g.contributions[me] = (g.contributions[me] || 0) + amount;
      const sum = KIDS.reduce((a, k) => a + (g.contributions[k] || 0), 0);
      modal = null;
      markDirty();
      if (sum >= g.target) { confetti(); toast("공동 목표 달성! 🎉 " + g.title); }
      else toast(fmt$(amount) + " 보탰어요!");
      render();
    });
  }
  if (modal.type === "callConfirm") {
    on("#callGo", "click", () => { location.href = contactLink(modal.kind, contacts[modal.id]); });
  }
  if (modal.type === "sms") {
    on("[data-phrase]", "click", el => { $("#smsText").value = el.dataset.phrase; });
    on("#smsGo", "click", () => {
      const v = $("#smsText").value.trim();
      if (!v) { toast("보낼 말을 적어주세요!"); sndError(); return; }
      location.href = contactLink("sms", contacts[modal.id], v);
    });
  }
  if (modal.type === "contactGuide") {
    on("#guideSettings", "click", () => openModal({ type: "settings" }));
  }
  if (modal.type === "settings") {
    on("[data-contact-save]", "click", el => {
      const id = el.dataset.contactSave;
      const v = $("#contact-" + id).value.trim();
      if (!v) { toast("연락처를 입력해 주세요."); sndError(); return; }
      contacts[id] = v; saveContacts(); sndSuccess();
      toast(memberOf(id).name + " 연락처를 이 기기에 저장했어요."); render();
    });
    on("[data-contact-clear]", "click", el => {
      contacts[el.dataset.contactClear] = ""; saveContacts(); render();
    });
    on("#soundToggle", "click", () => {
      soundOn = !soundOn; LS.set("fvp_sound", soundOn ? "on" : "off");
      if (soundOn) sndPop();
      render();
    });
    on("[data-reset-pin]", "click", el => {
      const id = el.dataset.resetPin;
      confirmModal(memberOf(id).name + " PIN을 초기화할까요? 다음 입장 때 새로 정하게 돼요.", () => {
        state.members[id].pinHash = "";
        markDirty(); toast(memberOf(id).name + " PIN을 초기화했어요."); render();
      }, "초기화");
    });
    on("#retrySync", "click", async () => {
      dirty = true; await saveToServer(); render();
    });
    on("#saveApi2", "click", async () => {
      const url = ($("#apiInput2").value || "").trim();
      if (!/^https:\/\/script\.google\.com\//.test(url)) {
        toast("Apps Script 배포 URL을 붙여넣어 주세요."); return;
      }
      apiUrl = url; LS.set("fvp_api", url);
      LS.del("fvp_local"); localMode = false;
      modal = null; bootError = ""; bootStage = "loading"; render();
      await boot();
    });
  }
}

function saveEvForm() {
  readEvForm();
  const f = evForm;
  const title = f.title.trim();
  if (!title) { toast("일정 제목을 입력해 주세요."); return; }
  if (!f.date) { toast("날짜를 골라 주세요."); return; }
  if (!f.memberIds.length) { toast("참여자를 한 명 이상 골라 주세요."); return; }
  if (!f.allDay && f.start && f.end && f.end <= f.start) {
    toast("종료 시간이 시작 시간보다 뒤여야 해요."); return;
  }
  if (f.repeatType === "weekly" && !f.weekdays.length) {
    toast("반복할 요일을 한 개 이상 골라 주세요."); return;
  }
  if (f.repeatType !== "none" && f.until && f.until < f.date) {
    toast("반복 종료일이 시작 날짜보다 앞이에요."); return;
  }
  const data = {
    date: f.date, title, memberIds: f.memberIds.slice(),
    start: f.allDay ? "" : (f.start || ""), end: f.allDay ? "" : (f.end || ""),
    allDay: !!f.allDay, place: f.place.trim(), note: f.note.trim(),
    repeat: { type: f.repeatType,
      weekdays: f.repeatType === "weekly" ? f.weekdays.slice() : [],
      until: f.repeatType === "none" ? "" : (f.until || "") }
  };
  const dups = findDuplicateEvents(data, state.events, f.id || null);
  if (dups.length) {
    confirmModal("같은 날짜에 제목·시간·참여자가 겹치는 일정이 이미 있어요:\n" +
      dups.map(d => "· " + d.title + " (" + eventTimeLabel(d) + ")").join("\n") +
      "\n그래도 등록할까요?", () => commitEvForm(f, data), "그래도 등록",
      () => { modal = { type: "evForm" }; render(); });
    return;
  }
  commitEvForm(f, data);
}
function commitEvForm(f, data) {

  if (!f.id) {
    state.events.push(Object.assign({ id: uid(), exceptions: [], source: "manual" }, data));
    toast("일정을 등록했어요.");
  } else if (f.editMode === "single") {
    const orig = state.events.find(e => e.id === f.id);
    if (orig) orig.exceptions = (orig.exceptions || []).concat(f.occurrenceDate);
    state.events.push(Object.assign({ id: uid(), exceptions: [], source: "manual",
      memberManual: !!(orig && orig.source === "gcal") }, data));
    toast("이 일정만 수정했어요.");
  } else {
    const orig = state.events.find(e => e.id === f.id);
    if (!orig) { toast("원본 일정을 찾지 못했어요."); evForm = null; modal = null; render(); return; }
    if (orig.source === "gcal" &&
        JSON.stringify(eventMemberIds(orig).slice().sort()) !==
        JSON.stringify(data.memberIds.slice().sort())) orig.memberManual = true;
    Object.assign(orig, data);
    delete orig.memberId; // 구버전 필드는 신버전으로 교체
    if (data.repeat.type === "none") orig.exceptions = [];
    toast("일정을 수정했어요.");
  }
  calSelected = f.date;
  calCursor = f.date.slice(0, 7);
  evForm = null;
  modal = null;
  markDirty(); sndSuccess(); render();
}

const GCAL_PERMISSION_MSG =
  "구글캘린더를 읽으려면 아빠가 한 번 승인해야 해요. " +
  "승인이 끝나면 다시 눌러 주세요. (아빠: Apps Script 편집기에서 authorizeCalendar 실행)";
function gcalFailMsg(r) {
  if (!r) return "서버 연결에 실패했어요. 다시 시도해 주세요.";
  if (r.error === "unknown_action")
    return "백엔드가 아직 옛 버전이에요. 아빠가 Code.gs를 새 버전으로 재배포해야 해요.";
  if (r.error === "bad_code") return "입장이 끝났어요. 비밀번호로 다시 들어와 주세요.";
  if (r.error === "calendar_permission") return GCAL_PERMISSION_MSG;
  return "구글캘린더 불러오기 실패: " + (r.message || r.error || "알 수 없는 오류");
}
async function openGcal() {
  if (localMode || !apiUrl) {
    toast("서버 연결이 필요해요. 가족 탭에서 서버를 먼저 연결해 주세요.");
    return;
  }
  const range = gcalDefaultRange();
  gcal = { open: true, loading: true, calendars: null, checked: {},
           from: range.from, to: range.to, msg: "", preview: null,
           picked: {}, truncated: false };
  modal = { type: "gcal" };
  render();
  try {
    const r = await apiPost({ action: "gcalList", code: familyCode });
    gcal.loading = false;
    if (r.ok) {
      gcal.calendars = r.calendars || [];
      let saved = [];
      try { saved = JSON.parse(LS.get("fvp_gcal_cals") || "[]"); } catch (e) {}
      saved.forEach(id => { if (gcal.calendars.some(c => c.id === id)) gcal.checked[id] = true; });
      if (!Object.keys(gcal.checked).length && gcal.calendars.length) {
        const fam = gcal.calendars.find(c => c.name === "가족") ||
          gcal.calendars.find(c => c.isDefault) || gcal.calendars[0];
        gcal.checked[fam.id] = true;
        LS.set("fvp_gcal_cals", JSON.stringify([fam.id]));
      }
      if (!gcal.calendars.length) gcal.msg = "가져올 수 있는 캘린더가 없어요.";
    } else gcal.msg = gcalFailMsg(r);
  } catch (e) {
    gcal.loading = false;
    gcal.msg = "서버 연결에 실패했어요. 인터넷을 확인하고 다시 시도해 주세요.";
  }
  render();
}
async function fetchGcalEvents(calendarIds, from, to) {
  return apiPost({ action: "gcalImport", code: familyCode, calendarIds, from, to });
}
async function doGcalPreview() {
  const calendarIds = Object.keys(gcal.checked).filter(id => gcal.checked[id]);
  if (!calendarIds.length) { toast("가져올 캘린더를 한 개 이상 체크해 주세요."); return; }
  gcal.from = $("#gcalFrom").value; gcal.to = $("#gcalTo").value;
  if (!gcal.from || !gcal.to || gcal.to < gcal.from) {
    toast("가져올 기간을 확인해 주세요."); return;
  }
  gcal.loading = true; gcal.msg = ""; gcal.preview = null; render();
  try {
    const r = await fetchGcalEvents(calendarIds, gcal.from, gcal.to);
    gcal.loading = false;
    if (!r.ok) { gcal.msg = gcalFailMsg(r); render(); return; }
    gcal.preview = r.events || [];
    gcal.truncated = !!r.truncated;
    gcal.picked = {};
    gcal.preview.forEach((ev, i) => {
      gcal.picked[i] = !gcalIsExcluded(ev.title) && !gcalIsDuplicate(ev);
    });
  } catch (e) {
    gcal.loading = false;
    gcal.msg = "서버 연결에 실패했어요. 다시 시도해 주세요.";
  }
  render();
}
function doGcalImport() {
  if (!gcal.preview) return;
  let added = 0, skipped = 0;
  gcal.preview.forEach((ev, i) => {
    if (!gcal.picked[i]) return;
    if (gcalIsExcluded(ev.title) || gcalIsDuplicate(ev)) { skipped++; return; }
    state.events.push(gcalToEvent(ev));
    added++;
  });
  if (added) markDirty();
  gcal.preview = null; gcal.picked = {};
  gcal.msg = added + "개 가져왔어요" +
    (skipped ? ", 이미 있는 " + skipped + "개는 건너뛰었어요." : ".");
  toast(gcal.msg);
  sndSuccess();
  render();
}
/* 앱 열 때 + 10분마다 가족 캘린더 자동 동기화(방학 기간).
 * 실패하면 조용히 무시. 수동 일정과 부모가 바꾼 참여자(memberManual)는 덮지 않음.
 * 구글에서 사라진 일정은 지우지 않음(안전 우선, 수동 정리). */
let gcalSyncing = false, gcalSyncTimer = null;
async function gcalAutoSync() {
  if (gcalSyncing || localMode || !apiUrl || !familyCode ||
      typeof document !== "undefined" && document.hidden) return;
  gcalSyncing = true;
  try {
    const rl = await apiPost({ action: "gcalList", code: familyCode });
    if (!rl.ok) return;
    const fam = (rl.calendars || []).find(c => c.name === "가족");
    if (!fam) return;
    const range = gcalDefaultRange();
    const r = await fetchGcalEvents([fam.id], range.from, range.to);
    if (!r.ok) return;
    let changed = 0;
    (r.events || []).forEach(ev => {
      if (gcalIsExcluded(ev.title)) return;
      const cur = state.events.find(e => e.gcalId && gcalKey(e) === gcalKey(ev));
      if (cur) {
        const before = JSON.stringify([cur.title, cur.start, cur.end, cur.allDay,
          cur.place, cur.note, cur.memberIds]);
        cur.title = ev.title || cur.title;
        cur.start = ev.start || ""; cur.end = ev.end || "";
        cur.allDay = !!ev.allDay;
        cur.place = ev.place || ""; cur.note = ev.note || "";
        cur.calendarId = ev.calendarId || cur.calendarId || "";
        cur.calendarName = ev.calendarName || cur.calendarName || "";
        if (!cur.memberManual) cur.memberIds = gcalAutoMembers(ev.title);
        if (JSON.stringify([cur.title, cur.start, cur.end, cur.allDay,
          cur.place, cur.note, cur.memberIds]) !== before) changed++;
        return;
      }
      if (gcalIsDuplicate(ev)) return; // 같은 수동 일정이 있으면 넣지 않음
      state.events.push(gcalToEvent(ev));
      changed++;
    });
    LS.set("fvp_gcal_last_sync", new Date().toISOString());
    if (changed) { markDirty(); render(); }
  } catch (e) { /* 조용히 무시 */ }
  finally { gcalSyncing = false; }
}
function startGcalAutoSync() {
  gcalAutoSync();
  if (gcalSyncTimer || typeof setInterval === "undefined") return;
  gcalSyncTimer = setInterval(gcalAutoSync, 10 * 60 * 1000);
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
  modal = null;
  markDirty(); confetti();
  toast(item.title + " 구매 완료! 쿠폰 보관함에 넣었어요.");
  render();
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { eventMemberIds, eventMemberLabel, isRecurring, repeatUntil,
    eventOccursOn, eventsOn, findDuplicateEvents, addDays, daysBetween,
    gcalAutoMembers, gcalIsExcluded, gcalWhoLabel, contactLink, maskContact,
    savingStatus, isPhotoAvatar, AVATAR_CHARS };
}
if (typeof document !== "undefined") boot();
