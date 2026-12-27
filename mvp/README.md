# Provador virtual: MVP

A cliente envia uma foto, escolhe uma peça e vê a peça vestida nela. É um widget em modal que a loja cola no site, com um back-end que chama a IA.

```
mvp/
├── server/                 back-end Node.js + Express
│   ├── motores/            um arquivo por motor, todos com provar(fotoPessoa, fotoRoupa)
│   │   ├── nanobanana.js   padrão: Nano Banana 3 (Google) no fal.ai, para todas as peças
│   │   ├── fashn.js        reserva: FASHN v1.6 no fal.ai, quando o Nano Banana falha
│   │   ├── fal.js          chamada comum ao fal.ai e tradução dos erros
│   │   ├── teste.js        motor sem IA, para desenvolver a tela sem gastar cota
│   │   └── index.js        escolhe os motores pelas variáveis MOTOR e MOTOR_RESERVA
│   ├── src/
│   │   ├── app.js          rotas: POST /api/provar, GET /api/catalogo, /api/limite, /api/saude
│   │   ├── validacao.js    formato, tamanho, resolução e luz da foto
│   │   ├── limite.js       10 provas por visitante por dia
│   │   ├── lojas.js        lojas cadastradas, provas do mês e relatório (SQLite em dados/)
│   │   ├── planos.js       planos e preços
│   │   ├── fila.js         fila simples (1 rodando, 5 esperando)
│   │   ├── roupaExterna.js baixa a foto da peça da página da loja (só CDN da Nuvemshop)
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
| `MOTOR` | `nanobanana` (padrão, Nano Banana 3, ~US$ 0,05 por prova, 10-20 s), `fashn` (~US$ 0,075) ou `teste` | |
| `FAL_KEY` | A chave do fal.ai, a mesma para todos os motores. Aceita foto da peça vestida em modelo ou em fundo liso | fal.ai/dashboard/keys |
| `NANOBANANA_RESOLUCAO` | `1K` (padrão) ou `2K` (~50% mais caro) | |
| `MOTOR_RESERVA` | Motor usado quando o principal falha. Vazio = `fashn` com `MOTOR=nanobanana`; `nenhum` desliga | |
| `FASHN_MODO` | `quality` (padrão, ~15 s), `balanced` ou `performance` | |
| `LIMITE_FUNDO` | `22` | Se a IA trocar o cenário da foto, o servidor tenta de novo e, se repetir, não mostra a imagem |

Os outros valores (`LIMITE_DIARIO`, `TIMEOUT_MS`, `FILA_MAX`…) estão explicados no `.env.example`.

## Várias lojas

Cada loja é cadastrada no servidor com um código, os domínios do site e o plano. Há dois jeitos: pelo terminal (abaixo) ou pela variável `LOJAS` (lista JSON, veja `.env.example`), que o servidor aplica a cada início: cria as lojas que faltam e atualiza as outras. Na hospedagem, use a variável. O botão só aparece se a loja está ativa, o site é um dos domínios dela (o `www.` e outros subdomínios valem) e ainda há provas no mês (ou ela aceitou provas extras).

```bash
cd mvp/server
npm run lojas -- criar minha-loja --nome "Minha Loja" --dominios minhaloja.com.br --plano teste
npm run lojas -- listar
npm run lojas -- relatorio minha-loja            # mês atual; ou relatorio minha-loja 2026-12
npm run lojas -- plano minha-loja essencial      # trocar de plano
npm run lojas -- extra minha-loja sim            # passar do limite, cobrando por prova extra
npm run lojas -- dominios minha-loja minhaloja.com.br,minha-loja.lojavirtualnuvem.com.br
npm run lojas -- desativar minha-loja            # ou ativar
```

| Plano | Provas no mês | Preço |
|---|---|---|
| `teste` | 30 | grátis (teste do site) |
| `piloto` | 150 | grátis (piloto combinado, 30 dias) |
| `start` | 80 | R$ 79,90 |
| `essencial` | 200 | R$ 149,90 |
| `profissional` | 500 | R$ 299,90 |
| `avancado` | 1.500 | R$ 799,90 (no site: sob consulta) |
| prova extra | — | R$ 1,50 |

**Avisos para você:** quando uma loja do `teste` (ou `piloto`) chega a 50% e a 100% das provas, e uma loja paga a 80% e a 100%, o servidor manda um aviso para `AVISO_URL` (ex.: um tópico do [ntfy.sh](https://ntfy.sh), grátis: instale o app ntfy no celular e inscreva-se no mesmo tópico). Sem `AVISO_URL`, o aviso só aparece no log.

O mês vira no horário de Brasília. Prova que falha não conta. O relatório mostra páginas com o botão, quantas abriram o provador, provas entregues, quantas clicaram em Comprar depois de provar, as peças mais provadas e o valor do mês. O banco guarda só contadores por dia, nada da cliente. Ele fica em `server/dados/talyo.db` (fora do git; outro caminho com `BANCO=`). **Faça backup desse arquivo**: é ele que diz quanto cobrar.

Em produção, ponha `EXIGIR_LOJA=1` no `.env`: sem isso, sites sem código também conseguem usar o provador (bom só para a demonstração local).

## Publicar (Render)

O arquivo `render.yaml` na raiz do repositório já descreve o serviço. No render.com: **New > Blueprint**, escolha o repositório e preencha no painel as duas variáveis secretas:

- `FAL_KEY`: a chave do fal.ai.
- `LOJAS`: a lista das lojas (JSON). Para incluir, mudar de plano ou desativar uma loja, edite a variável: o servidor reinicia e aplica.

Cada commit no branch publicado vira atualização no ar. O plano grátis do Render desliga depois de 15 min sem uso (volta em ~1 min) e não tem disco: o arquivo do banco some ao reiniciar ou atualizar. Por isso cada gravação também vai para o **Turso** (SQLite na nuvem, plano grátis), e o servidor baixa tudo de lá ao subir (`src/espelho.js`). Configure `TURSO_URL` e `TURSO_TOKEN` no Render; o log de início mostra `[turso] dados carregados: ...`. Se o Turso não responder ao subir, o servidor não sobe (melhor do que contar provas do zero). O `npm run lojas` com essas variáveis mexe no banco do Turso; o servidor no ar só vê mudanças de loja depois de reiniciar. Não ponha as credenciais do Turso no `.env` do computador de desenvolvimento.

## Site de apresentação (vestiia.com.br)

Fica em `site/` na raiz do repositório: HTML, CSS e JS puros, sem build. O `render.yaml` publica como site estático (`talyo-site`, grátis). Para ver no computador, abra com qualquer servidor de arquivos (ex.: `npx serve site`) com a API rodando em `localhost:3001`.

A demonstração ao vivo tem duas opções:

- **Foto de exemplo:** mostra provas já prontas (`site/img/resultado-*.webp`), sem gastar nada. As pessoas e as peças foram criadas por IA.
- **Foto da pessoa:** chama `POST /api/demo/provar`, que só aceita as peças marcadas `"demo": true` no `catalogo.json` e só vem dos domínios em `DEMO_ORIGENS`. Limites: `DEMO_LIMITE` por pessoa e `DEMO_LIMITE_IP` por IP no dia, e `DEMO_TETO_DIA` somando todo mundo (quem paga é a Vestiia; ao bater o teto, chega um aviso). Com `TURNSTILE_SECRET` (Cloudflare Turnstile, grátis), exige o "não sou um robô"; a chave pública vai em `TURNSTILE_SITEKEY`, no topo de `site/app.js`.

## Aplicativo da Nuvemshop

A loja instala pela loja de aplicativos da Nuvemshop, com um clique (app #60194 no portal de parceiros):

1. A Nuvemshop manda o lojista para `GET /nuvemshop/instalar?code=...`. O servidor troca o código pela chave da loja, lê nome e domínios, cadastra a loja como `ns-<número>` no plano `teste` (reinstalação mantém o plano) e pede o aviso de desinstalação. A chave da loja não é guardada. Você recebe um aviso em `AVISO_URL`.
2. O botão entra na loja pelo script do app, cadastrado no portal com instalação automática. O conteúdo é `mvp/nuvemshop/carregador.js`: ele só carrega o widget daqui com a loja certa. Mudou o carregador? Suba uma versão nova no portal.
3. `POST /nuvemshop/aviso` (assinado com HMAC do Client Secret): desinstalou ou suspendeu, a loja é desativada; voltou, é reativada.
4. `POST /nuvemshop/privacidade` (os três avisos de LGPD do portal): pedido sobre cliente não tem o que apagar (não guardamos nada de clientes); pedido de apagar a loja remove a loja e os números dela.

Configure no portal: redirecionamento `https://api.vestiia.com.br/nuvemshop/instalar` e os três avisos de privacidade em `https://api.vestiia.com.br/nuvemshop/privacidade`. No servidor: `NUVEMSHOP_APP_ID` e `NUVEMSHOP_CLIENT_SECRET`. Lojas que se instalam sozinhas ficam no banco: com o Turso configurado, elas sobrevivem a reinícios.

## E-mails para lojistas

Com `RESEND_API_KEY` (resend.com, domínio vestiia.com.br verificado), o servidor confere a cada 15 minutos (`server/src/email.js`) e manda, uma vez cada: boas-vindas (loja nova), teste grátis acabando (último dia ou 5 provas restantes), teste acabou (o botão saiu do site) e o relatório do mês anterior (dia 1 a 5, só para loja que teve o botão no ar). O e-mail do lojista vem da conta na Nuvemshop (na instalação), do formulário de assinatura ou do campo `email` da variável LOJAS; nessa ordem de prioridade: assinatura, LOJAS, Nuvemshop. Os envios ficam na tabela `emails` (nada é mandado duas vezes). `EMAILS=off` desliga.

## Colocar no site da loja

```html
<script src="https://SEU-SERVIDOR/widget/provador-widget.js"
        data-api="https://SEU-SERVIDOR" data-loja-id="minha-loja"></script>

<button data-provador-roupa="camiseta-lisa">Provar em mim</button>
```

**Em qualquer plataforma** (Nuvemshop, Shopify, WooCommerce, Tray, Loja Integrada, VTEX, site próprio), só a tag `<script>` basta: o botão "Provar em mim" aparece sozinho abaixo do "Comprar" nas páginas de produto de roupa (tênis, acessórios, infantil e páginas de categoria ficam de fora). A peça é lida da própria página, em camadas (`web/src/widget/pagina.js`): etiqueta `data-vestiia-foto` no tema, ajustes da loja no cadastro (seletores CSS no campo `ajustes` da variável LOJAS), objeto da Nuvemshop, cartão de produto do Google (JSON-LD/microdata) e, por fim, a prévia de compartilhamento (og:image, só em página que se diz produto). A foto da peça só é baixada do site da loja, dos CDNs das plataformas (`CDNS_DE_LOJA` em `server/src/roupaExterna.js`) ou de `ajustes.imagens`. Passo a passo para lojas fora da Nuvemshop: [LOJA-FORA-DA-NUVEMSHOP.md](LOJA-FORA-DA-NUVEMSHOP.md). Testes: `npm run plataformas` (páginas de exemplo de cada plataforma) e `npm run conferir -- <url>` (loja de verdade, sem gastar prova). A janela copia a cor do botão "Comprar", a fonte e o arredondamento da loja. Opções na tag: `data-loja="Nome"` (nome mostrado na janela; o padrão é o do cadastro), `data-cor="#ff6a00"`, `data-estilo="cheio"`, `data-texto="Provar"`, `data-auto="off"` (sem botão automático) e `data-marca="off"` (sem "Provador por Vestiia" no rodapé).

Qualquer elemento com `data-provador-roupa="<id do catálogo>"` abre o modal com a peça escolhida. Por JavaScript: `window.Provador.abrir('camiseta-lisa')`. Com `data-loja-id`, o servidor confere o domínio pelo cadastro da loja; `ORIGENS_PERMITIDAS` pode ficar `*`.

## Catálogo

`server/catalogo.json`:

```json
{ "id": "camiseta-lisa", "nome": "Camiseta branca lisa", "imagem": "/roupas/camiseta-lisa.png", "tipo": "upper", "preco": 89.9 }
```

`tipo`: `upper` (parte de cima), `lower` (parte de baixo) ou `overall` (vestido, macacão). `fotoPeca` (opcional): `model` (peça vestida numa modelo), `flat-lay` (peça em fundo liso) ou `auto`. Parte de cima ou de baixo: a IA troca só essa peça e mantém o resto da roupa da cliente. Peça `overall`: troca o look inteiro.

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
- **Registro do aceite** (`src/aceite.js`): a página manda a versão do texto que a pessoa aceitou (na demo do site, a caixa é obrigatória e o servidor recusa sem ela). Cada prova grava data e hora, versão e canal (demo ou loja), sem nada da pessoa; `npm run lojas -- aceites 2026-12` lista os registros com o texto de cada versão. Mudou o texto? Crie uma versão nova, não edite a antiga. Com o Turso configurado, esse registro sobrevive a reinícios.
- **A foto não vai para o disco**: o upload fica só na memória (`multer.memoryStorage`). O servidor tira os metadados (inclusive GPS do EXIF) antes de mandar ao motor.
- **Apagada logo após responder**: os buffers da foto são zerados (não só largados) quando a resposta sai; o resultado é zerado depois de enviado. No navegador, as imagens somem quando o modal fecha.
- **Logs sem imagem e sem IP**: só rota, status, tempo e tipo de erro. O limite diário usa um hash do IP com um sal que muda todo dia, e só em memória.
- **O que este MVP não controla**: o que o serviço de IA faz com a foto. O pedido ao fal.ai usa `sync_mode`, para a imagem voltar direto e não ficar no histórico dele. Cite o fornecedor na política de privacidade da loja.

## Controle de custo

- 10 provas por visitante por dia (id aleatório guardado no navegador), mais um teto de 30 por IP para quem apaga o id. Prova que falha por culpa do motor (lotado, fora do ar, timeout) não conta.
- Fila (todas as lojas juntas): 8 provas rodando e até 40 esperando (`FILA_CONCORRENCIA`, `FILA_MAX`); acima disso, resposta imediata "o provador está lotado". O servidor só espera a IA, então o teto real é o limite de concorrência da conta no fal.ai: os dois devem bater.
- Timeout de 60 s (incluindo o tempo na fila); a chamada ao motor é cancelada.

## Testes

```bash
cd mvp/server
npm test                          # 21 testes da API com motores falsos (rápido, sem IA)
node test/preparar-fotos.mjs      # baixa as fotos de teste para test/fotos/ (fora do git)
node test/bateria.mjs             # prévia GRÁTIS do que cada motor recebe, com peças reais de loja
node test/bateria.mjs --rodar     # as provas de verdade, lado a lado (gasta cota: ~US$ 0,05 cada)
                                  #   --so 1,3  --motores nanobanana,fashn  --clientes a.jpg,b.jpg

cd ../web
npm run build && npm run e2e      # 20 testes no navegador (Chrome), com o motor de teste
node test/loja-real.mjs <url>     # põe o widget numa página real de produto da Nuvemshop (não envia prova)
                                  #   LOJA=minha-loja para testar com o código da loja
```

Os resultados (imagens e folhas de comparação) ficam em `server/test/resultados/`.

### Limites conhecidos

- A checagem de pose (de lado, cortada, mais de uma pessoa) roda **só no navegador**, com MediaPipe. O servidor confere formato, tamanho, resolução e luz, mas não a pose: quem chamar a API direto consegue mandar uma foto de lado.
- A IA às vezes troca o cenário da foto da cliente: o servidor confere o fundo, tenta de novo com outra semente e, se repetir, passa para o motor de reserva. O widget corta os pés da modelo da foto da peça (calçado é da cliente).
- O FASHN (reserva) deixa peças largas justas e erra golas altas com zíper; por isso é só reserva.
- A IA pode inventar detalhes da peça (ex.: um cinto que não existe). O resultado mostra a foto da loja ao lado e avisa que a peça recebida é a da foto.
