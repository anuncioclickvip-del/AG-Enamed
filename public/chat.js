import { abrirLogin, obterToken } from './login.js?v=2'; // mesma versão usada no index.html

const WORKER_URL = 'https://ag-enamed-proxy.anuncioclickvip.workers.dev/chat';
const MAX_HISTORY = 10;

const form = document.getElementById('chat-form');
const input = document.getElementById('chat-input');
const mode = document.getElementById('chat-mode');
const button = document.getElementById('chat-send');
const log = document.getElementById('chat-log');
const statusLine = document.getElementById('chat-status');
const history = [];

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const message = input.value.trim();
  if (!message || button.disabled) return;

  button.disabled = true;
  statusLine.textContent = 'O Tutor está preparando a resposta…';

  let idToken;
  try {
    idToken = await obterToken();
  } catch (error) {
    console.error('Login', error);
    statusLine.textContent = 'Não foi possível conferir o seu login. Verifique sua internet e tente novamente.';
    button.disabled = false;
    return;
  }
  if (!idToken) {
    statusLine.textContent = 'Entre com sua conta Google e envie a pergunta de novo.';
    button.disabled = false;
    abrirLogin('Para usar o Tutor, entre com sua conta Google. Sua pergunta continua escrita.');
    return;
  }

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
    if (!response.ok || !data.reply) {
      throw new Error(data.error || 'O Tutor está indisponível no momento. Tente novamente.');
    }

    const answer = addMessage('Tutor AG-Enamed', 'chat-tutor');
    const content = renderMarkdown(data.reply);
    // Sem busca na web, o último parágrafo da resposta é o aviso do Worker.
    if (data.usadoWeb === false) content.lastElementChild.classList.add('chat-alerta');
    answer.append(content);
    addSources(answer, data);
    history.push({ role: 'user', text: message }, { role: 'model', text: data.reply });
    import('./conta.js').then(({ contarConsulta }) => contarConsulta()).catch((erro) => console.error('Consultas', erro));
    statusLine.textContent = '';
    answer.scrollIntoView({ block: 'start' });
  } catch (error) {
    question.remove();
    if (!input.value) input.value = message;
    statusLine.textContent = error instanceof TypeError
      ? 'Sem conexão com o Tutor. Verifique sua internet e tente novamente.'
      : error.message;
  } finally {
    button.disabled = false;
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
