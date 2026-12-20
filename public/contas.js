// Painel de contas e acessos, dentro da Área editorial. Só o admin chega aqui, e as regras
// do Firestore recusam essas leituras e gravações para qualquer outra conta.

import { hoje } from './conta.js';

const PAGINA = 30;
const DIA_MS = 86400000;
const $ = (id) => document.getElementById(id);

let F; // ferramentas da Área editorial: { sdk, db, uid, avisar, gravar, el, botao }
let pedido = 0;
let ultimo = null; // último documento da página, para "Mostrar mais"
let equipe = {};

const quando = (data) => (data ? data.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
const fimDaLiberacao = (l) => (l ? new Date(l.inicio.toMillis() + l.dias * DIA_MS) : null);
const aberto = () => !$('contas-area').hidden;

export async function abrirPainel(ferramentas, aviso = '') {
  F = ferramentas;
  $('contas-area').hidden = false;
  $('contas-titulo').focus();
  await Promise.all([carregarResumo(), carregarLista($('contas-email').value, aviso)]);
}

async function carregarResumo() {
  const { sdk, db } = F;
  for (const id of ['acessos-hoje', 'contas-hoje', 'contas-total', 'assinantes', 'liberacoes']) $(`contas-${id}`).textContent = '…';
  try {
    const [hojeAgg, total, assinantes, liberacoes] = await Promise.all([
      sdk.getAggregateFromServer(
        sdk.query(sdk.collection(db, 'users'), sdk.where('conta.dia', '==', hoje())),
        { acessos: sdk.sum('conta.acessosHoje'), contas: sdk.count() },
      ),
      sdk.getCountFromServer(sdk.collection(db, 'users')),
      sdk.getCountFromServer(sdk.query(sdk.collection(db, 'assinaturas'), sdk.where('validaAte', '>', sdk.Timestamp.now()))),
      sdk.getDocsFromServer(sdk.collection(db, 'liberacoes')),
    ]);
    if (!aberto()) return;
    const agora = Date.now();
    $('contas-acessos-hoje').textContent = hojeAgg.data().acessos;
    $('contas-contas-hoje').textContent = hojeAgg.data().contas;
    $('contas-contas-total').textContent = total.data().count;
    $('contas-assinantes').textContent = assinantes.data().count;
    $('contas-liberacoes').textContent = liberacoes.docs.filter((d) => fimDaLiberacao(d.data()) > agora).length;
  } catch (erro) {
    console.error('Contas', erro);
    for (const id of ['acessos-hoje', 'contas-hoje', 'contas-total', 'assinantes', 'liberacoes']) $(`contas-${id}`).textContent = 'Erro';
  }
}

async function carregarLista(busca = '', aviso = '', continuar = false) {
  const { sdk, db } = F;
  const meu = ++pedido;
  const email = busca.trim().toLowerCase();
  if (!continuar) {
    ultimo = null;
    $('contas-linhas').replaceChildren();
  }
  F.avisar('Carregando contas…');
  try {
    const usuarios = sdk.collection(db, 'users');
    const consulta = email
      ? sdk.query(usuarios, sdk.where('conta.email', '==', email))
      : sdk.query(usuarios, sdk.orderBy('conta.ultimoAcesso', 'desc'), ...(ultimo ? [sdk.startAfter(ultimo)] : []), sdk.limit(PAGINA));
    const [{ docs }, membros] = await Promise.all([
      sdk.getDocsFromServer(consulta),
      continuar ? null : sdk.getDocsFromServer(sdk.collection(db, 'equipe')),
    ]);
    if (membros) equipe = Object.fromEntries(membros.docs.map((d) => [d.id, d.data().papeis]));
    const linhas = await Promise.all(docs.map(async (d) => {
      const [assinatura, liberacao] = await Promise.all([
        sdk.getDocFromServer(sdk.doc(db, 'assinaturas', d.id)),
        sdk.getDocFromServer(sdk.doc(db, 'liberacoes', d.id)),
      ]);
      return linha(d.id, d.data(), assinatura.data(), liberacao.data());
    }));
    if (meu !== pedido || !aberto()) return;
    $('contas-linhas').append(...linhas);
    ultimo = !email && docs.length === PAGINA ? docs.at(-1) : null;
    $('contas-mais').replaceChildren(...(ultimo ? [F.botao('Mostrar mais', () => carregarLista('', '', true), 'discreto')] : []));
    const vazio = email ? `Nenhuma conta com o e-mail ${email}. A conta aparece aqui depois de entrar no app.` : 'Nenhum acesso registrado ainda.';
    F.avisar(aviso || ($('contas-linhas').children.length ? '' : vazio));
  } catch (erro) {
    console.error('Contas', erro);
    if (meu === pedido) F.avisar('Não foi possível carregar as contas. Verifique sua internet e recarregue a página.');
  }
}

function situacao(conta, assinatura, liberacao) {
  const agora = Date.now();
  const pago = assinatura?.validaAte?.toDate();
  const manual = fimDaLiberacao(liberacao);
  const validade = [pago, manual].filter(Boolean).sort((a, b) => b - a)[0] ?? null;
  const origem = validade && validade === pago ? 'pagamento' : 'liberação manual';
  let status = 'Sem assinatura';
  if (conta?.isento) status = 'Admin/Isento';
  else if ((pago > agora && ['ativa', 'cancelada'].includes(assinatura.status)) || manual > agora) status = 'Assinante';
  else if (validade) status = 'Expirada';
  return { status, validade, origem };
}

function linha(uid, dados, assinatura, liberacao) {
  const { el, botao } = F;
  const { conta = {}, consultas = {} } = dados;
  const { status, validade, origem } = situacao(conta, assinatura, liberacao);
  const tipo = conta.isento ? 'Admin' : equipe[uid] ? `Equipe (${equipe[uid].join(' e ')})` : 'Aluno';
  const tr = el('tr');
  const celula = (...partes) => {
    const td = el('td');
    partes.filter((p) => p !== '').forEach((p, i) => td.append(...(i ? [el('br')] : []), p));
    tr.append(td);
    return td;
  };
  celula(conta.email ?? '—', tipo);
  celula(quando(conta.ultimoAcesso?.toDate()), `${conta.acessos ?? 0} ${conta.acessos === 1 ? 'acesso' : 'acessos'}`);
  celula(`${consultas.dia === hoje() ? consultas.hoje : 0} hoje`, `${consultas.total ?? 0} no total`);
  celula(status);
  celula(validade ? validade.toLocaleDateString('pt-BR') : '—', validade ? origem : '');
  celula(el('code', uid));
  const acoes = celula('');
  if (!conta.isento) {
    for (const dias of [30, 365]) acoes.append(botao(`+${dias} dias`, () => liberar(uid, conta.email ?? uid, dias), 'discreto', conta.email ?? uid));
  }
  return tr;
}

async function liberar(uid, quem, dias) {
  if (!confirm(`Liberar mais ${dias} dias de acesso para ${quem}?`)) return;
  const { sdk, db } = F;
  const ref = sdk.doc(db, 'liberacoes', uid);
  const feito = await F.gravar(async () => {
    const atual = (await sdk.getDocFromServer(ref)).data();
    // Se ainda vale, soma os dias; se venceu ou não existe, começa agora.
    const base = fimDaLiberacao(atual) > Date.now()
      ? { inicio: atual.inicio, dias: atual.dias + dias }
      : { inicio: sdk.serverTimestamp(), dias };
    await sdk.setDoc(ref, { ...base, acrescimo: dias, porUid: F.uid, em: sdk.serverTimestamp() });
  }, 'Não foi possível liberar o acesso. Tente de novo.');
  if (feito && aberto()) await abrirPainel(F, `Mais ${dias} dias liberados para ${quem}.`);
}

export function iniciarPainel() {
  $('contas-form').addEventListener('submit', (event) => {
    event.preventDefault();
    if (F) carregarLista($('contas-email').value);
  });
  $('contas-recentes').addEventListener('click', () => {
    $('contas-email').value = '';
    if (F) carregarLista('');
  });
}
