# Deriva o arquivo do Elementor a partir do COMPLETO: tira o <head> e o <body>.
import io, sys

def derivar(caminho_completo):
    c = io.open(caminho_completo, encoding='utf-8').read()
    linha1 = c.split('\n', 1)[0]
    i = c.index('<style>')
    j = c.rindex('</script>') + len('</script>')
    miolo = c[i:j]
    assert miolo.count('</head>\n<body>\n') == 1, 'esperava um unico fecho de head'
    miolo = miolo.replace('</head>\n<body>\n', '\n')
    return linha1 + '\n' + miolo + '\n'

if __name__ == '__main__':
    saida = derivar(sys.argv[1])
    io.open(sys.argv[2], 'w', encoding='utf-8').write(saida)
    print('gerado:', sys.argv[2], len(saida), 'bytes')
