# AG-Enamed

App de estudo para o ENAMED: HTML, CSS e JavaScript puros, sem etapa de build.
Responda em português do Brasil.

## Interface congelada

É proibido alterar visual, layout, cores, menus, HTML ou CSS. Não edite:

- `index.html`
- `public/style.css`
- `public/privacidade/index.html`
- `dist/`, exceto pela cópia exata de `.js` descrita abaixo

Não contorne a regra pelo JavaScript: nada de injetar CSS, mudar estilos ou
criar, remover ou mover elementos da tela.

Qualquer correção de texto falso ou desatualizado, na tela (inclusive por
JavaScript) ou na Política de Privacidade, exige autorização antes. Avise qual
texto ficou incorreto e proponha a correção.

Se uma tarefa exigir mudança na interface, pare e peça autorização.

## Escopo permitido

- Firebase Auth (`public/login.js`)
- Persistência no Firestore (arquivos `.js` em `public/`, `firestore.rules`, `firebase.json`)
- Chamadas ao Worker `ag-enamed-proxy`, respeitando o contrato abaixo

Não use Supabase. Não altere `worker/index.js` nem `worker/wrangler.toml`.

## Contrato do Worker

- `WORKER_URL`: `https://ag-enamed-proxy.anuncioclickvip.workers.dev/chat` (não mudar)
- Envio (POST): `{ message, history: [{ role: 'user' | 'model', text }], mode: 'resumido' | 'detalhado', idToken }`
- Sucesso: `{ reply, usadoWeb, sources: [{ title, url }], searchSuggestions }`
- Erro: `{ error }`, com status 400, 401, 403, 413, 429, 500, 502, 503 ou 504

## Sincronização da dist

- Sem build e sem cópia geral de `public/`. Copie byte a byte só os `.js` alterados, quando necessário, e confira com `cmp`.
- `index.html` carrega `login.js?v=2` e `chat.js?v=2`, e o número não pode subir com a interface congelada. Mantenha os `.js` compatíveis com as versões em cache (até 1 hora).

## Antes de editar

1. Mostre o plano, a lista de arquivos e o diff previsto, e espere a aprovação.
2. Commit, push e deploy só com pedido explícito.
3. Nunca rode `wrangler deploy` na raiz: ele publica a pasta inteira do projeto.
