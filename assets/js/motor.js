/* ===== MOTOR DE CÁLCULO — Cartão de Ponto Mensal (CALTRAB) =====
   Base: motor da calculadora semanal v2.0, estendido ao período de fechamento.
   Unidade interna: 1/7 de minuto (inteiro, sem erro de arredondamento).
   Minuto diurno = 7 unidades. Minuto noturno com redução = 8 unidades (60 / 52,5 = 8/7).
   Sem redução (ou trabalho rural), o minuto noturno também vale 7. */
var MOTOR = (function () {
  'use strict';
  var U = 7;
  var EC141 = Date.UTC(2026, 11, 16);   // 16/12/2026 — 42 horas e dois repousos
  var EC141_40H = Date.UTC(2027, 11, 16); // 16/12/2027 — 40 horas

  /* ---------- utilitários ---------- */
  function lerHora(txt) {
    if (txt === null || txt === undefined) return null;
    var s = String(txt).trim();
    if (s === '') return null;
    var m = /^(\d{1,2}):(\d{2})$/.exec(s);
    if (!m) return NaN;
    var h = +m[1], mi = +m[2];
    if (h > 23 || mi > 59) return NaN;
    return h * 60 + mi;
  }
  function fmt(min) {
    var neg = min < 0; min = Math.abs(Math.round(min));
    var h = Math.floor(min / 60), m = min % 60;
    return (neg ? '-' : '') + (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
  }
  function uParaMin(u) { return Math.round(u / U); }
  function c2(v) { return Math.round(v * 100 + 1e-9) / 100; }
  function diaUTC(d) { return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()); }

  /* ---------- feriados nacionais ---------- */
  function pascoa(ano) {
    var a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4;
    var f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
    var h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
    var l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    var mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(ano, mes - 1, dia, 12, 0, 0);
  }
  /* Retorna { 'AAAA-MM-DD': 'nome' } para o ano. op: { paixao, carnaval, corpus } */
  function feriadosNacionais(ano, op) {
    op = op || {};
    var out = {};
    function chave(d) { return d.getFullYear() + '-' + (d.getMonth() < 9 ? '0' : '') + (d.getMonth() + 1) + '-' + (d.getDate() < 10 ? '0' : '') + d.getDate(); }
    function fixo(m, d, nome) { out[chave(new Date(ano, m - 1, d, 12, 0, 0))] = nome; }
    function movel(desloc, nome) { var p = pascoa(ano); out[chave(new Date(p.getFullYear(), p.getMonth(), p.getDate() + desloc, 12, 0, 0))] = nome; }
    fixo(1, 1, 'Confraternização Universal');
    fixo(4, 21, 'Tiradentes');
    fixo(5, 1, 'Dia do Trabalho');
    fixo(9, 7, 'Independência do Brasil');
    fixo(10, 12, 'Nossa Senhora Aparecida');
    fixo(11, 2, 'Finados');
    fixo(11, 15, 'Proclamação da República');
    fixo(11, 20, 'Dia Nacional de Zumbi e da Consciência Negra');
    fixo(12, 25, 'Natal');
    if (op.paixao) movel(-2, 'Sexta-feira da Paixão');
    if (op.carnaval) { movel(-48, 'Carnaval (segunda-feira)'); movel(-47, 'Carnaval (terça-feira)'); }
    if (op.corpus) movel(60, 'Corpus Christi');
    return out;
  }

  /* ---------- período noturno ---------- */
  var NOTURNO = { urbano: [1320, 300], lavoura: [1260, 300], pecuaria: [1200, 240] };
  function janelas(trab) {
    var n = NOTURNO[trab] || NOTURNO.urbano, ini = n[0], fim = n[1];
    return { lista: [[ini - 1440, fim], [ini, fim + 1440], [ini + 1440, fim + 2880]], dia: ini - fim };
  }
  function fatiar(ini, fim, J, disp) {
    var cortes = [ini, fim];
    J.lista.forEach(function (j) {
      if (j[0] > ini && j[0] < fim) cortes.push(j[0]);
      if (j[1] > ini && j[1] < fim) cortes.push(j[1]);
    });
    cortes.sort(function (a, b) { return a - b; });
    var out = [];
    for (var i = 0; i < cortes.length - 1; i++) {
      var a = cortes[i], b = cortes[i + 1];
      if (b <= a) continue;
      var meio = (a + b) / 2;
      var not = J.lista.some(function (j) { return meio > j[0] && meio < j[1]; });
      out.push({ ini: a, fim: b, tipo: not ? 'N' : 'D', disp: !!disp });
    }
    return out;
  }
  function dividir(p, capU) { // corta o pedaço p depois de capU unidades
    var f = p.u / (p.fim - p.ini), corte = p.ini + capU / f;
    var a = { ini: p.ini, fim: corte, tipo: p.tipo, disp: p.disp, u: capU, classe: p.classe };
    var b = { ini: corte, fim: p.fim, tipo: p.tipo, disp: p.disp, u: p.u - capU, classe: p.classe };
    return [a, b];
  }

  var NOMES_MARC = ['entrada', 'saída para a 1ª pausa', 'retorno da 1ª pausa', 'saída para a 2ª pausa', 'retorno da 2ª pausa', 'saída'];

  /* =========================================================
     DIA
     reg: { m: [E, S1, R1, S2, R2, X] (texto hh:mm), folga, feriado, dow }
     ctx: { limiteDia (min), contrato: {e, x} | null }
     ========================================================= */
  function calcularDia(reg, op, ctx) {
    var r = { vazio: false, folga: !!reg.folga, feriado: !!reg.feriado, repouso: !!(reg.folga || reg.feriado), erros: [], avisos: [], pedacos: [],
      prorrog: { candidata: false, recomendada: false, aplicada: false, u: 0 }, dispMin: 0, intraSupMin: 0, intraDevido: 0, intraUsuf: 0, pausasMin: 0,
      tolerancia: { modo: op.tolerancia, aplicada: false, excedeu: false, desprezadoU: 0 } };
    var m = (reg.m || []).map(lerHora);
    while (m.length < 6) m.push(null);
    if (m.every(function (v) { return v === null; })) { r.vazio = true; return r; }
    m.forEach(function (v, i) { if (v !== null && isNaN(v)) r.erros.push('Horário de ' + NOMES_MARC[i] + ' inválido. Use hh:mm, de 00:00 a 23:59.'); });
    if (r.erros.length) return r;
    if (m[0] === null) r.erros.push('Informe o horário de entrada.');
    if (m[5] === null) r.erros.push('Informe o horário de saída.');
    if ((m[1] === null) !== (m[2] === null)) r.erros.push('Informe a saída e o retorno da 1ª pausa, ou deixe os dois em branco.');
    if ((m[3] === null) !== (m[4] === null)) r.erros.push('Informe a saída e o retorno da 2ª pausa, ou deixe os dois em branco.');
    if (r.erros.length) return r;

    // Sequência na ordem do relógio, com virada da meia-noite
    var crus = [m[0]];
    if (m[1] !== null) { crus.push(m[1]); crus.push(m[2]); }
    if (m[3] !== null) { crus.push(m[3]); crus.push(m[4]); }
    crus.push(m[5]);
    var seq = [crus[0]];
    for (var i = 1; i < crus.length; i++) {
      var v = crus[i], ant = seq[seq.length - 1];
      while (v < ant) v += 1440;
      seq.push(v);
    }
    // Período de entrada igual à saída vale zero; no início ou no fim, descarta também a pausa vizinha
    while (seq.length > 2 && seq[seq.length - 1] === seq[seq.length - 2]) seq.splice(seq.length - 2, 2);
    while (seq.length > 2 && seq[0] === seq[1]) seq.splice(0, 2);
    var e = seq[0], x = seq[seq.length - 1];
    if (x - e >= 1440) { r.erros.push('Os horários somam 24 horas ou mais. Confira a sequência das marcações.'); return r; }
    if (x === e) { r.erros.push('Entrada e saída no mesmo horário: não há tempo trabalhado.'); return r; }

    // Tolerância legal por marcação (art. 58, § 1º): só 1ª entrada e última saída
    if (op.tolerancia === 'marcacao' && !r.repouso && ctx.contrato && ctx.contrato.e !== null && ctx.contrato.x !== null) {
      var ce = ctx.contrato.e, cx = ctx.contrato.x;
      while (ce < e - 720) ce += 1440;
      while (ce > e + 720) ce -= 1440;
      while (cx <= ce) cx += 1440;
      var vE = Math.abs(ce - e), vX = Math.abs(x - cx);
      r.tolerancia.variacao = vE + vX;
      if (vE <= 5 && vX <= 5 && vE + vX <= 10) {
        if (vE || vX) r.tolerancia.aplicada = true;
        seq[0] = ce; seq[seq.length - 1] = cx; e = ce; x = cx;
        for (var q = 1; q < seq.length - 1; q++) { if (seq[q] < e) seq[q] = e; if (seq[q] > x) seq[q] = x; }
      } else {
        r.tolerancia.excedeu = true;
      }
    }

    // Períodos de trabalho e pausas
    var trabalhos = [], pausas = [];
    for (var k = 0; k < seq.length - 1; k++) {
      if (k % 2 === 0) trabalhos.push([seq[k], seq[k + 1]]);
      else if (seq[k + 1] > seq[k]) pausas.push([seq[k], seq[k + 1]]); // saída = retorno: trabalho direto
    }
    var trabTotal = trabalhos.reduce(function (s, t) { return s + (t[1] - t[0]); }, 0);
    if (trabTotal <= 0) { r.erros.push('As pausas ocupam toda a jornada: não há tempo trabalhado.'); return r; }
    r.e = e; r.x = x;
    r.turnos = trabalhos.filter(function (t) { return t[1] > t[0]; }).length;
    r.pausasMin = pausas.reduce(function (s, p) { return s + (p[1] - p[0]); }, 0);

    var J = janelas(op.trabalhador);
    var reduz = op.reducao && (op.trabalhador || 'urbano') === 'urbano';
    var fNot = reduz ? 8 : 7;
    function unidades(lista) { return lista.reduce(function (s, p) { return s + (p.fim - p.ini) * (p.tipo === 'D' ? 7 : fNot); }, 0); }

    var pedTrab = [];
    trabalhos.forEach(function (t) { if (t[1] > t[0]) pedTrab = pedTrab.concat(fatiar(t[0], t[1], J, false)); });
    var efetivoU = unidades(pedTrab), efetivoMin = efetivoU / U;

    // Intervalo intrajornada (art. 71) pela jornada efetivamente realizada, em horas legais (IRR Tema 285)
    var devido = 0, maximo = 0;
    if (efetivoMin > 360) { devido = 60; maximo = op.intervaloMax || 120; }
    else if (efetivoMin > 240) { devido = 15; maximo = 15; }
    var maior = -1;
    pausas.forEach(function (p, idx) { if (maior < 0 || (p[1] - p[0]) > (pausas[maior][1] - pausas[maior][0])) maior = idx; });
    var usufruido = maior >= 0 ? pausas[maior][1] - pausas[maior][0] : 0;
    r.intraDevido = devido; r.intraUsuf = usufruido;
    r.intraSupMin = Math.max(0, devido - usufruido);
    // Súmula 118: demais pausas e o excesso do intervalo sobre o máximo = tempo à disposição
    var dispIntervalos = [];
    pausas.forEach(function (p, idx) {
      if (idx === maior) { if (p[1] - p[0] > maximo) dispIntervalos.push([p[0] + maximo, p[1]]); }
      else dispIntervalos.push([p[0], p[1]]);
    });
    r.dispMin = dispIntervalos.reduce(function (s, p) { return s + (p[1] - p[0]); }, 0);
    r.dispComputado = !!op.s118;
    var pedacos = pedTrab.slice();
    if (op.s118) dispIntervalos.forEach(function (p) { pedacos = pedacos.concat(fatiar(p[0], p[1], J, true)); });
    pedacos.sort(function (a, b) { return a.ini - b.ini; });

    var relogio = 0, notRel = 0;
    pedacos.forEach(function (p) { relogio += p.fim - p.ini; if (p.tipo === 'N') notRel += p.fim - p.ini; });
    r.relogioMin = relogio; r.noturnoRelogioMin = notRel;

    // Prorrogação (Súmula 60, II): só horas DEPOIS do fim da janela noturna em que houve trabalho
    // Modos: recomendacao (predominância acima do percentual), aplicar, nao,
    // integral (jornada cobriu todo o período noturno — leitura literal) e entrada (início até o horário-limite)
    var candidatos = [], porJanela = [];
    J.lista.forEach(function (j) {
      var trabalhou = pedacos.some(function (p) { return p.tipo === 'N' && p.ini >= j[0] && p.fim <= j[1]; });
      if (!trabalhou) return;
      var prox = j[1] + J.dia, lista = [];
      pedacos.forEach(function (p) { if (p.tipo === 'D' && p.ini >= j[1] && p.fim <= prox && candidatos.indexOf(p) < 0) { candidatos.push(p); lista.push(p); } });
      if (lista.length) porJanela.push({ j: j, pedacos: lista, integral: e <= j[0] && x >= j[1] });
    });
    var pct = op.prorrogPct === undefined ? 50 : op.prorrogPct;
    var limEnt = op.prorrogEntrada === undefined ? 1440 : op.prorrogEntrada;
    var relEnt = ((e % 1440) - 720 + 1440) % 1440, relLim = (((limEnt - 720) % 1440) + 1440) % 1440;
    r.prorrog.candidata = candidatos.length > 0;
    r.prorrog.percentualNoturno = relogio ? notRel / relogio : 0;
    r.prorrog.recomendada = r.prorrog.candidata && notRel * 100 > pct * relogio;
    r.prorrog.modo = op.prorrogModo;
    var aplicaveis = porJanela.filter(function (w) {
      switch (op.prorrogModo) {
        case 'aplicar': return true;
        case 'recomendacao': return r.prorrog.recomendada;
        case 'integral': return w.integral;
        case 'entrada': return relEnt <= relLim;
        default: return false;
      }
    });
    r.prorrog.integral = porJanela.some(function (w) { return w.integral; });
    r.prorrog.entradaOk = relEnt <= relLim;
    r.prorrog.aplicada = aplicaveis.length > 0;
    aplicaveis.forEach(function (w) { w.pedacos.forEach(function (p) { p.tipo = 'P'; }); });

    var total = 0, prorU = 0;
    pedacos.forEach(function (p) { p.u = (p.fim - p.ini) * (p.tipo === 'D' ? 7 : fNot); total += p.u; if (p.tipo === 'P') prorU += p.u; });
    r.prorrog.u = prorU; r.totalU = total; r.efetivoU = efetivoU;

    if (r.repouso) {
      pedacos.forEach(function (p) { p.classe = 'folga'; });
      r.pedacos = pedacos;
    } else {
      var cap = ctx.limiteDia * U, final = [];
      pedacos.forEach(function (p) {
        if (cap >= p.u) { p.classe = 'normal'; cap -= p.u; final.push(p); return; }
        if (cap > 0) { var pr = dividir(p, cap); pr[0].classe = 'normal'; pr[1].classe = 'he'; final.push(pr[0], pr[1]); cap = 0; return; }
        p.classe = 'he'; final.push(p);
      });
      r.pedacos = final;
      // Tolerância sobre o excesso diário (PJe-Calc ou simplificado): até o limite, desprezado; acima, conta inteiro
      var heU = 0;
      final.forEach(function (p) { if (p.classe === 'he') heU += p.u; });
      var limTol = op.tolerancia === 'pjecalc' ? Math.min(5 * Math.max(1, r.turnos), 10) : (op.tolerancia === 'simplificado' ? 10 : 0);
      if (limTol && heU > 0) {
        if (heU <= limTol * U) { final.forEach(function (p) { if (p.classe === 'he') p.classe = 'tol'; }); r.tolerancia.aplicada = true; r.tolerancia.desprezadoU = heU; }
        else r.tolerancia.excedeu = true;
      }
    }

    // Avisos do dia
    if (total > 600 * U) r.avisos.push('Jornada de ' + fmt(uParaMin(total)) + ': acima de 10 horas (8 normais + 2 extras do art. 59 da CLT).');
    if (r.intraSupMin) r.avisos.push('Intervalo intrajornada de ' + fmt(usufruido) + ' para jornada de ' + fmt(Math.round(efetivoMin)) + ': devido ' + fmt(devido) + ', suprimido ' + fmt(r.intraSupMin) + ' (art. 71 da CLT).');
    if (maior >= 0 && (pausas[maior][0] - e < 60 || x - pausas[maior][1] < 60) && devido) r.avisos.push('Intervalo muito próximo do início ou do fim da jornada: confira se cumpre a finalidade de descanso (art. 71 da CLT).');
    if (r.dispMin) r.avisos.push('Pausa não prevista em lei ou intervalo acima do máximo: ' + fmt(r.dispMin) + ' de tempo à disposição (Súmula 118 do TST)' + (op.s118 ? ', computado na jornada.' : ', não computado por opção.'));
    if (devido === 60 && usufruido > (op.intervaloMax || 120) && (op.intervaloMax || 120) > 120) r.avisos.push('Intervalo acima de 2 horas: só vale com acordo escrito ou norma coletiva (art. 71 da CLT).');
    return r;
  }

  /* ---------- soma por classe ---------- */
  function somaClasse(d) {
    var c = { ndU: 0, nnU: 0, hdU: 0, hnU: 0, heDiaU: 0, heSemU: 0, fdU: 0, fnU: 0, tolU: 0 };
    d.pedacos.forEach(function (p) {
      var not = p.tipo !== 'D';
      if (p.classe === 'folga') { if (not) c.fnU += p.u; else c.fdU += p.u; }
      else if (p.classe === 'normal') { if (not) c.nnU += p.u; else c.ndU += p.u; }
      else if (p.classe === 'tol') c.tolU += p.u;
      else { if (not) c.hnU += p.u; else c.hdU += p.u; if (p.classe === 'he') c.heDiaU += p.u; else c.heSemU += p.u; }
    });
    return c;
  }

  /* ---------- faixas escalonadas ---------- */
  function faixaDe(acumU, lista) {
    for (var i = 0; i < lista.length; i++) { if (lista[i].ate === null || acumU < lista[i].ate * U) return i; }
    return lista.length - 1;
  }
  function distribuir(p, acum, lista, alvo) { // reparte o pedaço p pelas faixas a partir do acumulado
    var resto = p.u, not = p.tipo !== 'D';
    while (resto > 0) {
      var f = faixaDe(acum.u, lista);
      var teto = lista[f].ate === null ? Infinity : lista[f].ate * U - acum.u;
      var parte = Math.min(resto, teto);
      if (not) alvo[f].nU += parte; else alvo[f].dU += parte;
      acum.u += parte; resto -= parte;
    }
  }

  /* =========================================================
     PERÍODO
     dias: [{ data: Date (12h), m: [...6], folga, feriado }]
     op: ver documentação no app
     ========================================================= */
  function calcularPeriodo(dias, op) {
    var faixas = (op.faixas && op.faixas.lista && op.faixas.lista.length) ? op.faixas.lista : [{ ate: null, ad: 0.5 }];
    var baseFaixa = (op.faixas && op.faixas.base) || 'dia';
    var usaSemanal = op.criterio === 'justica' || !!op.semanalFolha;
    var res = { dias: [], diasComErro: [], semanas: [], avisos: [] };

    dias.forEach(function (reg, i) {
      var dow = reg.data.getDay();
      var limiteDia = op.criterio === 'justica' ? op.limiteLegal : op.jornadaDia[dow];
      var contrato = op.contrato ? op.contrato[dow] : null;
      var d = calcularDia({ m: reg.m, folga: reg.folga, feriado: reg.feriado }, op, { limiteDia: limiteDia, contrato: contrato });
      d.data = reg.data; d.dow = dow; d.idx = i; d.limiteDia = limiteDia;
      d.marcTexto = (reg.m || []).map(function (s) { return String(s || '').trim(); }).join('|');
      res.dias.push(d);
      if (d.erros.length) res.diasComErro.push(i);
    });
    if (res.diasComErro.length) return res;

    // Semanas: seguem o início escolhido e atravessam o mês civil
    var inicioSem = op.inicioSemana === 0 ? 0 : 1;
    var semanas = [], atual = null;
    res.dias.forEach(function (d) {
      if (!atual || d.dow === inicioSem) { atual = { dias: [] }; semanas.push(atual); }
      atual.dias.push(d);
    });
    semanas.forEach(function (s) {
      var prim = s.dias[0].data, desloc = (prim.getDay() - inicioSem + 7) % 7;
      s.inicio = new Date(prim.getFullYear(), prim.getMonth(), prim.getDate() - desloc, 12, 0, 0);
      s.fim = new Date(s.inicio.getFullYear(), s.inicio.getMonth(), s.inicio.getDate() + 6, 12, 0, 0);
      s.completa = s.dias.length === 7;
      s.posEC = diaUTC(s.fim) >= EC141;
      // Limite semanal proporcional na semana partida: dias úteis presentes ÷ dias úteis da semana
      var uteisPres = s.dias.filter(function (d) { return !d.folga; }).length;
      var uteisAus = 0;
      if (!s.completa) {
        var presentes = {};
        s.dias.forEach(function (d) { presentes[d.dow] = true; });
        for (var w = 0; w < 7; w++) if (!presentes[w] && op.jornadaDia[w] > 0) uteisAus++;
      }
      var base = op.limiteSemanal;
      s.limiteBase = s.completa || (uteisPres + uteisAus) === 0 ? base : Math.round(base * uteisPres / (uteisPres + uteisAus));
      var redFer = 0;
      s.dias.forEach(function (d) { if (d.feriado && !d.folga) redFer += op.jornadaDia[d.dow]; });
      s.reducaoFeriado = redFer;
      s.limite = Math.max(0, s.limiteBase - redFer);
      s.usaSemanal = usaSemanal;
      s.excessoU = 0;
      if (usaSemanal) {
        var normalU = 0;
        s.dias.forEach(function (d) { if (!d.vazio) d.pedacos.forEach(function (p) { if (p.classe === 'normal') normalU += p.u; }); });
        var exc = normalU - s.limite * U;
        s.excessoU = Math.max(0, exc);
        for (var a = s.dias.length - 1; a >= 0 && exc > 0; a--) {
          var dd = s.dias[a];
          if (dd.vazio) continue;
          for (var k = dd.pedacos.length - 1; k >= 0 && exc > 0; k--) {
            var p = dd.pedacos[k];
            if (p.classe !== 'normal') continue;
            if (p.u <= exc) { p.classe = 'hes'; exc -= p.u; continue; }
            var pr = dividir(p, p.u - exc);
            pr[0].classe = 'normal'; pr[1].classe = 'hes';
            dd.pedacos.splice(k, 1, pr[0], pr[1]);
            exc = 0;
          }
        }
      }
    });
    res.semanas = semanas;

    // Faixas escalonadas: por dia (zera a cada dia) ou por mês (acumula no período)
    var acumMes = { u: 0 };
    function novoAlvo() { return faixas.map(function () { return { dU: 0, nU: 0 }; }); }
    res.dias.forEach(function (d) { d.faixasU = novoAlvo(); });
    semanas.forEach(function (s) {
      if (baseFaixa === 'mes') {
        s.dias.forEach(function (d) { if (!d.vazio && !d.repouso) d.pedacos.forEach(function (p) { if (p.classe === 'he') distribuir(p, acumMes, faixas, d.faixasU); }); });
        s.dias.forEach(function (d) { if (!d.vazio && !d.repouso) d.pedacos.forEach(function (p) { if (p.classe === 'hes') distribuir(p, acumMes, faixas, d.faixasU); }); });
      } else {
        s.dias.forEach(function (d) {
          if (d.vazio || d.repouso) return;
          var acum = { u: 0 };
          d.pedacos.forEach(function (p) { if (p.classe === 'he') distribuir(p, acum, faixas, d.faixasU); });
          d.pedacos.forEach(function (p) { if (p.classe === 'hes') distribuir(p, acum, faixas, d.faixasU); });
        });
      }
    });

    // Totais por dia (minutos arredondados por categoria) e do período
    var T = { trab: 0, nd: 0, nn: 0, hd: 0, hn: 0, heDia: 0, heSem: 0, fd: 0, fn: 0, tol: 0, disp: 0, prorrog: 0, relogio: 0,
      intraSup: 0, inter11: 0, inter35: 0, diasTrab: 0, diasRepousoTrab: 0, repousos: 0, diasUteis: 0, diasPeriodo: res.dias.length,
      faixas: faixas.map(function (f) { return { ad: f.ad, ate: f.ate, d: 0, n: 0 }; }) };
    res.dias.forEach(function (d) {
      if (d.folga || d.feriado) T.repousos++;
      if (d.vazio) return;
      var c = somaClasse(d);
      d.faixas = d.faixasU.map(function (f) { return { d: uParaMin(f.dU), n: uParaMin(f.nU) }; });
      d.hd = d.faixas.reduce(function (s, f) { return s + f.d; }, 0);
      d.hn = d.faixas.reduce(function (s, f) { return s + f.n; }, 0);
      d.nd = uParaMin(c.ndU); d.nn = uParaMin(c.nnU);
      d.heDia = uParaMin(c.heDiaU); d.heSem = uParaMin(c.heSemU);
      d.fd = uParaMin(c.fdU); d.fn = uParaMin(c.fnU); d.tol = uParaMin(c.tolU);
      d.trab = d.nd + d.nn + d.hd + d.hn + d.fd + d.fn + d.tol;
      d.prorrogMin = uParaMin(d.prorrog.u);
      d.disp = d.dispMin;
      T.trab += d.trab; T.nd += d.nd; T.nn += d.nn; T.hd += d.hd; T.hn += d.hn; T.heDia += d.heDia; T.heSem += d.heSem;
      T.fd += d.fd; T.fn += d.fn; T.tol += d.tol; T.disp += d.disp; T.prorrog += d.prorrogMin; T.relogio += d.relogioMin;
      T.intraSup += d.intraSupMin; T.diasTrab++;
      if (d.repouso) T.diasRepousoTrab++;
      d.faixas.forEach(function (f, i) { T.faixas[i].d += f.d; T.faixas[i].n += f.n; });
      if (!d.repouso && c.heDiaU > 120 * U) d.avisos.push('Mais de 2 horas extras no dia (limite do art. 59 da CLT).');
    });
    T.diasUteis = T.diasPeriodo - T.repousos;

    // Interjornada (art. 66) e repouso semanal + 11h (arts. 66 e 67; Súmula 110)
    var trabalhados = res.dias.filter(function (d) { return !d.vazio; });
    for (var t = 1; t < trabalhados.length; t++) {
      var A = trabalhados[t - 1], B = trabalhados[t];
      var gap = (B.idx - A.idx) * 1440 + B.e - A.x;
      var folgasEntre = 0;
      for (var z = A.idx + 1; z < B.idx; z++) if (res.dias[z].folga) folgasEntre++;
      var exigido35 = 660 + 1440 * folgasEntre;
      if (B.folga && !folgasEntre && !op.regra35hExcluiDobra) exigido35 = 660 + 1440; // folga trabalhada, sem exclusão da dobra
      var def11 = Math.max(0, 660 - gap);
      var defTot = Math.max(0, exigido35 - gap);
      B.descansoAnterior = gap;
      B.inter11 = def11;
      B.inter35 = folgasEntre || B.folga ? Math.max(0, defTot - def11) : 0;
      if (def11) B.avisos.push('Descanso de ' + fmt(Math.max(0, gap)) + ' desde a jornada anterior: inferior às 11 horas do art. 66 da CLT (' + fmt(def11) + ' suprimidas).');
      if (B.inter35 && folgasEntre) B.avisos.push('Repouso semanal com descanso total de ' + fmt(gap) + ': inferior a ' + fmt(exigido35) + ' (24h por folga + 11h; Súmula 110 do TST).');
      T.inter11 += def11; T.inter35 += B.inter35;
    }
    T.inter35Computado = op.regra35h ? T.inter35 : 0;

    var modo = op.folgaModo || 'dobra';
    T.dobraDias = (modo === 'dobra' || modo === 'ambos') ? T.diasRepousoTrab : 0;
    T.heFolga = (modo === 'he' || modo === 'ambos') ? T.fd + T.fn : 0;
    res.totais = T;
    return res;
  }

  /* =========================================================
     VALORES — par: { remuneracao, divisor, adNot, adFolga, adIntervalo, folgaModo, regra35h }
     ========================================================= */
  function calcularValores(T, par) {
    var vh = par.remuneracao / par.divisor, a = par.adNot, aF = par.adFolga, modo = par.folgaModo || 'dobra';
    var heF = modo === 'he' || modo === 'ambos', dobra = modo === 'dobra' || modo === 'ambos';
    var H = function (min) { return min / 60; };
    function pct(x) { return Math.round(x * 100) + '%'; }
    function linha(rot, horas, fator, nat, grupo) { return { rotulo: rot, horas: horas, fator: fator, valor: c2(H(horas) * vh * fator), natureza: nat, grupo: grupo }; }
    var m1 = [], m2 = [];
    var todasNot = T.nn + T.hn + T.fn;
    // Adicional noturno
    if (T.nn) m1.push(linha('Adicional noturno sobre as horas normais noturnas', T.nn, a, 'salarial', 'an'));
    if (!heF && T.fn) m1.push(linha('Adicional noturno nas horas de folga ou feriado', T.fn, a, 'salarial', 'an'));
    if (todasNot) m2.push(linha('Adicional noturno sobre todas as horas noturnas', todasNot, a, 'salarial', 'an'));
    // Horas extras por faixa
    var multi = T.faixas.length > 1;
    T.faixas.forEach(function (f, i) {
      var nome = multi ? ' — faixa ' + (i + 1) + ' (' + pct(f.ad) + ')' : ' (' + pct(f.ad) + ')';
      if (f.d) { m1.push(linha('Horas extras diurnas' + nome, f.d, 1 + f.ad, 'salarial', 'he')); m2.push(linha('Horas extras diurnas' + nome, f.d, 1 + f.ad, 'salarial', 'he')); }
      if (f.n) { m1.push(linha('Horas extras noturnas' + nome, f.n, (1 + a) * (1 + f.ad), 'salarial', 'he')); m2.push(linha('Horas extras noturnas' + nome, f.n, (1 + a) * (1 + f.ad) - a, 'salarial', 'he')); }
    });
    if (heF && T.fd) { var l = linha('Horas extras diurnas em folga ou feriado (' + pct(aF) + ')', T.fd, 1 + aF, 'salarial', 'he'); m1.push(l); m2.push(linha(l.rotulo, T.fd, 1 + aF, 'salarial', 'he')); }
    if (heF && T.fn) { m1.push(linha('Horas extras noturnas em folga ou feriado (' + pct(aF) + ')', T.fn, (1 + a) * (1 + aF), 'salarial', 'he')); m2.push(linha('Horas extras noturnas em folga ou feriado (' + pct(aF) + ')', T.fn, (1 + a) * (1 + aF) - a, 'salarial', 'he')); }
    var diaDobra = c2(par.remuneracao / 30 * 2);
    if (dobra && T.diasRepousoTrab) {
      var ld = { rotulo: 'Dobra de folga ou feriado (remuneração ÷ 30 × 2 por dia)', dias: T.diasRepousoTrab, fator: 2, valor: c2(diaDobra * T.diasRepousoTrab), natureza: 'salarial', grupo: 'dobra' };
      m1.push(ld); m2.push(ld);
    }
    function soma(l, filtro) { return c2(l.reduce(function (s, x) { return s + (filtro(x) ? x.valor : 0); }, 0)); }
    // Reflexo no DSR: (HE + adicional noturno) ÷ dias úteis × repousos
    function dsr(l) {
      var base = soma(l, function (x) { return x.grupo === 'he' || x.grupo === 'an'; });
      var v = T.diasUteis > 0 ? c2(base / T.diasUteis * T.repousos) : 0;
      return { rotulo: 'Reflexo no DSR (' + fmtR2(base) + ' ÷ ' + T.diasUteis + ' dias úteis × ' + T.repousos + ' repousos)', base: base, valor: v, natureza: 'salarial', grupo: 'dsr' };
    }
    function fmtR2(v) { return 'R$ ' + v.toFixed(2).replace('.', ','); }
    var ad = 1 + par.adIntervalo;
    var indeniz = [];
    if (T.intraSup) indeniz.push(linha('Intervalo intrajornada suprimido (art. 71, § 4º)', T.intraSup, ad, 'indenizatória', 'intra'));
    if (T.inter11) indeniz.push(linha('Intervalo interjornadas suprimido (art. 66)', T.inter11, ad, 'indenizatória', 'inter'));
    if (par.regra35h && T.inter35) indeniz.push(linha('Repouso semanal + 11h suprimido (Súmula 110)', T.inter35, ad, 'indenizatória', 'inter'));
    function fechar(l) {
      var d = dsr(l);
      var sal = soma(l, function () { return true; });
      var ind = soma(indeniz, function () { return true; });
      var fgts = c2((sal + d.valor) * 0.08);
      return { linhas: l, dsr: d, salarial: c2(sal + d.valor), indenizatoria: ind, total: c2(sal + d.valor + ind), fgts: fgts };
    }
    return { vh: vh, diaDobra: diaDobra, indenizatorias: indeniz, m1: fechar(m1), m2: fechar(m2) };
  }

  /* =========================================================
     AUDITORIA PREVENTIVA — aponta riscos a partir do cartão
     cfg: { mulher, compensacao, limiteSemanal, jornadaDia, limiteLegal, criterio, tolerancia }
     vh: valor da hora (opcional); adIntervalo
     ========================================================= */
  function dm(d) { return (d.getDate() < 10 ? '0' : '') + d.getDate() + '/' + (d.getMonth() < 9 ? '0' : '') + (d.getMonth() + 1); }
  function auditar(res, cfg, vh, adIntervalo) {
    var A = [], T = res.totais, dias = res.dias;
    var adI = 1 + (adIntervalo || 0.5);
    function valor(min, fator) { return vh ? c2(min / 60 * vh * fator) : null; }
    function add(o) { A.push(o); }
    function lista(f) { return dias.filter(f); }
    function datas(ds) { return ds.map(function (d) { return dm(d.data); }); }

    var intra = lista(function (d) { return !d.vazio && d.intraSupMin > 0; });
    if (intra.length) add({ id: 'intra', titulo: 'Intervalo intrajornada não usufruído ou reduzido', risco: 'alto', dias: datas(intra), qtd: intra.length + ' dia(s), ' + fmt(T.intraSup) + ' suprimidas',
      fundamento: 'CLT, art. 71 e § 4º; IRR Tema 285 do TST (hora reduzida conta para a faixa)', recomendacao: 'Ajustar a escala para garantir 15 minutos acima de 4h e 1 hora acima de 6h de trabalho efetivo, com intervalo no meio da jornada. Pagar o tempo suprimido com adicional de no mínimo 50%, como parcela indenizatória.', valor: valor(T.intraSup, adI) });
    var inter = lista(function (d) { return d.inter11 > 0; });
    if (inter.length) add({ id: 'inter', titulo: 'Descanso entre jornadas inferior a 11 horas', risco: 'alto', dias: datas(inter), qtd: inter.length + ' ocorrência(s), ' + fmt(T.inter11) + ' suprimidas',
      fundamento: 'CLT, art. 66', recomendacao: 'Rever trocas de turno e horas extras no fim do dia que reduzem o descanso. As horas suprimidas são pagas à parte, sem compensar com as horas extras do dia.', valor: valor(T.inter11, adI) });
    var r35 = lista(function (d) { return d.inter35 > 0; });
    if (r35.length) add({ id: 'r35', titulo: 'Repouso semanal com descanso total inferior a 24h + 11h', risco: 'alto', dias: datas(r35), qtd: r35.length + ' ocorrência(s), ' + fmt(T.inter35) + ' suprimidas',
      fundamento: 'CLT, arts. 66 e 67; Súmula 110 do TST', recomendacao: 'Garantir as 11 horas de descanso antes e depois das 24 horas de cada folga.' + (cfg.regra35h ? '' : ' A opção das 35 horas está desligada: o valor não entrou nos resultados.'), valor: valor(T.inter35, adI) });

    // Repousos efetivos por semana completa
    var semRep = [];
    res.semanas.forEach(function (s) {
      if (!s.completa) return;
      var folgasMarc = s.dias.filter(function (d) { return d.folga; }).length;
      var gozadas = s.dias.filter(function (d) { return d.folga && d.vazio; }).length;
      var minimo = s.posEC ? 2 : 1;
      if (gozadas < minimo || (s.posEC && folgasMarc !== 2)) semRep.push({ s: s, gozadas: gozadas, marcadas: folgasMarc });
    });
    if (semRep.length) add({ id: 'repousos', titulo: 'Semana sem os repousos semanais exigidos', risco: 'alto', dias: semRep.map(function (x) { return dm(x.s.inicio) + ' a ' + dm(x.s.fim) + ' (' + x.gozadas + ' gozada' + (x.gozadas === 1 ? '' : 's') + ')'; }), qtd: semRep.length + ' semana(s)',
      fundamento: 'Constituição, art. 7º, XV, com a EC 141/2026 (dois repousos a partir da semana de 16/12/2026); Lei 605/1949', recomendacao: 'Marcar e conceder duas folgas em cada semana a partir de 16/12/2026 (uma antes disso). Folga trabalhada sem outra folga na mesma semana é paga em dobro.', valor: null });

    var folgaTrab = lista(function (d) { return !d.vazio && d.repouso; });
    if (folgaTrab.length) add({ id: 'folga', titulo: 'Trabalho em folga ou feriado', risco: 'medio', dias: datas(folgaTrab), qtd: folgaTrab.length + ' dia(s), ' + fmt(T.fd + T.fn),
      fundamento: 'Lei 605/1949, art. 9º; Súmula 146 do TST', recomendacao: 'Conceder folga compensatória na mesma semana ou pagar em dobro. Confira se a compensação ocorreu antes de lançar a dobra.', valor: vh ? c2(T.diasRepousoTrab * cfg.remuneracao / 30 * 2) : null });

    var he2 = lista(function (d) { return !d.vazio && !d.repouso && d.heDia > 120; });
    if (he2.length) add({ id: 'he2', titulo: 'Mais de 2 horas extras no dia', risco: 'medio', dias: datas(he2), qtd: he2.length + ' dia(s)',
      fundamento: 'CLT, art. 59; Súmula 376 do TST', recomendacao: 'As horas além do limite continuam devidas e integram os reflexos (Súmula 376, I); o excesso habitual expõe a empresa a autuação. Redistribuir a demanda ou reforçar a equipe.', valor: null });
    var j10 = lista(function (d) { return !d.vazio && d.totalU > 600 * U; });
    if (j10.length) add({ id: 'j10', titulo: 'Jornada diária acima de 10 horas', risco: 'alto', dias: datas(j10), qtd: j10.length + ' dia(s)',
      fundamento: 'CLT, art. 59 (8 horas normais + 2 extras)', recomendacao: 'Jornada acima de 10 horas só em regimes excepcionais previstos em lei ou norma coletiva (como 12x36, art. 59-A). Fora deles, é infração e risco à saúde do empregado.', valor: null });

    var acima8 = cfg.criterio === 'justica' ? (cfg.limiteLegal > 480) : cfg.jornadaDia.some(function (j) { return j > 480; });
    if (acima8) add({ id: 'j8', titulo: 'Jornada contratual acima de 8 horas diárias', risco: 'medio', dias: [], qtd: 'configuração do contrato',
      fundamento: 'Constituição, art. 7º, XIII; EC 141/2026 (ressalva da liminar nas ADIs 8041 e 8042 para jornadas uniformes de até 8h24)', recomendacao: 'Confirme a norma coletiva ou o acordo que autoriza a jornada acima de 8 horas. Sem ela, o excesso sobre a 8ª hora é hora extra.', valor: null });

    var limConst = res.semanas.length ? (diaUTC(res.semanas[res.semanas.length - 1].fim) >= EC141_40H ? 2400 : (diaUTC(res.semanas[res.semanas.length - 1].fim) >= EC141 ? 2520 : 2640)) : 2640;
    if (cfg.limiteSemanal > limConst) add({ id: 'semana', titulo: 'Limite semanal contratual acima do limite constitucional', risco: 'medio', dias: [], qtd: fmt(cfg.limiteSemanal) + ' contra ' + fmt(limConst),
      fundamento: 'Constituição, art. 7º, XIII, com a EC 141/2026 (42 horas de 16/12/2026 a 15/12/2027; 40 horas depois)', recomendacao: 'Ajustar o contrato e a escala ao novo limite. Horas acima dele são extras.', valor: null });

    // Marcações britânicas (Súmula 338, III)
    var comuns = lista(function (d) { return !d.vazio && !d.repouso; });
    if (comuns.length >= 5) {
      var freq = {}, maxF = 0;
      comuns.forEach(function (d) { var k = d.marcTexto; freq[k] = (freq[k] || 0) + 1; if (freq[k] > maxF) maxF = freq[k]; });
      if (maxF * 2 > comuns.length) add({ id: 'britanico', titulo: 'Marcações uniformes (cartão "britânico")', risco: 'alto', dias: [], qtd: maxF + ' de ' + comuns.length + ' dias com horários idênticos',
        fundamento: 'Súmula 338, III, do TST', recomendacao: 'Cartões com horários invariáveis não valem como prova da jornada e transferem ao empregador o ônus de prová-la. Registre os horários reais, com as variações de minutos.', valor: null });
    }
    if (cfg.tolerancia === 'marcacao') {
      var var5 = lista(function (d) { return !d.vazio && d.tolerancia.excedeu; });
      if (var5.length) add({ id: 'tolerancia', titulo: 'Variação de horário acima da tolerância', risco: 'medio', dias: datas(var5), qtd: var5.length + ' dia(s)',
        fundamento: 'CLT, art. 58, § 1º', recomendacao: 'Quando a variação passa de 5 minutos por marcação ou 10 no dia, todo o tempo é computado. Se for habitual, revise o horário contratual ou a rotina de entrada e saída.', valor: null });
    }
    if (cfg.mulher) {
      var doms = dias.filter(function (d) { return d.dow === 0; }), seguidos = [];
      for (var i = 1; i < doms.length; i++) {
        var desc = function (d) { return d.vazio && (d.folga || d.feriado); };
        if (!desc(doms[i - 1]) && !desc(doms[i])) seguidos.push(dm(doms[i - 1].data) + ' e ' + dm(doms[i].data));
      }
      if (seguidos.length) add({ id: 'mulher', titulo: 'Empregada sem folga em domingo a cada 15 dias', risco: 'medio', dias: seguidos, qtd: seguidos.length + ' par(es) de domingos',
        fundamento: 'CLT, art. 386', recomendacao: 'Organizar escala de revezamento quinzenal que favoreça o repouso dominical da empregada.', valor: null });
    }
    if (cfg.limiteSemanal <= 1800 && (T.hd + T.hn) > 0) add({ id: 'parcial', titulo: 'Tempo parcial de até 30 horas com horas extras', risco: 'alto', dias: [], qtd: fmt(T.hd + T.hn) + ' extras no período',
      fundamento: 'CLT, art. 58-A', recomendacao: 'No contrato de até 30 horas semanais não se admitem horas suplementares; elas só cabem no de até 26 horas, com até 6 extras por semana.', valor: null });
    var disp = lista(function (d) { return !d.vazio && d.dispMin > 0; });
    if (disp.length) add({ id: 's118', titulo: 'Intervalos não previstos em lei (tempo à disposição)', risco: 'medio', dias: datas(disp), qtd: disp.length + ' dia(s), ' + fmt(T.disp),
      fundamento: 'CLT, art. 71; Súmula 118 do TST', recomendacao: 'Pausas além do intervalo legal, ou intervalo acima do máximo autorizado, contam como tempo à disposição e empurram a saída para hora extra. Formalize por norma coletiva o intervalo acima de 2 horas ou elimine as pausas extras.' + (cfg.s118 ? '' : ' A opção de computar esse tempo está desligada: ele não entrou nas horas.'), valor: null });
    if (cfg.compensacao) {
      var semHE = res.semanas.filter(function (s) { return s.dias.some(function (d) { return !d.vazio && !d.repouso && (d.hd + d.hn) > 0; }); }).length;
      var semTrab = res.semanas.filter(function (s) { return s.dias.some(function (d) { return !d.vazio; }); }).length;
      if (semTrab && semHE * 2 > semTrab) add({ id: 's85', titulo: 'Horas extras habituais em regime de compensação', risco: 'medio', dias: [], qtd: semHE + ' de ' + semTrab + ' semanas com horas extras',
        fundamento: 'Súmula 85, IV, do TST', recomendacao: 'A prestação habitual de horas extras descaracteriza o acordo de compensação: as horas acima da jornada semanal são pagas como extras e, nas destinadas à compensação, paga-se o adicional. Rever o acordo ou a escala.', valor: null });
    }
    var risco = A.some(function (x) { return x.risco === 'alto'; }) ? 'alto' : (A.length ? 'medio' : 'baixo');
    return { risco: risco, achados: A };
  }

  return { calcularDia: calcularDia, calcularPeriodo: calcularPeriodo, calcularValores: calcularValores, auditar: auditar,
    feriadosNacionais: feriadosNacionais, pascoa: pascoa, lerHora: lerHora, fmt: fmt, U: U };
})();
if (typeof module !== 'undefined') module.exports = MOTOR;
