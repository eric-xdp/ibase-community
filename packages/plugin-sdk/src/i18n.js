/**
 * Ibase 业务插件专用国际化复用模块（零依赖，兼容宿主运行期与离线开发态）。
 *
 * 使用方式一（推荐，零体积）：在插件 HTML 中直接引入宿主公共资源：
 *   <script src="/_host/i18n.js"></script>
 *   <script>
 *     const i18n = window.IbaseI18n.createI18n({
 *       messages: { 'zh-CN': { title: '订单看板' }, 'en-US': { title: 'Orders' } },
 *     });
 *     i18n.ready.then(() => console.log(i18n.t('title'), i18n.t('common.save')));
 *   </script>
 *
 * 使用方式二（构建期复用）：在插件源码中直接 import 本文件：
 *   import { createPluginI18n } from '../../../sdk/ibase-i18n.js';
 */

export function interpolate(template, params) {
  if (!params || typeof template !== 'string') return template;
  return template.replace(/\{([a-zA-Z0-9_.-]+)\}/g, (match, token) => {
    const val = params[token];
    return val === undefined || val === null ? match : String(val);
  });
}

export function normalizeLocale(input, availableLocales) {
  if (!input || typeof input !== 'string') return 'zh-CN';
  const cleaned = input.trim().replace(/_/g, '-');
  if (!cleaned) return 'zh-CN';
  const lower = cleaned.toLowerCase();
  if (Array.isArray(availableLocales)) {
    for (const item of availableLocales) {
      if (item && String(item.code).toLowerCase() === lower) return item.code;
    }
  }
  const primary = lower.split('-')[0];
  if (primary === 'zh') return 'zh-CN';
  if (primary === 'en') return 'en-US';
  return cleaned;
}

/**
 * 创建与 Ibase 宿主实时联动的插件国际化实例：
 * - 自动同步宿主当前语言（zh-CN / en-US / 未来扩展语言）
 * - 自动复用宿主 common.* / errors.* / phase.* 公共词条
 * - 支持插件自带词典注册与声明式 data-i18n 属性自动翻译
 */
export function createPluginI18n(options = {}) {
  if (typeof window !== 'undefined' && window.IbaseI18n && typeof window.IbaseI18n.createI18n === 'function') {
    return window.IbaseI18n.createI18n(options);
  }

  const catalogs = {};
  if (options.messages && typeof options.messages === 'object') {
    for (const [code, dict] of Object.entries(options.messages)) {
      catalogs[code] = { ...dict };
    }
  }
  let fallbackLocale = options.fallbackLocale || 'zh-CN';
  let currentLocale = options.defaultLocale
    || (typeof document !== 'undefined' && document.documentElement?.lang)
    || fallbackLocale;
  let currentDir = 'ltr';
  let commonMessages = {};
  let availableLocales = [];
  const listeners = new Set();

  const applySnapshot = snap => {
    if (!snap || typeof snap !== 'object') return;
    if (Array.isArray(snap.availableLocales)) availableLocales = snap.availableLocales;
    if (snap.fallbackLocale) fallbackLocale = snap.fallbackLocale;
    if (snap.commonMessages && typeof snap.commonMessages === 'object') {
      commonMessages = { ...snap.commonMessages };
    }
    if (snap.dir === 'rtl' || snap.dir === 'ltr') currentDir = snap.dir;
    if (snap.locale) currentLocale = normalizeLocale(snap.locale, availableLocales);
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.lang = currentLocale;
      document.documentElement.dir = currentDir;
    }
    if (options.autoDom !== false && typeof document !== 'undefined') {
      instance.applyDom(document);
    }
    for (const fn of listeners) {
      try { fn(currentLocale, instance); } catch { /* ignore */ }
    }
    if (typeof options.onLocaleChange === 'function') {
      try { options.onLocaleChange(currentLocale, instance); } catch { /* ignore */ }
    }
  };

  const instance = {
    getLocale: () => currentLocale,
    getDir: () => currentDir,
    getAvailableLocales: () => [...availableLocales],
    registerMessages(localeCode, dict) {
      if (!localeCode || !dict || typeof dict !== 'object') return;
      catalogs[localeCode] = { ...(catalogs[localeCode] || {}), ...dict };
    },
    setLocale(localeCode) {
      currentLocale = normalizeLocale(localeCode, availableLocales);
      if (typeof document !== 'undefined' && document.documentElement) {
        document.documentElement.lang = currentLocale;
      }
      if (options.autoDom !== false && typeof document !== 'undefined') {
        instance.applyDom(document);
      }
      for (const fn of listeners) {
        try { fn(currentLocale, instance); } catch { /* ignore */ }
      }
    },
    t(key, params, fallback) {
      const cur = catalogs[currentLocale];
      if (cur && typeof cur[key] === 'string') return interpolate(cur[key], params);
      if (typeof commonMessages[key] === 'string') return interpolate(commonMessages[key], params);
      const fb = catalogs[fallbackLocale];
      if (fb && typeof fb[key] === 'string') return interpolate(fb[key], params);
      return fallback !== undefined ? interpolate(fallback, params) : key;
    },
    applyDom(scope) {
      const container = scope || (typeof document !== 'undefined' ? document : null);
      if (!container || !container.querySelectorAll) return;
      for (const node of container.querySelectorAll('[data-i18n]')) {
        const k = node.getAttribute('data-i18n');
        if (k) node.textContent = instance.t(k);
      }
      const attrPairs = [
        ['data-i18n-placeholder', 'placeholder'],
        ['data-i18n-title', 'title'],
        ['data-i18n-aria-label', 'aria-label'],
      ];
      for (const [dataAttr, domAttr] of attrPairs) {
        for (const el of container.querySelectorAll(`[${dataAttr}]`)) {
          const k = el.getAttribute(dataAttr);
          if (k) el.setAttribute(domAttr, instance.t(k));
        }
      }
    },
    onChange(fn) {
      if (typeof fn !== 'function') return () => {};
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },
    ready: Promise.resolve(),
  };

  const bridge = typeof window !== 'undefined' ? window.ibasePlugin?.locale : undefined;
  if (options.autoSync !== false && bridge && typeof bridge.get === 'function') {
    instance.ready = Promise.resolve(bridge.get())
      .then(snap => { applySnapshot(snap); return instance; })
      .catch(() => instance);
    if (typeof bridge.onChange === 'function') {
      bridge.onChange(applySnapshot);
    }
  }

  return instance;
}

export default { createPluginI18n, interpolate, normalizeLocale };
