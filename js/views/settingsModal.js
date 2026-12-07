(function (root) {
  'use strict';

  var TabiNote = (root.TabiNote = root.TabiNote || {});

  function openSettingsModal(backdrop, panel, ctx) {
    var activeTab = ctx.initialTab || 'trip';
    var state = JSON.parse(JSON.stringify(ctx.state));
    var selectedMemberId = ctx.activeMemberId || (state.members[0] && state.members[0].id) || null;
    if (!state.members.some(function (m) { return m.id === selectedMemberId; })) {
      selectedMemberId = state.members[0] ? state.members[0].id : null;
    }
    var ui = TabiNote.ui;
    var esc = ui.escapeHtml;
    var constants = TabiNote.constants;

    function usedMemberIds() {
      var map = {};
      state.expenses.forEach(function (e) {
        map[e.payerId] = true;
        Object.keys(e.shares || {}).forEach(function (k) {
          if (Number(e.shares[k]) > 0) map[k] = true;
        });
      });
      return map;
    }

    function usedPaymentMethodIds() {
      var map = {};
      state.expenses.forEach(function (e) { map[e.paymentMethodId] = true; });
      return map;
    }

    function render() {
      var tabs = [
        { id: 'trip', label: '旅程與旅伴' },
        { id: 'rates', label: '幣別與匯率' },
        { id: 'cards', label: '付款與信用卡' },
        { id: 'cloud', label: '雲端與 AI 翻譯' }
      ];

      var tabButtons = tabs.map(function (t) {
        return '<button type="button" class="settings-tab' + (activeTab === t.id ? ' active' : '') + '" data-stab="' + t.id + '">' + esc(t.label) + '</button>';
      }).join('');

      var bodyHtml = '';
      if (activeTab === 'trip') bodyHtml = renderTripTab();
      else if (activeTab === 'rates') bodyHtml = renderRatesTab();
      else if (activeTab === 'cards') bodyHtml = renderCardsTab();
      else bodyHtml = renderCloudTab();

      var showSaveFooter = activeTab !== 'cloud';

      panel.innerHTML =
        '<div class="modal-header">' +
          '<h2 class="modal-title" id="settings-modal-title">設定</h2>' +
          '<button type="button" class="icon-btn" data-close-settings aria-label="關閉">' + ui.icon('close', 18) + '</button>' +
        '</div>' +
        '<div class="settings-tabs settings-tabs-pinned">' + tabButtons + '</div>' +
        '<div class="modal-body">' +
          bodyHtml +
        '</div>' +
        '<div class="modal-footer">' +
          '<button type="button" class="btn btn-secondary" data-close-settings>' + (showSaveFooter ? '取消' : '關閉') + '</button>' +
          (showSaveFooter ? '<button type="button" class="btn btn-primary" id="settings-save-btn">儲存設定</button>' : '') +
        '</div>';

      bindEvents();
    }

    function renderTripTab() {
      var isSolo = state.trip.mode === 'solo';
      var used = usedMemberIds();
      var memberListHtml = state.members.map(function (m, idx) {
        var inUse = Boolean(used[m.id]);
        return (
          '<div style="display:flex;align-items:center;gap:8px;">' +
            ui.avatarHtml(m) +
            '<input type="text" class="input" data-member-name="' + idx + '" value="' + esc(m.name) + '" placeholder="旅伴暱稱" />' +
            '<button type="button" class="btn btn-sm ' + (inUse || state.members.length <= 1 ? 'btn-ghost' : 'btn-danger-soft') + '" data-del-member="' + idx + '" ' + (inUse || state.members.length <= 1 ? 'disabled title="已有消費紀錄或僅剩一位旅伴，無法刪除"' : '') + '>' +
              ui.icon('trash', 15) +
            '</button>' +
          '</div>'
        );
      }).join('');

      var myMemberOpts = state.members.map(function (m) {
        return '<option value="' + esc(m.id) + '"' + (m.id === selectedMemberId ? ' selected' : '') + '>' + esc(m.name) + '</option>';
      }).join('');

      var membersBlock = isSolo
        ? ''
        : '<div class="form-group">' +
            '<label class="form-label" for="set-my-member">我的對應旅伴</label>' +
            '<select class="select" id="set-my-member">' + myMemberOpts + '</select>' +
          '</div>' +
          '<div class="sub-card">' +
            '<div style="display:flex;align-items:center;justify-content:space-between;">' +
              '<strong style="font-size:0.9rem;">旅伴名單（' + state.members.length + ' 人）</strong>' +
              '<button type="button" class="btn btn-soft btn-sm" id="add-member-btn">' + ui.icon('plus', 14) + ' 新增旅伴</button>' +
            '</div>' +
            '<div style="display:flex;flex-direction:column;gap:8px;">' + memberListHtml + '</div>' +
          '</div>';

      var currentThemeId = state.trip.themeColor || 'matcha';
      var themeGridHtml = (constants.TRIP_THEMES || []).map(function (t) {
        var selected = t.id === currentThemeId;
        return (
          '<button type="button" class="theme-swatch-btn' + (selected ? ' selected' : '') + '" data-theme-id="' + esc(t.id) + '">' +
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

      return (
        '<div class="form-group">' +
          '<span class="form-label">記帳模式</span>' +
          '<div class="segmented" style="grid-template-columns:1fr 1fr;">' +
            '<button type="button" class="seg-btn' + (!isSolo ? ' active' : '') + '" data-trip-mode="group">旅伴分帳</button>' +
            '<button type="button" class="seg-btn' + (isSolo ? ' active' : '') + '" data-trip-mode="solo">獨旅記帳</button>' +
          '</div>' +
        '</div>' +
        '<div class="form-group">' +
          '<label class="form-label" for="set-trip-name">旅程名稱</label>' +
          '<input type="text" class="input" id="set-trip-name" value="' + esc(state.trip.name) + '" />' +
        '</div>' +
        '<div class="form-group">' +
          '<span class="form-label">主題色</span>' +
          '<div class="theme-swatch-grid">' + themeGridHtml + '</div>' +
        '</div>' +
        '<div class="form-row">' +
          '<div class="form-group">' +
            '<label class="form-label" for="set-start-date">出發日期</label>' +
            '<input type="date" class="input num" id="set-start-date" value="' + esc(state.trip.startDate) + '" />' +
          '</div>' +
          '<div class="form-group">' +
            '<label class="form-label" for="set-end-date">結束日期</label>' +
            '<input type="date" class="input num" id="set-end-date" value="' + esc(state.trip.endDate) + '" />' +
          '</div>' +
        '</div>' +
        membersBlock +
        '<div class="sub-card">' +
          '<strong style="font-size:0.88rem;">範例與重置</strong>' +
          '<div style="display:flex;gap:8px;flex-wrap:wrap;">' +
            '<button type="button" class="btn btn-soft btn-sm" id="settings-load-sample">' + ui.icon('sparkles', 14) + ' 東京旅伴範例</button>' +
            '<button type="button" class="btn btn-soft btn-sm" id="settings-load-solo-sample">' + ui.icon('sparkles', 14) + ' 京都獨旅範例</button>' +
            '<button type="button" class="btn btn-danger-soft btn-sm" id="settings-reset-empty">建立空白旅程</button>' +
          '</div>' +
        '</div>'
      );
    }

    var keepLockedCashRate = false;
    var rateStatusText = '';
    var rateStatusIsError = false;

    function formatUpdatedTime(iso) {
      if (!iso) return '目前為預設匯率';
      try {
        var d = new Date(iso);
        if (isNaN(d.getTime())) return '已更新即時匯率';
        return '上次即時更新：' + d.getFullYear() + '/' +
          String(d.getMonth() + 1).padStart(2, '0') + '/' +
          String(d.getDate()).padStart(2, '0') + ' ' +
          String(d.getHours()).padStart(2, '0') + ':' +
          String(d.getMinutes()).padStart(2, '0');
      } catch (_) {
        return '已更新即時匯率';
      }
    }

    function renderRatesTab() {
      var currencies = state.trip.currencies || {};
      var codes = Object.keys(currencies);
      var homeCur = state.trip.homeCurrency || 'TWD';
      var extras = constants.EXTRA_CURRENCIES || {};
      var addableCodes = Object.keys(extras).filter(function (c) { return !currencies[c]; });

      var homeOpts = codes.map(function (c) {
        return '<option value="' + esc(c) + '"' + (c === homeCur ? ' selected' : '') + '>' + esc(c) + ' - ' + esc(currencies[c].name) + '</option>';
      }).join('');

      var rowsHtml = codes.filter(function (c) { return c !== homeCur; }).map(function (code) {
        var meta = currencies[code];
        return (
          '<div style="display:grid;grid-template-columns:92px 1fr 1fr;gap:8px;align-items:center;padding:8px 0;border-bottom:1px solid var(--border-light);">' +
            '<div><strong class="num">' + esc(code) + '</strong><div class="text-soft" style="font-size:0.74rem;">' + esc(meta.name) + ' (' + esc(meta.symbol) + ')</div></div>' +
            '<div>' +
              '<label class="text-soft" style="font-size:0.72rem;display:block;margin-bottom:2px;">現金鎖定匯率</label>' +
              '<input type="number" step="0.00001" min="0.00001" class="input num" style="padding:7px 9px;" data-cash-rate="' + esc(code) + '" value="' + esc(meta.cashRate) + '" />' +
            '</div>' +
            '<div>' +
              '<label class="text-soft" style="font-size:0.72rem;display:block;margin-bottom:2px;">刷卡即時匯率</label>' +
              '<input type="number" step="0.00001" min="0.00001" class="input num" style="padding:7px 9px;" data-card-rate="' + esc(code) + '" value="' + esc(meta.cardRate) + '" />' +
            '</div>' +
          '</div>'
        );
      }).join('');

      var addCurrencyHtml = addableCodes.length > 0
        ? '<div style="display:flex;gap:8px;align-items:center;padding-top:6px;">' +
            '<select class="select" id="add-extra-cur-select" style="flex:1;">' +
              addableCodes.map(function (c) {
                return '<option value="' + esc(c) + '">' + esc(c) + ' - ' + esc(extras[c].name) + ' (' + esc(extras[c].symbol) + ')</option>';
              }).join('') +
            '</select>' +
            '<button type="button" class="btn btn-soft btn-sm" id="add-extra-cur-btn">' + ui.icon('plus', 14) + ' 新增幣別</button>' +
          '</div>'
        : '';

      return (
        '<div class="share-box">' +
          '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">' +
            '<div>' +
              '<strong style="font-size:0.92rem;">即時匯率</strong>' +
              '<div class="text-muted num" style="font-size:0.76rem;margin-top:2px;">' + esc(formatUpdatedTime(state.trip.ratesUpdatedAt)) + '</div>' +
            '</div>' +
            '<button type="button" class="btn btn-primary btn-sm" id="fetch-live-rates-btn">' + ui.icon('refresh', 14) + ' 更新即時匯率</button>' +
          '</div>' +
          '<label style="display:inline-flex;align-items:center;gap:7px;font-size:0.8rem;color:var(--text-secondary);cursor:pointer;">' +
            '<input type="checkbox" id="keep-cash-rate-chk"' + (keepLockedCashRate ? ' checked' : '') + ' />' +
            '<span>保留現金匯率（僅更新刷卡匯率）</span>' +
          '</label>' +
          (rateStatusText ? '<div class="' + (rateStatusIsError ? 'text-danger' : 'text-positive') + '" style="font-size:0.8rem;font-weight:600;">' + esc(rateStatusText) + '</div>' : '') +
        '</div>' +
        '<div class="form-group">' +
          '<label class="form-label" for="set-home-cur">結算本幣</label>' +
          '<select class="select" id="set-home-cur">' + homeOpts + '</select>' +
        '</div>' +
        '<div class="sub-card">' +
          '<div style="font-size:0.82rem;color:var(--text-secondary);">1 單位外幣換算為 <strong>' + esc(homeCur) + '</strong></div>' +
          '<div>' + rowsHtml + '</div>' +
          addCurrencyHtml +
        '</div>'
      );
    }

    function renderCardsTab() {
      var isSolo = state.trip.mode === 'solo';
      var viewerId = selectedMemberId || (state.members[0] && state.members[0].id) || null;
      var viewer = state.members.find(function (m) { return m.id === viewerId; }) || state.members[0];
      var viewerName = (viewer && viewer.name) || '我';
      var usedPm = usedPaymentMethodIds();
      var homeCur = state.trip.homeCurrency || 'TWD';

      // 一般付款方式（現金、交通卡、行動支付等）
      var nonCards = state.paymentMethods.filter(function (p) { return p.type !== 'card'; });
      var nonCardRows = nonCards.map(function (pm) {
        var pmIdx = state.paymentMethods.indexOf(pm);
        var inUse = Boolean(usedPm[pm.id]);
        var canDel = !inUse && state.paymentMethods.length > 1;
        return (
          '<div class="pm-row-grid">' +
            '<input type="text" class="input" style="padding:7px 10px;font-size:0.86rem;" data-noncard-field="name" data-pm-idx="' + pmIdx + '" value="' + esc(pm.name) + '" placeholder="例如：交通卡 (Suica)、日幣現金" />' +
            '<select class="select pm-rate-sel" style="width:auto;padding:7px 8px;font-size:0.8rem;" data-noncard-field="type" data-pm-idx="' + pmIdx + '">' +
              '<option value="cash"' + (pm.type === 'cash' ? ' selected' : '') + '>現金匯率</option>' +
              '<option value="epay"' + (pm.type === 'epay' ? ' selected' : '') + '>刷卡匯率</option>' +
            '</select>' +
            '<button type="button" class="btn btn-sm ' + (canDel ? 'btn-danger-soft' : 'btn-ghost') + '" data-del-pm="' + pmIdx + '" ' + (canDel ? '' : 'disabled title="已有消費紀錄，無法刪除"') + '>' + ui.icon('trash', 15) + '</button>' +
          '</div>'
        );
      }).join('');

      var nonCardSection =
        '<div class="sub-card">' +
          '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">' +
            '<strong style="font-size:0.9rem;">一般付款方式</strong>' +
            '<div style="display:flex;gap:6px;flex-wrap:wrap;">' +
              '<button type="button" class="btn btn-soft btn-sm" data-add-pm="cash">' + ui.icon('plus', 13) + ' 現金</button>' +
              '<button type="button" class="btn btn-soft btn-sm" data-add-pm="transit">' + ui.icon('plus', 13) + ' 交通卡</button>' +
              '<button type="button" class="btn btn-soft btn-sm" data-add-pm="epay">' + ui.icon('plus', 13) + ' 行動支付</button>' +
            '</div>' +
          '</div>' +
          '<div style="display:flex;flex-direction:column;gap:8px;">' +
            (nonCardRows || '<span class="text-soft" style="font-size:0.8rem;">尚無一般付款方式</span>') +
          '</div>' +
        '</div>';

      // 信用卡依 Google 帳號隔離：已登入時一律顯示綁定於此帳號的所有卡片（不因切換對應旅伴而消失）
      var authUserForCards = TabiNote.storage ? TabiNote.storage.getAuthUser() : null;
      var viewerUserId = authUserForCards ? authUserForCards.id : null;
      var cards = state.paymentMethods.filter(function (p) {
        if (p.type !== 'card') return false;
        if (viewerUserId && p.ownerUserId) return p.ownerUserId === viewerUserId;
        if (isSolo) return true;
        return !p.ownerId || p.ownerId === viewerId;
      });
      var currencies = state.trip.currencies || {};

      var cardBlocks = cards.map(function (card) {
        var pmIdx = state.paymentMethods.indexOf(card);
        var inUse = Boolean(usedPm[card.id]);
        var rules = Array.isArray(card.bonusRules) ? card.bonusRules : [];

        var rulesHtml = rules.map(function (rule, rIdx) {
          var catOpts = '<option value="all"' + (rule.category === 'all' ? ' selected' : '') + '>全部類別</option>' +
            constants.CATEGORIES.map(function (c) {
              return '<option value="' + esc(c.id) + '"' + (rule.category === c.id ? ' selected' : '') + '>' + esc(c.short) + '</option>';
            }).join('');

          var curOpts = '<option value="all"' + (rule.currency === 'all' ? ' selected' : '') + '>全幣別</option>' +
            Object.keys(currencies).map(function (code) {
              return '<option value="' + esc(code) + '"' + (rule.currency === code ? ' selected' : '') + '>' + esc(code) + '</option>';
            }).join('');

          var ruleCapVal = rule.rewardCap !== null && rule.rewardCap !== undefined && rule.rewardCap !== '' ? rule.rewardCap : '';

          return (
            '<div class="bonus-rule-card">' +
              '<div style="display:flex;align-items:center;gap:6px;">' +
                '<input type="text" class="input" style="padding:6px 8px;font-size:0.82rem;flex:1;" placeholder="加碼名稱（例：日本實體）" data-rule-field="label" data-pm-idx="' + pmIdx + '" data-rule-idx="' + rIdx + '" value="' + esc(rule.label || '') + '" />' +
                '<button type="button" class="btn btn-ghost btn-sm" data-del-rule="' + pmIdx + ':' + rIdx + '" aria-label="刪除加碼">' + ui.icon('close', 14) + '</button>' +
              '</div>' +
              '<div class="bonus-rule-grid">' +
                '<select class="select" style="padding:6px 6px;font-size:0.8rem;" data-rule-field="category" data-pm-idx="' + pmIdx + '" data-rule-idx="' + rIdx + '">' + catOpts + '</select>' +
                '<select class="select" style="padding:6px 6px;font-size:0.8rem;" data-rule-field="currency" data-pm-idx="' + pmIdx + '" data-rule-idx="' + rIdx + '">' + curOpts + '</select>' +
                '<input type="number" step="0.1" min="0" class="input num" style="padding:6px 8px;font-size:0.8rem;" placeholder="+%" data-rule-field="extraRate" data-pm-idx="' + pmIdx + '" data-rule-idx="' + rIdx + '" value="' + esc(rule.extraRate) + '" />' +
                '<input type="number" step="1" min="0" class="input num" style="padding:6px 8px;font-size:0.8rem;" placeholder="上限 ' + esc(homeCur) + '" title="此加碼回饋上限（留空=無上限）" data-rule-field="rewardCap" data-pm-idx="' + pmIdx + '" data-rule-idx="' + rIdx + '" value="' + esc(ruleCapVal) + '" />' +
              '</div>' +
            '</div>'
          );
        }).join('');

        return (
          '<div class="sub-card">' +
            '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">' +
              '<input type="text" class="input" style="font-weight:700;" data-card-field="name" data-pm-idx="' + pmIdx + '" value="' + esc(card.name) + '" placeholder="信用卡名稱" />' +
              '<button type="button" class="btn btn-sm ' + (inUse ? 'btn-ghost' : 'btn-danger-soft') + '" data-del-card="' + pmIdx + '" ' + (inUse ? 'disabled title="此卡片已有刷卡紀錄，無法刪除"' : '') + '>' + ui.icon('trash', 15) + '</button>' +
            '</div>' +
            '<div class="form-row">' +
              '<div class="form-group">' +
                '<label class="form-label">國內回饋 (%)</label>' +
                '<input type="number" step="0.1" min="0" class="input num" data-card-field="domesticRate" data-pm-idx="' + pmIdx + '" value="' + esc(card.domesticRate) + '" />' +
              '</div>' +
              '<div class="form-group">' +
                '<label class="form-label">海外回饋 (%)</label>' +
                '<input type="number" step="0.1" min="0" class="input num" data-card-field="overseasRate" data-pm-idx="' + pmIdx + '" value="' + esc(card.overseasRate) + '" />' +
              '</div>' +
            '</div>' +
            '<div class="form-row">' +
              '<div class="form-group">' +
                '<label class="form-label">海外手續費 (%)</label>' +
                '<input type="number" step="0.1" min="0" class="input num" data-card-field="fxFeeRate" data-pm-idx="' + pmIdx + '" value="' + esc(card.fxFeeRate) + '" />' +
              '</div>' +
              '<div class="form-group">' +
                '<label class="form-label">卡片總上限 (' + esc(homeCur) + ')</label>' +
                '<input type="number" step="1" min="0" class="input num" placeholder="無上限" data-card-field="rewardCap" data-pm-idx="' + pmIdx + '" value="' + esc(card.rewardCap !== null && card.rewardCap !== undefined ? card.rewardCap : '') + '" />' +
              '</div>' +
            '</div>' +
            '<div style="display:flex;flex-direction:column;gap:6px;padding-top:4px;border-top:1px dashed var(--border-strong);">' +
              '<div style="display:flex;align-items:center;justify-content:space-between;">' +
                '<span style="font-size:0.8rem;font-weight:600;color:var(--text-secondary);">加碼規則（可設個別上限）</span>' +
                '<button type="button" class="btn btn-soft btn-sm" data-add-rule="' + pmIdx + '">' + ui.icon('plus', 13) + ' 新增加碼</button>' +
              '</div>' +
              (rulesHtml || '<span class="text-soft" style="font-size:0.78rem;">尚未設定加碼</span>') +
            '</div>' +
          '</div>'
        );
      }).join('');

      var headerTip = isSolo
        ? '信用卡與回饋'
        : '我的信用卡';

      return (
        nonCardSection +
        '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding-top:4px;flex-wrap:wrap;">' +
          '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">' +
            '<strong style="font-size:0.9rem;">' + esc(headerTip) + '</strong>' +
            (viewerUserId ? '<span class="badge badge-accent">綁定 Google 帳號</span>' : '') +
          '</div>' +
          '<button type="button" class="btn btn-primary btn-sm" id="add-card-btn">' + ui.icon('plus', 14) + ' 新增信用卡</button>' +
        '</div>' +
        (cardBlocks || '<div class="sub-card text-muted" style="text-align:center;">尚無信用卡</div>')
      );
    }

    function renderCloudTab() {
      var cfg = TabiNote.config.getRuntimeSupabaseConfig();
      var geminiCfg = TabiNote.config.getRuntimeGeminiConfig();
      var authUser = TabiNote.storage.getAuthUser();
      var isCloud = TabiNote.storage.isCloudActive(ctx.state);
      var shareCode = ctx.state.cloud && ctx.state.cloud.shareCode;
      var shareUrl = shareCode ? TabiNote.storage.buildShareUrl(shareCode) : '';

      var accountCardHtml = authUser
        ? '<div class="sub-card">' +
            '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">' +
              '<div style="display:flex;align-items:center;gap:10px;">' +
                ui.authAvatarHtml(authUser, 36) +
                '<div>' +
                  '<div style="font-weight:700;font-size:0.94rem;">' + esc(authUser.name) + ' <span class="badge badge-accent" style="margin-left:4px;">已登入</span></div>' +
                  '<div class="text-soft" style="font-size:0.78rem;">' + esc(authUser.email) + '</div>' +
                '</div>' +
              '</div>' +
              '<button type="button" class="btn btn-secondary btn-sm" id="google-logout-btn">登出</button>' +
            '</div>' +
          '</div>'
        : '<div class="share-box">' +
            '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">' +
              '<div style="display:flex;align-items:center;gap:8px;font-weight:700;">' +
                ui.icon('google', 18) + '<span>登入 Google 啟用雲端同步</span>' +
              '</div>' +
              '<button type="button" class="btn btn-google btn-sm" id="google-login-btn">' + ui.icon('google', 16) + ' Google 登入</button>' +
            '</div>' +
          '</div>';

      var statusBlock = '';
      if (authUser) {
        statusBlock = isCloud
          ? '<div class="share-box">' +
              '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">' +
                '<span style="display:inline-flex;align-items:center;gap:7px;font-weight:700;color:var(--accent);"><span class="sync-dot online"></span> 雲端同步中</span>' +
                '<button type="button" class="btn btn-danger-soft btn-sm" id="cloud-disconnect-btn">轉回本機副本</button>' +
              '</div>' +
              '<div>' +
                '<div class="text-muted" style="font-size:0.78rem;margin-bottom:4px;">旅程邀請碼</div>' +
                '<div style="display:flex;gap:8px;align-items:center;">' +
                  '<div class="code-pill" style="flex:1;">' + esc(shareCode) + '</div>' +
                  '<button type="button" class="btn btn-secondary btn-sm" id="copy-share-code-btn">' + ui.icon('copy', 14) + ' 複製邀請碼</button>' +
                '</div>' +
              '</div>' +
              '<div>' +
                '<div class="text-muted" style="font-size:0.78rem;margin-bottom:4px;">分享連結</div>' +
                '<div style="display:flex;gap:8px;align-items:center;">' +
                  '<div class="code-pill" style="flex:1;">' + esc(shareUrl) + '</div>' +
                  '<button type="button" class="btn btn-primary btn-sm" id="copy-share-url-btn">' + ui.icon('copy', 14) + ' 複製連結</button>' +
                '</div>' +
              '</div>' +
            '</div>'
          : '<div class="sub-card">' +
              '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">' +
                '<span style="display:inline-flex;align-items:center;gap:8px;font-weight:700;"><span class="sync-dot"></span> 本機旅程</span>' +
                '<button type="button" class="btn btn-primary btn-sm" id="cloud-upload-btn">' + ui.icon('cloud', 15) + ' 上傳至雲端</button>' +
              '</div>' +
            '</div>';
      }

      var joinBlock = authUser
        ? '<div class="sub-card">' +
            '<strong style="font-size:0.9rem;">加入旅程</strong>' +
            '<div style="display:flex;gap:8px;">' +
              '<input type="text" class="input" id="join-trip-code" placeholder="輸入邀請碼" />' +
              '<button type="button" class="btn btn-secondary" id="join-trip-btn">加入</button>' +
            '</div>' +
          '</div>'
        : '';

      return (
        accountCardHtml +
        statusBlock +
        joinBlock +
        '<div class="sub-card">' +
          '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">' +
            '<strong style="font-size:0.9rem;">AI 收據翻譯（Gemini）</strong>' +
            '<span class="badge ' + (geminiCfg.isConfigured ? 'badge-accent' : 'badge-neutral') + '">' +
              (geminiCfg.isConfigured ? '已啟用' : '未設定') +
            '</span>' +
          '</div>' +
          '<p class="text-muted" style="font-size:0.78rem;">至 <strong>aistudio.google.com/apikey</strong> 取得金鑰，僅存於本機。</p>' +
          '<div class="form-group">' +
            '<label class="form-label" for="gemini-key-input">Gemini API Key</label>' +
            '<input type="password" class="input" id="gemini-key-input" placeholder="AIzaSy..." value="' + esc(geminiCfg.apiKey) + '" />' +
          '</div>' +
          '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">' +
            '<button type="button" class="btn btn-primary btn-sm" id="gemini-save-btn">儲存並測試</button>' +
            (geminiCfg.isConfigured ? '<button type="button" class="btn btn-ghost btn-sm" id="gemini-clear-btn">清除</button>' : '') +
            '<span id="gemini-status-msg" class="text-muted" style="font-size:0.8rem;"></span>' +
          '</div>' +
        '</div>' +
        '<details class="advanced-details">' +
          '<summary>進階：Supabase 設定</summary>' +
          '<div style="display:flex;flex-direction:column;gap:10px;margin-top:10px;">' +
            '<div class="form-group">' +
              '<label class="form-label" for="sb-url">Project URL</label>' +
              '<input type="url" class="input" id="sb-url" placeholder="https://xxxxxxxxxxxx.supabase.co" value="' + esc(cfg.url) + '" />' +
            '</div>' +
            '<div class="form-group">' +
              '<label class="form-label" for="sb-key">Publishable Key</label>' +
              '<input type="password" class="input" id="sb-key" placeholder="sb_publishable_..." value="' + esc(cfg.anonKey) + '" />' +
            '</div>' +
            '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">' +
              '<button type="button" class="btn btn-secondary btn-sm" id="sb-save-test-btn">儲存並測試</button>' +
              (cfg.source === 'browser' ? '<button type="button" class="btn btn-ghost btn-sm" id="sb-clear-btn">還原預設</button>' : '') +
              '<span id="sb-status-msg" class="text-muted" style="font-size:0.8rem;"></span>' +
            '</div>' +
          '</div>' +
        '</details>'
      );
    }

    function bindEvents() {
      panel.querySelectorAll('[data-close-settings]').forEach(function (btn) {
        btn.addEventListener('click', ctx.onClose);
      });

      panel.querySelectorAll('[data-stab]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          activeTab = btn.getAttribute('data-stab');
          render();
        });
      });

      // Trip Tab bindings
      panel.querySelectorAll('[data-theme-id]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          state.trip.themeColor = btn.getAttribute('data-theme-id');
          if (typeof ctx.onPreviewTheme === 'function') {
            ctx.onPreviewTheme(state.trip.themeColor);
          }
          render();
        });
      });

      panel.querySelectorAll('[data-trip-mode]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var nextMode = btn.getAttribute('data-trip-mode');
          state.trip.mode = nextMode === 'solo' ? 'solo' : 'group';
          if (state.trip.mode === 'group' && state.members.length < 2) {
            state.members.push({
              id: 'm_' + Date.now().toString(36) + '_2',
              name: '旅伴 2',
              color: constants.MEMBER_COLORS[1]
            });
          }
          render();
        });
      });

      var nameInp = panel.querySelector('#set-trip-name');
      if (nameInp) nameInp.addEventListener('input', function (e) { state.trip.name = e.target.value; });
      var startInp = panel.querySelector('#set-start-date');
      if (startInp) startInp.addEventListener('change', function (e) { state.trip.startDate = e.target.value; });
      var endInp = panel.querySelector('#set-end-date');
      if (endInp) endInp.addEventListener('change', function (e) { state.trip.endDate = e.target.value; });

      var myMemberSel = panel.querySelector('#set-my-member');
      if (myMemberSel) {
        myMemberSel.addEventListener('change', function (e) {
          selectedMemberId = e.target.value;
        });
      }

      panel.querySelectorAll('[data-member-name]').forEach(function (inp) {
        inp.addEventListener('input', function () {
          var idx = Number(inp.getAttribute('data-member-name'));
          if (state.members[idx]) {
            state.members[idx].name = inp.value;
            var sel = panel.querySelector('#set-my-member');
            if (sel && sel.options[idx]) {
              sel.options[idx].textContent = inp.value || ('旅伴 ' + (idx + 1));
            }
          }
        });
      });

      panel.querySelectorAll('[data-del-member]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var idx = Number(btn.getAttribute('data-del-member'));
          var removed = state.members.splice(idx, 1)[0];
          if (removed && removed.id === selectedMemberId) {
            selectedMemberId = state.members[0] ? state.members[0].id : null;
          }
          render();
        });
      });

      var addMemberBtn = panel.querySelector('#add-member-btn');
      if (addMemberBtn) {
        addMemberBtn.addEventListener('click', function () {
          var nextIdx = state.members.length + 1;
          var color = constants.MEMBER_COLORS[(nextIdx - 1) % constants.MEMBER_COLORS.length];
          state.members.push({
            id: 'm_' + Date.now().toString(36) + '_' + nextIdx,
            name: '旅伴 ' + nextIdx,
            color: color
          });
          render();
        });
      }

      var sampleBtn = panel.querySelector('#settings-load-sample');
      if (sampleBtn) {
        sampleBtn.addEventListener('click', function () {
          ctx.onLoadSample();
          ctx.onClose();
        });
      }

      var soloSampleBtn = panel.querySelector('#settings-load-solo-sample');
      if (soloSampleBtn) {
        soloSampleBtn.addEventListener('click', function () {
          ctx.onLoadSoloSample();
          ctx.onClose();
        });
      }

      var resetBtn = panel.querySelector('#settings-reset-empty');
      if (resetBtn) {
        resetBtn.addEventListener('click', function () {
          ctx.onResetEmpty(state.trip.mode, state.trip.themeColor);
          ctx.onClose();
        });
      }

      // Rates Tab bindings
      function triggerFetchLiveRates(forceUpdateCash) {
        var fetchBtn = panel.querySelector('#fetch-live-rates-btn');
        if (fetchBtn) {
          fetchBtn.disabled = true;
          fetchBtn.textContent = '抓取中...';
        }
        var codes = Object.keys(state.trip.currencies || {});
        var homeCur = state.trip.homeCurrency || 'TWD';
        TabiNote.currency.fetchLiveRates(homeCur, codes)
          .then(function (res) {
            var applied = TabiNote.currency.applyLiveRates(
              state.trip.currencies,
              res.rates,
              homeCur,
              { keepLockedCashRate: forceUpdateCash ? false : keepLockedCashRate }
            );
            state.trip.currencies = applied.currencies;
            state.trip.ratesUpdatedAt = res.fetchedAt;
            rateStatusText = '✓ 已更新 ' + applied.updatedCount + ' 種匯率，請按「儲存設定」';
            rateStatusIsError = false;
            render();
          })
          .catch(function (err) {
            rateStatusText = '無法取得即時匯率（' + (err && err.message ? err.message : '目前可能離線') + '），可手動編輯數值。';
            rateStatusIsError = true;
            render();
          });
      }

      var keepCashChk = panel.querySelector('#keep-cash-rate-chk');
      if (keepCashChk) {
        keepCashChk.addEventListener('change', function (e) {
          keepLockedCashRate = Boolean(e.target.checked);
        });
      }

      var fetchRatesBtn = panel.querySelector('#fetch-live-rates-btn');
      if (fetchRatesBtn) {
        fetchRatesBtn.addEventListener('click', function () {
          triggerFetchLiveRates(false);
        });
      }

      var homeSel = panel.querySelector('#set-home-cur');
      if (homeSel) {
        homeSel.addEventListener('change', function (e) {
          var newHome = e.target.value;
          var oldFactor = (state.trip.currencies[newHome] && state.trip.currencies[newHome].cardRate) || 1;
          state.trip.homeCurrency = newHome;
          // 先依比例重新正規化，避免離線時匯率失真
          Object.keys(state.trip.currencies).forEach(function (code) {
            if (code === newHome) {
              state.trip.currencies[code].cashRate = 1;
              state.trip.currencies[code].cardRate = 1;
            } else if (oldFactor > 0) {
              state.trip.currencies[code].cashRate = TabiNote.currency.roundExchangeRate(state.trip.currencies[code].cashRate / oldFactor);
              state.trip.currencies[code].cardRate = TabiNote.currency.roundExchangeRate(state.trip.currencies[code].cardRate / oldFactor);
            }
          });
          render();
          triggerFetchLiveRates(true);
        });
      }

      var addExtraCurBtn = panel.querySelector('#add-extra-cur-btn');
      if (addExtraCurBtn) {
        addExtraCurBtn.addEventListener('click', function () {
          var sel = panel.querySelector('#add-extra-cur-select');
          var code = sel && sel.value;
          var extra = code && constants.EXTRA_CURRENCIES && constants.EXTRA_CURRENCIES[code];
          if (!extra) return;
          state.trip.currencies[code] = JSON.parse(JSON.stringify(extra));
          render();
          triggerFetchLiveRates(false);
        });
      }

      panel.querySelectorAll('[data-cash-rate]').forEach(function (inp) {
        inp.addEventListener('input', function () {
          var code = inp.getAttribute('data-cash-rate');
          var v = Number(inp.value);
          if (state.trip.currencies[code] && v > 0) state.trip.currencies[code].cashRate = v;
        });
      });

      panel.querySelectorAll('[data-card-rate]').forEach(function (inp) {
        inp.addEventListener('input', function () {
          var code = inp.getAttribute('data-card-rate');
          var v = Number(inp.value);
          if (state.trip.currencies[code] && v > 0) state.trip.currencies[code].cardRate = v;
        });
      });

      // Non-card payment method bindings（現金、交通卡、行動支付）
      panel.querySelectorAll('[data-add-pm]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var kind = btn.getAttribute('data-add-pm');
          var presets = {
            cash: { type: 'cash', name: '現金（外幣）', color: '#7D9282' },
            transit: { type: 'cash', name: '交通卡 (Suica / ICOCA)', color: '#5D8AA8' },
            epay: { type: 'epay', name: '行動支付', color: '#6E7F91' }
          };
          var p = presets[kind] || presets.cash;
          // 放在所有信用卡之前，方便記帳選單排列整齊
          var firstCardIdx = state.paymentMethods.findIndex(function (m) { return m.type === 'card'; });
          var newPm = {
            id: 'pm_' + p.type + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 5),
            type: p.type,
            name: p.name,
            color: p.color
          };
          if (firstCardIdx === -1) {
            state.paymentMethods.push(newPm);
          } else {
            state.paymentMethods.splice(firstCardIdx, 0, newPm);
          }
          render();
        });
      });

      panel.querySelectorAll('[data-noncard-field]').forEach(function (el) {
        var evt = el.tagName === 'SELECT' ? 'change' : 'input';
        el.addEventListener(evt, function () {
          var pmIdx = Number(el.getAttribute('data-pm-idx'));
          var field = el.getAttribute('data-noncard-field');
          var pm = state.paymentMethods[pmIdx];
          if (!pm) return;
          if (field === 'type') {
            pm.type = el.value === 'epay' ? 'epay' : 'cash';
          } else {
            pm[field] = el.value;
          }
        });
      });

      panel.querySelectorAll('[data-del-pm]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var pmIdx = Number(btn.getAttribute('data-del-pm'));
          if (state.paymentMethods.length > 1) {
            state.paymentMethods.splice(pmIdx, 1);
            render();
          }
        });
      });

      // Cards Tab bindings
      var addCardBtn = panel.querySelector('#add-card-btn');
      if (addCardBtn) {
        addCardBtn.addEventListener('click', function () {
          var viewerId = selectedMemberId || (state.members[0] && state.members[0].id) || null;
          var authUser = TabiNote.storage ? TabiNote.storage.getAuthUser() : null;
          var cardCount = state.paymentMethods.filter(function (p) { return p.type === 'card'; }).length;
          var uniqueSuffix = Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 5);
          state.paymentMethods.push({
            id: 'pm_card_' + uniqueSuffix,
            accountCardId: 'uc_' + uniqueSuffix,
            type: 'card',
            name: '新信用卡 ' + (cardCount + 1),
            color: constants.CARD_COLORS[cardCount % constants.CARD_COLORS.length],
            ownerId: viewerId,
            ownerUserId: authUser ? authUser.id : null,
            domesticRate: 1.0,
            overseasRate: 3.0,
            fxFeeRate: 1.5,
            rewardCap: 500,
            bonusRules: []
          });
          render();
        });
      }

      panel.querySelectorAll('[data-card-field]').forEach(function (inp) {
        inp.addEventListener('input', function () {
          var pmIdx = Number(inp.getAttribute('data-pm-idx'));
          var field = inp.getAttribute('data-card-field');
          var pm = state.paymentMethods[pmIdx];
          if (!pm) return;
          if (field === 'name') {
            pm.name = inp.value;
          } else if (field === 'rewardCap') {
            pm.rewardCap = inp.value.trim() === '' ? null : Number(inp.value);
          } else {
            pm[field] = Number(inp.value || 0);
          }
        });
      });

      panel.querySelectorAll('[data-del-card]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var pmIdx = Number(btn.getAttribute('data-del-card'));
          state.paymentMethods.splice(pmIdx, 1);
          render();
        });
      });

      panel.querySelectorAll('[data-add-rule]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var pmIdx = Number(btn.getAttribute('data-add-rule'));
          var pm = state.paymentMethods[pmIdx];
          if (!pm) return;
          pm.bonusRules = pm.bonusRules || [];
          pm.bonusRules.push({
            id: 'br_' + Date.now().toString(36),
            label: '指定加碼',
            category: 'food',
            currency: 'JPY',
            extraRate: 2.0,
            rewardCap: null
          });
          render();
        });
      });

      panel.querySelectorAll('[data-rule-field]').forEach(function (el) {
        var evt = el.tagName === 'SELECT' ? 'change' : 'input';
        el.addEventListener(evt, function () {
          var pmIdx = Number(el.getAttribute('data-pm-idx'));
          var rIdx = Number(el.getAttribute('data-rule-idx'));
          var field = el.getAttribute('data-rule-field');
          var pm = state.paymentMethods[pmIdx];
          if (!pm || !pm.bonusRules || !pm.bonusRules[rIdx]) return;
          if (field === 'extraRate') {
            pm.bonusRules[rIdx][field] = Number(el.value || 0);
          } else if (field === 'rewardCap') {
            pm.bonusRules[rIdx][field] = el.value.trim() === '' ? null : Number(el.value);
          } else {
            pm.bonusRules[rIdx][field] = el.value;
          }
        });
      });

      panel.querySelectorAll('[data-del-rule]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var parts = btn.getAttribute('data-del-rule').split(':');
          var pm = state.paymentMethods[Number(parts[0])];
          if (pm && pm.bonusRules) {
            pm.bonusRules.splice(Number(parts[1]), 1);
            render();
          }
        });
      });

      // Cloud Tab bindings
      var googleLoginBtn = panel.querySelector('#google-login-btn');
      if (googleLoginBtn && typeof ctx.onGoogleSignIn === 'function') {
        googleLoginBtn.addEventListener('click', ctx.onGoogleSignIn);
      }

      var googleLogoutBtn = panel.querySelector('#google-logout-btn');
      if (googleLogoutBtn && typeof ctx.onGoogleSignOut === 'function') {
        googleLogoutBtn.addEventListener('click', function () {
          ctx.onGoogleSignOut().then(function () {
            render();
          });
        });
      }

      var saveTestBtn = panel.querySelector('#sb-save-test-btn');
      if (saveTestBtn) {
        saveTestBtn.addEventListener('click', function () {
          var url = (panel.querySelector('#sb-url').value || '').trim();
          var key = (panel.querySelector('#sb-key').value || '').trim();
          var msgEl = panel.querySelector('#sb-status-msg');
          if (!url || !key) {
            msgEl.textContent = '請完整填入 Project URL 與 Key';
            msgEl.className = 'text-danger';
            return;
          }
          TabiNote.config.saveRuntimeSupabaseConfig(url, key);
          msgEl.textContent = '連線測試中...';
          msgEl.className = 'text-muted';
          TabiNote.supabaseClient.testConnection(url, key)
            .then(function () {
              msgEl.textContent = '✓ Supabase 連線成功！';
              msgEl.className = 'text-positive';
              ctx.onCloudConfigUpdated();
              render();
            })
            .catch(function (err) {
              msgEl.textContent = '連線失敗：' + err.message;
              msgEl.className = 'text-danger';
            });
        });
      }

      var clearSbBtn = panel.querySelector('#sb-clear-btn');
      if (clearSbBtn) {
        clearSbBtn.addEventListener('click', function () {
          TabiNote.config.saveRuntimeSupabaseConfig('', '');
          ctx.onDisconnectCloud();
          render();
        });
      }

      var uploadBtn = panel.querySelector('#cloud-upload-btn');
      if (uploadBtn) {
        uploadBtn.addEventListener('click', function () {
          uploadBtn.disabled = true;
          uploadBtn.textContent = '上傳同步中...';
          ctx.onUploadCloud()
            .then(function () {
              state = JSON.parse(JSON.stringify(ctx.getLatestState()));
              render();
            })
            .catch(function () {
              render();
            });
        });
      }

      var joinBtn = panel.querySelector('#join-trip-btn');
      if (joinBtn) {
        joinBtn.addEventListener('click', function () {
          var code = (panel.querySelector('#join-trip-code').value || '').trim();
          if (!code) {
            ctx.onToast('請輸入旅程邀請碼', true);
            return;
          }
          joinBtn.disabled = true;
          joinBtn.textContent = '載入中...';
          ctx.onJoinCloud(code)
            .then(function () {
              ctx.onClose();
            })
            .catch(function () {
              render();
            });
        });
      }

      var discBtn = panel.querySelector('#cloud-disconnect-btn');
      if (discBtn) {
        discBtn.addEventListener('click', function () {
          ctx.onDisconnectCloud();
          state = JSON.parse(JSON.stringify(ctx.getLatestState()));
          render();
        });
      }

      var copyCodeBtn = panel.querySelector('#copy-share-code-btn');
      if (copyCodeBtn) {
        copyCodeBtn.addEventListener('click', function () {
          ctx.onCopyText(ctx.state.cloud.shareCode, '已複製旅程邀請碼！');
        });
      }

      var copyUrlBtn = panel.querySelector('#copy-share-url-btn');
      if (copyUrlBtn) {
        copyUrlBtn.addEventListener('click', function () {
          ctx.onCopyText(TabiNote.storage.buildShareUrl(ctx.state.cloud.shareCode), '已複製專屬分享連結！');
        });
      }

      var geminiSaveBtn = panel.querySelector('#gemini-save-btn');
      if (geminiSaveBtn) {
        geminiSaveBtn.addEventListener('click', function () {
          var key = (panel.querySelector('#gemini-key-input').value || '').trim();
          var msgEl = panel.querySelector('#gemini-status-msg');
          if (!key) {
            ctx.onToast('請先輸入 Gemini API Key', true);
            return;
          }
          TabiNote.config.saveRuntimeGeminiKey(key);
          geminiSaveBtn.disabled = true;
          if (msgEl) {
            msgEl.textContent = '連線偵測可用模型中...';
            msgEl.className = 'text-muted';
          }
          TabiNote.receiptAi.testGeminiKey(key)
            .then(function (info) {
              ctx.onToast('Gemini 金鑰驗證成功！將使用 ' + info.bestModel);
              if (msgEl) {
                msgEl.textContent = '✓ 可用模型：' + info.bestModel + '（共 ' + info.modelCount + ' 個）';
                msgEl.className = 'text-positive';
              }
              geminiSaveBtn.disabled = false;
            })
            .catch(function (err) {
              if (msgEl) {
                msgEl.textContent = '驗證失敗：' + ((err && err.message) || '請確認金鑰');
                msgEl.className = 'text-danger';
              }
              geminiSaveBtn.disabled = false;
            });
        });
      }

      var geminiClearBtn = panel.querySelector('#gemini-clear-btn');
      if (geminiClearBtn) {
        geminiClearBtn.addEventListener('click', function () {
          TabiNote.config.saveRuntimeGeminiKey('');
          ctx.onToast('已清除 Gemini API Key');
          render();
        });
      }

      // Main Save button
      var saveBtn = panel.querySelector('#settings-save-btn');
      if (saveBtn) {
        saveBtn.addEventListener('click', function () {
          state.trip.name = (state.trip.name || '').trim() || '我的旅程';
          if (state.trip.endDate < state.trip.startDate) {
            ctx.onToast('結束日期不可早於出發日期', true);
            return;
          }
          state.members.forEach(function (m, i) {
            m.name = (m.name || '').trim() || ('旅伴 ' + (i + 1));
          });
          state.paymentMethods.forEach(function (pm, i) {
            pm.name = (pm.name || '').trim() || ('付款方式 ' + (i + 1));
          });
          ctx.onSaveSettings(state, selectedMemberId);
          ctx.onClose();
        });
      }
    }

    render();
    backdrop.classList.add('open');
  }

  TabiNote.views = TabiNote.views || {};
  TabiNote.views.openSettingsModal = openSettingsModal;
})(typeof globalThis !== 'undefined' ? globalThis : window);
