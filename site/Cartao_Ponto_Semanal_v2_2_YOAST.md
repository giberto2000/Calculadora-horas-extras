# Yoast SEO — Cartão de Ponto Semanal v2.2

**Série:** Ferramentas do DP e RH (badge amarelo) · **Publicar como:** Post, widget "HTML personalizado" do Elementor

| Campo | Valor |
|---|---|
| URL / slug | `https://caltrab.com/calculadoras/cartao-de-ponto-semanal/` |
| Título SEO (43 caracteres) | Cartão de Ponto Semanal \| DP e RH \| CALTRAB |
| Meta description (153 caracteres) | Cartão de ponto semanal: apure horas extras diurnas e noturnas, folgas e feriados, com hora noturna reduzida e o valor devido pelos dois métodos. Grátis. |
| Frase-chave de foco | cartão de ponto |
| Frases-chave relacionadas | calculadora de cartão de ponto · horas extras noturnas · valor da hora extra noturna · hora noturna reduzida · intervalo intrajornada suprimido |
| Sinônimos | controle de ponto, folha de ponto, registro de jornada |

## Distribuição da frase-chave (conferida no arquivo)

- H1, primeiro parágrafo da introdução, 3 subtítulos H2 e 2 H3 do texto teórico
- 5 perguntas do FAQ, título do quiz, 1 enunciado do quiz, 2 frentes de flashcard
- Total na página: **19 ocorrências** · texto teórico com **815 palavras** (com títulos e quadros)

## Imagens

| Imagem | Tamanho | Onde |
|---|---|---|
| `cartao-de-ponto-semanal-og` | 1200×630 | Yoast → aba Redes Sociais |
| `cartao-de-ponto-semanal-thumb` | 600×400 | Imagem destacada do post |

**Texto alternativo (as duas):** Cartão de ponto semanal com horas normais, extras e noturnas — Ferramentas do DP e RH, CALTRAB

**Depois do upload:** o WordPress converte PNG em WebP. O HTML usa provisoriamente
`https://caltrab.com/wp-content/uploads/2026/11/cartao-de-ponto-semanal-og.webp`
(schema Article e metatags do arquivo completo). Se a URL real for outra, me avise para trocar.

## Checklist de publicação

1. Colar o `_ELEMENTOR.txt` no widget **HTML personalizado** (nunca no "Editor de texto").
2. Container do Elementor: **Encaixotado, 1140px** · Astra: **Largura total, sem sidebar**.
3. Preencher título, meta description, frase-chave e imagem social no Yoast.
4. Limpar o cache no Hostinger.
5. Registrar a URL em `urls-caltrab.md` antes de linkar a calculadora a partir de outras páginas.

## O que mudou na v2.2 (dez/2026)

Acrescentado o **bloco de conversão** para a versão mensal. Nada do cálculo foi tocado: o
motor, os resultados, as exportações e todo o conteúdo editorial continuam como estavam na
v2.1, e a distribuição da frase-chave conferida acima permanece válida — o bloco novo não usa
a frase-chave, de modo que não altera a densidade.

**Onde ficou:** logo após os botões de exportação, ao fim da seção da calculadora, antes da
introdução e do texto teórico. É o momento em que a pessoa acabou de ver os próprios números.

**O que tem:** selo "Versão completa", título, um parágrafo de contexto, uma tabela comparando
semanal e mensal em 16 linhas — 6 do que as duas fazem igual, 10 do que só a completa faz — e
o botão de ação. Um segundo ponto de entrada foi acrescentado como primeiro card da grade de
*Calculadoras e guias relacionados*.

**Classes novas** (prefixo único `conversao-`, a registrar em `nomenclatura.md` da skill
`caltrab-codigo` antes da próxima auditoria): `conversao-section`, `conversao-interno`,
`conversao-selo`, `conversao-titulo`, `conversao-texto`, `conversao-rolagem`,
`conversao-tabela`, `conversao-grupo`, `conversao-valor`, `conversao-sim`, `conversao-nao`,
`conversao-oculto`, `conversao-acoes`, `conversao-botao`, `conversao-nota`.

### ⚠ Pendência antes de publicar

As duas ligações apontam para `https://caltrab.com/calculadoras/cartao-de-ponto-mensal/` —
endereço que veio do próprio `canonical` do arquivo da mensal, **mas que ainda não existe**.
Publicar a semanal com esse link produz dois 404 na página. Antes de subir, uma das duas:

1. publicar a página da mensal nesse endereço; ou
2. me informar o endereço real da página de venda, que eu troco nos dois pontos.

A URL aparece em exatamente **dois lugares** do arquivo — o `href` do `conversao-botao` e o
`href` do primeiro `relacionadas-card`. Depois de definida, registrá-la em `urls-caltrab.md`.
