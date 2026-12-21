import { abrirLogin, obterToken } from './login.js?v=2'; // mesma versão usada no index.html

const WORKER_URL = 'https://ag-enamed-proxy.anuncioclickvip.workers.dev/chat';
const LIMITE_URL = WORKER_URL.replace(/\/chat$/, '/limite'); // saldo do dia, sem gastar consulta
const SDK = 'https://www.gstatic.com/firebasejs/13.5.1'; // mesma versão de login.js
const MAX_HISTORY = 10; // também o número de mensagens guardadas na conta
const MAX_TEXTO = 8000; // por mensagem guardada, o mesmo limite de firestore.rules

const form = document.getElementById('chat-form');
const input = document.getElementById('chat-input');
const mode = document.getElementById('chat-mode');
const button = document.getElementById('chat-send');
const log = document.getElementById('chat-log');
const statusLine = document.getElementById('chat-status');
const history = [];
let conversa = 0; // muda a cada limpeza: respostas de uma conversa apagada são descartadas
let dono; // uid de quem está conversando; undefined até o primeiro aviso do Firebase
let nuvem = null; // { sdk, db } do Firestore, depois que o Firebase carrega
let guardada = ''; // última conversa gravada ou lida da conta, para não redesenhar à toa
let enviando = false; // há uma pergunta em andamento
let saldo = null; // { maximo, usadas, restantes, renovaEm } vindo do Worker; null quando não há limite a mostrar
let pedidoSaldo = 0; // respostas antigas do saldo são ignoradas
let relogioSaldo = null; // destrava o envio depois da meia-noite

// A conversa é de quem estava conectado. Se a conta muda ou a pessoa sai, ela é apagada.
function limparConversa() {
  conversa++;
  history.length = 0;
  guardada = '';
  log.replaceChildren();
  input.value = '';
  mostrarSaldo(null);
}

/* Consultas do dia: quem decide é o Worker; aqui só mostra o saldo e trava o botão. */

const esgotado = () => saldo?.restantes === 0;

function textoDoSaldo() {
  if (!saldo) return '';
  if (esgotado()) {
    return `Você usou as ${saldo.maximo} consultas de hoje. Elas voltam à meia-noite (horário de Brasília). Até lá, pratique em Estudar e veja os vídeos da Biblioteca.`;
  }
  return `${saldo.restantes === 1 ? 'Resta' : 'Restam'} ${saldo.restantes} de ${saldo.maximo} consultas hoje.`;
}

// limite: { maximo, usadas, restantes, renovaEm }, ou { isento: true } para os admins.
function mostrarSaldo(limite) {
  clearTimeout(relogioSaldo);
  saldo = Number.isInteger(limite?.maximo) && Number.isInteger(limite.restantes) ? limite : null;
  button.disabled = enviando || esgotado();
  statusLine.textContent = textoDoSaldo();
  const espera = Date.parse(saldo?.renovaEm) - Date.now();
  if (esgotado() && Number.isFinite(espera)) {
    relogioSaldo = setTimeout(() => {
      atualizarSaldo().catch((erro) => console.error('Consultas', erro));
    }, Math.max(espera, 0) + 5000);
  }
}

async function atualizarSaldo() {
  const meu = ++pedidoSaldo;
  const uid = dono;
  if (!uid) {
    mostrarSaldo(null);
    return;
  }
  const idToken = await obterToken();
  if (!idToken) return;
  let data = null;
  try {
    const response = await fetch(LIMITE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
    });
    if (response.ok) data = await response.json();
  } catch (erro) {
    console.error('Consultas', erro);
  }
  if (meu !== pedidoSaldo || uid !== dono || enviando) return;
  if (data) mostrarSaldo(data.limite);
  // Sem resposta, o Worker continua barrando; aqui só destrava se o dia já virou.
  else if (esgotado() && Date.now() >= Date.parse(saldo.renovaEm)) mostrarSaldo(null);
}

// Últimas mensagens em users/{uid}/estado/tutor, para continuar em outro aparelho.
const refConversa = (uid) => nuvem.sdk.doc(nuvem.db, 'users', uid, 'estado', 'tutor');

async function guardarConversa(uid) {
  if (!nuvem) return;
  const mensagens = history.slice(-MAX_HISTORY).map(({ role, text }) => ({ role, text: text.slice(0, MAX_TEXTO) }));
  await nuvem.sdk.setDoc(refConversa(uid), { mensagens, atualizadoEm: nuvem.sdk.serverTimestamp() });
  guardada = JSON.stringify(mensagens);
}

// Ao entrar e ao voltar para a aba: traz o que a pessoa conversou em outro aparelho.
async function recuperarConversa() {
  const uid = dono;
  if (!nuvem || !uid || enviando) return;
  const minha = conversa;
  const doc = await nuvem.sdk.getDocFromServer(refConversa(uid));
  const mensagens = doc.data()?.mensagens ?? [];
  const texto = JSON.stringify(mensagens);
  // Descarta se a conta mudou, se há uma pergunta em andamento ou se nada mudou.
  if (minha !== conversa || uid !== dono || enviando || texto === guardada) return;
  guardada = texto;
  history.splice(0, history.length, ...mensagens);
  log.replaceChildren();
  for (const { role, text } of mensagens) {
    if (role === 'user') addMessage('Você', 'chat-user').append(el('p', text));
    else addMessage('Tutor AG-Enamed', 'chat-tutor').append(renderMarkdown(text));
  }
}

async function acompanharConta() {
  await obterToken().catch(() => {}); // garante que login.js já iniciou o Firebase
  const [{ getApp }, { getAuth, onAuthStateChanged }, sdk] = await Promise.all([
    import(`${SDK}/firebase-app.js`),
    import(`${SDK}/firebase-auth.js`),
    import(`${SDK}/firebase-firestore.js`),
  ]);
  nuvem = { sdk, db: sdk.getFirestore(getApp()) };
  const recuperar = () => recuperarConversa().catch((erro) => console.error('Tutor', erro));
  const conferirSaldo = () => atualizarSaldo().catch((erro) => console.error('Consultas', erro));
  onAuthStateChanged(getAuth(getApp()), (user) => {
    const uid = user?.uid ?? null;
    if (dono && uid !== dono) limparConversa(); // entrar pela primeira vez não apaga a pergunta escrita
    dono = uid;
    recuperar();
    conferirSaldo();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      recuperar();
      conferirSaldo();
    }
  });
}

acompanharConta().catch((erro) => console.error('Tutor', erro));

// Libera o envio, a menos que as consultas do dia tenham acabado.
function liberar() {
  enviando = false;
  button.disabled = esgotado();
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const message = input.value.trim();
  if (!message || enviando || esgotado()) return;

  enviando = true;
  pedidoSaldo++; // o saldo que vem com esta resposta é o mais novo
  button.disabled = true;
  statusLine.textContent = 'O Tutor está preparando a resposta…';

  let idToken;
  try {
    idToken = await obterToken();
  } catch (error) {
    console.error('Login', error);
    statusLine.textContent = 'Não foi possível conferir o seu login. Verifique sua internet e tente novamente.';
    liberar();
    return;
  }
  if (!idToken) {
    statusLine.textContent = 'Entre com sua conta Google e envie a pergunta de novo.';
    liberar();
    abrirLogin('Para usar o Tutor, entre com sua conta Google. Sua pergunta continua escrita.');
    return;
  }

  const minha = conversa;
  const question = addMessage('Você', 'chat-user');
  question.append(el('p', message));
  input.value = '';

  try {
    const response = await fetch(WORKER_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, history: history.slice(-MAX_HISTORY), mode: mode.value, idToken }),
    });
    const data = await response.json().catch(() => ({}));
    if (minha !== conversa) return; // a conta mudou durante a espera: a resposta não é desta pessoa
    if (!response.ok || !data.reply) {
      const erro = new Error(data.error || 'O Tutor está indisponível no momento. Tente novamente.');
      erro.limite = data.limite; // 8/8: o Worker manda o saldo junto
      throw erro;
    }

    const answer = addMessage('Tutor AG-Enamed', 'chat-tutor');
    const content = renderMarkdown(data.reply);
    // Sem busca na web, o último parágrafo da resposta é o aviso do Worker.
    if (data.usadoWeb === false) content.lastElementChild.classList.add('chat-alerta');
    answer.append(content);
    addSources(answer, data);
    history.push({ role: 'user', text: message }, { role: 'model', text: data.reply });
    import('./conta.js').then(({ contarConsulta }) => contarConsulta()).catch((erro) => console.error('Consultas', erro));
    if (dono) guardarConversa(dono).catch((erro) => console.error('Tutor', erro));
    mostrarSaldo(data.limite);
    answer.scrollIntoView({ block: 'start' });
  } catch (error) {
    if (minha !== conversa) return;
    question.remove();
    if (!input.value) input.value = message;
    if (error.limite) mostrarSaldo(error.limite);
    else {
      statusLine.textContent = error instanceof TypeError
        ? 'Sem conexão com o Tutor. Verifique sua internet e tente novamente.'
        : error.message;
    }
  } finally {
    liberar();
  }
});

function el(tag, text) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  return node;
}

function addMessage(author, className) {
  const box = el('article');
  box.className = `chat-message ${className}`;
  box.append(el('h3', author));
  log.append(box);
  return box;
}

function link(text, url) {
  if (!/^https?:\/\//i.test(url)) return document.createTextNode(text);
  const a = el('a', text);
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
}

function addSources(box, { sources = [], searchSuggestions }) {
  if (!sources.length && !searchSuggestions) return;
  const area = el('div');
  area.className = 'chat-sources';
  if (sources.length) {
    area.append(el('h4', 'Fontes consultadas'));
    const list = el('ol');
    for (const { title, url } of sources) {
      const item = el('li');
      item.append(link(title, url));
      list.append(item);
    }
    area.append(list);
  }
  if (searchSuggestions) {
    // Sugestões de busca do Google, isoladas e sem permissão para executar scripts.
    const frame = el('iframe');
    frame.title = 'Sugestões de busca do Google';
    frame.setAttribute('sandbox', 'allow-popups allow-popups-to-escape-sandbox');
    frame.srcdoc = `<base target="_blank"><style>body{margin:0}</style>${searchSuggestions}`;
    area.append(frame);
  }
  box.append(area);
}

// Markdown básico montado com nós do DOM: a resposta nunca é inserida como HTML.
function renderMarkdown(source) {
  const root = el('div');
  const lines = source.split(/\r?\n/);
  const isRow = (line) => /^\s*\|.*\|\s*$/.test(line ?? '');
  const cells = (line) => line.trim().slice(1, -1).split('|').map((cell) => cell.trim());
  let list = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let match;

    if ((match = line.match(/^(\s*)(?:[-*+]|(\d+)[.)])\s+(.*)$/))) {
      const tag = match[2] ? 'OL' : 'UL';
      const level = Math.min(Math.floor(match[1].length / 2), 3);
      if (list?.tagName !== tag || list.dataset.level !== String(level)) {
        list = el(tag);
        list.dataset.level = level;
        if (match[2]) list.start = Number(match[2]);
        root.append(list);
      }
      const item = el('li');
      inline(item, match[3]);
      list.append(item);
      continue;
    }
    if (!line.trim()) continue;
    list = null;

    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      root.append(el('hr'));
    } else if ((match = line.match(/^\s*#{1,6}\s+(.*)$/))) {
      const heading = el('h4');
      inline(heading, match[1]);
      root.append(heading);
    } else if (isRow(line) && /^[\s|:-]+$/.test(lines[i + 1] ?? '') && isRow(lines[i + 1])) {
      const table = el('table');
      const addRow = (text, tag) => {
        const row = table.insertRow();
        for (const cell of cells(text)) {
          const node = el(tag);
          inline(node, cell);
          row.append(node);
        }
      };
      addRow(line, 'th');
      i++;
      while (isRow(lines[i + 1])) addRow(lines[++i], 'td');
      const wrapper = el('div');
      wrapper.className = 'chat-table';
      wrapper.tabIndex = 0;
      wrapper.append(table);
      root.append(wrapper);
    } else {
      const paragraph = el('p');
      inline(paragraph, line.replace(/^\s*>\s?/, ''));
      root.append(paragraph);
    }
  }
  return root;
}

function inline(parent, text) {
  const pattern = /\*\*(.+?)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)|(https?:\/\/[^\s<>)]+[^\s<>).,;:])|\*([^\s*](?:[^*]*[^\s*])?)\*|<br\s*\/?>/gi;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    parent.append(text.slice(last, match.index));
    last = match.index + match[0].length;
    const [, bold, code, label, href, url, italic] = match;
    if (bold || italic) {
      const node = el(bold ? 'b' : 'em');
      inline(node, bold || italic);
      parent.append(node);
    } else if (code) parent.append(el('code', code));
    else if (label) parent.append(link(label, href));
    else if (url) parent.append(link(url, url));
    else parent.append(el('br'));
  }
  parent.append(text.slice(last));
}
