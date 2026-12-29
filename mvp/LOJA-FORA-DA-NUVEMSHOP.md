# Como colocar a Vestiia numa loja fora da Nuvemshop

Vale para Shopify, WooCommerce, Tray, Loja Integrada, VTEX, Wix, Yampi, Bagy e site próprio.
Na Nuvemshop nada disso é preciso: a loja instala o app e pronto.

## O jeito normal: a loja se cadastra sozinha

A loja entra em vestiia.com.br/criar-conta.html (botões "Testar grátis" do site), informa nome,
site e e-mail e confirma o e-mail pelo link que chega. Nessa hora:

- a loja é criada no plano `teste` (7 dias ou 30 provas), com código tirado do site
  (lojabela.com.br vira `lojabela-com-br`);
- a página vestiia.com.br/instalar.html?loja=código mostra o código para colar, o passo a passo
  (Shopify, WordPress, Nuvemshop, Google Tag Manager, outras) e muda para "Tudo certo" quando o
  código aparece no site;
- chega o e-mail de boas-vindas com o link dessa página, e você recebe o aviso "Nova loja pelo site".

Proteções: o teste só começa depois de confirmar o e-mail; um teste por site e por e-mail;
e-mail descartável e endereço de plataforma (myshopify.com, lojavirtualnuvem.com.br...) são
recusados; no máximo 5 cadastros por hora da mesma conexão. A loja não entra no LOJAS do Render:
fica guardada no Turso.

## O jeito manual (você cadastra pela variável LOJAS)

Para quando você fecha direto com a loja (plano piloto, combinado à parte) ou ela pede ajuda.
São quatro passos: conferir o site, cadastrar a loja, mandar a linha de código para o lojista
e conferir de novo depois de instalado.

## 1. Conferir o site da loja (antes de fechar, se der)

Pegue o endereço de 2 ou 3 páginas de produto de roupa da loja, por exemplo um vestido, uma calça
e uma camiseta. No computador, rode:

```
cd mvp/web
npm run build
npm run conferir -- https://loja.com.br/produto/vestido-x https://loja.com.br/produto/calca-y
```

Para cada página, o resultado mostra uma de duas respostas:

- **PRONTA:** o provador achou a peça e o lugar do botão. Confira a foto da tela em
  `mvp/server/test/resultados/conferir-1.png`: o botão "Provar em mim" deve aparecer logo abaixo
  do botão de comprar.
- **PRECISA DE AJUSTE:** o site não tem as informações que o provador lê sozinho. Veja o passo
  "Ajustes" mais abaixo.

Isso não mexe no site da loja e não gasta prova.

Para ver como fica no celular, rode com `TELA=celular` antes do comando.

## 2. Cadastrar a loja no servidor

No Render, abra **talyo-provador → Environment → LOJAS** e acrescente a loja na lista.
Exemplo com a loja demo da Nuvemshop e uma loja nova:

```json
[
  {"id":"ns-8654435","nome":"Vestiia Demo","dominios":"talyodemo.lojavirtualnuvem.com.br","plano":"piloto"},
  {"id":"moda-bela","nome":"Moda Bela","dominios":"modabela.com.br","plano":"teste","email":"dona@modabela.com.br"}
]
```

- **id:** o código da loja, com letras minúsculas, números e hífen. Ele vai na linha de código do
  passo 3.
- **dominios:** o endereço do site, sem `https://` e sem `www`. O `www` e outros subdomínios já
  valem. Se a loja tiver mais de um endereço, separe por vírgula.
- **email:** o e-mail do lojista. É para lá que vão as boas-vindas, os avisos do fim do teste e o
  relatório do mês. Se ele assinar com outro e-mail, passa a valer o da assinatura.
- **plano:** `teste` (7 dias ou 30 provas), `start`, `essencial`, `profissional`, `avancado` ou
  `piloto`.

Salve. O Render reinicia o servidor sozinho em 1 ou 2 minutos.

Quando o lojista assinar pela página de assinatura, o plano muda sozinho. Não precisa editar
o LOJAS de novo.

## 3. Mandar a linha de código para o lojista

O lojista (ou quem cuida do site dele) cola esta linha no site, trocando `moda-bela` pelo id da
loja:

```html
<script src="https://api.vestiia.com.br/widget/provador-widget.js" data-api="https://api.vestiia.com.br" data-loja-id="moda-bela" defer></script>
```

Ela pode ir em qualquer lugar da página: no `<head>` ou no fim do `<body>`. Onde colar, em
cada plataforma:

- **Shopify:** Loja virtual → Temas → ⋯ → Editar código → `theme.liquid`, logo antes de `</head>`.
- **WooCommerce/WordPress:** com o plugin gratuito **WPCode**, em "Header & Footer" → Header.
- **Tray, Loja Integrada, Yampi, Bagy, Wix:** na área de "scripts" ou "código personalizado" do
  painel, marcada para todas as páginas.
- **VTEX ou site próprio:** quem desenvolve o site cola no modelo das páginas.
- **Qualquer plataforma com Google Tag Manager:** uma tag "HTML personalizado" com a linha
  acima, disparando em todas as páginas.

Opções que podem ir na mesma linha:

| Opção | O que faz |
|---|---|
| `data-cor="#7A00FF"` | cor do botão (o padrão é a do botão de comprar da loja) |
| `data-estilo="cheio"` | botão preenchido em vez de contorno |
| `data-texto="Provar"` | texto do botão (o padrão é "Provar em mim") |
| `data-marca="off"` | tira "Provador por Vestiia" do rodapé da janela |

## 4. Conferir depois de instalado

Abra uma página de produto de roupa no celular e no computador e veja se o botão aparece. Ele
não aparece em calçados, acessórios, peças infantis e páginas de categoria, e isso é de propósito.
O botão pode levar até 5 minutos para aparecer depois do cadastro, por causa do cache.

## Ajustes (quando o passo 1 diz "PRECISA DE AJUSTE")

Isso é raro, mais comum em site feito sob encomenda. Há dois caminhos.

### Caminho A: ajustes no cadastro (feito por nós, sem mexer no site)

No LOJAS, acrescente `ajustes` na loja, com o "endereço" (seletor CSS) das partes da página:

```json
{"id":"moda-bela","nome":"Moda Bela","dominios":"modabela.com.br","plano":"teste",
 "ajustes":{"produto":".pagina-produto","foto":".galeria img","nome":"h1.titulo","comprar":"#btn-comprar"}}
```

| Campo | Para que serve |
|---|---|
| `produto` | algo que só existe na página de produto (impede o botão em outras páginas) |
| `foto` | a foto principal do produto |
| `nome` | o nome do produto |
| `comprar` | o botão de comprar |
| `lugar` | onde pôr o botão, se não for logo abaixo do "comprar" |
| `tamanho` | o seletor de tamanho (um `<select>`) |
| `tipo` | `upper` (cima), `lower` (baixo) ou `overall` (vestido, macacão), se todas as peças forem do mesmo tipo |
| `imagens` | domínio de onde vêm as fotos, se for diferente do site e dos CDNs conhecidos |

Para descobrir os seletores, abra a página no Chrome, clique com o botão direito na foto e escolha
**Inspecionar**. Antes de salvar no Render, teste:

```
AJUSTES='{"foto":".galeria img","comprar":"#btn-comprar"}' npm run conferir -- https://loja.com.br/produto/x
```

### Caminho B: etiqueta no site (feita por quem cuida do site)

Na página de produto, quem desenvolve o site coloca:

```html
<div data-vestiia-foto="URL-DA-FOTO" data-vestiia-nome="NOME DO PRODUTO" data-vestiia-tipo="upper"></div>
<div data-vestiia-botao></div>  <!-- onde o botão deve aparecer -->
```

`data-vestiia-tipo` pode ser `upper`, `lower` ou `overall`. Sem ele, o tipo é descoberto pelo nome.

## De onde vêm as fotos das peças

Por segurança, o servidor só baixa a foto da peça de três lugares:

- do próprio site da loja (os domínios do cadastro);
- dos CDNs das plataformas: Nuvemshop, Shopify, VTEX, Tray, Loja Integrada, Wix, WordPress,
  Yampi, Bagy, Magazord, Cloudinary e imgix;
- dos domínios em `ajustes.imagens`.

Se a prova der "Esta peça não pode ser provada aqui", a foto vem de outro lugar. Descubra o domínio
da foto (clique com o botão direito → "Copiar endereço da imagem") e coloque em `ajustes.imagens`.
