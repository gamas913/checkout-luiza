/*
 * Aba "Progresso": visão analítica dos checkouts já registrados.
 *
 * Regras importantes:
 *  - Só lê os checkouts finalizados (via CheckoutRecords); nada é gravado.
 *  - Dias sem checkout NÃO viram zero: ficam como "sem registro" nos gráficos
 *    e não entram nas médias.
 *  - Campos não preenchidos em um checkout (ex.: nota em branco) também ficam
 *    fora da média correspondente.
 *  - Gráficos em SVG puro, sem bibliotecas externas.
 */
(function(){
  'use strict';
  var R = window.CheckoutRecords;
  if(!R) return;
  var D = R.date;

  var COLOR = {
    primary: '#5856D6',   // índigo de ação (realizado, notas, produtividade)
    planned: '#E07B39',   // laranja suave (planejado)
    grid: '#E3E3E8',
    ref: '#8E8E93',
    surface: '#F5F5F7'    // cor do bloco onde o gráfico fica (anel entre colunas)
  };
  var MONTHS = ['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'];
  var PERIOD_LABELS = {
    '7d':'Últimos 7 dias', '30d':'Últimos 30 dias', 'month':'Este mês',
    'prev-month':'Mês anterior', 'all':'Todo o período', 'custom':'Período personalizado'
  };

  var state = {period:'30d', customStart:'', customEnd:'', model:null, visible:false, showAllWins:false};

  // ---------- helpers ----------
  function $(id){ return document.getElementById(id); }
  function esc(s){
    return (s === null || s === undefined ? '' : String(s))
      .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }
  function fmtNum(n, digits){
    return n.toLocaleString('pt-BR', {minimumFractionDigits:0, maximumFractionDigits: digits === undefined ? 1 : digits});
  }
  function fmtHours(n){ return fmtNum(n, 1) + ' h'; }
  function fmtPct(ratio){ return Math.round(ratio * 100) + '%'; }
  function plural(n, one, many){ return n === 1 ? one : many; }
  function days(n){ return n + ' ' + plural(n, 'dia', 'dias'); }
  function shortDate(iso){ var p = iso.split('-'); return p[2] + '/' + p[1]; }
  function monthLabel(iso){ var p = iso.split('-'); return MONTHS[Number(p[1]) - 1] + '/' + p[0].slice(2); }
  function sum(arr, fn){ var s = 0; for(var i = 0; i < arr.length; i++) s += fn(arr[i]); return s; }
  function minISO(a, b){ return a < b ? a : b; }
  function maxISO(a, b){ return a > b ? a : b; }

  // ---------- período ----------
  function periodRange(all){
    var today = D.today();
    var t = D.parseISO(today);
    var first = all.length ? all[0].date : today;
    var last = all.length ? all[all.length - 1].date : today;
    switch(state.period){
      case '7d': return {start: D.addDays(today, -6), end: today};
      case '30d': return {start: D.addDays(today, -29), end: today};
      case 'month': return {start: D.toISO(new Date(t.getFullYear(), t.getMonth(), 1)), end: D.toISO(new Date(t.getFullYear(), t.getMonth() + 1, 0))};
      case 'prev-month': return {start: D.toISO(new Date(t.getFullYear(), t.getMonth() - 1, 1)), end: D.toISO(new Date(t.getFullYear(), t.getMonth(), 0))};
      case 'custom':
        var s = D.isValidISO(state.customStart) ? state.customStart : first;
        var e = D.isValidISO(state.customEnd) ? state.customEnd : maxISO(last, today);
        if(s > e){ var tmp = s; s = e; e = tmp; }
        return {start: s, end: e};
      default: return {start: first, end: last};
    }
  }

  // ---------- cálculo dos indicadores ----------
  function countValues(list, field, otherField){
    var counts = {}, others = [], seenOther = {};
    list.forEach(function(e){
      var seen = {};
      e[field].forEach(function(v){
        if(seen[v]) return;
        seen[v] = true;
        counts[v] = (counts[v] || 0) + 1;
      });
    });
    // textos de "Outro", do mais recente para o mais antigo, sem repetir
    for(var i = list.length - 1; i >= 0; i--){
      var txt = list[i][otherField];
      var k = txt.toLocaleLowerCase('pt-BR');
      if(txt && !seenOther[k]){ seenOther[k] = true; others.push(txt); }
    }
    var items = Object.keys(counts).map(function(v){
      return {value: v, label: R.label(field, v), count: counts[v]};
    }).sort(function(a, b){ return b.count - a.count || a.label.localeCompare(b.label, 'pt-BR'); });
    return {items: items, others: others};
  }

  function buildModel(all, range){
    var list = R.filterRange(all, range.start, range.end);
    var today = D.today();
    var lastInRange = list.length ? list[list.length - 1].date : range.start;
    // fim efetivo: não estende o período para dias futuros sem registro
    var effEnd = minISO(range.end, maxISO(today, lastInRange));
    if(effEnd < range.start) effEnd = range.end;
    var m = {range: range, effEnd: effEnd, spanDays: D.daysBetween(range.start, effEnd) + 1, entries: list, n: list.length};

    var rated = list.filter(function(e){ return e.rating !== null; });
    var withActual = list.filter(function(e){ return e.actual !== null; });
    var withPlanned = list.filter(function(e){ return e.planned !== null; });
    var both = list.filter(function(e){ return e.actual !== null && e.planned !== null && e.planned > 0; });

    m.ratingDays = rated.length;
    m.avgRating = rated.length ? sum(rated, function(e){ return e.rating; }) / rated.length : null;
    m.actualDays = withActual.length;
    m.totalActual = sum(withActual, function(e){ return e.actual; });
    m.plannedDays = withPlanned.length;
    m.totalPlanned = sum(withPlanned, function(e){ return e.planned; });
    m.avgActual = withActual.length ? m.totalActual / withActual.length : null;
    m.complianceDays = both.length;
    m.compliance = both.length ? sum(both, function(e){ return e.actual; }) / sum(both, function(e){ return e.planned; }) : null;

    // projetos: agrupados pelo cadastro da aba Projetos (o que inclui nomes antigos
    // de projetos renomeados); sem cadastro, pelo nome sem diferenciar maiúsculas/minúsculas
    var proj = {};
    var PM = window.ProjectManager;
    list.forEach(function(e){
      e.projects.forEach(function(p){
        if(!p.name && p.hours === null) return;
        var entity = p.name && PM ? PM.resolveName(p.name) : null;
        var key = entity && entity.id ? 'id:' + entity.id : (p.name ? p.key : '__sem_nome__');
        var g = proj[key] || (proj[key] = {name: p.name || '(sem nome)', named: !!p.name, hours: 0, hasHours: false, dates: {}, spellings: {}});
        if(entity && entity.project){ g.name = entity.project.name; }
        else if(p.name){ // exibe a grafia mais usada (em empate, a mais recente)
          g.spellings[p.name] = (g.spellings[p.name] || 0) + 1;
          if(g.spellings[p.name] >= (g.spellings[g.name] || 0)) g.name = p.name;
        }
        if(p.hours !== null){ g.hours += p.hours; g.hasHours = true; }
        g.dates[e.date] = true;
      });
    });
    m.projects = Object.keys(proj).map(function(k){
      var g = proj[k];
      return {name: g.name, named: g.named, hours: g.hours, hasHours: g.hasHours, days: Object.keys(g.dates).length};
    }).sort(function(a, b){ return b.hours - a.hours || b.days - a.days || a.name.localeCompare(b.name, 'pt-BR'); });
    m.projectCount = m.projects.filter(function(p){ return p.named; }).length;
    m.projectHours = sum(m.projects, function(p){ return p.hours; });

    // comportamento
    m.distractions = countValues(list, 'distractions', 'distractionsOther');
    m.distractions.items = m.distractions.items.filter(function(it){ return it.value !== 'nada'; });  // "nada" é comemorado à parte

    // bem-estar e sono (dias sem resposta ficam de fora das médias)
    var anx = list.filter(function(e){ return e.anxiety !== null; });
    var regAns = list.filter(function(e){ return e.anxiety !== null && e.anxiety > 0 && e.regulated; });
    var slp = list.filter(function(e){ return e.sleepHours !== null; });
    var sq = list.filter(function(e){ return e.sleepQuality !== null; });
    m.well = {
      anxDays: anx.length, anxAvg: anx.length ? sum(anx, function(e){ return e.anxiety; }) / anx.length : null,
      calmDays: anx.filter(function(e){ return e.anxiety === 0; }).length,
      regAnswered: regAns.length,
      regSim: regAns.filter(function(e){ return e.regulated === 'sim'; }).length,
      regParcial: regAns.filter(function(e){ return e.regulated === 'parcial'; }).length,
      sleepDays: slp.length, sleepAvg: slp.length ? sum(slp, function(e){ return e.sleepHours; }) / slp.length : null,
      sqDays: sq.length, sqAvg: sq.length ? sum(sq, function(e){ return e.sleepQuality; }) / sq.length : null,
      actions: countValues(list.filter(function(e){ return e.anxiety === null || e.anxiety > 0; }), 'regulationActions', 'regulationOther')
    };
    // o lado bom
    m.good = {
      noAvoid: list.filter(function(e){ return e.avoidedAny === 'nao'; }).length,
      avoidAnswered: list.filter(function(e){ return e.avoidedAny; }).length,
      nothing: list.filter(function(e){ return e.nothingDistracted; }).length,
      goodDays: list.filter(function(e){ return e.goodThing; }).length
    };
    m.reasons = countValues(list, 'avoidedReasons', 'avoidedOther');

    var answeredAvoid = list.filter(function(e){ return e.avoidedStarted; });
    m.avoided = {
      answered: answeredAvoid.length,
      started: answeredAvoid.filter(function(e){ return e.avoidedStarted === 'sim'; }).length,
      withTask: list.filter(function(e){ return e.avoidedTask; }).length
    };

    var answeredStalled = list.filter(function(e){ return e.stalled; });
    var stalledYes = answeredStalled.filter(function(e){ return e.stalled === 'sim'; });
    var stalledGroups = {};
    stalledYes.forEach(function(e){
      var key = e.stalledName ? R.nameKey(e.stalledName) : '__sem_nome__';
      var g = stalledGroups[key] || (stalledGroups[key] = {name: e.stalledName || '(sem nome)', count: 0, maxDays: null, lastReason: '', lastDate: ''});
      g.count++;
      if(e.stalledName) g.name = e.stalledName;
      if(e.stalledDays !== null) g.maxDays = g.maxDays === null ? e.stalledDays : Math.max(g.maxDays, e.stalledDays);
      if(e.stalledReason){ g.lastReason = e.stalledReason; }
      g.lastDate = e.date;
    });
    m.stalled = {
      answered: answeredStalled.length,
      yes: stalledYes.length,
      items: Object.keys(stalledGroups).map(function(k){ return stalledGroups[k]; })
        .sort(function(a, b){ return b.count - a.count || (b.lastDate > a.lastDate ? 1 : -1); })
    };

    var reflCounts = {}, reflAnswered = 0;
    list.forEach(function(e){
      if(!e.reflection) return;
      reflAnswered++;
      reflCounts[e.reflection] = (reflCounts[e.reflection] || 0) + 1;
    });
    var reflKeys = R.REFLECTION_ORDER.slice();
    Object.keys(reflCounts).forEach(function(k){ if(reflKeys.indexOf(k) === -1) reflKeys.push(k); });
    m.reflection = {
      answered: reflAnswered,
      items: reflKeys.map(function(k){ return {value: k, label: R.label('reflection', k), count: reflCounts[k] || 0}; })
    };

    m.wins = {
      winDays: list.filter(function(e){ return e.smallWin; }).length,
      impDays: list.filter(function(e){ return e.improvement; }).length,
      items: list.filter(function(e){ return e.smallWin || e.goodThing || e.improvement; }).slice().reverse()
    };
    return m;
  }

  // ---------- séries temporais (dia, semana ou mês, conforme o espaço) ----------
  function weekStart(iso){
    var d = D.parseISO(iso);
    return D.addDays(iso, -((d.getDay() + 6) % 7)); // semana começando na segunda
  }
  function buildSlots(m, plotWidth){
    var start = m.range.start, end = m.effEnd;
    var nDays = D.daysBetween(start, end) + 1;
    var MIN_SLOT = 8;   // largura mínima (px) de cada dia/semana no gráfico
    var gran = 'day';
    if(plotWidth / nDays < MIN_SLOT){
      var nWeeks = Math.floor(D.daysBetween(weekStart(start), weekStart(end)) / 7) + 1;
      gran = plotWidth / nWeeks >= MIN_SLOT ? 'week' : 'month';
    }
    var slots = [], index = {};
    function push(key, from, to, short, title){
      index[key] = slots.length;
      slots.push({key: key, from: from, to: to, short: short, title: title, entries: []});
    }
    if(gran === 'day'){
      for(var d = start; d <= end; d = D.addDays(d, 1)) push(d, d, d, shortDate(d), D.fmtBR(d));
    } else if(gran === 'week'){
      for(var w = weekStart(start); w <= end; w = D.addDays(w, 7)){
        var we = D.addDays(w, 6);
        push(w, w, we, shortDate(w), 'Semana de ' + shortDate(w) + ' a ' + shortDate(we));
      }
    } else {
      var cur = D.parseISO(start); cur = new Date(cur.getFullYear(), cur.getMonth(), 1);
      while(D.toISO(cur) <= end){
        var ms = D.toISO(cur), me = D.toISO(new Date(cur.getFullYear(), cur.getMonth() + 1, 0));
        push(ms.slice(0, 7), ms, me, monthLabel(ms), monthLabel(ms));
        cur = new Date(cur.getFullYear(), cur.getMonth() + 1, 1);
      }
    }
    m.entries.forEach(function(e){
      var key = gran === 'day' ? e.date : gran === 'week' ? weekStart(e.date) : e.date.slice(0, 7);
      if(index[key] !== undefined) slots[index[key]].entries.push(e);
    });
    slots.forEach(function(s){
      var rated = s.entries.filter(function(e){ return e.rating !== null; });
      var act = s.entries.filter(function(e){ return e.actual !== null; });
      var pla = s.entries.filter(function(e){ return e.planned !== null; });
      var both = s.entries.filter(function(e){ return e.actual !== null && e.planned !== null && e.planned > 0; });
      s.n = s.entries.length;
      s.rating = rated.length ? sum(rated, function(e){ return e.rating; }) / rated.length : null;
      s.actual = act.length ? sum(act, function(e){ return e.actual; }) : null;
      s.planned = pla.length ? sum(pla, function(e){ return e.planned; }) : null;
      s.bothActual = sum(both, function(e){ return e.actual; });
      s.bothPlanned = sum(both, function(e){ return e.planned; });
      s.productivity = both.length ? s.bothActual / s.bothPlanned : null;
      var ax = s.entries.filter(function(e){ return e.anxiety !== null; });
      var sh = s.entries.filter(function(e){ return e.sleepHours !== null; });
      var sqq = s.entries.filter(function(e){ return e.sleepQuality !== null; });
      s.anxiety = ax.length ? sum(ax, function(e){ return e.anxiety; }) / ax.length : null;
      s.sleep = sh.length ? sum(sh, function(e){ return e.sleepHours; }) / sh.length : null;
      s.sleepQ = sqq.length ? sum(sqq, function(e){ return e.sleepQuality; }) / sqq.length : null;
    });
    return {gran: gran, slots: slots};
  }

  // ---------- gráficos SVG ----------
  function niceTicks(max, count){
    if(!(max > 0)) max = 1;
    var raw = max / (count || 4);
    var mag = Math.pow(10, Math.floor(Math.log10(raw)));
    var norm = raw / mag;
    var step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
    var top = Math.ceil(max / step - 1e-9) * step;
    var ticks = [];
    for(var v = 0; v <= top + step / 2; v += step) ticks.push(Math.round(v * 1000) / 1000);
    return ticks;
  }
  function colPath(x, y, w, h, r){
    if(h <= 0 || w <= 0) return '';
    r = Math.min(r, w / 2, h);
    return 'M' + x + ',' + (y + h) + 'V' + (y + r) + 'Q' + x + ',' + y + ' ' + (x + r) + ',' + y +
      'H' + (x + w - r) + 'Q' + (x + w) + ',' + y + ' ' + (x + w) + ',' + (y + r) + 'V' + (y + h) + 'Z';
  }
  function r1(n){ return Math.round(n * 10) / 10; }

  /*
   * cfg: {type:'line'|'columns', slots, series:[{name,color,values}], ticks, tickFmt,
   *       ref:{value,label}, tip:function(i)->{title, rows:[{color,name,value}], note},
   *       ariaLabel, table:{headers, row:function(i)->[...]} }
   */
  function drawChart(el, cfg){
    var prevTable = el.querySelector('details');
    var tableOpen = prevTable ? prevTable.open : false;
    el.innerHTML = '';
    var W = Math.max(260, el.clientWidth || 320);
    var H = 196;
    var mt = 14, mr = 10, mb = 24, ml = 32;
    var pw = W - ml - mr, ph = H - mt - mb;
    var n = cfg.slots.length;
    var sw = pw / n;
    var yMax = cfg.ticks[cfg.ticks.length - 1];
    function y(v){ return mt + ph - (v / yMax) * ph; }
    function cx(i){ return ml + sw * i + sw / 2; }

    var hasData = function(i){
      return cfg.series.some(function(s){ return s.values[i] !== null && s.values[i] !== undefined; });
    };

    var svg = '';
    // grade e eixo Y
    cfg.ticks.forEach(function(t){
      var yy = r1(y(t)) + 0.5;
      svg += '<line x1="' + ml + '" x2="' + (W - mr) + '" y1="' + yy + '" y2="' + yy + '" stroke="' + COLOR.grid + '" stroke-width="1"/>';
      svg += '<text x="' + (ml - 6) + '" y="' + (yy + 3.5) + '" text-anchor="end" class="ax">' + esc(cfg.tickFmt(t)) + '</text>';
    });
    // linha de referência
    if(cfg.ref && cfg.ref.value !== null && cfg.ref.value <= yMax){
      var ry = r1(y(cfg.ref.value)) + 0.5;
      svg += '<line x1="' + ml + '" x2="' + (W - mr) + '" y1="' + ry + '" y2="' + ry + '" stroke="' + COLOR.ref + '" stroke-width="1" opacity=".7"/>';
    }
    // rótulos do eixo X
    var maxLabels = Math.max(2, Math.floor(pw / 54));
    var stepL = Math.max(1, Math.ceil(n / maxLabels));
    for(var i = 0; i < n; i += stepL){
      svg +='<text x="' + r1(cx(i)) + '" y="' + (H - 6) + '" text-anchor="middle" class="ax">' + esc(cfg.slots[i].short) + '</text>';
    }
    // marca de destaque (preenchida no hover)
    svg += '<g class="hover-layer"></g>';

    if(cfg.type === 'columns'){
      // Coluna larga ao fundo (série 1, ex.: planejado) e coluna estreita na frente
      // (série 2, ex.: realizado), separadas por um contorno da cor do fundo.
      // Funciona bem até em telas estreitas com 30 dias lado a lado.
      var backW = Math.max(3, Math.min(sw * 0.8, 24));
      var frontW = Math.max(2, backW * 0.55);
      var paths = [];
      cfg.series.forEach(function(s, si){
        var w = si === 0 ? backW : frontW;
        var d = '', ring = '';
        s.values.forEach(function(v, idx){
          if(v === null || v === undefined || v <= 0) return;
          var top = y(Math.min(v, yMax));
          var x = cx(idx) - w / 2;
          d += colPath(r1(x), r1(top), r1(w), r1(mt + ph - top), 4);
          if(si > 0) ring += colPath(r1(x - 1.5), r1(top - 1.5), r1(w + 3), r1(mt + ph - top + 1.5), 4);
        });
        if(ring) paths.push('<path d="' + ring + '" fill="' + COLOR.surface + '"/>');
        if(d) paths.push('<path d="' + d + '" fill="' + s.color + '"/>');
      });
      svg += paths.join('');
    } else {
      cfg.series.forEach(function(s){
        var pts = [];
        s.values.forEach(function(v, idx){ if(v !== null && v !== undefined) pts.push({i: idx, x: r1(cx(idx)), y: r1(y(Math.min(v, yMax)))}); });
        var solid = '', faint = '';
        for(var p = 1; p < pts.length; p++){
          var seg = 'M' + pts[p - 1].x + ',' + pts[p - 1].y + 'L' + pts[p].x + ',' + pts[p].y;
          if(pts[p].i - pts[p - 1].i === 1) solid += seg; else faint += seg;
        }
        // trecho claro = há dias sem registro entre os dois pontos
        if(faint) svg += '<path d="' + faint + '" fill="none" stroke="' + s.color + '" stroke-width="1.5" stroke-linecap="round" opacity=".3"/>';
        if(solid) svg += '<path d="' + solid + '" fill="none" stroke="' + s.color + '" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>';
        var rad = sw >= 9 ? 4 : 3;
        pts.forEach(function(pt){
          svg += '<circle cx="' + pt.x + '" cy="' + pt.y + '" r="' + rad + '" fill="' + s.color + '" stroke="' + COLOR.surface + '" stroke-width="2"/>';
        });
        // rótulo só no último ponto
        if(cfg.endLabel && pts.length){
          var lp = pts[pts.length - 1];
          var lv = s.values[lp.i];
          var anchor = lp.x > W - mr - 30 ? 'end' : 'middle';
          var ly = lp.y - 9 < mt ? lp.y + 16 : lp.y - 9;
          svg += '<text x="' + (anchor === 'end' ? lp.x + 4 : lp.x) + '" y="' + ly + '" text-anchor="' + anchor + '" class="end-label">' + esc(cfg.endLabel(lv)) + '</text>';
        }
      });
    }
    // área de toque/hover sobre o gráfico
    svg += '<rect class="hit" x="' + ml + '" y="' + mt + '" width="' + pw + '" height="' + ph + '" fill="transparent"/>';

    var wrap = document.createElement('div');
    wrap.className = 'chart-canvas';
    wrap.tabIndex = 0;
    wrap.setAttribute('role', 'group');
    wrap.setAttribute('aria-label', cfg.ariaLabel + '. Use as setas para percorrer os pontos ou abra a tabela abaixo.');
    wrap.innerHTML = '<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" aria-hidden="true">' + svg + '</svg>';
    var tip = document.createElement('div');
    tip.className = 'chart-tip';
    tip.hidden = true;
    wrap.appendChild(tip);
    el.appendChild(wrap);

    // ----- interação: tooltip com cruz/coluna destacada -----
    var svgEl = wrap.querySelector('svg');
    var layer = svgEl.querySelector('.hover-layer');
    var current = -1;
    function nearestWithData(i){
      if(hasData(i)) return i;
      for(var dlt = 1; dlt < n; dlt++){
        if(i - dlt >= 0 && hasData(i - dlt)) return i - dlt;
        if(i + dlt < n && hasData(i + dlt)) return i + dlt;
      }
      return -1;
    }
    function show(i){
      if(i < 0){ hide(); return; }
      current = i;
      var x = cx(i);
      if(cfg.type === 'columns'){
        layer.innerHTML = '<rect x="' + r1(ml + sw * i) + '" y="' + mt + '" width="' + r1(sw) + '" height="' + ph + '" fill="#000" opacity=".045" rx="4"/>';
      } else {
        layer.innerHTML = '<line x1="' + r1(x) + '" x2="' + r1(x) + '" y1="' + mt + '" y2="' + (mt + ph) + '" stroke="' + COLOR.ref + '" stroke-width="1" opacity=".6"/>';
      }
      var info = cfg.tip(i);
      tip.textContent = '';
      var t = document.createElement('div'); t.className = 'tip-title'; t.textContent = info.title; tip.appendChild(t);
      info.rows.forEach(function(row){
        var r = document.createElement('div'); r.className = 'tip-row';
        if(row.color){ var key = document.createElement('span'); key.className = 'tip-key'; key.style.background = row.color; r.appendChild(key); }
        var v = document.createElement('strong'); v.textContent = row.value; r.appendChild(v);
        if(row.name){ var nm = document.createElement('span'); nm.textContent = ' ' + row.name; r.appendChild(nm); }
        tip.appendChild(r);
      });
      if(info.note){ var nt = document.createElement('div'); nt.className = 'tip-note'; nt.textContent = info.note; tip.appendChild(nt); }
      tip.hidden = false;
      var tw = tip.offsetWidth;
      var left = Math.max(0, Math.min(W - tw, x - tw / 2));
      tip.style.left = left + 'px';
    }
    function hide(){ current = -1; layer.innerHTML = ''; tip.hidden = true; }
    function idxFromEvent(ev){
      var rect = svgEl.getBoundingClientRect();
      var px = (ev.clientX - rect.left) * (W / rect.width);
      return Math.max(0, Math.min(n - 1, Math.floor((px - ml) / sw)));
    }
    svgEl.addEventListener('pointermove', function(ev){ show(nearestWithData(idxFromEvent(ev))); });
    svgEl.addEventListener('pointerdown', function(ev){ show(nearestWithData(idxFromEvent(ev))); });
    svgEl.addEventListener('pointerleave', function(ev){ if(ev.pointerType === 'mouse') hide(); });
    wrap.addEventListener('blur', hide);
    wrap.addEventListener('keydown', function(ev){
      if(ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight' && ev.key !== 'Escape') return;
      ev.preventDefault();
      if(ev.key === 'Escape'){ hide(); return; }
      var dir = ev.key === 'ArrowRight' ? 1 : -1;
      var i = current < 0 ? (dir > 0 ? -1 : n) : current;
      for(i += dir; i >= 0 && i < n; i += dir){ if(hasData(i)){ show(i); return; } }
    });
    wrap.addEventListener('focus', function(){
      if(current >= 0) return;
      for(var i = n - 1; i >= 0; i--){ if(hasData(i)){ show(i); return; } }
    });

    // legenda (só quando há mais de uma série)
    if(cfg.series.length > 1){
      var leg = document.createElement('div');
      leg.className = 'legend';
      cfg.series.forEach(function(s){
        var item = document.createElement('span'); item.className = 'legend-item';
        var sw2 = document.createElement('span'); sw2.className = 'legend-key'; sw2.style.background = s.color;
        item.appendChild(sw2); item.appendChild(document.createTextNode(s.name));
        leg.appendChild(item);
      });
      el.insertBefore(leg, wrap);
    }

    // tabela equivalente (acessível e útil para conferir valores)
    var rows = [];
    for(var j = 0; j < n; j++){ if(hasData(j)) rows.push(cfg.table.row(j)); }
    var det = document.createElement('details');
    det.className = 'chart-table';
    det.open = tableOpen;
    var html = '<summary>Ver dados em tabela</summary><div class="table-scroll"><table><thead><tr>';
    cfg.table.headers.forEach(function(h){ html += '<th scope="col">' + esc(h) + '</th>'; });
    html += '</tr></thead><tbody>';
    rows.forEach(function(r){
      html += '<tr>' + r.map(function(c, ci){ return ci === 0 ? '<th scope="row">' + esc(c) + '</th>' : '<td>' + esc(c) + '</td>'; }).join('') + '</tr>';
    });
    html += '</tbody></table></div>';
    det.innerHTML = html;
    el.appendChild(det);
  }

  function chartEmpty(el, msg){
    el.innerHTML = '<p class="empty-inline">' + esc(msg) + '</p>';
  }

  function renderCharts(){
    var m = state.model;
    if(!m || !m.n) return;
    var probe = $('chart-rating');
    lastWidth = probe.clientWidth;
    var width = Math.max(260, probe.clientWidth || 320);
    var ts = buildSlots(m, width - 42);
    var slots = ts.slots;
    renderWellbeing(m, ts);
    var granWord = ts.gran === 'day' ? 'dia' : ts.gran === 'week' ? 'semana' : 'mês';
    var slotNote = function(s){
      if(ts.gran === 'day') return s.n ? '' : 'Sem checkout';
      return s.n ? days(s.n) + ' com checkout' : 'Sem checkout';
    };

    $('evolution-hint').textContent = ts.gran === 'day'
      ? 'Cada ponto é um dia com checkout. Dias sem registro ficam em branco — não contam como zero.'
      : 'Para caber na tela, os valores estão agrupados por ' + granWord + '. Períodos sem checkout ficam em branco — não contam como zero.';

    // 1. notas
    var ratingVals = slots.map(function(s){ return s.rating; });
    $('chart-rating-sub').textContent = (ts.gran === 'day' ? 'Nota de 0 a 10 em cada dia' : 'Média das notas por ' + granWord) +
      (m.avgRating !== null ? '. A linha cinza marca a média do período (' + fmtNum(m.avgRating, 1) + ').' : '.');
    if(m.ratingDays === 0){
      chartEmpty($('chart-rating'), 'Nenhuma nota registrada neste período.');
    } else {
      drawChart($('chart-rating'), {
        type: 'line', slots: slots,
        series: [{name: 'Nota', color: COLOR.primary, values: ratingVals}],
        ticks: [0, 2, 4, 6, 8, 10], tickFmt: function(t){ return String(t); },
        ref: m.avgRating !== null ? {value: m.avgRating, label: 'média ' + fmtNum(m.avgRating, 1)} : null,
        endLabel: function(v){ return fmtNum(v, 1); },
        ariaLabel: 'Gráfico de linha da nota do dia, ' + days(m.ratingDays) + ' com nota',
        tip: function(i){
          var s = slots[i];
          return {title: s.title, rows: s.rating === null ? [{value: 'sem nota'}] : [{color: COLOR.primary, value: fmtNum(s.rating, 1), name: ts.gran === 'day' ? 'nota' : 'nota média'}], note: slotNote(s)};
        },
        table: {headers: [ts.gran === 'day' ? 'Data' : 'Período', ts.gran === 'day' ? 'Nota' : 'Nota média'],
          row: function(i){ return [slots[i].title, fmtNum(slots[i].rating, 1)]; }}
      });
    }

    // 2. planejado x realizado
    var hasHours = m.actualDays + m.plannedDays > 0;
    $('chart-hours-sub').textContent = ts.gran === 'day' ? 'Horas por dia' : 'Soma das horas por ' + granWord;
    if(!hasHours){
      chartEmpty($('chart-hours'), 'Nenhuma hora registrada neste período.');
    } else {
      var maxH = 0;
      slots.forEach(function(s){ maxH = Math.max(maxH, s.planned || 0, s.actual || 0); });
      drawChart($('chart-hours'), {
        type: 'columns', slots: slots,
        series: [
          {name: 'Planejado', color: COLOR.planned, values: slots.map(function(s){ return s.planned; })},
          {name: 'Realizado', color: COLOR.primary, values: slots.map(function(s){ return s.actual; })}
        ],
        ticks: niceTicks(maxH, 4), tickFmt: function(t){ return fmtNum(t, 1) + 'h'; },
        ariaLabel: 'Gráfico de colunas comparando horas planejadas e realizadas',
        tip: function(i){
          var s = slots[i];
          var rows = [
            {color: COLOR.planned, value: s.planned === null ? '—' : fmtHours(s.planned), name: 'planejadas'},
            {color: COLOR.primary, value: s.actual === null ? '—' : fmtHours(s.actual), name: 'realizadas'}
          ];
          return {title: s.title, rows: rows, note: slotNote(s)};
        },
        table: {headers: [ts.gran === 'day' ? 'Data' : 'Período', 'Planejado', 'Realizado'],
          row: function(i){ var s = slots[i]; return [s.title, s.planned === null ? '—' : fmtHours(s.planned), s.actual === null ? '—' : fmtHours(s.actual)]; }}
      });
    }

    // 3. produtividade (realizado / planejado)
    $('chart-productivity-sub').textContent = 'Horas realizadas ÷ horas planejadas' + (ts.gran === 'day' ? '' : ' em cada ' + granWord) +
      '. A linha cinza marca 100% (planejado cumprido). Só entram dias com as duas informações.';
    if(m.complianceDays === 0){
      chartEmpty($('chart-productivity'), 'Sem dias com horas planejadas e realizadas neste período.');
    } else {
      var prodVals = slots.map(function(s){ return s.productivity === null ? null : s.productivity * 100; });
      var maxP = Math.max.apply(null, prodVals.filter(function(v){ return v !== null; }).concat([100]));
      drawChart($('chart-productivity'), {
        type: 'line', slots: slots,
        series: [{name: 'Cumprimento', color: COLOR.primary, values: prodVals}],
        ticks: niceTicks(maxP * 1.05, 4), tickFmt: function(t){ return Math.round(t) + '%'; },
        ref: {value: 100, label: '100% = planejado'},
        endLabel: function(v){ return Math.round(v) + '%'; },
        ariaLabel: 'Gráfico de linha do percentual de cumprimento das horas planejadas',
        tip: function(i){
          var s = slots[i];
          if(s.productivity === null) return {title: s.title, rows: [{value: 'sem plano e horas'}], note: slotNote(s)};
          return {title: s.title, rows: [{color: COLOR.primary, value: fmtPct(s.productivity), name: 'do planejado'}],
            note: fmtHours(s.bothActual) + ' de ' + fmtHours(s.bothPlanned) + (ts.gran === 'day' ? '' : ' · ' + slotNote(s))};
        },
        table: {headers: [ts.gran === 'day' ? 'Data' : 'Período', 'Cumprimento', 'Realizado / planejado'],
          row: function(i){ var s = slots[i]; return [s.title, s.productivity === null ? '—' : fmtPct(s.productivity), s.productivity === null ? '—' : fmtHours(s.bothActual) + ' / ' + fmtHours(s.bothPlanned)]; }}
      });
    }
  }

  function nearestLabel(group, avg, min, max){
    var k = Math.max(min, Math.min(max, Math.round(avg)));
    return R.label(group, String(k));
  }
  function renderWellbeing(m, ts){
    var w = m.well, slots = ts.slots;
    var granWord = ts.gran === 'day' ? 'dia' : ts.gran === 'week' ? 'semana' : 'mês';
    var any = w.anxDays || w.sleepDays || w.sqDays;
    $('wellbeing-empty').hidden = !!any;
    $('wellbeing-body').hidden = !any;
    if(!any) return;
    var dash = '—';
    $('wellbeing-kpis').innerHTML =
      kpiTile('Ansiedade média', w.anxAvg === null ? dash : nearestLabel('anxiety', w.anxAvg, 0, 4),
        w.anxAvg === null ? 'sem respostas' : fmtNum(w.anxAvg, 1) + ' de 4 · ' + days(w.calmDays) + ' sem ansiedade') +
      kpiTile('Autorregulação', w.regAnswered ? (w.regSim + w.regParcial) + ' de ' + w.regAnswered : dash,
        w.regAnswered ? 'dias com ansiedade em que consegui (' + w.regSim + ' sim, ' + w.regParcial + ' em parte)' : 'sem dias com ansiedade respondidos') +
      kpiTile('Sono médio', w.sleepAvg === null ? dash : fmtHours(w.sleepAvg), w.sleepAvg === null ? 'sem respostas' : 'em ' + w.sleepDays + ' ' + plural(w.sleepDays, 'noite', 'noites')) +
      kpiTile('Qualidade do sono', w.sqAvg === null ? dash : nearestLabel('sleepQuality', w.sqAvg, 1, 5),
        w.sqAvg === null ? 'sem respostas' : fmtNum(w.sqAvg, 1) + ' de 5');

    $('chart-anxiety-sub').textContent = (ts.gran === 'day' ? 'De 0 (nada) a 4 (muito) em cada dia' : 'Média por ' + granWord + ', de 0 (nada) a 4 (muito)') + '. Quanto mais baixo, mais tranquilo.';
    if(!w.anxDays) chartEmpty($('chart-anxiety'), 'Nenhuma resposta sobre ansiedade neste período.');
    else drawChart($('chart-anxiety'), {
      type: 'line', slots: slots,
      series: [{name: 'Ansiedade', color: COLOR.primary, values: slots.map(function(s){ return s.anxiety; })}],
      ticks: [0, 1, 2, 3, 4], tickFmt: function(t){ return String(t); },
      endLabel: function(v){ return fmtNum(v, 1); },
      ariaLabel: 'Gráfico de linha do nível de ansiedade',
      tip: function(i){ var s = slots[i];
        return {title: s.title, rows: s.anxiety === null ? [{value: 'sem resposta'}] : [{color: COLOR.primary, value: nearestLabel('anxiety', s.anxiety, 0, 4), name: ts.gran === 'day' ? '' : '(média ' + fmtNum(s.anxiety, 1) + ')'}]}; },
      table: {headers: [ts.gran === 'day' ? 'Data' : 'Período', 'Ansiedade (0 a 4)'], row: function(i){ return [slots[i].title, fmtNum(slots[i].anxiety, 1)]; }}
    });

    $('chart-sleep-sub').textContent = (ts.gran === 'day' ? 'Horas dormidas em cada noite' : 'Média de horas por noite em cada ' + granWord) +
      (w.sleepAvg !== null ? '. Média do período: ' + fmtHours(w.sleepAvg) + '.' : '.');
    if(!w.sleepDays) chartEmpty($('chart-sleep'), 'Nenhuma hora de sono registrada neste período.');
    else {
      var maxS = Math.max.apply(null, slots.map(function(s){ return s.sleep || 0; }).concat([8]));
      drawChart($('chart-sleep'), {
        type: 'columns', slots: slots,
        series: [{name: 'Sono', color: COLOR.primary, values: slots.map(function(s){ return s.sleep; })}],
        ticks: niceTicks(maxS, 4), tickFmt: function(t){ return fmtNum(t, 1) + 'h'; },
        ariaLabel: 'Gráfico de colunas das horas de sono',
        tip: function(i){ var s = slots[i]; return {title: s.title, rows: [{color: COLOR.primary, value: s.sleep === null ? '—' : fmtHours(s.sleep), name: 'de sono'}]}; },
        table: {headers: [ts.gran === 'day' ? 'Data' : 'Período', 'Horas de sono'], row: function(i){ var s = slots[i]; return [s.title, s.sleep === null ? '—' : fmtHours(s.sleep)]; }}
      });
    }

    $('chart-sleepq-sub').textContent = 'De 1 (péssimo) a 5 (ótimo)' + (ts.gran === 'day' ? '.' : ', média por ' + granWord + '.');
    if(!w.sqDays) chartEmpty($('chart-sleepq'), 'Nenhuma avaliação do sono neste período.');
    else drawChart($('chart-sleepq'), {
      type: 'line', slots: slots,
      series: [{name: 'Qualidade do sono', color: COLOR.primary, values: slots.map(function(s){ return s.sleepQ; })}],
      ticks: [0, 1, 2, 3, 4, 5], tickFmt: function(t){ return t ? String(t) : ''; },
      endLabel: function(v){ return fmtNum(v, 1); },
      ariaLabel: 'Gráfico de linha da qualidade do sono',
      tip: function(i){ var s = slots[i];
        return {title: s.title, rows: s.sleepQ === null ? [{value: 'sem resposta'}] : [{color: COLOR.primary, value: nearestLabel('sleepQuality', s.sleepQ, 1, 5), name: ts.gran === 'day' ? '' : '(média ' + fmtNum(s.sleepQ, 1) + ')'}]}; },
      table: {headers: [ts.gran === 'day' ? 'Data' : 'Período', 'Qualidade (1 a 5)'], row: function(i){ return [slots[i].title, fmtNum(slots[i].sleepQ, 1)]; }}
    });

    var act = w.actions;
    var base = act.items.length ? Math.max.apply(null, act.items.map(function(i){ return i.count; })) : 0;
    $('insight-regulation').innerHTML = act.items.length
      ? block('O que mais me ajudou a me autorregular', 'Em quantos dias cada recurso foi usado.',
          barList(act.items.map(function(it){ return {label: it.label, amount: it.count}; }), {base: base, track: false, value: function(it){ return days(it.amount); }}) +
          (act.others.length ? '<p class="others-note"><strong>“Outro”:</strong> ' + act.others.slice(0, 6).map(esc).join(' · ') + '</p>' : ''))
      : '';
  }
  function kpiTile(label, value, sub){
    return '<div class="kpi"><span class="kpi-label">' + esc(label) + '</span><span class="kpi-value">' + esc(value) + '</span><span class="kpi-sub">' + esc(sub) + '</span></div>';
  }

  // ---------- blocos HTML ----------
  function barList(items, opts){
    // opts: {base: número para 100% da barra, value: fn(item)->texto, note: fn(item)->texto, track: bool}
    var html = '<ul class="bar-list' + (opts.track ? ' with-track' : '') + '">';
    items.forEach(function(it){
      var pct = opts.base > 0 ? Math.max(0, Math.min(100, it.amount / opts.base * 100)) : 0;
      html += '<li><div class="bar-row"><span class="bar-label">' + esc(it.label) + '</span>' +
        '<span class="bar-value">' + esc(opts.value(it)) + '</span></div>' +
        '<div class="bar-track"><span class="bar-fill" style="width:' + (it.amount > 0 ? Math.max(pct, 1.5) : 0).toFixed(1) + '%"></span></div>' +
        (opts.note && opts.note(it) ? '<div class="bar-note">' + esc(opts.note(it)) + '</div>' : '') + '</li>';
    });
    return html + '</ul>';
  }
  function meter(part, total){
    var pct = total ? part / total * 100 : 0;
    return '<div class="meter" role="img" aria-label="' + esc(part + ' de ' + total) + '"><span style="width:' + pct.toFixed(1) + '%"></span></div>';
  }
  function block(title, sub, body){
    return '<h3>' + esc(title) + '</h3>' + (sub ? '<p class="chart-sub">' + esc(sub) + '</p>' : '') + body;
  }
  function freqBlock(data, n, title, emptyMsg){
    if(!data.items.length) return block(title, '', '<p class="empty-inline">' + esc(emptyMsg) + '</p>');
    var body = barList(data.items.map(function(it){ return {label: it.label, amount: it.count}; }), {
      base: n, track: true,
      value: function(it){ return days(it.amount) + ' · ' + fmtPct(it.amount / n); }
    });
    if(data.others.length){
      var shown = data.others.slice(0, 6);
      body += '<p class="others-note"><strong>“Outro” citado:</strong> ' + shown.map(esc).join(' · ') +
        (data.others.length > shown.length ? ' e mais ' + (data.others.length - shown.length) : '') + '</p>';
    }
    return block(title, 'Em quantos dos ' + days(n) + ' registrados cada item foi marcado.', body);
  }

  function renderKPIs(m){
    var dash = '—';
    var kpis = [
      {label: 'Dias registrados', value: String(m.n), sub: 'de ' + days(m.spanDays) + ' no período'},
      {label: 'Nota média', value: m.avgRating === null ? dash : fmtNum(m.avgRating, 1),
        sub: m.avgRating === null ? 'nenhuma nota no período' : 'em ' + days(m.ratingDays) + ' com nota'},
      {label: 'Horas trabalhadas', value: m.actualDays ? fmtHours(m.totalActual) : dash,
        sub: m.actualDays ? 'em ' + days(m.actualDays) + ' com horas' : 'nenhuma hora registrada'},
      {label: 'Média por dia', value: m.avgActual === null ? dash : fmtHours(m.avgActual),
        sub: m.avgActual === null ? 'nenhuma hora registrada' : 'por dia com horas registradas'},
      {label: 'Cumprimento do planejado', value: m.compliance === null ? dash : fmtPct(m.compliance),
        sub: m.compliance === null ? 'sem dias com plano e horas' : 'em ' + days(m.complianceDays) + ' com plano e horas',
        meter: m.compliance === null ? null : Math.min(1, m.compliance)},
      {label: 'Projetos trabalhados', value: String(m.projectCount),
        sub: m.projectCount ? plural(m.projectCount, 'nome distinto', 'nomes distintos') : 'nenhum projeto com nome'}
    ];
    $('kpi-grid').innerHTML = kpis.map(function(k){
      return '<div class="kpi"><span class="kpi-label">' + esc(k.label) + '</span>' +
        '<span class="kpi-value">' + esc(k.value) + '</span>' +
        (k.meter !== undefined && k.meter !== null ? '<div class="meter small"><span style="width:' + (k.meter * 100).toFixed(1) + '%"></span></div>' : '') +
        '<span class="kpi-sub">' + esc(k.sub) + '</span></div>';
    }).join('');
  }

  function renderProjects(m){
    var el = $('projects-breakdown');
    if(!m.projects.length){ el.innerHTML = '<p class="empty-inline">Nenhum projeto registrado neste período.</p>'; return; }
    var MAX = 7;
    var items = m.projects.slice(0, MAX).map(function(p){ return {label: p.name, amount: p.hours, days: p.days, hasHours: p.hasHours}; });
    if(m.projects.length > MAX){
      var rest = m.projects.slice(MAX);
      items.push({label: 'Outros (' + rest.length + ' projetos)', amount: sum(rest, function(p){ return p.hours; }),
        days: null, hasHours: true});
    }
    var maxH = Math.max.apply(null, items.map(function(i){ return i.amount; }));
    var total = m.projectHours;
    var sub = total > 0
      ? fmtHours(total) + ' registradas nos projetos' + (m.actualDays ? ' (de ' + fmtHours(m.totalActual) + ' realizadas no período)' : '') + '.'
      : 'Os projetos do período não têm horas informadas.';
    el.innerHTML = '<p class="chart-sub">' + esc(sub) + '</p>' + barList(items, {
      base: maxH, track: false,
      value: function(it){
        if(!it.hasHours) return 'sem horas';
        return fmtHours(it.amount) + (total > 0 ? ' · ' + fmtPct(it.amount / total) : '');
      },
      note: function(it){ return it.days ? 'em ' + days(it.days) : ''; }
    });
  }

  function renderBehavior(m){
    var g = m.good;
    $('insight-distractions').innerHTML = (g.nothing ? '<p class="celebrate-line">Nada atrapalhou em <strong>' + days(g.nothing) + '</strong> :D</p>' : '') +
      freqBlock(m.distractions, m.n, 'O que mais atrapalhou', g.nothing ? 'Nenhuma outra atrapalhação marcada neste período.' : 'Nenhuma atrapalhação marcada neste período.');
    $('insight-reasons').innerHTML = freqBlock(m.reasons, m.n, 'Por que a tarefa foi evitada', 'Nenhum motivo marcado neste período.');

    var a = m.avoided;
    $('insight-avoided').innerHTML = (g.noAvoid ? '<p class="celebrate-line">Não evitei nada em <strong>' + days(g.noAvoid) + '</strong> 🎉</p>' : '') + block('Começou a tarefa evitada?',
      a.answered ? 'Entre os dias em que a pergunta foi respondida.' : '',
      a.answered
        ? '<p class="big-line"><strong>' + a.started + ' de ' + days(a.answered) + '</strong> <span>(' + fmtPct(a.started / a.answered) + ')</span></p>' + meter(a.started, a.answered)
        : '<p class="empty-inline">Pergunta não respondida neste período.</p>');

    var r = m.reflection;
    $('insight-reflection').innerHTML = r.answered
      ? block('Se eu repetisse este dia por um mês…', 'Respostas em ' + days(r.answered) + '.',
          barList(r.items.map(function(it){ return {label: it.label, amount: it.count}; }), {
            base: r.answered, track: true,
            value: function(it){ return days(it.amount) + ' · ' + fmtPct(it.amount / r.answered); }
          }))
      : block('Se eu repetisse este dia por um mês…', '', '<p class="empty-inline">Pergunta não respondida neste período.</p>');
  }

  function renderWins(m){
    var w = m.wins;
    var g = m.good;
    function stat(n, text){ return '<div><p class="big-line"><strong>' + n + ' de ' + days(m.n) + '</strong> <span>' + text + '</span></p>' + meter(n, m.n) + '</div>'; }
    var html = '<div class="wins-stats">' +
      stat(w.winDays, 'com pequena vitória') +
      stat(g.goodDays, 'com algo bom além do trabalho') +
      stat(g.noAvoid, 'sem evitar nada') +
      stat(g.nothing, 'sem nada atrapalhando') +
      '</div>';
    if(w.items.length){
      var LIMIT = 5;
      var list = state.showAllWins ? w.items : w.items.slice(0, LIMIT);
      html += '<h3>Registros do período</h3><ol class="timeline">' + list.map(function(e){
        return '<li><span class="tl-date">' + esc(D.fmtBR(e.date)) + '</span>' +
          (e.smallWin ? '<p><span class="tl-tag win">Vitória</span>' + esc(e.smallWin) + '</p>' : '') +
          (e.goodThing ? '<p><span class="tl-tag good">Coisa boa</span>' + esc(e.goodThing) + '</p>' : '') +
          (e.improvement ? '<p><span class="tl-tag imp">Melhoria</span>' + esc(e.improvement) + '</p>' : '') + '</li>';
      }).join('') + '</ol>';
      if(w.items.length > LIMIT){
        html += '<button type="button" class="btn-add" id="wins-toggle">' +
          (state.showAllWins ? 'Mostrar menos' : 'Mostrar todos (' + w.items.length + ')') + '</button>';
      }
    } else {
      html += '<p class="empty-inline">Nenhuma vitória, coisa boa ou melhoria registrada neste período.</p>';
    }
    $('wins-block').innerHTML = html;
    var btn = $('wins-toggle');
    if(btn) btn.addEventListener('click', function(){ state.showAllWins = !state.showAllWins; renderWins(m); });
  }

  // ---------- render principal ----------
  function render(){
    var all = R.getAll();
    var empty = $('progress-empty'), content = $('progress-content'), periodCard = document.querySelector('.period-card');
    if(!all.length){
      state.model = null;
      periodCard.hidden = true;
      content.hidden = true;
      empty.hidden = false;
      empty.innerHTML = '<p class="empty-state">Ainda não há checkouts salvos. Assim que você salvar o primeiro fechamento do dia, esta página mostra sua evolução.</p>';
      return;
    }
    periodCard.hidden = false;
    var range = periodRange(all);
    var m = buildModel(all, range);
    state.model = m;

    $('period-summary').innerHTML = '<span class="num">' + esc(D.fmtBR(range.start)) + ' – ' + esc(D.fmtBR(range.end)) + '</span> · ' +
      (m.n ? esc(days(m.n)) + ' com checkout' : 'nenhum checkout');

    if(!m.n){
      content.hidden = true;
      empty.hidden = false;
      empty.innerHTML = '<p class="empty-state">Nenhum checkout entre ' + esc(D.fmtBR(range.start)) + ' e ' + esc(D.fmtBR(range.end)) +
        '. Escolha outro período para ver sua evolução.</p>';
      return;
    }
    empty.hidden = true;
    content.hidden = false;
    renderKPIs(m);
    renderCharts();
    renderProjects(m);
    renderBehavior(m);
    renderWins(m);
  }

  // ---------- eventos ----------
  var chips = $('period-chips');
  chips.addEventListener('click', function(e){
    var btn = e.target.closest('.chip');
    if(!btn) return;
    var all = chips.querySelectorAll('.chip');
    for(var i = 0; i < all.length; i++){
      all[i].classList.toggle('selected', all[i] === btn);
      all[i].setAttribute('aria-checked', all[i] === btn ? 'true' : 'false');
    }
    state.period = btn.dataset.period;
    state.showAllWins = false;
    var custom = $('period-custom');
    custom.hidden = state.period !== 'custom';
    if(state.period === 'custom'){
      if(!state.customStart && !state.customEnd){
        var today = D.today();
        state.customStart = D.addDays(today, -29);
        state.customEnd = today;
      }
      $('period-start').value = state.customStart;
      $('period-end').value = state.customEnd;
    }
    render();
  });
  function onCustomChange(){
    state.customStart = $('period-start').value;
    state.customEnd = $('period-end').value;
    render();
  }
  $('period-start').addEventListener('change', onCustomChange);
  $('period-end').addEventListener('change', onCustomChange);

  document.addEventListener('checkout:tab', function(e){
    state.visible = e.detail && e.detail.tab === 'progress';
    if(state.visible) render();
  });

  var resizeTimer, lastWidth = 0;
  window.addEventListener('resize', function(){
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function(){
      var w = $('chart-rating').clientWidth;
      if(state.visible && state.model && w !== lastWidth){ lastWidth = w; renderCharts(); }
    }, 150);
  });

  // Fecha o tooltip ao tocar fora do gráfico (celular).
  document.addEventListener('pointerdown', function(e){
    if(!state.visible || e.target.closest('.chart-canvas')) return;
    var tips = document.querySelectorAll('#view-progress .chart-tip');
    for(var i = 0; i < tips.length; i++) tips[i].hidden = true;
    var layers = document.querySelectorAll('#view-progress .hover-layer');
    for(var j = 0; j < layers.length; j++) layers[j].innerHTML = '';
  });

  // exposto apenas para testes/depuração
  window.CheckoutProgress = {render: render, buildModel: buildModel, periodRange: periodRange, state: state};
  // Componentes de gráfico reaproveitados pela aba Projetos (sem duplicar código).
  window.CheckoutCharts = {drawChart: drawChart, niceTicks: niceTicks, COLOR: COLOR};
})();
