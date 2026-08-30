/*
 * build.js — gera dist/cartao-de-ponto.html: um unico arquivo, sem dependencia
 * externa, que roda offline com dois cliques. E esse o arquivo de distribuicao.
 *
 * Uso: node build.js
 */
'use strict';

var fs = require('fs');
var path = require('path');

var raiz = __dirname;
var destino = path.join(raiz, 'dist');
var arquivoFinal = path.join(destino, 'cartao-de-ponto.html');

function ler(relativo) {
    return fs.readFileSync(path.join(raiz, relativo), 'utf8');
}

var html = ler('index.html');
var css = ler('assets/css/app.css');
var nucleo = ler('assets/js/nucleo.js');
var app = ler('assets/js/app.js');

function substituirUma(texto, alvo, novo, rotulo) {
    var ocorrencias = texto.split(alvo).length - 1;
    if (ocorrencias !== 1) {
        throw new Error('Esperava 1 ocorrência de ' + rotulo + ', encontrei ' + ocorrencias + '.');
    }
    return texto.replace(alvo, function () { return novo; });
}

html = substituirUma(html,
    '<link rel="stylesheet" href="assets/css/app.css">',
    '<style>\n' + css + '\n</style>',
    'a folha de estilo');

html = substituirUma(html,
    '<script src="assets/js/nucleo.js"></script>',
    '<script>\n' + nucleo + '\n</script>',
    'o script do núcleo');

html = substituirUma(html,
    '<script src="assets/js/app.js"></script>',
    '<script>\n' + app + '\n</script>',
    'o script da interface');

/* Sanidade minima: nenhum caminho relativo pode sobrar no arquivo unico. */
if (html.indexOf('assets/') !== -1) {
    throw new Error('Sobrou referência a assets/ no arquivo gerado.');
}

fs.mkdirSync(destino, { recursive: true });
fs.writeFileSync(arquivoFinal, html, 'utf8');

var tamanho = (Buffer.byteLength(html, 'utf8') / 1024).toFixed(1);
console.log('Gerado: ' + path.relative(raiz, arquivoFinal) + ' (' + tamanho + ' KB)');
