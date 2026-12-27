const app = document.getElementById('app');
let db, list = [];

function openDB() {
  return new Promise((ok, fail) => {
    const r = indexedDB.open('dokan', 3);
    r.onupgradeneeded = () => ['customers', 'products', 'suppliers'].forEach(n => {
      if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n, { keyPath: 'id' });
    });
    r.onblocked = () => alert('অ্যাপের অন্য সব ট্যাব বন্ধ করে আবার খুলুন।');
    r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); ok(r.result); };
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

async function customers(mode) {
  nav(1);
  list = (await store('readonly', s => s.getAll())).filter(c => !c.deleted);
  app.innerHTML = `<input id="q" type="search" placeholder="নাম, মোবাইল বা গ্রাম">
    <button id="add">+ নতুন কাস্টমার</button><div id="items" style="margin-top:10px"></div>`;
  if (mode) app.insertAdjacentHTML('afterbegin', `<h3>${mode === 'sale' ? 'কার কাছে বিক্রি?' : 'কে টাকা দিল?'}</h3>`);
  const draw = () => {
    const q = document.getElementById('q').value.trim().toLowerCase();
    const found = list.filter(c => (c.name + c.mobile + c.village).toLowerCase().includes(q));
    document.getElementById('items').innerHTML = found.map(c =>
      `<button class="row" data-id="${c.id}">${avatar(c)}<div>${esc(c.name)}<small>${esc(c.village)} ${esc(c.mobile)}</small></div><span class="due">${taka(c.due)}</span></button>`
    ).join('') || '<p>কোনো কাস্টমার নেই। উপরের বোতাম চেপে যোগ করুন।</p>';
    document.querySelectorAll('.row').forEach(b => b.onclick = async () => mode ? entry(await get(b.dataset.id), mode) : profile(b.dataset.id));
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

const ICONS = {
  sale: 'M3 4h2l2.5 11h10l2-8H6M9 20h.01M17 20h.01',
  pay: 'M3 7h16v12H3zM3 7l12-3v3M15 13h.01',
  person: 'M9 11a4 4 0 100-8 4 4 0 000 8zM2 21c0-4 3-6 7-6s7 2 7 6M19 8v6M16 11h6',
  box: 'M4 8l8-5 8 5v9l-8 4-8-4zM4 8l8 4 8-4M12 12v9'
};
const quick = (id, label, color) => `<button class="quick" id="${id}"><span style="background:${color}"><svg viewBox="0 0 24 24"><path d="${ICONS[id]}"/></svg></span>${label}</button>`;

async function home() {
  nav(0);
  const list = await all(), goods = await products(), tx = rows(list), today = new Date().toDateString();
  const now = tx.filter(r => new Date(r.t.at).toDateString() === today);
  const sum = f => now.reduce((n, r) => n + f(r.t), 0);
  const low = goods.filter(p => p.stock / (p.sackKg || 1) <= (conf().low ?? 5));
  app.innerHTML = `<input id="find" type="search" placeholder="কাস্টমার বা পণ্য খুঁজুন"><div id="found"></div>
    <div class="card">আজকের লাভ<small>তালিকার পণ্য থেকে</small><span class="big profit">${taka(sum(t => (t.items || []).reduce((n, i) => n + (i.price - i.cost) * i.qty, 0)))}</span>
    <div class="stats"><div>বিক্রি<b>${taka(sum(t => t.type === 'sale' ? t.total : 0))}</b></div><div>নগদ ও উশুল<b class="profit">${taka(sum(t => t.paid))}</b></div><div>মোট বাকি<b class="due">${taka(list.reduce((n, c) => n + c.due, 0))}</b></div></div></div>
    <div class="quicks">${quick('sale', 'বিক্রি', '#0f4527')}${quick('pay', 'উশুল', '#f5b942')}${quick('person', 'কাস্টমার', '#dcebfa')}${quick('box', 'মাল কেনা', '#f9e2d5')}</div>
    ${low.length ? `<div class="card warn"><b>স্টক কম:</b> ${low.map(p => esc(p.name)).join(', ')}</div>` : ''}
    <h3>সাম্প্রতিক লেনদেন</h3>${tx.slice(0, 10).map(r => line(r.c, r.t)).join('') || '<p>উপরের বিক্রি বা উশুল বোতাম চেপে শুরু করুন।</p>'}`;
  const $ = k => document.getElementById(k);
  $('sale').onclick = () => customers('sale');
  $('pay').onclick = () => customers('pay');
  $('person').onclick = () => form();
  $('box').onclick = () => suppliersPage();
  $('find').oninput = e => {
    const q = e.target.value.trim().toLowerCase();
    const people = q ? list.filter(c => (c.name + c.mobile + c.village).toLowerCase().includes(q)) : [];
    const items = q ? goods.filter(p => (p.name + p.company + p.supplier + p.cat).toLowerCase().includes(q)) : [];
    $('found').innerHTML = people.map(c => `<button class="row" data-c="${c.id}">${avatar(c)}<div>${esc(c.name)}<small>${esc(c.village)}</small></div><span class="due">${taka(c.due)}</span></button>`).join('')
      + items.map(p => `<button class="row" data-p="${p.id}"><div>${esc(p.name)}<small>${p.cat}</small></div><span>${stockText(p)}</span></button>`).join('')
      + (q && !people.length && !items.length ? '<p>কিছু পাওয়া যায়নি।</p>' : '');
    document.querySelectorAll('[data-c]').forEach(b => b.onclick = () => profile(b.dataset.c));
    document.querySelectorAll('[data-p]').forEach(b => b.onclick = () => stockForm(goods.find(p => p.id === b.dataset.p)));
  };
}

async function ledger() {
  nav(3);
  app.innerHTML = rows(await all()).map(r => line(r.c, r.t)).join('') || '<p>এখনও কোনো লেনদেন নেই।</p>';
}

async function profile(id) {
  nav(1);
  const c = await get(id), r = remaining(c);
  app.innerHTML = `<div class="row">${avatar(c)}<div><b>${esc(c.name)}</b><small>${esc(c.village)} ${esc(c.mobile)}</small></div></div>
    <div class="card">মোট বাকি<br><span class="due big">${taka(c.due)}</span></div>
    <p><button id="sale">বিক্রি</button> <button id="pay">টাকা জমা</button> ${c.due > 0 && c.mobile ? '<button class="plain" id="wa">WhatsApp তাগাদা</button>' : ''}</p>
    ${live(c).sort((x, y) => y.at - x.at).map(t => line(c, t, r.left[t.id]) + `<button class="plain del" data-id="${t.id}">এই এন্ট্রি মুছুন</button>`).join('')}
    ${r.opening > 0 ? `<div class="card">আগের বাকি ${taka(r.opening)}<small>${when(c.created)}</small><small>এখনও পাওনা ${taka(r.left.opening)}</small></div>` : ''}
    <p><button class="plain" id="edit">তথ্য বদলান</button> <button class="plain" id="del">কাস্টমার মুছুন</button></p>`;
  const $ = k => document.getElementById(k);
  $('sale').onclick = () => entry(c, 'sale');
  $('pay').onclick = () => entry(c, 'pay');
  $('edit').onclick = () => form(c);
  if ($('wa')) $('wa').onclick = () => {
    let n = c.mobile.replace(/[০-৯]/g, d => '০১২৩৪৫৬৭৮৯'.indexOf(d)).replace(/\D/g, '');
    if (n.startsWith('0')) n = '88' + n;
    const text = (conf().sms || SMS).replace('{নাম}', c.name).replace('{বাকি}', taka(c.due)).replace('{দোকান}', conf().shop || 'দোকান');
    window.open(`https://wa.me/${n}?text=${encodeURIComponent(text)}`, '_blank');
  };
  $('del').onclick = async () => {
    if (!confirm(c.name + ' কে মুছবেন?')) return;
    await store('readwrite', s => s.put({ ...c, deleted: Date.now() }));
    customers();
  };
  document.querySelectorAll('.del').forEach(b => b.onclick = async () => {
    if (!confirm('এই এন্ট্রি মুছবেন?')) return;
    await saveEntry(id, { id: b.dataset.id }, true);
    profile(id);
  });
}

async function entry(c, type) {
  const sale = type === 'sale';
  const goods = sale ? await products() : [], cart = [];
  app.innerHTML = `<form id="f"><h3>${esc(c.name)}: ${sale ? 'বিক্রি' : 'টাকা জমা'}</h3><p>আগের বাকি ${taka(c.due)}</p>
    <label>তারিখ ও সময়<input name="at" type="datetime-local" value="${localNow()}" required></label>
     ${sale && goods.length ? `<div class="card"><b>পণ্য যোগ করুন</b>
    <select name="pid">${goods.map(p => `<option value="${p.id}">${esc(p.name)} (স্টক ${stockText(p)})</option>`).join('')}</select>
    <select name="unit"></select><input name="qty" type="number" min="0" step="any" placeholder="পরিমাণ">
    <input name="price" type="number" min="0" step="any" placeholder="দর ৳"><button type="button" id="additem">তালিকায় যোগ</button><div id="cart"></div></div>` : ''}
    ${sale ? `<input name="note" placeholder="পণ্য ও পরিমাণ (যেমন ইউরিয়া ২ বস্তা)" required>
    <input name="total" type="number" min="1" step="any" placeholder="মোট দাম ৳" required>` : ''}
    <input name="paid" type="number" min="${sale ? 0 : 1}" step="any" placeholder="${sale ? 'আজ নগদ দিল ৳ (না দিলে ফাঁকা)' : 'জমার পরিমাণ ৳'}" ${sale ? '' : 'required'}>
    ${sale ? '<label>মেমোর ছবি<input name="photo" type="file" accept="image/*"></label>' : ''}
    <button>সেভ করুন</button> <button type="button" class="plain" id="back">ফিরে যান</button></form>`;
  document.getElementById('back').onclick = () => profile(c.id);
  if (sale && goods.length) {
    const f = document.getElementById('f').elements;
    const p = () => goods.find(g => g.id === f.pid.value);
    const price = () => f.price.value = f.unit.value === 'kg' ? p().kgSell : p().sell;
    const units = () => { f.unit.innerHTML = p().sackKg ? '<option value="sack">বস্তা</option><option value="kg">কেজি</option>' : '<option value="pc">টি</option>'; price(); };
    const draw = () => {
      document.getElementById('cart').innerHTML = cart.map((i, n) => `<div>${esc(i.name)} ${i.qty} ${unitName[i.unit]} × ${taka(i.price)} <button type="button" class="plain" data-n="${n}">বাদ</button></div>`).join('');
      document.querySelectorAll('#cart button').forEach(b => b.onclick = () => { cart.splice(b.dataset.n, 1); draw(); });
      f.total.value = cart.reduce((n, i) => n + i.qty * i.price, 0) || '';
      f.total.readOnly = cart.length > 0;
      f.note.value = cart.map(i => `${i.name} ${i.qty} ${unitName[i.unit]}`).join(', ');
      f.note.readOnly = cart.length > 0;
    };
    f.pid.onchange = units; f.unit.onchange = price; units();
    document.getElementById('additem').onclick = () => {
      const g = p(), unit = f.unit.value, qty = Number(f.qty.value), rate = Number(f.price.value);
      if (!(qty > 0) || !(rate > 0)) return alert('পরিমাণ আর দর লিখুন।');
      const base = unit === 'sack' ? qty * g.sackKg : qty;
      const used = cart.filter(i => i.pid === g.id).reduce((n, i) => n + i.base, 0);
      if (used + base > g.stock) alert('সতর্কতা: স্টকের চেয়ে বেশি বিক্রি হচ্ছে।');
      cart.push({ pid: g.id, name: g.name, unit, qty, price: rate, base, cost: unit === 'kg' ? g.buy / g.sackKg : g.buy });
      f.qty.value = ''; draw();
    };
  }
  document.getElementById('f').onsubmit = async e => {
    e.preventDefault();
    const f = e.target.elements, btn = e.submitter;
    const paid = Number(f.paid.value || 0), total = sale ? Number(f.total.value) : 0;
    if (sale && paid > total) return alert('নগদ টাকা মোট দামের বেশি হতে পারবে না।');
    if (!sale && paid > c.due) return alert('জমা মোট বাকির বেশি হতে পারবে না।');
    if (sale && f.qty?.value) return alert('পণ্যটি এখনও তালিকায় যোগ হয়নি। আগে "তালিকায় যোগ" চাপুন, তারপর সেভ করুন।');
    if (sale && goods.length && !cart.length && !confirm('তালিকা থেকে কোনো পণ্য নেননি, তাই স্টক কমবে না। এভাবেই সেভ করবেন?')) return;
    btn.disabled = true;
    try {
      const t = { id: String(Date.now()), type, at: new Date(f.at.value).getTime(), created: Date.now(), total, paid };
      if (sale) t.note = f.note.value.trim();
      if (sale && f.photo.files[0]) t.photo = await shrink(f.photo.files[0]);
      if (cart.length) t.items = cart;
      await saveEntry(c.id, t, false);
      profile(c.id);
    } catch (err) {
      btn.disabled = false;
      alert('সেভ হয়নি। আবার চেষ্টা করুন।');
    }
  };
}

const CATS = ['সার', 'কীটনাশক', 'ছত্রাকনাশক', 'আগাছানাশক', 'বীজ', 'অন্যান্য'];
const unitName = { sack: 'বস্তা', kg: 'কেজি', pc: 'টি' };
const stockText = p => p.sackKg ? `${+(p.stock / p.sackKg).toFixed(2)} বস্তা (${+p.stock.toFixed(2)} কেজি)` : `${p.stock} টি`;
const products = () => new Promise((ok, fail) => {
  const q = db.transaction('products').objectStore('products').getAll();
  q.onsuccess = () => ok(q.result.filter(p => !p.deleted));
  q.onerror = () => fail(q.error);
});

// কাস্টমারের বাকি আর পণ্যের স্টক একসাথে বদলায়, একটা ব্যর্থ হলে কোনোটাই বদলায় না
function saveEntry(cid, entry, remove) {
  return new Promise((ok, fail) => {
    const tr = db.transaction(['customers', 'products'], 'readwrite');
    const cs = tr.objectStore('customers'), ps = tr.objectStore('products');
    cs.get(cid).onsuccess = e => {
      const c = e.target.result;
      const t = remove ? c.tx.find(x => x.id === entry.id) : entry;
      if (remove && t.deleted) return;
      if (remove) t.deleted = Date.now(); else c.tx = [...(c.tx || []), t];
      const sign = remove ? -1 : 1;
      c.due += sign * change(t);
      c.updated = Date.now();
      cs.put(c);
      const moved = {};
      (t.items || []).forEach(i => moved[i.pid] = (moved[i.pid] || 0) + i.base);
      Object.entries(moved).forEach(([pid, qty]) => ps.get(pid).onsuccess = ev => {
        const p = ev.target.result;
        if (p) { p.stock -= sign * qty; ps.put(p); }
      });
    };
    tr.oncomplete = ok;
    tr.onerror = tr.onabort = () => fail(tr.error);
  });
}

async function goodsPage(cat = 'সব') {
  nav(2);
  const list = (await products()).filter(p => cat === 'সব' || p.cat === cat)
    .sort((x, y) => (y.sell - y.buy) - (x.sell - x.buy));
  app.innerHTML = `<button id="add">+ নতুন পণ্য</button> <button class="plain" id="sups">সাপ্লায়ার ও মাল কেনা</button><select id="cat">${['সব', ...CATS].map(x => `<option ${x === cat ? 'selected' : ''}>${x}</option>`).join('')}</select>
    ${list.map(p => `<button class="row" data-id="${p.id}"><div><b>${esc(p.name)}</b><small>${p.cat} · ${esc(p.company)} ${esc(p.supplier)}</small><small>ক্রয় ${taka(p.buy)}, বিক্রয় ${taka(p.sell)}, লাভ ${taka(p.sell - p.buy)}</small></div><span>${stockText(p)}</span></button><button class="plain stock" data-s="${p.id}">+ স্টক যোগ বা সংশোধন</button>`).join('') || '<p>কোনো পণ্য নেই।</p>'}`;
  document.querySelectorAll('[data-s]').forEach(b => b.onclick = () => stockForm(list.find(p => p.id === b.dataset.s)));
  document.getElementById('add').onclick = () => goodsForm();
  document.getElementById('sups').onclick = suppliersPage;
  document.getElementById('cat').onchange = e => goodsPage(e.target.value);
  document.querySelectorAll('.row').forEach(b => b.onclick = async () => goodsForm((await products()).find(p => p.id === b.dataset.id)));
}

function goodsForm(p) {
  const num = (name, label, value, need) => `<label>${label}<input name="${name}" type="number" min="0" step="any" value="${value ?? ''}" ${need ? 'required' : ''}></label>`;
  app.innerHTML = `<form id="f"><h3>${p ? 'পণ্য' : 'নতুন পণ্য'}</h3>
    <input name="name" placeholder="পণ্যের নাম" required value="${esc(p?.name)}">
    <select name="cat">${CATS.map(x => `<option ${p?.cat === x ? 'selected' : ''}>${x}</option>`).join('')}</select>
    <input name="company" placeholder="কোম্পানি" value="${esc(p?.company)}">
    <input name="supplier" placeholder="সাপ্লায়ার" value="${esc(p?.supplier)}">
    ${p ? `<p>স্টক: <b>${stockText(p)}</b></p>` : num('sackKg', 'বস্তায় কত কেজি (বস্তা না হলে ফাঁকা)')}
    ${num('buy', p?.sackKg ? 'ক্রয় দাম (প্রতি বস্তা)' : 'ক্রয় দাম (প্রতি বস্তা বা প্রতিটি)', p?.buy, true)}
    ${num('sell', 'বিক্রয় দাম (প্রতি বস্তা বা প্রতিটি)', p?.sell, true)}
    ${!p || p.sackKg ? num('kgSell', 'খুচরা প্রতি কেজি বিক্রয় দাম', p?.kgSell) : ''}
    ${p ? '' : num('add', 'শুরুর স্টক (বস্তা বা টি)')}
    <button>সেভ করুন</button> <button type="button" class="plain" id="back">ফিরে যান</button></form>
    ${(p?.purchases || []).slice().reverse().map(x => `<div class="card">${x.qty} ${p.sackKg ? 'বস্তা' : 'টি'} × ${taka(x.price)}<small>${when(x.at)} ${esc(x.supplier)}</small></div>`).join('')}`;
  document.getElementById('back').onclick = () => goodsPage();
  document.getElementById('f').onsubmit = async e => {
    e.preventDefault();
    const f = e.target.elements, btn = e.submitter;
    btn.disabled = true;
    try {
      const item = p ? (await products()).find(x => x.id === p.id) : { id: 'p' + Date.now(), sackKg: Number(f.sackKg.value || 0), stock: 0, purchases: [] };
      const size = item.sackKg || 1, add = Number(f.add?.value || 0), price = Number(f.buy.value);
      let buy = price;
      // আগের স্টক আর নতুন কেনার পরিমাণ ধরে গড় ক্রয় দাম
      if (p && add > 0 && price !== item.buy) {
        const old = Math.max(0, item.stock / size);
        buy = +((old * item.buy + add * price) / (old + add)).toFixed(2);
      }
      Object.assign(item, { name: f.name.value.trim(), cat: f.cat.value, company: f.company.value.trim(), supplier: f.supplier.value.trim(), buy, sell: Number(f.sell.value), kgSell: Number(f.kgSell?.value || 0) });
      if (add > 0) {
        item.stock += add * size;
        item.purchases.push({ at: Date.now(), qty: add, price, supplier: item.supplier });
      }
      await new Promise((ok, fail) => {
        const tr = db.transaction('products', 'readwrite');
        tr.objectStore('products').put(item);
        tr.oncomplete = ok; tr.onerror = tr.onabort = () => fail(tr.error);
      });
      goodsPage();
    } catch (err) {
      btn.disabled = false;
      alert('সেভ হয়নি। আবার চেষ্টা করুন।');
    }
  };
}

function stockForm(p) {
  nav(2);
  const size = p.sackKg || 1, unit = p.sackKg ? 'বস্তা' : 'টি';
  app.innerHTML = `<h3>${esc(p.name)}</h3><p>এখন স্টক: <b>${stockText(p)}</b><br>এখনকার গড় ক্রয় দাম: ${taka(p.buy)}</p>
    <form id="f"><label>নতুন কত ${unit} এলো<input name="qty" type="number" min="0.01" step="any" required></label>
    <label>এবার প্রতি ${unit} কত দামে কিনলেন<input name="price" type="number" min="0" step="any" value="${p.buy}" required></label>
    <input name="supplier" placeholder="সাপ্লায়ার" value="${esc(p.supplier)}"><div class="card" id="preview"></div><button>স্টকে যোগ করুন</button></form>
    <h3>হিসাব না মিললে</h3><form id="g"><label>গুনে দেখলেন কত ${unit} আছে<input name="count" type="number" min="0" step="any" required></label><button class="plain">স্টক সংশোধন করুন</button></form>
    <p><button class="plain" id="back">ফিরে যান</button></p>
    ${(p.purchases || []).slice().reverse().map(x => `<div class="card">${x.fix ? `সংশোধন: ${x.from} থেকে ${x.qty} ${unit}` : `কেনা ${x.qty} ${unit} × ${taka(x.price)}`}<small>${when(x.at)} ${esc(x.supplier)}</small></div>`).join('')}`;
  const f = document.getElementById('f').elements;
  const average = (x, qty, price) => {
    const old = Math.max(0, x.stock / size);
    return +((old * x.buy + qty * price) / (old + qty)).toFixed(2);
  };
  const preview = () => {
    const qty = Number(f.qty.value), price = Number(f.price.value);
    document.getElementById('preview').innerHTML = qty > 0 ? `মোট স্টক হবে <b>${+(p.stock / size + qty).toFixed(2)} ${unit}</b><br>গড় ক্রয় দাম হবে <b>${taka(average(p, qty, price))}</b><br>এই কেনার মোট ${taka(qty * price)}` : 'পরিমাণ লিখলে হিসাব দেখাবে।';
  };
  f.qty.oninput = f.price.oninput = preview;
  preview();
  // একই লেনদেনে পড়ে তারপর লেখা হয়, যাতে পুরোনো স্টক দিয়ে হিসাব না বসে
  const update = (btn, change) => {
    btn.disabled = true;
    const tr = db.transaction('products', 'readwrite'), ps = tr.objectStore('products');
    ps.get(p.id).onsuccess = e => { const x = e.target.result; change(x); ps.put(x); };
    tr.oncomplete = () => goodsPage();
    tr.onerror = tr.onabort = () => { btn.disabled = false; alert('সেভ হয়নি। আবার চেষ্টা করুন।'); };
  };
  document.getElementById('f').onsubmit = e => {
    e.preventDefault();
    const qty = Number(f.qty.value), price = Number(f.price.value), supplier = f.supplier.value.trim();
    update(e.submitter, x => {
      x.buy = average(x, qty, price);
      x.stock += qty * size;
      x.purchases = [...(x.purchases || []), { at: Date.now(), qty, price, supplier }];
    });
  };
  document.getElementById('g').onsubmit = e => {
    e.preventDefault();
    const count = Number(e.target.elements.count.value);
    update(e.submitter, x => {
      x.purchases = [...(x.purchases || []), { at: Date.now(), fix: true, from: +(x.stock / size).toFixed(2), qty: count, supplier: '' }];
      x.stock = count * size;
    });
  };
  document.getElementById('back').onclick = () => goodsPage();
}

const enc = new TextEncoder();
const b64 = buf => { const a = new Uint8Array(buf); let s = ''; for (let i = 0; i < a.length; i += 32768) s += String.fromCharCode(...a.subarray(i, i + 32768)); return btoa(s); };
const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function makeKey(password, salt) {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 250000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
}
const fingerprint = async (password, salt) => b64(await crypto.subtle.exportKey('raw', await makeKey(password, salt)));
const saved = () => JSON.parse(localStorage.getItem('dokan-pass') || 'null');
async function remember(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  localStorage.setItem('dokan-pass', JSON.stringify({ salt: b64(salt), hash: await fingerprint(password, salt) }));
}
const matches = async password => { const p = saved(); return !p || await fingerprint(password, bytes(p.salt)) === p.hash; };

const STORES = ['customers', 'products', 'suppliers'];
function readAll() {
  return new Promise((ok, fail) => {
    const tr = db.transaction(STORES);
    const q = STORES.map(n => tr.objectStore(n).getAll());
    tr.oncomplete = () => ok(Object.fromEntries(STORES.map((n, i) => [n, q[i].result])));
    tr.onerror = tr.onabort = () => fail(tr.error);
  });
}
// পুরোনো তথ্য মোছা আর নতুন তথ্য বসানো একই লেনদেনে, মাঝপথে ব্যর্থ হলে আগেরটাই থাকবে
function replaceAll(data) {
  return new Promise((ok, fail) => {
    const tr = db.transaction(STORES, 'readwrite');
    STORES.forEach(n => {
      const st = tr.objectStore(n);
      st.clear();
      (data[n] || []).forEach(x => st.put(x));
    });
    tr.oncomplete = ok;
    tr.onerror = tr.onabort = () => fail(tr.error);
  });
}

function backupPage() {
  nav(4);
  const first = !saved(), last = Number(localStorage.getItem('dokan-last'));
  app.innerHTML = `<button class="plain" id="up">‹ সেটিং</button><h3>ব্যাকআপ</h3><p>শেষ ব্যাকআপ: <b>${last ? when(last) : 'এখনও হয়নি'}</b></p>
    <form id="b"><input name="pass" type="password" minlength="8" required placeholder="${first ? 'নতুন ব্যাকআপ পাসওয়ার্ড (৮+ অক্ষর)' : 'ব্যাকআপ পাসওয়ার্ড'}">
    ${first ? '<input name="again" type="password" required placeholder="পাসওয়ার্ড আবার লিখুন"><p class="card warn">পাসওয়ার্ডটি লিখে নিরাপদে রাখুন। ভুলে গেলে ব্যাকআপ ফাইল খোলা যাবে না।</p>' : ''}
    <button>ব্যাকআপ ফাইল বানান</button></form><div id="out"></div>
    <h3>রিস্টোর</h3><form id="r"><input name="file" type="file" required><input name="pass" type="password" required placeholder="ওই ফাইলের পাসওয়ার্ড"><button class="plain">ফাইল থেকে ফিরিয়ে আনুন</button></form>`;
  document.getElementById('up').onclick = settings;
  document.getElementById('b').onsubmit = async e => {
    e.preventDefault();
    const f = e.target.elements, btn = e.submitter, pass = f.pass.value;
    if (first && pass !== f.again.value) return alert('দুই পাসওয়ার্ড মেলেনি।');
    btn.disabled = true;
    try {
      if (!await matches(pass)) return alert('পাসওয়ার্ড ভুল। ব্যাকআপ হবে না।');
      const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
      const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await makeKey(pass, salt), enc.encode(JSON.stringify({ ...await readAll(), conf: conf() })));
      if (first) await remember(pass);
      const name = `dokan-backup-${localNow().replace(/[:T]/g, '-')}.txt`;
      const file = new File([JSON.stringify({ app: 'dokan', salt: b64(salt), iv: b64(iv), data: b64(data) })], name, { type: 'text/plain' });
      const out = document.getElementById('out');
      out.innerHTML = `<p class="card">ফাইল তৈরি। এবার ফোনের বাইরে রাখুন।</p><button id="share">Google Drive-এ পাঠান</button> <button class="plain" id="save">ফোনে ডাউনলোড</button>`;
      const done = () => localStorage.setItem('dokan-last', Date.now());
      document.getElementById('share').onclick = async () => {
        if (!navigator.canShare?.({ files: [file] })) return alert('শেয়ার করা যাচ্ছে না। ডাউনলোড করে Drive-এ আপলোড করুন।');
        try { await navigator.share({ files: [file] }); done(); } catch (err) {}
      };
      document.getElementById('save').onclick = () => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(file); a.download = name; a.click(); done();
      };
    } catch (err) {
      alert('ব্যাকআপ বানানো যায়নি।');
    } finally {
      btn.disabled = false;
    }
  };
  document.getElementById('r').onsubmit = async e => {
    e.preventDefault();
    const f = e.target.elements, pass = f.pass.value;
    if (!await matches(pass)) return alert('পাসওয়ার্ড এই অ্যাপের ব্যাকআপ পাসওয়ার্ডের সাথে মেলে না।');
    let data;
    try {
      const j = JSON.parse(await f.file.files[0].text());
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(j.iv) }, await makeKey(pass, bytes(j.salt)), bytes(j.data));
      data = JSON.parse(new TextDecoder().decode(plain));
    } catch (err) {
      return alert('ফাইল বা পাসওয়ার্ড ঠিক নেই। কিছু বদলানো হয়নি।');
    }
    if (!confirm('এখনকার সব তথ্য মুছে ব্যাকআপের তথ্য বসবে। চালিয়ে যাবেন?')) return;
    try {
      await replaceAll(data);
      if (data.conf) { setConf({ ...data.conf, pin: conf().pin }); applyConf(); }
      if (!saved()) await remember(pass);
      alert('সব তথ্য ফিরে এসেছে।');
      home();
    } catch (err) {
      alert('রিস্টোর হয়নি। আগের তথ্যই আছে।');
    }
  };
}

const SMS = 'আসসালামু আলাইকুম {নাম}, আপনার বাকি {বাকি}। সুবিধামতো পরিশোধের অনুরোধ রইল। {দোকান}';
const conf = () => JSON.parse(localStorage.getItem('dokan-conf') || '{}');
const setConf = v => localStorage.setItem('dokan-conf', JSON.stringify({ ...conf(), ...v }));
function applyConf() {
  document.querySelector('h1').textContent = conf().shop || 'দোকান খাতা';
  (conf().cats || []).forEach(x => { if (!CATS.includes(x)) CATS.push(x); });
}

function settings() {
  nav(4);
  const items = [['দোকানের তথ্য', shopPage], ['পণ্যের ক্যাটাগরি', catPage], ['অ্যাপ লক (PIN)', pinPage], ['WhatsApp তাগাদার লেখা', smsPage], ['স্টক সতর্কতার সীমা', lowPage], ['ব্যাকআপ ও রিস্টোর', backupPage]];
  app.innerHTML = items.map(x => `<button class="row">${x[0]}<div></div>›</button>`).join('');
  app.querySelectorAll('.row').forEach((b, i) => b.onclick = () => items[i][1]());
}

function sub(title, body, save) {
  app.innerHTML = `<button class="plain" id="up">‹ সেটিং</button><h3>${title}</h3><form id="s">${body}<button>সেভ করুন</button></form>`;
  document.getElementById('up').onclick = settings;
  document.getElementById('s').onsubmit = async e => {
    e.preventDefault();
    if (await save(e.target.elements) !== false) { applyConf(); settings(); }
  };
}
const field = (name, label, value, more = '') => `<label>${label}<input name="${name}" value="${esc(value)}" ${more}></label>`;

const shopPage = () => sub('দোকানের তথ্য', field('shop', 'দোকানের নাম', conf().shop) + field('owner', 'মালিকের নাম', conf().owner) + field('phone', 'মোবাইল', conf().phone, 'type="tel"') + field('address', 'ঠিকানা', conf().address),
  f => setConf({ shop: f.shop.value.trim(), owner: f.owner.value.trim(), phone: f.phone.value.trim(), address: f.address.value.trim() }));
const catPage = () => sub('পণ্যের ক্যাটাগরি', `<p class="card">${CATS.map(esc).join(', ')}</p>` + field('cat', 'নতুন ক্যাটাগরি', '', 'required'),
  f => { const x = f.cat.value.trim().replace(/[<>&"]/g, ''); if (x) setConf({ cats: [...(conf().cats || []), x] }); });
const smsPage = () => sub('তাগাদার লেখা', '<p>{নাম}, {বাকি}, {দোকান} লেখাগুলোর জায়গায় আসল তথ্য বসবে।</p>' + `<textarea name="sms" rows="5" required>${esc(conf().sms || SMS)}</textarea>`,
  f => setConf({ sms: f.sms.value }));
const lowPage = () => sub('স্টক সতর্কতার সীমা', field('low', 'কত বস্তা বা টি বাকি থাকলে সতর্ক করবে', conf().low ?? 5, 'type="number" min="0" required'),
  f => setConf({ low: Number(f.low.value) }));

function pinPage() {
  if (!saved()) {
    alert('PIN ভুলে গেলে খোলার জন্য আগে ব্যাকআপ পাসওয়ার্ড বানান।');
    return backupPage();
  }
  sub('অ্যাপ লক', `<p>এখন: <b>${conf().pin ? 'চালু' : 'বন্ধ'}</b></p>` + field('pass', 'ব্যাকআপ পাসওয়ার্ড', '', 'type="password" required') + field('pin', 'নতুন PIN (৪-৬ সংখ্যা, বন্ধ করতে ফাঁকা)', '', 'type="password" inputmode="numeric" pattern="[0-9]{4,6}"'), async f => {
    if (!await matches(f.pass.value)) { alert('পাসওয়ার্ড ভুল।'); return false; }
    if (!f.pin.value) return setConf({ pin: null });
    const salt = crypto.getRandomValues(new Uint8Array(16));
    setConf({ pin: { salt: b64(salt), hash: await fingerprint(f.pin.value, salt) } });
  });
}

function lockScreen() {
  const bar = document.querySelector('nav');
  bar.hidden = true;
  app.innerHTML = `<form id="l"><input name="pin" type="password" placeholder="PIN বা ব্যাকআপ পাসওয়ার্ড" required><button>খুলুন</button></form>`;
  document.getElementById('l').onsubmit = async e => {
    e.preventDefault();
    const v = e.target.elements.pin.value, p = conf().pin;
    if (await fingerprint(v, bytes(p.salt)) !== p.hash && !await matches(v)) return alert('ভুল হয়েছে।');
    bar.hidden = false;
    home();
  };
}

// ২ মিনিটের বেশি বাইরে থাকলে আবার PIN চাইবে
let leftAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) leftAt = Date.now();
  else if (db && conf().pin && leftAt && Date.now() - leftAt > 120000) lockScreen();
});

const suppliers = () => new Promise((ok, fail) => {
  const q = db.transaction('suppliers').objectStore('suppliers').getAll();
  q.onsuccess = () => ok(q.result);
  q.onerror = () => fail(q.error);
});

async function suppliersPage() {
  nav(2);
  const list = await suppliers();
  app.innerHTML = `<div class="card">সাপ্লায়ারদের পাবে<span class="due big">${taka(list.reduce((n, x) => n + x.due, 0))}</span></div><button id="add">+ নতুন সাপ্লায়ার</button>
    ${list.map(x => `<button class="row" data-id="${x.id}"><div><b>${esc(x.name)}</b><small>${esc(x.rep)} ${esc(x.mobile)}</small></div><span class="due">${taka(x.due)}</span></button>`).join('') || '<p>কোনো সাপ্লায়ার নেই।</p>'}`;
  document.getElementById('add').onclick = () => supplierForm();
  app.querySelectorAll('[data-id]').forEach(b => b.onclick = () => supplierPage(b.dataset.id));
}

function supplierForm(x) {
  app.innerHTML = `<form id="f">${field('name', 'কোম্পানি / সাপ্লায়ারের নাম', x?.name, 'required')}${field('rep', 'প্রতিনিধি', x?.rep)}${field('mobile', 'মোবাইল', x?.mobile, 'type="tel"')}
    ${field('limit', 'সর্বোচ্চ ক্রয় সীমা (বাকি) ৳', x?.limit || '', 'type="number" min="0" step="any"')}${x ? '' : field('due', 'আগের দেনা ৳', '', 'type="number" min="0" step="any"')}
    <button>সেভ করুন</button> <button type="button" class="plain" id="back">ফিরে যান</button></form>`;
  document.getElementById('back').onclick = () => x ? supplierPage(x.id) : suppliersPage();
  document.getElementById('f').onsubmit = async e => {
    e.preventDefault();
    const f = e.target.elements;
    e.submitter.disabled = true;
    const now = Date.now();
    const item = x ? (await suppliers()).find(y => y.id === x.id) : { id: 's' + now, created: now, due: Number(f.due.value || 0), tx: [] };
    Object.assign(item, { name: f.name.value.trim(), rep: f.rep.value.trim(), mobile: f.mobile.value.trim(), limit: Number(f.limit.value || 0) });
    const tr = db.transaction('suppliers', 'readwrite');
    tr.objectStore('suppliers').put(item);
    tr.oncomplete = () => supplierPage(item.id);
    tr.onerror = tr.onabort = () => { e.submitter.disabled = false; alert('সেভ হয়নি।'); };
  };
}

// দেনা, স্টক আর গড় ক্রয় দাম একই লেনদেনে বদলায়
function saveSupply(sid, entry, remove) {
  return new Promise((ok, fail) => {
    const tr = db.transaction(['suppliers', 'products'], 'readwrite');
    const ss = tr.objectStore('suppliers'), ps = tr.objectStore('products');
    ss.get(sid).onsuccess = e => {
      const x = e.target.result;
      const t = remove ? x.tx.find(y => y.id === entry.id) : entry;
      if (remove && t.deleted) return;
      if (remove) t.deleted = Date.now(); else x.tx.push(t);
      x.due += (remove ? -1 : 1) * (t.total - t.paid);
      ss.put(x);
      const groups = {};
      (t.items || []).forEach(i => (groups[i.pid] = groups[i.pid] || []).push(i));
      Object.entries(groups).forEach(([pid, items]) => ps.get(pid).onsuccess = ev => {
        const p = ev.target.result;
        if (!p) return;
        const size = p.sackKg || 1;
        items.forEach(i => {
          if (remove) { p.stock -= i.base; return; }
          const old = Math.max(0, p.stock / size);
          p.buy = +((old * p.buy + i.qty * i.price) / (old + i.qty)).toFixed(2);
          p.stock += i.base;
          p.purchases = [...(p.purchases || []), { at: t.at, qty: i.qty, price: i.price, supplier: x.name }];
        });
        if (remove) p.purchases = [...(p.purchases || []), { at: Date.now(), qty: +(p.stock / size).toFixed(2), from: +((p.stock + items.reduce((n, i) => n + i.base, 0)) / size).toFixed(2), fix: true, supplier: x.name + ' (ইনভয়েস মোছা)' }];
        p.supplier = x.name;
        ps.put(p);
      });
    };
    tr.oncomplete = ok;
    tr.onerror = tr.onabort = () => fail(tr.error);
  });
}

async function supplierPage(id) {
  nav(2);
  const x = (await suppliers()).find(y => y.id === id);
  app.innerHTML = `<button class="plain" id="up">‹ সাপ্লায়ার</button><h3>${esc(x.name)}</h3><small>${esc(x.rep)} ${esc(x.mobile)}</small>
    <div class="card">আমাদের দেনা<span class="due big">${taka(x.due)}</span>${x.limit ? `<small>সর্বোচ্চ সীমা ${taka(x.limit)}</small>` : ''}</div>
    ${x.limit && x.due > x.limit ? '<div class="card warn">ক্রয় সীমা পার হয়েছে।</div>' : ''}
    <p><button id="buy">মাল কেনা</button> <button id="pay">টাকা পরিশোধ</button> <button class="plain" id="edit">তথ্য বদলান</button></p>
    ${x.tx.filter(t => !t.deleted).sort((a, b) => b.at - a.at).map(t => `<div class="card">${t.items ? `<b>ইনভয়েস ${esc(t.no)}</b>` : '<b>টাকা পরিশোধ</b>'}<small>${when(t.at)}</small>
      ${(t.items || []).map(i => `<div>${esc(i.name)} <small>${esc(i.cat)} · ${i.qty} ${i.unit} × ${taka(i.price)} = ${taka(i.qty * i.price)}</small></div>`).join('')}
      ${t.items ? `মোট ${taka(t.total)}, পরিশোধ ${taka(t.paid)}` : taka(t.paid)}
      ${t.photo ? `<img class="memo" src="${t.photo}" alt="ইনভয়েসের ছবি">` : ''}</div><button class="plain del" data-t="${t.id}">এই এন্ট্রি মুছুন</button>`).join('')}`;
  const $ = k => document.getElementById(k);
  $('up').onclick = suppliersPage;
  $('buy').onclick = () => supplyForm(x, true);
  $('pay').onclick = () => supplyForm(x, false);
  $('edit').onclick = () => supplierForm(x);
  app.querySelectorAll('[data-t]').forEach(b => b.onclick = async () => {
    if (!confirm('মুছবেন? দেনা আর স্টক আগের হিসাবে ফিরবে। গড় ক্রয় দাম দরকার হলে পণ্য পাতায় ঠিক করুন।')) return;
    await saveSupply(id, { id: b.dataset.t }, true);
    supplierPage(id);
  });
}

async function supplyForm(x, buying) {
  const goods = buying ? await products() : [], cart = [];
  if (buying && !goods.length) { alert('আগে পণ্য পাতায় পণ্যটি যোগ করুন।'); return goodsPage(); }
  app.innerHTML = `<form id="f"><h3>${esc(x.name)}: ${buying ? 'মাল কেনা' : 'টাকা পরিশোধ'}</h3>
    <label>তারিখ ও সময়<input name="at" type="datetime-local" value="${localNow()}" required></label>
    ${buying ? `<input name="no" placeholder="ইনভয়েস নম্বর"><div class="card"><select name="pid">${goods.map(p => `<option value="${p.id}">${esc(p.name)} (${p.cat})</option>`).join('')}</select>
    <input name="qty" type="number" min="0" step="any"><input name="price" type="number" min="0" step="any"><button type="button" id="additem">তালিকায় যোগ</button><div id="cart"></div><b id="sum"></b></div>` : ''}
    <input name="paid" type="number" min="${buying ? 0 : 1}" step="any" placeholder="${buying ? 'এখন পরিশোধ ৳ (বাকিতে হলে ফাঁকা)' : 'পরিশোধের পরিমাণ ৳'}" ${buying ? '' : 'required'}>
    ${buying ? '<label>ইনভয়েসের ছবি<input name="photo" type="file" accept="image/*"></label>' : ''}
    <button>সেভ করুন</button> <button type="button" class="plain" id="back">ফিরে যান</button></form>`;
  const f = document.getElementById('f').elements;
  const total = () => cart.reduce((n, i) => n + i.qty * i.price, 0);
  document.getElementById('back').onclick = () => supplierPage(x.id);
  if (buying) {
    const p = () => goods.find(g => g.id === f.pid.value);
    const pick = () => {
      const u = p().sackKg ? 'বস্তা' : 'টি';
      f.qty.placeholder = `কত ${u}`; f.price.placeholder = `প্রতি ${u} ক্রয় দাম ৳`; f.price.value = p().buy;
    };
    const draw = () => {
      document.getElementById('cart').innerHTML = cart.map((i, n) => `<div>${esc(i.name)} ${i.qty} ${i.unit} × ${taka(i.price)} <button type="button" class="plain" data-n="${n}">বাদ</button></div>`).join('');
      document.getElementById('sum').textContent = 'মোট ' + taka(total());
      app.querySelectorAll('[data-n]').forEach(b => b.onclick = () => { cart.splice(b.dataset.n, 1); draw(); });
    };
    f.pid.onchange = pick; pick(); draw();
    document.getElementById('additem').onclick = () => {
      const g = p(), qty = Number(f.qty.value), price = Number(f.price.value);
      if (!(qty > 0) || !(price > 0)) return alert('পরিমাণ আর দাম লিখুন।');
      cart.push({ pid: g.id, name: g.name, cat: g.cat, qty, price, unit: g.sackKg ? 'বস্তা' : 'টি', base: qty * (g.sackKg || 1) });
      f.qty.value = ''; draw();
    };
  }
  document.getElementById('f').onsubmit = async e => {
    e.preventDefault();
    const paid = Number(f.paid.value || 0), sum = total(), btn = e.submitter;
    if (buying && (f.qty.value || !cart.length)) return alert('পণ্য "তালিকায় যোগ" করে তারপর সেভ করুন।');
    if (buying && paid > sum) return alert('পরিশোধ মোট দামের বেশি হতে পারবে না।');
    if (!buying && paid > x.due) return alert('পরিশোধ দেনার বেশি হতে পারবে না।');
    if (buying && x.limit && x.due + sum - paid > x.limit) alert('সতর্কতা: ক্রয় সীমা পার হচ্ছে।');
    btn.disabled = true;
    try {
      const t = { id: 't' + Date.now(), at: new Date(f.at.value).getTime(), total: sum, paid };
      if (buying) { t.items = cart; t.no = f.no.value.trim(); }
      if (buying && f.photo.files[0]) t.photo = await shrink(f.photo.files[0]);
      await saveSupply(x.id, t, false);
      supplierPage(x.id);
    } catch (err) {
      btn.disabled = false;
      alert('সেভ হয়নি। আবার চেষ্টা করুন।');
    }
  };
}

openDB().then(d => { db = d; navigator.storage?.persist?.(); document.querySelectorAll('nav button').forEach((b, i) => b.onclick = [home, () => customers(), () => goodsPage(), ledger, settings][i]); applyConf(); return conf().pin ? lockScreen() : home(); })
  .catch(() => app.textContent = 'ডেটা খোলা যায়নি। সাধারণ Chrome ট্যাবে খুলুন।');
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
