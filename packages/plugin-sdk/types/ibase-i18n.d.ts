// Ibase 业务插件专用国际化复用类型声明（与 /_host/i18n.js 及 sdk/ibase-i18n.js 100% 对齐）。
import type { PluginLocaleSnapshot } from './ibase-plugin.d.ts';

export type IbaseI18nParams = Record<string, string | number | boolean | null | undefined>;
export type IbaseMessageCatalog = Record<string, string>;

export interface CreatePluginI18nOptions {
  messages?: Record<string, IbaseMessageCatalog>;
  defaultLocale?: string;
  fallbackLocale?: string;
  autoSync?: boolean;
  autoDom?: boolean;
  onLocaleChange?: (locale: string, instance: PluginI18nInstance) => void;
}

export interface PluginI18nInstance {
  readonly ready: Promise<PluginI18nInstance>;
  getLocale(): string;
  getDir(): 'ltr' | 'rtl';
  getAvailableLocales(): PluginLocaleSnapshot['availableLocales'];
  registerMessages(localeCode: string, dict: IbaseMessageCatalog): void;
  setLocale(localeCode: string): void;
  t(key: string, params?: IbaseI18nParams, fallback?: string): string;
  applyDom(scope?: ParentNode): void;
  onChange(listener: (locale: string, instance: PluginI18nInstance) => void): () => void;
}

export function interpolate(template: string, params?: IbaseI18nParams): string;
export function normalizeLocale(
  input?: string | null,
  availableLocales?: PluginLocaleSnapshot['availableLocales'],
): string;
export function createPluginI18n(options?: CreatePluginI18nOptions): PluginI18nInstance;
