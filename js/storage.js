(function (root) {
  'use strict';

  var TabiNote = (root.TabiNote = root.TabiNote || {});

  var LEGACY_STATE_KEY = 'tabinote_state_v1';
  var MULTI_STORE_KEY = 'tabinote_trips_v2';
  var ACTIVE_MEMBER_KEY = 'tabinote_active_member_v1';
  var LAST_SHARE_CODE_KEY = 'tabinote_last_share_code_v1';

  var realtimeSub = null;
  var realtimeTimer = null;

  function makeLocalTripId() {
    return 'lt_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
  }

  function normalizeState(state, fallbackLocalId) {
    if (!state || !state.trip || !Array.isArray(state.members)) {
      state = TabiNote.sampleData.createEmptyState();
    }
    state.localId = state.localId || fallbackLocalId || makeLocalTripId();
    state.trip.mode = state.trip.mode === 'solo' ? 'solo' : 'group';
    state.trip.themeColor = state.trip.themeColor || 'matcha';
    state.cloud = state.cloud || { tripId: null, shareCode: null };
    state.settledTransfers = state.settledTransfers || {};
    state.expenses = Array.isArray(state.expenses) ? state.expenses : [];
    state.paymentMethods = Array.isArray(state.paymentMethods) ? state.paymentMethods : [];
    state.updatedAt = state.updatedAt || new Date().toISOString();
    return state;
  }

  function readMultiStore() {
    var empty = { activeId: null, order: [], trips: {} };
    if (typeof localStorage === 'undefined') return empty;

    try {
      var rawV2 = localStorage.getItem(MULTI_STORE_KEY);
      if (rawV2) {
        var parsed = JSON.parse(rawV2);
        if (parsed && parsed.trips && typeof parsed.trips === 'object') {
          var order = Array.isArray(parsed.order)
            ? parsed.order.filter(function (id) { return Boolean(parsed.trips[id]); })
            : Object.keys(parsed.trips);
          Object.keys(parsed.trips).forEach(function (id) {
            parsed.trips[id] = normalizeState(parsed.trips[id], id);
            if (order.indexOf(id) === -1) order.push(id);
          });
          if (order.length > 0) {
            var activeId = parsed.activeId && parsed.trips[parsed.activeId] ? parsed.activeId : order[0];
            return { activeId: activeId, order: order, trips: parsed.trips };
          }
        }
      }

      // 無損遷移舊版單旅程快取 (tabinote_state_v1)
      var rawV1 = localStorage.getItem(LEGACY_STATE_KEY);
      if (rawV1) {
        var legacy = normalizeState(JSON.parse(rawV1));
        var storeFromLegacy = {
          activeId: legacy.localId,
          order: [legacy.localId],
          trips: {}
        };
        storeFromLegacy.trips[legacy.localId] = legacy;
        writeMultiStore(storeFromLegacy);
        return storeFromLegacy;
      }
    } catch (_) {
      // ignore corrupted storage
    }

    var fresh = normalizeState(TabiNote.sampleData.createEmptyState());
    var initialStore = {
      activeId: fresh.localId,
      order: [fresh.localId],
      trips: {}
    };
    initialStore.trips[fresh.localId] = fresh;
    writeMultiStore(initialStore);
    return initialStore;
  }

  function writeMultiStore(store) {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(MULTI_STORE_KEY, JSON.stringify(store));
      var active = store.activeId && store.trips[store.activeId];
      if (active) {
        localStorage.setItem(LEGACY_STATE_KEY, JSON.stringify(active));
        if (active.cloud && active.cloud.shareCode) {
          localStorage.setItem(LAST_SHARE_CODE_KEY, active.cloud.shareCode);
        }
      }
    } catch (_) {
      // ignore quota error
    }
  }

  function loadLocalState() {
    var store = readMultiStore();
    return JSON.parse(JSON.stringify(store.trips[store.activeId]));
  }

  function saveLocalState(state) {
    var store = readMultiStore();
    var normalized = normalizeState(JSON.parse(JSON.stringify(state)), store.activeId);
    normalized.updatedAt = new Date().toISOString();

    // 若這筆資料有 cloud.shareCode 且清單裡已有同一個 shareCode，沿用其 localId 避免重複項目
    if (normalized.cloud && normalized.cloud.shareCode) {
      var matchedId = store.order.find(function (id) {
        var t = store.trips[id];
        return t && t.cloud && t.cloud.shareCode === normalized.cloud.shareCode;
      });
      if (matchedId) {
        normalized.localId = matchedId;
      }
    }

    store.trips[normalized.localId] = normalized;
    if (store.order.indexOf(normalized.localId) === -1) {
      store.order.unshift(normalized.localId);
    }
    store.activeId = normalized.localId;
    writeMultiStore(store);
    return normalized;
  }

  /**
   * 列出所有已儲存的旅程摘要（依建立／排序顯示）
   */
  function listTrips() {
    var store = readMultiStore();
    return store.order.map(function (id) {
      var st = store.trips[id];
      return {
        localId: id,
        isActive: id === store.activeId,
        state: st
      };
    });
  }

  /**
   * 新增一趟獨立旅程（保留既有所有旅程不覆蓋）並切換為目前旅程
   */
  function addTripToList(newState) {
    var store = readMultiStore();
    var copy = JSON.parse(JSON.stringify(newState));
    copy.localId = makeLocalTripId();
    var normalized = normalizeState(copy, copy.localId);
    normalized.updatedAt = new Date().toISOString();

    store.trips[normalized.localId] = normalized;
    store.order.unshift(normalized.localId);
    store.activeId = normalized.localId;
    writeMultiStore(store);
    setUrlTripCode((normalized.cloud && normalized.cloud.shareCode) || '');
    return JSON.parse(JSON.stringify(normalized));
  }

  /**
   * 切換至指定 localId 的旅程
   */
  function switchToTrip(localId) {
    var store = readMultiStore();
    if (!store.trips[localId]) {
      return null;
    }
    store.activeId = localId;
    writeMultiStore(store);
    var target = JSON.parse(JSON.stringify(store.trips[localId]));
    setUrlTripCode((target.cloud && target.cloud.shareCode) || '');
    return target;
  }

  /**
   * 從本機清單中移除指定旅程（至少保留 1 趟旅程）
   */
  function deleteTripFromList(localId) {
    var store = readMultiStore();
    if (store.order.length <= 1 || !store.trips[localId]) {
      return { deleted: false, activeState: JSON.parse(JSON.stringify(store.trips[store.activeId])) };
    }
    delete store.trips[localId];
    store.order = store.order.filter(function (id) { return id !== localId; });
    if (store.activeId === localId) {
      store.activeId = store.order[0];
    }
    writeMultiStore(store);
    var active = JSON.parse(JSON.stringify(store.trips[store.activeId]));
    setUrlTripCode((active.cloud && active.cloud.shareCode) || '');
    return { deleted: true, activeState: active };
  }

  function getActiveMemberId(members) {
    var saved = null;
    try {
      if (typeof localStorage !== 'undefined') {
        saved = localStorage.getItem(ACTIVE_MEMBER_KEY);
      }
    } catch (_) {
      saved = null;
    }
    if (saved && (members || []).some(function (m) { return m.id === saved; })) {
      return saved;
    }
    return members && members.length > 0 ? members[0].id : null;
  }

  function setActiveMemberId(memberId) {
    try {
      if (typeof localStorage !== 'undefined' && memberId) {
        localStorage.setItem(ACTIVE_MEMBER_KEY, memberId);
      }
    } catch (_) {
      // ignore
    }
  }

  function getUrlTripCode() {
    try {
      if (typeof window !== 'undefined' && window.location && window.location.search) {
        var params = new URLSearchParams(window.location.search);
        return (params.get('trip') || '').trim();
      }
    } catch (_) {
      return '';
    }
    return '';
  }

  function setUrlTripCode(shareCode) {
    try {
      if (typeof window === 'undefined' || !window.history || !window.location) return;
      if (window.location.protocol === 'file:') return;
      var url = new URL(window.location.href);
      if (shareCode) {
        url.searchParams.set('trip', shareCode);
      } else {
        url.searchParams.delete('trip');
      }
      window.history.replaceState({}, '', url.toString());
    } catch (_) {
      // ignore
    }
  }

  function buildShareUrl(shareCode) {
    if (!shareCode) return '';
    try {
      if (typeof window !== 'undefined' && window.location && window.location.protocol !== 'file:') {
        var url = new URL(window.location.href);
        url.searchParams.set('trip', shareCode);
        return url.toString();
      }
    } catch (_) {
      // ignore
    }
    return '?trip=' + encodeURIComponent(shareCode);
  }

  function isCloudActive(state) {
    var cfg = TabiNote.config.getRuntimeSupabaseConfig();
    return Boolean(cfg.isConfigured && state && state.cloud && state.cloud.tripId && state.cloud.shareCode);
  }

  function stopRealtime() {
    if (realtimeSub) {
      realtimeSub.unsubscribe();
      realtimeSub = null;
    }
    if (realtimeTimer) {
      clearTimeout(realtimeTimer);
      realtimeTimer = null;
    }
  }

  function startRealtime(state, onRemoteState) {
    stopRealtime();
    if (!isCloudActive(state)) return;
    var cfg = TabiNote.config.getRuntimeSupabaseConfig();
    if (!TabiNote.supabaseClient.hasSdk()) return;

    var localId = state.localId;
    realtimeSub = TabiNote.supabaseClient.subscribeTripChanges(
      cfg.url,
      cfg.anonKey,
      state.cloud.shareCode,
      state.cloud.tripId,
      function () {
        if (realtimeTimer) clearTimeout(realtimeTimer);
        realtimeTimer = setTimeout(function () {
          TabiNote.supabaseClient
            .loadTripByShareCode(cfg.url, cfg.anonKey, state.cloud.shareCode)
            .then(function (fresh) {
              fresh.localId = localId;
              var saved = saveLocalState(fresh);
              if (typeof onRemoteState === 'function') onRemoteState(saved);
            })
            .catch(function () {
              // keep cached local state on transient network drop
            });
        }, 280);
      }
    );
  }

  /**
   * 啟動初始化：若網址帶有 ?trip=邀請碼 且已設定 Supabase，自動載入並加入多旅程清單
   */
  function initLoad() {
    var local = loadLocalState();
    var cfg = TabiNote.config.getRuntimeSupabaseConfig();
    var urlCode = getUrlTripCode();
    var targetCode = urlCode || (local.cloud && local.cloud.shareCode) || '';

    if (cfg.isConfigured && targetCode && TabiNote.supabaseClient.hasSdk()) {
      return TabiNote.supabaseClient
        .loadTripByShareCode(cfg.url, cfg.anonKey, targetCode)
        .then(function (cloudState) {
          // 若是透過新的邀請碼加入，保存成清單中獨立旅程，不覆蓋原本本機旅程
          var store = readMultiStore();
          var existingId = store.order.find(function (id) {
            var t = store.trips[id];
            return t && t.cloud && t.cloud.shareCode === cloudState.cloud.shareCode;
          });
          cloudState.localId = existingId || makeLocalTripId();
          var saved = saveLocalState(cloudState);
          setUrlTripCode(saved.cloud.shareCode);
          return { state: saved, mode: 'cloud', notice: null };
        })
        .catch(function (err) {
          return {
            state: local,
            mode: 'local',
            notice: urlCode ? ('雲端載入失敗，已切換本機資料：' + err.message) : null
          };
        });
    }

    return Promise.resolve({
      state: local,
      mode: 'local',
      notice: urlCode && !cfg.isConfigured
        ? '偵測到旅程邀請碼，請先至「設定 → 雲端與 AI 翻譯」填入 Supabase 資訊以載入此旅程。'
        : null
    });
  }

  function persistExpense(state, expense) {
    saveLocalState(state);
    if (!isCloudActive(state)) return Promise.resolve();
    var cfg = TabiNote.config.getRuntimeSupabaseConfig();
    return TabiNote.supabaseClient.upsertExpense(
      cfg.url, cfg.anonKey, state.cloud.shareCode, state.cloud.tripId, expense
    ).then(function () {
      TabiNote.supabaseClient.notifyTripUpdated(cfg.url, cfg.anonKey, state.cloud.shareCode);
    });
  }

  function removeExpense(state, expenseId) {
    saveLocalState(state);
    if (!isCloudActive(state)) return Promise.resolve();
    var cfg = TabiNote.config.getRuntimeSupabaseConfig();
    return TabiNote.supabaseClient.deleteExpense(
      cfg.url, cfg.anonKey, state.cloud.shareCode, expenseId
    ).then(function () {
      TabiNote.supabaseClient.notifyTripUpdated(cfg.url, cfg.anonKey, state.cloud.shareCode);
    });
  }

  function persistTripAndSettings(state) {
    saveLocalState(state);
    if (!isCloudActive(state)) return Promise.resolve();
    var cfg = TabiNote.config.getRuntimeSupabaseConfig();
    return Promise.all([
      TabiNote.supabaseClient.updateTripMeta(cfg.url, cfg.anonKey, state.cloud.shareCode, state.cloud.tripId, state.trip),
      TabiNote.supabaseClient.syncMembers(cfg.url, cfg.anonKey, state.cloud.shareCode, state.cloud.tripId, state.members),
      TabiNote.supabaseClient.syncPaymentMethods(cfg.url, cfg.anonKey, state.cloud.shareCode, state.cloud.tripId, state.paymentMethods)
    ]).then(function () {
      TabiNote.supabaseClient.notifyTripUpdated(cfg.url, cfg.anonKey, state.cloud.shareCode);
    });
  }

  function persistSettled(state, transferKey, isSettled) {
    saveLocalState(state);
    if (!isCloudActive(state)) return Promise.resolve();
    var cfg = TabiNote.config.getRuntimeSupabaseConfig();
    return TabiNote.supabaseClient.setSettledTransfer(
      cfg.url, cfg.anonKey, state.cloud.shareCode, state.cloud.tripId, transferKey, isSettled
    ).then(function () {
      TabiNote.supabaseClient.notifyTripUpdated(cfg.url, cfg.anonKey, state.cloud.shareCode);
    });
  }

  function pullCloudState(state) {
    if (!isCloudActive(state)) return Promise.resolve(null);
    var cfg = TabiNote.config.getRuntimeSupabaseConfig();
    var localId = state.localId;
    return TabiNote.supabaseClient
      .loadTripByShareCode(cfg.url, cfg.anonKey, state.cloud.shareCode)
      .then(function (fresh) {
        fresh.localId = localId;
        return saveLocalState(fresh);
      });
  }

  function uploadCurrentTripToCloud(state) {
    var cfg = TabiNote.config.getRuntimeSupabaseConfig();
    if (!cfg.isConfigured) {
      return Promise.reject(new Error('請先填入 Supabase Project URL 與 Publishable / Anon Key。'));
    }
    var localId = state.localId;
    return TabiNote.supabaseClient.createCloudTrip(cfg.url, cfg.anonKey, state).then(function (cloudState) {
      cloudState.localId = localId;
      var saved = saveLocalState(cloudState);
      setUrlTripCode(saved.cloud.shareCode);
      return saved;
    });
  }

  function joinCloudTrip(shareCode) {
    var cfg = TabiNote.config.getRuntimeSupabaseConfig();
    if (!cfg.isConfigured) {
      return Promise.reject(new Error('請先填入 Supabase Project URL 與 Publishable / Anon Key。'));
    }
    return TabiNote.supabaseClient.loadTripByShareCode(cfg.url, cfg.anonKey, shareCode).then(function (cloudState) {
      var store = readMultiStore();
      var existingId = store.order.find(function (id) {
        var t = store.trips[id];
        return t && t.cloud && t.cloud.shareCode === cloudState.cloud.shareCode;
      });
      cloudState.localId = existingId || makeLocalTripId();
      var saved = saveLocalState(cloudState);
      setUrlTripCode(saved.cloud.shareCode);
      return saved;
    });
  }

  function disconnectCloud(state) {
    stopRealtime();
    var detached = JSON.parse(JSON.stringify(state));
    detached.cloud = { tripId: null, shareCode: null };
    var saved = saveLocalState(detached);
    setUrlTripCode('');
    return saved;
  }

  TabiNote.storage = {
    loadLocalState: loadLocalState,
    saveLocalState: saveLocalState,
    listTrips: listTrips,
    addTripToList: addTripToList,
    switchToTrip: switchToTrip,
    deleteTripFromList: deleteTripFromList,
    getActiveMemberId: getActiveMemberId,
    setActiveMemberId: setActiveMemberId,
    getUrlTripCode: getUrlTripCode,
    buildShareUrl: buildShareUrl,
    isCloudActive: isCloudActive,
    initLoad: initLoad,
    startRealtime: startRealtime,
    stopRealtime: stopRealtime,
    persistExpense: persistExpense,
    removeExpense: removeExpense,
    persistTripAndSettings: persistTripAndSettings,
    persistSettled: persistSettled,
    pullCloudState: pullCloudState,
    uploadCurrentTripToCloud: uploadCurrentTripToCloud,
    joinCloudTrip: joinCloudTrip,
    disconnectCloud: disconnectCloud
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
