(function (root) {
  'use strict';

  var TabiNote = (root.TabiNote = root.TabiNote || {});
  var authClientCache = { key: null, client: null };
  var activeBroadcastChannels = {};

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

  function tripToRow(trip, shareCode, createdBy) {
    var row = {
      share_code: shareCode,
      name: trip.name,
      mode: trip.mode === 'solo' ? 'solo' : 'group',
      theme_color: trip.themeColor || 'matcha',
      start_date: trip.startDate,
      end_date: trip.endDate,
      home_currency: trip.homeCurrency || 'TWD',
      currencies: trip.currencies || {}
    };
    if (createdBy) row.created_by = createdBy;
    return row;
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

  function paymentMethodToRow(pm, tripId, idx, ownerUserId) {
    return {
      id: pm.id,
      trip_id: tripId,
      type: pm.type,
      name: pm.name,
      color: pm.color || '#5C7C6B',
      owner_id: pm.type === 'card' ? (pm.ownerId || null) : null,
      owner_user_id: pm.type === 'card' ? (pm.ownerUserId || ownerUserId || null) : null,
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
      base.ownerUserId = row.owner_user_id || null;
      base.domesticRate = Number(row.domestic_rate || 0);
      base.overseasRate = Number(row.overseas_rate || 0);
      base.fxFeeRate = Number(row.fx_fee_rate !== undefined ? row.fx_fee_rate : 1.5);
      base.rewardCap = row.reward_cap !== null && row.reward_cap !== undefined ? Number(row.reward_cap) : null;
      base.bonusRules = Array.isArray(row.bonus_rules) ? row.bonus_rules : [];
    }
    return base;
  }

  function expenseToRow(exp, tripId, currentUserId) {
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
      private_owner_id: exp.isPrivate ? (exp.privateOwnerId || currentUserId || null) : null,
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
      isPrivate: Boolean(row.private_owner_id),
      privateOwnerId: row.private_owner_id || null,
      createdAt: row.created_at || new Date().toISOString()
    };
  }

  function normalizeAuthUser(user) {
    if (!user) return null;
    var meta = user.user_metadata || {};
    return {
      id: user.id,
      email: user.email || '',
      name: meta.full_name || meta.name || (user.email ? user.email.split('@')[0] : '旅人'),
      avatarUrl: meta.avatar_url || meta.picture || ''
    };
  }

  // ---- Supabase Auth 與單例 Client ----

  function hasSdk() {
    return Boolean(root.supabase && typeof root.supabase.createClient === 'function');
  }

  function getAuthClient(url, anonKey) {
    if (!hasSdk()) {
      throw new Error('無法載入 Supabase 函式庫（目前可能處於離線狀態）。');
    }
    var cacheKey = url + '::' + anonKey;
    if (authClientCache.key === cacheKey && authClientCache.client) {
      return authClientCache.client;
    }
    var client = root.supabase.createClient(url, anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'pkce'
      }
    });
    authClientCache = { key: cacheKey, client: client };
    return client;
  }

  function getCurrentSession(url, anonKey) {
    if (!hasSdk() || !url || !anonKey) {
      return Promise.resolve({ session: null, user: null });
    }
    var client = getAuthClient(url, anonKey);
    return client.auth.getSession().then(function (res) {
      if (res.error) return { session: null, user: null };
      var session = res.data && res.data.session;
      return {
        session: session || null,
        user: normalizeAuthUser(session && session.user)
      };
    });
  }

  function requireSession(url, anonKey) {
    return getCurrentSession(url, anonKey).then(function (info) {
      if (!info.session || !info.user) {
        throw new Error('請先使用 Google 帳號登入後再進行雲端同步。');
      }
      return info;
    });
  }

  function getOAuthRedirectUrl() {
    if (typeof window === 'undefined' || !window.location) return undefined;
    if (window.location.protocol === 'file:') {
      throw new Error('Google 登入需要透過 https:// 或 http://localhost 開啟網頁。');
    }
    // 保留乾淨的 origin + pathname（不帶殘留 query），避免與 OAuth callback code 衝突
    return window.location.origin + window.location.pathname;
  }

  function signInWithGoogle(url, anonKey) {
    return Promise.resolve().then(function () {
      var client = getAuthClient(url, anonKey);
      var redirectTo = getOAuthRedirectUrl();
      return client.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: redirectTo,
          queryParams: {
            prompt: 'select_account'
          }
        }
      }).then(function (res) {
        if (res.error) throw new Error(res.error.message || 'Google 登入啟動失敗');
        return res.data;
      });
    });
  }

  function signOut(url, anonKey) {
    if (!hasSdk() || !url || !anonKey) return Promise.resolve();
    var client = getAuthClient(url, anonKey);
    return client.auth.signOut().then(function (res) {
      if (res.error) throw new Error(res.error.message);
    });
  }

  function onAuthStateChange(url, anonKey, callback) {
    if (!hasSdk() || !url || !anonKey) return null;
    var client = getAuthClient(url, anonKey);
    var res = client.auth.onAuthStateChange(function (event, session) {
      if (typeof callback === 'function') {
        callback(event, normalizeAuthUser(session && session.user), session || null);
      }
    });
    return res && res.data && res.data.subscription ? res.data.subscription : null;
  }

  function testConnection(url, anonKey) {
    return getCurrentSession(url, anonKey).then(function (info) {
      // 只要 auth.getSession 正常回覆即代表專案與金鑰可通；若已登入順便測一張表
      if (!info.user) return { ok: true, signedIn: false };
      var client = getAuthClient(url, anonKey);
      return client.from('trips').select('id').limit(1).then(function (res) {
        if (res.error) throw new Error(res.error.message);
        return { ok: true, signedIn: true, user: info.user };
      });
    });
  }

  // ---- 雲端旅程 CRUD（嚴格 Auth + RLS） ----

  function loadTripById(url, anonKey, tripId) {
    return requireSession(url, anonKey).then(function (info) {
      var client = getAuthClient(url, anonKey);
      return client
        .from('trips')
        .select('*')
        .eq('id', tripId)
        .maybeSingle()
        .then(function (tripRes) {
          if (tripRes.error) throw new Error(tripRes.error.message);
          if (!tripRes.data) {
            throw new Error('找不到此旅程或你沒有存取權限。');
          }
          var tripRow = tripRes.data;
          return Promise.all([
            client.from('trip_members').select('*').eq('trip_id', tripId).order('sort_order', { ascending: true }),
            client.from('payment_methods').select('*').eq('trip_id', tripId).order('sort_order', { ascending: true }),
            client.from('expenses').select('*').eq('trip_id', tripId).order('date', { ascending: false }).order('created_at', { ascending: false }),
            client.from('settled_transfers').select('*').eq('trip_id', tripId),
            client.from('trip_users').select('member_id').eq('trip_id', tripId).eq('user_id', info.user.id).maybeSingle()
          ]).then(function (results) {
            for (var i = 0; i < 4; i++) {
              if (results[i].error) throw new Error(results[i].error.message);
            }

            var settledMap = {};
            (results[3].data || []).forEach(function (r) {
              if (r.is_settled) settledMap[r.transfer_key] = true;
            });

            var myMemberId = (results[4] && !results[4].error && results[4].data && results[4].data.member_id) || null;

            return {
              cloud: {
                tripId: tripId,
                shareCode: tripRow.share_code,
                myMemberId: myMemberId,
                isOwner: Boolean(tripRow.created_by && info.user && tripRow.created_by === info.user.id)
              },
              trip: rowToTrip(tripRow),
              members: (results[0].data || []).map(rowToMember),
              paymentMethods: (results[1].data || []).map(rowToPaymentMethod),
              expenses: (results[2].data || []).map(rowToExpense),
              settledTransfers: settledMap
            };
          });
        });
    });
  }

  /**
   * 透過邀請碼加入旅伴的雲端旅程（須先 Google 登入，由 SECURITY INVOKER RPC 驗證邀請碼後寫入 trip_users）
   */
  function loadTripByShareCode(url, anonKey, shareCode) {
    var cleanCode = String(shareCode || '').trim();
    if (cleanCode.length < 8) {
      return Promise.reject(new Error('邀請碼格式不正確（至少需 8 碼）。'));
    }

    return requireSession(url, anonKey).then(function (info) {
      // 攜帶目前登入者的 JWT 與 x-trip-code 標頭呼叫 SECURITY INVOKER RPC 加入 trip_users
      var joinClient = root.supabase.createClient(url, anonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
        global: {
          headers: {
            Authorization: 'Bearer ' + info.session.access_token,
            'x-trip-code': cleanCode
          }
        }
      });

      return joinClient.rpc('join_trip_by_code', { p_share_code: cleanCode }).then(function (rpcRes) {
        if (rpcRes.error) {
          var msg = rpcRes.error.message || '';
          if (msg.indexOf('Trip not found') !== -1) {
            throw new Error('找不到此邀請碼對應的旅程，請確認邀請碼是否正確。');
          }
          throw new Error(msg || '無法加入此旅程');
        }
        var tripId = rpcRes.data;
        if (!tripId) {
          throw new Error('找不到此邀請碼對應的旅程。');
        }
        return loadTripById(url, anonKey, tripId);
      });
    });
  }

  /**
   * 列出目前登入 Google 帳號名下所有已建立與已加入的雲端旅程
   */
  function listMyCloudTrips(url, anonKey) {
    return requireSession(url, anonKey).then(function () {
      var client = getAuthClient(url, anonKey);
      return client
        .from('trips')
        .select('*')
        .order('updated_at', { ascending: false })
        .then(function (res) {
          if (res.error) throw new Error(res.error.message);
          var rows = res.data || [];
          return Promise.all(
            rows.map(function (r) {
              return loadTripById(url, anonKey, r.id).catch(function () { return null; });
            })
          ).then(function (loaded) {
            return loaded.filter(Boolean);
          });
        });
    });
  }

  function createCloudTrip(url, anonKey, state) {
    return requireSession(url, anonKey).then(function (info) {
      var userId = info.user.id;
      var shareCode = generateShareCode('tabi');
      var client = getAuthClient(url, anonKey);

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
        return Object.assign({}, pm, {
          id: newId,
          ownerId: pm.type === 'card' ? mappedOwner : undefined,
          ownerUserId: pm.type === 'card' ? userId : undefined
        });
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
        .insert(tripToRow(state.trip, shareCode, userId))
        .select('*')
        .single()
        .then(function (tripRes) {
          if (tripRes.error) throw new Error(tripRes.error.message);
          var tripId = tripRes.data.id;

          var initialMemberId = clonedMembers[0] ? clonedMembers[0].id : null;
          // 先將建立者寫入 trip_users，確保後續子表 RLS 驗證通過
          return client
            .from('trip_users')
            .insert({ trip_id: tripId, user_id: userId, role: 'owner', member_id: initialMemberId })
            .then(function (tuRes) {
              if (tuRes.error) throw new Error(tuRes.error.message);

              var tasks = [];
              if (clonedMembers.length > 0) {
                tasks.push(client.from('trip_members').insert(clonedMembers.map(function (m, i) { return memberToRow(m, tripId, i); })));
              }
              if (clonedPMs.length > 0) {
                tasks.push(client.from('payment_methods').insert(clonedPMs.map(function (pm, i) { return paymentMethodToRow(pm, tripId, i, userId); })));
              }
              if (clonedExpenses.length > 0) {
                tasks.push(client.from('expenses').insert(clonedExpenses.map(function (e) { return expenseToRow(e, tripId, userId); })));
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
                  cloud: { tripId: tripId, shareCode: shareCode, myMemberId: initialMemberId, isOwner: true },
                  trip: state.trip,
                  members: clonedMembers,
                  paymentMethods: clonedPMs,
                  expenses: clonedExpenses,
                  settledTransfers: clonedSettled
                };
              });
            });
        });
    });
  }

  function updateTripMeta(url, anonKey, shareCode, tripId, trip) {
    return requireSession(url, anonKey).then(function () {
      var client = getAuthClient(url, anonKey);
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
    });
  }

  function syncMembers(url, anonKey, shareCode, tripId, members) {
    return requireSession(url, anonKey).then(function () {
      var client = getAuthClient(url, anonKey);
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
    });
  }

  function syncPaymentMethods(url, anonKey, shareCode, tripId, paymentMethods) {
    return requireSession(url, anonKey).then(function (info) {
      var userId = info.user.id;
      var client = getAuthClient(url, anonKey);
      // 僅同步共用方式（現金／行動支付）以及屬於目前登入者自己的信用卡（資料庫 RLS 亦強制保護）
      var rows = (paymentMethods || [])
        .filter(function (pm) {
          return pm.type !== 'card' || !pm.ownerUserId || pm.ownerUserId === userId;
        })
        .map(function (pm, i) {
          return paymentMethodToRow(pm, tripId, i, userId);
        });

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
    });
  }

  function upsertExpense(url, anonKey, shareCode, tripId, expense) {
    return requireSession(url, anonKey).then(function (info) {
      var client = getAuthClient(url, anonKey);
      return client
        .from('expenses')
        .upsert(expenseToRow(expense, tripId, info.user.id), { onConflict: 'id' })
        .then(function (res) {
          if (res.error) throw new Error(res.error.message);
        });
    });
  }

  function deleteExpense(url, anonKey, shareCode, expenseId) {
    return requireSession(url, anonKey).then(function () {
      var client = getAuthClient(url, anonKey);
      return client
        .from('expenses')
        .delete()
        .eq('id', expenseId)
        .then(function (res) {
          if (res.error) throw new Error(res.error.message);
        });
    });
  }

  function setSettledTransfer(url, anonKey, shareCode, tripId, transferKey, isSettled) {
    return requireSession(url, anonKey).then(function () {
      var client = getAuthClient(url, anonKey);
      return client
        .from('settled_transfers')
        .upsert(
          { trip_id: tripId, transfer_key: transferKey, is_settled: Boolean(isSettled) },
          { onConflict: 'trip_id,transfer_key' }
        )
        .then(function (res) {
          if (res.error) throw new Error(res.error.message);
        });
    });
  }

  function updateMyTripMember(url, anonKey, tripId, memberId) {
    return requireSession(url, anonKey).then(function (info) {
      var client = getAuthClient(url, anonKey);
      return client
        .from('trip_users')
        .update({ member_id: memberId || null })
        .eq('trip_id', tripId)
        .eq('user_id', info.user.id)
        .then(function (res) {
          if (res.error) throw new Error(res.error.message);
        });
    });
  }

  function userCardToRow(card, userId, idx) {
    return {
      user_id: userId,
      id: card.accountCardId || card.id || ('uc_' + Date.now().toString(36) + '_' + idx),
      name: (card.name || '').trim() || ('信用卡 ' + (idx + 1)),
      color: card.color || '#5C7C6B',
      domestic_rate: Number(card.domesticRate || 0),
      overseas_rate: Number(card.overseasRate || 0),
      fx_fee_rate: Number(card.fxFeeRate !== undefined ? card.fxFeeRate : 1.5),
      reward_cap: card.rewardCap !== null && card.rewardCap !== '' && card.rewardCap !== undefined
        ? Number(card.rewardCap)
        : null,
      bonus_rules: Array.isArray(card.bonusRules) ? card.bonusRules : [],
      sort_order: typeof idx === 'number' ? idx : 0,
      updated_at: new Date().toISOString()
    };
  }

  function rowToUserCard(row) {
    return {
      id: row.id,
      accountCardId: row.id,
      type: 'card',
      name: row.name,
      color: row.color || '#5C7C6B',
      ownerUserId: row.user_id || null,
      domesticRate: Number(row.domestic_rate || 0),
      overseasRate: Number(row.overseas_rate || 0),
      fxFeeRate: Number(row.fx_fee_rate !== undefined ? row.fx_fee_rate : 1.5),
      rewardCap: row.reward_cap !== null && row.reward_cap !== undefined ? Number(row.reward_cap) : null,
      bonusRules: Array.isArray(row.bonus_rules) ? row.bonus_rules : [],
      updatedAt: row.updated_at || null
    };
  }

  function listMyAccountCards(url, anonKey) {
    return requireSession(url, anonKey).then(function (info) {
      var client = getAuthClient(url, anonKey);
      return client
        .from('user_cards')
        .select('*')
        .eq('user_id', info.user.id)
        .order('sort_order', { ascending: true })
        .then(function (res) {
          if (res.error) throw new Error(res.error.message);
          return (res.data || []).map(rowToUserCard);
        });
    });
  }

  function syncMyAccountCards(url, anonKey, cards) {
    return requireSession(url, anonKey).then(function (info) {
      var userId = info.user.id;
      var client = getAuthClient(url, anonKey);
      var rows = (cards || [])
        .filter(function (c) { return c && c.type === 'card'; })
        .map(function (c, i) { return userCardToRow(c, userId, i); });

      return client
        .from('user_cards')
        .select('id')
        .eq('user_id', userId)
        .then(function (existingRes) {
          if (existingRes.error) throw new Error(existingRes.error.message);
          var keepIds = {};
          rows.forEach(function (r) { keepIds[r.id] = true; });
          var deleteIds = (existingRes.data || [])
            .map(function (r) { return r.id; })
            .filter(function (id) { return !keepIds[id]; });

          var ops = [];
          if (rows.length > 0) {
            ops.push(client.from('user_cards').upsert(rows, { onConflict: 'user_id,id' }));
          }
          if (deleteIds.length > 0) {
            ops.push(client.from('user_cards').delete().eq('user_id', userId).in('id', deleteIds));
          }
          return Promise.all(ops).then(function (resArr) {
            resArr.forEach(function (r) { if (r.error) throw new Error(r.error.message); });
            return rows.map(rowToUserCard);
          });
        });
    });
  }

  function removeCloudTrip(url, anonKey, tripId) {
    return requireSession(url, anonKey).then(function (info) {
      var client = getAuthClient(url, anonKey);
      return client
        .from('trips')
        .select('id, created_by')
        .eq('id', tripId)
        .maybeSingle()
        .then(function (tripRes) {
          if (tripRes.error) throw new Error(tripRes.error.message);
          if (!tripRes.data) {
            return client
              .from('trip_users')
              .delete()
              .eq('trip_id', tripId)
              .eq('user_id', info.user.id)
              .then(function () { return { action: 'deleted' }; });
          }
          if (tripRes.data.created_by === info.user.id) {
            return client
              .from('trips')
              .delete()
              .eq('id', tripId)
              .eq('created_by', info.user.id)
              .then(function (res) {
                if (res.error) throw new Error(res.error.message);
                return { action: 'deleted' };
              });
          }
          return client
            .from('trip_users')
            .delete()
            .eq('trip_id', tripId)
            .eq('user_id', info.user.id)
            .then(function (res) {
              if (res.error) throw new Error(res.error.message);
              return { action: 'left' };
            });
        });
    });
  }

  // ---- Realtime Broadcast 即時同步 ----

  function getOrCreateSyncChannel(url, anonKey, shareCode) {
    if (!hasSdk() || !shareCode) return null;
    var key = url + '::' + shareCode;
    if (activeBroadcastChannels[key]) return activeBroadcastChannels[key];
    var client = getAuthClient(url, anonKey);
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
    if (!hasSdk() || !shareCode) return null;
    var key = url + '::' + shareCode;
    var client = getAuthClient(url, anonKey);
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
    getCurrentSession: getCurrentSession,
    signInWithGoogle: signInWithGoogle,
    signOut: signOut,
    onAuthStateChange: onAuthStateChange,
    testConnection: testConnection,
    loadTripById: loadTripById,
    loadTripByShareCode: loadTripByShareCode,
    listMyCloudTrips: listMyCloudTrips,
    createCloudTrip: createCloudTrip,
    updateTripMeta: updateTripMeta,
    syncMembers: syncMembers,
    syncPaymentMethods: syncPaymentMethods,
    upsertExpense: upsertExpense,
    deleteExpense: deleteExpense,
    setSettledTransfer: setSettledTransfer,
    updateMyTripMember: updateMyTripMember,
    listMyAccountCards: listMyAccountCards,
    syncMyAccountCards: syncMyAccountCards,
    removeCloudTrip: removeCloudTrip,
    notifyTripUpdated: notifyTripUpdated,
    subscribeTripChanges: subscribeTripChanges
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
