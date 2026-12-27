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

async function home() {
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
  document.getElementById('back').onclick = () => c ? profile(c.id) : home();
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

async function profile(id) {
  const c = await store('readonly', s => s.get(id));
  app.innerHTML = `<div class="row">${avatar(c)}<div><b>${esc(c.name)}</b><small>${esc(c.village)} ${esc(c.mobile)}</small></div></div>
    <p>মোট বাকি: <span class="due">${taka(c.due)}</span></p>
    <small>যোগ করা: ${when(c.created)}</small><small>শেষ বদল: ${when(c.updated)}</small><p>
    <button id="edit">তথ্য বদলান</button> <button class="plain" id="del">মুছুন</button> <button class="plain" id="back">তালিকা</button></p>`;
  document.getElementById('back').onclick = home;
  document.getElementById('edit').onclick = () => form(c);
  document.getElementById('del').onclick = async () => {
    if (!confirm(c.name + ' কে মুছবেন?')) return;
    await store('readwrite', s => s.put({ ...c, deleted: Date.now() }));
    home();
  };
}

openDB().then(d => { db = d; navigator.storage?.persist?.(); return home(); })
  .catch(() => app.textContent = 'ডেটা খোলা যায়নি। সাধারণ Chrome ট্যাবে খুলুন।');
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
