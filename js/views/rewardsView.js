(function (root) {
  'use strict';

  var TabiNote = (root.TabiNote = root.TabiNote || {});

  function renderRewardsView(container, ctx) {
    var state = ctx.state;
    var isSolo = state.trip.mode === 'solo';
    var activeMemberId = ctx.activeMemberId || (state.members[0] && state.members[0].id) || null;
    var activeMember = state.members.find(function (m) { return m.id === activeMemberId; }) || state.members[0];
    var viewerName = (activeMember && activeMember.name) || '我';

    var ui = TabiNote.ui;
    var esc = ui.escapeHtml;
    var cur = TabiNote.currency;
    var constants = TabiNote.constants;
    var homeCur = state.trip.homeCurrency || 'TWD';
    var currencies = state.trip.currencies || {};

    // 僅顯示並統計目前登入帳號／操作身分（刷卡人本人）的信用卡與回饋
    var authUser = TabiNote.storage ? TabiNote.storage.getAuthUser() : null;
    var summary = TabiNote.rewards.calculateCardSummaries(
      state.expenses,
      state.paymentMethods,
      homeCur,
      currencies,
      { viewerMemberId: isSolo ? null : activeMemberId, viewerUserId: authUser ? authUser.id : null }
    );

    var fmt = function (v, opts) {
      return cur.formatMoney(v, homeCur, currencies, Object.assign({ decimals: 0 }, opts || {}));
    };

    var privacyBannerHtml = !isSolo
      ? '<section class="status-banner" style="padding:10px 14px;">' +
          '<div style="display:flex;align-items:center;gap:10px;">' +
            ui.avatarHtml(activeMember) +
            '<div style="font-weight:700;font-size:0.88rem;">' + esc(viewerName) + ' 的信用卡回饋 · 僅本人可見</div>' +
          '</div>' +
        '</section>'
      : '';

    var kpiHtml =
      '<section class="kpi-grid">' +
        '<div class="kpi-card">' +
          '<span class="kpi-label">' + (isSolo ? '信用卡總刷卡額' : '我的刷卡總額') + '</span>' +
          '<span class="kpi-value num">' + esc(fmt(summary.totals.totalSpendHome)) + '</span>' +
          '<span class="kpi-sub">共 ' + summary.cards.length + ' 張卡</span>' +
        '</div>' +
        '<div class="kpi-card">' +
          '<span class="kpi-label">預估回饋</span>' +
          '<span class="kpi-value num text-positive">' + esc(fmt(summary.totals.totalActualReward, { showSign: true })) + '</span>' +
          '<span class="kpi-sub">含上限計算</span>' +
        '</div>' +
        '<div class="kpi-card">' +
          '<span class="kpi-label">海外手續費</span>' +
          '<span class="kpi-value num text-danger">-' + esc(fmt(summary.totals.totalFxFee)) + '</span>' +
          '<span class="kpi-sub">依各卡費率計算</span>' +
        '</div>' +
        '<div class="kpi-card">' +
          '<span class="kpi-label">實際淨回饋</span>' +
          '<span class="kpi-value num ' + (summary.totals.totalNetReward >= 0 ? 'text-positive' : 'text-danger') + '">' +
            esc(fmt(summary.totals.totalNetReward, { showSign: true })) +
          '</span>' +
          '<span class="kpi-sub">' + (isSolo ? '回饋減手續費' : '僅本人可見') + '</span>' +
        '</div>' +
      '</section>';

    if (summary.cards.length === 0) {
      container.innerHTML =
        '<div class="view-enter" style="display:flex;flex-direction:column;gap:18px;">' +
          privacyBannerHtml +
          kpiHtml +
          '<div class="empty-state">' +
            '<div class="empty-icon">' + ui.icon('card', 26) + '</div>' +
            '<h2 style="font-size:1.05rem;">' + (isSolo ? '尚未新增信用卡' : (esc(viewerName) + ' 尚未設定信用卡')) + '</h2>' +
            '<button type="button" class="btn btn-primary" data-action="open-card-settings">新增信用卡</button>' +
          '</div>' +
        '</div>';
      container.querySelector('[data-action="open-card-settings"]').addEventListener('click', function () {
        ctx.onOpenSettings('cards');
      });
      return;
    }

    var cardsHtml = summary.cards.map(function (item) {
      var card = item.card;
      var capBlock = '';
      if (item.rewardCap === null) {
        capBlock =
          '<div style="display:flex;align-items:center;justify-content:space-between;font-size:0.82rem;">' +
            '<span class="text-muted">回饋上限</span>' +
            '<span class="badge badge-accent">無上限</span>' +
          '</div>';
      } else {
        var barClass = item.capStatus === 'reached' ? 'reached' : (item.capStatus === 'warning' ? 'warning' : '');
        var statusTag = item.capStatus === 'reached'
          ? '<span class="badge badge-danger">已達上限 · 建議換卡刷</span>'
          : (item.capStatus === 'warning'
            ? '<span class="badge badge-warning">快刷滿 · 剩 ' + esc(fmt(item.remainingCap)) + '</span>'
            : '<span class="badge badge-accent">剩餘空間 ' + esc(fmt(item.remainingCap)) + '</span>');

        capBlock =
          '<div style="display:flex;flex-direction:column;gap:6px;">' +
            '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:0.82rem;">' +
              '<span class="text-muted">回饋上限進度：<strong class="num" style="color:var(--text-primary);">' +
                esc(fmt(item.actualReward)) + ' / ' + esc(fmt(item.rewardCap)) + ' (' + Math.round(item.capPercent) + '%)' +
              '</strong></span>' +
              statusTag +
            '</div>' +
            '<div class="progress-track"><div class="progress-fill ' + barClass + '" style="width:' + item.capPercent + '%;"></div></div>' +
            (item.cappedOutAmount > 0
              ? '<div class="text-danger" style="font-size:0.76rem;">超額 ' + esc(fmt(item.cappedOutAmount)) + ' 未計入</div>'
              : '') +
          '</div>';
      }

      var bonusTags = (card.bonusRules || []).map(function (r) {
        var catText = r.category && r.category !== 'all' ? constants.getCategory(r.category).short : '全類別';
        var curText = r.currency && r.currency !== 'all' ? r.currency : '全幣別';
        var capHint = (r.rewardCap !== null && r.rewardCap !== undefined && r.rewardCap !== '')
          ? (' · 上限 ' + fmt(Number(r.rewardCap)))
          : '';
        return '<span class="badge badge-info">+' + esc(r.extraRate) + '% ' + esc(r.label || (curText + '・' + catText)) + esc(capHint) + '</span>';
      }).join('');

      var cappedRuleSummaries = (item.bonusRuleSummaries || []).filter(function (br) {
        return br.rewardCap !== null;
      });
      var bonusCapsBlock = cappedRuleSummaries.length > 0
        ? '<div style="display:flex;flex-direction:column;gap:8px;">' +
            cappedRuleSummaries.map(function (br) {
              var bBarClass = br.capStatus === 'reached' ? 'reached' : (br.capStatus === 'warning' ? 'warning' : '');
              var bTag = br.capStatus === 'reached'
                ? '<span class="badge badge-danger">已達上限</span>'
                : (br.capStatus === 'warning'
                  ? '<span class="badge badge-warning">剩 ' + esc(fmt(br.remainingCap)) + '</span>'
                  : '<span class="badge badge-neutral">剩 ' + esc(fmt(br.remainingCap)) + '</span>');
              return (
                '<div class="bonus-cap-item">' +
                  '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:0.78rem;">' +
                    '<span class="text-muted">加碼「' + esc(br.label) + '」上限：<strong class="num" style="color:var(--text-primary);">' +
                      esc(fmt(br.actualReward)) + ' / ' + esc(fmt(br.rewardCap)) + ' (' + Math.round(br.capPercent || 0) + '%)' +
                    '</strong></span>' +
                    bTag +
                  '</div>' +
                  '<div class="progress-track"><div class="progress-fill ' + bBarClass + '" style="width:' + (br.capPercent || 0) + '%;"></div></div>' +
                  (br.cappedOutAmount > 0
                    ? '<div class="text-danger" style="font-size:0.72rem;">此加碼已超額 ' + esc(fmt(br.cappedOutAmount)) + ' 未計入</div>'
                    : '') +
                '</div>'
              );
            }).join('') +
          '</div>'
        : '';

      var txRows = item.transactions.length === 0
        ? '<p class="text-soft" style="font-size:0.83rem;padding:8px 0;">這張卡目前還沒有刷卡消費紀錄。</p>'
        : item.transactions.slice().reverse().map(function (tx) {
          var exp = tx.expense;
          var rw = tx.reward;
          var ruleText = rw.matchedRules.length > 0
            ? '（含 ' + rw.matchedRules.map(function (m) { return m.label + ' +' + m.extraRate + '%'; }).join('、') + '）'
            : '';

          return (
            '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 0;border-top:1px solid var(--border-light);font-size:0.84rem;">' +
              '<div style="min-width:0;">' +
                '<div style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + esc(exp.title) + '</div>' +
                '<div class="text-soft" style="font-size:0.75rem;">' +
                  esc(exp.date) + ' · ' + esc(cur.formatMoney(exp.amount, exp.currency, currencies)) +
                  ' · 適用 ' + rw.totalRate + '%' + esc(ruleText) +
                  (rw.isCapped ? ' · <span class="text-danger">受上限封頂</span>' : '') +
                '</div>' +
              '</div>' +
              '<div style="text-align:right;flex-shrink:0;">' +
                '<div class="num ' + (rw.netReward >= 0 ? 'text-positive' : 'text-danger') + '" style="font-weight:700;">' +
                  '淨 ' + esc(fmt(rw.netReward, { showSign: true })) +
                '</div>' +
                '<div class="text-soft num" style="font-size:0.73rem;">回饋 ' + esc(fmt(rw.actualReward)) + (rw.fxFee > 0 ? ' / 費 -' + esc(fmt(rw.fxFee)) : '') + '</div>' +
              '</div>' +
            '</div>'
          );
        }).join('');

      return (
        '<section class="card" style="display:flex;flex-direction:column;gap:14px;">' +
          '<div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap;">' +
            '<div style="display:flex;align-items:center;gap:11px;">' +
              '<div class="cat-icon-box" style="background:' + esc(card.color || '#5C7C6B') + ';color:#fff;">' + ui.icon('card', 20) + '</div>' +
              '<div>' +
                '<h3 style="font-size:1rem;font-weight:700;">' + esc(card.name) + '</h3>' +
                '<div class="text-muted" style="font-size:0.78rem;">國內 ' + card.domesticRate + '% · 海外 ' + card.overseasRate + '% · 海外手續費 ' + card.fxFeeRate + '%</div>' +
              '</div>' +
            '</div>' +
            '<div style="text-align:right;">' +
              '<div class="num ' + (item.netReward >= 0 ? 'text-positive' : 'text-danger') + '" style="font-size:1.1rem;font-weight:700;">淨回饋 ' + esc(fmt(item.netReward, { showSign: true })) + '</div>' +
              '<div class="text-soft num" style="font-size:0.76rem;">累積刷卡 ' + esc(fmt(item.totalSpendHome)) + ' (' + item.transactions.length + ' 筆)</div>' +
            '</div>' +
          '</div>' +
          (bonusTags ? '<div style="display:flex;gap:6px;flex-wrap:wrap;">' + bonusTags + '</div>' : '') +
          capBlock +
          bonusCapsBlock +
          '<div>' + txRows + '</div>' +
        '</section>'
      );
    }).join('');

    container.innerHTML =
      '<div class="view-enter" style="display:flex;flex-direction:column;gap:18px;">' +
        privacyBannerHtml +
        kpiHtml +
        '<div style="display:flex;justify-content:flex-end;">' +
          '<button type="button" class="btn btn-soft btn-sm" data-action="open-card-settings">' + ui.icon('settings', 15) + ' 管理信用卡</button>' +
        '</div>' +
        cardsHtml +
      '</div>';

    container.querySelector('[data-action="open-card-settings"]').addEventListener('click', function () {
      ctx.onOpenSettings('cards');
    });
  }

  TabiNote.views = TabiNote.views || {};
  TabiNote.views.renderRewardsView = renderRewardsView;
})(typeof globalThis !== 'undefined' ? globalThis : window);
