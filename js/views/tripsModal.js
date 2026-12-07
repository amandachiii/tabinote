(function (root) {
  'use strict';

  var TabiNote = (root.TabiNote = root.TabiNote || {});

  function todayIso() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function addDaysIso(isoDate, delta) {
    var d = new Date(isoDate + 'T00:00:00');
    d.setDate(d.getDate() + delta);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function openTripsModal(backdrop, panel, ctx) {
    var activeTab = ctx.initialTab || 'list'; // 'list' | 'create'
    var ui = TabiNote.ui;
    var esc = ui.escapeHtml;
    var cur = TabiNote.currency;
    var constants = TabiNote.constants;
    var cfg = TabiNote.config.getRuntimeSupabaseConfig();
    var confirmDeleteId = null;
    var deletingId = null;

    var startDef = todayIso();
    var endDef = addDaysIso(startDef, 4);

    // 優先從 Google 帳號綁定的信用卡夾取得已存卡片；若為離線本機模式則沿用目前旅程本人的信用卡
    var currentState = ctx.state;
    var currentUser = TabiNote.storage.getAuthUser();
    var currentViewerId = ctx.activeMemberId || (currentState.members[0] && currentState.members[0].id) || null;
    var accountCards = TabiNote.storage.getSavedAccountCards ? TabiNote.storage.getSavedAccountCards() : [];
    var tripMyCards = (currentState.paymentMethods || []).filter(function (pm) {
      if (pm.type !== 'card') return false;
      if (currentUser && pm.ownerUserId) return pm.ownerUserId === currentUser.id;
      if (currentState.trip.mode === 'solo') return true;
      return !pm.ownerId || pm.ownerId === currentViewerId;
    });
    var reusableCards = accountCards.length > 0 ? accountCards : tripMyCards;
    var isSyncingList = false;

    var draft = {
      mode: 'group',
      name: '',
      startDate: startDef,
      endDate: endDef,
      homeCurrency: (currentState.trip && currentState.trip.homeCurrency) || 'TWD',
      themeColor: 'matcha',
      membersText: ['我', '旅伴 A'],
      reuseMyCards: reusableCards.length > 0,
      uploadToCloud: Boolean(cfg.isConfigured && currentUser)
    };

    function renderTripCard(entry, canDelete) {
      var st = entry.state;
      var theme = constants.getTheme(st.trip.themeColor);
      var isSolo = st.trip.mode === 'solo';
      var homeCur = st.trip.homeCurrency || 'TWD';
      var currencies = st.trip.currencies || {};
      var totalHome = (st.expenses || []).reduce(function (acc, exp) {
        return acc + cur.convertToHome(exp.amount, exp.exchangeRate, homeCur, currencies);
      }, 0);
      var isCloud = Boolean(st.cloud && st.cloud.shareCode);
      var isCloudOwner = isCloud && st.cloud.isOwner !== false;
      var isConfirming = confirmDeleteId === entry.localId;
      var isDeleting = deletingId === entry.localId;
      var confirmLabel = isCloud ? (isCloudOwner ? '確認刪除雲端？' : '確認退出？') : '確認移除？';
      var delTitle = isCloud ? (isCloudOwner ? '刪除雲端旅程' : '退出此雲端旅程') : '從本機移除';

      return (
        '<div class="trip-list-card' + (entry.isActive ? ' active' : '') + '">' +
          '<button type="button" class="trip-list-main" data-switch-trip="' + esc(entry.localId) + '">' +
            '<span class="trip-theme-orb" style="background:' + esc(theme.accent) + ';">' +
              ui.icon('book', 16) +
            '</span>' +
            '<div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:4px;">' +
              '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">' +
                '<strong style="font-size:0.95rem;color:var(--text-primary);">' + esc(st.trip.name) + '</strong>' +
                (entry.isActive ? '<span class="badge badge-accent">目前使用</span>' : '') +
              '</div>' +
              '<div class="text-soft num" style="font-size:0.76rem;">' +
                esc(st.trip.startDate) + ' ~ ' + esc(st.trip.endDate) + ' · ' +
                (isSolo ? '獨旅模式' : (st.members.length + ' 位旅伴')) + ' · ' +
                (isCloud ? ('邀請碼 ' + esc(st.cloud.shareCode)) : '僅存此裝置') +
              '</div>' +
            '</div>' +
            '<div style="text-align:right;flex-shrink:0;">' +
              '<div class="num" style="font-weight:700;font-size:0.92rem;color:var(--text-primary);">' + esc(cur.formatMoney(totalHome, homeCur, currencies)) + '</div>' +
              '<div class="text-soft" style="font-size:0.73rem;">' + (st.expenses || []).length + ' 筆消費</div>' +
            '</div>' +
          '</button>' +
          (canDelete
            ? '<button type="button" class="btn btn-sm ' + (isConfirming ? 'btn-danger-soft' : 'btn-ghost') + ' trip-del-btn" data-delete-trip="' + esc(entry.localId) + '" title="' + esc(delTitle) + '"' + (isDeleting ? ' disabled' : '') + '>' +
                (isDeleting ? '處理中...' : (isConfirming ? confirmLabel : ui.icon('trash', 15))) +
              '</button>'
            : '') +
        '</div>'
      );
    }

    function renderListTab() {
      var list = TabiNote.storage.listTrips();
      var canDeleteLocal = list.length > 1;
      var cloudEntries = list.filter(function (e) { return Boolean(e.state.cloud && e.state.cloud.shareCode); });
      var localEntries = list.filter(function (e) { return !(e.state.cloud && e.state.cloud.shareCode); });

      var cloudSectionHtml = currentUser
        ? '<div style="display:flex;flex-direction:column;gap:8px;">' +
            '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">' +
              '<span style="display:inline-flex;align-items:center;gap:6px;font-size:0.82rem;font-weight:700;color:var(--accent);">' +
                '<span class="sync-dot online"></span> 雲端旅程 · ' + cloudEntries.length + ' 趟' +
              '</span>' +
              '<button type="button" class="btn btn-ghost btn-sm" id="trips-refresh-cloud-btn"' + (isSyncingList ? ' disabled' : '') + '>' +
                ui.icon('refresh', 13) + (isSyncingList ? ' 同步中...' : ' 立即同步') +
              '</button>' +
            '</div>' +
            (cloudEntries.length > 0
              ? '<div class="trip-list-stack">' + cloudEntries.map(function (e) { return renderTripCard(e, true); }).join('') + '</div>'
              : '<div class="sub-card text-muted" style="font-size:0.82rem;">尚無雲端旅程</div>') +
          '</div>'
        : '';

      var localSectionHtml = localEntries.length > 0
        ? '<div style="display:flex;flex-direction:column;gap:8px;">' +
            '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">' +
              '<span style="display:inline-flex;align-items:center;gap:6px;font-size:0.82rem;font-weight:700;color:var(--text-secondary);">' +
                '<span class="sync-dot"></span> 本機旅程 · ' + localEntries.length + ' 趟' +
              '</span>' +
            '</div>' +
            '<div class="trip-list-stack">' + localEntries.map(function (e) { return renderTripCard(e, canDeleteLocal); }).join('') + '</div>' +
          '</div>'
        : '';

      var joinRowHtml = cfg.isConfigured
        ? (currentUser
          ? '<div class="sub-card">' +
              '<strong style="font-size:0.86rem;">加入旅程</strong>' +
              '<div style="display:flex;gap:8px;">' +
                '<input type="text" class="input" id="trips-join-code" placeholder="輸入邀請碼" />' +
                '<button type="button" class="btn btn-secondary" id="trips-join-btn">加入</button>' +
              '</div>' +
            '</div>'
          : '<div class="sub-card">' +
              '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">' +
                '<span class="text-muted" style="font-size:0.82rem;">登入 Google 同步雲端旅程</span>' +
                '<button type="button" class="btn btn-google btn-sm" id="trips-google-login-btn">' + ui.icon('google', 16) + ' 使用 Google 登入</button>' +
              '</div>' +
            '</div>')
        : '';

      var shareAppHtml =
        '<div class="sub-card">' +
          '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">' +
            '<strong style="font-size:0.86rem;">分享旅帳給親友</strong>' +
            '<div style="display:flex;gap:8px;flex-wrap:wrap;">' +
              '<button type="button" class="btn btn-soft btn-sm" id="copy-app-home-btn">' + ui.icon('copy', 14) + ' 複製首頁連結</button>' +
              '<button type="button" class="btn btn-ghost btn-sm" id="preview-welcome-btn">預覽歡迎畫面</button>' +
            '</div>' +
          '</div>' +
        '</div>';

      return (
        '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">' +
          '<span class="text-muted" style="font-size:0.84rem;">共 ' + list.length + ' 趟旅程</span>' +
          '<button type="button" class="btn btn-primary btn-sm" id="goto-create-trip-btn">' + ui.icon('plus', 14) + ' 建立新旅程</button>' +
        '</div>' +
        cloudSectionHtml +
        localSectionHtml +
        joinRowHtml +
        shareAppHtml
      );
    }

    function renderCreateTab() {
      var isSolo = draft.mode === 'solo';
      var defaultCurs = constants.DEFAULT_CURRENCIES;
      var homeOpts = Object.keys(defaultCurs).map(function (c) {
        return '<option value="' + esc(c) + '"' + (c === draft.homeCurrency ? ' selected' : '') + '>' + esc(c) + ' - ' + esc(defaultCurs[c].name) + '</option>';
      }).join('');

      var themeGridHtml = (constants.TRIP_THEMES || []).map(function (t) {
        var selected = t.id === draft.themeColor;
        return (
          '<button type="button" class="theme-swatch-btn' + (selected ? ' selected' : '') + '" data-new-theme="' + esc(t.id) + '">' +
            '<span class="theme-dot" style="background:' + esc(t.accent) + ';">' +
              (selected ? ui.icon('check', 13) : '') +
            '</span>' +
            '<span style="min-width:0;">' +
              '<span style="display:block;font-size:0.82rem;font-weight:600;line-height:1.25;">' + esc(t.name) + '</span>' +
              '<span style="display:block;font-size:0.7rem;color:var(--text-muted);">' + esc(t.jpName) + '</span>' +
            '</span>' +
          '</button>'
        );
      }).join('');

      var membersBlock = !isSolo
        ? '<div class="sub-card">' +
            '<div style="display:flex;align-items:center;justify-content:space-between;">' +
              '<strong style="font-size:0.88rem;">旅伴名單（' + draft.membersText.length + ' 人）</strong>' +
              '<button type="button" class="btn btn-soft btn-sm" id="new-trip-add-member">' + ui.icon('plus', 13) + ' 新增旅伴</button>' +
            '</div>' +
            '<div style="display:flex;flex-direction:column;gap:7px;">' +
              draft.membersText.map(function (name, idx) {
                var color = constants.MEMBER_COLORS[idx % constants.MEMBER_COLORS.length];
                return (
                  '<div style="display:flex;align-items:center;gap:8px;">' +
                    '<span class="avatar" style="background:' + esc(color) + ';">' + esc((name || '?').slice(0, 1)) + '</span>' +
                    '<input type="text" class="input" data-new-member="' + idx + '" value="' + esc(name) + '" placeholder="旅伴暱稱" />' +
                    (draft.membersText.length > 1
                      ? '<button type="button" class="btn btn-ghost btn-sm" data-del-new-member="' + idx + '" aria-label="移除">' + ui.icon('close', 14) + '</button>'
                      : '') +
                  '</div>'
                );
              }).join('') +
            '</div>' +
          '</div>'
        : '';

      return (
        '<form id="create-trip-form" style="display:flex;flex-direction:column;gap:14px;">' +
          '<div class="form-group">' +
            '<span class="form-label">記帳模式</span>' +
            '<div class="segmented" style="grid-template-columns:1fr 1fr;">' +
              '<button type="button" class="seg-btn' + (!isSolo ? ' active' : '') + '" data-new-mode="group">旅伴分帳</button>' +
              '<button type="button" class="seg-btn' + (isSolo ? ' active' : '') + '" data-new-mode="solo">獨旅記帳</button>' +
            '</div>' +
          '</div>' +

          '<div class="form-row">' +
            '<div class="form-group">' +
              '<label class="form-label" for="new-trip-name">旅程名稱</label>' +
              '<input type="text" class="input" id="new-trip-name" placeholder="' + (isSolo ? '例如：福岡 4 日獨旅' : '例如：沖繩夏季 5 日遊') + '" value="' + esc(draft.name) + '" required />' +
            '</div>' +
            '<div class="form-group">' +
              '<label class="form-label" for="new-trip-home-cur">結算本幣</label>' +
              '<select class="select" id="new-trip-home-cur">' + homeOpts + '</select>' +
            '</div>' +
          '</div>' +

          '<div class="form-row">' +
            '<div class="form-group">' +
              '<label class="form-label" for="new-trip-start">出發日期</label>' +
              '<input type="date" class="input num" id="new-trip-start" value="' + esc(draft.startDate) + '" required />' +
            '</div>' +
            '<div class="form-group">' +
              '<label class="form-label" for="new-trip-end">結束日期</label>' +
              '<input type="date" class="input num" id="new-trip-end" value="' + esc(draft.endDate) + '" required />' +
            '</div>' +
          '</div>' +

          '<div class="form-group">' +
            '<span class="form-label">主題色</span>' +
            '<div class="theme-swatch-grid">' + themeGridHtml + '</div>' +
          '</div>' +

          membersBlock +

          ((reusableCards.length > 0 || cfg.isConfigured)
            ? '<div class="sub-card" style="gap:8px;">' +
                (reusableCards.length > 0
                  ? '<label style="display:flex;align-items:center;gap:8px;font-size:0.83rem;cursor:pointer;">' +
                      '<input type="checkbox" id="new-trip-reuse-cards"' + (draft.reuseMyCards ? ' checked' : '') + ' />' +
                      '<span>沿用現有的 ' + reusableCards.length + ' 張信用卡</span>' +
                    '</label>'
                  : '') +
                (cfg.isConfigured && currentUser
                  ? '<label style="display:flex;align-items:center;gap:8px;font-size:0.83rem;cursor:pointer;">' +
                      '<input type="checkbox" id="new-trip-cloud-sync"' + (draft.uploadToCloud ? ' checked' : '') + ' />' +
                      '<span>同步至雲端</span>' +
                    '</label>'
                  : (cfg.isConfigured
                    ? '<div class="text-soft" style="font-size:0.78rem;">登入 Google 後可同步至雲端</div>'
                    : '')) +
              '</div>'
            : '') +
        '</form>'
      );
    }

    function render() {
      var listCount = TabiNote.storage.listTrips().length;
      panel.innerHTML =
        '<div class="modal-header">' +
          '<h2 class="modal-title" id="trips-modal-title">我的旅程</h2>' +
          '<button type="button" class="icon-btn" data-close-trips aria-label="關閉">' + ui.icon('close', 18) + '</button>' +
        '</div>' +
        '<div class="settings-tabs settings-tabs-pinned">' +
          '<button type="button" class="settings-tab' + (activeTab === 'list' ? ' active' : '') + '" data-ttab="list">已建立旅程 (' + listCount + ')</button>' +
          '<button type="button" class="settings-tab' + (activeTab === 'create' ? ' active' : '') + '" data-ttab="create">＋ 建立新旅程</button>' +
        '</div>' +
        '<div class="modal-body">' +
          (activeTab === 'list' ? renderListTab() : renderCreateTab()) +
        '</div>' +
        '<div class="modal-footer">' +
          '<button type="button" class="btn btn-secondary" data-close-trips>' + (activeTab === 'create' ? '取消' : '關閉') + '</button>' +
          (activeTab === 'create'
            ? '<button type="submit" form="create-trip-form" class="btn btn-primary" id="submit-new-trip-btn">建立旅程</button>'
            : '') +
        '</div>';

      bindEvents();
    }

    function bindEvents() {
      panel.querySelectorAll('[data-close-trips]').forEach(function (btn) {
        btn.addEventListener('click', ctx.onClose);
      });

      panel.querySelectorAll('[data-ttab]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          activeTab = btn.getAttribute('data-ttab');
          confirmDeleteId = null;
          if (activeTab === 'list' && typeof ctx.onPreviewTheme === 'function') {
            ctx.onPreviewTheme(ctx.state.trip.themeColor);
          } else if (activeTab === 'create' && typeof ctx.onPreviewTheme === 'function') {
            ctx.onPreviewTheme(draft.themeColor);
          }
          render();
        });
      });

      // List tab events
      var gotoCreate = panel.querySelector('#goto-create-trip-btn');
      if (gotoCreate) {
        gotoCreate.addEventListener('click', function () {
          activeTab = 'create';
          if (typeof ctx.onPreviewTheme === 'function') ctx.onPreviewTheme(draft.themeColor);
          render();
        });
      }

      panel.querySelectorAll('[data-switch-trip]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var lid = btn.getAttribute('data-switch-trip');
          ctx.onSwitchTrip(lid);
          ctx.onClose();
        });
      });

      panel.querySelectorAll('[data-delete-trip]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var lid = btn.getAttribute('data-delete-trip');
          if (deletingId) return;
          if (confirmDeleteId === lid) {
            confirmDeleteId = null;
            deletingId = lid;
            render();
            Promise.resolve(ctx.onDeleteTrip(lid))
              .catch(function () {})
              .then(function () {
                deletingId = null;
                render();
              });
          } else {
            confirmDeleteId = lid;
            render();
          }
        });
      });

      var joinBtn = panel.querySelector('#trips-join-btn');
      if (joinBtn) {
        joinBtn.addEventListener('click', function () {
          var code = (panel.querySelector('#trips-join-code').value || '').trim();
          if (!code) {
            ctx.onToast('請輸入旅程邀請碼', true);
            return;
          }
          joinBtn.disabled = true;
          joinBtn.textContent = '載入中...';
          ctx.onJoinCloud(code)
            .then(function () { ctx.onClose(); })
            .catch(function () { render(); });
        });
      }

      var tripsGoogleBtn = panel.querySelector('#trips-google-login-btn');
      if (tripsGoogleBtn && typeof ctx.onGoogleSignIn === 'function') {
        tripsGoogleBtn.addEventListener('click', ctx.onGoogleSignIn);
      }

      var copyHomeBtn = panel.querySelector('#copy-app-home-btn');
      if (copyHomeBtn && typeof ctx.onCopyAppHome === 'function') {
        copyHomeBtn.addEventListener('click', ctx.onCopyAppHome);
      }

      var previewWelcomeBtn = panel.querySelector('#preview-welcome-btn');
      if (previewWelcomeBtn && typeof ctx.onPreviewWelcome === 'function') {
        previewWelcomeBtn.addEventListener('click', function () {
          ctx.onClose();
          ctx.onPreviewWelcome();
        });
      }

      var refreshCloudBtn = panel.querySelector('#trips-refresh-cloud-btn');
      if (refreshCloudBtn) {
        refreshCloudBtn.addEventListener('click', function () {
          refreshCloudTrips(true);
        });
      }

      // Create tab events
      panel.querySelectorAll('[data-new-mode]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          draft.mode = btn.getAttribute('data-new-mode') === 'solo' ? 'solo' : 'group';
          render();
        });
      });

      panel.querySelectorAll('[data-new-theme]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          draft.themeColor = btn.getAttribute('data-new-theme');
          if (typeof ctx.onPreviewTheme === 'function') ctx.onPreviewTheme(draft.themeColor);
          render();
        });
      });

      var nameInp = panel.querySelector('#new-trip-name');
      if (nameInp) nameInp.addEventListener('input', function (e) { draft.name = e.target.value; });

      var homeSel = panel.querySelector('#new-trip-home-cur');
      if (homeSel) homeSel.addEventListener('change', function (e) { draft.homeCurrency = e.target.value; });

      var startInp = panel.querySelector('#new-trip-start');
      if (startInp) startInp.addEventListener('change', function (e) { draft.startDate = e.target.value; });

      var endInp = panel.querySelector('#new-trip-end');
      if (endInp) endInp.addEventListener('change', function (e) { draft.endDate = e.target.value; });

      var addMemBtn = panel.querySelector('#new-trip-add-member');
      if (addMemBtn) {
        addMemBtn.addEventListener('click', function () {
          draft.membersText.push('旅伴 ' + String.fromCharCode(64 + Math.min(26, draft.membersText.length)));
          render();
        });
      }

      panel.querySelectorAll('[data-new-member]').forEach(function (inp) {
        inp.addEventListener('input', function () {
          var idx = Number(inp.getAttribute('data-new-member'));
          draft.membersText[idx] = inp.value;
        });
      });

      panel.querySelectorAll('[data-del-new-member]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var idx = Number(btn.getAttribute('data-del-new-member'));
          if (draft.membersText.length > 1) {
            draft.membersText.splice(idx, 1);
            render();
          }
        });
      });

      var reuseChk = panel.querySelector('#new-trip-reuse-cards');
      if (reuseChk) reuseChk.addEventListener('change', function (e) { draft.reuseMyCards = Boolean(e.target.checked); });

      var cloudChk = panel.querySelector('#new-trip-cloud-sync');
      if (cloudChk) cloudChk.addEventListener('change', function (e) { draft.uploadToCloud = Boolean(e.target.checked); });

      var createForm = panel.querySelector('#create-trip-form');
      if (createForm) {
        createForm.addEventListener('submit', function (e) {
          e.preventDefault();
          var cleanName = draft.name.trim();
          if (!cleanName) {
            ctx.onToast('請輸入旅程名稱', true);
            return;
          }
          if (draft.endDate < draft.startDate) {
            ctx.onToast('結束日期不可早於出發日期', true);
            return;
          }

          var base = TabiNote.sampleData.createEmptyState(draft.mode, draft.themeColor);
          base.trip.name = cleanName;
          base.trip.startDate = draft.startDate;
          base.trip.endDate = draft.endDate;
          base.trip.homeCurrency = draft.homeCurrency;

          if (draft.mode === 'group') {
            var cleanedNames = draft.membersText
              .map(function (s, i) { return (s || '').trim() || ('旅伴 ' + (i + 1)); });
            base.members = cleanedNames.map(function (nm, i) {
              return {
                id: 'm_' + Date.now().toString(36) + '_' + (i + 1),
                name: nm,
                color: constants.MEMBER_COLORS[i % constants.MEMBER_COLORS.length]
              };
            });
          } else {
            base.members = [{
              id: 'm_' + Date.now().toString(36) + '_1',
              name: '我',
              color: constants.getTheme(draft.themeColor).accent
            }];
          }

          // 若勾選沿用帳號信用卡，自動複製並保留 accountCardId 與 ownerUserId 綁定
          if (draft.reuseMyCards && reusableCards.length > 0) {
            var ownerId = base.members[0].id;
            var nonCards = base.paymentMethods.filter(function (pm) { return pm.type !== 'card'; });
            var copiedCards = reusableCards.map(function (c, i) {
              var clone = JSON.parse(JSON.stringify(c));
              clone.accountCardId = c.accountCardId || c.id;
              clone.id = 'pm_card_' + Date.now().toString(36) + '_' + (i + 1);
              clone.ownerId = ownerId;
              clone.ownerUserId = currentUser ? currentUser.id : (c.ownerUserId || null);
              return clone;
            });
            base.paymentMethods = nonCards.concat(copiedCards);
          } else {
            base.paymentMethods.forEach(function (pm) {
              if (pm.type === 'card') {
                pm.ownerId = base.members[0].id;
                pm.ownerUserId = currentUser ? currentUser.id : null;
              }
            });
          }

          var submitBtn = panel.querySelector('#submit-new-trip-btn');
          if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.textContent = draft.uploadToCloud ? '建立並同步雲端中...' : '建立中...';
          }

          ctx.onCreateTrip(base, { uploadToCloud: Boolean(draft.uploadToCloud && cfg.isConfigured) })
            .then(function () { ctx.onClose(); })
            .catch(function () {
              if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.textContent = '建立旅程';
              }
            });
        });
      }
    }

    function refreshCloudTrips(showSuccessToast) {
      if (!currentUser || isSyncingList) return;
      isSyncingList = true;
      render();
      TabiNote.storage.syncUserCloudTripsToList()
        .then(function (cloudTrips) {
          isSyncingList = false;
          render();
          if (showSuccessToast) {
            ctx.onToast('已同步雲端清單（' + cloudTrips.length + ' 趟）');
          }
        })
        .catch(function (err) {
          isSyncingList = false;
          render();
          if (showSuccessToast) {
            ctx.onToast('雲端清單同步失敗：' + ((err && err.message) || ''), true);
          }
        });
    }

    render();
    backdrop.classList.add('open');
    // 打開旅程清單時若已登入 Google，自動在背景拉取最新雲端旅程列表
    if (activeTab === 'list' && currentUser) {
      refreshCloudTrips(false);
    }
  }

  TabiNote.views = TabiNote.views || {};
  TabiNote.views.openTripsModal = openTripsModal;
})(typeof globalThis !== 'undefined' ? globalThis : window);
