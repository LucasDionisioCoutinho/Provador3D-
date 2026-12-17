> **Novo:** o MVP com React + Node (widget em modal, motor FASHN com CatVTON e Gemini como alternativas, botão automático na Nuvemshop, LGPD, limites e testes) está em [`mvp/`](mvp/README.md). O que segue abaixo é o protótipo estático anterior, publicado no GitHub Pages.

# Provador virtual: protótipo

## Novidades (v2)
- Catálogo com as fotos reais da loja (camiseta branca e bermuda preta), com fundo removido automaticamente.
- Tamanhos P, M, G, GG: a pessoa diz o tamanho que costuma usar (ou calcula pela altura e peso) e escolhe o tamanho de cada peça. Peça menor fica mais justa e curta, com pregas de tensão; peça maior fica mais larga e comprida. Uma etiqueta mostra "Apertada", "Caimento ideal", "Folgada"...
- Dá para vestir camiseta e bermuda juntas.
- Tela pensada para celular: a foto fica fixa no topo enquanto a pessoa escolhe peças e tamanhos.
- A detecção do corpo agora roda com arquivos locais (pasta `vendor/` e `models/`), sem depender de CDN.

**Link de teste no celular** (versão publicada no Claude): a detecção automática do corpo não roda lá, porque o visualizador bloqueia o carregamento do modelo de IA. A peça aparece no centro e a pessoa arrasta até o lugar. A versão completa, com detecção automática, roda com `server.py`.

**Suposição dos tamanhos:** a simulação é visual e aproximada (8 a 10% de largura por tamanho). A tabela altura/peso é genérica. Para valer de verdade, trocar pela tabela de medidas de cada peça da loja.

A pessoa envia uma foto, escolhe uma peça do catálogo e vê o resultado. Há dois modos:

| Modo | Como funciona | Custo | Qualidade |
|---|---|---|---|
| **Prévia rápida** | Detecta ombros, quadril e tornozelos na foto (MediaPipe Pose, roda no navegador) e encaixa a imagem da peça por cima. A pessoa pode arrastar e ajustar o tamanho. | Grátis | Colagem 2D: serve para ter noção de cor e comprimento, não de caimento |
| **IA realista** | O servidor envia foto + peça para o FASHN v1.6 (via fal.ai), um modelo de difusão feito para try-on, que redesenha a pessoa vestindo a peça. | ~US$ 0,075 por imagem, 10 a 30 s | Fotorrealista, mantém rosto, pose e estampa da peça |

## Como rodar

Precisa só de Python 3 (sem instalar nada).

```bash
cd provador
python3 server.py
# abra http://localhost:8000
```

Para ligar a IA realista, crie uma conta em fal.ai, gere uma chave e rode:

```bash
FAL_KEY=sua_chave python3 server.py
```

A chave fica só no servidor; o navegador nunca a vê.

## Arquivos

- `index.html`, `app.js`: a página (upload, catálogo, encaixe, chamada da IA).
- `garments.js`: catálogo de exemplo, com peças desenhadas em SVG e as âncoras de encaixe.
- `server.py`: serve a página e faz a ponte segura com a API de try-on.

## Suposições deste protótipo

- As peças são ilustrações. Numa loja real seriam as fotos dos produtos (de preferência flat-lay em fundo branco, ou foto em manequim/modelo).
- A foto ideal é de frente, corpo inteiro, boa luz. Fotos de meio corpo funcionam para blusas, não para calças.
- A detecção de pose carrega do CDN jsdelivr e do Google na primeira vez; sem internet, a peça aparece no centro e a pessoa posiciona à mão.
- A IA usa `moderation_level: conservative` e `sync_mode: true` (a imagem volta direto e não fica salva no histórico do fal).
- Escolhi FASHN porque é o modelo comercial mais citado para e-commerce, preserva estampas e texto da peça e tem licença comercial. Alternativas no mesmo formato: Kling Kolors (US$ 0,07), image-apps-v2 (US$ 0,04), Google Vertex AI Virtual Try-On. Trocar é mudar uma URL e os nomes dos campos em `server.py`.

## O que falta para ir a produção

1. **Fotos reais das peças**: um padrão de foto por produto (flat-lay, fundo neutro, peça inteira). Isso pesa mais na qualidade do que o modelo escolhido.
2. **Integração com a loja**: um botão "Provar" na página do produto (Shopify, Nuvemshop, VTEX, WooCommerce) que abre este provador com a peça já escolhida. Pode ser um widget em iframe ou um app da plataforma.
3. **Backend de verdade**: hospedar o `server.py` (ou reescrever em Node) num serviço como Cloud Run, Vercel ou Render, com HTTPS, limite de pedidos por cliente (para ninguém gerar milhares de imagens na sua conta), fila para picos e cache do resultado por par foto+peça.
4. **Privacidade (LGPD)**: a foto do cliente é dado pessoal e pode ser sensível. Precisa de consentimento explícito antes do envio, política dizendo para onde a foto vai (fal/FASHN), prazo de exclusão, e não guardar fotos sem necessidade. Verificar os termos de retenção do fornecedor.
5. **Custos**: a ~US$ 0,075 por prova, 10 mil provas por mês custam ~US$ 750. Vale limitar provas por sessão, exigir login para a IA, ou usar a prévia grátis primeiro e a IA só quando o cliente pedir.
6. **Qualidade e casos difíceis**: testar com fotos variadas (corpos, tons de pele, poses, roupas largas por cima), conjuntos (blusa + calça em duas passadas), e medir taxa de resultados ruins.
7. **Tamanho e caimento**: nenhum desses modelos diz se a peça M serve. Para recomendação de tamanho, seria preciso pedir altura/peso ou medidas, e cruzar com a tabela de medidas de cada peça. É um módulo separado.
8. **3D de verdade (opcional, bem mais caro)**: avatar 3D do corpo + roupas modeladas em 3D (CLO3D, Marvelous Designer) permite girar e ver caimento físico, mas exige modelar cada peça. Para uma loja online com catálogo que muda, o try-on por imagem é o caminho mais viável hoje.
