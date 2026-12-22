# AG-Enamed

App de estudo para o ENAMED: HTML, CSS e JavaScript puros, sem etapa de build.
Responda em português do Brasil.

## Interface: visual congelado, telas novas autorizadas

O visual atual (layout, cores, menus e temas claro, escuro e automático) não muda.

Telas autorizadas: Cadastro/Perfil acadêmico, Diagnóstico, Questões, Favoritos,
Caderno de erros, Histórico, Área editorial, Simulados e relatório, Desempenho,
Meu plano/calendário, Flashcards, Conquistas, Biblioteca, Seus dados (no Perfil) e
Contas e acessos (na Área editorial, só admin). Só para elas, pode:

- acrescentar em `index.html` as seções e o `<link>` de `telas.css`
- criar `public/termos/index.html`, com o mesmo visual da Política de Privacidade
- criar `public/telas.css`, só com as variáveis de cor de `style.css`
- criar arquivos `.js` em `public/` que montem o conteúdo dessas telas
- em `public/app.js`, marcar essas telas como prontas, tratar suas rotas e carregar seus arquivos

Ícones e atalho no celular (autorizado em 21/12/2026):

- manter em `public/icons/` o símbolo (`icone.svg`, `favicon.svg`, `simbolo.svg`),
  os PNGs de atalho (192, 512, maskable 512, apple-touch-icon 180), o `favicon.ico`
  e o `manifest.webmanifest`, só com cores que já existem em `style.css`; nos ícones
  quadrados, o símbolo centralizado e o nome "AG-Enamed" reto, de ponta a ponta das
  asas (`simbolo.svg` fica só com o símbolo)
- manter no `<head>` do `index.html` só os `<link>` de ícone, apple-touch-icon e
  manifest e as meta tags `theme-color` e `apple-mobile-web-app-title`
- manter no `<head>` do `index.html` as tags `og:type`, `og:url`, `og:title`,
  `og:description` e `og:image` (com largura e altura); a descrição cita só telas
  prontas
- nos dois `<a class="marca">` (menu lateral e cabeçalho do celular), o símbolo
  `/icons/simbolo.svg` (28 px, `alt=""`) antes do texto "AG-Enamed", sem outra
  mudança no menu
- em `public/app.js`, o título da aba na tela Início é só "AG-Enamed", igual ao `<title>`,
  e o Início tira `#/inicio` da barra com `history.replaceState` (URL limpa para
  compartilhar); no `<head>`, `<link rel="canonical" href="https://ag-enamed.web.app/">`
- prévia de link: `public/icons/og-1200x630.png` (fundo #123B66 → #168AAD, asas e
  nome, abaixo de 150 KB) no `og:image`, com `og:image:secure_url`, `og:image:type`,
  `og:image:alt`, `og:site_name` ("AG-Enamed"), `twitter:card` (`summary_large_image`),
  `twitter:title` e `twitter:image`

Toda tela nova funciona nos três temas, no celular, no computador e por teclado, com
os estados carregando, vazio, erro e sem login. Nunca mostre dados fictícios.

O replanejamento nunca remove nem altera tarefas concluídas, em andamento ou criadas pelo aluno.

Continua proibido:

- editar `public/style.css`
- criar cores, mudar menus ou alterar as telas Início e Tutor
- mudar por JavaScript o estilo ou a estrutura das telas atuais
- editar `dist/`, exceto pela cópia exata descrita abaixo

Qualquer correção de texto falso ou desatualizado, na tela (inclusive por
JavaScript) ou na Política de Privacidade, exige autorização antes. Avise qual
texto ficou incorreto e proponha a correção.

Se uma tarefa exigir outra mudança na interface, pare e peça autorização.

## Escopo permitido

- Telas autorizadas acima
- Firebase Auth (`public/login.js`)
- Persistência no Firestore (arquivos `.js` em `public/`, `firestore.rules`, `firebase.json`)
- Chamadas ao Worker `ag-enamed-proxy`, respeitando o contrato abaixo

Não use Supabase. Não altere `worker/index.js` nem `worker/wrangler.toml`.

Exceção no `worker/index.js` (autorizada em 22/12/2026), sem mudar o contrato:

- 429 do Gemini com busca que não seja `PerDay` e com `retryDelay` de até 5 s:
  esperar e tentar mais uma vez com busca antes do modelo reserva sem busca
- no log desse 429, só `quotaId` e `retryDelay`
- `parseSources` só aceita links `https://` vindos do `groundingMetadata`
- rota `POST /books` (Biblioteca, "Livros e referências reais"): exige login, usa o
  segredo `GOOGLE_BOOKS_API_KEY` (nunca no app), limita por `livros:{uid}` no
  `LIMITE_POR_CONTA`, não gasta consulta do Tutor e devolve só livros com título e link
  do Google Livros/Google Play em `https://`
- `POST /books` (autorizado em 22/12/2026): pede 20 resultados ao Google e devolve até 12,
  primeiro os com prévia (`accessInfo.viewability` `PARTIAL` ou `ALL_PAGES`), no campo `previa`
- `REGRA_SEGURANCA_CLINICA` (autorizada em 22/12/2026): instrução de sistema do Tutor que
  bloqueia prescrição para casos reais (remédio, dose, posologia), orienta em até 3 frases
  avaliação presencial ou UPA/PS/192 se houver sinal de alerta, e mantém liberado o estudo
  teórico e as questões de prova; sem mudar o contrato de `/chat`

Banco de questões por IA, Etapa 1 (autorizado em 22/12/2026):

- `worker/banco.js` gera questões com o `MODEL` do Tutor e busca na web (sem busca, não gera),
  valida no código (4 alternativas, exatamente 1 correta, caso clínico com idade e sexo, fonte
  com ano e link `https://` do `groundingMetadata`) e descarta a que o `MODEL_RESERVA`, sem
  busca, não acertar às cegas
- grava em `questoes/{id}` e `gabaritos/{id}` (id `ia-` + hash do enunciado, sem sobrescrever)
  sempre com status `em_revisao` e `autorUid: 'gerador-ia'`; só uma pessoa da equipe publica,
  pela Área editorial. Saúde Mental fica fora da geração automática
- grava com a service account do segredo `FIREBASE_SA_JSON` (papel Cloud Datastore User), só
  em `questoes`, `gabaritos` e `banco_meta`; `banco_meta` não tem acesso pelo app
- limites: 2 questões por área, até 15 chamadas ao Gemini por execução, 1 hora entre gerações
  manuais da mesma área
- `worker/wrangler.toml`: cron `0 6 * * *` (03:00 de Brasília, 5 grandes áreas, a quinta
  alterna Medicina da Família e Saúde Coletiva) e `BANCO_ATIVO` (`"nao"` desliga tudo)
- `worker/index.js`: import de `banco.js`, rota `POST /banco/gerar` e `scheduled`

## Assinatura

- Sem cobrança, bloqueio de acesso ou período de teste até o gateway, os webhooks e a isenção dos admins estarem prontos e aprovados.
- `assinaturas/{uid}` só é gravada pelo serviço de pagamento, nunca pelo app.
- Liberações manuais (+30 ou +365 dias) ficam em `liberacoes/{uid}`, gravadas só pelo admin.
- Isenção só para as duas contas de `isAdmin()`; nunca importar contas ou e-mails de outros projetos.
- As contas de `isAdmin()` em `firestore.rules` são sempre isentas.

## Contrato do Worker

- `WORKER_URL`: `https://ag-enamed-proxy.anuncioclickvip.workers.dev/chat` (não mudar)
- Envio (POST): `{ message, history: [{ role: 'user' | 'model', text }], mode: 'resumido' | 'detalhado', idToken }`
- Sucesso: `{ reply, usadoWeb, sources: [{ title, url }], searchSuggestions, limite }`
- `POST /limite` com `{ idToken }`: `{ limite }`, sem gastar consulta
- `POST /books` com `{ q, idToken }` (`q` de 2 a 100 caracteres): `{ livros: [{ id, titulo, autores, editora, ano, capa, url, previa }] }`; `capa` pode ser `null`; `previa` é booleano; sem gastar consulta
- `POST /banco/gerar` com `{ area, idToken }`, só para as contas de `isAdmin()` com e-mail verificado (`area`: `clinica-medica`, `pediatria`, `ginecologia-obstetricia`, `cirurgia-geral`, `medicina-familia-comunidade` ou `saude-coletiva`): `{ geradas, descartadas: [{ area, motivo }] }`; não gasta consulta do Tutor
- `limite`: `{ maximo, usadas, restantes, renovaEm }`, ou `{ isento: true }` para as contas de `isAdmin()`
- Limite de 8 por dia (fuso `America/Sao_Paulo`): status 429 com `{ error, limite, diario: true }`
- Erro: `{ error }`, com status 400, 401, 403, 413, 429, 500, 502, 503 ou 504

## Sincronização da dist

- Sem build e sem cópia geral de `public/`. Copie byte a byte só os arquivos alterados e autorizados (`.js`, `telas.css`, `index.html`, Termos, Política de Privacidade, `public/icons/` para `dist/icons/` e `favicon.ico` também para `dist/favicon.ico`), quando necessário, e confira com `cmp`.
- `login.js?v=2` e `chat.js?v=2` ficam como estão: outros arquivos importam `login.js` com esse número. Mantenha os `.js` compatíveis com as versões em cache (até 1 hora), inclusive com o `index.html` antigo.

## Antes de editar

1. Mostre o plano, a lista de arquivos e o diff previsto, e espere a aprovação.
2. Commit, push e deploy só com pedido explícito.
3. Nunca rode `wrangler deploy` na raiz: ele publica a pasta inteira do projeto.
