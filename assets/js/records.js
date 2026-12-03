/*
 * Camada de leitura dos checkouts salvos.
 *
 * Os checkouts continuam gravados exatamente como antes, em chaves
 * "checkout:AAAA-MM-DD". Este arquivo apenas LÊ esses registros (sem alterar
 * nada no localStorage) e ignora o que não é checkout finalizado:
 *   - rascunhos automáticos ("checkout:draft:AAAA-MM-DD")
 *   - catálogo de projetos ("checkout:projects")
 *   - qualquer valor corrompido ou que não seja um objeto
 *
 * Também concentra o compartilhamento/download de arquivos usado pelos
 * backups JSON e pela planilha Excel.
 */
(function(global){
  'use strict';

  var ENTRY_KEY = /^checkout:(\d{4}-\d{2}-\d{2})$/;

  // ---------- datas (sempre no fuso local, no formato AAAA-MM-DD) ----------
  function pad(n){ return (n < 10 ? '0' : '') + n; }
  function toISO(d){ return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function today(){ return toISO(new Date()); }
  function parseISO(iso){
    var p = String(iso).split('-').map(Number);
    return new Date(p[0], p[1] - 1, p[2]);
  }
  function isValidISO(iso){
    if(typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
    return toISO(parseISO(iso)) === iso;
  }
  function addDays(iso, n){
    var d = parseISO(iso);
    d.setDate(d.getDate() + n);
    return toISO(d);
  }
  function daysBetween(a, b){ // b - a, em dias de calendário
    var da = parseISO(a), db = parseISO(b);
    return Math.round((Date.UTC(db.getFullYear(), db.getMonth(), db.getDate()) -
                       Date.UTC(da.getFullYear(), da.getMonth(), da.getDate())) / 86400000);
  }
  function fmtBR(iso){
    var p = String(iso).split('-');
    return p[2] + '/' + p[1] + '/' + p[0];
  }

  // ---------- números ----------
  // Aceita "6.5", "6,5", 6.5 e devolve null para vazio/ inválido.
  function toNumber(v){
    if(v === null || v === undefined) return null;
    if(typeof v === 'number') return isFinite(v) ? v : null;
    var s = String(v).trim().replace(',', '.');
    if(s === '') return null;
    var n = Number(s);
    return isFinite(n) ? n : null;
  }
  function toHours(v){
    var n = toNumber(v);
    return (n === null || n < 0) ? null : n;
  }
  function toRating(v){
    var n = toNumber(v);
    return (n === null || n < 0 || n > 10) ? null : n;
  }
  function toScale(v, min, max){
    var n = toNumber(v);
    return (n === null || n < min || n > max) ? null : n;
  }
  function toText(v){
    return (v === null || v === undefined) ? '' : String(v).trim();
  }
  function toList(v){
    if(Array.isArray(v)) return v.filter(function(x){ return x !== null && x !== undefined && x !== ''; }).map(String);
    if(typeof v === 'string' && v.trim()) return v.split(',').map(function(s){ return s.trim(); }).filter(Boolean);
    return [];
  }
  function toYesNo(v){
    var s = toText(v).toLowerCase();
    if(s === 'sim' || s === 'true' || s === 'yes') return 'sim';
    if(s === 'nao' || s === 'não' || s === 'false' || s === 'no') return 'nao';
    return '';
  }
  // Nome de projeto: espaços extras removidos; chave de agrupamento sem diferenciar maiúsculas.
  function cleanName(v){ return toText(v).replace(/\s+/g, ' '); }
  function nameKey(v){ return cleanName(v).toLocaleLowerCase('pt-BR'); }

  // ---------- rótulos das opções (lidos do próprio formulário) ----------
  var LABELS = {
    avoidedReasons: {
      grande:'Parecia muito grande', por_onde:'Não sabia por onde começar', cansada:'Estava cansada',
      distraiu:'Me distraí facilmente', esperando:'Esperando alguém responder',
      perfeccionismo:'Perfeccionismo', outro:'Outro'
    },
    distractions: {
      instagram:'Instagram / Redes sociais', celular:'Celular', conversas:'Conversas',
      mudanca:'Mudança constante entre tarefas', cliente:'Cliente',
      planejamento:'Falta de planejamento', cansaco:'Cansaço', outro:'Outro'
    },
    reflection: {
      muito_satisfeita:'Eu ficaria muito satisfeita', satisfeita:'Eu ficaria satisfeita',
      mudar:'Eu precisaria mudar algumas coisas', problema:'Eu teria um problema sério'
    },
    anxiety: {'0':'Nada', '1':'Pouco', '2':'Médio', '3':'Bastante', '4':'Muito'},
    regulated: {sim:'Sim', parcial:'Em parte', nao:'Não'},
    sleepQuality: {'1':'Péssimo', '2':'Ruim', '3':'Ok', '4':'Bom', '5':'Ótimo'},
    regulationActions: {
      respiracao:'Respiração', pausa:'Fiz uma pausa', movimento:'Me movimentei / caminhei',
      conversa:'Conversei com alguém', musica:'Música', meditacao:'Meditação',
      cuidado:'Comi, bebi água, descansei', outro:'Outro'
    }
  };
  var REFLECTION_ORDER = ['muito_satisfeita', 'satisfeita', 'mudar', 'problema'];

  function syncLabelsFromForm(){
    if(typeof document === 'undefined') return;
    [['avoidedReasons', '#avoided-reasons input'], ['distractions', '#distractions input'], ['regulationActions', '#regulation-actions input']].forEach(function(pair){
      var inputs = document.querySelectorAll(pair[1]);
      for(var i = 0; i < inputs.length; i++){
        var text = (inputs[i].parentNode.textContent || '').trim();
        if(text) LABELS[pair[0]][inputs[i].value] = text;
      }
    });
    [['anxiety', '#anxiety-level [data-value]'], ['regulated', '#regulated [data-value]'], ['sleepQuality', '#sleep-quality [data-value]']].forEach(function(pair){
      var btns = document.querySelectorAll(pair[1]);
      for(var b = 0; b < btns.length; b++){ var t = (btns[b].textContent || '').trim(); if(t) LABELS[pair[0]][btns[b].dataset.value] = t; }
    });
    var refl = document.querySelectorAll('#reflection-scale [data-value]');
    for(var j = 0; j < refl.length; j++){
      var t = (refl[j].textContent || '').trim().replace(/\.$/, '');
      if(t) LABELS.reflection[refl[j].dataset.value] = t;
    }
  }
  function label(group, value){
    var map = LABELS[group] || {};
    return map[value] || String(value);
  }

  // ---------- leitura ----------
  // Lista os checkouts finalizados, em ordem cronológica: [{date, raw}].
  function listRaw(){
    var out = [];
    var ls;
    try{ ls = global.localStorage; }catch(e){ return out; }
    if(!ls) return out;
    for(var i = 0; i < ls.length; i++){
      var key = ls.key(i);
      var m = key && ENTRY_KEY.exec(key);
      if(!m || !isValidISO(m[1])) continue;
      var obj;
      try{ obj = JSON.parse(ls.getItem(key)); }catch(e){ continue; }
      if(!obj || typeof obj !== 'object' || Array.isArray(obj)) continue;
      out.push({date: m[1], raw: obj});
    }
    out.sort(function(a, b){ return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
    return out;
  }

  // Converte um checkout salvo em valores prontos para análise.
  // Não modifica o objeto original.
  function normalize(item){
    var e = item.raw;
    var projects = [];
    (Array.isArray(e.projects) ? e.projects : []).forEach(function(p){
      if(!p || typeof p !== 'object') return;
      var name = cleanName(p.name);
      var hours = toHours(p.hours);
      var progress = toText(p.progress);
      if(name || hours !== null || progress) projects.push({name: name, key: nameKey(name), hours: hours, progress: progress});
    });
    return {
      date: item.date,
      planned: toHours(e.hoursPlanned),
      actual: toHours(e.hoursActual),
      rating: toRating(e.dayRating),
      projects: projects,
      avoidedTask: toText(e.avoidedTask),
      avoidedStarted: toYesNo(e.avoidedStarted),
      avoidedTime: toText(e.avoidedTime),
      avoidedReasons: toList(e.avoidedReasons),
      avoidedOther: toText(e.avoidedOther),
      distractions: toList(e.distractions),
      distractionsOther: toText(e.distractionsOther),
      delivered: toText(e.delivered),
      stalled: toYesNo(e.stalledProject),
      stalledName: cleanName(e.stalledName),
      stalledDays: toHours(e.stalledDays),
      stalledReason: toText(e.stalledReason),
      tomorrowPriority: toText(e.tomorrowPriority),
      reflection: toText(e.reflectionScale),
      smallWin: toText(e.smallWin),
      goodThing: toText(e.goodThing),
      improvement: toText(e.improvement),
      // "Evitei alguma tarefa?": checkouts antigos não têm a pergunta; se havia tarefa evitada, conta como "sim".
      avoidedAny: toYesNo(e.avoidedAny) || ((toText(e.avoidedTask) || toYesNo(e.avoidedStarted) || toList(e.avoidedReasons).length) ? 'sim' : ''),
      nothingDistracted: toList(e.distractions).indexOf('nada') !== -1,
      anxiety: toScale(e.anxietyLevel, 0, 4),
      regulated: ['sim', 'parcial', 'nao'].indexOf(toText(e.regulated)) !== -1 ? toText(e.regulated) : '',
      regulationActions: toList(e.regulationActions),
      regulationOther: toText(e.regulationOther),
      sleepHours: (function(v){ var n = toHours(v); return n !== null && n <= 24 ? n : null; })(e.sleepHours),
      sleepQuality: toScale(e.sleepQuality, 1, 5)
    };
  }

  function getAll(){ return listRaw().map(normalize); }

  function filterRange(entries, start, end){
    return entries.filter(function(e){
      return (!start || e.date >= start) && (!end || e.date <= end);
    });
  }

  // ---------- compartilhar ou baixar arquivo ----------
  // Mesmo mecanismo que o app já usava para o backup JSON:
  // no celular abre a folha de compartilhamento (Arquivos, Drive...);
  // se não for possível, faz o download tradicional.
  async function shareOrDownload(file, title){
    var nav = global.navigator;
    if(nav.share && (!nav.canShare || nav.canShare({files:[file]}))){
      try{
        await nav.share({files:[file], title: title || file.name});
        return 'shared';
      }catch(err){
        if(err && err.name === 'AbortError') return 'cancelled';
        // Se o compartilhamento falhar, tenta o download tradicional abaixo.
      }
    }
    var url = URL.createObjectURL(file);
    var a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function(){ URL.revokeObjectURL(url); }, 5000);
    return 'downloaded';
  }

  if(typeof document !== 'undefined'){
    if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', syncLabelsFromForm);
    else syncLabelsFromForm();
  }

  global.CheckoutRecords = {
    ENTRY_KEY: ENTRY_KEY,
    isEntryKey: function(k){ return !!k && ENTRY_KEY.test(k); },
    getAll: getAll,
    filterRange: filterRange,
    normalize: normalize,
    label: label,
    REFLECTION_ORDER: REFLECTION_ORDER,
    nameKey: nameKey,
    toNumber: toNumber,
    date: {
      today: today, toISO: toISO, parseISO: parseISO, isValidISO: isValidISO,
      addDays: addDays, daysBetween: daysBetween, fmtBR: fmtBR
    },
    shareOrDownload: shareOrDownload
  };
})(window);
