/*
 * nucleo.js — Motor de apuracao de jornada, hora noturna e horas extras.
 *
 * Nao toca no DOM: recebe dados, devolve dados. Isso permite testar a
 * apuracao por linha de comando (ver testes/nucleo.teste.js) sem navegador.
 *
 * Fundamentos aplicados:
 *   CLT art. 58        — jornada normal de 8h
 *   CLT art. 58 §1º    — variacoes de ate 5 min por marcacao, 10 min/dia
 *   CLT art. 59        — hora extra, adicional minimo de 50%
 *   CLT art. 66        — interjornada minima de 11h
 *   CLT art. 71        — intervalo intrajornada
 *   CLT art. 73        — noturno urbano 22h-5h, adicional 20%, hora de 52min30s
 *   Lei 5.889/73 art. 7º — noturno rural: lavoura 21h-5h, pecuaria 20h-4h,
 *                          adicional 25%, hora noturna de 60 minutos
 *   Sumula 60, II e Sumula 376 do TST — prorrogacao da jornada noturna
 *   OJ 127 SDI-1 e IRR Tema 285 — a reducao ficta vale tambem para as extras
 *   IRR Tema 288 do TST — o adicional noturno integra a base das extras noturnas
 *   Sumula 172 do TST e Lei 605/49 — DSR sobre as parcelas variaveis
 */
(function (raiz, fabrica) {
    'use strict';
    if (typeof module === 'object' && module.exports) { module.exports = fabrica(); }
    else { raiz.NucleoPonto = fabrica(); }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    var MINUTOS_DO_DIA = 1440;
    var MINUTOS_HORA_NOTURNA_URBANA = 52.5;   // CLT art. 73 §1º
    var TOLERANCIA_DIARIA = 10;               // CLT art. 58 §1º
    var TOLERANCIA_POR_MARCACAO = 5;          // CLT art. 58 §1º
    var INTERVALO_MAXIMO = 120;               // CLT art. 71, caput

    /*
     * Intervalo intrajornada devido, em minutos, conforme o tempo efetivamente
     * trabalhado no dia (CLT, art. 71):
     *   ate 4 horas ............... nenhum
     *   acima de 4 ate 6 horas .... 15 minutos
     *   acima de 6 horas .......... 60 minutos (maximo de 2 horas)
     */
    function intervaloDevido(minutosTrabalhados) {
        if (minutosTrabalhados > 360) { return 60; }
        if (minutosTrabalhados > 240) { return 15; }
        return 0;
    }

    /* Perfis de trabalho. O usuario pode sobrescrever qualquer campo. */
    var PERFIS = {
        urbano: {
            rotulo: 'Urbano',
            inicioNoturno: '22:00',
            fimNoturno: '05:00',
            horaReduzida: true,
            adicionalNoturno: 20,
            fundamento: 'CLT, art. 73, caput e §§ 1º e 2º'
        },
        lavoura: {
            rotulo: 'Rural — lavoura',
            inicioNoturno: '21:00',
            fimNoturno: '05:00',
            horaReduzida: false,
            adicionalNoturno: 25,
            fundamento: 'Lei 5.889/73, art. 7º, caput e parágrafo único'
        },
        pecuaria: {
            rotulo: 'Rural — pecuária',
            inicioNoturno: '20:00',
            fimNoturno: '04:00',
            horaReduzida: false,
            adicionalNoturno: 25,
            fundamento: 'Lei 5.889/73, art. 7º, caput e parágrafo único'
        }
    };

    var DIAS_SEMANA = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];
    var DIAS_SEMANA_CURTO = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

    /* ---------------------------------------------------------------- *
     * Conversao de tempo
     * ---------------------------------------------------------------- */

    /* "22:30" -> 1350. Aceita "2230", "22h30" e "22". Devolve null se vazio. */
    function paraMinutos(texto) {
        if (texto === null || texto === undefined) { return null; }
        var limpo = String(texto).replace(/[^0-9]/g, '');
        if (limpo === '') { return null; }
        var horas, minutos;
        if (limpo.length <= 2) { horas = parseInt(limpo, 10); minutos = 0; }
        else {
            minutos = parseInt(limpo.slice(-2), 10);
            horas = parseInt(limpo.slice(0, -2), 10);
        }
        if (isNaN(horas) || isNaN(minutos)) { return null; }
        if (horas > 24 || minutos > 59) { return null; }
        if (horas === 24 && minutos > 0) { return null; }
        return horas * 60 + minutos;
    }

    /* 1350 -> "22:30". Aceita fracao de minuto e arredonda. */
    function paraHoraMinuto(minutos) {
        var total = Math.round(Number(minutos) || 0);
        var negativo = total < 0;
        if (negativo) { total = -total; }
        var horas = Math.floor(total / 60);
        var resto = total % 60;
        return (negativo ? '-' : '') + pad(horas) + ':' + pad(resto);
    }

    /* 1350 -> 22.5 (horas decimais arredondadas, para exibicao) */
    function paraDecimal(minutos) {
        return Math.round(((Number(minutos) || 0) / 60) * 100) / 100;
    }

    /*
     * Horas decimais SEM arredondamento — e esta que entra na conta em dinheiro.
     * Arredondar a hora antes de multiplicar pelo valor-hora introduz diferenca de
     * centavos em cada verba, que se acumula ao longo do mes.
     */
    function emHoras(minutos) {
        return (Number(minutos) || 0) / 60;
    }

    function pad(numero) {
        return (numero < 10 ? '0' : '') + numero;
    }

    /* Minuto do relogio (0..1439) a partir de um minuto absoluto que pode
       ultrapassar a meia-noite. */
    function minutoDoRelogio(absoluto) {
        return ((absoluto % MINUTOS_DO_DIA) + MINUTOS_DO_DIA) % MINUTOS_DO_DIA;
    }

    /* ---------------------------------------------------------------- *
     * Datas — sempre ao meio-dia, para que fuso nenhum vire o dia
     * ---------------------------------------------------------------- */

    function criarData(ano, mes, dia) {
        return new Date(ano, mes - 1, dia, 12, 0, 0);
    }

    function ultimoDiaDoMes(ano, mes) {
        return new Date(ano, mes, 0).getDate();
    }

    function somarDias(data, dias) {
        return new Date(data.getFullYear(), data.getMonth(), data.getDate() + dias, 12, 0, 0);
    }

    function formatarData(data) {
        return pad(data.getDate()) + '/' + pad(data.getMonth() + 1) + '/' + data.getFullYear();
    }

    function chaveData(data) {
        return data.getFullYear() + '-' + pad(data.getMonth() + 1) + '-' + pad(data.getDate());
    }

    /*
     * Periodo de apuracao. Fechamento no ultimo dia do mes devolve o mes civil;
     * fechamento em outro dia (20, 25...) devolve do dia seguinte ao fechamento
     * do mes anterior ate o dia de fechamento do mes escolhido.
     */
    function montarPeriodo(ano, mes, diaFechamento) {
        var fim, inicio;
        if (!diaFechamento || diaFechamento >= ultimoDiaDoMes(ano, mes)) {
            inicio = criarData(ano, mes, 1);
            fim = criarData(ano, mes, ultimoDiaDoMes(ano, mes));
        } else {
            fim = criarData(ano, mes, diaFechamento);
            inicio = somarDias(criarData(ano, mes, diaFechamento), 0);
            var mesAnterior = mes === 1 ? 12 : mes - 1;
            var anoAnterior = mes === 1 ? ano - 1 : ano;
            var diaInicio = Math.min(diaFechamento + 1, ultimoDiaDoMes(anoAnterior, mesAnterior));
            inicio = criarData(anoAnterior, mesAnterior, diaInicio);
        }
        var dias = [];
        var cursor = inicio;
        var guarda = 0;
        while (cursor <= fim && guarda < 400) {
            dias.push(cursor);
            cursor = somarDias(cursor, 1);
            guarda++;
        }
        return { inicio: inicio, fim: fim, dias: dias };
    }

    /* ---------------------------------------------------------------- *
     * Feriados nacionais (Lei 662/49, Lei 6.802/80, Lei 9.093/95,
     * Lei 10.607/2002 e Lei 14.759/2023)
     * ---------------------------------------------------------------- */

    /* Domingo de Pascoa pelo algoritmo de Meeus/Butcher. */
    function domingoDePascoa(ano) {
        var a = ano % 19;
        var b = Math.floor(ano / 100);
        var c = ano % 100;
        var d = Math.floor(b / 4);
        var e = b % 4;
        var f = Math.floor((b + 8) / 25);
        var g = Math.floor((b - f + 1) / 3);
        var h = (19 * a + b - d - g + 15) % 30;
        var i = Math.floor(c / 4);
        var k = c % 4;
        var l = (32 + 2 * e + 2 * i - h - k) % 7;
        var m = Math.floor((a + 11 * h + 22 * l) / 451);
        var mes = Math.floor((h + l - 7 * m + 114) / 31);
        var dia = ((h + l - 7 * m + 114) % 31) + 1;
        return criarData(ano, mes, dia);
    }

    function feriadosNacionais(ano) {
        var lista = [
            { data: criarData(ano, 1, 1), nome: 'Confraternização Universal' },
            { data: criarData(ano, 4, 21), nome: 'Tiradentes' },
            { data: criarData(ano, 5, 1), nome: 'Dia do Trabalho' },
            { data: criarData(ano, 9, 7), nome: 'Independência' },
            { data: criarData(ano, 10, 12), nome: 'Nossa Senhora Aparecida' },
            { data: criarData(ano, 11, 2), nome: 'Finados' },
            { data: criarData(ano, 11, 15), nome: 'Proclamação da República' },
            { data: criarData(ano, 11, 20), nome: 'Consciência Negra' },
            { data: criarData(ano, 12, 25), nome: 'Natal' }
        ];
        var pascoa = domingoDePascoa(ano);
        lista.push({ data: somarDias(pascoa, -2), nome: 'Sexta-feira Santa' });
        var mapa = {};
        for (var i = 0; i < lista.length; i++) {
            mapa[chaveData(lista[i].data)] = lista[i].nome;
        }
        return mapa;
    }

    /* Pontos facultativos de alcance nacional — sugestao, nao feriado legal. */
    function pontosFacultativos(ano) {
        var pascoa = domingoDePascoa(ano);
        var mapa = {};
        mapa[chaveData(somarDias(pascoa, -48))] = 'Carnaval (segunda)';
        mapa[chaveData(somarDias(pascoa, -47))] = 'Carnaval (terça)';
        mapa[chaveData(somarDias(pascoa, -46))] = 'Quarta-feira de Cinzas';
        mapa[chaveData(somarDias(pascoa, 60))] = 'Corpus Christi';
        return mapa;
    }

    /* ---------------------------------------------------------------- *
     * Classificacao noturna
     * ---------------------------------------------------------------- */

    function ehMinutoNoturno(minutoRelogio, inicio, fim) {
        if (inicio === fim) { return false; }
        if (inicio < fim) { return minutoRelogio >= inicio && minutoRelogio < fim; }
        return minutoRelogio >= inicio || minutoRelogio < fim;   // janela que cruza a meia-noite
    }

    /*
     * Transforma as marcacoes do dia em intervalos absolutos crescentes,
     * contados a partir das 00:00 da data da linha. Saida menor ou igual a
     * entrada significa virada de dia.
     */
    function montarIntervalos(marcacoes) {
        var intervalos = [];
        var erros = [];
        var referencia = 0;
        for (var i = 0; i < marcacoes.length; i++) {
            var par = marcacoes[i] || {};
            var entrada = paraMinutos(par.entrada);
            var saida = paraMinutos(par.saida);
            if (entrada === null && saida === null) { continue; }
            if (entrada === null || saida === null) {
                erros.push('Turno ' + (i + 1) + ': informe a entrada e a saída.');
                continue;
            }
            var inicio = entrada;
            var fim = saida;
            var voltas = 0;
            while (inicio < referencia && voltas < 3) { inicio += MINUTOS_DO_DIA; voltas++; }
            voltas = 0;
            while (fim <= inicio && voltas < 3) { fim += MINUTOS_DO_DIA; voltas++; }
            if (fim - inicio > MINUTOS_DO_DIA) {
                erros.push('Turno ' + (i + 1) + ': duração superior a 24 horas.');
                continue;
            }
            intervalos.push({ inicio: inicio, fim: fim });
            referencia = fim;
        }
        return { intervalos: intervalos, erros: erros };
    }

    /* ---------------------------------------------------------------- *
     * Apuracao de um dia
     * ---------------------------------------------------------------- */

    /*
     * parametros esperados:
     *   marcacoes        [{entrada, saida}, {entrada, saida}]
     *   limiteDiario     minutos da jornada normal daquele dia (0 = tudo extra)
     *   inicioNoturno    minutos do relogio
     *   fimNoturno       minutos do relogio
     *   horaReduzida     true = hora noturna de 52min30s
     *   prorrogacao      true = aplica a Sumula 60, II do TST
     *   tolerancia       true = aplica o art. 58 §1º da CLT
     */
    function apurarDia(parametros) {
        var p = parametros || {};
        var montagem = montarIntervalos(p.marcacoes || []);
        var intervalos = montagem.intervalos;

        var resultado = {
            erros: montagem.erros,
            avisos: [],
            temMarcacao: intervalos.length > 0,
            quantidadeTurnos: intervalos.length,
            minutosRelogio: 0,
            minutosRelogioNoturnos: 0,
            minutosRelogioDiurnos: 0,
            minutosComputados: 0,
            normaisDiurnas: 0,
            normaisNoturnas: 0,
            extrasDiurnas: 0,
            extrasNoturnas: 0,
            normaisTotais: 0,
            extrasTotais: 0,
            noturnasComputadas: 0,
            horaFicta: 0,
            intervalo: 0,
            intervaloDevido: 0,
            intervaloSuprimido: 0,
            entradaAbsoluta: null,
            saidaAbsoluta: null,
            prorrogacaoAplicada: false,
            toleranciaAplicada: 0
        };
        if (!resultado.temMarcacao) { return resultado; }

        var inicioNoturno = p.inicioNoturno;
        var fimNoturno = p.fimNoturno;
        var peso = p.horaReduzida ? (60 / MINUTOS_HORA_NOTURNA_URBANA) : 1;
        var limite = Math.max(0, Number(p.limiteDiario) || 0);

        resultado.entradaAbsoluta = intervalos[0].inicio;
        resultado.saidaAbsoluta = intervalos[intervalos.length - 1].fim;

        /* Intervalo intrajornada = vao entre um turno e o seguinte. */
        for (var k = 1; k < intervalos.length; k++) {
            resultado.intervalo += intervalos[k].inicio - intervalos[k - 1].fim;
        }

        /*
         * Sumula 60, II do TST: cumprida integralmente a jornada no periodo
         * noturno e prorrogada esta, as horas prorrogadas seguem noturnas.
         * Exige que a jornada tenha comecado dentro da janela noturna e que o
         * trabalho alcance o termino dessa janela.
         */
        var limiteProrrogacao = null;
        if (p.prorrogacao) {
            var inicioJornada = intervalos[0].inicio;
            if (ehMinutoNoturno(minutoDoRelogio(inicioJornada), inicioNoturno, fimNoturno)) {
                var fimJanela = inicioJornada - minutoDoRelogio(inicioJornada) + fimNoturno;
                while (fimJanela <= inicioJornada) { fimJanela += MINUTOS_DO_DIA; }
                if (resultado.saidaAbsoluta > fimJanela) {
                    limiteProrrogacao = fimJanela;
                    resultado.prorrogacaoAplicada = true;
                }
            }
        }

        /* Percorre minuto a minuto, em ordem cronologica. */
        var acumulado = 0;   // minutos ja computados (com a ficta) na jornada
        for (var j = 0; j < intervalos.length; j++) {
            for (var m = intervalos[j].inicio; m < intervalos[j].fim; m++) {
                var noturno = ehMinutoNoturno(minutoDoRelogio(m), inicioNoturno, fimNoturno);
                if (!noturno && limiteProrrogacao !== null && m >= limiteProrrogacao) {
                    noturno = true;   // prorrogacao da jornada noturna
                }
                var valor = noturno ? peso : 1;

                resultado.minutosRelogio += 1;
                if (noturno) { resultado.minutosRelogioNoturnos += 1; }
                else { resultado.minutosRelogioDiurnos += 1; }

                var parteNormal;
                if (acumulado >= limite) { parteNormal = 0; }
                else if (acumulado + valor <= limite) { parteNormal = valor; }
                else { parteNormal = limite - acumulado; }
                var parteExtra = valor - parteNormal;

                if (noturno) {
                    resultado.normaisNoturnas += parteNormal;
                    resultado.extrasNoturnas += parteExtra;
                } else {
                    resultado.normaisDiurnas += parteNormal;
                    resultado.extrasDiurnas += parteExtra;
                }
                acumulado += valor;
            }
        }

        resultado.minutosComputados = acumulado;
        resultado.horaFicta = resultado.minutosComputados - resultado.minutosRelogio;
        resultado.noturnasComputadas = resultado.normaisNoturnas + resultado.extrasNoturnas;
        resultado.normaisTotais = resultado.normaisDiurnas + resultado.normaisNoturnas;
        resultado.extrasTotais = resultado.extrasDiurnas + resultado.extrasNoturnas;

        /*
         * CLT art. 58 §1º — variacoes de ate 5 minutos por marcacao, limitadas
         * a 10 minutos no dia, nao sao computadas como jornada extraordinaria.
         */
        if (p.tolerancia && resultado.extrasTotais > 0 && resultado.extrasTotais <= TOLERANCIA_DIARIA) {
            resultado.toleranciaAplicada = resultado.extrasTotais;
            resultado.normaisDiurnas += resultado.extrasDiurnas;
            resultado.normaisNoturnas += resultado.extrasNoturnas;
            resultado.normaisTotais = resultado.normaisDiurnas + resultado.normaisNoturnas;
            resultado.extrasDiurnas = 0;
            resultado.extrasNoturnas = 0;
            resultado.extrasTotais = 0;
        }

        /*
         * Intervalo intrajornada. O que importa a folha e ao calculo trabalhista e o
         * tempo SUPRIMIDO — a diferenca entre o intervalo devido e o efetivamente
         * concedido —, porque e ele que se indeniza com o acrescimo de 50%
         * (CLT, art. 71, §4º, na redacao da Lei 13.467/2017).
         *
         * Trabalho direto, sem intervalo, pode ser lancado de duas formas, e as duas
         * chegam ao mesmo resultado: um unico turno com a jornada inteira, ou dois
         * turnos com horarios identicos na saida e no retorno (22:00-01:00 e 01:00-05:00).
         * Nos dois casos o intervalo concedido e zero e a supressao e integral.
         */
        resultado.intervaloDevido = intervaloDevido(resultado.minutosRelogio);
        resultado.intervaloSuprimido = Math.max(0, resultado.intervaloDevido - resultado.intervalo);

        /* Avisos de conformidade do dia. */
        if (resultado.intervaloSuprimido > 0) {
            resultado.avisos.push('Intervalo suprimido em ' + paraHoraMinuto(resultado.intervaloSuprimido) +
                ': jornada de ' + paraHoraMinuto(resultado.minutosRelogio) + ' exige ' +
                paraHoraMinuto(resultado.intervaloDevido) + ' e foram concedidos ' +
                paraHoraMinuto(resultado.intervalo) + ' (CLT, art. 71 e §4º).');
        }
        if (resultado.intervalo > INTERVALO_MAXIMO) {
            resultado.avisos.push('Intervalo de ' + paraHoraMinuto(resultado.intervalo) +
                ' acima do limite de 2 horas — só é válido por acordo escrito ou norma coletiva ' +
                '(CLT, art. 71, caput).');
        }
        if (resultado.extrasTotais > 120) {
            resultado.avisos.push('Mais de 2 horas extras no dia — limite do art. 59 da CLT.');
        }
        return resultado;
    }

    /* ---------------------------------------------------------------- *
     * Apuracao do periodo inteiro
     * ---------------------------------------------------------------- */

    function zerarTotais() {
        return {
            minutosRelogio: 0, minutosRelogioNoturnos: 0, minutosRelogioDiurnos: 0,
            minutosComputados: 0, horaFicta: 0,
            normaisDiurnas: 0, normaisNoturnas: 0, normaisTotais: 0,
            extrasDiurnas: 0, extrasNoturnas: 0, extrasTotais: 0,
            noturnasComputadas: 0, intervalo: 0,
            intervaloDevido: 0, intervaloSuprimido: 0,
            diasTrabalhados: 0, diasComExtra: 0, diasComSupressao: 0
        };
    }

    function acumular(totais, dia) {
        totais.minutosRelogio += dia.minutosRelogio;
        totais.minutosRelogioNoturnos += dia.minutosRelogioNoturnos;
        totais.minutosRelogioDiurnos += dia.minutosRelogioDiurnos;
        totais.minutosComputados += dia.minutosComputados;
        totais.horaFicta += dia.horaFicta;
        totais.normaisDiurnas += dia.normaisDiurnas;
        totais.normaisNoturnas += dia.normaisNoturnas;
        totais.normaisTotais += dia.normaisTotais;
        totais.extrasDiurnas += dia.extrasDiurnas;
        totais.extrasNoturnas += dia.extrasNoturnas;
        totais.extrasTotais += dia.extrasTotais;
        totais.noturnasComputadas += dia.noturnasComputadas;
        totais.intervalo += dia.intervalo;
        totais.intervaloDevido += dia.intervaloDevido;
        totais.intervaloSuprimido += dia.intervaloSuprimido;
        if (dia.temMarcacao) { totais.diasTrabalhados += 1; }
        if (dia.extrasTotais > 0) { totais.diasComExtra += 1; }
        if (dia.intervaloSuprimido > 0) { totais.diasComSupressao += 1; }
    }

    /*
     * configuracao:
     *   ano, mes, diaFechamento
     *   inicioNoturno, fimNoturno   (texto "HH:MM")
     *   horaReduzida, prorrogacao, tolerancia   (boolean)
     *   limites: { domingo, segunda, ..., sabado, feriado }  em texto "HH:MM"
     *   limiteSemanal (texto "HH:MM")
     * linhas: mapa chaveData -> { turnos:[{entrada,saida},...], feriado:bool, observacao }
     */
    function apurarPeriodo(configuracao, linhas) {
        var cfg = configuracao || {};
        var registros = linhas || {};
        var periodo = montarPeriodo(cfg.ano, cfg.mes, cfg.diaFechamento);
        var inicioNoturno = paraMinutos(cfg.inicioNoturno);
        var fimNoturno = paraMinutos(cfg.fimNoturno);
        if (inicioNoturno === null) { inicioNoturno = paraMinutos(PERFIS.urbano.inicioNoturno); }
        if (fimNoturno === null) { fimNoturno = paraMinutos(PERFIS.urbano.fimNoturno); }

        var limites = cfg.limites || {};
        var dias = [];
        var totais = zerarTotais();
        var erros = [];
        var saidaAnterior = null;   // minuto absoluto contado a partir da data anterior
        var diasConsecutivos = 0;

        for (var i = 0; i < periodo.dias.length; i++) {
            var data = periodo.dias[i];
            var chave = chaveData(data);
            var registro = registros[chave] || {};
            var indiceSemana = data.getDay();
            var ehFeriado = !!registro.feriado;
            var limiteTexto = ehFeriado ? limites.feriado : limites[DIAS_SEMANA[indiceSemana]];
            var limiteMinutos = paraMinutos(limiteTexto);
            if (limiteMinutos === null) { limiteMinutos = 0; }

            var apuracao = apurarDia({
                marcacoes: registro.turnos || [],
                limiteDiario: limiteMinutos,
                inicioNoturno: inicioNoturno,
                fimNoturno: fimNoturno,
                horaReduzida: !!cfg.horaReduzida,
                prorrogacao: !!cfg.prorrogacao,
                tolerancia: !!cfg.tolerancia
            });

            /* CLT art. 66 — 11 horas entre o fim de uma jornada e o inicio da seguinte. */
            if (apuracao.temMarcacao && saidaAnterior !== null) {
                var descanso = (apuracao.entradaAbsoluta + MINUTOS_DO_DIA * i) - saidaAnterior;
                if (descanso < 660) {
                    apuracao.avisos.push('Interjornada de ' + paraHoraMinuto(descanso) +
                        ' — mínimo de 11h (CLT, art. 66; Súmula 110 do TST).');
                }
            }
            if (apuracao.temMarcacao) {
                saidaAnterior = apuracao.saidaAbsoluta + MINUTOS_DO_DIA * i;
                diasConsecutivos += 1;
                if (diasConsecutivos === 7) {
                    apuracao.avisos.push('Sétimo dia consecutivo de trabalho sem repouso (Lei 605/49; IRR Tema 265 do TST).');
                }
            } else {
                diasConsecutivos = 0;
            }

            for (var e = 0; e < apuracao.erros.length; e++) {
                erros.push(formatarData(data) + ' — ' + apuracao.erros[e]);
            }

            var linha = {
                chave: chave,
                data: data,
                dataTexto: formatarData(data),
                diaSemana: DIAS_SEMANA_CURTO[indiceSemana],
                indiceSemana: indiceSemana,
                feriado: ehFeriado,
                nomeFeriado: registro.nomeFeriado || '',
                observacao: registro.observacao || '',
                limiteDiario: limiteMinutos,
                apuracao: apuracao
            };
            dias.push(linha);
            acumular(totais, apuracao);
        }

        var semanas = montarSemanas(dias, paraMinutos(cfg.limiteSemanal) || 0);
        return {
            periodo: periodo,
            dias: dias,
            totais: totais,
            semanas: semanas,
            erros: erros,
            inicioNoturno: inicioNoturno,
            fimNoturno: fimNoturno
        };
    }

    /* Agrupa por semana civil (domingo a sabado) para conferir o limite semanal. */
    function montarSemanas(dias, limiteSemanal) {
        var semanas = [];
        var atual = null;
        for (var i = 0; i < dias.length; i++) {
            var linha = dias[i];
            if (atual === null || linha.indiceSemana === 0) {
                atual = {
                    inicio: linha.data, fim: linha.data,
                    computados: 0, extrasDiarias: 0, limite: limiteSemanal,
                    completa: linha.indiceSemana === 0
                };
                semanas.push(atual);
            }
            atual.fim = linha.data;
            atual.computados += linha.apuracao.minutosComputados;
            atual.extrasDiarias += linha.apuracao.extrasTotais;
        }
        for (var j = 0; j < semanas.length; j++) {
            var s = semanas[j];
            s.completa = s.completa && s.fim.getDay() === 6;
            s.excedente = Math.max(0, s.computados - s.limite);
        }
        return semanas;
    }

    /* ---------------------------------------------------------------- *
     * Valores
     * ---------------------------------------------------------------- */

    /*
     * remuneracao:
     *   salario           salario base do mes
     *   divisor           220 (44h), 200 (40h), 180, 150...
     *   adicionalExtra    % da hora extra em dia comum (minimo 50)
     *   adicionalExtraDsr % da hora extra em domingo/feriado (usual 100)
     *   adicionalNoturno  % do adicional noturno (20 urbano, 25 rural)
     *   calcularDsr       reflexo em DSR (Lei 605/49; Sumula 172 do TST)
     *   calcularFgts      informar o FGTS de 8% sobre as variaveis
     */
    function apurarValores(apuracao, remuneracao) {
        var r = remuneracao || {};
        var salario = Number(r.salario) || 0;
        var divisor = Number(r.divisor) || 220;
        var percentualExtra = Number(r.adicionalExtra) || 0;
        var percentualExtraEspecial = r.adicionalExtraDsr === undefined || r.adicionalExtraDsr === null
            ? percentualExtra : Number(r.adicionalExtraDsr);
        var percentualNoturno = Number(r.adicionalNoturno) || 0;
        var valorHora = divisor > 0 ? salario / divisor : 0;

        var horas = {
            extrasDiurnasComuns: 0, extrasNoturnasComuns: 0,
            extrasDiurnasEspeciais: 0, extrasNoturnasEspeciais: 0,
            noturnasNormais: 0, intervaloSuprimido: 0
        };
        var diasUteis = 0;
        var diasDescanso = 0;

        for (var i = 0; i < apuracao.dias.length; i++) {
            var linha = apuracao.dias[i];
            var especial = linha.feriado || linha.indiceSemana === 0;
            if (especial) { diasDescanso += 1; } else { diasUteis += 1; }
            if (especial) {
                horas.extrasDiurnasEspeciais += linha.apuracao.extrasDiurnas;
                horas.extrasNoturnasEspeciais += linha.apuracao.extrasNoturnas;
            } else {
                horas.extrasDiurnasComuns += linha.apuracao.extrasDiurnas;
                horas.extrasNoturnasComuns += linha.apuracao.extrasNoturnas;
            }
            horas.noturnasNormais += linha.apuracao.normaisNoturnas;
            horas.intervaloSuprimido += linha.apuracao.intervaloSuprimido;
        }

        var fatorNoturno = 1 + percentualNoturno / 100;
        var fatorExtra = 1 + percentualExtra / 100;
        var fatorExtraEspecial = 1 + percentualExtraEspecial / 100;

        /* IRR Tema 288 do TST: o adicional noturno integra a base da hora extra noturna. */
        var valorExtrasDiurnas = emHoras(horas.extrasDiurnasComuns) * valorHora * fatorExtra +
            emHoras(horas.extrasDiurnasEspeciais) * valorHora * fatorExtraEspecial;
        var valorExtrasNoturnas = emHoras(horas.extrasNoturnasComuns) * valorHora * fatorNoturno * fatorExtra +
            emHoras(horas.extrasNoturnasEspeciais) * valorHora * fatorNoturno * fatorExtraEspecial;
        /* Sobre as horas noturnas dentro da jornada normal paga-se so o adicional,
           porque a hora em si ja esta no salario do mes. */
        var valorAdicionalNoturno = emHoras(horas.noturnasNormais) * valorHora * (percentualNoturno / 100);

        var variaveis = valorExtrasDiurnas + valorExtrasNoturnas + valorAdicionalNoturno;
        var dsr = 0;
        if (r.calcularDsr && diasUteis > 0) {
            dsr = (variaveis / diasUteis) * diasDescanso;
        }
        var subtotalSalarial = variaveis + dsr;

        /*
         * Indenizacao do intervalo suprimido: periodo suprimido acrescido de 50%
         * (CLT, art. 71, §4º). Desde a Lei 13.467/2017 a parcela tem natureza
         * INDENIZATORIA — nao gera reflexos nem base de FGTS —, por isso fica fora
         * do subtotal salarial e da base do DSR.
         */
        var percentualIntervalo = r.adicionalIntervalo === undefined || r.adicionalIntervalo === null
            ? 50 : Number(r.adicionalIntervalo);
        var valorIntervalo = r.calcularIntervalo === false ? 0
            : emHoras(horas.intervaloSuprimido) * valorHora * (1 + percentualIntervalo / 100);

        var totalDireto = subtotalSalarial + valorIntervalo;
        var fgts = r.calcularFgts ? subtotalSalarial * 0.08 : 0;

        return {
            valorHora: valorHora,
            horas: horas,
            diasUteis: diasUteis,
            diasDescanso: diasDescanso,
            valorExtrasDiurnas: valorExtrasDiurnas,
            valorExtrasNoturnas: valorExtrasNoturnas,
            valorAdicionalNoturno: valorAdicionalNoturno,
            variaveis: variaveis,
            dsr: dsr,
            subtotalSalarial: subtotalSalarial,
            valorIntervalo: valorIntervalo,
            percentualIntervalo: percentualIntervalo,
            totalDireto: totalDireto,
            fgts: fgts,
            percentualExtra: percentualExtra,
            percentualExtraEspecial: percentualExtraEspecial,
            percentualNoturno: percentualNoturno
        };
    }

    return {
        MINUTOS_DO_DIA: MINUTOS_DO_DIA,
        MINUTOS_HORA_NOTURNA_URBANA: MINUTOS_HORA_NOTURNA_URBANA,
        TOLERANCIA_DIARIA: TOLERANCIA_DIARIA,
        TOLERANCIA_POR_MARCACAO: TOLERANCIA_POR_MARCACAO,
        INTERVALO_MAXIMO: INTERVALO_MAXIMO,
        intervaloDevido: intervaloDevido,
        PERFIS: PERFIS,
        DIAS_SEMANA: DIAS_SEMANA,
        DIAS_SEMANA_CURTO: DIAS_SEMANA_CURTO,
        paraMinutos: paraMinutos,
        paraHoraMinuto: paraHoraMinuto,
        paraDecimal: paraDecimal,
        emHoras: emHoras,
        minutoDoRelogio: minutoDoRelogio,
        criarData: criarData,
        somarDias: somarDias,
        ultimoDiaDoMes: ultimoDiaDoMes,
        formatarData: formatarData,
        chaveData: chaveData,
        montarPeriodo: montarPeriodo,
        domingoDePascoa: domingoDePascoa,
        feriadosNacionais: feriadosNacionais,
        pontosFacultativos: pontosFacultativos,
        ehMinutoNoturno: ehMinutoNoturno,
        montarIntervalos: montarIntervalos,
        apurarDia: apurarDia,
        apurarPeriodo: apurarPeriodo,
        apurarValores: apurarValores
    };
}));
