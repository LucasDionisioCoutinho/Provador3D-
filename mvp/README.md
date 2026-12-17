# Provador virtual: MVP

A cliente envia uma foto, escolhe uma peça e vê a peça vestida nela. É um widget em modal que a loja cola no site, com um back-end que chama a IA.

```
mvp/
├── server/                 back-end Node.js + Express
│   ├── motores/            um arquivo por motor, todos com provar(fotoPessoa, fotoRoupa)
│   │   ├── fashn.js        Motor C (padrão): FASHN v1.6 no fal.ai, o mais realista
│   │   ├── catvton.js      Motor A: CatVTON num Space do Hugging Face (@gradio/client)
│   │   ├── gemini.js       Motor B: Gemini (Google AI Studio), edição de imagem
│   │   ├── teste.js        motor sem IA, para desenvolver a tela sem gastar cota
│   │   └── index.js        escolhe o motor pela variável MOTOR
│   ├── src/
│   │   ├── app.js          rotas: POST /api/provar, GET /api/catalogo, /api/limite, /api/saude
│   │   ├── validacao.js    formato, tamanho, resolução e luz da foto
│   │   ├── limite.js       5 provas por visitante por dia
│   │   └── fila.js         fila simples (1 rodando, 5 esperando)
│   ├── catalogo.json       o catálogo: id, nome, imagem, tipo, preço
│   ├── public/roupas/      imagens das peças (fundo liso)
│   └── test/               testes automáticos e testes com os motores reais
└── web/                    front-end React (Vite)
    ├── src/widget/         o widget: Provador.jsx, checarFoto.js, api.js, provador.css
    ├── src/App.jsx         página de demonstração com 3 peças
    └── src/embed.jsx       versão para colar num site com uma tag <script>
```

## Como rodar

Precisa de Node.js 20 ou mais novo.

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
| `MOTOR` | `fashn` (padrão), `catvton`, `gemini` ou `teste` | |
| `FAL_KEY` | Motor C (FASHN). ~US$ 0,075 por prova. Aceita foto da peça vestida em modelo, não só em fundo liso | fal.ai/dashboard/keys |
| `FASHN_MODO` | `quality` (padrão, ~15 s), `balanced` ou `performance` | |
| `HF_TOKEN` | Motor A. **Na prática, é obrigatória**: sem ela o Hugging Face libera uns 3 minutos de GPU por dia por IP, o que dá **uma prova por dia** | huggingface.co/settings/tokens (token de leitura) |
| `CATVTON_SPACE` | Qual Space usar. O oficial (`zhengchong/CatVTON`) estava quebrado em dez/2026 | |
| `GEMINI_API_KEY` | Motor B | aistudio.google.com/apikey |
| `GEMINI_MODEL` | Modelo de imagem do Gemini (padrão `gemini-2.5-flash-image`). Se o Google trocar o nome, mude aqui | |

Os outros valores (`LIMITE_DIARIO`, `TIMEOUT_MS`, `FILA_MAX`…) estão explicados no `.env.example`.

## Colocar no site da loja

```html
<script src="https://SEU-SERVIDOR/widget/provador-widget.js"
        data-api="https://SEU-SERVIDOR" data-loja="Minha Loja"></script>

<button data-provador-roupa="camiseta-lisa">Provar em mim</button>
```

Qualquer elemento com `data-provador-roupa="<id do catálogo>"` abre o modal com a peça escolhida. Por JavaScript: `window.Provador.abrir('camiseta-lisa')`. No servidor, ponha o domínio da loja em `ORIGENS_PERMITIDAS`.

## Catálogo

`server/catalogo.json`:

```json
{ "id": "camiseta-lisa", "nome": "Camiseta branca lisa", "imagem": "/roupas/camiseta-lisa.png", "tipo": "upper", "preco": 89.9 }
```

`tipo` é o que o CatVTON precisa: `upper` (parte de cima), `lower` (parte de baixo) ou `overall` (vestido, macacão). As três peças da demonstração saem da foto real da camiseta da loja (`scripts/gerar-roupas.py`): a lisa (logo apagado), uma versão estampada (padrão aplicado mantendo as dobras) e uma regata justa desenhada.

## Trocar ou criar um motor

Crie `server/motores/meu-motor.js` exportando:

```js
export async function provar(fotoPessoa, fotoRoupa, { tipo, signal }) { /* ... */ return bufferDaImagem; }
export const nome = 'Meu motor';
export const provedor = 'Empresa X'; // aparece no aviso de consentimento
```

Registre em `motores/index.js` e use `MOTOR=meu-motor`. Para erros, lance `ErroMotor` (`motores/erros.js`) com o tipo `lotado`, `indisponivel`, `recusado` ou `falha`: o servidor converte em mensagem amigável e status HTTP.

## Privacidade (LGPD)

- **Consentimento antes do envio**: o campo da foto só se libera depois que a cliente marca a caixa. O aviso diz para onde a foto vai (o nome do serviço de IA vem do servidor).
- **A foto não vai para o disco**: o upload fica só na memória (`multer.memoryStorage`). O servidor tira os metadados (inclusive GPS do EXIF) antes de mandar ao motor.
- **Apagada logo após responder**: os buffers da foto são zerados (não só largados) quando a resposta sai; o resultado é zerado depois de enviado. No navegador, as imagens somem quando o modal fecha.
- **Logs sem imagem e sem IP**: só rota, status, tempo e tipo de erro. O limite diário usa um hash do IP com um sal que muda todo dia, e só em memória.
- **O que este MVP não controla**: o que o serviço de IA faz com a foto. O Space do Hugging Face guarda os arquivos enviados num cache temporário. No Gemini, o **nível gratuito** permite ao Google usar os dados para melhorar produtos; com faturamento ativado, não. Para produção, use o nível pago e cite o fornecedor na política de privacidade da loja.

## Controle de custo

- 5 provas por visitante por dia (id aleatório guardado no navegador), mais um teto de 30 por IP para quem apaga o id. Prova que falha por culpa do motor (lotado, fora do ar, timeout) não conta.
- Fila: 1 prova rodando e até 5 esperando; acima disso, resposta imediata "o provador está lotado".
- Timeout de 60 s (incluindo o tempo na fila); a chamada ao motor é cancelada.

## Testes

```bash
cd mvp/server
npm test                          # 10 testes da API com motor falso (rápido, sem IA)
node test/preparar-fotos.mjs      # baixa as fotos de teste para test/fotos/ (fora do git)
node test/motores.mjs             # testes com os motores reais (gasta cota)
                                  #   --motores gemini  --tentativas 10  --so 1,2,4

cd ../web
npm run build && npm run e2e      # 13 testes no navegador (Chrome), com o motor de teste
```

Os resultados (imagens, comparações e `motores.json`) ficam em `server/test/resultados/`.

### Limites conhecidos

- A checagem de pose (de lado, cortada, mais de uma pessoa) roda **só no navegador**, com MediaPipe. O servidor confere formato, tamanho, resolução e luz, mas não a pose: quem chamar a API direto consegue mandar uma foto de lado.
- O Space do CatVTON é uma demonstração pública de terceiros, com licença **não comercial** (CC BY-NC-SA). Serve para testar, não para a loja usar em produção.
- O filtro de nudez do CatVTON às vezes dispara por engano (aconteceu no primeiro teste, com uma modelo de regata). O motor reconhece a imagem-aviso e devolve um erro claro em vez de mostrá-la.
