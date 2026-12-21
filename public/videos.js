// Vídeos da Biblioteca, na Área editorial. Só o admin chega aqui, e as regras do Firestore
// recusam essas gravações para qualquer outra conta. Também usado por biblioteca.js (TIPOS).

import { MATRIZ } from './matriz.js';

export const TIPOS = { aula: 'Aula', revisao: 'Revisão', prova: 'Prova' };

const PAGINA = 30;
const $ = (id) => document.getElementById(id);

let F; // ferramentas da Área editorial: { sdk, db, uid, avisar, gravar, el, botao }
let pedido = 0;
let ultimo = null; // último documento da página, para "Mostrar mais"
let editando = null; // id do vídeo aberto no formulário

const aberto = () => !$('videos-area').hidden;

// No celular o aviso fica abaixo da lista: rola até ele para mostrar o resultado.
function mostrarResultado(texto) {
  F.avisar(texto);
  if (texto) $('editor-status').scrollIntoView({ block: 'nearest' });
}

// Aceita youtube.com/watch?v=, youtu.be/, youtube.com/shorts/ (com ou sem https, www ou m.).
export function extrairYoutubeId(texto) {
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(texto) ? texto : `https://${texto}`);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www|m)\./, '');
  let id = null;
  if (host === 'youtu.be') id = url.pathname.split('/')[1];
  else if (host === 'youtube.com' && url.pathname === '/watch') id = url.searchParams.get('v');
  else if (host === 'youtube.com') id = url.pathname.match(/^\/(shorts|embed|live)\/([^/]+)/)?.[2];
  return /^[A-Za-z0-9_-]{11}$/.test(id ?? '') ? id : null;
}

export async function abrirPainel(ferramentas, aviso = '') {
  F = ferramentas;
  $('videos-area').hidden = false;
  limparFormulario();
  $('videos-titulo').focus();
  await carregarLista(false, aviso);
}

function limparFormulario() {
  editando = null;
  $('videos-form').reset();
  $('videos-form-titulo').textContent = 'Novo vídeo';
  $('video-cancelar').hidden = true;
}

async function carregarLista(continuar = false, aviso = '') {
  const { sdk, db } = F;
  const meu = ++pedido;
  if (!continuar) {
    ultimo = null;
    $('videos-lista').replaceChildren();
  }
  F.avisar('Carregando vídeos…');
  try {
    const { docs } = await sdk.getDocsFromServer(sdk.query(
      sdk.collection(db, 'biblioteca'),
      sdk.orderBy('atualizadoEm', 'desc'),
      ...(ultimo ? [sdk.startAfter(ultimo)] : []),
      sdk.limit(PAGINA),
    ));
    if (meu !== pedido || !aberto()) return;
    $('videos-lista').append(...docs.map((d) => item(d.id, d.data())));
    $('videos-lista').hidden = !$('videos-lista').children.length;
    ultimo = docs.length === PAGINA ? docs.at(-1) : null;
    $('videos-mais').replaceChildren(...(ultimo ? [F.botao('Mostrar mais', () => carregarLista(true), 'discreto')] : []));
    if (aviso) mostrarResultado(aviso);
    else F.avisar($('videos-lista').children.length ? '' : 'Nenhum vídeo cadastrado ainda.');
  } catch (erro) {
    console.error('Vídeos', erro);
    if (meu === pedido) mostrarResultado('Não foi possível carregar os vídeos. Verifique sua internet e recarregue a página.');
  }
}

function item(id, v) {
  const { el, botao } = F;
  const li = el('li');
  const texto = el('div');
  texto.append(el('strong', v.titulo), el('span', [
    MATRIZ.areas[v.area], TIPOS[v.tipo], v.assunto, v.publicado ? 'Publicado' : 'Não publicado',
  ].filter(Boolean).join(' · ')));
  const acoes = el('div', '', 'acoes');
  acoes.append(
    botao('Editar', () => editar(id, v), 'discreto', v.titulo),
    botao('Excluir', () => excluir(id, v.titulo), 'discreto', v.titulo),
  );
  li.append(texto, acoes);
  return li;
}

function editar(id, v) {
  editando = id;
  $('videos-form-titulo').textContent = 'Editar vídeo';
  $('video-link').value = `https://youtu.be/${v.youtubeId}`;
  $('video-titulo').value = v.titulo;
  $('video-assunto').value = v.assunto ?? '';
  $('video-area').value = v.area;
  $('video-tipo').value = v.tipo;
  $('video-publicado').checked = v.publicado;
  $('video-cancelar').hidden = false;
  F.avisar('');
  $('video-link').focus();
}

async function salvar(event) {
  event.preventDefault();
  if (!F) return;
  const { sdk, db } = F;
  const youtubeId = extrairYoutubeId($('video-link').value.trim());
  if (!youtubeId) {
    mostrarResultado('Link do YouTube inválido. Use um link de youtube.com/watch, youtu.be ou youtube.com/shorts.');
    $('video-link').focus({ preventScroll: true });
    return;
  }
  const assunto = $('video-assunto').value.trim();
  const dados = {
    titulo: $('video-titulo').value.trim(),
    area: $('video-area').value,
    tipo: $('video-tipo').value,
    youtubeId,
    publicado: $('video-publicado').checked,
    atualizadoEm: sdk.serverTimestamp(),
    ...(assunto && { assunto }),
  };
  if (!dados.titulo || !dados.area) {
    mostrarResultado('Preencha o título e a área.');
    return;
  }
  const novo = !editando;
  const ref = novo ? sdk.doc(sdk.collection(db, 'biblioteca')) : sdk.doc(db, 'biblioteca', editando);
  // Sem merge: um assunto apagado no formulário também sai do documento.
  const salvou = await F.gravar(() => sdk.setDoc(ref, dados), 'Não foi possível salvar o vídeo. Tente de novo.');
  if (salvou && aberto()) await abrirPainel(F, novo ? 'Vídeo salvo.' : 'Vídeo atualizado.');
}

async function excluir(id, titulo) {
  if (!confirm(`Excluir o vídeo "${titulo}" da Biblioteca?`)) return;
  const { sdk, db } = F;
  const excluiu = await F.gravar(() => sdk.deleteDoc(sdk.doc(db, 'biblioteca', id)), 'Não foi possível excluir o vídeo. Tente de novo.');
  if (excluiu && aberto()) await abrirPainel(F, 'Vídeo excluído.');
}

export function iniciarPainel() {
  for (const [chave, nome] of Object.entries(MATRIZ.areas)) $('video-area').append(new Option(nome, chave));
  $('videos-form').addEventListener('submit', salvar);
  $('video-cancelar').addEventListener('click', () => {
    limparFormulario();
    F?.avisar('');
  });
}
