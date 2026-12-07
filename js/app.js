(function (root) {
  'use strict';

  var TabiNote = (root.TabiNote = root.TabiNote || {});

  var NAV_ITEMS = [
    { id: 'expenses', label: '記帳明細', icon: 'list' },
    { id: 'analytics', label: '圖表匯總', icon: 'pie' },
    { id: 'rewards', label: '信用卡回饋', icon: 'card' },
    { id: 'settlement', label: '旅伴結算', icon: 'scale' }
  ];

  var appState = null;
  var currentTab = 'expenses';
  var activeMemberId = null;
  var pendingInviteCode = '';
  var showingWelcome = false;
  var expenseFilters = {
    search: '',
    category: 'all',
    payerId: 'all',
    visibility: 'all'
  };
  var analyticsFilter = {
    mode: 'all',
    scope: 'all',
    singleDate: '',
    startDate: '',
    endDate: '',
    selectedCategory: null
  };

  function showToast(message, isError) {
    var host = document.getElementById('toast-container');
    if (!host) return;
    var el = document.createElement('div');
    el.className = 'toast' + (isError ? ' error' : '');
    el.textContent = message;
    host.appendChild(el);
    setTimeout(function () {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.2s ease';
      setTimeout(function () {
        if (el.parentNode) el.parentNode.removeChild(el);
      }, 220);
    }, 2600);
  }

  function copyToClipboard(text, successMsg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text)
        .then(function () { showToast(successMsg || '已複製到剪貼簿'); })
        .catch(function () { fallbackCopy(text, successMsg); });
    } else {
      fallbackCopy(text, successMsg);
    }
  }

  function fallbackCopy(text, successMsg) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      showToast(successMsg || '已複製到剪貼簿');
    } catch (_) {
      showToast('複製失敗，請手動選取複製', true);
    }
    document.body.removeChild(ta);
  }

  function applyTheme(themeId) {
    var theme = TabiNote.constants.getTheme(themeId);
    var rootEl = document.documentElement;
    if (!rootEl || !theme) return;
    rootEl.style.setProperty('--accent', theme.accent);
    rootEl.style.setProperty('--accent-hover', theme.hover);
    rootEl.style.setProperty('--accent-soft', theme.soft);
    rootEl.style.setProperty('--accent-border', theme.border);
    rootEl.style.setProperty('--accent-shadow', theme.shadow);

    // 同步更新手機狀態列 / PWA 主題色與分頁小圖示顏色
    var themeMeta = document.getElementById('meta-theme-color');
    if (themeMeta) {
      themeMeta.setAttribute('content', theme.accent);
    }
    var fav = document.querySelector('link[rel="icon"]');
    if (fav) {
      var encAccent = encodeURIComponent(theme.accent);
      var encSoft = encodeURIComponent(theme.soft);
      fav.href = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='9' fill='" + encAccent + "'/%3E%3Cpath d='M9 11h14M9 16h10M9 21h7' stroke='%23fff' stroke-width='2.4' stroke-linecap='round'/%3E%3Ccircle cx='22' cy='21' r='2.5' fill='" + encSoft + "'/%3E%3C/svg%3E";
    }
  }

  function hydrateStaticIcons() {
    var ui = TabiNote.ui;
    var brandMark = document.getElementById('brand-mark');
    if (brandMark) brandMark.innerHTML = ui.icon('book', 20);
    document.querySelectorAll('[data-icon]').forEach(function (el) {
      var name = el.getAttribute('data-icon');
      el.innerHTML = ui.ICONS[name] || '';
    });
  }

  function getVisibleNavItems() {
    var isSolo = appState && appState.trip && appState.trip.mode === 'solo';
    return isSolo
      ? NAV_ITEMS.filter(function (it) { return it.id !== 'settlement'; })
      : NAV_ITEMS;
  }

  function renderNav() {
    var ui = TabiNote.ui;
    var items = getVisibleNavItems();
    if (!items.some(function (it) { return it.id === currentTab; })) {
      currentTab = 'expenses';
    }

    var sidebarNav = document.getElementById('sidebar-nav');
    var bottomNav = document.getElementById('bottom-nav');

    if (sidebarNav) {
      sidebarNav.innerHTML = items.map(function (it) {
        return (
          '<button type="button" class="nav-item' + (currentTab === it.id ? ' active' : '') + '" data-nav="' + it.id + '">' +
            ui.icon(it.icon, 18) +
            '<span>' + it.label + '</span>' +
          '</button>'
        );
      }).join('');
    }

    if (bottomNav) {
      bottomNav.style.gridTemplateColumns = 'repeat(' + items.length + ', 1fr)';
      bottomNav.innerHTML = items.map(function (it) {
        return (
          '<button type="button" class="bottom-nav-item' + (currentTab === it.id ? ' active' : '') + '" data-nav="' + it.id + '">' +
            ui.icon(it.icon, 20) +
            '<span>' + it.label + '</span>' +
          '</button>'
        );
      }).join('');
    }

    document.querySelectorAll('[data-nav]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        currentTab = btn.getAttribute('data-nav');
        renderAll();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });
  }

  function handleGoogleSignIn() {
    TabiNote.storage.signInWithGoogle().catch(function (err) {
      showToast('Google 登入失敗：' + ((err && err.message) || '請確認 Supabase 已啟用 Google 登入'), true);
    });
  }

  function handleGoogleSignOut() {
    return TabiNote.storage.signOutGoogle()
      .then(function () {
        renderAll();
        showToast('已登出 Google');
      })
      .catch(function (err) {
        showToast('登出失敗：' + ((err && err.message) || ''), true);
      });
  }

  function renderPendingInviteBanner() {
    var host = document.getElementById('invite-banner-host');
    if (!host) return;
    var user = TabiNote.storage.getAuthUser();
    if (!pendingInviteCode || user) {
      host.innerHTML = '';
      return;
    }
    var ui = TabiNote.ui;
    var esc = ui.escapeHtml;
    host.innerHTML =
      '<div class="invite-banner-wrap">' +
        '<div class="status-banner">' +
          '<div>' +
            '<div style="font-weight:700;font-size:0.94rem;">收到旅程邀請（' + esc(pendingInviteCode) + '）</div>' +
            '<div class="text-muted" style="font-size:0.8rem;">登入 Google 即可加入</div>' +
          '</div>' +
          '<button type="button" class="btn btn-google btn-sm" id="banner-google-login-btn">' + ui.icon('google', 16) + ' Google 登入並加入</button>' +
        '</div>' +
      '</div>';
    var btn = host.querySelector('#banner-google-login-btn');
    if (btn) btn.addEventListener('click', handleGoogleSignIn);
  }

  function renderHeader() {
    var ui = TabiNote.ui;
    var esc = ui.escapeHtml;
    var isSolo = appState.trip.mode === 'solo';
    var dateStatus = TabiNote.settlement.getTripDateStatus(appState.trip);
    var isCloud = TabiNote.storage.isCloudActive(appState);
    var authUser = TabiNote.storage.getAuthUser();

    var nameEl = document.getElementById('header-trip-name');
    if (nameEl) nameEl.textContent = appState.trip.name || '我的旅程';

    var dateBadge = document.getElementById('header-date-badge');
    if (dateBadge) {
      dateBadge.textContent = isSolo && dateStatus.status === 'ended' ? '獨旅已完成' : dateStatus.shortLabel;
      dateBadge.className = 'badge ' + (dateStatus.status === 'ended' ? 'badge-accent' : 'badge-neutral');
    }

    var syncBadge = document.getElementById('header-sync-badge');
    if (syncBadge) {
      syncBadge.innerHTML = isCloud
        ? '<span class="sync-dot online"></span><span>雲端 · ' + esc(appState.cloud.shareCode) + '</span>'
        : '<span class="sync-dot"></span><span>' + (authUser ? '本機旅程' : '本機模式') + '</span>';
      syncBadge.className = 'badge ' + (isCloud ? 'badge-accent' : 'badge-neutral');
    }

    var authHost = document.getElementById('auth-action-host');
    if (authHost) {
      if (authUser) {
        authHost.innerHTML =
          '<button type="button" class="auth-user-pill" id="header-auth-btn" title="點擊管理 Google 帳號與雲端同步">' +
            ui.authAvatarHtml(authUser, 22) +
            '<span>' + esc(authUser.name) + '</span>' +
          '</button>';
        authHost.querySelector('#header-auth-btn').addEventListener('click', function () {
          openSettings('cloud');
        });
      } else if (TabiNote.config.getRuntimeSupabaseConfig().isConfigured) {
        authHost.innerHTML =
          '<button type="button" class="btn btn-google btn-sm" id="header-google-btn">' +
            ui.icon('google', 15) + '<span>Google 登入</span>' +
          '</button>';
        authHost.querySelector('#header-google-btn').addEventListener('click', handleGoogleSignIn);
      } else {
        authHost.innerHTML = '';
      }
    }

    renderPendingInviteBanner();

    var metaEl = document.getElementById('header-trip-meta');
    if (metaEl) {
      metaEl.innerHTML =
        '<span>' + esc(appState.trip.startDate) + ' ~ ' + esc(appState.trip.endDate) + '</span>' +
        '<span>·</span>' +
        '<span>' + (isSolo ? '獨旅模式' : (appState.members.length + ' 位旅伴')) + '</span>' +
        '<span>·</span>' +
        '<span>本幣 ' + esc(appState.trip.homeCurrency) + '</span>';
    }

    // 解析目前使用者在此旅程對應的旅伴身分（移至設定內選擇，頂部不顯示切換下拉選單）
    activeMemberId = TabiNote.storage.getActiveMemberId(appState.members, appState);
  }

  function hydrateAccountCardsIntoActiveTrip() {
    if (!appState) return;
    var memberId = TabiNote.storage.getActiveMemberId(appState.members, appState);
    var res = TabiNote.storage.mergeAccountCardsIntoState(appState, memberId);
    if (res && res.changed) {
      appState = res.state;
      if (TabiNote.storage.isCloudActive(appState)) {
        var cfg = TabiNote.config.getRuntimeSupabaseConfig();
        TabiNote.supabaseClient.syncPaymentMethods(
          cfg.url, cfg.anonKey, appState.cloud.shareCode, appState.cloud.tripId, appState.paymentMethods
        ).catch(function () {});
      }
    }
  }

  function renderMainView() {
    var container = document.getElementById('page-content');
    if (!container) return;

    if (currentTab === 'expenses') {
      TabiNote.views.renderExpensesView(container, {
        state: appState,
        activeMemberId: activeMemberId,
        filters: expenseFilters,
        onFilterChange: function (patch) {
          expenseFilters = Object.assign({}, expenseFilters, patch);
          renderMainView();
        },
        onAddExpense: function () { openExpenseEditor(null); },
        onEditExpense: function (id) {
          var found = appState.expenses.find(function (e) { return e.id === id; });
          if (found) openExpenseEditor(found);
        },
        onLoadSample: handleLoadSample,
        onLoadSoloSample: handleLoadSoloSample,
        onQuickThemeChange: function (themeId) {
          appState.trip.themeColor = themeId;
          applyTheme(themeId);
          renderMainView();
          var theme = TabiNote.constants.getTheme(themeId);
          showToast('已套用主題色「' + theme.name + '」');
          TabiNote.storage.persistTripAndSettings(appState).catch(function () {});
        }
      });
    } else if (currentTab === 'analytics') {
      TabiNote.views.renderAnalyticsView(container, {
        state: appState,
        activeMemberId: activeMemberId,
        analyticsFilter: analyticsFilter,
        onAnalyticsFilterChange: function (patch) {
          analyticsFilter = Object.assign({}, analyticsFilter, patch);
          renderMainView();
        },
        onEditExpense: function (id) {
          var found = appState.expenses.find(function (e) { return e.id === id; });
          if (found) openExpenseEditor(found);
        },
        onAddExpense: function () { openExpenseEditor(null); },
        onLoadSample: handleLoadSample,
        onLoadSoloSample: handleLoadSoloSample
      });
    } else if (currentTab === 'rewards') {
      TabiNote.views.renderRewardsView(container, {
        state: appState,
        activeMemberId: activeMemberId,
        onOpenSettings: openSettings
      });
    } else if (currentTab === 'settlement') {
      TabiNote.views.renderSettlementView(container, {
        state: appState,
        onToggleSettled: handleToggleSettled,
        onCopyText: copyToClipboard
      });
    }
  }

  function exitWelcome() {
    showingWelcome = false;
    TabiNote.storage.markOnboarded();
    TabiNote.storage.clearWelcomeUrlParam();
    document.body.classList.remove('showing-welcome');
    var wh = document.getElementById('welcome-host');
    if (wh) {
      wh.classList.remove('active');
      wh.innerHTML = '';
    }
  }

  function renderWelcomeScreen() {
    var wh = document.getElementById('welcome-host');
    if (!wh) return;
    showingWelcome = true;
    document.body.classList.add('showing-welcome');
    wh.classList.add('active');
    applyTheme(appState && appState.trip && appState.trip.themeColor);

    var hasExistingData = Boolean(
      TabiNote.storage.isOnboarded() ||
      (appState && appState.expenses && appState.expenses.length > 0) ||
      (appState && appState.cloud && appState.cloud.tripId) ||
      TabiNote.storage.listTrips().length > 1
    );

    TabiNote.views.renderWelcomeView(wh, {
      hasExistingData: hasExistingData,
      onGoogleSignIn: handleGoogleSignIn,
      onCreateFirstTrip: function () {
        openTripsManager('create');
      },
      onContinueExisting: function () {
        exitWelcome();
        renderAll();
      },
      onJoinByCode: function (code) {
        var user = TabiNote.storage.getAuthUser();
        if (!user) {
          TabiNote.storage.setPendingInviteCode(code);
          showToast('請先使用 Google 帳號登入，登入後將自動加入此旅程');
          handleGoogleSignIn();
          return;
        }
        TabiNote.storage.joinCloudTrip(code)
          .then(function (cloudState) {
            appState = cloudState;
            hydrateAccountCardsIntoActiveTrip();
            expenseFilters = { search: '', category: 'all', payerId: 'all', visibility: 'all' };
            resetAnalyticsFilter();
            exitWelcome();
            bindRealtime();
            renderAll();
            showToast('已成功加入雲端旅程「' + appState.trip.name + '」');
          })
          .catch(function (err) {
            showToast('加入失敗：' + ((err && err.message) || ''), true);
          });
      },
      onLoadSample: function () {
        exitWelcome();
        handleLoadSample();
      },
      onLoadSoloSample: function () {
        exitWelcome();
        handleLoadSoloSample();
      },
      onToast: showToast
    });
  }

  function renderAll() {
    applyTheme(appState && appState.trip && appState.trip.themeColor);
    if (showingWelcome) {
      renderWelcomeScreen();
      return;
    }
    renderNav();
    renderHeader();
    renderMainView();
  }

  function syncBodyModalLock() {
    var anyOpen = Boolean(document.querySelector('.modal-backdrop.open, .lightbox-backdrop.open'));
    document.body.classList.toggle('modal-open', anyOpen);
  }

  function closeModal(backdropId) {
    var bd = document.getElementById(backdropId);
    if (bd) bd.classList.remove('open');
    syncBodyModalLock();
    if ((backdropId === 'settings-modal-backdrop' || backdropId === 'trips-modal-backdrop') && appState && appState.trip) {
      // 若使用者取消設定或新建旅程，還原為已儲存的主題色
      applyTheme(appState.trip.themeColor);
    }
  }

  function openTripsManager(initialTab) {
    var backdrop = document.getElementById('trips-modal-backdrop');
    var panel = document.getElementById('trips-modal-panel');
    TabiNote.views.openTripsModal(backdrop, panel, {
      state: appState,
      activeMemberId: activeMemberId,
      initialTab: initialTab || 'list',
      onClose: function () { closeModal('trips-modal-backdrop'); },
      onPreviewTheme: function (themeId) { applyTheme(themeId); },
      onToast: showToast,
      onGoogleSignIn: handleGoogleSignIn,
      onCopyAppHome: function () {
        copyToClipboard(TabiNote.storage.getAppHomeUrl(), '已複製首頁連結');
      },
      onPreviewWelcome: function () {
        renderWelcomeScreen();
      },
      onSwitchTrip: function (localId) {
        if (localId === appState.localId) return;
        TabiNote.storage.stopRealtime();
        var next = TabiNote.storage.switchToTrip(localId);
        if (!next) return;
        appState = next;
        hydrateAccountCardsIntoActiveTrip();
        expenseFilters = { search: '', category: 'all', payerId: 'all', visibility: 'all' };
        resetAnalyticsFilter();
        if (appState.trip.mode === 'solo' && currentTab === 'settlement') currentTab = 'expenses';
        renderAll();
        showToast('已切換至旅程「' + appState.trip.name + '」');
        if (TabiNote.storage.isCloudActive(appState)) {
          bindRealtime();
          TabiNote.storage.pullCloudState(appState)
            .then(function (fresh) {
              if (fresh) {
                appState = fresh;
                hydrateAccountCardsIntoActiveTrip();
                renderAll();
              }
            })
            .catch(function () {});
        }
      },
      onDeleteTrip: function (localId) {
        TabiNote.storage.stopRealtime();
        return TabiNote.storage.deleteTrip(localId)
          .then(function (res) {
            if (res && res.deleted) {
              appState = res.activeState;
              expenseFilters = { search: '', category: 'all', payerId: 'all', visibility: 'all' };
              resetAnalyticsFilter();
              if (appState.trip.mode === 'solo' && currentTab === 'settlement') currentTab = 'expenses';
              renderAll();
              if (TabiNote.storage.isCloudActive(appState)) bindRealtime();
              if (res.cloudAction === 'deleted') {
                showToast('已刪除雲端旅程');
              } else if (res.cloudAction === 'left') {
                showToast('已退出該雲端旅程');
              } else {
                showToast('已移除本機旅程');
              }
            }
          })
          .catch(function (err) {
            if (TabiNote.storage.isCloudActive(appState)) bindRealtime();
            showToast('刪除失敗：' + ((err && err.message) || '請稍後再試'), true);
            throw err;
          });
      },
      onCreateTrip: function (newState, opts) {
        TabiNote.storage.stopRealtime();
        // 若是初次建立第一趟旅程且原本只有空白預設範本，直接取代避免清單多出空的「我的新旅程」
        var isReplacingEmptyPlaceholder =
          showingWelcome &&
          TabiNote.storage.listTrips().length === 1 &&
          (!appState.expenses || appState.expenses.length === 0) &&
          !(appState.cloud && appState.cloud.tripId);

        if (isReplacingEmptyPlaceholder) {
          newState.localId = appState.localId;
          appState = TabiNote.storage.saveLocalState(newState);
        } else {
          appState = TabiNote.storage.addTripToList(newState);
        }

        exitWelcome();
        expenseFilters = { search: '', category: 'all', payerId: 'all', visibility: 'all' };
        resetAnalyticsFilter();
        currentTab = 'expenses';
        renderAll();

        if (opts && opts.uploadToCloud) {
          return TabiNote.storage.uploadCurrentTripToCloud(appState)
            .then(function (cloudState) {
              appState = cloudState;
              bindRealtime();
              renderAll();
              maybeAutoRefreshLiveRates();
              showToast('已建立新旅程並同步雲端！邀請碼：' + appState.cloud.shareCode);
            })
            .catch(function (err) {
              maybeAutoRefreshLiveRates();
              showToast('已建立本機旅程（雲端上傳稍後可再試）：' + err.message, true);
            });
        }

        maybeAutoRefreshLiveRates();
        showToast('已建立新旅程「' + appState.trip.name + '」');
        return Promise.resolve();
      },
      onJoinCloud: function (shareCode) {
        return TabiNote.storage.joinCloudTrip(shareCode)
          .then(function (cloudState) {
            appState = cloudState;
            hydrateAccountCardsIntoActiveTrip();
            expenseFilters = { search: '', category: 'all', payerId: 'all', visibility: 'all' };
            resetAnalyticsFilter();
            bindRealtime();
            renderAll();
            showToast('已加入並儲存雲端旅程「' + appState.trip.name + '」');
          })
          .catch(function (err) {
            showToast('加入失敗：' + err.message, true);
            throw err;
          });
      }
    });
    syncBodyModalLock();
  }

  function openLightbox(src) {
    var lb = document.getElementById('receipt-lightbox');
    var img = document.getElementById('lightbox-img');
    if (lb && img && src) {
      img.src = src;
      lb.classList.add('open');
      syncBodyModalLock();
    }
  }

  function closeLightbox() {
    var lb = document.getElementById('receipt-lightbox');
    if (lb) lb.classList.remove('open');
    syncBodyModalLock();
  }

  function openExpenseEditor(expense) {
    var backdrop = document.getElementById('expense-modal-backdrop');
    var panel = document.getElementById('expense-modal-panel');
    TabiNote.views.openExpenseModal(backdrop, panel, {
      state: appState,
      expense: expense,
      activeMemberId: activeMemberId,
      onClose: function () { closeModal('expense-modal-backdrop'); },
      onError: function (msg) { showToast(msg, true); },
      onInfo: function (msg) { showToast(msg, false); },
      onCopyText: copyToClipboard,
      onOpenLightbox: openLightbox,
      onLiveRateFetched: function (currencyCode, liveRate, fetchedAt) {
        if (appState.trip.currencies && appState.trip.currencies[currencyCode]) {
          appState.trip.currencies[currencyCode].cardRate = liveRate;
          appState.trip.ratesUpdatedAt = fetchedAt;
          TabiNote.storage.saveLocalState(appState);
        }
        showToast('已套用 ' + currencyCode + ' 即時匯率：' + liveRate);
      },
      onSave: function (saved) {
        var idx = appState.expenses.findIndex(function (e) { return e.id === saved.id; });
        if (idx !== -1) {
          appState.expenses[idx] = saved;
        } else {
          appState.expenses.push(saved);
        }
        closeModal('expense-modal-backdrop');
        renderAll();
        showToast(idx !== -1 ? '已更新消費紀錄' : '已新增消費紀錄');
        TabiNote.storage.persistExpense(appState, saved).catch(function (err) {
          showToast('雲端同步失敗（已暫存本機）：' + err.message, true);
        });
      },
      onDelete: function (id) {
        appState.expenses = appState.expenses.filter(function (e) { return e.id !== id; });
        closeModal('expense-modal-backdrop');
        renderAll();
        showToast('已刪除該筆消費');
        TabiNote.storage.removeExpense(appState, id).catch(function (err) {
          showToast('雲端刪除失敗：' + err.message, true);
        });
      }
    });
    syncBodyModalLock();
  }

  function openSettings(initialTab) {
    var backdrop = document.getElementById('settings-modal-backdrop');
    var panel = document.getElementById('settings-modal-panel');
    TabiNote.views.openSettingsModal(backdrop, panel, {
      state: appState,
      activeMemberId: activeMemberId,
      initialTab: initialTab || 'trip',
      getLatestState: function () { return appState; },
      onClose: function () { closeModal('settings-modal-backdrop'); },
      onPreviewTheme: function (themeId) { applyTheme(themeId); },
      onToast: showToast,
      onGoogleSignIn: handleGoogleSignIn,
      onCopyAppHome: function () {
        copyToClipboard(TabiNote.storage.getAppHomeUrl(), '已複製首頁連結');
      },
      onPreviewWelcome: function () {
        renderWelcomeScreen();
      },
      onGoogleSignOut: handleGoogleSignOut,
      onCopyText: copyToClipboard,
      onSaveSettings: function (updatedState, selectedMemberId) {
        appState.trip = updatedState.trip;
        appState.members = updatedState.members;
        appState.paymentMethods = updatedState.paymentMethods;
        if (selectedMemberId && appState.members.some(function (m) { return m.id === selectedMemberId; })) {
          activeMemberId = selectedMemberId;
          if (appState.cloud) appState.cloud.myMemberId = selectedMemberId;
        }
        if (appState.trip.mode === 'solo' && currentTab === 'settlement') {
          currentTab = 'expenses';
        }

        // 將本人的信用卡同步綁定至 Google 帳號信用卡夾（跨旅程、跨裝置永久保留）
        var authUser = TabiNote.storage.getAuthUser();
        var viewerUserId = authUser ? authUser.id : null;
        var myCards = (appState.paymentMethods || []).filter(function (pm) {
          if (pm.type !== 'card') return false;
          if (viewerUserId && pm.ownerUserId) return pm.ownerUserId === viewerUserId;
          if (appState.trip.mode === 'solo') return true;
          return !pm.ownerId || pm.ownerId === activeMemberId;
        }).map(function (c) {
          if (viewerUserId && !c.ownerUserId) c.ownerUserId = viewerUserId;
          if (!c.accountCardId) c.accountCardId = c.id;
          return c;
        });

        renderAll();
        showToast(viewerUserId ? '設定與帳號信用卡已儲存' : '設定已儲存');
        var saveJobs = [
          TabiNote.storage.persistTripAndSettings(appState),
          TabiNote.storage.saveAccountCards(myCards)
        ];
        if (selectedMemberId) {
          saveJobs.push(TabiNote.storage.persistActiveMemberId(appState, selectedMemberId));
        }
        Promise.all(saveJobs).catch(function (err) {
          showToast('雲端同步設定失敗：' + err.message, true);
        });
      },
      onLoadSample: handleLoadSample,
      onLoadSoloSample: handleLoadSoloSample,
      onResetEmpty: handleResetEmpty,
      onCloudConfigUpdated: function () {
        renderHeader();
        showToast('Supabase 連線設定已儲存');
      },
      onUploadCloud: function () {
        return TabiNote.storage.uploadCurrentTripToCloud(appState)
          .then(function (cloudState) {
            appState = cloudState;
            bindRealtime();
            renderAll();
            showToast('已上傳至雲端！邀請碼：' + appState.cloud.shareCode);
          })
          .catch(function (err) {
            showToast('雲端上傳失敗：' + err.message, true);
            throw err;
          });
      },
      onJoinCloud: function (shareCode) {
        return TabiNote.storage.joinCloudTrip(shareCode)
          .then(function (cloudState) {
            appState = cloudState;
            hydrateAccountCardsIntoActiveTrip();
            expenseFilters = { search: '', category: 'all', payerId: 'all', visibility: 'all' };
            bindRealtime();
            renderAll();
            showToast('已成功加入雲端旅程「' + appState.trip.name + '」');
          })
          .catch(function (err) {
            showToast('加入失敗：' + err.message, true);
            throw err;
          });
      },
      onDisconnectCloud: function () {
        appState = TabiNote.storage.disconnectCloud(appState);
        renderAll();
        showToast('已切換回本機模式');
      }
    });
    syncBodyModalLock();
  }

  function resetAnalyticsFilter() {
    analyticsFilter = { mode: 'all', scope: 'all', singleDate: '', startDate: '', endDate: '', selectedCategory: null };
  }

  function handleLoadSample() {
    TabiNote.storage.stopRealtime();
    var sample = TabiNote.sampleData.createSampleState();
    // 若目前旅程已有資料，將範例新增為獨立旅程不蓋掉原本記帳
    appState = (appState && appState.expenses && appState.expenses.length > 0)
      ? TabiNote.storage.addTripToList(sample)
      : TabiNote.storage.saveLocalState(Object.assign(sample, { localId: appState && appState.localId }));
    expenseFilters = { search: '', category: 'all', payerId: 'all', visibility: 'all' };
    resetAnalyticsFilter();
    renderAll();
    showToast('已載入「東京秋末 5 日小旅行」旅伴範例');
  }

  function handleLoadSoloSample() {
    TabiNote.storage.stopRealtime();
    var sample = TabiNote.sampleData.createSoloSampleState();
    appState = (appState && appState.expenses && appState.expenses.length > 0)
      ? TabiNote.storage.addTripToList(sample)
      : TabiNote.storage.saveLocalState(Object.assign(sample, { localId: appState && appState.localId }));
    expenseFilters = { search: '', category: 'all', payerId: 'all', visibility: 'all' };
    resetAnalyticsFilter();
    if (currentTab === 'settlement') currentTab = 'expenses';
    renderAll();
    showToast('已載入「京都冬日 4 日獨旅」獨旅模式範例');
  }

  function handleResetEmpty(mode, themeColor) {
    TabiNote.storage.stopRealtime();
    appState = TabiNote.storage.addTripToList(TabiNote.sampleData.createEmptyState(mode, themeColor));
    expenseFilters = { search: '', category: 'all', payerId: 'all', visibility: 'all' };
    resetAnalyticsFilter();
    if (appState.trip.mode === 'solo' && currentTab === 'settlement') currentTab = 'expenses';
    renderAll();
    showToast('已建立新旅程');
  }

  function handleToggleSettled(transferKey) {
    appState.settledTransfers = appState.settledTransfers || {};
    var nextVal = !appState.settledTransfers[transferKey];
    if (nextVal) {
      appState.settledTransfers[transferKey] = true;
    } else {
      delete appState.settledTransfers[transferKey];
    }
    renderMainView();
    showToast(nextVal ? '已標記為結清' : '已取消結清標記');
    TabiNote.storage.persistSettled(appState, transferKey, nextVal).catch(function (err) {
      showToast('雲端更新結清狀態失敗：' + err.message, true);
    });
  }

  function bindRealtime() {
    TabiNote.storage.startRealtime(appState, function (freshState) {
      appState = freshState;
      renderAll();
      showToast('已即時同步旅伴最新更新');
    });
  }

  function bindGlobalControls() {
    var addBtns = [document.getElementById('sidebar-add-btn'), document.getElementById('fab-add-btn')];
    addBtns.forEach(function (b) {
      if (b) b.addEventListener('click', function () { openExpenseEditor(null); });
    });

    var setBtns = [document.getElementById('sidebar-settings-btn'), document.getElementById('header-settings-btn')];
    setBtns.forEach(function (b) {
      if (b) b.addEventListener('click', function () { openSettings('trip'); });
    });

    var shareBtns = [
      document.getElementById('sidebar-share-btn'),
      document.getElementById('header-share-btn'),
      document.getElementById('header-sync-badge')
    ];
    shareBtns.forEach(function (b) {
      if (b) b.addEventListener('click', function () { openSettings('cloud'); });
    });

    var tripSwitcherBtns = [
      document.getElementById('header-trip-switcher'),
      document.getElementById('sidebar-trips-btn')
    ];
    tripSwitcherBtns.forEach(function (b) {
      if (b) b.addEventListener('click', function () { openTripsManager('list'); });
    });

    ['expense-modal-backdrop', 'settings-modal-backdrop', 'trips-modal-backdrop'].forEach(function (id) {
      var bd = document.getElementById(id);
      if (bd) {
        bd.addEventListener('click', function (e) {
          if (e.target === bd) closeModal(id);
        });
      }
    });

    var lb = document.getElementById('receipt-lightbox');
    var lbClose = document.getElementById('lightbox-close-btn');
    if (lb) {
      lb.addEventListener('click', function (e) {
        if (e.target === lb) closeLightbox();
      });
    }
    if (lbClose) {
      lbClose.addEventListener('click', closeLightbox);
    }

    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') {
        if (TabiNote.storage.getAuthUser()) {
          Promise.all([
            TabiNote.storage.syncUserCloudTripsToList().catch(function () {}),
            TabiNote.storage.syncAccountCardsFromCloud().catch(function () {})
          ]).then(function () {
            hydrateAccountCardsIntoActiveTrip();
            renderAll();
          });
        }
        if (TabiNote.storage.isCloudActive(appState)) {
          TabiNote.storage.pullCloudState(appState)
            .then(function (fresh) {
              if (fresh) {
                appState = fresh;
                hydrateAccountCardsIntoActiveTrip();
                renderAll();
              }
            })
            .catch(function () {});
        }
      }
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        closeLightbox();
        closeModal('expense-modal-backdrop');
        closeModal('settings-modal-backdrop');
        closeModal('trips-modal-backdrop');
      }
    });
  }

  function maybeAutoRefreshLiveRates() {
    if (!appState || !appState.trip || !appState.trip.currencies) return;
    var lastIso = appState.trip.ratesUpdatedAt;
    var sixHours = 6 * 60 * 60 * 1000;
    if (lastIso && (Date.now() - Date.parse(lastIso)) < sixHours) return;

    var homeCur = appState.trip.homeCurrency || 'TWD';
    var codes = Object.keys(appState.trip.currencies);
    TabiNote.currency.fetchLiveRates(homeCur, codes)
      .then(function (res) {
        // 背景自動更新只更新刷卡即時匯率，保留使用者可能已鎖定的現金換匯匯率
        var applied = TabiNote.currency.applyLiveRates(
          appState.trip.currencies,
          res.rates,
          homeCur,
          { keepLockedCashRate: true }
        );
        if (applied.updatedCount > 0) {
          appState.trip.currencies = applied.currencies;
          appState.trip.ratesUpdatedAt = res.fetchedAt;
          TabiNote.storage.saveLocalState(appState);
        }
      })
      .catch(function () {
        // 離線或 API 不可達時靜默略過，不干擾使用
      });
  }

  function registerPwaServiceWorker() {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    if (typeof window === 'undefined' || !window.location) return;
    var proto = window.location.protocol;
    if (proto !== 'https:' && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
      return;
    }
    navigator.serviceWorker.register('./sw.js').catch(function () {
      // 略過不支援環境（例如私人無痕模式）
    });
  }

  function bootstrap() {
    hydrateStaticIcons();
    bindGlobalControls();
    registerPwaServiceWorker();
    appState = TabiNote.storage.loadLocalState();
    renderAll();

    TabiNote.storage.onAuthStateChange(function (event, user) {
      if (event === 'SIGNED_IN' && user) {
        Promise.all([
          TabiNote.storage.syncUserCloudTripsToList().catch(function () {}),
          TabiNote.storage.syncAccountCardsFromCloud().catch(function () {})
        ])
          .then(function () {
            appState = TabiNote.storage.loadLocalState();
            hydrateAccountCardsIntoActiveTrip();
            renderAll();
          })
          .catch(function () {
            renderAll();
          });
      } else if (event === 'SIGNED_OUT') {
        renderAll();
      }
    });

    TabiNote.storage.initLoad().then(function (res) {
      appState = res.state;
      pendingInviteCode = res.pendingInviteCode || '';
      if (TabiNote.storage.shouldShowWelcome(appState, res.mode, pendingInviteCode)) {
        renderWelcomeScreen();
      } else {
        exitWelcome();
        renderAll();
      }
      if (res.mode === 'cloud') {
        bindRealtime();
        showToast('已同步 Google 雲端旅程「' + appState.trip.name + '」');
      } else if (res.user && !showingWelcome) {
        showToast('歡迎回來，' + res.user.name + '！');
      } else if (res.notice) {
        showToast(res.notice, true);
      }
      maybeAutoRefreshLiveRates();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
  } else {
    bootstrap();
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
