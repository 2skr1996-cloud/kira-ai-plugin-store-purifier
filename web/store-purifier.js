/*!
 * 商店净化 · Store Purifier —— 过滤商店列表，整理已安装的插件
 * 由 KiraAI 插件 kira-ai-plugin-store-purifier（v3.1.0）注入，也可手动单独挂载
 * 功能：
 *   1) 商店过滤已安装项和手动隐藏项；评论留在左侧，隐藏按钮紧挨安装。
 *   2) 不感兴趣页支持查看详情、评论、恢复和按 12 张分页。
 *   3) 插件页支持本地分组、拖拽排序和紧凑显示，沿用原生管理操作。
 * 隐藏名单只保存在当前浏览器 localStorage。
 */
(function () {
  'use strict';

  if (window.__storePurifier) return;
  window.__storePurifier = { version: '3.1.0' };

  // 2.x 的旧版脚本若还挂在这个页面上（旧 index.html 缓存 / 曾手动挂载过），
  // 它插进来的按钮与面板用的是 kn-ni- 前缀；先拆干净再接管，免得出现两排按钮。
  // 旧脚本自己的幂等守卫是 window.__kiraNotInterested，这里不复用，直接覆盖其界面。
  (function dropLegacyUi() {
    var staleIds = ['kn-ni-tab', 'kn-ni-panel', 'kn-ni-style', 'kn-ni-toast'];
    for (var i = 0; i < staleIds.length; i++) {
      var node = document.getElementById(staleIds[i]);
      if (node && node.parentNode) node.parentNode.removeChild(node);
    }
    var staleBtns = document.querySelectorAll('[data-kn-ni]');
    for (var j = 0; j < staleBtns.length; j++) {
      if (staleBtns[j].parentNode) staleBtns[j].parentNode.removeChild(staleBtns[j]);
    }
  })();

  var LS_KEY = 'kira.pluginStore.notInterested.v1';
  var TAB_ID = 'ksp-tab';
  var PANEL_ID = 'ksp-panel';
  var BTN_ATTR = 'data-ksp';

  var TAB_BASE = 'px-3 py-2 text-sm font-medium border-b-2 focus:outline-none transition-colors duration-150';
  var TAB_ON = 'border-blue-600 dark:border-blue-500 text-blue-600 dark:text-blue-500';
  var TAB_OFF = 'border-transparent text-theme-subtle text-theme-subtle-hover hover:border-gray-300 dark:hover:border-gray-600';
  var BTN_NEUTRAL = 'px-3 py-1.5 text-xs font-medium rounded-md border border-gray-300 text-theme-body hover:bg-gray-50 dark:border-gray-600 dark:hover:bg-gray-800 transition-colors';
  // 自建卡片的主要操作与官方商店按钮同色。
  var BTN_PRIMARY = 'px-3 py-1.5 text-xs font-medium rounded-md border border-blue-300 text-blue-600 hover:bg-blue-50 dark:border-blue-600 dark:text-blue-400 dark:hover:bg-blue-900/30 transition-colors';
  // 注入到官方卡片上的「不感兴趣」按钮：与「安装」同款蓝色描边。
  // 原来用的是灰底 BTN_NEUTRAL，白卡上 hover 只从 #fff 变成 #f9fafb，几乎看不出来，
  // 用户会以为"这个按钮没有动效"；蓝色 hover 才有和「安装」一样的反馈。
  // ksp-btn 负责过渡 / 按压 / 焦点环，样式写在自己的 <style> 里（官方 dist 是静态编译
  // 产物，Tailwind 已 purge，指望它的工具类随时会失效）。
  var BTN_MARK = BTN_PRIMARY + ' ksp-btn';
  // 二次确认态换成自有配色，避开 BTN_PRIMARY 的 hover 工具类（优先级更高，会盖掉背景色）
  var BTN_MARK_ARMED = 'px-3 py-1.5 text-xs font-medium rounded-md border ksp-btn ksp-btn-armed';
  var PAGE_BTN = 'px-3 py-1.5 text-sm font-medium rounded-md border border-gray-300 text-theme-body hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-gray-600 dark:hover:bg-gray-800';
  // 标签胶囊：官方详情弹窗与自建卡片用同一套配色，只差字号
  var TAG_CHIP = 'inline-block rounded-full bg-blue-50 px-2 py-0.5 font-medium text-blue-600 dark:bg-blue-900/30 dark:text-blue-400';
  // 与官方 PluginView.vue 的 STORE_PAGE_SIZE 保持一致
  var STORE_PAGE_SIZE = 12;
  // 官方拉取插件商店列表的接口（webui/frontend/src/api/pluginStore.ts:47）
  var STORE_URL = '/api/plugin-store/fetch';

  // ---------------------------------------------------------------- 文案
  function lang() {
    try {
      var l = localStorage.getItem('language');
      if (l === 'zh' || l === 'en') return l;
    } catch (e) { /* ignore */ }
    return String(navigator.language || '').toLowerCase().indexOf('zh') === 0 ? 'zh' : 'en';
  }
  var TEXT = {
    zh: {
      tab: '不感兴趣',
      comments: '评论',
      commentError: '暂时无法打开该插件的评论，请刷新商店后重试。',
      storeTab: '插件商店',
      mark: '不感兴趣',
      undo: '取消不感兴趣',
      restoreAndGo: '恢复并前往商店',
      installed: '已安装',
      update: '更新',
      empty: '还没有标记为「不感兴趣」的插件',
      emptyHint: '在插件商店点击卡片上的「不感兴趣」即可收纳到这里',
      refreshHint: '已恢复。如未显示，请稍后在插件商店点「刷新」。',
      close: '关闭',
      detailsTitle: '插件详情',
      pluginId: '插件 ID',
      version: '版本',
      author: '作者',
      repoUrl: '仓库链接',
      category: '分类',
      coreVersion: 'KiraAI 版本',
      tags: '标签',
      noDescription: '暂无描述',
      prevPage: '上一页',
      nextPage: '下一页',
      clearAll: '清空名单',
      clearConfirm: '确定清空「不感兴趣」名单？清空后未安装的插件都会回到商店。',
      cleared: '名单已清空，正在重新加载插件商店',
      listChanged: '名单已在其他页面更改，已保留最新记录',
      saveFailed: '名单保存失败（本地存储不可写），请稍后重试',
      confirm: '确认隐藏'
    },
    en: {
      tab: 'Not interested',
      comments: 'Comments',
      commentError: 'Comments are unavailable. Refresh the store and try again.',
      storeTab: 'Plugin Store',
      mark: 'Not interested',
      undo: 'Undo not interested',
      restoreAndGo: 'Restore and go to store',
      installed: 'Installed',
      update: 'Update',
      empty: 'No plugins marked as "not interested" yet',
      emptyHint: 'Click "Not interested" on a store card to collect it here',
      refreshHint: 'Restored. If the plugin is missing, refresh the store when ready.',
      close: 'Close',
      detailsTitle: 'Plugin Details',
      pluginId: 'Plugin ID',
      version: 'Version',
      author: 'Author',
      repoUrl: 'Repository',
      category: 'Category',
      coreVersion: 'KiraAI Version',
      tags: 'Tags',
      noDescription: 'No description',
      prevPage: 'Previous',
      nextPage: 'Next',
      clearAll: 'Clear list',
      clearConfirm: 'Clear the "not interested" list? Uninstalled plugins will return to the store.',
      cleared: 'List cleared, reloading the plugin store',
      listChanged: 'The list changed in another tab. Newer entries were kept.',
      saveFailed: 'Could not save the list (local storage unavailable). Please try again.',
      confirm: 'Confirm?'
    }
  };
  // 当前语言的文案表
  function T() { return TEXT[lang()] || TEXT.en; }
  var langSeen = lang();
  // 界面语言切换后：商店卡片上的按钮是建卡时写死的文案，摘掉让下一轮按新语言重建；
  // 自建页则整页重渲染（标签文案由 ensureTab 每轮自行更新）
  function syncLanguage() {
    var now = lang();
    if (now === langSeen) return;
    langSeen = now;
    // 标签文案平时由 ensureTab 每轮更新，但切语言通常只走快同步这条捷径，这里顺手改掉
    var tabBtn = document.getElementById(TAB_ID);
    if (tabBtn) tabBtn.textContent = T().tab;
    // 按钮马上要被摘掉重建，确认态挂在旧节点上必须先收回
    disarmConfirm();
    var old = document.querySelectorAll('[' + BTN_ATTR + ']');
    for (var i = 0; i < old.length; i++) {
      if (old[i].parentNode) old[i].parentNode.removeChild(old[i]);
    }
    if (mineActive) renderMine();
  }

  // ---------------------------------------------------------------- 状态
  function loadHidden(strict) {
    try {
      var raw = localStorage.getItem(LS_KEY);
      if (raw == null) return {};
      var obj = JSON.parse(raw);
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) return obj;
      if (strict) throw new TypeError('invalid hidden list');
    } catch (e) { if (strict) throw e; }
    return {};
  }
  // Work on a fresh copy so other tabs keep their changes and a failed write is invisible.
  function saveHidden(change) {
    try {
      const next = normalizeHidden(loadHidden(true));
      if (change(next) === false) return false;
      const saved = normalizeHidden(next);
      localStorage.setItem(LS_KEY, JSON.stringify(saved));
      hidden = saved;
      invalidateHiddenIndex();
      return true;
    } catch (e) {
      if (window.console && console.warn) console.warn('[store-purifier] 隐藏名单保存失败:', e);
      toast(T().saveFailed, 'err');
      return false;
    }
  }
  // 同一条记录可能先按「title:名称」存下，商店数据到了又按 id 存一遍。
  // 这里合并成一条（有 id 的优先），否则自建页会把同一个插件列两次。
  // 用无原型对象：插件名/仓库名可能正好是 __proto__、constructor、toString，
  // 普通对象上这些键会命中原型，写入不落地、读取拿到函数/对象，名单随即错乱。
  function nullMap() {
    return Object.create(null);
  }
  function normalizeHidden(raw) {
    const out = nullMap(), groups = new Map();
    // 先按标题收齐证据，再合并旧条目。逐条比较上一条会让同名异仓的结果取决于顺序。
    for (const rec of Object.values(raw || {})) {
      if (!rec || typeof rec !== 'object') continue;
      const id = rec.id == null ? '' : String(rec.id);
      const title = normName(rec.title), repo = repoKey(rec.repo);
      if (id) {
        if (out[id]) continue;
        out[id] = rec;
      }
      if (!title) {
        if (!id && repo) out['repo:' + repo] ??= rec;
        continue;
      }
      let group = groups.get(title);
      if (!group) {
        group = { known:new Set(), legacy:new Map() };
        groups.set(title, group);
      }
      if (id) group.known.add(repo);
      else if (!group.legacy.has(repo)) group.legacy.set(repo, rec);
    }
    for (const {known, legacy} of groups.values()) {
      for (const [repo, rec] of legacy) {
        if (known.has(repo) || (!repo && (known.size || legacy.size > 1))) continue;
        const key = 'title:' + rec.title;
        const alias = out[key] ? 'title-repo:' + JSON.stringify([rec.title, repo]) : key;
        out[alias] = rec;
      }
    }
    return out;
  }
  var hidden = normalizeHidden(loadHidden());

  // ---------------------------------------------------------------- 商店列表观察与过滤
  // Only the current catalog can identify cards. Offline details stay in the saved records.
  var itemsByTitle = nullMap(), itemsById = nullMap(), itemsByRepo = nullMap();
  function repoKey(value) {
    const raw = String(value || '').trim();
    if (!raw) return '';
    let url;
    try { url = new URL(raw); } catch (_) { return raw; }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return raw;
    return url.href.replace(/\/+$/, '').replace(/\.git$/i, '');
  }
  function conflictingRepos(a, b) {
    return !!(a && b && repoKey(a) !== repoKey(b));
  }
  function ingestItems(list) {
    invalidateHiddenIndex();
    upgradeDirty = true;
    itemsByTitle = nullMap(); itemsById = nullMap(); itemsByRepo = nullMap();
    for (const item of list) {
      if (!item || !pluginId(item.id)) continue;
      // 重复 ID 不能按返回顺序挑一个，标题或仓库回退也不能绕开这个限制。
      itemsById[item.id] = item.id in itemsById ? null : item;
      for (const title of new Set(nameCandidates(item).map(normName))) {
        if (title) (itemsByTitle[title] ||= []).push(item);
      }
      const repo = repoKey(item.repo);
      if (repo && !(repo in itemsByRepo)) itemsByRepo[repo] = item;
      else if (repo && itemsByRepo[repo]?.id !== item.id) itemsByRepo[repo] = null;
    }
  }
  function matchesTitle(item, title) {
    return !!item && nameCandidates(item).some(name => normName(name) === normName(title));
  }
  // 粗判响应是不是商店列表，避免把别的数组当商店数据
  function looksLikeStoreItems(data) {
    return Array.isArray(data) && data.length > 0 && data[0] && typeof data[0] === 'object' && ('version' in data[0] || 'author' in data[0]);
  }

  // Observe Kira's own list responses; never request credentials or change installed data.
  var installedById = null;
  var noDiscussion = nullMap();
  var installRevision = 0;
  var observedRevision = 0;
  var queueSettled = false, queueRequested = false;
  var refilterTimer = null;
  var commentFrame = window.frameElement && window.frameElement.__kspCommentTarget;

  function pluginId(value) {
    return typeof value === 'string' && value.trim() && value.length <= 200 && !/[\x00-\x1f\x7f]/.test(value) ? value : '';
  }
  function observeInstalled(list, revision) {
    if (commentFrame || revision < observedRevision || !Array.isArray(list)) return;
    var next = nullMap();
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      if (!item || !pluginId(item.id) || typeof item.builtin !== 'boolean') return;
      next[item.id] = { builtin: item.builtin };
    }
    var previous = installedById;
    observedRevision = revision;
    installedById = next;
    scheduleInstalled();
    schedule();
    // A late list, installation or removal can change the page count. Never refresh on a mere toggle.
    if (!latestStore?.rows) return;
    var changed = Object.keys(itemsById).some(function (id) {
      return !!(previous && previous[id]) !== !!next[id];
    });
    if (changed && !refilterTimer) {
      refilterTimer = setTimeout(function () {
        refilterTimer = null;
        if (findTabBar()) refreshStore();
      }, 180);
    }
  }
  function installedItem(item) {
    return !!item && (installedById ? !!installedById[item.id] : item.installed === true);
  }
  // 页面销毁后拒收旧结果。同页多个商店请求以发出顺序为准，而非完成顺序。
  var pageEpoch = 0, latestStore = null, queueRevision = 0;
  var commentRequests = nullMap();
  function beginRequest(kind) {
    if (!kind || (!commentFrame && !onPluginPage())) return null;
    if (!commentFrame) releaseDetachedView();
    kind.page = pageEpoch;
    if (kind.store) {
      latestStore = kind;
      if (commentFrame) {
        // 子页重拉清单时，上一批的匹配和评论结果都不能再授权操作。
        commentRequests = nullMap();
        const frame = window.frameElement;
        if (frame) { frame.__kspMatched = null; frame.__kspNoDiscussion = false; }
      }
    }
    else if (kind.queue) {
      kind.queue = ++queueRevision;
      if (!queueRequested) { queueRequested = true; scheduleInstalled(); }
    } else if (kind.discussion) commentRequests[kind.discussion] = kind;
    return kind;
  }
  function currentPage(kind) {
    if (!commentFrame) releaseDetachedView();
    return kind.page === pageEpoch && (commentFrame || onPluginPage());
  }
  function visibleItems(rows) {
    return rows.filter(entry => !installedItem(entry) && !isHiddenItem(entry));
  }
  function setCatalog(kind, rows) {
    if (commentFrame || kind !== latestStore || !currentPage(kind)) return;
    kind.rows = rows;
    ingestItems(rows);
    // 下一次请求可能早于界面重绘，不能丢掉本次已确认的共仓关系。
    upgradeHiddenRecords();
    noDiscussion = nullMap();
    commentRequests = nullMap();
    scheduleInstalled();
    schedule();
  }
  function filterList(kind, arr) {
    if (!currentPage(kind)) return null;
    if (commentFrame && kind !== latestStore) return latestStore?.rows || [];
    if (!Array.isArray(arr) || (arr.length && !looksLikeStoreItems(arr))) {
      setCatalog(kind, []); return null;
    }
    if (commentFrame) {
      const frame = window.frameElement;
      const match = arr.filter(p => p && p.id === commentFrame);
      const valid = frame && match.length === 1 &&
        (!frame.__kspCommentRepo || repoKey(match[0].repo) === frame.__kspCommentRepo);
      if (valid) frame.__kspMatched = commentFrame;
      kind.rows = valid ? match : [];
      return kind.rows;
    }
    // 旧响应仍会被官方视图消费；不能让它把页面和当前索引拆成两份。
    if (kind !== latestStore) return latestStore?.rows ? visibleItems(latestStore.rows) : [];
    setCatalog(kind, arr);
    const keep = visibleItems(arr);
    return keep.length === arr.length ? null : keep;
  }
  // Only the POST that feeds the store needs a transformed response.
  function resourceKind(input, method) {
    if (typeof input === 'string' && !input.includes('plugin') && !input.includes('github/comments')) return null;
    var url;
    try { url = new URL(input, location.href); } catch (e) { return null; }
    if (url.origin !== location.origin) return null;
    const verb = String(method || 'GET').toUpperCase();
    if (url.pathname === STORE_URL) return verb === 'POST' ? { store:true } : null;
    if (verb !== 'GET') return null;
    if (url.pathname === '/api/plugins/tasks') return { queue:true };
    if (url.pathname === '/api/plugins') return { revision: ++installRevision };
    if (url.pathname === '/api/github/comments') {
      var id = pluginId(url.searchParams.get('plugin_id'));
      if (id) return { discussion: id };
    }
    return null;
  }
  function observeResponse(kind, data) {
    if (!currentPage(kind)) return;
    if (kind.queue) {
      if (kind.queue !== queueRevision || !Array.isArray(data)) return;
      const empty = data.length === 0;
      if (queueSettled !== empty) { queueSettled = empty; scheduleInstalled(); }
      return;
    }
    const id = kind.discussion;
    if (!id) return observeInstalled(data, kind.revision);
    if (commentRequests[id] !== kind || !data || !Array.isArray(data.nodes)) return;
    delete commentRequests[id];
    if (data.discussion !== null && (!data.discussion || typeof data.discussion !== 'object')) return;
    const unavailable = data.discussion === null;
    if (commentFrame) {
      const frame = window.frameElement;
      if (id === commentFrame && frame?.__kspMatched === id) frame.__kspNoDiscussion = unavailable;
      return;
    }
    updateDiscussion(id, unavailable);
  }
  function updateDiscussion(id, unavailable) {
    if (!!noDiscussion[id] === unavailable) return;
    if (unavailable) noDiscussion[id] = true;
    else delete noDiscussion[id];
    // 结果也可能在其他标签页可见时返回，不能复用旧的名单按钮。
    const grid = document.querySelector("#ksp-panel [data-ksp-grid]");
    if (grid) grid.__kspView = null;
    if (mineActive) renderMine();
    schedule();
  }

  // For read-only endpoints leave native XHR properties and object identity untouched.
  function observeXHR(xhr, kind) {
    const receive = () => {
      if (xhr.readyState !== 4) return;
      xhr.removeEventListener('readystatechange', receive);
      if (kind.store) {
        if (xhr.status !== 200) setCatalog(kind, []);
        return;
      }
      if (xhr.status !== 200) return;
      try {
        if (xhr.responseType === 'json') observeResponse(kind, xhr.response);
        else if (!xhr.responseType || xhr.responseType === 'text') observeResponse(kind, JSON.parse(xhr.responseText));
      } catch (_) { /* Leave malformed data to the host. */ }
    };
    xhr.addEventListener('readystatechange', receive);
    return receive;
  }

  try {
    var XHR = window.XMLHttpRequest;
    if (XHR && XHR.prototype) {
      var origOpen = XHR.prototype.open;
      var origSend = XHR.prototype.send;
      var textDesc = Object.getOwnPropertyDescriptor(XHR.prototype, 'responseText');
      var respDesc = Object.getOwnPropertyDescriptor(XHR.prototype, 'response');
      var requests = new WeakMap();
      XHR.prototype.open = function (method, url) {
        const previous = requests.get(this);
        if (previous?.listen) this.removeEventListener('readystatechange', previous.listen);
        if (previous?.own) delete this[previous.own];
        requests.delete(this);
        const result = origOpen.apply(this, arguments);
        const kind = resourceKind(url, method);
        if (kind) requests.set(this, kind);
        return result;
      };
      XHR.prototype.send = function () {
        const self = this, kind = beginRequest(requests.get(self));
        if (!kind) return origSend.apply(self, arguments);
        kind.listen = observeXHR(self, kind);
        if (!kind.store) return origSend.apply(self, arguments);
        let handled = false, result;
        function observe(key, desc, json) {
          if (!desc || !desc.get) return;
          Object.defineProperty(self, key, { configurable: true, get: function () {
            var raw = desc.get.call(self);
            if (self.readyState !== 4 || self.status !== 200 || requests.get(self) !== kind) return raw;
            if (!handled) {
              handled = true;
              try {
                var changed = filterList(kind, json ? raw : JSON.parse(raw));
                if (changed) result = json ? changed : JSON.stringify(changed);
              } catch (_) {
                if (!kind.rows) setCatalog(kind, []); // 非法响应仍原样交给官方。
              }
            }
            return result === undefined ? raw : result;
          } });
          kind.own = key;
        }
        try {
          if (!self.responseType || self.responseType === 'text') observe('responseText', textDesc, false);
          else if (self.responseType === 'json') observe('response', respDesc, true);
        } catch (e) { /* Some transports disallow instance getters. */ }
        return origSend.apply(this, arguments);
      };
    }
  } catch (e) { /* DOM-only fallback */ }

  if (window.fetch) {
    var origFetch = window.fetch;
    window.fetch = function (input, init) {
      var kind = beginRequest(resourceKind((input && input.url) || input, (init && init.method) || (input && input.method)));
      var pending = origFetch.apply(this, arguments);
      if (!kind) return pending;
      if (!kind.store) {
        pending.then(res => res.ok && res.clone ? res.clone().json().then(data => observeResponse(kind,data)) : null).catch(() => {});
        return pending;
      }
      return pending.then(async function (res) {
        if (!res.ok || !res.clone) { setCatalog(kind, []); return res; }
        try {
          const keep = filterList(kind, await res.clone().json());
          if (!keep || !window.Response) return res;
          var headers = new Headers(res.headers);
          headers.delete('content-length');
          headers.delete('content-encoding');
          return new Response(JSON.stringify(keep), { status: res.status, statusText: res.statusText, headers: headers });
        } catch (_) {
          if (!kind.rows) setCatalog(kind, []);
          return res;
        }
      }, function (err) {
        setCatalog(kind, []);
        throw err;
      });
    };
  }

  // An isolated, same-origin comments view needs the official UI and only its target row.
  if (commentFrame) return;

  // ---------------------------------------------------------------- DOM 定位
  // 「插件」页、「MCP」页、「技能」页的卡片网格类名与「插件商店」完全一致，
  // 而面板在 DOM 中的顺序又与标签按钮顺序不同，所以绝不能靠"第一个匹配的网格"定位商店。
  // 判定顺序：① 记住的网格仍有效；② 官方商店标签激活时取当前可见的那个；
  //           ③ 商店工具条的「插件源」按钮是商店面板独有特征；④ 判不出就什么都不做。
  var storeGridRef = null;

  // 元素是否属于自建面板（官方卡片与自建卡片结构一致，必须区分）
  function isMineEl(el) {
    return !!(el && el.closest && el.closest('#' + PANEL_ID));
  }
  // 元素自身或祖先是否已被隐藏（含 display:none 与隐藏类）
  function hiddenInTree(el) {
    var node = el;
    var guard = 0;
    while (node && node.nodeType === 1 && guard++ < 60) {
      if (node.classList && node.classList.contains('ksp-hide-store')) return true;
      // 直接读 inline display：没写过 style 属性的元素也能判，不依赖属性字符串
      if (node.style && node.style.display === 'none') return true;
      node = node.parentElement;
    }
    return false;
  }
  // 页面上所有「商店式三栏网格」候选（排除自建页）
  function gridCandidates() {
    var out = [];
    var grids = document.querySelectorAll('div.grid');
    for (var i = 0; i < grids.length; i++) {
      // 变量别叫 el：会遮蔽全局的 el(tag, cls, txt) 工厂
      var box = grids[i];
      if (isMineEl(box)) continue; // 自建面板的网格类名与官方一致，必须排除
      var cls = String(box.className || '');
      if (cls.indexOf('grid-cols-1') >= 0 && cls.indexOf('sm:grid-cols-2') >= 0 && cls.indexOf('lg:grid-cols-3') >= 0) out.push(box);
    }
    return out;
  }
  // 官方「插件商店」标签当前是否高亮
  function storeTabActive() {
    var tb = findTabBar();
    if (!tb) return false;
    var cls = tb.store.classList;
    return cls.contains('border-[var(--color-tab-active-border)]') ||
      cls.contains('border-blue-600') || cls.contains('border-blue-500');
  }
  // 从元素向上找到标签栏同级的官方面板容器
  function panelOf(el) {
    var tb = findTabBar();
    if (!el || !tb || !tb.bar.parentElement) return null;
    var host = tb.bar.parentElement;
    var node = el;
    var guard = 0;
    while (node && node.parentElement && node.parentElement !== host && guard++ < 40) node = node.parentElement;
    if (!node || node === tb.bar || node.parentElement !== host) return null;
    return node;
  }
  // 按文案在子树里找第一颗按钮：标签栏、刷新按钮、「插件源」探针都靠它
  function findButton(root, test) {
    var btns = root ? root.querySelectorAll('button') : [];
    for (var i = 0; i < btns.length; i++) {
      if (test(btns[i])) return btns[i];
    }
    return null;
  }
  // 商店面板独有特征：工具条上有「插件源」按钮
  function hasSourceButton(panel) {
    return !!findButton(panel, function (b) {
      var t = String(b.textContent || '');
      return t.indexOf('插件源') >= 0 || /\bsources?\b/i.test(t);
    });
  }
  // 处于显示状态的官方面板（v-show 一定会写 inline style，这正是面板特征）
  function visiblePanels() {
    var tb = findTabBar();
    var host = tb ? tb.bar.parentElement : null;
    if (!host) return [];
    var out = [];
    var seenBar = false;
    var kids = host.children;
    for (var i = 0; i < kids.length; i++) {
      var child = kids[i];
      if (child === tb.bar) { seenBar = true; continue; }
      if (!seenBar || child.tagName !== 'DIV' || child.id === PANEL_ID) continue;
      // 用 inline display 判可见：初次渲染的 v-show 面板可能压根没有 style 属性，
      // 按属性存在性判断会漏掉它，切到自建页时官方那个面板就会留在原地
      if (child.style.display === 'none') continue;
      out.push(child);
    }
    return out;
  }
  function storeGrid() {
    if (storeGridRef && storeGridRef.isConnected && !isMineEl(storeGridRef)) return storeGridRef;
    var cands = gridCandidates();
    var i;
    if (storeTabActive()) {
      for (i = 0; i < cands.length; i++) {
        if (!hiddenInTree(cands[i])) { storeGridRef = cands[i]; return storeGridRef; }
      }
    }
    for (i = 0; i < cands.length; i++) {
      if (hasSourceButton(panelOf(cands[i]))) { storeGridRef = cands[i]; return storeGridRef; }
    }
    return null;
  }
  // 当前商店网格里的卡片节点（与官方卡片同构：role=button + tabindex=0）
  function storeCards() {
    var grid = storeGrid();
    if (!grid) return [];
    var out = [];
    var kids = grid.children;
    for (var i = 0; i < kids.length; i++) {
      // 变量别叫 el：会遮蔽全局的 el(tag, cls, txt) 工厂
      var node = kids[i];
      if (node.tagName === 'DIV' && node.getAttribute('role') === 'button' && node.getAttribute('tabindex') === '0') out.push(node);
    }
    return out;
  }
  // 标签栏定位结果缓存：querySelectorAll('button') 会扫全页（几百个按钮），
  // 而 storeTabActive / panelOf / visiblePanels 每轮都要用，缓存后每轮只查一次。
  var tabBarCache = null;

  function findTabBar() {
    // 微任务可能先于观察器发现整页被替换。不要先覆盖旧标签栏引用。
    releaseDetachedView();
    if (tabBarCache) {
      try {
        if (tabBarCache.bar && tabBarCache.bar.isConnected && tabBarCache.store && tabBarCache.store.isConnected) return tabBarCache;
      } catch (e) { /* ignore */ }
      tabBarCache = null;
    }
    var labels = [TEXT.zh.storeTab, TEXT.en.storeTab];
    var hit = findButton(document, function (b) {
      if (labels.indexOf(String(b.textContent || '').trim()) < 0) return false;
      var bar = b.parentElement;
      if (!bar) return false;
      return (bar.querySelectorAll(':scope > button').length || bar.querySelectorAll('button').length) >= 3;
    });
    if (!hit) return null;
    tabBarCache = { bar: hit.parentElement, store: hit };
    return tabBarCache;
  }
  // 商店网格所在的官方面板
  function storePanel() {
    var grid = storeGrid();
    return grid ? panelOf(grid) : null;
  }

  // ---------------------------------------------------------------- 工具
  function text(card, sel) {
    var el = card.querySelector(sel);
    return el ? String(el.textContent || '').trim() : '';
  }
  // 官方卡片各字段选择器（与 PluginCard.vue 的类名对齐）
  function cardTitle(card) { return text(card, 'div.text-base.font-semibold'); }
    // 版本 / 作者行只取纯文本节点：官方在「有更新」时于同一行末尾塞一个角标 span，
  // 连它一起取会把「作者B 可更新」当成作者名存进名单、也会污染版本号匹配
  // 与官方的文字排版一致。中点也可能是作者或版本本身的一部分。
  function subtitle(version, author) {
    return [version && 'v' + version, author].filter(Boolean).join(' · ');
  }
  function compactText(value) {
    return value.replace(/\s+/g, ' ').trim();
  }

  function cardSub(card) {
    // 官方的核心版本要求是另一行，即使没有版本或作者也不能拿它做身份判断。
    var box = card.querySelector('div.mt-1.text-xs.text-theme-subtle');
    if (!box) return '';
    var out = '';
    for (var i = 0; i < box.childNodes.length; i++) {
      var n = box.childNodes[i];
      if (n.nodeType === 3) out += n.nodeValue;
    }
    return compactText(out);
  }
  function cardDesc(card) { return text(card, 'p.text-sm'); }
  function cardIcon(card) {
    var img = card.querySelector('div.flex.h-10.w-10 img') || card.querySelector('img');
    return img ? String(img.getAttribute('src') || '') : '';
  }
  function cardTags(card) {
    var spans = card.querySelectorAll('div.flex.flex-wrap.gap-1\\.5 > span');
    var out = [];
    for (var i = 0; i < spans.length; i++) {
      var v = String(spans[i].textContent || '').trim();
      if (v) out.push(v);
    }
    return out;
  }
  // 插件所有可能显示名（含各语言 display_name）
  function nameCandidates(item) {
    var out = [];
    if (item && item.name) out.push(String(item.name).trim());
    if (item && item.display_name) out.push(String(item.display_name).trim());
    var loc = (item && item.locales) || {};
    for (var k in loc) {
      if (Object.prototype.hasOwnProperty.call(loc, k) && loc[k] && loc[k].display_name) out.push(String(loc[k].display_name).trim());
    }
    return out;
  }
  // 两个图标地址是否指向同一张图（商店给的可能是相对路径，卡片上是绝对 URL）
  function sameIcon(a, b) {
    var pick = function (v) {
      var s = String(v || '').split(/[?#]/)[0];
      var cut = s.lastIndexOf('/');
      return cut >= 0 ? s.slice(cut + 1) : s;
    };
    var x = pick(a);
    var y = pick(b);
    return !!x && x === y;
  }
  // 卡片按官方当前语言显示；历史名单仍可用任意语言的旧名核对。
  function displayField(item, locale, field, fallback) {
    const value = item.locales?.[locale]?.[field] || item[field] || fallback;
    return String(value || '').trim();
  }
  // Vue searches, sorts, then paginates. A visual position is never a plugin ID.
  function matchItem(card, pool) {
    const link = card.querySelector(':scope > :first-child a[href]');
    const repo = repoKey(link?.getAttribute('href'));
    if (repo) pool = pool.filter(item => repoKey(item.repo) === repo);
    // 官方只在版本和作者都缺失时省略这一行；空行同样是匹配条件。
    const sub = cardSub(card);
    pool = pool.filter(it => compactText(subtitle(it.version, it.author)) === sub);
    if (!pool.length) return null;
    // 唯一候选也可能是尚未重绘的旧语言卡片。
    // 从同一个候选集合提取证据。不能让唯一的文字匹配跳过相反的图标证据。
    const locale = lang(), desc = cardDesc(card), icon = cardIcon(card);
    let icons = [];
    if (icon) {
      icons = pool.filter(it => it.icon === icon || it.icon_dark === icon);
      if (!icons.length) icons = pool.filter(it => sameIcon(icon, it.icon) || sameIcon(icon, it.icon_dark));
    }
    const title = normName(cardTitle(card));
    const hasDescription = pool.some(it => displayField(it, locale, 'description'));
    const matches = (icons.length ? icons : pool).filter(it =>
      normName(displayField(it, locale, 'display_name', it.name)) === title &&
      (!hasDescription || displayField(it, locale, 'description') === desc));
    return matches.length === 1 ? matches[0] : null;
  }
  // 官方按 ID 建卡。清单先到而旧 DOM 还在时，不把这张卡重新认成别的插件。
  const cardBindings = new WeakMap();
  function keyOf(card) {
    const title = cardTitle(card);
    if (!title) return null;
    const pool = itemsByTitle[normName(title)];
    const item = pool && matchItem(card, pool);
    if (latestStore && (!latestStore.rows || !item || !itemsById[item.id])) return null;
    if (item) {
      const bound = cardBindings.get(card);
      if (bound && bound.id !== item.id) return null;
      // 官方按 ID 复用节点。只有页面上的仓库链接也已更新，才接管同 ID 的新卡。
      if (bound?.repo && repoKey(bound.repo) !== repoKey(item.repo)) {
        const href = card.querySelector(':scope > :first-child a[href]')?.getAttribute('href');
        if (!href || repoKey(href) !== repoKey(item.repo)) return null;
      }
      if (!bound || bound.repo !== item.repo) cardBindings.set(card, {id:item.id, repo:item.repo});
    }
    const key = item ? item.id : 'title:' + title;
    const repo = item?.repo || card.querySelector(':scope > :first-child a[href]')?.getAttribute('href');
    return { key, item, title, repo };
  }
  function hiddenEntry(info) {
    if (!info) return false;
    if (info.item) return isHiddenItem(info.item);
    const old = hiddenIndex().unique[normName(info.title)];
    return !!old && !conflictingRepos(old.repo, info.repo);
  }
  // 把卡片内容与商店条目揉成一条可离线渲染的记录
  function snapshot(card, item, title) {
    // 有清单时保留原字段；无清单只能按官方首个分隔符拆，不能再截断作者。
    const sub = item ? '' : cardSub(card);
    const fallback = /^v([^\s]+)(?: · (.*))?$/.exec(sub);
    var snap = {
      id: item && item.id != null ? String(item.id) : null,
      title: title || cardTitle(card),
      version: item ? item.version || '' : fallback?.[1] || '',
      author: item ? item.author || '' : fallback ? fallback[2] || '' : sub,
      description: (item && item.description) || cardDesc(card) || '',
      repo: item?.repo || card.querySelector(':scope > :first-child a[href]')?.getAttribute('href') || null,
      icon: (item && item.icon) || cardIcon(card) || '',
      tags: (item && item.tags) || cardTags(card) || [],
      hiddenAt: Date.now()
    };
    // Keep only the extra fields the offline details dialog needs.
    // 共仓是已知事实；切到只列出兄弟插件的源时不能再把它当作独占仓库。
    if (sharedRepo(item)) snap.sharedRepo = true;
    if (item) snap.raw = { core_version: item.core_version, category_name: item.category_name, category: item.category };
    return snap;
  }

  // 新请求未完成时，不能借用旧源做迁移、详情或新操作。
  function recordItem(rec) {
    return latestStore && !latestStore.rows ? null : catalogItem(rec);
  }
  function catalogItem(rec) {
    const byId = rec.id != null && itemsById[rec.id];
    if (byId === null) return null;
    if (byId) {
      if (conflictingRepos(rec.repo, byId.repo)) return null;
      if (rec.title && !(rec.repo && byId.repo) && !matchesTitle(byId, rec.title)) return null;
      return byId;
    }
    if (rec.repo) {
      const item = itemsByRepo[repoKey(rec.repo)];
      if (rec.id != null && (rec.sharedRepo || (item && hidden[item.id]))) return null;
      return item && itemsById[item.id] && (!rec.title || matchesTitle(item, rec.title)) ? item : null;
    }
    if (rec.id != null || !rec.title) return null;
    const pool = itemsByTitle[normName(rec.title)];
    return pool?.length === 1 ? itemsById[pool[0].id] : null;
  }

  // Refresh display metadata only. Installation belongs to the official store.
  function liveRecord(rec, it) {
    if (!it) return rec;
    var merged = {};
    for (var k in rec) {
      if (Object.prototype.hasOwnProperty.call(rec, k)) merged[k] = rec[k];
    }
    if (it.version) merged.version = it.version;
    if (!merged.repo && it.repo) merged.repo = it.repo;
    merged.raw = it;
    return merged;
  }

  // 自建页卡片点击 → 打开与官方同款详情弹窗。
  // 存下来的记录字段名与 showDetails 读的完全一致（id/title/version/…），直接传即可，
  // 不用再摊平一层；缺 raw 的早期记录也能开，只是少 KiraAI 版本与分类两行。
  function openDetails(snap) {
    if (snap) showDetails(snap);
  }

  // ---------------------------------------------------------------- 详情弹窗（官方桥拿不到时的等价实现）
  var dlgWrap = null;

  function onDlgKey(ev) {
    if (ev && ev.key === 'Escape') closeDetails();
  }

  // 关闭详情弹窗并解绑全局监听
  function closeDetails() {
    if (dlgWrap && dlgWrap.parentNode) dlgWrap.parentNode.removeChild(dlgWrap);
    dlgWrap = null;
    document.removeEventListener('keydown', onDlgKey, true);
  }

  // 弹窗右上角的 × 图标（内联 SVG，不依赖图标库）
  function svgCloseIcon() {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.8');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('class', 'w-6 h-6');
    var p1 = document.createElementNS(ns, 'path');
    p1.setAttribute('d', 'M6 6l12 12');
    var p2 = document.createElementNS(ns, 'path');
    p2.setAttribute('d', 'M18 6L6 18');
    svg.appendChild(p1);
    svg.appendChild(p2);
    return svg;
  }

  // 详情弹窗里的一行「字段名 + 值」
  function dlRow(term, valueClass, child) {
    var box = el('div');
    box.appendChild(el('dt', 'text-theme-subtle', term));
    var dd = el('dd', valueClass || 'mt-1 text-theme-high');
    if (child && child.nodeType === 1) dd.appendChild(child);
    else dd.textContent = String(child == null ? '' : child);
    box.appendChild(dd);
    return box;
  }

  // 标签胶囊组：详情弹窗带「标签」小标题、卡片不带，只差外层与字号
  function tagChips(tags, boxCls, chipCls) {
    var box = el('div', boxCls);
    for (var i = 0; i < tags.length; i++) box.appendChild(el('span', chipCls, String(tags[i])));
    return box;
  }

  // 复刻官方详情弹窗（PluginView.vue:928-988，Modal content-class="max-w-4xl"）：
  // 垂直+水平居中、遮罩 black/50、面板 max-w-4xl 且限高 90vh、头部「插件详情」+ 插件名 + ✕、
  // 主体 = 描述 + 两列字段表（插件 ID / 版本 / 作者 / 仓库链接 / 分类 / KiraAI 版本）+ 标签。
  // 官方 README 区只对「已安装」插件有内容（README 取自本地插件目录），故这里同样不显示。
  function showDetails(snap) {
    closeDetails();
    var tx = T();
    var item = snap || {};
    var raw = item.raw || {};
    var idText = item.id != null ? String(item.id) : '';
    var version = item.version || raw.version || '';
    var author = item.author || raw.author || '';
    var description = item.description || raw.description || '';
    var repo = item.repo || raw.repo || '';
    var tags = item.tags || raw.tags || [];
    var coreVersion = raw.core_version || item.core_version || '';
    var category = raw.category_name || raw.category || '';

    var wrap = el('div', 'fixed inset-0 flex items-center justify-center');
    wrap.setAttribute('data-ksp-dlg', '1');
    // 屏幕阅读器要知道这是个模态弹窗（官方 Modal 也会带同样语义）
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.setAttribute('aria-label', tx.detailsTitle);
    wrap.style.zIndex = '99999';

    var overlay = el('div', 'absolute inset-0');
    overlay.style.background = 'rgba(0, 0, 0, 0.5)';
    wrap.appendChild(overlay);

    var panel = el('div', 'relative w-full mx-4 max-w-4xl');
    var box = el('div', 'bg-white dark:bg-gray-900 rounded-lg shadow-xl w-full flex flex-col overflow-hidden');
    box.style.maxHeight = '90vh';

    var head = el('div', 'flex items-start justify-between px-6 py-4 border-b border-gray-200 dark:border-gray-700');
    var hleft = el('div', 'min-w-0 pr-4');
    hleft.appendChild(el('h3', 'text-lg font-semibold text-theme-strong', tx.detailsTitle));
    hleft.appendChild(el('p', 'mt-1 text-sm text-theme-subtle break-words', item.title || idText));
    head.appendChild(hleft);
    var closeBtn = el('button', 'flex-shrink-0 text-theme-faint text-theme-faint-hover');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', tx.close);
    closeBtn.appendChild(svgCloseIcon());
    closeBtn.addEventListener('click', function (ev) { ev.preventDefault(); ev.stopPropagation(); closeDetails(); });
    head.appendChild(closeBtn);
    box.appendChild(head);

    var body = el('div', 'px-6 py-5 flex-1 min-h-0 overflow-y-auto space-y-5');
    if (description) body.appendChild(el('p', 'whitespace-pre-wrap text-sm leading-6 text-theme-supporting', description));
    else body.appendChild(el('p', 'text-sm text-theme-faint', tx.noDescription));

    var dl = el('dl', 'grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2 text-sm');
    if (idText) dl.appendChild(dlRow(tx.pluginId, 'mt-1 font-mono break-all text-theme-high', idText));
    if (version) dl.appendChild(dlRow(tx.version, null, 'v' + version));
    if (author) dl.appendChild(dlRow(tx.author, null, author));
    if (repo) {
      // 仓库地址来自第三方商店 JSON：只给 http(s) 链接，其它协议（javascript:/data:）当纯文本显示
      var repoVal = repo;
      if (/^https?:\/\//i.test(repo)) {
        repoVal = document.createElement('a');
        repoVal.setAttribute('href', repo);
        repoVal.setAttribute('target', '_blank');
        repoVal.setAttribute('rel', 'noopener noreferrer');
        repoVal.className = 'text-blue-600 hover:text-blue-700 hover:underline dark:text-blue-400 dark:hover:text-blue-300 break-all';
        repoVal.textContent = repo;
      }
      dl.appendChild(dlRow(tx.repoUrl, 'mt-1 break-all', repoVal));
    }
    if (category) dl.appendChild(dlRow(tx.category, null, category));
    if (coreVersion) dl.appendChild(dlRow(tx.coreVersion, null, coreVersion));
    if (dl.children.length) body.appendChild(dl);

    if (tags && tags.length) {
      var tagBox = el('div');
      tagBox.appendChild(el('p', 'text-sm text-theme-subtle', tx.tags));
      tagBox.appendChild(tagChips(tags, 'mt-2 flex flex-wrap gap-1.5', TAG_CHIP + ' text-xs'));
      body.appendChild(tagBox);
    }
    box.appendChild(body);

    panel.appendChild(box);
    wrap.appendChild(panel);

    // 官方 Modal 的关闭规则：按下与抬起都在面板外才算点遮罩（拖选文本不会误关）
    var downOutside = false;
    wrap.addEventListener('mousedown', function (ev) { downOutside = !panel.contains(ev.target); });
    wrap.addEventListener('mouseup', function (ev) {
      if (downOutside && !panel.contains(ev.target)) closeDetails();
      downOutside = false;
    });
    wrap.addEventListener('click', function (ev) { if (ev.target === overlay) closeDetails(); });

    document.body.appendChild(wrap);
    dlgWrap = wrap;
    document.addEventListener('keydown', onDlgKey, true);
  }

  var touched = [];
  // 落盘前重读并比较记录，避免覆盖另一标签页刚刚保存的内容。
  function sameRecord(a, b) {
    return a === b || JSON.stringify(a) === JSON.stringify(b);
  }
  var upgradeDirty = true;
  function sharedRepo(item) {
    return !!item?.repo && itemsByRepo[repoKey(item.repo)] === null;
  }
  // 只有无 ID 的旧名可以合并。已知 ID 只补记后来证实的共仓关系。
  function recordUpdates(records) {
    const groups = new Map();
    for (const [key, rec] of Object.entries(records)) {
      if (rec.id != null) {
        // 同仓是仓库的属性；旧 ID 暂时不在本清单里也要保留这一事实。
        if (!rec.sharedRepo && sharedRepo(rec) && !groups.has(key)) {
          groups.set(key, []);
        }
        continue;
      }
      const item = recordItem(rec);
      if (!item || key === item.id) continue;
      const saved = records[item.id];
      if (saved && (saved.id !== item.id || recordItem(saved) !== item)) continue;
      if (!groups.has(item.id)) groups.set(item.id, []);
      groups.get(item.id).push(key);
    }
    return groups;
  }
  function upgradeHiddenRecords() {
    if (!upgradeDirty || (latestStore && !latestStore.rows)) return;
    upgradeDirty = false;
    const groups = recordUpdates(hidden);
    if (!groups.size) return;
    saveHidden(next => {
      // 在同一份最新快照上校验成员和内容，不把本轮刚合并的键当成别页修改。
      const fresh = recordUpdates(next);
      let changed = false;
      for (const [id, keys] of groups) {
        const saved = next[id];
        if (fresh.get(id)?.length !== keys.length || !sameRecord(saved, hidden[id]) ||
            keys.some(key => !sameRecord(next[key], hidden[key]))) continue;
        // 新别名补全旧资料；已按 ID 保存的字段优先。
        keys.sort((a, b) => (next[a].hiddenAt || 0) - (next[b].hiddenAt || 0));
        let merged = {};
        for (const key of keys) {
          merged = {...merged, ...next[key]};
          delete next[key];
        }
        next[id] = {...merged, ...saved, id, repo:saved?.repo || merged.repo || itemsById[id]?.repo};
        if (sharedRepo(next[id])) next[id].sharedRepo = true;
        changed = true;
      }
      return changed;
    });
  }

  // 一轮里每张卡的「卡片 ↔ 商店条目」匹配只算一次：按钮注入与隐藏判定都要用，
  // 各算一遍等于把 keyOf（几次 querySelector + 名字归一化）跑成两倍。
  function cardInfos() {
    return storeCards().map(card => {
      const row = actionRow(card), info = keyOf(card);
      return { card, row, info, installed:isInstalledCard(row,info) };
    });
  }

  // 把当前页所有已标记卡片隐藏（官方列表重渲染后也要补一次）
  function applyHidden(infos) {
    // 卡片被 Vue 重渲染掉时确认态会挂在脱离文档的按钮上，永远等不到第二次点击
    if (confirmState && !confirmState.btn.isConnected) disarmConfirm();
    upgradeHiddenRecords();
    // 守卫：激活态下面板一旦被置成 display:none，官方面板又被 ksp-hide-store 藏着，
    // 屏幕上就什么都没有了。放在这里是因为 quickSync 的快捷分支只跑 applyHidden
    // （不跑 ensurePanel / applyStoreHidden），搁别处白屏得等 2.5s 轮询才修好。
    var self = document.getElementById(PANEL_ID);
    if (self && mineActive && self.style.display === 'none') self.style.display = '';
    const list = infos || cardInfos();
    const current = touched.length ? new Set(list.map(entry => entry.card)) : null;
    for (var i = touched.length - 1; i >= 0; i--) {
      var node = touched[i];
      if (!node.isConnected) { touched.splice(i, 1); continue; }
      if (current.has(node)) continue;
      const info = keyOf(node);
      if (!hiddenEntry(info) && !isInstalledCard(actionRow(node), info)) {
        node.style.display = '';
        touched.splice(i, 1);
      }
    }
    for (var j = 0; j < list.length; j++) {
      var card = list[j].card;
      if (!card.isConnected) continue;
      if (hiddenEntry(list[j].info) || list[j].installed) {
        // 正在淡出的卡片由 hideCard 的定时器收尾，这里抢先把 display 关掉会看不见动画
        if (!card.classList.contains('ksp-leaving') && card.style.display !== 'none') card.style.display = 'none';
        if (touched.indexOf(card) < 0) touched.push(card);
      } else if (card.style.display === 'none' || card.classList.contains('ksp-leaving')) {
        // 官方重排后可能复用了我们隐藏过的 DOM 节点：不该隐藏的要还原，否则会留下空位
        // （淡出中途被取消同理，得把离场类摘掉，否则卡片停在 opacity:0 上）
        card.classList.remove('ksp-leaving');
        card.style.display = '';
      }
    }
  }

  // 名字比较用的归一化：抹掉首尾与内部多余空白、统一小写
  function normName(v) {
    return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().toLowerCase();
  }

  // 名单的键级索引：商店一次返回上千条，每条都线性扫一遍名单会拖慢官方列表的
  // 首屏渲染（500 条 × 300 条记录 = 15 万次字符串归一化）。名单每次落盘后置空重建。
  var hiddenIdx = null;
  function invalidateHiddenIndex() { hiddenIdx = null; }
  function hiddenIndex() {
    if (hiddenIdx) return hiddenIdx;
    const idx = { items:new Set(), unique:nullMap() };
    for (const rec of Object.values(hidden)) {
      // 请求等待期间用最后确认的清单复核存量评论，真正的删除、换仓仍立即生效。
      const item = catalogItem(rec);
      if (item) idx.items.add(item);
      const title = normName(rec.title);
      if (title) idx.unique[title] = title in idx.unique ? null : rec;
    }
    hiddenIdx = idx;
    return idx;
  }
  function isHiddenItem(item) {
    return hiddenIndex().items.has(item);
  }
  function hideCard(card, item, key, title) {
    if (item && item.id != null) key = String(item.id);
    // id 与标题都拿不到时，这条记录存不住（normalizeHidden 会丢弃它），
    // 那就不要先把卡片藏起来——藏了又冒回来比按钮无效更让人困惑。
    if (key == null || key === '') return;
    const record = snapshot(card, item, title);
    if (!saveHidden(next => {
      // 另一个标签页可能刚占用了该键；不得覆盖其记录。
      if (next[key]) return false;
      next[key] = record;
    })) return;
    if (touched.indexOf(card) < 0) touched.push(card);
    // 名单里多了一条无 id 记录，下一轮试着升级它
    upgradeDirty = true;
    // 卡片当场淡出，160ms 后让网格收拢（本页剩余卡片自动前移；不跨页补位）。
    // 淡出期间卡片还占着位置，applyHidden 看到 ksp-leaving 会跳过它，不抢先把 display 关掉。
    try { card.classList.add('ksp-leaving'); } catch (e) { /* ignore */ }
    setTimeout(function () {
      // 期间被取消（名单还原）时 applyHidden 会摘掉这个类，这里就别再关显示了
      try {
        if (!card.classList.contains('ksp-leaving')) return;
        card.classList.remove('ksp-leaving');
        card.style.display = 'none';
      } catch (e) { /* ignore */ }
    }, 170);
    if (mineActive) renderMine();
  }

  // A filtered response cannot be unfiltered in place. Reuse Kira’s list refresh.
  function refreshStore() {
    var panel = storePanel();
    // The empty and loading states have a toolbar but no grid.
    if (!panel) {
      var tb = findTabBar();
      var host = tb && tb.bar.parentElement;
      if (!host) return false;
      for (var node = tb.bar.nextElementSibling; node; node = node.nextElementSibling) {
        if (node.id !== PANEL_ID && hasSourceButton(node)) { panel = node; break; }
      }
    }
    var btn = findButton(panel, function (b) {
      return /^(刷新|重新加载|refresh|reload)$/i.test(String(b.textContent || '').trim());
    });
    if (!btn || btn.disabled) return false;
    btn.click();
    return true;
  }

  // Only user actions animate. Background sync and first paint stay still.
  function motionOK() {
    return typeof Element.prototype.animate === 'function' &&
      !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }
  function play(node, frames, duration) {
    if (!node || !motionOK()) return null;
    return node.animate(frames, {duration: duration || 180, easing: 'cubic-bezier(.22,1,.36,1)'});
  }
  function rememberLayout(grid) {
    if (!grid || !motionOK()) return null;
    const boxes = new Map();
    for (const node of grid.children) {
      if (node.offsetWidth) boxes.set(node.__kspKey || node, node.getBoundingClientRect());
    }
    return boxes;
  }
  function settleLayout(grid, before, active) {
    if (!before || !motionOK()) return;
    for (const node of grid.children) {
      if (!node.offsetWidth) continue;
      const from = before.get(node.__kspKey || node);
      const to = node.getBoundingClientRect();
      if (!from) {
        play(node, [{opacity:.35, transform:'translateY(-5px)'}, {opacity:1, transform:'none'}]);
        continue;
      }
      const x = from.left - to.left, y = from.top - to.top;
      if (x || y || from.height !== to.height || active === node) {
        const shift = 'translate(' + x + 'px,' + y + 'px)';
        play(node, [{transform:shift + ' scale(.985)',opacity:.82}, {transform:'none',opacity:1}], 210);
      }
    }
  }

  function finishUndo(card) {
    const grid = card && card.parentElement;
    if (!grid || !motionOK()) { renderMine(); return; }
    card.inert = true;
    const exit = play(card, [{opacity:1,transform:'none'}, {opacity:0,transform:'translateY(-4px) scale(.965)'}], 150);
    const done = () => {
      if (card.isConnected && mineActive) renderMine(true);
    };
    exit.finished.then(done,done);
  }

  function receiveHidden(next) {
    hidden = next;
    invalidateHiddenIndex();
    upgradeDirty = true;
    if (!onPluginPage()) return;
    applyHidden();
    if (mineActive) renderMine();
  }
  // 只删用户刚看到的版本，不能因 storage 通知晚到而删掉另一页新写的记录。
  function removeHidden(keys) {
    let conflict;
    const saved = saveHidden(next => {
      let removed = false;
      for (const key of keys) {
        if (!hidden[key] || !sameRecord(next[key], hidden[key])) continue;
        delete next[key];
        removed = true;
      }
      if (!removed) conflict = next;
      return removed;
    });
    if (conflict) {
      receiveHidden(conflict);
      toast(T().listChanged);
    }
    return saved;
  }

  function undoHidden(key, goToStore, card) {
    var record = hidden[key];
    if (!record) return;
    var tb = goToStore && findTabBar();
    if (goToStore && (!tb || tb.store.disabled)) return;
    if (!removeHidden([key])) return;
    applyHidden();
    if (goToStore) renderMine();
    else finishUndo(card);
    if (tb) {
      tb.store.click();
      tb.store.focus();
    }
    if (!refreshStore()) toast(T().refreshHint);
  }
  // 名单与真实数据错配（同名连坐、id 变化）时唯一能自救的出口：
  // 清空后重拉一次商店，一切回到原始状态。
  function clearAllHidden() {
    if (!removeHidden(Object.keys(hidden))) return;
    applyHidden();
    renderMine();
    refreshStore();
    toast(Object.keys(hidden).length ? T().listChanged : T().cleared);
  }

  // Vue 持有原卡片；只给卡片及自有组头设 order，不按分组移动节点。
  var groupView = (function () {
    const key = 'kira.pluginStore.groups.v1', views = new WeakMap();
    let locale;
    const text = (zh, en) => locale === 'zh' ? zh : en;
    const base = id => id === 'builtin' || id === 'ungrouped';
    const title = g => g.id === 'builtin' ? text('默认分组', 'Default') : g.id === 'ungrouped' ? text('未分组', 'Ungrouped') : g.name;
    const validName = (s, groups, except) => typeof s === 'string' && s.trim() && s.length <= 32 &&
      !['默认分组', '未分组', 'default', 'ungrouped'].includes(s.trim().toLowerCase()) &&
      !groups.some(g => g !== except && g.name && g.name.toLowerCase() === s.trim().toLowerCase());

    let currentView = null;
    function readPrefs() {
      try { return localStorage.getItem(key); } catch (_) { return undefined; }
    }
    function load(value) {
      let raw;
      try { raw = JSON.parse(value); } catch (e) { /* 仅在用户实际操作后写回 */ }
      const groups = [], seen = new Set();
      for (const g of raw && Array.isArray(raw.groups) ? raw.groups : []) {
        if (!g || typeof g.id !== 'string' || groups.some(x => x.id === g.id)) continue;
        if (!base(g.id) && (!/^g[1-9][0-9]*$/.test(g.id) || !validName(g.name, groups))) continue;
        const items = [];
        for (const id of Array.isArray(g.items) ? g.items : []) {
          if (typeof id === 'string' && id.trim() && !seen.has(id)) { seen.add(id); items.push(id); }
        }
        groups.push({ id: g.id, name: base(g.id) ? '' : g.name.trim(), folded: g.folded === true, items });
      }
      for (const id of ['builtin', 'ungrouped']) {
        if (!groups.some(g => g.id === id)) groups.push({ id, items: [] });
      }
      return { groups, compact: !!raw && raw.compact === true };
    }

    // Store geometry only: never reuse plugin data or enabled states across loads.
    const layoutKey = 'kira.pluginStore.layout.v1';
    let cachedLayout = null;
    try { cachedLayout = JSON.parse(sessionStorage.getItem(layoutKey)); } catch (_) { /* optional */ }
    if (!Array.isArray(cachedLayout?.counts) || !Array.isArray(cachedLayout?.sizes)) cachedLayout = null;
    function queueAbove() {
      const bar = findTabBar()?.bar;
      const prev = bar?.previousElementSibling;
      return prev?.matches('.relative.mb-4.rounded-lg:has([role=status])') ? prev : null;
    }
    function saveLayout(v) {
      if (!v.grid || v.searching || v.drag || v.frame || !v.entries.size || !window.requestAnimationFrame) return;
      v.frame = window.requestAnimationFrame(() => {
        v.frame = 0;
        if (!v.grid?.isConnected || !v.grid.offsetWidth || v.searching || v.drag) return;
        const panel = v.panel, queue = queueAbove();
        const sizes = [], counts = [];
        for (const group of v.prefs.groups) {
          const members = group.items.map(id => v.entries.get(id)).filter(Boolean);
          counts.push(members.length);
          for (const entry of members) if (entry.card.offsetHeight) sizes.push(entry.card.offsetHeight);
        }
        const shape = {compact:v.prefs.compact,width:panel.clientWidth,counts,sizes,
          queue:queue ? queue.offsetHeight + 16 : (v.reserve ? v.reserveSize : 0)};
        const data = JSON.stringify(shape);
        if (data === JSON.stringify(cachedLayout)) return;
        cachedLayout = shape;
        try { sessionStorage.setItem(layoutKey, data); } catch (_) { /* storage disabled */ }
      });
    }

    function loadingLayout(v) {
      const {panel, prefs} = v;
      const saved = cachedLayout && cachedLayout.compact === prefs.compact ? cachedLayout : null;
      const empty = panel.querySelector(':scope > .py-12');
      const message = empty?.querySelector('p.text-theme-subtle');
      const pending = !v.grid && !v.expired && !v.searching && (!installedById || Object.keys(installedById).length > 0) &&
        /^(未配置插件|No plugins configured)$/i.test(message?.textContent.trim() || '');
      if (v.reserve && (queueAbove() || queueSettled || v.expired || !v.reserve.isConnected)) {
        v.reserve.removeAttribute('data-ksp-reserve');
        v.reserve.style.removeProperty('--ksp-queue-space'); v.reserve = null;
      }
      if (!pending || v.empty !== empty) {
        v.empty?.removeAttribute('data-ksp-wait');
        v.skeleton?.remove(); v.skeleton = v.empty = null;
      }
      if (!pending && !v.reserve && v.deadline) { clearTimeout(v.deadline); v.deadline = 0; }
      if (!pending) return;
      // Reserve space on Kira's tab bar itself. A sibling would hide the arriving queue from queueAbove().
      const tabs = findTabBar().bar;
      const known = cachedLayout?.queue;
      // Before the very first measurement, a collapsed queue is 86px plus its 16px gap.
      const space = Number.isInteger(known) && known >= 0 && known < 600 ? known : (queueRequested ? 102 : 0);
      if (!v.reserve && space && !queueSettled && !queueAbove()) {
        v.reserve = tabs; v.reserveSize = space;
        tabs.style.setProperty('--ksp-queue-space', space + 'px'); tabs.dataset.kspReserve = '';
      }
      if (v.skeleton) return;
      const shell = el('div', 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4');
      shell.dataset.kspLoading = ''; shell.setAttribute('role','status');
      shell.setAttribute('aria-label', text('正在加载插件','Loading plugins'));
      let slots = 0;
      for (const [i,g] of prefs.groups.entries()) {
        const count = g.items.length || (Number.isInteger(saved?.counts?.[i]) ? saved.counts[i] : 0);
        if (!count && g.id === 'builtin') continue;
        const head = el('div'); head.dataset.kspPlaceholderHead = ''; shell.appendChild(head);
        if (g.folded) continue;
        const n = count || (!saved && !prefs.groups.some(g => g.items.length) ? 3 : 0);
        for (let j = 0; j < n && slots < 150; j++) {
          const slot = el('div'); slot.dataset.kspSlot = '';
          const size = saved?.width === panel.clientWidth ? saved.sizes?.[slots] : 0;
          slot.style.height = (Number.isInteger(size) && size >= 40 && size <= 640 ? size : prefs.compact ? 74 : 230) + 'px';
          shell.appendChild(slot); slots++;
        }
      }
      v.empty = empty; v.skeleton = shell; empty.dataset.kspWait = ''; panel.appendChild(shell);
      // Fail open if a different transport never provides a recognizable response.
      clearTimeout(v.deadline);
      v.deadline = setTimeout(() => {
        v.expired = true;
        if (v.skeleton || v.reserve) loadingLayout(v);
      }, 8000);
    }

    function changedElsewhere() {
      toast(text('另一页已更改分组，已重新加载，请重试。', 'Groups changed in another tab. Please try again.'), 'err');
    }
    function adopt(v, value) {
      clearDrag(v);
      v.closeManager?.();
      v.saved = value;
      v.prefs = load(value);
      assignMembers(v);
    }
    function commit(v, active, compactOnly = false) {
      if (v !== currentView || !v.panel.isConnected) return;
      // storage 事件可能晚于点击。显示模式可以单独合入；旧分组操作则不能盲目重放。
      const latest = readPrefs();
      if (latest !== undefined && latest !== v.saved) {
        const compact = v.prefs.compact;
        adopt(v, latest);
        if (!compactOnly) { render(v); changedElsewhere(); return; }
        v.prefs.compact = compact;
      }
      let saved = false;
      try {
        if (latest === undefined) throw new Error("Group preferences unavailable");
        const value = JSON.stringify(v.prefs);
        localStorage.setItem(key, value);
        v.saved = value;
        saved = true;
      } catch (_) { /* 先重绘再提示，否则管理窗口会清空新提示。 */ }
      const before = rememberLayout(v.grid);
      render(v);
      settleLayout(v.grid, before, active);
      if (!saved) {
        const msg = text('浏览器未能保存分组偏好，本次更改仅在当前页面有效。', 'Could not save preferences. Changes apply to this page only.');
        if (v.notice) v.notice.textContent = msg;
        else toast(msg, 'err');
      }
    }

    // 排序只抽出本次移动的一个元素，搜索未命中的成员始终留在原列表里。
    function move(v, src, dest, after) {
      let from = v.prefs.groups, to = from, item = src.group, anchor = dest.group;
      if (!from.includes(item) || !from.includes(anchor)) return false;
      if (src.id != null) {
        const entry = v.entries.get(src.id);
        if (!entry || !!entry.builtin !== (dest.group.id === 'builtin')) return false;
        from = src.group.items; to = dest.group.items; item = src.id; anchor = dest.id;
      }
      if (item === anchor || !from.includes(item) || (anchor != null && !to.includes(anchor))) return false;
      from.splice(from.indexOf(item), 1);
      to.splice(anchor == null ? to.length : to.indexOf(anchor) + Number(!!after), 0, item);
      if (src.id != null && !v.searching) dest.group.folded = false;
      commit(v, src.id == null ? v.headers.get(src.group.id) : v.entries.get(src.id).card);
      return true;
    }

    function clearDrag(v, restore = true) {
      const d = v.drag;
      if (!d) return;
      v.drag = null;
      d.cleanup.abort();
      if (d.scrollFrame) window.cancelAnimationFrame(d.scrollFrame);
      if (d.mark) d.mark.removeAttribute('data-ksp-drop');
      if (restore && d.slots) previewOrder(v,d,null);
      d.node.removeAttribute('data-ksp-origin');
      if (d.ghost) d.ghost.remove();
      if (d.handle.hasPointerCapture?.(d.pointer)) d.handle.releasePointerCapture(d.pointer);
    }

    function lift(v,d) {
      const ghost = el('div'); ghost.dataset.kspPreview = ''; ghost.inert = true;
      ghost.setAttribute('aria-hidden', 'true');
      const rect = d.node.getBoundingClientRect();
      d.dx = d.startX - rect.left; d.dy = d.startY - rect.top;
      d.slots = Array.from(v.nodes.keys(), node => ({node, order:node.style.order, rect:node.getBoundingClientRect()}));
      d.gridBox = v.grid.getBoundingClientRect();
      if (d.src.id != null) {
        if (v.prefs.compact) ghost.dataset.kspCompact = '1';
        const copy = d.node.cloneNode(true);
        copy.removeAttribute('id'); copy.removeAttribute('tabindex');
        copy.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));
        copy.querySelectorAll('[autofocus], [name]').forEach(n => { n.removeAttribute('autofocus'); n.removeAttribute('name'); });
        copy.style.width = ghost.style.width = rect.width + 'px';
        copy.style.height = rect.height + 'px';
        ghost.appendChild(copy);
      } else {
        ghost.dataset.kspHeading = '';
        ghost.appendChild(el('strong', '', d.node.querySelector('[data-ksp-toggle]')?.textContent));
      }
      document.body.appendChild(ghost); d.ghost = ghost;
      d.node.dataset.kspOrigin = '';
      play(ghost, [{opacity:.85,scale:'1'}, {opacity:1,scale:'1.016'}], 110);
    }

    // Shift only CSS order; Vue owns the nodes, and move() is the sole preference writer.
    function previewOrder(v,d,dest) {
      const order = d.slots.map(slot => slot.node);
      if (dest) {
        const ids = v.nodes;
        const moving = d.src.id == null ? order.filter(n => ids.get(n).group === d.src.group) : [d.node];
        const rest = order.filter(n => !moving.includes(n));
        const peers = rest.filter(n => ids.get(n).group === dest.group);
        const anchor = dest.id && d.src.id ? v.entries.get(dest.id).card :
          (d.src.id || d.after ? peers[peers.length-1] : peers[0]);
        const pos = rest.indexOf(anchor) + Number(d.after || !!(d.src.id && !dest.id));
        rest.splice(pos,0,...moving);
        order.splice(0,order.length,...rest);
      }
      const before = rememberLayout(v.grid);
      order.forEach((node,i) => {
        const value = d.slots[i].order;
        if (node.style.order !== value) node.style.order = value;
      });
      settleLayout(v.grid,before);
    }

    function aim(v,d) {
      const {x,y,src} = d;
      // Use the original hit boxes, translated by scrolling, not the moving cards.
      const grid = v.grid.getBoundingClientRect();
      const px = x + d.gridBox.left - grid.left, py = y + d.gridBox.top - grid.top;
      let slot = d.slots.find(({rect:r}) => px >= r.left && px < r.right && py >= r.top && py < r.bottom);
      if (!grid.width) {
        const hit = document.elementFromPoint(x,y)?.closest('[data-ksp-group],[data-ksp-member]');
        slot = d.slots.find(s => s.node === hit);
      }
      d.ghost.style.transform = 'translate3d(' + (x-d.dx) + 'px,' + (y-d.dy) + 'px,0)';
      const dest = slot && v.nodes.get(slot.node);
      const valid = dest && (src.id == null ? src.group !== dest.group : src.id !== dest.id &&
        (src.group.id === 'builtin') === (dest.group.id === 'builtin'));
      const mark = valid ? (src.id == null ? v.headers.get(dest.group.id) : slot.node) : null;
      const after = !!valid && (src.id == null ? py >= slot.rect.top + slot.rect.height/2 :
        !dest.id || px >= slot.rect.left + slot.rect.width/2);
      if (mark === d.mark && d.after === after) return;
      if (d.mark) d.mark.removeAttribute('data-ksp-drop');
      d.dest = valid ? dest : null; d.mark = mark; d.after = after;
      if (mark) mark.dataset.kspDrop = src.id != null && !dest.id ? 'into' : after ? 'after' : 'before';
      previewOrder(v,d,d.dest);
    }

    function edgeScroll(v, d) {
      if (!d.scroll || d.scrollFrame) return;
      const box = d.scroll.getBoundingClientRect();
      const step = d.y < box.top + 42 ? -10 : d.y > box.bottom - 42 ? 10 : 0;
      if (!step || d.x < box.left || d.x > box.right) return;
      d.scrollFrame = window.requestAnimationFrame(() => {
        d.scrollFrame = 0;
        if (v.drag !== d) return;
        const prev = d.scroll.scrollTop;
        d.scroll.scrollTop += step;
        if (d.scroll.scrollTop !== prev) { aim(v,d); edgeScroll(v,d); }
      });
    }

    function beginDrag(v, node, ev) {
      const src = v.nodes.get(node);
      if (!src || hiddenInTree(v.panel) || v.drag || ev.button !== 0 || ev.isPrimary === false) return;
      ev.preventDefault(); ev.stopPropagation();
      const handle = ev.currentTarget, cleanup = new AbortController();
      const d = v.drag = {src, node, handle, cleanup, pointer:ev.pointerId,
        startX:ev.clientX, startY:ev.clientY, scroll:node.closest('main')};
      const listen = (where,type,fn) => where.addEventListener(type,fn,{capture:true,signal:cleanup.signal});
      function finish(drop) {
        if (v.drag !== d) return;
        const valid = drop && d.dest && node.isConnected && d.mark?.isConnected;
        clearDrag(v,!valid);
        if (valid) move(v,src,d.dest,d.after);
        else if (d.ghost) play(node,[{opacity:.5,scale:'.98'},{opacity:1,scale:'1'}]);
      }
      function update(e) {
        if (e.pointerId !== d.pointer) return;
        if (hiddenInTree(v.panel) || !node.isConnected || !v.nodes.has(node) || !v.grid.isConnected) return finish(false);
        d.x = e.clientX; d.y = e.clientY;
        if (!d.ghost && Math.hypot(d.x-d.startX,d.y-d.startY) >= 4) lift(v,d);
        if (d.ghost) { aim(v,d); edgeScroll(v,d); }
        if (e.type === 'pointerup') {
          finish(true);
          if (!d.ghost && src.id == null) openManager(v,src);
        }
      }
      listen(window,'pointermove',update); listen(window,'pointerup',update);
      const cancel = e => { if (e.pointerId === d.pointer) finish(false); };
      listen(window,'pointercancel',cancel); listen(handle,'lostpointercapture',cancel);
      listen(v.panel,'input',() => finish(false));
      listen(window,'blur',() => finish(false));
      listen(document,'keydown',e => { if (e.key === 'Escape') { e.preventDefault(); finish(false); } });
      try { handle.setPointerCapture?.(d.pointer); } catch (_) { /* Window listeners still track the pointer. */ }
    }

    function grip(v, node, label) {
      let b = node.querySelector(':scope > [data-ksp-grip]');
      const header = node.hasAttribute('data-ksp-group');
      if (!b) {
        b = clickBtn('', header ? '⠿' : '', null);
        b.dataset.kspGrip = '';
        b.onclick = ev => { ev.preventDefault(); ev.stopPropagation(); };
        b.addEventListener('pointerdown', ev => beginDrag(v,node,ev));
        b.onkeydown = ev => {
          ev.stopPropagation();
          if (ev.key !== 'Enter' && ev.key !== ' ') return;
          ev.preventDefault();
          if (!ev.repeat && !v.drag) openManager(v,v.nodes.get(node));
        };
        b.onkeyup = ev => ev.stopPropagation();
        node.appendChild(b);
      }
      const hint = (header ? text('拖动排序，点击管理：', 'Drag to reorder or click to manage: ')
        : text('按住拖动，回车管理：', 'Drag to move, Enter to manage: ')) + label;
      if (b.title !== hint) { b.title = hint; b.setAttribute('aria-label',hint); }
    }

    function openManager(v, selected) {
      if (v.redraw) return;
      const groups = v.prefs.groups, ungrouped = groups.find(g => g.id === 'ungrouped');
      let current = selected ? selected.group : ungrouped, focusId = selected && selected.id, signature;
      const opener = document.activeElement;
      const dlg = el('dialog'), body = el('div'), notice = el('div');
      dlg.dataset.kspManager = ''; dlg.setAttribute('aria-label', v.manage.textContent);
      notice.setAttribute('role', 'alert'); v.notice = notice;
      function close() {
        v.closeManager = v.redraw = v.notice = null;
        if (dlg.close) dlg.close();
        dlg.remove();
        (opener && opener.isConnected && opener !== document.body ? opener : v.manage).focus();
      }
      dlg.oncancel = ev => { ev.preventDefault(); close(); };
      dlg.onkeydown = ev => { if (ev.key === 'Escape') { ev.preventDefault(); close(); } };
      function field(label, node) { node.setAttribute('aria-label', label); return node; }
      function row(...children) {
        const r = el('div'); r.dataset.kspRow = ''; r.append(...children); return r;
      }
      function picker(group, change, member) {
        const select = field(member ? text('移动插件：', 'Move plugin: ') + member : text('选择分组', 'Select group'), el('select'));
        for (const g of groups) {
          if (member && g.id === 'builtin') continue;
          const opt = el('option', '', title(g));
          opt.value = g.id; opt.selected = g === group; select.appendChild(opt);
        }
        select.onchange = () => change(groups.find(g => g.id === select.value));
        return select;
      }
      function arrows(g, id, order) {
        const i = order.indexOf(id || g);
        return [-1, 1].map(delta => {
          const other = order[i + delta], down = delta > 0;
          const b = clickBtn('', down ? '↓' : '↑', () => {
            focusId = id;
            move(v, {group: g, id}, id ? {group: g, id: other} : {group: other}, down);
          }, !other);
          b.title = (down ? text('下移：', 'Move down: ') : text('上移：', 'Move up: ')) + (id || title(g));
          return field(b.title, b);
        });
      }
      function nameRow(group) {
        const label = group ? text('重命名', 'Rename') : text('新建分组', 'Create group');
        const input = field(label, el('input'));
        input.placeholder = text('分组名称', 'Group name'); input.maxLength = 32;
        if (group) input.value = group.name;
        function submit() {
          const name = input.value.trim();
          if (!validName(name, groups, group)) {
            notice.textContent = text('请填写不重复的分组名称（1–32 字）。', 'Choose a unique name (1–32 characters).');
            input.focus(); return;
          }
          if (group) group.name = name;
          else {
            let n = 1;
            while (groups.some(g => g.id === 'g' + n)) n++;
            current = {id: 'g' + n, name, items: []}; groups.push(current); input.value = '';
          }
          commit(v);
        }
        input.onkeydown = ev => { if (ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault(); submit(); } };
        const r = row(input, clickBtn('', label, submit));
        if (group) r.appendChild(clickBtn('', text('删除', 'Delete'), button => {
          if (!button.dataset.confirm) {
            button.dataset.confirm = '1'; button.textContent = text('确认删除', 'Confirm');
            notice.textContent = text('插件将移回未分组，不会卸载。', 'Plugins will return to Ungrouped, not be uninstalled.');
            return;
          }
          if (!groups.includes(group)) return;
          ungrouped.items = ungrouped.items.concat(group.items); groups.splice(groups.indexOf(group), 1);
          current = ungrouped; commit(v);
        }));
        return r;
      }
      function draw(force) {
        const next = JSON.stringify([locale, groups, Array.from(v.entries.keys())]);
        if (!force && signature === next) return;
        signature = next; notice.textContent = '';
        const choose = picker(current, g => { current = g; draw(true); });
        body.replaceChildren(row(choose, ...arrows(current, null, groups)));
        if (!base(current.id)) body.appendChild(nameRow(current));
        if (current.id === 'builtin') body.appendChild(el('small', '', text('仅限系统内置插件', 'Built-in plugins only')));
        const ids = current.items.filter(id => v.entries.has(id)), list = el('div');
        list.dataset.kspMembers = ''; body.appendChild(list);
        if (!ids.length) list.appendChild(el('small', '', text('当前分组没有可见插件', 'No visible plugins in this group')));
        let focus = choose;
        for (const id of ids) {
          const name = v.entries.get(id).card.querySelector('.font-semibold');
          const label = el('span', '', name ? name.textContent.trim() : id);
          if (label.textContent !== id) label.appendChild(el('small', '', id));
          const r = row(label, ...arrows(current, id, ids));
          if (current.id !== 'builtin') r.appendChild(picker(current, group => {
            const source = current; current = group; focusId = id;
            move(v, {group: source, id}, {group});
          }, id));
          list.appendChild(r); r.tabIndex = -1;
          if (focusId === id) focus = r;
        }
        focusId = null; focus.focus();
      }
      dlg.append(row(el('strong', '', v.manage.textContent), clickBtn('', text('完成', 'Done'), close)), nameRow(), notice, body);
      v.panel.appendChild(dlg);
      if (dlg.showModal) dlg.showModal(); else dlg.open = true;
      v.closeManager = close; v.redraw = draw; draw(true);
    }

    const css = `
[data-ksp-tool],[data-ksp-manager],[data-ksp-group],[data-ksp-member]{--kg-accent:#2563eb;--kg-fg:#374151;--kg-bg:#fff;--kg-border:#d1d5db;--kg-hover:#eff6ff}
.dark :is([data-ksp-tool],[data-ksp-manager],[data-ksp-group],[data-ksp-member]){--kg-accent:#93c5fd;--kg-fg:#e5e7eb;--kg-bg:#111827;--kg-border:#4b5563;--kg-hover:#1e3a5f;color-scheme:dark}
[data-ksp-manager] :is(button,input,select){font-size:13px;line-height:20px;min-height:32px;border:1px solid var(--kg-border);border-radius:6px;padding:4px 10px;color:var(--kg-fg);background:transparent;transition:background-color .15s ease-out}
[data-ksp-manager] button:hover:not(:disabled),[data-ksp-group]>[data-ksp-grip]:hover{background:var(--kg-hover);color:var(--kg-accent)}
[data-ksp-tool]:focus-visible,[data-ksp-manager] :focus-visible,[data-ksp-group] button:focus-visible,[data-ksp-grip]:focus-visible{outline:2px solid var(--kg-accent);outline-offset:1px}
[data-ksp-member]{position:relative}
[data-ksp-member][data-ksp-folded]{display:none!important}
[data-ksp-grip]{display:grid;place-content:center;cursor:grab;color:var(--kg-fg);opacity:.72;font-size:16px;height:32px;width:24px;padding:0;border-radius:4px;flex:none;touch-action:none;user-select:none;-webkit-user-drag:none}
[data-ksp-member]>[data-ksp-grip]{position:absolute;z-index:1;left:-1px;top:-1px;width:30px;height:30px;margin:0;border-radius:8px 0 0;clip-path:polygon(0 0,100% 0,100% 5%,5% 100%,0 100%);background:transparent;opacity:1;--fold:#d7e1ee;--dot:#546b87;--lit:#b5cce9}
.dark [data-ksp-member]>[data-ksp-grip]{--fold:#3a4a60;--dot:#c2d3e7;--lit:#526f94}
[data-ksp-member]>[data-ksp-grip]::before{content:'';position:absolute;inset:0 auto auto 0;width:22px;height:22px;border-radius:8px 0 0;background:var(--fold);clip-path:polygon(0 0,100% 0,0 100%);transform-origin:top left}
[data-ksp-member]>[data-ksp-grip]::after{content:'';position:absolute;left:5px;top:5px;width:2px;height:2px;border-radius:50%;color:var(--dot);background:currentColor;box-shadow:4px 0,8px 0,0 4px,4px 4px,0 8px}
[data-ksp-member]>[data-ksp-grip]:is(:hover,:active,:focus-visible)::before,[data-ksp-origin]>[data-ksp-grip]::before{background:var(--lit)}
[data-ksp-home]>[data-ksp-wait]{display:none!important}
[data-ksp-reserve]{padding-top:var(--ksp-queue-space)}
.relative.mb-4.rounded-lg:has([role=status])+[data-ksp-reserve]{padding-top:0}
[data-ksp-loading]{display:grid;pointer-events:none;--slot:#dce4ee;--base:#ffffffb3}
.dark [data-ksp-loading]{--slot:#3a495e;--base:#1f2937b3}
[data-ksp-placeholder-head]{height:32px;grid-column:1/-1;display:flex;align-items:center;gap:12px}
[data-ksp-placeholder-head]::before,[data-ksp-placeholder-head]::after{content:'';display:block;background:var(--slot);border-radius:6px;width:110px;height:12px}
[data-ksp-placeholder-head]::after{flex:1;height:1px}
[data-ksp-slot]{border:1px solid var(--slot);border-radius:8px;background:var(--base);display:grid;align-content:start;grid-template-columns:38px 1fr 40px;gap:9px 12px;padding:15px 16px;overflow:hidden}
[data-ksp-slot]::before,[data-ksp-slot]::after{content:'';display:block;background:var(--slot);border-radius:7px}
[data-ksp-slot]::before{height:38px;grid-row:span 2}
[data-ksp-slot]::after{height:12px;width:66%;margin-top:3px;box-shadow:0 21px var(--slot)}
[data-ksp-preview]{position:fixed;z-index:2147483600;left:0;top:0;pointer-events:none;user-select:none;transform-origin:top left;border-radius:9px;box-shadow:0 18px 38px -8px #0f234e47,0 5px 12px #0f234e26,0 0 0 1px #779edb80;will-change:transform}
[data-ksp-preview] *{pointer-events:none!important}
[data-ksp-preview]>[data-ksp-member]{margin:0;background:#fff;overflow:hidden;box-shadow:none!important}
.dark [data-ksp-preview]>[data-ksp-member],.dark [data-ksp-preview][data-ksp-heading]{background:#233148;color:#e1ecfc}
[data-ksp-preview][data-ksp-heading]{padding:9px 14px;background:white;color:#26374c;max-width:80vw;font-size:14px}
[data-ksp-member][data-ksp-origin]{background:rgb(129 162 208 / .1)!important;outline:2px dashed var(--kg-accent);outline-offset:-3px;box-shadow:none!important}
[data-ksp-member][data-ksp-origin]>*{visibility:hidden}
[data-ksp-group][data-ksp-origin]{opacity:.42}
@media(prefers-reduced-motion:no-preference){[data-ksp-preview]{scale:1.016}}
body:has(>[data-ksp-preview]) :is([data-ksp-home],[data-ksp-home] *){cursor:grabbing!important}
@media(prefers-reduced-motion:no-preference){
[data-ksp-member]>[data-ksp-grip]::before{transition:transform .15s ease-out,background-color .15s ease-out}
[data-ksp-member]>[data-ksp-grip]:hover::before{transform:scale(1.09)}
[data-ksp-home] :is([data-ksp-tool],[data-ksp-toggle],[data-ksp-actions]>button,[data-ksp-manager] button){transition:transform .12s ease-out,background-color .15s,color .15s,border-color .15s}
[data-ksp-home] :is([data-ksp-tool],[data-ksp-toggle],[data-ksp-actions]>button,[data-ksp-manager] button):active:not(:disabled){transform:scale(.95)}
[data-ksp-toggle]:hover:not(:disabled){transform:translateX(2px)}
}
[data-ksp-member]:has(>[data-ksp-grip]:focus-visible){outline:2px solid var(--kg-accent);outline-offset:2px}
[data-ksp-grip]:active{cursor:grabbing}
[data-ksp-group]{grid-column:1/-1;display:flex;align-items:center;gap:4px;min-width:0;color:var(--kg-fg)}
[data-ksp-group]::after{content:'';height:1px;background:var(--kg-border);flex:auto;margin-left:8px}
[data-ksp-toggle]{font-size:14px;font-weight:600;min-height:32px;white-space:normal!important;overflow-wrap:anywhere;text-align:left}
[data-ksp-toggle]:hover:not(:disabled){color:var(--kg-accent)}
[data-ksp-drop=into]{outline:2px dashed var(--kg-accent);border-radius:6px}
[data-ksp-member][data-ksp-drop=before]{box-shadow:-4px 0 var(--kg-accent)!important}
[data-ksp-member][data-ksp-drop=after]{box-shadow:4px 0 var(--kg-accent)!important}
[data-ksp-group][data-ksp-drop=before]{box-shadow:0 -3px var(--kg-accent)}
[data-ksp-group][data-ksp-drop=after]{box-shadow:0 3px var(--kg-accent)}
[data-ksp-manager]{margin:auto;width:min(520px,94vw);max-height:86vh;overflow:auto;background:var(--kg-bg);color:var(--kg-fg);border-radius:12px;padding:16px;box-shadow:0 16px 56px #0003;font-size:14px}
[data-ksp-manager]::backdrop{background:rgb(15 23 42 / .4)}
[data-ksp-manager] :is(input,select),[data-ksp-row]>:is(strong,span){min-width:0;flex:1;overflow-wrap:anywhere}
[data-ksp-manager] :is(input,select){background:var(--kg-bg)}
[data-ksp-manager] button{min-width:32px;padding:4px 8px}
[data-ksp-manager] button:disabled{opacity:.45}
[data-ksp-manager] small{display:block;opacity:.8;font-size:12px}
[data-ksp-row]{display:flex;align-items:center;gap:6px;margin-bottom:10px}
[data-ksp-members]{margin-top:12px;border-top:1px solid var(--kg-border);padding:12px 2px 0;max-height:42vh;overflow:auto}
[data-ksp-manager] [role=alert]:not(:empty){padding:6px 0 10px}
/* Keep the native buttons and event targets in place. Only their layout changes. */
[data-ksp-compact] [data-ksp-member]{display:grid;grid-template-columns:auto minmax(0,1fr) auto;grid-template-rows:24px minmax(32px,auto);align-items:center;gap:0;padding:8px 12px 8px 16px}
[data-ksp-compact] [data-ksp-member]>:first-child,[data-ksp-compact] [data-ksp-member]>:first-child>.min-w-0,[data-ksp-compact] [data-ksp-member]>:first-child>.min-w-0>.min-w-0,[data-ksp-compact] [data-ksp-member]>.mt-auto{display:contents}
[data-ksp-compact] [data-ksp-member]>:first-child>.min-w-0>.shrink-0{grid-area:1/1/3/2;margin-right:10px}
[data-ksp-compact] [data-ksp-member]>:first-child>.min-w-0>.min-w-0>.text-base{grid-area:1/2/2/-1;min-width:0;padding-right:68px}
[data-ksp-compact] [data-ksp-member]>:first-child>.flex:last-child{grid-area:1/3/2/-1;justify-self:end;align-items:center}
[data-ksp-compact] [data-ksp-member]>:first-child>.flex:last-child>a{margin-top:0}
[data-ksp-compact] [data-ksp-member]>:first-child>.min-w-0>.min-w-0>.text-theme-subtle{grid-area:2/2/3/3;min-width:0;margin:0 6px 0 0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-ksp-compact] [data-ksp-member]>:first-child>.min-w-0>.min-w-0>.mt-2{grid-column:2/-1;margin-top:4px}
[data-ksp-compact] [data-ksp-member] [data-ksp-actions]{grid-area:2/3/3/4;justify-self:end;align-items:center;gap:4px;flex-wrap:nowrap}
[data-ksp-compact] [data-ksp-member] [data-ksp-actions]>button{min-height:24px;padding:1px 5px;white-space:nowrap}
[data-ksp-compact] [data-ksp-member] [data-ksp-actions]>button[data-ksp-comment]{margin:0;gap:4px}
[data-ksp-compact] [data-ksp-member] [data-ksp-actions]>button[data-ksp-uninstall]{display:none!important}
[data-ksp-compact] [data-ksp-member]>:first-child>.min-w-0>.min-w-0>.text-theme-subtle>span{display:none}
[data-ksp-compact] [data-ksp-member]:not(:has(>:first-child>.min-w-0>.shrink-0)){padding-left:25px}
[data-ksp-compact] [data-ksp-member] [data-ksp-actions]>button{margin-inline:0!important}
@container(max-width:340px){
[data-ksp-compact] [data-ksp-member]>:first-child>.min-w-0>.shrink-0{width:36px;height:36px;margin-right:8px}
[data-ksp-compact] [data-ksp-member] [data-ksp-actions]{gap:2px;flex-wrap:nowrap}
[data-ksp-compact] [data-ksp-member] [data-ksp-actions]>button:is([data-ksp-icon],[data-ksp-comment]){display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;padding:0!important;gap:0;font-size:0;flex:none}
[data-ksp-compact] [data-ksp-member] [data-ksp-actions]>button[data-ksp-comment]>svg{display:block;width:16px;height:16px}
[data-ksp-compact] [data-ksp-member] [data-ksp-actions]>button[data-ksp-icon]::before{content:'';display:block;width:16px;height:16px;background:currentColor;mask-size:contain}
[data-ksp-compact] [data-ksp-member] [data-ksp-actions]>button[data-ksp-icon=configure]::before{mask-image:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%222%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22M3%206h4m4%200h10M3%2012h10m4%200h4M3%2018h4m4%200h10M7%206a2%202%200%201%200%204%200%202%202%200%201%200-4%200M13%2012a2%202%200%201%200%204%200%202%202%200%201%200-4%200M7%2018a2%202%200%201%200%204%200%202%202%200%201%200-4%200%22%2F%3E%3C%2Fsvg%3E")}
[data-ksp-compact] [data-ksp-member] [data-ksp-actions]>button[data-ksp-icon=reload]::before{mask-image:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%222%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22M20%2010a8%208%200%201%200%200%205M20%204v6h-6%22%2F%3E%3C%2Fsvg%3E")}
[data-ksp-compact] [data-ksp-member] [data-ksp-actions]>button[data-ksp-icon=update]::before{mask-image:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%222%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22M12%2016V3m-6%206%206-6%206%206M4%2015v5h16v-5%22%2F%3E%3C%2Fsvg%3E")}
[data-ksp-compact] [data-ksp-member] [data-ksp-actions]:has([data-ksp-icon=update]){gap:0}
}
@container(max-width:245px){
[data-ksp-compact] [data-ksp-member]>:first-child>.min-w-0>.shrink-0{width:30px;height:30px;margin-right:6px}
[data-ksp-compact] [data-ksp-member] [data-ksp-actions]{gap:0}
[data-ksp-compact] [data-ksp-member] [data-ksp-actions]>button:is([data-ksp-icon],[data-ksp-comment]){width:28px}
}
@media(prefers-reduced-motion:reduce){[data-ksp-tool],[data-ksp-manager] :is(button,input,select){transition:none}}`;

    function render(v) {
      const { panel, grid, prefs, searching } = v;
      const caption = (b, value) => { if (b.textContent !== value) b.textContent = value; };
      const order = (node, i) => { if (node.style.order !== String(i)) node.style.order = String(i); };
      caption(v.manage, text('分组管理', 'Manage groups'));
      caption(v.compact, prefs.compact ? text('完整显示', 'Full view') : text('简化显示', 'Compact view'));
      if (prefs.compact) { if (panel.dataset.kspCompact !== '1') panel.dataset.kspCompact = '1'; }
      else panel.removeAttribute('data-ksp-compact');
      if (v.redraw) v.redraw();
      v.nodes = new Map();
      loadingLayout(v);
      if (!grid) return;
      let index = 0;
      for (const group of prefs.groups) {
        const ids = group.items.filter(id => v.entries.has(id));
        let h = v.headers.get(group.id);
        if (!ids.length && (searching || group.id === 'builtin')) continue;
        if (!h || h.parentElement !== grid) {
          h = el('div'); h.dataset.kspGroup = group.id;
          v.headers.set(group.id, h); grid.appendChild(h);
        }
        v.nodes.set(h, {group}); order(h, index++); grip(v, h, title(group));
        let b = h.querySelector('[data-ksp-toggle]');
        if (!b) {
          b = clickBtn('', '', () => {
            const target = v.nodes.get(h)?.group;
            if (target) { target.folded = !target.folded; commit(v, h); }
          });
          b.dataset.kspToggle = ''; h.appendChild(b);
        }
        const folded = !!group.folded && !searching;
        if (b.disabled !== searching) b.disabled = searching;
        if (b.getAttribute('aria-expanded') !== String(!folded)) b.setAttribute('aria-expanded', String(!folded));
        caption(b, (folded ? '▸ ' : '▾ ') + title(group) + ' · ' + ids.length + (!ids.length ? text('　拖到这里', ' · Drop here') : ''));
        for (const id of ids) {
          const card = v.entries.get(id).card;
          v.nodes.set(card, {group, id}); order(card, index++);
          if (card.dataset.kspMember !== group.id) card.dataset.kspMember = group.id;
          card.toggleAttribute('data-ksp-folded', folded); grip(v, card, id);
        }
      }
      for (const [id, h] of v.headers) if (!v.nodes.has(h)) { h.remove(); v.headers.delete(id); }
      saveLayout(v);
    }

    // 拖动预览挂在 body 上，不随原生面板一起卸载。
    function release(force) {
      const v = currentView;
      if (!v) return;
      if (!force && v.panel.isConnected) {
        if (v.drag && hiddenInTree(v.panel)) clearDrag(v);
        return;
      }
      currentView = null;
      clearDrag(v);
      if (v.frame) { window.cancelAnimationFrame(v.frame); v.frame = 0; }
      v.closeManager?.();
    }
    window.addEventListener('storage', ev => {
      const v = currentView;
      if (!v?.panel.isConnected || (ev.key !== key && ev.key !== null)) return;
      const latest = readPrefs();
      if (latest === undefined || latest === v.saved) return;
      const editing = v.drag || v.closeManager;
      adopt(v, latest);
      render(v);
      if (editing) changedElsewhere();
    });

    function assignMembers(v) {
      const assigned = new Set(), groups = v.prefs.groups;
      // 内置状态只认本轮原生数据；存储不能给普通插件授予默认分组资格。
      for (const g of groups) g.items = g.items.filter(id => {
        const e = v.entries.get(id);
        if (e && !!e.builtin !== (g.id === 'builtin')) return false;
        assigned.add(id); return true;
      });
      for (const e of v.entries.values()) {
        if (assigned.has(e.id)) continue;
        groups.find(g => g.id === (e.builtin ? 'builtin' : 'ungrouped')).items.push(e.id); assigned.add(e.id);
      }
    }

    function sameDragView(v, grid, entries, searching) {
      if (grid !== v.grid || !v.drag.handle.isConnected || v.searching !== searching ||
          entries.length !== v.entries.size || hiddenInTree(v.panel)) return false;
      // Vue 可能只追加结果，旧的落点仍然连接在页面上，但排序依据已经变了。
      return entries.every(({id, card, builtin}) => {
        const old = v.entries.get(id);
        return old?.card === card && old.builtin === builtin;
      }) && !v.drag.slots?.some(s => !s.node.isConnected || !s.node.matches("[data-ksp-group],[data-ksp-member]"));
    }

    function sync(panel, grid, installButton, entries, searching) {
      if (!panel || !installButton) return;
      locale = lang();
      if (!document.getElementById('ksp-group-style')) {
        const style = el('style', '', css); style.id = 'ksp-group-style'; document.head.appendChild(style);
      }
      if (currentView && currentView.panel !== panel) release(true);
      let v = views.get(panel);
      if (!v) {
        const saved = readPrefs();
        v = {panel, saved, prefs:load(saved)}; views.set(panel, v);
        v.manage = clickBtn('', '', () => openManager(v));
        v.compact = clickBtn('', '', () => { v.prefs.compact = !v.prefs.compact; commit(v, null, true); });
        v.manage.dataset.kspTool = 'manage'; v.compact.dataset.kspTool = 'compact';
      } else if (v !== currentView) {
        const latest = readPrefs();
        if (latest !== undefined && latest !== v.saved) adopt(v, latest);
      }
      currentView = v;
      for (const tool of [v.manage, v.compact]) {
        if (tool.className !== installButton.className) tool.className = installButton.className;
      }
      if (v.drag && sameDragView(v, grid, entries, searching)) return;
      if (v.drag) clearDrag(v);
      if (installButton.nextElementSibling !== v.manage || v.manage.nextElementSibling !== v.compact) installButton.after(v.manage, v.compact);
      if (grid !== v.grid) {
        clearDrag(v);
        v.grid = grid; v.headers = new Map();
      }
      v.entries = new Map(entries.map(e => [e.id, e])); v.searching = !!searching;
      assignMembers(v);
      render(v);
    }
    return {sync, release};
  })();

  function installedPanel() {
    var tabs = findTabBar();
    if (!tabs) return null;
    for (var panel = tabs.bar.nextElementSibling; panel; panel = panel.nextElementSibling) {
      if (panel.id === PANEL_ID) continue;
      var first = panel.querySelector(':scope > div:first-child button');
      if (first && /^\+?\s*(安装插件|install plugin)$/i.test(first.textContent.trim())) return panel;
    }
    return null;
  }

  // Both the native list and its grid can arrive first. Reconcile before paint,
  // without delaying the official request or caching a copy of its cards.
  var installedScheduled = false;
  function scheduleInstalled() {
    if (installedScheduled || document.readyState === 'loading' || !onPluginPage()) return;
    installedScheduled = true;
    Promise.resolve().then(function () {
      installedScheduled = false;
      try { if (onPluginPage()) syncInstalled(); } catch (e) { if (window.console && console.warn) console.warn('[store-purifier]', e); }
    });
  }

  function markAction(button) {
    var label = button.textContent.trim();
    if (button.hasAttribute('data-ksp-comment')) { if (button.title !== label) button.title = label; return; }
    if (/^(卸载|uninstall)$/i.test(label)) { if (!button.hasAttribute('data-ksp-uninstall')) button.setAttribute('data-ksp-uninstall', ''); return; }
    var icon = /^(配置|configure)$/i.test(label) ? 'configure' :
      /^(重载|reload)$/i.test(label) ? 'reload' : /^(更新|update)$/i.test(label) ? 'update' : '';
    if (icon) {
      if (button.dataset.kspIcon !== icon) button.dataset.kspIcon = icon;
      if (button.title !== label) button.title = label;
    } else if (button.hasAttribute('data-ksp-icon')) {
      button.removeAttribute('data-ksp-icon');
      button.removeAttribute('title');
    }
  }

  function syncInstalled() {
    var panel = installedPanel();
    if (!panel) return;
    if (!panel.hasAttribute('data-ksp-home')) panel.setAttribute('data-ksp-home', '');
    var install = panel.querySelector(':scope > div:first-child button');
    var grid = panel.querySelector(':scope > div.grid');
    var input = panel.querySelector('input');
    var entries = [];
    if (grid) Array.prototype.forEach.call(grid.children, function (card) {
      var label = card.querySelector('.font-mono');
      var id = label && label.textContent.trim();
      var item = id && installedById && installedById[id];
      if (!item || card.getAttribute('role') !== 'button') {
        card.querySelector('[data-ksp-comment]')?.remove();
        if (card.hasAttribute('data-ksp-member')) {
          card.querySelector(':scope > [data-ksp-grip]')?.remove();
          card.removeAttribute('data-ksp-member');
          card.removeAttribute('data-ksp-folded');
          card.style.removeProperty('order');
        }
        return;
      }
      entries.push({ id: id, builtin: item.builtin, card: card });
      var row = actionRow(card);
      if (!row) return;
      if (!row.hasAttribute('data-ksp-actions')) row.setAttribute('data-ksp-actions','');
      var version = card.querySelector(':scope > :first-child .mt-1.text-theme-subtle');
      if (version && version.title !== version.textContent.trim()) version.title = version.textContent.trim();
      commentButton(row, item.builtin ? '' : id, card);
      Array.prototype.forEach.call(row.children, markAction);
    });
    groupView.sync(panel, installedById && grid, install, entries, !!(input && input.value.trim()));
  }

  function nativeComment(row) {
    return findButton(row, function (b) {
      return !b.hasAttribute('data-ksp-comment') && /^(评论|comments)$/i.test(b.textContent.trim());
    });
  }

  function commentItem(id) {
    if (!pluginId(id) || noDiscussion[id] || installedById?.[id]?.builtin) return null;
    return itemsById[id];
  }
  // 已打开的评论可以等待刷新；一次新的操作必须依据当前清单和原仓库。
  function canOpenComment(id, repo, installedCard) {
    const item = commentItem(id);
    return !!latestStore?.rows && !!item && repoKey(item.repo) === repo &&
      (!installedCard || !!installedById?.[id]);
  }
  function commentButton(row, id, installedCard) {
    var old = row.querySelector('[data-ksp-comment]');
    var label = T().comments;
    var valid = commentItem(id);
    const repo = repoKey(valid?.repo);
    if (old && valid && old.dataset.kspComment === id && old.__kspRepo === repo && old.textContent.trim() === label) return;
    if (old) old.remove();
    if (!valid) return;
    var btn = clickBtn('mr-auto inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium text-theme-subtle transition-colors hover:bg-gray-100 hover:text-theme-high dark:hover:bg-gray-800', label, function () {
      if (!btn.isConnected || !canOpenComment(id, repo, installedCard)) return;
      showComments(id, installedCard, btn, repo);
    });
    btn.setAttribute('data-ksp-comment', id);
    btn.__kspRepo = repo;
    var example = nativeComment(storeGrid());
    var icon = example && example.querySelector('svg');
    if (icon) btn.insertBefore(icon.cloneNode(true), btn.firstChild);
    else {
      var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('class', 'h-4 w-4');
      svg.setAttribute('aria-hidden', 'true');
      var path = document.createElementNS(svg.namespaceURI, 'path');
      path.setAttribute('d', 'M7 18l-4 2 1.4-4A8.6 8.6 0 0 1 3 11C3 6.6 7 3 12 3s9 3.6 9 8-4 8-9 8a11 11 0 0 1-5-1ZM8 11h.2m3.8 0h.2m3.8 0h.2');
      path.setAttribute('style', 'fill:none;stroke:currentColor;stroke-linecap:round;stroke-linejoin:round;stroke-width:1.8');
      svg.appendChild(path); btn.insertBefore(svg, btn.firstChild);
    }
    row.insertBefore(btn, row.firstChild);
  }

  function showComments(id, installedCard, trigger, repo) {
    var grid = installedPanel();
    var cards = grid ? grid.querySelectorAll('div[role=button] .font-mono') : [];
    for (var i = 0; i < cards.length && !installedCard; i++) {
      if (cards[i].textContent.trim() === id) installedCard = cards[i].closest('[role=button]');
    }
    if (installedCard) {
      var key = installedCard.querySelector('.font-mono');
      if (!key || key.textContent.trim() !== id) return;
      const origin = {page:pageEpoch};
      installedCard.click();
      // Vue renders the details panel in a microtask. Verify the ID before selecting its tab.
      nextFrame(function () {
        if (!currentPage(origin) || !installedCard.isConnected || !key.isConnected ||
            key.textContent.trim() !== id || !canOpenComment(id, repo, installedCard)) return;
        var tab = document.getElementById('plugin-details-tab-comments');
        var box = tab && tab.closest('.modal-card');
        var target = box && box.querySelector('dd.font-mono');
        if (target && target.textContent.trim() === id) tab.click();
        else toast(T().commentError, 'err');
      });
      return;
    }
    var visible = cardInfos();
    for (var j = 0; j < visible.length; j++) {
      var info = visible[j].info;
      if (!info || !info.item || info.item.id !== id) continue;
      if ((itemsByTitle[normName(info.title)] || []).length !== 1) continue;
      var original = nativeComment(visible[j].row);
      if (original && !original.disabled) { original.click(); return; }
    }
    if (itemsById[id]) openFilteredComments(id, trigger);
  }

  // After a reload the hidden card no longer exists. Let an isolated Kira view render just that ID.
  // Only the official modal is shown; no copied login, GitHub session or comment submission logic.
  var activeComments = null;
  function openFilteredComments(id, trigger) {
    if (document.querySelector('iframe[data-ksp-comments]')) return;
    var frame = el('iframe');
    frame.setAttribute('data-ksp-comments', '');
    frame.title = T().comments;
    frame.__kspCommentTarget = id;
    frame.src = location.origin + location.pathname;
    const source = itemsById[id];
    frame.__kspCommentRepo = repoKey(source?.repo);
    function setBusy(value) {
      if (!trigger) return;
      trigger.disabled = value;
      if (value) trigger.setAttribute('aria-busy', 'true');
      else trigger.removeAttribute('aria-busy');
    }
    // 排名变化会把目标挤出当前页。先核对完整名单，再接回可见按钮。
    function reconnect(grid) {
      const item = commentItem(id);
      if (!item || !isHiddenItem(item) || frame.__kspCommentRepo !== repoKey(item.repo)) {
        close(false); return;
      }
      setBusy(false);
      trigger = Array.from(grid.querySelectorAll('[data-ksp-comment]')).find(b => b.dataset.kspComment === id);
      setBusy(true);
    }
    setBusy(true);
    var observer, doc, clicked = false, opened = false;
    var timeout = setTimeout(function () { close(true); }, 15000);
    activeComments = {close, reconnect};
    function close(failed) {
      if (activeComments?.close !== close) return;
      activeComments = null;
      clearTimeout(timeout);
      if (observer) observer.disconnect();
      document.removeEventListener('keydown', cancel, true);
      frame.remove();
      setBusy(false);
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
      if (failed) toast(T().commentError, 'err');
    }
    function cancel(e) { if (e.key === 'Escape') close(false); }
    function check() {
      if (!mineActive || (trigger && !trigger.isConnected)) { close(false); return; }
      var tab = doc.getElementById('plugin-details-tab-comments');
      var box = tab && tab.closest('.modal-card');
      if (opened) {
        if (!box || !box.offsetWidth) {
          close(false);
          if (frame.__kspNoDiscussion) updateDiscussion(id, true);
        }
        return;
      }
      if (!clicked) {
        if (frame.__kspMatched !== id) return;
        var btn = nativeComment(doc.querySelector('.grid .glass-card .justify-end.gap-3'));
        if (btn) { clicked = true; btn.click(); }
        return;
      }
      if (!box || !box.offsetWidth || tab.getAttribute('aria-selected') !== 'true') return;
      var key = box.querySelector('dd.font-mono');
      if (!key || key.textContent.trim() !== id) { close(true); return; }
      clearTimeout(timeout);
      opened = true;
      frame.setAttribute('data-ready', '');
      tab.focus();
    }
    frame.addEventListener('load', function () {
      if (!frame.isConnected) return;
      doc = frame.contentDocument;
      if (!doc || observer) { close(true); return; }
      var style = doc.createElement('style');
      style.textContent = 'html,body{background:transparent!important}#app{visibility:hidden!important}';
      doc.head.appendChild(style);
      observer = new MutationObserver(check);
      observer.observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style','aria-selected'] });
      check();
    });
    document.addEventListener('keydown', cancel, true);
    document.body.appendChild(frame);
  }

  // The same viewport can lose its scrollbar when switching to a short list.
  // Measure Kira’s grid in its own layout, even if we entered from the installed tab.
  var lastStoreLayout = null;
  function measureStore(includeInactive) {
    var grid = storeGrid();
    if (!grid || (!includeInactive && (mineActive || !grid.offsetWidth))) return;
    var panel = panelOf(grid);
    if (!panel) return;
    var hiddenPanel = !grid.offsetWidth;
    if (hiddenPanel) panel.setAttribute('data-ksp-measure', '');
    try {
      if (!grid.offsetWidth) return;
      var heights = [];
      var top = -1;
      storeCards().forEach(function (card) {
        if (card.offsetWidth && card.offsetTop !== top) {
          top = card.offsetTop;
          heights.push(card.offsetHeight);
        }
      });
      lastStoreLayout = { grid: grid, width: grid.offsetWidth, toolbar: grid.getBoundingClientRect().top - panel.getBoundingClientRect().top, heights: heights };
    } finally {
      if (hiddenPanel) panel.removeAttribute('data-ksp-measure');
    }
  }
  function alignMine() {
    var mine = document.getElementById(PANEL_ID);
    if (!mine || !mineActive) return;
    var grid = mine.querySelector('[data-ksp-grid]');
    var layout = lastStoreLayout;
    if (!layout || !layout.grid.isConnected || layout.width !== grid.offsetWidth) {
      measureStore(true);
      layout = lastStoreLayout;
    }
    if (!layout || !layout.grid.isConnected || Math.abs(layout.width - grid.offsetWidth) > 20) layout = null;
    var bar = mine.firstElementChild;
    var height = layout ? Math.max(32, layout.toolbar - 16) + 'px' : '';
    if (bar.style.minHeight !== height) bar.style.minHeight = height;
    var cols = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
    Array.prototype.forEach.call(grid.children, function (card, i) {
      if (card.getAttribute('role') !== 'button') return;
      var h = layout && layout.heights[Math.floor(i / cols)];
      var size = h ? h + 'px' : '';
      if (card.style.minHeight !== size) card.style.minHeight = size;
    });
  }

  // ---------------------------------------------------------------- 商店卡片按钮
  function actionRow(card) {
    return card.querySelector('div.flex.items-center.justify-end');
  }

  // 先看按钮行文案（官方渲染的「已安装」），命中就不必再查商店数据；
  // 传入 info 时复用调用方已经算好的匹配结果，省一次 keyOf。
  function isInstalledCard(r, info) {
    if (r) {
      var t = String(r.textContent || '');
      // 「已安装」和「更新」都是已装插件的按钮文案：官方对装了又有新版的卡片只显示「更新」，
      if (t.indexOf(TEXT.zh.installed) >= 0 || t.indexOf(TEXT.en.installed) >= 0) return true;
      if (t.indexOf(TEXT.zh.update) >= 0 || t.indexOf(TEXT.en.update) >= 0) return true;
    }
    return installedItem(info?.item);
  }

  // 给商店卡片补「不感兴趣」按钮；装好后自动摘掉
  // ---------------------------------------------------------------- 二次确认
  // 「不感兴趣」是破坏性操作：卡片当场消失，想撤回得切到另一个标签页。一次误点代价不小，
  // 所以做成两段式——第一次点只把按钮变成确认态（4s 无操作自动回退），第二次点才真的隐藏。
  // 全局同时只允许一个按钮处于确认态：点别的卡片、按 Esc、点页面空白处、切语言、
  // 卡片被官方重渲染掉，任何一种情况都先收回，免得出现"点哪都没反应"的错觉。
  var CONFIRM_MS = 4000;
  var confirmState = null;
  function disarmConfirm(btn) {
    var st = confirmState;
    if (!st) return;
    if (btn && st.btn !== btn) return;
    confirmState = null;
    if (st.timer) clearTimeout(st.timer);
    var b = st.btn;
    if (!b) return;
    try {
      b.removeAttribute('data-ksp-armed');
      b.className = st.cls;
      b.textContent = st.label;
    } catch (e) { /* ignore */ }
  }
  function armConfirm(btn, key) {
    disarmConfirm();
    confirmState = {
      btn: btn, key: key, catalog: latestStore,
      cls: btn.className,
      label: btn.textContent,
      timer: setTimeout(function () { disarmConfirm(btn); }, CONFIRM_MS)
    };
    btn.setAttribute('data-ksp-armed', '1');
    btn.className = BTN_MARK_ARMED;
    btn.textContent = T().confirm;
  }

  const suppressedComments = new WeakSet();
  function ensureCardButtons(infos) {
    var list = infos || cardInfos();
    for (var i = 0; i < list.length; i++) {
      var card = list[i].card;
      var row = list[i].row;
      if (!row) continue;
      var existing = row.querySelector('[' + BTN_ATTR + ']');
      var info = list[i].info;
      // 先解除上轮由本插件施加的隐藏；不能把官方自己隐藏的按钮重新打开。
      const comment = nativeComment(row);
      if (comment) {
        if (info?.item && noDiscussion[info.item.id]) {
          if (!comment.hidden) { comment.hidden = true; suppressedComments.add(comment); }
        } else if (suppressedComments.delete(comment)) comment.hidden = false;
      }
      // 已安装的插件不再需要"不感兴趣"；安装状态变化时还要把残留的按钮摘掉
      const occupied = info?.item && hidden[info.key] && recordItem(hidden[info.key]) !== info.item;
      if (list[i].installed || !info || occupied) {
        // 摘按钮前先收回确认态：确认态挂在被摘掉的节点上，用户会以为点了没反应
        if (existing) { disarmConfirm(existing); row.removeChild(existing); }
        continue;
      }
      if (existing) {
        if (comment && comment.nextElementSibling !== existing) row.insertBefore(existing, comment.nextSibling);
        continue;
      }
      var btn = clickBtn(BTN_MARK, T().mark, function (self) {
        var c = self.__knCard;
        if (!c || !c.isConnected) { disarmConfirm(self); return; }
        // 第一下只进入确认态；第二下才隐藏
        const inf = keyOf(c);
        if (self.getAttribute('data-ksp-armed') !== '1') {
          if (inf) armConfirm(self, inf.key);
          return;
        }
        const armed = confirmState;
        disarmConfirm(self);
        if (!inf || armed?.btn !== self || armed.key !== inf.key || armed.catalog !== latestStore ||
            isInstalledCard(actionRow(c), inf)) return;
        hideCard(c, inf.item, inf.key, inf.title);
      });
      btn.setAttribute(BTN_ATTR, '1');
      btn.__knCard = card;
      row.insertBefore(btn, comment ? comment.nextSibling : row.firstChild);
    }
  }

  // ---------------------------------------------------------------- 标签页
  var mineActive = false;
  // 路由切走时 Vue 会把整个插件页（连同自建面板）一起卸载，面板没了但状态变量还是 true。
  // 不复位的话：重建出来的面板按"隐藏"创建、applyStoreHidden 又把官方面板全藏掉，
  // 回到插件页就是一片空白。面板不在了就当作回到了官方页。
  function reclaimViewState() {
    var mine = document.getElementById(PANEL_ID);
    var gone = !mine || !document.documentElement.contains(mine);
    // 详情弹窗挂在 body 上，不随视图卸载：离开插件页后它会一直盖在别的页面上
    if (gone && dlgWrap) closeDetails();
    if (gone) {
      mineActive = false;
      activeComments?.close();
    }
  }
  var minePage = 1; // 自建页当前页码（每页 STORE_PAGE_SIZE 张）

  // 官方标签栏中的「不感兴趣」。
  function ensureTab() {
    var tb = findTabBar();
    if (!tb) return;
    var btn = document.getElementById(TAB_ID);
    if (!btn) {
      btn = clickBtn(TAB_BASE + ' ' + TAB_OFF, T().tab, function () { setMine(true); });
      btn.id = TAB_ID;
      tb.store.parentElement.insertBefore(btn, tb.store.nextSibling);
    } else {
      if (btn.parentElement !== tb.store.parentElement || btn.previousElementSibling !== tb.store) {
        tb.store.parentElement.insertBefore(btn, tb.store.nextSibling);
      }
      if (btn.textContent !== T().tab) btn.textContent = T().tab;
    }
    var cls = TAB_BASE + ' ' + (mineActive ? TAB_ON : TAB_OFF);
    if (btn.className !== cls) btn.className = cls;
    btn.toggleAttribute('data-active', mineActive);
    if (btn.getAttribute('aria-pressed') !== String(mineActive)) btn.setAttribute('aria-pressed', String(mineActive));
    if (!tb.bar.hasAttribute('data-ksp-tabbar')) tb.bar.setAttribute('data-ksp-tabbar', '1');
    // 官方标签页保持自己的配色，不再压制（顺手清掉历史遗留的压制类）
    if (tb.bar.classList.contains('ksp-tabactive')) tb.bar.classList.remove('ksp-tabactive');
    // 但自建页激活时官方「插件商店」不该继续显示激活态：借用官方自己的未激活 class 换掉
    applyStoreTabLook(tb.store);
  }

  function applyStoreTabLook(storeBtn) {
    if (!storeBtn) return;
    var saved = storeBtn.getAttribute('data-ksp-tab-saved');
    if (mineActive) {
      if (saved == null) storeBtn.setAttribute('data-ksp-tab-saved', storeBtn.className);
      var want = TAB_BASE + ' ' + TAB_OFF;
      if (storeBtn.className !== want) storeBtn.className = want;
    } else if (saved != null) {
      if (storeBtn.className !== saved) storeBtn.className = saved;
      storeBtn.removeAttribute('data-ksp-tab-saved');
    }
  }

  // 注入样式（只注入一次）
  function injectStyle() {
    if (document.getElementById('ksp-style')) return;
    var st = document.createElement('style');
    st.id = 'ksp-style';
    // The copy lives under body; only share presentation, not panel identity.
    const scope = ':is([data-ksp-home],[data-ksp-preview])';
    st.textContent =
      "#ksp-tab{transition:color .16s,border-color .16s}" +
      "#ksp-tab[data-active]{border-color:var(--color-tab-active-border,#2563eb);color:var(--color-tab-active-text,#2563eb)}" +
      `${scope} .glass-card,#ksp-panel .glass-card{min-width:0;container-type:inline-size}` +
      `${scope} [data-ksp-actions]{display:flex;flex-flow:row wrap;align-items:center;gap:6px 8px;row-gap:6px}` +
      `${scope} [data-ksp-actions]>button{margin-inline:0}` +
      `${scope}:not([data-ksp-compact]) [data-ksp-actions]>[data-ksp-comment],#ksp-panel [data-ksp-comment]{margin-inline-end:auto}` +
      `${scope}[data-ksp-compact] .glass-card>p.line-clamp-3,${scope}[data-ksp-compact] .glass-card>div.flex.flex-wrap.mb-3,${scope}[data-ksp-compact] .glass-card .mt-auto>.font-mono,${scope}[data-ksp-compact] .glass-card>:first-child .mt-1.text-theme-faint,${scope}[data-ksp-compact] [data-ksp-uninstall]{display:none!important}` +
      "#ksp-panel [data-ksp-tools]{display:flex;align-items:center;justify-content:flex-end;gap:8px;min-height:34px;margin-bottom:16px}" +
      "#ksp-panel [data-ksp-grid]{min-width:0}" +
      "#ksp-panel [data-ksp-grid] button{min-height:30px}" +
      "#ksp-panel [data-ksp-grid] .mt-auto>.flex{gap:6px 8px}" +
      "[data-ksp-comment]{white-space:nowrap;transition:color .15s,background-color .15s}" +
      "[data-ksp-comment][aria-busy]{opacity:.65;cursor:progress}" +
      "iframe[data-ksp-comments]{position:fixed;inset:0;width:100%;height:100%;z-index:2147483600;border:none;background:transparent;visibility:hidden}" +
      "iframe[data-ksp-comments][data-ready]{visibility:visible}" +
      "[data-ksp-comment]:focus-visible,#ksp-panel button:focus-visible,#ksp-tab:focus-visible{outline:2px solid var(--color-tab-active-border,#2563eb);outline-offset:2px}" +
      `@container(max-width:335px){#ksp-panel [data-ksp-grid] .mt-auto button,${scope} [data-ksp-actions] button{padding-inline:7px}#ksp-panel [data-ksp-grid] .mt-auto>.flex,${scope} [data-ksp-actions]{gap:5px}}` +
      "@container(max-width:255px){[data-ksp-comment]{max-width:100%;padding-inline:4px!important}[data-ksp-comment]>svg{display:none}}" +
      "@keyframes ksp-card-in{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}" +
      "@media(prefers-reduced-motion:no-preference){#ksp-panel [data-ksp-grid]>.glass-card:not([data-ksp-settled]){animation:ksp-card-in .18s ease-out}#ksp-panel .glass-card,[data-ksp-home] .glass-card{transition:box-shadow .18s ease-out,background-color .18s ease-out}#ksp-panel .glass-card:hover,[data-ksp-home] .glass-card:hover{box-shadow:0 4px 14px rgba(15,23,42,.11)}}" +
      "@media(prefers-reduced-motion:reduce){#ksp-panel *,[data-ksp-home] .glass-card *,#ksp-tab{animation:none!important;transition:none!important}}" +
      'main:has(#ksp-panel){scrollbar-gutter:stable;}' +
      'div[data-ksp-measure]{display:block!important;visibility:hidden!important;pointer-events:none!important;}' +
      '.ksp-hide-store{display:none !important;}' +
      '#ksp-panel img{max-width:100%;}' +
      '#' + TAB_ID + '{white-space:nowrap;}' +
      // 按钮动效：过渡曲线与官方按钮同一套（cubic-bezier(.4,0,.2,1) / .15s），
      // 另外补上官方没有的按压缩放与键盘焦点环。
      '.ksp-btn{transition:background-color .15s cubic-bezier(.4,0,.2,1),color .15s cubic-bezier(.4,0,.2,1),border-color .15s cubic-bezier(.4,0,.2,1),box-shadow .15s cubic-bezier(.4,0,.2,1),transform .1s cubic-bezier(.4,0,.2,1);}' +
      '.ksp-btn:active:not(:disabled){transform:scale(.94);}' +
      '[data-ksp-undo]:hover{background:rgba(100,140,190,.13);border-color:var(--color-tab-active-border,#7395b9)}' +
      '.ksp-btn:focus-visible{outline:2px solid #2563eb;outline-offset:2px;}' +
      // 确认态：琥珀色，和蓝色"可点"态一眼能分开
      '.ksp-btn-armed{background:#fef3c7;border-color:#f59e0b;color:#b45309;}' +
      '.ksp-btn-armed:hover{background:#fde68a;}' +
      '.dark .ksp-btn-armed{background:rgba(245,158,11,.16);border-color:#b45309;color:#fbbf24;}' +
      '.dark .ksp-btn-armed:hover{background:rgba(245,158,11,.26);}' +
      // 卡片离场：先淡出再让网格收拢，直接 display:none 是"啪"地消失，看不出发生了什么
      '.ksp-leaving{opacity:0;transform:scale(.97);transition:opacity .16s ease,transform .16s ease;pointer-events:none;}' +
      '@media (prefers-reduced-motion: reduce){.ksp-btn,.ksp-leaving{transition:none;}.ksp-btn:active:not(:disabled){transform:none;}}';
    (document.head || document.documentElement).appendChild(st);
  }

  // 在官方面板同级容器里维护自建面板
  function ensurePanel() {
    var tb = findTabBar();
    var panel = storePanel();
    // 官方面板找不到时（例如从未打开过插件商店、网格尚未渲染）退化挂到标签栏同级容器末尾
    var host = panel ? panel.parentElement : (tb ? tb.bar.parentElement : null);
    if (!host) return;
    var mine = document.getElementById(PANEL_ID);
    if (!mine) {
      mine = document.createElement('div');
      mine.id = PANEL_ID;
      mine.style.display = 'none';
      var tools = el('div', 'flex items-center justify-end mb-4');
      tools.setAttribute('data-ksp-tools', '');
      var clearBtn = clickBtn(
        'px-3 py-1.5 text-sm rounded-md border border-gray-300 dark:border-gray-600 text-theme-supporting hover:text-theme-strong',
        T().clearAll,
        function () {
          var ask = window.confirm ? window.confirm(T().clearConfirm) : true;
          if (ask) clearAllHidden();
        }
      );
      clearBtn.setAttribute('data-ksp-clear', '1');
      tools.appendChild(clearBtn);
      mine.appendChild(tools);
      var grid = el('div', 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4');
      grid.setAttribute('data-ksp-grid', '1');
      mine.appendChild(grid);
      var pager = document.createElement('div');
      pager.setAttribute('data-ksp-pager', '1');
      pager.style.display = 'none';
      mine.appendChild(pager);
      host.insertBefore(mine, panel ? panel.nextSibling : null);
      renderMine();
    } else if (panel) {
      if (mine.previousElementSibling !== panel) host.insertBefore(mine, panel.nextSibling);
    } else if (mine.parentElement !== host) {
      host.appendChild(mine);
    }
  }

  // 用自注入的 CSS 类（而非 inline style）隐藏官方面板：
  // v-show 只会改写 inline display，压不过 !important，因此不会被 Vue 覆盖掉。
  // 切到「不感兴趣插件」页时，当前显示的官方面板（不论哪个）都应让位。
  function applyStoreHidden() {
    var marked = document.querySelectorAll('.ksp-hide-store');
    var want = mineActive ? visiblePanels() : [];
    var i;
    for (i = 0; i < marked.length; i++) {
      if (want.indexOf(marked[i]) < 0) marked[i].classList.remove('ksp-hide-store');
    }
    for (i = 0; i < want.length; i++) {
      if (!want[i].classList.contains('ksp-hide-store')) want[i].classList.add('ksp-hide-store');
    }
  }


  // 切换自建页 / 官方商店页
  function setMine(on) {
    if (on) measureStore(true);
    mineActive = !!on;
    if (!mineActive) activeComments?.close();
    var mine = document.getElementById(PANEL_ID);
    if (mine) mine.style.display = mineActive ? '' : 'none';
    applyStoreHidden();
    if (mineActive) groupView.release(false);
    if (mineActive) renderMine();
    ensureTab();
  }

  // 点击任何官方标签页时，关闭自定义页
  document.addEventListener('click', function (ev) {
    var t = ev.target;
    if (!t || !t.closest) return;
    var btn = t.closest('button');
    if (!btn) return;
    if (btn.id === TAB_ID) return;
    if (!mineActive) return;
    var tb = findTabBar();
    if (tb && tb.bar.contains(btn)) setMine(false);
  }, true);

  // ---------------------------------------------------------------- 自定义页渲染
  function el(tag, cls, txt) {
    var n = document.createElement(tag);
    // 自有节点标记：MutationObserver 靠它把"自己画的界面"和"官方渲染的界面"分开
    n.__ksp = 1;
    if (cls) n.className = cls;
    if (txt != null) n.textContent = txt;
    return n;
  }

  // 自建页卡片：结构与官方 PluginCard 的 store 模式一致
  // 造一颗「不冒泡」的按钮：卡片自身 click 会开详情、面板里也有全局监听，
  // 按钮处理完必须 stopPropagation，否则会被当成点卡片。disabled 时也顺手禁掉点击。
  function clickBtn(cls, label, onClick, disabled) {
    var btn = el('button', cls, label);
    btn.type = 'button';
    btn.style.whiteSpace = 'nowrap';
    btn.disabled = !!disabled;
    if (onClick) {
      btn.addEventListener('click', function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        onClick(btn);
      });
    }
    return btn;
  }

  function buildCard(key, record) {
    const item = recordItem(record), snap = liveRecord(record, item);
    var card = el('div', 'glass-card rounded-lg shadow p-4 flex flex-col cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-500');
    card.__kspKey = key;
    card.setAttribute('role', 'button');
    card.setAttribute('tabindex', '0');
    // 和官方卡片行为一致：点卡片空白处打开详情弹窗，点按钮/链接不触发
    card.addEventListener('click', function (ev) {
      var t = ev.target;
      if (t && t.closest && t.closest('a, button, input, select, textarea')) return;
      openDetails(snap);
    });
    // 官方卡片支持回车/空格打开详情（PluginCard.vue:8-9），自建卡片也要能用键盘
    card.addEventListener('keydown', function (ev) {
      if (ev.target !== card || (ev.key !== 'Enter' && ev.key !== ' ' && ev.key !== 'Spacebar')) return;
      ev.preventDefault();
      openDetails(snap);
    });

    var head = el('div', 'flex items-start justify-between mb-3');
    var left = el('div', 'flex min-w-0 items-start gap-3');
    if (snap.icon) {
      var iconWrap = el('div', 'flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-[10px]');
      var img = document.createElement('img');
      img.setAttribute('src', snap.icon);
      img.setAttribute('alt', '');
      img.className = 'h-full w-full object-contain';
      iconWrap.appendChild(img);
      left.appendChild(iconWrap);
    }
    var titleBox = el('div', 'min-w-0');
    titleBox.appendChild(el('div', 'text-base font-semibold text-theme-high truncate', snap.title || ''));
    var sub = subtitle(snap.version || '?', snap.author);
    titleBox.appendChild(el('div', 'mt-1 text-xs text-theme-subtle', sub));
    var core = snap.raw && snap.raw.core_version;
    if (core) titleBox.appendChild(el('div', 'mt-1 text-xs text-theme-faint', T().coreVersion + ': ' + core));
    left.appendChild(titleBox);
    head.appendChild(left);
    card.appendChild(head);

    if (snap.description) card.appendChild(el('p', 'text-sm text-theme-supporting line-clamp-3 mb-3', snap.description));

    if (snap.tags && snap.tags.length) {
      card.appendChild(tagChips(snap.tags, 'flex flex-wrap gap-1.5 mb-3', TAG_CHIP + ' text-[10px]'));
    }

    var bottom = el('div', 'mt-auto');
    var row = el('div', 'flex flex-wrap items-center justify-end gap-2');
    if (!record.repo || item?.repo) commentButton(row, item?.id, null);
    var undo = clickBtn(BTN_NEUTRAL + ' ksp-btn', T().undo, function () { undoHidden(key, false, card); });
    undo.setAttribute('data-ksp-undo', '');
    row.appendChild(undo);
    row.appendChild(clickBtn(BTN_PRIMARY, T().restoreAndGo, function () { undoHidden(key, true); }));

    bottom.appendChild(row);
    card.appendChild(bottom);
    return card;
  }

  // 分页条复刻官方（PluginView.vue:636-656）：只在超过一页时出现，中缝显示「第 x / y 页」
  function pagerText(page, total) {
    return lang() === 'zh' ? ('第 ' + page + ' / ' + total + ' 页') : ('Page ' + page + ' of ' + total);
  }

  function renderPager(totalItems) {
    var mine = document.getElementById(PANEL_ID);
    if (!mine) return;
    var pager = mine.querySelector('[data-ksp-pager]');
    if (!pager) return;
    pager.textContent = '';
    var totalPages = Math.max(1, Math.ceil(totalItems / STORE_PAGE_SIZE));
    if (totalItems <= STORE_PAGE_SIZE) { pager.style.display = 'none'; pager.className = ''; return; }
    pager.style.display = '';
    pager.className = 'mt-6 flex items-center justify-center gap-3';
    pager.appendChild(clickBtn(PAGE_BTN, T().prevPage, function () {
      if (minePage > 1) { minePage--; renderMine(); }
    }, minePage <= 1));
    pager.appendChild(el('span', 'text-sm text-theme-subtle', pagerText(minePage, totalPages)));
    pager.appendChild(clickBtn(PAGE_BTN, T().nextPage, function () {
      if (minePage < totalPages) { minePage++; renderMine(); }
    }, minePage >= totalPages));
  }

  // 渲染自建页（按 hiddenAt 倒序、每页 STORE_PAGE_SIZE 张）
  function renderMine(undo) {
    var mine = document.getElementById(PANEL_ID);
    if (!mine) return;
    var grid = mine.querySelector('[data-ksp-grid]');
    if (!grid) return;
    upgradeHiddenRecords();
    // Reopening an unchanged page only needs a layout check. Every successful
    // write or new list replaces one of these maps; never cache rendered HTML.
    const prev = grid.__kspView;
    const locale = lang();
    if (!undo && prev && prev.hidden === hidden && prev.catalog === itemsById &&
        prev.installed === installedById && prev.locale === locale && prev.page === minePage &&
        prev.count === grid.childElementCount && prev.first === grid.firstElementChild) {
      alignMine(); return;
    }
    const remember = () => {
      grid.__kspView = {hidden, catalog:itemsById, installed:installedById, locale, page:minePage,
        count:grid.childElementCount, first:grid.firstElementChild};
      activeComments?.reconnect(grid);
    };
    const before = undo === true ? rememberLayout(grid) : null;
    grid.textContent = '';
    var keys = Object.keys(hidden);
    keys.sort(function (a, b) {
      return ((hidden[b] && hidden[b].hiddenAt) || 0) - ((hidden[a] && hidden[a].hiddenAt) || 0);
    });
    if (!keys.length) {
      var empty = el('div', 'flex flex-col items-center justify-center py-16 gap-2 col-span-full');
      empty.style.gridColumn = '1 / -1';
      empty.appendChild(el('div', 'text-sm text-theme-subtle', T().empty));
      empty.appendChild(el('div', 'text-xs text-theme-faint', T().emptyHint));
      grid.appendChild(empty);
      renderPager(0);
      remember();
      settleLayout(grid, before);
      return;
    }
    var totalPages = Math.max(1, Math.ceil(keys.length / STORE_PAGE_SIZE));
    if (minePage > totalPages) minePage = totalPages;
    if (minePage < 1) minePage = 1;
    var start = (minePage - 1) * STORE_PAGE_SIZE;
    var slice = keys.slice(start, start + STORE_PAGE_SIZE);
    for (var i = 0; i < slice.length; i++) {
      const card = buildCard(slice[i], hidden[slice[i]]);
      if (before) card.setAttribute('data-ksp-settled', '');
      grid.appendChild(card);
    }
    alignMine();
    renderPager(keys.length);
    remember();
    settleLayout(grid, before);
  }

  // 轻提示，2.6s 后自动消失
  // requestAnimationFrame 在老浏览器/测试环境里可能不存在，缺了就直接下一帧
  var nextFrame = typeof window.requestAnimationFrame === 'function'
    ? function (f) { return window.requestAnimationFrame(f); }
    : function (f) { return setTimeout(f, 16); };
  function toast(msg, kind) {
    var box = document.getElementById('ksp-toast');
    if (!box) {
      box = document.createElement('div');
      box.id = 'ksp-toast';
      box.style.cssText = 'position:fixed;left:50%;bottom:34px;transform:translateX(-50%);z-index:99999;display:flex;flex-direction:column;gap:8px;align-items:center;pointer-events:none;';
      document.body.appendChild(box);
    }
    // 连点几下时提示会叠成一大坨，最多留 4 条
    while (box.children.length >= 4) box.removeChild(box.firstChild);
    var bg = kind === 'err' ? 'background:#b91c1c;' : 'background:#111827;';
    var item = document.createElement('div');
    item.style.cssText = 'padding:8px 14px;border-radius:8px;font-size:13px;color:#fff;box-shadow:0 8px 24px rgba(0,0,0,.18);opacity:0;transition:opacity .18s ease;' + bg;
    item.textContent = String(msg);
    item.__ksp = 1;
    box.appendChild(item);
    nextFrame(function () { item.style.opacity = '1'; });
    setTimeout(function () {
      item.style.opacity = '0';
      setTimeout(function () { if (item.parentNode) item.parentNode.removeChild(item); }, 220);
    }, 2600);
  }

  // ---------------------------------------------------------------- 主循环
  // 只做"立刻见效"的那几件事：官方一渲染出卡片就当场隐藏。
  // MutationObserver 直接调它（不经过 120ms 防抖），切页/翻页回来才不会先亮一下再消失。
  var syncing = false;
  function quickSync(mask) {
    if (syncing) return;
    syncing = true;
    try {
      if (!document.getElementById(TAB_ID) || !document.getElementById(PANEL_ID) || lang() !== langSeen) {
        tick(); return;
      }
      if (mask & 1) syncInstalled();
      if (mask & 2) {
        var infos = cardInfos();
        ensureCardButtons(infos);
        applyHidden(infos);
      }
    } catch (e) {
      if (window.console && console.warn) console.warn('[store-purifier]',e);
    } finally { syncing = false; }
  }

  // Bit 1: installed cards. Bit 2: store cards. A parent replacement affects both.
  function changedGrids(muts) {
    if (!tabBarCache?.bar.isConnected) return 0;
    var home = installedPanel(), grid = storeGrid(), mask = 0;
    for (var i = 0; i < muts.length; i++) {
      var m = muts[i], node = m.target.nodeType === 1 ? m.target : m.target.parentElement;
      if (!node || node.__ksp) continue;
      if (home && m.type === 'childList' && (home.contains(node) || node.contains(home))) mask |= 1;
      if (grid && (grid.contains(node) || node.contains(grid))) mask |= 2;
      if (mask === 3) break;
    }
    return mask;
  }

  var timer = null;
  // 主循环：维持标签 / 面板 / 样式 / 隐藏状态
  function tick() {
    // 标签页在后台时不做 DOM 同步：浏览器照样跑定时器，2.5s 一轮白烧 CPU
    if (document.visibilityState === 'hidden' || !onPluginPage()) return;
    // 视图状态必须每轮复位：详情弹窗挂在 body 上，离开插件页后不会自己消失。
    try { reclaimViewState(); } catch (e) { /* ignore */ }
    // 既没有官方标签栏也没有我们的面板 = 不在插件页。此时后面的同步全是白跑：
    // 在聊天页/设置页也会每 120ms 扫一遍网格候选、跑完整同步。
    if (!findTabBar() && !document.getElementById(PANEL_ID)) return;
    try {
      injectStyle();
      syncLanguage();
      ensureTab();
      ensurePanel();
      syncInstalled();
      // 卡片匹配只算一次，按钮注入与隐藏判定共用（两者都不改卡片自身的可识别信息）
      var infos = cardInfos();
      applyStoreHidden();
      ensureCardButtons(infos);
      applyHidden(infos);
      if (mineActive) {
        // 商店清单或内置状态迟到时，让同一次重绘同步按钮和现有评论窗。
        const view = document.querySelector('#ksp-panel [data-ksp-grid]')?.__kspView;
        if (view && (view.catalog !== itemsById || view.installed !== installedById)) renderMine();
        else alignMine();
      }
      else measureStore();
    } catch (e) {
      if (window.console && console.warn) console.warn('[store-purifier]', e);
    }
  }
  // 120ms 防抖，避免一阵 DOM 变化触发多次重排
  function schedule() {
    if (timer) return;
    timer = setTimeout(function () { timer = null; tick(); }, 120);
  }

  // 我们自己的节点（面板 / 吐司 / 弹窗 / 注入的按钮）引起的 DOM 变化不该触发同步：
  // 渲染自建页一次插入十几张卡片，每张都让主循环白扫一遍网格。
  function isMineNode(n) {
    if (!n || n.nodeType !== 1) return true;
    if (n.__ksp) return true;
    if (n.id === PANEL_ID || n.id === 'ksp-toast' || n.id === 'ksp-style' || n.id === TAB_ID) return true;
    return !!(n.closest && n.closest('#' + PANEL_ID + ',#ksp-toast,[data-ksp-dlg]'));
  }
  function onlyMineMutations(muts) {
    for (var i = 0; i < muts.length; i++) {
      var m = muts[i];
      if (!m) continue;
      if (!isMineNode(m.target)) return false;
      var added = m.addedNodes || [];
      for (var j = 0; j < added.length; j++) if (!isMineNode(added[j])) return false;
      var gone = m.removedNodes || [];
      for (var k = 0; k < gone.length; k++) if (!isMineNode(gone[k])) return false;
    }
    return true;
  }

  // 路由地址可能不变，但官方组件已整体替换。新请求甚至可能先于观察回调开始。
  function releaseDetachedView() {
    groupView.release(false);
    if (tabBarCache && !tabBarCache.bar.isConnected) releasePluginView();
  }

  // 页面所有的请求、DOM 引用和临时结论同时失效；用户的名单和偏好不在这里清理。
  function releasePluginView() {
    groupView.release(true);
    pageEpoch++;
    latestStore = null;
    ingestItems([]);
    installedById = null;
    queueRequested = queueSettled = false;
    noDiscussion = nullMap();
    commentRequests = nullMap();
    if (refilterTimer) { clearTimeout(refilterTimer); refilterTimer = null; }
    if (timer) { clearTimeout(timer); timer = null; }
    disarmConfirm();
    if (dlgWrap) closeDetails();
    activeComments?.close();
    mineActive = false; minePage = 1;
    tabBarCache = storeGridRef = lastStoreLayout = null;
    touched.length = 0;
  }

  // Keep only a route wake-up outside the plugin screen. Don't inspect chat/log mutations.
  function onPluginPage() {
    return /(?:^|\/)plugin\/?$/.test(location.pathname) || !!tabBarCache?.bar.isConnected;
  }

  // The observer handles real changes. Keep a cheap recovery check for replaced views.
  function checkView() {
    if (document.visibilityState === 'hidden' || !onPluginPage()) return;
    var tab = document.getElementById(TAB_ID), panel = document.getElementById(PANEL_ID);
    if (!tab && !panel && !mineActive && !dlgWrap && !findTabBar()) return;
    if (!tab || !panel || !tabBarCache?.bar.isConnected || tab.parentElement !== tabBarCache.bar ||
        lang() !== langSeen || (mineActive && panel.style.display === 'none') || dlgWrap) tick();
  }

  // 首次运行，并监听 DOM 变化持续同步
  function boot() {
    tick();
    window.addEventListener('resize', () => { if (onPluginPage()) schedule(); });
    document.addEventListener('input', function (e) {
      if (e.target && e.target.closest('[data-ksp-home]')) schedule();
    }, true);
    try {
      let active;
      const mo = new MutationObserver(function (muts) {
        const here = onPluginPage();
        if (here !== active) {
          if (!here) releasePluginView();
          watch(here);
        }
        if (!here) return;
        releaseDetachedView();
        if (onlyMineMutations(muts)) return;
        if (!tabBarCache?.bar.isConnected) {
          if (findTabBar()) tick();
          return;
        }
        const mask = changedGrids(muts);
        if (mask) quickSync(mask);
        else schedule();
      });
      function watch(here) {
        active = here;
        const options = { childList:true, subtree:true };
        if (here) options.attributeFilter = ['style'];
        mo.observe(document.body, options);
      }
      watch(onPluginPage());
    } catch (e) { /* The periodic check still recovers a replaced view. */ }
    setInterval(checkView, 2500);
    // 确认态是挂在按钮上的临时状态：按 Esc 或点页面别处都算反悔
    document.addEventListener('keydown', function (ev) {
      if (confirmState && ev && (ev.key === 'Escape' || ev.key === 'Esc')) disarmConfirm();
    }, true);
    document.addEventListener('click', function (ev) {
      var st = confirmState;
      if (!st || !ev) return;
      var t = ev.target;
      // 点确认态按钮本身不算反悔（否则第二次点击会被这里先撤掉，永远藏不掉）
      if (t && st.btn && (t === st.btn || (st.btn.contains && st.btn.contains(t)))) return;
      disarmConfirm();
    }, true);
    window.addEventListener('storage', function (ev) {
      if (ev.key === LS_KEY || ev.key === null) receiveHidden(normalizeHidden(loadHidden()));
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
