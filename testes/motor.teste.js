/* Testes do motor do Cartão de Ponto Mensal — node teste.js */
var M = require('../assets/js/motor.js');
var falhas = 0, total = 0;
function ok(cond, nome, info) { total++; if (!cond) { falhas++; console.log('FALHOU: ' + nome + (info !== undefined ? ' -> ' + JSON.stringify(info) : '')); } }
function D(a, m, d) { return new Date(a, m - 1, d, 12, 0, 0); }
function jorn(seg, sab, dom) { return [dom || 0, seg, seg, seg, seg, seg, sab || 0]; }
function base(extra) {
  var op = { criterio: 'folha', limiteLegal: 480, jornadaDia: jorn(480, 0, 0), limiteSemanal: 2400, semanalFolha: false, inicioSemana: 1,
    tolerancia: 'nenhuma', trabalhador: 'urbano', reducao: true, prorrogModo: 'recomendacao', s118: true, intervaloMax: 120,
    faixas: { base: 'dia', lista: [{ ate: null, ad: 0.5 }] }, folgaModo: 'dobra', regra35h: false, regra35hExcluiDobra: true };
  for (var k in extra) op[k] = extra[k];
  return op;
}
function periodo(ini, n, f) { // f(i, data) -> {m, folga, feriado}
  var out = [];
  for (var i = 0; i < n; i++) { var d = new Date(ini.getFullYear(), ini.getMonth(), ini.getDate() + i, 12, 0, 0); var r = f(i, d) || {}; out.push({ data: d, m: r.m || [], folga: !!r.folga, feriado: !!r.feriado }); }
  return out;
}
function um(m, op, data) { return M.calcularPeriodo([{ data: data || D(2027, 1, 5), m: m, folga: false, feriado: false }], op); }

// 1. Súmula 118 — exemplos do dono (contrato de 6h)
var op6 = base({ jornadaDia: jorn(360) });
var r = um(['08:00', '12:00', '13:00', '', '', '16:00'], op6).dias[0];
ok(r.trab === 420 && r.hd === 60 && r.dispMin === 0, 'S118 (a): 7h com 1h de intervalo -> só 1h extra', [r.trab, r.hd, r.dispMin]);
r = um(['08:00', '11:00', '12:00', '', '', '15:00'], op6).dias[0];
ok(r.dispMin === 45 && r.trab === 405 && r.hd === 45, 'S118 (b): 6h com 1h -> 45 min à disposição e extras', [r.dispMin, r.trab, r.hd]);
// 2. Intervalo de 3h sem acordo
r = um(['08:00', '12:00', '15:00', '', '', '19:00'], base()).dias[0];
ok(r.dispMin === 60 && r.trab === 540 && r.hd === 60, 'S118: 8-12/15-19 -> 1h à disposição, 9h, 1h extra', [r.dispMin, r.trab, r.hd]);
r = um(['08:00', '12:00', '15:00', '', '', '19:00'], base({ s118: false })).dias[0];
ok(r.dispMin === 60 && r.trab === 480 && r.hd === 0, 'S118 desligada: só aponta', [r.dispMin, r.trab, r.hd]);
r = um(['08:00', '12:00', '15:00', '', '', '19:00'], base({ intervaloMax: 180 })).dias[0];
ok(r.dispMin === 0 && r.trab === 480, 'Intervalo de 3h autorizado', [r.dispMin, r.trab]);
// segunda pausa (café) conta como trabalho
r = um(['08:00', '10:00', '10:15', '12:00', '13:00', '17:00'], base()).dias[0];
ok(r.dispMin === 15 && r.trab === 480 && r.intraSupMin === 0, 'Café de 15 min conta como trabalho', [r.dispMin, r.trab]);
// 3. Intervalo suprimido
r = um(['08:00', '12:00', '12:30', '', '', '17:00'], base()).dias[0];
ok(r.intraSupMin === 30 && r.trab === 510 && r.hd === 30, 'Intervalo de 30 min em 8h30 -> 30 min suprimidos e 30 extras (cumulativos)', [r.intraSupMin, r.trab, r.hd]);
r = um(['08:00', '', '', '', '', '14:30'], base()).dias[0];
ok(r.intraSupMin === 60, 'Trabalho direto de 6h30 -> 1h suprimida', r.intraSupMin);
r = um(['08:00', '', '', '', '', '13:00'], base()).dias[0];
ok(r.intraSupMin === 15, 'Trabalho direto de 5h -> 15 min suprimidos', r.intraSupMin);
// IRR Tema 285: 22h-04h direto = 6h de relógio, 6h51 computadas -> 1h devida
r = um(['22:00', '', '', '', '', '04:00'], base()).dias[0];
ok(r.intraSupMin === 60, 'Noturno 22-04 exige 1h (hora reduzida)', r.intraSupMin);
// 4. Faixas por dia: 3h extras -> 2h a 50% + 1h a 80%
var opF = base({ faixas: { base: 'dia', lista: [{ ate: 120, ad: 0.5 }, { ate: null, ad: 0.8 }] } });
r = um(['08:00', '12:00', '13:00', '', '', '20:00'], opF).dias[0];
ok(r.faixas[0].d === 120 && r.faixas[1].d === 60, 'Faixas por dia 2h/1h', r.faixas);
// faixas por mês: 20h a 50%, demais a 75%; 10 dias com 3h extras = 30h
var opFM = base({ faixas: { base: 'mes', lista: [{ ate: 1200, ad: 0.5 }, { ate: null, ad: 0.75 }] }, jornadaDia: [480, 480, 480, 480, 480, 480, 480] });
var p = periodo(D(2027, 3, 1), 10, function () { return { m: ['08:00', '12:00', '13:00', '', '', '20:00'] }; });
var R = M.calcularPeriodo(p, opFM);
ok(R.totais.faixas[0].d === 1200 && R.totais.faixas[1].d === 600, 'Faixas por mês 20h/10h', R.totais.faixas);
// 5. Justiça x Folha (exemplo do dono, 44h, semana anterior à EC: seg 23/11/2026 a dom 29/11)
var op44 = { jornadaDia: jorn(480, 240, 0), limiteSemanal: 2640 };
var sem = function (sexta) { return periodo(D(2026, 11, 23), 7, function (i) { if (i === 6) return { folga: true }; if (i === 5) return { m: ['08:00', '', '', '', '', '13:00'] }; return { m: ['08:00', '12:00', '13:00', '', '', i === 4 ? sexta : '17:00'] }; }); };
var J = M.calcularPeriodo(sem('17:00'), base(Object.assign({ criterio: 'justica' }, op44))).totais;
var F = M.calcularPeriodo(sem('17:00'), base(Object.assign({ criterio: 'folha' }, op44))).totais;
ok(J.hd === 60 && F.hd === 60, 'Dono: 8h seg-sex + 5h sáb -> 1h nos dois critérios', [J.hd, F.hd]);
J = M.calcularPeriodo(sem('16:00'), base(Object.assign({ criterio: 'justica' }, op44))).totais;
F = M.calcularPeriodo(sem('16:00'), base(Object.assign({ criterio: 'folha' }, op44))).totais;
ok(J.hd === 0 && F.hd === 60, 'Dono: sexta com 7h -> Justiça 0, Folha 1h', [J.hd, F.hd]);
// 6. Semana partida: 42h, 2 dias no período (qui 3 e sex 4/12... semana seg 30/11 a dom 6/12)
var op42 = base({ criterio: 'justica', jornadaDia: jorn(504), limiteSemanal: 2520 });
R = M.calcularPeriodo(periodo(D(2026, 12, 3), 2, function () { return { m: ['08:00', '12:00', '13:00', '', '', '17:24'] }; }), op42);
ok(R.semanas[0].limiteBase === 1008, 'Semana partida 2 de 5 dias úteis -> 16h48', R.semanas[0].limiteBase);
R = M.calcularPeriodo(periodo(D(2026, 12, 28), 3, function () { return { m: ['08:00'] }; }).map(function (x) { x.m = []; return x; }), op42);
ok(R.semanas[0].limiteBase === 1512, 'Semana partida 3 de 5 -> 25h12', R.semanas[0].limiteBase);
// Feriado em dia útil reduz o limite semanal pela jornada do dia
R = M.calcularPeriodo(periodo(D(2027, 1, 4), 7, function (i) { if (i >= 5) return { folga: true }; if (i === 2) return { feriado: true }; return {}; }), op42);
ok(R.semanas[0].limite === 2016, 'Feriado na quarta: 42h - 8h24 = 33h36', R.semanas[0].limite);
// 7. Tolerância PJe-Calc
var opT = base({ tolerancia: 'pjecalc' });
ok(um(['08:00', '', '', '', '', '16:05'], opT).dias[0].hd === 0, 'PJe-Calc 1 turno: 5 min desprezados');
ok(um(['08:00', '', '', '', '', '16:06'], opT).dias[0].hd === 6, 'PJe-Calc 1 turno: 6 min contam inteiros');
ok(um(['08:00', '12:00', '13:00', '', '', '17:10'], opT).dias[0].hd === 0, 'PJe-Calc 2 turnos: 10 min desprezados');
ok(um(['08:00', '12:00', '13:00', '', '', '17:11'], opT).dias[0].hd === 11, 'PJe-Calc 2 turnos: 11 min contam');
ok(um(['08:00', '', '', '', '', '16:10'], base({ tolerancia: 'simplificado' })).dias[0].hd === 0, 'Simplificado: 10 min desprezados');
// Tolerância legal por marcação
var cont = []; for (var w = 0; w < 7; w++) cont.push({ e: 480, x: 1020 });
var opL = base({ tolerancia: 'marcacao', contrato: cont });
r = um(['07:56', '12:00', '13:00', '', '', '17:04'], opL).dias[0];
ok(r.hd === 0 && r.tolerancia.aplicada, 'Marcação: 4+4 min desprezados', [r.hd]);
r = um(['07:54', '12:00', '13:00', '', '', '17:00'], opL).dias[0];
ok(r.hd === 6 && r.tolerancia.excedeu, 'Marcação: 6 min na entrada contam', [r.hd]);
r = um(['08:00', '12:12', '13:12', '', '', '17:00'], opL).dias[0];
ok(r.hd === 0 && r.intraSupMin === 0, 'Intervalo deslocado não entra na tolerância', [r.hd, r.intraSupMin]);
// 8. Prorrogação: horas antes das 22h continuam diurnas
r = um(['20:00', '02:00', '03:00', '', '', '06:00'], base({ prorrogModo: 'aplicar', jornadaDia: jorn(600) })).dias[0];
ok(r.nd === 120 && r.nn === 480 && r.trab === 600, 'Prorrogação não alcança as horas anteriores às 22h', [r.nd, r.nn, r.trab]);
r = um(['00:30', '', '', '', '', '07:00'], base({ prorrogModo: 'recomendacao' })).dias[0];
ok(r.prorrog.aplicada, 'Prorrogação recomendada sem virada da meia-noite', r.prorrog);
// Entrada = saída no 2º período: vale zero (nunca 24h)
r = um(['08:00', '12:00', '13:00', '', '', '13:00'], base()).dias[0];
ok(r.trab === 240 && r.dispMin === 0, 'Período 13:00-13:00 vale zero', [r.trab, r.dispMin]);
// 9. Método 2: HE 100% e AN 20% -> 2,20; HE 80% e AN 30% -> 2,04
var Tsint = { nn: 0, hn: 60, fn: 0, fd: 0, faixas: [{ ad: 1, d: 0, n: 60 }], diasRepousoTrab: 0, diasUteis: 25, repousos: 5, intraSup: 0, inter11: 0, inter35: 0 };
var V = M.calcularValores(Tsint, { remuneracao: 2200, divisor: 220, adNot: 0.2, adFolga: 1, adIntervalo: 0.5, folgaModo: 'dobra' });
ok(Math.abs(V.m2.linhas.filter(function (l) { return l.grupo === 'he'; })[0].fator - 2.2) < 1e-9, 'Método 2: 2,20');
ok(Math.abs(V.m1.total - V.m2.total) < 0.05, 'Métodos fecham no mesmo total', [V.m1.total, V.m2.total]);
Tsint.faixas = [{ ad: 0.8, d: 0, n: 60 }]; Tsint.nn = 0;
V = M.calcularValores(Tsint, { remuneracao: 2200, divisor: 220, adNot: 0.3, adFolga: 1, adIntervalo: 0.5, folgaModo: 'dobra' });
ok(Math.abs(V.m2.linhas.filter(function (l) { return l.grupo === 'he'; })[0].fator - 2.04) < 1e-9, 'Método 2: 2,04');
// 10. DSR do dono: R$ 1.000 de HE; 6x1 -> 200; 5x2 -> 428,57
var Td = { nn: 0, hn: 0, fn: 0, fd: 0, faixas: [{ ad: 1, d: 3000, n: 0 }], diasRepousoTrab: 0, diasUteis: 25, repousos: 5, intraSup: 0, inter11: 0, inter35: 0 };
V = M.calcularValores(Td, { remuneracao: 2200, divisor: 220, adNot: 0.2, adFolga: 1, adIntervalo: 0.5, folgaModo: 'dobra' });
ok(V.m1.dsr.valor === 200, 'DSR 6x1 = 200', V.m1.dsr.valor);
Td.diasUteis = 21; Td.repousos = 9;
V = M.calcularValores(Td, { remuneracao: 2200, divisor: 220, adNot: 0.2, adFolga: 1, adIntervalo: 0.5, folgaModo: 'dobra' });
ok(V.m1.dsr.valor === 428.57, 'DSR 5x2 = 428,57', V.m1.dsr.valor);
ok(V.m1.fgts === Math.round((1000 + 428.57) * 8) / 100, 'FGTS 8% sobre HE + DSR', V.m1.fgts);
// 11. Interjornada e 35h
var pi = periodo(D(2027, 1, 4), 2, function (i) { return { m: i === 0 ? ['14:00', '18:00', '19:00', '', '', '23:00'] : ['08:00', '12:00', '13:00', '', '', '17:00'] }; });
R = M.calcularPeriodo(pi, base());
ok(R.dias[1].inter11 === 120 && R.totais.inter11 === 120, 'Interjornada de 9h -> 2h suprimidas', R.dias[1].inter11);
var p35 = periodo(D(2027, 1, 8), 3, function (i) { if (i === 1) return { folga: true }; return { m: i === 0 ? ['14:00', '18:00', '19:00', '', '', '23:00'] : ['06:00', '10:00', '11:00', '', '', '15:00'] }; });
R = M.calcularPeriodo(p35, base({ regra35h: true }));
ok(R.dias[2].inter35 === 240 && R.dias[2].inter11 === 0, 'Folga com 31h de descanso -> 4h do repouso semanal', [R.dias[2].inter35, R.dias[2].descansoAnterior]);
// 12. Folga trabalhada fica fora dos limites
R = M.calcularPeriodo(periodo(D(2027, 1, 9), 1, function () { return { m: ['08:00', '12:00', '13:00', '', '', '17:00'], folga: true }; }), base());
ok(R.totais.fd === 480 && R.totais.hd === 0 && R.totais.diasRepousoTrab === 1, 'Folga trabalhada', R.totais);
// 13. Feriados
var f26 = M.feriadosNacionais(2026, { paixao: true, corpus: true });
ok(f26['2026-04-03'] && f26['2026-06-04'] && f26['2026-11-20'], 'Feriados 2026 (Paixão 03/04, Corpus 04/06, Consciência Negra)', Object.keys(f26));
// 14. Erros
ok(um(['08:00', '12:00', '', '', '', '17:00'], base()).diasComErro.length === 1, 'Pausa sem retorno -> erro');
ok(um(['08:00', '', '', '', '', '08:00'], base()).diasComErro.length === 1, 'Entrada = saída -> erro');
// 15. Auditoria básica
R = M.calcularPeriodo(periodo(D(2027, 1, 4), 7, function (i) { if (i >= 5) return { folga: true }; return { m: ['08:00', '12:00', '12:30', '', '', '16:30'] }; }), base());
var Au = M.auditar(R, { criterio: 'folha', jornadaDia: jorn(480), limiteLegal: 480, limiteSemanal: 2400, s118: true, regra35h: false }, 10, 0.5);
ok(Au.risco === 'alto' && Au.achados.some(function (a) { return a.id === 'intra'; }) && Au.achados.some(function (a) { return a.id === 'britanico'; }), 'Auditoria: intervalo e britânico', Au.achados.map(function (a) { return a.id; }));

// 17. Modos de prorrogação (decisão de 22/11/2026)
var pro = function (m, modo, extra) { var o = base(Object.assign({ prorrogModo: modo, jornadaDia: jorn(600) }, extra || {})); return um(m, o).dias[0]; };
ok(pro(['22:00', '', '', '', '', '06:00'], 'integral').prorrog.aplicada, 'Integral: 22-06 cobre o período noturno');
ok(!pro(['23:00', '', '', '', '', '07:00'], 'integral').prorrog.aplicada, 'Integral: 23-07 não cobre o período noturno');
ok(pro(['19:00', '', '', '', '', '05:30'], 'integral').prorrogMin === 34, 'Integral: 19-05h30 só os 30 min após as 5h', pro(['19:00', '', '', '', '', '05:30'], 'integral').prorrogMin);
ok(pro(['23:00', '', '', '', '', '07:00'], 'entrada', { prorrogEntrada: 1380 }).prorrog.aplicada, 'Entrada até 23h: 23-07 aplica');
ok(!pro(['23:30', '', '', '', '', '07:00'], 'entrada', { prorrogEntrada: 1380 }).prorrog.aplicada, 'Entrada até 23h: 23h30 não aplica');
ok(!pro(['00:30', '', '', '', '', '07:00'], 'entrada', { prorrogEntrada: 1440 }).prorrog.aplicada, 'Entrada até 24h: 00h30 não aplica');
ok(pro(['00:30', '', '', '', '', '07:00'], 'entrada', { prorrogEntrada: 60 }).prorrog.aplicada, 'Entrada até 1h: 00h30 aplica');
ok(!pro(['00:30', '', '', '', '', '07:00'], 'recomendacao', { prorrogPct: 70 }).prorrog.aplicada, 'Percentual 70%: 00h30-07h (69%) não aplica');
ok(pro(['23:00', '', '', '', '', '07:00'], 'recomendacao', { prorrogPct: 70 }).prorrog.aplicada, 'Percentual 70%: 23-07 (75%) aplica');
ok(pro(['00:30', '', '', '', '', '07:00'], 'recomendacao').prorrog.aplicada, 'Padrão 50%: 00h30-07h aplica');

// 16. Regressão com a semanal v2.0 — exemplo da Juliana (R$ 126,88 nos dois métodos)
var pj = periodo(D(2026, 12, 14), 7, function (i) { if (i >= 5) return { folga: true }; return { m: ['22:00', '02:00', '03:00', '', '', i === 4 ? '07:00' : '06:00'] }; });
R = M.calcularPeriodo(pj, base({ criterio: 'justica', limiteSemanal: 2400, prorrogModo: 'aplicar' }));
var Tj = R.totais; Tj.diasUteis = 0;
V = M.calcularValores(Tj, { remuneracao: 2520, divisor: 200, adNot: 0.2, adFolga: 1, adIntervalo: 0.5, folgaModo: 'dobra' });
var semDsr = function (m) { return Math.round(m.linhas.reduce(function (s, l) { return s + l.valor; }, 0) * 100) / 100; };
ok(Tj.nn === 2400 && Tj.hn === 69 && semDsr(V.m1) === 126.88 && semDsr(V.m2) === 126.88, 'Juliana: 40h noturnas, 1h09 extra, R$ 126,88', [Tj.nn, Tj.hn, semDsr(V.m1), semDsr(V.m2)]);

// ============================================================
// 17. Casos trazidos da especificação do produto (dez/2026)
// ============================================================

// 17.1 — Urbano das 21h às 5h, sem intervalo, limite de 8 horas.
// 1 hora diurna (21h-22h) + 8 horas noturnas computadas = 9 horas.
// A jornada normal come 1 diurna + 7 noturnas; a única extra é NOTURNA.
R = um(['21:00', '', '', '', '', '05:00'], base({ jornadaDia: jorn(480, 480, 480) }), D(2027, 1, 5));
var d21 = R.dias[0];
ok(d21.nd === 60, '21h-5h: 1 hora diurna normal', d21.nd);
ok(d21.nn === 420, '21h-5h: 7 horas noturnas normais', d21.nn);
ok(d21.hd === 0, '21h-5h: nenhuma extra diurna', d21.hd);
ok(d21.hn === 60, '21h-5h: 1 hora extra, e noturna', d21.hn);
ok(d21.trab === 540, '21h-5h: 9 horas no total', d21.trab);

// 17.2 — Mesmo horário no rural: hora noturna de 60 minutos e janela própria.
// Lavoura (21h às 5h): 8 horas de relógio = 8 horas, sem extra.
R = um(['21:00', '', '', '', '', '05:00'], base({ trabalhador: 'lavoura', reducao: false, prorrogModo: 'nao', jornadaDia: jorn(480, 480, 480) }), D(2027, 1, 5));
ok(R.dias[0].trab === 480 && R.dias[0].nn === 480 && R.dias[0].hn === 0,
   'Lavoura 21h-5h: 8 horas noturnas, sem extra', [R.dias[0].trab, R.dias[0].nn, R.dias[0].hn]);

// Pecuária: janela das 20h às 4h.
R = um(['20:00', '', '', '', '', '04:00'], base({ trabalhador: 'pecuaria', reducao: false, prorrogModo: 'nao', jornadaDia: jorn(480, 480, 480) }), D(2027, 1, 5));
ok(R.dias[0].nn === 480 && R.dias[0].nd === 0, 'Pecuária 20h-4h: tudo noturno', [R.dias[0].nn, R.dias[0].nd]);

// A mesma marcação no urbano: das 20h às 22h é diurno.
R = um(['20:00', '', '', '', '', '04:00'], base({ prorrogModo: 'nao', jornadaDia: jorn(480, 480, 480) }), D(2027, 1, 5));
ok(R.dias[0].nd === 120, 'Urbano 20h-4h: 2 horas diurnas antes das 22h', R.dias[0].nd);

// 17.3 — Intervalo suprimido: 08h-12h e 12h20-17h.
// Devido 1 hora, concedido 20 minutos, suprimido 40.
R = um(['08:00', '12:00', '12:20', '', '', '17:00'], base({ jornadaDia: jorn(480, 480, 480) }), D(2027, 1, 5));
var dInt = R.dias[0];
ok(dInt.intraDevido === 60, 'Intervalo devido de 1 hora', dInt.intraDevido);
ok(dInt.intraUsuf === 20, 'Intervalo concedido de 20 minutos', dInt.intraUsuf);
ok(dInt.intraSupMin === 40, 'Intervalo suprimido de 40 minutos', dInt.intraSupMin);

// Faixas do art. 71 pelo tempo efetivamente trabalhado.
R = um(['08:00', '', '', '', '', '12:00'], base({ jornadaDia: jorn(480, 480, 480) }), D(2027, 1, 5));
ok(R.dias[0].intraSupMin === 0, 'Jornada de 4 horas não exige intervalo', R.dias[0].intraSupMin);
R = um(['08:00', '', '', '', '', '13:00'], base({ jornadaDia: jorn(480, 480, 480) }), D(2027, 1, 5));
ok(R.dias[0].intraDevido === 15 && R.dias[0].intraSupMin === 15,
   'Jornada de 5 horas: 15 minutos devidos e suprimidos', [R.dias[0].intraDevido, R.dias[0].intraSupMin]);

// 17.4 — As três formas de lançar o trabalho direto dão o mesmo resultado.
var opDireto = base({ prorrogModo: 'nao', jornadaDia: jorn(480, 480, 480) });
var direto1 = um(['22:00', '', '', '', '', '05:00'], opDireto, D(2027, 1, 5)).dias[0];
var direto2 = um(['22:00', '01:00', '01:00', '', '', '05:00'], opDireto, D(2027, 1, 5)).dias[0];
ok(direto1.trab === direto2.trab && direto1.nn === direto2.nn && direto1.intraSupMin === direto2.intraSupMin,
   'Trabalho direto: horários idênticos na pausa equivalem a turno único',
   [direto1.trab, direto2.trab, direto1.intraSupMin, direto2.intraSupMin]);
ok(direto1.trab === 480, 'Trabalho direto 22h-5h: 7 horas de relógio valem 8', direto1.trab);

// 17.5 — Período de fechamento fora do mês civil.
// Fechando no dia 20, a competência de agosto vai de 21/07 a 20/08.
var pFech = [];
var ini = D(2026, 7, 21);
for (var q = 0; q < 31; q++) { pFech.push({ data: new Date(2026, 6, 21 + q, 12, 0, 0), m: [], folga: false, feriado: false }); }
R = M.calcularPeriodo(pFech, base());
ok(R.dias.length === 31, 'Fechamento no dia 20: 31 dias apurados', R.dias.length);
ok(R.dias[0].data.getDate() === 21 && R.dias[0].data.getMonth() === 6, 'Começa em 21/07', R.dias[0].data.toISOString());
ok(R.dias[30].data.getDate() === 20 && R.dias[30].data.getMonth() === 7, 'Termina em 20/08', R.dias[30].data.toISOString());

// 17.6 — O valor em dinheiro não arredonda a hora antes de multiplicar.
// 35 minutos extras valem 35/60 x valor-hora x 1,5 = R$ 8,75, e não R$ 8,70.
R = um(['08:00', '12:00', '13:00', '', '', '17:35'], base({ jornadaDia: jorn(480, 480, 480) }), D(2027, 1, 5));
ok(R.totais.hd === 35, '35 minutos de hora extra diurna', R.totais.hd);
R.totais.diasUteis = 0;
V = M.calcularValores(R.totais, { remuneracao: 2200, divisor: 220, adNot: 0.2, adFolga: 1, adIntervalo: 0.5, folgaModo: 'dobra' });
var heDiurna = V.m1.linhas.filter(function (l) { return /extras diurnas/.test(l.rotulo); })[0];
ok(heDiurna && heDiurna.valor === 8.75, 'Hora extra sem arredondar a hora: R$ 8,75', heDiurna && heDiurna.valor);

console.log((total - falhas) + ' de ' + total + ' testes passaram.');
process.exit(falhas ? 1 : 0);
