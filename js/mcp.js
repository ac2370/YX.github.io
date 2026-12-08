/* =========================================================================
 * mcp.js — MCP 工具
 * 浏览器不直连第三方服务：统一走 Cloudflare Worker 的 /netlify/functions/mcp
 * 只支持 Streamable HTTP（一个 POST 地址，返回 JSON 或 SSE）。
 * ========================================================================= */
(function () {
  'use strict';

  var KEY = 'miya.mcp.v1';
  var API = '/.netlify/functions/mcp';

  function uid() {
    return 'mcp_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  function blank() { return { servers: [] }; }

  function load() {
    var d = Miya.store.get(KEY, null);
    if (!d || typeof d !== 'object') d = blank();
    if (!Array.isArray(d.servers)) d.servers = [];
    d.servers.forEach(function (s) {
      if (!s.id) s.id = uid();
      s.name = String(s.name || '未命名 MCP').slice(0, 24);
      s.url = String(s.url || '').trim();
      s.headers = String(s.headers || '');
      s.enabled = s.enabled !== false;
      if (!Array.isArray(s.tools)) s.tools = [];
      s.tools.forEach(function (t) {
        if (!t || !t.name) return;
        t.name = String(t.name).slice(0, 80);
        t.description = String(t.description || '').slice(0, 300);
      });
    });
    return d;
  }

  function persist(d) { Miya.store.set(KEY, d); }

  function list() { return load().servers; }

  function get(id) {
    var arr = list();
    for (var i = 0; i < arr.length; i++) if (arr[i].id === id) return arr[i];
    return null;
  }

  function save(src) {
    var d = load();
    var s = {
      id: src.id || uid(),
      name: String(src.name || '未命名 MCP').trim().slice(0, 24) || '未命名 MCP',
      url: String(src.url || '').trim(),
      headers: String(src.headers || ''),
      enabled: src.enabled !== false,
      tools: Array.isArray(src.tools) ? src.tools : [],
      session: String(src.session || ''),
      protocol: String(src.protocol || ''),
      error: String(src.error || '').slice(0, 200),
      at: Number(src.at || 0)
    };
    var hit = -1;
    for (var i = 0; i < d.servers.length; i++) if (d.servers[i].id === s.id) { hit = i; break; }
    if (hit >= 0) d.servers[hit] = s; else d.servers.push(s);
    persist(d);
    return s;
  }

  function remove(id) {
    var d = load();
    d.servers = d.servers.filter(function (s) { return s.id !== id; });
    persist(d);
  }

  function toggle(id, on) {
    var d = load();
    var s = null;
    for (var i = 0; i < d.servers.length; i++) if (d.servers[i].id === id) s = d.servers[i];
    if (!s) return null;
    s.enabled = !!on;
    persist(d);
    return s;
  }

  /* 请求头按行写：Authorization: Bearer xxx
     也接受直接粘一个 JSON 对象。 */
  function headersOf(text) {
    var raw = String(text || '').trim();
    if (!raw) return {};
    if (raw[0] === '{') {
      try { var j = JSON.parse(raw); return (j && typeof j === 'object' && !Array.isArray(j)) ? j : {}; } catch (e) { return {}; }
    }
    var out = {};
    raw.split(/\r?\n/).forEach(function (line) {
      var m = String(line || '').match(/^([^:]+):\s*(.*)$/);
      if (m && m[1].trim()) out[m[1].trim()] = m[2].trim();
    });
    return out;
  }

  function post(payload) {
    return fetch(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then(function (res) {
      return res.text().then(function (raw) {
        var d = null;
        try { d = raw ? JSON.parse(raw) : null; } catch (e) { d = null; }
        if (!res.ok || !d) {
          var tip = String((d && d.message) || raw || '').replace(/\s+/g, ' ').slice(0, 140);
          throw new Error('MCP 接口不通' + (tip ? ' · ' + tip : ''));
        }
        if (d.error) throw new Error(d.message || d.error);
        return d;
      });
    });
  }

  function test(src) {
    var s0 = save(src);
    if (!s0.url) return Promise.reject(new Error('先填 MCP 地址'));
    return post({
      action: 'test',
      url: s0.url,
      headers: headersOf(s0.headers)
    }).then(function (d) {
      var s = save(Object.assign({}, s0, {
        session: d.session || '',
        protocol: d.protocol || '',
        tools: d.tools || [],
        error: '',
        at: Date.now()
      }));
      return s;
    }).catch(function (e) {
      save(Object.assign({}, s0, { error: String(e.message || e).slice(0, 200), at: Date.now() }));
      throw e;
    });
  }

  function refresh(id) {
    var s = get(id);
    if (!s) return Promise.reject(new Error('没有这个 MCP'));
    return test(s);
  }

  function contentToResult(result) {
    var out = { text: '', images: [], isError: !!(result && result.isError) };
    var content = (result && result.content) || [];
    if (!Array.isArray(content)) content = [];
    content.forEach(function (c) {
      if (!c || typeof c !== 'object') return;
      if (c.type === 'text' && c.text) {
        out.text += (out.text ? '\n' : '') + String(c.text);
      } else if (c.type === 'image' && c.data) {
        var mime = String(c.mimeType || 'image/png');
        out.images.push('data:' + mime + ';base64,' + String(c.data).replace(/\s+/g, ''));
      } else if (c.type === 'resource' && c.resource) {
        if (c.resource.text) out.text += (out.text ? '\n' : '') + String(c.resource.text);
        else out.text += (out.text ? '\n' : '') + '[资源] ' + String(c.resource.uri || '');
      } else if (c.type === 'resource_link' && c.uri) {
        out.text += (out.text ? '\n' : '') + '[资源] ' + String(c.uri);
      }
    });
    if (!out.text && result && result.structuredContent) {
      try { out.text = JSON.stringify(result.structuredContent); } catch (e) { out.text = ''; }
    }
    return out;
  }

  function call(serverId, name, args) {
    var s = get(serverId);
    if (!s) return Promise.reject(new Error('MCP 服务器不在了'));
    if (!s.enabled) return Promise.reject(new Error('这个 MCP 被停用了'));
    return post({
      action: 'call',
      url: s.url,
      headers: headersOf(s.headers),
      session: s.session || '',
      protocol: s.protocol || '',
      name: name,
      args: args && typeof args === 'object' ? args : {},
      timeout: 45000
    }).then(function (d) {
      if (d.session || d.protocol) {
        save(Object.assign({}, s, {
          session: d.session || s.session || '',
          protocol: d.protocol || s.protocol || ''
        }));
      }
      return contentToResult(d.result);
    });
  }

  function toolsForPrompt() {
    var out = [];
    list().forEach(function (s) {
      if (!s.enabled || !s.url || !s.tools.length) return;
      s.tools.forEach(function (t) {
        out.push({
          serverId: s.id, server: s.name, name: t.name,
          description: t.description || '', schema: t.inputSchema || null
        });
      });
    });
    return out;
  }

  Miya.MCP = {
    list: list,
    get: get,
    save: save,
    remove: remove,
    toggle: toggle,
    headersOf: headersOf,
    test: test,
    refresh: refresh,
    call: call,
    toolsForPrompt: toolsForPrompt
  };
})();
