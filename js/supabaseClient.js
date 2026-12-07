(function (root) {
  'use strict';

  var TabiNote = (root.TabiNote = root.TabiNote || {});

  /**
   * 產生 12 碼高熵旅程邀請碼（不含容易混淆的 0/O/1/I/l），符合 schema.sql char_length >= 8 規範
   */
  function generateShareCode(prefix) {
    var alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
    var len = 10;
    var code = '';
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      var bytes = new Uint8Array(len);
      crypto.getRandomValues(bytes);
      for (var i = 0; i < len; i++) {
        code += alphabet[bytes[i] % alphabet.length];
      }
    } else {
      for (var j = 0; j < len; j++) {
        code += alphabet[Math.floor(Math.random() * alphabet.length)];
      }
    }
    var p = (prefix || 'tabi').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 6) || 'tabi';
    return p + '-' + code;
  }

  // ---- 資料列 (snake_case) <-> 前端模型 (camelCase) 轉換器 ----

  function tripToRow(trip, shareCode) {
    return {
      share_code: shareCode,
      name: trip.name,
      mode: trip.mode === 'solo' ? 'solo' : 'group',
      theme_color: trip.themeColor || 'matcha',
      start_date: trip.startDate,
      end_date: trip.endDate,
      home_currency: trip.homeCurrency || 'TWD',
      currencies: trip.currencies || {}
    };
  }

  function rowToTrip(row) {
    return {
      name: row.name,
      mode: row.mode === 'solo' ? 'solo' : 'group',
      themeColor: row.theme_color || 'matcha',
      startDate: row.start_date,
      endDate: row.end_date,
      homeCurrency: row.home_currency || 'TWD',
      currencies: row.currencies || TabiNote.constants.DEFAULT_CURRENCIES
    };
  }

  function memberToRow(member, tripId, idx) {
    return {
      id: member.id,
      trip_id: tripId,
      name: member.name,
      color: member.color,
      sort_order: typeof idx === 'number' ? idx : 0
    };
  }

  function rowToMember(row) {
    return {
      id: row.id,
      name: row.name,
      color: row.color
    };
  }

  function paymentMethodToRow(pm, tripId, idx) {
    return {
      id: pm.id,
      trip_id: tripId,
      type: pm.type,
      name: pm.name,
      color: pm.color || '#5C7C6B',
      owner_id: pm.type === 'card' ? (pm.ownerId || null) : null,
      domestic_rate: pm.type === 'card' ? Number(pm.domesticRate || 0) : 0,
      overseas_rate: pm.type === 'card' ? Number(pm.overseasRate || 0) : 0,
      fx_fee_rate: pm.type === 'card' ? Number(pm.fxFeeRate !== undefined ? pm.fxFeeRate : 1.5) : 0,
      reward_cap: pm.type === 'card' && pm.rewardCap !== null && pm.rewardCap !== '' && pm.rewardCap !== undefined
        ? Number(pm.rewardCap)
        : null,
      bonus_rules: pm.type === 'card' && Array.isArray(pm.bonusRules) ? pm.bonusRules : [],
      sort_order: typeof idx === 'number' ? idx : 0
    };
  }

  function rowToPaymentMethod(row) {
    var base = {
      id: row.id,
      type: row.type,
      name: row.name,
      color: row.color || '#5C7C6B'
    };
    if (row.type === 'card') {
      base.ownerId = row.owner_id || null;
      base.domesticRate = Number(row.domestic_rate || 0);
      base.overseasRate = Number(row.overseas_rate || 0);
      base.fxFeeRate = Number(row.fx_fee_rate !== undefined ? row.fx_fee_rate : 1.5);
      base.rewardCap = row.reward_cap !== null && row.reward_cap !== undefined ? Number(row.reward_cap) : null;
      base.bonusRules = Array.isArray(row.bonus_rules) ? row.bonus_rules : [];
    }
    return base;
  }

  function expenseToRow(exp, tripId) {
    return {
      id: exp.id,
      trip_id: tripId,
      date: exp.date,
      title: exp.title,
      category: exp.category,
      auto_categorized: Boolean(exp.autoCategorized),
      amount: Number(exp.amount || 0),
      currency: exp.currency,
      exchange_rate: Number(exp.exchangeRate || 1),
      payer_id: exp.payerId,
      payment_method_id: exp.paymentMethodId,
      split_type: exp.splitType || 'equal_all',
      shares: exp.shares || {},
      note: exp.note || '',
      receipt_photo: exp.receiptPhoto || null,
      receipt_translation: exp.receiptTranslation || null,
      created_at: exp.createdAt || new Date().toISOString()
    };
  }

  function rowToExpense(row) {
    return {
      id: row.id,
      date: row.date,
      title: row.title,
      category: row.category,
      autoCategorized: Boolean(row.auto_categorized),
      amount: Number(row.amount || 0),
      currency: row.currency,
      exchangeRate: Number(row.exchange_rate || 1),
      payerId: row.payer_id,
      paymentMethodId: row.payment_method_id,
      splitType: row.split_type || 'equal_all',
      shares: row.shares || {},
      note: row.note || '',
      receiptPhoto: row.receipt_photo || null,
      receiptTranslation: row.receipt_translation || null,
      createdAt: row.created_at || new Date().toISOString()
    };
  }

  // ---- Supabase SDK 操作封裝 ----

  function hasSdk() {
    return Boolean(root.supabase && typeof root.supabase.createClient === 'function');
  }

  function buildClient(url, anonKey, shareCode) {
    if (!hasSdk()) {
      throw new Error('無法載入 Supabase 函式庫（目前可能處於離線狀態）。');
    }
    var headers = {};
    if (shareCode) {
      headers['x-trip-code'] = shareCode;
    }
    return root.supabase.createClient(url, anonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false
      },
      global: {
        headers: headers
      }
    });
  }

  function testConnection(url, anonKey) {
    return Promise.resolve().then(function () {
      var client = buildClient(url, anonKey, 'healthcheck-probe');
      return client.from('trips').select('id').limit(1).then(function (res) {
        if (res.error) {
          throw new Error(res.error.message || '連線失敗，請檢查 URL、金鑰與 schema.sql 是否已執行。');
        }
        return true;
      });
    });
  }

  function loadTripByShareCode(url, anonKey, shareCode) {
    var cleanCode = String(shareCode || '').trim();
    if (cleanCode.length < 8) {
      return Promise.reject(new Error('邀請碼格式不正確（至少需 8 碼）。'));
    }

    var client = buildClient(url, anonKey, cleanCode);
    return client
      .from('trips')
      .select('*')
      .eq('share_code', cleanCode)
      .maybeSingle()
      .then(function (tripRes) {
        if (tripRes.error) throw new Error(tripRes.error.message);
        if (!tripRes.data) {
          throw new Error('找不到此邀請碼對應的旅程，請確認邀請碼是否正確。');
        }

        var tripRow = tripRes.data;
        var tripId = tripRow.id;

        return Promise.all([
          client.from('trip_members').select('*').eq('trip_id', tripId).order('sort_order', { ascending: true }),
          client.from('payment_methods').select('*').eq('trip_id', tripId).order('sort_order', { ascending: true }),
          client.from('expenses').select('*').eq('trip_id', tripId).order('date', { ascending: false }).order('created_at', { ascending: false }),
          client.from('settled_transfers').select('*').eq('trip_id', tripId)
        ]).then(function (results) {
          for (var i = 0; i < results.length; i++) {
            if (results[i].error) throw new Error(results[i].error.message);
          }

          var settledMap = {};
          (results[3].data || []).forEach(function (r) {
            if (r.is_settled) settledMap[r.transfer_key] = true;
          });

          return {
            cloud: {
              tripId: tripId,
              shareCode: tripRow.share_code
            },
            trip: rowToTrip(tripRow),
            members: (results[0].data || []).map(rowToMember),
            paymentMethods: (results[1].data || []).map(rowToPaymentMethod),
            expenses: (results[2].data || []).map(rowToExpense),
            settledTransfers: settledMap
          };
        });
      });
  }

  function createCloudTrip(url, anonKey, state) {
    var shareCode = generateShareCode('tabi');
    var client = buildClient(url, anonKey, shareCode);

    // 確保上傳至雲端時各子表 ID 具備跨旅程唯一性，避免主鍵碰撞
    var idPrefix = shareCode.replace(/[^a-z0-9]/g, '') + '_';
    var memberIdMap = {};
    var pmIdMap = {};

    var clonedMembers = (state.members || []).map(function (m) {
      var newId = m.id.indexOf(idPrefix) === 0 ? m.id : idPrefix + m.id;
      memberIdMap[m.id] = newId;
      return Object.assign({}, m, { id: newId });
    });

    var clonedPMs = (state.paymentMethods || []).map(function (pm) {
      var newId = pm.id.indexOf(idPrefix) === 0 ? pm.id : idPrefix + pm.id;
      pmIdMap[pm.id] = newId;
      var mappedOwner = pm.ownerId ? (memberIdMap[pm.ownerId] || pm.ownerId) : null;
      return Object.assign({}, pm, { id: newId, ownerId: pm.type === 'card' ? mappedOwner : undefined });
    });

    var clonedExpenses = (state.expenses || []).map(function (exp) {
      var newShares = {};
      Object.keys(exp.shares || {}).forEach(function (k) {
        newShares[memberIdMap[k] || k] = exp.shares[k];
      });
      return Object.assign({}, exp, {
        id: exp.id.indexOf(idPrefix) === 0 ? exp.id : idPrefix + exp.id,
        payerId: memberIdMap[exp.payerId] || exp.payerId,
        paymentMethodId: pmIdMap[exp.paymentMethodId] || exp.paymentMethodId,
        shares: newShares
      });
    });

    var clonedSettled = {};
    Object.keys(state.settledTransfers || {}).forEach(function (key) {
      if (!state.settledTransfers[key]) return;
      var parts = key.split('->');
      if (parts.length === 2) {
        var mappedKey = (memberIdMap[parts[0]] || parts[0]) + '->' + (memberIdMap[parts[1]] || parts[1]);
        clonedSettled[mappedKey] = true;
      }
    });

    return client
      .from('trips')
      .insert(tripToRow(state.trip, shareCode))
      .select('*')
      .single()
      .then(function (tripRes) {
        if (tripRes.error) throw new Error(tripRes.error.message);
        var tripId = tripRes.data.id;

        var tasks = [];
        if (clonedMembers.length > 0) {
          tasks.push(client.from('trip_members').insert(clonedMembers.map(function (m, i) { return memberToRow(m, tripId, i); })));
        }
        if (clonedPMs.length > 0) {
          tasks.push(client.from('payment_methods').insert(clonedPMs.map(function (pm, i) { return paymentMethodToRow(pm, tripId, i); })));
        }
        if (clonedExpenses.length > 0) {
          tasks.push(client.from('expenses').insert(clonedExpenses.map(function (e) { return expenseToRow(e, tripId); })));
        }
        var settledRows = Object.keys(clonedSettled).map(function (k) {
          return { trip_id: tripId, transfer_key: k, is_settled: true };
        });
        if (settledRows.length > 0) {
          tasks.push(client.from('settled_transfers').insert(settledRows));
        }

        return Promise.all(tasks).then(function (results) {
          for (var i = 0; i < results.length; i++) {
            if (results[i].error) throw new Error(results[i].error.message);
          }
          return {
            cloud: { tripId: tripId, shareCode: shareCode },
            trip: state.trip,
            members: clonedMembers,
            paymentMethods: clonedPMs,
            expenses: clonedExpenses,
            settledTransfers: clonedSettled
          };
        });
      });
  }

  function updateTripMeta(url, anonKey, shareCode, tripId, trip) {
    var client = buildClient(url, anonKey, shareCode);
    return client
      .from('trips')
      .update({
        name: trip.name,
        mode: trip.mode === 'solo' ? 'solo' : 'group',
        theme_color: trip.themeColor || 'matcha',
        start_date: trip.startDate,
        end_date: trip.endDate,
        home_currency: trip.homeCurrency,
        currencies: trip.currencies
      })
      .eq('id', tripId)
      .then(function (res) {
        if (res.error) throw new Error(res.error.message);
      });
  }

  function syncMembers(url, anonKey, shareCode, tripId, members) {
    var client = buildClient(url, anonKey, shareCode);
    var rows = (members || []).map(function (m, i) { return memberToRow(m, tripId, i); });
    return client
      .from('trip_members')
      .select('id')
      .eq('trip_id', tripId)
      .then(function (existingRes) {
        if (existingRes.error) throw new Error(existingRes.error.message);
        var keepIds = {};
        rows.forEach(function (r) { keepIds[r.id] = true; });
        var deleteIds = (existingRes.data || [])
          .map(function (r) { return r.id; })
          .filter(function (id) { return !keepIds[id]; });

        var ops = [];
        if (rows.length > 0) {
          ops.push(client.from('trip_members').upsert(rows, { onConflict: 'id' }));
        }
        if (deleteIds.length > 0) {
          ops.push(client.from('trip_members').delete().in('id', deleteIds));
        }
        return Promise.all(ops).then(function (resArr) {
          resArr.forEach(function (r) { if (r.error) throw new Error(r.error.message); });
        });
      });
  }

  function syncPaymentMethods(url, anonKey, shareCode, tripId, paymentMethods) {
    var client = buildClient(url, anonKey, shareCode);
    var rows = (paymentMethods || []).map(function (pm, i) { return paymentMethodToRow(pm, tripId, i); });
    return client
      .from('payment_methods')
      .select('id')
      .eq('trip_id', tripId)
      .then(function (existingRes) {
        if (existingRes.error) throw new Error(existingRes.error.message);
        var keepIds = {};
        rows.forEach(function (r) { keepIds[r.id] = true; });
        var deleteIds = (existingRes.data || [])
          .map(function (r) { return r.id; })
          .filter(function (id) { return !keepIds[id]; });

        var ops = [];
        if (rows.length > 0) {
          ops.push(client.from('payment_methods').upsert(rows, { onConflict: 'id' }));
        }
        if (deleteIds.length > 0) {
          ops.push(client.from('payment_methods').delete().in('id', deleteIds));
        }
        return Promise.all(ops).then(function (resArr) {
          resArr.forEach(function (r) { if (r.error) throw new Error(r.error.message); });
        });
      });
  }

  function upsertExpense(url, anonKey, shareCode, tripId, expense) {
    var client = buildClient(url, anonKey, shareCode);
    return client
      .from('expenses')
      .upsert(expenseToRow(expense, tripId), { onConflict: 'id' })
      .then(function (res) {
        if (res.error) throw new Error(res.error.message);
      });
  }

  function deleteExpense(url, anonKey, shareCode, expenseId) {
    var client = buildClient(url, anonKey, shareCode);
    return client
      .from('expenses')
      .delete()
      .eq('id', expenseId)
      .then(function (res) {
        if (res.error) throw new Error(res.error.message);
      });
  }

  function setSettledTransfer(url, anonKey, shareCode, tripId, transferKey, isSettled) {
    var client = buildClient(url, anonKey, shareCode);
    return client
      .from('settled_transfers')
      .upsert(
        { trip_id: tripId, transfer_key: transferKey, is_settled: Boolean(isSettled) },
        { onConflict: 'trip_id,transfer_key' }
      )
      .then(function (res) {
        if (res.error) throw new Error(res.error.message);
      });
  }

  var activeBroadcastChannels = {};

  function getOrCreateSyncChannel(url, anonKey, shareCode) {
    if (!hasSdk() || !shareCode) return null;
    var key = url + '::' + shareCode;
    if (activeBroadcastChannels[key]) return activeBroadcastChannels[key];
    var client = buildClient(url, anonKey, shareCode);
    var channel = client.channel('tabinote-sync-' + shareCode, {
      config: { broadcast: { self: false } }
    });
    activeBroadcastChannels[key] = { client: client, channel: channel, subscribed: false };
    return activeBroadcastChannels[key];
  }

  function notifyTripUpdated(url, anonKey, shareCode) {
    try {
      var entry = getOrCreateSyncChannel(url, anonKey, shareCode);
      if (!entry) return;
      var sendPing = function () {
        entry.channel.send({
          type: 'broadcast',
          event: 'trip_updated',
          payload: { ts: Date.now() }
        });
      };
      if (entry.subscribed) {
        sendPing();
      } else {
        entry.channel.subscribe(function (status) {
          if (status === 'SUBSCRIBED') {
            entry.subscribed = true;
            sendPing();
          }
        });
      }
    } catch (_) {
      // ignore transient broadcast error
    }
  }

  function subscribeTripChanges(url, anonKey, shareCode, tripId, onChange) {
    if (!hasSdk()) return null;
    var key = url + '::' + shareCode;
    var client = buildClient(url, anonKey, shareCode);
    var channel = client.channel('tabinote-sync-' + shareCode, {
      config: { broadcast: { self: false } }
    });

    channel.on('broadcast', { event: 'trip_updated' }, function () {
      if (typeof onChange === 'function') onChange('broadcast');
    });

    var entry = { client: client, channel: channel, subscribed: false };
    activeBroadcastChannels[key] = entry;

    channel.subscribe(function (status) {
      if (status === 'SUBSCRIBED') {
        entry.subscribed = true;
      }
    });

    return {
      unsubscribe: function () {
        try {
          if (activeBroadcastChannels[key] === entry) {
            delete activeBroadcastChannels[key];
          }
          client.removeChannel(channel);
        } catch (_) {
          // ignore
        }
      }
    };
  }

  TabiNote.supabaseClient = {
    generateShareCode: generateShareCode,
    hasSdk: hasSdk,
    tripToRow: tripToRow,
    rowToTrip: rowToTrip,
    memberToRow: memberToRow,
    rowToMember: rowToMember,
    paymentMethodToRow: paymentMethodToRow,
    rowToPaymentMethod: rowToPaymentMethod,
    expenseToRow: expenseToRow,
    rowToExpense: rowToExpense,
    testConnection: testConnection,
    loadTripByShareCode: loadTripByShareCode,
    createCloudTrip: createCloudTrip,
    updateTripMeta: updateTripMeta,
    syncMembers: syncMembers,
    syncPaymentMethods: syncPaymentMethods,
    upsertExpense: upsertExpense,
    deleteExpense: deleteExpense,
    setSettledTransfer: setSettledTransfer,
    notifyTripUpdated: notifyTripUpdated,
    subscribeTripChanges: subscribeTripChanges
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
