(function(){
  var STORAGE_PREFIX = 'checkout:';
  var currentDate = todayStr();
  var entryExists = false;
  var ratingRow = document.getElementById('day-rating');

  // ---------- utils ----------
  function todayStr(){
    var d = new Date();
    var off = d.getTimezoneOffset();
    return new Date(d.getTime() - off*60000).toISOString().slice(0,10);
  }
  function parseLocalDate(iso){
    var parts = iso.split('-').map(Number);
    return new Date(parts[0], parts[1]-1, parts[2]);
  }
  function fmtDateBR(iso){
    var p = iso.split('-');
    return p[2] + '/' + p[1] + '/' + p[0];
  }
  function escapeAttr(s){
    return (s===undefined||s===null?'':s).toString().replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');
  }
  function escapeHtml(s){
    return (s===undefined||s===null?'':s).toString().replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  }
  function updateHeroDate(iso){
    var d = parseLocalDate(iso);
    var formatted = d.toLocaleDateString('pt-BR', {weekday:'long', day:'numeric', month:'long', year:'numeric'});
    document.getElementById('hero-date-display').textContent = formatted;
  }

  // ---------- tabs ----------
  var VIEWS = {form:'view-form', history:'view-history', progress:'view-progress', projects:'view-projects'};
  var tabBtns = document.querySelectorAll('.tab-btn');
  for(var t=0;t<tabBtns.length;t++){
    tabBtns[t].addEventListener('click', function(e){
      for(var i=0;i<tabBtns.length;i++){
        tabBtns[i].classList.remove('active');
        tabBtns[i].setAttribute('aria-selected', 'false');
      }
      e.currentTarget.classList.add('active');
      e.currentTarget.setAttribute('aria-selected', 'true');
      var tab = e.currentTarget.dataset.tab;
      for(var key in VIEWS){
        var view = document.getElementById(VIEWS[key]);
        if(view) view.hidden = tab !== key;
      }
      document.body.classList.toggle('is-wide', tab === 'projects');
      if(tab === 'history') renderHistory();
      // As abas Progresso (progress.js) e Projetos (projects-ui.js) escutam este evento.
      document.dispatchEvent(new CustomEvent('checkout:tab', {detail:{tab:tab}}));
    });
  }

  // ---------- single-select button groups ----------
  function setupChoiceGroup(containerId, onChange){
    var el = document.getElementById(containerId);
    el.addEventListener('click', function(e){
      var btn = e.target.closest('.choice-btn, .radio-btn');
      if(!btn) return;
      var buttons = el.querySelectorAll('.choice-btn, .radio-btn');
      for(var i=0;i<buttons.length;i++) buttons[i].classList.remove('selected');
      btn.classList.add('selected');
      el.dataset.value = btn.dataset.value;
      if(onChange) onChange(btn.dataset.value);
      // botões não disparam "input": avisa o rascunho automático
      el.dispatchEvent(new Event('input', {bubbles:true}));
    });
  }
  setupChoiceGroup('avoided-started', function(val){
    document.getElementById('avoided-time-wrap').hidden = (val !== 'sim');
  });
  setupChoiceGroup('avoided-any', applyAvoidedAny);
  setupChoiceGroup('anxiety-level', applyAnxiety);
  setupChoiceGroup('regulated');
  setupChoiceGroup('sleep-quality');
  setupChoiceGroup('reflection-scale');

  // "Não evitei nada" esconde os detalhes e comemora; "Evitei, sim" mostra as perguntas.
  function applyAvoidedAny(val){
    document.getElementById('avoided-details').hidden = (val !== 'sim');
    document.getElementById('avoided-celebrate').hidden = (val !== 'nao');
  }
  // As perguntas de autorregulação só aparecem quando houve alguma ansiedade.
  function applyAnxiety(val){
    document.getElementById('regulation-wrap').hidden = !(Number(val) > 0);
  }
  // "Nada me atrapalhou" exclui as outras opções (e vice-versa) e comemora.
  function applyDistractionsNothing(){
    var nothing = document.querySelector('#distractions input[data-exclusive]');
    document.getElementById('distractions-celebrate').hidden = !(nothing && nothing.checked);
  }
  document.getElementById('distractions').addEventListener('change', function(e){
    var t = e.target; if(!t || t.type !== 'checkbox') return;
    var inputs = document.querySelectorAll('#distractions input');
    if(t.checked && t.hasAttribute('data-exclusive')){
      for(var i=0;i<inputs.length;i++) if(inputs[i] !== t && inputs[i].checked){ inputs[i].checked = false; }
      var other = document.getElementById('distractions-other'); other.value = ''; other.hidden = true;
    } else if(t.checked){
      var n = document.querySelector('#distractions input[data-exclusive]'); if(n) n.checked = false;
    }
    applyDistractionsNothing();
  });

  function selectChoice(id, value){
    var el = document.getElementById(id);
    var buttons = el.querySelectorAll('.choice-btn, .radio-btn');
    for(var i=0;i<buttons.length;i++){
      buttons[i].classList.toggle('selected', buttons[i].dataset.value === value);
    }
    el.dataset.value = value || '';
  }
  function clearChoice(id){
    var el = document.getElementById(id);
    var buttons = el.querySelectorAll('.choice-btn, .radio-btn');
    for(var i=0;i<buttons.length;i++) buttons[i].classList.remove('selected');
    el.dataset.value = '';
  }

  // ---------- rating 0-10 ----------
  for(var r=0;r<=10;r++){
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'rating-btn';
    b.textContent = r;
    b.dataset.value = r;
    ratingRow.appendChild(b);
  }
  ratingRow.addEventListener('click', function(e){
    var btn = e.target.closest('.rating-btn');
    if(!btn) return;
    var buttons = ratingRow.querySelectorAll('.rating-btn');
    for(var i=0;i<buttons.length;i++) buttons[i].classList.remove('selected');
    btn.classList.add('selected');
    ratingRow.dataset.value = btn.dataset.value;
    ratingRow.dispatchEvent(new Event('input', {bubbles:true}));
  });

  // ---------- "outro" toggles ----------
  var otherToggles = document.querySelectorAll('[data-other-toggle]');
  for(var o=0;o<otherToggles.length;o++){
    otherToggles[o].addEventListener('change', function(e){
      var key = e.target.dataset.otherToggle;
      var input = document.getElementById(key + '-other');
      input.hidden = !e.target.checked;
      if(!e.target.checked) input.value = '';
    });
  }

  // ---------- project rows ----------
  var projectsList = document.getElementById('projects-list');
  function addProjectRow(data){
    data = data || {name:'', hours:'', progress:''};
    var row = document.createElement('div');
    row.className = 'project-row';
    row.innerHTML =
      '<input type="text" class="proj-name" placeholder="Projeto" list="project-suggestions" value="' + escapeAttr(data.name) + '">' +
      '<input type="number" class="proj-hours" placeholder="Horas" min="0" step="0.5" value="' + escapeAttr(data.hours) + '">' +
      '<input type="text" class="proj-progress" placeholder="O que avancei?" value="' + escapeAttr(data.progress) + '">' +
      '<button type="button" class="remove-row" title="Remover">✕</button>';
    row.querySelector('.remove-row').addEventListener('click', function(){
      if(projectsList.children.length > 1){
        row.remove();
      } else {
        var inputs = row.querySelectorAll('input');
        for(var i=0;i<inputs.length;i++) inputs[i].value = '';
      }
    });
    projectsList.appendChild(row);
  }
  document.getElementById('add-project').addEventListener('click', function(){ addProjectRow(); });

  // ---------- collect / populate / reset ----------
  var formBase = null;   // checkout carregado para edição (preserva campos que o formulário não mostra)
  function collectForm(){
    var rows = projectsList.querySelectorAll('.project-row');
    var projects = [];
    for(var i=0;i<rows.length;i++){
      var name = rows[i].querySelector('.proj-name').value.trim();
      var hours = rows[i].querySelector('.proj-hours').value.trim();
      var progress = rows[i].querySelector('.proj-progress').value.trim();
      if(name || hours || progress) projects.push({name:name, hours:hours, progress:progress});
    }
    var avoidedReasons = [];
    var arChecks = document.querySelectorAll('#avoided-reasons input:checked');
    for(var j=0;j<arChecks.length;j++) avoidedReasons.push(arChecks[j].value);
    var distractions = [];
    var dChecks = document.querySelectorAll('#distractions input:checked');
    for(var k=0;k<dChecks.length;k++) distractions.push(dChecks[k].value);
    var regulationActions = [];
    var rChecks = document.querySelectorAll('#regulation-actions input:checked');
    for(var m=0;m<rChecks.length;m++) regulationActions.push(rChecks[m].value);

    var avoidedAny = document.getElementById('avoided-any').dataset.value || '';
    var avoidedDetails = avoidedAny !== 'nao';           // "não evitei nada": sem detalhes de tarefa evitada
    var anxiety = document.getElementById('anxiety-level').dataset.value || '';
    var hadAnxiety = Number(anxiety) > 0;

    var data = {
      date: document.getElementById('entry-date').value || currentDate,
      hoursPlanned: document.getElementById('hours-planned').value,
      hoursActual: document.getElementById('hours-actual').value,
      projects: projects,
      avoidedAny: avoidedAny,
      avoidedTask: avoidedDetails ? document.getElementById('avoided-task').value : '',
      avoidedStarted: avoidedDetails ? (document.getElementById('avoided-started').dataset.value || '') : '',
      avoidedTime: avoidedDetails ? document.getElementById('avoided-time').value : '',
      avoidedReasons: avoidedDetails ? avoidedReasons : [],
      avoidedOther: avoidedDetails ? document.getElementById('avoided-other').value : '',
      distractions: distractions,
      distractionsOther: document.getElementById('distractions-other').value,
      delivered: document.getElementById('delivered').value,
      anxietyLevel: anxiety,
      regulated: hadAnxiety ? (document.getElementById('regulated').dataset.value || '') : '',
      regulationActions: hadAnxiety ? regulationActions : [],
      regulationOther: hadAnxiety ? document.getElementById('regulation-other').value : '',
      sleepHours: document.getElementById('sleep-hours').value,
      sleepQuality: document.getElementById('sleep-quality').dataset.value || '',
      tomorrowPriority: document.getElementById('tomorrow-priority').value,
      reflectionScale: document.getElementById('reflection-scale').dataset.value || '',
      dayRating: ratingRow.dataset.value || '',
      smallWin: document.getElementById('small-win').value,
      goodThing: document.getElementById('good-thing').value,
      improvement: document.getElementById('improvement').value
    };
    // Ao editar um checkout antigo, campos que o formulário não tem mais
    // (ex.: "projeto parado") são mantidos como estavam.
    return Object.assign({}, formBase || {}, data);
  }

  function resetForm(){
    document.getElementById('hours-planned').value = '';
    document.getElementById('hours-actual').value = '';
    projectsList.innerHTML = '';
    addProjectRow();
    clearChoice('avoided-any');
    applyAvoidedAny('');
    document.getElementById('avoided-task').value = '';
    clearChoice('avoided-started');
    document.getElementById('avoided-time-wrap').hidden = true;
    document.getElementById('avoided-time').value = '';
    var arInputs = document.querySelectorAll('#avoided-reasons input');
    for(var i=0;i<arInputs.length;i++) arInputs[i].checked = false;
    document.getElementById('avoided-other').value = '';
    document.getElementById('avoided-other').hidden = true;
    var dInputs = document.querySelectorAll('#distractions input');
    for(var j=0;j<dInputs.length;j++) dInputs[j].checked = false;
    document.getElementById('distractions-other').value = '';
    document.getElementById('distractions-other').hidden = true;
    applyDistractionsNothing();
    document.getElementById('delivered').value = '';
    clearChoice('anxiety-level');
    applyAnxiety('');
    clearChoice('regulated');
    var rgInputs = document.querySelectorAll('#regulation-actions input');
    for(var r2=0;r2<rgInputs.length;r2++) rgInputs[r2].checked = false;
    document.getElementById('regulation-other').value = '';
    document.getElementById('regulation-other').hidden = true;
    document.getElementById('sleep-hours').value = '';
    clearChoice('sleep-quality');
    document.getElementById('tomorrow-priority').value = '';
    clearChoice('reflection-scale');
    var ratingBtns = ratingRow.querySelectorAll('.rating-btn');
    for(var k=0;k<ratingBtns.length;k++) ratingBtns[k].classList.remove('selected');
    ratingRow.dataset.value = '';
    document.getElementById('small-win').value = '';
    document.getElementById('good-thing').value = '';
    document.getElementById('improvement').value = '';
  }

  function populateForm(entry){
    document.getElementById('hours-planned').value = entry.hoursPlanned || '';
    document.getElementById('hours-actual').value = entry.hoursActual || '';
    projectsList.innerHTML = '';
    if(entry.projects && entry.projects.length){
      for(var p=0;p<entry.projects.length;p++) addProjectRow(entry.projects[p]);
    } else {
      addProjectRow();
    }
    // Checkouts antigos não têm "avoidedAny": se havia tarefa evitada, vale "Evitei, sim".
    var avoidedAny = entry.avoidedAny ||
      ((entry.avoidedTask || entry.avoidedStarted || (entry.avoidedReasons || []).length) ? 'sim' : '');
    selectChoice('avoided-any', avoidedAny);
    applyAvoidedAny(avoidedAny);
    document.getElementById('avoided-task').value = entry.avoidedTask || '';
    selectChoice('avoided-started', entry.avoidedStarted);
    document.getElementById('avoided-time-wrap').hidden = (entry.avoidedStarted !== 'sim');
    document.getElementById('avoided-time').value = entry.avoidedTime || '';
    var arInputs = document.querySelectorAll('#avoided-reasons input');
    var avoidedReasons = entry.avoidedReasons || [];
    for(var i=0;i<arInputs.length;i++) arInputs[i].checked = avoidedReasons.indexOf(arInputs[i].value) !== -1;
    var avOther = document.getElementById('avoided-other');
    avOther.value = entry.avoidedOther || '';
    avOther.hidden = avoidedReasons.indexOf('outro') === -1;

    var dInputs = document.querySelectorAll('#distractions input');
    var distractions = entry.distractions || [];
    for(var j=0;j<dInputs.length;j++) dInputs[j].checked = distractions.indexOf(dInputs[j].value) !== -1;
    var disOther = document.getElementById('distractions-other');
    disOther.value = entry.distractionsOther || '';
    disOther.hidden = distractions.indexOf('outro') === -1;
    applyDistractionsNothing();

    document.getElementById('delivered').value = entry.delivered || '';
    var anxiety = (entry.anxietyLevel === undefined || entry.anxietyLevel === null) ? '' : String(entry.anxietyLevel);
    selectChoice('anxiety-level', anxiety);
    applyAnxiety(anxiety);
    selectChoice('regulated', entry.regulated || '');
    var rgInputs = document.querySelectorAll('#regulation-actions input');
    var regActions = entry.regulationActions || [];
    for(var r2=0;r2<rgInputs.length;r2++) rgInputs[r2].checked = regActions.indexOf(rgInputs[r2].value) !== -1;
    var regOther = document.getElementById('regulation-other');
    regOther.value = entry.regulationOther || '';
    regOther.hidden = regActions.indexOf('outro') === -1;
    document.getElementById('sleep-hours').value = (entry.sleepHours === undefined || entry.sleepHours === null) ? '' : entry.sleepHours;
    selectChoice('sleep-quality', (entry.sleepQuality === undefined || entry.sleepQuality === null) ? '' : String(entry.sleepQuality));
    document.getElementById('tomorrow-priority').value = entry.tomorrowPriority || '';
    selectChoice('reflection-scale', entry.reflectionScale);
    var ratingBtns = ratingRow.querySelectorAll('.rating-btn');
    for(var k=0;k<ratingBtns.length;k++){
      ratingBtns[k].classList.toggle('selected', String(ratingBtns[k].dataset.value) === String(entry.dayRating));
    }
    ratingRow.dataset.value = entry.dayRating || '';
    document.getElementById('small-win').value = entry.smallWin || '';
    document.getElementById('good-thing').value = entry.goodThing || '';
    document.getElementById('improvement').value = entry.improvement || '';
  }

  // ---------- storage ----------
  async function loadEntry(date){
    try{
      var raw = localStorage.getItem(STORAGE_PREFIX + date);
      return raw ? JSON.parse(raw) : null;
    }catch(e){
      return null;
    }
  }

  async function saveEntry(){
    var data = collectForm();
    var btn = document.getElementById('save-btn');
    var msg = document.getElementById('save-msg');
    var fallbackLabel = entryExists ? 'Atualizar checkout de hoje' : 'Salvar checkout de hoje';
    var saved = false;
    btn.disabled = true;
    btn.textContent = 'Salvando...';
    try{
      localStorage.setItem(STORAGE_PREFIX + data.date, JSON.stringify(data));
      saved = true;
      var hora = new Date().toLocaleTimeString('pt-BR', {hour:'2-digit', minute:'2-digit'});
      msg.textContent = '✓ Checkout salvo às ' + hora + '.';
      msg.className = 'save-msg ok';
      entryExists = true;
      btn.textContent = 'Atualizar checkout de hoje';
    }catch(e){
      msg.textContent = (e && e.name === 'QuotaExceededError')
        ? 'Sem espaço no armazenamento do navegador. Exporte um backup e libere espaço; o rascunho foi mantido.'
        : 'Não foi possível salvar agora. Tente novamente — o rascunho foi mantido.';
      msg.className = 'save-msg error';
      btn.textContent = fallbackLabel;
    }finally{
      btn.disabled = false;
      setTimeout(function(){ msg.textContent = ''; }, 5000);
    }
    return saved;
  }
  document.getElementById('save-btn').addEventListener('click', saveEntry);

  document.getElementById('entry-date').addEventListener('change', function(e){
    currentDate = e.target.value;
    updateHeroDate(currentDate);
    loadIntoForm(currentDate);
  });

  async function loadIntoForm(date){
    var status = document.getElementById('load-status');
    status.textContent = 'Carregando...';
    var entry = await loadEntry(date);
    formBase = (entry && typeof entry === 'object' && !Array.isArray(entry)) ? entry : null;
    if(entry){
      populateForm(entry);
      entryExists = true;
      document.getElementById('save-btn').textContent = 'Atualizar checkout de hoje';
      status.textContent = 'Já existe um checkout salvo neste dia — você está editando.';
    } else {
      resetForm();
      entryExists = false;
      document.getElementById('save-btn').textContent = 'Salvar checkout de hoje';
      try{
        var draftRaw = localStorage.getItem('checkout:draft:' + date);
        if(draftRaw){
          populateForm(JSON.parse(draftRaw));
          status.textContent = 'Rascunho recuperado automaticamente — toque em salvar para confirmar.';
        } else {
          status.textContent = '';
        }
      }catch(e){ status.textContent = ''; }
    }
  }

  // ---------- history ----------
  async function renderHistory(){
    var list = document.getElementById('history-list');
    var stats = document.getElementById('stats-summary');
    list.innerHTML = '<p class="empty-state">Carregando histórico...</p>';
    try{
      // Apenas checkouts finalizados ("checkout:AAAA-MM-DD"): rascunhos automáticos
      // e o catálogo de projetos usam o mesmo prefixo e não entram no histórico.
      var keys=[]; for(var ii=0;ii<localStorage.length;ii++){var k=localStorage.key(ii); if(CheckoutRecords.isEntryKey(k)) keys.push(k);}
      var dates = keys.map(function(k){ return k.replace(STORAGE_PREFIX, ''); }).sort().reverse();

      if(dates.length === 0){
        stats.innerHTML = '';
        stats.style.display = 'none';
        list.innerHTML = '<p class="empty-state">Nenhum dia fechado ainda. Preencha o checkout na aba "Novo checkout" para começar seu histórico.</p>';
        return;
      }
      stats.style.display = 'flex';

      var entries = [];
      for(var i=0;i<dates.length;i++){
        var e = await loadEntry(dates[i]);
        if(e && typeof e === 'object' && !Array.isArray(e)){
          if(!e.date) e.date = dates[i]; // só em memória, para exibir checkouts antigos sem o campo
          entries.push(e);
        }
      }

      var ratings = [];
      var plannedSum = 0, actualSum = 0;
      for(var j=0;j<entries.length;j++){
        var rNum = Number(entries[j].dayRating);
        if(!isNaN(rNum) && entries[j].dayRating !== '') ratings.push(rNum);
        plannedSum += Number(entries[j].hoursPlanned) || 0;
        actualSum += Number(entries[j].hoursActual) || 0;
      }
      var avgRating = ratings.length ? (ratings.reduce(function(a,b){return a+b;},0) / ratings.length).toFixed(1) : '—';

      stats.innerHTML =
        '<div class="stat"><span class="stat-value">' + entries.length + '</span><span class="stat-label">DIAS FECHADOS</span></div>' +
        '<div class="stat"><span class="stat-value">' + avgRating + '</span><span class="stat-label">NOTA MÉDIA</span></div>' +
        '<div class="stat"><span class="stat-value">' + actualSum.toFixed(1) + 'h / ' + plannedSum.toFixed(1) + 'h</span><span class="stat-label">REALIZADO / PLANEJADO</span></div>';

      list.innerHTML = '';
      entries.forEach(function(entry){
        var card = document.createElement('div');
        card.className = 'card history-item';
        card.dataset.date = entry.date;
        var ratingBadge = (entry.dayRating !== '' && entry.dayRating !== null && entry.dayRating !== undefined)
          ? '<span class="badge">Nota ' + escapeHtml(entry.dayRating) + '</span>' : '';
        card.innerHTML =
          '<div class="history-head"><strong>' + fmtDateBR(entry.date) + '</strong>' + ratingBadge + '</div>' +
          '<div class="history-body" hidden></div>';
        card.querySelector('.history-head').addEventListener('click', function(){
          var body = this.parentElement.querySelector('.history-body');
          if(body.hidden){
            body.innerHTML = buildHistoryDetail(entry);
            body.hidden = false;
          } else {
            body.hidden = true;
          }
        });
        list.appendChild(card);
      });
    }catch(err){
      list.innerHTML = '<p class="empty-state">Não foi possível carregar o histórico agora.</p>';
    }
  }

  function buildHistoryDetail(e){
    var out = '';
    out += '<p><strong>Horas:</strong> ' + escapeHtml(e.hoursActual || '—') + 'h realizadas de ' + escapeHtml(e.hoursPlanned || '—') + 'h planejadas</p>';
    var projLines = '';
    (e.projects || []).forEach(function(p){
      if(p.name || p.hours || p.progress){
        projLines += '<li><strong>' + escapeHtml(p.name || '—') + '</strong> (' + escapeHtml(p.hours || '0') + 'h): ' + escapeHtml(p.progress || '') + '</li>';
      }
    });
    if(projLines) out += '<ul class="proj-list">' + projLines + '</ul>';
    if(e.delivered) out += '<p><strong>Entregue:</strong> ' + escapeHtml(e.delivered) + '</p>';
    if(e.avoidedAny === 'nao') out += '<p class="good-line">Não evitei nada 🎉</p>';
    else if(e.avoidedTask) out += '<p><strong>Tarefa evitada:</strong> ' + escapeHtml(e.avoidedTask) + ' — ' + (e.avoidedStarted === 'sim' ? 'iniciada' : 'não iniciada') + '</p>';
    if((e.distractions || []).indexOf('nada') !== -1) out += '<p class="good-line">Nada me atrapalhou :D</p>';
    var hist = CheckoutRecords.normalize({date: e.date, raw: e});
    var well = [];
    if(hist.anxiety !== null) well.push('ansiedade: ' + CheckoutRecords.label('anxiety', String(hist.anxiety)).toLowerCase());
    if(hist.regulated) well.push('me autorreguei: ' + CheckoutRecords.label('regulated', hist.regulated).toLowerCase() +
      (hist.regulationActions.length ? ' (' + hist.regulationActions.map(function(v){ return v === 'outro' && hist.regulationOther ? hist.regulationOther : CheckoutRecords.label('regulationActions', v); }).join(', ').toLowerCase() + ')' : ''));
    if(well.length) out += '<p><strong>Bem-estar:</strong> ' + escapeHtml(well.join(' · ')) + '</p>';
    if(hist.sleepHours !== null || hist.sleepQuality !== null){
      out += '<p><strong>Sono:</strong> ' + escapeHtml([hist.sleepHours !== null ? String(hist.sleepHours).replace('.', ',') + 'h' : '', hist.sleepQuality !== null ? CheckoutRecords.label('sleepQuality', String(hist.sleepQuality)).toLowerCase() : ''].filter(Boolean).join(' · ')) + '</p>';
    }
    if(e.stalledProject === 'sim' && e.stalledName) out += '<p><strong>Projeto parado:</strong> ' + escapeHtml(e.stalledName) + ' (' + escapeHtml(e.stalledDays || '?') + ' dias)</p>';
    if(e.tomorrowPriority) out += '<p><strong>Prioridade seguinte:</strong> ' + escapeHtml(e.tomorrowPriority) + '</p>';
    if(e.smallWin) out += '<p><strong>Pequena vitória:</strong> ' + escapeHtml(e.smallWin) + '</p>';
    if(e.goodThing) out += '<p><strong>Algo bom além do trabalho:</strong> ' + escapeHtml(e.goodThing) + '</p>';
    if(e.improvement) out += '<p><strong>Melhoria:</strong> ' + escapeHtml(e.improvement) + '</p>';
    return out;
  }


  // Exporta arquivos de forma compatível com Android/PWA e desktop.
  // No celular, abre a folha de compartilhamento para salvar em Arquivos ou Drive.
  // O mecanismo de compartilhar/baixar fica em records.js para ser reutilizado
  // também pela exportação Excel; o comportamento é o mesmo de antes.
  async function exportJsonFile(data, filename){
    var json=JSON.stringify(data,null,2);
    var file=new File([json],filename,{type:'application/json'});
    return CheckoutRecords.shareOrDownload(file, filename);
  }

  document.addEventListener('click',async function(e){
    if(e.target&&e.target.id==='export-json'){
      var dados=[];
      for(var i=0;i<localStorage.length;i++){
        var k=localStorage.key(i);
        if(CheckoutRecords.isEntryKey(k)){
          try{dados.push(JSON.parse(localStorage.getItem(k)));}catch(err){}
        }
      }
      var result=await exportJsonFile(dados,'historico-checkout-luiza-'+todayStr()+'.json');
      var status=document.getElementById('backup-status');
      if(result==='shared') status.textContent='Escolha Arquivos, Drive ou outro local para guardar o histórico.';
      else if(result==='downloaded') status.textContent='Histórico exportado para os downloads do aparelho.';
      else status.textContent='Exportação cancelada.';
    }
  });


  // ---------- project catalog, backup and autosave ----------
  var PROJECTS_KEY = 'checkout:projects';
  var BACKUP_LAST_KEY = 'checkout-backup-last';   // fora do prefixo "checkout:": não entra no backup
  var DRAFT_KEY = 'checkout:draft:';
  function getProjectCatalog(){
    try{return JSON.parse(localStorage.getItem(PROJECTS_KEY) || '[]');}catch(e){return [];}
  }
  function saveProjectCatalog(projects){
    var names=[];
    (projects||[]).forEach(function(p){
      var name=(p.name||'').trim();
      if(name && names.indexOf(name)===-1) names.push(name);
    });
    localStorage.setItem(PROJECTS_KEY, JSON.stringify(names));
    renderProjectSuggestions();
  }
  // Sugestões do checkout: projetos cadastrados (não arquivados) + nomes antigos ainda sem projeto.
  function renderProjectSuggestions(){
    var dl=document.getElementById('project-suggestions');
    if(!dl) return;
    var names=[], seen={};
    function add(n){ var k=(n||'').replace(/\s+/g,' ').trim().toLocaleLowerCase('pt-BR'); if(k && !seen[k]){ seen[k]=true; names.push(n); } }
    if(window.ProjectManager){
      ProjectManager.getSuggestionNames().forEach(add);
      getProjectCatalog().forEach(function(n){ var r=ProjectManager.resolveName(n); if(!r) add(n); });
    } else {
      getProjectCatalog().forEach(add);
    }
    dl.innerHTML='';
    names.forEach(function(name){var op=document.createElement('option');op.value=name;dl.appendChild(op);});
  }
  function updateCatalogFromEntry(data){
    var old=getProjectCatalog().map(function(n){return {name:n};});
    saveProjectCatalog(old.concat(data.projects||[]));
  }
  var originalSaveEntry=saveEntry;
  saveEntry=async function(){
    var data=collectForm();
    try{ updateCatalogFromEntry(data); }catch(e){}
    var ok=await originalSaveEntry();
    if(!ok) return false;                       // falhou: o rascunho continua guardado
    renderBackupInfo();
    try{ localStorage.removeItem(DRAFT_KEY + data.date); }catch(e){}
    // Projetos novos digitados no checkout viram projetos na aba Projetos.
    if(window.ProjectManager){ try{ ProjectManager.sync(); }catch(e){} renderProjectSuggestions(); }
    return true;
  };
  document.getElementById('save-btn').removeEventListener('click', originalSaveEntry);
  document.getElementById('save-btn').addEventListener('click', saveEntry);

  var draftTimer;
  document.getElementById('view-form').addEventListener('input', function(){
    clearTimeout(draftTimer);
    draftTimer=setTimeout(function(){
      try{var d=collectForm(); localStorage.setItem(DRAFT_KEY+d.date,JSON.stringify(d));}catch(e){}
    },400);
  });

  // Backup versão 2: igual ao v1 (entries + projects, o catálogo legado de nomes)
  // e mais projectEntities, com projetos, tarefas, notas, marcos, decisões, bloqueios e revisões.
  function buildBackup(){
    var data={version:2,exportedAt:new Date().toISOString(),entries:[],projects:getProjectCatalog(),
      projectEntities: window.ProjectManager ? ProjectManager.exportEntities() : []};
    for(var i=0;i<localStorage.length;i++){
      var k=localStorage.key(i);
      if(CheckoutRecords.isEntryKey(k)){
        try{data.entries.push(JSON.parse(localStorage.getItem(k)));}catch(e){}
      }
    }
    return data;
  }
  document.getElementById('export-backup').addEventListener('click',async function(){
    var status=document.getElementById('backup-status');
    status.textContent='Preparando backup...';
    try{
      var result=await exportJsonFile(buildBackup(),'backup-checkout-luiza-'+todayStr()+'.json');
      if(result==='shared' || result==='downloaded'){ try{ localStorage.setItem(BACKUP_LAST_KEY, new Date().toISOString()); }catch(e){} renderBackupInfo(); }
      if(result==='shared') status.textContent='Escolha Arquivos, Drive ou outro local para guardar o backup.';
      else if(result==='downloaded') status.textContent='Backup salvo nos downloads do aparelho.';
      else status.textContent='Backup cancelado.';
    }catch(err){
      status.textContent='Não foi possível exportar o backup neste aparelho.';
    }
  });
  document.getElementById('import-backup').addEventListener('change',function(e){
    var file=e.target.files&&e.target.files[0]; if(!file) return;
    var reader=new FileReader();
    reader.onload=function(){
      try{
        var backup=JSON.parse(reader.result);
        if(!backup || !Array.isArray(backup.entries)) throw new Error('Formato inválido');
        var restored=0;
        backup.entries.forEach(function(entry){
          if(entry && typeof entry==='object' && CheckoutRecords.date.isValidISO(entry.date)){
            localStorage.setItem(STORAGE_PREFIX+entry.date,JSON.stringify(entry)); restored++;
          }
        });
        // Catálogo legado: soma os nomes do backup aos atuais (antes era substituído).
        if(Array.isArray(backup.projects)){
          var names=getProjectCatalog(), keys=names.map(function(n){return String(n).trim().toLocaleLowerCase('pt-BR');});
          backup.projects.forEach(function(n){ if(typeof n==='string' && n.trim() && keys.indexOf(n.trim().toLocaleLowerCase('pt-BR'))===-1){ names.push(n.trim()); keys.push(n.trim().toLocaleLowerCase('pt-BR')); } });
          localStorage.setItem(PROJECTS_KEY,JSON.stringify(names));
        }
        var projMsg='';
        if(window.ProjectManager){
          ProjectManager.reload();
          // Backups v1 não têm projectEntities: os projetos atuais ficam como estão.
          var res=ProjectManager.importEntities(Array.isArray(backup.projectEntities)?backup.projectEntities:[]);
          var created=ProjectManager.sync().created.length;
          var nProj=res.added+res.updated+created;
          if(nProj) projMsg=' e '+nProj+(nProj===1?' projeto':' projetos');
        }
        renderProjectSuggestions(); loadIntoForm(currentDate);
        document.getElementById('backup-status').textContent='Backup restaurado: '+restored+(restored===1?' checkout':' checkouts')+projMsg+'.';
      }catch(err){
        document.getElementById('backup-status').textContent = (err && err.code==='quota')
          ? 'Não há espaço suficiente no navegador para restaurar este backup.'
          : 'Não foi possível restaurar: o arquivo não é um backup válido do Checkout Diário.';
      }
      e.target.value='';
    };
    reader.readAsText(file);
  });
  document.getElementById('clear-all').addEventListener('click',function(){
    if(!confirm('Isso apagará todos os checkouts e projetos deste aparelho. Faça um backup antes. Continuar?')) return;
    var remove=[];
    for(var i=0;i<localStorage.length;i++){var k=localStorage.key(i);if(k&&k.indexOf('checkout:')===0)remove.push(k);}
    remove.forEach(function(k){localStorage.removeItem(k);});
    if(window.ProjectManager) ProjectManager.reload();
    renderHistory(); loadIntoForm(currentDate); renderProjectSuggestions();
  });
  renderProjectSuggestions();
  if(window.ProjectManager) ProjectManager.onChange(renderProjectSuggestions);

  // ---------- painel de Ajustes (backup e bloqueio) ----------
  // Fica fora da tela inicial; abre pelo botão "Ajustes" no topo. O botão voltar do
  // celular fecha o painel. Um ponto no botão lembra quando o backup está atrasado.
  var settingsPanel=document.getElementById('settings-panel');
  var settingsBtn=document.getElementById('open-settings');
  function renderBackupInfo(){
    var info=document.getElementById('backup-last'), dot=document.getElementById('settings-dot');
    if(!info || !dot) return;
    var hasData=false;
    for(var i=0;i<localStorage.length;i++){ if(CheckoutRecords.isEntryKey(localStorage.key(i))){ hasData=true; break; } }
    var last=null; try{ last=localStorage.getItem(BACKUP_LAST_KEY); }catch(e){}
    var lastDay=last && !isNaN(Date.parse(last)) ? CheckoutRecords.date.toISO(new Date(last)) : '';
    var days=lastDay ? CheckoutRecords.date.daysBetween(lastDay, todayStr()) : null;
    var stale=hasData && (!lastDay || days>=30);
    info.textContent = !hasData ? '' : lastDay
      ? 'Último backup neste aparelho: '+fmtDateBR(lastDay)+(days<=0?' (hoje)':' (há '+days+(days===1?' dia)':' dias)'))
      : 'Nenhum backup feito neste aparelho ainda.';
    info.classList.toggle('is-stale', stale);
    dot.hidden=!stale;
    settingsBtn.setAttribute('aria-label','Ajustes: backup e bloqueio do app'+(stale?' (backup pendente)':''));
  }
  function openSettings(){
    if(!settingsPanel || settingsPanel.open) return;
    renderBackupInfo();
    if(typeof settingsPanel.showModal==='function') settingsPanel.showModal(); else settingsPanel.setAttribute('open','');
    try{ history.pushState(Object.assign({}, history.state||{}, {settings:true}), '', location.href); }catch(e){}
  }
  function closeSettings(){
    if(!settingsPanel || !settingsPanel.open) return;
    if(typeof settingsPanel.close==='function') settingsPanel.close(); else { settingsPanel.removeAttribute('open'); settingsPanel.dispatchEvent(new Event('close')); }
  }
  if(settingsPanel && settingsBtn){
    settingsBtn.addEventListener('click', openSettings);
    document.getElementById('close-settings').addEventListener('click', closeSettings);
    // toque fora do painel (no fundo escurecido) fecha
    settingsPanel.addEventListener('click', function(e){
      if(e.target!==settingsPanel) return;
      var r=settingsPanel.getBoundingClientRect();
      if(e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom) closeSettings();
    });
    settingsPanel.addEventListener('close', function(){
      if(history.state && history.state.settings){ try{ history.back(); }catch(e){} }
      if(!document.documentElement.classList.contains('is-locked')) settingsBtn.focus();
    });
    window.addEventListener('popstate', function(){
      if(settingsPanel.open && !(history.state && history.state.settings)) closeSettings();
    });
    renderBackupInfo();
  }

  // ---------- pontos de integração usados pela aba Projetos ----------
  function showTab(tab){
    var btn=document.querySelector('.tab-btn[data-tab="'+tab+'"]');
    if(btn && !btn.classList.contains('active')) btn.click();
  }
  // Abre o registro de um dia no Histórico (sem duplicar dados: usa o próprio card).
  async function openHistoryEntry(date){
    showTab('history');
    await renderHistory();
    var card=document.querySelector('#history-list .history-item[data-date="'+date+'"]');
    if(!card) return false;
    var body=card.querySelector('.history-body');
    if(body.hidden) card.querySelector('.history-head').click();
    card.classList.add('flash');
    card.scrollIntoView({behavior:'smooth', block:'start'});
    setTimeout(function(){ card.classList.remove('flash'); }, 1800);
    return true;
  }
  // Leva um texto para "Prioridade absoluta de amanhã" no formulário aberto, sem salvar.
  // Se o campo já tiver texto, acrescenta numa nova linha. O rascunho automático guarda a mudança.
  function fillTomorrowPriority(value){
    showTab('form');
    var field=document.getElementById('tomorrow-priority');
    var cur=field.value.trim();
    if(cur.split('\n').map(function(l){return l.trim();}).indexOf(value.trim())===-1){
      field.value = cur ? cur + '\n' + value : value;
    }
    field.dispatchEvent(new Event('input', {bubbles:true}));
    field.scrollIntoView({behavior:'smooth', block:'center'});
    field.classList.add('flash');
    setTimeout(function(){ field.classList.remove('flash'); }, 1800);
    return {date: currentDate, saved: entryExists};
  }
  window.CheckoutApp = {showTab: showTab, openHistoryEntry: openHistoryEntry, fillTomorrowPriority: fillTomorrowPriority, refreshSuggestions: renderProjectSuggestions};

  // ---------- installable PWA ----------
  if('serviceWorker' in navigator){
    window.addEventListener('load',function(){navigator.serviceWorker.register('./service-worker.js').catch(function(){});});
    // Quando uma versão nova do app assume, oferece recarregar (sem perder o que está sendo digitado).
    if(navigator.serviceWorker.controller){
      navigator.serviceWorker.addEventListener('controllerchange', function(){
        if(document.querySelector('.update-banner')) return;
        var bar=document.createElement('div'); bar.className='install-banner update-banner';
        bar.innerHTML='<span>Nova versão do app disponível.</span><button type="button">Atualizar</button>';
        bar.querySelector('button').onclick=function(){ location.reload(); };
        document.body.appendChild(bar);
      });
    }
  }
  var deferredPrompt;
  window.addEventListener('beforeinstallprompt',function(e){
    e.preventDefault(); deferredPrompt=e;
    var bar=document.createElement('div');bar.className='install-banner';bar.innerHTML='<span>Instalar como aplicativo neste aparelho</span><button type="button">Instalar</button>';
    bar.querySelector('button').onclick=function(){deferredPrompt.prompt();bar.remove();};document.body.appendChild(bar);
  });

  // ---------- init ----------
  document.getElementById('entry-date').value = currentDate;
  updateHeroDate(currentDate);
  loadIntoForm(currentDate);
})();