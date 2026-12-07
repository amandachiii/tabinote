(function (root) {
  'use strict';

  var TabiNote = (root.TabiNote = root.TabiNote || {});

  function renderWelcomeView(container, ctx) {
    var ui = TabiNote.ui;
    var esc = ui.escapeHtml;
    var authUser = TabiNote.storage.getAuthUser();
    var cfg = TabiNote.config.getRuntimeSupabaseConfig();
    var hasExistingData = Boolean(ctx.hasExistingData);

    var accountSectionHtml = authUser
      ? '<div class="welcome-user-bar">' +
          '<div style="display:flex;align-items:center;gap:10px;">' +
            (authUser.avatarUrl
              ? '<img src="' + esc(authUser.avatarUrl) + '" alt="" style="width:34px;height:34px;border-radius:50%;object-fit:cover;" />'
              : '<span class="avatar avatar-lg" style="background:var(--accent);">' + esc((authUser.name || 'G').slice(0, 1)) + '</span>') +
            '<div style="text-align:left;">' +
              '<div style="font-weight:700;font-size:0.9rem;">歡迎，' + esc(authUser.name) + '</div>' +
              '<div class="text-soft" style="font-size:0.76rem;">已登入 Google · 新建立的旅程可自動雲端同步</div>' +
            '</div>' +
          '</div>' +
          '<span class="badge badge-accent"><span class="sync-dot online"></span> 雲端就緒</span>' +
        '</div>'
      : (cfg.isConfigured
        ? '<div class="welcome-google-box">' +
            '<button type="button" class="btn btn-google btn-block" id="welcome-google-btn" style="padding:11px 16px;font-size:0.94rem;">' +
              ui.icon('google', 18) + '<span>使用 Google 帳號登入開始（推薦・支援雲端同步）</span>' +
            '</button>' +
            '<p class="text-soft" style="font-size:0.76rem;margin-top:6px;">登入後換手機也能同步你的旅程，且信用卡回饋由資料庫層隔離保護；或直接點下方免登入本機建立。</p>' +
          '</div>'
        : '');

    container.innerHTML =
      '<div class="welcome-shell view-enter">' +
        '<div class="welcome-inner">' +
          '<header class="welcome-hero">' +
            '<div class="welcome-logo">' + ui.icon('book', 28) + '</div>' +
            '<div class="welcome-eyebrow">TRAVEL LEDGER · 旅帳</div>' +
            '<h1 class="welcome-title">旅帳 TabiNote</h1>' +
            '<p class="welcome-desc">輕盈記下每一趟旅程的花費與收據，無論獨旅或旅伴多人分帳，都能從容優雅地一起對帳結算。</p>' +
          '</header>' +

          '<section class="welcome-features">' +
            '<div class="welcome-feat-item">' +
              '<div class="welcome-feat-icon">' + ui.icon('scale', 18) + '</div>' +
              '<strong>旅伴分帳 & 獨旅模式</strong>' +
              '<span>平分、代墊、自訂拆帳與最簡轉帳結算</span>' +
            '</div>' +
            '<div class="welcome-feat-item">' +
              '<div class="welcome-feat-icon">' + ui.icon('translate', 18) + '</div>' +
              '<strong>即時匯率 & 收據翻中文</strong>' +
              '<span>外語收據拍照自動翻譯，還能逐項勾選分帳</span>' +
            '</div>' +
            '<div class="welcome-feat-item">' +
              '<div class="welcome-feat-icon">' + ui.icon('card', 18) + '</div>' +
              '<strong>刷卡人專屬回饋</strong>' +
              '<span>海外手續費與上限追蹤，僅本人可見不平分</span>' +
            '</div>' +
          '</section>' +

          '<section class="card welcome-action-card">' +
            accountSectionHtml +

            '<div class="welcome-primary-actions">' +
              '<button type="button" class="btn btn-primary btn-block" id="welcome-create-trip-btn" style="padding:12px 16px;font-size:0.96rem;">' +
                ui.icon('plus', 18) + '<span>建立我的第一趟旅程</span>' +
              '</button>' +
              (hasExistingData
                ? '<button type="button" class="btn btn-secondary btn-block" id="welcome-enter-existing-btn">回到我目前的旅程帳本</button>'
                : '') +
            '</div>' +

            '<div class="welcome-divider"><span>或是加入朋友已建立的旅程</span></div>' +

            '<div style="display:flex;gap:8px;">' +
              '<input type="text" class="input" id="welcome-join-code" placeholder="輸入旅伴給的邀請碼（例如 tabi-xxxxxxxxxx）" />' +
              '<button type="button" class="btn btn-secondary" id="welcome-join-btn">加入</button>' +
            '</div>' +

            '<div class="welcome-samples">' +
              '<span class="text-soft" style="font-size:0.78rem;">想先逛逛介面再建立嗎？</span>' +
              '<div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center;">' +
                '<button type="button" class="btn btn-soft btn-sm" id="welcome-sample-group">' + ui.icon('sparkles', 14) + ' 體驗東京 5 日旅伴範例</button>' +
                '<button type="button" class="btn btn-soft btn-sm" id="welcome-sample-solo">' + ui.icon('sparkles', 14) + ' 體驗京都 4 日獨旅範例</button>' +
              '</div>' +
            '</div>' +
          '</section>' +

          '<footer class="welcome-footer">' +
            '<span>每段旅程各自獨立保存，支援 7 款日系灰調主題色與手機全螢幕安裝（PWA）</span>' +
          '</footer>' +
        '</div>' +
      '</div>';

    var gBtn = container.querySelector('#welcome-google-btn');
    if (gBtn) gBtn.addEventListener('click', ctx.onGoogleSignIn);

    var createBtn = container.querySelector('#welcome-create-trip-btn');
    if (createBtn) createBtn.addEventListener('click', ctx.onCreateFirstTrip);

    var enterBtn = container.querySelector('#welcome-enter-existing-btn');
    if (enterBtn) enterBtn.addEventListener('click', ctx.onContinueExisting);

    var joinBtn = container.querySelector('#welcome-join-btn');
    if (joinBtn) {
      joinBtn.addEventListener('click', function () {
        var code = (container.querySelector('#welcome-join-code').value || '').trim();
        if (!code) {
          ctx.onToast('請先輸入旅程邀請碼', true);
          return;
        }
        ctx.onJoinByCode(code);
      });
    }

    var sgBtn = container.querySelector('#welcome-sample-group');
    if (sgBtn) sgBtn.addEventListener('click', ctx.onLoadSample);

    var ssBtn = container.querySelector('#welcome-sample-solo');
    if (ssBtn) ssBtn.addEventListener('click', ctx.onLoadSoloSample);
  }

  TabiNote.views = TabiNote.views || {};
  TabiNote.views.renderWelcomeView = renderWelcomeView;
})(typeof globalThis !== 'undefined' ? globalThis : window);
