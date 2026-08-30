/*
 * app.js — interface do cartao de ponto.
 * Toda a matematica vive em nucleo.js; aqui so ha leitura de campos,
 * montagem de tabela e apresentacao.
 */
(function () {
    'use strict';

    var N = window.NucleoPonto;
    var CHAVE_ARMAZENAMENTO = 'cartao-ponto-estado-v1';
    var CHAVE_TEMA = 'cartao-ponto-tema';

    var estado = {
        identificacao: { empregador: '', empregado: '', funcao: '' },
        ano: 0, mes: 0,
        regimeFechamento: 'mes', diaFechamento: 20,
        tipoTrabalho: 'urbano',
        inicioNoturno: '22:00', fimNoturno: '05:00',
        horaReduzida: true, prorrogacao: true, tolerancia: true,
        limites: {
            domingo: '00:00', segunda: '08:00', terca: '08:00', quarta: '08:00',
            quinta: '08:00', sexta: '08:00', sabado: '04:00', feriado: '00:00'
        },
        limiteSemanal: '44:00', semanalAutomatico: true,
        modelo: {
            domingo: [{ entrada: '', saida: '' }, { entrada: '', saida: '' }],
            segunda: [{ entrada: '', saida: '' }, { entrada: '', saida: '' }],
            terca: [{ entrada: '', saida: '' }, { entrada: '', saida: '' }],
            quarta: [{ entrada: '', saida: '' }, { entrada: '', saida: '' }],
            quinta: [{ entrada: '', saida: '' }, { entrada: '', saida: '' }],
            sexta: [{ entrada: '', saida: '' }, { entrada: '', saida: '' }],
            sabado: [{ entrada: '', saida: '' }, { entrada: '', saida: '' }],
            feriado: [{ entrada: '', saida: '' }, { entrada: '', saida: '' }]
        },
        preservarPreenchidos: true,
        remuneracao: {
            salario: 0, divisor: 220, divisorLivre: 220,
            adicionalExtra: 50, adicionalExtraEspecial: 100, adicionalNoturno: 20,
            calcularDsr: true, calcularFgts: false, calcularIntervalo: true
        },
        linhas: {}
    };

    var ultimaApuracao = null;
    var chavesVisiveis = [];

    /* ---------------------------------------------------------------- *
     * Utilidades de DOM
     * ---------------------------------------------------------------- */

    function el(id) { return document.getElementById(id); }

    function texto(no, valor) { if (no) { no.textContent = valor; } }

    function moeda(valor) {
        return (Number(valor) || 0).toLocaleString('pt-BR',
            { style: 'currency', currency: 'BRL', minimumFractionDigits: 2 });
    }

    function numero(valor, casas) {
        return (Number(valor) || 0).toLocaleString('pt-BR',
            { minimumFractionDigits: casas, maximumFractionDigits: casas });
    }

    function horas(minutos) { return N.paraHoraMinuto(minutos); }

    /*
     * Horas decimais como entram na conta: ate 4 casas, sem zeros inuteis.
     * 3h55 vira 3,9167 — e nao 3,92 —, para que a formula exibida na memoria de
     * calculo chegue exatamente ao valor apresentado ao lado.
     */
    function decimalExato(minutos) {
        var valor = N.emHoras(minutos);
        var texto = (Math.round(valor * 10000) / 10000).toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
        return texto.replace('.', ',');
    }

    function horasComDecimal(minutos) {
        return N.paraHoraMinuto(minutos) + ' (' + numero(N.paraDecimal(minutos), 2) + 'h)';
    }

    function mostrarErro(idErro, mensagem, campo) {
        var alvo = el(idErro);
        if (alvo) { alvo.textContent = mensagem || ''; }
        if (campo) { campo.classList.toggle('campo-invalido', !!mensagem); }
    }

    function escapar(valor) {
        return String(valor === null || valor === undefined ? '' : valor)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    /*
     * Mascara aplicada a cada tecla: o usuario digita so numeros e os dois-pontos
     * aparecem sozinhos. Com dois digitos o valor continua "22", sem os dois-pontos
     * ao final — e isso que faz o backspace funcionar.
     */
    function mascararAoDigitar(campo) {
        var digitos = String(campo.value || '').replace(/[^0-9]/g, '').slice(0, 4);
        campo.value = digitos.length > 2 ? digitos.slice(0, 2) + ':' + digitos.slice(2) : digitos;
        return digitos.length;
    }

    /* Leva o cursor ao proximo campo de horario da mesma tabela. */
    function irParaProximaMarcacao(campo) {
        var tabela = campo.closest('table');
        if (!tabela) { return; }
        var campos = tabela.querySelectorAll('input.marcacao');
        for (var i = 0; i < campos.length - 1; i++) {
            if (campos[i] === campo) { campos[i + 1].focus(); campos[i + 1].select(); return; }
        }
    }

    /* Formata "2200" ou "22" como "22:00"; devolve '' se nao houver digito. */
    function formatarMarcacao(valor) {
        var digitos = String(valor || '').replace(/[^0-9]/g, '').slice(0, 4);
        if (digitos === '') { return ''; }
        var minutos = N.paraMinutos(digitos);
        if (minutos === null) { return String(valor); }
        return N.paraHoraMinuto(minutos);
    }

    /* ---------------------------------------------------------------- *
     * Armazenamento tolerante a falha (janela anonima, cookies bloqueados)
     * ---------------------------------------------------------------- */

    var Armazem = (function () {
        var memoria = {};
        var disponivel = false;
        try {
            window.localStorage.setItem('__teste__', '1');
            window.localStorage.removeItem('__teste__');
            disponivel = true;
        } catch (e) { disponivel = false; }
        return {
            ler: function (chave) {
                try { return disponivel ? window.localStorage.getItem(chave) : memoria[chave]; }
                catch (e) { return memoria[chave]; }
            },
            gravar: function (chave, valor) {
                try { if (disponivel) { window.localStorage.setItem(chave, valor); } else { memoria[chave] = valor; } }
                catch (e) { memoria[chave] = valor; }
            }
        };
    }());

    /* ---------------------------------------------------------------- *
     * Leitura dos parametros da tela para o estado
     * ---------------------------------------------------------------- */

    function lerCompetencia() {
        var valor = el('js-competencia').value;
        if (!valor || valor.indexOf('-') < 0) { return false; }
        var partes = valor.split('-');
        estado.ano = parseInt(partes[0], 10);
        estado.mes = parseInt(partes[1], 10);
        return !isNaN(estado.ano) && !isNaN(estado.mes);
    }

    function lerParametros() {
        estado.identificacao.empregador = el('js-empregador').value;
        estado.identificacao.empregado = el('js-empregado').value;
        estado.identificacao.funcao = el('js-funcao').value;

        estado.regimeFechamento = el('js-regime-fechamento').value;
        estado.diaFechamento = parseInt(el('js-dia-fechamento').value, 10) || 20;

        estado.tipoTrabalho = el('js-tipo-trabalho').value;
        estado.inicioNoturno = el('js-noturno-inicio').value;
        estado.fimNoturno = el('js-noturno-fim').value;
        estado.horaReduzida = el('js-hora-reduzida').checked;
        estado.prorrogacao = el('js-prorrogacao').checked;
        estado.tolerancia = el('js-tolerancia').checked;

        for (var i = 0; i < N.DIAS_SEMANA.length; i++) {
            estado.limites[N.DIAS_SEMANA[i]] = el('js-limite-' + N.DIAS_SEMANA[i]).value;
        }
        estado.limites.feriado = el('js-limite-feriado').value;
        estado.semanalAutomatico = el('js-semanal-automatico').checked;
        estado.limiteSemanal = el('js-limite-semanal').value;

        var r = estado.remuneracao;
        r.salario = parseFloat(el('js-salario').value) || 0;
        r.divisor = parseInt(el('js-divisor').value, 10);
        r.divisorLivre = parseInt(el('js-divisor-livre').value, 10) || 220;
        r.adicionalExtra = parseFloat(el('js-adicional-extra').value) || 0;
        r.adicionalExtraEspecial = parseFloat(el('js-adicional-extra-especial').value) || 0;
        r.adicionalNoturno = parseFloat(el('js-adicional-noturno').value) || 0;
        r.calcularDsr = el('js-dsr').checked;
        r.calcularIntervalo = el('js-intervalo').checked;
        r.calcularFgts = el('js-fgts').checked;
    }

    function aplicarEstadoNaTela() {
        el('js-empregador').value = estado.identificacao.empregador;
        el('js-empregado').value = estado.identificacao.empregado;
        el('js-funcao').value = estado.identificacao.funcao;
        el('js-competencia').value = estado.ano + '-' + (estado.mes < 10 ? '0' : '') + estado.mes;
        el('js-regime-fechamento').value = estado.regimeFechamento;
        el('js-dia-fechamento').value = estado.diaFechamento;
        el('js-dia-fechamento').disabled = estado.regimeFechamento !== 'dia';
        el('js-tipo-trabalho').value = estado.tipoTrabalho;
        el('js-noturno-inicio').value = estado.inicioNoturno;
        el('js-noturno-fim').value = estado.fimNoturno;
        el('js-hora-reduzida').checked = estado.horaReduzida;
        el('js-prorrogacao').checked = estado.prorrogacao;
        el('js-tolerancia').checked = estado.tolerancia;
        for (var i = 0; i < N.DIAS_SEMANA.length; i++) {
            el('js-limite-' + N.DIAS_SEMANA[i]).value = estado.limites[N.DIAS_SEMANA[i]];
        }
        el('js-limite-feriado').value = estado.limites.feriado;
        el('js-semanal-automatico').checked = estado.semanalAutomatico;
        el('js-limite-semanal').value = estado.limiteSemanal;
        el('js-limite-semanal').disabled = estado.semanalAutomatico;
        var r = estado.remuneracao;
        el('js-salario').value = r.salario;
        el('js-divisor').value = String(r.divisor);
        el('js-divisor-livre').value = r.divisorLivre;
        el('js-campo-divisor-livre').style.display = r.divisor === 0 ? '' : 'none';
        el('js-adicional-extra').value = r.adicionalExtra;
        el('js-adicional-extra-especial').value = r.adicionalExtraEspecial;
        el('js-adicional-noturno').value = r.adicionalNoturno;
        el('js-dsr').checked = r.calcularDsr;
        el('js-intervalo').checked = r.calcularIntervalo !== false;
        el('js-fgts').checked = r.calcularFgts;
        el('js-preservar-preenchidos').checked = estado.preservarPreenchidos !== false;
        montarModelo();
        atualizarFundamentoNoturno();
    }

    function atualizarFundamentoNoturno() {
        var perfil = N.PERFIS[estado.tipoTrabalho];
        texto(el('js-fundamento-noturno'), perfil ? perfil.fundamento
            : 'Horário noturno definido em norma coletiva (CLT, art. 611-A).');
    }

    function aplicarPerfil(tipo) {
        var perfil = N.PERFIS[tipo];
        if (!perfil) { atualizarFundamentoNoturno(); return; }
        el('js-noturno-inicio').value = perfil.inicioNoturno;
        el('js-noturno-fim').value = perfil.fimNoturno;
        el('js-hora-reduzida').checked = perfil.horaReduzida;
        el('js-adicional-noturno').value = perfil.adicionalNoturno;
        atualizarFundamentoNoturno();
    }

    function somaDosLimites() {
        var soma = 0;
        for (var i = 0; i < N.DIAS_SEMANA.length; i++) {
            soma += N.paraMinutos(estado.limites[N.DIAS_SEMANA[i]]) || 0;
        }
        return soma;
    }

    function divisorEfetivo() {
        var r = estado.remuneracao;
        return r.divisor === 0 ? r.divisorLivre : r.divisor;
    }

    /* ---------------------------------------------------------------- *
     * Validacao dos parametros
     * ---------------------------------------------------------------- */

    function validarParametros() {
        var ok = true;
        var inicio = N.paraMinutos(estado.inicioNoturno);
        var fim = N.paraMinutos(estado.fimNoturno);
        mostrarErro('js-erro-noturno-inicio', inicio === null ? 'Horário inválido. Use hh:mm.' : '', el('js-noturno-inicio'));
        mostrarErro('js-erro-noturno-fim', fim === null ? 'Horário inválido. Use hh:mm.' : '', el('js-noturno-fim'));
        if (inicio === null || fim === null) { ok = false; }
        else if (inicio === fim) {
            mostrarErro('js-erro-noturno-fim', 'Início e fim do período noturno são iguais.', el('js-noturno-fim'));
            ok = false;
        }
        var limitesInvalidos = [];
        var campos = N.DIAS_SEMANA.concat(['feriado']);
        for (var i = 0; i < campos.length; i++) {
            var campo = el('js-limite-' + campos[i]);
            var valido = N.paraMinutos(campo.value) !== null;
            campo.classList.toggle('campo-invalido', !valido);
            if (!valido) { limitesInvalidos.push(campo.previousElementSibling ? campo.previousElementSibling.textContent : campos[i]); }
        }
        mostrarErro('js-erro-limites', limitesInvalidos.length
            ? 'Limite diário inválido em: ' + limitesInvalidos.join(', ') + '. Use hh:mm.' : '');
        if (limitesInvalidos.length) { ok = false; }
        return ok;
    }

    /* ---------------------------------------------------------------- *
     * Jornada padrao por dia da semana
     * ---------------------------------------------------------------- */

    var ROTULOS_MODELO = [
        ['domingo', 'Domingo'], ['segunda', 'Segunda-feira'], ['terca', 'Terça-feira'],
        ['quarta', 'Quarta-feira'], ['quinta', 'Quinta-feira'], ['sexta', 'Sexta-feira'],
        ['sabado', 'Sábado'], ['feriado', 'Feriado']
    ];

    function garantirModelo(dia) {
        if (!estado.modelo) { estado.modelo = {}; }
        if (!estado.modelo[dia]) { estado.modelo[dia] = []; }
        var turnos = estado.modelo[dia];
        while (turnos.length < 2) { turnos.push({ entrada: '', saida: '' }); }
        return turnos;
    }

    /* Duracao de relogio de uma jornada modelo, so para conferencia visual. */
    function duracaoModelo(turnos) {
        var montagem = N.montarIntervalos(turnos);
        if (!montagem.intervalos.length) { return ''; }
        var total = 0;
        for (var i = 0; i < montagem.intervalos.length; i++) {
            total += montagem.intervalos[i].fim - montagem.intervalos[i].inicio;
        }
        return N.paraHoraMinuto(total);
    }

    function montarModelo() {
        var partes = [];
        for (var i = 0; i < ROTULOS_MODELO.length; i++) {
            var dia = ROTULOS_MODELO[i][0];
            var turnos = garantirModelo(dia);
            partes.push('<tr' + (dia === 'feriado' ? ' class="linha-feriado"' : '') + '>' +
                '<td class="dia-nome">' + ROTULOS_MODELO[i][1] + '</td>' +
                celulaModelo(dia, 0, 'entrada', turnos[0].entrada) +
                celulaModelo(dia, 0, 'saida', turnos[0].saida) +
                celulaModelo(dia, 1, 'entrada', turnos[1].entrada) +
                celulaModelo(dia, 1, 'saida', turnos[1].saida) +
                '<td class="total-modelo" data-total-modelo="' + dia + '">' +
                    (duracaoModelo(turnos) || '—') + '</td></tr>');
        }
        el('js-corpo-modelo').innerHTML = partes.join('');
    }

    function atualizarTotalModelo(dia) {
        var celula = el('js-corpo-modelo').querySelector('[data-total-modelo="' + dia + '"]');
        if (celula) { celula.textContent = duracaoModelo(garantirModelo(dia)) || '—'; }
    }

    function celulaModelo(dia, turno, papel, valor) {
        return '<td><input type="text" class="marcacao" inputmode="numeric" maxlength="5"' +
            ' data-papel="modelo" data-dia="' + dia + '" data-turno="' + turno + '"' +
            ' data-campo="' + papel + '" value="' + escapar(valor) + '"' +
            ' aria-label="' + papel + ' do turno ' + (turno + 1) + ' de ' + dia + '"></td>';
    }

    function linhaTemMarcacao(registro) {
        for (var i = 0; i < registro.turnos.length; i++) {
            if (registro.turnos[i].entrada || registro.turnos[i].saida) { return true; }
        }
        return false;
    }

    /*
     * Aplica a jornada padrao ao periodo. O feriado tem linha propria e nao recebe
     * a jornada do dia da semana em que caiu.
     */
    function aplicarModelo() {
        var preservar = el('js-preservar-preenchidos').checked;
        var aplicados = 0;
        for (var i = 0; i < chavesVisiveis.length; i++) {
            var chave = chavesVisiveis[i];
            var registro = garantirLinha(chave);
            if (preservar && linhaTemMarcacao(registro)) { continue; }
            var partes = chave.split('-');
            var data = N.criarData(+partes[0], +partes[1], +partes[2]);
            var dia = registro.feriado ? 'feriado' : N.DIAS_SEMANA[data.getDay()];
            var modelo = garantirModelo(dia);
            registro.turnos = [
                { entrada: modelo[0].entrada, saida: modelo[0].saida },
                { entrada: modelo[1].entrada, saida: modelo[1].saida }
            ];
            aplicados++;
        }
        montarTabela();
        recalcular();
        return aplicados;
    }

    /* Copia a jornada de um dia para o dia seguinte do periodo. */
    function copiarParaDiaSeguinte(chave) {
        var indice = chavesVisiveis.indexOf(chave);
        if (indice < 0 || indice + 1 >= chavesVisiveis.length) { return; }
        var origem = garantirLinha(chave);
        var destino = garantirLinha(chavesVisiveis[indice + 1]);
        destino.turnos = [
            { entrada: origem.turnos[0].entrada, saida: origem.turnos[0].saida },
            { entrada: origem.turnos[1].entrada, saida: origem.turnos[1].saida }
        ];
        montarTabela();
        recalcular();
    }

    /* ---------------------------------------------------------------- *
     * Montagem da tabela
     * ---------------------------------------------------------------- */

    function garantirLinha(chave) {
        if (!estado.linhas[chave]) {
            estado.linhas[chave] = {
                turnos: [{ entrada: '', saida: '' }, { entrada: '', saida: '' }],
                feriado: false, nomeFeriado: '', observacao: ''
            };
        }
        var linha = estado.linhas[chave];
        if (!linha.turnos) { linha.turnos = []; }
        while (linha.turnos.length < 2) { linha.turnos.push({ entrada: '', saida: '' }); }
        return linha;
    }

    function marcarFeriadosNacionais(dias) {
        var mapas = {};
        for (var i = 0; i < dias.length; i++) {
            var ano = dias[i].getFullYear();
            if (!mapas[ano]) { mapas[ano] = N.feriadosNacionais(ano); }
            var chave = N.chaveData(dias[i]);
            var nome = mapas[ano][chave];
            if (!nome) { continue; }
            var linha = garantirLinha(chave);
            /* Nao sobrepoe escolha manual ja registrada para aquele dia. */
            if (linha.nomeFeriado === '' && !linha.marcadoManualmente) {
                linha.feriado = true;
                linha.nomeFeriado = nome;
            }
        }
    }

    function montarTabela() {
        var periodo = N.montarPeriodo(estado.ano, estado.mes,
            estado.regimeFechamento === 'dia' ? estado.diaFechamento : 0);
        marcarFeriadosNacionais(periodo.dias);

        var corpo = el('js-corpo-ponto');
        var partes = [];
        chavesVisiveis = [];

        for (var i = 0; i < periodo.dias.length; i++) {
            var data = periodo.dias[i];
            var chave = N.chaveData(data);
            var linha = garantirLinha(chave);
            var indice = data.getDay();
            chavesVisiveis.push(chave);

            var classes = [];
            if (indice === 0) { classes.push('domingo'); }
            if (linha.feriado) { classes.push('feriado'); }

            partes.push('<tr data-chave="' + chave + '" class="' + classes.join(' ') + '">' +
                '<td class="data">' + N.formatarData(data) + '</td>' +
                '<td>' + N.DIAS_SEMANA_CURTO[indice] + '</td>' +
                '<td class="nao-imprimir"><input type="checkbox" data-papel="feriado"' +
                    (linha.feriado ? ' checked' : '') + ' title="' + escapar(linha.nomeFeriado || 'Marcar como feriado') +
                    '" aria-label="Feriado em ' + N.formatarData(data) + '"></td>' +
                celulaMarcacao(chave, 0, 'entrada', linha.turnos[0].entrada) +
                celulaMarcacao(chave, 0, 'saida', linha.turnos[0].saida) +
                celulaMarcacao(chave, 1, 'entrada', linha.turnos[1].entrada) +
                celulaMarcacao(chave, 1, 'saida', linha.turnos[1].saida) +
                '<td class="apurado" data-saida="intervalo">—</td>' +
                '<td class="apurado" data-saida="intervalo-suprimido">—</td>' +
                '<td class="apurado destaque" data-saida="trabalhadas">—</td>' +
                '<td class="apurado" data-saida="diurnas">—</td>' +
                '<td class="apurado" data-saida="noturnas">—</td>' +
                '<td class="apurado" data-saida="extras">—</td>' +
                '<td class="apurado" data-saida="extras-diurnas">—</td>' +
                '<td class="apurado" data-saida="extras-noturnas">—</td>' +
                '<td><input type="text" class="observacao" data-papel="observacao" value="' +
                    escapar(linha.observacao) + '" aria-label="Observação de ' + N.formatarData(data) + '">' +
                '<span data-saida="aviso"></span></td>' +
                '<td class="nao-imprimir"><button type="button" class="btn-copiar" data-papel="copiar"' +
                    (i === periodo.dias.length - 1 ? ' disabled' : '') +
                    ' title="Copiar esta jornada para o dia seguinte"' +
                    ' aria-label="Copiar a jornada de ' + N.formatarData(data) + ' para o dia seguinte">⇩</button></td>' +
                '</tr>');
        }
        corpo.innerHTML = partes.join('');
        texto(el('js-competencia-texto'),
            N.formatarData(periodo.inicio) + ' a ' + N.formatarData(periodo.fim) +
            ' · ' + periodo.dias.length + ' dias');
        texto(el('js-periodo-texto'),
            'Período: ' + N.formatarData(periodo.inicio) + ' a ' + N.formatarData(periodo.fim));
    }

    function celulaMarcacao(chave, turno, papel, valor) {
        return '<td><input type="text" class="marcacao" inputmode="numeric" maxlength="5"' +
            ' data-papel="marcacao" data-turno="' + turno + '" data-campo="' + papel + '"' +
            ' value="' + escapar(valor) + '" aria-label="' + papel + ' do turno ' + (turno + 1) +
            ' em ' + chave + '"></td>';
    }

    /* ---------------------------------------------------------------- *
     * Calculo e apresentacao
     * ---------------------------------------------------------------- */

    function recalcular() {
        lerParametros();
        if (estado.semanalAutomatico) {
            estado.limiteSemanal = N.paraHoraMinuto(somaDosLimites());
            el('js-limite-semanal').value = estado.limiteSemanal;
        }
        texto(el('js-soma-limites'), 'Soma dos limites diários: ' + N.paraHoraMinuto(somaDosLimites()));

        if (!validarParametros()) { return; }

        var configuracao = {
            ano: estado.ano, mes: estado.mes,
            diaFechamento: estado.regimeFechamento === 'dia' ? estado.diaFechamento : 0,
            inicioNoturno: estado.inicioNoturno, fimNoturno: estado.fimNoturno,
            horaReduzida: estado.horaReduzida, prorrogacao: estado.prorrogacao,
            tolerancia: estado.tolerancia,
            limites: estado.limites, limiteSemanal: estado.limiteSemanal
        };
        ultimaApuracao = N.apurarPeriodo(configuracao, estado.linhas);
        pintarLinhas();
        pintarRodape();
        pintarIndicadores();
        pintarSemanas();
        pintarValores();
        pintarAlertas();
        pintarBaseLegal();
        salvar();
    }

    function pintarLinhas() {
        var corpo = el('js-corpo-ponto');
        for (var i = 0; i < ultimaApuracao.dias.length; i++) {
            var linha = ultimaApuracao.dias[i];
            var tr = corpo.querySelector('tr[data-chave="' + linha.chave + '"]');
            if (!tr) { continue; }
            var a = linha.apuracao;
            tr.classList.toggle('feriado', linha.feriado);
            tr.classList.toggle('com-extra', a.extrasTotais > 0);

            var vazio = !a.temMarcacao;
            preencher(tr, 'intervalo', vazio || a.quantidadeTurnos < 2 ? '—' : horas(a.intervalo));
            preencher(tr, 'intervalo-suprimido', vazio ? '—' : horas(a.intervaloSuprimido));
            marcarExtra(tr, 'intervalo-suprimido', a.intervaloSuprimido > 0);
            preencher(tr, 'trabalhadas', vazio ? '—' : horas(a.minutosComputados));
            preencher(tr, 'diurnas', vazio ? '—' : horas(a.normaisDiurnas));
            preencher(tr, 'noturnas', vazio ? '—' : horas(a.normaisNoturnas));
            preencher(tr, 'extras', vazio ? '—' : horas(a.extrasTotais));
            preencher(tr, 'extras-diurnas', vazio ? '—' : horas(a.extrasDiurnas));
            preencher(tr, 'extras-noturnas', vazio ? '—' : horas(a.extrasNoturnas));

            marcarExtra(tr, 'extras', a.extrasTotais > 0);
            marcarExtra(tr, 'extras-diurnas', a.extrasDiurnas > 0);
            marcarExtra(tr, 'extras-noturnas', a.extrasNoturnas > 0);

            var aviso = tr.querySelector('[data-saida="aviso"]');
            var mensagens = a.erros.concat(a.avisos);
            if (aviso) {
                aviso.innerHTML = mensagens.length
                    ? ' <span class="sinal-aviso" title="' + escapar(mensagens.join(' ')) + '">!</span>' : '';
            }
        }
    }

    function preencher(tr, saida, valor) {
        var celula = tr.querySelector('[data-saida="' + saida + '"]');
        if (celula) { celula.textContent = valor; }
    }

    function marcarExtra(tr, saida, ativo) {
        var celula = tr.querySelector('[data-saida="' + saida + '"]');
        if (celula) { celula.classList.toggle('extra-positiva', ativo); }
    }

    function pintarRodape() {
        var t = ultimaApuracao.totais;
        el('js-rodape-ponto').innerHTML =
            '<tr><td colspan="7" style="text-align:right">Totais do período</td>' +
            '<td>' + horas(t.intervalo) + '</td>' +
            '<td>' + horas(t.intervaloSuprimido) + '</td>' +
            '<td>' + horas(t.minutosComputados) + '</td>' +
            '<td>' + horas(t.normaisDiurnas) + '</td>' +
            '<td>' + horas(t.normaisNoturnas) + '</td>' +
            '<td>' + horas(t.extrasTotais) + '</td>' +
            '<td>' + horas(t.extrasDiurnas) + '</td>' +
            '<td>' + horas(t.extrasNoturnas) + '</td>' +
            '<td></td><td class="nao-imprimir"></td></tr>';
    }

    function indicador(rotulo, valor, nota, modificador) {
        return '<div class="indicador ' + (modificador || '') + '">' +
            '<div class="rotulo">' + rotulo + '</div>' +
            '<div class="valor">' + valor + '</div>' +
            '<div class="nota">' + (nota || '') + '</div></div>';
    }

    function pintarIndicadores() {
        var t = ultimaApuracao.totais;
        el('js-indicadores').innerHTML =
            indicador('Horas trabalhadas', horas(t.minutosComputados),
                numero(N.paraDecimal(t.minutosComputados), 2) + 'h · em ' + t.diasTrabalhados + ' dias', 'principal') +
            indicador('Diurnas normais', horas(t.normaisDiurnas), numero(N.paraDecimal(t.normaisDiurnas), 2) + 'h') +
            indicador('Noturnas normais', horas(t.normaisNoturnas), numero(N.paraDecimal(t.normaisNoturnas), 2) + 'h') +
            indicador('Horas extras totais', horas(t.extrasTotais),
                'em ' + t.diasComExtra + ' dias', 'laranja') +
            indicador('Extras diurnas', horas(t.extrasDiurnas), numero(N.paraDecimal(t.extrasDiurnas), 2) + 'h') +
            indicador('Extras noturnas', horas(t.extrasNoturnas), numero(N.paraDecimal(t.extrasNoturnas), 2) + 'h') +
            indicador('Intervalo suprimido', horas(t.intervaloSuprimido),
                'em ' + t.diasComSupressao + ' dias', t.intervaloSuprimido > 0 ? 'laranja' : '');

        var linhas = [
            ['Horas de relógio efetivamente trabalhadas', horasComDecimal(t.minutosRelogio)],
            ['Horas de relógio no período noturno', horasComDecimal(t.minutosRelogioNoturnos)],
            ['Horas de relógio fora do período noturno', horasComDecimal(t.minutosRelogioDiurnos)],
            ['Acréscimo pela hora noturna ficta', horasComDecimal(t.horaFicta)],
            ['Horas computadas (relógio + hora ficta)', horasComDecimal(t.minutosComputados)],
            ['Horas noturnas computadas (base do adicional noturno)', horasComDecimal(t.noturnasComputadas)],
            ['Horas normais (dentro do limite diário)', horasComDecimal(t.normaisTotais)],
            ['Horas extraordinárias', horasComDecimal(t.extrasTotais)],
            ['Intervalos concedidos', horasComDecimal(t.intervalo)],
            ['Intervalos devidos (CLT, art. 71)', horasComDecimal(t.intervaloDevido)],
            ['Intervalo suprimido', horasComDecimal(t.intervaloSuprimido)]
        ];
        var html = '<table class="memoria"><thead><tr><th>Composição das horas</th>' +
            '<th class="numero">Total</th></tr></thead><tbody>';
        for (var i = 0; i < linhas.length; i++) {
            html += '<tr><td>' + linhas[i][0] + '</td><td class="numero">' + linhas[i][1] + '</td></tr>';
        }
        html += '</tbody></table>';
        if (estado.horaReduzida) {
            html += '<p class="nota-legal" style="margin-top:10px">A hora noturna de 52 min 30 s ' +
                '(CLT, art. 73, §1º) fez o período render <strong>' + horas(t.horaFicta) +
                '</strong> além do tempo de relógio. A redução alcança também as horas ' +
                'extraordinárias noturnas (OJ 127 da SDI-1 e IRR Tema 285 do TST).</p>';
        } else {
            html += '<p class="nota-legal" style="margin-top:10px">Hora noturna de 60 minutos: ' +
                'não há acréscimo ficto. É a regra do rural (Lei 5.889/73) e do urbano cuja ' +
                'norma coletiva afaste a redução.</p>';
        }
        el('js-detalhe-resumo').innerHTML = html;
        texto(el('js-resumo-cabeca'), horas(ultimaApuracao.totais.minutosComputados) +
            ' trabalhadas · ' + horas(ultimaApuracao.totais.extrasTotais) + ' extras');
    }

    function pintarSemanas() {
        var semanas = ultimaApuracao.semanas;
        var html = '<table class="memoria"><thead><tr>' +
            '<th>Semana</th><th class="numero">Horas computadas</th><th class="numero">Limite semanal</th>' +
            '<th class="numero">Excedente semanal</th><th class="numero">Extras pela apuração diária</th>' +
            '</tr></thead><tbody>';
        var somaExcedente = 0;
        for (var i = 0; i < semanas.length; i++) {
            var s = semanas[i];
            somaExcedente += s.excedente;
            html += '<tr><td>' + N.formatarData(s.inicio) + ' a ' + N.formatarData(s.fim) +
                (s.completa ? '' : ' <span class="nota-legal">(semana parcial)</span>') + '</td>' +
                '<td class="numero">' + horas(s.computados) + '</td>' +
                '<td class="numero">' + horas(s.limite) + '</td>' +
                '<td class="numero">' + horas(s.excedente) + '</td>' +
                '<td class="numero">' + horas(s.extrasDiarias) + '</td></tr>';
        }
        html += '<tr class="total"><td>Total</td>' +
            '<td class="numero">' + horas(ultimaApuracao.totais.minutosComputados) + '</td>' +
            '<td class="numero">—</td>' +
            '<td class="numero">' + horas(somaExcedente) + '</td>' +
            '<td class="numero">' + horas(ultimaApuracao.totais.extrasTotais) + '</td></tr>';
        html += '</tbody></table>' +
            '<p class="nota-legal" style="margin-top:10px">A apuração das horas extras é <strong>diária</strong>: ' +
            'o que passa do limite do dia é extraordinário. A coluna do excedente semanal serve de ' +
            'conferência do teto constitucional de 44 horas (CF, art. 7º, XIII) e sinaliza semanas ' +
            'que estouram o módulo ainda que nenhum dia isolado tenha estourado. Semanas parciais são ' +
            'as que ficam cortadas pelo início ou pelo fim do período de fechamento.</p>';
        el('js-tabela-semanas').innerHTML = html;
    }

    function pintarValores() {
        var r = estado.remuneracao;
        var valores = N.apurarValores(ultimaApuracao, {
            salario: r.salario, divisor: divisorEfetivo(),
            adicionalExtra: r.adicionalExtra, adicionalExtraDsr: r.adicionalExtraEspecial,
            adicionalNoturno: r.adicionalNoturno,
            calcularDsr: r.calcularDsr, calcularFgts: r.calcularFgts,
            calcularIntervalo: r.calcularIntervalo
        });
        var h = valores.horas;

        if (r.salario <= 0) {
            el('js-tabela-valores').innerHTML =
                '<div class="aviso neutro">Informe o salário base do mês nos parâmetros para converter ' +
                'as horas apuradas em valores.</div>';
            return;
        }

        var html = '<table class="memoria"><thead><tr><th>Verba</th><th class="numero">Horas</th>' +
            '<th class="numero">Cálculo</th><th class="numero">Valor</th></tr></thead><tbody>';

        html += linhaValor('Valor da hora normal', '', 
            moeda(r.salario) + ' ÷ ' + divisorEfetivo(), moeda(valores.valorHora));

        var fatorNoturno = 1 + valores.percentualNoturno / 100;
        if (h.extrasDiurnasComuns > 0) {
            html += linhaValor('Horas extras diurnas — dia comum', horas(h.extrasDiurnasComuns),
                decimalExato(h.extrasDiurnasComuns) + 'h × ' + moeda(valores.valorHora) +
                ' × ' + numero(1 + valores.percentualExtra / 100, 2),
                moeda(N.emHoras(h.extrasDiurnasComuns) * valores.valorHora * (1 + valores.percentualExtra / 100)));
        }
        if (h.extrasNoturnasComuns > 0) {
            html += linhaValor('Horas extras noturnas — dia comum', horas(h.extrasNoturnasComuns),
                decimalExato(h.extrasNoturnasComuns) + 'h × ' + moeda(valores.valorHora) +
                ' × ' + numero(fatorNoturno, 2) + ' × ' + numero(1 + valores.percentualExtra / 100, 2),
                moeda(N.emHoras(h.extrasNoturnasComuns) * valores.valorHora * fatorNoturno * (1 + valores.percentualExtra / 100)));
        }
        if (h.extrasDiurnasEspeciais > 0) {
            html += linhaValor('Horas extras diurnas — domingo e feriado', horas(h.extrasDiurnasEspeciais),
                decimalExato(h.extrasDiurnasEspeciais) + 'h × ' + moeda(valores.valorHora) +
                ' × ' + numero(1 + valores.percentualExtraEspecial / 100, 2),
                moeda(N.emHoras(h.extrasDiurnasEspeciais) * valores.valorHora * (1 + valores.percentualExtraEspecial / 100)));
        }
        if (h.extrasNoturnasEspeciais > 0) {
            html += linhaValor('Horas extras noturnas — domingo e feriado', horas(h.extrasNoturnasEspeciais),
                decimalExato(h.extrasNoturnasEspeciais) + 'h × ' + moeda(valores.valorHora) +
                ' × ' + numero(fatorNoturno, 2) + ' × ' + numero(1 + valores.percentualExtraEspecial / 100, 2),
                moeda(N.emHoras(h.extrasNoturnasEspeciais) * valores.valorHora * fatorNoturno * (1 + valores.percentualExtraEspecial / 100)));
        }
        if (h.noturnasNormais > 0) {
            html += linhaValor('Adicional noturno sobre as horas noturnas normais', horas(h.noturnasNormais),
                decimalExato(h.noturnasNormais) + 'h × ' + moeda(valores.valorHora) +
                ' × ' + numero(valores.percentualNoturno / 100, 2),
                moeda(valores.valorAdicionalNoturno));
        }
        html += '<tr><td colspan="3">Subtotal das parcelas variáveis</td>' +
            '<td class="numero">' + moeda(valores.variaveis) + '</td></tr>';
        if (r.calcularDsr) {
            html += linhaValor('DSR sobre as variáveis', '',
                moeda(valores.variaveis) + ' ÷ ' + valores.diasUteis + ' dias úteis × ' +
                valores.diasDescanso + ' de descanso', moeda(valores.dsr));
            html += '<tr><td colspan="3">Subtotal de natureza salarial</td>' +
                '<td class="numero">' + moeda(valores.subtotalSalarial) + '</td></tr>';
        }
        if (r.calcularIntervalo && h.intervaloSuprimido > 0) {
            html += linhaValor('Intervalo suprimido — indenização do art. 71, §4º',
                horas(h.intervaloSuprimido),
                decimalExato(h.intervaloSuprimido) + 'h × ' + moeda(valores.valorHora) +
                ' × ' + numero(1 + valores.percentualIntervalo / 100, 2),
                moeda(valores.valorIntervalo));
        }
        html += '<tr class="total"><td colspan="3">Total a pagar ao empregado</td>' +
            '<td class="numero">' + moeda(valores.totalDireto) + '</td></tr>';
        html += '</tbody></table>';
        if (r.calcularIntervalo && h.intervaloSuprimido > 0) {
            html += '<p class="nota-legal" style="margin-top:10px">A indenização do intervalo ' +
                'suprimido tem natureza <strong>indenizatória</strong> desde a Lei 13.467/2017 ' +
                '(CLT, art. 71, §4º): não integra a base do DSR, não gera reflexos em férias, 13º ' +
                'e aviso prévio, e não compõe a base do FGTS. Por isso aparece fora do subtotal ' +
                'salarial. Para o período anterior a 11/11/2017 a parcela era salarial e gerava ' +
                'reflexos.</p>';
        }

        if (r.calcularFgts) {
            html += '<div class="caixa-fgts"><strong>Recolhimento ao FGTS — conta vinculada (CEF)</strong>' +
                '<table class="memoria" style="margin-top:6px"><tbody>' +
                '<tr><td>FGTS de 8% sobre as parcelas de natureza salarial</td>' +
                '<td class="numero">' + moeda(valores.fgts) + '</td></tr></tbody></table>' +
                '<p class="nota-legal" style="margin:6px 0 0">Valor recolhido à conta vinculada do FGTS ' +
                'na Caixa Econômica Federal. Não integra o valor pago diretamente ao trabalhador.</p></div>';
        }

        html += '<p class="nota-legal" style="margin-top:12px">A hora extra noturna é apurada sobre a hora ' +
            'já acrescida do adicional noturno, porque este integra a base de cálculo daquela ' +
            '(IRR Tema 288 do TST). Sobre as horas noturnas cumpridas dentro da jornada normal paga-se ' +
            'apenas o adicional, pois a hora em si já está no salário do mês. A base de cálculo alcança ' +
            'os demais adicionais de natureza salarial (Súmula 264 do TST), que devem ser somados ao ' +
            'salário informado. Não estão computados aqui os reflexos em férias, 13º e aviso prévio.</p>';

        el('js-tabela-valores').innerHTML = html;
    }

    function linhaValor(rotulo, horasTexto, calculo, valor) {
        return '<tr><td>' + rotulo + '</td><td class="numero">' + (horasTexto || '—') +
            '</td><td class="numero">' + calculo + '</td><td class="numero">' + valor + '</td></tr>';
    }

    function pintarAlertas() {
        var partes = [];
        for (var i = 0; i < ultimaApuracao.erros.length; i++) {
            partes.push('<div class="aviso erro"><strong>Marcação incompleta.</strong> ' +
                escapar(ultimaApuracao.erros[i]) + '</div>');
        }
        for (var j = 0; j < ultimaApuracao.dias.length; j++) {
            var linha = ultimaApuracao.dias[j];
            for (var k = 0; k < linha.apuracao.avisos.length; k++) {
                partes.push('<div class="aviso"><strong>' + linha.dataTexto + ' (' + linha.diaSemana +
                    ')</strong> — ' + escapar(linha.apuracao.avisos[k]) + '</div>');
            }
        }
        for (var s = 0; s < ultimaApuracao.semanas.length; s++) {
            var semana = ultimaApuracao.semanas[s];
            if (semana.excedente > 0 && semana.completa) {
                partes.push('<div class="aviso"><strong>Semana de ' + N.formatarData(semana.inicio) +
                    ' a ' + N.formatarData(semana.fim) + '</strong> — ' + horas(semana.computados) +
                    ' computadas contra o limite semanal de ' + horas(semana.limite) +
                    ' (excedente de ' + horas(semana.excedente) + ').</div>');
            }
        }
        if (!partes.length) {
            partes.push('<div class="aviso neutro">Nenhuma inconsistência de jornada identificada ' +
                'nos parâmetros e marcações informados.</div>');
        }
        el('js-lista-alertas').innerHTML = partes.join('');
    }

    function pintarBaseLegal() {
        var perfil = N.PERFIS[estado.tipoTrabalho];
        var itens = [
            ['Jornada normal e hora extra', 'CLT, arts. 58 e 59; CF, art. 7º, XIII e XVI. Jornada de 8 horas diárias e 44 semanais, com adicional mínimo de 50% sobre a hora normal.'],
            ['Horário noturno aplicado', (perfil ? perfil.fundamento : 'Norma coletiva (CLT, art. 611-A)') +
                '. Neste cartão: das ' + estado.inicioNoturno + ' às ' + estado.fimNoturno + '.'],
            ['Hora noturna reduzida', 'CLT, art. 73, §1º. A hora do trabalho noturno urbano é computada como 52 minutos e 30 segundos. Sete horas de relógio das 22h às 5h equivalem a oito horas de jornada. ' +
                (estado.horaReduzida ? 'Aplicada neste cartão.' : 'Não aplicada neste cartão.')],
            ['Hora noturna rural', 'Lei 5.889/73, art. 7º. O noturno rural vai das 21h às 5h na lavoura e das 20h às 4h na pecuária, com hora de 60 minutos e adicional de 25%.'],
            ['Redução ficta nas horas extras', 'OJ 127 da SDI-1 do TST e IRR Tema 285. A redução da hora noturna alcança tanto o adicional quanto a apuração das horas extraordinárias noturnas.'],
            ['Prorrogação da jornada noturna', 'Súmulas 60, II e 376 do TST. Cumprida integralmente a jornada no período noturno e prorrogada esta, as horas prorrogadas seguem tratadas como noturnas. ' +
                (estado.prorrogacao ? 'Aplicada neste cartão.' : 'Não aplicada neste cartão.') +
                ' O IRR Tema 92 do TST está afetado, sem tese firmada, com suspensão nacional de processos — e norma coletiva pode dispor em sentido diverso (Tema 1046 do STF).'],
            ['Base de cálculo da hora extra noturna', 'IRR Tema 288 do TST: o adicional noturno integra a base de cálculo das horas extras prestadas em horário noturno. Súmula 264 do TST quanto aos demais adicionais salariais.'],
            ['Tolerância de marcação', 'CLT, art. 58, §1º: variações de até 5 minutos por marcação, limitadas a 10 minutos diários, não são computadas como jornada extraordinária. ' +
                (estado.tolerancia ? 'Aplicada neste cartão.' : 'Não aplicada neste cartão.') +
                ' A Súmula 366 do TST foi cancelada em 30/06/2025.'],
            ['Intervalo intrajornada', 'CLT, art. 71: nenhum intervalo para jornada de até 4 horas, 15 minutos para jornada acima de 4 até 6 horas e no mínimo 1 hora, no máximo 2, para jornada acima de 6 horas. A calculadora apura o tempo SUPRIMIDO — a diferença entre o devido e o concedido —, medindo a faixa pelo tempo efetivamente trabalhado no dia.'],
            ['Indenização do intervalo suprimido', 'CLT, art. 71, §4º, na redação da Lei 13.467/2017: paga-se apenas o período suprimido, com acréscimo de no mínimo 50%, e a parcela tem natureza indenizatória — sem reflexos e fora da base do FGTS. A Súmula 437 do TST, que mandava pagar o intervalo integral com natureza salarial, foi cancelada em 30/06/2025. Para períodos anteriores a 11/11/2017 aplica-se o regime antigo. O IRR Tema 14 do TST trata da supressão de até 5 minutos — não aplicada automaticamente aqui.'],
            ['Intervalo interjornada', 'CLT, art. 66, e Súmula 110 do TST: mínimo de 11 horas consecutivas entre duas jornadas.'],
            ['DSR sobre as variáveis', 'Lei 605/49 e Súmula 172 do TST. Divide-se o total das variáveis pelos dias úteis do período e multiplica-se pelos domingos e feriados. O sábado é dia útil.'],
            ['Controle de jornada', 'CLT, art. 74, §2º: obrigatório o registro para estabelecimentos com mais de 20 empregados. Súmula 338 do TST quanto ao ônus da prova.']
        ];
        var html = '<table class="memoria"><thead><tr><th>Tema</th><th>Fundamento</th></tr></thead><tbody>';
        for (var i = 0; i < itens.length; i++) {
            html += '<tr><td style="width:230px"><strong>' + itens[i][0] + '</strong></td><td>' + itens[i][1] + '</td></tr>';
        }
        html += '</tbody></table>';
        el('js-base-legal').innerHTML = html;
    }

    /* ---------------------------------------------------------------- *
     * Persistencia e arquivos
     * ---------------------------------------------------------------- */

    function salvar() {
        try { Armazem.gravar(CHAVE_ARMAZENAMENTO, JSON.stringify(estado)); } catch (e) { /* silencioso */ }
    }

    function carregar() {
        var bruto = Armazem.ler(CHAVE_ARMAZENAMENTO);
        if (!bruto) { return false; }
        try {
            var salvo = JSON.parse(bruto);
            if (!salvo || typeof salvo !== 'object') { return false; }
            mesclar(estado, salvo);
            return true;
        } catch (e) { return false; }
    }

    function mesclar(alvo, origem) {
        for (var chave in origem) {
            if (!Object.prototype.hasOwnProperty.call(origem, chave)) { continue; }
            var valor = origem[chave];
            if (valor && typeof valor === 'object' && !Array.isArray(valor) &&
                alvo[chave] && typeof alvo[chave] === 'object' && !Array.isArray(alvo[chave]) &&
                chave !== 'linhas') {
                mesclar(alvo[chave], valor);
            } else {
                alvo[chave] = valor;
            }
        }
    }

    function baixar(nomeArquivo, conteudo, tipo) {
        var blob = new Blob([conteudo], { type: tipo });
        var url = URL.createObjectURL(blob);
        var link = document.createElement('a');
        link.href = url;
        link.download = nomeArquivo;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    }

    function nomeBase() {
        var pedaco = (estado.identificacao.empregado || 'cartao-de-ponto')
            .toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        return pedaco + '-' + estado.ano + '-' + (estado.mes < 10 ? '0' : '') + estado.mes;
    }

    function exportarCsv() {
        if (!ultimaApuracao) { return; }
        var linhas = [];
        function campo(v) { return '"' + String(v).replace(/"/g, '""') + '"'; }
        linhas.push(['Empregador', estado.identificacao.empregador].map(campo).join(';'));
        linhas.push(['Empregado', estado.identificacao.empregado].map(campo).join(';'));
        linhas.push(['Função', estado.identificacao.funcao].map(campo).join(';'));
        linhas.push(['Período', N.formatarData(ultimaApuracao.periodo.inicio) + ' a ' +
            N.formatarData(ultimaApuracao.periodo.fim)].map(campo).join(';'));
        linhas.push(['Horário noturno', estado.inicioNoturno + ' às ' + estado.fimNoturno].map(campo).join(';'));
        linhas.push('');
        linhas.push(['Data', 'Dia', 'Feriado', 'Entrada 1', 'Saída 1', 'Entrada 2', 'Saída 2',
            'Intervalo concedido', 'Intervalo devido', 'Intervalo suprimido',
            'Horas trabalhadas', 'Diurnas normais', 'Noturnas normais',
            'Extras totais', 'Extras diurnas', 'Extras noturnas', 'Observação'].map(campo).join(';'));

        for (var i = 0; i < ultimaApuracao.dias.length; i++) {
            var d = ultimaApuracao.dias[i];
            var registro = estado.linhas[d.chave] || { turnos: [{}, {}] };
            var a = d.apuracao;
            linhas.push([
                d.dataTexto, d.diaSemana, d.feriado ? 'Sim' : '',
                registro.turnos[0].entrada || '', registro.turnos[0].saida || '',
                registro.turnos[1].entrada || '', registro.turnos[1].saida || '',
                a.temMarcacao ? horas(a.intervalo) : '',
                a.temMarcacao ? horas(a.intervaloDevido) : '',
                a.temMarcacao ? horas(a.intervaloSuprimido) : '',
                a.temMarcacao ? horas(a.minutosComputados) : '',
                a.temMarcacao ? horas(a.normaisDiurnas) : '',
                a.temMarcacao ? horas(a.normaisNoturnas) : '',
                a.temMarcacao ? horas(a.extrasTotais) : '',
                a.temMarcacao ? horas(a.extrasDiurnas) : '',
                a.temMarcacao ? horas(a.extrasNoturnas) : '',
                registro.observacao || ''
            ].map(campo).join(';'));
        }
        var t = ultimaApuracao.totais;
        linhas.push(['TOTAL', '', '', '', '', '', '', horas(t.intervalo), horas(t.intervaloDevido),
            horas(t.intervaloSuprimido), horas(t.minutosComputados),
            horas(t.normaisDiurnas), horas(t.normaisNoturnas), horas(t.extrasTotais),
            horas(t.extrasDiurnas), horas(t.extrasNoturnas), ''].map(campo).join(';'));

        baixar(nomeBase() + '.csv', '﻿' + linhas.join('\r\n'), 'text/csv;charset=utf-8');
    }

    function importarArquivo(arquivo) {
        var leitor = new FileReader();
        leitor.onload = function () {
            try {
                var dados = JSON.parse(String(leitor.result));
                if (!dados || typeof dados !== 'object' || !dados.limites) {
                    mostrarErro('js-erro-arquivo', 'Arquivo não reconhecido como cartão de ponto.');
                    return;
                }
                mostrarErro('js-erro-arquivo', '');
                mesclar(estado, dados);
                aplicarEstadoNaTela();
                lerCompetencia();
                montarTabela();
                recalcular();
            } catch (e) {
                mostrarErro('js-erro-arquivo', 'Não foi possível ler o arquivo: ' + e.message);
            }
        };
        leitor.onerror = function () { mostrarErro('js-erro-arquivo', 'Falha ao abrir o arquivo.'); };
        leitor.readAsText(arquivo);
    }

    /* ---------------------------------------------------------------- *
     * Tema
     * ---------------------------------------------------------------- */

    function aplicarTema(tema) {
        document.documentElement.setAttribute('data-tema', tema);
        texto(el('js-tema-texto'), tema === 'escuro' ? 'Tema claro' : 'Tema escuro');
        Armazem.gravar(CHAVE_TEMA, tema);
    }

    /* ---------------------------------------------------------------- *
     * Eventos
     * ---------------------------------------------------------------- */

    function ligarEventos() {
        var camposParametro = ['js-empregador', 'js-empregado', 'js-funcao',
            'js-noturno-inicio', 'js-noturno-fim', 'js-limite-semanal',
            'js-salario', 'js-divisor-livre', 'js-adicional-extra',
            'js-adicional-extra-especial', 'js-adicional-noturno'];
        for (var i = 0; i < camposParametro.length; i++) {
            el(camposParametro[i]).addEventListener('input', recalcular);
        }
        var limites = N.DIAS_SEMANA.concat(['feriado']);
        for (var j = 0; j < limites.length; j++) {
            el('js-limite-' + limites[j]).addEventListener('input', recalcular);
            el('js-limite-' + limites[j]).addEventListener('blur', function () {
                var formatado = formatarMarcacao(this.value);
                if (formatado) { this.value = formatado; }
                recalcular();
            });
        }
        var alternadores = ['js-hora-reduzida', 'js-prorrogacao', 'js-tolerancia', 'js-dsr',
            'js-intervalo', 'js-fgts'];
        for (var k = 0; k < alternadores.length; k++) {
            el(alternadores[k]).addEventListener('change', recalcular);
        }

        el('js-semanal-automatico').addEventListener('change', function () {
            el('js-limite-semanal').disabled = this.checked;
            recalcular();
        });

        el('js-divisor').addEventListener('change', function () {
            el('js-campo-divisor-livre').style.display = this.value === '0' ? '' : 'none';
            recalcular();
        });

        el('js-tipo-trabalho').addEventListener('change', function () {
            aplicarPerfil(this.value);
            recalcular();
        });

        el('js-competencia').addEventListener('change', function () {
            if (lerCompetencia()) { montarTabela(); recalcular(); }
        });

        el('js-regime-fechamento').addEventListener('change', function () {
            estado.regimeFechamento = this.value;
            el('js-dia-fechamento').disabled = this.value !== 'dia';
            montarTabela();
            recalcular();
        });

        el('js-dia-fechamento').addEventListener('change', function () {
            var dia = parseInt(this.value, 10);
            if (isNaN(dia) || dia < 1) { dia = 1; }
            if (dia > 31) { dia = 31; }
            this.value = dia;
            estado.diaFechamento = dia;
            montarTabela();
            recalcular();
        });

        /* Delegacao na tabela — os campos sao recriados a cada troca de mes. */
        var corpo = el('js-corpo-ponto');
        corpo.addEventListener('input', function (evento) {
            var alvo = evento.target;
            var tr = alvo.closest ? alvo.closest('tr') : null;
            if (!tr) { return; }
            var registro = garantirLinha(tr.getAttribute('data-chave'));
            var papel = alvo.getAttribute('data-papel');
            if (papel === 'marcacao') {
                var digitados = mascararAoDigitar(alvo);
                registro.turnos[parseInt(alvo.getAttribute('data-turno'), 10)][alvo.getAttribute('data-campo')] = alvo.value;
                /* Recalcula so com o horario inteiro ou com o campo vazio: recalcular a
                   cada digito exibiria totais sem sentido no meio da digitacao. */
                if (digitados === 0 || digitados === 4) { recalcular(); } else { salvar(); }
                if (digitados === 4) { irParaProximaMarcacao(alvo); }
            } else if (papel === 'observacao') {
                registro.observacao = alvo.value;
                salvar();
            }
        });
        corpo.addEventListener('click', function (evento) {
            var alvo = evento.target;
            if (alvo.getAttribute && alvo.getAttribute('data-papel') === 'copiar') {
                copiarParaDiaSeguinte(alvo.closest('tr').getAttribute('data-chave'));
            }
        });

        corpo.addEventListener('change', function (evento) {
            var alvo = evento.target;
            if (alvo.getAttribute('data-papel') !== 'feriado') { return; }
            var tr = alvo.closest('tr');
            var registro = garantirLinha(tr.getAttribute('data-chave'));
            registro.feriado = alvo.checked;
            registro.marcadoManualmente = true;
            if (!alvo.checked) { registro.nomeFeriado = ''; }
            recalcular();
        });
        corpo.addEventListener('blur', function (evento) {
            var alvo = evento.target;
            if (alvo.getAttribute('data-papel') !== 'marcacao') { return; }
            var formatado = formatarMarcacao(alvo.value);
            if (formatado !== alvo.value) {
                alvo.value = formatado;
                var tr = alvo.closest('tr');
                var registro = garantirLinha(tr.getAttribute('data-chave'));
                registro.turnos[parseInt(alvo.getAttribute('data-turno'), 10)][alvo.getAttribute('data-campo')] = formatado;
                recalcular();
            }
        }, true);

        var corpoModelo = el('js-corpo-modelo');
        corpoModelo.addEventListener('input', function (evento) {
            var alvo = evento.target;
            if (alvo.getAttribute('data-papel') !== 'modelo') { return; }
            var digitados = mascararAoDigitar(alvo);
            var dia = alvo.getAttribute('data-dia');
            garantirModelo(dia)[parseInt(alvo.getAttribute('data-turno'), 10)][alvo.getAttribute('data-campo')] = alvo.value;
            atualizarTotalModelo(dia);
            salvar();
            if (digitados === 4) { irParaProximaMarcacao(alvo); }
        });
        corpoModelo.addEventListener('blur', function (evento) {
            var alvo = evento.target;
            if (alvo.getAttribute('data-papel') !== 'modelo') { return; }
            var formatado = formatarMarcacao(alvo.value);
            if (formatado !== alvo.value) { alvo.value = formatado; }
            var dia = alvo.getAttribute('data-dia');
            garantirModelo(dia)[parseInt(alvo.getAttribute('data-turno'), 10)][alvo.getAttribute('data-campo')] = formatado;
            atualizarTotalModelo(dia);
            salvar();
        }, true);

        el('js-aplicar-modelo').addEventListener('click', aplicarModelo);
        el('js-preservar-preenchidos').addEventListener('change', function () {
            estado.preservarPreenchidos = this.checked;
            salvar();
        });

        el('js-marcar-feriados').addEventListener('click', function () {
            for (var i = 0; i < chavesVisiveis.length; i++) {
                garantirLinha(chavesVisiveis[i]).marcadoManualmente = false;
            }
            montarTabela();
            recalcular();
        });

        el('js-desmarcar-feriados').addEventListener('click', function () {
            for (var j = 0; j < chavesVisiveis.length; j++) {
                var registro = garantirLinha(chavesVisiveis[j]);
                registro.feriado = false;
                registro.nomeFeriado = '';
                registro.marcadoManualmente = true;
            }
            montarTabela();
            recalcular();
        });

        el('js-limpar-marcacoes').addEventListener('click', function () {
            for (var i = 0; i < chavesVisiveis.length; i++) {
                var registro = garantirLinha(chavesVisiveis[i]);
                registro.turnos = [{ entrada: '', saida: '' }, { entrada: '', saida: '' }];
                registro.observacao = '';
            }
            montarTabela();
            recalcular();
        });

        el('js-exportar-csv').addEventListener('click', exportarCsv);
        el('js-exportar-json').addEventListener('click', function () {
            baixar(nomeBase() + '.json', JSON.stringify(estado, null, 2), 'application/json');
        });
        el('js-importar').addEventListener('click', function () { el('js-arquivo').click(); });
        el('js-arquivo').addEventListener('change', function () {
            if (this.files && this.files[0]) { importarArquivo(this.files[0]); }
            this.value = '';
        });

        el('js-imprimir').addEventListener('click', function () { window.print(); });
        el('js-tema').addEventListener('click', function () {
            aplicarTema(document.documentElement.getAttribute('data-tema') === 'escuro' ? 'claro' : 'escuro');
        });

        var abas = document.querySelectorAll('.aba');
        for (var a = 0; a < abas.length; a++) {
            abas[a].addEventListener('click', function () {
                var todas = document.querySelectorAll('.aba');
                for (var b = 0; b < todas.length; b++) { todas[b].classList.remove('ativa'); }
                var paineis = document.querySelectorAll('.painel-aba');
                for (var c = 0; c < paineis.length; c++) { paineis[c].classList.remove('ativa'); }
                this.classList.add('ativa');
                el(this.getAttribute('data-painel')).classList.add('ativa');
            });
        }
    }

    /* ---------------------------------------------------------------- *
     * Inicializacao
     * ---------------------------------------------------------------- */

    function iniciar() {
        var hoje = new Date();
        estado.ano = hoje.getFullYear();
        estado.mes = hoje.getMonth() + 1;
        carregar();
        aplicarEstadoNaTela();
        aplicarTema(Armazem.ler(CHAVE_TEMA) === 'escuro' ? 'escuro' : 'claro');
        ligarEventos();
        lerCompetencia();
        montarTabela();
        recalcular();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', iniciar);
    } else {
        iniciar();
    }
}());
