/*
 * ProjectManager — projetos como entidades permanentes.
 *
 * Armazenamento: "checkout:project-entities" (array de projetos).
 * Os checkouts continuam intactos em "checkout:AAAA-MM-DD"; este módulo
 * só os LÊ (via CheckoutRecords) para calcular horas e atividade.
 *
 * Princípios:
 *  - Cada projeto (e cada tarefa, nota, marco...) tem id estável; o nome
 *    não é identificador. Renomear guarda o nome anterior em "aliases".
 *  - Nomes são comparados sem diferenciar maiúsculas/minúsculas e
 *    espaços extras. Se um nome corresponder a mais de um projeto, nada é
 *    mesclado sozinho: o conflito fica visível para resolução manual.
 *  - A sincronização (migração) é idempotente: só cria projeto para nome
 *    que ainda não corresponde a nenhum. Rascunhos nunca criam projetos.
 *  - Toda alteração é feita numa cópia e só vale depois de gravada com
 *    sucesso; campos desconhecidos são preservados.
 */
(function(global){
  'use strict';
  var R = global.CheckoutRecords;
  if(!R) return;
  var D = R.date;

  var KEY = 'checkout:project-entities';
  var LEGACY_KEY = 'checkout:projects';
  var RECOVERY_PREFIX = 'checkout:project-entities:recuperado-';

  var STATUS = ['not_started', 'active', 'paused', 'done', 'archived'];
  var STATUS_LABEL = {not_started: 'Não iniciado', active: 'Em andamento', paused: 'Pausado', done: 'Concluído', archived: 'Arquivado'};
  var PRIORITY = ['high', 'medium', 'low', ''];
  var PRIORITY_LABEL = {high: 'Alta', medium: 'Média', low: 'Baixa', '': 'Sem prioridade'};
  var TASK_STATUS = ['todo', 'doing', 'blocked', 'done'];
  var TASK_STATUS_LABEL = {todo: 'A fazer', doing: 'Em andamento', blocked: 'Impedida', done: 'Concluída'};
  var BLOCKER_CATEGORY = ['terceiros', 'material', 'informacao', 'tecnica', 'tempo', 'outro'];
  var BLOCKER_LABEL = {terceiros: 'Dependência de terceiros', material: 'Falta de material', informacao: 'Falta de informação',
    tecnica: 'Dificuldade técnica', tempo: 'Falta de tempo', outro: 'Outro'};
  var KINDS = ['milestones', 'notes', 'decisions', 'blockers', 'reviews'];
  var NAME_MAX = 120;

  var projects = [];
  var listeners = [];
  var warning = '';

  // ---------- utilitários ----------
  function uid(prefix){
    var id;
    try{
      if(global.crypto && typeof global.crypto.randomUUID === 'function') id = global.crypto.randomUUID();
      else if(global.crypto && global.crypto.getRandomValues){
        var b = new Uint8Array(16); global.crypto.getRandomValues(b);
        b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
        id = Array.prototype.map.call(b, function(x){ return (x + 256).toString(16).slice(1); }).join('')
          .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
      }
    }catch(e){}
    if(!id) id = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10) + '-' + Math.random().toString(36).slice(2, 10);
    return (prefix || 'id') + '_' + id;
  }
  function now(){ return new Date().toISOString(); }
  function clone(v){ return JSON.parse(JSON.stringify(v)); }
  function cleanName(v){ return (v === null || v === undefined ? '' : String(v)).replace(/\s+/g, ' ').trim(); }
  function nameKey(v){ return cleanName(v).toLocaleLowerCase('pt-BR'); }
  function text(v, max){ var s = (v === null || v === undefined) ? '' : String(v); s = s.replace(/\r\n/g, '\n'); return max ? s.slice(0, max) : s; }
  function oneOf(v, list, dflt){ return list.indexOf(v) !== -1 ? v : dflt; }
  function isoDate(v){ return (typeof v === 'string' && D.isValidISO(v)) ? v : ''; }
  function hoursValue(v){
    if(v === '' || v === null || v === undefined) return null;
    var n = R.toNumber(v);
    return (n === null || n < 0 || n > 10000) ? null : Math.round(n * 100) / 100;
  }
  function err(code, message, extra){ var e = new Error(message); e.code = code; if(extra) e.extra = extra; return e; }

  // ---------- normalização ao carregar (preserva campos desconhecidos) ----------
  function normTask(t, isSub){
    if(!t || typeof t !== 'object') return null;
    var o = Object.assign({}, t);
    o.id = typeof o.id === 'string' && o.id ? o.id : uid(isSub ? 'sub' : 'tsk');
    o.title = text(o.title, 300).trim() || 'Sem título';
    o.description = text(o.description, 5000);
    o.priority = oneOf(o.priority, PRIORITY, '');
    o.status = oneOf(o.status, TASK_STATUS, 'todo');
    o.dueDate = isoDate(o.dueDate);
    o.estimate = hoursValue(o.estimate);
    o.createdAt = o.createdAt || now();
    o.completedAt = o.status === 'done' ? (o.completedAt || o.updatedAt || o.createdAt) : '';
    if(!isSub){
      o.subtasks = (Array.isArray(o.subtasks) ? o.subtasks : []).map(function(s){ return normTask(s, true); }).filter(Boolean);
    } else {
      delete o.subtasks;
    }
    return o;
  }
  function normItem(kind, it){
    if(!it || typeof it !== 'object') return null;
    var o = Object.assign({}, it);
    o.id = typeof o.id === 'string' && o.id ? o.id : uid(kind.slice(0, 3));
    o.createdAt = o.createdAt || now();
    if(kind === 'milestones'){ o.name = text(o.name, 300).trim() || 'Marco'; o.status = oneOf(o.status, ['pending', 'done'], 'pending'); o.dueDate = isoDate(o.dueDate); o.description = text(o.description, 5000); }
    if(kind === 'notes'){ o.title = text(o.title, 300); o.content = text(o.content, 100000); o.updatedAt = o.updatedAt || o.createdAt; }
    if(kind === 'decisions'){ o.decision = text(o.decision, 2000).trim(); o.rationale = text(o.rationale, 5000); o.notes = text(o.notes, 5000); o.date = isoDate(o.date) || o.createdAt.slice(0, 10); }
    if(kind === 'blockers'){ o.description = text(o.description, 2000).trim(); o.category = oneOf(o.category, BLOCKER_CATEGORY, 'outro'); o.solution = text(o.solution, 5000); o.status = oneOf(o.status, ['open', 'resolved'], 'open'); o.date = isoDate(o.date) || o.createdAt.slice(0, 10); }
    if(kind === 'reviews'){ ['advanced', 'pending', 'learned', 'blocking', 'next'].forEach(function(f){ o[f] = text(o[f], 5000); }); o.date = isoDate(o.date) || o.createdAt.slice(0, 10); }
    return o;
  }
  function normProject(p){
    if(!p || typeof p !== 'object' || Array.isArray(p)) return null;
    var o = Object.assign({}, p);
    o.id = typeof o.id === 'string' && o.id ? o.id : uid('prj');
    o.name = cleanName(o.name).slice(0, NAME_MAX) || 'Projeto sem nome';
    var seen = {}; seen[nameKey(o.name)] = true;
    o.aliases = (Array.isArray(o.aliases) ? o.aliases : []).map(cleanName).filter(function(a){
      var k = nameKey(a); if(!k || seen[k]) return false; seen[k] = true; return true;
    });
    ['description', 'objective', 'why', 'definitionOfDone', 'nextAction'].forEach(function(f){ o[f] = text(o[f], 10000); });
    o.nextActionTaskId = typeof o.nextActionTaskId === 'string' ? o.nextActionTaskId : '';
    o.status = oneOf(o.status, STATUS, 'active');
    o.priority = oneOf(o.priority, PRIORITY, '');
    o.startDate = isoDate(o.startDate);
    o.dueDate = isoDate(o.dueDate);
    o.tasks = (Array.isArray(o.tasks) ? o.tasks : []).map(function(t){ return normTask(t, false); }).filter(Boolean);
    KINDS.forEach(function(k){ o[k] = (Array.isArray(o[k]) ? o[k] : []).map(function(it){ return normItem(k, it); }).filter(Boolean); });
    o.createdAt = o.createdAt || now();
    o.updatedAt = o.updatedAt || o.createdAt;
    return o;
  }

  // ---------- armazenamento ----------
  function readStorage(){
    var raw;
    try{ raw = global.localStorage.getItem(KEY); }catch(e){ warning = 'O armazenamento do navegador não está disponível.'; return []; }
    if(!raw) return [];
    var data;
    try{ data = JSON.parse(raw); }catch(e){ data = undefined; }
    var list = Array.isArray(data) ? data : (data && Array.isArray(data.projects) ? data.projects : null);
    if(!list){
      // Nunca descartar em silêncio: guarda uma cópia do conteúdo ilegível.
      try{ global.localStorage.setItem(RECOVERY_PREFIX + Date.now(), raw); }catch(e){}
      warning = 'Os dados de projetos estavam ilegíveis. Uma cópia foi guardada neste aparelho e os projetos foram reconstruídos a partir dos checkouts.';
      return [];
    }
    return list.map(normProject).filter(Boolean);
  }
  function write(list){
    try{
      global.localStorage.setItem(KEY, JSON.stringify(list));
    }catch(e){
      var quota = e && (e.name === 'QuotaExceededError' || e.code === 22 || e.code === 1014);
      throw err(quota ? 'quota' : 'storage', quota
        ? 'Não há espaço livre no armazenamento do navegador. Exporte um backup e apague anotações longas ou dados antigos.'
        : 'Não foi possível gravar neste aparelho. Verifique se o navegador permite armazenamento local.');
    }
  }
  // Toda alteração passa por aqui: trabalha numa cópia e só confirma depois de gravar.
  function mutate(fn){
    var draft = clone(projects);
    var result = fn(draft);
    write(draft);
    projects = draft;
    emit();
    return result;
  }
  function emit(){ listeners.slice().forEach(function(fn){ try{ fn(); }catch(e){} }); }
  function onChange(fn){ listeners.push(fn); return function(){ listeners = listeners.filter(function(f){ return f !== fn; }); }; }
  function reload(){ projects = readStorage(); emit(); }

  // ---------- catálogo legado (sugestões antigas do checkout) ----------
  function readLegacy(){
    try{ var v = JSON.parse(global.localStorage.getItem(LEGACY_KEY) || '[]'); return Array.isArray(v) ? v.filter(function(n){ return typeof n === 'string'; }) : []; }catch(e){ return []; }
  }
  function writeLegacy(names){ try{ global.localStorage.setItem(LEGACY_KEY, JSON.stringify(names)); }catch(e){} }
  function legacyAdd(name){
    var names = readLegacy(), k = nameKey(name);
    if(!k || names.some(function(n){ return nameKey(n) === k; })) return;
    names.push(cleanName(name)); writeLegacy(names);
  }
  function legacyRemove(keys){
    var names = readLegacy();
    var kept = names.filter(function(n){ return keys.indexOf(nameKey(n)) === -1; });
    if(kept.length !== names.length) writeLegacy(kept);
  }

  // ---------- nomes ----------
  function allKeys(p){ return [nameKey(p.name)].concat(p.aliases.map(nameKey)); }
  function nameIndex(list){
    var idx = {};
    (list || projects).forEach(function(p){
      allKeys(p).forEach(function(k){ if(!k) return; (idx[k] = idx[k] || []); if(idx[k].indexOf(p.id) === -1) idx[k].push(p.id); });
    });
    return idx;
  }
  function find(list, id){ for(var i = 0; i < list.length; i++){ if(list[i].id === id) return list[i]; } return null; }
  function mustFind(list, id){ var p = find(list, id); if(!p) throw err('not_found', 'Projeto não encontrado.'); return p; }
  function resolveName(name){
    var ids = nameIndex()[nameKey(name)] || [];
    if(ids.length === 1) return {id: ids[0], project: find(projects, ids[0])};
    if(ids.length > 1) return {ambiguous: ids};
    return null;
  }
  function resolveId(name){ var r = resolveName(name); return r && r.id ? r.id : null; }
  function checkNameFree(list, name, selfId){
    var k = nameKey(name);
    if(!k) throw err('name_required', 'Dê um nome ao projeto.');
    var owners = (nameIndex(list)[k] || []).filter(function(id){ return id !== selfId; });
    if(owners.length){
      var other = find(list, owners[0]);
      var isAlias = other && nameKey(other.name) !== k;
      throw err('name_taken', isAlias
        ? 'Esse nome já foi usado pelo projeto "' + other.name + '" (nome anterior). Abra esse projeto ou escolha outro nome.'
        : 'Já existe um projeto chamado "' + (other ? other.name : name) + '".', {id: owners[0]});
    }
  }
  function getConflicts(){
    var idx = nameIndex(), out = [];
    Object.keys(idx).forEach(function(k){
      if(idx[k].length > 1){
        var ps = idx[k].map(function(id){ return find(projects, id); });
        var label = '';
        ps.forEach(function(p){ if(!label){ if(nameKey(p.name) === k) label = p.name; else p.aliases.forEach(function(a){ if(nameKey(a) === k) label = a; }); } });
        out.push({key: k, name: label, projects: ps});
      }
    });
    return out;
  }

  // ---------- leitura dos checkouts (sem efeitos colaterais) ----------
  // Índice de atividade: horas e progresso por projeto, a partir dos checkouts finalizados.
  function activityIndex(entries){
    entries = entries || R.getAll();
    var idx = nameIndex();
    var byProject = {}, unresolved = {};
    entries.forEach(function(e){
      var perDay = {};
      e.projects.forEach(function(p){
        if(!p.name) return;
        var ids = idx[p.key] || [];
        if(ids.length !== 1){
          var u = unresolved[p.key] || (unresolved[p.key] = {name: p.name, ambiguous: ids.length > 1, hours: 0, dates: {}});
          u.hours += p.hours || 0; u.dates[e.date] = true;
          return;
        }
        var id = ids[0];
        var day = perDay[id] || (perDay[id] = {date: e.date, hours: null, items: []});
        if(p.hours !== null) day.hours = (day.hours || 0) + p.hours;   // mesmo projeto 2x no dia: soma
        day.items.push({name: p.name, hours: p.hours, progress: p.progress});
      });
      Object.keys(perDay).forEach(function(id){
        var a = byProject[id] || (byProject[id] = {hours: 0, days: [], first: '', last: '', stalled: []});
        a.days.push(perDay[id]);
        a.hours += perDay[id].hours || 0;
        if(!a.first || e.date < a.first) a.first = e.date;
        if(!a.last || e.date > a.last) a.last = e.date;
      });
      // checkouts que apontaram este projeto como parado (ligação explícita pelo nome)
      if(e.stalled === 'sim' && e.stalledName){
        var sids = idx[R.nameKey(e.stalledName)] || [];
        if(sids.length === 1){
          var sa = byProject[sids[0]] || (byProject[sids[0]] = {hours: 0, days: [], first: '', last: '', stalled: []});
          sa.stalled.push({date: e.date, days: e.stalledDays, reason: e.stalledReason});
        }
      }
    });
    Object.keys(byProject).forEach(function(id){ byProject[id].days.sort(function(a, b){ return a.date < b.date ? 1 : -1; }); });
    return {byProject: byProject, unresolved: unresolved};
  }
  function emptyActivity(){ return {hours: 0, days: [], first: '', last: '', stalled: []}; }
  function getActivity(id, index){ return ((index || activityIndex()).byProject[id]) || emptyActivity(); }
  function getTimeSpent(id, index){ return getActivity(id, index).hours; }

  // Progresso: só itens executáveis (subtarefas, ou a própria tarefa quando não tem subtarefas).
  function getProgress(p){
    if(typeof p === 'string') p = find(projects, p);
    if(!p) return null;
    var total = 0, done = 0;
    p.tasks.forEach(function(t){
      if(t.subtasks && t.subtasks.length){
        t.subtasks.forEach(function(s){ total++; if(s.status === 'done') done++; });
      } else { total++; if(t.status === 'done') done++; }
    });
    if(!total) return null;
    return {done: done, total: total, ratio: done / total};
  }
  function getEstimates(p){
    var sum = 0, count = 0;
    p.tasks.forEach(function(t){
      if(t.subtasks && t.subtasks.length){ t.subtasks.forEach(function(s){ if(s.estimate !== null){ sum += s.estimate; count++; } }); }
      else if(t.estimate !== null){ sum += t.estimate; count++; }
    });
    return count ? {hours: sum, count: count} : null;
  }
  function openBlockers(p){ return p.blockers.filter(function(b){ return b.status === 'open'; }); }

  // Retrato completo para a interface (calculado uma vez por renderização).
  function snapshot(){
    var index = activityIndex();
    var list = projects.map(function(p){
      var act = index.byProject[p.id] || emptyActivity();
      // "Atualização" = último checkout com o projeto ou última edição feita pela pessoa
      // (a criação automática na migração não conta como edição).
      var edited = (p.updatedAt && p.updatedAt !== p.createdAt) || p.source !== 'checkout' ? (p.updatedAt || p.createdAt || '').slice(0, 10) : '';
      return {project: p, progress: getProgress(p), activity: act, hours: act.hours, lastActivity: act.last,
        openBlockers: openBlockers(p).length, edited: edited,
        touched: [act.last, edited].sort().pop() || ''};
    });
    var counts = {total: projects.length};
    STATUS.forEach(function(s){ counts[s] = projects.filter(function(p){ return p.status === s; }).length; });
    var hours = list.reduce(function(a, x){ return a + x.hours; }, 0);
    return {items: list, counts: counts, hours: hours, conflicts: getConflicts(), unresolved: index.unresolved, index: index, warning: warning};
  }

  // ---------- sincronização com os checkouts (migração idempotente) ----------
  function sync(){
    var entries = R.getAll();
    var found = {};   // nameKey -> {spellings, first, last, hasActivity}
    function note(name, date){
      var k = nameKey(name); if(!k) return;
      var f = found[k] || (found[k] = {spellings: {}, first: '', last: '', hasActivity: false});
      var n = cleanName(name);
      f.spellings[n] = (f.spellings[n] || 0) + (date ? 1 : 0);
      if(date){
        f.hasActivity = true;
        if(!f.first || date < f.first) f.first = date;
        if(!f.last || date > f.last){ f.last = date; f.latest = n; }
      }
    }
    entries.forEach(function(e){ e.projects.forEach(function(p){ if(p.name) note(p.name, e.date); }); });
    readLegacy().forEach(function(n){ note(n, ''); });

    var idx = nameIndex();
    var missing = Object.keys(found).filter(function(k){ return !idx[k]; });
    if(!missing.length) return {created: []};
    return mutate(function(list){
      var created = [];
      var idx2 = nameIndex(list);
      missing.forEach(function(k){
        if(idx2[k]) return;
        var f = found[k];
        var name = Object.keys(f.spellings).sort(function(a, b){
          return (f.spellings[b] - f.spellings[a]) || (a === f.latest ? -1 : b === f.latest ? 1 : 0);
        })[0];
        var p = normProject({
          name: name, status: f.hasActivity ? 'active' : 'not_started',
          startDate: f.first || '', source: 'checkout', createdAt: now()
        });
        list.push(p); created.push(p.id);
        idx2[k] = [p.id];
      });
      return {created: created};
    });
  }

  // ---------- projetos ----------
  function create(fields){
    fields = fields || {};
    var name = cleanName(fields.name).slice(0, NAME_MAX);
    var result = mutate(function(list){
      checkNameFree(list, name, null);
      var p = normProject(Object.assign({}, fields, {
        id: uid('prj'), name: name, aliases: [], source: 'manual',
        status: oneOf(fields.status, STATUS, 'not_started'),
        createdAt: now(), updatedAt: now(),
        tasks: [], milestones: [], notes: [], decisions: [], blockers: [], reviews: []
      }));
      list.push(p);
      return p;
    });
    legacyAdd(result.name);
    return result;
  }
  var EDITABLE = ['name', 'description', 'objective', 'why', 'definitionOfDone', 'priority', 'status', 'startDate', 'dueDate', 'nextAction', 'nextActionTaskId'];
  function update(id, patch){
    var renamedTo = null;
    var result = mutate(function(list){
      var p = mustFind(list, id);
      Object.keys(patch || {}).forEach(function(f){
        if(EDITABLE.indexOf(f) === -1) return;
        var v = patch[f];
        if(f === 'name'){
          var name = cleanName(v).slice(0, NAME_MAX);
          checkNameFree(list, name, id);
          if(nameKey(name) !== nameKey(p.name)){
            // o nome antigo vira alias: checkouts antigos continuam ligados a este projeto
            if(p.aliases.map(nameKey).indexOf(nameKey(p.name)) === -1) p.aliases.push(p.name);
            renamedTo = name;
          }
          p.aliases = p.aliases.filter(function(a){ return nameKey(a) !== nameKey(name); });
          p.name = name;
        } else if(f === 'status'){
          var s = oneOf(v, STATUS, p.status);
          if(s === 'archived' && p.status !== 'archived') p.statusBeforeArchive = p.status;
          if(s === 'done' && p.status !== 'done') p.completedAt = now();
          if(s === 'archived') p.archivedAt = now();
          p.status = s;
        } else if(f === 'priority'){ p.priority = oneOf(v, PRIORITY, p.priority); }
        else if(f === 'startDate' || f === 'dueDate'){ p[f] = isoDate(v); }
        else if(f === 'nextActionTaskId'){ p[f] = typeof v === 'string' ? v : ''; }
        else { p[f] = text(v, 10000); }
      });
      p.updatedAt = now();
      return p;
    });
    if(renamedTo) legacyAdd(renamedTo);
    return result;
  }
  function archive(id){ return update(id, {status: 'archived'}); }
  function unarchive(id){
    var p = find(projects, id);
    return update(id, {status: (p && p.statusBeforeArchive && p.statusBeforeArchive !== 'archived') ? p.statusBeforeArchive : 'paused'});
  }
  // Exclusão definitiva só para projetos sem histórico nos checkouts (os demais podem ser arquivados).
  function remove(id){
    var act = getActivity(id);
    if(act.days.length) throw err('has_history', 'Este projeto tem registros nos checkouts. Arquive-o para tirá-lo da lista sem perder o histórico.');
    var keys = [];
    mutate(function(list){
      var p = mustFind(list, id);
      keys = allKeys(p);
      list.splice(list.indexOf(p), 1);
    });
    legacyRemove(keys);
  }
  function removeAlias(id, alias){
    return mutate(function(list){
      var p = mustFind(list, id);
      p.aliases = p.aliases.filter(function(a){ return nameKey(a) !== nameKey(alias); });
      p.updatedAt = now();
      return p;
    });
  }
  // Junta "source" em "target": nomes viram aliases e todo o conteúdo é somado. Nada é apagado.
  function merge(targetId, sourceId){
    if(targetId === sourceId) throw err('same', 'Escolha outro projeto.');
    return mutate(function(list){
      var t = mustFind(list, targetId), s = mustFind(list, sourceId);
      var have = allKeys(t);
      [s.name].concat(s.aliases).forEach(function(n){ var k = nameKey(n); if(have.indexOf(k) === -1){ t.aliases.push(n); have.push(k); } });
      ['tasks'].concat(KINDS).forEach(function(k){ t[k] = t[k].concat(s[k]); });
      ['description', 'objective', 'why', 'definitionOfDone', 'nextAction', 'dueDate', 'priority'].forEach(function(f){ if(!t[f] && s[f]) t[f] = s[f]; });
      if(s.startDate && (!t.startDate || s.startDate < t.startDate)) t.startDate = s.startDate;
      t.mergedFrom = (t.mergedFrom || []).concat([{id: s.id, name: s.name, at: now()}]);
      t.updatedAt = now();
      list.splice(list.indexOf(s), 1);
      return t;
    });
  }
  // Resolve um nome ambíguo: "ownerId" fica com o nome; os outros perdem o alias
  // ou, se for o nome principal deles, ganham um sufixo (sem virar alias).
  function assignName(key, ownerId){
    return mutate(function(list){
      list.forEach(function(p){
        if(p.id === ownerId) return;
        var before = p.aliases.length;
        p.aliases = p.aliases.filter(function(a){ return nameKey(a) !== key; });
        if(nameKey(p.name) === key){
          var base = p.name, n = 2, idx = nameIndex(list);
          while(idx[nameKey(base + ' (' + n + ')')]) n++;
          p.name = base + ' (' + n + ')';
        }
        if(before !== p.aliases.length || nameKey(p.name) !== key) p.updatedAt = now();
      });
    });
  }

  // ---------- tarefas e subtarefas ----------
  function locateTask(p, taskId){
    for(var i = 0; i < p.tasks.length; i++){
      if(p.tasks[i].id === taskId) return {list: p.tasks, index: i, item: p.tasks[i], parent: null};
      var subs = p.tasks[i].subtasks || [];
      for(var j = 0; j < subs.length; j++) if(subs[j].id === taskId) return {list: subs, index: j, item: subs[j], parent: p.tasks[i]};
    }
    throw err('not_found', 'Tarefa não encontrada.');
  }
  function taskFields(fields, base){
    var t = base || {};
    if('title' in fields){ var title = text(fields.title, 300).trim(); if(!title) throw err('title_required', 'Escreva o título da tarefa.'); t.title = title; }
    if('description' in fields) t.description = text(fields.description, 5000);
    if('priority' in fields) t.priority = oneOf(fields.priority, PRIORITY, t.priority || '');
    if('dueDate' in fields) t.dueDate = isoDate(fields.dueDate);
    if('estimate' in fields) t.estimate = hoursValue(fields.estimate);
    return t;
  }
  function addTask(projectId, fields, parentId){
    return mutate(function(list){
      var p = mustFind(list, projectId);
      var t = taskFields(fields || {}, {});
      var item = normTask(Object.assign(t, {id: uid(parentId ? 'sub' : 'tsk'), status: 'todo', createdAt: now(), updatedAt: now()}), !!parentId);
      if(parentId){ var parent = locateTask(p, parentId).item; parent.subtasks.push(item); parent.updatedAt = now(); }
      else p.tasks.push(item);
      p.updatedAt = now();
      return item;
    });
  }
  function updateTask(projectId, taskId, fields){
    return mutate(function(list){
      var p = mustFind(list, projectId);
      var loc = locateTask(p, taskId);
      taskFields(fields || {}, loc.item);
      loc.item.updatedAt = now(); p.updatedAt = now();
      return loc.item;
    });
  }
  // Concluir uma tarefa conclui também as subtarefas pendentes; reabrir afeta só o item.
  function setTaskStatus(projectId, taskId, status){
    status = oneOf(status, TASK_STATUS, 'todo');
    return mutate(function(list){
      var p = mustFind(list, projectId);
      var loc = locateTask(p, taskId);
      var stamp = now();
      loc.item.status = status;
      loc.item.completedAt = status === 'done' ? stamp : '';
      loc.item.updatedAt = stamp;
      if(status === 'done' && loc.item.subtasks){
        loc.item.subtasks.forEach(function(s){ if(s.status !== 'done'){ s.status = 'done'; s.completedAt = stamp; s.updatedAt = stamp; } });
      }
      if(status !== 'done' && loc.parent && loc.parent.status === 'done'){
        loc.parent.status = 'doing'; loc.parent.completedAt = ''; loc.parent.updatedAt = stamp;
      }
      p.updatedAt = stamp;
      var linked = p.nextActionTaskId && (p.nextActionTaskId === taskId || (loc.item.subtasks || []).some(function(s){ return s.id === p.nextActionTaskId; }));
      return {item: loc.item, parent: loc.parent, nextActionDone: status === 'done' && !!linked};
    });
  }
  function removeTask(projectId, taskId){
    return mutate(function(list){
      var p = mustFind(list, projectId);
      var loc = locateTask(p, taskId);
      loc.list.splice(loc.index, 1);
      if(p.nextActionTaskId === taskId) p.nextActionTaskId = '';
      p.updatedAt = now();
    });
  }
  function moveTask(projectId, taskId, dir){
    return mutate(function(list){
      var p = mustFind(list, projectId);
      var loc = locateTask(p, taskId);
      var to = loc.index + (dir < 0 ? -1 : 1);
      if(to < 0 || to >= loc.list.length) return false;
      loc.list.splice(to, 0, loc.list.splice(loc.index, 1)[0]);
      p.updatedAt = now();
      return true;
    });
  }
  function pendingTasks(p){
    var out = [];
    p.tasks.forEach(function(t){
      if(t.subtasks && t.subtasks.length){
        t.subtasks.forEach(function(s){ if(s.status !== 'done') out.push({id: s.id, title: s.title, parentTitle: t.title, status: s.status}); });
      } else if(t.status !== 'done') out.push({id: t.id, title: t.title, parentTitle: '', status: t.status});
    });
    return out;
  }
  function setNextAction(projectId, textValue, taskId){
    return update(projectId, {nextAction: cleanName(textValue) ? text(textValue, 2000).trim() : '', nextActionTaskId: taskId || ''});
  }

  // ---------- marcos, anotações, decisões, bloqueios, revisões ----------
  function addItem(projectId, kind, fields){
    if(KINDS.indexOf(kind) === -1) throw err('kind', 'Tipo inválido.');
    validateItem(kind, fields);
    return mutate(function(list){
      var p = mustFind(list, projectId);
      var it = normItem(kind, Object.assign({}, fields, {id: uid(kind.slice(0, 3)), createdAt: now(), updatedAt: now()}));
      p[kind].push(it);
      p.updatedAt = now();
      return it;
    });
  }
  function validateItem(kind, f){
    f = f || {};
    if(kind === 'milestones' && 'name' in f && !cleanName(f.name)) throw err('required', 'Dê um nome ao marco.');
    if(kind === 'decisions' && 'decision' in f && !cleanName(f.decision)) throw err('required', 'Descreva a decisão tomada.');
    if(kind === 'blockers' && 'description' in f && !cleanName(f.description)) throw err('required', 'Descreva o que está impedindo o avanço.');
  }
  function updateItem(projectId, kind, itemId, fields){
    if(KINDS.indexOf(kind) === -1) throw err('kind', 'Tipo inválido.');
    validateItem(kind, fields);
    return mutate(function(list){
      var p = mustFind(list, projectId);
      var it = find(p[kind], itemId);
      if(!it) throw err('not_found', 'Item não encontrado.');
      var stamp = now();
      Object.keys(fields || {}).forEach(function(f){
        if(f === 'id' || f === 'createdAt') return;
        it[f] = fields[f];
      });
      if(kind === 'milestones' && 'status' in fields) it.completedAt = fields.status === 'done' ? stamp : '';
      if(kind === 'blockers' && 'status' in fields) it.resolvedAt = fields.status === 'resolved' ? stamp : '';
      var normalized = normItem(kind, it);
      Object.assign(it, normalized);
      it.updatedAt = stamp; p.updatedAt = stamp;
      return it;
    });
  }
  function removeItem(projectId, kind, itemId){
    return mutate(function(list){
      var p = mustFind(list, projectId);
      p[kind] = p[kind].filter(function(it){ return it.id !== itemId; });
      p.updatedAt = now();
    });
  }
  function moveItem(projectId, kind, itemId, dir){
    return mutate(function(list){
      var p = mustFind(list, projectId);
      var i = p[kind].map(function(x){ return x.id; }).indexOf(itemId);
      var to = i + (dir < 0 ? -1 : 1);
      if(i < 0 || to < 0 || to >= p[kind].length) return false;
      p[kind].splice(to, 0, p[kind].splice(i, 1)[0]);
      p.updatedAt = now();
      return true;
    });
  }

  // ---------- sugestões para o checkout ----------
  function getSuggestionNames(){
    var index = activityIndex();
    return projects.filter(function(p){ return p.status !== 'archived'; })
      .sort(function(a, b){
        var la = (index.byProject[a.id] || {}).last || '', lb = (index.byProject[b.id] || {}).last || '';
        return la < lb ? 1 : la > lb ? -1 : a.name.localeCompare(b.name, 'pt-BR');
      }).map(function(p){ return p.name; });
  }

  // ---------- backup ----------
  function exportEntities(){ return clone(projects); }
  // Une projetos de um backup aos atuais, sem perder nada:
  //  - projeto só no backup: entra; só no aparelho: fica.
  //  - mesmo id: vale a versão mais recente, mas campos ausentes nela são
  //    completados pela outra e listas (tarefas, notas...) são unidas por id.
  function mergeLists(a, b, newerIsB){
    var out = [], byId = {};
    (a || []).forEach(function(x){ if(x && x.id){ byId[x.id] = x; out.push(x.id); } });
    (b || []).forEach(function(x){
      if(!x || !x.id) return;
      if(!byId[x.id]){ byId[x.id] = x; out.push(x.id); return; }
      var cur = byId[x.id];
      var bNewer = (x.updatedAt || '') > (cur.updatedAt || '') || ((x.updatedAt || '') === (cur.updatedAt || '') && newerIsB);
      var merged = bNewer ? fillMissing(x, cur) : fillMissing(cur, x);
      if(cur.subtasks || x.subtasks) merged.subtasks = mergeLists(cur.subtasks, x.subtasks, bNewer);
      byId[x.id] = merged;
    });
    return out.map(function(id){ return byId[id]; });
  }
  function fillMissing(primary, secondary){
    var o = Object.assign({}, secondary, primary);
    Object.keys(secondary).forEach(function(k){ if(primary[k] === undefined || primary[k] === null) o[k] = secondary[k]; });
    return o;
  }
  function importEntities(incoming){
    if(!Array.isArray(incoming)) return {added: 0, updated: 0};
    var added = 0, updated = 0;
    var normalized = incoming.map(normProject).filter(Boolean);
    mutate(function(list){
      normalized.forEach(function(inc){
        var cur = find(list, inc.id);
        if(!cur){ list.push(inc); added++; return; }
        var incNewer = (inc.updatedAt || '') > (cur.updatedAt || '');
        var merged = incNewer ? fillMissing(inc, cur) : fillMissing(cur, inc);
        ['tasks'].concat(KINDS).forEach(function(k){ merged[k] = mergeLists(cur[k], inc[k], incNewer); });
        var seen = {}; merged.aliases = [].concat(cur.aliases, inc.aliases, [cur.name, inc.name]).filter(function(a){
          var k = nameKey(a); if(!k || k === nameKey(merged.name) || seen[k]) return false; seen[k] = true; return true;
        });
        list[list.indexOf(cur)] = normProject(merged);
        updated++;
      });
    });
    return {added: added, updated: updated};
  }

  // ---------- inicialização ----------
  function init(){
    projects = readStorage();
    try{ sync(); }catch(e){ warning = warning || e.message; }
    if(warning && !projects.length){ /* reconstruído pelo sync */ }
  }
  global.addEventListener('storage', function(e){
    if(e.key === KEY || e.key === null) reload();
  });

  global.ProjectManager = {
    KEY: KEY,
    STATUS: STATUS, STATUS_LABEL: STATUS_LABEL,
    PRIORITY: PRIORITY, PRIORITY_LABEL: PRIORITY_LABEL,
    TASK_STATUS: TASK_STATUS, TASK_STATUS_LABEL: TASK_STATUS_LABEL,
    BLOCKER_CATEGORY: BLOCKER_CATEGORY, BLOCKER_LABEL: BLOCKER_LABEL,
    nameKey: nameKey, cleanName: cleanName,
    // leitura
    getAll: function(opts){ return clone(projects.filter(function(p){ return (opts && opts.includeArchived) || p.status !== 'archived'; })); },
    getById: function(id){ var p = find(projects, id); return p ? clone(p) : null; },
    resolveName: resolveName, resolveId: resolveId,
    getConflicts: getConflicts, getProgress: getProgress, getEstimates: getEstimates,
    getActivity: getActivity, getTimeSpent: getTimeSpent, activityIndex: activityIndex,
    pendingTasks: pendingTasks, openBlockers: openBlockers,
    snapshot: snapshot, getSuggestionNames: getSuggestionNames,
    getWarning: function(){ return warning; },
    // escrita
    create: create, update: update, archive: archive, unarchive: unarchive, remove: remove,
    removeAlias: removeAlias, merge: merge, assignName: assignName,
    setNextAction: setNextAction,
    addTask: addTask, updateTask: updateTask, setTaskStatus: setTaskStatus, removeTask: removeTask, moveTask: moveTask,
    addItem: addItem, updateItem: updateItem, removeItem: removeItem, moveItem: moveItem,
    sync: sync, reload: reload, onChange: onChange,
    exportEntities: exportEntities, importEntities: importEntities
  };
  init();
})(window);
