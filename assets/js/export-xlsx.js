/*
 * Exportação para Excel (.xlsx) com o SheetJS incluído localmente
 * (assets/vendor/xlsx.mini.min.js), para funcionar também offline.
 *
 * Abas geradas:
 *   1. Resumo diário – uma linha por checkout
 *   2. Projetos      – uma linha por projeto em cada dia
 *   3. Indicadores   – resumo geral (com fórmulas ligadas às outras abas)
 *
 * A planilha sempre traz todo o histórico de checkouts finalizados;
 * rascunhos automáticos não entram. O backup JSON continua existindo à parte.
 */
(function(){
  'use strict';
  var R = window.CheckoutRecords;
  if(!R) return;
  var D = R.date;

  var LIB_SRC = 'assets/vendor/xlsx.mini.min.js';
  var MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  var SHEET_DAYS = 'Resumo diário', SHEET_PROJECTS = 'Projetos', SHEET_KPI = 'Indicadores';
  var FMT = {date: 'dd/mm/yyyy', datetime: 'dd/mm/yyyy hh:mm', hours: '0.0#', avg: '0.0', pct: '0%', int: '0'};

  // ---------- carregamento sob demanda da biblioteca ----------
  var libPromise = null;
  function loadLib(){
    if(window.XLSX) return Promise.resolve(window.XLSX);
    if(libPromise) return libPromise;
    libPromise = new Promise(function(resolve, reject){
      var s = document.createElement('script');
      s.src = LIB_SRC;
      s.async = true;
      s.onload = function(){ window.XLSX ? resolve(window.XLSX) : reject(new Error('Biblioteca XLSX indisponível')); };
      s.onerror = function(){ libPromise = null; s.remove(); reject(new Error('Falha ao carregar a biblioteca XLSX')); };
      document.head.appendChild(s);
    });
    return libPromise;
  }
  // Pré-carrega quando a aba com o botão é aberta, para o clique ser imediato
  // (no Android, o compartilhamento precisa acontecer logo após o toque).
  function preload(){
    var idle = window.requestIdleCallback || function(fn){ return setTimeout(fn, 300); };
    idle(function(){ loadLib().catch(function(){}); });
  }

  // ---------- células ----------
  var EXCEL_EPOCH = Date.UTC(1899, 11, 30);
  function dateSerial(iso){
    var p = iso.split('-').map(Number);
    return (Date.UTC(p[0], p[1] - 1, p[2]) - EXCEL_EPOCH) / 86400000;
  }
  function nowSerial(){
    var d = new Date();
    return (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()) - EXCEL_EPOCH) / 86400000;
  }
  function dateCell(iso){ return {t: 'n', v: dateSerial(iso), z: FMT.date}; }
  function num(v, z){ return v === null || v === undefined ? null : {t: 'n', v: v, z: z}; }
  function text(v){ return v ? String(v) : null; }
  function formula(f, cached, z){
    if(typeof cached === 'number') return {t: 'n', f: f, v: cached, z: z};
    return {t: 's', f: f, v: cached === null || cached === undefined ? '' : String(cached)};
  }
  function yesNo(v){ return v === 'sim' ? 'Sim' : v === 'nao' ? 'Não' : null; }
  function labels(values, group, other){
    var out = values.map(function(v){ return v === 'outro' && other ? 'Outro: ' + other : R.label(group, v); });
    if(other && values.indexOf('outro') === -1) out.push('Outro: ' + other);
    return out.length ? out.join('; ') : null;
  }
  function quoteSheet(name){ return "'" + name.replace(/'/g, "''") + "'"; }
  function colLetter(i){ var s = ''; i++; while(i > 0){ var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }

  // Largura das colunas conforme o conteúdo (com limites para textos longos).
  function fitColumns(rows, min, max){
    var widths = [];
    rows.forEach(function(row){
      row.forEach(function(cell, c){
        if(cell === null || cell === undefined) return;
        var len;
        if(typeof cell === 'object'){
          if(cell.z === FMT.date) len = 10;
          else if(cell.z === FMT.datetime) len = 16;
          else if(cell.t === 'n') len = String(Math.round(cell.v * 100) / 100).length + 2;
          else len = String(cell.v || '').length;
        } else {
          len = String(cell).split('\n').reduce(function(a, l){ return Math.max(a, l.length); }, 0);
        }
        widths[c] = Math.max(widths[c] || 0, len);
      });
    });
    return widths.map(function(w, c){
      var lo = Array.isArray(min) ? (min[c] || 8) : (min || 8);
      var hi = Array.isArray(max) ? (max[c] || 50) : (max || 50);
      return {wch: Math.max(lo, Math.min(hi, (w || 0) + 2))};
    });
  }

  // ---------- montagem da planilha ----------
  function buildWorkbook(XLSX, entries){
    var wb = XLSX.utils.book_new();
    wb.Props = {Title: 'Checkout Diário – Luiza', Subject: 'Histórico de checkouts', Author: 'Checkout Diário'};

    // ----- Aba 1: Resumo diário -----
    var dayHeader = [
      'Data', 'Horas planejadas', 'Horas realizadas', 'Tarefa evitada', 'Tarefa iniciada?',
      'Tempo na tarefa evitada', 'Motivos da dificuldade', 'Distrações', 'Entregas realizadas',
      'Projeto parado?', 'Projeto parado', 'Dias sem avanço', 'Motivo da paralisação',
      'Prioridade de amanhã', 'Reflexão do dia', 'Nota do dia', 'Pequena vitória', 'Melhoria para amanhã',
      // novas colunas no fim, para não mudar a posição das antigas (fórmulas e filtros continuam valendo)
      'Evitou alguma tarefa?', 'Ansiedade (0 a 4)', 'Ansiedade', 'Conseguiu se autorregular?', 'O que fez para se autorregular',
      'Horas de sono', 'Qualidade do sono (1 a 5)', 'Qualidade do sono', 'Algo bom além do trabalho'
    ];
    var dayRows = [dayHeader];
    entries.forEach(function(e){
      var showStalled = e.stalled !== 'nao';   // campos do projeto parado só valem se não respondeu "Não"
      var showTime = e.avoidedStarted !== 'nao';
      dayRows.push([
        dateCell(e.date),
        num(e.planned, FMT.hours),
        num(e.actual, FMT.hours),
        text(e.avoidedTask),
        yesNo(e.avoidedStarted),
        showTime ? text(e.avoidedTime) : null,
        labels(e.avoidedReasons, 'avoidedReasons', e.avoidedOther),
        labels(e.distractions, 'distractions', e.distractionsOther),
        text(e.delivered),
        yesNo(e.stalled),
        showStalled ? text(e.stalledName) : null,
        showStalled ? num(e.stalledDays, FMT.int) : null,
        showStalled ? text(e.stalledReason) : null,
        text(e.tomorrowPriority),
        e.reflection ? R.label('reflection', e.reflection) : null,
        num(e.rating, FMT.int),
        text(e.smallWin),
        text(e.improvement),
        yesNo(e.avoidedAny),
        num(e.anxiety, FMT.int),
        e.anxiety !== null ? R.label('anxiety', String(e.anxiety)) : null,
        e.regulated ? R.label('regulated', e.regulated) : null,
        labels(e.regulationActions, 'regulationActions', e.regulationOther),
        num(e.sleepHours, FMT.hours),
        num(e.sleepQuality, FMT.int),
        e.sleepQuality !== null ? R.label('sleepQuality', String(e.sleepQuality)) : null,
        text(e.goodThing)
      ]);
    });
    var wsDays = XLSX.utils.aoa_to_sheet(dayRows);
    wsDays['!cols'] = fitColumns(dayRows, [12, 10, 10, 18, 10, 14, 22, 22, 24, 10, 16, 10, 22, 22, 22, 8, 22, 22, 10, 10, 10, 12, 24, 10, 10, 10, 24], 48);
    wsDays['!autofilter'] = {ref: 'A1:' + colLetter(dayHeader.length - 1) + dayRows.length};
    XLSX.utils.book_append_sheet(wb, wsDays, SHEET_DAYS);

    // ----- Aba 2: Projetos -----
    // A coluna E traz o projeto do cadastro (aba Projetos do app): assim nomes
    // antigos de projetos renomeados somam no projeto certo. O nome digitado no
    // checkout (coluna B) continua exatamente como foi registrado.
    var PM = window.ProjectManager;
    var projRows = [['Data', 'Projeto', 'Horas dedicadas', 'Progresso realizado', 'Projeto no cadastro']];
    var groups = {}, order = [];
    entries.forEach(function(e){
      e.projects.forEach(function(p){
        var name = p.name || '(sem nome)';
        var entity = p.name && PM ? PM.resolveName(p.name) : null;
        var canonical = entity && entity.project ? entity.project.name : name;
        projRows.push([dateCell(e.date), name, num(p.hours, FMT.hours), text(p.progress), canonical]);
        var key = entity && entity.id ? 'id:' + entity.id : (p.name ? p.key : '__sem_nome__');
        if(!groups[key]){ groups[key] = {name: canonical, hours: 0, dates: {}, spellings: {}, entity: !!(entity && entity.id)}; order.push(key); }
        var g = groups[key];
        if(!g.entity){                         // sem cadastro: grafia mais usada (em empate, a mais recente)
          g.spellings[name] = (g.spellings[name] || 0) + 1;
          if(g.spellings[name] >= (g.spellings[g.name] || 0)) g.name = name;
        }
        groups[key].hours += p.hours || 0;
        groups[key].dates[e.date] = true;
      });
    });
    // Sem cadastro, a coluna E repete a grafia usada no agrupamento.
    projRows.forEach(function(r, i){
      if(i === 0) return;
      var ent = PM && r[1] !== '(sem nome)' ? PM.resolveName(r[1]) : null;
      if(!(ent && ent.id)){
        var k = r[1] === '(sem nome)' ? '__sem_nome__' : R.nameKey(r[1]);
        if(groups[k]) r[4] = groups[k].name;
      }
    });
    var wsProj = XLSX.utils.aoa_to_sheet(projRows);
    wsProj['!cols'] = fitColumns(projRows, [12, 18, 10, 30, 18], [12, 40, 16, 70, 40]);
    if(projRows.length > 1) wsProj['!autofilter'] = {ref: 'A1:E' + projRows.length};
    XLSX.utils.book_append_sheet(wb, wsProj, SHEET_PROJECTS);

    // ----- Aba 3: Indicadores -----
    var n = entries.length;
    var last = n + 1;                       // última linha de dados na aba 1
    var S = quoteSheet(SHEET_DAYS);
    function rng(col){ return S + '!$' + col + '$2:$' + col + '$' + last; }
    var rated = entries.filter(function(e){ return e.rating !== null; });
    var withActual = entries.filter(function(e){ return e.actual !== null; });
    var both = entries.filter(function(e){ return e.actual !== null && e.planned !== null && e.planned > 0; });
    var totalPlanned = entries.reduce(function(a, e){ return a + (e.planned || 0); }, 0);
    var totalActual = entries.reduce(function(a, e){ return a + (e.actual || 0); }, 0);
    var avgRating = rated.length ? rated.reduce(function(a, e){ return a + e.rating; }, 0) / rated.length : null;
    var avgActual = withActual.length ? totalActual / withActual.length : null;
    var bothA = both.reduce(function(a, e){ return a + e.actual; }, 0);
    var bothP = both.reduce(function(a, e){ return a + e.planned; }, 0);
    var compliance = both.length ? bothA / bothP : null;
    function avgOf(field){
      var vals = entries.map(function(e){ return e[field]; }).filter(function(v){ return v !== null && v !== undefined; });
      return vals.length ? vals.reduce(function(a, v){ return a + v; }, 0) / vals.length : null;
    }

    var projList = order.map(function(k){ return groups[k]; })
      .sort(function(a, b){ return b.hours - a.hours || a.name.localeCompare(b.name, 'pt-BR'); });
    var namedCount = order.filter(function(k){ return k !== '__sem_nome__'; }).length;

    var PROJ_TABLE_START = 18;                // linha do cabeçalho "Projeto | Horas..."
    var firstP = PROJ_TABLE_START + 1, lastP = PROJ_TABLE_START + projList.length;
    var projNamesRange = '$A$' + firstP + ':$A$' + lastP;

    var kpi = [
      ['Checkout Diário – Luiza · Indicadores gerais'],
      ['Período dos registros', n ? D.fmtBR(entries[0].date) + ' a ' + D.fmtBR(entries[n - 1].date) : '—'],
      ['Gerado em', {t: 'n', v: nowSerial(), z: FMT.datetime}],
      [],
      ['Indicador', 'Valor', 'Como é calculado'],
      ['Dias registrados', formula('COUNT(' + rng('A') + ')', n, FMT.int), 'Dias com checkout salvo (rascunhos automáticos não entram).'],
      ['Média das notas', formula('IFERROR(AVERAGE(' + rng('P') + '),"")', avgRating, FMT.avg), 'Média das notas preenchidas; dias sem nota ficam de fora.'],
      ['Total de horas planejadas', formula('SUM(' + rng('B') + ')', totalPlanned, FMT.hours), 'Soma da coluna "Horas planejadas".'],
      ['Total de horas realizadas', formula('SUM(' + rng('C') + ')', totalActual, FMT.hours), 'Soma da coluna "Horas realizadas".'],
      ['Média de horas realizadas por dia', formula('IFERROR(AVERAGE(' + rng('C') + '),"")', avgActual, FMT.hours), 'Só dias com horas realizadas informadas; dias sem checkout não contam como zero.'],
      ['Percentual de cumprimento', formula('IFERROR(SUMIFS(' + rng('C') + ',' + rng('C') + ',"<>",' + rng('B') + ',">0")/SUMIFS(' + rng('B') + ',' + rng('B') + ',">0",' + rng('C') + ',"<>"),"")', compliance, FMT.pct),
        'Horas realizadas ÷ planejadas, só nos dias com as duas informações.'],
      ['Projetos trabalhados', projList.length ? formula('SUMPRODUCT(--(' + projNamesRange + '<>"(sem nome)"))', namedCount, FMT.int) : num(0, FMT.int), 'Projetos distintos com registro (nomes antigos de projetos renomeados contam no projeto atual).'],
      ['Ansiedade média (0 a 4)', formula('IFERROR(AVERAGE(' + rng('T') + '),"")', avgOf('anxiety'), FMT.avg), 'Só dias com a pergunta respondida. Quanto mais baixo, mais tranquilo.'],
      ['Média de horas de sono', formula('IFERROR(AVERAGE(' + rng('X') + '),"")', avgOf('sleepHours'), FMT.hours), 'Só noites com horas informadas.'],
      ['Qualidade média do sono (1 a 5)', formula('IFERROR(AVERAGE(' + rng('Y') + '),"")', avgOf('sleepQuality'), FMT.avg), 'Só noites com a qualidade avaliada.'],
      [],
      ['Horas por projeto'],
      ['Projeto', 'Horas', 'Dias com registro', '% das horas']
    ];
    var P = quoteSheet(SHEET_PROJECTS);
    var pLast = Math.max(2, projRows.length);
    var projHoursTotal = projList.reduce(function(a, g){ return a + g.hours; }, 0);
    projList.forEach(function(g, i){
      var row = firstP + i;
      kpi.push([
        g.name,
        formula('SUMPRODUCT((' + P + '!$E$2:$E$' + pLast + '=A' + row + ')*' + P + '!$C$2:$C$' + pLast + ')', g.hours, FMT.hours),
        num(Object.keys(g.dates).length, FMT.int),
        formula('IFERROR(B' + row + '/SUM($B$' + firstP + ':$B$' + lastP + '),"")', projHoursTotal ? g.hours / projHoursTotal : null, FMT.pct)
      ]);
    });
    if(projList.length){
      kpi.push(['Total', formula('SUM(B' + firstP + ':B' + lastP + ')', projHoursTotal, FMT.hours), null,
        formula('IFERROR(SUM(D' + firstP + ':D' + lastP + '),"")', projHoursTotal ? 1 : null, FMT.pct)]);
    } else {
      kpi.push(['Nenhum projeto registrado.']);
    }
    var wsKpi = XLSX.utils.aoa_to_sheet(kpi);
    wsKpi['!cols'] = [{wch: 36}, {wch: 14}, {wch: 18}, {wch: 14}];
    XLSX.utils.book_append_sheet(wb, wsKpi, SHEET_KPI);

    if(PM) appendProjectSheets(XLSX, wb, PM);
    return wb;
  }

  // ----- Abas 4 a 6: cadastro de projetos, tarefas, marcos e bloqueios -----
  function stamp(iso){ return iso ? dateCell(String(iso).slice(0, 10)) : null; }
  function appendProjectSheets(XLSX, wb, PM){
    var projects = PM.getAll({includeArchived: true});
    var index = PM.activityIndex();
    var P = PM.PRIORITY_LABEL, S = PM.STATUS_LABEL;

    var cad = [['Projeto', 'Status', 'Prioridade', 'Descrição', 'Objetivo', 'Por que estou fazendo isso', 'Critério de conclusão',
      'Início', 'Prazo', 'Próxima ação', 'Itens concluídos', 'Itens executáveis', 'Progresso', 'Horas investidas',
      'Último registro no checkout', 'Bloqueios abertos', 'Nomes anteriores', 'Criado em', 'Atualizado em']];
    projects.forEach(function(p){
      var prog = PM.getProgress(p);
      var act = index.byProject[p.id] || {hours: 0, last: ''};
      cad.push([p.name, S[p.status], p.priority ? P[p.priority] : null, text(p.description), text(p.objective), text(p.why), text(p.definitionOfDone),
        p.startDate ? dateCell(p.startDate) : null, p.dueDate ? dateCell(p.dueDate) : null, text(p.nextAction),
        prog ? num(prog.done, FMT.int) : null, prog ? num(prog.total, FMT.int) : null, prog ? num(prog.ratio, FMT.pct) : null,
        num(act.hours, FMT.hours), act.last ? dateCell(act.last) : null,
        num(PM.openBlockers(p).length, FMT.int), p.aliases.length ? p.aliases.join('; ') : null, stamp(p.createdAt), stamp(p.updatedAt)]);
    });
    var wsCad = XLSX.utils.aoa_to_sheet(cad);
    wsCad['!cols'] = fitColumns(cad, [24, 12, 10, 24, 24, 24, 28, 12, 12, 28, 10, 10, 10, 10, 12, 10, 20, 12, 12], 48);
    if(cad.length > 1) wsCad['!autofilter'] = {ref: 'A1:' + colLetter(cad[0].length - 1) + cad.length};
    XLSX.utils.book_append_sheet(wb, wsCad, 'Cadastro de projetos');

    var tasks = [['Projeto', 'Tarefa', 'Subtarefa', 'Status', 'Prioridade', 'Prazo', 'Estimativa (h)', 'Criada em', 'Concluída em', 'Descrição']];
    projects.forEach(function(p){
      p.tasks.forEach(function(t){
        tasks.push([p.name, t.title, null, PM.TASK_STATUS_LABEL[t.status], t.priority ? P[t.priority] : null, t.dueDate ? dateCell(t.dueDate) : null,
          num(t.estimate, FMT.hours), stamp(t.createdAt), stamp(t.completedAt), text(t.description)]);
        (t.subtasks || []).forEach(function(s){
          tasks.push([p.name, t.title, s.title, PM.TASK_STATUS_LABEL[s.status], s.priority ? P[s.priority] : null, s.dueDate ? dateCell(s.dueDate) : null,
            num(s.estimate, FMT.hours), stamp(s.createdAt), stamp(s.completedAt), text(s.description)]);
        });
      });
    });
    var wsTasks = XLSX.utils.aoa_to_sheet(tasks);
    wsTasks['!cols'] = fitColumns(tasks, [24, 28, 24, 12, 10, 12, 10, 12, 12, 30], 50);
    if(tasks.length > 1) wsTasks['!autofilter'] = {ref: 'A1:J' + tasks.length};
    XLSX.utils.book_append_sheet(wb, wsTasks, 'Tarefas');

    var mb = [['Projeto', 'Tipo', 'Descrição', 'Status', 'Categoria', 'Data / prazo', 'Concluído ou resolvido em', 'Detalhes / possível solução']];
    projects.forEach(function(p){
      p.milestones.forEach(function(m){
        mb.push([p.name, 'Marco', m.name, m.status === 'done' ? 'Concluído' : 'Pendente', null, m.dueDate ? dateCell(m.dueDate) : null, stamp(m.completedAt), text(m.description)]);
      });
      p.blockers.forEach(function(b){
        mb.push([p.name, 'Bloqueio', b.description, b.status === 'open' ? 'Aberto' : 'Resolvido', PM.BLOCKER_LABEL[b.category], b.date ? dateCell(b.date) : null, stamp(b.resolvedAt), text(b.solution)]);
      });
    });
    var wsMb = XLSX.utils.aoa_to_sheet(mb);
    wsMb['!cols'] = fitColumns(mb, [24, 10, 30, 12, 22, 12, 14, 34], 50);
    if(mb.length > 1) wsMb['!autofilter'] = {ref: 'A1:H' + mb.length};
    XLSX.utils.book_append_sheet(wb, wsMb, 'Marcos e bloqueios');
  }

  // ---------- exportação ----------
  async function exportXlsx(){
    var entries = R.getAll();
    var hasProjects = window.ProjectManager && window.ProjectManager.getAll({includeArchived: true}).length;
    if(!entries.length && !hasProjects) return {result: 'empty'};
    var XLSX = await loadLib();
    var wb = buildWorkbook(XLSX, entries);
    var data = XLSX.write(wb, {bookType: 'xlsx', type: 'array', compression: true});
    var filename = 'checkout-luiza-' + D.today() + '.xlsx';
    var file = new File([data], filename, {type: MIME});
    var result = await R.shareOrDownload(file, filename);
    return {result: result, days: entries.length};
  }

  document.addEventListener('click', async function(e){
    var btn = e.target.closest && e.target.closest('.js-export-xlsx');
    if(!btn) return;
    var status = document.getElementById(btn.dataset.status);
    var setStatus = function(msg){ if(status) status.textContent = msg; };
    btn.disabled = true;
    setStatus('Gerando planilha...');
    try{
      var out = await exportXlsx();
      if(out.result === 'empty') setStatus('Ainda não há checkouts salvos para exportar.');
      else if(out.result === 'shared') setStatus('Planilha com ' + out.days + (out.days === 1 ? ' dia' : ' dias') + ' pronta. Escolha Arquivos, Drive ou outro local para guardá-la.');
      else if(out.result === 'downloaded') setStatus('Planilha com ' + out.days + (out.days === 1 ? ' dia' : ' dias') + ' salva nos downloads do aparelho.');
      else setStatus('Exportação cancelada.');
    }catch(err){
      setStatus('Não foi possível gerar a planilha neste aparelho. Tente novamente.');
    }finally{
      btn.disabled = false;
    }
  });

  document.addEventListener('checkout:tab', function(e){
    var tab = e.detail && e.detail.tab;
    if(tab === 'progress' || tab === 'history') preload();
  });

  // exposto para testes/depuração
  window.CheckoutExport = {buildWorkbook: buildWorkbook, exportXlsx: exportXlsx, loadLib: loadLib};
})();
