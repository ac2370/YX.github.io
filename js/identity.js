/* =========================================================
 * js/identity.js — 我的人设卡
 * ---------------------------------------------------------
 * 用户自己是谁：名字 / 性别 / 年龄 / 职业 / 简介 / 自定义设定 / 头像
 *
 * 存 miya.user.identity.v1，一个对象，不按 id 分条。
 * 改一个字就落盘一次，没有草稿态、没有保存按钮。
 *
 * 生效面：
 *   Miya.Identity.name()   → 替换掉各模块里写死的「(^_^)」
 *   Miya.Identity.prompt() → 拼进世界书提示词的【关于我】块
 *   Miya.Identity.avatar() → 聊天里自己的头像
 * =======================================================*/
(function () {
  'use strict';

  const Miya = window.Miya;
  if (!Miya || !Miya.store) return;

  const KEY = 'user.identity.v1';
  const FIELDS = ['name', 'gender', 'age', 'job', 'bio', 'custom', 'avatar'];
  const EMPTY = { name: '', gender: '保密', age: '', job: '', bio: '', custom: '', avatar: '' };

  function load() {
    const raw = Miya.store.get(KEY, null);
    const o = Object.assign({}, EMPTY);
    if (raw && typeof raw === 'object') {
      FIELDS.forEach((k) => {
        if (raw[k] != null) o[k] = String(raw[k]);
});
    }
    return o;
  }

  function save(o) {
    const next = Object.assign({}, EMPTY);
    FIELDS.forEach((k) => {
      next[k] = (o && o[k] != null) ? String(o[k]) : '';
    });
    /* 性别没选过就当「保密」，别留一个谁都不高亮的空值 */
    if (!next.gender) next.gender = '保密';
    Miya.store.set(KEY, next);
    try { if (Miya.D1Sync && typeof Miya.D1Sync.saveKv === 'function') Miya.D1Sync.saveKv('identity', next); } catch (e) {}
    /* 需要即时重渲染的界面听这个事件；提示词那边每次现读，不依赖它 */
    try {
      window.dispatchEvent(new CustomEvent('user-identity-updated', { detail: next }));
    } catch (e) { /* 老浏览器没有 CustomEvent 就算了 */ }
    return next;
  }

  function patch(k, v) {
    const o = load();
    o[k] = (v == null) ? '' : String(v);
    return save(o);
  }

  /* 第一次进设置就带一张卡，名字先按当前实际的默认值给上，免得界面空着 */
  function ensure() {
    const raw = Miya.store.get(KEY, null);
    if (raw && typeof raw === 'object') return load();
    return save({ name: '(^_^)' });
  }

  /* 所有地方要「我叫什么」都走这里，别再写死 */
  function name() {
    const o = load();
    return String(o.name || '').trim() || '(^_^)';
  }

  function avatar() {
    return String(load().avatar || '');
}

  /* 别人提起我时该用哪个第三人称：只有明确选了男/女才给，其余一律 TA */
  function pronoun() {
    const g = String(load().gender || '').trim();
    if (g === '女') return '她';
    if (g === '男') return '他';
    return 'TA';
  }

  /* 除头像和性别之外，有没有填过东西 */
  function filled() {
    const o = load();
    return ['name', 'age', 'job', 'bio', 'custom'].some((k) => String(o[k] || '').trim());
  }

  /* 拼进提示词。简介带标签，自定义设定是裸文本（更像硬要求） */
  function prompt() {
    const o = load();
    const out = [];
    const nm = String(o.name || '').trim();
    const g = String(o.gender || '保密').trim();
    const age = String(o.age || '').trim();
    const job = String(o.job || '').trim();
    const bio = String(o.bio || '').trim();
    const custom = String(o.custom || '').trim();

    /* 这张卡说的是「用户」，不是对面那个人。提示词里一律点名，
       免得和角色的【人设】混成一份——之前写成「我」，模型会把角色也按这个性别写 */
    const who = (nm && nm !== '(^_^)') ? '「' + nm + '」' : '对方';

    /* 「(^_^)」是默认占位名，不值得为它单独占一行提示词 */
    if (nm && nm !== '(^_^)') out.push('名字：' + nm);
    if (g && g !== '保密') {
      out.push('性别：' + g);
      /* 只写「性别：女」，模型照样会用「他」；这里把指代一句讲死，并且点明是谁 */
      if (g === '女' || g === '男') {
        out.push('提到' + who + '的时候，第三人称一律用「' + (g === '女' ? '她' : '他') + '」，别用另一个。');
      } else if (g === '其他') {
        out.push('提到' + who + '的时候用「TA」，别猜成他或她。');
      }
    }
    if (age) out.push('年龄：' + age);
    if (job) out.push('职业：' + job);
    if (bio) out.push('简介：' + bio);
    if (custom) out.push(custom);

    /* 标题也点名：这是「用户」的卡，和角色的【人设】是两个人 */
    return out.length ? '【关于' + who + '】\n' + out.join('\n') : '';
  }

  Miya.Identity = {
    KEY: KEY,
    load: load,
    save: save,
    patch: patch,
    ensure: ensure,
    name: name,
    avatar: avatar,
    pronoun: pronoun,
    filled: filled,
    prompt: prompt
  };
})();
