(function (root) {
  'use strict';

  var TabiNote = (root.TabiNote = root.TabiNote || {});

  /**
   * 判斷是否為個人花費（含僅自己可見的私密花費，或個人自付不與他人分帳）
   */
  function isPersonalExpense(exp) {
    if (!exp) return false;
    if (exp.isPrivate || exp.splitType === 'personal') return true;
    if (exp.splitType === 'full_behalf') {
      var shareIds = Object.keys(exp.shares || {}).filter(function (k) { return Number(exp.shares[k]) > 0; });
      if (shareIds.length === 1 && shareIds[0] === exp.payerId) return true;
    }
    return false;
  }

  /**
   * 依花費範圍過濾（all | group | personal）
   */
  function filterExpensesByScope(expenses, scope) {
    var list = expenses || [];
    if (scope === 'group') {
      return list.filter(function (exp) { return !isPersonalExpense(exp); });
    }
    if (scope === 'personal') {
      return list.filter(function (exp) { return isPersonalExpense(exp); });
    }
    return list.slice();
  }

  /**
   * 依日期模式過濾消費明細（all | single | range）
   */
  function filterExpensesByDate(expenses, dateFilter) {
    var list = expenses || [];
    var f = dateFilter || { mode: 'all' };
    if (!f.mode || f.mode === 'all') {
      return list.slice();
    }
    if (f.mode === 'single') {
      if (!f.singleDate) return list.slice();
      return list.filter(function (exp) {
        return exp.date === f.singleDate;
      });
    }
    if (f.mode === 'range') {
      var start = f.startDate || '';
      var end = f.endDate || '';
      return list.filter(function (exp) {
        if (start && exp.date < start) return false;
        if (end && exp.date > end) return false;
        return true;
      });
    }
    return list.slice();
  }

  function buildCategoryTotals(state, customExpenses) {
    var cur = TabiNote.currency;
    var constants = TabiNote.constants;
    var homeCur = state.trip.homeCurrency || 'TWD';
    var currencies = state.trip.currencies || {};
    var sourceExpenses = customExpenses || state.expenses || [];

    var map = {};
    constants.CATEGORIES.forEach(function (c) {
      map[c.id] = {
        id: c.id,
        label: c.label,
        short: c.short,
        color: c.color,
        softBg: c.softBg,
        icon: c.icon,
        totalHome: 0,
        count: 0,
        percent: 0
      };
    });

    var grand = 0;
    sourceExpenses.forEach(function (exp) {
      var amt = cur.convertToHome(exp.amount, exp.exchangeRate, homeCur, currencies);
      grand += amt;
      var target = map[exp.category] || map.other;
      target.totalHome += amt;
      target.count += 1;
    });

    var list = Object.keys(map).map(function (k) {
      var item = map[k];
      item.percent = grand > 0 ? (item.totalHome / grand) * 100 : 0;
      return item;
    }).sort(function (a, b) {
      return b.totalHome - a.totalHome;
    });

    return { items: list, grandTotal: grand };
  }

  function buildDailyTotals(state, customExpenses) {
    var cur = TabiNote.currency;
    var homeCur = state.trip.homeCurrency || 'TWD';
    var currencies = state.trip.currencies || {};
    var sourceExpenses = customExpenses || state.expenses || [];
    var map = {};

    sourceExpenses.forEach(function (exp) {
      if (!map[exp.date]) {
        map[exp.date] = { date: exp.date, totalHome: 0, count: 0 };
      }
      map[exp.date].totalHome += cur.convertToHome(exp.amount, exp.exchangeRate, homeCur, currencies);
      map[exp.date].count += 1;
    });

    return Object.keys(map).sort().map(function (d) { return map[d]; });
  }

  function renderAnalyticsView(container, ctx) {
    var state = ctx.state;
    var isSolo = state.trip.mode === 'solo';
    var activeMemberId = ctx.activeMemberId || (state.members[0] && state.members[0].id) || null;
    var ui = TabiNote.ui;
    var esc = ui.escapeHtml;
    var cur = TabiNote.currency;
    var constants = TabiNote.constants;
    var homeCur = state.trip.homeCurrency || 'TWD';
    var currencies = state.trip.currencies || {};

    if (state.expenses.length === 0) {
      container.innerHTML =
        '<div class="empty-state view-enter">' +
          '<div class="empty-icon">' + ui.icon('pie', 26) + '</div>' +
          '<h2 style="font-size:1.05rem;">尚無消費資料</h2>' +
          '<div class="empty-actions">' +
            '<button type="button" class="btn btn-primary" data-action="open-add">' + ui.icon('plus', 16) + ' 記一筆</button>' +
            '<button type="button" class="btn btn-soft" data-action="load-sample">' + ui.icon('sparkles', 16) + ' 東京旅伴範例</button>' +
            '<button type="button" class="btn btn-secondary" data-action="load-solo-sample">' + ui.icon('sparkles', 16) + ' 京都獨旅範例</button>' +
          '</div>' +
        '</div>';
      container.querySelector('[data-action="open-add"]').addEventListener('click', ctx.onAddExpense);
      container.querySelector('[data-action="load-sample"]').addEventListener('click', ctx.onLoadSample);
      container.querySelector('[data-action="load-solo-sample"]').addEventListener('click', ctx.onLoadSoloSample);
      return;
    }

    var af = ctx.analyticsFilter || { mode: 'all', scope: 'all', singleDate: '', startDate: '', endDate: '', selectedCategory: null };
    var activeScope = isSolo ? 'all' : (af.scope || 'all');

    // 先依團體／個人分頁過濾，再整理可選日期與套用日期區間
    var scopedExpenses = filterExpensesByScope(state.expenses, activeScope);

    var allDateSet = {};
    scopedExpenses.forEach(function (e) { if (e.date) allDateSet[e.date] = true; });
    var availableDates = Object.keys(allDateSet).sort();

    var effectiveSingle = (af.singleDate && allDateSet[af.singleDate])
      ? af.singleDate
      : (af.singleDate || availableDates[0] || state.trip.startDate);
    var effectiveStart = af.startDate || state.trip.startDate || availableDates[0] || '';
    var effectiveEnd = af.endDate || state.trip.endDate || availableDates[availableDates.length - 1] || '';

    var filteredExpenses = filterExpensesByDate(scopedExpenses, {
      mode: af.mode,
      singleDate: effectiveSingle,
      startDate: effectiveStart,
      endDate: effectiveEnd
    });

    var rangeLabel = af.mode === 'single'
      ? ui.formatDateZh(effectiveSingle)
      : (af.mode === 'range'
        ? ((effectiveStart || '不限') + ' ~ ' + (effectiveEnd || '不限'))
        : '全部日期');

    var groupCount = filterExpensesByScope(state.expenses, 'group').length;
    var personalCount = filterExpensesByScope(state.expenses, 'personal').length;

    var scopeTabsHtml = !isSolo
      ? '<div class="segmented" style="grid-template-columns:repeat(3,minmax(0,1fr));">' +
          '<button type="button" class="seg-btn' + (activeScope === 'all' ? ' active' : '') + '" data-analytics-scope="all">全部花費 (' + state.expenses.length + ')</button>' +
          '<button type="button" class="seg-btn' + (activeScope === 'group' ? ' active' : '') + '" data-analytics-scope="group">團體花費 (' + groupCount + ')</button>' +
          '<button type="button" class="seg-btn' + (activeScope === 'personal' ? ' active' : '') + '" data-analytics-scope="personal">個人花費 (' + personalCount + ')</button>' +
        '</div>'
      : '';

    // 日期模式篩選卡片
    var datePickerDetailHtml = '';
    if (af.mode === 'single') {
      var dateChips = availableDates.map(function (d) {
        return '<button type="button" class="chip' + (d === effectiveSingle ? ' active' : '') + '" data-pick-single="' + esc(d) + '">' + esc(ui.formatDateZh(d)) + '</button>';
      }).join('');
      datePickerDetailHtml =
        '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">' +
          '<div class="chip-scroll" style="flex:1;">' + dateChips + '</div>' +
          '<input type="date" class="input num" id="analytics-single-date" style="width:auto;padding:6px 10px;font-size:0.82rem;" value="' + esc(effectiveSingle) + '" />' +
        '</div>';
    } else if (af.mode === 'range') {
      datePickerDetailHtml =
        '<div class="date-range-inputs">' +
          '<input type="date" class="input num" id="analytics-start-date" value="' + esc(effectiveStart) + '" aria-label="起始日期" />' +
          '<span class="text-muted">至</span>' +
          '<input type="date" class="input num" id="analytics-end-date" value="' + esc(effectiveEnd) + '" aria-label="結束日期" />' +
          '<button type="button" class="btn btn-soft btn-sm" id="analytics-reset-date">重設全部</button>' +
        '</div>';
    }

    var dateFilterCardHtml =
      '<section class="card card-compact date-filter-bar">' +
        scopeTabsHtml +
        '<div class="date-filter-top">' +
          '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">' +
            '<strong style="font-size:0.9rem;">日期範圍</strong>' +
            '<span class="badge badge-accent num">' + esc(rangeLabel) + ' · ' + filteredExpenses.length + ' 筆</span>' +
          '</div>' +
          '<div class="date-mode-pills">' +
            '<button type="button" class="date-mode-btn' + (af.mode === 'all' ? ' active' : '') + '" data-date-mode="all">全部日期</button>' +
            '<button type="button" class="date-mode-btn' + (af.mode === 'single' ? ' active' : '') + '" data-date-mode="single">單日檢視</button>' +
            '<button type="button" class="date-mode-btn' + (af.mode === 'range' ? ' active' : '') + '" data-date-mode="range">自訂區間</button>' +
          '</div>' +
        '</div>' +
        datePickerDetailHtml +
      '</section>';

    function bindDateFilterEvents() {
      container.querySelectorAll('[data-analytics-scope]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          ctx.onAnalyticsFilterChange({
            scope: btn.getAttribute('data-analytics-scope'),
            selectedCategory: null
          });
        });
      });

      container.querySelectorAll('[data-date-mode]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var nextMode = btn.getAttribute('data-date-mode');
          ctx.onAnalyticsFilterChange({
            mode: nextMode,
            singleDate: nextMode === 'single' ? effectiveSingle : af.singleDate,
            startDate: nextMode === 'range' ? effectiveStart : af.startDate,
            endDate: nextMode === 'range' ? effectiveEnd : af.endDate,
            selectedCategory: null
          });
        });
      });

      container.querySelectorAll('[data-pick-single]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          ctx.onAnalyticsFilterChange({ singleDate: btn.getAttribute('data-pick-single'), selectedCategory: null });
        });
      });

      var singleInp = container.querySelector('#analytics-single-date');
      if (singleInp) {
        singleInp.addEventListener('change', function (e) {
          ctx.onAnalyticsFilterChange({ singleDate: e.target.value, selectedCategory: null });
        });
      }

      var startInp = container.querySelector('#analytics-start-date');
      if (startInp) {
        startInp.addEventListener('change', function (e) {
          ctx.onAnalyticsFilterChange({ startDate: e.target.value, selectedCategory: null });
        });
      }

      var endInp = container.querySelector('#analytics-end-date');
      if (endInp) {
        endInp.addEventListener('change', function (e) {
          ctx.onAnalyticsFilterChange({ endDate: e.target.value, selectedCategory: null });
        });
      }

      var resetBtn = container.querySelector('#analytics-reset-date');
      if (resetBtn) {
        resetBtn.addEventListener('click', function () {
          ctx.onAnalyticsFilterChange({ mode: 'all', selectedCategory: null });
        });
      }
    }

    // 若所選條件內沒有消費紀錄
    if (filteredExpenses.length === 0) {
      var scopeText = activeScope === 'group' ? '團體花費' : (activeScope === 'personal' ? '個人花費' : '消費');
      container.innerHTML =
        '<div class="view-enter" style="display:flex;flex-direction:column;gap:16px;">' +
          dateFilterCardHtml +
          '<section class="card" style="text-align:center;padding:38px 20px;">' +
            '<p class="text-muted" style="font-size:0.94rem;">此篩選條件下尚無' + esc(scopeText) + '紀錄</p>' +
            '<button type="button" class="btn btn-soft btn-sm" style="margin-top:12px;" id="analytics-empty-reset">顯示全部花費</button>' +
          '</section>' +
        '</div>';
      bindDateFilterEvents();
      var erBtn = container.querySelector('#analytics-empty-reset');
      if (erBtn) {
        erBtn.addEventListener('click', function () {
          ctx.onAnalyticsFilterChange({ mode: 'all', scope: 'all', selectedCategory: null });
        });
      }
      return;
    }

    var catStats = buildCategoryTotals(state, filteredExpenses);
    var dailyItems = buildDailyTotals(state, filteredExpenses);
    var balances = TabiNote.settlement.calculateBalances(filteredExpenses, state.members, homeCur, currencies);
    var topCat = catStats.items[0];
    var peakDay = dailyItems.slice().sort(function (a, b) { return b.totalHome - a.totalHome; })[0];

    var memberMap = {};
    state.members.forEach(function (m) { memberMap[m.id] = m; });
    var pmMap = {};
    state.paymentMethods.forEach(function (pm) { pmMap[pm.id] = pm; });

    // 付款方式分布（包含資料庫 RLS 隱藏的旅伴私人信用卡，統一彙整為「旅伴信用卡」）
    var pmTotals = {};
    state.paymentMethods.forEach(function (pm) { pmTotals[pm.id] = { pm: pm, totalHome: 0, count: 0 }; });
    filteredExpenses.forEach(function (exp) {
      var amt = cur.convertToHome(exp.amount, exp.exchangeRate, homeCur, currencies);
      if (pmTotals[exp.paymentMethodId]) {
        pmTotals[exp.paymentMethodId].totalHome += amt;
        pmTotals[exp.paymentMethodId].count += 1;
      } else {
        if (!pmTotals.__other_card) {
          pmTotals.__other_card = {
            pm: { id: '__other_card', type: 'card', name: '旅伴信用卡', color: '#8F9591' },
            totalHome: 0,
            count: 0
          };
        }
        pmTotals.__other_card.totalHome += amt;
        pmTotals.__other_card.count += 1;
      }
    });
    var pmRows = Object.keys(pmTotals)
      .map(function (k) { return pmTotals[k]; })
      .filter(function (x) { return x.count > 0; })
      .sort(function (a, b) { return b.totalHome - a.totalHome; });

    var pmHtml = pmRows.map(function (row) {
      var pct = catStats.grandTotal > 0 ? Math.round((row.totalHome / catStats.grandTotal) * 100) : 0;
      var label = row.pm.name;
      if (!isSolo && row.pm.type === 'card' && row.pm.ownerId && row.pm.ownerId !== activeMemberId) {
        label = '旅伴信用卡';
      }
      return (
        '<div style="display:flex;flex-direction:column;gap:5px;padding:8px 0;border-bottom:1px solid var(--border-light);">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;font-size:0.88rem;">' +
            '<span style="font-weight:600;">' + esc(label) + ' <span class="text-soft" style="font-weight:400;">(' + row.count + '筆)</span></span>' +
            '<span class="num" style="font-weight:700;">' + esc(cur.formatMoney(row.totalHome, homeCur, currencies)) + ' · ' + pct + '%</span>' +
          '</div>' +
          '<div class="mini-track"><div class="mini-fill" style="width:' + pct + '%;background:' + esc(row.pm.color || 'var(--accent)') + ';"></div></div>' +
        '</div>'
      );
    }).join('');

    // 若使用者點選了圓餅圖中的某個類別，展開該類別逐筆消費明細
    var selectedCatId = af.selectedCategory;
    var selectedCatMeta = selectedCatId ? constants.getCategory(selectedCatId) : null;
    var catExpenses = selectedCatId
      ? filteredExpenses.filter(function (e) { return (e.category || 'other') === selectedCatId; })
          .sort(function (a, b) {
            var ah = cur.convertToHome(a.amount, a.exchangeRate, homeCur, currencies);
            var bh = cur.convertToHome(b.amount, b.exchangeRate, homeCur, currencies);
            if (b.date !== a.date) return b.date > a.date ? 1 : -1;
            return bh - ah;
          })
      : [];

    var drilldownHtml = '';
    if (selectedCatId && catExpenses.length > 0) {
      var catSumHome = catExpenses.reduce(function (acc, e) {
        return acc + cur.convertToHome(e.amount, e.exchangeRate, homeCur, currencies);
      }, 0);

      var drillRows = catExpenses.map(function (exp) {
        var homeAmt = cur.convertToHome(exp.amount, exp.exchangeRate, homeCur, currencies);
        var isForeign = exp.currency !== homeCur;
        var payer = memberMap[exp.payerId];
        var pm = pmMap[exp.paymentMethodId];
        var pmName = (pm && pm.name) || '信用卡';
        if (!isSolo && (!pm || (pm.type === 'card' && exp.payerId !== activeMemberId))) {
          pmName = '信用卡';
        }

        var personalBadge = '';
        if (!isSolo) {
          if (exp.isPrivate) {
            personalBadge = ' <span class="badge badge-accent" style="font-size:0.68rem;padding:1px 7px;">個人私密</span>';
          } else if (isPersonalExpense(exp)) {
            personalBadge = ' <span class="badge badge-neutral" style="font-size:0.68rem;padding:1px 7px;">個人花費</span>';
          }
        }

        return (
          '<button type="button" class="drilldown-item' + (exp.isPrivate ? ' is-private' : '') + '" data-drill-expense="' + esc(exp.id) + '">' +
            '<div style="min-width:0;display:flex;flex-direction:column;gap:3px;">' +
              '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">' +
                '<span style="font-weight:600;font-size:0.9rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + esc(exp.title) + '</span>' +
                personalBadge +
              '</div>' +
              '<div class="text-soft" style="font-size:0.76rem;">' +
                esc(ui.formatDateZh(exp.date)) +
                (!isSolo && payer ? ' · ' + esc(payer.name) + ' 付' : '') +
                ' · ' + esc(pmName) +
                (exp.receiptPhoto ? ' · 收據' : '') +
              '</div>' +
            '</div>' +
            '<div style="text-align:right;flex-shrink:0;">' +
              '<div class="num" style="font-weight:700;font-size:0.92rem;">' + esc(cur.formatMoney(exp.amount, exp.currency, currencies)) + '</div>' +
              (isForeign ? '<div class="text-soft num" style="font-size:0.74rem;">≈ ' + esc(cur.formatMoney(homeAmt, homeCur, currencies)) + '</div>' : '') +
            '</div>' +
          '</button>'
        );
      }).join('');

      drilldownHtml =
        '<div class="category-drilldown">' +
          '<div class="drilldown-header">' +
            '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">' +
              '<span class="legend-swatch" style="background:' + esc(selectedCatMeta.color) + ';"></span>' +
              '<strong style="font-size:0.92rem;">' + esc(selectedCatMeta.label) + '（' + catExpenses.length + ' 筆）</strong>' +
              '<span class="badge badge-neutral num">小計 ' + esc(cur.formatMoney(catSumHome, homeCur, currencies)) + '</span>' +
            '</div>' +
            '<button type="button" class="btn btn-ghost btn-sm" id="collapse-drilldown-btn">收合明細</button>' +
          '</div>' +
          '<div class="drilldown-list">' + drillRows + '</div>' +
        '</div>';
    }

    container.innerHTML =
      '<div class="view-enter" style="display:flex;flex-direction:column;gap:18px;">' +
        dateFilterCardHtml +
        '<section class="kpi-grid">' +
          '<div class="kpi-card">' +
            '<span class="kpi-label">區間總支出</span>' +
            '<span class="kpi-value num">' + esc(cur.formatMoney(catStats.grandTotal, homeCur, currencies)) + '</span>' +
            '<span class="kpi-sub">' + filteredExpenses.length + ' 筆 · 本幣 ' + esc(homeCur) + '</span>' +
          '</div>' +
          '<div class="kpi-card">' +
            '<span class="kpi-label">最大支出類別</span>' +
            '<span class="kpi-value" style="font-size:1.1rem;">' + esc(topCat ? topCat.label : '-') + '</span>' +
            '<span class="kpi-sub num">' + (topCat ? esc(cur.formatMoney(topCat.totalHome, homeCur, currencies)) + ' (' + topCat.percent.toFixed(1) + '%)' : '') + '</span>' +
          '</div>' +
          '<div class="kpi-card">' +
            '<span class="kpi-label">最高消費日</span>' +
            '<span class="kpi-value num" style="font-size:1.1rem;">' + esc(peakDay ? ui.formatDateZh(peakDay.date) : '-') + '</span>' +
            '<span class="kpi-sub num">' + (peakDay ? esc(cur.formatMoney(peakDay.totalHome, homeCur, currencies)) : '') + '</span>' +
          '</div>' +
          '<div class="kpi-card">' +
            '<span class="kpi-label">平均每日花費</span>' +
            '<span class="kpi-value num">' + esc(cur.formatMoney(Math.round(catStats.grandTotal / Math.max(1, dailyItems.length)), homeCur, currencies)) + '</span>' +
            '<span class="kpi-sub">共 ' + dailyItems.length + ' 天</span>' +
          '</div>' +
        '</section>' +

        '<section class="card">' +
          '<div class="card-header">' +
            '<div>' +
              '<h2 class="card-title">' + ui.icon('pie', 18) + ' 消費類別</h2>' +
            '</div>' +
          '</div>' +
          '<div id="analytics-donut-host"></div>' +
          drilldownHtml +
        '</section>' +

        '<div class="two-col-grid">' +
          '<section class="card">' +
            '<div class="card-header">' +
              '<div>' +
                '<h2 class="card-title">每日消費</h2>' +
              '</div>' +
            '</div>' +
            '<div id="analytics-daily-host"></div>' +
          '</section>' +

          '<section class="card">' +
            '<div class="card-header">' +
              '<div>' +
                '<h2 class="card-title">付款方式</h2>' +
              '</div>' +
            '</div>' +
            '<div>' + pmHtml + '</div>' +
          '</section>' +
        '</div>' +

        (!isSolo && activeScope !== 'personal'
          ? '<section class="card">' +
              '<div class="card-header">' +
                '<div>' +
                  '<h2 class="card-title">墊付 vs. 實際花費</h2>' +
                '</div>' +
              '</div>' +
              '<div id="analytics-member-host"></div>' +
            '</section>'
          : '') +
      '</div>';

    bindDateFilterEvents();

    var fmt = function (v) { return cur.formatMoney(v, homeCur, currencies); };
    var fmtShort = function (v) {
      if (v >= 10000) return (v / 1000).toFixed(1) + 'k';
      return cur.formatNumber(v, 0);
    };

    TabiNote.charts.renderDonutChart(
      container.querySelector('#analytics-donut-host'),
      catStats.items,
      {
        totalFormatted: fmt(catStats.grandTotal),
        formatMoney: fmt,
        selectedId: selectedCatId,
        onSelect: function (nextCatId) {
          ctx.onAnalyticsFilterChange({ selectedCategory: nextCatId });
        }
      }
    );
    TabiNote.charts.renderDailyBarChart(
      container.querySelector('#analytics-daily-host'),
      dailyItems,
      { formatShort: fmtShort }
    );
    var memberHost = container.querySelector('#analytics-member-host');
    if (memberHost) {
      TabiNote.charts.renderMemberComparisonChart(
        memberHost,
        balances,
        { formatMoney: fmt }
      );
    }

    var collapseBtn = container.querySelector('#collapse-drilldown-btn');
    if (collapseBtn) {
      collapseBtn.addEventListener('click', function () {
        ctx.onAnalyticsFilterChange({ selectedCategory: null });
      });
    }

    container.querySelectorAll('[data-drill-expense]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (typeof ctx.onEditExpense === 'function') {
          ctx.onEditExpense(btn.getAttribute('data-drill-expense'));
        }
      });
    });
  }

  TabiNote.views = TabiNote.views || {};
  TabiNote.views.isPersonalExpense = isPersonalExpense;
  TabiNote.views.filterExpensesByScope = filterExpensesByScope;
  TabiNote.views.filterExpensesByDate = filterExpensesByDate;
  TabiNote.views.buildCategoryTotals = buildCategoryTotals;
  TabiNote.views.renderAnalyticsView = renderAnalyticsView;
})(typeof globalThis !== 'undefined' ? globalThis : window);
