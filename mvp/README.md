# Provador virtual: MVP

A cliente envia uma foto, escolhe uma peça e vê a peça vestida nela. É um widget em modal que a loja cola no site, com um back-end que chama a IA.

```
mvp/
├── server/                 back-end Node.js + Express
│   ├── motores/            um arquivo por motor, todos com provar(fotoPessoa, fotoRoupa)
│   │   ├── fashn.js        padrão: FASHN v1.6 no fal.ai (camisetas, camisas, bermudas...)
│   │   ├── flux.js         peças largas/compridas: FLUX Try-On Pro no fal.ai
│   │   ├── fal.js          chamada comum ao fal.ai e tradução dos erros
│   │   ├── teste.js        motor sem IA, para desenvolver a tela sem gastar cota
│   │   └── index.js        escolhe os motores pelas variáveis MOTOR e MOTOR_LARGAS
│   ├── src/
│   │   ├── app.js          rotas: POST /api/provar, GET /api/catalogo, /api/limite, /api/saude
│   │   ├── validacao.js    formato, tamanho, resolução e luz da foto
│   │   ├── limite.js       5 provas por visitante por dia
│   │   ├── lojas.js        lojas cadastradas, provas do mês e relatório (SQLite em dados/)
│   │   ├── planos.js       planos e preços
│   │   ├── fila.js         fila simples (1 rodando, 5 esperando)
│   │   ├── roupaExterna.js baixa a foto da peça da página da loja (só CDN da Nuvemshop)
│   │   ├── pecaLarga.js    decide pelo nome/tipo se a peça vai para o motor de peças largas
│   │   └── conferirFundo.js confere se a IA manteve o cenário da foto da cliente
│   ├── scripts/lojas.mjs   cadastro das lojas pelo terminal (npm run lojas)
│   ├── catalogo.json       o catálogo: id, nome, imagem, tipo, preço
│   ├── public/roupas/      imagens das peças da demonstração
│   └── test/               testes automáticos e testes com os motores reais
└── web/                    front-end React (Vite)
    ├── src/widget/         o widget: Provador.jsx, checarFoto.js, api.js, provador.css
    ├── src/App.jsx         página de demonstração
    └── src/embed.jsx       versão para colar no site (botão automático na Nuvemshop)
```

## Como rodar

Precisa de Node.js 22.13 ou mais novo (usa o SQLite que vem com o Node).

```bash
cd mvp/server
npm install
cp .env.example .env        # depois preencha as chaves (veja abaixo)
npm start                   # http://localhost:3001

# em outro terminal
cd mvp/web
npm install
npm run dev                 # http://localhost:5173 (a página de demonstração)
```

Para servir tudo de um lugar só: `cd mvp/web && npm run build`. O servidor passa a servir a demonstração em http://localhost:3001.

Para testar a tela sem IA (nada sai do computador): `MOTOR=teste npm start`.

### Chaves (só no `.env`, nunca no código)

| Variável | Para quê | Onde conseguir |
|---|---|---|
| `MOTOR` | `fashn` (padrão) ou `teste` | |
| `FAL_KEY` | FASHN e FLUX (a mesma chave). FASHN ~US$ 0,075 por prova, FLUX ~US$ 0,05-0,06. Aceita foto da peça vestida em modelo, não só em fundo liso | fal.ai/dashboard/keys |
| `FASHN_MODO` | `quality` (padrão, ~15 s), `balanced` ou `performance` | |
| `MOTOR_LARGAS` | Motor das peças largas/compridas (pantalona, vestido, saia, macacão). Vazio = `flux` quando `MOTOR=fashn` | O FASHN deixa essas peças justas; o FLUX mantém o caimento. O widget manda cortar o rosto e os pés da modelo da foto da peça |
| `LIMITE_FUNDO` | `22` | Se a IA trocar o cenário da foto, o servidor tenta de novo e, se repetir, não mostra a imagem |

Os outros valores (`LIMITE_DIARIO`, `TIMEOUT_MS`, `FILA_MAX`…) estão explicados no `.env.example`.

## Várias lojas

Cada loja é cadastrada no servidor com um código, os domínios do site e o plano. O botão só aparece se a loja está ativa, o site é um dos domínios dela (o `www.` e outros subdomínios valem) e ainda há provas no mês (ou ela aceitou provas extras).

```bash
cd mvp/server
npm run lojas -- criar futwear --nome "Futwear" --dominios lojafutwear.com.br --plano piloto
npm run lojas -- listar
npm run lojas -- relatorio futwear            # mês atual; ou relatorio futwear 2026-12
npm run lojas -- plano futwear essencial      # trocar de plano
npm run lojas -- extra futwear sim            # passar do limite, cobrando por prova extra
npm run lojas -- dominios futwear lojafutwear.com.br,futwear.com.br
npm run lojas -- desativar futwear            # ou ativar
```

| Plano | Provas no mês | Preço |
|---|---|---|
| `piloto` | 150 | grátis (só a Futwear) |
| `essencial` | 150 | R$ 199,90 |
| `profissional` | 500 | R$ 449,90 |
| `avancado` | 1.500 | R$ 1.149,90 |
| prova extra | — | R$ 1,50 |

O mês vira no horário de Brasília. Prova que falha não conta. O relatório mostra páginas com o botão, quantas abriram o provador, provas entregues, quantas clicaram em Comprar depois de provar, as peças mais provadas e o valor do mês. O banco guarda só contadores por dia, nada da cliente. Ele fica em `server/dados/talyo.db` (fora do git; outro caminho com `BANCO=`). **Faça backup desse arquivo**: é ele que diz quanto cobrar.

Em produção, ponha `EXIGIR_LOJA=1` no `.env`: sem isso, sites sem código também conseguem usar o provador (bom só para a demonstração local).

## Colocar no site da loja

```html
<script src="https://SEU-SERVIDOR/widget/provador-widget.js"
        data-api="https://SEU-SERVIDOR" data-loja-id="futwear"></script>

<button data-provador-roupa="camiseta-lisa">Provar em mim</button>
```

**Na Nuvemshop**, só a tag `<script>` basta: o botão "Provar em mim" aparece sozinho abaixo do "Comprar" nas páginas de produto de roupa (lê o nome e a foto da própria página; tênis, acessórios e infantil ficam de fora). A janela copia a cor do botão "Comprar", a fonte e o arredondamento da loja. Opções na tag: `data-loja="Nome"` (nome mostrado na janela; o padrão é o do cadastro), `data-cor="#ff6a00"`, `data-estilo="cheio"`, `data-texto="Provar"`, `data-auto="off"` (sem botão automático) e `data-marca="off"` (sem "Provador por TALYO AI" no rodapé).

Qualquer elemento com `data-provador-roupa="<id do catálogo>"` abre o modal com a peça escolhida. Por JavaScript: `window.Provador.abrir('camiseta-lisa')`. Com `data-loja-id`, o servidor confere o domínio pelo cadastro da loja; `ORIGENS_PERMITIDAS` pode ficar `*`.

## Catálogo

`server/catalogo.json`:

```json
{ "id": "camiseta-lisa", "nome": "Camiseta branca lisa", "imagem": "/roupas/camiseta-lisa.png", "tipo": "upper", "preco": 89.9 }
```

`tipo`: `upper` (parte de cima), `lower` (parte de baixo) ou `overall` (vestido, macacão). `fotoPeca` (opcional): `model` (peça vestida numa modelo), `flat-lay` (peça em fundo liso) ou `auto`. Peças `overall`, ou com nome de peça larga (pantalona, vestido, saia...), vão para o motor de peças largas.

## Trocar ou criar um motor

Crie `server/motores/meu-motor.js` exportando:

```js
export async function provar(fotoPessoa, fotoRoupa, { tipo, signal }) { /* ... */ return bufferDaImagem; }
export const nome = 'Meu motor';
export const provedor = 'Empresa X'; // aparece no aviso de privacidade
```

Registre em `motores/index.js` e use `MOTOR=meu-motor`. Para erros, lance `ErroMotor` (`motores/erros.js`) com o tipo `lotado`, `indisponivel`, `recusado` ou `falha`: o servidor converte em mensagem amigável e status HTTP.

## Privacidade (LGPD)

- **Aviso antes do envio**: uma linha discreta diz que, ao clicar em Provar, a foto vai para gerar a simulação e é apagada em seguida; "Saiba mais" diz para onde ela vai (o nome dos serviços de IA vem do servidor).
- **A foto não vai para o disco**: o upload fica só na memória (`multer.memoryStorage`). O servidor tira os metadados (inclusive GPS do EXIF) antes de mandar ao motor.
- **Apagada logo após responder**: os buffers da foto são zerados (não só largados) quando a resposta sai; o resultado é zerado depois de enviado. No navegador, as imagens somem quando o modal fecha.
- **Logs sem imagem e sem IP**: só rota, status, tempo e tipo de erro. O limite diário usa um hash do IP com um sal que muda todo dia, e só em memória.
- **O que este MVP não controla**: o que o serviço de IA faz com a foto. O pedido ao fal.ai usa `sync_mode`, para a imagem voltar direto e não ficar no histórico dele. Cite o fornecedor na política de privacidade da loja.

## Controle de custo

- 5 provas por visitante por dia (id aleatório guardado no navegador), mais um teto de 30 por IP para quem apaga o id. Prova que falha por culpa do motor (lotado, fora do ar, timeout) não conta.
- Fila: 1 prova rodando e até 5 esperando; acima disso, resposta imediata "o provador está lotado".
- Timeout de 60 s (incluindo o tempo na fila); a chamada ao motor é cancelada.

## Testes

```bash
cd mvp/server
npm test                          # 21 testes da API com motores falsos (rápido, sem IA)
node test/preparar-fotos.mjs      # baixa as fotos de teste para test/fotos/ (fora do git)
node test/motores.mjs             # testes com os motores reais (gasta cota)
                                  #   --motores fashn,flux  --tentativas 3  --so 1,2,4
node test/comparar-modelos.mjs    # mesma peça e fotos em vários modelos do fal, lado a lado (gasta cota)

cd ../web
npm run build && npm run e2e      # 17 testes no navegador (Chrome), com o motor de teste
node test/loja-real.mjs <url>     # põe o widget numa página real de produto da Nuvemshop (não envia prova)
                                  #   LOJA=futwear para testar com o código da loja
```

Os resultados (imagens, comparações e `motores.json`) ficam em `server/test/resultados/`.

### Limites conhecidos

- A checagem de pose (de lado, cortada, mais de uma pessoa) roda **só no navegador**, com MediaPipe. O servidor confere formato, tamanho, resolução e luz, mas não a pose: quem chamar a API direto consegue mandar uma foto de lado.
- O FASHN deixa peças largas justas (testado com macacão pantalona): por isso elas vão para o FLUX.
- O FLUX às vezes troca o cenário ou copia o rosto/calçado da modelo da loja. O widget corta o rosto e os pés da modelo da foto da peça, e o servidor confere o fundo e tenta de novo. A imagem do FLUX sai com até 1024 px de altura.
- A IA pode inventar detalhes da peça (ex.: um cinto que não existe). O resultado mostra a foto da loja ao lado e avisa que a peça recebida é a da foto.
