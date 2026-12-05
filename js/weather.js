/* =========================================================
 * js/weather.js
 * 和风天气接入：数据层 + 第二页小组件 + 天气 App + 给角色看的天气
 *
 * 设置里的三个字段（存 localStorage，键名 miya.cfg.*）：
 *   cfg.weatherKey   和风天气的 API Key
 *   cfg.city         城市，中文名（西安）或 LocationID（101110101）
 *   cfg.weatherHost  接口 Host，新版和风是 xxxx.re.qweatherapi.com；
 *                    旧版/免费订阅留空，走 devapi.qweather.com
 *
 * 对外接口：
 *   Miya.weather.load(force)   拉一次数据（有缓存就不拉）
 *   Miya.weather.get()         同步读缓存，没有返回 null
 *   Miya.weather.render(d)     只重画小组件（设置页改城市时用）
 *   Miya.weather.note()        给聊天用的那段「你刚看过天气」
 *   Miya.weather.refresh()     强制刷新
 * =======================================================*/
(function () {
  'use strict';

  var K_CACHE = 'weather.cache.v1';
  var TTL = 20 * 60 * 1000;      // 20 分钟内不重复请求，省调用次数
  var DAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  var W = function (inner) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.25" ' +
           'stroke-linecap="round" stroke-linejoin="round">' + inner + '</svg>';
  };

  var WX_ICON = {
    sunny:  W('<circle cx="12" cy="12" r="4"/><path d="M12 2.8v2M12 19.2v2M2.8 12h2M19.2 12h2M5.5 5.5l1.4 1.4M17.1 17.1l1.4 1.4M18.5 5.5l-1.4 1.4M6.9 17.1l-1.4 1.4"/>'),
    partly: W('<circle cx="8.2" cy="8" r="2.8"/><path d="M8.2 3.3v1.1M8.2 11.6v1.1M3.5 8h1.1M11.8 8h1.1M4.9 4.7l.78.78M10.7 4.7l-.78.78"/><path d="M9.8 19.4h7a2.8 2.8 0 0 0 .2-5.6 3.9 3.9 0 0 0-7.1-1 2.9 2.9 0 0 0-.1 6.6z"/>'),
    cloudy: W('<path d="M6.6 17.4h10a3.6 3.6 0 0 0 .3-7.2 5.1 5.1 0 0 0-9.5-1.3 3.8 3.8 0 0 0-.8 8.5z"/><path d="M8.4 20.6h7.2"/>'),
    rain:   W('<path d="M6.8 16h9.6a3.2 3.2 0 0 0 .3-6.4 4.6 4.6 0 0 0-8.6-1.2 3.4 3.4 0 0 0-1.3 7.6z"/><path d="M8.8 19l-.7 1.8M12 19l-.7 1.8M15.2 19l-.7 1.8"/>'),
    snow:   W('<path d="M6.8 15.4h9.6a3.2 3.2 0 0 0 .3-6.4 4.6 4.6 0 0 0-8.6-1.2 3.4 3.4 0 0 0-1.3 7.6z"/><circle cx="9" cy="19.2" r=".85"/><circle cx="12" cy="20.8" r=".85"/><circle cx="15" cy="19.2" r=".85"/>'),
    night:  W('<path d="M20.2 14.8A8.4 8.4 0 0 1 9.2 3.8a8.4 8.4 0 1 0 11 11z"/><path d="M16.4 5.2l.5 1.2 1.2.5-1.2.5-.5 1.2-.5-1.2-1.2-.5 1.2-.5z"/>')
  };

  var state = { busy: false, error: '', at: 0 };

  /* ---------------- 小工具 ---------------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function cfg(k) {
    try { return String(Miya.store.get('cfg.' + k, '') || '').trim(); } catch (e) { return ''; }
  }

  function keyOf() { return cfg('weatherKey'); }
  function cityOf() { return cfg('city') || '西安'; }
  function hostOf() {
    var h = cfg('weatherHost').replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    return h || 'devapi.qweather.com';
  }

  function num(v) {
    var n = parseFloat(v);
    return isFinite(n) ? Math.round(n) : null;
  }

  /* 和风的 icon 代码 → 我们这套 6 个图形 */
  function codeOf(icon) {
    var n = parseInt(icon, 10);
    if (!isFinite(n)) return 'partly';
    if (n === 150) return 'night';
    if (n >= 300 && n < 400) return 'rain';
    if (n >= 400 && n < 500) return 'snow';
    if (n === 100) return 'sunny';
    if (n >= 101 && n <= 103) return 'partly';
    return 'cloudy';
  }

  /* "2026-12-06T12:35+08:00" → "12:35" */
  function timeOf(s) {
    var m = /T(\d{2}:\d{2})/.exec(String(s || ''));
    return m ? m[1] : '';
  }

  function errText(e) {
    var msg = String((e && e.message) || e || '');
    if (msg === 'nokey') return '还没填和风天气的 Key';
    if (/^city\s*\d+$/i.test(msg)) return '城市没找到，换个写法试试，也可以直接填 LocationID';
    if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return '网络没通，可能被浏览器拦了跨域';
    var code = (/\d{3}/.exec(msg) || [])[0] || '';
    if (code === '401') return 'Key 没通过，检查一下有没有复制全';
    if (code === '403') return 'Key 没权限，或者套餐里没开天气接口';
    if (code === '402') return '今天调用次数用完了';
    if (code === '429') return '请求太频繁，等一分钟再试';
    if (code === '404') return '城市没找到';
    if (code === '204') return '这个城市暂时没有数据';
    return msg || '取天气失败了';
  }

  /* ---------------- 缓存 ---------------- */
  function cacheGet() {
    try {
      var c = Miya.store.get(K_CACHE, null);
      return (c && c.at) ? c : null;
    } catch (e) { return null; }
  }

  function cacheSet(d) {
    try { Miya.store.set(K_CACHE, d); } catch (e) { /* 存不下就算了 */ }
  }

  function fresh() {
    var c = cacheGet();
    return !!(c && Date.now() - c.at < TTL);
  }

  /* ---------------- 和风接口 ---------------- */
  function getJSON(url) {
    return fetch(url, { headers: { Accept: 'application/json' } }).then(function (r) {
      if (!r.ok) throw new Error(String(r.status));
      return r.json();
    });
  }

  function geoUrl(name, key) {
    var h = hostOf();
    var base = (h === 'devapi.qweather.com')
      ? 'https://geoapi.qweather.com/v2/city/lookup'
      : 'https://' + h + '/geo/v2/city/lookup';
    return base + '?location=' + encodeURIComponent(name) + '&number=1&key=' + encodeURIComponent(key);
  }

  function apiUrl(kind, id, key) {
    return 'https://' + hostOf() + '/v7/weather/' + kind +
      '?location=' + encodeURIComponent(id) + '&key=' + encodeURIComponent(key);
  }

  /* 城市名或 LocationID → { id, name } */
  function resolveCity(key) {
    var c = cityOf();
    if (/^\d{4,12}$/.test(c)) return Promise.resolve({ id: c, name: c });
    return getJSON(geoUrl(c, key)).then(function (r) {
      if (String(r.code) !== '200' || !r.location || !r.location.length) {
        throw new Error('city ' + r.code);
      }
      var L = r.location[0];
      return { id: L.id, name: L.name || c };
    });
  }

  /* 和风原始字段 → 前端统一结构（直连和代理共用这一份，别再写第二套） */
  function buildData(name, now, daily) {
    var n = now || {};
    var list = daily || [];
    var today = list[0] || {};
    return {
      city: name || cityOf(),
      temp: num(n.temp),
      feels: num(n.feelsLike),
      desc: String(n.text || ''),
      code: codeOf(n.icon),
      high: num(today.tempMax),
      low: num(today.tempMin),
      humidity: num(n.humidity),
      wind: [String(n.windDir || ''), n.windScale ? n.windScale + ' 级' : ''].filter(Boolean).join(' '),
      obs: timeOf(n.obsTime),
      sun: today.sunrise ? { rise: timeOf(today.sunrise), set: timeOf(today.sunset) } : null,
      days: list.slice(0, 3).map(function (d, i) {
        var fx = String(d.fxDate || '');
        var dt = new Date(fx + 'T00:00:00');
        return {
          label: i === 0 ? '今天' : i === 1 ? '明天' : i === 2 ? '后天' : DAYS[dt.getDay()] || '',
          date: fx.slice(5),
          text: String(d.textDay || ''),
          code: codeOf(d.iconDay),
          high: num(d.tempMax),
          low: num(d.tempMin)
        };
      }),
      at: Date.now()
    };
  }

  function pullDirect(key) {
    return resolveCity(key).then(function (loc) {
      return Promise.all([
        getJSON(apiUrl('now', loc.id, key)),
        getJSON(apiUrl('3d', loc.id, key))
      ]).then(function (arr) {
        var now = arr[0];
        if (String(now.code) !== '200') throw new Error(String(now.code));
        return buildData(loc.name, now.now, (arr[1] && arr[1].daily) || []);
      });
    });
  }

  /* 浏览器直连被跨域拦了，就走 Netlify 上那个代理 */
  function pullViaFunction(key) {
    var url = '/.netlify/functions/weather?k=' + encodeURIComponent(key) +
      '&c=' + encodeURIComponent(cityOf()) +
      '&h=' + encodeURIComponent(hostOf());
    return getJSON(url).then(function (r) {
      if (!r || r.ok === false) throw new Error((r && r.error) || 'proxy');
      return buildData(r.name, r.now, r.daily);
    });
  }

  function pull() {
    var key = keyOf();
    if (!key) return Promise.reject(new Error('nokey'));
    return pullDirect(key).catch(function (e1) {
      return pullViaFunction(key).catch(function () { throw e1; });
    });
  }

  /* ---------------- 第二页小组件 ---------------- */
  var root = null;
  var el = {};

  function pick() {
    root = document.getElementById('weather-mini');
    if (!root) return false;
    el = {
      city: root.querySelector('[data-wm="city"]'),
      icon: root.querySelector('[data-wm="icon"]'),
      temp: root.querySelector('[data-wm="temp"]'),
      desc: root.querySelector('[data-wm="desc"]'),
      high: root.querySelector('[data-wm="high"]'),
      low:  root.querySelector('[data-wm="low"]')
    };
    return true;
  }

  function setState(s) {
    if (!root) return;
    root.setAttribute('data-state', s);
    ['temp', 'desc', 'high', 'low'].forEach(function (k) {
      if (el[k]) el[k].classList.toggle('wm-skeleton', s === 'loading');
    });
  }

  function view(data) {
    var base = { city: cityOf(), code: 'cloudy', temp: null, desc: '', high: null, low: null };
    if (data) for (var j in data) if (data[j] !== undefined && data[j] !== null) base[j] = data[j];
    if (!data) base.desc = keyOf() ? '暂无数据' : '未接入';
    return base;
  }

  function render(data) {
    if (!root && !pick()) return;
    var d = view(data);
    if (el.city) el.city.textContent = d.city;
    if (el.icon) el.icon.innerHTML = WX_ICON[d.code] || WX_ICON.partly;
    if (el.temp) {
      el.temp.classList.toggle('is-none', d.temp == null);
      el.temp.innerHTML = d.temp == null ? '--' : d.temp + '<span class="wm-deg">°</span>';
    }
    if (el.desc) el.desc.textContent = d.desc || '';
    if (el.high) el.high.textContent = 'H ' + (d.high == null ? '--' : d.high) + '°';
    if (el.low)  el.low.textContent  = 'L ' + (d.low == null ? '--' : d.low) + '°';
    setState('ready');
  }

  function loading() {
    if (!root && !pick()) return;
    setState('loading');
  }

  /* ---------------- 天气 App ---------------- */
  function appHTML() {
    var d = cacheGet();
    var head = [];
    if (!keyOf()) {
      head.push('<div class="wx-tip">还没接和风天气。去「设置 → 天气」填一个 Key 和城市，这里就会显示你那边的真实天气。</div>');
    } else if (state.error) {
      head.push('<div class="wx-tip is-warn">' + esc(state.error) + '</div>');
    }

    if (!d) {
      return head.join('') + [
        '<div class="glass-card wx-card is-empty">',
        '  <p class="wx-city">' + esc(cityOf()) + '</p>',
        '  <div class="wx-blank">' + (WX_ICON.cloudy || '') + '</div>',
        '  <p class="wx-desc">' + (state.busy ? '正在取天气…' : '暂无数据') + '</p>',
        '</div>'
      ].join('');
    }

    var main = [
      '<div class="glass-card wx-card">',
      '  <p class="wx-city">' + esc(d.city) + (d.obs ? ' · ' + esc(d.obs) : '') + '</p>',
      '  <div class="wx-main">',
      '    <span class="wx-temp">' + (d.temp == null ? '--' : d.temp) + '<i>°</i></span>',
      '    <span class="wx-ic">' + (WX_ICON[d.code] || WX_ICON.partly) + '</span>',
      '  </div>',
      '  <p class="wx-desc">' + esc(d.desc) +
        (d.feels != null && d.feels !== d.temp ? ' · 体感 ' + d.feels + '°' : '') + '</p>',
      '  <div class="wx-meta">',
      d.humidity != null ? '<span>湿度 ' + d.humidity + '%</span>' : '',
      d.wind ? '<span>' + esc(d.wind) + '</span>' : '',
      (d.high != null && d.low != null) ? '<span>' + d.low + '° ~ ' + d.high + '°</span>' : '',
      '  </div>',
      (d.sun && d.sun.rise) ? '<div class="wx-sun"><span>日出 ' + esc(d.sun.rise) + '</span>' +
        '<span>日落 ' + esc(d.sun.set) + '</span></div>' : '',
      '</div>'
    ].join('');

    var days = (d.days && d.days.length) ? [
      '<p class="section-title">接下来三天</p>',
      d.days.map(function (x) {
        return [
          '<div class="glass-card server-row wx-day">',
          '  <span class="wx-day-ic">' + (WX_ICON[x.code] || WX_ICON.partly) + '</span>',
          '  <span class="server-main"><span class="server-name">' + esc(x.label) + '</span>' +
             '<span class="server-desc">' + esc(x.text) + '</span></span>',
          '  <span class="tagline">' + (x.low == null ? '--' : x.low) + '° / ' + (x.high == null ? '--' : x.high) + '°</span>',
          '</div>'
        ].join('');
      }).join('')
    ].join('') : '';

    var foot = [
      '<p class="wx-foot">',
      '  数据来自和风天气 · ' + (d.obs ? esc(d.obs) + ' 更新' : '刚刚更新'),
      '</p>'
    ].join('');

    return head.join('') + main + days + foot;
  }

  function paintApp() {
    if (!Miya.state || Miya.state.currentApp !== 'weather') return;
    var host = document.querySelector('#app-view-body .app-page');
    if (!host) return;
    var scroll = host.scrollTop || 0;
    var body = document.getElementById('app-view-body');
    var bodyScroll = body ? body.scrollTop : 0;
    host.innerHTML = appHTML();
    var sub = document.getElementById('app-view-sub');
    var d = cacheGet();
    if (sub) sub.textContent = d ? (d.city + ' · ' + (d.desc || '') + ' ' + (d.temp == null ? '' : d.temp + '°')) : cityOf();
    if (body) body.scrollTop = bodyScroll;
    host.scrollTop = scroll;
  }

  Miya.register({
    id: 'weather',
    name: '天气',
    icon: 'weather',
    subtitle: '和风天气',
    render: function (host) {
      host.innerHTML = appHTML();
      var sub = document.getElementById('app-view-sub');
      var d = cacheGet();
      if (sub) sub.textContent = d ? (d.city + ' · ' + (d.desc || '') + ' ' + (d.temp == null ? '' : d.temp + '°')) : cityOf();
      load(false);
    }
  });

  /* ---------------- 统一刷新 ---------------- */
  function paintAll() {
    var d = cacheGet();
    if (d) render(d);
    else if (!keyOf()) render(null);
    paintApp();
  }

  function load(force) {
    if (!root && !pick()) { /* 小组件可能还没渲染，不挡后续 */ }

    if (!keyOf()) {
      render(null);
      return Promise.resolve(null);
    }
    if (!force && fresh()) {
      paintAll();
      return Promise.resolve(cacheGet());
    }

    state.busy = true;
    state.error = '';
    loading();
    paintApp();

    return pull().then(function (d) {
      state.busy = false;
      state.at = d.at;
      cacheSet(d);
      paintAll();
      return d;
    }).catch(function (e) {
      state.busy = false;
      state.error = errText(e);
      /* 拉不到就用上一次的缓存，让卡片继续显示旧的，别突然空掉 */
      if (!cacheGet()) render(null);
      else paintAll();
      paintApp();
      return null;
    });
  }

  /* ---------------- 给聊天用 ---------------- */
  function note() {
    var d = cacheGet();
    if (!d || !d.city) return '';
    var bits = [];
    bits.push(d.desc ? d.desc + ' ' + (d.temp == null ? '' : d.temp + '°') : (d.temp == null ? '' : d.temp + '°'));
    if (d.feels != null && d.feels !== d.temp) bits.push('体感 ' + d.feels + '°');
    if (d.high != null && d.low != null) bits.push('今天 ' + d.low + '~' + d.high + '°');
    if (d.humidity != null) bits.push('湿度 ' + d.humidity + '%');
    if (d.wind) bits.push(d.wind);

    return [
      '【你顺手看过天气】',
      '对方那边（' + d.city + '）现在' + bits.join('，') + '。',
      '聊到出门、冷暖、穿什么、要不要带伞这类事的时候可以自然带一句，像你刚好留意到了；' +
      '不用每次都提，也别像播报一样把数字念一遍。'
    ].join('\n');
  }

  /* ---------------- 暴露 ---------------- */
  if (!window.Miya) window.Miya = {};
  window.Miya.weather = {
    load: load,
    refresh: function () { return load(true); },
    get: cacheGet,
    render: render,
    loading: loading,
    preview: render,
    note: note,
    error: function () { return state.error; }
  };

  /* 启动：有缓存先画出来，过期了在后台悄悄更新 */
  function init() {
    pick();
    var d = cacheGet();
    if (d) render(d);
    else render(null);
    if (keyOf()) setTimeout(function () { load(false); }, 600);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();