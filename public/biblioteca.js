// Biblioteca: vídeos curados pelo admin (biblioteca/{id}), pesquisa no YouTube e atalhos
// para as questões marcadas. Nenhum PDF hospedado e nenhuma chamada ao Tutor.

import { abrirLogin, obterToken } from './login.js?v=2';
import { MATRIZ } from './matriz.js';
import { TIPOS } from './videos.js';

const SDK = 'https://www.gstatic.com/firebasejs/13.5.1'; // mesma versão de login.js
const PAGINA = 30;
const FALHA = 'Não foi possível carregar os vídeos. Verifique sua internet e tente de novo.';
const ROTA = '#/biblioteca';

const $ = (id) => document.getElementById(id);

let sdk;
let db;
let uid = null;
let carregadoPara = null; // uid cuja lista já foi pedida
let pedido = 0; // respostas antigas são ignoradas
let videos = []; // [{ id, v }] carregados
let ultimo = null; // último documento, para "Carregar mais"
let carregando = false;

function el(tag, texto, classe) {
  const node = document.createElement(tag);
  if (texto) node.textContent = texto;
  if (classe) node.className = classe;
  return node;
}

function botao(nome, acao, classe, rotulo) {
  const node = el('button', nome, classe);
  node.type = 'button';
  if (rotulo) node.setAttribute('aria-label', `${nome}: ${rotulo}`);
  node.addEventListener('click', acao);
  return node;
}

const avisar = (texto) => { $('biblioteca-status').textContent = texto; };
const normalizar = (texto) => texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/* Pesquisa no YouTube: só um link, sem API */

function atualizarPesquisa() {
  const termo = [$('biblioteca-busca').value.trim(), 'enamed medicina'].filter(Boolean).join(' ');
  $('biblioteca-youtube').href = `https://www.youtube.com/results?search_query=${encodeURIComponent(termo)}`;
}

/* Player: o vídeo só carrega depois do clique */

function fecharPlayer() {
  $('biblioteca-moldura').replaceChildren(); // para o som ao sair da tela ou trocar de conta
  $('biblioteca-player').hidden = true;
}

function assistir({ titulo, youtubeId }) {
  const id = encodeURIComponent(youtubeId);
  const quadro = el('iframe');
  quadro.src = `https://www.youtube-nocookie.com/embed/${id}`;
  quadro.title = `Vídeo: ${titulo}`;
  quadro.allow = 'accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen';
  quadro.allowFullscreen = true;
  quadro.referrerPolicy = 'strict-origin-when-cross-origin'; // o YouTube exige para tocar incorporado
  $('biblioteca-moldura').replaceChildren(quadro);
  $('biblioteca-player-titulo').textContent = titulo;
  $('biblioteca-player-link').href = `https://www.youtube.com/watch?v=${id}`;
  $('biblioteca-player').hidden = false;
  $('biblioteca-player-titulo').focus({ preventScroll: true });
  $('biblioteca-player').scrollIntoView({ block: 'start' });
}

/* Lista de vídeos */

async function carregar(continuar = false) {
  const meu = ++pedido;
  if (!continuar) {
    videos = [];
    ultimo = null;
    $('biblioteca-lista').replaceChildren();
    $('biblioteca-lista').hidden = true;
  }
  carregadoPara = uid;
  carregando = true;
  $('biblioteca-mais').replaceChildren();
  avisar('Carregando vídeos…');
  try {
    // publicado == true é exigido pelas regras. Só igualdades: nenhum índice composto.
    const filtros = [sdk.where('publicado', '==', true)];
    if ($('biblioteca-area').value) filtros.push(sdk.where('area', '==', $('biblioteca-area').value));
    if ($('biblioteca-tipo').value) filtros.push(sdk.where('tipo', '==', $('biblioteca-tipo').value));
    const { docs } = await sdk.getDocsFromServer(sdk.query(
      sdk.collection(db, 'biblioteca'),
      ...filtros,
      ...(ultimo ? [sdk.startAfter(ultimo)] : []),
      sdk.limit(PAGINA),
    ));
    if (meu !== pedido) return;
    carregando = false;
    videos.push(...docs.map((d) => ({ id: d.id, v: d.data() })));
    videos.sort((a, b) => a.v.titulo.localeCompare(b.v.titulo, 'pt-BR'));
    ultimo = docs.length === PAGINA ? docs.at(-1) : null;
    $('biblioteca-mais').replaceChildren(...(ultimo ? [botao('Carregar mais vídeos', () => carregar(true), 'discreto')] : []));
    mostrarLista();
  } catch (erro) {
    console.error('Biblioteca', erro);
    if (meu !== pedido) return;
    carregando = false;
    carregadoPara = null;
    avisar(FALHA);
    $('biblioteca-mais').replaceChildren(botao('Tentar de novo', () => carregar(continuar), 'discreto'));
  }
}

// A busca rápida só olha os vídeos já carregados.
function mostrarLista() {
  const termo = normalizar($('biblioteca-busca').value.trim());
  const achados = videos.filter(({ v }) => !termo || normalizar(`${v.titulo} ${v.assunto ?? ''}`).includes(termo));
  $('biblioteca-lista').replaceChildren(...achados.map(({ v }) => {
    const item = el('li');
    const texto = el('div');
    texto.append(el('strong', v.titulo), el('span', [MATRIZ.areas[v.area], TIPOS[v.tipo], v.assunto].filter(Boolean).join(' · ')));
    item.append(texto, botao('Assistir', () => assistir(v), 'discreto', v.titulo));
    return item;
  }));
  $('biblioteca-lista').hidden = !achados.length;
  if (achados.length) avisar('');
  else if (videos.length) avisar('Nenhum vídeo carregado tem esse texto. Use o botão acima para pesquisar no YouTube.');
  else avisar('Ainda não há vídeos recomendados com esses filtros. Use o botão acima para pesquisar no YouTube.');
}

/* Minhas revisões: quantas questões estão marcadas */

async function contarMarcadas() {
  const marcadas = [['biblioteca-favoritas', 'favorita', 'Favoritas'], ['biblioteca-revisar', 'cadernoDeErros', 'Para revisar']];
  const dono = uid;
  for (const [id, , nome] of marcadas) $(id).textContent = nome;
  if (!dono) return;
  await Promise.all(marcadas.map(async ([id, campo, nome]) => {
    try {
      const total = await sdk.getCountFromServer(sdk.query(sdk.collection(db, 'users', dono, 'questoes'), sdk.where(campo, '==', true)));
      if (dono === uid) $(id).textContent = `${nome} (${total.data().count})`;
    } catch (erro) {
      console.error('Biblioteca', erro); // o atalho continua funcionando sem o número
    }
  }));
}

/* Conta e navegação */

function aoNavegar() {
  if (location.hash !== ROTA) {
    fecharPlayer();
    return;
  }
  contarMarcadas();
  if (uid && carregadoPara !== uid) carregar();
}

function aoMudarConta(user) {
  uid = user?.uid ?? null;
  pedido++;
  carregando = false;
  carregadoPara = null;
  videos = [];
  ultimo = null;
  fecharPlayer();
  $('biblioteca-lista').replaceChildren();
  $('biblioteca-lista').hidden = true;
  $('biblioteca-mais').replaceChildren();
  $('biblioteca-entrar').hidden = Boolean(user);
  avisar(user ? '' : 'Entre com sua conta Google para ver os vídeos recomendados e as suas questões marcadas.');
  if (location.hash === ROTA) aoNavegar();
}

async function iniciar() {
  for (const [chave, nome] of Object.entries(MATRIZ.areas)) $('biblioteca-area').append(new Option(nome, chave));
  $('biblioteca-filtros').addEventListener('submit', (event) => event.preventDefault());
  $('biblioteca-area').addEventListener('change', () => { if (uid) carregar(); });
  $('biblioteca-tipo').addEventListener('change', () => { if (uid) carregar(); });
  $('biblioteca-busca').addEventListener('input', () => {
    atualizarPesquisa();
    if (uid && carregadoPara === uid && !carregando) mostrarLista();
  });
  $('biblioteca-entrar').addEventListener('click', () => abrirLogin());
  atualizarPesquisa();
  avisar('Carregando…');

  await obterToken().catch(() => {}); // garante que login.js já iniciou o Firebase
  const [{ getApp }, { getAuth, onAuthStateChanged }, firestore] = await Promise.all([
    import(`${SDK}/firebase-app.js`),
    import(`${SDK}/firebase-auth.js`),
    import(`${SDK}/firebase-firestore.js`),
  ]);
  sdk = firestore;
  db = sdk.getFirestore(getApp());
  onAuthStateChanged(getAuth(getApp()), aoMudarConta);
  window.addEventListener('hashchange', aoNavegar);
}

iniciar().catch((erro) => {
  console.error('Biblioteca', erro);
  avisar(FALHA);
});
