/*
 * Bloqueio do app com a biometria do celular (digital, rosto ou o PIN do aparelho).
 *
 * Como funciona:
 *  - Ao ativar, o app cria uma passkey neste aparelho (WebAuthn). Para desbloquear,
 *    o próprio celular confere a biometria; o app nunca vê a digital nem o rosto.
 *  - Um código de acesso serve de alternativa (biometria falhou, passkey apagada,
 *    navegador sem biometria). Só um hash do código é guardado (PBKDF2-SHA256).
 *  - O app bloqueia ao abrir e depois de um tempo em segundo plano. Bloquear não
 *    recarrega a página: o que estiver sendo digitado continua lá.
 *  - A configuração fica em "checkout-lock" (fora do prefixo "checkout:"), então não
 *    vai para backups e não é apagada por "Apagar todos os dados".
 *
 * Limite: é uma trava de acesso, não criptografia. Protege contra quem pega o
 * celular desbloqueado; os dados no navegador continuam sem criptografia.
 */
(function(){
  'use strict';
  var KEY = 'checkout-lock';
  var html = document.documentElement;
  var screen = document.getElementById('lock-screen');
  var settings = document.getElementById('lock-settings');
  if(!screen) return;

  var TIMEOUTS = [[0, 'imediatamente'], [1, 'após 1 minuto'], [5, 'após 5 minutos'], [15, 'após 15 minutos']];
  var PBKDF2_ITER = 210000;
  var state = {hiddenAt: null, setupOpen: false, changeCode: false, bioAvailable: false, busy: false};

  // ---------- configuração ----------
  function load(){
    try{ var c = JSON.parse(localStorage.getItem(KEY) || 'null'); return c && typeof c === 'object' && c.enabled ? c : null; }catch(e){ return null; }
  }
  function save(cfg){
    try{ localStorage.setItem(KEY, JSON.stringify(cfg)); return true; }catch(e){ return false; }
  }
  function remove(){ try{ localStorage.removeItem(KEY); }catch(e){} }

  // ---------- utilitários ----------
  function b64u(buf){
    var s = '', b = new Uint8Array(buf);
    for(var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function fromB64u(str){
    var s = atob(str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4));
    var b = new Uint8Array(s.length);
    for(var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
    return b;
  }
  function hex(buf){ return Array.prototype.map.call(new Uint8Array(buf), function(x){ return (x + 256).toString(16).slice(1); }).join(''); }
  function rand(n){ var b = new Uint8Array(n); crypto.getRandomValues(b); return b; }
  async function hashCode(code, saltHex, iter){
    var salt = saltHex ? new Uint8Array(saltHex.match(/../g).map(function(h){ return parseInt(h, 16); })) : rand(16);
    var key = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveBits']);
    var bits = await crypto.subtle.deriveBits({name: 'PBKDF2', hash: 'SHA-256', salt: salt, iterations: iter || PBKDF2_ITER}, key, 256);
    return {salt: hex(salt), hash: hex(bits), iter: iter || PBKDF2_ITER};
  }
  function sameHex(a, b){ if(a.length !== b.length) return false; var d = 0; for(var i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }
  function timeoutLabel(min){ for(var i = 0; i < TIMEOUTS.length; i++) if(TIMEOUTS[i][0] === min) return TIMEOUTS[i][1]; return 'após ' + min + ' minutos'; }

  async function checkBio(){
    try{
      state.bioAvailable = !!(window.PublicKeyCredential && navigator.credentials &&
        await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
    }catch(e){ state.bioAvailable = false; }
    return state.bioAvailable;
  }

  // ---------- WebAuthn ----------
  async function registerBio(){
    var cred = await navigator.credentials.create({publicKey: {
      challenge: rand(32),
      rp: {name: 'Checkout Diário'},
      user: {id: rand(16), name: 'checkout-diario', displayName: 'Checkout Diário'},
      pubKeyCredParams: [{type: 'public-key', alg: -7}, {type: 'public-key', alg: -257}],
      authenticatorSelection: {authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred'},
      timeout: 60000, attestation: 'none'
    }});
    if(!cred) throw new Error('sem credencial');
    return b64u(cred.rawId);
  }
  async function verifyBio(credId){
    var a = await navigator.credentials.get({publicKey: {
      challenge: rand(32),
      allowCredentials: [{type: 'public-key', id: fromB64u(credId), transports: ['internal']}],
      userVerification: 'required', timeout: 60000
    }});
    if(!a || b64u(a.rawId) !== credId) throw new Error('credencial diferente');
    var flags = new Uint8Array(a.response.authenticatorData)[32];
    if(!(flags & 0x04)) throw new Error('biometria não confirmada');   // bit UV: o aparelho verificou a pessoa
    return true;
  }
  function bioError(e){
    var n = e && e.name;
    if(n === 'NotAllowedError' || n === 'AbortError') return 'A biometria foi cancelada ou não foi reconhecida. Tente de novo ou use o código de acesso.';
    if(n === 'InvalidStateError') return 'Este aparelho já tem um cadastro para o app. Tente de novo.';
    if(n === 'SecurityError') return 'A biometria só funciona com o app aberto pelo endereço seguro (https).';
    return 'Não foi possível usar a biometria agora. Use o código de acesso.';
  }

  // ---------- tela de bloqueio ----------
  var el = {
    bio: document.getElementById('lock-bio'),
    showCode: document.getElementById('lock-show-code'),
    form: document.getElementById('lock-code-form'),
    code: document.getElementById('lock-code'),
    msg: document.getElementById('lock-msg'),
    text: document.getElementById('lock-text')
  };
  function setMsg(t){ el.msg.textContent = t || ''; }
  function isLocked(){ return html.classList.contains('is-locked'); }
  function lock(){
    var cfg = load(); if(!cfg) return;
    // fecha painéis abertos (um <dialog> modal deixaria a tela de bloqueio inativa)
    Array.prototype.forEach.call(document.querySelectorAll('dialog[open]'), function(d){ if(d.close) d.close(); });
    html.classList.add('is-locked');
    if(document.activeElement && document.activeElement.blur) document.activeElement.blur();
    setMsg('');
    var bio = !!cfg.credId;
    el.bio.hidden = !bio;
    el.showCode.hidden = !bio;
    el.form.hidden = bio;
    el.code.value = '';
    el.text.textContent = bio ? 'Use a digital, o rosto ou o PIN do celular para abrir.' : 'Digite o código de acesso para abrir.';
  }
  function unlock(){
    html.classList.remove('is-locked');
    state.hiddenAt = null;
    var cfg = load();
    if(cfg && (cfg.failed || cfg.waitUntil)){ cfg.failed = 0; cfg.waitUntil = 0; save(cfg); }
    document.dispatchEvent(new CustomEvent('checkout:unlocked'));
  }
  el.bio.addEventListener('click', async function(){
    var cfg = load(); if(!cfg || !cfg.credId || state.busy) return;
    state.busy = true; el.bio.disabled = true; setMsg('');
    try{ await verifyBio(cfg.credId); unlock(); }
    catch(e){ setMsg(bioError(e)); el.showCode.hidden = false; }
    finally{ state.busy = false; el.bio.disabled = false; }
  });
  el.showCode.addEventListener('click', function(){ el.form.hidden = false; el.showCode.hidden = true; el.code.focus(); });
  el.form.addEventListener('submit', async function(e){
    e.preventDefault();
    var cfg = load(); if(!cfg || state.busy) return;
    var now = Date.now();
    if(cfg.waitUntil && now < cfg.waitUntil){ setMsg('Muitas tentativas. Aguarde ' + Math.ceil((cfg.waitUntil - now) / 1000) + ' segundos.'); return; }
    state.busy = true;
    try{
      var h = await hashCode(el.code.value, cfg.salt, cfg.iter);
      if(sameHex(h.hash, cfg.hash)){ el.code.value = ''; unlock(); return; }
      cfg.failed = (cfg.failed || 0) + 1;
      if(cfg.failed >= 5) cfg.waitUntil = now + Math.min(15 * 60000, 30000 * Math.pow(2, cfg.failed - 5));
      save(cfg);
      setMsg('Código incorreto.' + (cfg.failed >= 5 ? ' Aguarde um pouco antes de tentar de novo.' : ''));
      el.code.select();
    } finally { state.busy = false; }
  });

  // Rebloqueio: ao voltar para o app depois do tempo escolhido em segundo plano.
  function onHidden(t){
    var cfg = load(); if(!cfg || isLocked()) return;
    state.hiddenAt = t;
    if(!cfg.timeoutMin) lock();
  }
  function onVisible(t){
    var cfg = load(); if(!cfg || isLocked() || state.hiddenAt === null) return;
    if(t - state.hiddenAt >= (cfg.timeoutMin || 0) * 60000) lock();
    state.hiddenAt = null;
  }
  document.addEventListener('visibilitychange', function(){
    if(document.visibilityState === 'hidden') onHidden(Date.now()); else onVisible(Date.now());
  });

  // ---------- configurações (cartão "Seus dados") ----------
  function settingsHTML(){
    var cfg = load();
    if(!cfg){
      if(!state.setupOpen){
        return '<h3 class="lock-set-title">Bloqueio do app</h3><p class="hint-s">Desativado: o app abre direto. Ative para pedir a biometria do celular ao abrir.</p>' +
          '<button type="button" class="btn-add" data-lock="setup">Ativar bloqueio</button>';
      }
      return '<h3 class="lock-set-title">Ativar bloqueio</h3>' +
        '<form data-lock-form="setup" novalidate>' +
        (state.bioAvailable
          ? '<p class="hint-s">O app vai usar a digital, o rosto ou o PIN deste celular. Crie também um código de acesso, para quando a biometria falhar ou vocês trocarem de aparelho.</p>'
          : '<p class="hint-s">Este navegador não oferece biometria para sites. O app vai pedir o código de acesso ao abrir.</p>') +
        '<label class="fl">Código de acesso (mínimo 6 caracteres)<input type="password" name="code" autocomplete="new-password" minlength="6"></label>' +
        '<label class="fl">Repita o código<input type="password" name="code2" autocomplete="new-password" minlength="6"></label>' +
        '<label class="fl">Bloquear de novo<select name="timeout">' + TIMEOUTS.map(function(t){ return '<option value="' + t[0] + '"' + (t[0] === 1 ? ' selected' : '') + '>' + t[1] + ' fora do app</option>'; }).join('') + '</select></label>' +
        '<p class="hint-s"><b>Guardem o código em lugar seguro.</b> Sem a biometria e sem o código, não há como abrir o app neste aparelho.</p>' +
        '<div class="form-actions"><button type="submit" class="btn-primary">' + (state.bioAvailable ? 'Ativar com biometria' : 'Ativar com código') + '</button>' +
        '<button type="button" class="btn-add" data-lock="cancel">Cancelar</button></div>' +
        '<p class="lock-set-msg" role="alert"></p></form>';
    }
    var h = '<h3 class="lock-set-title">Bloqueio do app <span class="st-pill st-done">Ativado</span></h3>' +
      '<p class="hint-s">' + (cfg.credId ? 'Pede a biometria do celular' : 'Pede o código de acesso') + ' ao abrir e ' + timeoutLabel(cfg.timeoutMin) + ' fora do app.</p>' +
      '<label class="fl lock-timeout">Bloquear de novo<select data-lock-change="timeout">' + TIMEOUTS.map(function(t){ return '<option value="' + t[0] + '"' + (t[0] === cfg.timeoutMin ? ' selected' : '') + '>' + t[1] + ' fora do app</option>'; }).join('') + '</select></label>' +
      '<div class="backup-actions"><button type="button" class="btn-add" data-lock="now">Bloquear agora</button>' +
      (state.bioAvailable ? '<button type="button" class="btn-add" data-lock="rebio">' + (cfg.credId ? 'Cadastrar biometria de novo' : 'Usar biometria') + '</button>' : '') +
      '<button type="button" class="btn-add" data-lock="change">Trocar código</button>' +
      '<button type="button" class="btn-danger" data-lock="disable">Desativar bloqueio</button></div>';
    if(state.changeCode){
      h += '<form data-lock-form="change" novalidate><label class="fl">Novo código (mínimo 6 caracteres)<input type="password" name="code" autocomplete="new-password"></label>' +
        '<label class="fl">Repita o código<input type="password" name="code2" autocomplete="new-password"></label>' +
        '<div class="form-actions"><button type="submit" class="btn-primary">Salvar código</button><button type="button" class="btn-add" data-lock="cancel-change">Cancelar</button></div></form>';
    }
    return h + '<p class="lock-set-msg" role="status"></p>';
  }
  function renderSettings(msg){
    if(!settings) return;
    settings.innerHTML = settingsHTML();
    if(msg) setSettingsMsg(msg);
  }
  function setSettingsMsg(t, isErr){
    var m = settings.querySelectorAll('.lock-set-msg'); m = m[m.length - 1];
    if(m){ m.textContent = t; m.classList.toggle('is-error', !!isErr); }
  }
  function readCodes(form){
    var c = form.elements.code.value, c2 = form.elements.code2.value;
    if(c.length < 6) return {error: 'O código precisa ter pelo menos 6 caracteres.'};
    if(c !== c2) return {error: 'Os dois códigos não são iguais.'};
    return {code: c};
  }
  if(settings){
    settings.addEventListener('click', async function(e){
      var b = e.target.closest('[data-lock]'); if(!b) return;
      var act = b.dataset.lock, cfg = load();
      if(act === 'setup'){ await checkBio(); state.setupOpen = true; renderSettings(); var f = settings.querySelector('input'); if(f) f.focus(); }
      else if(act === 'cancel'){ state.setupOpen = false; renderSettings(); }
      else if(act === 'now'){ lock(); }
      else if(act === 'change'){ state.changeCode = true; renderSettings(); settings.querySelector('[data-lock-form="change"] input').focus(); }
      else if(act === 'cancel-change'){ state.changeCode = false; renderSettings(); }
      else if(act === 'disable'){
        if(b.dataset.armed !== '1'){ b.dataset.armed = '1'; b.textContent = 'Toque de novo para desativar'; b.classList.add('is-armed'); setTimeout(function(){ if(b.isConnected){ b.dataset.armed = ''; b.textContent = 'Desativar bloqueio'; b.classList.remove('is-armed'); } }, 4000); return; }
        remove(); state.changeCode = false; renderSettings('Bloqueio desativado.');
      }
      else if(act === 'rebio' && cfg){
        try{ cfg.credId = await registerBio(); save(cfg); renderSettings('Biometria cadastrada.'); }
        catch(err){ setSettingsMsg(bioError(err), true); }
      }
    });
    settings.addEventListener('change', function(e){
      if(e.target.dataset.lockChange === 'timeout'){
        var cfg = load(); if(!cfg) return;
        cfg.timeoutMin = Number(e.target.value); save(cfg); renderSettings('Tempo de bloqueio atualizado.');
      }
    });
    settings.addEventListener('submit', async function(e){
      var form = e.target.closest('[data-lock-form]'); if(!form) return;
      e.preventDefault();
      var r = readCodes(form);
      if(r.error){ setSettingsMsg(r.error, true); return; }
      var btn = form.querySelector('button[type="submit"]'); btn.disabled = true;
      try{
        if(form.dataset.lockForm === 'setup'){
          var credId = '';
          if(state.bioAvailable){
            try{ credId = await registerBio(); }
            catch(err){ setSettingsMsg(bioError(err) + ' O bloqueio não foi ativado.', true); return; }
          }
          var h = await hashCode(r.code);
          var ok = save({enabled: true, v: 1, credId: credId, salt: h.salt, hash: h.hash, iter: h.iter,
            timeoutMin: Number(form.elements.timeout.value), createdAt: new Date().toISOString()});
          if(!ok){ setSettingsMsg('Não foi possível salvar a configuração neste aparelho.', true); return; }
          state.setupOpen = false;
          renderSettings(credId ? 'Bloqueio ativado. Na próxima abertura o app vai pedir a biometria.' : 'Bloqueio ativado. Na próxima abertura o app vai pedir o código.');
        } else {
          var cfg = load(); if(!cfg) return;
          var h2 = await hashCode(r.code);
          cfg.salt = h2.salt; cfg.hash = h2.hash; cfg.iter = h2.iter; save(cfg);
          state.changeCode = false; renderSettings('Código de acesso trocado.');
        }
      } finally { if(btn.isConnected) btn.disabled = false; }
    });
  }

  // ---------- início ----------
  checkBio().then(function(){ renderSettings(); });
  if(load()) lock(); else html.classList.remove('is-locked');

  window.CheckoutLock = {lock: lock, isLocked: isLocked, isEnabled: function(){ return !!load(); },
    _onHidden: onHidden, _onVisible: onVisible};
})();
