(function (root) {
  'use strict';

  var TabiNote = (root.TabiNote = root.TabiNote || {});

  function round2(v) {
    return Math.round((Number(v || 0) + Number.EPSILON) * 100) / 100;
  }

  function parseCap(val) {
    if (val === null || val === undefined || val === '') return null;
    var n = Number(val);
    return isFinite(n) && n >= 0 ? n : null;
  }

  function getRuleKey(rule, idx) {
    return (rule && rule.id) ? String(rule.id) : ('rule_' + idx);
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
          ruleKey: getRuleKey(rule, i),
          label: rule.label || '指定加碼',
          extraRate: extra,
          rewardCap: parseCap(rule.rewardCap)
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
   * 計算單筆消費的回饋與手續費（同時考量加碼規則個別上限與卡片總回饋上限）
   */
  function calculateExpenseReward(expense, card, homeCurrency, currencies, usedRewardSoFar, usedBonusByRule) {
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
        ruleBreakdowns: [],
        grossReward: 0,
        actualReward: 0,
        cappedOutAmount: 0,
        isCapped: false,
        fxFee: 0,
        netReward: 0
      };
    }

    var rateInfo = getApplicableRate(expense, card, homeCurrency);
    var fxFee = round2(homeAmount * (rateInfo.fxFeeRate / 100));

    var baseRewardRaw = round2(homeAmount * (rateInfo.baseRate / 100));
    var bonusRawTotal = 0;
    var bonusAfterRuleCapTotal = 0;
    var anyRuleCapped = false;
    var ruleBreakdowns = [];

    for (var i = 0; i < rateInfo.matchedRules.length; i++) {
      var mr = rateInfo.matchedRules[i];
      var rawR = round2(homeAmount * (mr.extraRate / 100));
      bonusRawTotal = round2(bonusRawTotal + rawR);

      var actualR = rawR;
      var cappedR = 0;
      var rIsCapped = false;
      if (mr.rewardCap !== null) {
        var usedR = Math.max(0, Number((usedBonusByRule && usedBonusByRule[mr.ruleKey]) || 0));
        var remR = Math.max(0, round2(mr.rewardCap - usedR));
        if (rawR > remR) {
          actualR = remR;
          cappedR = round2(rawR - remR);
          rIsCapped = true;
          anyRuleCapped = true;
        }
      }
      bonusAfterRuleCapTotal = round2(bonusAfterRuleCapTotal + actualR);
      ruleBreakdowns.push({
        ruleKey: mr.ruleKey,
        label: mr.label,
        extraRate: mr.extraRate,
        rewardCap: mr.rewardCap,
        rawReward: rawR,
        actualReward: actualR,
        cappedOutAmount: cappedR,
        isCapped: rIsCapped
      });
    }

    var hasAnyRuleCap = ruleBreakdowns.some(function (rb) { return rb.rewardCap !== null; });
    var grossReward = hasAnyRuleCap
      ? round2(baseRewardRaw + bonusRawTotal)
      : round2(homeAmount * (rateInfo.totalRate / 100));
    var rewardBeforeCardCap = hasAnyRuleCap
      ? round2(baseRewardRaw + bonusAfterRuleCapTotal)
      : grossReward;

    var cap = parseCap(card.rewardCap);
    var actualReward = rewardBeforeCardCap;
    var isCardCapped = false;

    if (cap !== null) {
      var used = Math.max(0, Number(usedRewardSoFar || 0));
      var remaining = Math.max(0, round2(cap - used));
      if (rewardBeforeCardCap > remaining) {
        actualReward = remaining;
        isCardCapped = true;
      }
    }

    var cappedOutAmount = round2(Math.max(0, grossReward - actualReward));
    var isCapped = isCardCapped || anyRuleCapped || cappedOutAmount > 0;
    var netReward = round2(actualReward - fxFee);

    return {
      homeAmount: homeAmount,
      isOverseas: rateInfo.isOverseas,
      baseRate: rateInfo.baseRate,
      bonusRate: rateInfo.bonusRate,
      totalRate: rateInfo.totalRate,
      fxFeeRate: rateInfo.fxFeeRate,
      matchedRules: rateInfo.matchedRules,
      ruleBreakdowns: ruleBreakdowns,
      grossReward: grossReward,
      actualReward: actualReward,
      cappedOutAmount: cappedOutAmount,
      isCapped: isCapped,
      isRuleCapped: anyRuleCapped,
      isCardCapped: isCardCapped,
      fxFee: fxFee,
      netReward: netReward
    };
  }

  /**
   * 判斷該筆消費的信用卡回饋是否屬於指定檢視者（刷卡人本人或登入帳號持卡人才能看到）
   */
  function isRewardVisibleToViewer(expense, card, viewerMemberId, viewerUserId) {
    if (!card || card.type !== 'card') return false;
    if (viewerUserId && card.ownerUserId) {
      return card.ownerUserId === viewerUserId;
    }
    if (!viewerMemberId) return true;
    return expense.payerId === viewerMemberId;
  }

  /**
   * 判斷一張信用卡是否應顯示給指定檢視者（在信用卡回饋頁與個人統計中使用）
   */
  function isCardOwnedByViewer(card, viewerMemberId, viewerUserId) {
    if (!card || card.type !== 'card') return false;
    if (viewerUserId && card.ownerUserId) {
      return card.ownerUserId === viewerUserId;
    }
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
   * @param {{ viewerMemberId?: string|null, viewerUserId?: string|null }} [options]
   */
  function calculateCardSummaries(expenses, paymentMethods, homeCurrency, currencies, options) {
    var opts = options || {};
    var viewerId = opts.viewerMemberId || null;
    var viewerUserId = opts.viewerUserId || null;

    var cards = (paymentMethods || []).filter(function (pm) {
      return pm.type === 'card' && isCardOwnedByViewer(pm, viewerId, viewerUserId);
    });

    // 依日期與 id 排序以穩定累計上限
    var sortedExpenses = (expenses || []).slice().sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      return String(a.createdAt || a.id) < String(b.createdAt || b.id) ? -1 : 1;
    });

    var cardMap = {};
    var summaries = cards.map(function (card) {
      var cap = parseCap(card.rewardCap);
      var ruleMap = {};
      var ruleSummaries = (Array.isArray(card.bonusRules) ? card.bonusRules : []).map(function (r, idx) {
        var rk = getRuleKey(r, idx);
        var rCap = parseCap(r.rewardCap);
        var rs = {
          ruleKey: rk,
          label: r.label || '指定加碼',
          extraRate: Number(r.extraRate || 0),
          rewardCap: rCap,
          actualReward: 0,
          cappedOutAmount: 0,
          remainingCap: rCap !== null ? rCap : null,
          capPercent: rCap !== null && rCap > 0 ? 0 : null,
          capStatus: rCap !== null ? (rCap === 0 ? 'reached' : 'normal') : 'unlimited'
        };
        ruleMap[rk] = rs;
        return rs;
      });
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
        ruleUsage: {},
        bonusRuleSummaries: ruleSummaries,
        _ruleSummaryMap: ruleMap,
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
      // 若啟用檢視者過濾，僅計算檢視者本人（登入帳號或刷卡人）的交易回饋
      if ((viewerId || viewerUserId) && !isRewardVisibleToViewer(exp, entry.card, viewerId, viewerUserId)) continue;

      var calc = calculateExpenseReward(
        exp,
        entry.card,
        homeCurrency,
        currencies,
        entry.actualReward,
        entry.ruleUsage
      );

      for (var rbIdx = 0; rbIdx < (calc.ruleBreakdowns || []).length; rbIdx++) {
        var rb = calc.ruleBreakdowns[rbIdx];
        entry.ruleUsage[rb.ruleKey] = round2((entry.ruleUsage[rb.ruleKey] || 0) + rb.actualReward);
        var rSum = entry._ruleSummaryMap[rb.ruleKey];
        if (rSum) {
          rSum.actualReward = round2(rSum.actualReward + rb.actualReward);
          rSum.cappedOutAmount = round2(rSum.cappedOutAmount + rb.cappedOutAmount);
        }
      }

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

      for (var k = 0; k < s.bonusRuleSummaries.length; k++) {
        var br = s.bonusRuleSummaries[k];
        if (br.rewardCap === null) {
          br.capStatus = 'unlimited';
          br.remainingCap = null;
          br.capPercent = null;
        } else if (br.rewardCap === 0) {
          br.capStatus = 'reached';
          br.remainingCap = 0;
          br.capPercent = 100;
        } else {
          br.remainingCap = Math.max(0, round2(br.rewardCap - br.actualReward));
          br.capPercent = Math.min(100, round2((br.actualReward / br.rewardCap) * 100));
          if (br.remainingCap <= 0.01) {
            br.capStatus = 'reached';
          } else if (br.capPercent >= 80) {
            br.capStatus = 'warning';
          } else {
            br.capStatus = 'normal';
          }
        }
      }
      delete s._ruleSummaryMap;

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
