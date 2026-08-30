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
verificar('caso 5 — intervalo concedido', caso5.intervalo, 60);
verificar('caso 5 — intervalo devido', caso5.intervaloDevido, 60);
verificar('caso 5 — nada suprimido', caso5.intervaloSuprimido, 0);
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
/* Os tres dias de 21h as 5h sao 8h de relogio sem intervalo: 60 min suprimidos
   por dia. 3h x R$ 10,00 x 1,50 = R$ 45,00, de natureza indenizatoria. */
verificar('caso 12 — intervalo suprimido no periodo', resultado.totais.intervaloSuprimido, 180);
verificar('caso 12 — indenizacao do intervalo', valores.valorIntervalo, 45);
verificar('caso 12 — total pago', valores.totalDireto, 176 + 45);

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
/* A indenizacao do intervalo fica fora da base do DSR e do FGTS (art. 71, §4º). */
verificar('caso 13 — subtotal salarial', comDsr.subtotalSalarial, 176 + (176 / 25) * 5);
verificar('caso 13 — total com a indenizacao', comDsr.totalDireto, 176 + (176 / 25) * 5 + 45);
var semIntervalo = N.apurarValores(resultado, {
    salario: 2200, divisor: 220, adicionalExtra: 50, adicionalExtraDsr: 100,
    adicionalNoturno: 20, calcularDsr: true, calcularFgts: true, calcularIntervalo: false
});
verificar('caso 13 — indenizacao desligada', semIntervalo.valorIntervalo, 0);

/* ---- Caso 14: avisos de conformidade ------------------------------- */
var caso14 = dia([{ entrada: '08:00', saida: '13:00' }, { entrada: '13:30', saida: '18:00' }]);
verificar('caso 14 — aviso de intervalo insuficiente', caso14.avisos.length >= 1 ? 1 : 0, 1);

/* ---- Caso 15: supressao do intervalo intrajornada (CLT art. 71) ---- */
/* O exemplo do enunciado: 08h-12h e 12h20-17h. Devido 60, concedido 20,
   suprimido 40 minutos. */
var caso15 = dia([{ entrada: '08:00', saida: '12:00' }, { entrada: '12:20', saida: '17:00' }]);
verificar('caso 15 — jornada de relogio', caso15.minutosRelogio, 520);
verificar('caso 15 — intervalo concedido', caso15.intervalo, 20);
verificar('caso 15 — intervalo devido', caso15.intervaloDevido, 60);
verificar('caso 15 — intervalo suprimido', caso15.intervaloSuprimido, 40);

/* Faixas do art. 71 pelo tempo efetivamente trabalhado. */
verificar('caso 15a — ate 4h nao exige intervalo', N.intervaloDevido(240), 0);
verificar('caso 15b — 4h01 exige 15 min', N.intervaloDevido(241), 15);
verificar('caso 15c — 6h exige 15 min', N.intervaloDevido(360), 15);
verificar('caso 15d — 6h01 exige 1h', N.intervaloDevido(361), 60);

/* Jornada de 4 horas: nada devido, nada suprimido. */
var caso15e = dia([{ entrada: '08:00', saida: '12:00' }]);
verificar('caso 15e — 4h sem intervalo nao gera supressao', caso15e.intervaloSuprimido, 0);

/* Jornada de 5 horas sem intervalo: 15 minutos suprimidos. */
var caso15f = dia([{ entrada: '08:00', saida: '13:00' }]);
verificar('caso 15f — 5h sem intervalo suprime 15 min', caso15f.intervaloSuprimido, 15);
var caso15g = dia([{ entrada: '08:00', saida: '11:00' }, { entrada: '11:05', saida: '13:00' }]);
verificar('caso 15g — 5h com 5 min concedidos suprime 10 min', caso15g.intervaloSuprimido, 10);

/* Intervalo acima de 2 horas gera aviso proprio. */
var caso15h = dia([{ entrada: '08:00', saida: '12:00' }, { entrada: '14:30', saida: '18:00' }]);
verificar('caso 15h — nada suprimido', caso15h.intervaloSuprimido, 0);
verificar('caso 15h — aviso do limite de 2h', caso15h.avisos.length >= 1 ? 1 : 0, 1);

/* ---- Caso 16: as tres formas de lancar o trabalho direto ----------- */
/* Turno unico no primeiro par, turno unico no segundo par e dois turnos com
   horarios identicos na saida e no retorno devem dar o mesmo resultado. */
var direto1 = dia([{ entrada: '22:00', saida: '05:00' }]);
var direto2 = dia([{}, { entrada: '22:00', saida: '05:00' }]);
var direto3 = dia([{ entrada: '22:00', saida: '01:00' }, { entrada: '01:00', saida: '05:00' }]);
verificar('caso 16 — turno unico no 2º par: horas iguais', direto2.minutosComputados, direto1.minutosComputados);
verificar('caso 16 — turno unico no 2º par: supressao igual', direto2.intervaloSuprimido, direto1.intervaloSuprimido);
verificar('caso 16 — horarios identicos: horas iguais', direto3.minutosComputados, direto1.minutosComputados);
verificar('caso 16 — horarios identicos: intervalo concedido zero', direto3.intervalo, 0);
verificar('caso 16 — horarios identicos: supressao integral', direto3.intervaloSuprimido, 60);
verificar('caso 16 — noturnas iguais', direto3.noturnasComputadas, direto1.noturnasComputadas);

/* ---- Caso 17: a conta em dinheiro nao arredonda a hora ------------- */
/* 35 minutos extras valem 35/60 x valor-hora x 1,5. Arredondar para 0,58h
   antes de multiplicar produziria R$ 8,70 em vez de R$ 8,75. */
var cfg17 = {
    ano: 2026, mes: 9, diaFechamento: 0,
    inicioNoturno: '22:00', fimNoturno: '05:00',
    horaReduzida: true, prorrogacao: false, tolerancia: false,
    limites: { domingo: '00:00', segunda: '08:00', terca: '08:00', quarta: '08:00',
        quinta: '08:00', sexta: '08:00', sabado: '08:00', feriado: '00:00' },
    limiteSemanal: '44:00'
};
var linhas17 = {};
linhas17['2026-09-01'] = { turnos: [{ entrada: '08:00', saida: '12:00' }, { entrada: '13:00', saida: '17:35' }] };
var res17 = N.apurarPeriodo(cfg17, linhas17);
verificar('caso 17 — 35 minutos extras', res17.totais.extrasTotais, 35);
var val17 = N.apurarValores(res17, {
    salario: 2200, divisor: 220, adicionalExtra: 50, adicionalExtraDsr: 100,
    adicionalNoturno: 20, calcularDsr: false, calcularFgts: false, calcularIntervalo: false
});
verificar('caso 17 — valor sem arredondar a hora', val17.valorExtrasDiurnas, (35 / 60) * 10 * 1.5);
verificar('caso 17 — confere em reais', Math.round(val17.valorExtrasDiurnas * 100) / 100, 8.75);

/* Indenizacao do intervalo com fracao de minuto: 3h55 = 3,9166...h */
var linhas17b = {};
linhas17b['2026-09-01'] = { turnos: [{ entrada: '08:00', saida: '12:00' }, { entrada: '12:05', saida: '17:00' }] };
var res17b = N.apurarPeriodo(cfg17, linhas17b);
verificar('caso 17b — 55 minutos suprimidos', res17b.totais.intervaloSuprimido, 55);
var val17b = N.apurarValores(res17b, {
    salario: 2200, divisor: 220, adicionalExtra: 50, adicionalExtraDsr: 100,
    adicionalNoturno: 20, calcularDsr: false, calcularFgts: false, calcularIntervalo: true
});
verificar('caso 17b — indenizacao exata', val17b.valorIntervalo, (55 / 60) * 10 * 1.5);

/* ---- Relatorio ------------------------------------------------------ */
if (falhas.length === 0) {
    console.log('OK — ' + totalTestes + ' verificações passaram.');
    process.exit(0);
}
console.log('FALHAS: ' + falhas.length + ' de ' + totalTestes + ' verificações.\n');
for (var i = 0; i < falhas.length; i++) { console.log('  [x] ' + falhas[i] + '\n'); }
process.exit(1);
