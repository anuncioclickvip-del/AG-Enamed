// Área editorial: escrita, revisão e equipe. Quem pode o quê é decidido por firestore.rules;
// aqui os botões só acompanham essas permissões.

import { abrirLogin, obterToken } from './login.js?v=2';
import { MATRIZ } from './matriz.js';

const SDK = 'https://www.gstatic.com/firebasejs/13.5.1'; // mesma versão de login.js
const ESPERA_MS = 12000;
const PAGINA = 30;
const LETRAS = ['A', 'B', 'C', 'D'];
const SITUACOES = { rascunho: 'Rascunho', em_revisao: 'Em revisão', revisada: 'Publicada', retirada: 'Retirada' };
const PAPEIS = { editor: 'Editor', revisor: 'Revisor' };
const FALHA = 'Não foi possível carregar. Verifique sua internet e recarregue a página.';

const $ = (id) => document.getElementById(id);
const form = $('editor-form');
const conteudo = $('editor-conteudo');

let sdk;
let db;
let auth;
let acesso = null; // { uid, admin, nome, escreve, revisa } de quem está na tela
let pedido = 0; // identifica a última leitura; respostas antigas são ignoradas
let atual = null; // questão aberta no formulário: { id, nova }
let mudou = false; // há texto não salvo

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

const avisar = (texto) => { $('editor-status').textContent = texto; };

// Resultado de uma gravação: no celular o aviso fica abaixo da lista, então a tela rola até ele.
function mostrarResultado(texto) {
  avisar(texto);
  $('editor-status').scrollIntoView({ block: 'nearest' });
}
const ref = (...caminho) => sdk.doc(db, ...caminho);

function limpar() {
  pedido++;
  atual = null;
  mudou = false;
  form.reset();
  form.hidden = true;
  $('equipe-area').hidden = true;
  $('contas-area').hidden = true;
  if ($('videos-area')) $('videos-area').hidden = true; // não existe no index.html antigo
  $('editor-filtros').hidden = true;
  conteudo.replaceChildren();
}

// Uma gravação por vez. Sem internet, ela fica esperando em vez de falhar.
async function gravar(acao, falha) {
  const uid = acesso?.uid;
  const botoes = [...document.querySelectorAll('#tela-editor button')].filter((b) => !b.disabled);
  for (const b of botoes) b.disabled = true;
  avisar('Salvando…');
  const relogio = setTimeout(() => mostrarResultado('Sem conexão: mantenha a página aberta para salvar.'), ESPERA_MS);
  try {
    await acao();
    return acesso?.uid === uid; // falso se a pessoa saiu da conta durante a espera
  } catch (erro) {
    console.error('Área editorial', erro);
    if (acesso?.uid === uid) mostrarResultado(falha);
    return false;
  } finally {
    clearTimeout(relogio);
    for (const b of botoes) b.disabled = false;
  }
}

const podeSair = () => !mudou || confirm('Há mudanças não salvas nesta questão. Sair sem salvar?');

/* Lista */

async function abrirLista(aviso = '') {
  limpar();
  $('editor-filtros').hidden = false;
  $('editor-nova').hidden = !acesso.escreve;
  $('editor-equipe').hidden = !acesso.admin;
  $('editor-contas').hidden = !acesso.admin;
  if ($('editor-videos')) $('editor-videos').hidden = !acesso.admin;
  const lista = el('ul', '', 'card lista');
  const mais = el('div');
  conteudo.append(lista, mais);
  await carregarPagina(lista, mais, null, aviso);
}

async function carregarPagina(lista, mais, depoisDe, aviso) {
  const meu = ++pedido;
  const situacao = $('editor-situacao').value;
  avisar('Carregando…');
  try {
    const { docs } = await sdk.getDocsFromServer(sdk.query(
      sdk.collection(db, 'questoes'),
      sdk.where('status', '==', situacao),
      ...(depoisDe ? [sdk.startAfter(depoisDe)] : []),
      sdk.limit(PAGINA),
    ));
    if (meu !== pedido) return;
    for (const d of docs) lista.append(itemDaLista(d.id, d.data()));
    lista.hidden = !lista.children.length;
    mais.replaceChildren(...(docs.length === PAGINA
      ? [botao('Mostrar mais', () => carregarPagina(lista, mais, docs.at(-1), ''), 'discreto')]
      : []));
    avisar(aviso || (lista.children.length ? '' : 'Nenhuma questão nesta situação.'));
  } catch (erro) {
    console.error('Área editorial', erro);
    if (meu === pedido) avisar(FALHA);
  }
}

function itemDaLista(id, q) {
  const titulo = q.enunciado?.slice(0, 140) || 'Sem enunciado';
  const item = el('li');
  const texto = el('div');
  texto.append(
    el('strong', titulo),
    el('span', [
      MATRIZ.areas[q.area] ?? 'Sem área',
      q.autorUid === acesso.uid ? 'Escrita por você' : '',
      q.status === 'rascunho' && q.parecer ? 'Devolvida com parecer' : '',
    ].filter(Boolean).join(' · ')),
  );
  item.append(texto, botao('Abrir', () => abrirQuestao(id), 'discreto', titulo));
  return item;
}

async function abrirQuestao(id, aviso = '') {
  const meu = ++pedido;
  avisar('Carregando…');
  try {
    const [questao, gabarito] = await Promise.all([
      sdk.getDocFromServer(ref('questoes', id)),
      sdk.getDocFromServer(ref('gabaritos', id)),
    ]);
    if (meu !== pedido) return;
    const q = questao.data();
    if (!q) {
      avisar('Esta questão não existe mais.');
      return;
    }
    const editavel = q.status === 'rascunho' && q.autorUid === acesso.uid && acesso.escreve;
    if (editavel) editar(id, q, gabarito.data() ?? {});
    else ler(id, q, gabarito.data() ?? {});
    avisar(aviso);
  } catch (erro) {
    console.error('Área editorial', erro);
    if (meu === pedido) avisar(FALHA);
  }
}

/* Escrita */

function editar(id, q = {}, g = {}) {
  limpar();
  atual = { id: id ?? sdk.doc(sdk.collection(db, 'questoes')).id, nova: !id };
  $('editor-parecer').textContent = q.parecer ? `Parecer do revisor: ${q.parecer}` : '';
  $('editor-parecer').hidden = !q.parecer;
  for (const nome of ['area', 'competencia', 'contexto', 'assunto', 'enunciado', 'origem', 'licenca']) {
    $(`q-${nome}`).value = q[nome] ?? '';
  }
  for (const letra of LETRAS) {
    $(`q-alternativa-${letra}`).value = q.alternativas?.[letra] ?? '';
    $(`q-explicacao-${letra}`).value = g.explicacoes?.[letra] ?? '';
  }
  $('q-correta').value = g.correta ?? '';
  $('q-referencias').value = (g.referencias ?? []).join('\n');
  $('editor-excluir').hidden = atual.nova;
  form.hidden = false;
  $('editor-form-titulo').focus();
}

function lerFormulario() {
  const texto = (nome) => $(`q-${nome}`).value.trim();
  const porLetra = (nome) => Object.fromEntries(LETRAS.map((letra) => [letra, texto(`${nome}-${letra}`)]));
  return {
    questao: {
      matriz: MATRIZ.id,
      area: texto('area'),
      competencia: texto('competencia'),
      contexto: texto('contexto'),
      assunto: texto('assunto'),
      enunciado: texto('enunciado'),
      alternativas: porLetra('alternativa'),
      origem: texto('origem'),
      licenca: texto('licenca'),
    },
    gabarito: {
      correta: texto('correta'),
      explicacoes: porLetra('explicacao'),
      referencias: texto('referencias').split('\n').map((linha) => linha.trim()).filter(Boolean),
    },
  };
}

async function salvarRascunho() {
  const { id, nova } = atual;
  const { questao, gabarito } = lerFormulario();
  // Questão e gabarito vão juntos: ou os dois são salvos, ou nenhum.
  const lote = sdk.writeBatch(db);
  if (nova) {
    lote.set(ref('questoes', id), {
      ...questao, status: 'rascunho', autorUid: acesso.uid, criadaEm: sdk.serverTimestamp(),
    });
  } else lote.update(ref('questoes', id), questao);
  lote.set(ref('gabaritos', id), gabarito);
  await lote.commit();
  if (atual?.id === id) atual.nova = false;
}

const naoSalvou = 'Não foi possível salvar o rascunho. Seu texto continua na tela: tente de novo.';

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  mudou = false; // o que for digitado durante a gravação volta a contar como mudança
  if (await gravar(salvarRascunho, naoSalvou)) {
    $('editor-excluir').hidden = false;
    avisar('Rascunho salvo.');
  } else if (atual) mudou = true;
});

async function enviar() {
  const obrigatorios = [...form.querySelectorAll('[data-obrigatorio]')];
  const vazio = obrigatorios.find((campo) => !campo.value.trim());
  if (vazio) {
    avisar(`Falta preencher: ${vazio.labels[0].textContent}.`);
    vazio.focus();
    return;
  }
  const { id } = atual;
  if (!await gravar(salvarRascunho, naoSalvou)) return;
  mudou = false;
  const enviou = await gravar(
    () => sdk.updateDoc(ref('questoes', id), { status: 'em_revisao' }),
    'O rascunho foi salvo, mas não foi enviado. Tente de novo.',
  );
  if (enviou) abrirLista('Questão enviada para revisão.');
}

async function excluir() {
  const { id } = atual;
  if (!confirm('Excluir este rascunho? Não dá para desfazer.')) return;
  // O gabarito sai primeiro: sem a questão, as regras não deixam mais apagá-lo.
  const excluiu = await gravar(async () => {
    await sdk.deleteDoc(ref('gabaritos', id));
    await sdk.deleteDoc(ref('questoes', id));
  }, 'Não foi possível excluir o rascunho. Tente de novo.');
  if (excluiu) abrirLista('Rascunho excluído.');
}

/* Leitura e revisão */

function ler(id, q, g) {
  limpar();
  const card = el('article', '', 'card');
  const titulo = el('h2', SITUACOES[q.status]);
  titulo.tabIndex = -1;
  const longo = (rotulo, texto) => {
    if (!texto) return;
    card.append(el('h3', rotulo), el('p', texto, 'texto-longo'));
  };
  card.append(titulo, el('p', [
    MATRIZ.areas[q.area], MATRIZ.competencias[q.competencia], MATRIZ.contextos[q.contexto], q.assunto,
  ].filter(Boolean).join(' · ')));
  longo('Enunciado', q.enunciado);
  for (const letra of LETRAS) {
    longo(`Alternativa ${letra}${g.correta === letra ? ' (correta)' : ''}`, q.alternativas?.[letra]);
    longo(`Explicação da ${letra}`, g.explicacoes?.[letra]);
  }
  longo('Referências', g.referencias?.join('\n'));
  longo('Origem', q.origem);
  longo('Licença', q.licenca);
  longo('Último parecer', q.parecer);
  longo('Revisada por', q.revisor);

  const acoes = el('div', '', 'acoes');
  if (q.status === 'em_revisao' && acesso.revisa) {
    if (q.autorUid === acesso.uid) card.append(el('p', 'Outra pessoa precisa revisar: você escreveu esta questão.'));
    else {
      const parecer = el('textarea');
      parecer.id = 'editor-novo-parecer';
      parecer.maxLength = 2000;
      const rotulo = el('label', 'Parecer (obrigatório para devolver)');
      rotulo.htmlFor = parecer.id;
      card.append(rotulo, parecer);
      acoes.append(
        botao('Aprovar e publicar', () => aprovar(id)),
        botao('Devolver ao autor', () => devolver(id, parecer), 'discreto'),
      );
    }
  }
  if (q.status === 'revisada' && (acesso.admin || acesso.revisa)) {
    acoes.append(botao('Retirar do ar', () => retirar(id), 'discreto'));
  }
  // O admin pode apagar o rascunho de alguém que saiu da equipe.
  if (q.status === 'rascunho' && acesso.admin) {
    acoes.append(botao('Excluir rascunho', () => excluirDeOutro(id), 'discreto'));
  }
  acoes.append(botao('Voltar para a lista', () => abrirLista(), 'discreto'));
  card.append(acoes);
  conteudo.append(card);
  titulo.focus();
}

async function aprovar(id) {
  if (!confirm('Aprovar e publicar? Depois disso a questão não pode mais ser editada, só retirada.')) return;
  const aprovou = await gravar(() => sdk.updateDoc(ref('questoes', id), {
    status: 'revisada', revisor: acesso.nome, revisorUid: acesso.uid, revisadaEm: sdk.serverTimestamp(),
  }), 'Não foi possível aprovar a questão. Tente de novo.');
  if (aprovou) abrirLista('Questão publicada.');
}

async function devolver(id, campo) {
  const parecer = campo.value.trim();
  if (!parecer) {
    avisar('Escreva o parecer para devolver a questão.');
    campo.focus();
    return;
  }
  const devolveu = await gravar(
    () => sdk.updateDoc(ref('questoes', id), { status: 'rascunho', parecer }),
    'Não foi possível devolver a questão. Tente de novo.',
  );
  if (devolveu) abrirLista('Questão devolvida ao autor.');
}

async function retirar(id) {
  if (!confirm('Retirar esta questão? Ela deixa de aparecer para novos alunos e não volta.')) return;
  const retirou = await gravar(
    () => sdk.updateDoc(ref('questoes', id), { status: 'retirada' }),
    'Não foi possível retirar a questão. Tente de novo.',
  );
  if (retirou) abrirLista('Questão retirada.');
}

async function excluirDeOutro(id) {
  if (!confirm('Excluir o rascunho de outra pessoa? Não dá para desfazer.')) return;
  const excluiu = await gravar(
    () => sdk.deleteDoc(ref('questoes', id)),
    'Não foi possível excluir o rascunho. Tente de novo.',
  );
  if (excluiu) abrirLista('Rascunho excluído.');
}

/* Equipe (só admin) */

async function abrirEquipe(aviso = '') {
  limpar();
  const meu = ++pedido;
  avisar('Carregando…');
  try {
    const { docs } = await sdk.getDocsFromServer(sdk.collection(db, 'equipe'));
    if (meu !== pedido) return;
    const lista = $('equipe-lista');
    lista.replaceChildren(...docs.map((d) => {
      const { nome, papeis } = d.data();
      const item = el('li');
      const texto = el('div');
      texto.append(el('strong', nome), el('span', papeis.map((p) => PAPEIS[p]).join(' e ')));
      item.append(texto, botao('Remover', () => removerMembro(d.id, nome), 'discreto', nome));
      return item;
    }));
    $('equipe-form').reset();
    $('equipe-area').hidden = false;
    avisar(aviso || (docs.length ? '' : 'A equipe ainda não tem ninguém.'));
  } catch (erro) {
    console.error('Equipe', erro);
    if (meu === pedido) avisar(FALHA);
  }
}

async function salvarMembro(event) {
  event.preventDefault();
  const codigo = $('equipe-codigo').value.trim();
  const nome = $('equipe-nome').value.trim();
  const papeis = $('equipe-papel').value.split(' ');
  if (!/^[A-Za-z0-9]{1,128}$/.test(codigo) || !nome) {
    avisar('Confira o código da conta e o nome.');
    return;
  }
  const salvou = await gravar(
    () => sdk.setDoc(ref('equipe', codigo), { nome, papeis }),
    'Não foi possível salvar a pessoa na equipe. Tente de novo.',
  );
  if (salvou) await verificarAcesso(() => abrirEquipe('Equipe atualizada.'));
}

async function removerMembro(id, nome) {
  if (!confirm(`Remover ${nome} da equipe? As questões dessa pessoa continuam salvas.`)) return;
  const removeu = await gravar(
    () => sdk.deleteDoc(ref('equipe', id)),
    'Não foi possível remover a pessoa. Tente de novo.',
  );
  if (removeu) await verificarAcesso(() => abrirEquipe('Equipe atualizada.'));
}

/* Contas e acessos (só admin): o painel fica em contas.js */

async function abrirContas() {
  limpar();
  const { abrirPainel } = await import('./contas.js');
  await abrirPainel({ sdk, db, uid: acesso.uid, avisar, gravar, el, botao });
}

/* Vídeos da Biblioteca (só admin): o cadastro fica em videos.js */

async function abrirVideos() {
  limpar();
  const { abrirPainel } = await import('./videos.js');
  await abrirPainel({ sdk, db, uid: acesso.uid, avisar, gravar, el, botao });
}

/* Acesso */

// Só o admin consegue listar a equipe: a resposta das regras diz quem é admin.
async function lerAcesso(user) {
  const [membro, admin] = await Promise.all([
    sdk.getDocFromServer(ref('equipe', user.uid)),
    sdk.getDocsFromServer(sdk.query(sdk.collection(db, 'equipe'), sdk.limit(1))).then(() => true, (erro) => {
      if (erro.code === 'permission-denied') return false;
      throw erro;
    }),
  ]);
  const { nome = '', papeis = [] } = membro.data() ?? {};
  return {
    uid: user.uid, admin, nome, escreve: admin || papeis.includes('editor'), revisa: papeis.includes('revisor'),
  };
}

async function verificarAcesso(depois) {
  const user = auth.currentUser;
  if (!user) return;
  const meu = ++pedido;
  try {
    const novo = await lerAcesso(user);
    if (meu !== pedido || auth.currentUser?.uid !== user.uid) return;
    acesso = novo;
    const liberado = acesso.admin || acesso.escreve || acesso.revisa;
    $('perfil-equipe').hidden = !liberado;
    const atalho = $('perfil-contas'); // não existe no index.html antigo, ainda em cache
    if (atalho) atalho.hidden = !acesso.admin;
    if (liberado) await depois();
    else avisar('Esta área é só para a equipe editorial. Peça o acesso ao administrador, com o código que está no seu Perfil.');
  } catch (erro) {
    console.error('Área editorial', erro);
    if (meu === pedido) avisar(FALHA);
  }
}

// As leituras só começam quando a pessoa abre o Perfil ou a Área editorial.
// #/editor/contas abre direto o painel de contas, só para o admin.
function aoNavegar() {
  const contas = () => acesso.admin && location.hash === '#/editor/contas';
  if (acesso) {
    if (contas()) abrirContas().catch((erro) => { console.error('Contas', erro); avisar(FALHA); });
  } else if (/^#\/(perfil|editor)\b/.test(location.hash)) {
    verificarAcesso(() => (contas() ? abrirContas() : abrirLista()));
  }
}

function aoMudarConta(user) {
  acesso = null;
  limpar();
  $('perfil-equipe').hidden = true;
  $('perfil-codigo').hidden = !user;
  $('perfil-codigo').textContent = user ? `Código da sua conta: ${user.uid}` : '';
  $('editor-entrar').hidden = Boolean(user);
  avisar(user ? 'Carregando…' : 'Entre com sua conta Google para abrir a área editorial.');
  aoNavegar();
}

async function iniciar() {
  for (const [id, opcoes] of [['area', MATRIZ.areas], ['competencia', MATRIZ.competencias], ['contexto', MATRIZ.contextos]]) {
    for (const [chave, nome] of Object.entries(opcoes)) $(`q-${id}`).append(new Option(nome, chave));
  }
  form.addEventListener('input', () => { mudou = true; });
  window.addEventListener('beforeunload', (event) => { if (mudou) event.preventDefault(); });
  $('editor-enviar').addEventListener('click', enviar);
  $('editor-excluir').addEventListener('click', excluir);
  $('editor-voltar').addEventListener('click', () => { if (podeSair()) abrirLista(); });
  $('editor-situacao').addEventListener('change', () => abrirLista());
  $('editor-nova').addEventListener('click', () => { editar(); avisar(''); });
  $('editor-equipe').addEventListener('click', () => abrirEquipe());
  $('equipe-voltar').addEventListener('click', () => abrirLista());
  $('editor-contas').addEventListener('click', () => abrirContas().catch((erro) => {
    console.error('Contas', erro);
    avisar(FALHA);
  }));
  $('contas-voltar').addEventListener('click', () => {
    if (location.hash === '#/editor/contas') history.replaceState(null, '', '#/editor');
    abrirLista();
  });
  import('./contas.js').then(({ iniciarPainel }) => iniciarPainel()).catch((erro) => console.error('Contas', erro));
  if ($('editor-videos')) {
    $('editor-videos').addEventListener('click', () => abrirVideos().catch((erro) => {
      console.error('Vídeos', erro);
      avisar(FALHA);
    }));
    $('videos-voltar').addEventListener('click', () => abrirLista());
    import('./videos.js').then(({ iniciarPainel }) => iniciarPainel()).catch((erro) => console.error('Vídeos', erro));
  }
  $('equipe-form').addEventListener('submit', salvarMembro);
  $('editor-entrar').addEventListener('click', () => abrirLogin());

  await obterToken().catch(() => {}); // garante que login.js já iniciou o Firebase
  const [{ getApp }, { getAuth, onAuthStateChanged }, firestore] = await Promise.all([
    import(`${SDK}/firebase-app.js`),
    import(`${SDK}/firebase-auth.js`),
    import(`${SDK}/firebase-firestore.js`),
  ]);
  sdk = firestore;
  db = sdk.getFirestore(getApp());
  auth = getAuth(getApp());
  onAuthStateChanged(auth, aoMudarConta);
  window.addEventListener('hashchange', aoNavegar);
}

iniciar().catch((erro) => {
  console.error('Área editorial', erro);
  avisar(FALHA);
});
