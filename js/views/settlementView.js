(function (root) {
  'use strict';

  var TabiNote = (root.TabiNote = root.TabiNote || {});

  function renderSettlementView(container, ctx) {
    var state = ctx.state;
    var ui = TabiNote.ui;
    var esc = ui.escapeHtml;
    var cur = TabiNote.currency;
    var settleMod = TabiNote.settlement;
    var homeCur = state.trip.homeCurrency || 'TWD';
    var currencies = state.trip.currencies || {};
    var homeMeta = cur.getCurrencyMeta(currencies, homeCur);
    var homeDecimals = typeof homeMeta.decimals === 'number' ? homeMeta.decimals : 0;

    var dateStatus = settleMod.getTripDateStatus(state.trip);
    // 旅伴結算與 LINE 匯出明細一律排除「僅自己可見」的私密花費，避免外洩個人消費
    var publicExpenses = (state.expenses || []).filter(function (e) { return !e.isPrivate; });
    var balances = settleMod.calculateBalances(publicExpenses, state.members, homeCur, currencies);
    var transfers = settleMod.simplifyDebts(balances, homeDecimals);
    var catStats = TabiNote.views.buildCategoryTotals(state, publicExpenses);

    var memberMap = {};
    state.members.forEach(function (m) { memberMap[m.id] = m; });

    var fmt = function (v, opts) { return cur.formatMoney(v, homeCur, currencies, opts); };

    var settledCount = transfers.filter(function (t) {
      return Boolean(state.settledTransfers && state.settledTransfers[t.key]);
    }).length;

    var bannerHtml =
      '<section class="status-banner' + (dateStatus.canSettlePrompt ? ' ended' : '') + '">' +
        '<div>' +
          '<div style="font-weight:700;font-size:0.96rem;">' + esc(dateStatus.label) + '</div>' +
          '<div class="text-muted" style="font-size:0.8rem;margin-top:2px;">旅遊日期：' + esc(state.trip.startDate) + ' ~ ' + esc(state.trip.endDate) + ' · 結算本幣：' + esc(homeCur) + '</div>' +
        '</div>' +
        '<button type="button" class="btn btn-primary btn-sm" id="copy-settlement-btn">' +
          ui.icon('copy', 15) + ' 複製結算明細' +
        '</button>' +
      '</section>';

    var transferHtml = '';
    if (transfers.length === 0) {
      transferHtml =
        '<div style="padding:22px 10px;text-align:center;color:var(--text-secondary);">' +
          '收支已平衡，無需轉帳' +
        '</div>';
    } else {
      transferHtml =
        '<div class="transfer-list">' +
          transfers.map(function (t) {
            var fromM = memberMap[t.fromId];
            var toM = memberMap[t.toId];
            var isDone = Boolean(state.settledTransfers && state.settledTransfers[t.key]);
            return (
              '<div class="transfer-card' + (isDone ? ' settled' : '') + '">' +
                '<div class="transfer-flow">' +
                  ui.avatarHtml(fromM) +
                  '<strong style="font-size:0.94rem;">' + esc((fromM && fromM.name) || t.fromId) + '</strong>' +
                  '<span class="text-soft" style="display:inline-flex;align-items:center;gap:4px;font-size:0.8rem;">轉給 ' + ui.icon('arrowRight', 15) + '</span>' +
                  ui.avatarHtml(toM) +
                  '<strong style="font-size:0.94rem;">' + esc((toM && toM.name) || t.toId) + '</strong>' +
                '</div>' +
                '<div style="display:flex;align-items:center;gap:12px;">' +
                  '<span class="transfer-amount num">' + esc(fmt(t.amount)) + '</span>' +
                  '<button type="button" class="btn btn-sm ' + (isDone ? 'btn-soft' : 'btn-secondary') + '" data-toggle-transfer="' + esc(t.key) + '">' +
                    (isDone ? ui.icon('check', 14) + ' 已結清' : '標記已轉帳') +
                  '</button>' +
                '</div>' +
              '</div>'
            );
          }).join('') +
        '</div>';
    }

    var balanceRows = balances.map(function (b) {
      var netBadge = b.netHome > 0
        ? '<span class="badge badge-accent num">應收 ' + esc(fmt(b.netHome)) + '</span>'
        : (b.netHome < 0
          ? '<span class="badge badge-danger num">應付 ' + esc(fmt(Math.abs(b.netHome))) + '</span>'
          : '<span class="badge badge-neutral">已結平</span>');

      return (
        '<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 0;border-bottom:1px solid var(--border-light);flex-wrap:wrap;">' +
          '<div style="display:flex;align-items:center;gap:10px;">' +
            ui.avatarHtml(b.member, true) +
            '<div>' +
              '<div style="font-weight:700;font-size:0.94rem;">' + esc(b.member.name) + '</div>' +
              '<div class="text-soft num" style="font-size:0.78rem;">墊付 ' + esc(fmt(b.paidHome)) + ' · 實際花費 ' + esc(fmt(b.owedHome)) + '</div>' +
            '</div>' +
          '</div>' +
          netBadge +
        '</div>'
      );
    }).join('');

    container.innerHTML =
      '<div class="view-enter" style="display:flex;flex-direction:column;gap:18px;">' +
        bannerHtml +
        '<section class="card">' +
          '<div class="card-header">' +
            '<div>' +
              '<h2 class="card-title">' + ui.icon('scale', 18) + ' 轉帳建議</h2>' +
              '<p class="card-subtitle">共 ' + transfers.length + ' 筆（已完成 ' + settledCount + '/' + transfers.length + '）</p>' +
            '</div>' +
          '</div>' +
          transferHtml +
        '</section>' +
        '<section class="card">' +
          '<div class="card-header">' +
            '<div>' +
              '<h2 class="card-title">個人收支</h2>' +
            '</div>' +
          '</div>' +
          '<div>' + balanceRows + '</div>' +
        '</section>' +
      '</div>';

    container.querySelectorAll('[data-toggle-transfer]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        ctx.onToggleSettled(btn.getAttribute('data-toggle-transfer'));
      });
    });

    var copyBtn = container.querySelector('#copy-settlement-btn');
    if (copyBtn) {
      copyBtn.addEventListener('click', function () {
        var publicState = Object.assign({}, state, { expenses: publicExpenses });
        var text = settleMod.generateSettlementText(publicState, balances, transfers, catStats.items);
        ctx.onCopyText(text, '已複製結算明細，可直接貼到 LINE 群組！');
      });
    }
  }

  TabiNote.views = TabiNote.views || {};
  TabiNote.views.renderSettlementView = renderSettlementView;
})(typeof globalThis !== 'undefined' ? globalThis : window);
