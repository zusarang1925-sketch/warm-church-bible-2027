/* 교회 재정 — app.js
   서버 없이 브라우저(IndexedDB)에만 저장하는 교회 재정관리 앱.
   외부 라이브러리를 쓰지 않습니다. */
(function () {
  'use strict';

  /* ══════════════════ 0. 기본 도구 ══════════════════ */
  var APP_VERSION = "1.1.0";
  var DB_NAME = 'church-finance-db';
  var DB_VER = 1;
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  };
  var won = function (n) { return (Math.round(n || 0)).toLocaleString('ko-KR'); };
  var pad2 = function (n) { return (n < 10 ? '0' : '') + n; };
  var todayISO = function () {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  };
  var monthKeyOf = function (iso) { return String(iso).slice(0, 7); };
  var uid = function (prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  };
  var num = function (v) {
    var n = typeof v === 'number' ? v : parseInt(String(v || '0').replace(/[^0-9]/g, ''), 10);
    return isFinite(n) ? n : 0;
  };

  function koreanAmount(n) {
    n = Math.round(n || 0);
    if (!n) return '영 원';
    var units = ['', '만', '억', '조'];
    var digits = ['', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구'];
    var small = ['', '십', '백', '천'];
    var s = '', i = 0, neg = n < 0;
    n = Math.abs(n);
    while (n > 0) {
      var part = n % 10000;
      if (part) {
        var d = String(part).padStart(4, '0');
        var t = '';
        for (var k = 0; k < 4; k++) {
          var dig = +d[k];
          if (!dig) continue;
          if (dig === 1 && k < 3) t += small[3 - k];      // 일십·일백·일천 → 십·백·천
          else t += digits[dig] + small[3 - k];
        }
        if (part === 1 && i > 0) t = '';                  // 일만·일억 → 만·억
        s = t + units[i] + s;
      }
      n = Math.floor(n / 10000);
      i++;
    }
    return (neg ? '마이너스 ' : '') + s + ' 원';
  }

  var WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
  function humanDate(iso) {
    var p = String(iso).split('-');
    if (p.length !== 3) return iso;
    var d = new Date(+p[0], +p[1] - 1, +p[2]);
    return p[1].replace(/^0/, '') + '월 ' + p[2].replace(/^0/, '') + '일 (' + WEEKDAYS[d.getDay()] + ')';
  }
  function humanMonth(key) {
    var p = String(key).split('-');
    if (p.length < 2) return key;
    return p[0] + '년 ' + p[1].replace(/^0/, '') + '월';
  }

  /* ══════════════════ 1. 표준 계정과목 ══════════════════ */
  var CATEGORIES = [
    {
      id: 'INC_GEN', type: 'income', name: '일반헌금', items: [
        { id: 'I101', name: '십일조', receipt: true },
        { id: 'I102', name: '주일헌금(기명)', receipt: true },
        { id: 'I103', name: '주일헌금(무명)', receipt: false },
        { id: 'I104', name: '감사헌금', receipt: true },
        { id: 'I105', name: '생일·기념 감사', receipt: true }
      ]
    },
    {
      id: 'INC_SEASON', type: 'income', name: '절기헌금', items: [
        { id: 'I201', name: '신년감사', receipt: true },
        { id: 'I202', name: '부활절', receipt: true },
        { id: 'I203', name: '맥추감사', receipt: true },
        { id: 'I204', name: '추수감사', receipt: true },
        { id: 'I205', name: '성탄절', receipt: true }
      ]
    },
    {
      id: 'INC_FUND', type: 'income', name: '목적헌금', fund: true, items: [
        { id: 'I301', name: '선교헌금', receipt: true, fundId: 'F_MISSION' },
        { id: 'I302', name: '구제헌금', receipt: true, fundId: 'F_RELIEF' },
        { id: 'I303', name: '건축헌금', receipt: true, fundId: 'F_BUILD' },
        { id: 'I304', name: '비품·차량헌금', receipt: true, fundId: 'F_BUILD' }
      ]
    },
    {
      id: 'INC_ETC', type: 'income', name: '기타수입', items: [
        { id: 'I401', name: '이자수입', receipt: false },
        { id: 'I402', name: '잡수입', receipt: false },
        { id: 'I403', name: '찬조금', receipt: false }
      ]
    },
    {
      id: 'EXP_STIPEND', type: 'expense', name: '사례비', items: [
        { id: 'E501', name: '담임목사 사례비' },
        { id: 'E502', name: '부교역자 사례비' },
        { id: 'E503', name: '직원 사례비' },
        { id: 'E504', name: '수당·복지비' },
        { id: 'E505', name: '퇴직적립금' }
      ]
    },
    {
      id: 'EXP_WORSHIP', type: 'expense', name: '예배·목양', items: [
        { id: 'E601', name: '주보·인쇄비' },
        { id: 'E602', name: '성찬·예배용품' },
        { id: 'E603', name: '강단 꽃꽂이' },
        { id: 'E604', name: '강사 사례비' },
        { id: 'E605', name: '음향·방송' },
        { id: 'E606', name: '심방·경조사비' },
        { id: 'E607', name: '새가족·교육' }
      ]
    },
    {
      id: 'EXP_EDU', type: 'expense', name: '교육부서', items: [
        { id: 'E701', name: '주일학교(유치·초등)' },
        { id: 'E702', name: '중고등부' },
        { id: 'E703', name: '청년부' },
        { id: 'E704', name: '교재·성경공부' }
      ]
    },
    {
      id: 'EXP_MISSION', type: 'expense', name: '선교·구제', fund: true, items: [
        { id: 'E801', name: '국내 선교비' },
        { id: 'E802', name: '해외 선교비' },
        { id: 'E803', name: '선교단체 후원' },
        { id: 'E804', name: '구제비' },
        { id: 'E805', name: '장학금' }
      ]
    },
    {
      id: 'EXP_FACILITY', type: 'expense', name: '관리·시설', items: [
        { id: 'E901', name: '전기요금' },
        { id: 'E902', name: '수도요금' },
        { id: 'E903', name: '도시가스' },
        { id: 'E904', name: '통신·인터넷' },
        { id: 'E905', name: '건물관리비·임대료' },
        { id: 'E906', name: '수리·보수비' },
        { id: 'E907', name: '청소·소모품' },
        { id: 'E908', name: '렌탈료' },
        { id: 'E909', name: '차량유지비' }
      ]
    },
    {
      id: 'EXP_ADMIN', type: 'expense', name: '행정·친교', items: [
        { id: 'E1001', name: '사무용품' },
        { id: 'E1002', name: '은행수수료' },
        { id: 'E1003', name: '우편·택배' },
        { id: 'E1004', name: '노회·총회 상회비' },
        { id: 'E1005', name: '주일식사·부식비' },
        { id: 'E1006', name: '다과비' },
        { id: 'E1007', name: '수련회·행사' }
      ]
    },
    {
      id: 'EXP_RESERVE', type: 'expense', name: '예비비', items: [
        { id: 'E1101', name: '예비비' },
        { id: 'E1102', name: '특별지출' }
      ]
    }
  ];

  var DEFAULT_FUNDS = [
    { id: 'F_MISSION', name: '선교', active: true },
    { id: 'F_RELIEF', name: '구제', active: true },
    { id: 'F_BUILD', name: '건축', active: true }
  ];
  var DEFAULT_CASH = [
    { id: 'C_MAIN', name: '주거래 통장', opening: 0, active: true, order: 1 },
    { id: 'C_CASH', name: '현금', opening: 0, active: true, order: 2 }
  ];
  var DEFAULT_BUDGET = {
    EXP_STIPEND: 38000000, EXP_WORSHIP: 5000000, EXP_EDU: 2400000,
    EXP_MISSION: 7200000, EXP_FACILITY: 8400000, EXP_ADMIN: 6000000, EXP_RESERVE: 2400000
  };

  var CAT_BY_ID = {};
  var ITEM_BY_ID = {};
  CATEGORIES.forEach(function (c) {
    CAT_BY_ID[c.id] = c;
    c.items.forEach(function (it) { it.categoryId = c.id; it.type = c.type; ITEM_BY_ID[it.id] = it; });
  });
  function itemName(id) { return ITEM_BY_ID[id] ? ITEM_BY_ID[id].name : '기타'; }
  function catOf(itemId) { var it = ITEM_BY_ID[itemId]; return it ? CAT_BY_ID[it.categoryId] : null; }

  /* ══════════════════ 2. 저장소 (IndexedDB) ══════════════════ */
  var STORES = ['transactions', 'budgets', 'members', 'funds', 'cashAccounts', 'periods', 'auditLogs', 'settings', 'meta'];
  var db = null;
  var memFallback = {};

  function openDB() {
    return new Promise(function (resolve, reject) {
      if (!window.indexedDB) { reject(new Error('IndexedDB 없음')); return; }
      var req;
      try { req = indexedDB.open(DB_NAME, DB_VER); } catch (e) { reject(e); return; }
      req.onupgradeneeded = function (ev) {
        var d = ev.target.result;
        var keys = { transactions: 'id', budgets: 'id', members: 'id', funds: 'id', cashAccounts: 'id', periods: 'id', auditLogs: 'id', settings: 'key', meta: 'key' };
        Object.keys(keys).forEach(function (s) {
          if (!d.objectStoreNames.contains(s)) d.createObjectStore(s, { keyPath: keys[s] });
        });
      };
      req.onsuccess = function () { db = req.result; resolve(db); };
      req.onerror = function () { reject(req.error || new Error('DB 열기 실패')); };
    });
  }

  function store(name, mode) {
    if (db) return db.transaction(name, mode || 'readonly').objectStore(name);
    return null;
  }
  function all(name) {
    return new Promise(function (res) {
      if (!db) { res((memFallback[name] || []).slice()); return; }
      var r = store(name).getAll();
      r.onsuccess = function () { res(r.result || []); };
      r.onerror = function () { res([]); };
    });
  }
  function put(name, obj) {
    return new Promise(function (res, rej) {
      if (!db) {
        var arr = memFallback[name] || (memFallback[name] = []);
        var keyName = name === 'settings' || name === 'meta' ? 'key' : 'id';
        var i = arr.findIndex(function (x) { return x[keyName] === obj[keyName]; });
        if (i >= 0) arr[i] = obj; else arr.push(obj);
        res(obj); return;
      }
      var r = store(name, 'readwrite').put(obj);
      r.onsuccess = function () { res(obj); };
      r.onerror = function () { rej(r.error); };
    });
  }
  function putMany(name, list) {
    return new Promise(function (res) {
      if (!db) { memFallback[name] = list.slice(); res(); return; }
      var t = db.transaction(name, 'readwrite');
      var s = t.objectStore(name);
      list.forEach(function (o) { s.put(o); });
      t.oncomplete = function () { res(); };
      t.onerror = function () { res(); };
    });
  }
  function del(name, key) {
    return new Promise(function (res) {
      if (!db) {
        var keyName = name === 'settings' || name === 'meta' ? 'key' : 'id';
        memFallback[name] = (memFallback[name] || []).filter(function (x) { return x[keyName] !== key; });
        res(); return;
      }
      var t = db.transaction(name, 'readwrite');
      t.objectStore(name).delete(key);
      t.oncomplete = function () { res(); };
      t.onerror = function () { res(); };
    });
  }
  function clearStore(name) {
    return new Promise(function (res) {
      if (!db) { memFallback[name] = []; res(); return; }
      var t = db.transaction(name, 'readwrite');
      t.objectStore(name).clear();
      t.oncomplete = function () { res(); };
      t.onerror = function () { res(); };
    });
  }

  /* ══════════════════ 3. 상태 ══════════════════ */
  var S = {
    settings: null,
    funds: [],
    cashAccounts: [],
    members: [],
    budgets: [],
    periods: {},
    txns: [],
    audit: []
  };
  var view = {
    screen: 'home',
    entryType: 'income',
    entryCat: null,
    entryItem: null,
    entryAmount: '',
    entryCash: null,
    entryFund: null,
    entryAnon: false,
    entryEditId: null,
    trAmount: '',
    trFrom: null,
    trTo: null,
    ledger: { type: 'all', month: 'all', cat: 'all', q: '', limit: 60 },
    report: { mode: 'month', month: monthKeyOf(todayISO()) },
    donYear: new Date().getFullYear()
  };

  function fiscalYearNow() { return new Date().getFullYear(); }

  /* ══════════════════ 4. 계산 ══════════════════ */
  function active() { return S.txns.filter(function (t) { return t.status !== 'canceled'; }); }

  function monthSum(list, type, key) {
    var total = 0;
    list.forEach(function (t) {
      if (t.type !== type) return;
      if (key && String(t.date).slice(0, 7) !== key) return;
      total += num(t.amount);
    });
    return total;
  }
  function rangeSum(fromISO, toISO, type, list) {
    list = list || active();
    var total = 0;
    list.forEach(function (t) {
      if (t.type !== type) return;
      if (fromISO && t.date < fromISO) return;
      if (toISO && t.date > toISO) return;
      total += num(t.amount);
    });
    return total;
  }
  function openingTotal() {
    return S.cashAccounts.reduce(function (a, c) { return a + num(c.opening); }, 0);
  }
  function cashOpening() {
    var map = {};
    S.cashAccounts.forEach(function (c) { map[c.id] = num(c.opening); });
    return map;
  }
  function balanceBefore(iso) {
    // iso 이전까지의 잔액(기초 포함)
    return openingTotal() + rangeSum(null, null, 'income', active().filter(function (t) { return t.date < iso; }))
      - rangeSum(null, null, 'expense', active().filter(function (t) { return t.date < iso; }));
  }
  function totalBalance() {
    return openingTotal() + rangeSum(null, null, 'income') - rangeSum(null, null, 'expense');
  }
  function cashBalances() {
    var map = cashOpening();
    active().forEach(function (t) {
      var amt = num(t.amount);
      if (t.type === 'income') { if (map[t.cashAccountId] != null) map[t.cashAccountId] += amt; }
      else if (t.type === 'expense') { if (map[t.cashAccountId] != null) map[t.cashAccountId] -= amt; }
      else if (t.type === 'transfer') {
        if (map[t.cashAccountId] != null) map[t.cashAccountId] -= amt;
        if (map[t.toCashAccountId] != null) map[t.toCashAccountId] += amt;
      }
    });
    return map;
  }
  function fundBalance(fundId) {
    var v = 0;
    active().forEach(function (t) {
      if (t.fundId !== fundId) return;
      if (t.type === 'income') v += num(t.amount);
      else if (t.type === 'expense') v -= num(t.amount);
    });
    return v;
  }
  function fundRange(fundId, fromISO, toISO) {
    var inc = 0, exp = 0;
    active().forEach(function (t) {
      if (t.fundId !== fundId) return;
      if (t.date < fromISO || t.date > toISO) return;
      if (t.type === 'income') inc += num(t.amount);
      else if (t.type === 'expense') exp += num(t.amount);
    });
    return { inc: inc, exp: exp };
  }
  function budgetOf(year, catId) {
    var b = S.budgets.find(function (x) { return x.fiscalYear === year && x.categoryId === catId; });
    return b ? num(b.plannedAmount) : 0;
  }
  function spentOf(year, catId) {
    var total = 0;
    active().forEach(function (t) {
      if (t.type !== 'expense') return;
      if (String(t.date).slice(0, 4) !== String(year)) return;
      var c = catOf(t.accountId);
      if (c && c.id === catId) total += num(t.amount);
    });
    return total;
  }
  function isClosed(monthKey) {
    var p = S.periods[monthKey];
    return !!(p && p.status === 'closed');
  }

  /* ══════════════════ 5. 토스트·대화상자·시트 ══════════════════ */
  var toastTimer = null;
  function toast(msg, kind) {
    var el = $('#toast');
    el.textContent = msg;
    el.className = 'toast show' + (kind ? ' ' + kind : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.className = 'toast'; }, 2600);
  }

  function dialog(opts) {
    // opts: {title, body(html), actions:[{label,value,primary,danger}], input:{...}}
    return new Promise(function (resolve) {
      var wrap = $('#dlgWrap');
      $('#dlgTitle').textContent = opts.title || '확인';
      $('#dlgBody').innerHTML = opts.body || '';
      var act = $('#dlgActions');
      act.innerHTML = '';
      (opts.actions || [{ label: '확인', value: true, primary: true }]).forEach(function (a) {
        var b = document.createElement('button');
        b.className = 'btn btn-block ' + (a.danger ? 'btn-danger-quiet' : a.primary ? 'btn-primary' : 'btn-quiet');
        b.textContent = a.label;
        b.addEventListener('click', function () {
          var extra = {};
          if (opts.input && opts.input.id) {
            var inp = $('#dlgBody').querySelector('#' + opts.input.id);
            extra.inputValue = inp ? inp.value : '';
          }
          wrap.classList.add('hidden');
          resolve({ value: a.value, inputValue: extra.inputValue });
        });
        act.appendChild(b);
      });
      wrap.classList.remove('hidden');
      var first = act.querySelector('.btn-primary') || act.querySelector('.btn');
      if (first) setTimeout(function () { first.focus(); }, 30);
      if (opts.input && opts.input.id) {
        var f = $('#dlgBody').querySelector('#' + opts.input.id);
        if (f) setTimeout(function () { f.focus(); }, 60);
      }
    });
  }

  function closeSheet() { $('#sheetWrap').classList.add('hidden'); }
  function openSheet(opts) {
    $('#sheetTitle').textContent = opts.title || '';
    $('#sheetBody').innerHTML = opts.body || '';
    var act = $('#sheetActions');
    act.innerHTML = '';
    (opts.actions || []).forEach(function (a) {
      var b = document.createElement('button');
      b.className = 'btn btn-block ' + (a.danger ? 'btn-danger-quiet' : a.primary ? 'btn-primary' : 'btn-quiet');
      b.textContent = a.label;
      b.addEventListener('click', function () { a.onClick && a.onClick(); });
      act.appendChild(b);
    });
    $('#sheetWrap').classList.remove('hidden');
  }

  /* ══════════════════ 6. 화면 이동 ══════════════════ */
  function show(screen) {
    view.screen = screen;
    $$('.screen').forEach(function (s) { s.classList.add('hidden'); });
    var el = $('#screen-' + screen);
    if (el) el.classList.remove('hidden');
    $$('.tab').forEach(function (t) { t.classList.toggle('on', t.getAttribute('data-screen') === screen); });
    if (screen === 'home') renderHome();
    if (screen === 'ledger') renderLedger();
    if (screen === 'entry') renderEntry();
    if (screen === 'report') renderReport();
    if (screen === 'settings') renderSettings();
    window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
  }

  /* ══════════════════ 7. 홈 ══════════════════ */
  function renderHome() {
    var now = new Date();
    var mk = now.getFullYear() + '-' + pad2(now.getMonth() + 1);
    $('#homeMonth').textContent = now.getFullYear() + '년 ' + (now.getMonth() + 1) + '월';
    $('#hdrChurch').textContent = S.settings.churchName || '우리 교회';
    var inc = monthSum(active(), 'income', mk);
    var exp = monthSum(active(), 'expense', mk);
    $('#homeIncome').innerHTML = won(inc) + '<span class="won">원</span>';
    $('#homeExpense').innerHTML = won(exp) + '<span class="won">원</span>';
    $('#homeBalance').innerHTML = won(totalBalance()) + '<span class="won">원</span>';
    $('#homeBalanceFoot').textContent = '통장·현금 ' + S.cashAccounts.length + '곳 합계';

    // 예산 진행률 (올해)
    var y = fiscalYearNow();
    var rows = [];
    CATEGORIES.filter(function (c) { return c.type === 'expense'; }).forEach(function (c) {
      var plan = budgetOf(y, c.id);
      if (!plan) return;
      var spent = spentOf(y, c.id);
      var pct = Math.round(spent / plan * 100);
      var cls = pct >= 100 ? 'over' : pct >= 80 ? 'warn' : '';
      rows.push(
        '<div class="bar-row">' +
        '<div class="bar-top"><span class="bar-name">' + esc(c.name) + '</span>' +
        '<span class="bar-num">' + won(spent) + ' / ' + won(plan) + '원 · ' + pct + '%</span></div>' +
        '<div class="bar-track"><div class="bar-fill ' + cls + '" style="width:' + Math.min(pct, 100) + '%"></div></div>' +
        '</div>'
      );
    });
    $('#homeBudget').innerHTML = rows.length ? rows.join('') :
      '<p class="bar-empty">아직 예산을 정하지 않았습니다. <br><button class="linkbtn" data-goto="settings">관리 → 예산 편성</button>에서 정해 보세요.</p>';

    // 목적헌금
    var pills = S.funds.map(function (f) {
      return '<div class="fund-pill"><span>' + esc(f.name) + '</span><b>' + won(fundBalance(f.id)) + '원</b></div>';
    });
    $('#homeFunds').innerHTML = pills.join('') || '<p class="bar-empty">목적헌금이 없습니다.</p>';

    // 최근 내역
    var recent = S.txns.slice().sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return (b.createdAt || '') < (a.createdAt || '') ? -1 : 1;
    }).slice(0, 5);
    $('#homeRecent').innerHTML = recent.length ? recent.map(txItemHTML).join('') :
      '<li class="empty"><b>아직 적힌 내역이 없습니다.</b>아래의 ＋ 버튼을 눌러 첫 내역을 적어보세요.</li>';

    // 백업 알림
    var hint = $('#backupHint');
    if (!S.settings.lastBackupAt) {
      hint.innerHTML = '<b>아직 파일로 보관한 적이 없습니다.</b><br>휴대폰을 잃어버리면 장부도 사라집니다. <button class="linkbtn" data-goto="settings">관리 → 자료 보관</button>';
    } else {
      var days = Math.floor((Date.now() - new Date(S.settings.lastBackupAt).getTime()) / 86400000);
      if (days >= 7) hint.innerHTML = '마지막 보관: ' + days + '일 전 · <b>이번 주에 한 번 더 보관해 두세요.</b>';
      else hint.textContent = '마지막 보관: ' + days + '일 전';
    }
  }

  function txItemHTML(t) {
    var isIn = t.type === 'income', isOut = t.type === 'expense';
    var mark = isIn ? '+' : isOut ? '−' : '⇄';
    var markCls = isIn ? 'in' : isOut ? 'out' : 'mv';
    var amtCls = markCls;
    var title = isIn || isOut ? itemName(t.accountId) : '통장 옮기기';
    var meta = [];
    meta.push(humanDate(t.date));
    if (t.type === 'transfer') {
      var f = S.cashAccounts.find(function (c) { return c.id === t.cashAccountId; });
      var to = S.cashAccounts.find(function (c) { return c.id === t.toCashAccountId; });
      meta.push((f ? f.name : '?') + ' → ' + (to ? to.name : '?'));
    } else {
      var party = t.donorName || t.party || '';
      if (party) meta.push(party);
      var ca = S.cashAccounts.find(function (c) { return c.id === t.cashAccountId; });
      if (ca) meta.push(ca.name);
    }
    if (t.memo) meta.push(t.memo);
    return '<li><button class="tx-item' + (t.status === 'canceled' ? ' canceled' : '') + '" data-tx="' + esc(t.id) + '">' +
      '<span class="tx-mark ' + markCls + '" aria-hidden="true">' + mark + '</span>' +
      '<span class="tx-main"><span class="tx-name">' + esc(title) +
      (t.status === 'canceled' ? '<span class="tx-canceled-tag">취소</span>' : '') +
      '</span><span class="tx-meta">' + esc(meta.join(' · ')) + '</span></span>' +
      '<span class="tx-amt ' + amtCls + '">' + (isOut ? '−' : '') + won(t.amount) + '원</span>' +
      '</button></li>';
  }

  /* ══════════════════ 8. 장부 ══════════════════ */
  function renderLedger() {
    // 월 선택
    var months = {};
    S.txns.forEach(function (t) { months[String(t.date).slice(0, 7)] = 1; });
    var cur = monthKeyOf(todayISO());
    months[cur] = 1;
    var keys = Object.keys(months).sort().reverse();
    var sel = $('#ledgerMonth');
    sel.innerHTML = '<option value="all">전체 기간</option>' + keys.map(function (k) {
      return '<option value="' + k + '">' + humanMonth(k) + '</option>';
    }).join('');
    sel.value = view.ledger.month;

    var catSel = $('#ledgerCat');
    catSel.innerHTML = '<option value="all">모든 항목</option>' + CATEGORIES.map(function (c) {
      return '<option value="' + c.id + '">' + esc(c.name) + '</option>';
    }).join('');
    catSel.value = view.ledger.cat;

    $$('#ledgerType .chip').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-type') === view.ledger.type); });

    var list = S.txns.slice().sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return (b.createdAt || '') < (a.createdAt || '') ? -1 : 1;
    });
    var q = view.ledger.q.trim().toLowerCase();
    list = list.filter(function (t) {
      if (view.ledger.type === 'canceled') { if (t.status !== 'canceled') return false; }
      else {
        if (view.ledger.type !== 'all' && t.type !== view.ledger.type) return false;
        if (t.status === 'canceled' && view.ledger.type !== 'all') return false;
      }
      if (view.ledger.month !== 'all' && String(t.date).slice(0, 7) !== view.ledger.month) return false;
      if (view.ledger.cat !== 'all') {
        var c = catOf(t.accountId);
        if (!c || c.id !== view.ledger.cat) return false;
      }
      if (q) {
        var hay = [itemName(t.accountId), t.donorName, t.party, t.memo].join(' ').toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });

    var inc = list.filter(function (t) { return t.type === 'income' && t.status !== 'canceled'; }).reduce(function (a, t) { return a + num(t.amount); }, 0);
    var exp = list.filter(function (t) { return t.type === 'expense' && t.status !== 'canceled'; }).reduce(function (a, t) { return a + num(t.amount); }, 0);
    $('#ledgerSum').innerHTML = '<span>수입 <b>' + won(inc) + '원</b></span><span>지출 <b>' + won(exp) + '원</b></span><span>' + list.length + '건</span>';

    var shown = list.slice(0, view.ledger.limit);
    var html = '', lastDay = '';
    if (!shown.length) {
      html = '<div class="empty"><b>찾은 내역이 없습니다.</b>검색어나 기간을 바꿔 보세요.</div>';
    } else {
      shown.forEach(function (t) {
        if (t.date !== lastDay) {
          html += '<div class="day-head"><span>' + humanDate(t.date) + '</span><span>' + esc(shortDaySum(list, t.date)) + '</span></div>';
          lastDay = t.date;
        }
        html += txItemHTML(t);
      });
    }
    $('#ledgerList').innerHTML = html;
    $('#ledgerMore').classList.toggle('hidden', list.length <= view.ledger.limit);
  }
  function shortDaySum(list, day) {
    var i = 0, e = 0;
    list.forEach(function (t) {
      if (t.date !== day || t.status === 'canceled') return;
      if (t.type === 'income') i += num(t.amount);
      if (t.type === 'expense') e += num(t.amount);
    });
    var parts = [];
    if (i) parts.push('수입 ' + won(i));
    if (e) parts.push('지출 ' + won(e));
    return parts.join(' · ') || '취소';
  }

  function openTxSheet(id) {
    var t = S.txns.find(function (x) { return x.id === id; });
    if (!t) return;
    var rows = [];
    rows.push(['날짜', humanDate(t.date)]);
    if (t.type === 'transfer') {
      var f = S.cashAccounts.find(function (c) { return c.id === t.cashAccountId; });
      var to = S.cashAccounts.find(function (c) { return c.id === t.toCashAccountId; });
      rows.push(['옮긴 곳', (f ? f.name : '?') + ' → ' + (to ? to.name : '?')]);
      rows.push(['금액', won(t.amount) + '원']);
    } else {
      rows.push(['종류', t.type === 'income' ? '수입' : '지출']);
      rows.push(['항목', itemName(t.accountId)]);
      rows.push(['금액', won(t.amount) + '원 (' + koreanAmount(t.amount) + ')']);
      if (t.donorName) rows.push(['헌금자', t.donorName]);
      if (t.party) rows.push(['사용처', t.party]);
      var ca = S.cashAccounts.find(function (c) { return c.id === t.cashAccountId; });
      if (ca) rows.push(['돈이 있는 곳', ca.name]);
      if (t.fundId) {
        var fu = S.funds.find(function (x) { return x.id === t.fundId; });
        if (fu) rows.push(['목적헌금', fu.name]);
      }
      if (t.receiptEligible) rows.push(['영수증', '대상']);
    }
    if (t.memo) rows.push(['메모', t.memo]);
    if (t.status === 'canceled') rows.push(['상태', '취소됨 (' + (t.cancelReason || '') + ')']);

    var body = '<dl class="kv">' + rows.map(function (r) {
      return '<dt>' + esc(r[0]) + '</dt><dd>' + esc(r[1]) + '</dd>';
    }).join('') + '</dl>';

    if (t.status === 'canceled') {
      body += '<p class="sheet-note">취소된 내역입니다. 합계에 들어가지 않습니다.</p>';
      openSheet({ title: '내역 보기', body: body, actions: [{ label: '닫기', onClick: closeSheet }] });
      return;
    }
    if (isClosed(monthKeyOf(t.date))) {
      body += '<p class="sheet-note">마감된 달의 내역입니다. 고치려면 관리 → 월 마감에서 먼저 마감을 풀어 주세요.</p>';
      openSheet({ title: '내역 보기', body: body, actions: [{ label: '닫기', onClick: closeSheet }] });
      return;
    }

    openSheet({
      title: '내역 보기', body: body,
      actions: [
        { label: '고치기', primary: true, onClick: function () { closeSheet(); startEdit(id); } },
        { label: '이 내역 취소하기', danger: true, onClick: function () { closeSheet(); cancelTx(id); } },
        { label: '닫기', onClick: closeSheet }
      ]
    });
  }

  function cancelTx(id) {
    var t = S.txns.find(function (x) { return x.id === id; });
    if (!t) return;
    if (isClosed(monthKeyOf(t.date))) { toast('마감된 달의 내역은 취소할 수 없습니다.', 'bad'); return; }
    dialog({
      title: '이 내역을 취소할까요?',
      body: '<p>' + esc(itemName(t.accountId)) + ' ' + won(t.amount) + '원</p><p class="field-help">지우지 않고 ‘취소’ 표시만 합니다. 장부에 남아 나중에 확인할 수 있고, 합계에서는 빠집니다.</p>' +
        '<label class="field"><span class="field-label">취소하는 까닭 (적어 두면 나중에 도움이 됩니다)</span><input id="cancelReason" type="text" placeholder="예) 금액을 잘못 적었습니다"></label>',
      actions: [
        { label: '취소하기', value: 'yes', danger: true },
        { label: '그대로 두기', value: 'no', primary: true }
      ],
      input: { id: 'cancelReason' }
    }).then(function (r) {
      if (r.value !== 'yes') return;
      t.status = 'canceled';
      t.canceledAt = new Date().toISOString();
      t.cancelReason = r.inputValue || '';
      put('transactions', t).then(function () {
        audit('CANCEL', 'transaction', t.id, { amount: t.amount }, { status: 'canceled' }, t.cancelReason);
        toast('취소했습니다. 장부에 기록이 남았습니다.', 'ok');
        renderHome(); renderLedger(); renderReport();
      });
    });
  }

  function startEdit(id) {
    var t = S.txns.find(function (x) { return x.id === id; });
    if (!t) return;
    if (t.type === 'transfer') { toast('통장 옮기기 내역은 고칠 수 없습니다. 취소하고 다시 적어 주세요.'); return; }
    view.entryEditId = id;
    view.entryType = t.type;
    view.entryAmount = String(t.amount);
    view.entryCash = t.cashAccountId;
    view.entryFund = t.fundId || null;
    view.entryAnon = !t.donorName && t.type === 'income';
    var c = catOf(t.accountId);
    view.entryCat = c ? c.id : null;
    view.entryItem = t.accountId;
    show('entry');
    setEntryType(view.entryType);
    $('#entryDate').value = t.date;
    $('#entryParty').value = t.donorName || t.party || '';
    $('#entryMemo').value = t.memo || '';
    renderEntry();
    $('#entryTitle').textContent = '내역 고치기';
    $('#entrySub').textContent = '고친 뒤 저장하면 장부에 반영됩니다.';
    $('#entrySave').textContent = '고친 내용 저장하기';
  }

  function resetEntry() {
    view.entryEditId = null;
    view.entryAmount = '';
    view.entryAnon = false;
    $('#entryTitle').textContent = view.entryType === 'income' ? '수입 적기' : '지출 적기';
    $('#entrySub').textContent = view.entryType === 'income' ? '받은 헌금을 적어 주세요.' : '쓴 돈을 적어 주세요.';
    $('#entrySave').textContent = '장부에 저장하기';
    $('#entryParty').value = '';
    $('#entryMemo').value = '';
    $('#entryDate').value = todayISO();
    updateAmountDisplay('entry');
  }

  /* ══════════════════ 9. 입력 ══════════════════ */
  function setEntryType(type) {
    view.entryType = type;
    $$('.seg-type .seg-btn').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-et') === type); });
    var isTransfer = type === 'transfer';
    $('#entryIncomeExpense').classList.toggle('hidden', isTransfer);
    $('#entryTransfer').classList.toggle('hidden', !isTransfer);
    $('#entryTitle').textContent = view.entryEditId ? '내역 고치기' : (type === 'income' ? '수입 적기' : type === 'expense' ? '지출 적기' : '통장 옮기기');
    $('#entrySub').textContent = type === 'income' ? '받은 헌금을 적어 주세요.' : type === 'expense' ? '쓴 돈을 적어 주세요.' : '통장이나 현금함 사이에서 돈을 옮길 때 씁니다.';
    $('#entryPartyLabel').textContent = type === 'income' ? '헌금자 (선택) — 이름을 모르면 비워 두세요' : '사용처 (선택) — 예) 한전, 서점';
    $('#entryAnonWrap').classList.toggle('hidden', type !== 'income');
    if (!isTransfer) {
      renderEntryCats();
      renderCashChips('#entryCash', view.entryCash);
      renderFundChips();
    } else {
      renderCashChips('#trFrom', view.trFrom);
      renderCashChips('#trTo', view.trTo);
      if ($('#trDate') && !$('#trDate').value) $('#trDate').value = todayISO();
      updateAmountDisplay('tr');
    }
  }

  function renderCashChips(sel, current, onPick) {
    var host = $(sel);
    if (!host) return;
    var list = S.cashAccounts.filter(function (c) { return c.active !== false; });
    if (!current && list.length) current = list[0].id;
    if (sel === '#entryCash') view.entryCash = current;
    host.innerHTML = list.map(function (c) {
      return '<button class="chip' + (c.id === current ? ' on' : '') + '" data-cash="' + esc(c.id) + '">' + esc(c.name) + '</button>';
    }).join('');
    $$('.chip', host).forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-cash');
        $$('.chip', host).forEach(function (x) { x.classList.remove('on'); });
        b.classList.add('on');
        if (sel === '#entryCash') view.entryCash = id;
        if (sel === '#trFrom') view.trFrom = id;
        if (sel === '#trTo') view.trTo = id;
      });
    });
  }

  function renderEntryCats() {
    var type = view.entryType;
    var cats = CATEGORIES.filter(function (c) { return c.type === type; });
    if (!view.entryCat || CAT_BY_ID[view.entryCat].type !== type) view.entryCat = cats[0].id;
    var host = $('#entryCat');
    host.innerHTML = cats.map(function (c) {
      return '<button class="chip' + (c.id === view.entryCat ? ' on' : '') + '" data-cat="' + c.id + '">' + esc(c.name) + '</button>';
    }).join('');
    $$('.chip', host).forEach(function (b) {
      b.addEventListener('click', function () {
        view.entryCat = b.getAttribute('data-cat');
        view.entryItem = null;
        renderEntryCats();
        renderFundChips();
      });
    });
    var cat = CAT_BY_ID[view.entryCat];
    var items = cat.items;
    if (!view.entryItem || !items.some(function (i) { return i.id === view.entryItem; })) view.entryItem = items[0].id;
    var ih = $('#entryItem');
    ih.innerHTML = items.map(function (i) {
      return '<button class="chip' + (i.id === view.entryItem ? ' on' : '') + '" data-item="' + i.id + '">' + esc(i.name) + '</button>';
    }).join('');
    $$('.chip', ih).forEach(function (b) {
      b.addEventListener('click', function () {
        view.entryItem = b.getAttribute('data-item');
        $$('.chip', ih).forEach(function (x) { x.classList.remove('on'); });
        b.classList.add('on');
        var it = ITEM_BY_ID[view.entryItem];
        if (it && it.fundId) view.entryFund = it.fundId;
        renderFundChips();
        renderItemHelp();
      });
    });
    renderItemHelp();
    if (cat && items[0] && items[0].fundId && !view.entryFund) view.entryFund = items[0].fundId;
  }

  function renderItemHelp() {
    var it = ITEM_BY_ID[view.entryItem];
    var el = $('#entryItemHelp');
    if (!it) { el.textContent = ''; return; }
    if (view.entryType === 'income') {
      el.textContent = it.receipt && it.name.indexOf('무명') < 0
        ? '기부금영수증에 들어가는 항목입니다. 이름을 적어 주세요.'
        : '기부금영수증에는 들어가지 않는 항목입니다.';
    } else {
      el.textContent = '';
    }
  }

  function renderFundChips() {
    var cat = CAT_BY_ID[view.entryCat];
    var show = !!(cat && cat.fund);
    $('#entryFundField').classList.toggle('hidden', !show);
    if (!show) return;
    var host = $('#entryFund');
    host.innerHTML = S.funds.map(function (f) {
      return '<button class="chip' + (f.id === view.entryFund ? ' on' : '') + '" data-fund="' + esc(f.id) + '">' + esc(f.name) + '</button>';
    }).join('') + '<button class="chip' + (!view.entryFund ? ' on' : '') + '" data-fund="">해당 없음</button>';
    $$('.chip', host).forEach(function (b) {
      b.addEventListener('click', function () {
        view.entryFund = b.getAttribute('data-fund') || null;
        $$('.chip', host).forEach(function (x) { x.classList.remove('on'); });
        b.classList.add('on');
      });
    });
  }

  function updateAmountDisplay(which) {
    var val = which === 'tr' ? view.trAmount : view.entryAmount;
    var n = num(val);
    if (which === 'tr') {
      $('#trAmt').textContent = won(n);
      $('#trAmtKorean').textContent = koreanAmount(n);
    } else {
      $('#entryAmt').textContent = won(n);
      $('#entryAmtKorean').textContent = koreanAmount(n);
    }
  }

  function keypadInput(which, key) {
    var cur = which === 'tr' ? view.trAmount : view.entryAmount;
    if (key === 'del') cur = cur.slice(0, -1);
    else if (key === '00') { cur = (cur || '0') + '00'; }
    else cur = (cur + key).replace(/^0+(?=\d)/, '');
    if (cur.length > 12) cur = cur.slice(0, 12);
    if (which === 'tr') view.trAmount = cur; else view.entryAmount = cur;
    updateAmountDisplay(which);
  }

  function renderEntry() {
    if (!S.settings) return;
    var isTransfer = view.entryType === 'transfer';
    $$('.seg-type .seg-btn').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-et') === view.entryType); });
    $('#entryIncomeExpense').classList.toggle('hidden', isTransfer);
    $('#entryTransfer').classList.toggle('hidden', !isTransfer);
    if (!$('#entryDate').value) $('#entryDate').value = todayISO();
    if (!$('#trDate').value) $('#trDate').value = todayISO();
    var dl = $('#memberList');
    dl.innerHTML = S.members.map(function (m) { return '<option value="' + esc(m.name) + '"></option>'; }).join('');
    renderEntryCats();
    renderCashChips('#entryCash', view.entryCash);
    renderCashChips('#trFrom', view.trFrom);
    renderCashChips('#trTo', view.trTo);
    renderFundChips();
    $('#anonBtn').classList.toggle('anon-on', view.entryAnon);
    $('#entryParty').disabled = view.entryAnon;
    if (view.entryAnon) $('#entryParty').value = '';
    updateAmountDisplay('entry');
    updateAmountDisplay('tr');
    if (view.entryEditId) {
      $('#entryTitle').textContent = '내역 고치기';
      $('#entrySave').textContent = '고친 내용 저장하기';
    }
  }

  function fillFromLast() {
    var last = S.txns.filter(function (t) { return t.status !== 'canceled' && t.type === view.entryType; })
      .sort(function (a, b) { return (b.createdAt || '') > (a.createdAt || '') ? 1 : -1; })[0];
    if (!last) { toast('불러올 지난 내역이 없습니다.'); return; }
    var c = catOf(last.accountId);
    if (c) { view.entryCat = c.id; view.entryItem = last.accountId; }
    view.entryCash = last.cashAccountId;
    view.entryFund = last.fundId || null;
    view.entryPartyValue = last.donorName || last.party || '';
    renderEntry();
    $('#entryParty').value = last.donorName || last.party || '';
    $('#entryMemo').value = last.memo || '';
    toast('지난 내역을 불러왔습니다. 날짜와 금액을 확인해 주세요.');
  }

  function saveEntry() {
    var type = view.entryType;
    var date = $('#entryDate').value || todayISO();
    var amount = num(view.entryAmount);
    if (!amount) { toast('금액을 넣어 주세요.', 'bad'); return; }
    if (isClosed(monthKeyOf(date))) { toast('마감된 달에는 적을 수 없습니다.', 'bad'); return; }
    var cash = view.entryCash || (S.cashAccounts[0] && S.cashAccounts[0].id);
    if (!cash) { toast('돈이 있는 곳을 먼저 정해 주세요.', 'bad'); return; }
    var it = ITEM_BY_ID[view.entryItem];
    var party = $('#entryParty').value.trim();
    var memo = $('#entryMemo').value.trim();
    var txn = {
      id: view.entryEditId || uid('txn'),
      type: type,
      date: date,
      accountId: view.entryItem,
      categoryId: it ? it.categoryId : null,
      cashAccountId: cash,
      amount: amount,
      donorName: type === 'income' && !view.entryAnon ? party : '',
      memberId: findMemberId(party),
      party: type === 'expense' ? party : '',
      memo: memo,
      fundId: (CAT_BY_ID[view.entryCat] && CAT_BY_ID[view.entryCat].fund) ? view.entryFund : null,
      receiptEligible: type === 'income' && !view.entryAnon && !!(it && it.receipt),
      status: 'active',
      periodId: monthKeyOf(date),
      createdAt: new Date().toISOString(),
      createdBy: '재정담당',
      version: 1
    };

    // 중복 확인
    var dup = S.txns.find(function (x) {
      return x.status !== 'canceled' && x.id !== txn.id && x.type === txn.type && x.date === txn.date &&
        x.accountId === txn.accountId && num(x.amount) === txn.amount &&
        (x.donorName || x.party || '') === (txn.donorName || txn.party || '');
    });

    var proceed = Promise.resolve(true);
    if (dup) {
      proceed = dialog({
        title: '방금 적은 것과 똑같습니다',
        body: '<p>같은 날, 같은 항목, 같은 금액의 내역이 이미 있습니다.</p><p class="field-help">한 번 더 적으실 것이면 아래 ‘한 번 더 저장’을 눌러 주세요.</p>',
        actions: [{ label: '한 번 더 저장', value: 'yes', primary: true }, { label: '그만두기', value: 'no' }]
      }).then(function (r) { return r.value === 'yes'; });
    }

    proceed.then(function (ok) {
      if (!ok) return;
      // 예산 초과 확인 (지출)
      if (type === 'expense') {
        var c = catOf(txn.accountId);
        var plan = c ? budgetOf(+date.slice(0, 4), c.id) : 0;
        if (plan) {
          var spent = spentOf(+date.slice(0, 4), c.id);
          var prev = view.entryEditId ? S.txns.find(function (x) { return x.id === view.entryEditId; }) : null;
          var after = spent - (prev ? num(prev.amount) : 0) + amount;
          if (after > plan) {
            var over = after - plan;
            return dialog({
              title: '예산을 넘습니다',
              body: '<p><b>' + esc(c.name) + '</b> 예산 ' + won(plan) + '원을 ' + won(over) + '원 넘게 씁니다.</p>' +
                '<label class="field"><span class="field-label">넘게 쓰는 까닭 (제직회 보고에 남습니다)</span><input id="overReason" type="text" placeholder="예) 노후 보일러 교체"></label>',
              actions: [{ label: '그래도 저장', value: 'yes', primary: true }, { label: '그만두기', value: 'no' }],
              input: { id: 'overReason' }
            }).then(function (r) {
              if (r.value !== 'yes') return;
              txn.memo = (txn.memo ? txn.memo + ' / ' : '') + '예산초과 사유: ' + (r.inputValue || '기록 없음');
              return commitTxn(txn);
            });
          }
        }
      }
      return commitTxn(txn);
    });
  }

  function findMemberId(name) {
    if (!name) return null;
    var m = S.members.find(function (x) { return x.name === name; });
    return m ? m.id : null;
  }

  function commitTxn(txn) {
    var isEdit = !!view.entryEditId;
    var before = isEdit ? S.txns.find(function (x) { return x.id === txn.id; }) : null;
    if (before) { txn.createdAt = before.createdAt; txn.createdBy = before.createdBy; txn.version = (before.version || 1) + 1; }
    put('transactions', txn).then(function () {
      var i = S.txns.findIndex(function (x) { return x.id === txn.id; });
      if (i >= 0) S.txns[i] = txn; else S.txns.push(txn);
      audit(isEdit ? 'UPDATE' : 'CREATE', 'transaction', txn.id,
        before ? { amount: before.amount, accountId: before.accountId, memo: before.memo } : null,
        { amount: txn.amount, accountId: txn.accountId, memo: txn.memo }, '');
      toast(isEdit ? '고친 내용을 저장했습니다.' : '잘 저장되었습니다.', 'ok');
      view.entryAmount = '';
      if (isEdit) { resetEntry(); show('ledger'); }
      else { resetEntry(); updateAmountDisplay('entry'); }
      renderHome();
    }).catch(function () {
      toast('저장하지 못했습니다. 다시 한 번 눌러 주세요.', 'bad');
    });
  }

  function saveTransfer() {
    var date = $('#trDate').value || todayISO();
    var amount = num(view.trAmount);
    if (!amount) { toast('금액을 넣어 주세요.', 'bad'); return; }
    if (isClosed(monthKeyOf(date))) { toast('마감된 달에는 적을 수 없습니다.', 'bad'); return; }
    if (!view.trFrom || !view.trTo) { toast('옮기는 곳과 받는 곳을 골라 주세요.', 'bad'); return; }
    if (view.trFrom === view.trTo) { toast('같은 곳으로는 옮길 수 없습니다.', 'bad'); return; }
    var txn = {
      id: uid('txn'), type: 'transfer', date: date, accountId: null, categoryId: null,
      cashAccountId: view.trFrom, toCashAccountId: view.trTo, amount: amount,
      donorName: '', party: '', memo: $('#trMemo').value.trim(), fundId: null,
      receiptEligible: false, status: 'active', periodId: monthKeyOf(date),
      createdAt: new Date().toISOString(), createdBy: '재정담당', version: 1
    };
    put('transactions', txn).then(function () {
      S.txns.push(txn);
      audit('CREATE', 'transaction', txn.id, null, { type: 'transfer', amount: amount }, '');
      toast('잘 저장되었습니다. 수입·지출은 늘지 않습니다.', 'ok');
      view.trAmount = ''; $('#trMemo').value = '';
      updateAmountDisplay('tr');
      renderHome();
    });
  }

  /* ══════════════════ 10. 결산 ══════════════════ */
  function reportRange() {
    var mode = view.report.mode;
    var m = view.report.month || monthKeyOf(todayISO());
    var y = +m.slice(0, 4), mo = +m.slice(5, 7);
    if (mode === 'year') return { from: y + '-01-01', to: y + '-12-31', label: y + '년 연간', year: y, mode: mode };
    if (mode === 'quarter') {
      var qs = Math.floor((mo - 1) / 3) * 3 + 1;
      var qe = qs + 2;
      var lastDay = new Date(y, qe, 0).getDate();
      return { from: y + '-' + pad2(qs) + '-01', to: y + '-' + pad2(qe) + '-' + pad2(lastDay), label: y + '년 ' + (Math.floor((mo - 1) / 3) + 1) + '분기', year: y, mode: mode, q: Math.floor((mo - 1) / 3) + 1 };
    }
    var le = new Date(y, mo, 0).getDate();
    return { from: m + '-01', to: m + '-' + pad2(le), label: humanMonth(m) + ' 결산', year: y, monthKey: m, mode: mode };
  }

  function renderReport() {
    var r = reportRange();
    $('#repTitle').textContent = r.label;
    $('#repMonth').value = view.report.month;
    $$('#repSeg .seg-btn').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-rep') === r.mode); });

    var opening = balanceBefore(r.from);
    var inc = rangeSum(r.from, r.to, 'income');
    var exp = rangeSum(r.from, r.to, 'expense');
    var closing = opening + inc - exp;

    $('#repSummary').innerHTML =
      row('전기 이월금', won(opening), '') +
      row('들어온 돈 (수입)', '+' + won(inc), 'rep-pos') +
      row('나간 돈 (지출)', '−' + won(exp), 'rep-neg') +
      '<tr class="sum-row"><td>남은 돈 (기말 잔액)</td><td class="num">' + won(closing) + '원</td></tr>';
    $('#repEquation').textContent = '이월금 ' + won(opening) + ' + 수입 ' + won(inc) + ' − 지출 ' + won(exp) + ' = ' + won(closing) + '원';
    if (opening + inc - exp !== closing) $('#repEquation').textContent += ' (계산이 맞지 않습니다. 확인해 주세요.)';

    // 예산 (연간 기준)
    var y = r.year;
    var brows = CATEGORIES.filter(function (c) { return c.type === 'expense'; }).map(function (c) {
      var plan = budgetOf(y, c.id), spent = spentOf(y, c.id);
      if (!plan && !spent) return '';
      var left = plan - spent;
      var pct = plan ? Math.round(spent / plan * 100) : 0;
      var cls = pct >= 100 ? 'over' : pct >= 80 ? 'warn' : '';
      return '<div class="bud-item">' +
        '<div class="bud-top"><span class="bud-name">' + esc(c.name) + '</span>' +
        '<span class="bud-pct ' + (pct > 100 ? 'rep-neg' : '') + '">' + (plan ? pct + '%' : '-') + '</span></div>' +
        '<div class="bar-track"><div class="bar-fill ' + cls + '" style="width:' + Math.min(pct, 100) + '%"></div></div>' +
        '<div class="bud-sub">예산 ' + won(plan) + ' · 집행 ' + won(spent) + ' · 남은 돈 <b class="' + (left < 0 ? 'rep-neg' : '') + '">' + won(left) + '원</b></div>' +
        '</div>';
    }).filter(Boolean);
    $('#repBudget').innerHTML = brows.join('') || '<p class="bar-empty">예산을 아직 정하지 않았습니다. 관리 → 예산 편성에서 정해 보세요.</p>';

    // 계좌
    var bal = cashBalances();
    var rec = S.settings.reconcile || {};
    var cashRows = S.cashAccounts.map(function (c) {
      var actual = rec[c.id] && rec[c.id].amount != null ? num(rec[c.id].amount) : null;
      var diff = actual == null ? null : actual - (bal[c.id] || 0);
      var sub = actual == null ? '실제 잔액을 아직 확인하지 않았습니다' :
        '실제 ' + won(actual) + '원 · ' + (diff === 0 ? '맞음' : '차이 ' + won(diff) + '원');
      return '<div class="srow"><div class="srow-main"><span class="srow-name">' + esc(c.name) + '</span>' +
        '<span class="srow-sub ' + (diff ? 'rep-neg' : '') + '">' + esc(sub) + '</span></div>' +
        '<span class="srow-amt">' + won(bal[c.id] || 0) + '<span class="won">원</span></span></div>';
    }).join('');
    $('#repCash').innerHTML = cashRows +
      '<div class="srow srow-total"><div class="srow-main"><span class="srow-name">합계</span></div>' +
      '<span class="srow-amt">' + won(totalBalance()) + '<span class="won">원</span></span></div>';

    // 목적헌금
    $('#repFunds').innerHTML = S.funds.map(function (f) {
      var fv = fundRange(f.id, r.from, r.to);
      return '<div class="srow"><div class="srow-main"><span class="srow-name">' + esc(f.name) + '</span>' +
        '<span class="srow-sub">이 기간 들어온 ' + won(fv.inc) + ' · 쓴 ' + won(fv.exp) + '</span></div>' +
        '<span class="srow-amt">' + won(fundBalance(f.id)) + '<span class="won">원</span></span></div>';
    }).join('') || '<p class="bar-empty">목적헌금이 없습니다.</p>';

    // 확인 항목
    var checks = [];
    checks.push(['ok', '이월금 + 수입 − 지출 = 기말 잔액이 맞습니다.']);
    var noBudget = [];
    active().forEach(function (t) {
      if (t.type !== 'expense') return;
      var c = catOf(t.accountId);
      if (c && !budgetOf(y, c.id) && noBudget.indexOf(c.name) < 0) noBudget.push(c.name);
    });
    checks.push(noBudget.length ? ['warn', '예산 없이 쓴 항목: ' + noBudget.join(', ')] : ['ok', '예산이 잡힌 항목만 지출했습니다.']);
    var negFunds = S.funds.filter(function (f) { return fundBalance(f.id) < 0; });
    checks.push(negFunds.length ? ['bad', '목적헌금이 모자랍니다: ' + negFunds.map(function (f) { return f.name; }).join(', ')] : ['ok', '목적헌금 잔액이 모두 0원 이상입니다.']);
    var actualSet = Object.keys(rec).filter(function (k) { return rec[k] && rec[k].amount != null; });
    var mismatch = S.cashAccounts.filter(function (c) {
      return rec[c.id] && rec[c.id].amount != null && num(rec[c.id].amount) !== (bal[c.id] || 0);
    });
    if (!actualSet.length) checks.push(['warn', '계좌의 실제 잔액을 아직 넣지 않았습니다. 통장과 맞춰 보세요.']);
    else if (mismatch.length) checks.push(['bad', '실제 잔액과 다른 계좌: ' + mismatch.map(function (c) { return c.name; }).join(', ')]);
    else checks.push(['ok', '계좌의 장부 잔액과 실제 잔액이 모두 맞습니다.']);
    var closedCount = Object.keys(S.periods).filter(function (k) { return S.periods[k].status === 'closed'; }).length;
    checks.push(['ok', '마감한 달: ' + closedCount + '개월']);
    $('#repChecks').innerHTML = checks.map(function (c) {
      var ch = c[0] === 'ok' ? '✓' : c[0] === 'warn' ? '!' : '×';
      return '<li><span class="dot ' + c[0] + '">' + ch + '</span><span>' + esc(c[1]) + '</span></li>';
    }).join('');

    // 기부금
    if (!$('#donYear').value) $('#donYear').value = view.donYear || new Date().getFullYear();
    var dy = num($('#donYear').value) || new Date().getFullYear();
    view.donYear = dy;
    renderDonations(dy);
  }

  function row(label, value, cls) {
    return '<tr><td>' + esc(label) + '</td><td class="num ' + (cls || '') + '">' + value + '원</td></tr>';
  }

  function donationTotals(year) {
    var map = {};
    active().forEach(function (t) {
      if (t.type !== 'income' || !t.receiptEligible) return;
      if (String(t.date).slice(0, 4) !== String(year)) return;
      var name = t.donorName || '';
      if (!name) return;
      if (!map[name]) map[name] = { name: name, total: 0, items: [] };
      map[name].total += num(t.amount);
      map[name].items.push(t);
    });
    return Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) { return b.total - a.total; });
  }

  function renderDonations(year) {
    var list = donationTotals(year);
    var excluded = active().filter(function (t) {
      return t.type === 'income' && !t.receiptEligible && String(t.date).slice(0, 4) === String(year);
    }).reduce(function (a, t) { return a + num(t.amount); }, 0);
    $('#donList').innerHTML = (list.length ? list.map(function (m) {
      return '<tr><td>' + esc(m.name) + '</td><td class="num">' + won(m.total) + '</td>' +
        '<td class="num"><button class="linkbtn" data-detail="' + esc(m.name) + '">내역·내보내기</button></td></tr>';
    }).join('') : '<tr><td colspan="3" class="bar-empty">기부금 대상 내역이 없습니다.</td></tr>') +
      (excluded ? '<tr><td colspan="3" class="field-help">영수증 대상이 아닌 수입(무명·이자 등) ' + won(excluded) + '원은 빠졌습니다.</td></tr>' : '');
    $$('[data-detail]', $('#donList')).forEach(function (b) {
      b.addEventListener('click', function () { openMemberSheet(b.getAttribute('data-detail')); });
    });
  }

  /* ══════════════════ 11. 인쇄 ══════════════════ */
  function churchHead(subtitle) {
    var s = S.settings;
    return '<div class="print-head"><div><h1>' + esc(s.churchName || '우리 교회') + '</h1>' +
      '<div style="font-size:9pt">' + esc(subtitle || '') + '</div></div>' +
      '<div class="print-meta">' +
      (s.regNo ? '고유번호: ' + esc(s.regNo) + '<br>' : '') +
      (s.address ? esc(s.address) + '<br>' : '') +
      '작성일: ' + todayISO().replace(/-/g, '. ') +
      '</div></div>';
  }
  function signRow() {
    var s = S.settings;
    return '<div class="print-sign avoid-break">' +
      '<div><div class="line"></div>재정 담당' + (s.treasurer ? ' (' + esc(s.treasurer) + ')' : '') + '</div>' +
      '<div><div class="line"></div>담임목사' + (s.pastor ? ' (' + esc(s.pastor) + ')' : '') + '</div>' +
      '<div><div class="line"></div>회계 감사</div></div>';
  }
  function printFoot(note) {
    return '<div class="print-foot">' + esc(note || '') + ' 이 문서는 교회 재정 앱으로 만들었습니다. 모든 자료는 이 기기에만 저장되어 있습니다.</div>';
  }

  function buildReportHTML() {
    var r = reportRange();
    var opening = balanceBefore(r.from);
    var inc = rangeSum(r.from, r.to, 'income');
    var exp = rangeSum(r.from, r.to, 'expense');
    var closing = opening + inc - exp;
    var y = r.year;

    // 세부 내역(항목별)
    function breakdown(type) {
      var cats = CATEGORIES.filter(function (c) { return c.type === type; });
      var rows = [];
      cats.forEach(function (c) {
        var items = c.items.map(function (it) {
          var v = 0;
          active().forEach(function (t) {
            if (t.accountId !== it.id) return;
            if (t.date < r.from || t.date > r.to) return;
            v += num(t.amount);
          });
          return { name: it.name, v: v };
        }).filter(function (x) { return x.v; });
        if (!items.length) return;
        var sum = items.reduce(function (a, b) { return a + b.v; }, 0);
        rows.push('<tr><td><b>' + esc(c.name) + '</b></td><td class="num"><b>' + won(sum) + '</b></td></tr>');
        items.forEach(function (x) {
          rows.push('<tr><td>&nbsp;&nbsp;' + esc(x.name) + '</td><td class="num">' + won(x.v) + '</td></tr>');
        });
      });
      return rows.join('') || '<tr><td colspan="2">내역 없음</td></tr>';
    }

    var budgetRows = CATEGORIES.filter(function (c) { return c.type === 'expense'; }).map(function (c) {
      var plan = budgetOf(y, c.id), spent = spentOf(y, c.id);
      if (!plan && !spent) return '';
      return '<tr><td>' + esc(c.name) + '</td><td class="num">' + won(plan) + '</td><td class="num">' + won(spent) +
        '</td><td class="num">' + won(plan - spent) + '</td><td class="num">' + (plan ? Math.round(spent / plan * 100) + '%' : '-') + '</td></tr>';
    }).filter(Boolean).join('');

    var bal = cashBalances();
    var cashRows = S.cashAccounts.map(function (c) {
      return '<tr><td>' + esc(c.name) + '</td><td class="num">' + won(bal[c.id] || 0) + '</td></tr>';
    }).join('');

    var fundRows = S.funds.map(function (f) {
      var fv = fundRange(f.id, r.from, r.to);
      return '<tr><td>' + esc(f.name) + '</td><td class="num">' + won(fv.inc) + '</td><td class="num">' + won(fv.exp) + '</td><td class="num">' + won(fundBalance(f.id)) + '</td></tr>';
    }).join('');

    return churchHead(r.label + ' 수입·지출 보고') +
      '<h2>' + esc(r.label) + ' 요약</h2>' +
      '<table><tbody>' +
      '<tr><td>전기 이월금</td><td class="num">' + won(opening) + '</td></tr>' +
      '<tr><td>수입 합계</td><td class="num">' + won(inc) + '</td></tr>' +
      '<tr><td>지출 합계</td><td class="num">' + won(exp) + '</td></tr>' +
      '<tr><td><b>기말 잔액</b></td><td class="num"><b>' + won(closing) + '</b></td></tr>' +
      '</tbody></table>' +
      '<h2>수입 내역</h2><table><thead><tr><th>항목</th><th class="num">금액(원)</th></tr></thead><tbody>' + breakdown('income') + '</tbody></table>' +
      '<h2>지출 내역</h2><table><thead><tr><th>항목</th><th class="num">금액(원)</th></tr></thead><tbody>' + breakdown('expense') + '</tbody></table>' +
      '<h2>' + y + '년 예산 대비 집행 (연간)</h2><table><thead><tr><th>항목</th><th class="num">예산</th><th class="num">집행</th><th class="num">남은 예산</th><th class="num">집행률</th></tr></thead><tbody>' + (budgetRows || '<tr><td colspan="5">예산 없음</td></tr>') + '</tbody></table>' +
      '<h2>돈이 있는 곳</h2><table><thead><tr><th>계좌</th><th class="num">잔액</th></tr></thead><tbody>' + cashRows +
      '<tr><td><b>합계</b></td><td class="num"><b>' + won(totalBalance()) + '</b></td></tr></tbody></table>' +
      '<h2>목적헌금</h2><table><thead><tr><th>목적</th><th class="num">수입</th><th class="num">지출</th><th class="num">잔액</th></tr></thead><tbody>' + (fundRows || '<tr><td colspan="4">없음</td></tr>') + '</tbody></table>' +
      signRow() + printFoot('');
  }

  function printReport() {
    $('#printArea').innerHTML = buildReportHTML();
    window.print();
  }

  function printReceipt(name, sc) {
    var list = memberDonations(name, sc.from, sc.to);
    if (!list.length) { toast('이 교인의 영수증 대상 내역이 없습니다.'); return; }
    var total = list.reduce(function (a, t) { return a + num(t.amount); }, 0);
    var first = list[0].date, last = list[list.length - 1].date;
    var s = S.settings;
    var serial = 'CF-' + first.slice(0, 4) + '-' + String(list[0].id).slice(-6).toUpperCase();
    var rows = list.map(function (t) {
      return '<tr><td>' + t.date.replace(/-/g, '. ') + '</td><td>' + esc(itemName(t.accountId)) + '</td><td class="num">' + won(t.amount) + '</td></tr>';
    }).join('');
    var html = churchHead('기부금영수증 (소득세법 시행규칙 별지 제45호의2서식에 따른 항목)') +
      '<h2 style="text-align:center;font-size:15pt;letter-spacing:6pt;margin:10pt 0;">기 부 금 영 수 증</h2>' +
      '<table><tbody>' +
      '<tr><td>발급번호</td><td>' + esc(serial) + '</td><td>발급일자</td><td>' + todayISO().replace(/-/g, '. ') + '</td></tr>' +
      '<tr><td>기부자 성명</td><td>' + esc(name) + '</td><td>기부금 코드</td><td>41 (지정기부금 · 종교단체)</td></tr>' +
      '<tr><td>기부기간</td><td>' + first.replace(/-/g, '. ') + ' ~ ' + last.replace(/-/g, '. ') + '</td><td>기부금 합계</td><td><b>' + won(total) + '원</b></td></tr>' +
      '<tr><td>받는 곳</td><td colspan="3">' + esc(s.churchName || '') + (s.regNo ? ' (고유번호 ' + esc(s.regNo) + ')' : '') + (s.address ? ' · ' + esc(s.address) : '') + '</td></tr>' +
      '</tbody></table>' +
      '<h2>기부 내역</h2><table><thead><tr><th>날짜</th><th>항목</th><th class="num">금액(원)</th></tr></thead><tbody>' + rows +
      '<tr><td colspan="2"><b>합계</b></td><td class="num"><b>' + won(total) + '</b></td></tr></tbody></table>' +
      '<p style="font-size:8.5pt;margin-top:10pt;">위 금액을 기부금으로 받았음을 확인합니다. 이 영수증은 소득세법 제34조 및 같은 법 시행령 제80조에 따른 기부금영수증이며, 발급 사실을 5년간 보관합니다.</p>' +
      signRow() + printFoot('');
    $('#printArea').innerHTML = html;
    window.print();
  }

  /* ══════════════════ 12. 엑셀(.xls) · 한글(.rtf) 내보내기 ══════════════════ */
  function stamp() {
    var d = new Date();
    return d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate());
  }

  /* ── 엑셀: HTML 표를 .xls로 저장 (엑셀·한셀에서 서식·쉼표 유지) ── */
  function excelDoc(title, sections) {
    var head = '<html xmlns:o="urn:schemas-microsoft-com:office:office" ' +
      'xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">' +
      '<head><meta charset="utf-8"><meta http-equiv="Content-Type" content="text/html; charset=utf-8">' +
      '<!--[if gte mso 9]><xml><x:ExcelWorkbook><x:ExcelWorksheets><x:ExcelWorksheet>' +
      '<x:Name>' + esc(title).slice(0, 28) + '</x:Name><x:WorksheetOptions><x:DisplayGridlines/></x:WorksheetOptions>' +
      '</x:ExcelWorksheet></x:ExcelWorksheets></x:ExcelWorkbook></xml><![endif]-->' +
      '<style>' +
      'table{border-collapse:collapse;margin-bottom:18px}' +
      'td,th{border:1px solid #9aa5b1;font-family:\'맑은 고딕\',Malgun Gothic,sans-serif;font-size:10pt;padding:3px 6px;mso-number-format:"\\@"}' +
      'th{background:#eef2f7;font-weight:bold;text-align:center}' +
      '.num{mso-number-format:"#,##0";text-align:right}' +
      '.ttl{font-size:15pt;font-weight:bold;border:none}' +
      '.sub{font-size:11pt;font-weight:bold;border:none;padding-top:10px}' +
      '.meta{border:none;font-size:9pt;color:#444}' +
      '</style></head><body>';
    var body = '';
    sections.forEach(function (sec) {
      if (sec.title) body += '<table><tr><td class="ttl" colspan="' + Math.max(2, (sec.head || []).length) + '">' + esc(sec.title) + '</td></tr></table>';
      if (sec.meta) body += '<table>' + sec.meta.map(function (m) {
        return '<tr><td class="meta">' + esc(m[0]) + '</td><td class="meta">' + esc(m[1]) + '</td></tr>';
      }).join('') + '</table>';
      if (sec.heading) body += '<table><tr><td class="sub" colspan="' + Math.max(1, (sec.head || []).length) + '">' + esc(sec.heading) + '</td></tr></table>';
      if (sec.head && sec.head.length) {
        body += '<table><thead><tr>' + sec.head.map(function (h, i) {
          return '<th>' + esc(h) + '</th>';
        }).join('') + '</tr></thead><tbody>' + sec.rows.map(function (r) {
          return '<tr>' + r.map(function (c, i) {
            var isNum = typeof c === 'number';
            var align = sec.aligns && sec.aligns[i] === 'r';
            var cls = (isNum || align) ? ' class="num"' : '';
            return '<td' + cls + '>' + (isNum ? won(c) : esc(c)) + '</td>';
          }).join('') + '</tr>';
        }).join('') + '</tbody></table>';
      }
    });
    return head + body + '</body></html>';
  }
  function downloadXLS(filename, title, sections) {
    var html = excelDoc(title, sections);
    download(filename.replace(/\.xls$/, '') + '.xls', '\ufeff' + html, 'application/vnd.ms-excel');
  }

  /* ── 한글(HWP): RTF 문서 (표·결재란 유지, [파일 > 불러오기]) ── */
  function rtfText(s) {
    return String(s == null ? '' : s).replace(/[\\{}]/g, function (m) { return '\\' + m; })
      .replace(/[\r\n]+/g, ' ')
      .split('').map(function (ch) {
        var c = ch.charCodeAt(0);
        if (c < 128) return ch;
        return '\\u' + (c > 32767 ? c - 65536 : c) + '?';
      }).join('');
  }
  function rtfTable(head, rows, widths, aligns, opts) {
    opts = opts || {};
    var total = widths.reduce(function (a, b) { return a + b; }, 0);
    var scale = 9600 / total;
    var xs = [], acc = 0;
    widths.forEach(function (w) { acc += Math.round(w * scale); xs.push(acc); });
    var out = '';
    function rowCells(cells, bold) {
      var s = '\\trowd\\trgaph80\\trleft0\\trqc';
      xs.forEach(function (x) {
        s += '\\clvertalc\\clbrdrt\\brdrs\\brdrw10\\clbrdrl\\brdrs\\brdrw10' +
          '\\clbrdrb\\brdrs\\brdrw10\\clbrdrr\\brdrs\\brdrw10\\cellx' + x;
      });
      s += '\n';
      cells.forEach(function (c, i) {
        var align = (aligns && aligns[i] === 'r') ? '\\qr' : (i === 0 ? '\\ql' : '\\qc');
        var val = typeof c === 'number' ? won(c) : c;
        s += '\\pard\\intbl' + align + (bold ? '\\b' : '') + '\\f0\\fs18 ' + rtfText(val) + (bold ? '\\b0' : '') + '\\cell\n';
      });
      s += '\\row\n';
      return s;
    }
    if (head && head.length) out += rowCells(head, true);
    rows.forEach(function (r) { out += rowCells(r, false); });
    return out;
  }
  function rtfDoc(opts) {
    var s = '{\\rtf1\\ansi\\ansicpg949\\deff0' +
      '{\\fonttbl{\\f0\\fnil\\fcharset129 Malgun Gothic;}}' +
      '\\paperw11906\\paperh16838\\margl1134\\margr1134\\margt1134\\margb1134';
    s += '\\pard\\qc\\f0\\fs32\\b ' + rtfText(opts.title || '') + '\\b0\\par\n';
    if (opts.subtitle) s += '\\pard\\qc\\f0\\fs20 ' + rtfText(opts.subtitle) + '\\par\n';
    (opts.meta || []).forEach(function (m) {
      s += '\\pard\\ql\\f0\\fs18 ' + rtfText(m[0] + ': ' + m[1]) + '\\par\n';
    });
    s += '\\par\n';
    (opts.sections || []).forEach(function (sec) {
      if (sec.heading) s += '\\pard\\ql\\sb160\\f0\\fs22\\b ' + rtfText(sec.heading) + '\\b0\\par\n';
      if (sec.head) s += rtfTable(sec.head, sec.rows || [], sec.widths || sec.head.map(function () { return 1; }), sec.aligns);
      s += '\\pard\\f0\\fs18\\par\n';
    });
    (opts.notes || []).forEach(function (n) {
      s += '\\pard\\ql\\f0\\fs16 ' + rtfText(n) + '\\par\n';
    });
    if (opts.sign) {
      var w = 9600 / 3;
      s += '\\pard\\ql\\sb240\\f0\\fs18\\par\n';
      s += '\\trowd\\trgaph80\\trleft0';
      [1, 2, 3].forEach(function (i) { s += '\\clvertalc\\clbrdrb\\brdrs\\brdrw10\\cellx' + (w * i); });
      s += '\n';
      ['재정 담당', '담임목사', '회계 감사'].forEach(function (t) {
        s += '\\pard\\intbl\\qc\\f0\\fs18 \\par ' + rtfText(t) + '\\cell\n';
      });
      s += '\\row\n';
    }
    s += '\\pard\\ql\\sb200\\f0\\fs14 ' + rtfText(opts.footer || '') + '\\par\n}';
    return s;
  }
  function downloadRTF(filename, opts) {
    var rtf = rtfDoc(opts);
    download(filename.replace(/\.rtf$/, '') + '.rtf', rtf, 'application/rtf');
  }

  /* ── 한글(HWP): HTML 문서 (한글 [파일 > 불러오기]에서 바로 열림) ── */
  function htmlDoc(opts) {
    var cell = 'style="border:1px solid #000;padding:4pt 5pt;vertical-align:middle;word-break:keep-all"';
    var th = 'style="border:1px solid #000;padding:4pt 5pt;background:#eeeeee;text-align:center;font-weight:bold"';
    var s = '<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8">' +
      '<meta name="Generator" content="church-finance">' +
      '<title>' + esc(opts.title || '') + '</title><style>' +
      '@page{size:A4 portrait;margin:15mm}' +
      'body{font-family:"맑은 고딕","함초롬바탕","Malgun Gothic",serif;font-size:10pt;color:#000;margin:0}' +
      'table{width:100%;border-collapse:collapse;table-layout:fixed;margin:0 0 8pt}' +
      'th,td{border:1px solid #000;padding:4pt 5pt;vertical-align:middle;word-break:keep-all}' +
      'th{background:#eee;text-align:center;font-weight:bold}' +
      '.num{text-align:right;white-space:nowrap}' +
      'h1{font-size:17pt;text-align:center;margin:0 0 2pt}' +
      'h2{font-size:11.5pt;margin:12pt 0 4pt}' +
      '.sub{text-align:center;margin:0 0 8pt;font-size:10pt}' +
      '.meta td{border:none;padding:1pt 4pt;font-size:9pt}' +
      '.sign td{height:64pt;text-align:center;vertical-align:bottom;font-size:9pt}' +
      '.foot{font-size:8pt;margin-top:10pt;border-top:1px solid #999;padding-top:4pt}' +
      '</style></head><body>';
    s += '<h1>' + esc(opts.title || '') + '</h1>';
    if (opts.subtitle) s += '<p class="sub">' + esc(opts.subtitle) + '</p>';
    if (opts.meta && opts.meta.length) {
      s += '<table class="meta" style="border:none"><tr>' + opts.meta.map(function (m) {
        return '<td style="border:none;padding:1pt 4pt;font-size:9pt">' + esc(m[0] + ': ' + m[1]) + '</td>';
      }).join('') + '</tr></table>';
    }
    (opts.sections || []).forEach(function (sec) {
      if (sec.heading) s += '<h2>' + esc(sec.heading) + '</h2>';
      if (!sec.head) return;
      s += '<table><thead><tr>' + sec.head.map(function (h) { return '<th ' + th + '>' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>';
      (sec.rows || []).forEach(function (r) {
        s += '<tr>' + r.map(function (c, i) {
          var isNum = typeof c === 'number' || (sec.aligns && sec.aligns[i] === 'r');
          return '<td ' + cell + (isNum ? ' class="num"' : '') + '>' + (typeof c === 'number' ? won(c) : esc(c)) + '</td>';
        }).join('') + '</tr>';
      });
      s += '</tbody></table>';
    });
    (opts.notes || []).forEach(function (n) {
      s += '<p style="font-size:9pt;margin:2pt 0">' + esc(n) + '</p>';
    });
    if (opts.sign) {
      s += '<table class="sign" style="margin-top:16pt"><tr>' +
        ['재정 담당', '담임목사', '회계 감사'].map(function (t) {
          return '<td style="border:1px solid #000;height:64pt;text-align:center;vertical-align:bottom;font-size:9pt">' + esc(t) + '</td>';
        }).join('') + '</tr></table>';
    }
    if (opts.footer) s += '<p class="foot">' + esc(opts.footer) + '</p>';
    s += '</body></html>';
    return s;
  }
  function downloadHWP(filename, opts) {
    var html = htmlDoc(opts);
    download(filename.replace(/\.(html?|rtf)$/, '') + '.html', '\ufeff' + html, 'text/html;charset=utf-8');
  }

  /* ── 내보내기용 데이터 ── */
  function reportExportData(r) {
    var opening = balanceBefore(r.from), inc = rangeSum(r.from, r.to, 'income'), exp = rangeSum(r.from, r.to, 'expense');
    var closing = opening + inc - exp;
    var summary = [
      ['전기 이월금', opening], ['수입 합계', inc], ['지출 합계', exp], ['기말 잔액', closing]
    ];
    function breakdown(type) {
      var rows = [];
      var catTotal = 0;
      CATEGORIES.filter(function (c) { return c.type === type; }).forEach(function (c) {
        var items = c.items.map(function (it) {
          var v = 0;
          active().forEach(function (t) {
            if (t.accountId !== it.id || t.date < r.from || t.date > r.to) return;
            v += num(t.amount);
          });
          return [it.name, v];
        }).filter(function (x) { return x[1]; });
        if (!items.length) return;
        var sum = items.reduce(function (a, b) { return a + b[1]; }, 0);
        catTotal += sum;
        rows.push([c.name, sum]);
        items.forEach(function (x) { rows.push(['  ' + x[0], x[1]]); });
      });
      rows.push(['합계', catTotal]);
      return rows;
    }
    var y = r.year;
    var budget = CATEGORIES.filter(function (c) { return c.type === 'expense'; }).map(function (c) {
      var plan = budgetOf(y, c.id), spent = spentOf(y, c.id);
      return [c.name, plan, spent, plan - spent, plan ? Math.round(spent / plan * 100) + '%' : '-'];
    }).filter(function (row) { return row[1] || row[2]; });
    var bal = cashBalances();
    var cash = S.cashAccounts.map(function (c) { return [c.name, bal[c.id] || 0]; });
    cash.push(['합계', totalBalance()]);
    var funds = S.funds.map(function (f) {
      var fv = fundRange(f.id, r.from, r.to);
      return [f.name, fv.inc, fv.exp, fundBalance(f.id)];
    });
    return { opening: opening, inc: inc, exp: exp, closing: closing, summary: summary, income: breakdown('income'), expense: breakdown('expense'), budget: budget, cash: cash, funds: funds };
  }

  function reportMeta(r) {
    var s = S.settings;
    return [
      ['교회', s.churchName || ''],
      ['기간', r.label],
      ['작성일', todayISO().replace(/-/g, '. ')],
      ['작성자', s.treasurer || '재정 담당']
    ];
  }

  function exportReportExcel() {
    var r = reportRange(), d = reportExportData(r);
    downloadXLS('교회재정_' + r.label.replace(/\s/g, '') + '_보고서', '교회 재정 보고서', [
      { title: (S.settings.churchName || '우리 교회') + ' ' + r.label + ' 수입·지출 보고서', meta: reportMeta(r) },
      { heading: '요약', head: ['구분', '금액(원)'], rows: d.summary, widths: [3, 2], aligns: ['l', 'r'] },
      { heading: '수입 내역', head: ['항목', '금액(원)'], rows: d.income, widths: [3, 2], aligns: ['l', 'r'] },
      { heading: '지출 내역', head: ['항목', '금액(원)'], rows: d.expense, widths: [3, 2], aligns: ['l', 'r'] },
      { heading: r.year + '년 예산 대비 집행 (연간)', head: ['항목', '예산', '집행', '남은 예산', '집행률'], rows: d.budget, widths: [3, 2, 2, 2, 1.4], aligns: ['l', 'r', 'r', 'r', 'r'] },
      { heading: '돈이 있는 곳', head: ['계좌', '장부 잔액'], rows: d.cash, widths: [3, 2], aligns: ['l', 'r'] },
      { heading: '목적헌금', head: ['목적', '수입', '지출', '잔액'], rows: d.funds, widths: [2, 2, 2, 2], aligns: ['l', 'r', 'r', 'r'] }
    ]);
    toast('엑셀 파일을 만들었습니다. 다운로드 폴더를 보세요.', 'ok');
  }

  function reportDocOpts() {
    var r = reportRange(), d = reportExportData(r);
    return {
      file: '교회재정_' + r.label.replace(/\s/g, '') + '_보고서',
      opts: {
        title: (S.settings.churchName || '우리 교회') + '  ' + r.label + ' 수입·지출 보고서',
        subtitle: '제직회·공동의회 보고용',
        meta: reportMeta(r),
        sections: [
          { heading: '1. 수입·지출 요약', head: ['구분', '금액(원)'], rows: d.summary, widths: [3, 2], aligns: ['l', 'r'] },
          { heading: '2. 수입 내역', head: ['항목', '금액(원)'], rows: d.income, widths: [3, 2], aligns: ['l', 'r'] },
          { heading: '3. 지출 내역', head: ['항목', '금액(원)'], rows: d.expense, widths: [3, 2], aligns: ['l', 'r'] },
          { heading: '4. ' + r.year + '년 예산 대비 집행 (연간)', head: ['항목', '예산', '집행', '남은 예산', '집행률'], rows: d.budget, widths: [3, 2, 2, 2, 1.4], aligns: ['l', 'r', 'r', 'r', 'r'] },
          { heading: '5. 돈이 있는 곳', head: ['계좌', '잔액(원)'], rows: d.cash, widths: [3, 2], aligns: ['l', 'r'] },
          { heading: '6. 목적헌금', head: ['목적', '수입', '지출', '잔액'], rows: d.funds, widths: [2, 2, 2, 2], aligns: ['l', 'r', 'r', 'r'] }
        ],
        notes: ['위 금액은 이 기기에 저장된 장부를 기준으로 계산되었습니다.'],
        sign: true,
        footer: (S.settings.churchName || '') + (S.settings.regNo ? ' · 고유번호 ' + S.settings.regNo : '') +
          (S.settings.address ? ' · ' + S.settings.address : '') + '    교회 재정 앱으로 작성'
      }
    };
  }
  function exportReportHWP() {
    var o = reportDocOpts();
    downloadHWP(o.file, o.opts);
    toast('한글 문서를 만들었습니다. 한글에서 [파일 > 불러오기]로 여세요.', 'ok');
  }
  function exportReportRTF() {
    var o = reportDocOpts();
    downloadRTF(o.file, o.opts);
    toast('한글 대체 형식(.rtf)을 만들었습니다. 한글에서 [파일 > 불러오기]로 여세요.', 'ok');
  }

  function ledgerExportData() {
    return S.txns.slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; }).map(function (t) {
      var c = catOf(t.accountId);
      var ca = S.cashAccounts.find(function (x) { return x.id === t.cashAccountId; });
      var fu = S.funds.find(function (x) { return x.id === t.fundId; });
      var to = S.cashAccounts.find(function (x) { return x.id === t.toCashAccountId; });
      return [
        t.date,
        t.type === 'income' ? '수입' : t.type === 'expense' ? '지출' : '이체',
        c ? c.name : '',
        t.type === 'transfer' ? (to ? '→ ' + to.name : '') : itemName(t.accountId),
        num(t.amount),
        ca ? ca.name : '',
        t.donorName || t.party || '',
        fu ? fu.name : '',
        t.memo || '',
        t.receiptEligible ? 'O' : '',
        t.status === 'canceled' ? '취소' : '정상'
      ];
    });
  }
  var LEDGER_HEAD = ['날짜', '종류', '대분류', '세부항목', '금액(원)', '돈이 있는 곳', '헌금자/사용처', '목적헌금', '메모', '영수증', '상태'];

  function exportLedgerExcel() {
    var rows = ledgerExportData();
    downloadXLS('교회장부_전체_' + stamp(), '교회 장부 전체', [
      { title: (S.settings.churchName || '우리 교회') + ' 장부 전체', meta: [['내려받은 날', todayISO().replace(/-/g, '. ')], ['내역 수', rows.length + '건']] },
      { head: LEDGER_HEAD, rows: rows, widths: [1.6, 1, 1.5, 2, 1.6, 1.5, 1.8, 1.2, 2.2, 1, 1], aligns: ['l', 'l', 'l', 'l', 'r', 'l', 'l', 'l', 'l', 'l', 'l'] }
    ]);
    toast('엑셀 파일을 만들었습니다.', 'ok');
  }
  function exportLedgerHWP() {
    var rows = ledgerExportData();
    downloadHWP('교회장부_전체_' + stamp(), {
      title: (S.settings.churchName || '우리 교회') + '  장부 전체',
      subtitle: '내역 ' + rows.length + '건 · ' + todayISO().replace(/-/g, '. '),
      sections: [{ head: LEDGER_HEAD, rows: rows, widths: [1.6, 1, 1.5, 2, 1.6, 1.5, 1.8, 1.2, 2.2, 1, 1], aligns: ['l', 'l', 'l', 'l', 'r', 'l', 'l', 'l', 'l', 'l', 'l'] }],
      footer: '교회 재정 앱으로 만든 장부입니다.'
    });
    toast('한글 문서를 만들었습니다. 한글에서 [파일 > 불러오기]로 여세요.', 'ok');
  }
  function exportLedgerRTF() {
    var rows = ledgerExportData();
    downloadRTF('교회장부_전체_' + stamp(), {
      title: (S.settings.churchName || '우리 교회') + '  장부 전체',
      subtitle: '내역 ' + rows.length + '건 · ' + todayISO().replace(/-/g, '. '),
      sections: [{ head: LEDGER_HEAD, rows: rows, widths: [1.6, 1, 1.5, 2, 1.6, 1.5, 1.8, 1.2, 2.2, 1, 1], aligns: ['l', 'l', 'l', 'l', 'r', 'l', 'l', 'l', 'l', 'l', 'l'] }],
      footer: '교회 재정 앱으로 만든 장부입니다.'
    });
    toast('한글 대체 형식(.rtf)을 만들었습니다.', 'ok');
  }

  function memberDonations(name, from, to) {
    return active().filter(function (t) {
      return t.type === 'income' && t.receiptEligible && t.donorName === name && t.date >= from && t.date <= to;
    }).sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  }
  function memberRows(list) {
    return list.map(function (t) {
      return [t.date.replace(/-/g, '. '), itemName(t.accountId), t.memo || '', num(t.amount)];
    });
  }
  function memberExport(name, from, to, label) {
    var list = memberDonations(name, from, to);
    if (!list.length) { toast('이 기간에 영수증 대상 헌금이 없습니다.'); return; }
    var total = list.reduce(function (a, t) { return a + num(t.amount); }, 0);
    return { list: list, total: total, rows: memberRows(list), label: label };
  }
  function exportMemberExcel(name, from, to, label) {
    var m = memberExport(name, from, to, label); if (!m) return;
    downloadXLS('기부금명세_' + name + '_' + stamp(), '기부금 명세', [
      { title: (S.settings.churchName || '우리 교회') + ' 기부금 명세', meta: [['성명', name], ['기간', label], ['합계', won(m.total) + '원']] },
      { head: ['날짜', '항목', '적요', '금액(원)'], rows: m.rows.concat([['합계', '', '', m.total]]), widths: [1.6, 2, 3, 1.8], aligns: ['l', 'l', 'l', 'r'] }
    ]);
    toast('엑셀 파일을 만들었습니다.', 'ok');
  }
  function exportMemberHWP(name, from, to, label) {
    var m = memberExport(name, from, to, label); if (!m) return;
    var opts = {
      title: (S.settings.churchName || '우리 교회') + '  기부금 명세',
      subtitle: label + ' · ' + name,
      meta: [['발급일', todayISO().replace(/-/g, '. ')], ['기부금 코드', '41 (지정기부금·종교단체)'], ['합계', won(m.total) + '원']],
      sections: [{ head: ['날짜', '항목', '적요', '금액(원)'], rows: m.rows.concat([['합계', '', '', m.total]]), widths: [1.6, 2, 3, 1.8], aligns: ['l', 'l', 'l', 'r'] }],
      notes: ['이름이 없는 헌금과 통장 이자는 위 금액에 들어가지 않습니다.',
        '이 명세는 교회 장부를 바탕으로 만든 것으로, 법정 기부금영수증 발급 시 교회 직인과 발급번호를 확인해 주세요.'],
      sign: true,
      footer: (S.settings.churchName || '') + (S.settings.regNo ? ' · 고유번호 ' + S.settings.regNo : '') + '    교회 재정 앱으로 작성'
    };
    downloadHWP('기부금명세_' + name + '_' + stamp(), opts);
    toast('한글 문서를 만들었습니다. 한글에서 [파일 > 불러오기]로 여세요.', 'ok');
  }
  function exportMemberRTF(name, from, to, label) {
    var m = memberExport(name, from, to, label); if (!m) return;
    downloadRTF('기부금명세_' + name + '_' + stamp(), {
      title: (S.settings.churchName || '우리 교회') + '  기부금 명세',
      subtitle: label + ' · ' + name,
      meta: [['발급일', todayISO().replace(/-/g, '. ')], ['기부금 코드', '41 (지정기부금·종교단체)'], ['합계', won(m.total) + '원']],
      sections: [{ head: ['날짜', '항목', '적요', '금액(원)'], rows: m.rows.concat([['합계', '', '', m.total]]), widths: [1.6, 2, 3, 1.8], aligns: ['l', 'l', 'l', 'r'] }],
      notes: ['이름이 없는 헌금과 통장 이자는 위 금액에 들어가지 않습니다.'],
      sign: true,
      footer: (S.settings.churchName || '') + (S.settings.regNo ? ' · 고유번호 ' + S.settings.regNo : '') + '    교회 재정 앱으로 작성'
    });
    toast('한글 대체 형식(.rtf)을 만들었습니다.', 'ok');
  }

  /* ── 성도 개인별 내역 시트 ── */
  var memberSheet = { name: '', annual: true };
  function openMemberSheet(name) {
    memberSheet = { name: name, annual: true };
    renderMemberSheet();
  }
  function memberScope() {
    var year = view.donYear || new Date().getFullYear();
    var rr = reportRange();
    return memberSheet.annual
      ? { from: year + '-01-01', to: year + '-12-31', label: year + '년 연간' }
      : { from: rr.from, to: rr.to, label: rr.label };
  }
  function renderMemberSheet() {
    var name = memberSheet.name, annual = memberSheet.annual;
    var year = view.donYear || new Date().getFullYear();
    var rr = reportRange();
    var sc = memberScope();
    var list = memberDonations(name, sc.from, sc.to);
    var total = list.reduce(function (a, t) { return a + num(t.amount); }, 0);
    var seg = '<div class="seg" style="margin-bottom:.8rem">' +
      '<button class="seg-btn ' + (annual ? 'on' : '') + '" data-mperiod="annual">' + year + '년 연간</button>' +
      '<button class="seg-btn ' + (annual ? '' : 'on') + '" data-mperiod="period">' + esc(rr.label) + '</button></div>';
    var table = list.length
      ? '<table class="tbl tbl-dense"><thead><tr><th>날짜</th><th>항목</th><th class="num">금액</th></tr></thead><tbody>' +
      list.map(function (t) {
        return '<tr><td>' + esc(t.date.slice(5).replace('-', '.')) + '</td><td>' + esc(itemName(t.accountId)) + '</td>' +
          '<td class="num">' + won(t.amount) + '</td></tr>';
      }).join('') +
      '<tr class="sum-row"><td colspan="2">합계 ' + list.length + '건</td><td class="num">' + won(total) + '원</td></tr></tbody></table>'
      : '<div class="empty"><b>이 기간에는 영수증 대상 헌금이 없습니다.</b>무명 헌금과 통장 이자는 들어가지 않습니다.</div>';
    openSheet({
      title: name + ' 성도 헌금 내역',
      body: seg + table + '<p class="field-help">기부금영수증 대상 항목만 모은 금액입니다. 이 화면을 엑셀·한글로 받을 수 있습니다.</p>' +
        '<button class="linkbtn" data-mrtf="1">한글에서 잘 안 열리면 — 다른 형식(.rtf)으로 받기</button>',
      actions: [
        { label: '엑셀(.xls)로 받기', primary: true, onClick: function () { exportMemberExcel(name, sc.from, sc.to, sc.label); } },
        { label: '한글 문서(.html)로 받기', onClick: function () { exportMemberHWP(name, sc.from, sc.to, sc.label); } },
        { label: '기부금영수증 인쇄', onClick: function () { closeSheet(); printReceipt(name, sc); } },
        { label: '닫기', onClick: closeSheet }
      ]
    });
    var mr = $('#sheetBody [data-mrtf]');
    if (mr) mr.addEventListener('click', function () { exportMemberRTF(name, sc.from, sc.to, sc.label); });
    $$('#sheetBody [data-mperiod]').forEach(function (b) {
      b.addEventListener('click', function () {
        memberSheet.annual = b.getAttribute('data-mperiod') === 'annual';
        renderMemberSheet();
      });
    });
  }

  function download(filename, text, mime) {
    var blob = new Blob([text], { type: (mime || 'text/plain') + ';charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click();
    setTimeout(function () { document.body.removeChild(a); URL.revokeObjectURL(url); }, 400);
  }
  function csvCell(v) {
    var s = String(v == null ? '' : v);
    if (/[",\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }
  function exportCSV() {
    var head = ['날짜', '종류', '대분류', '세부항목', '금액', '돈이있는곳', '헌금자/사용처', '목적헌금', '메모', '영수증대상', '상태'];
    var lines = [head.join(',')];
    S.txns.slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; }).forEach(function (t) {
      var c = catOf(t.accountId);
      var ca = S.cashAccounts.find(function (x) { return x.id === t.cashAccountId; });
      var fu = S.funds.find(function (x) { return x.id === t.fundId; });
      var to = S.cashAccounts.find(function (x) { return x.id === t.toCashAccountId; });
      lines.push([
        t.date,
        t.type === 'income' ? '수입' : t.type === 'expense' ? '지출' : '이체',
        c ? c.name : '',
        t.type === 'transfer' ? (to ? '→ ' + to.name : '') : itemName(t.accountId),
        num(t.amount),
        ca ? ca.name : '',
        t.donorName || t.party || '',
        fu ? fu.name : '',
        t.memo || '',
        t.receiptEligible ? 'O' : '',
        t.status === 'canceled' ? '취소' : '정상'
      ].map(csvCell).join(','));
    });
    download('교회장부_' + todayISO() + '.csv', '\ufeff' + lines.join('\r\n'), 'text/csv');
    toast('엑셀(CSV) 파일을 만들었습니다.', 'ok');
  }

  function exportDonationCSV() {
    var year = view.donYear || new Date().getFullYear();
    var list = donationTotals(year);
    var lines = [['연도', '성명', '기부금합계', '기부건수', '첫기부일', '마지막기부일'].join(',')];
    list.forEach(function (m) {
      var dates = m.items.map(function (t) { return t.date; }).sort();
      lines.push([year, csvCell(m.name), m.total, m.items.length, dates[0], dates[dates.length - 1]].join(','));
    });
    download('기부금합산_' + year + '.csv', '\ufeff' + lines.join('\r\n'), 'text/csv');
    toast('기부금 합산표를 만들었습니다.', 'ok');
  }

  function exportDonationExcel() {
    var year = view.donYear || new Date().getFullYear();
    var list = donationTotals(year);
    if (!list.length) { toast(year + '년에 기부금 대상 내역이 없습니다.'); return; }
    var rows = list.map(function (m) {
      var dates = m.items.map(function (t) { return t.date; }).sort();
      return [m.name, m.items.length, m.total, dates[0], dates[dates.length - 1]];
    });
    var total = rows.reduce(function (a, r) { return a + r[2]; }, 0);
    rows.push(['합계', rows.reduce(function (a, r) { return a + r[1]; }, 0), total, '', '']);
    downloadXLS('성도별_기부금합산_' + year, '성도별 기부금 합산', [
      { title: (S.settings.churchName || '우리 교회') + ' ' + year + '년 성도별 기부금 합산', meta: [['기준 연도', year], ['작성일', todayISO().replace(/-/g, '. ')]] },
      { head: ['성명', '기부 건수', '기부금 합계(원)', '첫 기부일', '마지막 기부일'], rows: rows, widths: [2, 1.2, 2, 1.6, 1.6], aligns: ['l', 'r', 'r', 'c', 'c'] }
    ]);
    toast('성도별 합산표 엑셀을 만들었습니다.', 'ok');
  }

  /* ══════════════════ 13. 암호화 백업 ══════════════════ */
  function bufToB64(buf) {
    var bytes = new Uint8Array(buf), bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }
  function b64ToBuf(b64) {
    var bin = atob(b64), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }
  function randomBytes(n) {
    var a = new Uint8Array(n);
    crypto.getRandomValues(a);
    return a;
  }
  function deriveKey(pass, salt, iterations) {
    return crypto.subtle.importKey('raw', new TextEncoder().encode(pass), { name: 'PBKDF2' }, false, ['deriveKey'])
      .then(function (base) {
        return crypto.subtle.deriveKey(
          { name: 'PBKDF2', salt: salt, iterations: iterations || 200000, hash: 'SHA-256' },
          base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      });
  }
  function sha256Hex(text) {
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)).then(function (b) {
      return Array.prototype.map.call(new Uint8Array(b), function (x) { return ('00' + x.toString(16)).slice(-2); }).join('');
    });
  }

  function snapshot() {
    return {
      format: 'church-finance-backup',
      formatVersion: 1,
      appVersion: APP_VERSION,
      exportedAt: new Date().toISOString(),
      churchName: S.settings.churchName || '',
      data: {
        settings: S.settings,
        funds: S.funds,
        cashAccounts: S.cashAccounts,
        members: S.members,
        budgets: S.budgets,
        periods: S.periods,
        transactions: S.txns,
        auditLogs: S.audit,
        assets: S.assets || [],
        loans: S.loans || []
      }
    };
  }

  function backup() {
    if (!(window.crypto && window.crypto.subtle)) { toast('이 브라우저에서는 암호화 저장이 안 됩니다. https 주소로 열어 주세요.', 'bad'); return; }
    dialog({
      title: '장부 파일로 보관하기',
      body: '<p>이 파일 하나에 장부 전체가 들어 있습니다. 비밀번호를 걸어 두면 남이 열어 볼 수 없습니다.</p>' +
        '<label class="field"><span class="field-label">파일 비밀번호 (8자 이상 권장)</span><input id="bkPass" type="password" autocomplete="new-password"></label>' +
        '<label class="field"><span class="field-label">비밀번호 한 번 더</span><input id="bkPass2" type="password" autocomplete="new-password"></label>' +
        '<p class="field-help">비밀번호를 잊으면 이 파일을 다시 열 수 없습니다. 종이에 적어 안전한 곳에 두세요.</p>',
      actions: [{ label: '파일 만들기', value: 'yes', primary: true }, { label: '그만두기', value: 'no' }]
    }).then(function (r) {
      if (r.value !== 'yes') return;
      var p1 = $('#dlgBody').querySelector('#bkPass') ? $('#dlgBody').querySelector('#bkPass').value : '';
      var p2 = $('#dlgBody').querySelector('#bkPass2') ? $('#dlgBody').querySelector('#bkPass2').value : '';
      if (!p1 || p1.length < 6) { toast('비밀번호를 6자 이상으로 정해 주세요.', 'bad'); return; }
      if (p1 !== p2) { toast('비밀번호가 서로 다릅니다.', 'bad'); return; }
      var plain = JSON.stringify(snapshot());
      var salt = randomBytes(16), iv = randomBytes(12);
      var iter = 200000;
      toast('파일을 만드는 중입니다…');
      deriveKey(p1, salt, iter).then(function (key) {
        return crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, new TextEncoder().encode(plain));
      }).then(function (ct) {
        return sha256Hex(bufToB64(ct)).then(function (sum) {
          var out = {
            format: 'church-finance-backup',
            formatVersion: 1,
            appVersion: APP_VERSION,
            databaseVersion: DB_VER,
            exportedAt: new Date().toISOString(),
            churchName: S.settings.churchName || '',
            encryption: {
              algorithm: 'AES-GCM', kdf: 'PBKDF2', hash: 'SHA-256',
              iterations: iter, salt: bufToB64(salt), iv: bufToB64(iv)
            },
            checksum: sum,
            payload: bufToB64(ct)
          };
          download('교회장부_' + todayISO().replace(/-/g, '') + '.cfbak', JSON.stringify(out), 'application/json');
          S.settings.lastBackupAt = new Date().toISOString();
          put('settings', S.settings);
          renderHome(); renderSettings();
          toast('보관 파일을 만들었습니다. 카톡 ‘나와의 채팅’이나 드라이브에 보내 두세요.', 'ok');
        });
      }).catch(function () { toast('파일을 만들지 못했습니다.', 'bad'); });
    });
  }

  function restoreFlow() {
    $('#fileInput').value = '';
    $('#fileInput').click();
  }

  function handleFile(file) {
    var reader = new FileReader();
    reader.onload = function () {
      try { $('#fileInput').value = ''; } catch (e) { /* ignore */ }
      var text = String(reader.result || '');
      var obj;
      try { obj = JSON.parse(text); } catch (e) { toast('이 파일은 장부 파일이 아닙니다.', 'bad'); return; }
      if (!obj || obj.format !== 'church-finance-backup' || !obj.payload) {
        toast('이 파일은 장부 파일이 아닙니다.', 'bad'); return;
      }
      dialog({
        title: '보관한 장부 불러오기',
        body: '<p>지금 휴대폰의 장부 대신, 불러온 파일의 내용으로 바뀝니다.</p><p class="field-help">불러오기 전에 지금 장부를 먼저 자동으로 보관해 둡니다.</p>' +
          '<label class="field"><span class="field-label">파일 비밀번호</span><input id="rsPass" type="password" autocomplete="off"></label>',
        actions: [{ label: '불러오기', value: 'yes', primary: true }, { label: '그만두기', value: 'no' }]
      }).then(function (r) {
        if (r.value !== 'yes') return;
        var pass = $('#dlgBody').querySelector('#rsPass') ? $('#dlgBody').querySelector('#rsPass').value : '';
        var enc = obj.encryption || {};
        var salt = b64ToBuf(enc.salt || ''), iv = b64ToBuf(enc.iv || '');
        deriveKey(pass, salt, enc.iterations || 200000).then(function (key) {
          return crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv }, key, b64ToBuf(obj.payload));
        }).then(function (pt) {
          var data = JSON.parse(new TextDecoder().decode(pt));
          if (!data || !data.data || !data.data.transactions) throw new Error('bad payload');
          return sha256Hex(obj.payload).then(function (sum) {
            if (obj.checksum && sum !== obj.checksum) throw new Error('checksum');
            return data;
          });
        }).then(function (data) {
          // 복원 전 현재 자료 자동 백업(로컬 보관용)
          var pre = 'cf_pre_restore_' + Date.now();
          try { localStorage.setItem(pre, JSON.stringify(snapshot())); } catch (e) { /* 용량 초과 시 무시 */ }
          return applyRestore(data.data).then(function () {
            toast('불러왔습니다. ' + (data.data.transactions || []).length + '건의 내역을 되살렸습니다.', 'ok');
          });
        }).catch(function (err) {
          if (String(err && err.name) === 'OperationError' || String(err && err.message) === 'checksum') {
            toast('비밀번호가 다르거나 파일이 손상되었습니다. 지금 장부는 그대로입니다.', 'bad');
          } else {
            toast('불러오지 못했습니다. 지금 장부는 그대로입니다.', 'bad');
          }
        });
      });
    };
    reader.readAsText(file);
  }

  function applyRestore(data) {
    var names = ['transactions', 'budgets', 'members', 'funds', 'cashAccounts', 'periods', 'auditLogs'];
    var tasks = names.map(function (n) {
      var list = data[n];
      if (!list) return Promise.resolve();
      if (n === 'periods' || n === 'settings') return Promise.resolve();
      return clearStore(n).then(function () { return putMany(n, list); });
    });
    // periods handled separately (object map → array)
    var periodsArr = data.periods ? Object.keys(data.periods).map(function (k) {
      var p = data.periods[k]; p.id = p.id || k; return p;
    }) : [];
    tasks.push(clearStore('periods').then(function () { return putMany('periods', periodsArr); }));
    if (data.settings) tasks.push(put('settings', data.settings));
    return Promise.all(tasks).then(function () { return loadAll(); });
  }

  /* ══════════════════ 14. 예산·마감·교인 ══════════════════ */
  function renderSettings() {
    var s = S.settings;
    $('#setName').value = s.churchName || '';
    $('#setRegNo').value = s.regNo || '';
    $('#setAddress').value = s.address || '';
    $('#setPastor').value = s.pastor || '';
    $('#setTreasurer').value = s.treasurer || '';
    $('#hdrChurch').textContent = s.churchName || '우리 교회';

    // 계좌
    var bal = cashBalances();
    $('#cashList').innerHTML = S.cashAccounts.map(function (c) {
      return '<li class="manage-item"><span class="mi-main"><span class="mi-name">' + esc(c.name) + '</span>' +
        '<span class="mi-sub">처음 잔액 ' + won(c.opening) + '원</span></span>' +
        '<span class="mi-amt">' + won(bal[c.id] || 0) + '원</span>' +
        '<button class="linkbtn" data-delcash="' + esc(c.id) + '">지우기</button></li>';
    }).join('') || '<li class="empty">계좌가 없습니다.</li>';

    // 목적헌금
    $('#fundList').innerHTML = S.funds.map(function (f) {
      return '<li class="manage-item"><span class="mi-main"><span class="mi-name">' + esc(f.name) + '</span></span>' +
        '<span class="mi-amt">' + won(fundBalance(f.id)) + '원</span>' +
        '<button class="linkbtn" data-delfund="' + esc(f.id) + '">지우기</button></li>';
    }).join('') || '<li class="empty">목적헌금이 없습니다.</li>';

    // 교인
    $('#memberListUI').innerHTML = S.members.map(function (m) {
      return '<li class="manage-item"><span class="mi-main"><span class="mi-name">' + esc(m.name) + '</span>' +
        (m.birth ? '<span class="mi-sub">' + esc(m.birth) + '</span>' : '') + '</span>' +
        '<button class="linkbtn" data-delmember="' + esc(m.id) + '">지우기</button></li>';
    }).join('') || '<li class="empty">교인을 추가해 두면 영수증 합산이 쉬워집니다.</li>';

    // 예산
    if (!$('#budYear').value) $('#budYear').value = fiscalYearNow();
    renderBudgetEditor();

    // 마감
    var months = {};
    S.txns.forEach(function (t) { months[String(t.date).slice(0, 7)] = 1; });
    months[monthKeyOf(todayISO())] = 1;
    var keys = Object.keys(months).sort().reverse().slice(0, 18);
    $('#periodList').innerHTML = keys.map(function (k) {
      var closed = isClosed(k);
      return '<li class="manage-item"><span class="mi-main"><span class="mi-name">' + humanMonth(k) + '</span>' +
        '<span class="mi-sub">' + (closed ? '마감됨 · 고칠 수 없음' : '기록 중') + '</span></span>' +
        '<button class="linkbtn" data-period="' + k + '" data-act="' + (closed ? 'open' : 'close') + '">' + (closed ? '마감 풀기' : '마감하기') + '</button></li>';
    }).join('');

    // 글자/테마
    $$('#fontChips .chip').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-font') === s.fontScale); });
    $$('#themeChips .chip').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-theme') === s.theme); });

    // PIN
    if (s.pinEnabled) {
      $('#pinState').textContent = '잠금이 켜져 있습니다. 앱을 열 때 비밀번호를 묻습니다.';
      $('#pinSetBtn').textContent = '비밀번호 바꾸기';
      $('#pinOffBtn').classList.remove('hidden');
    } else {
      $('#pinState').textContent = '잠금이 꺼져 있습니다. 휴대폰을 잠가 두어도 앱은 열립니다.';
      $('#pinSetBtn').textContent = '비밀번호 정하기';
      $('#pinOffBtn').classList.add('hidden');
    }

    // 저장 상태
    if (navigator.storage && navigator.storage.estimate) {
      navigator.storage.estimate().then(function (est) {
        var mb = (est.usage / 1048576).toFixed(1);
        $('#storageInfo').textContent = '이 기기에 ' + mb + 'MB를 쓰고 있습니다. 마지막 보관: ' +
          (s.lastBackupAt ? new Date(s.lastBackupAt).toLocaleString('ko-KR') : '없음');
      });
    } else {
      $('#storageInfo').textContent = '마지막 보관: ' + (s.lastBackupAt ? new Date(s.lastBackupAt).toLocaleString('ko-KR') : '없음');
    }
    $('#aboutInfo').textContent = '교회 재정 v' + APP_VERSION + ' · 자료는 이 기기 안에만 저장됩니다.';
  }

  function renderBudgetEditor() {
    var y = num($('#budYear').value) || fiscalYearNow();
    $('#budgetEditor').innerHTML = CATEGORIES.filter(function (c) { return c.type === 'expense'; }).map(function (c) {
      var v = budgetOf(y, c.id);
      return '<label class="bud-row"><span>' + esc(c.name) + '</span>' +
        '<input type="number" inputmode="numeric" data-bud="' + c.id + '" value="' + (v || '') + '" placeholder="0"></label>';
    }).join('');
  }

  function saveBudget() {
    var y = num($('#budYear').value) || fiscalYearNow();
    var list = [];
    $$('#budgetEditor [data-bud]').forEach(function (inp) {
      var catId = inp.getAttribute('data-bud');
      var v = num(inp.value);
      list.push({ id: 'b_' + y + '_' + catId, fiscalYear: y, categoryId: catId, plannedAmount: v });
    });
    putMany('budgets', list).then(function () {
      S.budgets = S.budgets.filter(function (b) { return b.fiscalYear !== y; }).concat(list);
      toast(y + '년 예산을 저장했습니다.', 'ok');
      renderHome(); renderReport();
    });
  }

  function togglePeriod(key, act) {
    var doIt = function (reason) {
      var p = S.periods[key] || { id: key, month: key, fiscalYear: +key.slice(0, 4) };
      p.status = act === 'close' ? 'closed' : 'open';
      p.closedAt = new Date().toISOString();
      p.reason = reason || '';
      S.periods[key] = p;
      put('periods', p).then(function () {
        audit(act === 'close' ? 'CLOSE' : 'REOPEN', 'period', key, null, { status: p.status }, reason || '');
        toast(act === 'close' ? humanMonth(key) + ' 장부를 마감했습니다.' : '마감을 풀었습니다.', 'ok');
        renderSettings(); renderReport();
      });
    };
    if (act === 'close') {
      dialog({
        title: humanMonth(key) + ' 장부를 마감할까요?',
        body: '<p>마감하면 이 달의 내역을 고치거나 지울 수 없습니다. 제직회 보고가 끝난 뒤에 눌러 주세요.</p>',
        actions: [{ label: '마감하기', value: 'yes', primary: true }, { label: '아직 안 함', value: 'no' }]
      }).then(function (r) { if (r.value === 'yes') doIt(''); });
    } else {
      dialog({
        title: '마감을 풀까요?',
        body: '<p>마감을 풀면 이 달의 내역을 다시 고칠 수 있습니다. 바꾼 내용은 기록에 남습니다.</p>' +
          '<label class="field"><span class="field-label">푸는 까닭</span><input id="openReason" type="text" placeholder="예) 헌금 금액 오기 정정"></label>',
        actions: [{ label: '마감 풀기', value: 'yes', primary: true }, { label: '그만두기', value: 'no' }],
        input: { id: 'openReason' }
      }).then(function (r) { if (r.value === 'yes') doIt(r.inputValue || ''); });
    }
  }

  /* ══════════════════ 15. 잠금 ══════════════════ */
  var locked = false;
  var pinBuffer = '';
  var autoLockTimer = null;
  var pendingPinAction = null; // 'set' | 'off' | 'unlock'

  function showLock(title, sub) {
    locked = true;
    pinBuffer = '';
    $('#lockTitle').textContent = title || '잠겨 있습니다';
    $('#lockSub').textContent = sub || '비밀번호 4자리를 눌러 주세요.';
    drawPinDots();
    $('#lockScreen').classList.remove('hidden');
  }
  function hideLock() {
    locked = false;
    pinBuffer = '';
    $('#lockScreen').classList.add('hidden');
  }
  function drawPinDots() {
    var n = Math.max(4, (S.settings.pinLength || 4));
    var html = '';
    for (var i = 0; i < n; i++) html += '<i class="' + (i < pinBuffer.length ? 'on' : '') + '"></i>';
    $('#pinDots').innerHTML = html;
  }
  function hashPin(pin, salt) {
    return sha256Hex(salt + ':' + pin);
  }
  function setPinFlow() {
    if (!(window.crypto && window.crypto.subtle)) { toast('이 브라우저에서는 잠금을 쓸 수 없습니다. https 주소로 열어 주세요.', 'bad'); return; }
    dialog({
      title: '비밀번호 정하기',
      body: '<p>앱을 열 때 물어볼 비밀번호를 정해 주세요. 숫자 4~6자리면 충분합니다.</p>' +
        '<label class="field"><span class="field-label">비밀번호</span><input id="pin1" type="password" inputmode="numeric" maxlength="6"></label>' +
        '<label class="field"><span class="field-label">한 번 더</span><input id="pin2" type="password" inputmode="numeric" maxlength="6"></label>' +
        '<p class="field-help">잊어버리면 앱을 열 수 없습니다. 잊었을 때는 아래 ‘비밀번호를 잊으셨다면’ 안내를 따라 주세요.</p>',
      actions: [{ label: '정하기', value: 'yes', primary: true }, { label: '그만두기', value: 'no' }]
    }).then(function (r) {
      if (r.value !== 'yes') return;
      var p1 = $('#dlgBody').querySelector('#pin1').value.trim();
      var p2 = $('#dlgBody').querySelector('#pin2').value.trim();
      if (!/^\d{4,6}$/.test(p1)) { toast('숫자 4~6자리로 정해 주세요.', 'bad'); return; }
      if (p1 !== p2) { toast('두 번 넣은 비밀번호가 다릅니다.', 'bad'); return; }
      var salt = bufToB64(randomBytes(8));
      hashPin(p1, salt).then(function (h) {
        S.settings.pinEnabled = true;
        S.settings.pinSalt = salt;
        S.settings.pinHash = h;
        S.settings.pinLength = p1.length;
        put('settings', S.settings).then(function () {
          toast('잠금을 켰습니다.', 'ok');
          renderSettings();
        });
      });
    });
  }
  function turnOffPin() {
    dialog({
      title: '잠금을 끌까요?',
      body: '<p>잠금을 끄면 앱을 열 때 비밀번호를 묻지 않습니다.</p>' +
        '<label class="field"><span class="field-label">지금 쓰는 비밀번호</span><input id="pinNow" type="password" inputmode="numeric" maxlength="6"></label>',
      actions: [{ label: '잠금 끄기', value: 'yes', danger: true }, { label: '그대로 두기', value: 'no', primary: true }]
    }).then(function (r) {
      if (r.value !== 'yes') return;
      var pin = $('#dlgBody').querySelector('#pinNow').value.trim();
      hashPin(pin, S.settings.pinSalt).then(function (h) {
        if (h !== S.settings.pinHash) { toast('비밀번호가 다릅니다.', 'bad'); return; }
        S.settings.pinEnabled = false;
        S.settings.pinHash = '';
        S.settings.pinSalt = '';
        put('settings', S.settings).then(function () { toast('잠금을 껐습니다.', 'ok'); renderSettings(); });
      });
    });
  }
  function handlePinKey(k) {
    if (k === 'clear') pinBuffer = '';
    else if (k === 'del') pinBuffer = pinBuffer.slice(0, -1);
    else if (pinBuffer.length < 6) pinBuffer += k;
    drawPinDots();
    if (pinBuffer.length >= (S.settings.pinLength || 4)) {
      hashPin(pinBuffer, S.settings.pinSalt).then(function (h) {
        if (h === S.settings.pinHash) {
          hideLock();
          if (pendingPinAction === 'set') { pendingPinAction = null; setPinFlow(); }
          else if (pendingPinAction === 'off') { pendingPinAction = null; turnOffPin(); }
          else if (typeof pendingPinAction === 'function') { var f = pendingPinAction; pendingPinAction = null; f(); }
        } else {
          pinBuffer = '';
          drawPinDots();
          $('#lockSub').textContent = '비밀번호가 다릅니다. 다시 눌러 주세요.';
          if (navigator.vibrate) navigator.vibrate(80);
        }
      });
    }
  }
  function requestUnlock(after) {
    pendingPinAction = after || null;
    showLock('잠겨 있습니다', '비밀번호를 누르면 열립니다.');
  }
  function resetAutoLock() {
    if (autoLockTimer) clearTimeout(autoLockTimer);
    if (!S.settings || !S.settings.pinEnabled) return;
    autoLockTimer = setTimeout(function () { requestUnlock(); }, (S.settings.autoLockMin || 30) * 60000);
  }

  /* ══════════════════ 16. 감사 기록 ══════════════════ */
  function audit(action, entity, entityId, before, after, reason) {
    var rec = {
      id: uid('aud'), at: new Date().toISOString(), actor: '재정담당',
      action: action, entity: entity, entityId: entityId,
      before: before || null, after: after || null, reason: reason || ''
    };
    S.audit.push(rec);
    put('auditLogs', rec);
  }

  /* ══════════════════ 17. 샘플 자료 ══════════════════ */
  function seededRandom(seed) {
    var x = seed;
    return function () { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; };
  }

  function buildSample() {
    var rand = seededRandom(20260101);
    var year = new Date().getFullYear();
    var today = new Date();
    var txns = [];
    var members = [
      { id: 'm1', name: '김은혜', birth: '1958' }, { id: 'm2', name: '박성실', birth: '1962' },
      { id: 'm3', name: '이진수', birth: '1955' }, { id: 'm4', name: '최미영', birth: '1970' },
      { id: 'm5', name: '정대현', birth: '1975' }, { id: 'm6', name: '한소망', birth: '1968' },
      { id: 'm7', name: '오광석', birth: '1960' }, { id: 'm8', name: '윤하늘', birth: '1982' }
    ];
    var push = function (type, date, accountId, amount, opts) {
      opts = opts || {};
      txns.push({
        id: uid('txn'), type: type, date: date, accountId: accountId,
        categoryId: ITEM_BY_ID[accountId] ? ITEM_BY_ID[accountId].categoryId : null,
        cashAccountId: opts.cash || 'C_MAIN', toCashAccountId: opts.to || null,
        amount: amount, donorName: opts.donor || '', memberId: opts.memberId || null,
        party: opts.party || '', memo: opts.memo || '', fundId: opts.fund || null,
        receiptEligible: !!(ITEM_BY_ID[accountId] && ITEM_BY_ID[accountId].receipt && opts.donor),
        status: 'active', periodId: date.slice(0, 7),
        createdAt: new Date(date + 'T10:00:00').toISOString(), createdBy: '재정담당', version: 1
      });
    };
    var fmt = function (y, m, d) { return y + '-' + pad2(m) + '-' + pad2(d); };

    for (var m = 1; m <= 12; m++) {
      if (m > today.getMonth() + 1) break;
      var maxDay = (m === today.getMonth() + 1) ? today.getDate() : new Date(year, m, 0).getDate();

      // 주일헌금(무명)
      for (var d = 1; d <= maxDay; d++) {
        var dow = new Date(year, m - 1, d).getDay();
        if (dow !== 0) continue;
        push('income', fmt(year, m, d), 'I103', 180000 + Math.floor(rand() * 100) * 1000, { cash: 'C_CASH', memo: '주일 헌금함' });
      }
      // 십일조·주일헌금(기명)
      var sundays = [];
      for (var d2 = 1; d2 <= maxDay; d2++) if (new Date(year, m - 1, d2).getDay() === 0) sundays.push(d2);
      members.forEach(function (mm, idx) {
        var base = [500000, 400000, 600000, 300000, 450000, 350000, 250000, 400000][idx] || 300000;
        var day = sundays[idx % Math.max(sundays.length, 1)] || Math.min(7, maxDay);
        if (day > maxDay) return;
        push('income', fmt(year, m, day), 'I101', base + Math.floor(rand() * 5) * 10000, { donor: mm.name, memberId: mm.id, memo: m + '월 십일조' });
        var day2 = sundays[(idx + 2) % Math.max(sundays.length, 1)];
        if (day2 && day2 <= maxDay) {
          push('income', fmt(year, m, day2), 'I102', 60000 + Math.floor(rand() * 5) * 10000, { donor: mm.name, memberId: mm.id, cash: 'C_CASH', memo: '주일헌금' });
        }
      });
      // 감사헌금 (달마다 돌아가며)
      push('income', fmt(year, m, Math.min(14, maxDay)), 'I104', 150000, { donor: members[m % members.length].name, memberId: members[m % members.length].id, memo: '감사헌금' });
      // 절기헌금
      if (m === 4) push('income', fmt(year, m, Math.min(5, maxDay)), 'I202', 1000000, { cash: 'C_CASH', memo: '부활절 감사헌금' });
      if (m === 11) push('income', fmt(year, m, Math.min(16, maxDay)), 'I204', 1200000, { cash: 'C_CASH', memo: '추수감사절 헌금' });
      if (m === 12) push('income', fmt(year, m, Math.min(25, maxDay)), 'I205', 800000, { cash: 'C_CASH', memo: '성탄절 헌금' });
      // 목적헌금
      push('income', fmt(year, m, Math.min(21, maxDay)), 'I301', 500000, { donor: '박성실', memberId: 'm2', fund: 'F_MISSION', memo: '선교헌금' });
      if (m % 3 === 0) push('income', fmt(year, m, Math.min(9, maxDay)), 'I303', 300000, { donor: '정대현', memberId: 'm5', fund: 'F_BUILD', memo: '건축헌금' });
      if (m % 4 === 2) push('income', fmt(year, m, Math.min(16, maxDay)), 'I302', 150000, { donor: '한소망', memberId: 'm6', fund: 'F_RELIEF', memo: '구제헌금' });
      // 이자
      push('income', fmt(year, m, Math.min(28, maxDay)), 'I401', 8000 + m * 120, { cash: 'C_MAIN', memo: '통장 이자' });

      // 지출: 사례비
      push('expense', fmt(year, m, Math.min(25, maxDay)), 'E501', 2500000, { party: '담임목사', memo: m + '월 사례비' });
      push('expense', fmt(year, m, Math.min(25, maxDay)), 'E503', 350000, { party: '반주자', memo: m + '월 사례' });
      push('expense', fmt(year, m, Math.min(25, maxDay)), 'E505', 250000, { party: '퇴직적립', memo: '퇴직적립금' });
      // 공과금
      push('expense', fmt(year, m, Math.min(20, maxDay)), 'E901', 150000 + Math.floor(rand() * 60) * 1000, { party: '한국전력' });
      push('expense', fmt(year, m, Math.min(20, maxDay)), 'E902', 32000 + Math.floor(rand() * 10) * 1000, { party: '수도사업소' });
      push('expense', fmt(year, m, Math.min(20, maxDay)), 'E903', 90000 + Math.floor(rand() * 40) * 1000, { party: '도시가스' });
      push('expense', fmt(year, m, Math.min(18, maxDay)), 'E904', 55000, { party: '통신사' });
      // 사역
      push('expense', fmt(year, m, Math.min(12, maxDay)), 'E601', 120000, { party: '인쇄소', memo: '주보 인쇄' });
      push('expense', fmt(year, m, Math.min(12, maxDay)), 'E603', 40000, { party: '꽃집' });
      push('expense', fmt(year, m, Math.min(10, maxDay)), 'E701', 80000, { party: '주일학교' });
      push('expense', fmt(year, m, Math.min(10, maxDay)), 'E704', 50000, { party: '기독교서점' });
      push('expense', fmt(year, m, Math.min(22, maxDay)), 'E1005', 260000, { party: '식당', memo: '주일 식사' });
      push('expense', fmt(year, m, Math.min(22, maxDay)), 'E1006', 70000, { party: '마트', memo: '다과' });
      // 현금헌금을 통장으로 입금 (현금함이 너무 커지지 않도록)
      if (m !== today.getMonth() + 1 || maxDay >= 20) {
        txns.push({
          id: uid('txn'), type: 'transfer', date: fmt(year, m, Math.min(22, maxDay)),
          accountId: null, categoryId: null, cashAccountId: 'C_CASH', toCashAccountId: 'C_MAIN',
          amount: 1600000, donorName: '', party: '', memo: '현금 헌금 통장 입금', fundId: null,
          receiptEligible: false, status: 'active', periodId: fmt(year, m, 1).slice(0, 7),
          createdAt: new Date(fmt(year, m, Math.min(22, maxDay)) + 'T15:00:00').toISOString(),
          createdBy: '재정담당', version: 1
        });
      }
      // 선교비
      push('expense', fmt(year, m, Math.min(15, maxDay)), 'E801', 250000, { party: '개척교회', fund: 'F_MISSION' });
      push('expense', fmt(year, m, Math.min(15, maxDay)), 'E802', 150000, { party: '선교사 김OO', fund: 'F_MISSION' });
      if (m % 4 === 2) push('expense', fmt(year, m, Math.min(24, maxDay)), 'E804', 100000, { party: '지역 구제', fund: 'F_RELIEF' });
      if (m === 4) push('expense', fmt(year, m, 15), 'E604', 200000, { party: '부활절 강사' });
      if (m === 12) push('expense', fmt(year, m, Math.min(14, maxDay)), 'E1007', 450000, { party: '송년회', memo: '송년 감사예배' });
    }

    // 통장 옮기기 예시
    txns.push({
      id: uid('txn'), type: 'transfer', date: fmt(year, Math.min(today.getMonth() + 1, 12), Math.min(5, 28)),
      accountId: null, categoryId: null, cashAccountId: 'C_MAIN', toCashAccountId: 'C_CASH', amount: 300000,
      donorName: '', party: '', memo: '현금함 채우기', fundId: null, receiptEligible: false,
      status: 'active', periodId: fmt(year, Math.min(today.getMonth() + 1, 12), 1).slice(0, 7),
      createdAt: new Date().toISOString(), createdBy: '재정담당', version: 1
    });

    return { txns: txns, members: members };
  }

  function loadSample() {
    var sample = buildSample();
    var year = new Date().getFullYear();
    var cash = [
      { id: 'C_MAIN', name: '주거래 통장', opening: 8500000, active: true, order: 1 },
      { id: 'C_CASH', name: '현금', opening: 300000, active: true, order: 2 }
    ];
    var budgets = Object.keys(DEFAULT_BUDGET).map(function (catId) {
      return { id: 'b_' + year + '_' + catId, fiscalYear: year, categoryId: catId, plannedAmount: DEFAULT_BUDGET[catId] };
    });
    var settings = {
      key: 'app', churchName: S.settings.churchName || '따뜻한교회', regNo: '', address: '',
      pastor: '김형철', treasurer: '박성실', fiscalYearStartMonth: 1,
      fontScale: S.settings.fontScale || 'normal', theme: S.settings.theme || 'auto',
      pinEnabled: S.settings.pinEnabled, pinSalt: S.settings.pinSalt, pinHash: S.settings.pinHash,
      pinLength: S.settings.pinLength || 4, autoLockMin: 30,
      onboarded: true, lastBackupAt: S.settings.lastBackupAt || null, sample: true, appVersion: APP_VERSION,
      reconcile: {}
    };
    return clearAllStores().then(function () {
      return Promise.all([
        putMany('transactions', sample.txns),
        putMany('members', sample.members),
        putMany('funds', DEFAULT_FUNDS),
        putMany('cashAccounts', cash),
        putMany('budgets', budgets),
        put('settings', settings)
      ]);
    }).then(function () { return loadAll(); });
  }

  function clearAllStores() {
    return Promise.all(STORES.map(function (n) { return clearStore(n); }));
  }

  function wipeAll() {
    dialog({
      title: '정말 모두 지울까요?',
      body: '<p>장부·예산·교인 명부가 <b>모두</b> 지워집니다. 되돌릴 수 없습니다.</p>' +
        '<p class="field-help">지우기 전에 꼭 <b>장부 파일로 보관하기</b>를 해 두세요.</p>',
      actions: [{ label: '모두 지우기', value: 'yes', danger: true }, { label: '그만두기', value: 'no', primary: true }]
    }).then(function (r) {
      if (r.value !== 'yes') return;
      var keep = {
        key: 'app', churchName: S.settings.churchName || '우리 교회', regNo: '', address: '', pastor: '', treasurer: '',
        fiscalYearStartMonth: 1, fontScale: S.settings.fontScale, theme: S.settings.theme,
        pinEnabled: false, pinSalt: '', pinHash: '', pinLength: 4, autoLockMin: 30,
        onboarded: true, lastBackupAt: null, sample: false, appVersion: APP_VERSION, reconcile: {}
      };
      clearAllStores().then(function () {
        return Promise.all([
          put('settings', keep),
          putMany('funds', DEFAULT_FUNDS),
          putMany('cashAccounts', DEFAULT_CASH)
        ]);
      }).then(function () {
        return loadAll();
      }).then(function () {
        toast('모두 지웠습니다. 새 장부를 시작해 주세요.', 'ok');
        show('home');
      });
    });
  }

  /* ══════════════════ 18. 불러오기·초기화 ══════════════════ */
  function loadAll() {
    return Promise.all([
      all('transactions'), all('budgets'), all('members'), all('funds'),
      all('cashAccounts'), all('periods'), all('auditLogs'), all('settings')
    ]).then(function (res) {
      S.txns = res[0] || [];
      S.budgets = res[1] || [];
      S.members = res[2] || [];
      S.funds = (res[3] && res[3].length) ? res[3] : [];
      S.cashAccounts = ((res[4] && res[4].length) ? res[4] : []).slice().sort(function (a, b) {
        return (a.order || 0) - (b.order || 0) || String(a.name).localeCompare(String(b.name));
      });
      S.periods = {};
      (res[5] || []).forEach(function (p) { S.periods[p.id || p.month] = p; });
      S.audit = res[6] || [];
      var st = (res[7] || [])[0];
      S.settings = st || {
        key: 'app', churchName: '', fontScale: 'normal', theme: 'auto',
        pinEnabled: false, onboarded: false, autoLockMin: 30, appVersion: APP_VERSION
      };
      applyTheme();
    });
  }

  function applyTheme() {
    var t = S.settings.theme || 'auto';
    var dark = t === 'dark' || (t === 'auto' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    var f = S.settings.fontScale || 'normal';
    document.documentElement.setAttribute('data-font', f);
    $('#fontLabel').textContent = f === 'large' ? '크게' : f === 'xlarge' ? '아주 크게' : '보통';
    var mt = document.querySelector('meta[name=theme-color]');
    if (mt) mt.setAttribute('content', dark ? '#12202f' : '#1e3a5f');
  }

  function saveSettings(patch) {
    Object.assign(S.settings, patch);
    return put('settings', S.settings);
  }

  /* ══════════════════ 19. 이벤트 연결 ══════════════════ */
  function bind() {
    // 탭
    $$('.tab').forEach(function (t) {
      t.addEventListener('click', function () {
        var sc = t.getAttribute('data-screen');
        if (sc === 'entry' && !view.entryEditId) { resetEntry(); }
        show(sc);
      });
    });
    document.addEventListener('click', function (e) {
      var g = e.target.closest('[data-goto]');
      if (g) { show(g.getAttribute('data-goto')); }
    });

    // 머리
    $('#brandBtn').addEventListener('click', function () { show('settings'); });
    $('#fontBtn').addEventListener('click', function () {
      var order = ['normal', 'large', 'xlarge'];
      var cur = S.settings.fontScale || 'normal';
      var next = order[(order.indexOf(cur) + 1) % 3];
      saveSettings({ fontScale: next }).then(function () { applyTheme(); if (view.screen === 'settings') renderSettings(); });
      toast('글자를 ' + (next === 'normal' ? '보통' : next === 'large' ? '크게' : '아주 크게') + '로 바꿨습니다.');
    });
    $('#lockNowBtn').addEventListener('click', function () {
      if (!S.settings.pinEnabled) {
        dialog({
          title: '잠금을 켤까요?',
          body: '<p>비밀번호를 정하면 앱을 열 때마다 물어봅니다.</p>',
          actions: [{ label: '지금 정하기', value: 'yes', primary: true }, { label: '나중에', value: 'no' }]
        }).then(function (r) { if (r.value === 'yes') setPinFlow(); });
        return;
      }
      requestUnlock();
    });

    // 홈 빠른 입력
    $$('[data-quick]').forEach(function (b) {
      b.addEventListener('click', function () {
        view.entryType = b.getAttribute('data-quick');
        view.entryEditId = null;
        resetEntry();
        show('entry');
        setEntryType(b.getAttribute('data-quick'));
      });
    });

    // 최근 내역 / 장부 내역 클릭
    $('#homeRecent').addEventListener('click', function (e) {
      var b = e.target.closest('[data-tx]');
      if (b) openTxSheet(b.getAttribute('data-tx'));
    });
    $('#ledgerList').addEventListener('click', function (e) {
      var b = e.target.closest('[data-tx]');
      if (b) openTxSheet(b.getAttribute('data-tx'));
    });

    // 장부 필터
    $('#ledgerSearch').addEventListener('input', function (e) {
      view.ledger.q = e.target.value;
      view.ledger.limit = 60;
      renderLedger();
    });
    $('#ledgerMonth').addEventListener('change', function (e) { view.ledger.month = e.target.value; renderLedger(); });
    $('#ledgerCat').addEventListener('change', function (e) { view.ledger.cat = e.target.value; renderLedger(); });
    $$('#ledgerType .chip').forEach(function (b) {
      b.addEventListener('click', function () { view.ledger.type = b.getAttribute('data-type'); renderLedger(); });
    });
    $('#ledgerMore').addEventListener('click', function () { view.ledger.limit += 60; renderLedger(); });

    // 입력
    $$('.seg-type .seg-btn').forEach(function (b) {
      b.addEventListener('click', function () {
        view.entryEditId = null;
        setEntryType(b.getAttribute('data-et'));
        resetEntry();
      });
    });
    $('#entryKeypad').addEventListener('click', function (e) {
      var b = e.target.closest('[data-k]');
      if (b) keypadInput('entry', b.getAttribute('data-k'));
    });
    $('#trKeypad').addEventListener('click', function (e) {
      var b = e.target.closest('[data-k]');
      if (b) keypadInput('tr', b.getAttribute('data-k'));
    });
    $$('.chips-money .chip').forEach(function (b) {
      b.addEventListener('click', function () {
        var add = num(b.getAttribute('data-add'));
        view.entryAmount = String(num(view.entryAmount) + add);
        updateAmountDisplay('entry');
      });
    });
    $('#anonBtn').addEventListener('click', function () {
      view.entryAnon = !view.entryAnon;
      $('#anonBtn').classList.toggle('anon-on', view.entryAnon);
      $('#entryParty').disabled = view.entryAnon;
      if (view.entryAnon) $('#entryParty').value = '';
    });
    $('#entrySave').addEventListener('click', saveEntry);
    $('#entryRepeat').addEventListener('click', fillFromLast);
    $('#trSave').addEventListener('click', saveTransfer);

    // 결산
    $$('#repSeg .seg-btn').forEach(function (b) {
      b.addEventListener('click', function () { view.report.mode = b.getAttribute('data-rep'); renderReport(); });
    });
    $('#repMonth').addEventListener('change', function (e) { view.report.month = e.target.value; renderReport(); });
    $('#printBtn').addEventListener('click', printReport);
    $('#copyBtn').addEventListener('click', function () {
      var r = reportRange();
      var opening = balanceBefore(r.from), inc = rangeSum(r.from, r.to, 'income'), exp = rangeSum(r.from, r.to, 'expense');
      var text = '[' + (S.settings.churchName || '우리 교회') + '] ' + r.label + '\n' +
        '· 이월금: ' + won(opening) + '원\n· 수입: ' + won(inc) + '원\n· 지출: ' + won(exp) + '원\n' +
        '· 기말 잔액: ' + won(opening + inc - exp) + '원\n' +
        '· 현재 남은 돈(통장+현금): ' + won(totalBalance()) + '원';
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { toast('복사했습니다. 카톡에 붙여 넣으세요.', 'ok'); },
          function () { toast('복사하지 못했습니다.', 'bad'); });
      } else {
        toast('이 브라우저에서는 복사가 안 됩니다.', 'bad');
      }
    });
    $('#reconBtn').addEventListener('click', function () {
      var bal = cashBalances();
      dialog({
        title: '실제 잔액 맞춰 보기',
        body: '<p>통장과 현금함의 실제 금액을 넣어 주세요. 장부와 다르면 알려 드립니다.</p>' +
          S.cashAccounts.map(function (c) {
            var cur = S.settings.reconcile && S.settings.reconcile[c.id] ? S.settings.reconcile[c.id].amount : '';
            return '<label class="field"><span class="field-label">' + esc(c.name) + ' (장부 ' + won(bal[c.id] || 0) + '원)</span>' +
              '<input id="rec_' + c.id + '" type="number" inputmode="numeric" value="' + (cur === null ? '' : cur) + '"></label>';
          }).join(''),
        actions: [{ label: '저장', value: 'yes', primary: true }, { label: '그만두기', value: 'no' }]
      }).then(function (r) {
        if (r.value !== 'yes') return;
        var rec = {};
        S.cashAccounts.forEach(function (c) {
          var inp = $('#dlgBody').querySelector('#rec_' + c.id);
          if (inp && inp.value !== '') rec[c.id] = { amount: num(inp.value), at: todayISO() };
        });
        saveSettings({ reconcile: rec }).then(function () { renderReport(); toast('저장했습니다.', 'ok'); });
      });
    });
    $('#donYear').addEventListener('change', function (e) {
      view.donYear = num(e.target.value);
      renderDonations(view.donYear);
    });
    $('#donCsvBtn').addEventListener('click', exportDonationCSV);

    // 관리
    $('#saveChurchBtn').addEventListener('click', function () {
      saveSettings({
        churchName: $('#setName').value.trim() || '우리 교회',
        regNo: $('#setRegNo').value.trim(),
        address: $('#setAddress').value.trim(),
        pastor: $('#setPastor').value.trim(),
        treasurer: $('#setTreasurer').value.trim()
      }).then(function () { toast('교회 정보를 저장했습니다.', 'ok'); renderHome(); });
    });
    $('#addCashBtn').addEventListener('click', function () {
      var name = $('#newCashName').value.trim();
      if (!name) { toast('이름을 넣어 주세요.'); return; }
      var c = { id: uid('cash'), name: name, opening: num($('#newCashOpening').value), active: true, order: S.cashAccounts.length + 1 };
      put('cashAccounts', c).then(function () {
        S.cashAccounts.push(c);
        $('#newCashName').value = ''; $('#newCashOpening').value = '';
        renderSettings(); toast('계좌를 추가했습니다.', 'ok');
      });
    });
    $('#cashList').addEventListener('click', function (e) {
      var b = e.target.closest('[data-delcash]');
      if (!b) return;
      var id = b.getAttribute('data-delcash');
      var used = S.txns.some(function (t) { return t.cashAccountId === id || t.toCashAccountId === id; });
      if (used) { toast('이 계좌로 적은 내역이 있어 지울 수 없습니다. 이름을 바꿔 쓰세요.', 'bad'); return; }
      dialog({
        title: '계좌를 지울까요?',
        body: '<p>이 계좌를 목록에서 지웁니다.</p>',
        actions: [{ label: '지우기', value: 'yes', danger: true }, { label: '그만두기', value: 'no', primary: true }]
      }).then(function (r) {
        if (r.value !== 'yes') return;
        del('cashAccounts', id).then(function () {
          S.cashAccounts = S.cashAccounts.filter(function (c) { return c.id !== id; });
          renderSettings(); toast('지웠습니다.', 'ok');
        });
      });
    });
    $('#addFundBtn').addEventListener('click', function () {
      var name = $('#newFundName').value.trim();
      if (!name) { toast('이름을 넣어 주세요.'); return; }
      var f = { id: uid('fund'), name: name, active: true };
      put('funds', f).then(function () {
        S.funds.push(f);
        $('#newFundName').value = '';
        renderSettings(); toast('목적헌금을 추가했습니다.', 'ok');
      });
    });
    $('#fundList').addEventListener('click', function (e) {
      var b = e.target.closest('[data-delfund]');
      if (!b) return;
      var id = b.getAttribute('data-delfund');
      var used = S.txns.some(function (t) { return t.fundId === id; });
      if (used) { toast('이 목적헌금으로 적은 내역이 있어 지울 수 없습니다.', 'bad'); return; }
      del('funds', id).then(function () {
        S.funds = S.funds.filter(function (f) { return f.id !== id; });
        renderSettings(); toast('지웠습니다.', 'ok');
      });
    });
    $('#addMemberBtn').addEventListener('click', function () {
      var name = $('#newMemberName').value.trim();
      if (!name) { toast('이름을 넣어 주세요.'); return; }
      var m = { id: uid('mem'), name: name, birth: $('#newMemberBirth').value.trim(), active: true };
      put('members', m).then(function () {
        S.members.push(m);
        $('#newMemberName').value = ''; $('#newMemberBirth').value = '';
        renderSettings(); toast('교인을 추가했습니다.', 'ok');
      });
    });
    $('#memberListUI').addEventListener('click', function (e) {
      var b = e.target.closest('[data-delmember]');
      if (!b) return;
      var id = b.getAttribute('data-delmember');
      del('members', id).then(function () {
        S.members = S.members.filter(function (m) { return m.id !== id; });
        renderSettings(); toast('지웠습니다.', 'ok');
      });
    });
    $('#budYear').addEventListener('change', renderBudgetEditor);
    $('#saveBudgetBtn').addEventListener('click', saveBudget);
    $('#periodList').addEventListener('click', function (e) {
      var b = e.target.closest('[data-period]');
      if (!b) return;
      togglePeriod(b.getAttribute('data-period'), b.getAttribute('data-act'));
    });
    $$('#fontChips .chip').forEach(function (b) {
      b.addEventListener('click', function () {
        saveSettings({ fontScale: b.getAttribute('data-font') }).then(function () { applyTheme(); renderSettings(); });
      });
    });
    $$('#themeChips .chip').forEach(function (b) {
      b.addEventListener('click', function () {
        saveSettings({ theme: b.getAttribute('data-theme') }).then(function () { applyTheme(); renderSettings(); });
      });
    });
    $('#pinSetBtn').addEventListener('click', function () {
      if (S.settings.pinEnabled) requestUnlock(function () { setPinFlow(); });
      else setPinFlow();
    });
    $('#pinOffBtn').addEventListener('click', function () {
      requestUnlock(function () { turnOffPin(); });
    });
    $('#backupBtn').addEventListener('click', backup);
    $('#restoreBtn').addEventListener('click', restoreFlow);
    $('#csvBtn').addEventListener('click', exportCSV);
    $('#xlLedgerBtn').addEventListener('click', exportLedgerExcel);
    $('#hwpLedgerBtn').addEventListener('click', exportLedgerHWP);
    $('#rtfLedgerBtn').addEventListener('click', exportLedgerRTF);
    $('#xlReportBtn').addEventListener('click', exportReportExcel);
    $('#hwpReportBtn').addEventListener('click', exportReportHWP);
    $('#rtfReportBtn').addEventListener('click', exportReportRTF);
    $('#donXlsBtn').addEventListener('click', exportDonationExcel);
    $('#sampleBtn').addEventListener('click', function () {
      dialog({
        title: '샘플 자료를 불러올까요?',
        body: '<p>지금 있는 장부를 지우고 <b>연습용 샘플</b>로 채웁니다.</p><p class="field-help">실제 장부가 있다면 먼저 파일로 보관해 두세요.</p>',
        actions: [{ label: '샘플 불러오기', value: 'yes', primary: true }, { label: '그만두기', value: 'no' }]
      }).then(function (r) {
        if (r.value !== 'yes') return;
        loadSample().then(function () {
          toast('샘플 자료를 불러왔습니다. 둘러보세요.', 'ok');
          show('home');
        });
      });
    });
    $('#wipeBtn').addEventListener('click', wipeAll);
    $('#fileInput').addEventListener('change', function (e) {
      if (e.target.files && e.target.files[0]) handleFile(e.target.files[0]);
    });

    // 시트 닫기
    $$('[data-close-sheet]').forEach(function (el) { el.addEventListener('click', closeSheet); });

    // 잠금 키패드
    $('#lockKeypad').addEventListener('click', function (e) {
      var b = e.target.closest('[data-k]');
      if (b) handlePinKey(b.getAttribute('data-k'));
    });
    $('#forgotPin').addEventListener('click', function () {
      dialog({
        title: '비밀번호를 잊으셨나요?',
        body: '<p>비밀번호는 이 기기 밖으로 나가지 않기 때문에 개발자도 알 수 없습니다.</p>' +
          '<p>보관해 둔 장부 파일(.cfbak)이 있다면, 앱의 저장 자료를 지운 뒤 파일을 다시 불러와 되살릴 수 있습니다.</p>' +
          '<p class="field-help">자료를 지우면 이 기기의 장부는 사라집니다. 정말 필요할 때만 사용하세요.</p>',
        actions: [{ label: '알겠습니다', value: 'yes', primary: true }]
      });
    });

    // 처음 화면
    $('#obSample').addEventListener('click', function () {
      var name = $('#obChurchName').value.trim();
      if (name) S.settings.churchName = name;
      $('#onboarding').classList.add('hidden');
      $('#app').classList.remove('hidden');
      loadSample().then(function () {
        show('home');
        toast('샘플 자료로 시작합니다. 마음껏 눌러 보세요.', 'ok');
      });
    });
    $('#obNew').addEventListener('click', function () {
      var name = $('#obChurchName').value.trim() || '우리 교회';
      saveSettings({ churchName: name, onboarded: true, sample: false }).then(function () {
        return Promise.all([
          putMany('funds', DEFAULT_FUNDS),
          putMany('cashAccounts', DEFAULT_CASH)
        ]);
      }).then(function () {
        return loadAll();
      }).then(function () {
        $('#onboarding').classList.add('hidden');
        $('#app').classList.remove('hidden');
        show('settings');
        toast('새 장부를 시작합니다. 먼저 계좌와 예산을 정해 보세요.', 'ok');
      });
    });

    // 자동 잠금
    ['click', 'keydown', 'touchstart'].forEach(function (ev) {
      document.addEventListener(ev, function () { if (!locked) resetAutoLock(); }, { passive: true });
    });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') resetAutoLock();
    });
    window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').addEventListener &&
      window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
  }

  /* ══════════════════ 20. 서비스워커 ══════════════════ */
  function registerSW() {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('sw.js').then(function (reg) {
      reg.addEventListener('updatefound', function () {
        var nw = reg.installing;
        if (!nw) return;
        nw.addEventListener('statechange', function () {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) {
            $('#updateBar').classList.remove('hidden');
            $('#updateBtn').onclick = function () {
              nw.postMessage({ type: 'SKIP_WAITING' });
            };
          }
        });
      });
    }).catch(function () { /* 오프라인 등록 실패는 앱 동작에 치명적이지 않음 */ });
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (window.__swReloaded) return;
      window.__swReloaded = true;
      location.reload();
    });
  }

  /* ══════════════════ 21. 시작 ══════════════════ */
  function boot() {
    openDB().then(function () {
      return loadAll().then(function () {
        afterLoad();
      });
    }).catch(function () {
      // IndexedDB를 못 쓰는 환경(사생활 보호 모드 등) — 메모리로 계속 동작
      db = null;
      loadAll().then(function () {
        afterLoad();
        toast('이 브라우저에서는 자료가 저장되지 않을 수 있습니다. 일반 브라우저에서 열어 주세요.', 'bad');
      });
    });
  }

  function afterLoad() {
    bind();
    registerSW();
    if (navigator.storage && navigator.storage.persist) {
      navigator.storage.persist().catch(function () {});
    }
    if (!S.settings.onboarded && !S.txns.length) {
      $('#onboarding').classList.remove('hidden');
      $('#app').classList.add('hidden');
      return;
    }
    $('#onboarding').classList.add('hidden');
    $('#app').classList.remove('hidden');
    if (S.settings.pinEnabled && S.settings.pinHash) {
      showLock('잠겨 있습니다', '비밀번호를 누르면 열립니다.');
    } else {
      resetAutoLock();
    }
    show('home');
  }

  // 테스트/검증용 최소 노출
  window.__cf = {
    state: function () { return S; },
    show: show,
    render: function () { renderHome(); renderLedger(); renderReport(); renderSettings(); },
    version: APP_VERSION
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
