(function (root) {
  'use strict';

  var TabiNote = (root.TabiNote = root.TabiNote || {});

  function round2(v) {
    return Math.round((Number(v || 0) + Number.EPSILON) * 100) / 100;
  }

  /**
   * 計算單筆消費在指定信用卡下適用的回饋率與加碼明細
   */
  function getApplicableRate(expense, card, homeCurrency) {
    if (!card || card.type !== 'card') {
      return {
        isOverseas: false,
        baseRate: 0,
        bonusRate: 0,
        totalRate: 0,
        fxFeeRate: 0,
        matchedRules: []
      };
    }

    var isOverseas = Boolean(expense.currency && homeCurrency && expense.currency !== homeCurrency);
    var baseRate = isOverseas ? Number(card.overseasRate || 0) : Number(card.domesticRate || 0);
    var fxFeeRate = isOverseas ? Number(card.fxFeeRate !== undefined ? card.fxFeeRate : 1.5) : 0;

    var bonusRate = 0;
    var matchedRules = [];
    var rules = Array.isArray(card.bonusRules) ? card.bonusRules : [];

    for (var i = 0; i < rules.length; i++) {
      var rule = rules[i];
      if (!rule || !(Number(rule.extraRate) > 0)) continue;

      var catOk = !rule.category || rule.category === 'all' || rule.category === expense.category;
      var curOk = !rule.currency || rule.currency === 'all' || rule.currency === expense.currency;
      var overseasOk = !rule.overseasOnly || isOverseas;

      if (catOk && curOk && overseasOk) {
        var extra = Number(rule.extraRate);
        bonusRate = round2(bonusRate + extra);
        matchedRules.push({
          label: rule.label || '指定加碼',
          extraRate: extra
        });
      }
    }

    return {
      isOverseas: isOverseas,
      baseRate: round2(baseRate),
      bonusRate: round2(bonusRate),
      totalRate: round2(baseRate + bonusRate),
      fxFeeRate: round2(fxFeeRate),
      matchedRules: matchedRules
    };
  }

  /**
   * 計算單筆消費的回饋與手續費（考量目前卡片已使用的回饋上限）
   */
  function calculateExpenseReward(expense, card, homeCurrency, currencies, usedRewardSoFar) {
    var currencyMod = TabiNote.currency;
    var homeAmount = currencyMod
      ? currencyMod.convertToHome(expense.amount, expense.exchangeRate, homeCurrency, currencies)
      : Math.round(Number(expense.amount || 0) * Number(expense.exchangeRate || 1));

    if (!card || card.type !== 'card') {
      return {
        homeAmount: homeAmount,
        isOverseas: Boolean(expense.currency !== homeCurrency),
        baseRate: 0,
        bonusRate: 0,
        totalRate: 0,
        fxFeeRate: 0,
        matchedRules: [],
        grossReward: 0,
        actualReward: 0,
        cappedOutAmount: 0,
        isCapped: false,
        fxFee: 0,
        netReward: 0
      };
    }

    var rateInfo = getApplicableRate(expense, card, homeCurrency);
    var grossReward = round2(homeAmount * (rateInfo.totalRate / 100));
    var fxFee = round2(homeAmount * (rateInfo.fxFeeRate / 100));

    var cap = card.rewardCap !== null && card.rewardCap !== undefined && card.rewardCap !== ''
      ? Number(card.rewardCap)
      : null;

    var actualReward = grossReward;
    var isCapped = false;
    var cappedOutAmount = 0;

    if (cap !== null && isFinite(cap) && cap >= 0) {
      var used = Math.max(0, Number(usedRewardSoFar || 0));
      var remaining = Math.max(0, round2(cap - used));
      if (grossReward > remaining) {
        actualReward = remaining;
        cappedOutAmount = round2(grossReward - remaining);
        isCapped = true;
      }
    }

    var netReward = round2(actualReward - fxFee);

    return {
      homeAmount: homeAmount,
      isOverseas: rateInfo.isOverseas,
      baseRate: rateInfo.baseRate,
      bonusRate: rateInfo.bonusRate,
      totalRate: rateInfo.totalRate,
      fxFeeRate: rateInfo.fxFeeRate,
      matchedRules: rateInfo.matchedRules,
      grossReward: grossReward,
      actualReward: actualReward,
      cappedOutAmount: cappedOutAmount,
      isCapped: isCapped,
      fxFee: fxFee,
      netReward: netReward
    };
  }

  /**
   * 判斷該筆消費的信用卡回饋是否屬於指定檢視者（刷卡人本人才能看到）
   */
  function isRewardVisibleToViewer(expense, card, viewerMemberId) {
    if (!card || card.type !== 'card') return false;
    if (!viewerMemberId) return true;
    // 該筆消費必須是檢視者本人刷卡付款；若卡片有設定持卡人，持卡人也須與刷卡人一致或未指定
    return expense.payerId === viewerMemberId;
  }

  /**
   * 判斷一張信用卡是否應顯示給指定檢視者（在信用卡回饋頁與個人統計中使用）
   */
  function isCardOwnedByViewer(card, viewerMemberId) {
    if (!card || card.type !== 'card') return false;
    if (!viewerMemberId) return true;
    if (!card.ownerId) return true;
    return card.ownerId === viewerMemberId;
  }

  /**
   * 依日期順序彙總信用卡的刷卡額、回饋上限進度、手續費與淨回饋
   * @param {Array} expenses
   * @param {Array} paymentMethods
   * @param {string} homeCurrency
   * @param {Object} currencies
   * @param {{ viewerMemberId?: string|null }} [options] 若指定 viewerMemberId，僅計算並顯示該刷卡人本人的卡片與刷卡回饋
   */
  function calculateCardSummaries(expenses, paymentMethods, homeCurrency, currencies, options) {
    var opts = options || {};
    var viewerId = opts.viewerMemberId || null;

    var cards = (paymentMethods || []).filter(function (pm) {
      return pm.type === 'card' && isCardOwnedByViewer(pm, viewerId);
    });

    // 依日期與 id 排序以穩定累計上限
    var sortedExpenses = (expenses || []).slice().sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      return String(a.createdAt || a.id) < String(b.createdAt || b.id) ? -1 : 1;
    });

    var cardMap = {};
    var summaries = cards.map(function (card) {
      var cap = card.rewardCap !== null && card.rewardCap !== undefined && card.rewardCap !== ''
        ? Number(card.rewardCap)
        : null;
      var entry = {
        card: card,
        totalSpendHome: 0,
        overseasSpendHome: 0,
        domesticSpendHome: 0,
        grossReward: 0,
        actualReward: 0,
        cappedOutAmount: 0,
        totalFxFee: 0,
        netReward: 0,
        rewardCap: cap,
        remainingCap: cap !== null ? cap : null,
        capPercent: cap !== null && cap > 0 ? 0 : null,
        capStatus: 'normal', // normal | warning | reached | unlimited
        transactions: []
      };
      cardMap[card.id] = entry;
      return entry;
    });

    var expenseRewardById = {};

    for (var i = 0; i < sortedExpenses.length; i++) {
      var exp = sortedExpenses[i];
      var entry = cardMap[exp.paymentMethodId];
      if (!entry) continue;
      // 若啟用檢視者過濾，僅計算檢視者本人作為刷卡人 (payerId) 的交易回饋
      if (viewerId && !isRewardVisibleToViewer(exp, entry.card, viewerId)) continue;

      var calc = calculateExpenseReward(
        exp,
        entry.card,
        homeCurrency,
        currencies,
        entry.actualReward
      );

      entry.totalSpendHome = round2(entry.totalSpendHome + calc.homeAmount);
      if (calc.isOverseas) {
        entry.overseasSpendHome = round2(entry.overseasSpendHome + calc.homeAmount);
      } else {
        entry.domesticSpendHome = round2(entry.domesticSpendHome + calc.homeAmount);
      }

      entry.grossReward = round2(entry.grossReward + calc.grossReward);
      entry.actualReward = round2(entry.actualReward + calc.actualReward);
      entry.cappedOutAmount = round2(entry.cappedOutAmount + calc.cappedOutAmount);
      entry.totalFxFee = round2(entry.totalFxFee + calc.fxFee);
      entry.netReward = round2(entry.actualReward - entry.totalFxFee);

      entry.transactions.push({
        expense: exp,
        reward: calc
      });

      expenseRewardById[exp.id] = calc;
    }

    var totals = {
      totalSpendHome: 0,
      totalActualReward: 0,
      totalFxFee: 0,
      totalNetReward: 0
    };

    for (var j = 0; j < summaries.length; j++) {
      var s = summaries[j];
      if (s.rewardCap === null) {
        s.capStatus = 'unlimited';
        s.remainingCap = null;
        s.capPercent = null;
      } else if (s.rewardCap === 0) {
        s.capStatus = 'reached';
        s.remainingCap = 0;
        s.capPercent = 100;
      } else {
        s.remainingCap = Math.max(0, round2(s.rewardCap - s.actualReward));
        s.capPercent = Math.min(100, round2((s.actualReward / s.rewardCap) * 100));
        if (s.remainingCap <= 0.01) {
          s.capStatus = 'reached';
        } else if (s.capPercent >= 80) {
          s.capStatus = 'warning';
        } else {
          s.capStatus = 'normal';
        }
      }

      totals.totalSpendHome = round2(totals.totalSpendHome + s.totalSpendHome);
      totals.totalActualReward = round2(totals.totalActualReward + s.actualReward);
      totals.totalFxFee = round2(totals.totalFxFee + s.totalFxFee);
      totals.totalNetReward = round2(totals.totalNetReward + s.netReward);
    }

    return {
      cards: summaries,
      totals: totals,
      expenseRewardById: expenseRewardById
    };
  }

  TabiNote.rewards = {
    getApplicableRate: getApplicableRate,
    isRewardVisibleToViewer: isRewardVisibleToViewer,
    isCardOwnedByViewer: isCardOwnedByViewer,
    calculateExpenseReward: calculateExpenseReward,
    calculateCardSummaries: calculateCardSummaries
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
