/* WhaleVocab — 间隔重复背单词（学习/卡片/选择/拼写 + 生词本 + 词表 + 错题） */
(function () {
  'use strict';

  var LS = 'whale_vocab_v2';
  var DAY = 86400000;

  // ---------- 状态 ----------
  var S = load();
  function load() {
    try {
      var raw = localStorage.getItem(LS) || localStorage.getItem('whale_vocab_v1');
      if (raw) {
        var d = JSON.parse(raw);
        d.fav = d.fav || {};
        d.settings = d.settings || {};
        if (d.settings.accent == null) d.settings.accent = 'us';
        if (d.settings.autoSpeak == null) d.settings.autoSpeak = true;
        return d;
      }
    } catch (e) {}
    return { settings: { dailyNew: 10, mode: 'learn', accent: 'us', autoSpeak: true }, words: {}, fav: {}, stats: { days: {}, streak: 0, last: null, reviews: 0, correct: 0 } };
  }
  function save() { try { localStorage.setItem(LS, JSON.stringify(S)); } catch (e) { toast('本地存储已满'); } }

  function item(w) {
    if (!S.words[w]) S.words[w] = { ease: 2.5, interval: 0, reps: 0, due: 0, lapses: 0, seen: 0, correct: 0, wrong: 0 };
    return S.words[w];
  }
  function dayKey(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function shuffle(a) { a = a.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }

  // 状态判定
  function isNew(w) { var it = S.words[w]; return !it || (it.seen || 0) === 0; }
  function isMastered(w) { var it = S.words[w]; return !!it && (it.interval || 0) >= 21; }
  function isLearning(w) { var it = S.words[w]; return !!it && (it.seen || 0) > 0 && (it.interval || 0) < 21; }
  function isFav(w) { return !!S.fav[w]; }
  function isHard(w) { var it = S.words[w]; return !!it && ((it.lapses || 0) >= 2 || (it.wrong || 0) >= 2); }
  function phoneOf(w) { return (S.settings.accent === 'uk' && w.pu) ? w.pu : (w.p || w.pu || ''); }

  // ---------- 队列 ----------
  function dueWords() {
    var now = Date.now(), out = [];
    WORDS.forEach(function (w) {
      var it = S.words[w.w];
      if (it && it.seen > 0 && it.due && it.due <= now) out.push(w.w);
    });
    return out.sort(function (a, b) { return S.words[a].due - S.words[b].due; });
  }
  function newWords() {
    var out = [];
    WORDS.forEach(function (w) { if (isNew(w.w)) out.push(w.w); });
    return out;
  }
  function favWords() {
    var out = [];
    WORDS.forEach(function (w) { if (isFav(w.w)) out.push(w.w); });
    return out;
  }
  function hardWords() {
    var out = [];
    WORDS.forEach(function (w) { if (isHard(w.w)) out.push(w.w); });
    return out;
  }
  function buildQueue() {
    return dueWords().concat(newWords().slice(0, S.settings.dailyNew));
  }

  // ---------- SM-2 ----------
  function schedule(w, q) {
    var it = item(w);
    it.seen = (it.seen || 0) + 1;
    if (q === 0) {
      it.reps = 0; it.lapses++; it.interval = 0;
      it.ease = Math.max(1.3, it.ease - 0.2);
      it.due = Date.now() + 10 * 60000;
      it.wrong++;
    } else {
      it.reps++;
      if (q === 1) { it.interval = Math.max(1, Math.round((it.interval || 1) * 1.2)); it.ease = Math.max(1.3, it.ease - 0.15); it.wrong++; }
      else if (q === 2) { it.interval = it.reps === 1 ? 1 : it.reps === 2 ? 3 : Math.round((it.interval || 1) * it.ease); it.correct++; }
      else { it.interval = it.reps === 1 ? 3 : it.reps === 2 ? 6 : Math.round((it.interval || 1) * it.ease * 1.3); it.ease = Math.min(3.2, it.ease + 0.15); it.correct++; }
      it.due = Date.now() + it.interval * DAY;
    }
    save();
  }
  function scheduleLearn(w) {
    var it = item(w);
    if ((it.seen || 0) === 0) { it.seen = 1; it.reps = 1; it.interval = 1; it.due = Date.now() + DAY; save(); }
  }
  function touchStats(ok) {
    var st = S.stats, today = dayKey();
    st.reviews = (st.reviews || 0) + 1;
    if (ok) st.correct = (st.correct || 0) + 1;
    st.days = st.days || {};
    st.days[today] = (st.days[today] || 0) + 1;
    if (st.last !== today) {
      var y = new Date(); y.setDate(y.getDate() - 1);
      st.streak = (st.last === dayKey(y)) ? (st.streak || 0) + 1 : 1;
      st.last = today;
    }
    save();
  }

  // ---------- 发音 ----------
  function speak(text) {
    if (!('speechSynthesis' in window)) return toast('此浏览器不支持发音');
    try {
      window.speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-US'; u.rate = 0.9;
      window.speechSynthesis.speak(u);
    } catch (e) {}
  }

  // ---------- 会话 ----------
  var session = null;
  var lastSpoken = null;
  var deferredPrompt = null;
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferredPrompt = e;
    var b = document.getElementById('installBtn');
    if (b) b.style.display = 'block';
  });
  function autoSay(word) {
    if (!S.settings.autoSpeak) return;
    if (lastSpoken === word) return;
    lastSpoken = word;
    speak(word);
  }

  function startSession(mode) {
    var m = mode || S.settings.mode;
    var q = (m === 'fav') ? favWords() : (m === 'hard') ? hardWords() : buildQueue();
    var emptyMsg = (m === 'fav') ? '生词本还是空的，先给单词点 ☆ 吧' : (m === 'hard') ? '还没有难词，先学几组吧' : '今天的任务完成啦，明天再来～';
    if (!q.length) { toast(emptyMsg); return; }
    startWithQueue(q, (m === 'fav' || m === 'hard') ? 'card' : m);
  }
  function startWithQueue(q, m) {
    session = { queue: q, idx: 0, mode: m, stage: m, correct: 0, answered: 0, wrong: [], flipped: false, picked: null, options: null, optionsFor: null };
    if ((m === 'quiz' || m === 'spell') && isNew(q[0])) session.stage = 'learn';
    render();
  }
  function currentWord() {
    if (!session || session.idx >= session.queue.length) return null;
    var w = session.queue[session.idx];
    return WORDS.find(function (x) { return x.w === w; });
  }
  function rate(q) {
    var it = currentWord(); if (!it) return;
    var ok = q >= 2;
    if (!ok) session.wrong.push(it.w);
    schedule(it.w, q);
    touchStats(ok);
    session.answered++; if (ok) session.correct++;
    session.idx++; session.flipped = false; session.picked = null;
    if (session.idx >= session.queue.length) return renderDone();
    if ((session.mode === 'quiz' || session.mode === 'spell') && isNew(session.queue[session.idx])) session.stage = 'learn';
    else session.stage = session.mode;
    render();
  }
  function toggleFav(w) {
    if (S.fav[w]) delete S.fav[w]; else S.fav[w] = 1;
    save();
    return isFav(w);
  }

  // ---------- 视图 ----------
  var view = document.getElementById('view');
  var hdrSub = document.getElementById('hdrSub');
  function header(t) { hdrSub.textContent = t || ''; }

  function render() {
    if (!session) return renderHome();
    if (session.idx >= session.queue.length) return renderDone();
    if (session.mode === 'learn') { setHint('空格 / Enter 下一个 · S 跳过 · F 收藏'); return renderLearn(); }
    if (session.stage === 'learn') { setHint('空格 开始作答 · F 收藏'); return renderLearn(); }
    if (session.mode === 'quiz') { setHint('按 1-4 选择答案 · ? 帮助'); return renderQuiz(); }
    if (session.mode === 'spell') { setHint('Enter 提交 · Esc 看答案'); return renderSpell(); }
    setHint('空格 翻面 / 认识 · 1-4 评分 · F 收藏');
    return renderCard();
  }

  function progressBar() {
    var p = Math.round(session.idx / session.queue.length * 100);
    return '<div class="progress"><i style="width:' + p + '%"></i></div>' +
      '<div class="meta"><span>' + (session.idx + 1) + ' / ' + session.queue.length + '</span><span>正确 ' + session.correct + ' · 错误 ' + (session.answered - session.correct) + '</span></div>';
  }

  function starBtn(w) {
    return '<button class="star' + (isFav(w) ? ' on' : '') + '" id="favBtn" title="加入生词本">' + (isFav(w) ? '★' : '☆') + '</button>';
  }
  function bindStar(w) {
    var b = document.getElementById('favBtn');
    if (!b) return;
    b.onclick = function () {
      var on = toggleFav(w);
      b.textContent = on ? '★' : '☆';
      b.classList.toggle('on', on);
      toast(on ? '已加入生词本' : '已移出生词本');
    };
  }

  function phraseBlock(w) {
    if (!w.ph || !w.ph.length) return '';
    return '<div class="phr">' + w.ph.map(function (x) {
      return '<div class="phrRow"><b>' + esc(x.p) + '</b><span>' + esc(x.c) + '</span></div>';
    }).join('') + '</div>';
  }

  // ---------- 首页 ----------
  function renderHome() {
    var due = dueWords().length, fresh = newWords().length;
    var mastered = 0, learning = 0;
    WORDS.forEach(function (w) {
      if (isMastered(w.w)) mastered++;
      else if (isLearning(w.w)) learning++;
    });
    var acc = S.stats.reviews ? Math.round(S.stats.correct / S.stats.reviews * 100) : 0;
    var total = WORDS.length;
    var pM = mastered / total * 100, pL = learning / total * 100;
    header(dayKey());
    view.innerHTML =
      '<div class="grid g3">' +
        '<div class="stat"><b>' + due + '</b><span>待复习</span></div>' +
        '<div class="stat"><b>' + fresh + '</b><span>新词</span></div>' +
        '<div class="stat"><b>' + (S.stats.streak || 0) + '</b><span>连续天数</span></div>' +
      '</div>' +
      '<div class="card pad" style="margin-top:14px">' +
        '<div class="meta"><span>掌握 ' + mastered + ' · 学习中 ' + learning + ' · 未学 ' + (total - mastered - learning) + '</span><span>正确率 ' + acc + '%</span></div>' +
        '<div class="mastery"><i class="m1" style="width:' + pM + '%"></i><i class="m2" style="width:' + pL + '%"></i></div>' +
        '<div class="legend"><span><i class="dot d1"></i>已掌握</span><span><i class="dot d2"></i>学习中</span><span><i class="dot d3"></i>未学</span></div>' +
        '<div class="meta" style="margin-top:10px"><span>今日目标：新词 ' + S.settings.dailyNew + ' 个</span><span>累计复习 ' + (S.stats.reviews || 0) + ' 次</span></div>' +
        '<div class="modebar" id="modebar">' +
          '<button data-mode="learn" class="' + (S.settings.mode === 'learn' ? 'on' : '') + '">📖 学习</button>' +
          '<button data-mode="card" class="' + (S.settings.mode === 'card' ? 'on' : '') + '">🃏 卡片</button>' +
          '<button data-mode="quiz" class="' + (S.settings.mode === 'quiz' ? 'on' : '') + '">✅ 选择</button>' +
          '<button data-mode="spell" class="' + (S.settings.mode === 'spell' ? 'on' : '') + '">⌨️ 拼写</button>' +
        '</div>' +
        '<div class="btns"><button class="btn block" id="startBtn">开始学习（' + (due + Math.min(fresh, S.settings.dailyNew)) + ' 词）</button></div>' +
        '<div class="row" style="margin-top:10px">' +
          '<button class="btn line" style="flex:1" id="favBtn2">⭐ 生词本（' + favWords().length + '）</button>' +
          (hardWords().length ? '<button class="btn line" style="flex:1" id="hardBtn">🔥 难词（' + hardWords().length + '）</button>' : '') +
          '<button class="btn line" style="flex:1" id="listBtn">📚 词表</button>' +
        '</div>' +
      '</div>' +
      '<h2>最近 7 天</h2>' + miniChart() +
      '<div class="btns" style="margin-top:16px"><button class="btn line block" id="installBtn" style="display:none">📲 安装到桌面（离线可用）</button>' +
      '<button class="btn line block" id="statsBtn">查看统计 / 设置</button></div>';

    view.querySelectorAll('#modebar button').forEach(function (b) {
      b.onclick = function () { S.settings.mode = b.dataset.mode; save(); renderHome(); };
    });
    document.getElementById('startBtn').onclick = function () { startSession(S.settings.mode); };
    document.getElementById('favBtn2').onclick = function () { startSession('fav'); };
    var hb = document.getElementById('hardBtn');
    if (hb) hb.onclick = function () { startSession('hard'); };
    document.getElementById('listBtn').onclick = openList;
    document.getElementById('statsBtn').onclick = openSettings;
    var ib = document.getElementById('installBtn');
    if (ib) {
      if (deferredPrompt) ib.style.display = 'block';
      ib.onclick = function () {
        if (!deferredPrompt) { toast('请用 Chrome/Edge 打开，并在浏览器菜单中选择「安装应用」'); return; }
        deferredPrompt.prompt();
        deferredPrompt.userChoice.then(function () { deferredPrompt = null; ib.style.display = 'none'; });
      };
    }
    setHint('空格 开始学习 · ? 快捷键');
  }

  function miniChart() {
    var days = [], max = 1;
    for (var i = 6; i >= 0; i--) {
      var d = new Date(); d.setDate(d.getDate() - i);
      var k = dayKey(d), n = (S.stats.days && S.stats.days[k]) || 0;
      max = Math.max(max, n); days.push({ n: n, label: (d.getMonth() + 1) + '/' + d.getDate() });
    }
    var bars = days.map(function (d) {
      var h = Math.max(4, Math.round(d.n / max * 70));
      return '<div style="flex:1;display:flex;flex-direction:column;align-items:center;gap:6px">' +
        '<div style="height:70px;display:flex;align-items:flex-end"><i style="display:block;width:18px;height:' + h + 'px;border-radius:6px;background:linear-gradient(180deg,var(--primary-2),var(--primary));opacity:' + (d.n ? 1 : .25) + '"></i></div>' +
        '<span style="font-size:10px;color:var(--muted)">' + d.label + '</span></div>';
    }).join('');
    return '<div class="card pad" style="display:flex;gap:6px;align-items:flex-end">' + bars + '</div>';
  }

  // ---------- 学习 ----------
  function renderLearn() {
    var w = currentWord();
    var isLearnMode = session.mode === 'learn';
    var ph = phoneOf(w);
    header(isLearnMode ? '学习模式' : '先学一遍');
    view.innerHTML =
      '<div class="card pad">' + progressBar() +
        '<div class="topbar"><button class="ghost" id="sayBtn">🔊 发音</button>' + starBtn(w.w) + '</div>' +
        '<div class="big">' + esc(w.w) + '</div>' +
        (ph ? '<div class="ph">' + esc(ph) + '</div>' : '') +
        '<div class="mean"><span class="pos">' + esc(w.t) + '</span>' + esc(w.c) + '</div>' +
        (w.e ? '<div class="ex"><div class="en">' + esc(w.e) + '</div><div class="cn">' + esc(w.ec) + '</div></div>' : '') +
        phraseBlock(w) +
        '<div class="hint center" style="margin-top:14px">' + (isLearnMode ? '先记住它，再看下一个' : '看清意思后，进入作答') + '</div>' +
        '<div class="btns" style="margin-top:14px">' +
          '<button class="btn block" id="learnNext">' + (isLearnMode ? '记住了，下一个 →' : '开始作答 →') + '</button>' +
          (isLearnMode ? '<button class="btn line block" id="learnSkip">跳过</button>' : '') +
        '</div>' +
      '</div>';
    document.getElementById('sayBtn').onclick = function () { speak(w.w); };
    bindStar(w.w);
    document.getElementById('learnNext').onclick = function () {
      scheduleLearn(w.w);
      if (isLearnMode) {
        session.idx++;
        if (session.idx >= session.queue.length) return renderDone();
        render();
      } else {
        session.stage = session.mode; session.picked = null; session.options = null;
        render();
      }
    };
    var skip = document.getElementById('learnSkip');
    if (skip) skip.onclick = function () {
      session.idx++;
      if (session.idx >= session.queue.length) return renderDone();
      render();
    };
    autoSay(w.w);
  }

  // ---------- 卡片 ----------
  function renderCard() {
    var w = currentWord(), back = session.flipped;
    var ph = phoneOf(w);
    header('卡片模式');
    view.innerHTML =
      '<div class="card pad">' + progressBar() +
        '<div class="topbar"><button class="ghost" id="sayBtn">🔊 发音</button>' + starBtn(w.w) + '</div>' +
        '<div class="big">' + esc(w.w) + '</div>' +
        (ph ? '<div class="ph">' + esc(ph) + '</div>' : '') +
        (back ?
          '<div class="mean"><span class="pos">' + esc(w.t) + '</span>' + esc(w.c) + '</div>' +
          (w.e ? '<div class="ex"><div class="en">' + esc(w.e) + '</div><div class="cn">' + esc(w.ec) + '</div></div>' : '') +
          phraseBlock(w) +
          '<div class="btns" style="margin-top:16px">' +
            '<button class="btn bad block" data-q="0">忘记 <span class="kbd">1</span></button>' +
            '<div class="row">' +
              '<button class="btn warn" style="flex:1" data-q="1">模糊 <span class="kbd">2</span></button>' +
              '<button class="btn ok" style="flex:1" data-q="2">认识 <span class="kbd">3</span></button>' +
            '</div>' +
            '<button class="btn block" style="background:var(--primary-2)" data-q="3">太简单 <span class="kbd">4</span></button>' +
          '</div>'
          :
          '<div class="hint center" style="margin:18px 0 4px">先回忆词义，再看答案</div>' +
          '<div class="btns"><button class="btn block" id="flipBtn">显示答案 <span class="kbd">空格</span></button></div>'
        ) +
      '</div>';
    document.getElementById('sayBtn').onclick = function () { speak(w.w); };
    bindStar(w.w);
    if (back) {
      view.querySelectorAll('[data-q]').forEach(function (b) { b.onclick = function () { rate(+b.dataset.q); }; });
    } else {
      document.getElementById('flipBtn').onclick = function () { session.flipped = true; render(); };
    }
    autoSay(w.w);
  }

  // ---------- 选择 ----------
  function renderQuiz() {
    var w = currentWord();
    var ph = phoneOf(w);
    header('选择题');
    if (!session.options || session.optionsFor !== w.w) {
      var others = shuffle(WORDS.filter(function (x) { return x.w !== w.w; })).slice(0, 3);
      session.options = shuffle([w].concat(others));
      session.optionsFor = w.w;
      session.picked = null;
    }
    var opts = session.options.map(function (o) {
      var cls = 'opt';
      if (session.picked !== null) {
        if (o.w === w.w) cls += ' right';
        else if (o.w === session.picked) cls += ' wrong';
      }
      return '<button class="' + cls + '" data-w="' + esc(o.w) + '"' + (session.picked !== null ? ' disabled' : '') + '>' +
        esc(o.t) + ' ' + esc(o.c) + '</button>';
    }).join('');
    view.innerHTML =
      '<div class="card pad">' + progressBar() +
        '<div class="big" style="font-size:38px;margin-top:14px">' + esc(w.w) + '</div>' +
        '<div class="ph">' + (ph ? esc(ph) + ' ' : '') + '<button class="ghost" id="sayBtn" style="margin-left:8px">🔊</button></div>' +
        '<div class="grid" style="gap:10px;margin-top:14px">' + opts + '</div>' +
      '</div>';
    document.getElementById('sayBtn').onclick = function () { speak(w.w); };
    if (session.picked === null) {
      view.querySelectorAll('.opt').forEach(function (b) {
        b.onclick = function () {
          session.picked = b.dataset.w;
          var ok = b.dataset.w === w.w;
          render();
          setTimeout(function () { rate(ok ? 2 : 0); }, 750);
        };
      });
    }
  }

  // ---------- 拼写 ----------
  function renderSpell() {
    var w = currentWord();
    header('拼写模式');
    view.innerHTML =
      '<div class="card pad">' + progressBar() +
        '<div class="center" style="margin:16px 0 4px"><button class="ghost" id="sayBtn">🔊 听发音</button></div>' +
        '<div class="mean" style="margin-top:14px"><span class="pos">' + esc(w.t) + '</span>' + esc(w.c) + '</div>' +
        (w.e ? '<div class="ex"><div class="en">' + esc(w.e) + '</div><div class="cn">' + esc(w.ec) + '</div></div>' : '') +
        '<div style="margin-top:16px"><input class="txt" id="spellInput" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="输入英文单词…"></div>' +
        '<div class="hint" id="spellHint">首字母：<b>' + esc(w.w[0]) + '</b> · 共 ' + w.w.length + ' 个字母</div>' +
        '<div class="btns"><button class="btn block" id="checkBtn">检查 <span class="kbd">Enter</span></button>' +
        '<button class="btn line block" id="showBtn">不会，看答案</button></div>' +
      '</div>';
    var inp = document.getElementById('spellInput');
    inp.focus();
    document.getElementById('sayBtn').onclick = function () { speak(w.w); };
    var check = function () {
      var v = (inp.value || '').trim().toLowerCase();
      if (!v) return;
      if (v === w.w.toLowerCase()) { toast('✅ 正确'); rate(2); }
      else { toast('❌ 正确拼写：' + w.w); setTimeout(function () { rate(0); }, 900); }
    };
    document.getElementById('checkBtn').onclick = check;
    inp.onkeydown = function (e) { if (e.key === 'Enter') check(); };
    document.getElementById('showBtn').onclick = function () { toast('答案：' + w.w); setTimeout(function () { rate(0); }, 900); };
  }

  // ---------- 完成 ----------
  function renderDone() {
    var pct = session.answered ? Math.round(session.correct / session.answered * 100) : 0;
    header('完成');
    var wrongHtml = '';
    if (session.wrong.length) {
      var uniq = session.wrong.filter(function (v, i, a) { return a.indexOf(v) === i; });
      wrongHtml = '<h2 style="text-align:left">本组错词（' + uniq.length + '）</h2><div class="wrongList">' +
        uniq.map(function (k) {
          var w = WORDS.find(function (x) { return x.w === k; });
          return '<div class="wrongRow"><b>' + esc(k) + '</b><span>' + esc(w ? w.c : '') + '</span></div>';
        }).join('') + '</div>';
    }
    var learnDone = session.mode === 'learn';
    view.innerHTML =
      '<div class="card pad done">' +
        '<div class="em">' + (learnDone ? '📖' : '🎉') + '</div>' +
        '<h3 style="margin:8px 0">' + (learnDone ? '本组新词学完' : '本组完成') + '</h3>' +
        '<div class="meta" style="justify-content:center;gap:18px;margin-top:10px">' +
          '<span>共 ' + session.answered + ' 词</span>' + (learnDone ? '' : '<span>正确率 ' + pct + '%</span>') +
        '</div>' +
        wrongHtml +
        '<div class="btns" style="margin-top:18px">' +
          (learnDone ? '<button class="btn block" id="toQuiz">趁热测一遍 → 选择题</button>' : '') +
          (session.wrong.length ? '<button class="btn warn block" id="redoWrong">重练错词（' + session.wrong.filter(function (v, i, a) { return a.indexOf(v) === i; }).length + '）</button>' : '') +
          '<button class="btn line block" id="againBtn">再来一组</button>' +
          '<button class="btn line block" id="homeBtn">回到首页</button>' +
        '</div>' +
      '</div>';
    if (learnDone) document.getElementById('toQuiz').onclick = function () { startWithQueue(session.queue.slice(), 'quiz'); };
    var rw = document.getElementById('redoWrong');
    if (rw) rw.onclick = function () {
      var uniq = session.wrong.filter(function (v, i, a) { return a.indexOf(v) === i; });
      startWithQueue(uniq, 'card');
    };
    document.getElementById('againBtn').onclick = function () { var m = session.mode; session = null; startSession(m); };
    document.getElementById('homeBtn').onclick = function () { session = null; renderHome(); };
    setHint('空格 再来一组');
  }

  // ---------- 词表 ----------
  function openList() {
    document.getElementById('modalTitle').textContent = '词表 · 搜索与筛选';
    var state = { q: '', filter: 'all', limit: 60 };
    function rows() {
      var arr = [];
      for (var i = 0; i < WORDS.length; i++) {
        var w = WORDS[i];
        if (state.filter === 'new' && !isNew(w.w)) continue;
        if (state.filter === 'learning' && !isLearning(w.w)) continue;
        if (state.filter === 'mastered' && !isMastered(w.w)) continue;
        if (state.filter === 'hard' && !isHard(w.w)) continue;
        if (state.filter === 'fav' && !isFav(w.w)) continue;
        if (state.q) {
          var q = state.q.toLowerCase();
          if (w.w.toLowerCase().indexOf(q) < 0 && (w.c || '').indexOf(state.q) < 0) continue;
        }
        arr.push(w);
      }
      return arr;
    }
    function draw() {
      var arr = rows();
      var shown = arr.slice(0, state.limit);
      var html =
        '<input class="txt" id="listSearch" placeholder="搜索单词或中文释义…" value="' + esc(state.q) + '" style="font-size:15px;padding:11px 14px">' +
        '<div class="chips" id="listChips">' +
          ['all:全部', 'new:未学', 'learning:学习中', 'mastered:已掌握', 'hard:难词', 'fav:生词本'].map(function (x) {
            var kv = x.split(':');
            return '<button class="chipBtn' + (state.filter === kv[0] ? ' on' : '') + '" data-f="' + kv[0] + '">' + kv[1] + '</button>';
          }).join('') +
        '</div>' +
        '<div class="meta" style="margin:8px 0"><span>共 ' + arr.length + ' 个</span><span>显示 ' + shown.length + '</span></div>' +
        '<div class="listBox">' +
          shown.map(function (w) {
            var st = isMastered(w.w) ? 'd1' : isLearning(w.w) ? 'd2' : 'd3';
            return '<div class="rowItem" data-w="' + esc(w.w) + '">' +
              '<i class="dot ' + st + '"></i>' +
              '<div class="rowMain"><b>' + esc(w.w) + '</b><span>' + esc(w.t) + ' ' + esc(w.c) + '</span></div>' +
              '<button class="starMini' + (isFav(w.w) ? ' on' : '') + '" data-fav="' + esc(w.w) + '">' + (isFav(w.w) ? '★' : '☆') + '</button>' +
              '</div>';
          }).join('') +
        '</div>' +
        (arr.length > shown.length ? '<div class="btns" style="margin-top:10px"><button class="btn line block" id="moreBtn">加载更多</button></div>' : '');
      document.getElementById('modalBody').innerHTML = html;
      var s = document.getElementById('listSearch');
      s.oninput = function () { state.q = this.value.trim(); state.limit = 60; draw(); s = document.getElementById('listSearch'); s.focus(); };
      document.querySelectorAll('#listChips .chipBtn').forEach(function (b) {
        b.onclick = function () { state.filter = b.dataset.f; state.limit = 60; draw(); };
      });
      document.querySelectorAll('.rowItem').forEach(function (r) {
        r.onclick = function () { speak(r.dataset.w); };
      });
      document.querySelectorAll('.starMini').forEach(function (b) {
        b.onclick = function (e) {
          e.stopPropagation();
          var on = toggleFav(b.dataset.fav);
          b.textContent = on ? '★' : '☆'; b.classList.toggle('on', on);
        };
      });
      var more = document.getElementById('moreBtn');
      if (more) more.onclick = function () { state.limit += 100; draw(); };
    }
    modal.classList.remove('hidden');
    draw();
  }

  // ---------- 设置 ----------
  var modal = document.getElementById('modal');
  function openSettings() {
    document.getElementById('modalTitle').textContent = '统计与设置';
    var learned = 0; WORDS.forEach(function (w) { if (!isNew(w.w)) learned++; });
    var due = dueWords().length;
    var acc = S.stats.reviews ? Math.round(S.stats.correct / S.stats.reviews * 100) : 0;
    document.getElementById('modalBody').innerHTML =
      '<div class="grid g3">' +
        '<div class="stat"><b>' + learned + '</b><span>已学</span></div>' +
        '<div class="stat"><b>' + due + '</b><span>待复习</span></div>' +
        '<div class="stat"><b>' + acc + '%</b><span>正确率</span></div>' +
      '</div>' +
      '<h2>每日新词</h2>' +
      '<input class="txt" id="dailyNew" type="number" min="1" max="100" value="' + S.settings.dailyNew + '">' +
      '<h2>发音</h2>' +
      '<div class="row">' +
        '<button class="btn' + (S.settings.accent === 'us' ? '' : ' line') + '" style="flex:1" id="accentUs">美音</button>' +
        '<button class="btn' + (S.settings.accent === 'uk' ? '' : ' line') + '" style="flex:1" id="accentUk">英音</button>' +
      '</div>' +
      '<label class="switchRow"><input type="checkbox" id="autoSpeak"' + (S.settings.autoSpeak ? ' checked' : '') + '><span>自动发音（进入新词时朗读）</span></label>' +
      '<h2>数据</h2>' +
      '<div class="btns">' +
        '<button class="btn line block" id="exportBtn">导出进度（JSON）</button>' +
        '<button class="btn line block" id="importBtn">导入进度</button>' +
        '<input type="file" id="importFile" accept="application/json" class="hidden">' +
        '<button class="btn line block" id="resetBtn" style="color:var(--bad);border-color:var(--bad)">清空全部进度</button>' +
      '</div>';
    modal.classList.remove('hidden');
    document.getElementById('dailyNew').onchange = function () {
      var n = Math.max(1, Math.min(100, parseInt(this.value) || 10));
      S.settings.dailyNew = n; save(); this.value = n; toast('已设置每日 ' + n + ' 词');
    };
    document.getElementById('accentUs').onclick = function () { S.settings.accent = 'us'; save(); openSettings(); };
    document.getElementById('accentUk').onclick = function () { S.settings.accent = 'uk'; save(); openSettings(); };
    document.getElementById('autoSpeak').onchange = function () {
      S.settings.autoSpeak = this.checked; save();
      toast(this.checked ? '已开启自动发音' : '已关闭自动发音');
    };
    document.getElementById('exportBtn').onclick = function () {
      var blob = new Blob([JSON.stringify(S, null, 2)], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'whale-vocab-' + dayKey() + '.json';
      a.click(); URL.revokeObjectURL(a.href);
    };
    document.getElementById('importBtn').onclick = function () { document.getElementById('importFile').click(); };
    document.getElementById('importFile').onchange = function (e) {
      var f = e.target.files[0]; if (!f) return;
      var r = new FileReader();
      r.onload = function () {
        try {
          var d = JSON.parse(r.result);
          if (!d.words || !d.settings) throw 0;
          d.fav = d.fav || {};
          S = d; save(); toast('导入成功'); modal.classList.add('hidden'); session = null; renderHome();
        } catch (err) { toast('文件格式不正确'); }
      };
      r.readAsText(f);
    };
    document.getElementById('resetBtn').onclick = function () {
      if (confirm('确定清空全部学习进度与生词本？')) {
        S = { settings: S.settings, words: {}, fav: {}, stats: { days: {}, streak: 0, last: null, reviews: 0, correct: 0 } };
        save(); modal.classList.add('hidden'); session = null; renderHome(); toast('已清空');
      }
    };
  }
  document.getElementById('closeModal').onclick = function () { modal.classList.add('hidden'); };
  modal.addEventListener('click', function (e) { if (e.target === modal) modal.classList.add('hidden'); });

  // ---------- 键盘 ----------
  function setHint(t) { var el = document.getElementById('kbdHint'); if (el) el.textContent = t || ''; }

  document.addEventListener('keydown', function (e) {
    var el = document.activeElement, tag = el && el.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') {
      if (e.key === 'Escape') el.blur();
      return;
    }
    if (e.key === 'Escape') { modal.classList.add('hidden'); return; }
    if (e.key === '?') { openHelp(); return; }

    if (!session) {
      if (e.code === 'Space' || e.key === 'Enter') { e.preventDefault(); startSession(S.settings.mode); }
      return;
    }
    var m = session.mode, w = currentWord();
    if (!w) {
      if (e.code === 'Space' || e.key === 'Enter') { e.preventDefault(); var ab = document.getElementById('againBtn'); if (ab) ab.click(); }
      return;
    }
    if (m === 'learn' || session.stage === 'learn') {
      if (e.code === 'Space' || e.key === 'Enter') { e.preventDefault(); var b = document.getElementById('learnNext'); if (b) b.click(); }
      else if (e.key === 's' || e.key === 'S') { var sk = document.getElementById('learnSkip'); if (sk) sk.click(); }
      else if (e.key === 'f' || e.key === 'F') { var f = document.getElementById('favBtn'); if (f) f.click(); }
      return;
    }
    if (m === 'card') {
      if (!session.flipped) {
        if (e.code === 'Space' || e.key === 'Enter') { e.preventDefault(); session.flipped = true; render(); }
      } else if (e.code === 'Space') { e.preventDefault(); rate(2); }
      else if (['1', '2', '3', '4'].indexOf(e.key) >= 0) { e.preventDefault(); rate(+e.key - 1); }
      else if (e.key === 'f' || e.key === 'F') { var f2 = document.getElementById('favBtn'); if (f2) f2.click(); }
      return;
    }
    if (m === 'quiz') {
      if (session.picked === null && ['1', '2', '3', '4'].indexOf(e.key) >= 0) {
        var opts = document.querySelectorAll('.opt'); var b2 = opts[+e.key - 1]; if (b2) b2.click();
      }
      return;
    }
    if (m === 'spell') {
      if (e.key === 'Escape') { var sb = document.getElementById('showBtn'); if (sb) sb.click(); }
      return;
    }
  });

  function openHelp() {
    document.getElementById('modalTitle').textContent = '键盘快捷键';
    document.getElementById('modalBody').innerHTML =
      '<div class="wrongList" style="max-height:none">' +
      [['空格 / Enter', '学习：下一个；卡片：翻面 / 认识；首页：开始学习；完成页：再来一组'],
       ['1 / 2 / 3 / 4', '卡片：忘记 / 模糊 / 认识 / 太简单；选择题：选第 1–4 项'],
       ['S', '学习模式：跳过本词'],
       ['F', '收藏 / 取消收藏当前词'],
       ['Esc', '关闭弹层 / 拼写模式看答案'],
       ['?', '打开本帮助']]
        .map(function (x) { return '<div class="wrongRow"><b style="min-width:120px">' + x[0] + '</b><span>' + x[1] + '</span></div>'; }).join('') +
      '</div>';
    modal.classList.remove('hidden');
  }

  // ---------- Toast ----------
  var toastEl = document.getElementById('toast'), toastTimer = null;
  function toast(msg) {
    toastEl.textContent = msg; toastEl.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 1600);
  }

  // ---------- 启动 ----------
  renderHome();

  var h = (location.hash || '').replace('#', '');
  if (h === 'list') openList();
  if (h === 'learn' || h === 'card' || h === 'card-flip' || h === 'quiz' || h === 'spell') {
    startSession(h === 'quiz' ? 'quiz' : h === 'spell' ? 'spell' : h === 'card' || h === 'card-flip' ? 'card' : 'learn');
    if (h === 'card-flip' && session) { session.flipped = true; render(); }
  }
})();
