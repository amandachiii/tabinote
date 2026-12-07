(function (root) {
  'use strict';

  var TabiNote = (root.TabiNote = root.TabiNote || {});

  /**
   * 互動式 SVG 甜甜圈圓餅圖（無外部依賴）
   * @param {HTMLElement} container
   * @param {Array<{id:string,label:string,color:string,totalHome:number,percent:number,count:number}>} items
   * @param {{ totalFormatted:string, formatMoney:Function }} opts
   */
  function renderDonutChart(container, items, opts) {
    var esc = TabiNote.ui.escapeHtml;
    var activeItems = (items || []).filter(function (it) { return it.totalHome > 0; });

    if (activeItems.length === 0) {
      container.innerHTML = '<div class="text-muted" style="padding:28px 0;text-align:center;">尚無消費紀錄可供統計</div>';
      return;
    }

    var size = 220;
    var cx = size / 2;
    var cy = size / 2;
    var radius = 78;
    var strokeWidth = 30;
    var circumference = 2 * Math.PI * radius;

    var cumulative = 0;
    var segmentsHtml = activeItems.map(function (it) {
      var fraction = it.percent / 100;
      var dashLen = Math.max(2, fraction * circumference - (activeItems.length > 1 ? 2.5 : 0));
      var dashOffset = -cumulative * circumference;
      cumulative += fraction;

      return (
        '<circle class="donut-segment" data-cat-id="' + esc(it.id) + '" ' +
        'cx="' + cx + '" cy="' + cy + '" r="' + radius + '" ' +
        'fill="none" stroke="' + esc(it.color) + '" stroke-width="' + strokeWidth + '" ' +
        'stroke-dasharray="' + dashLen.toFixed(2) + ' ' + circumference.toFixed(2) + '" ' +
        'stroke-dashoffset="' + dashOffset.toFixed(2) + '" ' +
        'transform="rotate(-90 ' + cx + ' ' + cy + ')" />'
      );
    }).join('');

    var legendHtml = activeItems.map(function (it) {
      var isSel = opts.selectedId === it.id;
      return (
        '<div class="legend-row' + (isSel ? ' selected-cat' : '') + '" data-cat-id="' + esc(it.id) + '" role="button" tabindex="0">' +
          '<div class="legend-left">' +
            '<span class="legend-swatch" style="background:' + esc(it.color) + ';"></span>' +
            '<div>' +
              '<div style="font-size:0.88rem;font-weight:600;">' + esc(it.label) + '</div>' +
              '<div style="font-size:0.74rem;color:var(--text-muted);">' + it.count + ' 筆消費 · ' + (isSel ? '已展開明細' : '點選展開') + '</div>' +
            '</div>' +
          '</div>' +
          '<div class="legend-right">' +
            '<span class="num" style="font-weight:700;font-size:0.9rem;">' + esc(opts.formatMoney(it.totalHome)) + '</span>' +
            '<span class="badge badge-neutral num" style="min-width:52px;justify-content:center;">' + it.percent.toFixed(1) + '%</span>' +
          '</div>' +
        '</div>'
      );
    }).join('');

    container.innerHTML =
      '<div class="donut-layout">' +
        '<div class="donut-wrap">' +
          '<svg viewBox="0 0 ' + size + ' ' + size + '" width="' + size + '" height="' + size + '" role="img" aria-label="消費類別圓餅圖">' +
            '<circle cx="' + cx + '" cy="' + cy + '" r="' + radius + '" fill="none" stroke="#EFECE4" stroke-width="' + strokeWidth + '" />' +
            segmentsHtml +
          '</svg>' +
          '<div class="donut-center">' +
            '<div class="donut-center-label" data-center-label>總支出</div>' +
            '<div class="donut-center-value num" data-center-value>' + esc(opts.totalFormatted) + '</div>' +
            '<div class="donut-center-sub" data-center-sub>點選類別展開明細</div>' +
          '</div>' +
        '</div>' +
        '<div class="legend-list">' + legendHtml + '</div>' +
      '</div>';

    var centerLabel = container.querySelector('[data-center-label]');
    var centerValue = container.querySelector('[data-center-value]');
    var centerSub = container.querySelector('[data-center-sub]');
    var segs = container.querySelectorAll('.donut-segment');
    var rows = container.querySelectorAll('.legend-row');
    var itemById = {};
    activeItems.forEach(function (it) { itemById[it.id] = it; });

    var lockedId = opts.selectedId && itemById[opts.selectedId] ? opts.selectedId : null;

    function highlight(catId) {
      if (!catId || !itemById[catId]) {
        centerLabel.textContent = '總支出';
        centerValue.textContent = opts.totalFormatted;
        centerSub.textContent = '點選類別展開明細';
        segs.forEach(function (s) { s.style.opacity = '1'; s.setAttribute('stroke-width', String(strokeWidth)); });
        rows.forEach(function (r) { r.classList.remove('highlighted'); });
        return;
      }

      var item = itemById[catId];
      centerLabel.textContent = item.label;
      centerValue.textContent = opts.formatMoney(item.totalHome);
      centerSub.textContent = item.percent.toFixed(1) + '% · ' + item.count + ' 筆';

      segs.forEach(function (s) {
        var match = s.getAttribute('data-cat-id') === catId;
        s.style.opacity = match ? '1' : '0.32';
        s.setAttribute('stroke-width', match ? String(strokeWidth + 4) : String(strokeWidth));
      });
      rows.forEach(function (r) {
        r.classList.toggle('highlighted', r.getAttribute('data-cat-id') === catId);
      });
    }

    if (lockedId) {
      highlight(lockedId);
    }

    function toggleSelect(id) {
      var nextId = lockedId === id ? null : id;
      lockedId = nextId;
      highlight(lockedId);
      if (typeof opts.onSelect === 'function') {
        opts.onSelect(nextId);
      }
    }

    segs.forEach(function (s) {
      var id = s.getAttribute('data-cat-id');
      s.addEventListener('mouseenter', function () { if (!lockedId) highlight(id); });
      s.addEventListener('mouseleave', function () { if (!lockedId) highlight(null); });
      s.addEventListener('click', function () { toggleSelect(id); });
    });

    rows.forEach(function (r) {
      var id = r.getAttribute('data-cat-id');
      r.addEventListener('mouseenter', function () { if (!lockedId) highlight(id); });
      r.addEventListener('mouseleave', function () { if (!lockedId) highlight(null); });
      r.addEventListener('click', function () { toggleSelect(id); });
      r.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          toggleSelect(id);
        }
      });
    });
  }

  /**
   * 每日花費 SVG 長條圖
   */
  function renderDailyBarChart(container, dailyItems, opts) {
    var esc = TabiNote.ui.escapeHtml;
    if (!dailyItems || dailyItems.length === 0) {
      container.innerHTML = '<div class="text-muted" style="padding:24px 0;text-align:center;">尚無每日花費資料</div>';
      return;
    }

    var maxVal = Math.max.apply(null, dailyItems.map(function (d) { return d.totalHome; })) || 1;
    var barWidth = 42;
    var gap = 22;
    var padX = 22;
    var topPad = 28;
    var chartHeight = 136;
    var bottomPad = 36;
    var totalWidth = Math.max(320, padX * 2 + dailyItems.length * barWidth + Math.max(0, dailyItems.length - 1) * gap);
    var totalHeight = topPad + chartHeight + bottomPad;

    var barsSvg = dailyItems.map(function (d, idx) {
      var h = Math.max(6, Math.round((d.totalHome / maxVal) * chartHeight));
      var x = padX + idx * (barWidth + gap);
      var y = topPad + (chartHeight - h);
      var isPeak = d.totalHome === maxVal && dailyItems.length > 1;
      var fill = isPeak ? '#C97D60' : 'var(--accent)';
      var shortDate = d.date.slice(5).replace('-', '/');

      return (
        '<g>' +
          '<rect x="' + x + '" y="' + y + '" width="' + barWidth + '" height="' + h + '" rx="8" fill="' + fill + '" opacity="' + (isPeak ? '0.95' : '0.82') + '"/>' +
          '<text x="' + (x + barWidth / 2) + '" y="' + (y - 7) + '" text-anchor="middle" font-size="10.5" font-weight="600" fill="#4B504C" class="num">' +
            esc(opts.formatShort(d.totalHome)) +
          '</text>' +
          '<text x="' + (x + barWidth / 2) + '" y="' + (topPad + chartHeight + 17) + '" text-anchor="middle" font-size="11" fill="#6A6F68" class="num">' +
            esc(shortDate) +
          '</text>' +
          '<text x="' + (x + barWidth / 2) + '" y="' + (topPad + chartHeight + 31) + '" text-anchor="middle" font-size="10" fill="#939890">' +
            d.count + '筆' +
          '</text>' +
        '</g>'
      );
    }).join('');

    container.innerHTML =
      '<div class="bar-chart-wrap">' +
        '<svg viewBox="0 0 ' + totalWidth + ' ' + totalHeight + '" width="100%" style="min-width:' + Math.min(totalWidth, 420) + 'px;max-height:220px;" role="img" aria-label="每日花費長條圖">' +
          '<line x1="12" y1="' + (topPad + chartHeight) + '" x2="' + (totalWidth - 12) + '" y2="' + (topPad + chartHeight) + '" stroke="#E8E2D9" stroke-width="1"/>' +
          barsSvg +
        '</svg>' +
      '</div>';
  }

  /**
   * 個人墊付 vs 實際花費對比圖
   */
  function renderMemberComparisonChart(container, balances, opts) {
    var esc = TabiNote.ui.escapeHtml;
    var ui = TabiNote.ui;
    if (!balances || balances.length === 0) {
      container.innerHTML = '<div class="text-muted" style="padding:20px 0;text-align:center;">尚無旅伴資料</div>';
      return;
    }

    var maxVal = 1;
    balances.forEach(function (b) {
      if (b.paidHome > maxVal) maxVal = b.paidHome;
      if (b.owedHome > maxVal) maxVal = b.owedHome;
    });

    container.innerHTML = balances.map(function (b) {
      var paidPct = Math.round((b.paidHome / maxVal) * 100);
      var owedPct = Math.round((b.owedHome / maxVal) * 100);
      var netClass = b.netHome > 0 ? 'text-positive' : (b.netHome < 0 ? 'text-danger' : 'text-muted');
      var netLabel = b.netHome > 0
        ? '應收 ' + opts.formatMoney(b.netHome)
        : (b.netHome < 0 ? '應付 ' + opts.formatMoney(Math.abs(b.netHome)) : '已平衡');

      return (
        '<div class="compare-row">' +
          '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">' +
            '<div style="display:flex;align-items:center;gap:8px;font-weight:600;font-size:0.9rem;">' +
              ui.avatarHtml(b.member) +
              '<span>' + esc(b.member.name) + '</span>' +
            '</div>' +
            '<span class="num ' + netClass + '" style="font-size:0.82rem;font-weight:700;">' + esc(netLabel) + '</span>' +
          '</div>' +
          '<div class="compare-bars">' +
            '<div class="compare-bar-line">' +
              '<span>已墊付</span>' +
              '<div class="mini-track"><div class="mini-fill" style="width:' + paidPct + '%;background:var(--accent);"></div></div>' +
              '<span class="num" style="text-align:right;font-weight:600;color:var(--text-primary);">' + esc(opts.formatMoney(b.paidHome)) + '</span>' +
            '</div>' +
            '<div class="compare-bar-line">' +
              '<span>實際花費</span>' +
              '<div class="mini-track"><div class="mini-fill" style="width:' + owedPct + '%;background:#C97D60;"></div></div>' +
              '<span class="num" style="text-align:right;font-weight:600;color:var(--text-primary);">' + esc(opts.formatMoney(b.owedHome)) + '</span>' +
            '</div>' +
          '</div>' +
        '</div>'
      );
    }).join('');
  }

  TabiNote.charts = {
    renderDonutChart: renderDonutChart,
    renderDailyBarChart: renderDailyBarChart,
    renderMemberComparisonChart: renderMemberComparisonChart
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
