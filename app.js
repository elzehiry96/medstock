'use strict';

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const AR_DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const CUR = 'ج.م';

const pad = (n) => String(n).padStart(2, '0');
const isoOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayISO = () => isoOf(new Date());
const parseISO = (iso) => {
    const [y, m, d] = String(iso || '').split('-').map(Number);
    return new Date(y || 1970, (m || 1) - 1, d || 1);
};
const arNum = (value) => String(value).replace(/[0-9]/g, (digit) => '٠١٢٣٤٥٦٧٨٩'[Number(digit)]);
const fmtDate = (iso) => (iso
    ? `${AR_DAYS[parseISO(iso).getDay()]} ${arNum(parseISO(iso).getDate())} ${AR_MONTHS[parseISO(iso).getMonth()]}`
    : 'من غير تاريخ');
const shortDate = (iso) => (iso ? `${arNum(parseISO(iso).getDate())} ${AR_MONTHS[parseISO(iso).getMonth()]}` : '');
const signed = (n) => {
    const value = Number(n || 0);
    const text = Math.abs(value).toLocaleString('en-US', { maximumFractionDigits: 2 });
    return value < 0 ? `\u2212${text}` : text;
};
const money = (n) => `${signed(n)} ${CUR}`;
const qty = (n) => signed(n);
const monthStartISO = () => {
    const now = new Date();
    return isoOf(new Date(now.getFullYear(), now.getMonth(), 1));
};
const monthEndISO = () => {
    const now = new Date();
    return isoOf(new Date(now.getFullYear(), now.getMonth() + 1, 0));
};
const esc = (value) => String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const uid = (prefix) => `${prefix}${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`;
const inRange = (date, from, to) => {
    if (!date) return false;
    if (from && date < from) return false;
    if (to && date > to) return false;
    return true;
};

/* ------------------------------------------------------------------ */
/* Storage                                                             */
/* ------------------------------------------------------------------ */

const DB_NAME = 'medstock';
const STORE = 'kv';
const KEY = 'data';
let storageKind = 'idb';

const emptyDb = () => ({
    products: [
        { id: 'p-botox', name: 'بوتكس', price: 0 },
        { id: 'p-filler', name: 'فيلر', price: 0 },
        { id: 'p-meso', name: 'ميزو', price: 0 },
    ],
    doctors: [],
    ins: [],
    outs: [],
    payments: [],
});

let db = emptyDb();

function openDb() {
    return new Promise((resolve, reject) => {
        if (!('indexedDB' in window)) { reject(new Error('no idb')); return; }
        const request = indexedDB.open(DB_NAME, 1);
        request.onupgradeneeded = () => {
            const idb = request.result;
            if (!idb.objectStoreNames.contains(STORE)) idb.createObjectStore(STORE);
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error('idb error'));
    });
}

async function loadData() {
    try {
        const idb = await Promise.race([
            openDb(),
            new Promise((resolve, reject) => setTimeout(() => reject(new Error('idb timeout')), 3000)),
        ]);
        const value = await new Promise((resolve, reject) => {
            const tx = idb.transaction(STORE, 'readonly');
            const get = tx.objectStore(STORE).get(KEY);
            get.onsuccess = () => resolve(get.result);
            get.onerror = () => reject(get.error);
        });
        storageKind = 'idb';
        return value || null;
    } catch (error) {
        storageKind = 'local';
        try {
            const raw = localStorage.getItem(KEY);
            return raw ? JSON.parse(raw) : null;
        } catch (inner) {
            return null;
        }
    }
}

async function saveData() {
    const payload = {
        products: db.products,
        doctors: db.doctors,
        ins: db.ins,
        outs: db.outs,
        payments: db.payments,
        savedAt: new Date().toISOString(),
    };
    try { localStorage.setItem('ms-local-saved-at', payload.savedAt); } catch (error) { /* ignore */ }
    if (storageKind === 'idb') {
        try {
            const idb = await openDb();
            await new Promise((resolve, reject) => {
                const tx = idb.transaction(STORE, 'readwrite');
                tx.objectStore(STORE).put(payload, KEY);
                tx.oncomplete = () => resolve();
                tx.onerror = () => reject(tx.error);
            });
            return;
        } catch (error) {
            storageKind = 'local';
        }
    }
    try {
        localStorage.setItem(KEY, JSON.stringify(payload));
    } catch (error) {
        console.warn('تعذر الحفظ', error);
    }
}

/* ------------------------------------------------------------------ */
/* Normalising incoming data                                           */
/* ------------------------------------------------------------------ */

function normalizeProduct(raw) {
    return {
        id: String((raw && raw.id) || uid('p')),
        name: String((raw && raw.name) || '').trim() || 'منتج من غير اسم',
        price: Number(raw && raw.price) || 0,
    };
}

function normalizeDoctor(raw) {
    return {
        id: String((raw && raw.id) || uid('d')),
        name: String((raw && raw.name) || '').trim() || 'دكتور من غير اسم',
        clinic: String((raw && raw.clinic) || ''),
        address: String((raw && raw.address) || ''),
        phone: String((raw && raw.phone) || ''),
    };
}

function normalizeIn(raw) {
    return {
        id: String((raw && raw.id) || uid('i')),
        productId: String((raw && raw.productId) || ''),
        qty: Number(raw && raw.qty) || 0,
        date: String((raw && raw.date) || ''),
        batch: String((raw && raw.batch) || ''),
        expiry: String((raw && raw.expiry) || ''),
        unitCost: Number(raw && raw.unitCost) || 0,
        createdAt: String((raw && raw.createdAt) || ''),
    };
}

function normalizeOut(raw) {
    return {
        id: String((raw && raw.id) || uid('o')),
        productId: String((raw && raw.productId) || ''),
        doctorId: String((raw && raw.doctorId) || ''),
        qty: Number(raw && raw.qty) || 0,
        date: String((raw && raw.date) || ''),
        unitPrice: Number(raw && raw.unitPrice) || 0,
        note: String((raw && raw.note) || ''),
        createdAt: String((raw && raw.createdAt) || ''),
    };
}

function normalizePay(raw) {
    return {
        id: String((raw && raw.id) || uid('y')),
        doctorId: String((raw && raw.doctorId) || ''),
        amount: Number(raw && raw.amount) || 0,
        date: String((raw && raw.date) || ''),
        method: String((raw && raw.method) || ''),
        note: String((raw && raw.note) || ''),
        createdAt: String((raw && raw.createdAt) || ''),
    };
}

function applyIncoming(raw) {
    const next = {
        products: Array.isArray(raw && raw.products) ? raw.products.map(normalizeProduct) : [],
        doctors: Array.isArray(raw && raw.doctors) ? raw.doctors.map(normalizeDoctor) : [],
        ins: Array.isArray(raw && raw.ins) ? raw.ins.map(normalizeIn) : [],
        outs: Array.isArray(raw && raw.outs) ? raw.outs.map(normalizeOut) : [],
        payments: Array.isArray(raw && raw.payments) ? raw.payments.map(normalizePay) : [],
    };
    return next;
}

/* ------------------------------------------------------------------ */
/* Derived numbers                                                     */
/* ------------------------------------------------------------------ */

const productById = (id) => db.products.find((product) => product.id === id) || null;
const doctorById = (id) => db.doctors.find((doctor) => doctor.id === id) || null;
const productName = (id) => {
    const found = productById(id);
    return found ? found.name : 'منتج محذوف';
};
const doctorName = (id) => {
    const found = doctorById(id);
    return found ? found.name : 'دكتور محذوف';
};

const inQty = (productId) => db.ins
    .filter((entry) => entry.productId === productId)
    .reduce((total, entry) => total + (Number(entry.qty) || 0), 0);

const outQty = (productId) => db.outs
    .filter((entry) => entry.productId === productId)
    .reduce((total, entry) => total + (Number(entry.qty) || 0), 0);

const remainingOf = (productId) => inQty(productId) - outQty(productId);

/* Average cost of what actually came in with a cost; a product with no cost entered
   falls back to its sale price, so the stock value is never silently zero. */
function unitCostOf(productId) {
    const rows = db.ins.filter((entry) => entry.productId === productId && Number(entry.unitCost) > 0);
    if (!rows.length) return { value: Number((productById(productId) || {}).price) || 0, fromCost: false };
    const totalQty = rows.reduce((total, entry) => total + (Number(entry.qty) || 0), 0);
    const totalCost = rows.reduce((total, entry) => total + (Number(entry.qty) || 0) * (Number(entry.unitCost) || 0), 0);
    if (!totalQty) return { value: Number((productById(productId) || {}).price) || 0, fromCost: false };
    return { value: totalCost / totalQty, fromCost: true };
}

const stockValueOf = (productId) => remainingOf(productId) * unitCostOf(productId).value;

const totalStockValue = () => db.products.reduce((total, product) => total + stockValueOf(product.id), 0);
const totalRemaining = () => db.products.reduce((total, product) => total + remainingOf(product.id), 0);

const outAmount = (entry) => (Number(entry.qty) || 0) * (Number(entry.unitPrice) || 0);
const chargedFor = (doctorId) => db.outs
    .filter((entry) => entry.doctorId === doctorId)
    .reduce((total, entry) => total + outAmount(entry), 0);
const paidFor = (doctorId) => db.payments
    .filter((entry) => entry.doctorId === doctorId)
    .reduce((total, entry) => total + (Number(entry.amount) || 0), 0);
const balanceFor = (doctorId) => chargedFor(doctorId) - paidFor(doctorId);

function totalsForDoctors() {
    let owed = 0;
    let advance = 0;
    let owing = 0;
    db.doctors.forEach((doctor) => {
        const balance = balanceFor(doctor.id);
        if (balance > 0) { owed += balance; owing += 1; }
        if (balance < 0) advance += -balance;
    });
    return { owed, advance, owing, net: owed - advance };
}

/* Every withdrawal and payment for one doctor, oldest first, carrying the balance after each row. */
function ledgerFor(doctorId) {
    const rows = [];
    db.outs.filter((entry) => entry.doctorId === doctorId).forEach((entry) => {
        rows.push({
            kind: 'out',
            id: entry.id,
            date: entry.date,
            at: entry.createdAt || '',
            amount: outAmount(entry),
            title: productName(entry.productId),
            detail: `${qty(entry.qty)} × ${money(entry.unitPrice)}`,
            note: entry.note || '',
        });
    });
    db.payments.filter((entry) => entry.doctorId === doctorId).forEach((entry) => {
        rows.push({
            kind: 'pay',
            id: entry.id,
            date: entry.date,
            at: entry.createdAt || '',
            amount: -(Number(entry.amount) || 0),
            title: 'دفعة',
            detail: entry.method || 'كاش',
            note: entry.note || '',
        });
    });
    rows.sort((a, b) => {
        if (a.date !== b.date) return a.date < b.date ? -1 : 1;
        return (a.at || '') < (b.at || '') ? -1 : 1;
    });
    let running = 0;
    rows.forEach((row) => { running += row.amount; row.balance = running; });
    return rows;
}

/* ------------------------------------------------------------------ */
/* UI state                                                            */
/* ------------------------------------------------------------------ */

const ui = {
    tab: 'stock',
    product: null,
    doctor: null,
    form: null,
    draft: {},
    note: '',
    error: '',
    confirm: null,
    backupOpen: false,
    codeDraft: '',
    range: { from: monthStartISO(), to: monthEndISO() },
    installDismissed: false,
    more: false,
};

const app = document.getElementById('app');
let installPrompt = null;

function standaloneMode() {
    try {
        if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) return true;
        if (window.navigator.standalone === true) return true;
    } catch (error) { /* ignore */ }
    return false;
}

(function ensureInstallStyles() {
    if (document.getElementById('sa-install-style')) return;
    const style = document.createElement('style');
    style.id = 'sa-install-style';
    style.textContent = '.sa-install{margin:0;padding:14px 16px;border-radius:18px;border:1px solid var(--ma-line);background:var(--ma-surface);box-shadow:var(--ma-shadow-soft)}'
        + '.sa-install-note{margin:0 0 10px;font-size:13.5px;line-height:1.7;color:var(--ma-ink-2)}'
        + '.sa-install-btn{width:100%}';
    document.head.appendChild(style);
})();

function installBanner() {
    if (!installPrompt || ui.installDismissed || standaloneMode()) return '';
    return `<section class="sa-install" aria-label="ثبّت التطبيق">
      <p class="sa-install-note">افتح المخزن من على شاشتك زي أي أبلكيشن، من غير ما تدور في قايمة المتصفح.</p>
      <div class="sa-actions">
        <button type="button" class="sa-btn sa-install-btn" data-act="install-app">ثبّت التطبيق على شاشتك</button>
        <button type="button" class="sa-btn is-ghost is-compact" data-act="dismiss-install">مش دلوقتي</button>
      </div>
    </section>`;
}

/* ------------------------------------------------------------------ */
/* Building blocks                                                     */
/* ------------------------------------------------------------------ */

const logo = `<svg class="sa-logo" viewBox="0 0 72 72" role="img" aria-label="MedStock">
  <circle cx="36" cy="36" r="36" fill="#4D3533"></circle>
  <circle cx="36" cy="36" r="29" fill="#73A89A"></circle>
  <g fill="#FCF8F3">
    <rect x="18" y="30" width="36" height="24" rx="5" opacity="0.95"></rect>
    <rect x="26" y="22" width="20" height="10" rx="4" opacity="0.8"></rect>
  </g>
  <path d="M36 36v12M30 42h12" stroke="#4D3533" stroke-width="3.4" stroke-linecap="round"></path>
</svg>`;

function header() {
    return `<header class="sa-hero">
    <div class="sa-brand">${logo}
      <div class="sa-brand-text">
        <h1 class="sa-brand-name">MedStock HUB</h1>
        <p class="sa-brand-sub">مخزن المنتجات وحسابات الأطباء</p>
      </div>
    </div>
    <p class="sa-brand-start">البداية: <span style="direction:ltr;unicode-bidi:bidi-override">٢٣-١٢-٢٠٢٦</span></p>
  </header>`;
}

function groupBox(title, body, extraHead) {
    return `<section class="sa-group">
    <div class="sa-group-head"><span class="sa-group-title">${esc(title)}</span>${extraHead || ''}</div>
    ${body}
  </section>`;
}

function facts(items) {
    const rows = items.filter((item) => item && item.value !== '' && item.value != null);
    if (!rows.length) return '';
    return `<div class="sa-facts">${rows.map((item) => `<div class="sa-fact">
      <span class="sa-fact-label">${esc(item.label)}</span>
      <span class="sa-fact-value">${esc(item.value)}</span>
    </div>`).join('')}</div>`;
}

function notice() {
    if (ui.error) return `<p class="sa-error">${esc(ui.error)}</p>`;
    if (ui.note) return `<p class="sa-ok">${esc(ui.note)}</p>`;
    return '';
}

function tabsBar() {
    const tabs = [
        { id: 'stock', label: 'المخزن', value: `${db.products.length} منتج` },
        { id: 'out', label: 'الصرف', value: `${db.outs.length} عملية` },
        { id: 'doctors', label: 'الأطباء', value: `مستحق ${money(totalsForDoctors().owed)}` },
        { id: 'move', label: 'الحركة', value: 'بالتواريخ' },
        { id: 'totals', label: 'الإجماليات', value: `مخزون ${money(totalStockValue())}` },
    ];
    return `<div class="sa-tabs" role="tablist">
    ${tabs.map((tab) => `<button type="button" role="tab" class="sa-tab${ui.tab === tab.id ? ' is-on' : ''}" aria-selected="${ui.tab === tab.id}" data-act="tab" data-id="${tab.id}" data-tab="${tab.id}">
      <span class="sa-tab-label">${esc(tab.label)}</span>
      <span class="sa-tab-value">${esc(tab.value)}</span>
    </button>`).join('')}
  </div>`;
}

function backButton(act, label) {
    return `<button type="button" class="sa-back" data-act="${act}">‹ ${esc(label)}</button>`;
}

function emptyLine(text) {
    return `<p class="sa-empty">${esc(text)}</p>`;
}

function confirmRow(kind, id, label) {
    const on = ui.confirm && ui.confirm.kind === kind && ui.confirm.id === id;
    if (on) {
        return `<div class="sa-actions">
      <button class="sa-btn is-secondary is-compact" data-act="do-delete" data-kind="${kind}" data-id="${id}">متأكد؟ امسح</button>
      <button class="sa-btn is-ghost is-compact" data-act="cancel-delete">إلغاء</button>
    </div>`;
    }
    return `<div class="sa-actions"><button class="sa-btn is-ghost is-compact" data-act="ask-delete" data-kind="${kind}" data-id="${id}">${esc(label || 'حذف')}</button></div>`;
}

/* ------------------------------------------------------------------ */
/* Screen: stock                                                       */
/* ------------------------------------------------------------------ */

function productCard(product) {
    const remaining = remainingOf(product.id);
    const inside = inQty(product.id);
    const outside = outQty(product.id);
    const badges = [];
    if (!inside && !outside) badges.push('<span class="sa-badge is-unpaid">لسه مفيش وارد</span>');
    else if (remaining < 0) badges.push('<span class="sa-badge is-unpaid">الرصيد بالسالب</span>');
    else if (remaining === 0) badges.push('<span class="sa-badge is-unpaid">خلص</span>');
    else badges.push(`<span class="sa-badge is-paid">${qty(remaining)} متاح</span>`);
    if (!product.price) badges.push('<span class="sa-badge is-unpaid">من غير سعر بيع</span>');
    return `<button type="button" class="sa-card-click" data-act="open-product" data-id="${product.id}">
      <div class="sa-card-top">
        <span class="sa-name">${esc(product.name)}</span>
        <span class="sa-amount">${qty(remaining)}</span>
      </div>
      <div class="sa-meta">داخل ${qty(inside)} · خارج ${qty(outside)}${product.price ? ` · سعر البيع ${money(product.price)}` : ''}</div>
      <div class="sa-badges">${badges.join('')}</div>
    </button>`;
}

function stockTab() {
    const list = db.products.length
        ? `<div class="sa-list">${db.products.map(productCard).join('')}</div>`
        : emptyLine('مفيش منتجات لسه. اضغط «أضف منتج» واكتب اسمه وسعر البيع.');
    const actions = `<div class="sa-actions">
      <button class="sa-btn" data-act="open-form" data-form="in">وارد جديد</button>
      <button class="sa-btn is-secondary" data-act="open-form" data-form="product">أضف منتج</button>
    </div>`;
    return groupBox('المخزن', `${list}${actions}`);
}

function productScreen() {
    const product = productById(ui.product);
    if (!product) { ui.product = null; return stockTab(); }
    const remaining = remainingOf(product.id);
    const cost = unitCostOf(product.id);
    const head = `<div class="sa-card">
      <div class="sa-card-top">
        <span class="sa-name">${esc(product.name)}</span>
        <span class="sa-amount">${qty(remaining)} متاح</span>
      </div>
      <div class="sa-badges">
        ${remaining < 0 ? '<span class="sa-badge is-unpaid">الرصيد بالسالب — فيه صرف مش متسجل</span>' : ''}
      </div>
    </div>`;
    const numbers = facts([
        { label: 'داخل المخزن', value: qty(inQty(product.id)) },
        { label: 'اللي خرج', value: qty(outQty(product.id)) },
        { label: 'المتبقي', value: qty(remaining) },
        { label: 'سعر البيع', value: product.price ? money(product.price) : 'مش محدد' },
        { label: 'متوسط التكلفة', value: cost.fromCost ? money(Math.round(cost.value * 100) / 100) : 'مش متسجل' },
        { label: 'قيمة المتبقي', value: money(Math.round(stockValueOf(product.id) * 100) / 100) },
    ]);
    const actions = `<div class="sa-actions">
      <button class="sa-btn" data-act="open-form" data-form="in" data-product="${product.id}">وارد جديد</button>
      <button class="sa-btn is-secondary" data-act="open-form" data-form="out" data-product="${product.id}">صرف منه</button>
      <button class="sa-btn is-ghost is-compact" data-act="edit-product" data-id="${product.id}">تعديل الاسم والسعر</button>
    </div>`;

    const moves = [];
    db.ins.filter((entry) => entry.productId === product.id).forEach((entry) => {
        moves.push({ kind: 'in', id: entry.id, date: entry.date, qty: entry.qty, text: `وارد${entry.batch ? ` · تشغيلة ${entry.batch}` : ''}${entry.expiry ? ` · ينتهي ${shortDate(entry.expiry)}` : ''}${entry.unitCost ? ` · تكلفة ${money(entry.unitCost)}` : ''}` });
    });
    db.outs.filter((entry) => entry.productId === product.id).forEach((entry) => {
        moves.push({ kind: 'out', id: entry.id, date: entry.date, qty: -entry.qty, text: `صرف لـ ${doctorName(entry.doctorId)} · ${money(entry.unitPrice)}` });
    });
    moves.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    const history = moves.length
        ? `<div class="sa-facts">${moves.slice(0, ui.more ? moves.length : 30).map((move) => `<div class="sa-fact">
            <span class="sa-fact-label">${esc(fmtDate(move.date))}<br><span class="sa-hint">${esc(move.text)}</span></span>
            <span class="sa-fact-value" style="color:${move.kind === 'in' ? 'var(--ma-teal-deep)' : 'var(--ma-ink)'}">${move.qty > 0 ? '+' : '−'}${qty(Math.abs(move.qty))}</span>
          </div>`).join('')}</div>`
        : emptyLine('مفيش حركة على المنتج ده لسه.');
    const more = moves.length > 30
        ? `<div class="sa-actions"><button class="sa-btn is-ghost is-compact" data-act="toggle-more">${ui.more ? 'اقفل الباقي' : `شوف الباقي (${moves.length - 30})`}</button></div>`
        : '';

    return `${backButton('back-stock', 'رجوع للمخزن')}
    ${head}${numbers}${actions}
    ${groupBox('حركة المنتج', `${history}${more}`)}`;
}

/* ------------------------------------------------------------------ */
/* Screen: out (withdrawals)                                           */
/* ------------------------------------------------------------------ */

function rangeBox() {
    return `<div class="sa-form-inset">
    <div class="sa-form">
      <div class="sa-control"><label class="sa-label" for="range-from">من تاريخ</label>
        <input class="sa-field" type="date" id="range-from" value="${esc(ui.range.from)}"></div>
      <div class="sa-control"><label class="sa-label" for="range-to">لتاريخ</label>
        <input class="sa-field" type="date" id="range-to" value="${esc(ui.range.to)}"></div>
      <div class="sa-actions">
        <button class="sa-btn is-secondary is-compact" data-act="range-month">الشهر ده</button>
        <button class="sa-btn is-ghost is-compact" data-act="range-all">كل الفترة</button>
        <button class="sa-btn is-teal is-compact" data-act="range-apply">طبّق</button>
      </div>
    </div>
  </div>`;
}

function outTab() {
    const rows = db.outs
        .filter((entry) => inRange(entry.date, ui.range.from, ui.range.to))
        .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    const total = rows.reduce((sum, entry) => sum + outAmount(entry), 0);
    const units = rows.reduce((sum, entry) => sum + (Number(entry.qty) || 0), 0);
    const summary = facts([
        { label: 'قيمة الصرف في الفترة', value: money(total) },
        { label: 'عدد الوحدات', value: qty(units) },
        { label: 'عدد العمليات', value: qty(rows.length) },
    ]);
    const list = rows.length
        ? `<div class="sa-list">${rows.map((entry) => `<div class="sa-card">
            <div class="sa-card-top">
              <span class="sa-name">${esc(doctorName(entry.doctorId))}</span>
              <span class="sa-amount">${money(outAmount(entry))}</span>
            </div>
            <div class="sa-meta">${esc(productName(entry.productId))} · ${qty(entry.qty)} × ${money(entry.unitPrice)} · ${esc(fmtDate(entry.date))}</div>
            ${entry.note ? `<div class="sa-text">${esc(entry.note)}</div>` : ''}
            ${confirmRow('out', entry.id, 'حذف العملية')}
          </div>`).join('')}</div>`
        : emptyLine('مفيش صرف في الفترة دي.');
    const actions = `<div class="sa-actions"><button class="sa-btn" data-act="open-form" data-form="out">صرف جديد</button></div>`;
    return groupBox('الصرف', `${rangeBox()}${summary}${actions}${list}`);
}

/* ------------------------------------------------------------------ */
/* Screen: doctors                                                     */
/* ------------------------------------------------------------------ */

function doctorCard(doctor) {
    const balance = balanceFor(doctor.id);
    const label = balance > 0 ? `${money(balance)} عليه` : balance < 0 ? `${money(-balance)} دفع زيادة` : 'مسدد';
    const last = ledgerFor(doctor.id).slice(-1)[0];
    return `<button type="button" class="sa-card-click" data-act="open-doctor" data-id="${doctor.id}">
      <div class="sa-card-top">
        <span class="sa-name">${esc(doctor.name)}</span>
        <span class="sa-amount ${balance > 0 ? 'is-due' : 'is-paid'}">${esc(label)}</span>
      </div>
      <div class="sa-meta">${esc(doctor.clinic || 'من غير عيادة')}${doctor.phone ? ` · ${esc(doctor.phone)}` : ''}${last ? ` · آخر حركة ${esc(shortDate(last.date))}` : ''}</div>
    </button>`;
}

function doctorsTab() {
    const totals = totalsForDoctors();
    const summary = facts([
        { label: 'إجمالي المستحق على الأطباء', value: money(totals.owed) },
        { label: 'عدد الأطباء اللي عليهم فلوس', value: qty(totals.owing) },
        ...(totals.advance ? [{ label: 'دفع زيادة (رصيد ليهم)', value: money(totals.advance) }] : []),
    ]);
    const list = db.doctors.length
        ? `<div class="sa-list">${db.doctors
            .slice()
            .sort((a, b) => balanceFor(b.id) - balanceFor(a.id) || a.name.localeCompare(b.name, 'ar'))
            .map(doctorCard).join('')}</div>`
        : emptyLine('مفيش أطباء لسه. اضغط «أضف دكتور».');
    const actions = `<div class="sa-actions">
      <button class="sa-btn" data-act="open-form" data-form="doctor">أضف دكتور</button>
      <button class="sa-btn is-secondary" data-act="open-form" data-form="pay">تسجيل دفعة</button>
    </div>`;
    return groupBox('الأطباء', `${summary}${actions}${list}`);
}

function doctorScreen() {
    const doctor = doctorById(ui.doctor);
    if (!doctor) { ui.doctor = null; return doctorsTab(); }
    const balance = balanceFor(doctor.id);
    const head = `<div class="sa-card">
      <div class="sa-card-top">
        <span class="sa-name">${esc(doctor.name)}</span>
        <span class="sa-amount ${balance > 0 ? 'is-due' : 'is-paid'}">${balance > 0 ? `${money(balance)} عليه` : balance < 0 ? `${money(-balance)} دفع زيادة` : 'مسدد'}</span>
      </div>
      <div class="sa-meta">${esc(doctor.clinic || 'من غير عيادة')}</div>
    </div>`;
    const details = facts([
        { label: 'العيادة', value: doctor.clinic },
        { label: 'العنوان', value: doctor.address },
        { label: 'التليفون', value: doctor.phone },
        { label: 'إجمالي السحب', value: money(chargedFor(doctor.id)) },
        { label: 'إجمالي المدفوع', value: money(paidFor(doctor.id)) },
        { label: 'المتبقي', value: money(balance) },
    ]);
    const actions = `<div class="sa-actions">
      <button class="sa-btn" data-act="open-form" data-form="out" data-doctor="${doctor.id}">سحب جديد</button>
      <button class="sa-btn is-secondary" data-act="open-form" data-form="pay" data-doctor="${doctor.id}">دفع</button>
      <button class="sa-btn is-ghost is-compact" data-act="edit-doctor" data-id="${doctor.id}">تعديل بياناته</button>
    </div>`;

    const rows = ledgerFor(doctor.id).slice().reverse();
    const ledger = rows.length
        ? `<div class="sa-facts">${rows.map((row) => `<div class="sa-fact">
            <span class="sa-fact-label">${esc(fmtDate(row.date))}<br><span class="sa-hint">${esc(row.title)} · ${esc(row.detail)}${row.note ? ` · ${esc(row.note)}` : ''}</span></span>
            <span class="sa-fact-value" style="color:${row.amount > 0 ? 'var(--ma-ink)' : 'var(--ma-teal-deep)'}">${row.amount > 0 ? '+' : '−'}${money(Math.abs(row.amount))}<br><span class="sa-hint">الرصيد بعدها ${money(row.balance)}</span></span>
          </div>`).join('')}</div>`
        : emptyLine('مفيش سحب ولا دفع على الدكتور ده لسه.');
    return `${backButton('back-doctors', 'رجوع للأطباء')}
    ${head}${details}${actions}
    ${groupBox('كشف الحساب', ledger)}`;
}

/* ------------------------------------------------------------------ */
/* Screen: movement by date                                            */
/* ------------------------------------------------------------------ */

function movementRows() {
    const rows = [];
    db.ins.forEach((entry) => rows.push({
        kind: 'in', id: entry.id, date: entry.date, at: entry.createdAt || '',
        title: productName(entry.productId), detail: `وارد${entry.batch ? ` · تشغيلة ${entry.batch}` : ''}`,
        qty: Number(entry.qty) || 0, amount: 0,
    }));
    db.outs.forEach((entry) => rows.push({
        kind: 'out', id: entry.id, date: entry.date, at: entry.createdAt || '',
        title: productName(entry.productId), detail: `صرف لـ ${doctorName(entry.doctorId)}`,
        qty: Number(entry.qty) || 0, amount: outAmount(entry),
    }));
    db.payments.forEach((entry) => rows.push({
        kind: 'pay', id: entry.id, date: entry.date, at: entry.createdAt || '',
        title: `دفعة من ${doctorName(entry.doctorId)}`, detail: entry.method || 'كاش',
        qty: 0, amount: Number(entry.amount) || 0,
    }));
    return rows
        .filter((row) => inRange(row.date, ui.range.from, ui.range.to))
        .sort((a, b) => {
            if (a.date !== b.date) return a.date < b.date ? 1 : -1;
            return (a.at || '') < (b.at || '') ? 1 : -1;
        });
}

function moveTab() {
    const rows = movementRows();
    const inUnits = rows.filter((row) => row.kind === 'in').reduce((sum, row) => sum + row.qty, 0);
    const outUnits = rows.filter((row) => row.kind === 'out').reduce((sum, row) => sum + row.qty, 0);
    const sold = rows.filter((row) => row.kind === 'out').reduce((sum, row) => sum + row.amount, 0);
    const paid = rows.filter((row) => row.kind === 'pay').reduce((sum, row) => sum + row.amount, 0);
    const summary = facts([
        { label: 'وارد (وحدات)', value: qty(inUnits) },
        { label: 'صرف (وحدات)', value: qty(outUnits) },
        { label: 'قيمة الصرف', value: money(sold) },
        { label: 'دفعات متحصلة', value: money(paid) },
    ]);
    const labels = { in: 'وارد', out: 'صرف', pay: 'دفعة' };
    let body;
    if (!rows.length) {
        body = emptyLine('مفيش حركة في الفترة دي.');
    } else {
        const byDate = [];
        rows.forEach((row) => {
            const last = byDate[byDate.length - 1];
            if (last && last.date === row.date) last.rows.push(row);
            else byDate.push({ date: row.date, rows: [row] });
        });
        body = `<div class="sa-list">${byDate.map((day) => `<div class="sa-card">
          <div class="sa-day-head"><span>${esc(fmtDate(day.date))}</span><span>${qty(day.rows.length)} حركة</span></div>
          ${day.rows.map((row) => `<div class="sa-fact" style="border-top:1px solid var(--ma-line)">
            <span class="sa-fact-label"><span class="sa-badge ${row.kind === 'in' ? 'is-teal' : 'is-unpaid'}">${labels[row.kind]}</span> ${esc(row.title)}<br><span class="sa-hint">${esc(row.detail)}</span></span>
            <span class="sa-fact-value">${row.kind === 'pay' ? money(row.amount) : row.kind === 'out' ? `${qty(row.qty)}<br><span class="sa-hint">${money(row.amount)}</span>` : `+${qty(row.qty)}`}</span>
          </div>`).join('')}
        </div>`).join('')}</div>`;
    }
    return groupBox('الحركة بالتواريخ', `${rangeBox()}${summary}${body}`);
}

/* ------------------------------------------------------------------ */
/* Screen: totals                                                      */
/* ------------------------------------------------------------------ */

function totalsTab() {
    const totals = totalsForDoctors();
    const from = monthStartISO();
    const to = monthEndISO();
    const monthOuts = db.outs.filter((entry) => inRange(entry.date, from, to));
    const monthPays = db.payments.filter((entry) => inRange(entry.date, from, to));
    const monthUnits = monthOuts.reduce((sum, entry) => sum + (Number(entry.qty) || 0), 0);
    const monthSold = monthOuts.reduce((sum, entry) => sum + outAmount(entry), 0);
    const monthPaid = monthPays.reduce((sum, entry) => sum + (Number(entry.amount) || 0), 0);

    const perProduct = db.products.map((product) => {
        const remaining = remainingOf(product.id);
        return {
            name: product.name,
            detail: `${qty(remaining)} متاح · سعر ${product.price ? money(product.price) : 'مش محدد'}`,
            value: money(Math.round(stockValueOf(product.id) * 100) / 100),
        };
    });
    const stockRows = perProduct.length
        ? `<div class="sa-facts">${perProduct.map((row) => `<div class="sa-fact">
            <span class="sa-fact-label">${esc(row.name)}<br><span class="sa-hint">${esc(row.detail)}</span></span>
            <span class="sa-fact-value">${esc(row.value)}</span>
          </div>`).join('')}</div>`
        : emptyLine('مفيش منتجات.');

    const debtors = db.doctors
        .map((doctor) => ({ name: doctor.name, balance: balanceFor(doctor.id) }))
        .filter((row) => row.balance > 0)
        .sort((a, b) => b.balance - a.balance)
        .slice(0, 5);
    const debtorsList = debtors.length
        ? `<div class="sa-facts">${debtors.map((row) => `<div class="sa-fact">
            <span class="sa-fact-label">${esc(row.name)}</span>
            <span class="sa-fact-value">${money(row.balance)}</span>
          </div>`).join('')}</div>`
        : emptyLine('محدش عليه فلوس.');

    return `${groupBox('المخزون', `${facts([
        { label: 'قيمة المخزون', value: money(Math.round(totalStockValue() * 100) / 100) },
        { label: 'إجمالي الوحدات المتاحة', value: qty(totalRemaining()) },
    ])}${stockRows}
    <p class="sa-caption">قيمة المخزون = المتبقي × متوسط تكلفة الوارد. المنتج اللي مالوش تكلفة متسجلة بيتحسب بسعر البيع.</p>`)}

    ${groupBox('الشهر ده', facts([
        { label: 'المنصرف (وحدات)', value: qty(monthUnits) },
        { label: 'قيمة الصرف', value: money(monthSold) },
        { label: 'دفعات متحصلة', value: money(monthPaid) },
    ]))}

    ${groupBox('حسابات الأطباء', `${facts([
        { label: 'إجمالي المستحق', value: money(totals.owed) },
        { label: 'أطباء عليهم فلوس', value: qty(totals.owing) },
    ])}${debtorsList}`)}

    ${backupSection()}
    ${syncSection()}`;
}

/* ------------------------------------------------------------------ */
/* Forms                                                               */
/* ------------------------------------------------------------------ */

function productOptions(selected) {
    return db.products.map((product) => `<option value="${product.id}"${product.id === selected ? ' selected' : ''}>${esc(product.name)}</option>`).join('');
}

function doctorOptions(selected) {
    if (!db.doctors.length) return '<option value="">مفيش أطباء لسه</option>';
    return `<option value="">اختار الدكتور</option>${db.doctors.map((doctor) => `<option value="${doctor.id}"${doctor.id === selected ? ' selected' : ''}>${esc(doctor.name)}${doctor.clinic ? ` — ${esc(doctor.clinic)}` : ''}</option>`).join('')}`;
}

function formProduct() {
    const editing = ui.draft.editing ? productById(ui.draft.id) : null;
    return `<div class="sa-form">
      <div class="sa-control"><label class="sa-label" for="f-name">اسم المنتج</label>
        <input class="sa-field" id="f-name" value="${esc(ui.draft.name != null && ui.draft.name !== '' ? ui.draft.name : (editing ? editing.name : ''))}" placeholder="بوتكس، فيلر، ميزو…"></div>
      <div class="sa-control"><label class="sa-label" for="f-price">سعر البيع (الوحدة)</label>
        <input class="sa-field" id="f-price" type="number" inputmode="decimal" step="any" min="0" value="${ui.draft.price !== undefined && ui.draft.price !== '' ? ui.draft.price : (editing && editing.price ? editing.price : '')}" placeholder="سيبه فاضي لو مش محدد"></div>
      <div class="sa-actions">
        <button class="sa-btn" data-act="save-product">${editing ? 'احفظ التعديل' : 'أضف المنتج'}</button>
        <button class="sa-btn is-ghost" data-act="close-form">إلغاء</button>
      </div>
    </div>`;
}

function formIn() {
    return `<div class="sa-form">
      <div class="sa-control"><label class="sa-label" for="f-product">المنتج</label>
        <select class="sa-field" id="f-product">${productOptions(ui.draft.product || '')}</select></div>
      <div class="sa-control"><label class="sa-label" for="f-qty">الكمية الداخلة</label>
        <input class="sa-field" id="f-qty" type="number" inputmode="decimal" step="any" min="0" value="${esc(ui.draft.qty || '')}"></div>
      <div class="sa-control"><label class="sa-label" for="f-date">تاريخ الدخول</label>
        <input class="sa-field" id="f-date" type="date" value="${esc(ui.draft.date || todayISO())}"></div>
      <div class="sa-control"><label class="sa-label" for="f-batch">رقم التشغيلة (اختياري)</label>
        <input class="sa-field" id="f-batch" value="${esc(ui.draft.batch || '')}" placeholder="Batch"></div>
      <div class="sa-control"><label class="sa-label" for="f-expiry">تاريخ الانتهاء (اختياري)</label>
        <input class="sa-field" id="f-expiry" type="date" value="${esc(ui.draft.expiry || '')}"></div>
      <div class="sa-control"><label class="sa-label" for="f-cost">تكلفة الوحدة (اختياري)</label>
        <input class="sa-field" id="f-cost" type="number" inputmode="decimal" step="any" min="0" value="${esc(ui.draft.cost || '')}" placeholder="عشان قيمة المخزون تتحسب صح"></div>
      <div class="sa-actions">
        <button class="sa-btn" data-act="save-in">احفظ الوارد</button>
        <button class="sa-btn is-ghost" data-act="close-form">إلغاء</button>
      </div>
    </div>`;
}

function formOut() {
    const productId = ui.draft.product || (db.products[0] ? db.products[0].id : '');
    const product = productById(productId);
    const remaining = product ? remainingOf(product.id) : 0;
    const price = product && product.price ? product.price : '';
    const noDoctors = !db.doctors.length;
    return `<div class="sa-form">
      <div class="sa-control"><label class="sa-label" for="f-product">المنتج</label>
        <select class="sa-field" id="f-product">${productOptions(productId)}</select></div>
      <div class="sa-control"><label class="sa-label" for="f-qty">الكمية</label>
        <input class="sa-field" id="f-qty" type="number" inputmode="decimal" step="any" min="0" value="${esc(ui.draft.qty || '')}"></div>
      <p class="sa-hint">المتاح من ${esc(product ? product.name : 'المنتج')}: ${qty(remaining)}</p>
      <div class="sa-control"><label class="sa-label" for="f-doctor">الدكتور</label>
        <select class="sa-field" id="f-doctor">${doctorOptions(ui.draft.doctor || '')}</select></div>
      ${noDoctors ? `<p class="sa-hint">مفيش أطباء مسجلين. اقفل الخانة دي وضيف الدكتور الأول من تاب «الأطباء».</p>` : ''}
      <div class="sa-control"><label class="sa-label" for="f-date">التاريخ</label>
        <input class="sa-field" id="f-date" type="date" value="${esc(ui.draft.date || todayISO())}"></div>
      <div class="sa-control"><label class="sa-label" for="f-price">سعر الوحدة</label>
        <input class="sa-field" id="f-price" type="number" inputmode="decimal" step="any" min="0" value="${ui.draft.price !== undefined && ui.draft.price !== '' ? esc(ui.draft.price) : price}" placeholder="سعر البيع الافتراضي"></div>
      <div class="sa-control"><label class="sa-label" for="f-note">ملاحظة (اختياري)</label>
        <input class="sa-field" id="f-note" value="${esc(ui.draft.note || '')}"></div>
      <p class="sa-hint">الصرف بينقص من المخزن وبيتحسب على الدكتور في نفس الوقت.</p>
      <div class="sa-actions">
        <button class="sa-btn" data-act="save-out"${noDoctors ? ' disabled' : ''}>احفظ الصرف</button>
        <button class="sa-btn is-ghost" data-act="close-form">إلغاء</button>
      </div>
    </div>`;
}

function formPay() {
    return `<div class="sa-form">
      <div class="sa-control"><label class="sa-label" for="f-doctor">الدكتور</label>
        <select class="sa-field" id="f-doctor">${doctorOptions(ui.draft.doctor || '')}</select></div>
      <div class="sa-control"><label class="sa-label" for="f-amount">المبلغ المدفوع</label>
        <input class="sa-field" id="f-amount" type="number" inputmode="decimal" step="any" min="0" value="${esc(ui.draft.amount || '')}"></div>
      <div class="sa-control"><label class="sa-label" for="f-date">التاريخ</label>
        <input class="sa-field" id="f-date" type="date" value="${esc(ui.draft.date || todayISO())}"></div>
      <div class="sa-control"><label class="sa-label" for="f-method">طريقة الدفع</label>
        <select class="sa-field" id="f-method">
          ${['كاش', 'إنستاباي', 'تحويل بنكي', 'فودافون كاش'].map((name) => `<option value="${name}"${(ui.draft.method || 'كاش') === name ? ' selected' : ''}>${name}</option>`).join('')}
        </select></div>
      <div class="sa-control"><label class="sa-label" for="f-note">ملاحظة (اختياري)</label>
        <input class="sa-field" id="f-note" value="${esc(ui.draft.note || '')}"></div>
      <div class="sa-actions">
        <button class="sa-btn" data-act="save-pay">احفظ الدفعة</button>
        <button class="sa-btn is-ghost" data-act="close-form">إلغاء</button>
      </div>
    </div>`;
}

function formDoctor() {
    const editing = ui.draft.editing ? doctorById(ui.draft.id) : null;
    return `<div class="sa-form">
      <div class="sa-control"><label class="sa-label" for="f-name">الاسم</label>
        <input class="sa-field" id="f-name" value="${esc(ui.draft.name != null && ui.draft.name !== '' ? ui.draft.name : (editing ? editing.name : ''))}"></div>
      <div class="sa-control"><label class="sa-label" for="f-clinic">اسم العيادة</label>
        <input class="sa-field" id="f-clinic" value="${esc(ui.draft.clinic != null && ui.draft.clinic !== '' ? ui.draft.clinic : (editing ? editing.clinic : ''))}"></div>
      <div class="sa-control"><label class="sa-label" for="f-address">العنوان</label>
        <input class="sa-field" id="f-address" value="${esc(ui.draft.address != null && ui.draft.address !== '' ? ui.draft.address : (editing ? editing.address : ''))}"></div>
      <div class="sa-control"><label class="sa-label" for="f-phone">التليفون</label>
        <input class="sa-field" id="f-phone" type="text" inputmode="tel" value="${esc(ui.draft.phone != null && ui.draft.phone !== '' ? ui.draft.phone : (editing ? editing.phone : ''))}"></div>
      <div class="sa-actions">
        <button class="sa-btn" data-act="save-doctor">${editing ? 'احفظ التعديل' : 'أضف الدكتور'}</button>
        <button class="sa-btn is-ghost" data-act="close-form">إلغاء</button>
      </div>
    </div>`;
}

function formScreen() {
    const titles = { product: 'منتج', in: 'وارد جديد', out: 'صرف جديد', pay: 'دفعة من دكتور', doctor: 'دكتور' };
    const builders = { product: formProduct, in: formIn, out: formOut, pay: formPay, doctor: formDoctor };
    const builder = builders[ui.form];
    if (!builder) { ui.form = null; return ''; }
    const editing = ui.draft.editing;
    const title = editing ? `تعديل ${titles[ui.form]}` : titles[ui.form];
    return `${backButton('close-form', 'رجوع')}${groupBox(title, builder())}`;
}

/* ------------------------------------------------------------------ */
/* Backup                                                              */
/* ------------------------------------------------------------------ */

function backupSection() {
    return groupBox('النسخة الاحتياطية', `<p class="sa-hint">كل حاجة متسجلة على الموبايل. نزّل نسخة كل فترة، أو ابعت الكود في شات إنستنكت عشان تبقى معاك برة الموبايل.</p>
    <div class="sa-actions">
      <button class="sa-btn is-secondary" data-act="export">نزّل نسخة احتياطية</button>
      <button class="sa-btn is-ghost" data-act="import-open">رجّع من ملف</button>
      <button class="sa-btn is-ghost" data-act="share-code">شارك الكود</button>
    </div>
    ${ui.backupOpen ? `<div class="sa-form-inset">
      <div class="sa-form">
        <label class="sa-label" for="import-code">استيراد بكود</label>
        <textarea class="sa-field" id="import-code" rows="4" placeholder="الصق الكود هنا">${esc(ui.codeDraft || '')}</textarea>
        <div class="sa-actions">
          <button class="sa-btn is-secondary" data-act="paste-code">لصق</button>
          <button class="sa-btn is-teal" data-act="import-code">استيراد</button>
          <button class="sa-btn is-ghost" data-act="import-close">إغلاق</button>
        </div>
      </div>
    </div>` : ''}
    <input type="file" id="import-file" accept="application/json,.json" style="display:none">`);
}

async function exportFile() {
    const payload = {
        app: 'medstock',
        version: 1,
        exportedAt: new Date().toISOString(),
        products: db.products,
        doctors: db.doctors,
        ins: db.ins,
        outs: db.outs,
        payments: db.payments,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `medstock-backup-${todayISO()}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    note('الملف اتنزل على جهازك.');
}

async function importFile(file) {
    try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        await applyRestore(parsed);
    } catch (error) {
        ui.error = 'الملف مش مقروء — اتأكد إنه نسخة من التطبيق.';
        render();
    }
}

async function applyRestore(parsed) {
    const incoming = applyIncoming(parsed);
    const count = incoming.products.length + incoming.doctors.length + incoming.ins.length + incoming.outs.length + incoming.payments.length;
    if (!count) {
        ui.error = 'النسخة دي مفيهاش بيانات.';
        render();
        return;
    }
    db = incoming;
    ui.backupOpen = false;
    await persist();
    note(`تم الاسترجاع: ${incoming.products.length} منتج، ${incoming.doctors.length} دكتور، ${incoming.outs.length} صرف، ${incoming.payments.length} دفعة.`);
}

/* Code backup: gzip + base64 of the same JSON the file export writes */
async function encodeBackupCode(payload) {
    const json = JSON.stringify(payload);
    const bytes = new TextEncoder().encode(json);
    const gz = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
    const buf = new Uint8Array(await new Response(gz).arrayBuffer());
    let bin = '';
    buf.forEach((byte) => { bin += String.fromCharCode(byte); });
    return btoa(bin);
}

async function decodeBackupCode(code) {
    const clean = String(code || '').replace(/\s+/g, '');
    const bin = atob(clean);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    const text = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
    return JSON.parse(text);
}

async function shareBackupCode() {
    const payload = {
        app: 'medstock',
        version: 1,
        exportedAt: new Date().toISOString(),
        products: db.products,
        doctors: db.doctors,
        ins: db.ins,
        outs: db.outs,
        payments: db.payments,
    };
    let code = '';
    try {
        code = await encodeBackupCode(payload);
    } catch (error) {
        ui.error = 'مش قادر أجهّز الكود على المتصفح ده.';
        render();
        return;
    }
    const text = `كود نسخة MedStock الاحتياطية\n${code}`;
    if (navigator.share) {
        try {
            await navigator.share({ title: 'MedStock HUB', text });
            note('الكود اتبعت.');
            return;
        } catch (error) {
            if (error && error.name === 'AbortError') return;
        }
    }
    try {
        await navigator.clipboard.writeText(text);
        note('الكود اتنسخ — ابعته في شات إنستنكت.');
    } catch (error) {
        ui.error = 'مش قادر أفتح المشاركة — افتح قسم النسخة الاحتياطية وانسخ الكود بإيدك.';
    }
    render();
}

async function pasteCode() {
    const box = document.getElementById('import-code');
    try {
        const text = await navigator.clipboard.readText();
        if (!text || !text.trim()) {
            ui.error = 'الحافظة فاضية.';
            render();
            return;
        }
        ui.codeDraft = text.trim();
        ui.error = '';
        if (box) box.value = ui.codeDraft;
        note('الكود اتلزق. دوس «استيراد».');
    } catch (error) {
        ui.error = 'المتصفح مش سامحلي أقرا الحافظة. الصق بإيدك: دوس مطوّل جوه الخانة واختار «لصق».';
        render();
    }
}

async function importByCode() {
    const box = document.getElementById('import-code');
    const code = (box && box.value) || ui.codeDraft || '';
    ui.codeDraft = code;
    ui.error = '';
    if (!code.trim()) {
        ui.error = 'الصق الكود الأول.';
        render();
        return;
    }
    try {
        const parsed = await decodeBackupCode(code);
        await applyRestore(parsed);
    } catch (error) {
        ui.error = 'الكود مش مقروء — اتأكد إنك نسخته كله من أوله لآخره.';
        render();
    }
}

/* ------------------------------------------------------------------ */
/* Cloud sync: a read-only snapshot Instinct can read                  */
/* ------------------------------------------------------------------ */

const SYNC_REPO = 'elzehiry96/medstock-sync';
const SYNC_FILE = 'sync.json';
const SYNC_TOKEN_KEY = 'ms-sync-token';
const SYNC_SHA_KEY = 'ms-sync-sha';
const SYNC_LAST_KEY = 'ms-sync-last';
const SYNC_HASH_KEY = 'ms-sync-hash';
const SYNC_REMOTE_KEY = 'ms-sync-remote-count';
const SYNC_REMOTE_PUSHED_KEY = 'ms-sync-remote-pushed';
const SYNC_LOCAL_SAVED_KEY = 'ms-local-saved-at';
const sync = { running: false, again: false, timer: null, authError: false, emptyDevice: false, staleDevice: false };

function syncRead(key) {
    try { return localStorage.getItem(key) || ''; } catch (error) { return ''; }
}

function syncWrite(key, value) {
    try { localStorage.setItem(key, value); } catch (error) { /* ignore */ }
}

function syncToken() {
    return syncRead(SYNC_TOKEN_KEY);
}

function syncFingerprint(text) {
    let hash = 0;
    for (let i = 0; i < text.length; i += 1) hash = (hash * 31 + text.charCodeAt(i)) | 0;
    return `${hash}:${text.length}`;
}

/* The token arrives after the # of the link he taps, so it never reaches a server. */
function captureSyncLink() {
    const hash = String(window.location.hash || '');
    const match = hash.match(/[#&]sync=([A-Za-z0-9_]+)/);
    if (!match) return false;
    syncWrite(SYNC_TOKEN_KEY, match[1]);
    syncWrite(SYNC_SHA_KEY, '');
    syncWrite(SYNC_HASH_KEY, '');
    try {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
    } catch (error) { /* ignore */ }
    return true;
}

/* Only what Instinct needs to read: no phone numbers, no addresses. */
function syncSnapshot() {
    return {
        app: 'medstock',
        v: 1,
        linked: true,
        changedAt: syncRead(SYNC_LOCAL_SAVED_KEY) || null,
        counts: {
            products: db.products.length,
            doctors: db.doctors.length,
            outs: db.outs.length,
            payments: db.payments.length,
        },
        products: db.products.map((product) => ({
            id: product.id,
            name: product.name,
            price: product.price,
            remaining: remainingOf(product.id),
        })),
        doctors: db.doctors.map((doctor) => ({
            id: doctor.id,
            name: doctor.name,
            clinic: doctor.clinic,
            charged: chargedFor(doctor.id),
            paid: paidFor(doctor.id),
            balance: balanceFor(doctor.id),
        })),
        ins: db.ins.map((entry) => ({
            id: entry.id,
            productId: entry.productId,
            qty: entry.qty,
            date: entry.date,
            batch: entry.batch,
            expiry: entry.expiry,
            unitCost: entry.unitCost,
        })),
        outs: db.outs.map((entry) => ({
            id: entry.id,
            productId: entry.productId,
            doctorId: entry.doctorId,
            qty: entry.qty,
            date: entry.date,
            unitPrice: entry.unitPrice,
            amount: outAmount(entry),
        })),
        payments: db.payments.map((entry) => ({
            id: entry.id,
            doctorId: entry.doctorId,
            amount: entry.amount,
            date: entry.date,
            method: entry.method,
        })),
    };
}

function syncStatusText() {
    if (!syncToken()) return 'لسه مش متزامن مع إنستنكت.';
    if (sync.authError) return 'المزامنة اتوقفت — محتاجة تفعيل تاني.';
    if (sync.emptyDevice) return 'الجهاز ده فاضي — مش هبعت نسخة فاضية فوق البيانات المتسجلة.';
    if (sync.staleDevice) return 'الجهاز ده ورا التاني — البيانات اللي عليه أقدم. افتح الجهاز اللي فيه أحدث بيانات قبل ما تعدّل.';
    const last = syncRead(SYNC_LAST_KEY);
    if (!last) return 'بيزامن دلوقتي...';
    const when = new Date(last);
    if (Number.isNaN(when.getTime())) return 'بيزامن دلوقتي...';
    const time = when.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
    const sameDay = when.toDateString() === new Date().toDateString();
    return sameDay ? `آخر مزامنة: ${time}` : `آخر مزامنة: ${when.toLocaleDateString('ar-EG')} ${time}`;
}

function syncSection() {
    return groupBox('مزامنة مع إنستنكت', `<p class="sa-hint" id="sync-status">${esc(syncStatusText())}</p>
    <div class="sa-actions"><button class="sa-btn is-teal" data-act="share-code" id="sync-share"${(!syncToken() || sync.authError) ? '' : ' style="display:none"'}>شارك الكود</button></div>`);
}

function syncPaint() {
    const label = document.getElementById('sync-status');
    if (label) label.textContent = syncStatusText();
    const share = document.getElementById('sync-share');
    if (share) share.style.display = (!syncToken() || sync.authError) ? '' : 'none';
}

async function pushSnapshotHistory(content, headers) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const base = `https://api.github.com/repos/${SYNC_REPO}/contents/`;
    await fetch(base + `snapshots/${stamp}.json`, {
        method: 'PUT',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'snapshot ' + stamp, content, branch: 'main' }),
    });
    const listed = await fetch(base + 'snapshots', { headers });
    if (!listed.ok) return;
    const files = await listed.json();
    if (!Array.isArray(files) || files.length <= 20) return;
    const ordered = files.slice().sort((a, b) => String(a.name).localeCompare(String(b.name)));
    const extra = ordered.slice(0, ordered.length - 20);
    for (const file of extra) {
        await fetch(base + file.path, {
            method: 'DELETE',
            headers: { ...headers, 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: 'prune ' + file.name, sha: file.sha, branch: 'main' }),
        });
    }
}

async function syncPush(force) {
    const token = syncToken();
    if (!token) { syncPaint(); return false; }
    if (!navigator.onLine) { sync.again = true; syncPaint(); return false; }
    if (sync.running) { sync.again = true; return false; }
    const snapshot = syncSnapshot();
    const print = syncFingerprint(JSON.stringify(snapshot));
    if (!force && print === syncRead(SYNC_HASH_KEY)) { syncPaint(); return true; }
    snapshot.pushedAt = new Date().toISOString();
    const json = JSON.stringify(snapshot);
    sync.running = true;
    const headers = { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' };
    const url = `https://api.github.com/repos/${SYNC_REPO}/contents/${SYNC_FILE}`;
    try {
        const bytes = new TextEncoder().encode(json);
        let binary = '';
        bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
        const content = btoa(binary);
        let sha = syncRead(SYNC_SHA_KEY);
        if (!sha) {
            const head = await fetch(url, { headers });
            if (head.status === 401 || head.status === 403) { sync.authError = true; return false; }
            if (head.ok) {
                const info = await head.json();
                if (info && info.sha) {
                    sha = info.sha;
                    syncWrite(SYNC_SHA_KEY, sha);
                }
                if (info && info.content) {
                    try {
                        const text = decodeURIComponent(escape(atob(String(info.content).replace(/\n/g, ''))));
                        const parsed = JSON.parse(text);
                        const count = parsed && parsed.counts ? Number(parsed.counts.doctors) || 0 : 0;
                        syncWrite(SYNC_REMOTE_KEY, String(count));
                        if (parsed && parsed.pushedAt) syncWrite(SYNC_REMOTE_PUSHED_KEY, String(parsed.pushedAt));
                    } catch (error) { /* ignore */ }
                }
            }
        }
        const remoteDoctors = Number(syncRead(SYNC_REMOTE_KEY)) || 0;
        if (!db.doctors.length && !db.outs.length && remoteDoctors > 0) {
            sync.emptyDevice = true;
            return false;
        }
        sync.emptyDevice = false;
        const remotePushed = syncRead(SYNC_REMOTE_PUSHED_KEY);
        const localSaved = syncRead(SYNC_LOCAL_SAVED_KEY);
        if (remotePushed && localSaved) {
            const remoteAt = new Date(remotePushed).getTime();
            const localAt = new Date(localSaved).getTime();
            if (remoteAt && localAt && localAt + 60000 < remoteAt) {
                sync.staleDevice = true;
                return false;
            }
        }
        sync.staleDevice = false;
        const body = { message: 'sync ' + new Date().toISOString(), content, branch: 'main' };
        if (sha) body.sha = sha;
        const put = (payload) => fetch(url, {
            method: 'PUT',
            headers: { ...headers, 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });
        let res = await put(body);
        if (res.status === 409 || res.status === 422) {
            syncWrite(SYNC_SHA_KEY, '');
            const head = await fetch(url, { headers });
            if (head.ok) {
                const info = await head.json();
                if (info && info.sha) {
                    syncWrite(SYNC_SHA_KEY, info.sha);
                    body.sha = info.sha;
                }
            }
            res = await put(body);
        }
        if (res.status === 401 || res.status === 403) { sync.authError = true; return false; }
        if (!res.ok) return false;
        const done = await res.json();
        if (done && done.content && done.content.sha) syncWrite(SYNC_SHA_KEY, done.content.sha);
        syncWrite(SYNC_LAST_KEY, new Date().toISOString());
        syncWrite(SYNC_HASH_KEY, print);
        syncWrite(SYNC_REMOTE_KEY, String(db.doctors.length));
        syncWrite(SYNC_REMOTE_PUSHED_KEY, new Date().toISOString());
        sync.authError = false;
        try { await pushSnapshotHistory(content, headers); } catch (error) { /* ignore */ }
        return true;
    } catch (error) {
        return false;
    } finally {
        sync.running = false;
        syncPaint();
        if (sync.again) {
            sync.again = false;
            setTimeout(() => { syncPush(); }, 5000);
        }
    }
}

function scheduleSync() {
    if (!syncToken()) return;
    clearTimeout(sync.timer);
    sync.timer = setTimeout(() => { syncPush(); }, 3000);
}

/* ------------------------------------------------------------------ */
/* Persisting and screens                                              */
/* ------------------------------------------------------------------ */

async function persist() {
    await saveData();
    scheduleSync();
}

function note(text) {
    ui.note = text;
    ui.error = '';
    render();
}

function fail(text) {
    ui.error = text;
    ui.note = '';
    render();
}

function tabBody() {
    switch (ui.tab) {
        case 'out': return outTab();
        case 'doctors': return doctorsTab();
        case 'move': return moveTab();
        case 'totals': return totalsTab();
        case 'stock':
        default: return stockTab();
    }
}

function render() {
    const parts = [header(), installBanner(), notice()];
    if (ui.form) parts.push(formScreen());
    else if (ui.product) parts.push(productScreen());
    else if (ui.doctor) parts.push(doctorScreen());
    else { parts.push(tabsBar()); parts.push(tabBody()); }
    app.innerHTML = parts.filter(Boolean).join('');
    syncPaint();
}

function collectForm() {
    if (!ui.form) return;
    const val = (id) => {
        const el = document.getElementById(id);
        return el ? el.value : '';
    };
    switch (ui.form) {
        case 'product':
            ui.draft.name = val('f-name');
            ui.draft.price = val('f-price');
            break;
        case 'in':
            ui.draft.product = val('f-product');
            ui.draft.qty = val('f-qty');
            ui.draft.date = val('f-date');
            ui.draft.batch = val('f-batch');
            ui.draft.expiry = val('f-expiry');
            ui.draft.cost = val('f-cost');
            break;
        case 'out':
            ui.draft.product = val('f-product');
            ui.draft.qty = val('f-qty');
            ui.draft.doctor = val('f-doctor');
            ui.draft.date = val('f-date');
            ui.draft.price = val('f-price');
            ui.draft.note = val('f-note');
            break;
        case 'pay':
            ui.draft.doctor = val('f-doctor');
            ui.draft.amount = val('f-amount');
            ui.draft.date = val('f-date');
            ui.draft.method = val('f-method');
            ui.draft.note = val('f-note');
            break;
        case 'doctor':
            ui.draft.name = val('f-name');
            ui.draft.clinic = val('f-clinic');
            ui.draft.address = val('f-address');
            ui.draft.phone = val('f-phone');
            break;
        default:
            break;
    }
}

function openForm(kind, draft) {
    ui.form = kind;
    ui.draft = draft || {};
    ui.note = '';
    ui.error = '';
    ui.confirm = null;
    render();
}

function closeForm() {
    ui.form = null;
    ui.draft = {};
    ui.note = '';
    ui.error = '';
    render();
}

/* ------------------------------------------------------------------ */
/* Saving                                                              */
/* ------------------------------------------------------------------ */

async function saveProduct() {
    collectForm();
    const name = String(ui.draft.name || '').trim();
    const price = Number(ui.draft.price) || 0;
    if (!name) { fail('اكتب اسم المنتج الأول.'); return; }
    const wasEditing = Boolean(ui.draft.editing);
    if (wasEditing) {
        const product = productById(ui.draft.id);
        if (product) { product.name = name; product.price = price; }
    } else {
        db.products.push({ id: uid('p'), name, price });
    }
    ui.form = null;
    ui.draft = {};
    await persist();
    note(wasEditing ? 'اتحفظ.' : `تمت إضافة ${name}.`);
}

async function saveIn() {
    collectForm();
    const productId = String(ui.draft.product || '');
    const amount = Number(ui.draft.qty) || 0;
    const date = String(ui.draft.date || '') || todayISO();
    if (!productById(productId)) { fail('اختار المنتج.'); return; }
    if (amount <= 0) { fail('اكتب كمية أكبر من صفر.'); return; }
    db.ins.push({
        id: uid('i'),
        productId,
        qty: amount,
        date,
        batch: String(ui.draft.batch || '').trim(),
        expiry: String(ui.draft.expiry || ''),
        unitCost: Number(ui.draft.cost) || 0,
        createdAt: new Date().toISOString(),
    });
    ui.form = null;
    ui.draft = {};
    await persist();
    note(`تم تسجيل وارد ${qty(amount)} من ${productName(productId)}.`);
}

async function saveOut() {
    collectForm();
    const productId = String(ui.draft.product || '');
    const doctorId = String(ui.draft.doctor || '');
    const amount = Number(ui.draft.qty) || 0;
    const price = Number(ui.draft.price) || 0;
    const date = String(ui.draft.date || '') || todayISO();
    if (!productById(productId)) { fail('اختار المنتج.'); return; }
    if (!doctorById(doctorId)) { fail('اختار الدكتور.'); return; }
    if (amount <= 0) { fail('اكتب كمية أكبر من صفر.'); return; }
    const remaining = remainingOf(productId);
    if (amount > remaining && !ui.draft.qtyConfirmed) {
        ui.draft.qtyConfirmed = true;
        fail(`المتاح من ${productName(productId)} ${qty(remaining)} بس. اضغط «احفظ الصرف» تاني لو الرقم صح.`);
        return;
    }
    db.outs.push({
        id: uid('o'),
        productId,
        doctorId,
        qty: amount,
        date,
        unitPrice: price,
        note: String(ui.draft.note || '').trim(),
        createdAt: new Date().toISOString(),
    });
    ui.form = null;
    ui.draft = {};
    await persist();
    note(`تم صرف ${qty(amount)} لـ ${doctorName(doctorId)} بمبلغ ${money(amount * price)}.`);
}

async function savePay() {
    collectForm();
    const doctorId = String(ui.draft.doctor || '');
    const amount = Number(ui.draft.amount) || 0;
    const date = String(ui.draft.date || '') || todayISO();
    if (!doctorById(doctorId)) { fail('اختار الدكتور.'); return; }
    if (amount <= 0) { fail('اكتب المبلغ.'); return; }
    db.payments.push({
        id: uid('y'),
        doctorId,
        amount,
        date,
        method: String(ui.draft.method || 'كاش'),
        note: String(ui.draft.note || '').trim(),
        createdAt: new Date().toISOString(),
    });
    ui.form = null;
    ui.draft = {};
    await persist();
    note(`تم تسجيل دفعة ${money(amount)} من ${doctorName(doctorId)}.`);
}

async function saveDoctor() {
    collectForm();
    const name = String(ui.draft.name || '').trim();
    if (!name) { fail('اكتب اسم الدكتور.'); return; }
    const payload = {
        name,
        clinic: String(ui.draft.clinic || '').trim(),
        address: String(ui.draft.address || '').trim(),
        phone: String(ui.draft.phone || '').trim(),
    };
    if (ui.draft.editing) {
        const doctor = doctorById(ui.draft.id);
        if (doctor) Object.assign(doctor, payload);
    } else {
        db.doctors.push({ id: uid('d'), ...payload });
    }
    const wasEditing = Boolean(ui.draft.editing);
    ui.form = null;
    ui.draft = {};
    await persist();
    note(wasEditing ? 'اتحفظ.' : `تمت إضافة ${name}.`);
}

async function doDelete(kind, id) {
    ui.confirm = null;
    if (kind === 'in') {
        db.ins = db.ins.filter((entry) => entry.id !== id);
    } else if (kind === 'out') {
        db.outs = db.outs.filter((entry) => entry.id !== id);
    } else if (kind === 'pay') {
        db.payments = db.payments.filter((entry) => entry.id !== id);
    } else if (kind === 'product') {
        const hasMoves = db.ins.some((entry) => entry.productId === id) || db.outs.some((entry) => entry.productId === id);
        if (hasMoves) { fail('المنتج ده عليه حركة — امسح حركته الأول.'); return; }
        db.products = db.products.filter((entry) => entry.id !== id);
        if (ui.product === id) ui.product = null;
    } else if (kind === 'doctor') {
        const hasMoves = db.outs.some((entry) => entry.doctorId === id) || db.payments.some((entry) => entry.doctorId === id);
        if (hasMoves) { fail('الدكتور ده عليه سحب أو دفعات — امسحها الأول.'); return; }
        db.doctors = db.doctors.filter((entry) => entry.id !== id);
        if (ui.doctor === id) ui.doctor = null;
    }
    await persist();
    note('اتمسح.');
}

/* ------------------------------------------------------------------ */
/* Events                                                              */
/* ------------------------------------------------------------------ */

function onClick(event) {
    const target = event.target.closest('[data-act]');
    if (!target) return;
    const act = target.dataset.act;
    const id = target.dataset.id || '';

    switch (act) {
        case 'tab':
            ui.tab = id;
            ui.product = null;
            ui.doctor = null;
            ui.form = null;
            ui.draft = {};
            ui.note = '';
            ui.error = '';
            ui.confirm = null;
            ui.more = false;
            render();
            break;
        case 'open-product':
            ui.product = id;
            ui.more = false;
            ui.note = '';
            ui.error = '';
            render();
            break;
        case 'back-stock':
            ui.product = null;
            ui.note = '';
            ui.error = '';
            render();
            break;
        case 'open-doctor':
            ui.doctor = id;
            ui.note = '';
            ui.error = '';
            ui.confirm = null;
            render();
            break;
        case 'back-doctors':
            ui.doctor = null;
            ui.note = '';
            ui.error = '';
            render();
            break;
        case 'open-form':
            openForm(target.dataset.form, {
                product: target.dataset.product || '',
                doctor: target.dataset.doctor || '',
            });
            break;
        case 'edit-product': {
            const product = productById(id);
            if (product) openForm('product', { editing: true, id: product.id, name: product.name, price: product.price || '' });
            break;
        }
        case 'edit-doctor': {
            const doctor = doctorById(id);
            if (doctor) {
                openForm('doctor', {
                    editing: true, id: doctor.id, name: doctor.name,
                    clinic: doctor.clinic, address: doctor.address, phone: doctor.phone,
                });
            }
            break;
        }
        case 'close-form':
            closeForm();
            break;
        case 'save-product':
            saveProduct();
            break;
        case 'save-in':
            saveIn();
            break;
        case 'save-out':
            saveOut();
            break;
        case 'save-pay':
            savePay();
            break;
        case 'save-doctor':
            saveDoctor();
            break;
        case 'ask-delete':
            ui.confirm = { kind: target.dataset.kind, id };
            ui.note = '';
            ui.error = '';
            render();
            break;
        case 'cancel-delete':
            ui.confirm = null;
            render();
            break;
        case 'do-delete':
            doDelete(target.dataset.kind, id);
            break;
        case 'range-month':
            ui.range = { from: monthStartISO(), to: monthEndISO() };
            render();
            break;
        case 'range-all':
            ui.range = { from: '', to: '' };
            render();
            break;
        case 'range-apply': {
            const from = document.getElementById('range-from');
            const to = document.getElementById('range-to');
            ui.range = { from: from ? from.value : '', to: to ? to.value : '' };
            render();
            break;
        }
        case 'toggle-more':
            ui.more = !ui.more;
            render();
            break;
        case 'export':
            exportFile();
            break;
        case 'import-open':
            ui.backupOpen = true;
            render();
            break;
        case 'import-close':
            ui.backupOpen = false;
            render();
            break;
        case 'paste-code':
            pasteCode();
            break;
        case 'import-code':
            importByCode();
            break;
        case 'share-code':
            shareBackupCode();
            break;
        case 'install-app':
            if (installPrompt) {
                installPrompt.prompt();
                installPrompt = null;
                setTimeout(() => render(), 400);
            }
            break;
        case 'dismiss-install':
            ui.installDismissed = true;
            render();
            break;
        default:
            break;
    }
}

function onChange(event) {
    const target = event.target;
    if (!target || !target.id) return;
    if (target.id === 'f-product' && ui.form === 'out') {
        collectForm();
        ui.draft.price = '';
        render();
        return;
    }
    if (target.id === 'range-from' || target.id === 'range-to') {
        const from = document.getElementById('range-from');
        const to = document.getElementById('range-to');
        ui.range = { from: from ? from.value : '', to: to ? to.value : '' };
        render();
        return;
    }
    if (target.id === 'import-file' && target.files && target.files[0]) {
        importFile(target.files[0]);
    }
}

document.addEventListener('click', onClick);
document.addEventListener('change', onChange);
document.addEventListener('click', (event) => {
    const trigger = event.target.closest('[data-act="import-open"]');
    if (!trigger) return;
    setTimeout(() => {
        const input = document.getElementById('import-file');
        if (input) input.click();
    }, 50);
});

window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installPrompt = event;
    render();
});

window.addEventListener('online', () => {
    if (syncToken()) syncPush();
});

/* ------------------------------------------------------------------ */
/* Start                                                               */
/* ------------------------------------------------------------------ */

async function init() {
    captureSyncLink();
    const stored = await loadData();
    if (stored) db = applyIncoming(stored);
    render();
    if (syncToken()) setTimeout(() => { syncPush(true); }, 1500);
    if ('serviceWorker' in navigator) {
        try { navigator.serviceWorker.register('sw.js'); } catch (error) { /* ignore */ }
    }
}

init();
