const app = document.getElementById('app');
let db, list = [];

function openDB() {
  return new Promise((ok, fail) => {
    const r = indexedDB.open('dokan', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('customers', { keyPath: 'id' });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  });
}
function store(mode, fn) {
  return new Promise((ok, fail) => {
    const t = db.transaction('customers', mode);
    const q = fn(t.objectStore('customers'));
    t.oncomplete = () => ok(q.result);
    t.onerror = t.onabort = () => fail(t.error);
  });
}
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const taka = n => '৳ ' + Number(n || 0).toLocaleString('bn-BD');
const when = t => new Date(t).toLocaleString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true });
const avatar = c => c.photo ? `<img src="${c.photo}" alt="">` : `<span class="av">${esc(c.name[0])}</span>`;

async function customers() {
  nav(1);
  list = (await store('readonly', s => s.getAll())).filter(c => !c.deleted);
  app.innerHTML = `<input id="q" type="search" placeholder="নাম, মোবাইল বা গ্রাম">
    <button id="add">+ নতুন কাস্টমার</button><div id="items" style="margin-top:10px"></div>`;
  const draw = () => {
    const q = document.getElementById('q').value.trim().toLowerCase();
    const found = list.filter(c => (c.name + c.mobile + c.village).toLowerCase().includes(q));
    document.getElementById('items').innerHTML = found.map(c =>
      `<button class="row" data-id="${c.id}">${avatar(c)}<div>${esc(c.name)}<small>${esc(c.village)} ${esc(c.mobile)}</small></div><span class="due">${taka(c.due)}</span></button>`
    ).join('') || '<p>কোনো কাস্টমার নেই। উপরের বোতাম চেপে যোগ করুন।</p>';
    document.querySelectorAll('.row').forEach(b => b.onclick = () => profile(b.dataset.id));
  };
  document.getElementById('q').oninput = draw;
  document.getElementById('add').onclick = () => form();
  draw();
}

function shrink(file) {
  return new Promise((ok, fail) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 500 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = img.width * k; c.height = img.height * k;
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      ok(c.toDataURL('image/jpeg', 0.7));
    };
    img.onerror = fail;
    img.src = URL.createObjectURL(file);
  });
}

function form(c) {
  app.innerHTML = `<form id="f">
    <input name="name" placeholder="নাম" required value="${esc(c?.name)}">
    <input name="mobile" type="tel" placeholder="মোবাইল" value="${esc(c?.mobile)}">
    <input name="village" placeholder="গ্রাম / ঠিকানা" value="${esc(c?.village)}">
    ${c ? '' : '<input name="due" type="number" min="0" step="any" placeholder="আগের বাকি (৳)">'}
    <label>ছবি<input name="photo" type="file" accept="image/*"></label>
    <button>সেভ করুন</button> <button type="button" class="plain" id="back">ফিরে যান</button></form>`;
  document.getElementById('back').onclick = () => c ? profile(c.id) : customers();
  document.getElementById('f').onsubmit = async e => {
    e.preventDefault();
    const f = e.target.elements, btn = e.submitter;
    const name = f.name.value.trim();
    if (!name) return alert('নাম লিখুন');
    btn.disabled = true;
    try {
      const now = Date.now();
      const item = c ? { ...c } : { id: String(now) + Math.random().toString(36).slice(2, 6), created: now, due: Number(f.due.value || 0) };
      Object.assign(item, { name, mobile: f.mobile.value.trim(), village: f.village.value.trim(), updated: now });
      if (f.photo.files[0]) item.photo = await shrink(f.photo.files[0]);
      await store('readwrite', s => s.put(item));
      profile(item.id);
    } catch (err) {
      btn.disabled = false;
      alert('সেভ হয়নি। আবার চেষ্টা করুন।');
    }
  };
}

const all = async () => (await store('readonly', s => s.getAll())).filter(c => !c.deleted);
const get = id => store('readonly', s => s.get(id));
const change = t => t.type === 'sale' ? t.total - t.paid : -t.paid;
const live = c => (c.tx || []).filter(t => !t.deleted);
const localNow = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);

function nav(i) {
  document.querySelectorAll('nav button').forEach((b, n) => b.classList.toggle('on', n === i));
}

// জমার টাকা সবচেয়ে পুরোনো বাকি থেকে আগে কাটা হয়
function remaining(c) {
  const list = live(c);
  const opening = c.due - list.reduce((n, t) => n + change(t), 0);
  let paid = list.filter(t => t.type === 'pay').reduce((n, t) => n + t.paid, 0);
  const cut = amount => { const used = Math.min(paid, amount); paid -= used; return amount - used; };
  const left = { opening: cut(Math.max(0, opening)) };
  list.filter(t => t.type === 'sale').sort((x, y) => x.at - y.at)
    .forEach(t => left[t.id] = cut(t.total - t.paid));
  return { opening, left };
}

const line = (c, t, left) => `<div class="card"><b>${esc(c.name)}</b> · ${t.type === 'sale' ? esc(t.note) : 'টাকা জমা'}
  <small>${when(t.at)}</small>
  ${t.type === 'sale' ? `মোট ${taka(t.total)}, নগদ ${taka(t.paid)}, <span class="due">বাকি ${taka(t.total - t.paid)}</span>` : `জমা <b>${taka(t.paid)}</b>`}
  ${left > 0 ? `<small>এখনও পাওনা ${taka(left)}</small>` : ''}
  ${t.photo ? `<img class="memo" src="${t.photo}" alt="মেমোর ছবি">` : ''}</div>`;

const rows = list => list.flatMap(c => live(c).map(t => ({ c, t }))).sort((x, y) => y.t.at - x.t.at);

async function home() {
  nav(0);
  const list = await all(), tx = rows(list), today = new Date().toDateString();
  const now = tx.filter(r => new Date(r.t.at).toDateString() === today);
  const sum = f => now.reduce((n, r) => n + f(r.t), 0);
  app.innerHTML = `<div class="card">মোট বাকি<br><span class="due big">${taka(list.reduce((n, c) => n + c.due, 0))}</span></div>
    <div class="card">আজকের বিক্রি: <b>${taka(sum(t => t.type === 'sale' ? t.total : 0))}</b><br>
    আজ নগদ ও জমা পেয়েছেন: <b>${taka(sum(t => t.paid))}</b></div>
    <h3>সাম্প্রতিক লেনদেন</h3>${tx.slice(0, 10).map(r => line(r.c, r.t)).join('') || '<p>কাস্টমার পাতা থেকে বিক্রি বা জমা লিখুন।</p>'}`;
}

async function ledger() {
  nav(2);
  app.innerHTML = rows(await all()).map(r => line(r.c, r.t)).join('') || '<p>এখনও কোনো লেনদেন নেই।</p>';
}

async function profile(id) {
  nav(1);
  const c = await get(id), r = remaining(c);
  app.innerHTML = `<div class="row">${avatar(c)}<div><b>${esc(c.name)}</b><small>${esc(c.village)} ${esc(c.mobile)}</small></div></div>
    <div class="card">মোট বাকি<br><span class="due big">${taka(c.due)}</span></div>
    <p><button id="sale">বিক্রি</button> <button id="pay">টাকা জমা</button></p>
    ${live(c).sort((x, y) => y.at - x.at).map(t => line(c, t, r.left[t.id]) + `<button class="plain del" data-id="${t.id}">এই এন্ট্রি মুছুন</button>`).join('')}
    ${r.opening > 0 ? `<div class="card">আগের বাকি ${taka(r.opening)}<small>${when(c.created)}</small><small>এখনও পাওনা ${taka(r.left.opening)}</small></div>` : ''}
    <p><button class="plain" id="edit">তথ্য বদলান</button> <button class="plain" id="del">কাস্টমার মুছুন</button></p>`;
  const $ = k => document.getElementById(k);
  $('sale').onclick = () => entry(c, 'sale');
  $('pay').onclick = () => entry(c, 'pay');
  $('edit').onclick = () => form(c);
  $('del').onclick = async () => {
    if (!confirm(c.name + ' কে মুছবেন?')) return;
    await store('readwrite', s => s.put({ ...c, deleted: Date.now() }));
    customers();
  };
  document.querySelectorAll('.del').forEach(b => b.onclick = async () => {
    if (!confirm('এই এন্ট্রি মুছবেন?')) return;
    const x = await get(id), t = x.tx.find(t => t.id === b.dataset.id);
    t.deleted = Date.now();
    x.due -= change(t);
    await store('readwrite', s => s.put(x));
    profile(id);
  });
}

function entry(c, type) {
  const sale = type === 'sale';
  app.innerHTML = `<form id="f"><h3>${esc(c.name)}: ${sale ? 'বিক্রি' : 'টাকা জমা'}</h3><p>আগের বাকি ${taka(c.due)}</p>
    <label>তারিখ ও সময়<input name="at" type="datetime-local" value="${localNow()}" required></label>
    ${sale ? `<input name="note" placeholder="পণ্য ও পরিমাণ (যেমন ইউরিয়া ২ বস্তা)" required>
    <input name="total" type="number" min="1" step="any" placeholder="মোট দাম ৳" required>` : ''}
    <input name="paid" type="number" min="${sale ? 0 : 1}" step="any" placeholder="${sale ? 'আজ নগদ দিল ৳ (না দিলে ফাঁকা)' : 'জমার পরিমাণ ৳'}" ${sale ? '' : 'required'}>
    ${sale ? '<label>মেমোর ছবি<input name="photo" type="file" accept="image/*"></label>' : ''}
    <button>সেভ করুন</button> <button type="button" class="plain" id="back">ফিরে যান</button></form>`;
  document.getElementById('back').onclick = () => profile(c.id);
  document.getElementById('f').onsubmit = async e => {
    e.preventDefault();
    const f = e.target.elements, btn = e.submitter;
    const paid = Number(f.paid.value || 0), total = sale ? Number(f.total.value) : 0;
    if (sale && paid > total) return alert('নগদ টাকা মোট দামের বেশি হতে পারবে না।');
    if (!sale && paid > c.due) return alert('জমা মোট বাকির বেশি হতে পারবে না।');
    btn.disabled = true;
    try {
      const t = { id: String(Date.now()), type, at: new Date(f.at.value).getTime(), created: Date.now(), total, paid };
      if (sale) t.note = f.note.value.trim();
      if (sale && f.photo.files[0]) t.photo = await shrink(f.photo.files[0]);
      const x = await get(c.id);
      x.tx = [...(x.tx || []), t];
      x.due += change(t);
      x.updated = Date.now();
      await store('readwrite', s => s.put(x));
      profile(c.id);
    } catch (err) {
      btn.disabled = false;
      alert('সেভ হয়নি। আবার চেষ্টা করুন।');
    }
  };
}

openDB().then(d => { db = d; navigator.storage?.persist?.(); document.querySelectorAll('nav button').forEach((b, i) => b.onclick = [home, customers, ledger][i]); return home(); })
  .catch(() => app.textContent = 'ডেটা খোলা যায়নি। সাধারণ Chrome ট্যাবে খুলুন।');
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
