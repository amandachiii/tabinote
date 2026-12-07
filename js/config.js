(function (root) {
  'use strict';

  /**
   * Supabase 連線設定（選填）
   * 留空時會自動以「本機預覽模式」運作。
   * 建好 Supabase 專案後，將 Project URL 與 Publishable / Anon Key 填入下方即可啟用多人雲端同步。
   * 亦可在網頁右上角「設定 → 雲端同步」直接輸入測試。
   */
  root.TABINOTE_CONFIG = root.TABINOTE_CONFIG || {
    SUPABASE_URL: 'https://itlkwmewoqnfmlygdwlf.supabase.co',
    SUPABASE_ANON_KEY: 'sb_publishable_WmsOypHAon8yrA99FQRV5w_NA1K097D',
    GEMINI_API_KEY: ''
  };

  var STORAGE_CONFIG_KEY = 'tabinote_supabase_cfg_v1';
  var STORAGE_GEMINI_KEY = 'tabinote_gemini_cfg_v1';

  var TabiNote = (root.TabiNote = root.TabiNote || {});

  function getRuntimeSupabaseConfig() {
    var fileUrl = (root.TABINOTE_CONFIG && root.TABINOTE_CONFIG.SUPABASE_URL) || '';
    var fileKey = (root.TABINOTE_CONFIG && root.TABINOTE_CONFIG.SUPABASE_ANON_KEY) || '';

    var saved = null;
    try {
      if (typeof localStorage !== 'undefined') {
        var raw = localStorage.getItem(STORAGE_CONFIG_KEY);
        if (raw) saved = JSON.parse(raw);
      }
    } catch (_) {
      saved = null;
    }

    var url = ((saved && saved.url) || fileUrl || '').trim().replace(/\/+$/, '');
    var anonKey = ((saved && saved.anonKey) || fileKey || '').trim();

    return {
      url: url,
      anonKey: anonKey,
      source: saved && saved.url ? 'browser' : (fileUrl ? 'file' : 'none'),
      isConfigured: Boolean(url && anonKey)
    };
  }

  function saveRuntimeSupabaseConfig(url, anonKey) {
    var cleanUrl = (url || '').trim().replace(/\/+$/, '');
    var cleanKey = (anonKey || '').trim();
    if (typeof localStorage !== 'undefined') {
      if (!cleanUrl && !cleanKey) {
        localStorage.removeItem(STORAGE_CONFIG_KEY);
      } else {
        localStorage.setItem(
          STORAGE_CONFIG_KEY,
          JSON.stringify({ url: cleanUrl, anonKey: cleanKey })
        );
      }
    }
    return getRuntimeSupabaseConfig();
  }

  function getRuntimeGeminiConfig() {
    var fileKey = (root.TABINOTE_CONFIG && root.TABINOTE_CONFIG.GEMINI_API_KEY) || '';
    var savedKey = '';
    try {
      if (typeof localStorage !== 'undefined') {
        savedKey = localStorage.getItem(STORAGE_GEMINI_KEY) || '';
      }
    } catch (_) {
      savedKey = '';
    }
    var apiKey = (savedKey || fileKey || '').trim();
    return {
      apiKey: apiKey,
      source: savedKey ? 'browser' : (fileKey ? 'file' : 'none'),
      isConfigured: Boolean(apiKey)
    };
  }

  function saveRuntimeGeminiKey(apiKey) {
    var clean = (apiKey || '').trim();
    if (typeof localStorage !== 'undefined') {
      if (!clean) {
        localStorage.removeItem(STORAGE_GEMINI_KEY);
      } else {
        localStorage.setItem(STORAGE_GEMINI_KEY, clean);
      }
    }
    return getRuntimeGeminiConfig();
  }

  TabiNote.config = {
    getRuntimeSupabaseConfig: getRuntimeSupabaseConfig,
    saveRuntimeSupabaseConfig: saveRuntimeSupabaseConfig,
    getRuntimeGeminiConfig: getRuntimeGeminiConfig,
    saveRuntimeGeminiKey: saveRuntimeGeminiKey
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
