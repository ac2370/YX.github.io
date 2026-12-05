/* =========================================================
 * js/worldbook.js —— 世界书 App（词条 + 世界卷宗）
 * 数据全部走 js/world.js 的 Miya.World，这里只做编辑界面。
 * 只有被绑定到角色的书才进提示词；没绑定的书就只是资料。
 * =======================================================*/
(function () {
  'use strict';

  const Miya = window.Miya;
  if (!Miya) return;

  const esc = (s) => Miya.esc(s == null ? '' : s);
  const W = () => Miya.World;

  const POS_LABEL = {
    before_char: '设定前',
    after_char: '设定后',
    at_depth: '按深度'
  };

  const ROLE_LABEL = {
    0: 'system（最稳，模型最听）',
    1: 'user（当成对方的话）',
    2: 'assistant（当成自己说的话）'
  };

  const state = {
    tab: 'books',
    bookId: '',
    draft: null,
    worldId: ''
  };

  function uid(p) {
    return p + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  }

  /* ---------------- 词条 ---------------- */
  function bookView() {
    const books = W().loadBooks();
    if (!state.bookId && books.length) state.bookId = books[0].id;
    const book = books.filter((b) => b.id === state.bookId)[0];

    const chips = books.map((b) =>
      '<button class="wb-chip' + (b.id === state.bookId ? ' is-on' : '') + '" type="button" data-book="' + esc(b.id) + '">' +
      esc(b.name || '未命名') +
      '<span>' + ((b.entries || []).length) + '</span></button>'
    ).join('');

    if (!book) {
      return [
        '<div class="wb-bar">' + chips + '<button class="wb-add" type="button" data-newbook>+ 书</button></div>',
        '<div class="wb-empty">还没有世界书<br><span>建一本，把设定拆成能被关键词唤起的词条。</span></div>'
      ].join('');
    }

    const entries = (book.entries || []).map((e, i) => {
      const title = e.comment || (e.key ? e.key.split(/[,，]/)[0] : '无标题');
      return [
        '<article class="wb-card" data-entry="' + i + '">',
        '  <div class="wb-card-h"><b>' + esc(title) + '</b>',
        '    <span class="wb-tag">' + esc(POS_LABEL[e.position] || '设定后') + '</span>',
        e.constant ? '<span class="wb-tag is-on">常驻</span>' : '',
        e.disable ? '<span class="wb-tag is-off">停用</span>' : '',
        '  </div>',
        e.key ? '<div class="wb-k">' + esc(e.key) + '</div>' : '',
        '  <p class="wb-c">' + esc((e.content || '').slice(0, 90)) + '</p>',
        '</article>'
      ].join('');
    }).join('');

    return [
      '<div class="wb-bar">' + chips + '<button class="wb-add" type="button" data-newbook>+ 书</button></div>',
      '<div class="wb-bookname"><b>' + esc(book.name || '未命名') + '</b>',
      '  <button class="wb-mini" type="button" data-renbook>改名</button>',
      '  <button class="wb-mini is-danger" type="button" data-delbook>删除这本</button></div>',
      entries || '<div class="wb-empty">这本还没有词条</div>',
      '<button class="wb-btn" type="button" data-newentry>+ 新词条</button>'
    ].join('');
  }

  /* ---------------- 条目编辑 ---------------- */
  function entryView() {
    const d = state.draft;
    return [
      '<div class="wb-head"><b>词条</b><button class="wb-txtbtn" type="button" data-back>返回</button></div>',
      '<div class="wb-form">',
      '  <label><span>关键词（逗号分隔，命中任意一个就注入）</span>',
      '    <input type="text" data-f="key" value="' + esc(d.key) + '" placeholder="雨, 窗, 毛玻璃"></label>',
      '  <label class="wb-check"><input type="checkbox" data-f="use_regex"' + (d.use_regex ? ' checked' : '') + '> 关键词按正则解释（不勾是纯文本包含）</label>',
      '  <label><span>备注（列表里显示的标题）</span>',
      '    <input type="text" data-f="comment" value="' + esc(d.comment) + '" placeholder="雨天的房间"></label>',
      '  <label><span>内容（会被塞进提示词）</span>',
      '    <textarea data-f="content" rows="6" placeholder="房间朝西，下午四点以后光线会变得很软…">' + esc(d.content) + '</textarea></label>',
      '  <label><span>位置</span>',
      '    <select data-f="position">' +
           Object.keys(POS_LABEL).map((k) =>
             '<option value="' + k + '"' + (d.position === k ? ' selected' : '') + '>' + POS_LABEL[k] + '</option>'
           ).join('') +
      '    </select></label>',
      d.position === 'at_depth'
        ? '  <label><span>深度（0 = 紧贴最后一条消息）</span><input type="number" data-f="depth" min="0" max="20" value="' + (d.depth || 0) + '"></label>'
        : '',
      d.position === 'at_depth'
        ? '  <label><span>以谁的身份插进去</span><select data-f="role">' +
             [0, 1, 2].map((k) =>
               '<option value="' + k + '"' + (Number(d.role || 0) === k ? ' selected' : '') + '>' + ROLE_LABEL[k] + '</option>'
             ).join('') +
          '    </select></label>'
        : '',
      '  <label class="wb-check"><input type="checkbox" data-f="constant"' + (d.constant ? ' checked' : '') + '> 常驻（不看关键词，每轮都注入）</label>',
      '  <label class="wb-check"><input type="checkbox" data-f="disable"' + (d.disable ? ' checked' : '') + '> 停用这条</label>',
      '  <label><span>概率（100 = 必定注入）</span>',
      '    <input type="number" data-f="probability" min="1" max="100" value="' + (typeof d.probability === 'number' ? d.probability : 100) + '"></label>',
      '</div>',
      '<div class="wb-actions">',
      '  <button class="wb-btn primary" type="button" data-save>保存</button>',
      d.isNew ? '' : '  <button class="wb-btn ghost is-danger" type="button" data-drop>删除</button>',
      '</div>'
    ].join('');
  }

  /* ---------------- 世界 ---------------- */
  function worldView() {
    const groups = W().loadGroups();
    const people = Miya.ChatPeek ? Miya.ChatPeek.list() : [];
    const nameOf = (id) => {
      const p = people.filter((x) => x.id === id)[0];
      return p ? p.name : '（已删除）';
    };

    if (state.worldId) {
      const g = groups.filter((x) => x.id === state.worldId)[0];
      if (!g) { state.worldId = ''; return worldView(); }

      const members = people.map((p) =>
        '<label class="wb-member"><input type="checkbox" data-member="' + esc(p.id) + '"' +
        ((g.memberIds || []).indexOf(p.id) >= 0 ? ' checked' : '') + '> ' + esc(p.name) + '</label>'
      ).join('') || '<div class="wb-empty">还没有联系人</div>';

      const mates = people.filter((p) => (g.memberIds || []).indexOf(p.id) >= 0);
      const optHtml = (sel) => mates.map((p, i) =>
        '<option value="' + esc(p.id) + '"' + (i === sel ? ' selected' : '') + '>' + esc(p.name) + '</option>'
      ).join('');

      const rels = (g.relations || []).map((r, i) =>
        '<div class="wb-rel"><span>' + esc(nameOf(r.from)) + ' 是 ' + esc(nameOf(r.to)) + ' 的 ' + esc(r.label) + '</span>' +
        '<button class="wb-mini is-danger" type="button" data-delrel="' + i + '">×</button></div>'
      ).join('') || '<div class="wb-empty">还没有关系</div>';

      return [
        '<div class="wb-head"><b>' + esc(g.name) + '</b><button class="wb-txtbtn" type="button" data-back>返回</button></div>',
        '<div class="wb-form">',
        '  <label><span>世界名</span><input type="text" data-g="name" value="' + esc(g.name) + '"></label>',
        '  <label><span>描述（会写进提示词）</span><textarea data-g="description" rows="3">' + esc(g.description || '') + '</textarea></label>',
        '</div>',
        '<p class="wb-title">成员</p>',
        '<div class="wb-members">' + members + '</div>',
        '<p class="wb-title">关系</p>',
        mates.length >= 2
          ? [
            '<div class="wb-relform">',
            '  <select data-rel-a>' + optHtml(0) + '</select><span>是</span>',
            '  <select data-rel-b>' + optHtml(1) + '</select><span>的</span>',
            '  <input type="text" data-rel-label placeholder="邻居 / 朋友" maxlength="10">',
            '  <button class="wb-btn" type="button" data-addrel>添加</button>',
            '</div>'
          ].join('')
          : '<div class="wb-empty">至少放两个人进来才能连关系</div>',
        '<div class="wb-rels">' + rels + '</div>',
        '<button class="wb-btn ghost is-danger" type="button" data-delworld>删除这个世界</button>'
      ].join('');
    }

    const cards = groups.map((g) =>
      '<article class="wb-card" data-world="' + esc(g.id) + '">' +
      '  <div class="wb-card-h"><b>' + esc(g.name) + '</b>' +
        (g.id === W().DEFAULT_WORLD_ID ? '<span class="wb-tag">默认</span>' : '') + '</div>' +
      '  <div class="wb-k">' + ((g.memberIds || []).length) + ' 人 · ' + ((g.relations || []).length) + ' 条关系</div>' +
      (g.description ? '  <p class="wb-c">' + esc(g.description) + '</p>' : '') +
      '</article>'
    ).join('');

    return cards + '<button class="wb-btn" type="button" data-newworld>+ 新世界</button>';
  }

  /* ---------------- 排版 ---------------- */
  /* 对应 float 的 prompt_order：决定 system 里各块的出现顺序与开关，
     以及每次请求的采样参数和回包清理规则。 */
  function layoutView() {
    const p = W().loadPreset();
    const names = {};
    W().PIECES.forEach((x) => { names[x.id] = x.name; });

    const rows = p.pieces.map((id, i) => {
      const on = p.off.indexOf(id) < 0;
      return [
        '<div class="wb-prow">',
        '  <span class="wb-pidx">' + (i + 1) + '</span>',
        '  <span class="wb-pname">' + esc(names[id] || id) + '</span>',
        '  <button class="wb-mini" type="button" data-up="' + i + '"' + (i === 0 ? ' disabled' : '') + '>↑</button>',
        '  <button class="wb-mini" type="button" data-down="' + i + '"' + (i === p.pieces.length - 1 ? ' disabled' : '') + '>↓</button>',
        '  <label class="wb-sw"><input type="checkbox" data-poff="' + esc(id) + '"' + (on ? ' checked' : '') + '><i></i></label>',
        '</div>'
      ].join('');
    }).join('');

    const rx = p.regex.map((r) =>
      '  <label class="wb-check"><input type="checkbox" data-rx="' + esc(r.id) + '"' + (r.on ? ' checked' : '') + '> ' + esc(r.name) + '</label>'
    ).join('');

    return [
      '<p class="wb-title">system 里各块的顺序</p>',
      '<div class="wb-plist">' + rows + '</div>',
      '<p class="wb-hint">顺序就是拼进 system 的顺序。关掉某块，它整段不进提示词。</p>',

      '<p class="wb-title">采样</p>',
      '<div class="wb-form">',
      '  <label><span>temperature（0.9 比较像人，1.1 以上容易飘）</span>',
      '    <input type="number" data-p="temperature" min="0" max="2" step="0.05" value="' + p.temperature + '"></label>',
      '  <label><span>max tokens（一条消息的长度上限）</span>',
      '    <input type="number" data-p="maxTokens" min="80" max="2000" step="20" value="' + p.maxTokens + '"></label>',
      '</div>',

      '<p class="wb-title">回包清理</p>',
      '<div class="wb-rx">' + rx + '</div>',
      '<p class="wb-hint">模型容易带「林晚：」「（轻声）」「*低头*」这类壳子，这里在落库前删掉。</p>',

      '<button class="wb-btn" type="button" data-preview>看现在的 system</button>',
      '<pre class="wb-pre" id="wb-pre" hidden></pre>'
    ].join('');
  }

  /* ---------------- 入口 ---------------- */
  function paint(host) {
    const body = state.draft
      ? entryView()
      : (state.tab === 'books' ? bookView() : state.tab === 'layout' ? layoutView() : worldView());

    host.innerHTML = [
      '<div class="wb-wrap">',
      state.draft ? '' : [
        '<div class="wb-tabs">',
        '  <button class="wb-tab' + (state.tab === 'books' ? ' is-on' : '') + '" type="button" data-tab="books">词条</button>',
        '  <button class="wb-tab' + (state.tab === 'worlds' ? ' is-on' : '') + '" type="button" data-tab="worlds">世界</button>',
        '  <button class="wb-tab' + (state.tab === 'layout' ? ' is-on' : '') + '" type="button" data-tab="layout">排版</button>',
        '</div>'
      ].join(''),
      body,
      '</div>'
    ].join('');

    bind(host);
  }

  function bind(host) {
    const q = (s) => host.querySelector(s);
    const qa = (s) => Array.prototype.slice.call(host.querySelectorAll(s));

    qa('[data-tab]').forEach((b) => b.addEventListener('click', () => {
      state.tab = b.dataset.tab;
      state.worldId = '';
      paint(host);
    }));

    qa('[data-book]').forEach((b) => b.addEventListener('click', () => {
      state.bookId = b.dataset.book;
      paint(host);
    }));

    const nb = q('[data-newbook]');
    if (nb) nb.addEventListener('click', () => {
      const name = window.prompt('这本世界书叫什么', '新世界书');
      if (name === null) return;
      const list = W().loadBooks();
      const book = { id: uid('book'), name: (name || '未命名').trim(), entries: [] };
      list.push(book);
      W().saveBooks(list);
      state.bookId = book.id;
      paint(host);
    });

    const rb = q('[data-renbook]');
    if (rb) rb.addEventListener('click', () => {
      const list = W().loadBooks();
      const book = list.filter((b) => b.id === state.bookId)[0];
      if (!book) return;
      const name = window.prompt('改名', book.name || '');
      if (name === null) return;
      book.name = (name || '未命名').trim();
      W().saveBooks(list);
      paint(host);
    });

    const db = q('[data-delbook]');
    if (db) db.addEventListener('click', () => {
      if (!window.confirm('删掉这本世界书？里面的词条会一起没了。')) return;
      W().saveBooks(W().loadBooks().filter((b) => b.id !== state.bookId));
      state.bookId = '';
      paint(host);
    });

    const ne = q('[data-newentry]');
    if (ne) ne.addEventListener('click', () => {
      state.draft = {
        isNew: true, key: '', comment: '', content: '',
        position: 'after_char', use_regex: false, role: 0,
        depth: 4, constant: false, disable: false, probability: 100
      };
      paint(host);
    });

    qa('[data-entry]').forEach((card) => card.addEventListener('click', () => {
      const list = W().loadBooks();
      const book = list.filter((b) => b.id === state.bookId)[0];
      const e = book && book.entries[Number(card.dataset.entry)];
      if (!e) return;
      state.draft = Object.assign({ isNew: false, index: Number(card.dataset.entry) }, e);
      paint(host);
    }));

    const back = q('[data-back]');
    if (back) back.addEventListener('click', () => {
      if (state.draft) { state.draft = null; paint(host); return; }
      state.worldId = '';
      paint(host);
    });

    /* 条目表单 */
    if (state.draft) {
      qa('[data-f]').forEach((el) => {
        const key = el.dataset.f;
        const read = () => {
          if (el.type === 'checkbox') state.draft[key] = el.checked;
          else if (el.type === 'number') state.draft[key] = Number(el.value) || 0;
          else state.draft[key] = el.value;
        };
        el.addEventListener('input', read);
        el.addEventListener('change', () => { read(); if (key === 'position') paint(host); });
      });

      const save = q('[data-save]');
      if (save) save.addEventListener('click', () => {
        const d = state.draft;
        if (!(d.content || '').trim()) { Miya.toast('内容不能空'); return; }
        const list = W().loadBooks();
        const book = list.filter((b) => b.id === state.bookId)[0];
        if (!book) return;
        book.entries = book.entries || [];
        const clean = {
          uid: d.uid || uid('e'),
          key: d.key || '',
          comment: d.comment || '',
          content: d.content || '',
          position: d.position || 'after_char',
          use_regex: !!d.use_regex,
          role: Number(d.role) || 0,
          depth: typeof d.depth === 'number' ? d.depth : 4,
          constant: !!d.constant,
          disable: !!d.disable,
          probability: typeof d.probability === 'number' ? d.probability : 100
        };
        if (d.isNew) book.entries.push(clean);
        else book.entries[d.index] = clean;
        W().saveBooks(list);
        state.draft = null;
        Miya.toast('已保存');
        paint(host);
      });

      const drop = q('[data-drop]');
      if (drop) drop.addEventListener('click', () => {
        if (!window.confirm('删掉这条词条？')) return;
        const list = W().loadBooks();
        const book = list.filter((b) => b.id === state.bookId)[0];
        book.entries.splice(state.draft.index, 1);
        W().saveBooks(list);
        state.draft = null;
        paint(host);
      });
      return;
    }

    /* 排版 */
    const movePiece = (from, to) => {
      const p = W().loadPreset();
      if (to < 0 || to >= p.pieces.length) return;
      const t = p.pieces[from];
      p.pieces[from] = p.pieces[to];
      p.pieces[to] = t;
      W().savePreset(p);
      paint(host);
    };

    qa('[data-up]').forEach((b) => b.addEventListener('click', () => movePiece(Number(b.dataset.up), Number(b.dataset.up) - 1)));
    qa('[data-down]').forEach((b) => b.addEventListener('click', () => movePiece(Number(b.dataset.down), Number(b.dataset.down) + 1)));

    qa('[data-poff]').forEach((el) => el.addEventListener('change', () => {
      const p = W().loadPreset();
      const id = el.dataset.poff;
      p.off = p.off.filter((x) => x !== id);
      if (!el.checked) p.off.push(id);
      W().savePreset(p);
    }));

    qa('[data-p]').forEach((el) => el.addEventListener('change', () => {
      const p = W().loadPreset();
      p[el.dataset.p] = Number(el.value);
      W().savePreset(p);
      Miya.toast('已保存');
    }));

    qa('[data-rx]').forEach((el) => el.addEventListener('change', () => {
      const p = W().loadPreset();
      const r = p.regex.filter((x) => x.id === el.dataset.rx)[0];
      if (r) r.on = el.checked;
      W().savePreset(p);
    }));

    const pv = q('[data-preview]');
    if (pv) pv.addEventListener('click', () => {
      const pre = q('#wb-pre');
      if (!pre) return;
      if (!pre.hidden) { pre.hidden = true; return; }
      const people = Miya.ChatPeek ? Miya.ChatPeek.list() : [];
      const who = people[0] || { id: 'preview', name: '某人', persona: '（还没有联系人，这里用占位人设）', personality: '' };
      const msgs = W().buildMessages(who, [{ role: 'user', content: '（预览用的一条消息）' }], '我');
      pre.textContent = msgs.map((m) => '[' + m.role + ']\n' + m.content).join('\n\n──────────\n\n');
      pre.hidden = false;
    });

    /* 世界列表 */
    qa('[data-world]').forEach((c) => c.addEventListener('click', () => {
      state.worldId = c.dataset.world;
      paint(host);
    }));

    const nw = q('[data-newworld]');
    if (nw) nw.addEventListener('click', () => {
      const name = window.prompt('新世界叫什么', '');
      if (name === null) return;
      const list = W().loadGroups();
      const g = {
        id: uid('world'), name: (name || '未命名').trim(), description: '',
        memberIds: [], relations: [], createdAt: Date.now(), updatedAt: Date.now()
      };
      list.push(g);
      W().saveGroups(list);
      state.worldId = g.id;
      paint(host);
    });

    /* 世界详情 */
    if (state.worldId) {
      qa('[data-g]').forEach((el) => el.addEventListener('input', () => {
        const list = W().loadGroups();
        const g = list.filter((x) => x.id === state.worldId)[0];
        if (!g) return;
        g[el.dataset.g] = el.value;
        g.updatedAt = Date.now();
        W().saveGroups(list);
      }));

      qa('[data-member]').forEach((el) => el.addEventListener('change', () => {
        const list = W().loadGroups();
        const g = list.filter((x) => x.id === state.worldId)[0];
        if (!g) return;
        g.memberIds = g.memberIds || [];

        const id = el.dataset.member;
        if (el.checked) {
          /* 一个人只属于一个世界，先从别处摘掉 */
          list.forEach((x) => {
            if (x.id !== g.id) x.memberIds = (x.memberIds || []).filter((m) => m !== id);
          });
          if (g.memberIds.indexOf(id) < 0) g.memberIds.push(id);
        } else {
          g.memberIds = g.memberIds.filter((m) => m !== id);
          g.relations = (g.relations || []).filter((r) => r.from !== id && r.to !== id);
        }
        g.updatedAt = Date.now();
        W().saveGroups(list);
        paint(host);
      }));

      const addRel = q('[data-addrel]');
      if (addRel) addRel.addEventListener('click', () => {
        const a = q('[data-rel-a]').value;
        const b = q('[data-rel-b]').value;
        const label = (q('[data-rel-label]').value || '').trim();
        if (!label) { Miya.toast('先写个关系名'); return; }
        if (a === b) { Miya.toast('不能连自己'); return; }

        const list = W().loadGroups();
        const g = list.filter((x) => x.id === state.worldId)[0];
        g.relations = g.relations || [];
        g.relations.push({ id: uid('rel'), from: a, to: b, label: label });
        g.updatedAt = Date.now();
        W().saveGroups(list);
        paint(host);
      });

      qa('[data-delrel]').forEach((b) => b.addEventListener('click', () => {
        const list = W().loadGroups();
        const g = list.filter((x) => x.id === state.worldId)[0];
        g.relations.splice(Number(b.dataset.delrel), 1);
        W().saveGroups(list);
        paint(host);
      }));

      const dw = q('[data-delworld]');
      if (dw) dw.addEventListener('click', () => {
        if (state.worldId === W().DEFAULT_WORLD_ID) { Miya.toast('默认世界不能删'); return; }
        if (!window.confirm('删掉这个世界？成员会回到默认世界。')) return;
        W().saveGroups(W().loadGroups().filter((g) => g.id !== state.worldId));
        state.worldId = '';
        paint(host);
      });
    }
  }

  Miya.register({
    id: 'worldbook',
    name: '世界书',
    icon: 'worldbook',
    subtitle: '词条 · 世界',
    render(host) {
      paint(host);
    }
  });
})();