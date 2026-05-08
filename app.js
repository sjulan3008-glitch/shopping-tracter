// app.js - Shopping Tracker PWA (Firebase Firestore Realtime Sync)

// ─── Firebase Config ───────────────────────────────────────────────────────────
const FIREBASE_CONFIG = {
  apiKey: "AIzaSyA6DDTvyxV-SIPzHenUfwKLJH2rO-uFMFQ",
  authDomain: "shopping-tracter.firebaseapp.com",
  projectId: "shopping-tracter",
  storageBucket: "shopping-tracter.firebasestorage.app",
  messagingSenderId: "793745285713",
  appId: "1:793745285713:web:65256b8ce9196d11570e70"
};

// ─── Constants ────────────────────────────────────────────────────────────────
const STORAGE_KEY = 'shopping_records_v1';
const COLLECTION  = 'purchases';
const STORES      = ['네이버','카카오','쿠팡','GS','롯데','CJ','NS','현대','공영','홈&쇼핑','쇼핑엔티','KT','이마트','SK','신세계'];

// ─── State ────────────────────────────────────────────────────────────────────
let db           = null;
let useFirestore = false;
let records      = [];          // in-memory cache (Firestore + fallback)
let unsubscribe  = null;        // onSnapshot cleanup handle
let currentYear  = new Date().getFullYear();
let currentMonth = new Date().getMonth() + 1;
let editingId    = null;
let formOpen     = false;

// ─── Firebase init ────────────────────────────────────────────────────────────
function initFirebase() {
  try {
    firebase.initializeApp(FIREBASE_CONFIG);
    db = firebase.firestore();

    // Offline persistence (IndexedDB cache)
    db.enablePersistence({ synchronizeTabs: true }).catch(err => {
      if (err.code !== 'failed-precondition' && err.code !== 'unimplemented') {
        console.warn('Persistence error:', err);
      }
    });

    useFirestore = true;
    setSyncStatus('connecting');
    startRealtimeSync();
  } catch (err) {
    console.warn('Firebase init failed, falling back to localStorage:', err);
    useFirestore = false;
    loadFromLocalStorage();
    render();
  }
}

// ─── Sync status indicator ────────────────────────────────────────────────────
function setSyncStatus(status) {
  const el = document.getElementById('sync-indicator');
  if (!el) return;
  el.className = 'sync-indicator sync-' + status;
  el.title = { connecting: '연결 중…', online: '실시간 동기화 중', offline: '오프라인 모드' }[status] || '';
}

// ─── Realtime listener (onSnapshot) ──────────────────────────────────────────
function startRealtimeSync() {
  if (unsubscribe) unsubscribe();

  unsubscribe = db.collection(COLLECTION)
    .orderBy('date', 'desc')
    .onSnapshot(
      snapshot => {
        records = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        saveToLocalStorage();   // keep localStorage in sync as fallback
        setSyncStatus('online');
        render();
      },
      err => {
        console.warn('onSnapshot error:', err);
        setSyncStatus('offline');
        loadFromLocalStorage();
        render();
      }
    );
}

// ─── LocalStorage (fallback) ──────────────────────────────────────────────────
function loadFromLocalStorage() {
  try {
    const data = localStorage.getItem(STORAGE_KEY);
    records = data ? JSON.parse(data) : [];
  } catch {
    records = [];
  }
}

function saveToLocalStorage() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
  } catch { /* quota exceeded – ignore */ }
}

// ─── CRUD (Firestore primary / localStorage fallback) ─────────────────────────
async function addRecord(data) {
  const id = generateId();
  if (useFirestore) {
    try {
      await db.collection(COLLECTION).doc(id).set({ ...data, createdAt: firebase.firestore.FieldValue.serverTimestamp() });
      return; // onSnapshot will refresh UI
    } catch (err) {
      console.warn('Firestore add failed, writing to localStorage:', err);
      setSyncStatus('offline');
    }
  }
  // fallback
  records.unshift({ id, ...data });
  saveToLocalStorage();
  render();
}

async function updateRecord(id, data) {
  if (useFirestore) {
    try {
      await db.collection(COLLECTION).doc(id).update({ ...data, updatedAt: firebase.firestore.FieldValue.serverTimestamp() });
      return;
    } catch (err) {
      console.warn('Firestore update failed, writing to localStorage:', err);
      setSyncStatus('offline');
    }
  }
  const idx = records.findIndex(r => r.id === id);
  if (idx !== -1) records[idx] = { ...records[idx], ...data };
  saveToLocalStorage();
  render();
}

async function removeRecord(id) {
  if (useFirestore) {
    try {
      await db.collection(COLLECTION).doc(id).delete();
      return;
    } catch (err) {
      console.warn('Firestore delete failed, removing from localStorage:', err);
      setSyncStatus('offline');
    }
  }
  records = records.filter(r => r.id !== id);
  saveToLocalStorage();
  render();
}

// ─── Utility ──────────────────────────────────────────────────────────────────
function formatPrice(num) {
  if (!num && num !== 0) return '';
  return num.toLocaleString('ko-KR') + '원';
}

function formatDate(dateStr) {
  if (!dateStr) return '';
  const [, m, d] = dateStr.split('-');
  return `${m}/${d}`;
}

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

function monthLabel(y, m) { return `${y}년 ${m}월`; }

function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2);
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g,'&amp;').replace(/</g,'&lt;')
    .replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// ─── Filter & stats ───────────────────────────────────────────────────────────
function getFilteredRecords() {
  const prefix = `${currentYear}-${String(currentMonth).padStart(2,'0')}`;
  return records
    .filter(r => r.date && r.date.startsWith(prefix))
    .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
}

function calcStats(list) {
  const total = list.reduce((s,r) => s + (r.price||0), 0);
  const cash  = list.filter(r => r.payment === 'cash').reduce((s,r) => s + (r.price||0), 0);
  const card  = list.filter(r => r.payment === 'card').reduce((s,r) => s + (r.price||0), 0);
  return { total, cash, card, count: list.length };
}

// ─── Render ───────────────────────────────────────────────────────────────────
function renderStats(stats) {
  document.getElementById('stat-total').textContent = formatPrice(stats.total);
  document.getElementById('stat-count').textContent = stats.count + '건';
  document.getElementById('stat-cash').textContent  = formatPrice(stats.cash);
  document.getElementById('stat-card').textContent  = formatPrice(stats.card);
}

function renderMonthDisplay() {
  document.getElementById('month-display').textContent = monthLabel(currentYear, currentMonth);
}

function renderList(list) {
  const container = document.getElementById('purchase-list');
  if (list.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">🛍️</div>
        <p>이 달의 구매 기록이 없습니다</p>
      </div>`;
    return;
  }
  container.innerHTML = list.map(r => `
    <div class="purchase-card" data-id="${r.id}">
      <div class="card-top">
        <div class="card-name">${escapeHtml(r.name)}</div>
        <div class="card-price">${formatPrice(r.price)}</div>
      </div>
      <div class="card-meta">
        <span class="meta-badge badge-date">📅 ${formatDate(r.date)}</span>
        <span class="meta-badge badge-store">🏪 ${escapeHtml(r.store)}</span>
        <span class="meta-badge ${r.payment === 'cash' ? 'badge-cash' : 'badge-card'}">
          ${r.payment === 'cash' ? '💵 현금' : '💳 카드'}
        </span>
      </div>
      <div class="card-actions">
        <button class="btn-edit"   onclick="startEdit('${r.id}')">✏️ 수정</button>
        <button class="btn-delete" onclick="deleteRecord('${r.id}')">🗑️ 삭제</button>
      </div>
    </div>
  `).join('');
}

function render() {
  const list  = getFilteredRecords();
  const stats = calcStats(list);
  renderStats(stats);
  renderMonthDisplay();
  renderList(list);
}

// ─── Form ─────────────────────────────────────────────────────────────────────
function openForm(mode = 'add') {
  formOpen = true;
  document.getElementById('form-panel').classList.remove('hidden');
  document.getElementById('btn-add-toggle').querySelector('span').textContent = '닫기';
  document.getElementById('form-header-label').textContent =
    mode === 'edit' ? '✏️  구매 기록 수정' : '➕  새 구매 기록 추가';
}

function closeForm() {
  formOpen   = false;
  editingId  = null;
  document.getElementById('form-panel').classList.add('hidden');
  document.getElementById('btn-add-toggle').querySelector('span').textContent = '구매 추가';
  resetForm();
}

function resetForm() {
  document.getElementById('f-name').value  = '';
  document.getElementById('f-date').value  = todayStr();
  document.getElementById('f-store').value = STORES[0];
  document.getElementById('f-price').value = '';
  document.getElementById('f-payment-card').checked = true;
}

function populateForm(r) {
  document.getElementById('f-name').value  = r.name;
  document.getElementById('f-date').value  = r.date;
  document.getElementById('f-store').value = r.store;
  document.getElementById('f-price').value = r.price;
  document.getElementById(r.payment === 'cash' ? 'f-payment-cash' : 'f-payment-card').checked = true;
}

function getFormData() {
  const name     = document.getElementById('f-name').value.trim();
  const date     = document.getElementById('f-date').value;
  const store    = document.getElementById('f-store').value;
  const priceRaw = document.getElementById('f-price').value.replace(/,/g,'');
  const price    = parseInt(priceRaw, 10);
  const payment  = document.querySelector('input[name="payment"]:checked').value;

  if (!name)                      { showToast('상품명을 입력해주세요'); return null; }
  if (!date)                      { showToast('날짜를 선택해주세요');   return null; }
  if (isNaN(price) || price <= 0) { showToast('올바른 가격을 입력해주세요'); return null; }

  return { name, date, store, price, payment };
}

// ─── Actions ──────────────────────────────────────────────────────────────────
async function saveRecord() {
  const data = getFormData();
  if (!data) return;

  if (editingId) {
    await updateRecord(editingId, data);
    showToast('수정되었습니다 ✓');
  } else {
    await addRecord(data);
    showToast('추가되었습니다 ✓');
  }

  closeForm();
  const [y, m] = data.date.split('-').map(Number);
  currentYear  = y;
  currentMonth = m;
  render();
}

function startEdit(id) {
  const r = records.find(r => r.id === id);
  if (!r) return;
  editingId = id;
  openForm('edit');
  populateForm(r);
}

async function deleteRecord(id) {
  if (!confirm('이 기록을 삭제하시겠습니까?')) return;
  await removeRecord(id);
  showToast('삭제되었습니다');
}

// ─── Month navigation ─────────────────────────────────────────────────────────
function prevMonth() {
  currentMonth--;
  if (currentMonth < 1) { currentMonth = 12; currentYear--; }
  render();
}

function nextMonth() {
  const now = new Date();
  if (currentYear === now.getFullYear() && currentMonth === now.getMonth() + 1) return;
  currentMonth++;
  if (currentMonth > 12) { currentMonth = 1; currentYear++; }
  render();
}

// ─── Price input formatter ────────────────────────────────────────────────────
function handlePriceInput(e) {
  let val = e.target.value.replace(/[^0-9]/g,'');
  e.target.value = val ? parseInt(val, 10).toLocaleString('ko-KR') : '';
}

// ─── Toast ────────────────────────────────────────────────────────────────────
let toastTimer = null;
function showToast(msg) {
  const toast = document.getElementById('toast');
  toast.textContent = msg;
  toast.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2200);
}

// ─── Init ─────────────────────────────────────────────────────────────────────
function populateStoreSelect() {
  const sel = document.getElementById('f-store');
  sel.innerHTML = STORES.map(s => `<option value="${s}">${s}</option>`).join('');
}

function bindEvents() {
  document.getElementById('btn-add-toggle').addEventListener('click', () => {
    formOpen ? closeForm() : openForm('add');
  });
  document.getElementById('btn-cancel').addEventListener('click', closeForm);
  document.getElementById('btn-save').addEventListener('click', saveRecord);
  document.getElementById('btn-prev-month').addEventListener('click', prevMonth);
  document.getElementById('btn-next-month').addEventListener('click', nextMonth);
  document.getElementById('f-price').addEventListener('input', handlePriceInput);

  document.getElementById('form-panel').addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.tagName !== 'SELECT') saveRecord();
    if (e.key === 'Escape') closeForm();
  });
}

function registerSW() {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/service-worker.js').catch(() => {});
    });
  }
}

document.addEventListener('DOMContentLoaded', () => {
  populateStoreSelect();
  bindEvents();
  resetForm();
  registerSW();
  initFirebase();   // Firebase starts realtime sync; falls back to localStorage on error
});