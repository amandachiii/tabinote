(function (root) {
  'use strict';

  var TabiNote = (root.TabiNote = root.TabiNote || {});

  var LEGACY_STATE_KEY = 'tabinote_state_v1';
  var MULTI_STORE_KEY = 'tabinote_trips_v2';
  var ACTIVE_MEMBER_KEY = 'tabinote_active_member_v1';
  var ACTIVE_MEMBER_MAP_KEY = 'tabinote_active_member_map_v1';
  var ACCOUNT_CARDS_KEY = 'tabinote_account_cards_v1';
  var PENDING_INVITE_KEY = 'tabinote_pending_invite_v1';
  var ONBOARDED_KEY = 'tabinote_onboarded_v1';

  var realtimeSub = null;
  var realtimeTimer = null;
  var currentUser = null;
  var accountCardsCache = null;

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
      }
    } catch (_) {
      // ignore quota error
    }
  }

  function loadLocalState() {
    var store = readMultiStore();
    return JSON.parse(JSON.stringify(store.trips[store.activeId]));
  }

  function saveLocalState(state, keepActive) {
    var store = readMultiStore();
    var copy = JSON.parse(JSON.stringify(state));

    // 若是雲端旅程且未帶入 localId，先以 shareCode 找既有快取；找不到則配發新 localId，
    // 避免誤用 store.activeId 而覆蓋原本的本機旅程或其他雲端旅程
    var fallbackId = store.activeId;
    if (copy && copy.cloud && copy.cloud.shareCode) {
      var matchedId = store.order.find(function (id) {
        var t = store.trips[id];
        return t && t.cloud && t.cloud.shareCode === copy.cloud.shareCode;
      });
      if (matchedId) {
        copy.localId = matchedId;
      } else if (!copy.localId) {
        fallbackId = makeLocalTripId();
      }
    }

    var normalized = normalizeState(copy, fallbackId);
    normalized.updatedAt = new Date().toISOString();

    store.trips[normalized.localId] = normalized;
    if (store.order.indexOf(normalized.localId) === -1) {
      store.order.unshift(normalized.localId);
    }
    if (!keepActive) {
      store.activeId = normalized.localId;
    }
    writeMultiStore(store);
    return normalized;
  }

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

  function switchToTrip(localId) {
    var store = readMultiStore();
    if (!store.trips[localId]) return null;
    store.activeId = localId;
    writeMultiStore(store);
    var target = JSON.parse(JSON.stringify(store.trips[localId]));
    setUrlTripCode((target.cloud && target.cloud.shareCode) || '');
    return target;
  }

  function deleteTripFromList(localId) {
    var store = readMultiStore();
    var target = store.trips[localId];
    if (!target) {
      return { deleted: false, activeState: JSON.parse(JSON.stringify(store.trips[store.activeId])) };
    }
    var isTargetCloud = Boolean(target.cloud && (target.cloud.tripId || target.cloud.shareCode));
    if (store.order.length <= 1 && !isTargetCloud) {
      return { deleted: false, activeState: JSON.parse(JSON.stringify(store.trips[store.activeId])) };
    }
    delete store.trips[localId];
    store.order = store.order.filter(function (id) { return id !== localId; });
    if (store.order.length === 0) {
      var fresh = normalizeState(TabiNote.sampleData.createEmptyState());
      store.trips[fresh.localId] = fresh;
      store.order = [fresh.localId];
      store.activeId = fresh.localId;
    } else if (store.activeId === localId) {
      store.activeId = store.order[0];
    }
    writeMultiStore(store);
    var active = JSON.parse(JSON.stringify(store.trips[store.activeId]));
    setUrlTripCode((active.cloud && active.cloud.shareCode) || '');
    return { deleted: true, activeState: active };
  }

  function deleteTrip(localId) {
    var store = readMultiStore();
    var target = store.trips[localId];
    if (!target) {
      return Promise.resolve({
        deleted: false,
        activeState: JSON.parse(JSON.stringify(store.trips[store.activeId])),
        cloudAction: null
      });
    }
    var cfg = TabiNote.config.getRuntimeSupabaseConfig();
    var hasCloudId = Boolean(target.cloud && target.cloud.tripId);
    if (hasCloudId && cfg.isConfigured && currentUser && TabiNote.supabaseClient.hasSdk()) {
      return TabiNote.supabaseClient
        .removeCloudTrip(cfg.url, cfg.anonKey, target.cloud.tripId)
        .then(function (cloudRes) {
          var res = deleteTripFromList(localId);
          return Object.assign(res, { cloudAction: (cloudRes && cloudRes.action) || 'deleted' });
        });
    }
    var localRes = deleteTripFromList(localId);
    return Promise.resolve(Object.assign(localRes, { cloudAction: null }));
  }

  // ---- Auth 狀態與待加入邀請碼 ----

  function getAuthUser() {
    return currentUser;
  }

  function setAuthUser(user) {
    currentUser = user || null;
  }

  function getPendingInviteCode() {
    try {
      if (typeof sessionStorage !== 'undefined') {
        return (sessionStorage.getItem(PENDING_INVITE_KEY) || '').trim();
      }
    } catch (_) {
      return '';
    }
    return '';
  }

  function setPendingInviteCode(code) {
    try {
      if (typeof sessionStorage !== 'undefined') {
        if (code) sessionStorage.setItem(PENDING_INVITE_KEY, String(code).trim());
        else sessionStorage.removeItem(PENDING_INVITE_KEY);
      }
    } catch (_) {
      // ignore
    }
  }

  function signInWithGoogle() {
    var cfg = TabiNote.config.getRuntimeSupabaseConfig();
    if (!cfg.isConfigured) {
      return Promise.reject(new Error('尚未設定 Supabase 連線資訊。'));
    }
    var urlCode = getUrlTripCode();
    if (urlCode) setPendingInviteCode(urlCode);
    return TabiNote.supabaseClient.signInWithGoogle(cfg.url, cfg.anonKey);
  }

  function signOutGoogle() {
    stopRealtime();
    var cfg = TabiNote.config.getRuntimeSupabaseConfig();
    currentUser = null;
    accountCardsCache = null;
    try {
      if (typeof localStorage !== 'undefined') localStorage.removeItem(ACCOUNT_CARDS_KEY);
    } catch (_) {
      // ignore
    }
    if (!cfg.isConfigured || !TabiNote.supabaseClient.hasSdk()) return Promise.resolve();
    return TabiNote.supabaseClient.signOut(cfg.url, cfg.anonKey);
  }

  // ---- 帳號層級個人信用卡夾（綁定 Google 帳號，跨旅程永久保留） ----

  function normalizeAccountCard(card, idx) {
    var cid = card.accountCardId || card.id || ('uc_' + Date.now().toString(36) + '_' + idx);
    return {
      id: cid,
      accountCardId: cid,
      type: 'card',
      name: (card.name || '').trim() || ('信用卡 ' + (idx + 1)),
      color: card.color || '#5C7C6B',
      ownerUserId: (currentUser && currentUser.id) || card.ownerUserId || null,
      domesticRate: Number(card.domesticRate || 0),
      overseasRate: Number(card.overseasRate || 0),
      fxFeeRate: Number(card.fxFeeRate !== undefined ? card.fxFeeRate : 1.5),
      rewardCap: card.rewardCap !== null && card.rewardCap !== '' && card.rewardCap !== undefined
        ? Number(card.rewardCap)
        : null,
      bonusRules: Array.isArray(card.bonusRules) ? JSON.parse(JSON.stringify(card.bonusRules)) : [],
      updatedAt: card.updatedAt || new Date().toISOString()
    };
  }

  function getSavedAccountCards() {
    if (Array.isArray(accountCardsCache)) {
      return JSON.parse(JSON.stringify(accountCardsCache));
    }
    try {
      if (typeof localStorage !== 'undefined') {
        var raw = localStorage.getItem(ACCOUNT_CARDS_KEY);
        if (raw) {
          var parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            accountCardsCache = parsed;
            return JSON.parse(JSON.stringify(parsed));
          }
        }
      }
    } catch (_) {
      // ignore
    }
    return [];
  }

  function setSavedAccountCardsLocal(cards) {
    var clean = (cards || [])
      .filter(function (c) { return c && c.type === 'card'; })
      .map(normalizeAccountCard);
    accountCardsCache = clean;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(ACCOUNT_CARDS_KEY, JSON.stringify(clean));
      }
    } catch (_) {
      // ignore
    }
    return JSON.parse(JSON.stringify(clean));
  }

  function syncAccountCardsFromCloud() {
    var cfg = TabiNote.config.getRuntimeSupabaseConfig();
    if (!cfg.isConfigured || !currentUser || !TabiNote.supabaseClient.hasSdk()) {
      return Promise.resolve(getSavedAccountCards());
    }
    return TabiNote.supabaseClient.listMyAccountCards(cfg.url, cfg.anonKey).then(function (cards) {
      return setSavedAccountCardsLocal(cards);
    });
  }

  function saveAccountCards(cards) {
    var clean = setSavedAccountCardsLocal(cards);
    var cfg = TabiNote.config.getRuntimeSupabaseConfig();
    if (!cfg.isConfigured || !currentUser || !TabiNote.supabaseClient.hasSdk()) {
      return Promise.resolve(clean);
    }
    return TabiNote.supabaseClient.syncMyAccountCards(cfg.url, cfg.anonKey, clean).then(function (saved) {
      return setSavedAccountCardsLocal(saved);
    });
  }

  /**
   * 將帳號綁定的個人信用卡安全合併進指定旅程：
   * - 不重複新增同名／同 ID 卡片
   * - 自動補齊 ownerUserId 與帳號最新規則（避免換旅程或換裝置卡片消失）
   */
  function mergeAccountCardsIntoState(state, activeMemberId) {
    if (!state || !Array.isArray(state.paymentMethods)) {
      return { state: state, changed: false };
    }
    var accountCards = getSavedAccountCards();
    if (accountCards.length === 0) {
      return { state: state, changed: false };
    }

    var userId = currentUser ? currentUser.id : null;
    var memberId = activeMemberId || getActiveMemberId(state.members, state);
    var sharePrefix = (state.cloud && state.cloud.shareCode)
      ? state.cloud.shareCode.replace(/[^a-z0-9]/g, '') + '_'
      : '';
    var changed = false;

    accountCards.forEach(function (uc, idx) {
      var ucName = (uc.name || '').trim();
      var existing = state.paymentMethods.find(function (pm) {
        if (!pm || pm.type !== 'card') return false;
        if (userId && pm.ownerUserId && pm.ownerUserId !== userId) return false;
        if (pm.accountCardId && pm.accountCardId === uc.id) return true;
        if (pm.id === uc.id) return true;
        return ucName && (pm.name || '').trim() === ucName;
      });

      if (existing) {
        if (!existing.accountCardId) {
          existing.accountCardId = uc.id;
          changed = true;
        }
        if (userId && !existing.ownerUserId) {
          existing.ownerUserId = userId;
          changed = true;
        }
        // 若帳號內卡片有更新時間且比目前旅程狀態新，同步最新回饋與加碼規則
        if (uc.updatedAt && state.updatedAt && uc.updatedAt > state.updatedAt) {
          existing.name = uc.name;
          existing.color = uc.color;
          existing.domesticRate = uc.domesticRate;
          existing.overseasRate = uc.overseasRate;
          existing.fxFeeRate = uc.fxFeeRate;
          existing.rewardCap = uc.rewardCap;
          existing.bonusRules = JSON.parse(JSON.stringify(uc.bonusRules || []));
          changed = true;
        }
        return;
      }

      var baseId = sharePrefix + 'pm_card_' + String(uc.id).replace(/^uc_/, '').slice(0, 16);
      var newId = baseId;
      var suffix = 1;
      while (state.paymentMethods.some(function (pm) { return pm.id === newId; })) {
        newId = baseId + '_' + (suffix++);
      }

      state.paymentMethods.push({
        id: newId,
        accountCardId: uc.id,
        type: 'card',
        name: uc.name,
        color: uc.color || (TabiNote.constants.CARD_COLORS[idx % TabiNote.constants.CARD_COLORS.length]),
        ownerId: memberId,
        ownerUserId: userId,
        domesticRate: uc.domesticRate,
        overseasRate: uc.overseasRate,
        fxFeeRate: uc.fxFeeRate,
        rewardCap: uc.rewardCap,
        bonusRules: JSON.parse(JSON.stringify(uc.bonusRules || []))
      });
      changed = true;
    });

    if (changed) {
      saveLocalState(state);
    }
    return { state: state, changed: changed };
  }

  function readActiveMemberMap() {
    try {
      if (typeof localStorage !== 'undefined') {
        var raw = localStorage.getItem(ACTIVE_MEMBER_MAP_KEY);
        if (raw) return JSON.parse(raw) || {};
      }
    } catch (_) {
      // ignore
    }
    return {};
  }

  function getActiveMemberId(members, state) {
    var list = members || [];
    var hasMember = function (id) {
      return Boolean(id) && list.some(function (m) { return m.id === id; });
    };
    // 1. 若雲端帳號已記住對應旅伴，優先使用（跨手機／電腦一致）
    var cloudId = state && state.cloud && state.cloud.myMemberId;
    if (hasMember(cloudId)) return cloudId;

    // 2. 依各趟旅程本機記憶查詢
    var tripKey = state && (state.localId || (state.cloud && state.cloud.tripId));
    if (tripKey) {
      var map = readActiveMemberMap();
      if (hasMember(map[tripKey])) return map[tripKey];
    }

    // 3. 相容舊版單一記憶
    var saved = null;
    try {
      if (typeof localStorage !== 'undefined') {
        saved = localStorage.getItem(ACTIVE_MEMBER_KEY);
      }
    } catch (_) {
      saved = null;
    }
    if (hasMember(saved)) return saved;

    return list.length > 0 ? list[0].id : null;
  }

  function setActiveMemberId(memberId, tripKey) {
    try {
      if (typeof localStorage !== 'undefined' && memberId) {
        localStorage.setItem(ACTIVE_MEMBER_KEY, memberId);
        if (tripKey) {
          var map = readActiveMemberMap();
          map[tripKey] = memberId;
          localStorage.setItem(ACTIVE_MEMBER_MAP_KEY, JSON.stringify(map));
        }
      }
    } catch (_) {
      // ignore
    }
  }

  function persistActiveMemberId(state, memberId) {
    if (!state || !memberId) return Promise.resolve();
    var tripKey = state.localId || (state.cloud && state.cloud.tripId);
    setActiveMemberId(memberId, tripKey);
    if (state.cloud) {
      state.cloud.myMemberId = memberId;
    }
    saveLocalState(state);
    if (!isCloudActive(state)) return Promise.resolve();
    var cfg = TabiNote.config.getRuntimeSupabaseConfig();
    return TabiNote.supabaseClient.updateMyTripMember(
      cfg.url, cfg.anonKey, state.cloud.tripId, memberId
    );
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

  function isOnboarded() {
    try {
      if (typeof localStorage !== 'undefined') {
        return localStorage.getItem(ONBOARDED_KEY) === '1';
      }
    } catch (_) {
      return false;
    }
    return false;
  }

  function markOnboarded() {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(ONBOARDED_KEY, '1');
      }
    } catch (_) {
      // ignore
    }
  }

  function isWelcomeRequestedByUrl() {
    try {
      if (typeof window !== 'undefined' && window.location && window.location.search) {
        var params = new URLSearchParams(window.location.search);
        return params.get('welcome') === '1';
      }
    } catch (_) {
      return false;
    }
    return false;
  }

  function clearWelcomeUrlParam() {
    try {
      if (typeof window === 'undefined' || !window.history || !window.location) return;
      if (window.location.protocol === 'file:') return;
      var url = new URL(window.location.href);
      if (url.searchParams.has('welcome')) {
        url.searchParams.delete('welcome');
        window.history.replaceState({}, '', url.toString());
      }
    } catch (_) {
      // ignore
    }
  }

  function getAppHomeUrl() {
    try {
      if (typeof window !== 'undefined' && window.location && window.location.protocol !== 'file:') {
        return window.location.origin + window.location.pathname;
      }
    } catch (_) {
      // ignore
    }
    return 'https://amandachiii.github.io/tabinote/';
  }

  /**
   * 判斷是否顯示初次使用歡迎畫面（親友點首頁網址時顯示，已有帳目或已使用過的老用戶不受影響）
   */
  function shouldShowWelcome(state, mode, pendingInviteCode) {
    if (isWelcomeRequestedByUrl()) return true;
    if (pendingInviteCode) return false;
    if (mode === 'cloud') return false;
    if (isOnboarded()) return false;
    if (state && state.expenses && state.expenses.length > 0) return false;
    if (state && state.cloud && state.cloud.tripId) return false;
    if (listTrips().length > 1) return false;
    return true;
  }

  function buildShareUrl(shareCode) {
    if (!shareCode) return '';
    try {
      if (typeof window !== 'undefined' && window.location && window.location.protocol !== 'file:') {
        var url = new URL(window.location.origin + window.location.pathname);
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
    return Boolean(
      cfg.isConfigured &&
      currentUser &&
      state &&
      state.cloud &&
      state.cloud.tripId &&
      state.cloud.shareCode
    );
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
    var tripId = state.cloud.tripId;
    realtimeSub = TabiNote.supabaseClient.subscribeTripChanges(
      cfg.url,
      cfg.anonKey,
      state.cloud.shareCode,
      tripId,
      function () {
        if (realtimeTimer) clearTimeout(realtimeTimer);
        realtimeTimer = setTimeout(function () {
          TabiNote.supabaseClient
            .loadTripById(cfg.url, cfg.anonKey, tripId)
            .then(function (fresh) {
              fresh.localId = localId;
              var saved = saveLocalState(fresh);
              if (typeof onRemoteState === 'function') onRemoteState(saved);
            })
            .catch(function () {});
        }, 280);
      }
    );
  }

  /**
   * 同步目前登入 Google 帳號名下的所有雲端旅程至本機多旅程清單（跨裝置無縫同步）
   * 同時清掉曾屬於別的帳號或雲端已不存在的陳舊雲端快取，確保各裝置雲端清單 100% 一致
   */
  function syncUserCloudTripsToList() {
    var cfg = TabiNote.config.getRuntimeSupabaseConfig();
    if (!cfg.isConfigured || !currentUser || !TabiNote.supabaseClient.hasSdk()) {
      return Promise.resolve([]);
    }
    return TabiNote.supabaseClient.listMyCloudTrips(cfg.url, cfg.anonKey).then(function (cloudTrips) {
      var store = readMultiStore();
      var validShareCodes = {};
      cloudTrips.forEach(function (ct) {
        if (ct && ct.cloud && ct.cloud.shareCode) {
          validShareCodes[ct.cloud.shareCode] = true;
        }
      });

      // 移除雲端已不屬於此帳號的舊雲端快取（保留本機未上傳旅程）
      store.order = store.order.filter(function (id) {
        var t = store.trips[id];
        if (!t) return false;
        if (t.cloud && t.cloud.shareCode && !validShareCodes[t.cloud.shareCode]) {
          delete store.trips[id];
          return false;
        }
        return true;
      });
      if (!store.trips[store.activeId] && store.order.length > 0) {
        store.activeId = store.order[0];
      }
      writeMultiStore(store);

      // 寫入／更新雲端最新旅程（維持最新排序在前）
      cloudTrips.slice().reverse().forEach(function (ct) {
        saveLocalState(ct, true);
      });
      return cloudTrips;
    });
  }

  function onAuthStateChange(callback) {
    var cfg = TabiNote.config.getRuntimeSupabaseConfig();
    if (!cfg.isConfigured || !TabiNote.supabaseClient.hasSdk()) return null;
    return TabiNote.supabaseClient.onAuthStateChange(cfg.url, cfg.anonKey, function (event, user) {
      currentUser = user || null;
      if (typeof callback === 'function') callback(event, currentUser);
    });
  }

  /**
   * 啟動初始化：檢查 Google 登入狀態、處理 OAuth 回跳邀請碼、同步名下雲端旅程
   */
  function initLoad() {
    var local = loadLocalState();
    var cfg = TabiNote.config.getRuntimeSupabaseConfig();
    var urlCode = getUrlTripCode();
    var pendingCode = urlCode || getPendingInviteCode();

    if (!cfg.isConfigured || !TabiNote.supabaseClient.hasSdk()) {
      return Promise.resolve({
        state: local,
        user: null,
        mode: 'local',
        pendingInviteCode: pendingCode || '',
        notice: null
      });
    }

    return TabiNote.supabaseClient.getCurrentSession(cfg.url, cfg.anonKey).then(function (info) {
      currentUser = info.user || null;

      // 尚未登入 Google：保留本機離線模式；若有邀請碼則提示先登入 Google
      if (!currentUser) {
        if (urlCode) setPendingInviteCode(urlCode);
        return {
          state: local,
          user: null,
          mode: 'local',
          pendingInviteCode: pendingCode || '',
          notice: null
        };
      }

      // 已登入 Google：若有待加入邀請碼，優先透過安全 RPC 加入並載入
      var joinTask = pendingCode
        ? TabiNote.supabaseClient
            .loadTripByShareCode(cfg.url, cfg.anonKey, pendingCode)
            .then(function (joined) {
              setPendingInviteCode('');
              var saved = saveLocalState(joined);
              setUrlTripCode(saved.cloud.shareCode);
              return saved;
            })
            .catch(function (err) {
              setPendingInviteCode('');
              return { _joinError: err.message };
            })
        : Promise.resolve(null);

      return joinTask.then(function (joinedResult) {
        var joinError = joinedResult && joinedResult._joinError ? joinedResult._joinError : null;
        var activeAfterJoin = joinedResult && !joinError ? joinedResult : null;

        return Promise.all([
          syncUserCloudTripsToList().catch(function () { return []; }),
          syncAccountCardsFromCloud().catch(function () { return []; })
        ])
          .then(function (pair) {
            var cloudTrips = pair[0] || [];
            if (activeAfterJoin) {
              var mergedJoined = mergeAccountCardsIntoState(activeAfterJoin);
              if (mergedJoined.changed && isCloudActive(mergedJoined.state)) {
                TabiNote.supabaseClient.syncPaymentMethods(
                  cfg.url, cfg.anonKey, mergedJoined.state.cloud.shareCode, mergedJoined.state.cloud.tripId, mergedJoined.state.paymentMethods
                ).catch(function () {});
              }
              return {
                state: mergedJoined.state,
                user: currentUser,
                mode: 'cloud',
                pendingInviteCode: '',
                notice: null
              };
            }

            // 若目前本機 active trip 對應到雲端，載入最新雲端版並自動帶入帳號綁定信用卡
            if (local.cloud && local.cloud.tripId) {
              return TabiNote.supabaseClient
                .loadTripById(cfg.url, cfg.anonKey, local.cloud.tripId)
                .then(function (fresh) {
                  fresh.localId = local.localId;
                  var saved = saveLocalState(fresh);
                  var mergedFresh = mergeAccountCardsIntoState(saved);
                  if (mergedFresh.changed && isCloudActive(mergedFresh.state)) {
                    TabiNote.supabaseClient.syncPaymentMethods(
                      cfg.url, cfg.anonKey, mergedFresh.state.cloud.shareCode, mergedFresh.state.cloud.tripId, mergedFresh.state.paymentMethods
                    ).catch(function () {});
                  }
                  setUrlTripCode(mergedFresh.state.cloud.shareCode);
                  return {
                    state: mergedFresh.state,
                    user: currentUser,
                    mode: 'cloud',
                    pendingInviteCode: '',
                    notice: joinError ? ('加入邀請碼失敗：' + joinError) : null
                  };
                })
                .catch(function () {
                  var mergedFallback = mergeAccountCardsIntoState(local);
                  return {
                    state: mergedFallback.state,
                    user: currentUser,
                    mode: 'local',
                    pendingInviteCode: '',
                    notice: joinError ? ('加入邀請碼失敗：' + joinError) : null
                  };
                });
            }

            // 若本機還是空白新旅程且雲端已有屬於此帳號的旅程，自動切到最新雲端旅程
            if ((!local.expenses || local.expenses.length === 0) && cloudTrips.length > 0) {
              var latest = saveLocalState(cloudTrips[0]);
              var mergedLatest = mergeAccountCardsIntoState(latest);
              if (mergedLatest.changed && isCloudActive(mergedLatest.state)) {
                TabiNote.supabaseClient.syncPaymentMethods(
                  cfg.url, cfg.anonKey, mergedLatest.state.cloud.shareCode, mergedLatest.state.cloud.tripId, mergedLatest.state.paymentMethods
                ).catch(function () {});
              }
              setUrlTripCode(mergedLatest.state.cloud.shareCode);
              return {
                state: mergedLatest.state,
                user: currentUser,
                mode: 'cloud',
                pendingInviteCode: '',
                notice: joinError ? ('加入邀請碼失敗：' + joinError) : null
              };
            }

            var finalLocal = mergeAccountCardsIntoState(loadLocalState()).state;
            return {
              state: finalLocal,
              user: currentUser,
              mode: isCloudActive(finalLocal) ? 'cloud' : 'local',
              pendingInviteCode: '',
              notice: joinError ? ('加入邀請碼失敗：' + joinError) : null
            };
          });
      });
    });
  }

  function persistExpense(state, expense) {
    saveLocalState(state);
    if (!isCloudActive(state)) return Promise.resolve();
    var cfg = TabiNote.config.getRuntimeSupabaseConfig();
    return TabiNote.supabaseClient.upsertExpense(
      cfg.url, cfg.anonKey, state.cloud.shareCode, state.cloud.tripId, expense
    ).then(function () {
      if (!expense || !expense.isPrivate) {
        TabiNote.supabaseClient.notifyTripUpdated(cfg.url, cfg.anonKey, state.cloud.shareCode);
      }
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
      .loadTripById(cfg.url, cfg.anonKey, state.cloud.tripId)
      .then(function (fresh) {
        fresh.localId = localId;
        return saveLocalState(fresh);
      });
  }

  function uploadCurrentTripToCloud(state) {
    var cfg = TabiNote.config.getRuntimeSupabaseConfig();
    if (!cfg.isConfigured) {
      return Promise.reject(new Error('請先設定 Supabase 連線資訊。'));
    }
    if (!currentUser) {
      return Promise.reject(new Error('請先使用 Google 帳號登入後再同步至雲端。'));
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
      return Promise.reject(new Error('請先設定 Supabase 連線資訊。'));
    }
    if (!currentUser) {
      setPendingInviteCode(shareCode);
      return Promise.reject(new Error('請先使用 Google 帳號登入，登入後將自動為你加入此旅程。'));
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
    deleteTrip: deleteTrip,
    getAuthUser: getAuthUser,
    setAuthUser: setAuthUser,
    getPendingInviteCode: getPendingInviteCode,
    setPendingInviteCode: setPendingInviteCode,
    signInWithGoogle: signInWithGoogle,
    signOutGoogle: signOutGoogle,
    onAuthStateChange: onAuthStateChange,
    syncUserCloudTripsToList: syncUserCloudTripsToList,
    getSavedAccountCards: getSavedAccountCards,
    syncAccountCardsFromCloud: syncAccountCardsFromCloud,
    saveAccountCards: saveAccountCards,
    mergeAccountCardsIntoState: mergeAccountCardsIntoState,
    getActiveMemberId: getActiveMemberId,
    setActiveMemberId: setActiveMemberId,
    persistActiveMemberId: persistActiveMemberId,
    isOnboarded: isOnboarded,
    markOnboarded: markOnboarded,
    clearWelcomeUrlParam: clearWelcomeUrlParam,
    getAppHomeUrl: getAppHomeUrl,
    shouldShowWelcome: shouldShowWelcome,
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
