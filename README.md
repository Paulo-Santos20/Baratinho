# Baratinho

Agregador de ofertas e cupons construído com Next.js 16 (App Router), Firebase (Auth + Firestore) e Tailwind CSS v4.

## Funcionalidades

- Home com ofertas em tempo real, filtros (Destaques, Recentes, Menor Preço, Salvos)
- Página de produto com histórico real de preços, cupom, comentários e produtos relacionados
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

## Inspirações open source

- [matheusmongarde/pega-oferta](https://github.com/matheusmongarde/pega-oferta) (MIT) — inspiração para a lógica de veredito de desconto e nota da oferta (adaptada em `src/lib/price-trust.ts`).
