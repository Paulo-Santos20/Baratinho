# Baratinho

Agregador de ofertas e cupons construído com Next.js 16 (App Router), Firebase (Auth + Firestore) e Tailwind CSS v4.

## Funcionalidades

- Home com ofertas em tempo real, filtros (Destaques, Recentes, Menor Preço, Salvos)
- Página de produto com histórico real de preços, cupom, comparação entre lojas, preço unitário, comentários e produtos relacionados
- Busca com relevância, filtros, ordenação, visualização em grade/lista e paginação
- Páginas de categoria, cupons e institucionais (FAQ, Termos, Privacidade)
- Login com Google, favoritos e comentários (via API Routes autenticadas)
- Painel administrativo (`/admin/nova` e `/admin/gerenciar`) com criação, edição, exclusão e scraper de links
- Sincronização de ofertas com Lomadee, Admitad, Awin e Mercado Livre
- SEO: metadata, Open Graph, JSON-LD, sitemap, robots e páginas 404/erro

## Requisitos

- Node.js 20+
- Conta/projeto Firebase com Firestore e Google Auth habilitados

## Configuração

1. Instale as dependências:

```bash
npm install
```

2. Copie `env.example` para `.env.local` e preencha as variáveis.

3. Publique as regras do Firestore (`firestore.rules`) no console do Firebase ou via CLI:

```bash
firebase deploy --only firestore:rules
```

4. Rode o projeto:

```bash
npm run dev
```

## Scripts

| Script | Descrição |
| --- | --- |
| `npm run dev` | Servidor de desenvolvimento |
| `npm run build` | Build de produção |
| `npm run start` | Servidor de produção |
| `npm run lint` | ESLint |
| `npm run typecheck` | Verificação de tipos (TypeScript) |

## Arquitetura

- `src/app` — páginas (Server Components) e API Routes
- `src/components` — componentes de UI (client components quando necessário)
- `src/lib/firebase-admin.ts` — Admin SDK com inicialização preguiçosa (server)
- `src/lib/firebase.ts` — SDK web do Firebase (client)
- `src/lib/offers-server.ts` — consultas e serialização de ofertas para SSR
- `src/lib/sync.ts` — sincronização compartilhada dos feeds de afiliados
- `src/lib/sync-status.ts` — saúde/backoff das fontes de sync (`syncStatus/{source}`)
- `src/lib/telegram.ts` — configuração, regras de horário e mensagens do canal Telegram
- `src/lib/canal-queue.ts` — fila drip do Telegram (`enviosCanal` + `canais/telegram`)
- `src/lib/admin-auth.ts` — verificação de ID token, admin e cron secret
- `src/lib/sanitize.ts` — sanitização de HTML dos feeds/descrições

## Segurança

- Escritas no Firestore (ofertas, favoritos, comentários) passam por API Routes com verificação de ID token
- Rotas de sincronização exigem `Authorization: Bearer $CRON_SECRET` (ou `x-cron-secret`) ou um admin autenticado (`isAuthorizedSyncRequest`)
- `/api/admin/sync-status` exige admin; `/api/health` é público e não expõe segredos
- Scraper protegido por admin + validação de URL (bloqueia IPs privados, redirecionamentos e portas não padrão)
- HTML de feeds sanitizado antes de salvar e ao renderizar
- Preços antigos e histórico de preços só são exibidos com dados reais

## Awin

A sincronização da Awin (`/api/sync/awin`) usa a API oficial de produtos com um Personal Access Token:

- `AWIN_API_TOKEN` — Personal Access Token criado em Awin > Configurações > API credentials
- `AWIN_PUBLISHER_ID` — ID do publisher (opcional; se vazio, é descoberto via `/accounts`)
- `AWIN_LOCALE` — locale dos produtos (padrão `pt_BR`)
- `AWIN_MAX_PRODUCTS` — limite de ofertas por execução (padrão `240`)
- `AWIN_PAGES_PER_ADVERTISER` — páginas de 100 produtos consultadas por anunciante (padrão `3`)
- `AWIN_ADVERTISER_IDS` — opcional, IDs de anunciantes separados por vírgula
- `OFFER_RETENTION_DAYS` — dias que uma oferta ausente do sync continua ativa antes de ser desativada (padrão `7`)
- `OFFER_DRIP_WINDOW_HOURS` — janela (em horas) ao longo da qual as novas ofertas do sync são publicadas aos poucos (padrão `24`)

A rota consulta apenas programas ativos (`relationship=joined`), percorre várias páginas do catálogo e **rotaciona os produtos diariamente** para que novos itens entrem na base sem sobrecarregar a função. Ofertas que deixam de aparecer no sync continuam ativas por pelo menos 7 dias (`OFFER_RETENTION_DAYS`) e só são desativadas depois desse período. Novas ofertas entram com `dataCriacao` distribuída ao longo de `OFFER_DRIP_WINDOW_HOURS` (drip): ficam salvas no banco, mas só aparecem no site quando chega a hora da publicação. O `AWIN_FEED_URL` antigo continua funcionando como fallback quando o token não é configurado.

## Crons

O `vercel.json` agenda a sincronização diária da Lomadee e da Awin. Configure `CRON_SECRET` na Vercel para proteger as rotas `/api/sync/*`. As demais integrações podem ser chamadas manualmente (com o mesmo segredo) ou adicionadas ao `vercel.json`.

## Saúde do sync, backoff e observabilidade

- `src/lib/sync-status.ts` mantém `syncStatus/{source}` com `ultimaExecucao`, `ultimoSucesso`, `ultimaFalha`, `falhasConsecutivas`, `bloqueado`, `bloqueadoAte`, `ultimoErro`, `duracaoMs` e `ultimosResultados` (últimos 10).
- Backoff exponencial: bloqueio/429/403 → 1h, 2h, 4h, 8h, 12h; falha genérica → 15min, 30min, 1h, 2h, 4h. Sucesso zera `falhasConsecutivas` e `bloqueadoAte`.
- No início de cada rota de sync (`awin`, `lomadee`, `admitad`, `mercadolivre`), `verificarGate` retorna `200 { ignorado: true, motivo, bloqueadoAte, proximaTentativaEm }` enquanto bloqueada, sem chamar a API externa. `?force=1` (admin ou cron) ignora o gate.
- Frescor (para cron diário): `ok` até `SYNC_STALE_HOURS` (padrão 26h), `atrasado` até `SYNC_SEVERE_HOURS` (padrão 36h), `critico` depois; fonte sem sucesso = `sem_execucao`.
- `GET /api/health` é público e retorna `{ ok, agora, commit, fontes, ofertas }` (contagens de publicadas/agendadas/total via `count()`).
- `GET /api/admin/sync-status` (admin) alimenta `/admin/saude`, com cards por fonte, contadores, último erro e botão **Sincronizar agora** (chama `/api/sync/{source}?force=1` com o token do admin). Links para `/admin/saude` estão em `/admin/nova` e `/admin/gerenciar`.
- Falhas parciais de anunciantes na Awin contam como execução OK com aviso; se nenhum produto elegível for encontrado, registra falha (e bloqueio se houve 429/403).

## Canal Telegram (fila drip)

O canal Telegram envia ofertas publicadas para um canal usando a Bot API oficial, com fila, filtros de qualidade e limites de ritmo. Tudo fica desligado por padrão (`TELEGRAM_ENABLED=false`) e, mesmo ligado, simula por padrão (`TELEGRAM_MODO_TESTE=true`).

**Configuração do bot**
1. Crie um bot no `@BotFather` (`/newbot`) e copie o token para `TELEGRAM_BOT_TOKEN`.
2. Adicione o bot como **administrador** do canal (permissão de publicar mensagens).
3. Defina `TELEGRAM_CHAT_ID` com o `@username` do canal ou o ID numérico (ex.: `-100...`).
4. Na Vercel, defina `TELEGRAM_ENABLED=true`. Com `TELEGRAM_MODO_TESTE=true`, o endpoint só registra `enviosCanal` com status `simulado` (não chama o Telegram). Para envio real, use `TELEGRAM_MODO_TESTE=false`.
5. Use o card **Canal Telegram** em `/admin/saude` para enviar uma mensagem de teste e processar a fila manualmente.

**Variáveis de ambiente** (veja `env.example`)
- `TELEGRAM_ENABLED` (padrão `false`) — kill switch do canal.
- `TELEGRAM_MODO_TESTE` (padrão `true`) — quando `true`, apenas simula e grava `status: "simulado"`.
- `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` — credenciais do bot/canal.
- `TELEGRAM_MIN_DESCONTO` (padrão `20`) e `TELEGRAM_MIN_NOTA` (padrão `65`) — só entram ofertas com desconto (`conferido` ou `informado`) maior ou igual ao mínimo e nota maior ou igual à mínima. Ofertas `preco_de_sempre` e `sem_desconto` nunca são enviadas.
- `TELEGRAM_CATEGORIAS` (vazio = todas, slugs separados por vírgula) e `TELEGRAM_LOJAS_BLOQUEADAS` (nomes parciais separados por vírgula, sem diferenciar maiúsculas/acentos).
- `TELEGRAM_INTERVALO_MIN` (padrão `20`), `TELEGRAM_MAX_POR_DIA` (padrão `40`), `TELEGRAM_LOTE` (padrão `2`, limitado a 1–3) — ritmo da fila.
- `TELEGRAM_HORARIO_INICIO` / `TELEGRAM_HORARIO_FIM` (padrão `8` / `22`, fuso `America/Sao_Paulo`; janela `[início, fim)`).

**Como funciona**
- `GET /api/canais/telegram/processar` (`Authorization: Bearer $CRON_SECRET` ou admin autenticado) escolhe ofertas ativas, já publicadas (`dataCriacao <= agora`), não expiradas, ainda sem envio definitivo (ou com tentativa anterior falha e menos de 5 tentativas), ordena por `dataCriacao` desc e envia até `TELEGRAM_LOTE` por execução.
- Cada envio vira um doc `enviosCanal/telegram_{ofertaId}` com `status` (`enviado`, `simulado`, `falhou`, `erro`), `tentativas`, `erro`, datas e `messageId`. Falhas são repetidas em execuções futuras até 5 tentativas; depois o envio vira `erro` definitivo. O contador diário e o último envio ficam em `canais/telegram`. Essas coleções são privadas (negadas pelas regras do Firestore).
- A mensagem usa `sendPhoto` (ou `sendMessage` quando a imagem é placeholder) com `parse_mode: 'HTML'`: título, preço (e preço antigo riscado quando há), porcentagem de desconto, loja, nota, cupom válido (se houver) e link para a página do produto no site.
- Resposta: `{ enviados, simulados, ignorado, motivo, restantesHoje, proximaJanela }`; fora do horário, sem intervalo cumprido, limite diário atingido ou canal desativado retorna `ignorado: true` com `motivo` (HTTP 200).
- `GET /api/admin/canais` (admin) retorna status, config efetiva (sem expor token), contadores do dia e últimos envios; `POST { "acao": "testar" }` envia a mensagem de teste.
- `.github/workflows/telegram-drip.yml` chama o endpoint a cada 15 minutos com `Authorization: Bearer ${{ secrets.CRON_SECRET }}`. Cadastre `CRON_SECRET` em GitHub → Settings → Secrets and variables → Actions (mesmo valor usado na Vercel). Alternativa sem GitHub Actions: um agendador externo (ex.: cron-job.org) chamando a mesma URL com o mesmo header.
- WhatsApp fica como evolução futura (exige API oficial/Meta Cloud API ou provedor equivalente).

## Análise de ofertas (desconto conferido e nota)

- `src/lib/price-trust.ts` avalia cada oferta usando apenas fatos reais: histórico de preços (`precoHistorico`), `primeiraVistaEm`, cupom, loja/origem, curtidas e comentários.
- Veredito do desconto: `conferido` (queda real observada ou preço abaixo do comum em histórico firme), `informado` (loja anuncia desconto, mas ainda sem histórico suficiente), `preco_de_sempre` (preço estável no histórico) ou `sem_desconto`. Nunca inventa desconto.
- Nota de 0 a 100: Preço (40), Confiança (20), Popularidade (20) e Frescor (15), com detalhamento na página do produto ("Análise do Baratinho").
- O cache (`nota`, `precoComum`, `descontoStatus`, `descontoPct`) é gravado no sync e no admin, mas a leitura sempre recalcula a partir dos dados (funciona mesmo sem backfill).
- `primeiraVistaEm` registra quando o produto foi visto pela primeira vez e não é resetado quando o preço cai (ao contrário de `dataCriacao`, usada para o drip/volta ao topo).

## Cupons

- `src/lib/coupons.ts` concentra as regras: validade (`cupomValidade`), status (`cupomStatus`: `ativo`, `expirado`, `invalido`) e votos da comunidade (`cupomReportes`).
- Usuários logados votam "Funcionou" / "Não funcionou" em `/api/cupons/reportar` (1 voto por usuário por oferta, alterável); com 3+ votos "não funcionou" e maioria negativa o cupom é invalidado automaticamente e some da home, da página do produto e de `/cupons`.
- Quando o sync traz um cupom diferente para a mesma oferta, os votos são zerados e o status volta a `ativo`.
- Páginas: `/cupons` (busca por loja/cupom/produto, agrupamento por loja) e `/cupons/[loja]` (SEO, incluída no sitemap). No admin (`/admin/gerenciar`) é possível editar `cupomValidade` e `cupomStatus` e ver os votos.
- Limpeza por retenção/expiração: cupons de ofertas inativas, agendadas (drip) ou expiradas não são exibidos.

## Expiração de ofertas

- `expiraEm` pode vir da fonte no sync (`SyncOfferInput.expiraEm`, datas inválidas, passadas ou com mais de 365 dias são ignoradas com aviso no log) ou ser definido no admin (`/admin/gerenciar`, campo "Expira em").
- Regras puras em `src/lib/offer-validity.ts` (`expiraEmMs`, `estaExpirada`, `expiraEmBreve`, `badgeExpiracao`, `validarExpiracaoFonte`).
- Ofertas expiradas somem de home, busca, categoria, cupons, sitemap e da página do produto (`getOfferBySlug`/`getOfferById` retornam `null` → 404). Na home o card some sozinho quando o tick de 30s passa do horário.
- Cards e página do produto mostram o selo "Termina em …", em vermelho quando faltam menos de 48h.
- O sync grava `expiraEm` e desativa ofertas vencidas com `ativa: false`, `desativadaEm` e `motivoDesativacao: 'expirada'` (as ausentes do sync continuam usando `motivoDesativacao: 'ausente'` após a retenção de 7 dias).

## Alertas de preço e pedidos

- `src/lib/alerts.ts` concentra as regras: `criarAlerta`, `listarAlertas`, `atualizarAlerta`, `removerAlerta`, `processarAlertas`, `listarNotificacoes` e `marcarLidas`.
- Dois tipos de alerta: **produto** (`ofertaId` + `precoAlvo`, criado em `/p/[slug]`) e **busca/pedido** (`termo` + `precoAlvo`, criado em `/busca` e no perfil). Limite de 30 alertas ativos por usuário.
- Notificações são gravadas em `usuarios/{uid}/notificacoes` (leitura só pela API autenticada) e exibidas na aba "Meus Alertas" do perfil, com badge de não lidas no sininho da navbar (`/perfil?tab=alertas`). Ainda não há envio de e-mail (in-app primeiro).
- `processarAlertas` roda após o sync (`awin`, `lomadee`, `admitad`, `mercadolivre`) e após `POST`/`PATCH` em `/api/ofertas`. Para produto, avisa quando o preço fica `<= precoAlvo` e menor que o último preço avisado; para pedido, casa título com todos os tokens do termo (sem acento), `preco <= precoAlvo`, e deduplica por `{alertaId}_{ofertaId}` (máx. 3 avisos por alerta e 5 por usuário por execução, teto de 200 notificações).
- APIs: `/api/alertas` (`GET`, `POST`, `PATCH`, `DELETE ?id=`) e `/api/notificacoes` (`GET`, `GET ?unread=1`, `POST { id }` ou `{ todas: true }`).
- Ofertas expiradas, agendadas (drip) ou inativas nunca geram notificação; pausar/remover um alerta para de notificar.

## Comparação entre lojas e preço unitário

- `src/lib/product-match.ts` (puro): `extrairGtin`, `normalizarTitulo`, `gerarChaveProduto` (`gtin:<digitos>` ou `titulo:<hash>` com no mínimo 3 tokens significativos), `extrairUnidade` e `calcularPrecoUnidade`.
- A chave do produto usa GTIN (8, 12, 13 ou 14 dígitos, de campo dedicado ou "EAN"/"GTIN" no título) quando disponível; senão, os tokens do título sem acentos/pontuação, stopwords de marketing, marketplaces conhecidos e variações de cor/tamanho. O sync e o admin gravam `gtin`, `chaveProduto` e `precoUnidade` em cada oferta; a serialização recalcula na hora se estiver ausente.
- A página do produto busca outras ofertas com a mesma `chaveProduto`, mesma categoria e preço dentro de ±35% (`getOfertasMesmoProduto`), remove duplicatas da mesma loja e exibe o card **"Comparar preços"** com link afiliado direto (`rel="sponsored nofollow"`) quando há pelo menos outra loja. Se a oferta atual não for a mais barata, mostra a faixa "Encontramos mais barato em …" acima do botão de compra.
- **Preço unitário**: títulos com uma única indicação clara de peso/volume/contagem (ex.: `1kg`, `500ml`, `12 unidades`, `100g`) geram `R$ X/kg`, `R$ X/L` ou `R$ X/un`, exibido abaixo do preço na página e nos cards. Títulos ambíguos (ex.: `12 unidades 350ml` ou `2x 500ml`) não exibem preço unitário.
- GTIN por fonte: Awin (`product.gtin`/`ean`/`identifiers` ou feed), Mercado Livre (`attributes` GTIN/EAN quando presente) e campos opcionais de Lomadee/Admitad; sem scraping adicional.
- Backfill: docs antigos foram preenchidos com `gtin`, `chaveProduto` e `precoUnidade`; novas ofertas e atualizações de título/preço/loja/GTIN recalculam os campos automaticamente. Nenhum índice composto novo é necessário (consulta por igualdade em `chaveProduto` + filtros em memória).

## Limpeza e títulos com IA (opcional)

- **Sempre** (grátis e determinístico): `src/lib/title-clean.ts` limpa títulos novos e atualizados no sync e no admin — colapsa espaços, remove frases de marketing ("PROMOÇÃO", "FRETE GRÁTIS", "AWIN", "OFERTA RELÂMPAGO"...), remove o nome da loja quando repetido como segmento e converte títulos TODOS EM MAIÚSCULAS para Title Case preservando siglas/marcas/modelos (`SSD`, `TV`, `4K`, `USB`, `iPhone`, `NVMe`, `5kg`, `600ml`...).
- Cada oferta guarda `tituloOriginal` (bruto) e `titulo` (limpo); o `slug` é gerado uma única vez na criação e nunca muda com IA.
- **IA opcional** (`src/lib/ai.ts`), desligada por padrão (`AI_TITLES_ENABLED=false`): com `GEMINI_API_KEY` ou `OPENAI_API_KEY` (+ `AI_MODEL` opcional), até `AI_MAX_PER_RUN=15` títulos novos por sync são reescritos em pt-BR (≤ 80 caracteres, mantendo marca/modelo/quantidade/medida/voltagem, sem inventar informação nem emojis). A cota diária `AI_MAX_CALLS_PER_DAY=200` fica em `config/aiUsage`. Sem chave, com cota esgotada, erro ou timeout de 8s, o título limpo por regras é mantido e o sync nunca quebra.
- O resultado é gravado em `tituloIA`; quando `AI_TITLES_ENABLED=true`, a UI e o canal usam `tituloIA || titulo`. As respostas dos syncs incluem `titulosIA: n`.
- No admin (`/admin/gerenciar`), a lista mostra `Original`/`IA` (somente leitura) e tem o botão "Regenerar título com IA" (`PATCH /api/ofertas?acao=gerarTitulo`), que também respeita a cota diária.
- Custo: só há chamadas externas quando `AI_TITLES_ENABLED=true` e o provedor está configurado; os limites por execução/dia são o teto de gasto.

## Cota do Firestore e cache público

- As listas públicas (home, busca, cupons, categorias e relacionados) compartilham uma única consulta em cache de 30 minutos (`unstable_cache` em `src/lib/offers-server.ts`): no máximo 500 ofertas publicadas e não expiradas, sem descrição/histórico para manter o cache leve.
- O feed da home **não** abre mais `onSnapshot` no Firestore pelo cliente (isso custava até 600 leituras por visitante). O HTML inicial vem do SSR/cache; ofertas agendadas entram quando o cache é renovado.
- Categorias e páginas de produto usam ISR de 30 minutos; `/api/health` tem cache de 5 minutos; o sitemap usa o mesmo cache público.
- `firestore.rules` bloqueia leitura direta de `ofertas` pelo cliente (mantém apenas comentários), evitando consumo acidental da cota gratuita. Ao alterar as regras, publique com `firebase deploy --only firestore:rules`.

## API v1 e servidor MCP (tokens)

- Crie e revogue tokens em `/admin/tokens` (login de admin). O valor completo `brt_live_...` aparece **uma única vez** na criação; no Firestore (`apiTokens`) ficam apenas o hash SHA-256, o prefixo, o escopo (`read`), datas e o administrador que criou. Revogar marca `ativo: false` e invalida o token na hora.
- Autenticação: `Authorization: Bearer brt_live_...`. Sem token, token inválido ou revogado retorna `401`. Limite em memória de 60 requisições/minuto por token (e 120/minuto por IP contra tentativas inválidas), por instância serverless — não é um limite distribuído global.
- Endpoints JSON somente com ofertas públicas (publicadas, ativas e não expiradas), com cache público de 30 minutos:
  - `GET /api/v1/ofertas?q=&categoria=&loja=&ordem=recentes|nota|menor_preco&limite=20&pagina=1` (`limite` máximo 50; filtros/ordenação compartilhados com `/busca` via `src/lib/offers-query.ts`);
  - `GET /api/v1/ofertas/[slug]` (detalhe + ofertas do mesmo produto em outras lojas);
  - `GET /api/v1/cupons?loja=` (cupons ativos);
  - `GET /api/v1/status` (saúde do sync, contadores e commit).
- **MCP** em `POST /api/mcp` (JSON-RPC 2.0 sobre HTTP, resposta JSON, sem SSE no MVP): métodos `initialize`, `ping`, `tools/list` e `tools/call` com as ferramentas `buscar_ofertas`, `obter_oferta`, `listar_cupons` e `status_site`. Exemplo:

```bash
curl -X POST https://baratinho.vercel.app/api/mcp \
  -H "Authorization: Bearer brt_live_SEU_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"buscar_ofertas","arguments":{"q":"ssd","limite":5}}}'
```

  No Claude Code: `claude mcp add --transport http baratinho https://baratinho.vercel.app/api/mcp --header "Authorization: Bearer brt_live_SEU_TOKEN"`.

## Inspirações open source

- [matheusmongarde/pega-oferta](https://github.com/matheusmongarde/pega-oferta) (MIT) — inspiração para a lógica de veredito de desconto e nota da oferta (adaptada em `src/lib/price-trust.ts`), para a limpeza/geração de títulos (adaptada conceitualmente em `src/lib/title-clean.ts` e `src/lib/ai.ts`) e para a estrutura de tokens/API/MCP (reimplementada em `src/lib/api-token-auth.ts`, `src/lib/mcp-server.ts` e rotas `/api/v1/*` e `/api/mcp`).
- [jez500/pricebuddy](https://github.com/jez500/pricebuddy) (GPL-3.0) — apenas inspiração conceitual para comparação entre varejistas e preço unitário; nenhum código foi adaptado.
- [Cybrarist/Discount-Bandit](https://github.com/Cybrarist/Discount-Bandit) (sem licença) — apenas inspiração conceitual; nenhum código foi adaptado.
