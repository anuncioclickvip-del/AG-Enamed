// Questões no modo treino: a resposta é conferida na hora, com a explicação de cada alternativa.
// Quem pode o quê é decidido por firestore.rules: o gabarito só abre depois de a questão ser respondida.
// Os componentes (progresso, Voltar/Próxima, busca) servem de base para o simulado.

import { abrirLogin, obterToken } from './login.js?v=2';
import { MATRIZ } from './matriz.js';

const SDK = 'https://www.gstatic.com/firebasejs/13.5.1'; // mesma versão de login.js
const PAGINA = 30;
const LETRAS = ['A', 'B', 'C', 'D'];
const FALHA = 'Não foi possível carregar as questões. Verifique sua internet e tente de novo.';
const MARCAS = [
  ['treino-favorita', 'favorita', 'Questão favoritada.'],
  ['treino-revisar', 'cadernoDeErros', 'Questão marcada para revisar.'],
];

// #/estudar/favoritas e #/estudar/revisar: só as questões marcadas, vindas da Biblioteca.
const MODOS = {
  favoritas: ['favorita', 'Suas questões favoritas.', 'Você ainda não marcou nenhuma questão como favorita.'],
  revisar: ['cadernoDeErros', 'Suas questões para revisar.', 'Você ainda não marcou nenhuma questão para revisar.'],
};

const $ = (id) => document.getElementById(id);
const form = $('treino-questao');
const emEstudar = () => /^#\/estudar(\/(favoritas|revisar))?$/.test(location.hash);
const modo = () => MODOS[location.hash.match(/^#\/estudar\/(favoritas|revisar)$/)?.[1]] ?? null;
const chave = () => `${uid}|${location.hash}`; // a lista muda com a conta e com o modo

let sdk;
let db;
let uid = null;
let carregadoPara = null; // chave() da lista já pedida
let pedidoLista = 0; // respostas antigas da lista são ignoradas
let pedidoQuestao = 0; // idem, para a questão aberta
let questoes = []; // [{ id, q }] na ordem do servidor
let ultimo = null; // último documento carregado, para "Carregar mais"
let visiveis = []; // índices de `questoes` que passam pela busca rápida
let posicao = 0; // posição em `visiveis`
let respondidas = new Set(); // ids conferidos nesta visita
let inicio = 0; // quando a questão atual apareceu, para medir o tempo

function el(tag, texto, classe) {
  const node = document.createElement(tag);
  if (texto) node.textContent = texto;
  if (classe) node.className = classe;
  return node;
}

function botao(nome, acao, classe) {
  const node = el('button', nome, classe);
  node.type = 'button';
  node.addEventListener('click', acao);
  return node;
}

const avisar = (texto) => { $('treino-status').textContent = texto; };
const atual = () => questoes[visiveis[posicao]];
const normalizar = (texto) => texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Mesmo formato de app.js e conta.js: a data do aparelho.
function hoje() {
  const d = new Date();
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
}

function limpar() {
  pedidoLista++;
  pedidoQuestao++;
  carregadoPara = null;
  questoes = [];
  ultimo = null;
  visiveis = [];
  posicao = 0;
  respondidas = new Set();
  form.hidden = true;
  $('treino-progresso-area').hidden = true;
  $('treino-mais').replaceChildren();
}

/* Lista e busca rápida */

async function carregar(continuar = false) {
  const meu = ++pedidoLista;
  if (!continuar) {
    pedidoQuestao++;
    questoes = [];
    ultimo = null;
    respondidas = new Set();
    form.hidden = true;
    $('treino-progresso-area').hidden = true;
  }
  carregadoPara = chave();
  const marcadas = modo();
  if ($('treino-modo')) { // não existe no index.html da Fase 1, ainda em cache
    $('treino-modo').hidden = !marcadas;
    $('treino-modo-texto').textContent = marcadas?.[1] ?? '';
  }
  $('treino-area').parentElement.hidden = Boolean(marcadas);
  $('treino-competencia').parentElement.hidden = Boolean(marcadas);
  $('treino-mais').replaceChildren();
  avisar('Carregando questões…');
  try {
    let docs;
    let novas;
    if (marcadas) {
      // As marcações do aluno e, para cada uma, a questão (inclusive as já retiradas).
      ({ docs } = await sdk.getDocsFromServer(sdk.query(
        sdk.collection(db, 'users', uid, 'questoes'),
        sdk.where(marcadas[0], '==', true),
        ...(ultimo ? [sdk.startAfter(ultimo)] : []),
        sdk.limit(PAGINA),
      )));
      const lidas = await Promise.allSettled(docs.map((d) => sdk.getDocFromServer(sdk.doc(db, 'questoes', d.id))));
      novas = lidas.filter((r) => r.status === 'fulfilled' && r.value.exists()).map((r) => ({ id: r.value.id, q: r.value.data() }));
    } else {
      const filtros = [sdk.where('status', '==', 'revisada')];
      if ($('treino-area').value) filtros.push(sdk.where('area', '==', $('treino-area').value));
      if ($('treino-competencia').value) filtros.push(sdk.where('competencia', '==', $('treino-competencia').value));
      ({ docs } = await sdk.getDocsFromServer(sdk.query(
        sdk.collection(db, 'questoes'),
        ...filtros,
        ...(ultimo ? [sdk.startAfter(ultimo)] : []),
        sdk.limit(PAGINA),
      )));
      novas = docs.map((d) => ({ id: d.id, q: d.data() }));
    }
    if (meu !== pedidoLista) return;
    questoes.push(...novas);
    ultimo = docs.length === PAGINA ? docs.at(-1) : null;
    $('treino-mais').replaceChildren(...(ultimo ? [botao('Carregar mais questões', () => carregar(true), 'discreto')] : []));
    filtrar(continuar);
  } catch (erro) {
    console.error('Questões', erro);
    if (meu !== pedidoLista) return;
    carregadoPara = null;
    avisar(FALHA);
    $('treino-mais').replaceChildren(botao('Tentar de novo', () => carregar(continuar), 'discreto'));
  }
}

// A busca só olha as questões já carregadas: o Firestore não busca por texto.
function filtrar(manter = false) {
  const antes = visiveis[posicao];
  const termo = normalizar($('treino-busca').value.trim());
  visiveis = questoes.map((_, i) => i).filter((i) => {
    const { enunciado = '', assunto = '' } = questoes[i].q;
    return !termo || normalizar(`${enunciado} ${assunto}`).includes(termo);
  });
  posicao = manter && visiveis.includes(antes) ? visiveis.indexOf(antes) : 0;
  atualizarProgresso();
  if (!visiveis.length) {
    pedidoQuestao++;
    form.hidden = true;
    let vazio = modo()?.[2] ?? 'Ainda não há questões publicadas com esses filtros.';
    if (questoes.length) vazio = 'Nenhuma questão carregada tem esse texto.';
    avisar(vazio);
    return;
  }
  avisar('');
  if (!manter || visiveis[posicao] !== antes || form.hidden) mostrar();
  else atualizarNavegacao();
}

function atualizarProgresso() {
  const total = questoes.length;
  $('treino-progresso-area').hidden = !total;
  const feitas = questoes.filter(({ id }) => respondidas.has(id)).length;
  $('treino-contagem').textContent = `${feitas} de ${total} ${total === 1 ? 'questão respondida' : 'questões respondidas'} nesta visita`;
  $('treino-progresso').max = total || 1;
  $('treino-progresso').value = feitas;
}

function atualizarNavegacao() {
  $('treino-titulo').textContent = `Questão ${posicao + 1} de ${visiveis.length}`;
  $('treino-voltar').disabled = posicao === 0;
  $('treino-proxima').disabled = posicao >= visiveis.length - 1;
}

/* Questão */

function alternativa(letra, texto) {
  const rotulo = el('label', '', 'alternativa');
  rotulo.dataset.letra = letra;
  const opcao = el('input');
  opcao.type = 'radio';
  opcao.name = 'treino-resposta';
  opcao.value = letra;
  opcao.required = true;
  const corpo = el('span', '', 'texto-longo');
  corpo.append(el('b', `${letra})`), ` ${texto}`);
  rotulo.append(opcao, corpo);
  return rotulo;
}

async function mostrar(focar = false) {
  const meu = ++pedidoQuestao;
  const { id, q } = atual();
  form.hidden = false;
  atualizarNavegacao();
  $('treino-meta').textContent = [MATRIZ.areas[q.area], MATRIZ.competencias[q.competencia], q.assunto].filter(Boolean).join(' · ');
  $('treino-enunciado').textContent = q.enunciado ?? '';
  $('treino-alternativas').replaceChildren(el('legend', 'Alternativas'), ...LETRAS.map((l) => alternativa(l, q.alternativas?.[l] ?? '')));
  $('treino-veredito').textContent = '';
  $('treino-referencias').replaceChildren();
  $('treino-checar').hidden = false;
  $('treino-checar').disabled = false;
  $('treino-proxima').classList.add('discreto'); // volta ao normal até a próxima resposta
  for (const [caixa] of MARCAS) {
    $(caixa).checked = false;
    $(caixa).disabled = true; // até ler as marcações da conta
  }
  inicio = Date.now();
  // Questão retirada abre pelo histórico ou pelas marcações, mas as regras não aceitam nova resposta.
  if (q.status === 'retirada') {
    $('treino-checar').disabled = true;
    avisar('Esta questão foi retirada e não pode mais ser respondida.');
  }
  if (focar) $('treino-titulo').focus();

  try {
    const marcas = (await sdk.getDocFromServer(sdk.doc(db, 'users', uid, 'questoes', id))).data() ?? {};
    if (meu !== pedidoQuestao) return;
    for (const [caixa, campo] of MARCAS) {
      $(caixa).checked = Boolean(marcas[campo]);
      $(caixa).disabled = false;
    }
  } catch (erro) {
    console.error('Questões', erro);
    if (meu === pedidoQuestao) avisar('Não foi possível carregar as suas marcações desta questão.');
  }
}

function ir(passo) {
  posicao = Math.min(Math.max(posicao + passo, 0), visiveis.length - 1);
  avisar('');
  mostrar(true);
}

/* Conferir a resposta */

function travar(ativo) {
  $('treino-checar').disabled = ativo;
  for (const opcao of form.querySelectorAll('input[name="treino-resposta"]')) opcao.disabled = ativo;
}

async function checar(event) {
  event.preventDefault();
  const escolhida = form.querySelector('input[name="treino-resposta"]:checked')?.value;
  if (!escolhida) {
    avisar('Escolha uma alternativa.');
    return;
  }
  const meu = pedidoQuestao;
  const { id, q } = atual();
  const segundos = Math.min(Math.round((Date.now() - inicio) / 1000), 86400);
  const tentativa = sdk.doc(sdk.collection(db, 'users', uid, 'tentativas'));
  const dia = sdk.doc(db, 'users', uid, 'dias', hoje());
  travar(true);
  avisar('Conferindo…');
  try {
    // Primeiro a resposta e a marcação de respondida: só então as regras liberam o gabarito.
    const lote = sdk.writeBatch(db);
    lote.set(tentativa, {
      questaoId: id, area: q.area, competencia: q.competencia, resposta: escolhida, segundos, em: sdk.serverTimestamp(),
    });
    lote.set(sdk.doc(db, 'users', uid, 'questoes', id), { respondida: true }, { merge: true });
    lote.set(dia, { questoes: sdk.increment(1), segundos: sdk.increment(segundos) }, { merge: true });
    await lote.commit();
    const gabarito = (await sdk.getDocFromServer(sdk.doc(db, 'gabaritos', id))).data();
    const acertou = escolhida === gabarito.correta;
    respondidas.add(id);
    atualizarProgresso();

    // O resultado fica registrado na tentativa; a tela não espera por isso.
    const registro = sdk.writeBatch(db);
    registro.update(tentativa, { acertou });
    if (acertou) registro.set(dia, { acertos: sdk.increment(1) }, { merge: true });
    registro.commit().catch((erro) => console.error('Questões', erro));

    if (meu !== pedidoQuestao) return;
    avisar('');
    mostrarResultado(escolhida, gabarito, acertou);
  } catch (erro) {
    console.error('Questões', erro);
    if (meu !== pedidoQuestao) return;
    travar(false);
    avisar('Não foi possível conferir a resposta. Tente de novo.');
  }
}

function mostrarResultado(escolhida, gabarito, acertou) {
  for (const rotulo of form.querySelectorAll('.alternativa')) {
    const { letra } = rotulo.dataset;
    if (letra === gabarito.correta) {
      rotulo.classList.add('certa');
      rotulo.append(el('span', '✓ Correta', 'selo-resposta'));
    } else if (letra === escolhida) {
      rotulo.classList.add('errada');
      rotulo.append(el('span', '✗ Sua resposta', 'selo-resposta'));
    }
    const explicacao = gabarito.explicacoes?.[letra];
    if (explicacao) rotulo.append(el('span', explicacao, 'explicacao texto-longo'));
  }
  $('treino-veredito').textContent = acertou
    ? '✓ Você acertou.'
    : `✗ Você marcou ${escolhida}. A correta é ${gabarito.correta}.`;
  const referencias = gabarito.referencias ?? [];
  if (referencias.length) {
    const lista = el('ul');
    lista.append(...referencias.map((r) => el('li', r)));
    $('treino-referencias').replaceChildren(el('h3', 'Referências'), lista);
  }
  $('treino-checar').hidden = true;
  // Depois de responder, Próxima vira o botão principal e recebe o foco. Pular continua livre.
  const proxima = $('treino-proxima');
  if (proxima.disabled) $('treino-titulo').focus(); // última questão: o foco não se perde
  else {
    proxima.classList.remove('discreto');
    proxima.focus();
  }
}

/* Favoritar e marcar para revisar: users/{uid}/questoes/{id} */

async function marcar(caixa, campo, aviso) {
  const { id } = atual();
  const valor = $(caixa).checked;
  $(caixa).disabled = true;
  try {
    await sdk.setDoc(sdk.doc(db, 'users', uid, 'questoes', id), { [campo]: valor }, { merge: true });
    avisar(valor ? aviso : 'Marcação removida.');
  } catch (erro) {
    console.error('Questões', erro);
    $(caixa).checked = !valor;
    avisar('Não foi possível salvar a marcação. Tente de novo.');
  } finally {
    $(caixa).disabled = false;
  }
}

/* Conta e navegação */

function aoNavegar() {
  if (uid && emEstudar() && carregadoPara !== chave()) carregar();
}

function aoMudarConta(user) {
  uid = user?.uid ?? null;
  limpar();
  $('treino-filtros').hidden = !user;
  $('treino-entrar').hidden = Boolean(user);
  avisar(user ? '' : 'Entre com sua conta Google para treinar com as questões.');
  aoNavegar();
}

async function iniciar() {
  for (const [id, opcoes] of [['area', MATRIZ.areas], ['competencia', MATRIZ.competencias]]) {
    for (const [chave, nome] of Object.entries(opcoes)) $(`treino-${id}`).append(new Option(nome, chave));
  }
  $('treino-filtros').addEventListener('submit', (event) => event.preventDefault());
  $('treino-area').addEventListener('change', () => carregar());
  $('treino-competencia').addEventListener('change', () => carregar());
  $('treino-busca').addEventListener('input', () => filtrar());
  form.addEventListener('submit', checar);
  $('treino-voltar').addEventListener('click', () => ir(-1));
  $('treino-proxima').addEventListener('click', () => ir(1));
  for (const [caixa, campo, aviso] of MARCAS) $(caixa).addEventListener('change', () => marcar(caixa, campo, aviso));
  $('treino-entrar').addEventListener('click', () => abrirLogin());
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
  console.error('Questões', erro);
  avisar(FALHA);
});
