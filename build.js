/*
 * build.js — gera dist/cartao-de-ponto-mensal.html: arquivo único, autossuficiente,
 * que abre com dois cliques em qualquer navegador e funciona sem internet.
 *
 * As bibliotecas de exportação (jsPDF, jsPDF-AutoTable e SheetJS) são embutidas:
 * o produto nunca busca nada na rede.
 *
 * Uso: node build.js
 */
'use strict';

var fs = require('fs');
var path = require('path');

var raiz = __dirname;
var destino = path.join(raiz, 'dist');
var arquivoFinal = path.join(destino, 'cartao-de-ponto-mensal.html');

function ler(relativo) {
    return fs.readFileSync(path.join(raiz, relativo), 'utf8');
}

function substituirUma(texto, alvo, novo, rotulo) {
    var ocorrencias = texto.split(alvo).length - 1;
    if (ocorrencias !== 1) {
        throw new Error('Esperava 1 ocorrência de ' + rotulo + ', encontrei ' + ocorrencias + '.');
    }
    return texto.replace(alvo, function () { return novo; });
}

/* Um </script> dentro de uma string JavaScript fecharia a tag no HTML. */
function protegerScript(codigo) {
    return codigo.replace(/<\/script>/gi, '<\\/script>');
}

var html = ler('index.html');

html = substituirUma(html,
    '<link rel="stylesheet" href="assets/css/app.css">',
    '<style>\n' + ler('assets/css/app.css') + '\n</style>',
    'a folha de estilo');

var scripts = [
    ['assets/vendor/jspdf.umd.min.js', 'jsPDF'],
    ['assets/vendor/jspdf.plugin.autotable.min.js', 'jsPDF-AutoTable'],
    ['assets/vendor/xlsx.full.min.js', 'SheetJS'],
    ['assets/js/motor.js', 'o motor de cálculo'],
    ['assets/js/app.js', 'a interface']
];

scripts.forEach(function (par) {
    var codigo = ler(par[0]);
    if (par[0] === 'assets/js/motor.js') {
        /* O motor exporta para o Node por causa dos testes; no navegador sobra. */
        codigo = codigo.replace("if (typeof module !== 'undefined') module.exports = MOTOR;\n", '');
    }
    html = substituirUma(html,
        '<script src="' + par[0] + '"></script>',
        '<script>\n' + protegerScript(codigo) + '\n</script>',
        par[1]);
});

var AVISO_LICENCAS = '\n<!--\n  Bibliotecas de terceiros embutidas neste arquivo:\n' +
    '    jsPDF 2.5.1 e jsPDF-AutoTable 3.5.31 — licença MIT\n' +
    '    SheetJS (xlsx) 0.18.5 — licença Apache 2.0\n' +
    '  Os textos integrais das licenças acompanham o produto, na pasta vendor.\n-->\n';
/* `</body>` também aparece dentro das bibliotecas minificadas: o fecho real é
   o último do arquivo. */
var fechoBody = html.lastIndexOf('</body>');
if (fechoBody < 0) { throw new Error('Não encontrei o fecho do body.'); }
html = html.slice(0, fechoBody) + AVISO_LICENCAS + html.slice(fechoBody);

/*
 * Sanidade: o arquivo não pode BUSCAR nada na rede ao abrir. O que conta é
 * carregamento real — tag com src/href externo, @import de folha de estilo —,
 * e não menção a uma URL dentro de uma string. O jsPDF, por exemplo, cita um
 * CDN no modo de saída "pdfobjectnewwindow", que este produto nunca usa.
 */
var pendencias = [];

var tagsExternas = html.match(/<(?:script|link|img|iframe)\b[^>]*\b(?:src|href)\s*=\s*["']\s*(?:https?:)?\/\/[^"']*/gi);
if (tagsExternas) {
    tagsExternas.forEach(function (tag) { pendencias.push('tag busca recurso externo: ' + tag.slice(0, 90)); });
}
var tagsLocais = html.match(/<(?:script|link|img|iframe)\b[^>]*\b(?:src|href)\s*=\s*["'](?!#|data:|mailto:)[^"':][^"']*/gi);
if (tagsLocais) {
    tagsLocais.forEach(function (tag) { pendencias.push('tag busca arquivo ao lado: ' + tag.slice(0, 90)); });
}
var importes = html.match(/@import\s+url\([^)]*\)/gi);
if (importes) {
    importes.forEach(function (imp) { pendencias.push('folha de estilo importa: ' + imp); });
}
/* O modo de saída do jsPDF que buscaria script na rede não pode ser usado. */
if (/pdfobjectnewwindow/.test(ler('assets/js/app.js'))) {
    pendencias.push('a interface usa o modo pdfobjectnewwindow, que baixa script de CDN');
}
if (pendencias.length) {
    throw new Error('O arquivo gerado não é autossuficiente:\n  - ' + pendencias.join('\n  - '));
}

fs.mkdirSync(destino, { recursive: true });
fs.writeFileSync(arquivoFinal, html, 'utf8');

var tamanho = (Buffer.byteLength(html, 'utf8') / 1024 / 1024).toFixed(2);
console.log('Gerado: ' + path.relative(raiz, arquivoFinal) + ' (' + tamanho + ' MB)');
