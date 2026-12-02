/*
 * Aba "Projetos": visão geral e página de cada projeto.
 * Toda a lógica de dados fica no ProjectManager (projects.js); aqui só há
 * renderização e eventos. Fluxo pensado para: abrir → achar o projeto →
 * ver onde parei → saber o próximo passo → começar.
 */
(function(){
  'use strict';
  var PM = window.ProjectManager, R = window.CheckoutRecords;
  var root = document.getElementById('view-projects');
  if(!PM || !R || !root) return;
  var D = R.date;

  var ui = {
    visible: false, busy: false,
    openId: null,
    filter: 'all', q: '', sort: 'priority', view: 'list',
    newOpen: false,
    drafts: {},            // textos digitados em formulários ainda não enviados
    expanded: {},          // tarefas/itens abertos para edição
    taskFilter: 'pending',
    editAbout: false, editNext: false,
    forms: {},             // formulários opcionais abertos (decisão, bloqueio, revisão...)
    openNote: null, noteMode: {},
    suggestNext: {},       // projetos cuja próxima ação acabou de ser concluída
    activityLimit: 8,
    error: {}
  };
  var snap = null;

  // ---------- utilitários ----------
  function esc(s){ return (s === null || s === undefined ? '' : String(s)).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function fmtNum(n, d){ return Number(n).toLocaleString('pt-BR', {minimumFractionDigits: 0, maximumFractionDigits: d === undefined ? 1 : d}); }
  function fmtHours(n){ return fmtNum(n, 1) + ' h'; }
  function plural(n, a, b){ return n === 1 ? a : b; }
  function br(iso){ return iso ? D.fmtBR(iso.slice(0, 10)) : ''; }
  function shortBR(iso){ var p = iso.slice(0, 10).split('-'); return p[2] + '/' + p[1]; }
  function dueInfo(iso, done){
    if(!iso) return null;
    var diff = D.daysBetween(D.today(), iso);
    if(done) return {text: br(iso), cls: ''};
    if(diff < 0) return {text: br(iso) + ' · atrasado ' + (-diff) + ' ' + plural(-diff, 'dia', 'dias'), cls: 'is-late'};
    if(diff === 0) return {text: 'Hoje', cls: 'is-soon'};
    if(diff === 1) return {text: 'Amanhã', cls: 'is-soon'};
    return {text: br(iso) + ' · em ' + diff + ' dias', cls: diff <= 7 ? 'is-soon' : ''};
  }
  function opt(value, label, sel){ return '<option value="' + esc(value) + '"' + (value === sel ? ' selected' : '') + '>' + esc(label) + '</option>'; }
  function draft(fk, dflt){ return Object.prototype.hasOwnProperty.call(ui.drafts, fk) ? ui.drafts[fk] : (dflt || ''); }
  function clearDrafts(prefix){ Object.keys(ui.drafts).forEach(function(k){ if(k.indexOf(prefix) === 0) delete ui.drafts[k]; }); }
  function item(id){ if(!snap) return null; for(var i = 0; i < snap.items.length; i++) if(snap.items[i].project.id === id) return snap.items[i]; return null; }
  var VAGUE = /^(continuar|seguir|estudar|resolver|ver|fazer|mexer|trabalhar|olhar|pensar|avan[çc]ar|terminar)\b/i;

  // ---------- aviso flutuante ----------
  var toastEl, toastTimer;
  function toast(msg, kind){
    if(!toastEl){ toastEl = document.createElement('div'); toastEl.className = 'pm-toast'; toastEl.setAttribute('role', 'status'); document.body.appendChild(toastEl); }
    toastEl.textContent = msg;
    toastEl.className = 'pm-toast show' + (kind === 'error' ? ' is-error' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function(){ toastEl.className = 'pm-toast'; }, kind === 'error' ? 6000 : 2600);
  }

  // ---------- renderização ----------
  function render(){
    if(!ui.visible) return;
    snap = PM.snapshot();
    if(ui.openId && !item(ui.openId)) ui.openId = null;
    root.innerHTML = ui.openId ? detailHTML(item(ui.openId)) : overviewHTML();
    if(ui.openId) drawActivityChart(item(ui.openId));
  }
  // Executa uma ação, re-renderiza e devolve o foco ao campo equivalente.
  function run(fn, okMsg){
    var a = document.activeElement;
    var fk = a && root.contains(a) && a.getAttribute ? a.getAttribute('data-fk') : null;
    var s1 = null, s2 = null;
    if(fk){ try{ s1 = a.selectionStart; s2 = a.selectionEnd; }catch(e){} }
    var y = window.scrollY;
    var ok = true;
    ui.busy = true;
    try{ fn(); }catch(e){ ok = false; toast(e && e.message ? e.message : 'Não foi possível concluir a ação.', 'error'); }
    finally{ ui.busy = false; }
    render();
    window.scrollTo(0, y);
    if(fk){
      var n = root.querySelector('[data-fk="' + fk.replace(/"/g, '\\"') + '"]');
      if(n){ n.focus({preventScroll: true}); try{ if(s1 !== null && n.setSelectionRange) n.setSelectionRange(s1, s2); }catch(e){} }
    }
    if(ok && okMsg) toast(okMsg);
    return ok;
  }

  // ===================== VISÃO GERAL =====================
  var STATUS_FILTERS = [['all', 'Todos'], ['not_started', 'Não iniciados'], ['active', 'Em andamento'], ['paused', 'Pausados'], ['done', 'Concluídos'], ['archived', 'Arquivados']];
  var SORTS = [['priority', 'Prioridade'], ['updated', 'Atualização'], ['due', 'Prazo mais próximo'], ['progress', 'Progresso'], ['hours', 'Horas investidas']];
  var PRIO_RANK = {high: 0, medium: 1, low: 2, '': 3};

  function statusPill(s){ return '<span class="st-pill st-' + s + '">' + esc(PM.STATUS_LABEL[s]) + '</span>'; }
  function prioPill(p){ return p ? '<span class="prio-pill prio-' + p + '">' + esc(PM.PRIORITY_LABEL[p]) + '</span>' : ''; }
  function progressHTML(prog){
    if(!prog) return '<span class="pj-progress-empty">Nenhuma tarefa cadastrada</span>';
    var pct = Math.round(prog.ratio * 100);
    return '<span class="pj-progress"><span class="meter"><span style="width:' + pct + '%"></span></span>' +
      '<span class="pj-progress-label">' + prog.done + ' de ' + prog.total + ' ' + plural(prog.total, 'item concluído', 'itens concluídos') + ' · ' + pct + '%</span></span>';
  }
  function sortItems(list){
    function touched(a, b){ return b.touched > a.touched ? 1 : b.touched < a.touched ? -1 : 0; }
    function byName(a, b){ return a.project.name.localeCompare(b.project.name, 'pt-BR'); }
    var by = {
      priority: function(a, b){ return PRIO_RANK[a.project.priority] - PRIO_RANK[b.project.priority]; },
      updated: touched,
      due: function(a, b){ var x = a.project.dueDate || '9999', y = b.project.dueDate || '9999'; return x < y ? -1 : x > y ? 1 : 0; },
      progress: function(a, b){ return (b.progress ? b.progress.ratio : -1) - (a.progress ? a.progress.ratio : -1); },
      hours: function(a, b){ return b.hours - a.hours; }
    }[ui.sort];
    return list.slice().sort(function(a, b){ return by(a, b) || touched(a, b) || byName(a, b); });
  }
  function visibleItems(){
    var q = PM.nameKey(ui.q);
    return snap.items.filter(function(it){
      var p = it.project;
      if(ui.view === 'board'){ if(p.status === 'archived') return false; }
      else if(ui.filter === 'all'){ if(p.status === 'archived') return false; }
      else if(p.status !== ui.filter) return false;
      if(!q) return true;
      return [p.name].concat(p.aliases).some(function(n){ return PM.nameKey(n).indexOf(q) !== -1; });
    });
  }

  function overviewHTML(){
    var h = '<div class="pj-head"><div><h2 class="pj-title">Projetos</h2><p class="pj-sub">O que fazer, o que já foi feito e o próximo passo de cada projeto.</p></div>' +
      '<button type="button" class="btn-primary" data-act="new-open"' + (ui.newOpen ? ' hidden' : '') + '>+ Novo projeto</button></div>';
    h += alertsHTML();
    if(ui.newOpen) h += newProjectHTML();
    if(!snap.items.length){
      if(!ui.newOpen) h += '<div class="card pj-empty"><h3>Nenhum projeto ainda</h3><p>Crie um projeto aqui ou registre um projeto no checkout do dia: ele aparece nesta aba automaticamente, com as horas e o histórico.</p><button type="button" class="btn-primary" data-act="new-open">+ Criar o primeiro projeto</button></div>';
      return h;
    }
    var c = snap.counts;
    h += '<section class="card"><div class="kpi-grid pj-kpis">' +
      kpi('Projetos', c.total, c.archived ? c.archived + ' ' + plural(c.archived, 'arquivado', 'arquivados') : 'no total') +
      kpi('Em andamento', c.active, c.not_started ? c.not_started + ' ' + plural(c.not_started, 'não iniciado', 'não iniciados') : 'ativos agora') +
      kpi('Pausados', c.paused, 'aguardando retomada') +
      kpi('Concluídos', c.done, 'com o trabalho encerrado') +
      kpi('Horas nos projetos', fmtHours(snap.hours), 'registradas nos checkouts') +
      '</div></section>';
    h += '<section class="card pj-toolbar">' +
      '<input type="search" class="pj-search" placeholder="Buscar projeto pelo nome" value="' + esc(ui.q) + '" data-role="search" data-fk="search" aria-label="Buscar projeto">' +
      '<div class="pj-toolbar-row">' +
        '<div class="choice-row pj-view" role="group" aria-label="Visualização">' +
          '<button type="button" class="choice-btn' + (ui.view === 'list' ? ' selected' : '') + '" data-act="view" data-view="list">Lista</button>' +
          '<button type="button" class="choice-btn' + (ui.view === 'board' ? ' selected' : '') + '" data-act="view" data-view="board">Quadro</button>' +
        '</div>' +
        (ui.view === 'list' ? '<label class="pj-sort">Ordenar por <select data-role="sort">' + SORTS.map(function(s){ return opt(s[0], s[1], ui.sort); }).join('') + '</select></label>' : '') +
      '</div>' +
      (ui.view === 'list' ? '<div class="period-chips pj-filters" role="radiogroup" aria-label="Filtrar por status">' + STATUS_FILTERS.map(function(f){
        var n = f[0] === 'all' ? snap.items.length - c.archived : c[f[0]];
        return '<button type="button" class="chip' + (ui.filter === f[0] ? ' selected' : '') + '" role="radio" aria-checked="' + (ui.filter === f[0]) + '" data-act="filter" data-filter="' + f[0] + '">' + f[1] + ' <span class="chip-count">' + n + '</span></button>';
      }).join('') + '</div>' : '') +
      '</section>';
    var items = visibleItems();
    if(ui.view === 'board') h += boardHTML(items);
    else if(!items.length) h += '<p class="empty-state pj-none">' + (ui.q ? 'Nenhum projeto com “' + esc(ui.q) + '”.' : 'Nenhum projeto neste filtro.') + '</p>';
    else h += '<div class="pj-grid">' + sortItems(items).map(cardHTML).join('') + '</div>';
    return h;
  }
  function kpi(label, value, sub){
    return '<div class="kpi"><span class="kpi-label">' + esc(label) + '</span><span class="kpi-value">' + esc(value) + '</span><span class="kpi-sub">' + esc(sub) + '</span></div>';
  }
  function alertsHTML(){
    var h = '';
    if(snap.warning) h += '<div class="pj-alert is-warn"><p>' + esc(snap.warning) + '</p></div>';
    snap.conflicts.forEach(function(cf){
      var hours = snap.unresolved[cf.key] ? snap.unresolved[cf.key].hours : 0;
      h += '<div class="pj-alert is-warn"><p><strong>O nome “' + esc(cf.name) + '” corresponde a ' + cf.projects.length + ' projetos.</strong> ' +
        'Os registros do checkout com esse nome' + (hours ? ' (' + fmtHours(hours) + ')' : '') + ' não entram em nenhum deles até você decidir.</p><div class="pj-alert-actions">';
      cf.projects.forEach(function(p){ h += '<button type="button" class="btn-add" data-act="assign-name" data-key="' + esc(cf.key) + '" data-id="' + p.id + '">Ligar a “' + esc(p.name) + '”</button>'; });
      if(cf.projects.length === 2){
        h += '<button type="button" class="btn-add" data-act="merge" data-target="' + cf.projects[0].id + '" data-source="' + cf.projects[1].id + '" data-confirm>Mesclar os dois em “' + esc(cf.projects[0].name) + '”</button>';
      }
      h += '</div></div>';
    });
    var active = snap.counts.active;
    if(active >= 4){
      h += '<div class="pj-alert"><p><strong>' + active + ' projetos em andamento ao mesmo tempo.</strong> Concluir antes de começar outro costuma render mais: veja se algum pode ser pausado.</p></div>';
    }
    return h;
  }
  function cardHTML(it){
    var p = it.project;
    var due = dueInfo(p.dueDate, p.status === 'done');
    var meta = [];
    meta.push('<span><b>' + esc(fmtHours(it.hours)) + '</b> investidas</span>');
    if(due) meta.push('<span class="' + due.cls + '">Prazo ' + esc(due.text) + '</span>');
    meta.push('<span>' + (it.lastActivity ? 'Último registro ' + esc(shortBR(it.lastActivity)) : 'Sem registros no checkout') + '</span>');
    var next = p.nextAction
      ? '<span class="pj-card-next"><span>Próxima ação</span>' + esc(p.nextAction) + '</span>'
      : ((p.status === 'active' || p.status === 'not_started') ? '<span class="pj-card-next is-empty">Próxima ação ainda não definida</span>' : '');
    return '<button type="button" class="pj-card" data-act="open" data-id="' + p.id + '">' +
      '<span class="pj-card-pills">' + statusPill(p.status) + prioPill(p.priority) + (it.openBlockers ? '<span class="st-pill st-blocked">Bloqueado</span>' : '') + '</span>' +
      '<span class="pj-card-title">' + esc(p.name) + '</span>' +
      (p.description ? '<span class="pj-card-desc">' + esc(p.description) + '</span>' : '') +
      next + progressHTML(it.progress) +
      '<span class="pj-card-meta">' + meta.join('') + '</span></button>';
  }
  function boardHTML(items){
    var cols = ['not_started', 'active', 'paused', 'done'];
    return '<div class="pj-board">' + cols.map(function(s){
      var list = sortItems(items.filter(function(it){ return it.project.status === s; }));
      return '<section class="pj-col"><h3>' + esc(PM.STATUS_LABEL[s]) + ' <span class="chip-count">' + list.length + '</span></h3>' +
        (list.length ? list.map(cardHTML).join('') : '<p class="pj-col-empty">Nenhum projeto</p>') + '</section>';
    }).join('') + '</div>';
  }
  function newProjectHTML(){
    var err = ui.error.newProject;
    return '<form class="card pj-new" data-form="new-project" novalidate>' +
      '<h3>Novo projeto</h3>' +
      '<label class="fl">Nome<input type="text" name="name" maxlength="120" autocomplete="off" data-draft="1" data-fk="new:name" value="' + esc(draft('new:name')) + '" placeholder="Ex.: Site do Ateliê Flor"></label>' +
      '<div class="fl-row">' +
        '<label class="fl">Prioridade<select name="priority" data-draft="1" data-fk="new:priority">' + ['high', 'medium', 'low', ''].map(function(v){ return opt(v, PM.PRIORITY_LABEL[v], draft('new:priority', 'medium')); }).join('') + '</select></label>' +
        '<label class="fl">Status inicial<select name="status" data-draft="1" data-fk="new:status">' + ['not_started', 'active', 'paused'].map(function(v){ return opt(v, PM.STATUS_LABEL[v], draft('new:status', 'not_started')); }).join('') + '</select></label>' +
      '</div>' +
      '<details class="pj-more"' + (ui.forms.newMore ? ' open' : '') + ' data-toggle="newMore"><summary>Adicionar detalhes (opcional)</summary>' +
        '<label class="fl">Descrição<textarea name="description" rows="2" data-draft="1" data-fk="new:description">' + esc(draft('new:description')) + '</textarea></label>' +
        '<label class="fl">Objetivo — o que quero alcançar?<textarea name="objective" rows="2" data-draft="1" data-fk="new:objective">' + esc(draft('new:objective')) + '</textarea></label>' +
        '<label class="fl">Por que estou fazendo isso?<textarea name="why" rows="2" data-draft="1" data-fk="new:why">' + esc(draft('new:why')) + '</textarea></label>' +
        '<label class="fl">Critério de conclusão — como saberei que terminou?<textarea name="definitionOfDone" rows="3" data-draft="1" data-fk="new:dod" placeholder="Um critério por linha">' + esc(draft('new:dod')) + '</textarea></label>' +
        '<div class="fl-row"><label class="fl">Início<input type="date" name="startDate" data-draft="1" data-fk="new:start" value="' + esc(draft('new:start', D.today())) + '"></label>' +
        '<label class="fl">Prazo<input type="date" name="dueDate" data-draft="1" data-fk="new:due" value="' + esc(draft('new:due')) + '"></label></div>' +
      '</details>' +
      (err ? '<div class="form-error" role="alert">' + esc(err.message) + (err.id ? ' <button type="button" class="link-btn" data-act="open" data-id="' + err.id + '">Abrir esse projeto</button>' : '') + '</div>' : '') +
      '<div class="form-actions"><button type="submit" class="btn-primary">Criar projeto</button><button type="button" class="btn-add" data-act="new-cancel">Cancelar</button></div>' +
      '</form>';
  }

  // ===================== PÁGINA DO PROJETO =====================
  function detailHTML(it){
    var p = it.project;
    var openBl = PM.openBlockers(p).length;
    var h = '<div class="pd">';
    h += '<button type="button" class="pd-back" data-act="back"><span aria-hidden="true">‹</span> Projetos</button>';
    h += headerHTML(it);
    h += nextActionHTML(it);
    if(openBl) h += blockersHTML(it, true);
    h += statsHTML(it);
    h += '<div class="pd-grid"><div class="pd-main">' + tasksHTML(it) + notesHTML(it) + activityHTML(it) + '</div>' +
      '<div class="pd-side">' + aboutHTML(it) + milestonesHTML(it) + (openBl ? '' : blockersHTML(it, false)) + decisionsHTML(it) + reviewsHTML(it) + manageHTML(it) + '</div></div>';
    return h + '</div>';
  }
  function headerHTML(it){
    var p = it.project;
    return '<header class="pd-header">' +
      '<div class="pd-pills">' +
        '<label class="pill-select st-' + p.status + '"><span class="sr-only">Status</span><select data-pf="status" data-fk="pd:status">' +
          PM.STATUS.map(function(s){ return opt(s, PM.STATUS_LABEL[s], p.status); }).join('') + '</select></label>' +
        '<label class="pill-select prio-sel prio-' + (p.priority || 'none') + '"><span class="sr-only">Prioridade</span><select data-pf="priority" data-fk="pd:priority">' +
          ['high', 'medium', 'low', ''].map(function(v){ return opt(v, v ? 'Prioridade ' + PM.PRIORITY_LABEL[v].toLowerCase() : 'Sem prioridade', p.priority); }).join('') + '</select></label>' +
      '</div>' +
      '<h2 class="pd-title">' + esc(p.name) + '</h2>' +
      (p.description ? '<p class="pd-desc">' + esc(p.description) + '</p>' : '') +
      '</header>';
  }

  function nextActionHTML(it){
    var p = it.project;
    var pending = PM.pendingTasks(p);
    var editing = ui.editNext || !p.nextAction;
    var h = '<section class="card next-card' + (p.nextAction ? '' : ' is-empty') + '" aria-label="Próxima ação">';
    h += '<div class="next-head"><span class="next-label">Próxima ação</span></div>';
    if(ui.suggestNext[p.id]){
      h += '<div class="next-suggest"><p>“' + esc(p.nextAction) + '” foi concluída. Qual é o próximo passo?</p>';
      if(pending.length){
        h += '<div class="next-suggest-list">' + pending.slice(0, 3).map(function(t){
          return '<button type="button" class="btn-add" data-act="next-from-task" data-id="' + t.id + '">' + esc(t.title) + '</button>';
        }).join('') + '</div>';
      }
      h += '<button type="button" class="link-btn" data-act="next-edit">Escrever outra ação</button> <button type="button" class="link-btn" data-act="next-dismiss">Manter como está</button></div>';
    }
    if(editing){
      h += '<form data-form="next" class="next-form">' +
        '<textarea name="text" rows="2" maxlength="2000" data-draft="1" data-fk="next:' + p.id + '" placeholder="Ex.: Pesquisar três opções de hospedagem">' + esc(draft('next:' + p.id, p.nextAction)) + '</textarea>' +
        '<p class="hint-s">Uma ação concreta e pequena, que dê para começar agora.</p>' +
        '<div class="form-actions"><button type="submit" class="btn-primary">Salvar próxima ação</button>' +
        (p.nextAction ? '<button type="button" class="btn-add" data-act="next-cancel">Cancelar</button>' : '') + '</div></form>';
    } else {
      h += '<p class="next-text">' + esc(p.nextAction) + '</p>';
      if(VAGUE.test(p.nextAction)) h += '<p class="hint-s">Dica: “' + esc(p.nextAction.split(' ')[0]) + '…” é amplo. Qual é a primeira coisa física a fazer? Ex.: “Escrever o texto da página Sobre”.</p>';
      h += '<div class="next-actions">' +
        '<button type="button" class="btn-primary" data-act="next-checkout">Levar para o checkout</button>' +
        '<button type="button" class="btn-add" data-act="next-edit">Editar</button>' +
        '<button type="button" class="btn-add btn-quiet" data-act="next-clear" data-confirm>Remover</button></div>';
    }
    if(pending.length){
      h += '<label class="next-pick">Ou escolha uma tarefa pendente <select data-change="next-pick" data-fk="next-pick"><option value="">Escolher…</option>' +
        pending.map(function(t){ return opt(t.id, (t.parentTitle ? t.parentTitle + ' › ' : '') + t.title, p.nextActionTaskId); }).join('') + '</select></label>';
    }
    return h + '</section>';
  }

  function statsHTML(it){
    var p = it.project, act = it.activity;
    var due = dueInfo(p.dueDate, p.status === 'done');
    var est = PM.getEstimates(p);
    var h = '<section class="card"><div class="kpi-grid pd-stats">' +
      '<div class="kpi"><span class="kpi-label">Progresso das tarefas</span>' + (it.progress
        ? '<span class="kpi-value">' + Math.round(it.progress.ratio * 100) + '%</span><div class="meter small"><span style="width:' + Math.round(it.progress.ratio * 100) + '%"></span></div><span class="kpi-sub">' + it.progress.done + ' de ' + it.progress.total + ' ' + plural(it.progress.total, 'item concluído', 'itens concluídos') + '</span>'
        : '<span class="kpi-value is-muted">—</span><span class="kpi-sub">Nenhuma tarefa cadastrada</span>') + '</div>' +
      kpi('Horas investidas', fmtHours(it.hours), act.days.length ? 'em ' + act.days.length + ' ' + plural(act.days.length, 'dia', 'dias') + ' de checkout' : 'sem registros no checkout') +
      '<div class="kpi"><span class="kpi-label">Prazo</span><span class="kpi-value' + (due ? '' : ' is-muted') + '">' + (due ? esc(br(p.dueDate)) : '—') + '</span><span class="kpi-sub ' + (due ? due.cls : '') + '">' + (!due ? 'sem prazo definido' : p.status === 'done' ? 'projeto concluído' : esc(due.text === br(p.dueDate) ? '' : due.text.replace(br(p.dueDate) + ' · ', ''))) + '</span></div>' +
      kpi('Última atividade', act.last ? br(act.last) : '—', act.last ? 'último checkout com o projeto' : (it.edited ? 'editado em ' + br(it.edited) : 'sem registros no checkout')) +
      '</div>';
    if(est){
      h += '<p class="pd-estimate">Estimativa das tarefas: <b>' + fmtHours(est.hours) + '</b> (' + est.count + ' ' + plural(est.count, 'item', 'itens') + ' com estimativa) · Horas registradas no projeto: <b>' + fmtHours(it.hours) + '</b>. ' +
        '<span>Os checkouts registram horas por projeto, não por tarefa; por isso a comparação é do projeto como um todo.</span></p>';
    }
    return h + '</section>';
  }

  // ----- Sobre o projeto -----
  function aboutHTML(it){
    var p = it.project;
    if(ui.editAbout){
      var f = function(k, d){ return draft('about:' + k, d); };
      var err = ui.error.about;
      return '<section class="card pd-sec"><h3>Sobre o projeto</h3><form data-form="about" novalidate>' +
        '<label class="fl">Nome<input type="text" name="name" maxlength="120" data-draft="1" data-fk="about:name" value="' + esc(f('name', p.name)) + '"></label>' +
        '<label class="fl">Descrição<textarea name="description" rows="2" data-draft="1" data-fk="about:description">' + esc(f('description', p.description)) + '</textarea></label>' +
        '<label class="fl">Objetivo — o que quero alcançar?<textarea name="objective" rows="2" data-draft="1" data-fk="about:objective">' + esc(f('objective', p.objective)) + '</textarea></label>' +
        '<label class="fl">Por que estou fazendo isso?<textarea name="why" rows="2" data-draft="1" data-fk="about:why">' + esc(f('why', p.why)) + '</textarea></label>' +
        '<label class="fl">Critério de conclusão<textarea name="definitionOfDone" rows="4" data-draft="1" data-fk="about:definitionOfDone" placeholder="Um critério por linha">' + esc(f('definitionOfDone', p.definitionOfDone)) + '</textarea></label>' +
        '<div class="fl-row"><label class="fl">Início<input type="date" name="startDate" data-draft="1" data-fk="about:startDate" value="' + esc(f('startDate', p.startDate)) + '"></label>' +
        '<label class="fl">Prazo<input type="date" name="dueDate" data-draft="1" data-fk="about:dueDate" value="' + esc(f('dueDate', p.dueDate)) + '"></label></div>' +
        (err ? '<div class="form-error" role="alert">' + esc(err.message) + '</div>' : '') +
        '<div class="form-actions"><button type="submit" class="btn-primary">Salvar</button><button type="button" class="btn-add" data-act="about-cancel">Cancelar</button></div>' +
        '</form></section>';
    }
    var rows = [];
    if(p.objective) rows.push(['Objetivo', '<p>' + esc(p.objective) + '</p>']);
    if(p.why) rows.push(['Por que estou fazendo isso', '<p>' + esc(p.why) + '</p>']);
    if(p.definitionOfDone){
      var lines = p.definitionOfDone.split('\n').map(function(l){ return l.replace(/^\s*[-*•]\s*/, '').trim(); }).filter(Boolean);
      rows.push(['Critério de conclusão', lines.length > 1 ? '<ul class="dod">' + lines.map(function(l){ return '<li>' + esc(l) + '</li>'; }).join('') + '</ul>' : '<p>' + esc(lines[0] || '') + '</p>']);
    }
    var dates = [];
    if(p.startDate) dates.push('Início ' + br(p.startDate));
    if(p.dueDate) dates.push('Prazo ' + br(p.dueDate));
    dates.push('Criado em ' + br(p.createdAt));
    if(p.completedAt && p.status === 'done') dates.push('Concluído em ' + br(p.completedAt));
    var h = '<section class="card pd-sec"><div class="sec-head"><h3>Sobre o projeto</h3><button type="button" class="link-btn" data-act="about-edit">Editar</button></div>';
    if(rows.length){
      h += '<dl class="pd-about">' + rows.map(function(r){ return '<dt>' + esc(r[0]) + '</dt><dd>' + r[1] + '</dd>'; }).join('') + '</dl>';
    } else {
      h += '<p class="empty-inline">Defina o objetivo e o critério de conclusão: assim fica claro quando o projeto termina. <button type="button" class="link-btn" data-act="about-edit">Definir agora</button></p>';
    }
    h += '<p class="pd-dates">' + esc(dates.join(' · ')) + '</p>';
    if(p.aliases.length){
      h += '<div class="pd-aliases"><span>Nomes anteriores (os checkouts com esses nomes contam aqui):</span>' + p.aliases.map(function(a){
        return '<span class="alias">' + esc(a) + ' <button type="button" class="alias-x" data-act="alias-remove" data-alias="' + esc(a) + '" data-confirm aria-label="Desvincular ' + esc(a) + '">×</button></span>';
      }).join('') + '</div>';
    }
    return h + '</section>';
  }

  // ----- Tarefas -----
  function taskChips(p, t){
    var c = [];
    if(t.status === 'doing') c.push('<span class="chip-s is-doing">Em andamento</span>');
    if(t.status === 'blocked') c.push('<span class="chip-s is-blocked">Impedida</span>');
    if(t.priority) c.push('<span class="chip-s prio-' + t.priority + '">' + esc(PM.PRIORITY_LABEL[t.priority]) + '</span>');
    var due = dueInfo(t.dueDate, t.status === 'done');
    if(due) c.push('<span class="chip-s ' + due.cls + '">' + esc(due.text) + '</span>');
    if(t.estimate !== null) c.push('<span class="chip-s">≈ ' + esc(fmtHours(t.estimate)) + '</span>');
    if(t.subtasks && t.subtasks.length){
      var d = t.subtasks.filter(function(s){ return s.status === 'done'; }).length;
      c.push('<span class="chip-s">' + d + '/' + t.subtasks.length + ' subtarefas</span>');
      if(d === t.subtasks.length && t.status !== 'done') c.push('<button type="button" class="chip-s is-action" data-act="task-status" data-id="' + t.id + '" data-status="done">Todas feitas · concluir tarefa</button>');
    }
    if(p.nextActionTaskId === t.id) c.push('<span class="chip-s is-next">Próxima ação</span>');
    return c.length ? '<div class="task-chips">' + c.join('') + '</div>' : '';
  }
  function taskHTML(p, t, parent){
    var done = t.status === 'done';
    var open = !!ui.expanded[t.id];
    var h = '<li class="task st-' + t.status + (open ? ' is-open' : '') + (parent ? ' is-sub' : '') + '">' +
      '<div class="task-row">' +
        '<button type="button" class="task-check" data-act="task-toggle" data-id="' + t.id + '" aria-pressed="' + done + '" aria-label="' + (done ? 'Reabrir' : 'Concluir') + ': ' + esc(t.title) + '"></button>' +
        '<button type="button" class="task-title" data-act="expand" data-id="' + t.id + '" aria-expanded="' + open + '">' + esc(t.title) + '</button>' +
      '</div>' + taskChips(p, t);
    if(open) h += taskEditorHTML(p, t, parent);
    if(!parent && (t.subtasks.length || open)){
      h += '<ul class="subtask-list">' + t.subtasks.map(function(s){ return taskHTML(p, s, t); }).join('') + '</ul>';
      if(open){
        h += '<form class="quick-add is-sub" data-form="add-subtask" data-id="' + t.id + '"><input type="text" name="title" maxlength="300" placeholder="Nova subtarefa" data-draft="1" data-fk="sub:' + t.id + '" value="' + esc(draft('sub:' + t.id)) + '" aria-label="Nova subtarefa"><button type="submit" class="btn-add">Adicionar</button></form>';
      }
    }
    return h + '</li>';
  }
  function taskEditorHTML(p, t, parent){
    var fk = 't:' + t.id + ':';
    return '<div class="task-editor">' +
      '<label class="fl">Título<input type="text" maxlength="300" data-tf="title" data-id="' + t.id + '" data-fk="' + fk + 'title" value="' + esc(t.title) + '"></label>' +
      '<label class="fl">Descrição<textarea rows="2" data-tf="description" data-id="' + t.id + '" data-fk="' + fk + 'description" placeholder="Opcional">' + esc(t.description) + '</textarea></label>' +
      '<div class="fl"><span>Status</span><div class="seg-wrap" role="group" aria-label="Status da tarefa">' + PM.TASK_STATUS.map(function(s){
        return '<button type="button" class="seg-btn' + (t.status === s ? ' selected' : '') + '" data-act="task-status" data-id="' + t.id + '" data-status="' + s + '" aria-pressed="' + (t.status === s) + '">' + esc(PM.TASK_STATUS_LABEL[s]) + '</button>';
      }).join('') + '</div></div>' +
      '<div class="fl-row three">' +
        '<label class="fl">Prioridade<select data-tf="priority" data-id="' + t.id + '" data-fk="' + fk + 'priority">' + ['', 'high', 'medium', 'low'].map(function(v){ return opt(v, PM.PRIORITY_LABEL[v], t.priority); }).join('') + '</select></label>' +
        '<label class="fl">Prazo<input type="date" data-tf="dueDate" data-id="' + t.id + '" data-fk="' + fk + 'dueDate" value="' + esc(t.dueDate) + '"></label>' +
        '<label class="fl">Estimativa (h)<input type="number" inputmode="decimal" min="0" step="0.5" data-tf="estimate" data-id="' + t.id + '" data-fk="' + fk + 'estimate" value="' + (t.estimate === null ? '' : t.estimate) + '"></label>' +
      '</div>' +
      '<p class="te-dates">Criada em ' + esc(br(t.createdAt)) + (t.completedAt ? ' · Concluída em ' + esc(br(t.completedAt)) : '') + '</p>' +
      '<div class="te-actions">' +
        '<button type="button" class="btn-add btn-icon" data-act="task-move" data-id="' + t.id + '" data-dir="-1" aria-label="Mover para cima">↑</button>' +
        '<button type="button" class="btn-add btn-icon" data-act="task-move" data-id="' + t.id + '" data-dir="1" aria-label="Mover para baixo">↓</button>' +
        (t.status !== 'done' ? '<button type="button" class="btn-add" data-act="task-next" data-id="' + t.id + '">Tornar próxima ação</button>' : '') +
        '<button type="button" class="btn-danger" data-act="task-delete" data-id="' + t.id + '" data-confirm>Excluir</button>' +
      '</div></div>';
  }
  function tasksHTML(it){
    var p = it.project;
    var tasks = p.tasks.filter(function(t){
      if(ui.taskFilter === 'pending') return t.status !== 'done';
      if(ui.taskFilter === 'done') return t.status === 'done';
      return true;
    });
    var h = '<section class="card pd-sec"><div class="sec-head"><h3>Tarefas</h3>' +
      (it.progress ? '<span class="sec-meta">' + it.progress.done + ' de ' + it.progress.total + ' · ' + Math.round(it.progress.ratio * 100) + '%</span>' : '') + '</div>';
    if(it.progress) h += '<div class="meter"><span style="width:' + Math.round(it.progress.ratio * 100) + '%"></span></div>';
    h += '<form class="quick-add" data-form="add-task"><input type="text" name="title" maxlength="300" placeholder="Nova tarefa" data-draft="1" data-fk="task:new" value="' + esc(draft('task:new')) + '" aria-label="Nova tarefa"><button type="submit" class="btn-primary">Adicionar</button></form>';
    if(p.tasks.length){
      h += '<div class="choice-row task-filter" role="group" aria-label="Mostrar tarefas">' +
        [['pending', 'Pendentes'], ['all', 'Todas'], ['done', 'Concluídas']].map(function(f){
          return '<button type="button" class="choice-btn' + (ui.taskFilter === f[0] ? ' selected' : '') + '" data-act="task-filter" data-filter="' + f[0] + '">' + f[1] + '</button>';
        }).join('') + '</div>';
      h += tasks.length ? '<ul class="task-list">' + tasks.map(function(t){ return taskHTML(p, t, null); }).join('') + '</ul>'
        : '<p class="empty-inline">' + (ui.taskFilter === 'pending' ? 'Nenhuma tarefa pendente. 🎉' : 'Nenhuma tarefa aqui.') + '</p>';
    } else {
      h += '<p class="empty-inline">Quebre o projeto em tarefas. Tarefas grandes podem ter subtarefas: toque numa tarefa para adicioná-las.</p>';
    }
    return h + '</section>';
  }

  // ----- Marcos -----
  function milestonesHTML(it){
    var p = it.project;
    var h = '<section class="card pd-sec"><div class="sec-head"><h3>Marcos</h3>' +
      (p.milestones.length ? '<span class="sec-meta">' + p.milestones.filter(function(m){ return m.status === 'done'; }).length + ' de ' + p.milestones.length + '</span>' : '') + '</div>';
    if(p.milestones.length){
      h += '<ol class="ms-list">' + p.milestones.map(function(m){
        var open = ui.expanded[m.id];
        var due = dueInfo(m.dueDate, m.status === 'done');
        var s = '<li class="ms' + (m.status === 'done' ? ' is-done' : '') + '"><div class="task-row">' +
          '<button type="button" class="task-check" data-act="ms-toggle" data-id="' + m.id + '" aria-pressed="' + (m.status === 'done') + '" aria-label="' + (m.status === 'done' ? 'Reabrir' : 'Concluir') + ' marco: ' + esc(m.name) + '"></button>' +
          '<button type="button" class="task-title" data-act="expand" data-id="' + m.id + '">' + esc(m.name) + '</button></div>';
        var meta = [];
        if(due) meta.push('<span class="chip-s ' + due.cls + '">' + esc(due.text) + '</span>');
        if(m.completedAt) meta.push('<span class="chip-s">Concluído em ' + esc(br(m.completedAt)) + '</span>');
        if(meta.length) s += '<div class="task-chips">' + meta.join('') + '</div>';
        if(m.description && !open) s += '<p class="item-desc">' + esc(m.description) + '</p>';
        if(open){
          s += '<form class="item-editor" data-form="edit-item" data-kind="milestones" data-id="' + m.id + '">' +
            '<label class="fl">Nome<input type="text" name="name" maxlength="300" value="' + esc(m.name) + '" data-fk="ms:' + m.id + ':name"></label>' +
            '<label class="fl">Descrição<textarea name="description" rows="2" data-fk="ms:' + m.id + ':desc">' + esc(m.description) + '</textarea></label>' +
            '<label class="fl">Prazo<input type="date" name="dueDate" value="' + esc(m.dueDate) + '"></label>' +
            '<div class="te-actions"><button type="submit" class="btn-primary">Salvar</button>' +
            '<button type="button" class="btn-add btn-icon" data-act="item-move" data-kind="milestones" data-id="' + m.id + '" data-dir="-1" aria-label="Mover para cima">↑</button>' +
            '<button type="button" class="btn-add btn-icon" data-act="item-move" data-kind="milestones" data-id="' + m.id + '" data-dir="1" aria-label="Mover para baixo">↓</button>' +
            '<button type="button" class="btn-danger" data-act="item-delete" data-kind="milestones" data-id="' + m.id + '" data-confirm>Excluir</button></div></form>';
        }
        return s + '</li>';
      }).join('') + '</ol>';
    } else {
      h += '<p class="empty-inline">As grandes etapas até a entrega final (ex.: Levantamento → Anteprojeto → Entrega).</p>';
    }
    h += '<form class="quick-add has-date" data-form="add-milestone"><input type="text" name="name" maxlength="300" placeholder="Novo marco" data-draft="1" data-fk="ms:new" value="' + esc(draft('ms:new')) + '" aria-label="Nome do marco">' +
      '<input type="date" name="dueDate" data-draft="1" data-fk="ms:newdue" value="' + esc(draft('ms:newdue')) + '" aria-label="Prazo do marco (opcional)"><button type="submit" class="btn-add">Adicionar</button></form>';
    return h + '</section>';
  }

  // ----- Bloqueios -----
  function blockersHTML(it, highlight){
    var p = it.project;
    var open = p.blockers.filter(function(b){ return b.status === 'open'; });
    var resolved = p.blockers.filter(function(b){ return b.status === 'resolved'; });
    var h = '<section class="card pd-sec' + (highlight ? ' blockers-hot' : '') + '"><div class="sec-head"><h3>O que está impedindo o avanço?</h3>' +
      (open.length ? '<span class="sec-meta is-red">' + open.length + ' ' + plural(open.length, 'aberto', 'abertos') + '</span>' : '') + '</div>';
    if(open.length){
      h += '<ul class="bl-list">' + open.map(function(b){ return blockerItemHTML(b); }).join('') + '</ul>';
    } else if(!resolved.length){
      h += '<p class="empty-inline">Nada impedindo por enquanto. Se algo travar o projeto, registre aqui com uma possível solução.</p>';
    }
    if(it.activity.stalled.length){
      var last = it.activity.stalled.slice().sort(function(a, b){ return a.date < b.date ? 1 : -1; })[0];
      h += '<p class="pd-stalled">Nos checkouts, este projeto foi apontado como parado em ' + it.activity.stalled.length + ' ' + plural(it.activity.stalled.length, 'dia', 'dias') +
        ' (último em ' + esc(br(last.date)) + (last.reason ? ': “' + esc(last.reason) + '”' : '') + ').</p>';
    }
    if(ui.forms.blocker){
      h += '<form class="item-editor" data-form="add-blocker">' +
        '<label class="fl">O que está impedindo?<textarea name="description" rows="2" data-draft="1" data-fk="bl:desc">' + esc(draft('bl:desc')) + '</textarea></label>' +
        '<div class="fl-row"><label class="fl">Categoria<select name="category" data-draft="1" data-fk="bl:cat">' + PM.BLOCKER_CATEGORY.map(function(c){ return opt(c, PM.BLOCKER_LABEL[c], draft('bl:cat', 'terceiros')); }).join('') + '</select></label>' +
        '<label class="fl">Identificado em<input type="date" name="date" data-draft="1" data-fk="bl:date" value="' + esc(draft('bl:date', D.today())) + '"></label></div>' +
        '<label class="fl">Possível solução<textarea name="solution" rows="2" data-draft="1" data-fk="bl:sol">' + esc(draft('bl:sol')) + '</textarea></label>' +
        '<div class="form-actions"><button type="submit" class="btn-primary">Registrar</button><button type="button" class="btn-add" data-act="form-close" data-form-name="blocker">Cancelar</button></div></form>';
    } else {
      h += '<button type="button" class="btn-add" data-act="form-open" data-form-name="blocker">+ Registrar bloqueio</button>';
    }
    if(resolved.length){
      h += '<details class="pd-resolved"><summary>Resolvidos (' + resolved.length + ')</summary><ul class="bl-list">' + resolved.map(function(b){ return blockerItemHTML(b); }).join('') + '</ul></details>';
    }
    return h + '</section>';
  }
  function blockerItemHTML(b){
    if(ui.expanded[b.id]){
      return '<li class="bl"><form class="item-editor" data-form="edit-item" data-kind="blockers" data-id="' + b.id + '">' +
        '<label class="fl">Descrição<textarea name="description" rows="2">' + esc(b.description) + '</textarea></label>' +
        '<div class="fl-row"><label class="fl">Categoria<select name="category">' + PM.BLOCKER_CATEGORY.map(function(c){ return opt(c, PM.BLOCKER_LABEL[c], b.category); }).join('') + '</select></label>' +
        '<label class="fl">Identificado em<input type="date" name="date" value="' + esc(b.date) + '"></label></div>' +
        '<label class="fl">Possível solução<textarea name="solution" rows="2">' + esc(b.solution) + '</textarea></label>' +
        '<div class="te-actions"><button type="submit" class="btn-primary">Salvar</button><button type="button" class="btn-add" data-act="expand" data-id="' + b.id + '">Cancelar</button>' +
        '<button type="button" class="btn-danger" data-act="item-delete" data-kind="blockers" data-id="' + b.id + '" data-confirm>Excluir</button></div></form></li>';
    }
    return '<li class="bl' + (b.status === 'resolved' ? ' is-resolved' : '') + '">' +
      '<p class="bl-desc">' + esc(b.description) + '</p>' +
      '<p class="bl-meta"><span class="chip-s">' + esc(PM.BLOCKER_LABEL[b.category]) + '</span> desde ' + esc(br(b.date)) + (b.resolvedAt ? ' · resolvido em ' + esc(br(b.resolvedAt)) : '') + '</p>' +
      (b.solution ? '<p class="bl-sol"><b>Possível solução:</b> ' + esc(b.solution) + '</p>' : '') +
      '<div class="te-actions">' + (b.status === 'open'
        ? '<button type="button" class="btn-add" data-act="bl-status" data-id="' + b.id + '" data-status="resolved">Marcar como resolvido</button>'
        : '<button type="button" class="btn-add" data-act="bl-status" data-id="' + b.id + '" data-status="open">Reabrir</button>') +
      '<button type="button" class="link-btn" data-act="expand" data-id="' + b.id + '">Editar</button></div></li>';
  }

  // ----- Decisões -----
  function decisionsHTML(it){
    var p = it.project;
    var list = p.decisions.slice().sort(function(a, b){ return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
    var h = '<section class="card pd-sec"><div class="sec-head"><h3>Decisões do projeto</h3>' + (list.length ? '<span class="sec-meta">' + list.length + '</span>' : '') + '</div>';
    if(!list.length && !ui.forms.decision) h += '<p class="empty-inline">Registre escolhas importantes e o porquê, para não precisar rediscuti-las depois.</p>';
    if(ui.forms.decision){
      h += '<form class="item-editor" data-form="add-decision">' +
        '<label class="fl">Decisão tomada<textarea name="decision" rows="2" data-draft="1" data-fk="dc:dec" placeholder="Ex.: Usar madeira Tauari">' + esc(draft('dc:dec')) + '</textarea></label>' +
        '<label class="fl">Justificativa<textarea name="rationale" rows="2" data-draft="1" data-fk="dc:why">' + esc(draft('dc:why')) + '</textarea></label>' +
        '<div class="fl-row"><label class="fl">Data<input type="date" name="date" data-draft="1" data-fk="dc:date" value="' + esc(draft('dc:date', D.today())) + '"></label></div>' +
        '<label class="fl">Observações<textarea name="notes" rows="2" data-draft="1" data-fk="dc:notes">' + esc(draft('dc:notes')) + '</textarea></label>' +
        '<div class="form-actions"><button type="submit" class="btn-primary">Registrar decisão</button><button type="button" class="btn-add" data-act="form-close" data-form-name="decision">Cancelar</button></div></form>';
    } else {
      h += '<button type="button" class="btn-add" data-act="form-open" data-form-name="decision">+ Registrar decisão</button>';
    }
    if(list.length){
      h += '<ul class="dc-list">' + list.map(function(d){
        if(ui.expanded[d.id]){
          return '<li class="dc"><form class="item-editor" data-form="edit-item" data-kind="decisions" data-id="' + d.id + '">' +
            '<label class="fl">Decisão<textarea name="decision" rows="2">' + esc(d.decision) + '</textarea></label>' +
            '<label class="fl">Justificativa<textarea name="rationale" rows="2">' + esc(d.rationale) + '</textarea></label>' +
            '<label class="fl">Data<input type="date" name="date" value="' + esc(d.date) + '"></label>' +
            '<label class="fl">Observações<textarea name="notes" rows="2">' + esc(d.notes) + '</textarea></label>' +
            '<div class="te-actions"><button type="submit" class="btn-primary">Salvar</button><button type="button" class="btn-add" data-act="expand" data-id="' + d.id + '">Cancelar</button>' +
            '<button type="button" class="btn-danger" data-act="item-delete" data-kind="decisions" data-id="' + d.id + '" data-confirm>Excluir</button></div></form></li>';
        }
        return '<li class="dc"><span class="dc-date">' + esc(br(d.date)) + '</span><p class="dc-text">' + esc(d.decision) + '</p>' +
          (d.rationale ? '<p class="dc-why"><b>Por quê:</b> ' + esc(d.rationale) + '</p>' : '') +
          (d.notes ? '<p class="dc-why">' + esc(d.notes) + '</p>' : '') +
          '<button type="button" class="link-btn" data-act="expand" data-id="' + d.id + '">Editar</button></li>';
      }).join('') + '</ul>';
    }
    return h + '</section>';
  }

  // ----- Anotações -----
  function inlineMD(s){
    var t = esc(s);
    t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    t = t.replace(/\[([^\]]+)\]\(((?:https?:\/\/|mailto:)[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
    t = t.replace(/(^|[\s(])((?:https?:\/\/)[^\s<]+)/g, '$1<a href="$2" target="_blank" rel="noopener noreferrer">$2</a>');
    return t;
  }
  // Markdown simples: # títulos, listas (- / 1.), checklists ([ ] / [x]), links e **negrito**.
  function renderNote(src, noteId){
    var lines = String(src || '').split('\n'), html = '', list = null, para = [];
    function flushPara(){ if(para.length){ html += '<p>' + para.join('<br>') + '</p>'; para = []; } }
    function openList(type){ if(list !== type){ closeList(); html += type === 'check' ? '<ul class="note-check">' : '<' + type + '>'; list = type; } }
    function closeList(){ if(list){ html += list === 'check' ? '</ul>' : '</' + list + '>'; list = null; } }
    lines.forEach(function(line, i){
      var m;
      if(!line.trim()){ flushPara(); closeList(); return; }
      if((m = /^\s*(#{1,3})\s+(.*)$/.exec(line))){ flushPara(); closeList(); var lv = m[1].length + 3; html += '<h' + lv + '>' + inlineMD(m[2]) + '</h' + lv + '>'; return; }
      if((m = /^\s*(?:[-*•]\s*)?\[( |x|X)\]\s*(.*)$/.exec(line))){
        flushPara(); openList('check');
        var on = m[1].toLowerCase() === 'x';
        html += '<li><label><input type="checkbox" data-act="note-check" data-id="' + noteId + '" data-line="' + i + '"' + (on ? ' checked' : '') + '> <span>' + inlineMD(m[2]) + '</span></label></li>';
        return;
      }
      if((m = /^\s*[-*•]\s+(.*)$/.exec(line))){ flushPara(); openList('ul'); html += '<li>' + inlineMD(m[1]) + '</li>'; return; }
      if((m = /^\s*\d+[.)]\s+(.*)$/.exec(line))){ flushPara(); openList('ol'); html += '<li>' + inlineMD(m[1]) + '</li>'; return; }
      closeList(); para.push(inlineMD(line));
    });
    flushPara(); closeList();
    return html || '<p class="empty-inline">Anotação vazia.</p>';
  }
  function notesHTML(it){
    var p = it.project;
    var list = p.notes.slice().sort(function(a, b){ return (a.updatedAt || '') < (b.updatedAt || '') ? 1 : -1; });
    var h = '<section class="card pd-sec"><div class="sec-head"><h3>Anotações</h3><button type="button" class="btn-add" data-act="note-new">+ Nova anotação</button></div>';
    var open = ui.openNote && list.filter(function(n){ return n.id === ui.openNote; })[0];
    if(open){
      var mode = ui.noteMode[open.id] || (open.content ? 'view' : 'write');
      h += '<div class="note-editor" data-note="' + open.id + '">' +
        '<input type="text" class="note-title" maxlength="300" data-nf="title" data-id="' + open.id + '" data-fk="note:' + open.id + ':title" value="' + esc(open.title) + '" placeholder="Título da anotação" aria-label="Título da anotação">' +
        '<div class="choice-row note-mode" role="group" aria-label="Modo"><button type="button" class="choice-btn' + (mode === 'write' ? ' selected' : '') + '" data-act="note-mode" data-id="' + open.id + '" data-mode="write">Escrever</button>' +
        '<button type="button" class="choice-btn' + (mode === 'view' ? ' selected' : '') + '" data-act="note-mode" data-id="' + open.id + '" data-mode="view">Ver</button></div>' +
        (mode === 'write'
          ? '<textarea class="note-body" rows="10" data-nf="content" data-id="' + open.id + '" data-fk="note:' + open.id + ':content" placeholder="# Título&#10;- item de lista&#10;[ ] item para marcar&#10;https://link-de-referencia">' + esc(open.content) + '</textarea>' +
            '<p class="hint-s"># título · - lista · [ ] checklist · links colados viram clicáveis · salvamento automático</p>'
          : '<div class="note-render">' + renderNote(open.content, open.id) + '</div>') +
        '<div class="note-foot"><span class="note-status" data-note-status="' + open.id + '">Criada em ' + esc(br(open.createdAt)) + ' · atualizada em ' + esc(br(open.updatedAt)) + '</span>' +
        '<button type="button" class="btn-danger" data-act="note-delete" data-id="' + open.id + '" data-confirm>Excluir</button>' +
        '<button type="button" class="btn-primary" data-act="note-close">Fechar</button></div></div>';
    }
    var others = list.filter(function(n){ return !open || n.id !== open.id; });
    if(others.length){
      h += '<ul class="note-list">' + others.map(function(n){
        var excerpt = n.content.replace(/^\s*(#{1,3}|[-*•]|\[[ xX]\]|\d+[.)])\s*/gm, '').replace(/\s+/g, ' ').trim().slice(0, 140);
        return '<li><button type="button" class="note-item" data-act="note-open" data-id="' + n.id + '"><span class="note-item-title">' + esc(n.title || 'Sem título') + '</span>' +
          (excerpt ? '<span class="note-item-ex">' + esc(excerpt) + '</span>' : '') + '<span class="note-item-date">' + esc(br(n.updatedAt)) + '</span></button></li>';
      }).join('') + '</ul>';
    } else if(!open){
      h += '<p class="empty-inline">Guarde ideias, referências e informações do projeto — sem precisar transformá-las em tarefas.</p>';
    }
    return h + '</section>';
  }

  // ----- Revisões -----
  var REVIEW_Q = [['advanced', 'O que avancei nesta semana?'], ['pending', 'O que ficou pendente?'], ['learned', 'O que aprendi?'], ['blocking', 'O que está me impedindo de avançar?'], ['next', 'Qual é o próximo passo?']];
  function reviewsHTML(it){
    var p = it.project;
    var list = p.reviews.slice().sort(function(a, b){ return a.date < b.date ? 1 : a.date > b.date ? -1 : ((a.createdAt || '') < (b.createdAt || '') ? 1 : -1); });
    var h = '<section class="card pd-sec"><div class="sec-head"><h3>Revisão do projeto</h3>' + (list.length ? '<span class="sec-meta">última em ' + esc(br(list[0].date)) + '</span>' : '') + '</div>';
    if(ui.forms.review){
      var weekAgo = D.addDays(D.today(), -6);
      var recent = it.activity.days.filter(function(d){ return d.date >= weekAgo; });
      h += '<form class="item-editor" data-form="add-review">';
      if(recent.length){
        var hrs = recent.reduce(function(a, d){ return a + (d.hours || 0); }, 0);
        h += '<div class="rv-context"><b>Últimos 7 dias nos checkouts:</b> ' + recent.length + ' ' + plural(recent.length, 'registro', 'registros') + ', ' + fmtHours(hrs) + '.<ul>' +
          recent.slice(0, 5).map(function(d){ return '<li>' + esc(shortBR(d.date)) + ' — ' + esc(d.items.map(function(x){ return x.progress; }).filter(Boolean).join('; ') || 'sem descrição') + '</li>'; }).join('') + '</ul></div>';
      }
      h += '<label class="fl">Data<input type="date" name="date" data-draft="1" data-fk="rv:date" value="' + esc(draft('rv:date', D.today())) + '"></label>';
      REVIEW_Q.forEach(function(q){ h += '<label class="fl">' + esc(q[1]) + '<textarea name="' + q[0] + '" rows="2" data-draft="1" data-fk="rv:' + q[0] + '">' + esc(draft('rv:' + q[0])) + '</textarea></label>'; });
      h += '<label class="check-line"><input type="checkbox" name="useNext" checked> Usar o próximo passo como próxima ação do projeto</label>' +
        '<div class="form-actions"><button type="submit" class="btn-primary">Salvar revisão</button><button type="button" class="btn-add" data-act="form-close" data-form-name="review">Cancelar</button></div></form>';
    } else {
      h += '<p class="empty-inline">' + (list.length ? 'Cinco perguntas rápidas para retomar o fio do projeto.' : 'Uma pausa curta, quando fizer sentido: o que avancei, o que ficou pendente, o que aprendi, o que trava e qual o próximo passo.') + '</p>' +
        '<button type="button" class="btn-add" data-act="form-open" data-form-name="review">+ Fazer revisão</button>';
    }
    if(list.length){
      h += '<div class="rv-list">' + list.map(function(r, i){
        return '<details class="rv"' + (i === 0 && !ui.forms.review ? '' : '') + '><summary>Revisão de ' + esc(br(r.date)) + '</summary>' +
          REVIEW_Q.filter(function(q){ return r[q[0]]; }).map(function(q){ return '<p class="rv-q">' + esc(q[1]) + '</p><p class="rv-a">' + esc(r[q[0]]) + '</p>'; }).join('') +
          '<div class="te-actions"><button type="button" class="btn-danger" data-act="item-delete" data-kind="reviews" data-id="' + r.id + '" data-confirm>Excluir revisão</button></div></details>';
      }).join('') + '</div>';
    }
    return h + '</section>';
  }

  // ----- Atividade (lida dos checkouts) -----
  function activityHTML(it){
    var act = it.activity, p = it.project;
    var h = '<section class="card pd-sec"><div class="sec-head"><h3>Histórico de atividade</h3>' + (act.days.length ? '<span class="sec-meta">' + fmtHours(act.hours) + ' em ' + act.days.length + ' ' + plural(act.days.length, 'dia', 'dias') + '</span>' : '') + '</div>';
    if(!act.days.length){
      return h + '<p class="empty-inline">Quando você registrar este projeto no checkout do dia, as horas e o que avançou aparecem aqui.</p></section>';
    }
    if(act.days.length >= 2) h += '<div class="chart pd-chart" id="pd-activity-chart"></div>';
    var days = act.days.slice(0, ui.activityLimit);
    h += '<ol class="act-list">' + days.map(function(d){
      var names = {}; d.items.forEach(function(x){ if(PM.nameKey(x.name) !== PM.nameKey(p.name)) names[x.name] = true; });
      var texts = d.items.map(function(x){ return x.progress; }).filter(Boolean);
      return '<li><div class="act-head"><button type="button" class="act-date" data-act="open-history" data-date="' + d.date + '">' + esc(br(d.date)) + '</button>' +
        '<span class="act-hours">' + (d.hours !== null ? esc(fmtHours(d.hours)) : 'sem horas') + '</span></div>' +
        (texts.length ? '<p class="act-text">' + texts.map(esc).join('<br>') + '</p>' : '<p class="act-text is-muted">Sem descrição do progresso.</p>') +
        (Object.keys(names).length ? '<p class="act-alias">Registrado como “' + Object.keys(names).map(esc).join('”, “') + '”</p>' : '') + '</li>';
    }).join('') + '</ol>';
    if(act.days.length > ui.activityLimit) h += '<button type="button" class="btn-add" data-act="activity-more">Mostrar mais (' + (act.days.length - ui.activityLimit) + ')</button>';
    return h + '</section>';
  }
  function drawActivityChart(it){
    var el = document.getElementById('pd-activity-chart');
    var C = window.CheckoutCharts;
    if(!el || !C) return;
    var act = it.activity;
    var first = act.first, last = D.today() > act.last ? D.today() : act.last;
    function weekStart(iso){ var d = D.parseISO(iso); return D.addDays(iso, -((d.getDay() + 6) % 7)); }
    var monthly = D.daysBetween(first, last) > 7 * 26;
    var slots = [], index = {};
    if(monthly){
      var cur = D.parseISO(first); cur = new Date(cur.getFullYear(), cur.getMonth(), 1);
      while(D.toISO(cur) <= last){ var k = D.toISO(cur).slice(0, 7); index[k] = slots.length; slots.push({key: k, short: k.slice(5) + '/' + k.slice(2, 4), title: 'Mês ' + k.slice(5) + '/' + k.slice(0, 4), hours: null, n: 0}); cur = new Date(cur.getFullYear(), cur.getMonth() + 1, 1); }
    } else {
      for(var w = weekStart(first); w <= last; w = D.addDays(w, 7)){ index[w] = slots.length; slots.push({key: w, short: shortBR(w), title: 'Semana de ' + shortBR(w) + ' a ' + shortBR(D.addDays(w, 6)), hours: null, n: 0}); }
    }
    act.days.forEach(function(d){
      var k = monthly ? d.date.slice(0, 7) : weekStart(d.date);
      var s = slots[index[k]]; if(!s) return;
      s.n++; if(d.hours !== null) s.hours = (s.hours || 0) + d.hours;
    });
    var max = Math.max.apply(null, slots.map(function(s){ return s.hours || 0; }).concat([1]));
    C.drawChart(el, {
      type: 'columns', slots: slots,
      series: [{name: 'Horas', color: C.COLOR.primary, values: slots.map(function(s){ return s.hours; })}],
      ticks: C.niceTicks(max, 3), tickFmt: function(t){ return fmtNum(t, 1) + 'h'; },
      ariaLabel: 'Horas por ' + (monthly ? 'mês' : 'semana') + ' neste projeto',
      tip: function(i){ var s = slots[i]; return {title: s.title, rows: [{color: C.COLOR.primary, value: s.hours === null ? '—' : fmtHours(s.hours), name: 'no projeto'}], note: s.n + ' ' + plural(s.n, 'dia', 'dias') + ' com registro'}; },
      table: {headers: [monthly ? 'Mês' : 'Semana', 'Horas'], row: function(i){ var s = slots[i]; return [s.title, s.hours === null ? '—' : fmtHours(s.hours)]; }}
    });
  }

  // ----- Gerenciar -----
  function manageHTML(it){
    var p = it.project;
    var others = snap.items.filter(function(x){ return x.project.id !== p.id; }).map(function(x){ return x.project; })
      .sort(function(a, b){ return a.name.localeCompare(b.name, 'pt-BR'); });
    var h = '<section class="card pd-sec pd-manage"><h3>Gerenciar</h3>';
    h += p.status === 'archived'
      ? '<button type="button" class="btn-add" data-act="unarchive">Desarquivar projeto</button>'
      : '<button type="button" class="btn-add" data-act="archive">Arquivar projeto</button><p class="hint-s">Arquivar tira o projeto da lista, sem apagar nada.</p>';
    if(others.length){
      h += '<label class="fl">Mesclar outro projeto neste<select data-change="merge-pick" data-fk="merge-pick"><option value="">Escolher projeto…</option>' +
        others.map(function(o){ return opt(o.id, o.name, ui.mergePick || ''); }).join('') + '</select></label>';
      if(ui.mergePick){
        var src = others.filter(function(o){ return o.id === ui.mergePick; })[0];
        if(src) h += '<p class="hint-s">“' + esc(src.name) + '” deixará de existir: o nome dele vira um nome anterior deste projeto, e tarefas, anotações, marcos, decisões, bloqueios, revisões e horas passam para cá.</p>' +
          '<button type="button" class="btn-danger" data-act="merge" data-target="' + p.id + '" data-source="' + src.id + '" data-confirm>Mesclar “' + esc(src.name) + '” aqui</button>';
      }
    }
    if(!it.activity.days.length){
      h += '<button type="button" class="btn-danger" data-act="delete-project" data-confirm>Excluir projeto</button>';
    } else {
      h += '<p class="hint-s">Projetos com registros no checkout não podem ser excluídos: arquive-os.</p>';
    }
    return h + '</section>';
  }

  // ===================== NAVEGAÇÃO =====================
  function openProject(id, push){
    ui.openId = id; ui.editAbout = false; ui.editNext = false; ui.openNote = null; ui.forms = {}; ui.mergePick = ''; ui.activityLimit = 8; ui.error = {};
    if(push !== false){ try{ history.pushState({pmProject: id}, '', '#projeto/' + id); }catch(e){} }
    render();
    window.scrollTo(0, 0);
  }
  function closeProject(){
    flushNotes();
    if(history.state && history.state.pmProject && !history.state.deep){ history.back(); return; }
    ui.openId = null;
    try{ history.replaceState(null, '', location.pathname + location.search); }catch(e){}
    render();
  }
  function hashProject(){
    var m = /^#projeto\/(.+)$/.exec(location.hash || '');
    var id = m ? decodeURIComponent(m[1]) : null;
    return id && PM.getById(id) ? id : null;
  }
  window.addEventListener('popstate', function(e){
    var id = (e.state && e.state.pmProject) || hashProject();
    flushNotes();
    ui.openId = id && PM.getById(id) ? id : null;
    // link #projeto/ID aberto com o app já carregado: mostra a aba Projetos
    if(ui.openId && !ui.visible && window.CheckoutApp){ window.CheckoutApp.showTab('projects'); return; }
    if(ui.visible){ render(); if(ui.openId) window.scrollTo(0, 0); }
  });

  // ---------- confirmação em dois toques (sem janelas modais) ----------
  function armed(el){
    if(el.dataset.armed === '1') return true;
    el.dataset.armed = '1';
    el.dataset.label = el.textContent;
    el.textContent = 'Toque de novo para confirmar';
    el.classList.add('is-armed');
    setTimeout(function(){ if(el.isConnected && el.dataset.armed === '1'){ el.dataset.armed = ''; el.textContent = el.dataset.label; el.classList.remove('is-armed'); } }, 4000);
    return false;
  }

  // ---------- anotações: salvamento automático ----------
  var noteTimers = {}, notePending = {};
  function queueNote(id, field, value){
    notePending[id] = notePending[id] || {};
    notePending[id][field] = value;
    var st = root.querySelector('[data-note-status="' + id + '"]'); if(st) st.textContent = 'Salvando…';
    clearTimeout(noteTimers[id]);
    noteTimers[id] = setTimeout(function(){ saveNote(id); }, 600);
  }
  function saveNote(id){
    clearTimeout(noteTimers[id]);
    var patch = notePending[id]; if(!patch || !ui.openId) return;
    delete notePending[id];
    ui.busy = true;   // salvar enquanto digita não deve redesenhar a tela
    try{
      PM.updateItem(ui.openId, 'notes', id, patch);
      var st = root.querySelector('[data-note-status="' + id + '"]');
      if(st) st.textContent = 'Salvo às ' + new Date().toLocaleTimeString('pt-BR', {hour: '2-digit', minute: '2-digit'});
    }catch(e){
      notePending[id] = Object.assign(patch, notePending[id] || {});
      toast(e.message || 'Não foi possível salvar a anotação.', 'error');
    }finally{ ui.busy = false; }
  }
  function flushNotes(){ Object.keys(notePending).forEach(saveNote); }
  document.addEventListener('visibilitychange', function(){ if(document.visibilityState === 'hidden') flushNotes(); });
  window.addEventListener('pagehide', flushNotes);

  // ===================== EVENTOS =====================
  root.addEventListener('click', function(e){
    var el = e.target.closest('[data-act]');
    if(!el || !root.contains(el) || el.tagName === 'SELECT') return;
    if(el.type === 'checkbox' && el.dataset.act !== 'note-check') return;
    if(el.hasAttribute('data-confirm') && !armed(el)){ e.preventDefault(); return; }
    var act = el.dataset.act, id = el.dataset.id, pid = ui.openId;
    switch(act){
      case 'new-open': ui.newOpen = true; ui.error.newProject = null; run(function(){}); var n = root.querySelector('[data-fk="new:name"]'); if(n) n.focus(); break;
      case 'new-cancel': ui.newOpen = false; clearDrafts('new:'); ui.error.newProject = null; run(function(){}); break;
      case 'open': openProject(id); break;
      case 'back': closeProject(); break;
      case 'filter': ui.filter = el.dataset.filter; run(function(){}); break;
      case 'view': ui.view = el.dataset.view; run(function(){}); break;
      case 'assign-name': run(function(){ PM.assignName(el.dataset.key, id); }, 'Nome ligado ao projeto.'); break;
      case 'merge': run(function(){ PM.merge(el.dataset.target, el.dataset.source); ui.mergePick = ''; }, 'Projetos mesclados.'); break;
      // próxima ação
      case 'next-edit': ui.editNext = true; delete ui.suggestNext[pid]; run(function(){}); focusFk('next:' + pid); break;
      case 'next-cancel': ui.editNext = false; clearDrafts('next:'); run(function(){}); break;
      case 'next-dismiss': delete ui.suggestNext[pid]; run(function(){}); break;
      case 'next-clear': run(function(){ PM.setNextAction(pid, '', ''); delete ui.suggestNext[pid]; ui.editNext = false; }, 'Próxima ação removida.'); break;
      case 'next-from-task': run(function(){ setNextFromTask(pid, id); }, 'Próxima ação atualizada.'); break;
      case 'next-checkout': {
        var p = PM.getById(pid);
        if(!p || !p.nextAction || !window.CheckoutApp) break;
        flushNotes();
        var res = window.CheckoutApp.fillTomorrowPriority(p.name + ': ' + p.nextAction);
        toast('Levado para “Prioridade absoluta de amanhã”' + (res && res.saved ? ' no checkout já salvo de ' + br(res.date) : '') + '. Revise e salve o checkout.');
        break;
      }
      // sobre
      case 'about-edit': ui.editAbout = true; ui.error.about = null; clearDrafts('about:'); run(function(){}); focusFk('about:name'); break;
      case 'about-cancel': ui.editAbout = false; ui.error.about = null; clearDrafts('about:'); run(function(){}); break;
      case 'alias-remove': run(function(){ PM.removeAlias(pid, el.dataset.alias); PM.sync(); }, 'Nome desvinculado.'); break;
      // tarefas
      case 'expand': ui.expanded[id] = !ui.expanded[id]; run(function(){}); break;
      case 'task-filter': ui.taskFilter = el.dataset.filter; run(function(){}); break;
      case 'task-toggle': {
        var cur = findTask(pid, id);
        var target = cur && cur.status === 'done' ? 'todo' : 'done';
        setTaskStatus(pid, id, target); break;
      }
      case 'task-status': setTaskStatus(pid, id, el.dataset.status); break;
      case 'task-move': run(function(){ PM.moveTask(pid, id, Number(el.dataset.dir)); }); break;
      case 'task-next': run(function(){ setNextFromTask(pid, id); }, 'Definida como próxima ação.'); break;
      case 'task-delete': run(function(){ PM.removeTask(pid, id); delete ui.expanded[id]; }, 'Tarefa excluída.'); break;
      // marcos, bloqueios, itens
      case 'ms-toggle': {
        var ms = (PM.getById(pid).milestones || []).filter(function(m){ return m.id === id; })[0];
        run(function(){ PM.updateItem(pid, 'milestones', id, {status: ms && ms.status === 'done' ? 'pending' : 'done'}); });
        break;
      }
      case 'bl-status': run(function(){ PM.updateItem(pid, 'blockers', id, {status: el.dataset.status}); }, el.dataset.status === 'resolved' ? 'Bloqueio resolvido.' : 'Bloqueio reaberto.'); break;
      case 'item-move': run(function(){ PM.moveItem(pid, el.dataset.kind, id, Number(el.dataset.dir)); }); break;
      case 'item-delete': run(function(){ PM.removeItem(pid, el.dataset.kind, id); delete ui.expanded[id]; }, 'Excluído.'); break;
      case 'form-open': ui.forms[el.dataset.formName] = true; run(function(){}); break;
      case 'form-close': ui.forms[el.dataset.formName] = false; run(function(){}); break;
      // anotações
      case 'note-new': run(function(){ var n = PM.addItem(pid, 'notes', {title: '', content: ''}); flushNotes(); ui.openNote = n.id; ui.noteMode[n.id] = 'write'; }); focusFk('note:' + ui.openNote + ':title'); break;
      case 'note-open': flushNotes(); ui.openNote = id; run(function(){}); break;
      case 'note-close': flushNotes(); ui.openNote = null; run(function(){}); break;
      case 'note-mode': flushNotes(); ui.noteMode[id] = el.dataset.mode; run(function(){}); break;
      case 'note-delete': run(function(){ delete notePending[id]; PM.removeItem(pid, 'notes', id); ui.openNote = null; }, 'Anotação excluída.'); break;
      case 'note-check': {
        var note = (PM.getById(pid).notes || []).filter(function(x){ return x.id === id; })[0];
        if(!note) break;
        var lines = note.content.split('\n'), li = Number(el.dataset.line);
        lines[li] = lines[li].replace(/\[( |x|X)\]/, function(_, c){ return c === ' ' ? '[x]' : '[ ]'; });
        run(function(){ PM.updateItem(pid, 'notes', id, {content: lines.join('\n')}); });
        break;
      }
      // atividade e gerenciamento
      case 'open-history': flushNotes(); if(window.CheckoutApp) window.CheckoutApp.openHistoryEntry(el.dataset.date); break;
      case 'activity-more': ui.activityLimit += 20; run(function(){}); break;
      case 'archive': run(function(){ PM.archive(pid); }, 'Projeto arquivado.'); break;
      case 'unarchive': run(function(){ PM.unarchive(pid); }, 'Projeto desarquivado.'); break;
      case 'delete-project': if(run(function(){ PM.remove(pid); }, 'Projeto excluído.')) closeProject(); break;
    }
  });
  function focusFk(fk){ var n = root.querySelector('[data-fk="' + fk + '"]'); if(n){ n.focus(); try{ n.setSelectionRange(n.value.length, n.value.length); }catch(e){} } }
  function findTask(pid, id){
    var p = PM.getById(pid); if(!p) return null;
    for(var i = 0; i < p.tasks.length; i++){
      if(p.tasks[i].id === id) return p.tasks[i];
      for(var j = 0; j < p.tasks[i].subtasks.length; j++) if(p.tasks[i].subtasks[j].id === id) return p.tasks[i].subtasks[j];
    }
    return null;
  }
  function setTaskStatus(pid, id, status){
    var info;
    run(function(){
      info = PM.setTaskStatus(pid, id, status);
      if(info.nextActionDone) ui.suggestNext[pid] = true;
    }, status === 'done' ? 'Concluída.' : null);
  }
  function setNextFromTask(pid, taskId){
    var t = findTask(pid, taskId);
    if(!t) throw new Error('Tarefa não encontrada.');
    PM.setNextAction(pid, t.title, taskId);
    delete ui.suggestNext[pid]; ui.editNext = false; clearDrafts('next:');
  }

  root.addEventListener('change', function(e){
    var el = e.target, pid = ui.openId;
    if(el.dataset.tf){
      var patch = {}; patch[el.dataset.tf] = el.value;
      run(function(){ PM.updateTask(pid, el.dataset.id, patch); });
    } else if(el.dataset.pf){
      var pp = {}; pp[el.dataset.pf] = el.value;
      run(function(){ PM.update(pid, pp); }, el.dataset.pf === 'status' ? 'Status: ' + PM.STATUS_LABEL[el.value] + '.' : 'Prioridade atualizada.');
    } else if(el.dataset.change === 'next-pick' && el.value){
      run(function(){ setNextFromTask(pid, el.value); }, 'Próxima ação atualizada.');
    } else if(el.dataset.change === 'merge-pick'){
      ui.mergePick = el.value; run(function(){});
    } else if(el.dataset.role === 'sort'){
      ui.sort = el.value; run(function(){});
    } else if(el.dataset.nf){
      queueNote(el.dataset.id, el.dataset.nf, el.value); saveNote(el.dataset.id);
    }
  });
  root.addEventListener('toggle', function(e){
    var t = e.target; if(t.dataset && t.dataset.toggle) ui.forms[t.dataset.toggle] = t.open;
  }, true);
  var searchTimer;
  root.addEventListener('input', function(e){
    var el = e.target;
    if(el.dataset.draft && el.dataset.fk) ui.drafts[el.dataset.fk] = el.value;
    if(el.dataset.role === 'search'){
      ui.q = el.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(function(){ run(function(){}); }, 150);
    }
    if(el.dataset.nf) queueNote(el.dataset.id, el.dataset.nf, el.value);
  });

  root.addEventListener('submit', function(e){
    var f = e.target.closest('form[data-form]'); if(!f) return;
    e.preventDefault();
    var pid = ui.openId;
    var data = {};
    Array.prototype.forEach.call(f.elements, function(el){ if(el.name) data[el.name] = el.type === 'checkbox' ? el.checked : el.value; });
    switch(f.dataset.form){
      case 'new-project': {
        var created = null;
        ui.error.newProject = null;
        if(!PM.cleanName(data.name)){ ui.error.newProject = {message: 'Dê um nome ao projeto.'}; run(function(){}); focusFk('new:name'); break; }
        var ok = run(function(){
          try{ created = PM.create(data); }
          catch(err){ ui.error.newProject = {message: err.message, id: err.extra && err.extra.id}; throw err; }
        });
        if(ok && created){ ui.newOpen = false; clearDrafts('new:'); ui.forms.newMore = false; toast('Projeto criado.'); openProject(created.id); }
        break;
      }
      case 'next': {
        var txt = (data.text || '').trim();
        if(!txt){ toast('Escreva a próxima ação ou toque em Cancelar.', 'error'); break; }
        var p = PM.getById(pid);
        var match = PM.pendingTasks(p).filter(function(t){ return PM.nameKey(t.title) === PM.nameKey(txt); })[0];
        if(run(function(){ PM.setNextAction(pid, txt, match ? match.id : ''); }, 'Próxima ação salva.')){ ui.editNext = false; clearDrafts('next:'); delete ui.suggestNext[pid]; run(function(){}); }
        break;
      }
      case 'about': {
        ui.error.about = null;
        var okA = run(function(){
          try{ PM.update(pid, data); }
          catch(err){ ui.error.about = {message: err.message}; throw err; }
        }, 'Projeto atualizado.');
        if(okA){ ui.editAbout = false; clearDrafts('about:'); run(function(){}); }
        break;
      }
      case 'add-task':
        if(!PM.cleanName(data.title)) break;
        if(run(function(){ PM.addTask(pid, {title: data.title}); })){ clearDrafts('task:new'); run(function(){}); focusFk('task:new'); }
        break;
      case 'add-subtask':
        if(!PM.cleanName(data.title)) break;
        if(run(function(){ PM.addTask(pid, {title: data.title}, f.dataset.id); })){ clearDrafts('sub:' + f.dataset.id); run(function(){}); focusFk('sub:' + f.dataset.id); }
        break;
      case 'add-milestone':
        if(!PM.cleanName(data.name)) break;
        if(run(function(){ PM.addItem(pid, 'milestones', {name: data.name, dueDate: data.dueDate}); }, 'Marco adicionado.')){ clearDrafts('ms:new'); run(function(){}); }
        break;
      case 'add-blocker':
        if(run(function(){ PM.addItem(pid, 'blockers', {description: data.description, category: data.category, date: data.date, solution: data.solution, status: 'open'}); }, 'Bloqueio registrado.')){ clearDrafts('bl:'); ui.forms.blocker = false; run(function(){}); }
        break;
      case 'add-decision':
        if(run(function(){ PM.addItem(pid, 'decisions', {decision: data.decision, rationale: data.rationale, date: data.date, notes: data.notes}); }, 'Decisão registrada.')){ clearDrafts('dc:'); ui.forms.decision = false; run(function(){}); }
        break;
      case 'add-review': {
        var filled = REVIEW_Q.some(function(q){ return (data[q[0]] || '').trim(); });
        if(!filled){ toast('Responda pelo menos uma pergunta.', 'error'); break; }
        if(run(function(){
          PM.addItem(pid, 'reviews', {date: data.date, advanced: data.advanced, pending: data.pending, learned: data.learned, blocking: data.blocking, next: data.next});
          if(data.useNext && (data.next || '').trim()) PM.setNextAction(pid, data.next.trim(), '');
        }, 'Revisão salva.')){ clearDrafts('rv:'); ui.forms.review = false; run(function(){}); }
        break;
      }
      case 'edit-item':
        if(run(function(){ PM.updateItem(pid, f.dataset.kind, f.dataset.id, data); }, 'Salvo.')){ ui.expanded[f.dataset.id] = false; run(function(){}); }
        break;
    }
  });

  // ---------- ciclo de vida ----------
  document.addEventListener('checkout:tab', function(e){
    var was = ui.visible;
    ui.visible = e.detail && e.detail.tab === 'projects';
    if(ui.visible) render();
    else if(was) flushNotes();
  });
  PM.onChange(function(){ if(ui.visible && !ui.busy) render(); });

  // Link direto (#projeto/ID) abre a aba e o projeto.
  if(hashProject() && window.CheckoutApp){
    ui.openId = hashProject();
    try{ history.replaceState({pmProject: ui.openId, deep: true}, '', location.hash); }catch(e){}
    window.CheckoutApp.showTab('projects');
  }

  window.CheckoutProjectsUI = {render: render, ui: ui, renderNote: renderNote, open: openProject};
})();
