/*
 * Testes do motor de apuracao. Sem dependencia externa: node testes/nucleo.teste.js
 */
'use strict';

var N = require('../assets/js/nucleo.js');

var totalTestes = 0;
var falhas = [];

function verificar(rotulo, obtido, esperado) {
    totalTestes++;
    var iguais = Math.abs(Number(obtido) - Number(esperado)) < 0.0001;
    if (!iguais) { falhas.push(rotulo + '\n    esperado: ' + esperado + '\n    obtido:   ' + obtido); }
}

function verificarTexto(rotulo, obtido, esperado) {
    totalTestes++;
    if (String(obtido) !== String(esperado)) {
        falhas.push(rotulo + '\n    esperado: ' + esperado + '\n    obtido:   ' + obtido);
    }
}

function dia(marcacoes, opcoes) {
    var o = opcoes || {};
    return N.apurarDia({
        marcacoes: marcacoes,
        limiteDiario: o.limite === undefined ? 480 : o.limite,
        inicioNoturno: N.paraMinutos(o.inicioNoturno || '22:00'),
        fimNoturno: N.paraMinutos(o.fimNoturno || '05:00'),
        horaReduzida: o.horaReduzida === undefined ? true : o.horaReduzida,
        prorrogacao: !!o.prorrogacao,
        tolerancia: !!o.tolerancia
    });
}

/* ---- Conversao de tempo ------------------------------------------- */
verificar('paraMinutos 22:00', N.paraMinutos('22:00'), 1320);
verificar('paraMinutos 2230 sem separador', N.paraMinutos('2230'), 1350);
verificar('paraMinutos 05:00', N.paraMinutos('05:00'), 300);
verificarTexto('paraMinutos vazio', N.paraMinutos(''), 'null');
verificarTexto('paraHoraMinuto 480', N.paraHoraMinuto(480), '08:00');
verificarTexto('paraHoraMinuto 52,5', N.paraHoraMinuto(52.5), '00:53');

/* ---- Caso 1: urbano, 22h as 5h, sem intervalo ---------------------- */
/* 7 horas de relogio que a reducao ficta transforma em 8 horas. */
var caso1 = dia([{ entrada: '22:00', saida: '05:00' }]);
verificar('caso 1 — horas de relogio', caso1.minutosRelogio, 420);
verificar('caso 1 — horas computadas', caso1.minutosComputados, 480);
verificar('caso 1 — hora ficta ganha', caso1.horaFicta, 60);
verificar('caso 1 — noturnas normais', caso1.normaisNoturnas, 480);
verificar('caso 1 — diurnas normais', caso1.normaisDiurnas, 0);
verificar('caso 1 — extras totais', caso1.extrasTotais, 0);

/* ---- Caso 2: urbano, 21h as 5h, sem intervalo ---------------------- */
/* 1h diurna + 8h noturnas fictas = 9h. Limite 8h => 1h extra, noturna. */
var caso2 = dia([{ entrada: '21:00', saida: '05:00' }]);
verificar('caso 2 — horas de relogio', caso2.minutosRelogio, 480);
verificar('caso 2 — horas computadas', caso2.minutosComputados, 540);
verificar('caso 2 — diurnas normais', caso2.normaisDiurnas, 60);
verificar('caso 2 — noturnas normais', caso2.normaisNoturnas, 420);
verificar('caso 2 — extras totais', caso2.extrasTotais, 60);
verificar('caso 2 — extras noturnas', caso2.extrasNoturnas, 60);
verificar('caso 2 — extras diurnas', caso2.extrasDiurnas, 0);

/* ---- Caso 3: rural lavoura, 21h as 5h ------------------------------ */
/* Noturno das 21h as 5h, hora de 60 minutos: 8h de relogio = 8h computadas. */
var caso3 = dia([{ entrada: '21:00', saida: '05:00' }],
    { inicioNoturno: '21:00', horaReduzida: false });
verificar('caso 3 — horas computadas', caso3.minutosComputados, 480);
verificar('caso 3 — noturnas normais', caso3.normaisNoturnas, 480);
verificar('caso 3 — extras totais', caso3.extrasTotais, 0);
verificar('caso 3 — hora ficta', caso3.horaFicta, 0);

/* ---- Caso 4: rural pecuaria, 20h as 4h ----------------------------- */
var caso4 = dia([{ entrada: '20:00', saida: '04:00' }],
    { inicioNoturno: '20:00', fimNoturno: '04:00', horaReduzida: false });
verificar('caso 4 — noturnas normais', caso4.normaisNoturnas, 480);
verificar('caso 4 — extras totais', caso4.extrasTotais, 0);

/* Mesmo horario, mas trabalhador urbano: das 20h as 22h e diurno. */
var caso4b = dia([{ entrada: '20:00', saida: '04:00' }]);
verificar('caso 4b — diurnas normais (20h-22h)', caso4b.normaisDiurnas, 120);
verificar('caso 4b — noturnas computadas (22h-4h)', caso4b.noturnasComputadas, 6 * 60 * (60 / 52.5));

/* ---- Caso 5: dois turnos com intervalo ----------------------------- */
var caso5 = dia([{ entrada: '08:00', saida: '12:00' }, { entrada: '13:00', saida: '18:00' }]);
verificar('caso 5 — horas de relogio', caso5.minutosRelogio, 540);
verificar('caso 5 — intervalo', caso5.intervalo, 60);
verificar('caso 5 — extras diurnas', caso5.extrasDiurnas, 60);
verificar('caso 5 — noturnas', caso5.noturnasComputadas, 0);

/* ---- Caso 6: turno da noite com intervalo cruzando a meia-noite ---- */
var caso6 = dia([{ entrada: '20:00', saida: '00:00' }, { entrada: '01:00', saida: '05:00' }]);
verificar('caso 6 — horas de relogio', caso6.minutosRelogio, 480);
verificar('caso 6 — intervalo', caso6.intervalo, 60);
/* 20h-22h diurnas (120) + 22h-0h e 1h-5h noturnas (360 reais) */
verificar('caso 6 — noturnas de relogio', caso6.minutosRelogioNoturnos, 360);
verificar('caso 6 — computadas', caso6.minutosComputados, 120 + 360 * (60 / 52.5));

/* ---- Caso 7: prorrogacao da jornada noturna (Sumula 60, II) -------- */
var caso7 = dia([{ entrada: '22:00', saida: '07:00' }], { prorrogacao: true });
verificar('caso 7 — prorrogacao aplicada', caso7.prorrogacaoAplicada ? 1 : 0, 1);
verificar('caso 7 — tudo noturno', caso7.minutosRelogioNoturnos, 540);
verificar('caso 7 — computadas', caso7.minutosComputados, 540 * (60 / 52.5));

var caso7b = dia([{ entrada: '22:00', saida: '07:00' }], { prorrogacao: false });
verificar('caso 7b — sem prorrogacao, 2h diurnas', caso7b.minutosRelogioDiurnos, 120);

/* Jornada mista iniciada as 21h nao atrai a Sumula 60, II. */
var caso7c = dia([{ entrada: '21:00', saida: '07:00' }], { prorrogacao: true });
verificar('caso 7c — prorrogacao nao aplicada', caso7c.prorrogacaoAplicada ? 1 : 0, 0);

/* ---- Caso 8: tolerancia do art. 58 §1º ----------------------------- */
var caso8 = dia([{ entrada: '08:00', saida: '16:08' }], { tolerancia: true });
verificar('caso 8 — 8 minutos absorvidos', caso8.extrasTotais, 0);
verificar('caso 8 — tolerancia registrada', caso8.toleranciaAplicada, 8);

var caso8b = dia([{ entrada: '08:00', saida: '16:12' }], { tolerancia: true });
verificar('caso 8b — 12 minutos viram extra integral', caso8b.extrasTotais, 12);

/* ---- Caso 9: feriado com limite zero ------------------------------- */
var caso9 = dia([{ entrada: '08:00', saida: '12:00' }], { limite: 0 });
verificar('caso 9 — tudo extra', caso9.extrasTotais, 240);
verificar('caso 9 — nada normal', caso9.normaisTotais, 0);

/* ---- Caso 10: periodo com fechamento no dia 20 --------------------- */
var periodo = N.montarPeriodo(2026, 8, 20);
verificarTexto('caso 10 — inicio do periodo', N.formatarData(periodo.inicio), '21/07/2026');
verificarTexto('caso 10 — fim do periodo', N.formatarData(periodo.fim), '20/08/2026');
verificar('caso 10 — dias no periodo', periodo.dias.length, 31);

var mesCivil = N.montarPeriodo(2026, 2, 0);
verificar('caso 10b — fevereiro de 2026 tem 28 dias', mesCivil.dias.length, 28);
verificarTexto('caso 10c — janeiro puxa dezembro anterior',
    N.formatarData(N.montarPeriodo(2026, 1, 25).inicio), '26/12/2025');

/* ---- Caso 11: feriados moveis -------------------------------------- */
verificarTexto('caso 11 — Pascoa de 2026', N.formatarData(N.domingoDePascoa(2026)), '05/04/2026');
verificarTexto('caso 11b — Pascoa de 2027', N.formatarData(N.domingoDePascoa(2027)), '28/03/2027');
var feriados2026 = N.feriadosNacionais(2026);
verificarTexto('caso 11c — Sexta-feira Santa de 2026', feriados2026['2026-04-03'], 'Sexta-feira Santa');
verificarTexto('caso 11d — Consciencia Negra', feriados2026['2026-11-20'], 'Consciência Negra');

/* ---- Caso 12: periodo completo e valores --------------------------- */
var configuracao = {
    ano: 2026, mes: 9, diaFechamento: 0,
    inicioNoturno: '22:00', fimNoturno: '05:00',
    horaReduzida: true, prorrogacao: false, tolerancia: false,
    limites: {
        domingo: '00:00', segunda: '08:00', terca: '08:00', quarta: '08:00',
        quinta: '08:00', sexta: '08:00', sabado: '04:00', feriado: '00:00'
    },
    limiteSemanal: '44:00'
};
var linhas = {};
/* 01/09/2026 e uma terca-feira. Jornada das 21h as 5h em tres dias uteis. */
linhas['2026-09-01'] = { turnos: [{ entrada: '21:00', saida: '05:00' }] };
linhas['2026-09-02'] = { turnos: [{ entrada: '21:00', saida: '05:00' }] };
linhas['2026-09-03'] = { turnos: [{ entrada: '21:00', saida: '05:00' }] };
linhas['2026-09-07'] = { turnos: [{ entrada: '08:00', saida: '12:00' }], feriado: true };

var resultado = N.apurarPeriodo(configuracao, linhas);
verificar('caso 12 — dias do mes', resultado.dias.length, 30);
verificar('caso 12 — dias trabalhados', resultado.totais.diasTrabalhados, 4);
verificar('caso 12 — computadas', resultado.totais.minutosComputados, 540 * 3 + 240);
verificar('caso 12 — diurnas normais', resultado.totais.normaisDiurnas, 60 * 3);
verificar('caso 12 — noturnas normais', resultado.totais.normaisNoturnas, 420 * 3);
verificar('caso 12 — extras noturnas', resultado.totais.extrasNoturnas, 60 * 3);
verificar('caso 12 — extras diurnas (feriado)', resultado.totais.extrasDiurnas, 240);
verificar('caso 12 — extras totais', resultado.totais.extrasTotais, 60 * 3 + 240);

var valores = N.apurarValores(resultado, {
    salario: 2200, divisor: 220,
    adicionalExtra: 50, adicionalExtraDsr: 100, adicionalNoturno: 20,
    calcularDsr: false, calcularFgts: false
});
verificar('caso 12 — valor da hora', valores.valorHora, 10);
/* 3h extras noturnas em dia comum: 3 x 10 x 1,20 x 1,50 = 54,00 */
verificar('caso 12 — extras noturnas em reais', valores.valorExtrasNoturnas, 54);
/* 4h extras no feriado, diurnas: 4 x 10 x 2,00 = 80,00 */
verificar('caso 12 — extras diurnas em reais', valores.valorExtrasDiurnas, 80);
/* 21h noturnas dentro da jornada normal: 21 x 10 x 0,20 = 42,00 */
verificar('caso 12 — adicional noturno em reais', valores.valorAdicionalNoturno, 42);
verificar('caso 12 — variaveis', valores.variaveis, 176);

/* ---- Caso 13: DSR sobre as variaveis ------------------------------- */
var comDsr = N.apurarValores(resultado, {
    salario: 2200, divisor: 220,
    adicionalExtra: 50, adicionalExtraDsr: 100, adicionalNoturno: 20,
    calcularDsr: true, calcularFgts: true
});
/* Setembro/2026: 30 dias, 4 domingos, feriado de 07/09 numa segunda = 5 dias de
   descanso e 25 dias uteis. */
verificar('caso 13 — dias de descanso', comDsr.diasDescanso, 5);
verificar('caso 13 — dias uteis', comDsr.diasUteis, 25);
verificar('caso 13 — DSR', comDsr.dsr, (176 / 25) * 5);
verificar('caso 13 — FGTS de 8%', comDsr.fgts, (176 + (176 / 25) * 5) * 0.08);

/* ---- Caso 14: avisos de conformidade ------------------------------- */
var caso14 = dia([{ entrada: '08:00', saida: '13:00' }, { entrada: '13:30', saida: '18:00' }]);
verificar('caso 14 — aviso de intervalo insuficiente', caso14.avisos.length >= 1 ? 1 : 0, 1);

/* ---- Relatorio ------------------------------------------------------ */
if (falhas.length === 0) {
    console.log('OK — ' + totalTestes + ' verificações passaram.');
    process.exit(0);
}
console.log('FALHAS: ' + falhas.length + ' de ' + totalTestes + ' verificações.\n');
for (var i = 0; i < falhas.length; i++) { console.log('  [x] ' + falhas[i] + '\n'); }
process.exit(1);
