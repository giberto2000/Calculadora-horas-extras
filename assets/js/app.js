/* ===== INFRAESTRUTURA ===== */
var CALTRAB_Storage = {
  _mem: {},
  get: function (k) {
    try { return localStorage.getItem(k); } catch (e) {}
    try { return sessionStorage.getItem(k); } catch (e) {}
    return this._mem[k] !== undefined ? this._mem[k] : null;
  },
  set: function (k, v) {
    try { localStorage.setItem(k, v); return; } catch (e) {}
    try { sessionStorage.setItem(k, v); return; } catch (e) {}
    this._mem[k] = v;
  }
};

/* O produto não envia telemetria: roda offline e não observa o uso.
   O objeto permanece como ponto de extensão inerte, para que as chamadas
   espalhadas pelo código continuem válidas sem condicional em cada uma. */
var CALTRAB_Track = { evento: function () {} };

function caltrabReady(fn) {
  if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', fn); }
  else { fn(); }
}

/* ===== CARTÃO DE PONTO MENSAL (interface) ===== */
window.caltrabCalc = (function () {
  'use strict';
  var SLUG = 'cartao-de-ponto-mensal';
  var CH_PERFIL = 'caltrab_cpm_perfil', CH_GRADE = 'caltrab_cpm_grade_', CH_INDICE = 'caltrab_cpm_chaves';
  var DIAS = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
  var DIAS_CURTOS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  var ORDEM_SEMANA = [1, 2, 3, 4, 5, 6, 0];
  var MARC = ['Entrada', 'Saída 1', 'Retorno 1', 'Saída 2', 'Retorno 2', 'Saída'];
  var MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  var MODELOS = { '44': [0, 480, 480, 480, 480, 480, 240], '42': [0, 504, 504, 504, 504, 504, 0], '40': [0, 480, 480, 480, 480, 480, 0], '36': [0, 432, 432, 432, 432, 432, 0] };
  var SVG_LUA = '<svg class="caltrab-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
  var SVG_SOL = '<svg class="caltrab-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
  var SVG_COPIAR = '<svg class="caltrab-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
  var TRAT_FOLGA = { dobra: 'pagamento do dia em dobro', he: 'horas extras', ambos: 'dia em dobro e horas extras' };
  var RISCO = { alto: 'Risco alto', medio: 'Risco médio', baixo: 'Risco baixo' };

  var periodo = [];      // datas do período (12h)
  var feriadosMapa = {}; // 'AAAA-MM-DD' -> nome
  var ultimo = null;
  var acaoPendente = null;
  var gravarTimer = null;

  /* ---------- utilitários ---------- */
  function $(id) { return document.getElementById(id); }
  function dois(n) { return (n < 10 ? '0' : '') + n; }
  function fmtData(d) { return dois(d.getDate()) + '/' + dois(d.getMonth() + 1) + '/' + d.getFullYear(); }
  function fmtDM(d) { return dois(d.getDate()) + '/' + dois(d.getMonth() + 1); }
  function chaveData(d) { return d.getFullYear() + '-' + dois(d.getMonth() + 1) + '-' + dois(d.getDate()); }
  function fmtDec(min) { return (min / 60).toFixed(2).replace('.', ','); }
  function fmtR(v) { return 'R$ ' + v.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
  function fmtFator(f) { var s = f.toFixed(4).replace(/0+$/, ''); if (/\.\d$/.test(s)) s += '0'; if (/\.$/.test(s)) s += '00'; return s.replace('.', ','); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function F(min) { return MOTOR.fmt(min); }
  function F0(min) { return min ? MOTOR.fmt(min) : '—'; }
  function mostrarErro(id, msg) { var el = $(id); if (el) el.textContent = msg; }
  function limparErro(id) { var el = $(id); if (el) el.textContent = ''; }
  function status(id, msg) { var el = $(id); if (!el) return; el.textContent = msg || ''; el.classList.toggle('result-oculto', !msg); }
  /* Próximo campo de horário da mesma grade, na ordem em que aparecem. */
  function proximaHora(campo) {
    /* Só dentro da grade de dias e da linha de preenchimento em lote: nos
       campos de configuração o salto levaria o cursor para longe. */
    var grade = campo.closest ? campo.closest('.ponto-grade, .lote-linha') : null;
    if (!grade) { return; }
    var campos = grade.querySelectorAll('input.caltrab-hora');
    for (var i = 0; i < campos.length - 1; i++) {
      if (campos[i] === campo) {
        var seguinte = campos[i + 1];
        if (seguinte.disabled || seguinte.readOnly) { return; }
        seguinte.focus();
        if (seguinte.select) { seguinte.select(); }
        return;
      }
    }
  }

  function formatarHora(valor) { var d = String(valor).replace(/\D/g, '').slice(0, 4); return d.length > 2 ? d.slice(0, 2) + ':' + d.slice(2) : d; }
  function lerMoeda(txt) {
    var s = String(txt || '').trim().replace(/[^\d,.]/g, '');
    if (!s) return null;
    if (s.indexOf(',') > -1) s = s.replace(/\./g, '').replace(',', '.');
    else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
    var v = parseFloat(s);
    return isNaN(v) ? NaN : v;
  }
  function erroCampo(idCampo, idErro, msg) { var el = $(idCampo); if (el) el.classList.add('calc-input-erro'); mostrarErro(idErro, msg); }
  function hoje() { var a = new Date(); return new Date(a.getFullYear(), a.getMonth(), a.getDate(), 12, 0, 0); }

  /* ---------- montagem dos controles ---------- */
  function montarFechamento() {
    var h = '<option value="1" selected>Mês civil (do dia 1º ao último dia)</option>';
    for (var d = 2; d <= 28; d++) h += '<option value="' + d + '">Do dia ' + d + ' do mês anterior ao dia ' + (d - 1) + ' da competência</option>';
    $('js-fechamento').innerHTML = h;
  }
  function montarJornada() {
    var h = '';
    ORDEM_SEMANA.forEach(function (w) {
      h += '<tr><td>' + DIAS[w] + '</td>' +
        '<td><input type="text" id="js-jornada-' + w + '" class="calc-input caltrab-hora" inputmode="numeric" maxlength="5" placeholder="00:00" autocomplete="off" aria-label="Jornada de ' + DIAS[w] + '"></td>' +
        '<td><input type="text" id="js-contrato-e-' + w + '" class="calc-input caltrab-hora" inputmode="numeric" maxlength="5" placeholder="hh:mm" autocomplete="off" aria-label="Entrada contratual de ' + DIAS[w] + '"></td>' +
        '<td><input type="text" id="js-contrato-x-' + w + '" class="calc-input caltrab-hora" inputmode="numeric" maxlength="5" placeholder="hh:mm" autocomplete="off" aria-label="Saída contratual de ' + DIAS[w] + '"></td></tr>';
    });
    $('js-jornada-corpo').innerHTML = h;
  }
  function montarLote() {
    var h = '';
    ORDEM_SEMANA.forEach(function (w) {
      h += '<label class="ponto-folga" for="js-lote-folga-' + w + '"><input type="checkbox" id="js-lote-folga-' + w + '" class="calc-check"' + (w === 0 || w === 6 ? ' checked' : '') + '><span>' + DIAS_CURTOS[w] + '</span></label>';
    });
    $('js-lote-folgas').innerHTML = h;
    var p = ['08:00', '12:00', '13:00', '', '', '17:00'], hh = '';
    MARC.forEach(function (n, k) {
      hh += '<div><label class="ponto-rotulo-lote" for="js-lote-m' + k + '">' + n + '</label><input type="text" id="js-lote-m' + k + '" class="calc-input caltrab-hora" inputmode="numeric" maxlength="5" placeholder="hh:mm" autocomplete="off" value="' + p[k] + '"></div>';
    });
    $('js-lote-horario').innerHTML = hh;
  }
  function opcoesAdicional(sel) {
    var h = '';
    for (var a = 50; a <= 100; a += 5) h += '<option value="' + a + '"' + (a === sel ? ' selected' : '') + '>' + a + '%</option>';
    return h;
  }
  function montarFaixas(lista) {
    var base = $('js-faixa-base').value, unid = base === 'mes' ? 'no período' : 'no dia';
    var h = '';
    lista.forEach(function (f, i) {
      var ultima = i === lista.length - 1;
      h += '<div class="faixa-linha"><span class="faixa-nome">Faixa ' + (i + 1) + '</span>';
      if (ultima) h += '<span class="faixa-texto">' + (lista.length > 1 ? 'demais horas extras ' + unid : 'todas as horas extras') + '</span>';
      else h += '<label class="faixa-texto" for="js-faixa-ate-' + i + '">até</label><input type="text" id="js-faixa-ate-' + i + '" class="calc-input caltrab-hora config-curto" inputmode="numeric" maxlength="6" value="' + esc(f.ate || '') + '" placeholder="02:00" autocomplete="off"><span class="faixa-texto">de extras ' + unid + ' (acumulado)</span>';
      h += '<label class="faixa-texto" for="js-faixa-ad-' + i + '">adicional</label><select id="js-faixa-ad-' + i + '" class="calc-select config-curto">' + opcoesAdicional(f.ad) + '</select></div>';
    });
    $('js-faixas').innerHTML = h;
  }
  function faixasDaTela() {
    var out = [], i = 0;
    while ($('js-faixa-ad-' + i)) { var ate = $('js-faixa-ate-' + i); out.push({ ate: ate ? ate.value : '', ad: +$('js-faixa-ad-' + i).value }); i++; }
    return out;
  }

  /* ---------- perfil (configurações) ---------- */
  var CAMPOS_PERFIL = ['js-fechamento', 'js-inicio-semana', 'js-criterio', 'js-limite-legal', 'js-semanal-folha', 'js-limite-semanal', 'js-intervalo-max', 'js-intervalo-max-valor', 'js-s118',
    'js-tolerancia', 'js-trabalhador', 'js-reducao', 'js-prorrogacao', 'js-prorrog-pct', 'js-prorrog-entrada', 'js-remuneracao', 'js-divisor', 'js-divisor-valor', 'js-adicional-noturno', 'js-adicional-intervalo',
    'js-faixa-base', 'js-trabalho-folga', 'js-adicional-folga', 'js-regra35', 'js-regra35-dobra', 'js-fer-paixao', 'js-fer-corpus', 'js-fer-carnaval', 'js-fer-estadual', 'js-fer-municipais',
    'js-aud-mulher', 'js-aud-compensacao'];
  function lerPerfil() {
    var p = { versao: 1, campos: {}, jornada: {}, faixas: faixasDaTela() };
    CAMPOS_PERFIL.forEach(function (id) { var el = $(id); if (el) p.campos[id] = el.type === 'checkbox' ? (el.checked ? '1' : '0') : el.value; });
    for (var w = 0; w < 7; w++) p.jornada[w] = [$('js-jornada-' + w).value, $('js-contrato-e-' + w).value, $('js-contrato-x-' + w).value];
    return p;
  }
  function aplicarPerfil(p) {
    if (!p || !p.campos) return false;
    CAMPOS_PERFIL.forEach(function (id) {
      var el = $(id), v = p.campos[id];
      if (!el || v === undefined) return;
      if (el.type === 'checkbox') el.checked = v === '1'; else el.value = v;
    });
    if (p.jornada) for (var w = 0; w < 7; w++) if (p.jornada[w]) { $('js-jornada-' + w).value = p.jornada[w][0] || ''; $('js-contrato-e-' + w).value = p.jornada[w][1] || ''; $('js-contrato-x-' + w).value = p.jornada[w][2] || ''; }
    montarFaixas(p.faixas && p.faixas.length ? p.faixas : [{ ate: '', ad: 50 }]);
    atualizarVisibilidade();
    return true;
  }
  function registrarChave(k) {
    var idx = [];
    try { idx = JSON.parse(CALTRAB_Storage.get(CH_INDICE) || '[]'); } catch (e) { idx = []; }
    if (idx.indexOf(k) < 0) { idx.push(k); CALTRAB_Storage.set(CH_INDICE, JSON.stringify(idx)); }
  }
  function gravarPerfil() { CALTRAB_Storage.set(CH_PERFIL, JSON.stringify(lerPerfil())); registrarChave(CH_PERFIL); }
  function chaveGrade() { return periodo.length ? CH_GRADE + chaveData(periodo[0]) + '_' + chaveData(periodo[periodo.length - 1]) : null; }
  function gravarGrade() {
    var k = chaveGrade(); if (!k) return;
    var dados = {};
    periodo.forEach(function (d, i) { dados[chaveData(d)] = linhaAtual(i); });
    CALTRAB_Storage.set(k, JSON.stringify(dados)); registrarChave(k);
  }
  function agendarGravacao() { clearTimeout(gravarTimer); gravarTimer = setTimeout(function () { gravarGrade(); gravarPerfil(); }, 600); }
  function lerGradeSalva() {
    var k = chaveGrade(); if (!k) return {};
    try { return JSON.parse(CALTRAB_Storage.get(k) || '{}') || {}; } catch (e) { return {}; }
  }

  /* ---------- período e grade ---------- */
  function calcularLimites() {
    var v = $('js-competencia').value;
    if (!/^\d{4}-\d{2}$/.test(v)) return null;
    var a = +v.slice(0, 4), m = +v.slice(5, 7), f = +$('js-fechamento').value;
    var ini, fim;
    if (f === 1) { ini = new Date(a, m - 1, 1, 12, 0, 0); fim = new Date(a, m, 0, 12, 0, 0); }
    else { ini = new Date(a, m - 2, f, 12, 0, 0); fim = new Date(a, m - 1, f - 1, 12, 0, 0); }
    return { ini: ini, fim: fim, ano: a, mes: m };
  }
  function montarFeriados(anos) {
    feriadosMapa = {};
    var op = { paixao: $('js-fer-paixao').checked, corpus: $('js-fer-corpus').checked, carnaval: $('js-fer-carnaval').checked };
    anos.forEach(function (a) {
      var n = MOTOR.feriadosNacionais(a, op);
      for (var k in n) if (Object.prototype.hasOwnProperty.call(n, k)) feriadosMapa[k] = n[k];
      var est = /^(\d{2})\/(\d{2})$/.exec($('js-fer-estadual').value.trim());
      if (est) feriadosMapa[a + '-' + est[2] + '-' + est[1]] = 'Feriado estadual';
      $('js-fer-municipais').value.split(',').slice(0, 6).forEach(function (s) {
        var mu = /^(\d{2})\/(\d{2})$/.exec(s.trim());
        if (mu) feriadosMapa[a + '-' + mu[2] + '-' + mu[1]] = 'Feriado municipal';
      });
    });
  }
  function validarFeriados() {
    limparErro('js-erro-feriados');
    var ok = true, re = /^(0[1-9]|[12]\d|3[01])\/(0[1-9]|1[0-2])$/;
    var est = $('js-fer-estadual').value.trim();
    if (est && !re.test(est)) ok = false;
    var mu = $('js-fer-municipais').value.split(',').map(function (s) { return s.trim(); }).filter(function (s) { return s; });
    if (mu.length > 6 || mu.some(function (s) { return !re.test(s); })) ok = false;
    if (!ok) mostrarErro('js-erro-feriados', 'Use o formato dd/mm (ex.: 19/12) e no máximo 6 feriados municipais, separados por vírgula.');
    return ok;
  }

  function linhaAtual(i) {
    var r = { m: [], folga: false, feriado: false };
    for (var k = 0; k < 6; k++) { var el = $('js-m' + k + '-' + i); r.m.push(el ? el.value : ''); }
    var f = $('js-folga-' + i), fe = $('js-feriado-' + i), cp = $('js-comp-' + i);
    r.folga = f ? f.checked : false; r.feriado = fe ? fe.checked : false; r.compensado = !!(cp && cp.checked && r.feriado);
    return r;
  }
  function linhaVazia(i) { return linhaAtual(i).m.every(function (v) { return !v; }); }

  function montarPeriodo() {
    limparErro('js-erro-competencia'); $('js-competencia').classList.remove('calc-input-erro');
    var lim = calcularLimites(), cont = $('js-ponto-linhas');
    var f = +$('js-fechamento').value;
    if (!lim) { periodo = []; cont.innerHTML = '<div class="ponto-vazio">Escolha a competência para montar o período.</div>'; $('js-periodo-texto').textContent = 'Mês civil: do dia 1º ao último dia.'; return; }
    if (lim.ini < new Date(2026, 0, 1, 12, 0, 0)) {
      erroCampo('js-competencia', 'js-erro-competencia', f === 1 ? 'Informe uma competência a partir de janeiro de 2026.' : 'Com esse fechamento, o período começaria em 2025. Escolha a competência de fevereiro de 2026 em diante.');
      periodo = []; cont.innerHTML = '<div class="ponto-vazio">O cartão mensal apura períodos a partir de 01/01/2026.</div>'; return;
    }
    if (periodo.length) gravarGrade();
    periodo = [];
    for (var d = new Date(lim.ini.getTime()); d <= lim.fim; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 12, 0, 0)) periodo.push(d);
    $('js-periodo-texto').textContent = 'Período: ' + fmtData(lim.ini) + ' a ' + fmtData(lim.fim) + ' (' + periodo.length + ' dias).';
    var anos = [lim.ini.getFullYear()]; if (lim.fim.getFullYear() !== anos[0]) anos.push(lim.fim.getFullYear());
    montarFeriados(anos);
    var salvos = lerGradeSalva();
    var inicioSem = +$('js-inicio-semana').value, h = '';
    periodo.forEach(function (dt, i) {
      if (i > 0 && dt.getDay() === inicioSem) h += '<div class="ponto-subtotal result-oculto" id="js-sub-' + i + '"></div>';
      var ch = chaveData(dt), s = salvos[ch], nomeFer = feriadosMapa[ch];
      var folga = s ? s.folga : false, fer = s ? s.feriado : !!nomeFer, comp = s ? !!s.compensado : false;
      h += '<div class="ponto-linha' + (folga || (fer && !comp) ? ' repouso' : '') + '" id="js-linha-' + i + '">' +
        '<div class="ponto-data">' + fmtDM(dt) + '<small>' + DIAS[dt.getDay()].replace('-feira', '') + '</small>' + (nomeFer ? '<small class="ponto-feriado-nome">' + esc(nomeFer) + '</small>' : '') + '</div>' +
        '<div class="ponto-marcas"><label class="ponto-folga" for="js-folga-' + i + '"><input type="checkbox" id="js-folga-' + i + '" class="calc-check"' + (folga ? ' checked' : '') + '><span>Folga</span></label>' +
        '<label class="ponto-folga" for="js-feriado-' + i + '"><input type="checkbox" id="js-feriado-' + i + '" class="calc-check"' + (fer ? ' checked' : '') + '><span>Feriado</span></label>' +
        '<label class="ponto-folga" for="js-comp-' + i + '" title="Feriado trabalhado e compensado com outra folga"><input type="checkbox" id="js-comp-' + i + '" class="calc-check"' + (comp ? ' checked' : '') + (fer ? '' : ' disabled') + '><span>Comp.</span></label></div>';
      for (var k = 0; k < 6; k++) {
        var val = s && s.m ? (s.m[k] || '') : '';
        h += '<div><label class="ponto-rotulo" for="js-m' + k + '-' + i + '">' + MARC[k] + '</label><input type="text" id="js-m' + k + '-' + i + '" class="calc-input caltrab-hora" inputmode="numeric" maxlength="5" placeholder="hh:mm" autocomplete="off" value="' + esc(val) + '" aria-label="' + MARC[k] + ' em ' + fmtData(dt) + '"></div>';
      }
      h += '<div class="ponto-acoes">' + (i > 0 ? '<button type="button" class="ponto-copiar" data-idx="' + i + '" title="Copiar as marcações do dia anterior" aria-label="Copiar as marcações do dia anterior para ' + fmtData(dt) + '">' + SVG_COPIAR + '</button>' : '') + '</div>' +
        '<div class="ponto-res result-oculto" id="js-res-' + i + '"></div>' +
        '<div class="msg-erro" id="js-erro-linha-' + i + '" role="alert"></div></div>';
    });
    h += '<div class="ponto-subtotal result-oculto" id="js-sub-fim"></div>';
    cont.innerHTML = h;
    invalidarResultado();
  }
  function reaplicarFeriados() {
    if (!periodo.length) return;
    var lim = calcularLimites(); if (!lim) return;
    var anos = [periodo[0].getFullYear()]; if (periodo[periodo.length - 1].getFullYear() !== anos[0]) anos.push(periodo[periodo.length - 1].getFullYear());
    montarFeriados(anos);
    periodo.forEach(function (dt, i) { if (feriadosMapa[chaveData(dt)]) { $('js-feriado-' + i).checked = true; $('js-comp-' + i).disabled = false; $('js-linha-' + i).classList.toggle('repouso', repousoLinha(i)); } });
    agendarGravacao();
  }

  /* ---------- leitura e validação das configurações ---------- */
  function limparErrosConfig() {
    ['js-limite-legal', 'js-intervalo-max-valor', 'js-remuneracao', 'js-divisor-valor', 'js-adicional-intervalo'].forEach(function (id) { $(id).classList.remove('calc-input-erro'); });
    for (var w = 0; w < 7; w++) ['js-jornada-', 'js-contrato-e-', 'js-contrato-x-'].forEach(function (p) { $(p + w).classList.remove('calc-input-erro'); });
    ['js-erro-limite-legal', 'js-erro-jornada', 'js-erro-intervalo-max', 'js-erro-remuneracao', 'js-erro-divisor', 'js-erro-adicional-intervalo', 'js-erro-faixas'].forEach(limparErro);
  }
  function lerHoraCampo(id) { var v = MOTOR.lerHora($(id).value); return v; }
  function lerDuracao(txt) { // aceita até 999:59
    var m = /^(\d{1,3}):([0-5]\d)$/.exec(String(txt || '').trim());
    return m ? (+m[1]) * 60 + (+m[2]) : NaN;
  }
  function montarOp() {
    limparErrosConfig();
    var ok = true, op = {};
    op.criterio = $('js-criterio').value;
    op.inicioSemana = +$('js-inicio-semana').value;
    op.limiteSemanal = (+$('js-limite-semanal').value) * 60;
    op.semanalFolha = $('js-semanal-folha').checked;
    var ll = lerHoraCampo('js-limite-legal');
    if (op.criterio === 'justica' && (ll === null || isNaN(ll) || ll < 60 || ll > 600)) { erroCampo('js-limite-legal', 'js-erro-limite-legal', 'Informe o limite diário legal entre 01:00 e 10:00.'); ok = false; }
    op.limiteLegal = ll || 480;
    op.jornadaDia = []; op.contrato = [];
    var erroJ = '';
    for (var w = 0; w < 7; w++) {
      var j = lerHoraCampo('js-jornada-' + w);
      if (j === null) j = 0;
      if (isNaN(j) || j > 720) { $('js-jornada-' + w).classList.add('calc-input-erro'); erroJ = 'Jornada inválida: use hh:mm, até 12:00.'; j = 0; }
      op.jornadaDia[w] = j;
      var ce = lerHoraCampo('js-contrato-e-' + w), cx = lerHoraCampo('js-contrato-x-' + w);
      if ((ce !== null && isNaN(ce)) || (cx !== null && isNaN(cx))) { erroJ = 'Horário contratual inválido: use hh:mm.'; if (isNaN(ce)) $('js-contrato-e-' + w).classList.add('calc-input-erro'); if (isNaN(cx)) $('js-contrato-x-' + w).classList.add('calc-input-erro'); }
      op.contrato[w] = { e: ce === null || isNaN(ce) ? null : ce, x: cx === null || isNaN(cx) ? null : cx };
    }
    op.tolerancia = $('js-tolerancia').value;
    if (op.tolerancia === 'marcacao' && !op.contrato.some(function (c, w) { return op.jornadaDia[w] > 0 && c.e !== null && c.x !== null; })) erroJ = erroJ || 'A tolerância legal por marcação exige a entrada e a saída contratuais dos dias de trabalho.';
    if (erroJ) { mostrarErro('js-erro-jornada', erroJ); ok = false; }
    op.intervaloMax = 120;
    if ($('js-intervalo-max').value === 'outro') {
      var im = lerHoraCampo('js-intervalo-max-valor');
      if (im === null || isNaN(im) || im <= 120) { erroCampo('js-intervalo-max-valor', 'js-erro-intervalo-max', 'Informe o intervalo máximo autorizado, acima de 02:00.'); ok = false; }
      else op.intervaloMax = im;
    }
    op.s118 = $('js-s118').value === 'sim';
    op.trabalhador = $('js-trabalhador').value;
    op.reducao = $('js-reducao').checked && op.trabalhador === 'urbano';
    op.prorrogModo = $('js-prorrogacao').value;
    op.prorrogPct = +$('js-prorrog-pct').value;
    op.prorrogEntrada = +$('js-prorrog-entrada').value;
    op.folgaModo = $('js-trabalho-folga').value;
    op.regra35h = $('js-regra35').checked;
    op.regra35hExcluiDobra = $('js-regra35-dobra').checked;
    // faixas
    var fx = faixasDaTela(), lista = [], ant = 0;
    for (var i = 0; i < fx.length; i++) {
      if (i === fx.length - 1) { lista.push({ ate: null, ad: fx[i].ad / 100 }); break; }
      var ate = lerDuracao(fx[i].ate);
      if (isNaN(ate) || ate <= ant) { $('js-faixa-ate-' + i).classList.add('calc-input-erro'); mostrarErro('js-erro-faixas', 'Informe o limite de cada faixa em hh:mm, crescente (ex.: 02:00).'); ok = false; break; }
      lista.push({ ate: ate, ad: fx[i].ad / 100 }); ant = ate;
    }
    op.faixas = { base: $('js-faixa-base').value, lista: lista };
    if (!validarFeriados()) ok = false;
    // valores
    var par = null;
    var rem = lerMoeda($('js-remuneracao').value);
    var adInt = +$('js-adicional-intervalo').value;
    if (isNaN(adInt) || adInt < 50 || adInt > 200) { erroCampo('js-adicional-intervalo', 'js-erro-adicional-intervalo', 'O adicional dos intervalos não pode ser inferior a 50% (art. 71, § 4º, da CLT).'); ok = false; adInt = 50; }
    if (rem !== null) {
      if (isNaN(rem) || rem <= 0) { erroCampo('js-remuneracao', 'js-erro-remuneracao', 'Informe a remuneração em reais. Ex.: 3.500,00'); ok = false; }
      else {
        var tipo = $('js-divisor').value, div = op.limiteSemanal / 60 * 5;
        if (tipo === '220') div = 220;
        else if (tipo === 'personalizado') {
          div = parseFloat(String($('js-divisor-valor').value).replace(',', '.'));
          if (isNaN(div) || div < 1 || div > 400) { erroCampo('js-divisor-valor', 'js-erro-divisor', 'Informe um divisor entre 1 e 400.'); ok = false; }
        }
        par = { remuneracao: rem, divisor: div, adNot: +$('js-adicional-noturno').value / 100, adFolga: +$('js-adicional-folga').value / 100, adIntervalo: adInt / 100, folgaModo: op.folgaModo, regra35h: op.regra35h };
      }
    }
    op.adIntervalo = adInt / 100;
    return { ok: ok, op: op, par: par };
  }

  function avisosConfig(op, res) {
    var av = [];
    var soma = op.jornadaDia.reduce(function (s, j) { return s + j; }, 0);
    if (soma !== op.limiteSemanal) av.push('A soma das jornadas diárias (' + F(soma) + ') não fecha com o limite semanal (' + F(op.limiteSemanal) + '). Confira a jornada contratual.');
    var fim = periodo[periodo.length - 1], ini = periodo[0];
    if (op.limiteSemanal === 2640 && fim >= new Date(2026, 11, 16, 12, 0, 0)) av.push('Limite de 44 horas em período que alcança 16/12/2026: a partir da semana que contém essa data, o limite constitucional é de 42 horas (EC 141/2026).');
    if (ini < new Date(2026, 11, 16, 12, 0, 0)) av.push('Período com semanas anteriores à EC 141/2026: até 15/12/2026 vale o limite de 44 horas e um repouso semanal. Os limites menores só se aplicam antes disso se previstos no contrato ou em norma coletiva.');
    res.semanas.forEach(function (s) {
      if (!s.completa && s.usaSemanal) av.push('Semana de ' + fmtData(s.inicio) + ' a ' + fmtData(s.fim) + ' partida pelo fechamento: limite semanal proporcional de ' + F(s.limiteBase) + ' para os dias do período.');
      if (s.reducaoFeriado && s.usaSemanal) av.push('Semana de ' + fmtData(s.inicio) + ': feriado em dia de trabalho reduz o limite semanal em ' + F(s.reducaoFeriado) + ' (para ' + F(s.limite) + ').');
    });
    if (!res.dias.some(function (d) { return d.folga; })) av.push('Nenhuma folga marcada no período: o reflexo no DSR e a verificação dos repousos dependem das folgas da escala.');
    return av;
  }

  /* ---------- cálculo ---------- */
  function invalidarResultado() {
    if (!ultimo) return;
    ultimo = null;
    $('js-resultado').classList.add('result-oculto'); $('js-resultado-vazio').classList.remove('result-oculto');
    $('js-auditoria').classList.add('result-oculto'); $('js-auditoria-vazio').classList.remove('result-oculto');
    status('js-calculo-status', '');
    for (var i = 0; i < periodo.length; i++) { var r = $('js-res-' + i); if (r) r.classList.add('result-oculto'); }
    var subs = document.querySelectorAll('#caltrab-wrapper .ponto-subtotal');
    for (var j = 0; j < subs.length; j++) subs[j].classList.add('result-oculto');
  }
  function calcular() {
    limparErro('js-erro-geral'); status('js-calculo-status', '');
    if (!periodo.length) { mostrarErro('js-erro-geral', 'Escolha uma competência válida para montar o período.'); $('js-competencia').focus(); CALTRAB_Track.evento('erro_validacao', { campo: 'competencia' }); return; }
    var cfg = montarOp();
    if (!cfg.ok) { mostrarErro('js-erro-geral', 'Corrija os campos destacados nas configurações.'); CALTRAB_Track.evento('erro_validacao', { campo: 'configuracao' }); abrirGrupoComErro(); return; }
    var regs = periodo.map(function (d, i) { var l = linhaAtual(i); return { data: d, m: l.m, folga: l.folga, feriado: l.feriado && !l.compensado, compensado: l.compensado }; });
    if (!regs.some(function (r) { return r.m.some(function (v) { return v; }); })) { mostrarErro('js-erro-geral', 'Digite as marcações de pelo menos um dia.'); CALTRAB_Track.evento('erro_validacao', { campo: 'marcacoes' }); return; }
    var res = MOTOR.calcularPeriodo(regs, cfg.op), primeiro = null;
    res.dias.forEach(function (d, i) {
      limparErro('js-erro-linha-' + i);
      for (var k = 0; k < 6; k++) $('js-m' + k + '-' + i).classList.remove('calc-input-erro');
      if (d.erros.length) {
        mostrarErro('js-erro-linha-' + i, d.erros.join(' '));
        for (var q = 0; q < 6; q++) { var el = $('js-m' + q + '-' + i); if (el.value || q === 0 || q === 5) el.classList.add('calc-input-erro'); }
        if (primeiro === null) primeiro = i;
      }
    });
    if (primeiro !== null) {
      mostrarErro('js-erro-geral', 'Há marcações a corrigir em ' + res.diasComErro.length + ' dia(s).');
      CALTRAB_Track.evento('erro_validacao', { campo: 'marcacoes_dia' });
      $('js-linha-' + primeiro).scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    var valores = cfg.par ? MOTOR.calcularValores(res.totais, cfg.par) : null;
    var vh = valores ? valores.vh : null;
    var aud = MOTOR.auditar(res, { criterio: cfg.op.criterio, jornadaDia: cfg.op.jornadaDia, limiteLegal: cfg.op.limiteLegal, limiteSemanal: cfg.op.limiteSemanal,
      tolerancia: cfg.op.tolerancia, s118: cfg.op.s118, regra35h: cfg.op.regra35h, mulher: $('js-aud-mulher').checked, compensacao: $('js-aud-compensacao').checked,
      remuneracao: cfg.par ? cfg.par.remuneracao : 0 }, vh, cfg.op.adIntervalo);
    ultimo = { res: res, op: cfg.op, par: cfg.par, valores: valores, aud: aud, regs: regs, datas: periodo.slice(), avisosConfig: avisosConfig(cfg.op, res) };
    gravarGrade(); gravarPerfil();
    renderGrade(); renderResultados(); renderAuditoria();
    var T = res.totais;
    status('js-calculo-status', 'Período calculado: ' + F(T.trab) + ' trabalhadas, ' + F(T.hd + T.hn) + ' extras em dias comuns. Auditoria: ' + RISCO[aud.risco].toLowerCase() + ' (' + aud.achados.length + ' achado' + (aud.achados.length === 1 ? '' : 's') + ').');
    ativarAba('js-aba-resultados', true);
    CALTRAB_Track.evento('calculo_realizado', { criterio: cfg.op.criterio, tolerancia: cfg.op.tolerancia, faixas: String(cfg.op.faixas.lista.length), dias: String(periodo.length), risco: aud.risco });
  }
  function abrirGrupoComErro() {
    var erro = document.querySelector('#caltrab-wrapper .calc-input-erro, #caltrab-wrapper .msg-erro:not(:empty)');
    if (!erro) return;
    var grupo = erro.closest ? erro.closest('details') : null;
    if (grupo) grupo.open = true;
    erro.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  /* ---------- renderização ---------- */
  function marcacoesTexto(r) {
    var tipo = r.compensado ? (r.folga ? 'Folga e feriado compensado' : 'Feriado compensado') : (r.folga && r.feriado ? 'Folga e feriado' : (r.feriado ? 'Feriado' : (r.folga ? 'Folga' : '')));
    var m = r.m, partes = [];
    if (!m[0]) return tipo || 'Sem marcação';
    partes.push(m[0]);
    if (m[1]) partes.push(m[1] + ' | ' + m[2]);
    if (m[3]) partes.push(m[3] + ' | ' + m[4]);
    partes.push(m[5]);
    return (tipo ? tipo + ': ' : '') + partes.join('–');
  }
  function textoFaixas(d) {
    if (!d.faixas || d.faixas.length < 2) return '';
    return d.faixas.map(function (f, i) { return (f.d + f.n) ? 'F' + (i + 1) + ' ' + F(f.d + f.n) : ''; }).filter(function (s) { return s; }).join(' · ');
  }
  function renderGrade() {
    var res = ultimo.res;
    res.dias.forEach(function (d, i) {
      var el = $('js-res-' + i); if (!el) return;
      if (d.vazio) { el.innerHTML = d.repouso ? '<span>Repouso</span>' : '<span class="ponto-res-alerta">Dia útil sem marcação</span>'; el.classList.remove('result-oculto'); return; }
      var partes = ['Trab. ' + F(d.trab)];
      if (d.repouso) partes.push('Folga/feriado ' + F(d.fd + d.fn));
      else { partes.push('Normais ' + F(d.nd + d.nn) + (d.nn ? ' (not. ' + F(d.nn) + ')' : '')); if (d.hd + d.hn) partes.push('Extras ' + F(d.hd + d.hn) + (textoFaixas(d) ? ' [' + textoFaixas(d) + ']' : '')); }
      if (d.tol) partes.push('Tolerância ' + F(d.tol));
      if (d.disp) partes.push('À disposição ' + F(d.disp));
      if (d.intraSupMin) partes.push('Intrajornada suprimida ' + F(d.intraSupMin));
      if (d.inter11 || d.inter35) partes.push('Interjornada suprimida ' + F((d.inter11 || 0) + (ultimo.op.regra35h ? (d.inter35 || 0) : 0)));
      var h = '<span>' + partes.join(' · ') + '</span>';
      if (d.avisos.length) h += '<span class="ponto-res-alerta">' + d.avisos.length + ' aviso' + (d.avisos.length > 1 ? 's' : '') + ' (ver Resultados)</span>';
      el.innerHTML = h; el.classList.remove('result-oculto');
    });
    var subs = document.querySelectorAll('#caltrab-wrapper .ponto-subtotal');
    for (var j = 0; j < subs.length; j++) subs[j].classList.add('result-oculto');
    res.semanas.forEach(function (s) {
      var ultimoIdx = s.dias[s.dias.length - 1].idx, alvo = $(ultimoIdx === periodo.length - 1 ? 'js-sub-fim' : 'js-sub-' + (ultimoIdx + 1));
      if (!alvo) return;
      var t = totaisSemana(s);
      alvo.innerHTML = '<strong>Semana de ' + fmtDM(s.inicio) + ' a ' + fmtDM(s.fim) + (s.completa ? '' : ' (partida)') + ':</strong> ' + F(t.trab) + ' trabalhadas · ' + F(t.normais) + ' normais' + (s.usaSemanal ? ' de ' + F(s.limite) : '') + ' · ' + F(t.extras) + ' extras' + (t.heSem ? ' (' + F(t.heSem) + ' pelo limite semanal)' : '') + (t.folga ? ' · ' + F(t.folga) + ' em folga/feriado' : '');
      alvo.classList.remove('result-oculto');
    });
  }
  function totaisSemana(s) {
    var t = { trab: 0, normais: 0, extras: 0, heSem: 0, folga: 0, nd: 0, nn: 0, hd: 0, hn: 0, tol: 0, disp: 0, intra: 0, inter: 0, prorrog: 0 };
    s.dias.forEach(function (d) {
      if (d.vazio) return;
      t.trab += d.trab; t.normais += d.nd + d.nn; t.extras += d.hd + d.hn; t.heSem += d.heSem; t.folga += d.fd + d.fn;
      t.nd += d.nd; t.nn += d.nn; t.hd += d.hd; t.hn += d.hn; t.tol += d.tol; t.disp += d.disp; t.intra += d.intraSupMin; t.inter += (d.inter11 || 0) + (ultimo.op.regra35h ? (d.inter35 || 0) : 0); t.prorrog += d.prorrogMin;
    });
    return t;
  }
  function cartaoTotal(rot, v, dec, destaque) { return '<div class="result-total' + (destaque ? ' destaque' : '') + '"><div class="result-total-label">' + rot + '</div><div class="result-total-valor">' + v + (dec !== undefined ? '<small>' + dec + '</small>' : '') + '</div></div>'; }
  function statusProrrog(d) {
    if (d.vazio || !d.prorrog.candidata) return '—';
    var pct = Math.round(d.prorrog.percentualNoturno * 100) + '% not.';
    if (d.prorrog.aplicada) return 'Aplicada (' + F(d.prorrogMin) + '; ' + pct + ')';
    var motivo = { integral: 'não cobriu todo o período noturno', entrada: 'início após o horário-limite', recomendacao: 'abaixo do percentual mínimo', nao: 'desligada' }[d.prorrog.modo] || 'não aplicada';
    return 'Não aplicada: ' + motivo + ' (' + pct + ')';
  }
  function renderResultados() {
    var res = ultimo.res, T = res.totais, op = ultimo.op;
    $('js-resultado-titulo').textContent = 'Resultado do período de ' + fmtData(ultimo.datas[0]) + ' a ' + fmtData(ultimo.datas[ultimo.datas.length - 1]);
    var h = cartaoTotal('Horas trabalhadas', F(T.trab), fmtDec(T.trab) + ' h', true) + cartaoTotal('Normais diurnas', F(T.nd), fmtDec(T.nd) + ' h') + cartaoTotal('Normais noturnas', F(T.nn), fmtDec(T.nn) + ' h') +
      cartaoTotal('Extras diurnas', F(T.hd), fmtDec(T.hd) + ' h') + cartaoTotal('Extras noturnas', F(T.hn), fmtDec(T.hn) + ' h') + cartaoTotal('Em folga ou feriado', F(T.fd + T.fn), T.diasRepousoTrab + ' dia(s)') +
      cartaoTotal('Intrajornada suprimida', F(T.intraSup), 'art. 71, § 4º') + cartaoTotal('Interjornada suprimida', F(T.inter11 + T.inter35Computado), op.regra35h ? 'com as 35h' : 'art. 66') + cartaoTotal('À disposição (S. 118)', F(T.disp), op.s118 ? 'computado' : 'não computado');
    $('js-resultado-totais').innerHTML = h;
    var fx = '';
    if (T.faixas.length > 1) {
      fx = '<div class="result-titulo">Horas extras em dias comuns por faixa (' + (op.faixas.base === 'mes' ? 'contagem no período' : 'contagem por dia') + ')</div><div class="result-tabela-wrap"><table class="result-tabela"><thead><tr><th>Faixa</th><th>Adicional</th><th>Diurnas</th><th>Noturnas</th><th>Total</th></tr></thead><tbody>';
      T.faixas.forEach(function (f, i) { fx += '<tr><td>Faixa ' + (i + 1) + (f.ate === null ? (i ? ' (demais)' : '') : ' (até ' + F(f.ate) + ')') + '</td><td>' + Math.round(f.ad * 100) + '%</td><td>' + F(f.d) + '</td><td>' + F(f.n) + '</td><td>' + F(f.d + f.n) + '</td></tr>'; });
      fx += '</tbody></table></div>';
    }
    $('js-faixas-resumo').innerHTML = fx;
    var linhas = '';
    res.semanas.forEach(function (s) {
      s.dias.forEach(function (d) {
        var dt = d.data, rot = fmtDM(dt) + ' ' + DIAS_CURTOS[dt.getDay()], reg = ultimo.regs[d.idx];
        if (d.vazio) { linhas += '<tr' + (d.repouso ? ' class="repouso"' : '') + '><td>' + rot + '</td><td class="col-marc">' + esc(marcacoesTexto(reg)) + '</td><td colspan="11">—</td></tr>'; return; }
        linhas += '<tr' + (d.repouso ? ' class="repouso"' : '') + '><td>' + rot + '</td><td class="col-marc">' + esc(marcacoesTexto(reg)) + '</td><td>' + F(d.trab) + '</td><td>' + F0(d.nd) + '</td><td>' + F0(d.nn) + '</td><td>' + F0(d.hd) + '</td><td>' + F0(d.hn) +
          '</td><td>' + F0(d.fd + d.fn) + '</td><td>' + F0(d.tol) + '</td><td>' + F0(d.disp) + '</td><td>' + F0(d.intraSupMin) + '</td><td>' + F0((d.inter11 || 0) + (op.regra35h ? (d.inter35 || 0) : 0)) + '</td><td>' + statusProrrog(d) + '</td></tr>';
      });
      var t = totaisSemana(s);
      linhas += '<tr class="subtotal"><td colspan="2">Semana ' + fmtDM(s.inicio) + ' a ' + fmtDM(s.fim) + (s.completa ? '' : ' (partida)') + (s.usaSemanal ? ' · limite ' + F(s.limite) : '') + '</td><td>' + F(t.trab) + '</td><td>' + F(t.nd) + '</td><td>' + F(t.nn) + '</td><td>' + F(t.hd) + '</td><td>' + F(t.hn) + '</td><td>' + F(t.folga) + '</td><td>' + F(t.tol) + '</td><td>' + F(t.disp) + '</td><td>' + F(t.intra) + '</td><td>' + F(t.inter) + '</td><td>' + F(t.prorrog) + '</td></tr>';
    });
    linhas += '<tr class="destaque"><td colspan="2">Total do período · ' + T.diasTrab + ' dia(s) trabalhado(s)</td><td>' + F(T.trab) + '</td><td>' + F(T.nd) + '</td><td>' + F(T.nn) + '</td><td>' + F(T.hd) + '</td><td>' + F(T.hn) + '</td><td>' + F(T.fd + T.fn) + '</td><td>' + F(T.tol) + '</td><td>' + F(T.disp) + '</td><td>' + F(T.intraSup) + '</td><td>' + F(T.inter11 + T.inter35Computado) + '</td><td>' + F(T.prorrog) + '</td></tr>';
    $('js-tabela-corpo').innerHTML = linhas;

    var c = '<div class="result-titulo">Composição das horas extras</div>';
    c += '<div class="result-linha"><span class="result-label">Critério de apuração</span><span class="result-valor">' + (op.criterio === 'justica' ? 'Justiça do Trabalho (limite ' + F(op.limiteLegal) + ' por dia + semanal)' : 'Folha de pagamento (jornada contratual de cada dia' + (op.semanalFolha ? ' + semanal' : '') + ')') + '</span></div>';
    c += '<div class="result-linha"><span class="result-label">Extras pelo excesso diário</span><span class="result-valor">' + F(T.heDia) + '</span></div>';
    if (res.semanas.some(function (s) { return s.usaSemanal; })) c += '<div class="result-linha"><span class="result-label">Extras pelo excesso semanal, sem contar de novo as diárias</span><span class="result-valor">' + F(T.heSem) + '</span></div>';
    c += '<div class="result-linha"><span class="result-label">Repousos no período (folgas + feriados) / dias úteis</span><span class="result-valor">' + T.repousos + ' / ' + T.diasUteis + '</span></div>';
    if (T.tol) c += '<div class="result-linha"><span class="result-label">Minutos desprezados pela tolerância</span><span class="result-valor">' + F(T.tol) + '</span></div>';
    if (T.diasRepousoTrab) c += '<div class="result-linha"><span class="result-label">Folgas e feriados trabalhados — ' + TRAT_FOLGA[op.folgaModo] + '</span><span class="result-valor">' + T.diasRepousoTrab + ' dia(s) · ' + F(T.fd) + ' diurnas / ' + F(T.fn) + ' noturnas</span></div>';
    c += '<div class="result-linha"><span class="result-label">Tempo de relógio trabalhado (sem a redução noturna)</span><span class="result-valor">' + F(T.relogio) + '</span></div>';
    $('js-composicao').innerHTML = c;
    renderValores();
    var av = ultimo.avisosConfig.slice();
    res.dias.forEach(function (d) { d.avisos.forEach(function (a) { av.push(fmtDM(d.data) + ': ' + a); }); if (!d.repouso && d.vazio) av.push(fmtDM(d.data) + ': dia útil sem marcação. Confira se foi falta, folga compensatória ou afastamento.'); });
    $('js-avisos').innerHTML = av.length ? '<div class="calc-aviso calc-aviso-atencao"><strong>Pontos de atenção</strong><ul>' + av.map(function (a) { return '<li>' + esc(a) + '</li>'; }).join('') + '</ul></div>' : '<div class="calc-aviso calc-aviso-ok">Nenhum ponto de atenção nas marcações informadas.</div>';
    ultimo.avisos = av;
    $('js-resultado').classList.remove('result-oculto'); $('js-resultado-vazio').classList.add('result-oculto');
    limparErro('js-erro-exportar');
  }
  function tabelaMetodo(titulo, M) {
    var h = '<div><div class="result-titulo">' + titulo + '</div><div class="result-tabela-wrap"><table class="result-tabela"><thead><tr><th>Parcela</th><th>Horas</th><th>Fator</th><th>Valor</th></tr></thead><tbody>';
    M.linhas.forEach(function (l) {
      h += '<tr><td>' + esc(l.rotulo) + '</td><td>' + (l.dias ? l.dias + ' dia(s)' : F(l.horas)) + '</td><td>' + (l.dias ? '÷ 30 × 2' : fmtFator(l.fator)) + '</td><td>' + fmtR(l.valor) + '</td></tr>';
    });
    if (!M.linhas.length) h += '<tr><td colspan="4">Nenhuma hora extra, noturna ou de folga no período.</td></tr>';
    h += '<tr><td colspan="3">' + esc(M.dsr.rotulo) + '</td><td>' + fmtR(M.dsr.valor) + '</td></tr>';
    h += '<tr class="subtotal"><td colspan="3">Subtotal salarial</td><td>' + fmtR(M.salarial) + '</td></tr>';
    ultimo.valores.indenizatorias.forEach(function (l) { h += '<tr><td>' + esc(l.rotulo) + ' — indenizatória</td><td>' + F(l.horas) + '</td><td>' + fmtFator(l.fator) + '</td><td>' + fmtR(l.valor) + '</td></tr>'; });
    h += '<tr class="destaque"><td colspan="3">Total a pagar</td><td>' + fmtR(M.total) + '</td></tr>';
    h += '<tr><td colspan="3">FGTS 8% (depósito à parte, não somado)</td><td>' + fmtR(M.fgts) + '</td></tr>';
    return h + '</tbody></table></div></div>';
  }
  function renderValores() {
    var V = ultimo.valores, el = $('js-valores');
    if (!V) { el.innerHTML = '<div class="calc-aviso calc-aviso-info">Informe a remuneração mensal nas configurações para ver os valores, o reflexo no DSR e o FGTS.</div>'; return; }
    var p = ultimo.par;
    var h = '<div class="result-titulo">Valores devidos no período — memória de cálculo</div>';
    h += '<div class="result-linha"><span class="result-label">Valor da hora normal (' + fmtR(p.remuneracao) + ' ÷ ' + String(p.divisor).replace('.', ',') + ')</span><span class="result-valor">' + fmtR(V.vh) + '</span></div>';
    h += '<div class="result-linha"><span class="result-label">Adicionais: noturno ' + Math.round(p.adNot * 100) + '% · folga e feriado ' + Math.round(p.adFolga * 100) + '% · intervalos ' + Math.round(p.adIntervalo * 100) + '%</span><span class="result-valor">&nbsp;</span></div>';
    h += '<p class="result-nota">Cada linha = horas × valor da hora × fator.</p>';
    h += '<div class="valores-grid">' + tabelaMetodo('Método 1 — noturno só nas horas normais', V.m1) + tabelaMetodo('Método 2 — noturno em todas as horas noturnas', V.m2) + '</div>';
    h += '<p class="result-nota">Os dois métodos chegam ao mesmo total (OJ 97 da SDI-1 do TST); diferença de centavos decorre do arredondamento de cada linha. Escolha o que corresponde às rubricas da folha. O DSR incide sobre horas extras e adicional noturno; intervalos suprimidos têm natureza indenizatória (art. 71, § 4º, da CLT, para fatos a partir de 11/11/2017) e ficam fora do DSR e do FGTS. Reflexos em férias, 13º salário e aviso prévio não estão incluídos.</p>';
    el.innerHTML = h;
  }
  function renderAuditoria() {
    var A = ultimo.aud;
    var h = '<div class="auditoria-risco auditoria-risco-' + A.risco + '">' + RISCO[A.risco] + '</div><p>' + (A.achados.length ? A.achados.length + ' achado' + (A.achados.length > 1 ? 's' : '') + ' no período de ' + fmtData(ultimo.datas[0]) + ' a ' + fmtData(ultimo.datas[ultimo.datas.length - 1]) + '.' : 'Nenhum achado no período: o cartão informado não apresentou os riscos verificados.') + '</p>';
    $('js-auditoria-resumo').innerHTML = h;
    var c = '';
    var ordem = { alto: 0, medio: 1 };
    A.achados.slice().sort(function (a, b) { return ordem[a.risco] - ordem[b.risco]; }).forEach(function (x) {
      c += '<div class="auditoria-achado auditoria-achado-' + x.risco + '"><div class="auditoria-cab"><span class="auditoria-tag auditoria-tag-' + x.risco + '">' + (x.risco === 'alto' ? 'Alto' : 'Médio') + '</span><strong>' + esc(x.titulo) + '</strong></div>' +
        '<p><span class="auditoria-rotulo">Ocorrência:</span> ' + esc(x.qtd) + (x.valor !== null && x.valor !== undefined ? ' · <span class="auditoria-rotulo">valor estimado:</span> ' + fmtR(x.valor) : '') + '</p>' +
        (x.dias.length ? '<p><span class="auditoria-rotulo">Dias:</span> ' + esc(x.dias.join(', ')) + '</p>' : '') +
        '<p><span class="auditoria-rotulo">Fundamento:</span> ' + esc(x.fundamento) + '</p>' +
        '<p><span class="auditoria-rotulo">Recomendação:</span> ' + esc(x.recomendacao) + '</p></div>';
    });
    $('js-auditoria-achados').innerHTML = c;
    $('js-auditoria').classList.remove('result-oculto'); $('js-auditoria-vazio').classList.add('result-oculto');
  }

  /* ---------- abas ---------- */
  function ativarAba(id, rolar) {
    var abas = document.querySelectorAll('#caltrab-wrapper .aba');
    for (var i = 0; i < abas.length; i++) {
      var a = abas[i], sel = a.id === id, painel = $(a.getAttribute('data-painel'));
      a.classList.toggle('ativo', sel); a.setAttribute('aria-selected', sel ? 'true' : 'false'); a.setAttribute('tabindex', sel ? '0' : '-1');
      painel.classList.toggle('ativo', sel); painel.hidden = !sel;
    }
    if (rolar) $('js-abas').scrollIntoView({ behavior: 'smooth', block: 'start' });
    CALTRAB_Track.evento('aba', { aba: id.replace('js-aba-', '') });
  }
  function iniciarAbas() {
    var abas = document.querySelectorAll('#caltrab-wrapper .aba');
    for (var i = 0; i < abas.length; i++) {
      abas[i].addEventListener('click', function () { ativarAba(this.id, false); });
      abas[i].addEventListener('keydown', function (ev) {
        var lista = Array.prototype.slice.call(abas), pos = lista.indexOf(this), alvo = null;
        if (ev.key === 'ArrowRight') alvo = lista[(pos + 1) % lista.length];
        else if (ev.key === 'ArrowLeft') alvo = lista[(pos - 1 + lista.length) % lista.length];
        if (alvo) { ev.preventDefault(); ativarAba(alvo.id, false); alvo.focus(); }
      });
    }
  }

  /* ---------- preenchimento em lote ---------- */
  function confirmar(texto, acao) {
    acaoPendente = acao;
    $('js-lote-confirma-texto').textContent = texto;
    var det = $('js-lote-confirma').closest('details'); if (det) det.open = true;
    $('js-lote-confirma').classList.remove('result-oculto');
    $('js-btn-lote-sim').focus();
  }
  function fecharConfirma() { acaoPendente = null; $('js-lote-confirma').classList.add('result-oculto'); }
  function exigirPeriodo() { if (periodo.length) return true; mostrarErro('js-erro-lote', 'Escolha primeiro a competência para montar o período.'); return false; }
  function repousoLinha(i) { return $('js-folga-' + i).checked || ($('js-feriado-' + i).checked && !$('js-comp-' + i).checked); }
  function ehUtil(i) { return !repousoLinha(i); }
  function marcarFolgasLote() {
    limparErro('js-erro-lote'); status('js-lote-status', '');
    if (!exigirPeriodo()) return;
    var dias = []; for (var w = 0; w < 7; w++) if ($('js-lote-folga-' + w).checked) dias.push(w);
    if (!dias.length) { mostrarErro('js-erro-lote', 'Marque os dias da semana de folga.'); return; }
    var n = 0;
    periodo.forEach(function (d, i) { var f = dias.indexOf(d.getDay()) > -1; $('js-folga-' + i).checked = f; if (f) n++; $('js-linha-' + i).classList.toggle('repouso', repousoLinha(i)); });
    invalidarResultado(); agendarGravacao();
    status('js-lote-status', n + ' folga(s) marcada(s) no período.');
  }
  function horarioLote() {
    var m = [], ok = true;
    for (var k = 0; k < 6; k++) { var el = $('js-lote-m' + k); el.classList.remove('calc-input-erro'); var v = MOTOR.lerHora(el.value); if (v !== null && isNaN(v)) { el.classList.add('calc-input-erro'); ok = false; } m.push(el.value.trim()); }
    if (!ok) { mostrarErro('js-erro-lote', 'Horário-padrão inválido: use hh:mm.'); return null; }
    if (!m[0] || !m[5]) { mostrarErro('js-erro-lote', 'Informe ao menos a entrada e a saída do horário-padrão.'); return null; }
    if (!!m[1] !== !!m[2] || !!m[3] !== !!m[4]) { mostrarErro('js-erro-lote', 'Informe a saída e o retorno de cada pausa do horário-padrão.'); return null; }
    return m;
  }
  function preencher(m, substituir) {
    var n = 0;
    periodo.forEach(function (d, i) {
      if (!ehUtil(i)) return;
      if (!substituir && !linhaVazia(i)) return;
      for (var k = 0; k < 6; k++) $('js-m' + k + '-' + i).value = m[k];
      limparErro('js-erro-linha-' + i); n++;
    });
    invalidarResultado(); agendarGravacao();
    status('js-lote-status', n + ' dia(s) útil(eis) preenchido(s) com o horário-padrão.');
  }
  function lotePreencher(substituir) {
    limparErro('js-erro-lote'); status('js-lote-status', '');
    if (!exigirPeriodo()) return;
    var m = horarioLote(); if (!m) return;
    if (substituir) {
      var cheios = periodo.filter(function (d, i) { return ehUtil(i) && !linhaVazia(i); }).length;
      if (cheios) { confirmar(cheios + ' dia(s) útil(eis) já preenchido(s) serão substituídos pelo horário-padrão. Confirma?', function () { preencher(m, true); }); return; }
    }
    preencher(m, substituir);
  }
  function loteLimpar() {
    limparErro('js-erro-lote'); status('js-lote-status', '');
    if (!exigirPeriodo()) return;
    var tipo = $('js-lote-limpar-tipo').value;
    var alvo = periodo.map(function (d, i) { return i; }).filter(function (i) {
      if (tipo === 'uteis') return ehUtil(i);
      if (tipo === 'folgas') return $('js-folga-' + i).checked;
      if (tipo === 'feriados') return $('js-feriado-' + i).checked;
      return true;
    }).filter(function (i) { return !linhaVazia(i); });
    if (!alvo.length) { status('js-lote-status', 'Nenhum dia com marcações nesse grupo.'); return; }
    confirmar('As marcações de ' + alvo.length + ' dia(s) serão apagadas. Confirma?', function () {
      alvo.forEach(function (i) { for (var k = 0; k < 6; k++) { var el = $('js-m' + k + '-' + i); el.value = ''; el.classList.remove('calc-input-erro'); } limparErro('js-erro-linha-' + i); });
      invalidarResultado(); agendarGravacao();
      status('js-lote-status', 'Marcações de ' + alvo.length + ' dia(s) apagadas.');
    });
  }
  function loteImportar() {
    limparErro('js-erro-lote'); status('js-lote-status', '');
    if (!exigirPeriodo()) return;
    var linhas = $('js-lote-importar').value.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(function (l) { return l; });
    if (!linhas.length) { mostrarErro('js-erro-lote', 'Cole as linhas do espelho de ponto no campo acima.'); return; }
    var mapa = {}; periodo.forEach(function (d, i) { mapa[chaveData(d)] = i; });
    var dados = [], erros = [], fora = 0;
    linhas.forEach(function (l, n) {
      var partes = l.split(/[\s;\t]+/).filter(function (p) { return p; });
      var dm = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/.exec(partes[0] || '');
      if (!dm) { if (n === 0) return; erros.push(n + 1); return; } // primeira linha pode ser cabeçalho
      var ano = dm[3] ? (+dm[3] < 100 ? 2000 + (+dm[3]) : +dm[3]) : periodo[0].getFullYear();
      var dt = new Date(ano, +dm[2] - 1, +dm[1], 12, 0, 0);
      if (dt.getDate() !== +dm[1] || dt.getMonth() !== +dm[2] - 1) { erros.push(n + 1); return; }
      if (!dm[3] && mapa[chaveData(dt)] === undefined) dt = new Date(periodo[periodo.length - 1].getFullYear(), +dm[2] - 1, +dm[1], 12, 0, 0);
      var horas = partes.slice(1).filter(function (p) { return /^\d{1,2}:\d{2}$/.test(p); }).map(function (p) { return p.length === 4 ? '0' + p : p; });
      if (horas.some(function (h) { return isNaN(MOTOR.lerHora(h)); }) || [0, 2, 4, 6].indexOf(horas.length) < 0) { erros.push(n + 1); return; }
      var i = mapa[chaveData(dt)];
      if (i === undefined) { fora++; return; }
      var m = ['', '', '', '', '', ''];
      if (horas.length) { m[0] = horas[0]; m[5] = horas[horas.length - 1]; if (horas.length >= 4) { m[1] = horas[1]; m[2] = horas[2]; } if (horas.length === 6) { m[3] = horas[3]; m[4] = horas[4]; } }
      dados.push({ i: i, m: m });
    });
    if (erros.length) { mostrarErro('js-erro-lote', 'Linha(s) com formato inválido: ' + erros.slice(0, 10).join(', ') + '. Use data dd/mm/aaaa seguida de 2, 4 ou 6 horários hh:mm.'); return; }
    if (!dados.length) { mostrarErro('js-erro-lote', 'Nenhuma data das linhas coladas está dentro do período.'); return; }
    var aplicar = function () {
      dados.forEach(function (x) { for (var k = 0; k < 6; k++) $('js-m' + k + '-' + x.i).value = x.m[k]; limparErro('js-erro-linha-' + x.i); });
      invalidarResultado(); agendarGravacao();
      status('js-lote-status', dados.length + ' dia(s) importado(s)' + (fora ? '; ' + fora + ' linha(s) fora do período ignorada(s).' : '.'));
    };
    var cheios = dados.filter(function (x) { return !linhaVazia(x.i); }).length;
    if (cheios) confirmar(cheios + ' dia(s) já preenchido(s) serão substituídos pelas marcações importadas. Confirma?', aplicar); else aplicar();
  }
  function copiarAnterior(i) {
    if (i < 1) return;
    var ant = linhaAtual(i - 1);
    if (ant.m.every(function (v) { return !v; })) { mostrarErro('js-erro-linha-' + i, 'O dia anterior não tem marcações para copiar.'); return; }
    var aplicar = function () { for (var k = 0; k < 6; k++) $('js-m' + k + '-' + i).value = ant.m[k]; limparErro('js-erro-linha-' + i); invalidarResultado(); agendarGravacao(); };
    if (!linhaVazia(i)) { $('js-lote-confirma').scrollIntoView({ behavior: 'smooth', block: 'center' }); confirmar('O dia ' + fmtData(periodo[i]) + ' já tem marcações, que serão substituídas pelas do dia anterior. Confirma?', aplicar); return; }
    aplicar();
  }

  /* ---------- perfil: exportar, importar, apagar ---------- */
  function exportarPerfil() {
    limparErro('js-erro-perfil'); status('js-perfil-status', '');
    try {
      var blob = new Blob([JSON.stringify(lerPerfil(), null, 2)], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = 'perfil-cartao-de-ponto-mensal.json';
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
      status('js-perfil-status', 'Perfil exportado.');
      CALTRAB_Track.evento('perfil', { acao: 'exportar' });
    } catch (e) { mostrarErro('js-erro-perfil', 'Não foi possível exportar o perfil neste navegador.'); }
  }
  function importarPerfil(ev) {
    limparErro('js-erro-perfil'); status('js-perfil-status', '');
    var arq = ev.target.files && ev.target.files[0];
    if (!arq) return;
    var leitor = new FileReader();
    leitor.onload = function () {
      try {
        var p = JSON.parse(leitor.result);
        if (!aplicarPerfil(p)) throw new Error('perfil');
        gravarPerfil(); montarPeriodo();
        status('js-perfil-status', 'Perfil importado: configurações aplicadas.');
        CALTRAB_Track.evento('perfil', { acao: 'importar' });
      } catch (e) { mostrarErro('js-erro-perfil', 'Arquivo de perfil inválido. Use um arquivo exportado por esta calculadora.'); }
      ev.target.value = '';
    };
    leitor.onerror = function () { mostrarErro('js-erro-perfil', 'Não foi possível ler o arquivo.'); };
    leitor.readAsText(arq);
  }
  function apagarDados() {
    limparErro('js-erro-perfil'); status('js-perfil-status', '');
    $('js-btn-apagar-dados').closest('details').open = true;
    acaoPendente = null;
    var idx = [];
    try { idx = JSON.parse(CALTRAB_Storage.get(CH_INDICE) || '[]'); } catch (e) { idx = []; }
    var txt = 'Serão apagados o perfil e as marcações de ' + Math.max(0, idx.filter(function (k) { return k !== CH_PERFIL; }).length) + ' período(s) salvos neste navegador. Confirma?';
    confirmar(txt, function () {
      idx.forEach(function (k) { CALTRAB_Storage.set(k, ''); });
      CALTRAB_Storage.set(CH_INDICE, '[]');
      status('js-perfil-status', 'Dados salvos apagados deste navegador.');
      CALTRAB_Track.evento('perfil', { acao: 'apagar' });
    });
    $('js-lote-confirma').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  /* ---------- visibilidade de campos ---------- */
  function atualizarVisibilidade() {
    var just = $('js-criterio').value === 'justica';
    $('js-grupo-limite-legal').classList.toggle('result-oculto', !just);
    $('js-grupo-semanal-folha').classList.toggle('result-oculto', just);
    $('js-grupo-intervalo-max').classList.toggle('result-oculto', $('js-intervalo-max').value !== 'outro');
    $('js-divisor-grupo').classList.toggle('result-oculto', $('js-divisor').value !== 'personalizado');
    $('js-grupo-prorrog-pct').classList.toggle('result-oculto', $('js-prorrogacao').value !== 'recomendacao');
    $('js-grupo-prorrog-entrada').classList.toggle('result-oculto', $('js-prorrogacao').value !== 'entrada');
    var urb = $('js-trabalhador').value === 'urbano';
    $('js-reducao').disabled = !urb;
    $('js-regra35-dobra').disabled = !$('js-regra35').checked;
    $('js-btn-faixa-mais').disabled = faixasDaTela().length >= 4;
    $('js-btn-faixa-menos').disabled = faixasDaTela().length <= 1;
  }
  function aplicarModelo() {
    var mod = MODELOS[$('js-modelo-jornada').value];
    for (var w = 0; w < 7; w++) $('js-jornada-' + w).value = mod[w] ? MOTOR.fmt(mod[w]) : '00:00';
    $('js-limite-semanal').value = $('js-modelo-jornada').value;
    limparErro('js-erro-jornada'); avisoJornada(); invalidarResultado(); agendarGravacao();
  }
  function avisoJornada() {
    var soma = 0, ok = true;
    for (var w = 0; w < 7; w++) { var v = MOTOR.lerHora($('js-jornada-' + w).value); if (v === null) v = 0; if (isNaN(v)) { ok = false; break; } soma += v; }
    var sem = (+$('js-limite-semanal').value) * 60;
    $('js-aviso-jornada').innerHTML = ok && soma !== sem ? '<div class="calc-aviso calc-aviso-atencao">A soma das jornadas diárias (' + MOTOR.fmt(soma) + ') não fecha com o limite semanal (' + MOTOR.fmt(sem) + ').</div>' : '';
  }

  /* ---------- exportação (lazy load) ---------- */
  function statusExport(msg) { status('js-exportar-status', msg); $('js-btn-pdf').disabled = !!msg; $('js-btn-excel').disabled = !!msg; }
  function falhaExport(m) { statusExport(''); mostrarErro('js-erro-exportar', m); }
  /* As bibliotecas de exportação vêm embutidas no arquivo: nada é buscado na
     rede. Estas funções só confirmam que carregaram e seguem adiante. */
  function carregarJsPDF(callback) {
    if (window.jspdf && window.jspdf.jsPDF && window.jspdf.jsPDF.API && window.jspdf.jsPDF.API.autoTable) { callback(); return; }
    falhaExport('O gerador de PDF não carregou. Reabra o arquivo; se persistir, o arquivo pode estar incompleto.');
  }
  function carregarXLSX(callback) {
    if (window.XLSX) { callback(); return; }
    falhaExport('O gerador de planilha não carregou. Reabra o arquivo; se persistir, o arquivo pode estar incompleto.');
  }
  function pdfTexto(s) { return String(s).replace(/[–—]/g, '-').replace(/…/g, '...').replace(/→/g, '->').replace(/≤/g, '<=').replace(/≥/g, '>='); }
  function parametros() {
    var op = ultimo.op, sel = function (id) { var s = $(id); return s.options[s.selectedIndex].text; };
    var p = [
      ['Período', fmtData(ultimo.datas[0]) + ' a ' + fmtData(ultimo.datas[ultimo.datas.length - 1])],
      ['Critério', sel('js-criterio')],
      ['Limite semanal', F(op.limiteSemanal) + (op.criterio === 'folha' && !op.semanalFolha ? ' (não aplicado: só fechamento diário)' : '')],
      ['Jornada contratual', ORDEM_SEMANA.map(function (w) { return DIAS_CURTOS[w] + ' ' + F(op.jornadaDia[w]); }).join(' · ')],
      ['Tolerância', sel('js-tolerancia')],
      ['Noturno', sel('js-trabalhador') + (op.reducao ? ', hora reduzida' : ', sem redução')],
      ['Prorrogação (Súmula 60, II)', sel('js-prorrogacao') + (op.prorrogModo === 'recomendacao' ? ' - ' + sel('js-prorrog-pct') : '') + (op.prorrogModo === 'entrada' ? ' - início até ' + sel('js-prorrog-entrada') : '')],
      ['Súmula 118', sel('js-s118') + ' · intervalo máximo ' + F(op.intervaloMax)],
      ['Faixas de horas extras', op.faixas.lista.map(function (f, i) { return 'F' + (i + 1) + (f.ate === null ? '' : ' até ' + F(f.ate)) + ' ' + Math.round(f.ad * 100) + '%'; }).join(' · ') + (op.faixas.base === 'mes' ? ' (no período)' : ' (por dia)')],
      ['Trabalho em folga ou feriado', TRAT_FOLGA[op.folgaModo]]
    ];
    return p;
  }
  function linhasCartao() {
    var op = ultimo.op, out = [];
    ultimo.res.semanas.forEach(function (s) {
      s.dias.forEach(function (d) {
        var reg = ultimo.regs[d.idx], base = [fmtData(d.data), DIAS_CURTOS[d.dow], marcacoesTexto(reg)];
        if (d.vazio) { out.push({ tipo: 'dia', cel: base.concat(['', '', '', '', '', '', '', '', '', '']), d: d }); return; }
        out.push({ tipo: 'dia', d: d, cel: base.concat([F(d.trab), F0(d.nd), F0(d.nn), F0(d.hd), F0(d.hn), F0(d.fd + d.fn), F0(d.tol), F0(d.disp), F0(d.intraSupMin), F0((d.inter11 || 0) + (op.regra35h ? (d.inter35 || 0) : 0))]) });
      });
      var t = totaisSemana(s);
      out.push({ tipo: 'sub', cel: ['Semana ' + fmtDM(s.inicio) + '-' + fmtDM(s.fim) + (s.completa ? '' : ' (partida)'), '', s.usaSemanal ? 'limite ' + F(s.limite) : '', F(t.trab), F(t.nd), F(t.nn), F(t.hd), F(t.hn), F(t.folga), F(t.tol), F(t.disp), F(t.intra), F(t.inter)] });
    });
    var T = ultimo.res.totais;
    out.push({ tipo: 'total', cel: ['Total do período', '', T.diasTrab + ' dia(s)', F(T.trab), F(T.nd), F(T.nn), F(T.hd), F(T.hn), F(T.fd + T.fn), F(T.tol), F(T.disp), F(T.intraSup), F(T.inter11 + T.inter35Computado)] });
    return out;
  }
  var CAB_CARTAO = ['Data', 'Dia', 'Marcações', 'Trabalhadas', 'Normais diurnas', 'Normais noturnas', 'Extras diurnas', 'Extras noturnas', 'Folga/feriado', 'Tolerância', 'À disposição', 'Intrajornada sup.', 'Interjornada sup.'];
  function linhasValores(M) {
    var out = M.linhas.map(function (l) { return [l.rotulo, l.dias ? l.dias + ' dia(s)' : F(l.horas), l.dias ? '÷ 30 × 2' : fmtFator(l.fator), fmtR(l.valor)]; });
    out.push([M.dsr.rotulo, '', '', fmtR(M.dsr.valor)]);
    out.push(['Subtotal salarial', '', '', fmtR(M.salarial)]);
    ultimo.valores.indenizatorias.forEach(function (l) { out.push([l.rotulo + ' - indenizatória', F(l.horas), fmtFator(l.fator), fmtR(l.valor)]); });
    out.push(['Total a pagar', '', '', fmtR(M.total)]);
    out.push(['FGTS 8% (depósito à parte)', '', '', fmtR(M.fgts)]);
    return out;
  }
  function nomeArquivo(ext) { return 'cartao-de-ponto-mensal-' + chaveData(ultimo.datas[0]) + '-a-' + chaveData(ultimo.datas[ultimo.datas.length - 1]) + '.' + ext; }
  function exportarPDF() {
    if (!ultimo) return;
    limparErro('js-erro-exportar');
    carregarJsPDF(function () {
      try {
        var doc = new window.jspdf.jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
        var AZUL = [26, 54, 93], CLARO = [232, 240, 251];
        var titulo = function (t, y) { doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(AZUL[0], AZUL[1], AZUL[2]); doc.text(pdfTexto(t), 14, y); doc.setFont('helvetica', 'normal'); doc.setTextColor(40, 40, 40); };
        doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.setTextColor(AZUL[0], AZUL[1], AZUL[2]);
        doc.text('Cartão de Ponto Mensal - CALTRAB', 14, 15);
        doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(40, 40, 40);
        var y = 21;
        parametros().forEach(function (p) { var ls = doc.splitTextToSize(pdfTexto(p[0] + ': ' + p[1]), 268); doc.text(ls, 14, y); y += ls.length * 4; });
        var linhas = linhasCartao();
        doc.autoTable({
          head: [CAB_CARTAO], body: linhas.map(function (l) { return l.cel.map(pdfTexto); }), startY: y + 2,
          styles: { fontSize: 6.8, halign: 'center', cellPadding: 1.1 }, headStyles: { fillColor: AZUL, textColor: 255, fontSize: 6.8 },
          columnStyles: { 0: { halign: 'left', cellWidth: 17 }, 1: { cellWidth: 9 }, 2: { halign: 'left', cellWidth: 62 } },
          didParseCell: function (dt) { if (dt.section !== 'body') return; var l = linhas[dt.row.index]; if (l.tipo !== 'dia') { dt.cell.styles.fontStyle = 'bold'; dt.cell.styles.fillColor = CLARO; } else if (l.d.repouso) dt.cell.styles.fillColor = [255, 248, 225]; }
        });
        var V = ultimo.valores;
        if (V) {
          doc.addPage();
          var metodo = $('js-metodo-pdf').value === '2' ? V.m2 : V.m1;
          titulo('Valores do período - ' + ($('js-metodo-pdf').value === '2' ? 'Método 2 (noturno em todas as horas noturnas)' : 'Método 1 (noturno só nas horas normais)'), 15);
          doc.setFontSize(8.5);
          doc.text(pdfTexto('Valor da hora: ' + fmtR(ultimo.par.remuneracao) + ' / ' + String(ultimo.par.divisor).replace('.', ',') + ' = ' + fmtR(V.vh) + ' · Adicional noturno ' + Math.round(ultimo.par.adNot * 100) + '% · folga e feriado ' + Math.round(ultimo.par.adFolga * 100) + '% · intervalos ' + Math.round(ultimo.par.adIntervalo * 100) + '%'), 14, 21);
          var lv = linhasValores(metodo);
          doc.autoTable({ head: [['Parcela', 'Horas', 'Fator', 'Valor']], body: lv.map(function (r) { return r.map(pdfTexto); }), startY: 25, margin: { left: 14 }, tableWidth: 190,
            styles: { fontSize: 8, cellPadding: 1.6 }, headStyles: { fillColor: AZUL, textColor: 255 }, columnStyles: { 0: { cellWidth: 120 }, 3: { halign: 'right' } },
            didParseCell: function (dt) { if (dt.section === 'body' && /^(Subtotal|Total|FGTS)/.test(lv[dt.row.index][0])) { dt.cell.styles.fontStyle = 'bold'; dt.cell.styles.fillColor = CLARO; } } });
          var yv = doc.lastAutoTable.finalY + 5;
          doc.setFontSize(7.5);
          doc.text(doc.splitTextToSize(pdfTexto('Cada linha = horas x valor da hora x fator. Intervalos suprimidos: natureza indenizatória (art. 71, § 4º, da CLT), fora do DSR e do FGTS. Reflexos em férias, 13º e aviso prévio não incluídos.'), 268), 14, yv);
        }
        // Auditoria
        doc.addPage();
        var A = ultimo.aud;
        titulo('Relatório de auditoria preventiva - ' + RISCO[A.risco], 15);
        var corpoA = A.achados.map(function (x) { return [(x.risco === 'alto' ? 'Alto' : 'Médio'), x.titulo, x.qtd + (x.dias.length ? '\nDias: ' + x.dias.join(', ') : '') + (x.valor ? '\nValor estimado: ' + fmtR(x.valor) : ''), x.fundamento, x.recomendacao].map(pdfTexto); });
        if (!corpoA.length) corpoA = [['-', 'Nenhum achado', '', '', '']];
        doc.autoTable({ head: [['Risco', 'Achado', 'Ocorrência', 'Fundamento', 'Recomendação']], body: corpoA, startY: 20, styles: { fontSize: 7.3, cellPadding: 1.6, valign: 'top' }, headStyles: { fillColor: AZUL, textColor: 255 },
          columnStyles: { 0: { cellWidth: 14 }, 1: { cellWidth: 45 }, 2: { cellWidth: 62 }, 3: { cellWidth: 52 } } });
        var ya = doc.lastAutoTable.finalY + 6;
        if (ultimo.avisos.length) {
          if (ya > 175) { doc.addPage(); ya = 16; }
          titulo('Pontos de atenção', ya); ya += 5; doc.setFontSize(7.8);
          ultimo.avisos.forEach(function (a) { var ls = doc.splitTextToSize(pdfTexto('- ' + a), 268); if (ya + ls.length * 3.6 > 196) { doc.addPage(); ya = 16; } doc.text(ls, 14, ya); ya += ls.length * 3.6; });
        }
        if (ya > 186) { doc.addPage(); ya = 16; }
        doc.setFontSize(7.5); doc.setTextColor(90, 90, 90);
        doc.text(doc.splitTextToSize('Apuração gerada no Cartão de Ponto Mensal do CALTRAB a partir das marcações informadas. A auditoria aponta riscos a partir do cartão e não atesta conformidade perante a fiscalização. Não constitui consultoria jurídica.', 268), 14, ya + 4);
        doc.save(nomeArquivo('pdf'));
        CALTRAB_Track.evento('exportar', { formato: 'pdf' });
      } catch (e) { falhaExport('Não foi possível gerar o PDF. Tente novamente.'); }
    });
  }
  function exportarExcel() {
    if (!ultimo) return;
    limparErro('js-erro-exportar');
    carregarXLSX(function () {
      try {
        var X = window.XLSX, wb = X.utils.book_new();
        var aoa = [['Cartão de Ponto Mensal - CALTRAB'], []];
        parametros().forEach(function (p) { aoa.push(p); });
        aoa.push([]); aoa.push(CAB_CARTAO.concat(['Trabalhadas (decimal)', 'Extras diurnas (decimal)', 'Extras noturnas (decimal)']));
        linhasCartao().forEach(function (l) {
          var extra = l.tipo === 'dia' && !l.d.vazio ? [+(l.d.trab / 60).toFixed(2), +(l.d.hd / 60).toFixed(2), +(l.d.hn / 60).toFixed(2)] : [];
          aoa.push(l.cel.concat(extra));
        });
        if (ultimo.avisos.length) { aoa.push([]); aoa.push(['Pontos de atenção']); ultimo.avisos.forEach(function (a) { aoa.push([a]); }); }
        var ws = X.utils.aoa_to_sheet(aoa);
        ws['!cols'] = [{ wch: 30 }, { wch: 8 }, { wch: 44 }].concat(CAB_CARTAO.slice(3).map(function () { return { wch: 13 }; })).concat([{ wch: 12 }, { wch: 12 }, { wch: 12 }]);
        X.utils.book_append_sheet(wb, ws, 'Cartão');
        var V = ultimo.valores;
        if (V) {
          var av = [['Valores do período'], ['Valor da hora', fmtR(ultimo.par.remuneracao) + ' / ' + String(ultimo.par.divisor).replace('.', ',') + ' = ' + fmtR(V.vh)], [], ['Método 1 - noturno só nas horas normais'], ['Parcela', 'Horas', 'Fator', 'Valor']];
          linhasValores(V.m1).forEach(function (r) { av.push(r); });
          av.push([]); av.push(['Método 2 - noturno em todas as horas noturnas']); av.push(['Parcela', 'Horas', 'Fator', 'Valor']);
          linhasValores(V.m2).forEach(function (r) { av.push(r); });
          av.push([]); av.push(['Os dois métodos chegam ao mesmo total (OJ 97 da SDI-1 do TST). Intervalos suprimidos: natureza indenizatória, fora do DSR e do FGTS.']);
          var wv = X.utils.aoa_to_sheet(av); wv['!cols'] = [{ wch: 70 }, { wch: 12 }, { wch: 10 }, { wch: 16 }];
          X.utils.book_append_sheet(wb, wv, 'Valores');
        }
        var A = ultimo.aud, aa = [['Auditoria preventiva', RISCO[A.risco]], [], ['Risco', 'Achado', 'Ocorrência', 'Dias', 'Valor estimado', 'Fundamento', 'Recomendação']];
        A.achados.forEach(function (x) { aa.push([x.risco === 'alto' ? 'Alto' : 'Médio', x.titulo, x.qtd, x.dias.join(', '), x.valor ? fmtR(x.valor) : '', x.fundamento, x.recomendacao]); });
        aa.push([]); aa.push(['A auditoria aponta riscos a partir do cartão informado e não atesta conformidade perante a fiscalização. Não constitui consultoria jurídica.']);
        var wa = X.utils.aoa_to_sheet(aa); wa['!cols'] = [{ wch: 8 }, { wch: 40 }, { wch: 30 }, { wch: 40 }, { wch: 14 }, { wch: 50 }, { wch: 80 }];
        X.utils.book_append_sheet(wb, wa, 'Auditoria');
        X.writeFile(wb, nomeArquivo('xlsx'));
        CALTRAB_Track.evento('exportar', { formato: 'excel' });
      } catch (e) { falhaExport('Não foi possível gerar a planilha. Tente novamente.'); }
    });
  }

  /* ---------- componentes da página ---------- */
  function iniciarDarkMode() {
    var wrap = $('caltrab-wrapper'), btn = $('js-dark-mode-toggle');
    function aplicar(ativo) { wrap.classList.toggle('dark-mode', ativo); btn.innerHTML = ativo ? SVG_SOL : SVG_LUA; }
    aplicar(CALTRAB_Storage.get('caltrab_dark_mode') === '1');
    btn.addEventListener('click', function () { var ativo = !wrap.classList.contains('dark-mode'); aplicar(ativo); CALTRAB_Storage.set('caltrab_dark_mode', ativo ? '1' : '0'); });
  }
  function iniciarFAQ() {
    var perguntas = document.querySelectorAll('#caltrab-wrapper .faq-pergunta');
    function alternar(p) {
      var abrir = !p.classList.contains('aberta');
      for (var i = 0; i < perguntas.length; i++) { perguntas[i].classList.remove('aberta'); perguntas[i].setAttribute('aria-expanded', 'false'); perguntas[i].nextElementSibling.style.maxHeight = null; }
      if (abrir) { p.classList.add('aberta'); p.setAttribute('aria-expanded', 'true'); var r = p.nextElementSibling; r.style.maxHeight = r.scrollHeight + 'px'; }
    }
    for (var i = 0; i < perguntas.length; i++) {
      perguntas[i].addEventListener('click', function () { alternar(this); });
      perguntas[i].addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); alternar(this); } });
    }
  }
  function iniciarScrollTop() {
    var btn = $('js-scroll-top');
    window.addEventListener('scroll', function () { btn.classList.toggle('visivel', window.scrollY > 400); }, { passive: true });
    btn.addEventListener('click', function () { window.scrollTo({ top: 0, behavior: 'smooth' }); });
  }

  /* ---------- inicialização ---------- */
  function iniciar() {
    if (!$('caltrab-wrapper')) return;
    iniciarDarkMode(); iniciarAbas(); iniciarFAQ(); iniciarScrollTop();
    montarFechamento(); montarJornada(); montarLote();
    var salvo = null;
    try { salvo = JSON.parse(CALTRAB_Storage.get(CH_PERFIL) || 'null'); } catch (e) { salvo = null; }
    if (!aplicarPerfil(salvo)) { montarFaixas([{ ate: '', ad: 50 }]); aplicarModelo(); }
    atualizarVisibilidade(); avisoJornada();
    var h = hoje(), comp = h < new Date(2026, 0, 1, 12, 0, 0) ? '2026-01' : h.getFullYear() + '-' + dois(h.getMonth() + 1);
    $('js-competencia').value = comp;
    montarPeriodo();

    $('js-tutorial-btn').addEventListener('click', function () {
      ativarAba('js-aba-cartao', false);
      var alvo = $(this.getAttribute('data-target'));
      if (alvo) alvo.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    ['js-competencia', 'js-fechamento', 'js-inicio-semana'].forEach(function (id) { $(id).addEventListener('change', function () { montarPeriodo(); gravarPerfil(); }); });
    $('js-btn-calcular').addEventListener('click', calcular);
    $('js-btn-modelo').addEventListener('click', aplicarModelo);
    $('js-btn-atalho-jornada').addEventListener('click', function () {
      limparErro('js-erro-jornada');
      var v = MOTOR.lerHora($('js-atalho-jornada').value);
      if (v === null || isNaN(v) || v > 720) { erroCampo('js-atalho-jornada', 'js-erro-jornada', 'Informe a jornada em hh:mm, até 12:00.'); return; }
      for (var w = 1; w <= 5; w++) $('js-jornada-' + w).value = MOTOR.fmt(v);
      avisoJornada(); invalidarResultado(); agendarGravacao();
    });
    $('js-btn-faixa-mais').addEventListener('click', function () { var f = faixasDaTela(); if (f.length >= 4) return; if (f.length >= 1 && !f[f.length - 1].ate) f[f.length - 1].ate = f.length === 1 ? '02:00' : ''; f.push({ ate: '', ad: Math.min(100, f[f.length - 1].ad + 30) }); montarFaixas(f); atualizarVisibilidade(); invalidarResultado(); agendarGravacao(); });
    $('js-btn-faixa-menos').addEventListener('click', function () { var f = faixasDaTela(); if (f.length <= 1) return; f.pop(); montarFaixas(f); atualizarVisibilidade(); invalidarResultado(); agendarGravacao(); });
    $('js-faixa-base').addEventListener('change', function () { montarFaixas(faixasDaTela()); });
    $('js-btn-lote-folgas').addEventListener('click', marcarFolgasLote);
    $('js-btn-lote-vazios').addEventListener('click', function () { lotePreencher(false); });
    $('js-btn-lote-todos').addEventListener('click', function () { lotePreencher(true); });
    $('js-btn-lote-limpar').addEventListener('click', loteLimpar);
    $('js-btn-lote-importar').addEventListener('click', loteImportar);
    $('js-btn-lote-sim').addEventListener('click', function () { var a = acaoPendente; fecharConfirma(); if (a) a(); });
    $('js-btn-lote-nao').addEventListener('click', fecharConfirma);
    $('js-btn-perfil-exportar').addEventListener('click', exportarPerfil);
    $('js-perfil-arquivo').addEventListener('change', importarPerfil);
    $('js-btn-apagar-dados').addEventListener('click', apagarDados);
    $('js-btn-pdf').addEventListener('click', exportarPDF);
    $('js-btn-excel').addEventListener('click', exportarExcel);
    ['js-fer-paixao', 'js-fer-corpus', 'js-fer-carnaval'].forEach(function (id) { $(id).addEventListener('change', reaplicarFeriados); });
    ['js-fer-estadual', 'js-fer-municipais'].forEach(function (id) { $(id).addEventListener('change', function () { if (validarFeriados()) reaplicarFeriados(); }); });
    $('js-trabalhador').addEventListener('change', function () { if (this.value !== 'urbano' && +$('js-adicional-noturno').value < 25) $('js-adicional-noturno').value = '25'; });
    $('js-limite-semanal').addEventListener('change', avisoJornada);

    var wrap = $('caltrab-wrapper');
    wrap.addEventListener('input', function (ev) {
      var el = ev.target;
      if (!el.classList) return;
      if (el.classList.contains('caltrab-hora')) {
        el.value = formatarHora(el.value);
        el.classList.remove('calc-input-erro');
        /* Com o horário inteiro digitado, o cursor vai sozinho ao campo seguinte:
           uma jornada de quatro marcações sai em dezesseis toques, sem o mouse. */
        if (el.value.length === 5) { proximaHora(el); }
      }
      var m = el.id ? /^js-m\d-(\d+)$/.exec(el.id) : null;
      if (m) { limparErro('js-erro-linha-' + m[1]); invalidarResultado(); agendarGravacao(); return; }
      if (/^js-jornada-\d$/.test(el.id)) { limparErro('js-erro-jornada'); avisoJornada(); }
      if (el.id === 'js-remuneracao') { el.value = el.value.replace(/[^\d.,]/g, ''); el.classList.remove('calc-input-erro'); limparErro('js-erro-remuneracao'); }
      if (el.id === 'js-divisor-valor') { el.classList.remove('calc-input-erro'); limparErro('js-erro-divisor'); }
      if (el.id === 'js-adicional-intervalo') { el.classList.remove('calc-input-erro'); limparErro('js-erro-adicional-intervalo'); }
      if (el.id === 'js-limite-legal') limparErro('js-erro-limite-legal');
      if (el.id === 'js-intervalo-max-valor') limparErro('js-erro-intervalo-max');
      if (/^js-faixa-ate-/.test(el.id)) limparErro('js-erro-faixas');
      if (/^js-contrato-/.test(el.id) || el.id === 'js-atalho-jornada') limparErro('js-erro-jornada');
      if (/^js-lote-m\d$/.test(el.id)) limparErro('js-erro-lote');
      if (el.closest && el.closest('.config-grupo') && !el.closest('.lote-bloco')) { invalidarResultado(); agendarGravacao(); }
    });
    wrap.addEventListener('change', function (ev) {
      var el = ev.target;
      var m = el.id ? /^js-(folga|feriado|comp)-(\d+)$/.exec(el.id) : null;
      if (m) { var n = m[2]; $('js-comp-' + n).disabled = !$('js-feriado-' + n).checked; if (!$('js-feriado-' + n).checked) $('js-comp-' + n).checked = false; $('js-linha-' + n).classList.toggle('repouso', repousoLinha(+n)); invalidarResultado(); agendarGravacao(); return; }
      if (el.closest && el.closest('.config-grupo') && !el.closest('.lote-bloco')) { atualizarVisibilidade(); invalidarResultado(); agendarGravacao(); }
    });
    wrap.addEventListener('focusout', function (ev) {
      var el = ev.target;
      if (!el.classList || !el.classList.contains('caltrab-hora') || !el.value || /^js-faixa-ate-/.test(el.id)) return;
      var v = MOTOR.lerHora(el.value);
      if (v !== null && isNaN(v)) {
        el.classList.add('calc-input-erro');
        var m = /^js-m\d-(\d+)$/.exec(el.id);
        if (m) mostrarErro('js-erro-linha-' + m[1], 'Horário inválido. Use hh:mm, de 00:00 a 23:59.');
      }
    });
    $('js-remuneracao').addEventListener('blur', function () { var v = lerMoeda(this.value); if (v && !isNaN(v)) this.value = fmtR(v).replace('R$ ', ''); });
    $('js-ponto-linhas').addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('.ponto-copiar') : null;
      if (b) copiarAnterior(+b.getAttribute('data-idx'));
    });
  }

  caltrabReady(iniciar);
  return { calcular: calcular, exportarPDF: exportarPDF, exportarExcel: exportarExcel, motor: MOTOR, ativarAba: ativarAba };
})();
