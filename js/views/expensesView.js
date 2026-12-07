(function (root) {
  'use strict';

  var TabiNote = (root.TabiNote = root.TabiNote || {});

  function getSplitLabel(exp, memberMap) {
    var shareIds = Object.keys(exp.shares || {}).filter(function (k) { return Number(exp.shares[k]) > 0; });
    if (exp.isPrivate) {
      return { text: '僅我可見', badgeClass: 'badge-accent' };
    }
    if (exp.splitType === 'personal' || (exp.splitType === 'full_behalf' && shareIds.length === 1 && shareIds[0] === exp.payerId)) {
      return { text: '個人自付', badgeClass: 'badge-neutral' };
    }
    if (exp.splitType === 'full_behalf') {
      var targetId = shareIds[0];
      var targetName = (memberMap[targetId] && memberMap[targetId].name) || '旅伴';
      return { text: '幫 ' + targetName + ' 代墊', badgeClass: 'badge-warning' };
    }
    if (exp.splitType === 'custom') {
      return { text: '自訂拆帳 (' + shareIds.length + '人)', badgeClass: 'badge-info' };
    }
    if (exp.splitType === 'equal_selected') {
      return { text: shareIds.length + ' 人平分', badgeClass: 'badge-neutral' };
    }
    return { text: '全員平分', badgeClass: 'badge-neutral' };
  }

  function renderExpensesView(container, ctx) {
    var state = ctx.state;
    var filters = ctx.filters;
    var isSolo = state.trip.mode === 'solo';
    var activeMemberId = ctx.activeMemberId || (state.members[0] && state.members[0].id) || null;
    var ui = TabiNote.ui;
    var esc = ui.escapeHtml;
    var cur = TabiNote.currency;
    var constants = TabiNote.constants;
    var homeCur = state.trip.homeCurrency || 'TWD';
    var currencies = state.trip.currencies || {};

    var memberMap = {};
    state.members.forEach(function (m) { memberMap[m.id] = m; });
    var pmMap = {};
    state.paymentMethods.forEach(function (pm) { pmMap[pm.id] = pm; });
    var activeMember = memberMap[activeMemberId] || state.members[0];

    // 信用卡回饋僅統計目前登入帳號／操作身分本人的刷卡，不顯示或平分他人回饋
    var authUser = TabiNote.storage ? TabiNote.storage.getAuthUser() : null;
    var viewerUserId = authUser ? authUser.id : null;
    var rewardSummary = TabiNote.rewards.calculateCardSummaries(
      state.expenses,
      state.paymentMethods,
      homeCur,
      currencies,
      { viewerMemberId: isSolo ? null : activeMemberId, viewerUserId: viewerUserId }
    );

    var grandTotalHome = 0;
    state.expenses.forEach(function (exp) {
      grandTotalHome += cur.convertToHome(exp.amount, exp.exchangeRate, homeCur, currencies);
    });

    var dateStatus = TabiNote.settlement.getTripDateStatus(state.trip);
    var avgPerPerson = state.members.length > 0 ? Math.round(grandTotalHome / state.members.length) : 0;
    var avgPerDay = Math.round(grandTotalHome / Math.max(1, dateStatus.totalDays));

    // 篩選條件套用
    var query = (filters.search || '').trim().toLowerCase();
    var visFilter = filters.visibility || 'all';
    var filtered = state.expenses.filter(function (exp) {
      if (filters.category !== 'all' && exp.category !== filters.category) return false;
      if (!isSolo && filters.payerId !== 'all' && exp.payerId !== filters.payerId) return false;
      if (!isSolo && visFilter === 'shared' && exp.isPrivate) return false;
      if (!isSolo && visFilter === 'private' && !exp.isPrivate) return false;
      if (query) {
        var hay = (exp.title + ' ' + (exp.note || '')).toLowerCase();
        if (hay.indexOf(query) === -1) return false;
      }
      return true;
    }).sort(function (a, b) {
      if (a.date !== b.date) return a.date > b.date ? -1 : 1;
      return String(b.createdAt || b.id).localeCompare(String(a.createdAt || a.id));
    });

    var secondKpiHtml = isSolo
      ? '<div class="kpi-card">' +
          '<span class="kpi-label">平均每日花費</span>' +
          '<span class="kpi-value num">' + esc(cur.formatMoney(avgPerDay, homeCur, currencies)) + '</span>' +
          '<span class="kpi-sub">共 ' + dateStatus.totalDays + ' 天獨旅行程</span>' +
        '</div>'
      : '<div class="kpi-card">' +
          '<span class="kpi-label">人均約合</span>' +
          '<span class="kpi-value num">' + esc(cur.formatMoney(avgPerPerson, homeCur, currencies)) + '</span>' +
          '<span class="kpi-sub">' + state.members.length + ' 位旅伴 · ' + dateStatus.totalDays + ' 天行程</span>' +
        '</div>';

    var rewardKpiLabel = isSolo
      ? '信用卡淨回饋'
      : '我的淨回饋';
    var rewardKpiSub = isSolo
      ? ('回饋 ' + cur.formatMoney(rewardSummary.totals.totalActualReward, homeCur, currencies, { decimals: 0 }) +
          ' − 手續費 ' + cur.formatMoney(rewardSummary.totals.totalFxFee, homeCur, currencies, { decimals: 0 }))
      : '僅本人可見';

    var statusShort = isSolo && dateStatus.status === 'ended' ? '獨旅已完成' : dateStatus.shortLabel;

    // KPI 摘要列
    var kpiHtml =
      '<section class="kpi-grid">' +
        '<div class="kpi-card">' +
          '<span class="kpi-label">旅程總花費 (' + esc(homeCur) + ')</span>' +
          '<span class="kpi-value num">' + esc(cur.formatMoney(grandTotalHome, homeCur, currencies)) + '</span>' +
          '<span class="kpi-sub">共 ' + state.expenses.length + ' 筆</span>' +
        '</div>' +
        secondKpiHtml +
        '<div class="kpi-card">' +
          '<span class="kpi-label">' + esc(rewardKpiLabel) + '</span>' +
          '<span class="kpi-value num ' + (rewardSummary.totals.totalNetReward >= 0 ? 'text-positive' : 'text-danger') + '">' +
            esc(cur.formatMoney(rewardSummary.totals.totalNetReward, homeCur, currencies, { showSign: true, decimals: 0 })) +
          '</span>' +
          '<span class="kpi-sub">' + esc(rewardKpiSub) + '</span>' +
        '</div>' +
        '<div class="kpi-card">' +
          '<span class="kpi-label">旅程狀態</span>' +
          '<span class="kpi-value" style="font-size:1.05rem;">' + esc(statusShort) + '</span>' +
          '<span class="kpi-sub">' + esc(state.trip.startDate) + ' ~ ' + esc(state.trip.endDate) + '</span>' +
        '</div>' +
      '</section>';

    // 空狀態畫面（含建立旅程時直接挑選日系灰調重點色）
    if (state.expenses.length === 0) {
      var curThemeId = state.trip.themeColor || 'matcha';
      var themeChipsHtml = (constants.TRIP_THEMES || []).map(function (t) {
        var active = t.id === curThemeId;
        return (
          '<button type="button" class="theme-chip' + (active ? ' selected' : '') + '" data-quick-theme="' + esc(t.id) + '">' +
            '<span class="chip-dot" style="background:' + esc(t.accent) + ';width:11px;height:11px;"></span>' +
            '<span>' + esc(t.name) + '</span>' +
          '</button>'
        );
      }).join('');

      container.innerHTML =
        '<div class="view-enter" style="display:flex;flex-direction:column;gap:18px;">' +
          kpiHtml +
          '<section class="empty-state">' +
            '<div class="empty-icon">' + ui.icon('book', 28) + '</div>' +
            '<h2 style="font-size:1.1rem;">開始記錄第一筆花費</h2>' +
            '<div class="theme-swatch-compact">' + themeChipsHtml + '</div>' +
            '<div class="empty-actions">' +
              '<button type="button" class="btn btn-primary" data-action="open-add">' + ui.icon('plus', 16) + ' 記一筆</button>' +
              '<button type="button" class="btn btn-soft" data-action="load-sample">' + ui.icon('sparkles', 16) + ' 東京旅伴範例</button>' +
              '<button type="button" class="btn btn-secondary" data-action="load-solo-sample">' + ui.icon('sparkles', 16) + ' 京都獨旅範例</button>' +
            '</div>' +
          '</section>' +
        '</div>';

      container.querySelectorAll('[data-quick-theme]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          if (typeof ctx.onQuickThemeChange === 'function') {
            ctx.onQuickThemeChange(btn.getAttribute('data-quick-theme'));
          }
        });
      });
      container.querySelector('[data-action="open-add"]').addEventListener('click', ctx.onAddExpense);
      container.querySelector('[data-action="load-sample"]').addEventListener('click', ctx.onLoadSample);
      container.querySelector('[data-action="load-solo-sample"]').addEventListener('click', ctx.onLoadSoloSample);
      return;
    }

    // 篩選工具列
    var payerOptions = '<option value="all">全部付款人</option>' + state.members.map(function (m) {
      return '<option value="' + esc(m.id) + '"' + (filters.payerId === m.id ? ' selected' : '') + '>' + esc(m.name) + ' 付款</option>';
    }).join('');

    var categoryChips =
      '<button type="button" class="chip' + (filters.category === 'all' ? ' active' : '') + '" data-filter-cat="all">全部類別</button>' +
      constants.CATEGORIES.map(function (c) {
        var active = filters.category === c.id;
        return (
          '<button type="button" class="chip' + (active ? ' active' : '') + '" data-filter-cat="' + esc(c.id) + '">' +
            '<span class="chip-dot" style="background:' + (active ? '#FFFFFF' : esc(c.color)) + ';"></span>' +
            esc(c.short) +
          '</button>'
        );
      }).join('');

    var visOptions =
      '<option value="all"' + (visFilter === 'all' ? ' selected' : '') + '>全部明細</option>' +
      '<option value="shared"' + (visFilter === 'shared' ? ' selected' : '') + '>共同分帳</option>' +
      '<option value="private"' + (visFilter === 'private' ? ' selected' : '') + '>僅我可見</option>';

    var filterHtml =
      '<section class="card card-compact filter-bar">' +
        '<div class="search-row">' +
          '<div class="search-box">' +
            ui.icon('search', 16) +
            '<input type="search" id="expense-search-input" placeholder="搜尋品項或備註" value="' + esc(filters.search || '') + '" />' +
          '</div>' +
          (!isSolo
            ? '<select class="select" id="expense-visibility-filter" style="width:auto;min-width:112px;">' + visOptions + '</select>' +
              '<select class="select" id="expense-payer-filter" style="width:auto;min-width:124px;">' + payerOptions + '</select>'
            : '') +
        '</div>' +
        '<div class="chip-scroll">' + categoryChips + '</div>' +
      '</section>';

    // 按日期分組
    var groups = [];
    var groupMap = {};
    filtered.forEach(function (exp) {
      if (!groupMap[exp.date]) {
        groupMap[exp.date] = { date: exp.date, totalHome: 0, items: [] };
        groups.push(groupMap[exp.date]);
      }
      var homeAmt = cur.convertToHome(exp.amount, exp.exchangeRate, homeCur, currencies);
      groupMap[exp.date].totalHome += homeAmt;
      groupMap[exp.date].items.push({ exp: exp, homeAmt: homeAmt });
    });

    var listHtml = '';
    if (groups.length === 0) {
      listHtml =
        '<div class="card" style="text-align:center;padding:34px 20px;">' +
          '<p class="text-muted">沒有符合篩選條件的消費紀錄</p>' +
          '<button type="button" class="btn btn-soft btn-sm" style="margin-top:10px;" data-action="reset-filters">清除篩選條件</button>' +
        '</div>';
    } else {
      listHtml = groups.map(function (g) {
        var itemsHtml = g.items.map(function (entry) {
          var exp = entry.exp;
          var cat = constants.getCategory(exp.category);
          var payer = memberMap[exp.payerId];
          var pm = pmMap[exp.paymentMethodId];
          var splitInfo = getSplitLabel(exp, memberMap);
          // 僅當該筆消費屬於檢視者本人刷卡，rewardSummary.expenseRewardById[exp.id] 才會存在
          var rewardCalc = rewardSummary.expenseRewardById[exp.id];
          var isForeign = exp.currency !== homeCur;

          var rewardBadge = '';
          if (pm && pm.type === 'card' && rewardCalc) {
            if (rewardCalc.isCapped && rewardCalc.actualReward === 0) {
              rewardBadge = '<span class="badge badge-danger">回饋已滿上限</span>';
            } else {
              var signStr = rewardCalc.netReward >= 0 ? '我的淨回饋 ' : '我的淨損 ';
              rewardBadge =
                '<span class="badge ' + (rewardCalc.netReward >= 0 ? 'badge-accent' : 'badge-warning') + ' num">' +
                  signStr + esc(cur.formatMoney(Math.abs(rewardCalc.netReward), homeCur, currencies, { decimals: 0 })) +
                  ' (' + rewardCalc.totalRate + '%)' +
                '</span>';
            }
          }

          var pmLabel = (pm && pm.name) || '信用卡';
          var isMyCard = pm && pm.type === 'card' && (
            isSolo ||
            (viewerUserId && pm.ownerUserId === viewerUserId) ||
            exp.payerId === activeMemberId
          );
          // 旅伴模式下若不是自己刷的信用卡（或該卡片由資料庫 RLS 隱藏），統一顯示「信用卡」保護隱私
          if (!isSolo && (!pm || (pm.type === 'card' && !isMyCard))) {
            pmLabel = '信用卡';
          }

          var receiptBadge = exp.receiptPhoto
            ? '<span class="badge badge-info">' + ui.icon('image', 12) + (exp.receiptTranslation ? ' 已翻譯' : ' 收據') + '</span>'
            : '';

          var tagsHtml = isSolo
            ? '<span class="badge badge-neutral">' + esc(pmLabel) + '</span>' + rewardBadge + receiptBadge
            : '<span class="badge badge-neutral">' + esc((payer && payer.name) || '未知') + ' 付</span>' +
              '<span class="badge badge-neutral">' + esc(pmLabel) + '</span>' +
              '<span class="badge ' + splitInfo.badgeClass + '">' + esc(splitInfo.text) + '</span>' +
              rewardBadge +
              receiptBadge;

          return (
            '<button type="button" class="expense-item' + (exp.isPrivate ? ' is-private' : '') + '" data-expense-id="' + esc(exp.id) + '">' +
              '<div class="cat-icon-box" style="background:' + esc(cat.softBg) + ';color:' + esc(cat.color) + ';">' +
                ui.icon(cat.icon, 20) +
              '</div>' +
              '<div class="expense-main">' +
                '<div class="expense-title-row">' +
                  '<div class="expense-title">' + esc(exp.title) + '</div>' +
                  '<div class="expense-amount-col">' +
                    '<div class="expense-amount-orig num">' + esc(cur.formatMoney(exp.amount, exp.currency, currencies)) + '</div>' +
                    (isForeign
                      ? '<div class="expense-amount-home num">≈ ' + esc(cur.formatMoney(entry.homeAmt, homeCur, currencies)) + '</div>'
                      : '') +
                  '</div>' +
                '</div>' +
                '<div class="expense-tags">' + tagsHtml + '</div>' +
                (exp.note ? '<div class="expense-note">' + esc(exp.note) + '</div>' : '') +
              '</div>' +
            '</button>'
          );
        }).join('');

        return (
          '<section class="day-group">' +
            '<div class="day-header">' +
              '<span>' + esc(ui.formatDateZh(g.date)) + '</span>' +
              '<span class="num">當日小計 ' + esc(cur.formatMoney(g.totalHome, homeCur, currencies)) + '</span>' +
            '</div>' +
            '<div class="expense-list">' + itemsHtml + '</div>' +
          '</section>'
        );
      }).join('');
    }

    container.innerHTML =
      '<div class="view-enter" style="display:flex;flex-direction:column;gap:16px;">' +
        kpiHtml +
        filterHtml +
        listHtml +
      '</div>';

    // 綁定事件
    var searchInput = container.querySelector('#expense-search-input');
    if (searchInput) {
      searchInput.addEventListener('input', function (e) {
        ctx.onFilterChange({ search: e.target.value });
      });
    }

    var visSelect = container.querySelector('#expense-visibility-filter');
    if (visSelect) {
      visSelect.addEventListener('change', function (e) {
        ctx.onFilterChange({ visibility: e.target.value });
      });
    }

    var payerSelect = container.querySelector('#expense-payer-filter');
    if (payerSelect) {
      payerSelect.addEventListener('change', function (e) {
        ctx.onFilterChange({ payerId: e.target.value });
      });
    }

    container.querySelectorAll('[data-filter-cat]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        ctx.onFilterChange({ category: btn.getAttribute('data-filter-cat') });
      });
    });

    var resetBtn = container.querySelector('[data-action="reset-filters"]');
    if (resetBtn) {
      resetBtn.addEventListener('click', function () {
        ctx.onFilterChange({ search: '', category: 'all', payerId: 'all', visibility: 'all' });
      });
    }

    container.querySelectorAll('[data-expense-id]').forEach(function (card) {
      card.addEventListener('click', function () {
        ctx.onEditExpense(card.getAttribute('data-expense-id'));
      });
    });
  }

  TabiNote.views = TabiNote.views || {};
  TabiNote.views.renderExpensesView = renderExpensesView;
})(typeof globalThis !== 'undefined' ? globalThis : window);
