(function (root) {
  'use strict';

  var TabiNote = (root.TabiNote = root.TabiNote || {});

  function roundTo(val, decimals) {
    var d = typeof decimals === 'number' ? decimals : 2;
    var factor = Math.pow(10, d);
    return Math.round((Number(val || 0) + Number.EPSILON) * factor) / factor;
  }

  /**
   * 使用最大餘數法將總額依權重精準分配，確保加總完全等於 totalAmount
   */
  function allocateExact(totalAmount, weightMap, decimals) {
    var d = typeof decimals === 'number' ? decimals : 2;
    var factor = Math.pow(10, d);
    var totalUnits = Math.round(Number(totalAmount || 0) * factor);
    var ids = Object.keys(weightMap).filter(function (id) {
      return Number(weightMap[id]) > 0;
    });

    var result = {};
    if (ids.length === 0 || totalUnits === 0) {
      return result;
    }

    var totalWeight = ids.reduce(function (acc, id) {
      return acc + Number(weightMap[id]);
    }, 0);

    var items = ids.map(function (id) {
      var exact = (totalUnits * Number(weightMap[id])) / totalWeight;
      var floored = Math.floor(exact);
      return {
        id: id,
        units: floored,
        remainder: exact - floored
      };
    });

    var assigned = items.reduce(function (acc, it) {
      return acc + it.units;
    }, 0);
    var leftover = totalUnits - assigned;

    items.sort(function (a, b) {
      if (b.remainder !== a.remainder) return b.remainder - a.remainder;
      return a.id < b.id ? -1 : 1;
    });

    for (var i = 0; i < leftover; i++) {
      items[i % items.length].units += 1;
    }

    for (var j = 0; j < items.length; j++) {
      result[items[j].id] = items[j].units / factor;
    }
    return result;
  }

  /**
   * 依分帳模式產生各旅伴原幣應負擔金額表 (shares)
   */
  function buildShares(options) {
    var splitType = options.splitType || 'equal_all';
    var totalAmount = Number(options.totalAmount || 0);
    var allMemberIds = options.allMemberIds || [];
    var selectedIds = options.selectedIds || allMemberIds;
    var behalfMemberId = options.behalfMemberId || null;
    var customShares = options.customShares || {};
    var decimals = typeof options.decimals === 'number' ? options.decimals : 2;

    if (totalAmount <= 0 || allMemberIds.length === 0) {
      return {};
    }

    if (splitType === 'personal') {
      var selfId = options.payerId && allMemberIds.indexOf(options.payerId) !== -1
        ? options.payerId
        : allMemberIds[0];
      var own = {};
      own[selfId] = roundTo(totalAmount, decimals);
      return own;
    }

    if (splitType === 'equal_all') {
      var weightsAll = {};
      allMemberIds.forEach(function (id) {
        weightsAll[id] = 1;
      });
      return allocateExact(totalAmount, weightsAll, decimals);
    }

    if (splitType === 'equal_selected') {
      var validSelected = selectedIds.filter(function (id) {
        return allMemberIds.indexOf(id) !== -1;
      });
      if (validSelected.length === 0) validSelected = allMemberIds.slice();
      var weightsSel = {};
      validSelected.forEach(function (id) {
        weightsSel[id] = 1;
      });
      return allocateExact(totalAmount, weightsSel, decimals);
    }

    if (splitType === 'full_behalf') {
      var targetId = behalfMemberId && allMemberIds.indexOf(behalfMemberId) !== -1
        ? behalfMemberId
        : allMemberIds[0];
      var single = {};
      single[targetId] = roundTo(totalAmount, decimals);
      return single;
    }

    // custom: 依使用者填寫金額（僅保留大於 0 的旅伴）
    var customResult = {};
    allMemberIds.forEach(function (id) {
      var v = roundTo(Number(customShares[id] || 0), decimals);
      if (v > 0) {
        customResult[id] = v;
      }
    });
    return customResult;
  }

  function validateCustomShares(totalAmount, customShares, decimals) {
    var d = typeof decimals === 'number' ? decimals : 2;
    var total = roundTo(Number(totalAmount || 0), d);
    var sum = 0;
    Object.keys(customShares || {}).forEach(function (id) {
      var v = Number(customShares[id] || 0);
      if (isFinite(v) && v > 0) sum += v;
    });
    sum = roundTo(sum, d);
    var diff = roundTo(total - sum, d);
    var tolerance = d === 0 ? 0.01 : Math.pow(10, -d) * 0.51;
    return {
      total: total,
      assigned: sum,
      remaining: diff,
      isValid: total > 0 && Math.abs(diff) <= tolerance
    };
  }

  /**
   * 計算每位旅伴的本幣總墊付、總負擔與淨收支
   */
  function calculateBalances(expenses, members, homeCurrency, currencies) {
    var curMod = TabiNote.currency;
    var homeMeta = curMod ? curMod.getCurrencyMeta(currencies, homeCurrency) : { decimals: 0 };
    var homeDecimals = typeof homeMeta.decimals === 'number' ? homeMeta.decimals : 0;

    var map = {};
    var list = (members || []).map(function (m) {
      var row = {
        member: m,
        memberId: m.id,
        paidHome: 0,
        owedHome: 0,
        netHome: 0,
        expenseCountPaid: 0
      };
      map[m.id] = row;
      return row;
    });

    (expenses || []).forEach(function (exp) {
      var homeTotal = curMod
        ? curMod.convertToHome(exp.amount, exp.exchangeRate, homeCurrency, currencies)
        : roundTo(Number(exp.amount || 0) * Number(exp.exchangeRate || 1), homeDecimals);

      if (map[exp.payerId]) {
        map[exp.payerId].paidHome = roundTo(map[exp.payerId].paidHome + homeTotal, homeDecimals);
        map[exp.payerId].expenseCountPaid += 1;
      }

      var shares = exp.shares || {};
      var validWeights = {};
      Object.keys(shares).forEach(function (mid) {
        if (map[mid] && Number(shares[mid]) > 0) {
          validWeights[mid] = Number(shares[mid]);
        }
      });

      // 若 shares 遺失或對應不到旅伴，預設由付款人負擔
      if (Object.keys(validWeights).length === 0 && map[exp.payerId]) {
        validWeights[exp.payerId] = 1;
      }

      var homeShares = allocateExact(homeTotal, validWeights, homeDecimals);
      Object.keys(homeShares).forEach(function (mid) {
        if (map[mid]) {
          map[mid].owedHome = roundTo(map[mid].owedHome + homeShares[mid], homeDecimals);
        }
      });
    });

    list.forEach(function (row) {
      row.netHome = roundTo(row.paidHome - row.owedHome, homeDecimals);
    });

    return list;
  }

  /**
   * 最小轉帳次數化簡演算法 (Debt Simplification)
   * 將所有正淨額（債權人）與負淨額（債務人）貪婪配對，輸出最精簡轉帳方案
   */
  function simplifyDebts(balances, decimals) {
    var d = typeof decimals === 'number' ? decimals : 0;
    var eps = d === 0 ? 0.5 : Math.pow(10, -d) * 0.5;

    var creditors = [];
    var debtors = [];

    (balances || []).forEach(function (b) {
      var net = roundTo(b.netHome, d);
      if (net > eps) {
        creditors.push({ memberId: b.memberId, amount: net });
      } else if (net < -eps) {
        debtors.push({ memberId: b.memberId, amount: Math.abs(net) });
      }
    });

    var transfers = [];

    while (creditors.length > 0 && debtors.length > 0) {
      creditors.sort(function (a, b) { return b.amount - a.amount; });
      debtors.sort(function (a, b) { return b.amount - a.amount; });

      var c = creditors[0];
      var deb = debtors[0];
      var payAmount = roundTo(Math.min(c.amount, deb.amount), d);

      if (payAmount > eps) {
        transfers.push({
          key: deb.memberId + '->' + c.memberId,
          fromId: deb.memberId,
          toId: c.memberId,
          amount: payAmount
        });
      }

      c.amount = roundTo(c.amount - payAmount, d);
      deb.amount = roundTo(deb.amount - payAmount, d);

      if (c.amount <= eps) creditors.shift();
      if (deb.amount <= eps) debtors.shift();
    }

    return transfers;
  }

  /**
   * 判斷目前日期與旅程起訖日關係（未出發 / 進行中 / 已結束可結算）
   */
  function getTripDateStatus(trip, todayStr) {
    var today = todayStr;
    if (!today) {
      var now = new Date();
      var y = now.getFullYear();
      var m = String(now.getMonth() + 1).padStart(2, '0');
      var day = String(now.getDate()).padStart(2, '0');
      today = y + '-' + m + '-' + day;
    }

    var start = (trip && trip.startDate) || today;
    var end = (trip && trip.endDate) || today;

    var startMs = Date.parse(start + 'T00:00:00');
    var endMs = Date.parse(end + 'T00:00:00');
    var todayMs = Date.parse(today + 'T00:00:00');
    var totalDays = Math.max(1, Math.round((endMs - startMs) / 86400000) + 1);

    if (todayMs < startMs) {
      var daysUntil = Math.round((startMs - todayMs) / 86400000);
      return {
        status: 'upcoming',
        label: '距離出發還有 ' + daysUntil + ' 天',
        shortLabel: '行前準備',
        totalDays: totalDays,
        canSettlePrompt: false
      };
    }

    if (todayMs > endMs) {
      return {
        status: 'ended',
        label: '旅程已於 ' + end + ' 結束，可以正式結算囉！',
        shortLabel: '已結束 · 可結算',
        totalDays: totalDays,
        canSettlePrompt: true
      };
    }

    var currentDay = Math.round((todayMs - startMs) / 86400000) + 1;
    var isLastDay = todayMs === endMs;
    return {
      status: isLastDay ? 'last_day' : 'ongoing',
      label: isLastDay
        ? '今天是旅程最後一天（Day ' + currentDay + ' / ' + totalDays + '），準備收尾結算'
        : '旅程進行中 · Day ' + currentDay + ' / ' + totalDays,
      shortLabel: 'Day ' + currentDay + ' / ' + totalDays,
      totalDays: totalDays,
      canSettlePrompt: isLastDay
    };
  }

  /**
   * 產生 LINE 群組友善純文字結算明細
   */
  function generateSettlementText(state, balances, transfers, categoryTotals) {
    var curMod = TabiNote.currency;
    var homeCur = state.trip.homeCurrency || 'TWD';
    var currencies = state.trip.currencies || {};
    var fmt = function (v, opts) {
      return curMod ? curMod.formatMoney(v, homeCur, currencies, opts) : String(v);
    };

    var memberName = {};
    (state.members || []).forEach(function (m) {
      memberName[m.id] = m.name;
    });

    var grandTotal = (balances || []).reduce(function (acc, b) {
      return acc + b.owedHome;
    }, 0);

    var lines = [];
    lines.push('【' + (state.trip.name || '旅遊結算') + '】結算明細');
    lines.push('日期：' + state.trip.startDate + ' ~ ' + state.trip.endDate);
    lines.push('總花費：' + fmt(grandTotal) + '（共 ' + (state.expenses || []).length + ' 筆）');
    lines.push('');

    if (categoryTotals && categoryTotals.length > 0) {
      lines.push('■ 消費類別匯總');
      categoryTotals.forEach(function (c) {
        if (c.totalHome > 0) {
          lines.push('・' + c.label + '：' + fmt(c.totalHome) + ' (' + c.percent.toFixed(1) + '%)');
        }
      });
      lines.push('');
    }

    lines.push('■ 旅伴個人收支');
    (balances || []).forEach(function (b) {
      var netText = b.netHome > 0
        ? '應收 ' + fmt(b.netHome)
        : (b.netHome < 0 ? '應付 ' + fmt(Math.abs(b.netHome)) : '已結平');
      lines.push(
        '・' + b.member.name +
        '｜墊付 ' + fmt(b.paidHome) +
        '｜花費 ' + fmt(b.owedHome) +
        '｜' + netText
      );
    });
    lines.push('');

    lines.push('■ 最簡轉帳建議');
    if (!transfers || transfers.length === 0) {
      lines.push('大家帳目皆已平衡，無須轉帳！');
    } else {
      transfers.forEach(function (t, idx) {
        var settled = state.settledTransfers && state.settledTransfers[t.key];
        var mark = settled ? ' [已結清]' : '';
        lines.push(
          (idx + 1) + '. ' +
          (memberName[t.fromId] || t.fromId) + ' → ' +
          (memberName[t.toId] || t.toId) + '：' +
          fmt(t.amount) + mark
        );
      });
    }

    lines.push('');
    lines.push('— 由 旅帳 TabiNote 自動結算');
    return lines.join('\n');
  }

  /**
   * 依收據逐項品項勾選結果計算每位旅伴應負擔金額，並自動處理稅金／服務費／折扣差額
   * @param {{
   *   items: Array<{ price: number|null, assignees?: string[] }>,
   *   totalAmount: number,
   *   allMemberIds: string[],
   *   unassignedRule?: string, // 'ignore' | 'equal_all' | memberId
   *   diffMode?: string,       // 'proportional' | 'equal'
   *   decimals?: number
   * }} options
   */
  function calculateReceiptItemShares(options) {
    var items = Array.isArray(options.items) ? options.items : [];
    var totalAmount = Number(options.totalAmount || 0);
    var allMemberIds = Array.isArray(options.allMemberIds) ? options.allMemberIds : [];
    var unassignedRule = options.unassignedRule || 'ignore';
    var diffMode = options.diffMode === 'equal' ? 'equal' : 'proportional';
    var decimals = typeof options.decimals === 'number' ? options.decimals : 0;

    var rawTotals = {};
    allMemberIds.forEach(function (id) { rawTotals[id] = 0; });

    var itemsSubtotal = 0;
    var assignedCount = 0;
    var unassignedCount = 0;
    var validPricedCount = 0;

    items.forEach(function (it) {
      var price = Number(it && it.price);
      if (!isFinite(price) || price === 0) return;
      validPricedCount += 1;

      var owners = Array.isArray(it.assignees)
        ? it.assignees.filter(function (id) { return allMemberIds.indexOf(id) !== -1; })
        : [];

      if (owners.length === 0) {
        if (unassignedRule === 'equal_all') {
          owners = allMemberIds.slice();
        } else if (unassignedRule !== 'ignore' && allMemberIds.indexOf(unassignedRule) !== -1) {
          owners = [unassignedRule];
        }
      }

      if (owners.length === 0) {
        unassignedCount += 1;
        return;
      }

      assignedCount += 1;
      itemsSubtotal += price;
      var perOwner = price / owners.length;
      owners.forEach(function (mid) {
        rawTotals[mid] += perOwner;
      });
    });

    // 若單人被套用折扣導致小計略小於 0，底限保護為 0
    allMemberIds.forEach(function (id) {
      if (rawTotals[id] < 0) rawTotals[id] = 0;
    });

    itemsSubtotal = roundTo(itemsSubtotal, decimals);
    var targetTotal = totalAmount > 0 ? totalAmount : itemsSubtotal;
    var diff = roundTo(targetTotal - itemsSubtotal, decimals);

    var participantIds = allMemberIds.filter(function (id) { return rawTotals[id] > 0; });
    if (participantIds.length === 0 || !(targetTotal > 0)) {
      return {
        shares: {},
        memberItemSubtotals: rawTotals,
        itemsSubtotal: itemsSubtotal,
        targetTotal: targetTotal,
        diff: diff,
        validPricedCount: validPricedCount,
        assignedCount: assignedCount,
        unassignedCount: unassignedCount,
        isReady: false
      };
    }

    var shares;
    if (diffMode === 'equal' && Math.abs(diff) > 0.0001) {
      // 差額由參與者均分，再確保不低於 0 且總和精準等於 targetTotal
      var equalAdj = diff / participantIds.length;
      var adjustedWeights = {};
      participantIds.forEach(function (id) {
        adjustedWeights[id] = Math.max(0.0001, rawTotals[id] + equalAdj);
      });
      shares = allocateExact(targetTotal, adjustedWeights, decimals);
    } else {
      // 依各人品項金額比例分攤稅金／服務費／折扣（精準無尾差）
      var propWeights = {};
      participantIds.forEach(function (id) {
        propWeights[id] = rawTotals[id];
      });
      shares = allocateExact(targetTotal, propWeights, decimals);
    }

    var roundedSubtotals = {};
    participantIds.forEach(function (id) {
      roundedSubtotals[id] = roundTo(rawTotals[id], decimals);
    });

    return {
      shares: shares,
      memberItemSubtotals: roundedSubtotals,
      itemsSubtotal: itemsSubtotal,
      targetTotal: targetTotal,
      diff: diff,
      validPricedCount: validPricedCount,
      assignedCount: assignedCount,
      unassignedCount: unassignedCount,
      isReady: true
    };
  }

  TabiNote.settlement = {
    allocateExact: allocateExact,
    buildShares: buildShares,
    validateCustomShares: validateCustomShares,
    calculateReceiptItemShares: calculateReceiptItemShares,
    calculateBalances: calculateBalances,
    simplifyDebts: simplifyDebts,
    getTripDateStatus: getTripDateStatus,
    generateSettlementText: generateSettlementText
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
