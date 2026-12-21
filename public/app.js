// Navegação, tema e plano do dia. O chat do Tutor fica em chat.js.

// `barra`: aparece na barra inferior do celular; as demais ficam em "Mais".
// Telas sem `pronta` abrem a página "Em breve".
const TELAS = [
  { rota: 'inicio', nome: 'Início', barra: true, pronta: true },
  { rota: 'estudar', nome: 'Estudar', barra: true, pronta: true, descricao: 'Questões por área e assunto, com correção imediata e explicação de todas as alternativas.' },
  { rota: 'simulados', nome: 'Simulados', barra: true, descricao: 'Provas completas com tempo, correção ao final e relatório de desempenho.' },
  { rota: 'tutor', nome: 'Tutor IA', barra: true, pronta: true, descricao: 'Tire dúvidas, entenda questões e treine casos clínicos.' },
  { rota: 'plano', nome: 'Meu plano', descricao: 'Plano de estudos que se adapta ao seu tempo, objetivo e desempenho.' },
  { rota: 'desempenho', nome: 'Desempenho', descricao: 'Evolução por área e mapa das suas dificuldades.' },
  { rota: 'biblioteca', nome: 'Biblioteca', pronta: true, descricao: 'Vídeos recomendados por área e suas questões favoritas e para revisar.' },
  { rota: 'conquistas', nome: 'Conquistas', descricao: 'Metas, sequência de dias e medalhas.' },
  { rota: 'perfil', nome: 'Perfil', pronta: true, descricao: 'Seus dados acadêmicos, objetivo e preferências.' },
];
const MAIS = { rota: 'mais', nome: 'Mais', pronta: true };
// Fora dos menus: o link aparece no Perfil de quem é da equipe.
const EDITOR = { rota: 'editor', nome: 'Área editorial', pronta: true, descricao: 'Escrita e revisão de questões.' };
const ATALHOS = ['estudar', 'simulados', 'tutor', 'biblioteca'];

const $ = (id) => document.getElementById(id);

function el(tag, texto, classe) {
  const node = document.createElement(tag);
  if (texto) node.textContent = texto;
  if (classe) node.className = classe;
  return node;
}

/* Navegação */

function montarMenu(id, telas, comoCard) {
  for (const { rota, nome, descricao, pronta } of telas) {
    const a = el('a', comoCard ? '' : nome);
    a.href = `#/${rota}`;
    if (comoCard) {
      a.className = 'card';
      a.append(el('strong', nome), el('span', descricao));
      if (!pronta) a.append(el('span', 'Em breve', 'selo'));
    }
    const item = el('li');
    item.append(a);
    $(id).append(item);
  }
}

function abrirTela(focar) {
  const rota = location.hash.replace(/^#\//, '').split('/')[0]; // #/editor/contas abre a Área editorial
  const tela = [...TELAS, MAIS, EDITOR].find((t) => t.rota === rota) ?? TELAS[0];
  // O index.html antigo, ainda em cache, não tem as telas novas.
  const alvo = (tela.pronta && $(`tela-${tela.rota}`)) || $('tela-breve');

  if (alvo === $('tela-breve')) {
    $('breve-titulo').textContent = tela.nome;
    $('breve-descricao').textContent = tela.descricao;
  }
  for (const section of document.querySelectorAll('.tela')) section.hidden = section !== alvo;

  for (const a of document.querySelectorAll('nav li a')) {
    const destino = a.getAttribute('href').slice(2);
    const dentroDeMais = destino === 'mais' && !tela.barra;
    if (destino === tela.rota) a.setAttribute('aria-current', 'page');
    else if (dentroDeMais) a.setAttribute('aria-current', 'true');
    else a.removeAttribute('aria-current');
  }

  document.title = tela === TELAS[0]
    ? 'AG-Enamed'
    : `${tela.nome} — AG-Enamed`;
  if (tela === TELAS[0]) {
    $('saudacao').textContent = saudacao();
    mostrarPlano();
    // Início fica com a URL limpa (https://ag-enamed.web.app/), boa para compartilhar.
    // replaceState não recarrega nem dispara hashchange; os links #/inicio continuam funcionando.
    if (/^#\/?(inicio)?$/.test(location.hash)) {
      history.replaceState(history.state, '', location.pathname + location.search);
    }
  }
  if (focar) {
    window.scrollTo(0, 0);
    alvo.querySelector('h1').focus({ preventScroll: true });
  }
}

function saudacao() {
  const hora = new Date().getHours();
  if (hora >= 5 && hora < 12) return 'Bom dia!';
  return hora >= 12 && hora < 18 ? 'Boa tarde!' : 'Boa noite!';
}

/* Tema */

$('tema').value = document.documentElement.dataset.tema || 'auto';
$('tema').addEventListener('change', ({ target }) => {
  document.documentElement.dataset.tema = target.value;
  try { localStorage.setItem('tema', target.value); } catch { /* vale só nesta visita */ }
});

/* Plano do dia: { id, titulo, minutos, estado: 'pendente' | 'andamento' | 'concluida', dia, criadaEm } */

const CHAVE_PLANO = 'plano';
const NOTA_LOCAL = $('plano-nota').textContent;
const NOTA_CONTA = 'As tarefas ficam salvas na sua conta.';
let salvarNaConta = null; // definido enquanto houver login com a conta acessível
let falhaNaConta = false; // mantém o aviso até a próxima mudança
let tarefas = lerTarefas();

// Sem login, o plano fica no aparelho; com login, na conta (plano.js).
function lerTarefas() {
  try {
    const salvas = JSON.parse(localStorage.getItem(CHAVE_PLANO));
    return Array.isArray(salvas) ? validas(salvas) : [];
  } catch {
    return [];
  }
}

// Mesmos campos, na mesma ordem, para poder comparar listas. Tarefas antigas ganham id.
function validas(lista) {
  return lista
    .filter((t) => t && typeof t.titulo === 'string' && t.minutos > 0)
    .map((t, i) => ({
      id: t.id ?? crypto.randomUUID(),
      titulo: t.titulo,
      minutos: t.minutos,
      estado: t.estado,
      dia: t.dia,
      criadaEm: t.criadaEm ?? i,
    }))
    .sort((a, b) => a.criadaEm - b.criadaEm);
}

function salvarTarefas() {
  if (salvarNaConta) {
    falhaNaConta = false;
    salvarNaConta(tarefas);
    return;
  }
  try {
    localStorage.setItem(CHAVE_PLANO, JSON.stringify(tarefas));
  } catch {
    $('plano-nota').textContent = 'O navegador bloqueou o armazenamento: as tarefas serão perdidas ao fechar a página.';
  }
}

function hoje() {
  const d = new Date();
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
}

// Tarefas não concluídas de outros dias continuam na lista, como atrasadas.
function doDia(lista) {
  return lista.filter((t) => t.dia === hoje() || t.estado !== 'concluida');
}

function mostrarPlano() {
  const dia = hoje();
  const visiveis = doDia(tarefas); // as concluídas em outros dias saem da tela, mas continuam salvas
  const feitas = visiveis.filter((t) => t.estado === 'concluida').length;

  $('plano-resumo').textContent = visiveis.length
    ? `${feitas} de ${visiveis.length} ${visiveis.length === 1 ? 'tarefa concluída' : 'tarefas concluídas'}`
    : 'Nenhuma tarefa para hoje. Adicione a primeira abaixo.';
  $('plano-progresso').hidden = !visiveis.length;
  $('plano-progresso').max = visiveis.length || 1;
  $('plano-progresso').value = feitas;
  $('plano-lista').replaceChildren(...visiveis.map((tarefa) => itemDoPlano(tarefa, dia)));
}

function itemDoPlano(tarefa, dia) {
  const { titulo, minutos, estado } = tarefa;
  let situacao = { andamento: 'Em andamento', concluida: 'Concluída' }[estado] ?? 'Pendente';
  if (tarefa.dia !== dia) situacao = estado === 'andamento' ? 'Em andamento, atrasada' : 'Atrasada';

  const item = el('li', '', estado === 'concluida' ? 'feita' : '');
  const texto = el('div');
  texto.append(el('strong', titulo), el('span', `${minutos} min · ${situacao}`));
  const acoes = el('div', '', 'acoes');
  const acao = (nome, classe, mudar) => {
    const botao = el('button', nome, classe);
    botao.type = 'button';
    botao.setAttribute('aria-label', `${nome}: ${titulo}`);
    botao.addEventListener('click', () => {
      const posicao = [...$('plano-lista').children].indexOf(item);
      mudar();
      mostrarPlano();
      salvarTarefas();
      // A lista foi refeita: devolve o foco ao mesmo ponto para quem usa teclado.
      const linhas = $('plano-lista').children;
      const linha = linhas[Math.min(posicao, linhas.length - 1)];
      (linha?.querySelector('button') ?? $('plano-titulo')).focus({ preventScroll: true });
    });
    acoes.append(botao);
  };
  if (estado === 'andamento') acao('Concluir', '', () => { tarefa.estado = 'concluida'; tarefa.dia = dia; });
  else if (estado !== 'concluida') acao('Iniciar', '', () => { tarefa.estado = 'andamento'; });
  acao('Remover', 'discreto', () => { tarefas = tarefas.filter((t) => t !== tarefa); });

  item.append(texto, acoes);
  return item;
}

$('plano-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const titulo = $('plano-titulo').value.trim();
  if (!titulo) return;
  tarefas.push({
    id: crypto.randomUUID(),
    titulo,
    minutos: Number($('plano-minutos').value),
    estado: 'pendente',
    dia: hoje(),
    criadaEm: Date.now(),
  });
  $('plano-titulo').value = '';
  $('plano-titulo').focus();
  mostrarPlano();
  salvarTarefas();
});

/* Plano na conta */

function receberDaConta(lista, salvar, semConexao) {
  const daConta = validas(lista);
  let todas = daConta;

  if (!salvarNaConta) {
    // Acabou de entrar. O que estava só neste aparelho vai para a conta apenas se ela ainda
    // não tem tarefas; senão fica no aparelho, para não misturar o plano de outra pessoa.
    salvarTarefas();
    const novas = daConta.length ? [] : tarefas;
    todas = validas([...daConta, ...novas]);
    salvarNaConta = salvar;
    if (novas.length) {
      // Depois que esta função devolver a lista da conta, grava só a diferença.
      queueMicrotask(async () => {
        if (await salvar(todas) && salvarNaConta === salvar) {
          try { localStorage.removeItem(CHAVE_PLANO); } catch { /* armazenamento bloqueado */ }
        }
      });
    }
  }

  if (!falhaNaConta) {
    $('plano-nota').textContent = semConexao
      ? 'Sem conexão: mantenha a página aberta para salvar as mudanças na sua conta.'
      : NOTA_CONTA;
  }
  if (JSON.stringify(todas) !== JSON.stringify(tarefas)) {
    tarefas = todas;
    mostrarPlano();
  }
  return daConta;
}

function usarAparelho() {
  if (!salvarNaConta) return;
  salvarNaConta = null;
  falhaNaConta = false;
  $('plano-nota').textContent = NOTA_LOCAL;
  tarefas = lerTarefas();
  mostrarPlano();
}

// Importação dinâmica: se o Firebase falhar, a navegação e o plano no aparelho continuam.
import('./plano.js').then(({ conectarConta }) => conectarConta({
  aoReceber: receberDaConta,
  aoSair: usarAparelho,
  aoFalhar: () => {
    falhaNaConta = true;
    $('plano-nota').textContent = 'Não foi possível salvar a última mudança na sua conta. Tente de novo.';
  },
})).catch((erro) => console.error('Plano', erro));
import('./perfil.js').catch((erro) => console.error('Perfil', erro));
if ($('tela-biblioteca')) import('./biblioteca.js').catch((erro) => console.error('Biblioteca', erro));
if ($('tela-estudar')) import('./treino.js').catch((erro) => console.error('Questões', erro));
if ($('tela-editor')) import('./editor.js').catch((erro) => console.error('Área editorial', erro));

/* Início */

montarMenu('menu-lateral', TELAS);
montarMenu('menu-inferior', [...TELAS.filter((t) => t.barra), MAIS]);
montarMenu('menu-mais', TELAS.filter((t) => !t.barra), true);
montarMenu('atalhos', ATALHOS.map((rota) => TELAS.find((t) => t.rota === rota)), true);
window.addEventListener('hashchange', () => abrirTela(true));
abrirTela(false);
