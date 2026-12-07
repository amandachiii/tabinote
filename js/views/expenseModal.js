(function (root) {
  'use strict';

  var TabiNote = (root.TabiNote = root.TabiNote || {});

  function todayOrTripDate(trip) {
    var now = new Date();
    var iso = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
    if (trip && trip.startDate && trip.endDate) {
      if (iso >= trip.startDate && iso <= trip.endDate) return iso;
      return trip.endDate;
    }
    return iso;
  }

  function openExpenseModal(backdrop, panel, ctx) {
    var state = ctx.state;
    var isSolo = state.trip.mode === 'solo';
    var existing = ctx.expense || null;
    var ui = TabiNote.ui;
    var esc = ui.escapeHtml;
    var cur = TabiNote.currency;
    var constants = TabiNote.constants;
    var settleMod = TabiNote.settlement;
    var homeCur = state.trip.homeCurrency || 'TWD';
    var currencies = state.trip.currencies || {};
    var allMemberIds = state.members.map(function (m) { return m.id; });
    var activeMemberId = ctx.activeMemberId || allMemberIds[0] || '';

    // 計算各張信用卡目前（扣除正在編輯此筆）已使用的回饋額度（僅限本人）
    var authUser = TabiNote.storage ? TabiNote.storage.getAuthUser() : null;
    var viewerUserId = authUser ? authUser.id : null;
    var otherExpenses = existing
      ? state.expenses.filter(function (e) { return e.id !== existing.id; })
      : state.expenses;
    var priorCardSummaries = TabiNote.rewards.calculateCardSummaries(
      otherExpenses,
      state.paymentMethods,
      homeCur,
      currencies,
      { viewerMemberId: isSolo ? null : activeMemberId, viewerUserId: viewerUserId }
    );
    var usedRewardByCard = {};
    var usedRuleRewardByCard = {};
    priorCardSummaries.cards.forEach(function (c) {
      usedRewardByCard[c.card.id] = c.actualReward;
      usedRuleRewardByCard[c.card.id] = c.ruleUsage || {};
    });

    var defaultPayer = existing
      ? existing.payerId
      : (isSolo ? (allMemberIds[0] || '') : activeMemberId);

    function getVisiblePaymentMethodsForPayer(payerId) {
      return state.paymentMethods.filter(function (pm) {
        if (pm.type !== 'card') return true;
        if (isSolo) return true;
        // 編輯既有紀錄時保留原本選的那張卡
        if (existing && pm.id === existing.paymentMethodId && payerId === existing.payerId) return true;
        // 已登入 Google 且目前付款人為本人：一律顯示綁定於自己帳號的所有信用卡
        if (viewerUserId && payerId === activeMemberId && pm.ownerUserId === viewerUserId) return true;
        return !pm.ownerId || pm.ownerId === payerId;
      });
    }

    var defaultCurrency = existing
      ? existing.currency
      : (state.expenses.length > 0 ? state.expenses[state.expenses.length - 1].currency : (currencies.JPY ? 'JPY' : homeCur));
    var visibleDefaultPMs = getVisiblePaymentMethodsForPayer(defaultPayer);
    var defaultPm = existing
      ? existing.paymentMethodId
      : (visibleDefaultPMs[0] ? visibleDefaultPMs[0].id : (state.paymentMethods[0] ? state.paymentMethods[0].id : ''));
    var pmObj = state.paymentMethods.find(function (p) { return p.id === defaultPm; }) || state.paymentMethods[0];
    var defaultRate = existing
      ? existing.exchangeRate
      : cur.getDefaultRate(currencies, defaultCurrency, pmObj ? pmObj.type : 'cash', homeCur);

    var initialSelectedIds = allMemberIds.slice();
    var initialBehalfId = allMemberIds.find(function (id) { return id !== defaultPayer; }) || allMemberIds[0] || '';
    var initialCustomShares = {};

    if (existing && existing.shares) {
      var sKeys = Object.keys(existing.shares).filter(function (k) { return Number(existing.shares[k]) > 0; });
      if (existing.splitType === 'equal_selected' && sKeys.length > 0) {
        initialSelectedIds = sKeys;
      } else if (existing.splitType === 'full_behalf' && sKeys.length > 0) {
        initialBehalfId = sKeys[0];
      } else if (existing.splitType === 'custom') {
        initialCustomShares = Object.assign({}, existing.shares);
      }
    }

    var initialSplitType = 'personal';
    if (existing) {
      var existKeys = Object.keys(existing.shares || {}).filter(function (k) { return Number(existing.shares[k]) > 0; });
      if (existing.splitType === 'personal' || (existing.splitType === 'full_behalf' && existKeys.length === 1 && existKeys[0] === existing.payerId)) {
        initialSplitType = 'personal';
      } else {
        initialSplitType = existing.splitType || 'equal_all';
      }
    }

    var draft = {
      title: existing ? existing.title : '',
      amount: existing ? String(existing.amount) : '',
      currency: defaultCurrency,
      exchangeRate: String(defaultRate),
      rateManuallyEdited: Boolean(existing),
      category: existing ? existing.category : 'food',
      categoryManuallyChosen: Boolean(existing && !existing.autoCategorized),
      autoMatchedKeyword: null,
      date: existing ? existing.date : todayOrTripDate(state.trip),
      payerId: defaultPayer,
      paymentMethodId: defaultPm,
      splitType: isSolo ? 'personal' : initialSplitType,
      isPrivate: existing ? Boolean(existing.isPrivate) : true,
      selectedIds: initialSelectedIds,
      behalfMemberId: initialBehalfId,
      customShares: initialCustomShares,
      note: existing ? (existing.note || '') : '',
      receiptPhoto: existing ? (existing.receiptPhoto || null) : null,
      receiptTranslation: existing && existing.receiptTranslation
        ? JSON.parse(JSON.stringify(existing.receiptTranslation))
        : null,
      receiptBusyText: '',
      receiptErrorText: '',
      showInlineKeyBox: false,
      receiptSplitEnabled: false,
      receiptUnassignedRule: 'ignore',
      receiptDiffMode: 'proportional'
    };

    function getPm(id) {
      return state.paymentMethods.find(function (p) { return p.id === id; }) || null;
    }

    function buildPmOptionsHtml() {
      var list = getVisiblePaymentMethodsForPayer(draft.payerId);
      var showRates = isSolo || draft.payerId === activeMemberId;
      return list.map(function (pm) {
        var label = pm.name;
        if (pm.type === 'card') {
          label = showRates ? (pm.name + ' (海外 ' + pm.overseasRate + '%)') : '信用卡';
        }
        return '<option value="' + esc(pm.id) + '"' + (draft.paymentMethodId === pm.id ? ' selected' : '') + '>' + esc(label) + '</option>';
      }).join('');
    }

    function renderStaticShell() {
      var curOptions = Object.keys(currencies).map(function (code) {
        var c = currencies[code];
        return '<option value="' + esc(code) + '"' + (draft.currency === code ? ' selected' : '') + '>' + esc(code) + ' ' + esc(c.symbol) + '</option>';
      }).join('');

      var payerOptions = state.members.map(function (m) {
        return '<option value="' + esc(m.id) + '"' + (draft.payerId === m.id ? ' selected' : '') + '>' + esc(m.name) + '</option>';
      }).join('');

      var catButtons = constants.CATEGORIES.map(function (c) {
        return (
          '<button type="button" class="cat-option' + (draft.category === c.id ? ' selected' : '') + '" data-cat-btn="' + esc(c.id) + '">' +
            '<span style="color:' + esc(c.color) + ';display:inline-flex;">' + ui.icon(c.icon, 16) + '</span>' +
            '<span>' + esc(c.short) + '</span>' +
          '</button>'
        );
      }).join('');

      var dateAndPayerBlock = isSolo
        ? '<div class="form-row">' +
            '<div class="form-group">' +
              '<label class="form-label" for="exp-date">消費日期</label>' +
              '<input type="date" class="input num" id="exp-date" value="' + esc(draft.date) + '" required />' +
            '</div>' +
            '<div class="form-group">' +
              '<label class="form-label" for="exp-pm">付款方式</label>' +
              '<select class="select" id="exp-pm">' + buildPmOptionsHtml() + '</select>' +
            '</div>' +
          '</div>' +
          '<div id="exp-reward-preview"></div>'
        : '<div class="form-row">' +
            '<div class="form-group">' +
              '<label class="form-label" for="exp-date">消費日期</label>' +
              '<input type="date" class="input num" id="exp-date" value="' + esc(draft.date) + '" required />' +
            '</div>' +
            '<div class="form-group">' +
              '<label class="form-label" for="exp-payer">誰先付款</label>' +
              '<select class="select" id="exp-payer">' + payerOptions + '</select>' +
            '</div>' +
          '</div>' +
          '<div class="form-group">' +
            '<label class="form-label" for="exp-pm">付款方式</label>' +
            '<select class="select" id="exp-pm">' + buildPmOptionsHtml() + '</select>' +
            '<div id="exp-reward-preview"></div>' +
          '</div>';

      var splitSectionBlock = !isSolo
        ? '<div class="form-group">' +
            '<span class="form-label">分帳 / 代墊方式</span>' +
            '<div class="segmented segmented-5" id="exp-split-tabs">' +
              '<button type="button" class="seg-btn" data-split="personal">個人自付</button>' +
              '<button type="button" class="seg-btn" data-split="equal_all">全員平分</button>' +
              '<button type="button" class="seg-btn" data-split="equal_selected">指定平分</button>' +
              '<button type="button" class="seg-btn" data-split="full_behalf">單人代墊</button>' +
              '<button type="button" class="seg-btn" data-split="custom">自訂金額</button>' +
            '</div>' +
            '<div class="split-panel" id="exp-split-panel"></div>' +
          '</div>'
        : '';

      panel.innerHTML =
        '<div class="modal-header">' +
          '<h2 class="modal-title" id="expense-modal-title">' + (existing ? '編輯消費' : '新增消費') + '</h2>' +
          '<button type="button" class="icon-btn" data-close-modal aria-label="關閉">' + ui.icon('close', 18) + '</button>' +
        '</div>' +
        '<form class="modal-body" id="expense-form">' +
          '<div class="form-group">' +
            '<label class="form-label"><span>金額</span><span id="form-home-preview" class="num text-muted"></span></label>' +
            '<div class="amount-currency-row">' +
              '<select class="select" id="exp-currency">' + curOptions + '</select>' +
              '<input type="number" step="any" min="0" inputmode="decimal" class="input input-amount num" id="exp-amount" placeholder="0" value="' + esc(draft.amount) + '" required />' +
            '</div>' +
            '<div class="rate-helper" id="exp-rate-box">' +
              '<span id="exp-rate-hint"></span>' +
              '<div style="display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap;">' +
                '<button type="button" class="btn btn-soft btn-sm" id="exp-fetch-rate-btn" style="padding:4px 9px;font-size:0.76rem;">' + ui.icon('refresh', 13) + ' 即時匯率</button>' +
                '<label style="display:inline-flex;align-items:center;gap:6px;">' +
                  '<span>匯率</span>' +
                  '<input type="number" step="0.00001" min="0.00001" class="rate-inline-input num" id="exp-rate" value="' + esc(draft.exchangeRate) + '" />' +
                '</label>' +
              '</div>' +
            '</div>' +
          '</div>' +

          '<div class="form-group">' +
            '<label class="form-label" for="exp-title">' +
              '<span>消費品項</span>' +
              '<span id="auto-cat-badge" class="badge badge-accent" style="display:none;">自動分類</span>' +
            '</label>' +
            '<input type="text" class="input" id="exp-title" placeholder="輸入品項名稱" value="' + esc(draft.title) + '" required />' +
          '</div>' +

          '<div class="form-group">' +
            '<span class="form-label">消費類別</span>' +
            '<div class="category-grid" id="exp-cat-grid">' + catButtons + '</div>' +
          '</div>' +

          dateAndPayerBlock +
          splitSectionBlock +

          '<div class="form-group">' +
            '<span class="form-label"><span>收據照片</span></span>' +
            '<input type="file" id="exp-receipt-input" accept="image/*" style="display:none;" />' +
            '<div class="receipt-box" id="exp-receipt-box"></div>' +
          '</div>' +

          '<div class="form-group">' +
            '<label class="form-label" for="exp-note">備註</label>' +
            '<input type="text" class="input" id="exp-note" placeholder="補充說明" value="' + esc(draft.note) + '" />' +
          '</div>' +
        '</form>' +
        '<div class="modal-footer">' +
          (existing ? '<button type="button" class="btn btn-danger-soft" id="exp-delete-btn" style="margin-right:auto;">' + ui.icon('trash', 15) + ' 刪除</button>' : '') +
          '<button type="button" class="btn btn-secondary" data-close-modal>取消</button>' +
          '<button type="submit" form="expense-form" class="btn btn-primary" id="exp-submit-btn">' + (existing ? '儲存變更' : '儲存消費') + '</button>' +
        '</div>';
    }

    function updateRateAndHomePreview() {
      var rateBox = panel.querySelector('#exp-rate-box');
      var rateHint = panel.querySelector('#exp-rate-hint');
      var rateInput = panel.querySelector('#exp-rate');
      var homePreview = panel.querySelector('#form-home-preview');

      var isForeign = draft.currency !== homeCur;
      rateBox.style.display = isForeign ? 'flex' : 'none';

      var pm = getPm(draft.paymentMethodId);
      if (isForeign) {
        rateHint.textContent = '1 ' + draft.currency + ' = ' + draft.exchangeRate + ' ' + homeCur;
      }

      var amt = Number(draft.amount || 0);
      var rate = isForeign ? Number(draft.exchangeRate || 1) : 1;
      if (amt > 0 && isForeign) {
        var homeVal = cur.convertToHome(amt, rate, homeCur, currencies);
        homePreview.textContent = '約合 ' + cur.formatMoney(homeVal, homeCur, currencies);
      } else {
        homePreview.textContent = '';
      }

      if (rateInput && rateInput.value !== String(draft.exchangeRate)) {
        rateInput.value = String(draft.exchangeRate);
      }
    }

    function updateCategoryUI() {
      panel.querySelectorAll('[data-cat-btn]').forEach(function (btn) {
        btn.classList.toggle('selected', btn.getAttribute('data-cat-btn') === draft.category);
      });
      var badge = panel.querySelector('#auto-cat-badge');
      if (badge) {
        if (!draft.categoryManuallyChosen && draft.autoMatchedKeyword) {
          badge.style.display = 'inline-flex';
          badge.textContent = '自動分類：' + constants.getCategory(draft.category).short;
        } else {
          badge.style.display = 'none';
        }
      }
    }

    function updateRewardPreview() {
      var host = panel.querySelector('#exp-reward-preview');
      if (!host) return;
      var pm = getPm(draft.paymentMethodId);
      var amt = Number(draft.amount || 0);
      if (!pm || pm.type !== 'card') {
        host.innerHTML = '';
        return;
      }

      // 旅伴模式下若付款人不是自己，隱藏他人的信用卡回饋明細
      if (!isSolo && draft.payerId !== activeMemberId) {
        host.innerHTML = '';
        return;
      }

      if (!(amt > 0)) {
        host.innerHTML = '';
        return;
      }

      var isForeign = draft.currency !== homeCur;
      var rate = isForeign ? Number(draft.exchangeRate || 1) : 1;
      var usedBefore = usedRewardByCard[pm.id] || 0;
      var usedRulesBefore = usedRuleRewardByCard[pm.id] || {};
      var calc = TabiNote.rewards.calculateExpenseReward(
        {
          amount: amt,
          currency: draft.currency,
          exchangeRate: rate,
          category: draft.category
        },
        pm,
        homeCur,
        currencies,
        usedBefore,
        usedRulesBefore
      );

      var fmt = function (v, opts) { return cur.formatMoney(v, homeCur, currencies, Object.assign({ decimals: 0 }, opts || {})); };
      var ruleNote = calc.matchedRules.length > 0
        ? '（含加碼：' + calc.matchedRules.map(function (r) { return r.label + ' +' + r.extraRate + '%'; }).join('、') + '）'
        : '';

      var capNote = '';
      (calc.ruleBreakdowns || []).forEach(function (rb) {
        if (rb.rewardCap !== null) {
          var rAfter = (usedRulesBefore[rb.ruleKey] || 0) + rb.actualReward;
          var rPct = rb.rewardCap > 0 ? Math.min(100, Math.round((rAfter / rb.rewardCap) * 100)) : 100;
          capNote += rb.isCapped
            ? '<div class="text-danger" style="font-weight:600;">⚠ 加碼「' + esc(rb.label) + '」觸及上限（' + esc(fmt(rb.rewardCap)) + '），超額 ' + esc(fmt(rb.cappedOutAmount)) + ' 不計</div>'
            : '<div class="text-muted">加碼「' + esc(rb.label) + '」上限：' + esc(fmt(rAfter)) + ' / ' + esc(fmt(rb.rewardCap)) + ' (' + rPct + '%)</div>';
        }
      });
      if (pm.rewardCap !== null && pm.rewardCap !== undefined && pm.rewardCap !== '') {
        var afterUsed = usedBefore + calc.actualReward;
        var pct = Math.min(100, Math.round((afterUsed / Number(pm.rewardCap || 1)) * 100));
        capNote += calc.isCardCapped
          ? '<div class="text-danger" style="font-weight:600;">⚠ 卡片總回饋觸及上限（' + esc(fmt(pm.rewardCap)) + '）</div>'
          : '<div class="text-muted">卡片總上限：' + esc(fmt(afterUsed)) + ' / ' + esc(fmt(pm.rewardCap)) + ' (' + pct + '%)</div>';
      }

      host.innerHTML =
        '<div class="reward-preview-box' + (calc.isCapped || calc.netReward < 0 ? ' warn' : '') + '">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">' +
            '<strong>' + esc(pm.name) + ' · 適用 ' + calc.totalRate + '%' + esc(ruleNote) + '</strong>' +
            '<strong class="num ' + (calc.netReward >= 0 ? 'text-positive' : 'text-danger') + '">我的淨回饋 ' + esc(fmt(calc.netReward, { showSign: true })) + '</strong>' +
          '</div>' +
          '<div class="text-muted num">預估回饋 ' + esc(fmt(calc.actualReward)) + (calc.fxFee > 0 ? ' − 海外手續費 ' + esc(fmt(calc.fxFee)) + ' (' + calc.fxFeeRate + '%)' : ' · 免海外手續費') + (!isSolo ? ' · 僅你可見' : '') + '</div>' +
          capNote +
        '</div>';
    }

    function renderSplitPanel() {
      if (isSolo) return;
      panel.querySelectorAll('[data-split]').forEach(function (b) {
        b.classList.toggle('active', b.getAttribute('data-split') === draft.splitType);
      });

      var splitHost = panel.querySelector('#exp-split-panel');
      if (!splitHost) return;
      var totalAmt = Number(draft.amount || 0);
      var meta = cur.getCurrencyMeta(currencies, draft.currency);
      var dec = typeof meta.decimals === 'number' ? meta.decimals : 0;

      if (draft.splitType === 'personal') {
        var payerObj = state.members.find(function (m) { return m.id === draft.payerId; }) || state.members[0];
        var payerName = (payerObj && payerObj.name) || '我';
        splitHost.innerHTML =
          '<div style="display:flex;align-items:center;justify-content:space-between;font-size:0.86rem;">' +
            '<span>' + esc(payerName) + ' 個人支出 · 不分帳</span>' +
            '<strong class="num">' + esc(cur.formatMoney(totalAmt, draft.currency, currencies, { decimals: dec })) + '</strong>' +
          '</div>' +
          '<label style="display:inline-flex;align-items:center;gap:7px;font-size:0.8rem;color:var(--text-secondary);cursor:pointer;">' +
            '<input type="checkbox" id="exp-private-chk"' + (draft.isPrivate ? ' checked' : '') + ' />' +
            '<span>僅自己可見</span>' +
          '</label>';
        var privChk = splitHost.querySelector('#exp-private-chk');
        if (privChk) {
          privChk.addEventListener('change', function (e) {
            draft.isPrivate = Boolean(e.target.checked);
          });
        }
        return;
      }

      if (draft.splitType === 'equal_all') {
        var per = state.members.length > 0 && totalAmt > 0
          ? cur.formatMoney(totalAmt / state.members.length, draft.currency, currencies, { decimals: dec })
          : cur.formatMoney(0, draft.currency, currencies, { decimals: dec });
        splitHost.innerHTML =
          '<div style="display:flex;align-items:center;justify-content:space-between;font-size:0.86rem;">' +
            '<span>全員 ' + state.members.length + ' 人平分</span>' +
            '<strong class="num">每人約 ' + esc(per) + '</strong>' +
          '</div>';
        return;
      }

      if (draft.splitType === 'equal_selected') {
        var selCount = draft.selectedIds.length;
        var perSel = selCount > 0 && totalAmt > 0
          ? cur.formatMoney(totalAmt / selCount, draft.currency, currencies, { decimals: dec })
          : cur.formatMoney(0, draft.currency, currencies, { decimals: dec });
        splitHost.innerHTML =
          '<div style="display:flex;justify-content:space-between;align-items:center;font-size:0.82rem;color:var(--text-secondary);">' +
            '<span>已選 ' + selCount + ' 人</span>' +
            '<strong class="num" style="color:var(--text-primary);">每人約 ' + esc(perSel) + '</strong>' +
          '</div>' +
          '<div class="member-check-grid">' +
            state.members.map(function (m) {
              var chosen = draft.selectedIds.indexOf(m.id) !== -1;
              return (
                '<button type="button" class="member-pill' + (chosen ? ' selected' : '') + '" data-toggle-member="' + esc(m.id) + '">' +
                  ui.avatarHtml(m) +
                  '<span>' + esc(m.name) + '</span>' +
                '</button>'
              );
            }).join('') +
          '</div>';

        splitHost.querySelectorAll('[data-toggle-member]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            var id = btn.getAttribute('data-toggle-member');
            var idx = draft.selectedIds.indexOf(id);
            if (idx !== -1) {
              if (draft.selectedIds.length > 1) draft.selectedIds.splice(idx, 1);
            } else {
              draft.selectedIds.push(id);
            }
            renderSplitPanel();
          });
        });
        return;
      }

      if (draft.splitType === 'full_behalf') {
        splitHost.innerHTML =
          '<div style="font-size:0.82rem;color:var(--text-secondary);">代墊對象</div>' +
          '<div class="member-check-grid">' +
            state.members.map(function (m) {
              var chosen = draft.behalfMemberId === m.id;
              return (
                '<button type="button" class="member-pill' + (chosen ? ' selected' : '') + '" data-behalf-member="' + esc(m.id) + '">' +
                  ui.avatarHtml(m) +
                  '<span>' + esc(m.name) + '</span>' +
                '</button>'
              );
            }).join('') +
          '</div>';

        splitHost.querySelectorAll('[data-behalf-member]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            draft.behalfMemberId = btn.getAttribute('data-behalf-member');
            renderSplitPanel();
          });
        });
        return;
      }

      // custom split
      var validation = settleMod.validateCustomShares(totalAmt, draft.customShares, dec);
      var statusText = totalAmt <= 0
        ? '請先輸入消費總金額'
        : (validation.isValid
          ? '✓ 金額已完整分配'
          : (validation.remaining > 0
            ? '尚餘 ' + cur.formatMoney(validation.remaining, draft.currency, currencies, { decimals: dec }) + ' 未分配'
            : '超出總額 ' + cur.formatMoney(Math.abs(validation.remaining), draft.currency, currencies, { decimals: dec })));

      splitHost.innerHTML =
        '<div style="display:flex;justify-content:space-between;align-items:center;font-size:0.82rem;color:var(--text-secondary);">' +
          '<span>自訂金額 (' + esc(draft.currency) + ')</span>' +
          '<button type="button" class="btn btn-soft btn-sm" id="split-fill-remaining">餘額平分</button>' +
        '</div>' +
        '<div class="custom-split-list">' +
          state.members.map(function (m) {
            var val = draft.customShares[m.id] !== undefined && draft.customShares[m.id] !== '' ? draft.customShares[m.id] : '';
            return (
              '<div class="custom-split-row">' +
                '<div style="display:flex;align-items:center;gap:8px;font-size:0.88rem;font-weight:500;">' +
                  ui.avatarHtml(m) +
                  '<span>' + esc(m.name) + '</span>' +
                '</div>' +
                '<input type="number" step="any" min="0" inputmode="decimal" class="input num" data-custom-share="' + esc(m.id) + '" placeholder="0" value="' + esc(val) + '" />' +
              '</div>'
            );
          }).join('') +
        '</div>' +
        '<div class="split-validation-bar">' +
          '<span class="num text-muted">已分配 ' + esc(cur.formatMoney(validation.assigned, draft.currency, currencies, { decimals: dec })) + ' / ' + esc(cur.formatMoney(totalAmt, draft.currency, currencies, { decimals: dec })) + '</span>' +
          '<strong class="num ' + (validation.isValid ? 'text-positive' : 'text-danger') + '" id="custom-split-status">' + esc(statusText) + '</strong>' +
        '</div>';

      splitHost.querySelectorAll('[data-custom-share]').forEach(function (inp) {
        inp.addEventListener('input', function () {
          var mid = inp.getAttribute('data-custom-share');
          draft.customShares[mid] = inp.value;
          updateCustomValidationOnly();
        });
      });

      var fillBtn = splitHost.querySelector('#split-fill-remaining');
      if (fillBtn) {
        fillBtn.addEventListener('click', function () {
          if (!(totalAmt > 0)) return;
          var emptyIds = state.members
            .map(function (m) { return m.id; })
            .filter(function (id) { return !(Number(draft.customShares[id]) > 0); });
          var curAssigned = 0;
          Object.keys(draft.customShares).forEach(function (k) {
            var n = Number(draft.customShares[k]);
            if (n > 0) curAssigned += n;
          });
          var targetIds = emptyIds.length > 0 ? emptyIds : allMemberIds;
          var pool = emptyIds.length > 0 ? Math.max(0, totalAmt - curAssigned) : totalAmt;
          if (emptyIds.length === 0) draft.customShares = {};
          var weights = {};
          targetIds.forEach(function (id) { weights[id] = 1; });
          var distributed = settleMod.allocateExact(pool, weights, dec);
          Object.keys(distributed).forEach(function (id) {
            draft.customShares[id] = distributed[id];
          });
          renderSplitPanel();
        });
      }
    }

    function updateCustomValidationOnly() {
      var totalAmt = Number(draft.amount || 0);
      var meta = cur.getCurrencyMeta(currencies, draft.currency);
      var dec = typeof meta.decimals === 'number' ? meta.decimals : 0;
      var validation = settleMod.validateCustomShares(totalAmt, draft.customShares, dec);
      var bar = panel.querySelector('.split-validation-bar');
      if (!bar) return;
      var statusText = totalAmt <= 0
        ? '請先輸入消費總金額'
        : (validation.isValid
          ? '✓ 金額已完整分配'
          : (validation.remaining > 0
            ? '尚餘 ' + cur.formatMoney(validation.remaining, draft.currency, currencies, { decimals: dec }) + ' 未分配'
            : '超出總額 ' + cur.formatMoney(Math.abs(validation.remaining), draft.currency, currencies, { decimals: dec })));
      bar.innerHTML =
        '<span class="num text-muted">已分配 ' + esc(cur.formatMoney(validation.assigned, draft.currency, currencies, { decimals: dec })) + ' / ' + esc(cur.formatMoney(totalAmt, draft.currency, currencies, { decimals: dec })) + '</span>' +
        '<strong class="num ' + (validation.isValid ? 'text-positive' : 'text-danger') + '" id="custom-split-status">' + esc(statusText) + '</strong>';
    }

    function refreshRateFromDefaults() {
      if (draft.rateManuallyEdited) return;
      var pm = getPm(draft.paymentMethodId);
      draft.exchangeRate = String(cur.getDefaultRate(currencies, draft.currency, pm ? pm.type : 'cash', homeCur));
    }

    function runReceiptTranslation() {
      if (!draft.receiptPhoto) return;
      var geminiCfg = TabiNote.config.getRuntimeGeminiConfig();
      if (!geminiCfg.isConfigured) {
        draft.showInlineKeyBox = true;
        draft.receiptErrorText = '';
        renderReceiptSection();
        return;
      }

      draft.receiptBusyText = 'AI 正在辨識收據並翻譯成繁體中文...';
      draft.receiptErrorText = '';
      draft.showInlineKeyBox = false;
      renderReceiptSection();

      TabiNote.receiptAi
        .translateReceiptImage(draft.receiptPhoto, geminiCfg.apiKey, Object.keys(currencies))
        .then(function (result) {
          draft.receiptTranslation = result;
          draft.receiptBusyText = '';
          renderReceiptSection();
          // 若品項或金額尚未填寫，貼心自動帶入辨識結果
          var autoApplied = [];
          if (!draft.title.trim() && result.storeName) {
            draft.title = result.storeName;
            var titleEl = panel.querySelector('#exp-title');
            if (titleEl) titleEl.value = draft.title;
            autoApplied.push('品項');
          }
          if (!(Number(draft.amount) > 0) && result.totalAmount) {
            draft.amount = String(result.totalAmount);
            var amtEl = panel.querySelector('#exp-amount');
            if (amtEl) amtEl.value = draft.amount;
            autoApplied.push('金額');
          }
          if (result.currency && currencies[result.currency] && !(Number(existing && existing.amount) > 0)) {
            draft.currency = result.currency;
            var curEl = panel.querySelector('#exp-currency');
            if (curEl) curEl.value = draft.currency;
            draft.rateManuallyEdited = false;
            refreshRateFromDefaults();
          }
          if (result.suggestedCategory && !draft.categoryManuallyChosen) {
            draft.category = result.suggestedCategory;
            updateCategoryUI();
          }
          updateRateAndHomePreview();
          updateRewardPreview();
          renderSplitPanel();
          if (typeof ctx.onInfo === 'function') {
            ctx.onInfo('已完成收據中文翻譯' + (autoApplied.length > 0 ? '，並自動填入' + autoApplied.join('與') : ''));
          }
        })
        .catch(function (err) {
          draft.receiptBusyText = '';
          draft.receiptErrorText = '翻譯失敗：' + ((err && err.message) || '請確認網路與 Gemini API Key');
          renderReceiptSection();
        });
    }

    function renderReceiptSection() {
      var box = panel.querySelector('#exp-receipt-box');
      if (!box) return;
      var geminiCfg = TabiNote.config.getRuntimeGeminiConfig();

      var privacyNoticeHtml =
        '<div class="receipt-privacy-notice">' +
          '⚠ 請勿上傳信用卡卡號或個人敏感資訊。' +
        '</div>';

      if (!draft.receiptPhoto) {
        box.innerHTML =
          '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">' +
            '<div style="font-size:0.82rem;color:var(--text-secondary);">' +
              '支援拍照上傳與 AI 翻譯' +
            '</div>' +
            '<button type="button" class="btn btn-soft btn-sm" id="btn-pick-receipt">' +
              ui.icon('camera', 15) + ' 上傳照片' +
            '</button>' +
          '</div>' +
          privacyNoticeHtml;
        box.querySelector('#btn-pick-receipt').addEventListener('click', function () {
          var inp = panel.querySelector('#exp-receipt-input');
          if (inp) inp.click();
        });
        return;
      }

      var sizeKb = Math.round((draft.receiptPhoto.length * 3) / 4 / 1024);
      var inlineKeyHtml = draft.showInlineKeyBox
        ? '<div class="sub-card" style="background:var(--bg-surface);">' +
            '<div style="font-size:0.8rem;font-weight:600;">填入 Gemini API Key 啟用翻譯</div>' +
            '<div class="text-soft" style="font-size:0.75rem;">至 aistudio.google.com/apikey 取得，僅存於本機。</div>' +
            '<div style="display:flex;gap:8px;">' +
              '<input type="password" class="input" id="inline-gemini-key" placeholder="AIza..." style="padding:7px 10px;font-size:0.84rem;" />' +
              '<button type="button" class="btn btn-primary btn-sm" id="inline-save-gemini-btn">儲存並翻譯</button>' +
            '</div>' +
          '</div>'
        : '';

      var tr = draft.receiptTranslation;
      var translationHtml = '';
      if (tr) {
        var trCur = tr.currency || draft.currency;
        var trMeta = cur.getCurrencyMeta(currencies, trCur);
        var trDec = typeof trMeta.decimals === 'number' ? trMeta.decimals : 0;
        var canItemSplit = !isSolo && Array.isArray(tr.items) && tr.items.length > 0;
        var hasSavedAssignees = canItemSplit && tr.items.some(function (it) {
          return Array.isArray(it.assignees) && it.assignees.length > 0;
        });

        var itemsHtml = (tr.items || []).map(function (it, idx) {
          var origDiff = it.original && it.original !== it.translated;
          var priceTxt = it.price !== null && it.price !== undefined
            ? cur.formatMoney(it.price, trCur, currencies)
            : '';

          if (canItemSplit && draft.receiptSplitEnabled) {
            var assignees = Array.isArray(it.assignees) ? it.assignees : [];
            var allAssigned = allMemberIds.length > 0 && allMemberIds.every(function (id) {
              return assignees.indexOf(id) !== -1;
            });

            var pillsHtml = state.members.map(function (m) {
              var picked = assignees.indexOf(m.id) !== -1;
              return (
                '<button type="button" class="mini-assignee-pill' + (picked ? ' selected' : '') + '" data-receipt-assign="' + idx + ':' + esc(m.id) + '">' +
                  ui.avatarHtml(m) +
                  '<span>' + esc(m.name) + '</span>' +
                '</button>'
              );
            }).join('') +
            '<button type="button" class="mini-all-btn' + (allAssigned ? ' selected' : '') + '" data-receipt-assign-all="' + idx + '">全員</button>';

            var isDiscount = Number(it.price) < 0;
            return (
              '<div class="receipt-item-row split-active">' +
                '<div class="receipt-item-top">' +
                  '<div style="min-width:0;">' +
                    '<div style="font-weight:600;">' +
                      esc(it.translated) +
                      (it.qty && it.qty !== 1 ? ' <span class="text-soft">×' + esc(it.qty) + '</span>' : '') +
                      (isDiscount ? ' <span class="badge badge-accent" style="font-size:0.68rem;padding:1px 6px;">折扣</span>' : '') +
                    '</div>' +
                    (origDiff ? '<div class="text-soft" style="font-size:0.74rem;">' + esc(it.original) + '</div>' : '') +
                  '</div>' +
                  '<input type="number" step="any" inputmode="decimal" class="receipt-price-input num' + (isDiscount ? ' text-positive' : '') + '" data-receipt-item-price="' + idx + '" placeholder="金額" value="' + esc(it.price !== null && it.price !== undefined ? it.price : '') + '" />' +
                '</div>' +
                '<div class="mini-assignee-row">' + pillsHtml + '</div>' +
              '</div>'
            );
          }

          return (
            '<div class="receipt-item-row">' +
              '<div style="min-width:0;">' +
                '<div style="font-weight:600;">' + esc(it.translated) + (it.qty && it.qty !== 1 ? ' <span class="text-soft">×' + esc(it.qty) + '</span>' : '') + '</div>' +
                (origDiff ? '<div class="text-soft" style="font-size:0.74rem;">' + esc(it.original) + '</div>' : '') +
              '</div>' +
              (priceTxt ? '<span class="num" style="font-weight:600;flex-shrink:0;">' + esc(priceTxt) + '</span>' : '') +
            '</div>'
          );
        }).join('');

        var splitToggleBtnHtml = canItemSplit
          ? '<button type="button" class="btn ' + (draft.receiptSplitEnabled ? 'btn-primary' : 'btn-secondary') + ' btn-sm" id="btn-toggle-receipt-split" style="padding:4px 9px;font-size:0.75rem;">' +
              (draft.receiptSplitEnabled ? '關閉品項分帳' : (hasSavedAssignees ? '檢視品項分帳' : '依品項分帳')) +
            '</button>'
          : '';

        var splitFooterHtml = canItemSplit && draft.receiptSplitEnabled
          ? '<div class="receipt-split-footer" id="receipt-split-footer"></div>'
          : '';

        translationHtml =
          '<div class="receipt-translation-card">' +
            '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">' +
              '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">' +
                '<strong style="font-size:0.86rem;color:var(--accent);">' + ui.icon('translate', 15) + ' 繁體中文翻譯明細</strong>' +
                '<span class="badge badge-accent">' + esc(tr.detectedLanguage || '外語') + ' → 繁中</span>' +
              '</div>' +
              '<div style="display:flex;gap:6px;flex-wrap:wrap;">' +
                splitToggleBtnHtml +
                '<button type="button" class="btn btn-soft btn-sm" id="btn-apply-receipt-vals" style="padding:4px 9px;font-size:0.75rem;">套用店名與金額</button>' +
                '<button type="button" class="btn btn-ghost btn-sm" id="btn-copy-receipt-tr" style="padding:4px 8px;font-size:0.75rem;">' + ui.icon('copy', 13) + ' 複製</button>' +
              '</div>' +
            '</div>' +
            (tr.storeName
              ? '<div style="font-size:0.82rem;"><strong>' + esc(tr.storeName) + '</strong>' +
                (tr.originalStoreName && tr.originalStoreName !== tr.storeName ? ' <span class="text-soft">(' + esc(tr.originalStoreName) + ')</span>' : '') +
                (tr.totalAmount ? ' · 辨識總計 <strong class="num">' + esc(cur.formatMoney(tr.totalAmount, trCur, currencies)) + '</strong>' : '') +
                '</div>'
              : '') +
            (tr.summaryZh ? '<div class="text-muted" style="font-size:0.78rem;">' + esc(tr.summaryZh) + '</div>' : '') +
            (itemsHtml ? '<div class="receipt-items-table">' + itemsHtml + '</div>' : '') +
            splitFooterHtml +
          '</div>';
      }

      box.innerHTML =
        '<div class="receipt-preview-row">' +
          '<button type="button" class="receipt-thumb-btn" id="btn-zoom-receipt" title="點擊放大檢視收據原圖">' +
            '<img src="' + draft.receiptPhoto + '" alt="收據縮圖" />' +
            '<span class="receipt-thumb-hint">點擊放大</span>' +
          '</button>' +
          '<div style="flex:1;min-width:180px;display:flex;flex-direction:column;gap:8px;">' +
            '<div style="font-size:0.8rem;color:var(--text-secondary);">已附照片（' + sizeKb + ' KB）</div>' +
            '<div style="display:flex;gap:7px;flex-wrap:wrap;">' +
              '<button type="button" class="btn btn-primary btn-sm" id="btn-translate-receipt"' + (draft.receiptBusyText ? ' disabled' : '') + '>' +
                ui.icon('translate', 14) + (tr ? ' 重新翻譯' : ' AI 翻譯') +
              '</button>' +
              '<button type="button" class="btn btn-secondary btn-sm" id="btn-replace-receipt">更換照片</button>' +
              '<button type="button" class="btn btn-danger-soft btn-sm" id="btn-remove-receipt">移除</button>' +
            '</div>' +
            (draft.receiptBusyText ? '<div class="text-muted" style="font-size:0.8rem;font-weight:600;">⏳ ' + esc(draft.receiptBusyText) + '</div>' : '') +
            (draft.receiptErrorText ? '<div class="text-danger" style="font-size:0.78rem;">' + esc(draft.receiptErrorText) + '</div>' : '') +
          '</div>' +
        '</div>' +
        privacyNoticeHtml +
        inlineKeyHtml +
        translationHtml;

      box.querySelector('#btn-zoom-receipt').addEventListener('click', function () {
        if (typeof ctx.onOpenLightbox === 'function') ctx.onOpenLightbox(draft.receiptPhoto);
      });
      box.querySelector('#btn-translate-receipt').addEventListener('click', runReceiptTranslation);
      box.querySelector('#btn-replace-receipt').addEventListener('click', function () {
        var inp = panel.querySelector('#exp-receipt-input');
        if (inp) inp.click();
      });
      box.querySelector('#btn-remove-receipt').addEventListener('click', function () {
        draft.receiptPhoto = null;
        draft.receiptTranslation = null;
        draft.receiptErrorText = '';
        draft.showInlineKeyBox = false;
        renderReceiptSection();
      });

      var inlineSaveBtn = box.querySelector('#inline-save-gemini-btn');
      if (inlineSaveBtn) {
        inlineSaveBtn.addEventListener('click', function () {
          var keyVal = (box.querySelector('#inline-gemini-key').value || '').trim();
          if (!keyVal) {
            ctx.onError('請先貼上 Gemini API Key');
            return;
          }
          TabiNote.config.saveRuntimeGeminiKey(keyVal);
          draft.showInlineKeyBox = false;
          runReceiptTranslation();
        });
      }

      var applyBtn = box.querySelector('#btn-apply-receipt-vals');
      if (applyBtn && tr) {
        applyBtn.addEventListener('click', function () {
          if (tr.storeName) {
            draft.title = tr.storeName;
            var titleEl = panel.querySelector('#exp-title');
            if (titleEl) titleEl.value = draft.title;
          }
          if (tr.totalAmount) {
            draft.amount = String(tr.totalAmount);
            var amtEl = panel.querySelector('#exp-amount');
            if (amtEl) amtEl.value = draft.amount;
          }
          if (tr.currency && currencies[tr.currency]) {
            draft.currency = tr.currency;
            var curEl = panel.querySelector('#exp-currency');
            if (curEl) curEl.value = draft.currency;
            draft.rateManuallyEdited = false;
            refreshRateFromDefaults();
          }
          if (tr.suggestedCategory) {
            draft.category = tr.suggestedCategory;
            updateCategoryUI();
          }
          updateRateAndHomePreview();
          updateRewardPreview();
          renderSplitPanel();
          if (typeof ctx.onInfo === 'function') ctx.onInfo('已將收據辨識的店名、幣別與金額填入表單');
        });
      }

      var copyTrBtn = box.querySelector('#btn-copy-receipt-tr');
      if (copyTrBtn && tr) {
        copyTrBtn.addEventListener('click', function () {
          var txt = TabiNote.receiptAi.formatTranslationAsText(tr);
          if (typeof ctx.onCopyText === 'function') ctx.onCopyText(txt, '已複製中文收據明細！');
        });
      }

      var toggleSplitBtn = box.querySelector('#btn-toggle-receipt-split');
      if (toggleSplitBtn) {
        toggleSplitBtn.addEventListener('click', function () {
          draft.receiptSplitEnabled = !draft.receiptSplitEnabled;
          renderReceiptSection();
        });
      }

      function renderReceiptSplitFooterOnly() {
        var footer = box.querySelector('#receipt-split-footer');
        if (!footer || !tr) return;
        var formAmt = Number(draft.amount || 0);
        var activeTotal = formAmt > 0 ? formAmt : Number(tr.totalAmount || 0);
        var activeCur = draft.currency || tr.currency || homeCur;
        var activeMeta = cur.getCurrencyMeta(currencies, activeCur);
        var activeDec = typeof activeMeta.decimals === 'number' ? activeMeta.decimals : 0;

        var calc = settleMod.calculateReceiptItemShares({
          items: tr.items,
          totalAmount: activeTotal,
          allMemberIds: allMemberIds,
          unassignedRule: draft.receiptUnassignedRule,
          diffMode: draft.receiptDiffMode,
          decimals: activeDec
        });

        var unassignedOpts =
          '<option value="ignore"' + (draft.receiptUnassignedRule === 'ignore' ? ' selected' : '') + '>僅計算已勾選品項</option>' +
          '<option value="equal_all"' + (draft.receiptUnassignedRule === 'equal_all' ? ' selected' : '') + '>未勾選品項：全員平分</option>' +
          state.members.map(function (m) {
            return '<option value="' + esc(m.id) + '"' + (draft.receiptUnassignedRule === m.id ? ' selected' : '') + '>未勾選品項全歸給：' + esc(m.name) + '</option>';
          }).join('');

        var hasDiff = calc.isReady && Math.abs(calc.diff) > (activeDec === 0 ? 0.5 : 0.01);
        var diffBlock = hasDiff
          ? '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">' +
              '<span class="text-muted num">明細小計 ' + esc(cur.formatMoney(calc.itemsSubtotal, activeCur, currencies, { decimals: activeDec })) +
              ' vs 實付 ' + esc(cur.formatMoney(calc.targetTotal, activeCur, currencies, { decimals: activeDec })) +
              '（稅金／折扣差額 ' + esc(cur.formatMoney(calc.diff, activeCur, currencies, { showSign: true, decimals: activeDec })) + '）</span>' +
              '<div style="display:inline-flex;gap:4px;">' +
                '<button type="button" class="chip' + (draft.receiptDiffMode === 'proportional' ? ' active' : '') + '" style="padding:3px 9px;font-size:0.72rem;" data-receipt-diff="proportional">按比例攤提</button>' +
                '<button type="button" class="chip' + (draft.receiptDiffMode === 'equal' ? ' active' : '') + '" style="padding:3px 9px;font-size:0.72rem;" data-receipt-diff="equal">均分差額</button>' +
              '</div>' +
            '</div>'
          : '';

        var previewChips = calc.isReady
          ? '<div class="receipt-split-preview-chips">' +
              state.members.filter(function (m) { return Number(calc.shares[m.id]) > 0; }).map(function (m) {
                return '<span class="badge badge-accent num">' + esc(m.name) + ' ' + esc(cur.formatMoney(calc.shares[m.id], activeCur, currencies, { decimals: activeDec })) + '</span>';
              }).join('') +
            '</div>'
          : '<div class="text-soft">請勾選各品項歸屬旅伴</div>';

        footer.innerHTML =
          '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">' +
            '<label style="display:inline-flex;align-items:center;gap:6px;color:var(--text-secondary);">' +
              '<span>未勾選品項</span>' +
              '<select class="select" id="receipt-unassigned-select" style="width:auto;padding:4px 8px;font-size:0.76rem;">' + unassignedOpts + '</select>' +
            '</label>' +
            '<span class="text-soft num">已計入 ' + calc.assignedCount + ' / ' + calc.validPricedCount + ' 項</span>' +
          '</div>' +
          diffBlock +
          previewChips +
          '<div style="display:flex;justify-content:flex-end;">' +
            '<button type="button" class="btn btn-primary btn-sm" id="btn-apply-receipt-split"' + (calc.isReady ? '' : ' disabled') + '>套用到自訂金額拆帳</button>' +
          '</div>';

        var unSel = footer.querySelector('#receipt-unassigned-select');
        if (unSel) {
          unSel.addEventListener('change', function (e) {
            draft.receiptUnassignedRule = e.target.value;
            renderReceiptSplitFooterOnly();
          });
        }

        footer.querySelectorAll('[data-receipt-diff]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            draft.receiptDiffMode = btn.getAttribute('data-receipt-diff');
            renderReceiptSplitFooterOnly();
          });
        });

        var applySplitBtn = footer.querySelector('#btn-apply-receipt-split');
        if (applySplitBtn && calc.isReady) {
          applySplitBtn.addEventListener('click', function () {
            if (!(Number(draft.amount) > 0) && calc.targetTotal > 0) {
              draft.amount = String(calc.targetTotal);
              var amtEl = panel.querySelector('#exp-amount');
              if (amtEl) amtEl.value = draft.amount;
              updateRateAndHomePreview();
              updateRewardPreview();
            }
            draft.splitType = 'custom';
            draft.customShares = {};
            Object.keys(calc.shares).forEach(function (mid) {
              draft.customShares[mid] = calc.shares[mid];
            });
            renderSplitPanel();
            if (typeof ctx.onInfo === 'function') {
              ctx.onInfo('已依收據品項套用至「自訂金額」拆帳！');
            }
          });
        }
      }

      if (tr && draft.receiptSplitEnabled) {
        function syncRowAssignButtons(rowIdx) {
          var item = tr.items && tr.items[rowIdx];
          var curList = (item && Array.isArray(item.assignees)) ? item.assignees : [];
          box.querySelectorAll('[data-receipt-assign^="' + rowIdx + ':"]').forEach(function (b) {
            var mid = b.getAttribute('data-receipt-assign').split(':')[1];
            b.classList.toggle('selected', curList.indexOf(mid) !== -1);
          });
          var allBtn = box.querySelector('[data-receipt-assign-all="' + rowIdx + '"]');
          if (allBtn) {
            var isAll = allMemberIds.length > 0 && allMemberIds.every(function (id) {
              return curList.indexOf(id) !== -1;
            });
            allBtn.classList.toggle('selected', isAll);
          }
        }

        box.querySelectorAll('[data-receipt-assign]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            var parts = btn.getAttribute('data-receipt-assign').split(':');
            var idx = Number(parts[0]);
            var mid = parts[1];
            var item = tr.items && tr.items[idx];
            if (!item) return;
            item.assignees = Array.isArray(item.assignees) ? item.assignees.slice() : [];
            var pos = item.assignees.indexOf(mid);
            if (pos !== -1) item.assignees.splice(pos, 1);
            else item.assignees.push(mid);
            syncRowAssignButtons(idx);
            renderReceiptSplitFooterOnly();
          });
        });

        box.querySelectorAll('[data-receipt-assign-all]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            var idx = Number(btn.getAttribute('data-receipt-assign-all'));
            var item = tr.items && tr.items[idx];
            if (!item) return;
            var curList = Array.isArray(item.assignees) ? item.assignees : [];
            var isAll = allMemberIds.every(function (id) { return curList.indexOf(id) !== -1; });
            item.assignees = isAll ? [] : allMemberIds.slice();
            syncRowAssignButtons(idx);
            renderReceiptSplitFooterOnly();
          });
        });

        box.querySelectorAll('[data-receipt-item-price]').forEach(function (inp) {
          inp.addEventListener('input', function () {
            var idx = Number(inp.getAttribute('data-receipt-item-price'));
            var item = tr.items && tr.items[idx];
            if (!item) return;
            item.price = inp.value.trim() === '' ? null : Number(inp.value);
            renderReceiptSplitFooterOnly();
          });
        });

        renderReceiptSplitFooterOnly();
      }
    }

    renderStaticShell();
    updateRateAndHomePreview();
    updateCategoryUI();
    updateRewardPreview();
    renderSplitPanel();
    renderReceiptSection();

    // 綁定互動事件
    panel.querySelectorAll('[data-close-modal]').forEach(function (btn) {
      btn.addEventListener('click', ctx.onClose);
    });

    panel.querySelector('#exp-amount').addEventListener('input', function (e) {
      draft.amount = e.target.value;
      updateRateAndHomePreview();
      updateRewardPreview();
      if (!isSolo) {
        if (draft.splitType === 'custom') {
          updateCustomValidationOnly();
        } else {
          renderSplitPanel();
        }
        if (draft.receiptSplitEnabled) {
          renderReceiptSection();
        }
      }
    });

    panel.querySelector('#exp-currency').addEventListener('change', function (e) {
      draft.currency = e.target.value;
      draft.rateManuallyEdited = false;
      refreshRateFromDefaults();
      updateRateAndHomePreview();
      updateRewardPreview();
      renderSplitPanel();
    });

    panel.querySelector('#exp-rate').addEventListener('input', function (e) {
      draft.exchangeRate = e.target.value;
      draft.rateManuallyEdited = true;
      updateRateAndHomePreview();
      updateRewardPreview();
    });

    var expFetchRateBtn = panel.querySelector('#exp-fetch-rate-btn');
    if (expFetchRateBtn) {
      expFetchRateBtn.addEventListener('click', function () {
        if (draft.currency === homeCur) return;
        expFetchRateBtn.disabled = true;
        expFetchRateBtn.textContent = '抓取中...';
        cur.fetchLiveRates(homeCur, [draft.currency])
          .then(function (res) {
            var liveRate = res.rates && res.rates[draft.currency];
            if (!(liveRate > 0)) throw new Error('查無此幣別匯率');
            draft.exchangeRate = String(liveRate);
            draft.rateManuallyEdited = true;
            updateRateAndHomePreview();
            updateRewardPreview();
            if (typeof ctx.onLiveRateFetched === 'function') {
              ctx.onLiveRateFetched(draft.currency, liveRate, res.fetchedAt);
            }
          })
          .catch(function (err) {
            ctx.onError('即時匯率抓取失敗：' + ((err && err.message) || '請檢查網路'));
          })
          .then(function () {
            expFetchRateBtn.disabled = false;
            expFetchRateBtn.innerHTML = ui.icon('refresh', 13) + ' 即時匯率';
          });
      });
    }

    panel.querySelector('#exp-title').addEventListener('input', function (e) {
      draft.title = e.target.value;
      if (!draft.categoryManuallyChosen) {
        var res = TabiNote.categorizer.autoCategorize(draft.title);
        if (res.matched) {
          draft.category = res.category;
          draft.autoMatchedKeyword = res.keyword;
        } else {
          draft.autoMatchedKeyword = null;
        }
        updateCategoryUI();
        updateRewardPreview();
      }
    });

    panel.querySelectorAll('[data-cat-btn]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        draft.category = btn.getAttribute('data-cat-btn');
        draft.categoryManuallyChosen = true;
        draft.autoMatchedKeyword = null;
        updateCategoryUI();
        updateRewardPreview();
      });
    });

    panel.querySelector('#exp-date').addEventListener('change', function (e) {
      draft.date = e.target.value;
    });

    var payerEl = panel.querySelector('#exp-payer');
    if (payerEl) {
      payerEl.addEventListener('change', function (e) {
        draft.payerId = e.target.value;
        var visible = getVisiblePaymentMethodsForPayer(draft.payerId);
        if (!visible.some(function (p) { return p.id === draft.paymentMethodId; })) {
          draft.paymentMethodId = visible[0] ? visible[0].id : draft.paymentMethodId;
          draft.rateManuallyEdited = false;
          refreshRateFromDefaults();
        }
        var pmSelect = panel.querySelector('#exp-pm');
        if (pmSelect) pmSelect.innerHTML = buildPmOptionsHtml();
        updateRateAndHomePreview();
        updateRewardPreview();
        renderSplitPanel();
      });
    }

    panel.querySelector('#exp-pm').addEventListener('change', function (e) {
      draft.paymentMethodId = e.target.value;
      draft.rateManuallyEdited = false;
      refreshRateFromDefaults();
      updateRateAndHomePreview();
      updateRewardPreview();
    });

    panel.querySelectorAll('[data-split]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var nextSplit = btn.getAttribute('data-split');
        if (nextSplit === 'personal' && draft.splitType !== 'personal') {
          draft.isPrivate = true;
        } else if (nextSplit !== 'personal') {
          draft.isPrivate = false;
        }
        draft.splitType = nextSplit;
        renderSplitPanel();
      });
    });

    panel.querySelector('#exp-note').addEventListener('input', function (e) {
      draft.note = e.target.value;
    });

    var receiptFileInput = panel.querySelector('#exp-receipt-input');
    if (receiptFileInput) {
      receiptFileInput.addEventListener('change', function (e) {
        var file = e.target.files && e.target.files[0];
        if (!file) return;
        draft.receiptBusyText = '正在壓縮收據照片...';
        draft.receiptErrorText = '';
        renderReceiptSection();

        TabiNote.receiptAi.compressReceiptImage(file)
          .then(function (compressed) {
            draft.receiptPhoto = compressed.dataUrl;
            draft.receiptTranslation = null;
            draft.receiptBusyText = '';
            renderReceiptSection();
            // 若已設定 Gemini API Key，上傳完成立即自動翻譯成繁體中文
            if (TabiNote.config.getRuntimeGeminiConfig().isConfigured) {
              runReceiptTranslation();
            }
          })
          .catch(function (err) {
            draft.receiptBusyText = '';
            draft.receiptErrorText = (err && err.message) || '照片處理失敗';
            renderReceiptSection();
          });
        e.target.value = '';
      });
    }

    var deleteBtn = panel.querySelector('#exp-delete-btn');
    if (deleteBtn && existing) {
      deleteBtn.addEventListener('click', function () {
        ctx.onDelete(existing.id);
      });
    }

    panel.querySelector('#expense-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var amt = Number(draft.amount);
      if (!(amt > 0)) {
        ctx.onError('請輸入大於 0 的消費金額');
        return;
      }
      var title = draft.title.trim();
      if (!title) {
        ctx.onError('請輸入消費品項名稱');
        return;
      }
      var isForeign = draft.currency !== homeCur;
      var rate = isForeign ? Number(draft.exchangeRate) : 1;
      if (!(rate > 0)) {
        ctx.onError('請輸入有效的匯率數值');
        return;
      }

      var meta = cur.getCurrencyMeta(currencies, draft.currency);
      var dec = typeof meta.decimals === 'number' ? meta.decimals : 0;

      var shares;
      if (isSolo) {
        shares = {};
        shares[draft.payerId] = amt;
      } else {
        if (draft.splitType === 'custom') {
          var val = settleMod.validateCustomShares(amt, draft.customShares, dec);
          if (!val.isValid) {
            ctx.onError('自訂拆帳金額總和需等於消費總額');
            return;
          }
        }
        shares = settleMod.buildShares({
          splitType: draft.splitType,
          totalAmount: amt,
          payerId: draft.payerId,
          allMemberIds: allMemberIds,
          selectedIds: draft.selectedIds,
          behalfMemberId: draft.behalfMemberId,
          customShares: draft.customShares,
          decimals: dec
        });
      }

      // 儲存時將 personal 對應為資料庫既有合法值 full_behalf（shares 僅含付款人本人即代表個人自付）
      var persistedSplitType = isSolo
        ? 'equal_all'
        : (draft.splitType === 'personal' ? 'full_behalf' : draft.splitType);
      var isPrivateFlag = !isSolo && draft.splitType === 'personal' && Boolean(draft.isPrivate);
      var authUser = TabiNote.storage ? TabiNote.storage.getAuthUser() : null;

      var saved = {
        id: existing ? existing.id : ('exp_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6)),
        date: draft.date || todayOrTripDate(state.trip),
        title: title,
        category: draft.category,
        autoCategorized: !draft.categoryManuallyChosen && Boolean(draft.autoMatchedKeyword),
        amount: amt,
        currency: draft.currency,
        exchangeRate: rate,
        payerId: draft.payerId,
        paymentMethodId: draft.paymentMethodId,
        splitType: persistedSplitType,
        shares: shares,
        isPrivate: isPrivateFlag,
        privateOwnerId: isPrivateFlag ? ((existing && existing.privateOwnerId) || (authUser && authUser.id) || null) : null,
        note: draft.note.trim(),
        receiptPhoto: draft.receiptPhoto || null,
        receiptTranslation: draft.receiptTranslation || null,
        createdAt: existing ? existing.createdAt : new Date().toISOString()
      };

      ctx.onSave(saved);
    });

    backdrop.classList.add('open');
    setTimeout(function () {
      var amtEl = panel.querySelector('#exp-amount');
      if (amtEl && !existing) amtEl.focus();
    }, 60);
  }

  TabiNote.views = TabiNote.views || {};
  TabiNote.views.openExpenseModal = openExpenseModal;
})(typeof globalThis !== 'undefined' ? globalThis : window);
