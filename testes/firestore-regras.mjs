// Testa firestore.rules no emulador. Só fala com localhost, nunca com o Firestore real.
import { MATRIZ } from '../public/matriz.js';

const HOST = process.env.FIRESTORE_EMULATOR_HOST;
if (!HOST) throw new Error('Rode pelo "firebase emulators:exec".');
const BASE = `http://${HOST}/v1/projects/demo-ag-enamed/databases/(default)/documents`;
const NOME = 'projects/demo-ag-enamed/databases/(default)/documents';
const LIMITE = 2000;

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const login = (uid, extra = {}) => `${b64({ alg: 'none' })}.${b64({
  sub: uid, user_id: uid, aud: 'demo-ag-enamed', iss: 'https://securetoken.google.com/demo-ag-enamed',
  iat: 1, exp: 9999999999, ...extra,
})}.`;
const AGORA = Math.floor(Date.now() / 1000);
const ANA = login('ana', { auth_time: AGORA - 3600 });
const BIA = login('bia');
const ADMIN = login('adm', { email: 'anuncioclickvip@gmail.com', email_verified: true });
const ADMIN_FALSO = login('x', { email: 'anuncioclickvip@gmail.com', email_verified: false });

const valor = (v) => {
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'number') return { integerValue: String(v) };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(valor) } };
  return { mapValue: { fields: campos(v) } };
};
const campos = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, valor(v)]));
const chamar = async (token, metodo, url, corpo) => {
  const r = await fetch(url, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: corpo && JSON.stringify(corpo),
  });
  if (![200, 403].includes(r.status)) throw new Error(`Resposta inesperada ${r.status}: ${await r.text()}`);
  return r.status === 200;
};
// instante = campos preenchidos com a hora do servidor, como no serverTimestamp() do app.
// mascara = campos alterados, como no setDoc com merge do app. Sem máscara, troca o documento inteiro.
const gravarEm = (token, caminho, dados, mascara, instante = []) => chamar(token, 'POST', `${BASE}:commit`, {
  writes: [{
    update: { name: `${NOME}/${caminho}`, fields: campos(dados) },
    ...(mascara && { updateMask: { fieldPaths: mascara } }),
    updateTransforms: instante.map((fieldPath) => ({ fieldPath, setToServerValue: 'REQUEST_TIME' })),
  }],
});
const gravar = (token, uid, dados, mascara) => gravarEm(token, `users/${uid}`, dados, mascara);
const preparar = (uid, dados) => gravar('owner', uid, dados); // "owner" ignora as regras no emulador
const lerEm = (token, caminho) => chamar(token, 'GET', `${BASE}/${caminho}`);
const ler = (token, uid) => lerEm(token, `users/${uid}`);
const apagarEm = (token, caminho) => chamar(token, 'DELETE', `${BASE}/${caminho}`);
const listar = (token, colecao, status) => chamar(token, 'POST', `${BASE}:runQuery`, {
  structuredQuery: {
    from: [{ collectionId: colecao }],
    ...(status && { where: { fieldFilter: { field: { fieldPath: 'status' }, op: 'EQUAL', value: valor(status) } } }),
  },
});
const tarefa = { titulo: 'Revisar', minutos: 30, estado: 'pendente', dia: '2026-12-20', criadaEm: 1 };
const muitas = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`t${i}`, tarefa]));

let falhas = 0;
const conferir = async (nome, esperado, acao) => {
  const obtido = await acao;
  if (obtido !== esperado) falhas++;
  console.log(`${obtido === esperado ? 'ok   ' : 'FALHA'} ${esperado ? 'permite' : 'bloqueia'}: ${nome}`);
};

// O que o app faz hoje precisa continuar funcionando.
await conferir('criar o documento com tarefas', true, gravar(ANA, 'ana', { tarefas: { a: tarefa } }, ['tarefas.a']));
await conferir('adicionar outra tarefa', true, gravar(ANA, 'ana', { tarefas: { b: tarefa } }, ['tarefas.b']));
await conferir('concluir uma tarefa', true, gravar(ANA, 'ana', { tarefas: { a: { ...tarefa, estado: 'concluida' } } }, ['tarefas.a']));
await conferir('remover uma tarefa', true, gravar(ANA, 'ana', {}, ['tarefas.b']));
await conferir('ler o próprio documento', true, ler(ANA, 'ana'));
await preparar('complano', { premium: true, tarefas: { a: tarefa } });
await conferir('salvar tarefa em conta que tem assinatura', true, gravar(login('complano'), 'complano', { tarefas: { b: tarefa } }, ['tarefas.b']));

// Acesso de terceiros.
await conferir('outro aluno ler', false, ler(BIA, 'ana'));
await conferir('outro aluno gravar', false, gravar(BIA, 'ana', { tarefas: { c: tarefa } }, ['tarefas.c']));
await conferir('sem login ler', false, ler(null, 'ana'));
await conferir('sem login gravar', false, gravar(null, 'novo', { tarefas: { a: tarefa } }));

// Campos fora da lista.
await conferir('criar com premium', false, gravar(BIA, 'bia', { premium: true, tarefas: {} }));
await conferir('criar com campo desconhecido', false, gravar(BIA, 'bia', { creditosIA: 999 }));
await conferir('acrescentar campo desconhecido', false, gravar(ANA, 'ana', { creditosIA: 999 }, ['creditosIA']));
await conferir('tarefa e campo proibido juntos', false, gravar(ANA, 'ana', { role: 'admin', tarefas: { c: tarefa } }, ['role', 'tarefas.c']));
await conferir('apagar a própria assinatura', false, gravar(login('complano'), 'complano', {}, ['premium']));

// Limite e tipo.
await conferir('tarefas como texto', false, gravar(ANA, 'ana', { tarefas: 'x' }, ['tarefas']));
await conferir(`criar com ${LIMITE} tarefas`, true, gravar(login('cheio'), 'cheio', { tarefas: muitas(LIMITE) }));
await conferir(`passar de ${LIMITE}`, false, gravar(login('cheio'), 'cheio', { tarefas: { extra: tarefa } }, ['tarefas.extra']));
await conferir('no limite, concluir', true, gravar(login('cheio'), 'cheio', { tarefas: { t0: { ...tarefa, estado: 'concluida' } } }, ['tarefas.t0']));
await conferir(`criar já com ${LIMITE + 1}`, false, gravar(login('demais'), 'demais', { tarefas: muitas(LIMITE + 1) }));
await preparar('acima', { tarefas: muitas(LIMITE + 5) });
await conferir('acima do limite, remover', true, gravar(login('acima'), 'acima', {}, ['tarefas.t0']));
await conferir('acima do limite, adicionar', false, gravar(login('acima'), 'acima', { tarefas: { extra: tarefa } }, ['tarefas.extra']));

// Admin continua igual.
await conferir('admin definir assinatura', true, gravar(ADMIN, 'ana', { premium: true }, ['premium']));
await conferir('admin com e-mail não verificado', false, gravar(ADMIN_FALSO, 'ana', { premium: true }, ['premium']));
await conferir('aluno apagar o documento', false, chamar(ANA, 'DELETE', `${BASE}/users/ana`));

await conferir('segundo admin definir assinatura', true, gravar(
  login('y', { email: 'jjoserobertorocharocha@gmail.com', email_verified: true }), 'ana', { premium: true }, ['premium']));
await conferir('segundo admin com e-mail não verificado', false, gravar(
  login('z', { email: 'jjoserobertorocharocha@gmail.com', email_verified: false }), 'ana', { premium: true }, ['premium']));
await conferir('outro e-mail verificado não é admin', false, gravar(
  login('w', { email: 'outra@example.com', email_verified: true }), 'ana', { premium: true }, ['premium']));
await conferir('admin gravar em coleção não prevista', false, gravarEm(ADMIN, 'outra/x', { a: 1 }));

// Perfil acadêmico.
const perfil = { nome: 'Ana', instituicao: 'UF', periodo: 9, anoConclusao: 2027, objetivo: 'Revisar', horasSemana: 12, fezEnamed: false };
const gravarPerfil = (token, uid, dados) => gravarEm(token, `users/${uid}`, { perfil: dados }, ['perfil'], ['perfil.atualizadoEm']);
await conferir('salvar o próprio perfil', true, gravarPerfil(ANA, 'ana', perfil));
await conferir('criar a conta pelo perfil', true, gravarPerfil(login('nova'), 'nova', perfil));
await conferir('tarefa depois do perfil', true, gravar(ANA, 'ana', { tarefas: { p: tarefa } }, ['tarefas.p']));
await conferir('perfil de outro aluno', false, gravarPerfil(BIA, 'ana', perfil));
await conferir('perfil com período 99', false, gravarPerfil(ANA, 'ana', { ...perfil, periodo: 99 }));
await conferir('perfil com campo extra', false, gravarPerfil(ANA, 'ana', { ...perfil, papel: 'revisor' }));

// Equipe editorial.
const EDITOR = login('edi');
const REVISOR = login('rev');
const DUPLO = login('duplo');
await conferir('aluno entrar na equipe', false, gravarEm(ANA, 'equipe/ana', { nome: 'Ana', papeis: ['revisor'] }));
await conferir('admin cadastrar editor', true, gravarEm(ADMIN, 'equipe/edi', { nome: 'Edi', papeis: ['editor'] }));
await conferir('admin cadastrar revisor', true, gravarEm(ADMIN, 'equipe/rev', { nome: 'Dra. Teste', papeis: ['revisor'] }));
await conferir('admin cadastrar com dois papéis', true, gravarEm(ADMIN, 'equipe/duplo', { nome: 'Duplo', papeis: ['editor', 'revisor'] }));
await conferir('papel inventado', false, gravarEm(ADMIN, 'equipe/x', { nome: 'X', papeis: ['dono'] }));
await conferir('editor mudar o próprio papel', false, gravarEm(EDITOR, 'equipe/edi', { nome: 'Edi', papeis: ['revisor'] }));
await conferir('membro ler o próprio papel', true, lerEm(EDITOR, 'equipe/edi'));
await conferir('aluno ler a equipe', false, lerEm(ANA, 'equipe/edi'));

// Publicação de questões.
const quatro = { A: 'a', B: 'b', C: 'c', D: 'd' };
const questao = {
  status: 'rascunho', autorUid: 'edi', matriz: MATRIZ.id, area: 'pediatria', competencia: 'diagnostico',
  enunciado: '...', alternativas: quatro, origem: 'autoral', licenca: 'autoral',
};
const gabarito = { correta: 'B', explicacoes: quatro, referencias: ['Ref'] };
const criar = (token, id, dados = questao) => gravarEm(token, `questoes/${id}`, dados, undefined, ['criadaEm']);
const enviar = (token, id) => gravarEm(token, `questoes/${id}`, { status: 'em_revisao' }, ['status']);
const aprovar = (token, id, uid, revisor) => gravarEm(token, `questoes/${id}`,
  { status: 'revisada', revisor, revisorUid: uid }, ['status', 'revisor', 'revisorUid'], ['revisadaEm']);
await conferir('aluno criar questão', false, criar(ANA, 'q1', { ...questao, autorUid: 'ana' }));
await conferir('revisor criar questão', false, criar(REVISOR, 'q1', { ...questao, autorUid: 'rev' }));
await conferir('criar em nome de outro', false, criar(EDITOR, 'q1', { ...questao, autorUid: 'rev' }));
await conferir('criar questão já revisada', false, criar(EDITOR, 'q9', { ...questao, status: 'revisada' }));
await conferir('editor criar rascunho', true, criar(EDITOR, 'q1'));
await conferir('enviar sem gabarito', false, enviar(EDITOR, 'q1'));
await conferir('outro editor gravar o gabarito', false, gravarEm(DUPLO, 'gabaritos/q1', gabarito));
await conferir('gravar gabarito incompleto no rascunho', true, gravarEm(EDITOR, 'gabaritos/q1', { correta: 'B' }));
await conferir('enviar sem explicações', false, enviar(EDITOR, 'q1'));
await conferir('gravar gabarito completo', true, gravarEm(EDITOR, 'gabaritos/q1', gabarito));
await conferir('aluno ler rascunho', false, lerEm(ANA, 'questoes/q1'));
await conferir('equipe ler rascunho', true, lerEm(REVISOR, 'questoes/q1'));
await conferir('equipe listar rascunhos', true, listar(REVISOR, 'questoes', 'rascunho'));
await conferir('aluno listar rascunhos', false, listar(ANA, 'questoes', 'rascunho'));
await conferir('outro editor mudar o rascunho', false, gravarEm(DUPLO, 'questoes/q1', { enunciado: 'x' }, ['enunciado']));
await conferir('revisor aprovar sem envio', false, aprovar(REVISOR, 'q1', 'rev', 'Dra. Teste'));
await conferir('editor publicar direto', false, aprovar(EDITOR, 'q1', 'edi', 'Edi'));
await conferir('enviar para revisão', true, enviar(EDITOR, 'q1'));
await conferir('mudar questão em revisão', false, gravarEm(EDITOR, 'questoes/q1', { enunciado: 'x' }, ['enunciado']));
await conferir('mudar gabarito em revisão', false, gravarEm(EDITOR, 'gabaritos/q1', { ...gabarito, correta: 'C' }));
await conferir('admin sem papel de revisor aprovar', false, aprovar(ADMIN, 'q1', 'adm', 'Admin'));
await conferir('devolver sem parecer', false, gravarEm(REVISOR, 'questoes/q1', { status: 'rascunho' }, ['status']));
await conferir('devolver com parecer', true, gravarEm(REVISOR, 'questoes/q1', { status: 'rascunho', parecer: 'Rever' }, ['status', 'parecer']));
await conferir('corrigir e reenviar', true, enviar(EDITOR, 'q1'));
await conferir('aprovar com nome de outro', false, aprovar(REVISOR, 'q1', 'rev', 'Outra pessoa'));
await conferir('aprovar mudando o enunciado', false, gravarEm(REVISOR, 'questoes/q1',
  { status: 'revisada', revisor: 'Dra. Teste', revisorUid: 'rev', enunciado: 'x' }, ['status', 'revisor', 'revisorUid', 'enunciado'], ['revisadaEm']));
await conferir('revisor aprovar', true, aprovar(REVISOR, 'q1', 'rev', 'Dra. Teste'));
await conferir('criar com dois papéis', true, criar(DUPLO, 'q2', { ...questao, autorUid: 'duplo' }));
await conferir('gabarito da q2', true, gravarEm(DUPLO, 'gabaritos/q2', gabarito));
await conferir('enviar a q2', true, enviar(DUPLO, 'q2'));
await conferir('aprovar a própria questão', false, aprovar(DUPLO, 'q2', 'duplo', 'Duplo'));
await conferir('área fora da matriz', false, gravarEm('owner', 'questoes/q3', { ...questao, area: 'urgencia' })
  .then(() => gravarEm('owner', 'gabaritos/q3', gabarito)).then(() => enviar(EDITOR, 'q3')));
for (const [campo, chaves] of [['area', MATRIZ.areas], ['competencia', MATRIZ.competencias]]) {
  for (const chave of Object.keys(chaves)) {
    await gravarEm('owner', 'questoes/q3', { ...questao, [campo]: chave });
    await conferir(`${campo} ${chave}`, true, enviar(EDITOR, 'q3'));
  }
}
await conferir('mudar questão publicada', false, gravarEm(EDITOR, 'questoes/q1', { enunciado: 'outro' }, ['enunciado']));
await conferir('mudar gabarito publicado', false, gravarEm(EDITOR, 'gabaritos/q1', { ...gabarito, correta: 'C' }));
await conferir('aluno ler questão revisada', true, lerEm(ANA, 'questoes/q1'));
await conferir('sem login ler questão', false, lerEm(null, 'questoes/q1'));
await conferir('aluno listar revisadas', true, listar(ANA, 'questoes', 'revisada'));
await conferir('aluno listar sem filtrar', false, listar(ANA, 'questoes'));

// Treino.
const T1 = 'users/ana/tentativas/t1';
const tentativa = { questaoId: 'q1', area: 'pediatria', competencia: 'diagnostico', resposta: 'B', segundos: 40 };
await conferir('ler gabarito antes de responder', false, lerEm(ANA, 'gabaritos/q1'));
await conferir('favoritar sem responder', true, gravarEm(ANA, 'users/ana/questoes/q1', { favorita: true }, ['favorita']));
await conferir('favorita não libera gabarito', false, lerEm(ANA, 'gabaritos/q1'));
await conferir('gravar tentativa', true, gravarEm(ANA, T1, tentativa, undefined, ['em']));
await conferir('tentativa com alternativa E', false, gravarEm(ANA, 'users/ana/tentativas/t2', { ...tentativa, resposta: 'E' }, undefined, ['em']));
await conferir('tentativa com área trocada', false, gravarEm(ANA, 'users/ana/tentativas/t2', { ...tentativa, area: 'saude-mental' }, undefined, ['em']));
await conferir('tentativa com data inventada', false, gravarEm(ANA, 'users/ana/tentativas/t2', { ...tentativa, em: 1 }));
await conferir('tentativa já com resultado', false, gravarEm(ANA, 'users/ana/tentativas/t2', { ...tentativa, acertou: true }, undefined, ['em']));
await conferir('marcar como respondida', true, gravarEm(ANA, 'users/ana/questoes/q1', { respondida: true }, ['respondida']));
await conferir('ler gabarito depois de responder', true, lerEm(ANA, 'gabaritos/q1'));
await conferir('outro aluno ler esse gabarito', false, lerEm(BIA, 'gabaritos/q1'));
await conferir('trocar a resposta', false, gravarEm(ANA, T1, { resposta: 'A' }, ['resposta']));
await conferir('registrar resultado errado', false, gravarEm(ANA, T1, { acertou: false }, ['acertou']));
await conferir('registrar resultado certo', true, gravarEm(ANA, T1, { acertou: true }, ['acertou']));

// Simulado.
const simulado = { tipo: 'simulado', versao: 1, duracaoMin: 300, total: 100, status: 'rascunho' };
const S1 = 'users/ana/sessoes/s1_1';
const sessao = { simuladoId: 's1', n: 1, duracaoMin: 300, tipo: 'simulado', versao: 1, respostas: {}, tempos: {}, estado: 'andamento' };
const iniciar = (dados, caminho = S1) => gravarEm(ANA, caminho, dados, undefined, ['iniciadaEm']);
await conferir('admin criar simulado', true, gravarEm(ADMIN, 'simulados/s1', simulado));
await conferir('admin gravar caderno', true, gravarEm(ADMIN, 'simulados/s1/conteudo/caderno', { q: 'x' }));
await conferir('admin gravar gabarito', true, gravarEm(ADMIN, 'simulados/s1/conteudo/gabarito', { q: 'B' }));
await conferir('aluno ler caderno de rascunho', false, lerEm(ANA, 'simulados/s1/conteudo/caderno'));
await conferir('iniciar simulado em rascunho', false, iniciar(sessao));
await conferir('publicar simulado', true, gravarEm(ADMIN, 'simulados/s1', { status: 'publicado' }, ['status']));
await conferir('mudar caderno publicado', false, gravarEm(ADMIN, 'simulados/s1/conteudo/caderno', { q: 'y' }));
await conferir('aluno listar publicados', true, listar(ANA, 'simulados', 'publicado'));
await conferir('aluno ler caderno publicado', true, lerEm(ANA, 'simulados/s1/conteudo/caderno'));
await conferir('iniciar já entregue', false, iniciar({ ...sessao, estado: 'entregue' }));
await conferir('iniciar com mais tempo', false, iniciar({ ...sessao, duracaoMin: 600 }));
await conferir('iniciar com id trocado', false, iniciar(sessao, 'users/ana/sessoes/s1_2'));
await conferir('iniciar simulado', true, iniciar(sessao));
await conferir('responder', true, gravarEm(ANA, S1, { respostas: { 1: 'B' }, tempos: { 1: 50 } }, ['respostas', 'tempos']));
await conferir('ler gabarito antes da entrega', false, lerEm(ANA, 'simulados/s1/conteudo/gabarito'));
await conferir('gravar relatório antes da entrega', false, gravarEm(ANA, S1, { relatorio: { acertos: 1 } }, ['relatorio']));
await conferir('mudar a hora de início', false, gravarEm(ANA, S1, {}, [], ['iniciadaEm']));
await conferir('entregar', true, gravarEm(ANA, S1, { estado: 'entregue' }, ['estado'], ['entregueEm']));
await conferir('ler gabarito depois da entrega', true, lerEm(ANA, 'simulados/s1/conteudo/gabarito'));
await conferir('outro aluno ler o gabarito', false, lerEm(BIA, 'simulados/s1/conteudo/gabarito'));
await conferir('mudar resposta depois da entrega', false, gravarEm(ANA, S1, { respostas: { 1: 'C' } }, ['respostas']));
await conferir('gravar relatório', true, gravarEm(ANA, S1, { relatorio: { acertos: 1 } }, ['relatorio']));
await conferir('trocar relatório', false, gravarEm(ANA, S1, { relatorio: { acertos: 100 } }, ['relatorio']));

// Prazo do simulado.
const S2 = 'users/ana/sessoes/s1_2';
const horas = (h) => new Date(Date.now() - h * 3600000);
await gravarEm('owner', S2, { ...sessao, n: 2, iniciadaEm: horas(4) });
await conferir('responder dentro do prazo', true, gravarEm(ANA, S2, { respostas: { 1: 'A' } }, ['respostas']));
await gravarEm('owner', S2, { ...sessao, n: 2, iniciadaEm: horas(6) });
await conferir('responder depois do prazo', false, gravarEm(ANA, S2, { respostas: { 1: 'B' } }, ['respostas']));
await conferir('entregar mudando resposta depois do prazo', false, gravarEm(ANA, S2, { respostas: { 1: 'B' }, estado: 'entregue' }, ['respostas', 'estado'], ['entregueEm']));
await conferir('entregar depois do prazo', true, gravarEm(ANA, S2, { estado: 'entregue' }, ['estado'], ['entregueEm']));

// Planejamento.
const planejamento = { minutosPorDia: [0, 60, 60, 60, 60, 60, 30], indisponiveis: ['2026-12-25'], dataProva: '2027-09-12' };
const planejar = (token, dados) => gravarEm(token, 'users/ana', { planejamento: dados }, ['planejamento'], ['planejamento.atualizadoEm']);
await conferir('salvar planejamento', true, planejar(ANA, planejamento));
await conferir('planejamento de outro aluno', false, planejar(BIA, planejamento));
await conferir('planejamento com 6 dias', false, planejar(ANA, { ...planejamento, minutosPorDia: [1, 1, 1, 1, 1, 1] }));
await conferir('tarefa automática', true, gravar(ANA, 'ana', { tarefas: { au: { ...tarefa, origem: 'auto', area: 'pediatria', motivo: 'x' } } }, ['tarefas.au']));

// Flashcards.
const cartao = { status: 'rascunho', autorUid: 'edi', area: 'pediatria', frente: 'f', verso: 'v', licenca: 'autoral', referencias: ['Ref'] };
const F1 = 'flashcards/f1';
const aprovarCartao = (token, uid, revisor) => gravarEm(token, F1, { status: 'revisada', revisor, revisorUid: uid }, ['status', 'revisor', 'revisorUid'], ['revisadaEm']);
const revisao = { intervalo: 1, facilidade: 2, repeticoes: 1, proximaEm: '2026-12-22' };
const revisar = (token, dados = revisao) => gravarEm(token, 'users/ana/revisoes/f1', dados, undefined, ['em']);
await conferir('aluno criar flashcard', false, gravarEm(ANA, F1, { ...cartao, autorUid: 'ana' }, undefined, ['criadaEm']));
await conferir('editor criar flashcard', true, gravarEm(EDITOR, F1, cartao, undefined, ['criadaEm']));
await conferir('aluno ler flashcard em rascunho', false, lerEm(ANA, F1));
await conferir('agendar flashcard em rascunho', false, revisar(ANA));
await conferir('enviar flashcard', true, gravarEm(EDITOR, F1, { status: 'em_revisao' }, ['status']));
await conferir('editor aprovar o próprio flashcard', false, aprovarCartao(EDITOR, 'edi', 'Edi'));
await conferir('revisor aprovar flashcard', true, aprovarCartao(REVISOR, 'rev', 'Dra. Teste'));
await conferir('aluno ler flashcard', true, lerEm(ANA, F1));
await conferir('agendar revisão', true, revisar(ANA));
await conferir('agenda de outro aluno', false, revisar(BIA));
await conferir('outro aluno ler a agenda', false, lerEm(BIA, 'users/ana/revisoes/f1'));
await conferir('intervalo de 9999 dias', false, revisar(ANA, { ...revisao, intervalo: 9999 }));

// Metas, dias e aceite dos Termos.
const aceitar = (dados, instante = ['aceite.em']) => gravarEm(ANA, 'users/ana', { aceite: dados }, ['aceite'], instante);
await conferir('salvar metas', true, gravar(ANA, 'ana', { metas: { questoesPorDia: 20, diasPorSemana: 5 } }, ['metas']));
await conferir('meta de 8 dias por semana', false, gravar(ANA, 'ana', { metas: { questoesPorDia: 20, diasPorSemana: 8 } }, ['metas']));
await conferir('aceitar os Termos', true, aceitar({ termos: '2026-12-20' }));
await conferir('aceite com data inventada', false, aceitar({ termos: '2026-12-20', em: horas(48) }, []));
await conferir('tarefa depois do aceite', true, gravar(ANA, 'ana', { tarefas: { z: tarefa } }, ['tarefas.z']));
const DIA = 'users/ana/dias/2026-12-20';
await conferir('gravar o dia', true, gravarEm(ANA, DIA, { questoes: 3, acertos: 2, segundos: 90 }));
await conferir('dia com valor negativo', false, gravarEm(ANA, DIA, { questoes: -1 }));
await conferir('dia de outro aluno', false, gravarEm(BIA, DIA, { questoes: 3 }));

// Assinatura.
await gravarEm('owner', 'assinaturas/ana', { status: 'ativa', plano: 'mensal', validaAte: horas(-24) });
await conferir('ler a própria assinatura', true, lerEm(ANA, 'assinaturas/ana'));
await conferir('ler assinatura de outro', false, lerEm(BIA, 'assinaturas/ana'));
await conferir('aluno criar assinatura', false, gravarEm(BIA, 'assinaturas/bia', { status: 'ativa' }));
await conferir('aluno estender assinatura', false, gravarEm(ANA, 'assinaturas/ana', { validaAte: horas(-9999) }, ['validaAte']));
await conferir('admin mudar assinatura pelo app', false, gravarEm(ADMIN, 'assinaturas/ana', { status: 'expirada' }, ['status']));
await conferir('aluno apagar assinatura', false, apagarEm(ANA, 'assinaturas/ana'));

// Isolamento por uid e retirada.
for (const [nome, caminho] of [['tentativa', T1], ['sessão', S1], ['favorito', 'users/ana/questoes/q1']]) {
  await conferir(`dono ler ${nome}`, true, lerEm(ANA, caminho));
  await conferir(`outro aluno ler ${nome}`, false, lerEm(BIA, caminho));
  await conferir(`admin ler ${nome}`, false, lerEm(ADMIN, caminho));
}
await conferir('outro aluno gravar tentativa', false, gravarEm(BIA, 'users/ana/tentativas/t3', tentativa, undefined, ['em']));
await conferir('admin apagar questão publicada', false, apagarEm(ADMIN, 'questoes/q1'));
await conferir('admin retirar questão', true, gravarEm(ADMIN, 'questoes/q1', { status: 'retirada' }, ['status']));
await conferir('abrir questão retirada pelo histórico', true, lerEm(ANA, 'questoes/q1'));
await conferir('responder questão retirada', false, gravarEm(ANA, 'users/ana/tentativas/t4', tentativa, undefined, ['em']));

// Registro de uso.
const ANA_EMAIL = login('ana', { email: 'ana@x.com', email_verified: true, auth_time: AGORA - 3600 });
const conta = (extra = {}) => ({ email: 'ana@x.com', isento: false, dia: '2026-12-20', acessos: 1, acessosHoje: 1, ...extra });
const registrar = (token, dados) => gravarEm(token, 'users/ana', { conta: dados }, ['conta'], ['conta.ultimoAcesso']);
await gravarEm('owner', 'users/ana', {}, ['conta', 'consultas']);
await conferir('registrar o primeiro acesso', true, registrar(ANA_EMAIL, conta()));
await conferir('segundo acesso no mesmo dia', true, registrar(ANA_EMAIL, conta({ acessos: 2, acessosHoje: 2 })));
await conferir('pular a contagem', false, registrar(ANA_EMAIL, conta({ acessos: 9, acessosHoje: 3 })));
await conferir('não zerar o dia', false, registrar(ANA_EMAIL, conta({ acessos: 3, acessosHoje: 1 })));
await conferir('novo dia volta a 1', true, registrar(ANA_EMAIL, conta({ acessos: 3, acessosHoje: 1, dia: '2026-12-21' })));
await conferir('aluno se declarar isento', false, registrar(ANA_EMAIL, conta({ acessos: 4, acessosHoje: 2, dia: '2026-12-21', isento: true })));
await conferir('e-mail de outra pessoa', false, registrar(ANA_EMAIL, conta({ acessos: 4, acessosHoje: 2, dia: '2026-12-21', email: 'outra@x.com' })));
await conferir('horário inventado', false, gravarEm(ANA_EMAIL, 'users/ana', { conta: { ...conta({ acessos: 4, acessosHoje: 2, dia: '2026-12-21' }), ultimoAcesso: horas(1) } }, ['conta']));
await conferir('registrar acesso de outro aluno', false, registrar(BIA, conta()));
const consulta = (dados) => gravarEm(ANA_EMAIL, 'users/ana', { consultas: dados }, ['consultas'], ['consultas.ultimaEm']);
await conferir('contar consulta', true, consulta({ dia: '2026-12-20', hoje: 1, total: 1 }));
await conferir('pular consultas', false, consulta({ dia: '2026-12-20', hoje: 5, total: 5 }));
await conferir('segunda consulta', true, consulta({ dia: '2026-12-20', hoje: 2, total: 2 }));
await conferir('aluno ler registro de outro', false, ler(BIA, 'ana'));
await conferir('admin buscar por e-mail', true, chamar(ADMIN, 'POST', `${BASE}:runQuery`, { structuredQuery: { from: [{ collectionId: 'users' }],
  where: { fieldFilter: { field: { fieldPath: 'conta.email' }, op: 'EQUAL', value: valor('ana@x.com') } } } }));
await conferir('aluno buscar por e-mail', false, chamar(ANA_EMAIL, 'POST', `${BASE}:runQuery`, { structuredQuery: { from: [{ collectionId: 'users' }],
  where: { fieldFilter: { field: { fieldPath: 'conta.email' }, op: 'EQUAL', value: valor('ana@x.com') } } } }));

// Liberação manual de acesso.
const L = 'liberacoes/ana';
const liberar = (token, dados, instante = ['inicio', 'em']) => gravarEm(token, L, { porUid: 'adm', ...dados }, undefined, instante);
const SEGUNDO = login('adm2', { email: 'jjoserobertorocharocha@gmail.com', email_verified: true });
await conferir('aluno liberar a si mesmo', false, liberar(ANA_EMAIL, { dias: 365, acrescimo: 365, porUid: 'ana' }));
await conferir('editor liberar', false, liberar(EDITOR, { dias: 30, acrescimo: 30, porUid: 'edi' }));
await conferir('admin liberar 7 dias', false, liberar(ADMIN, { dias: 7, acrescimo: 7 }));
await conferir('admin liberar +30', true, liberar(ADMIN, { dias: 30, acrescimo: 30 }));
await conferir('somar mantendo o início', true, gravarEm(ADMIN, L, { porUid: 'adm', dias: 395, acrescimo: 365 }, ['porUid', 'dias', 'acrescimo'], ['em']));
await conferir('somar errado', false, gravarEm(ADMIN, L, { porUid: 'adm', dias: 999, acrescimo: 30 }, ['porUid', 'dias', 'acrescimo'], ['em']));
await conferir('reiniciar o início com a liberação ativa', false, liberar(ADMIN, { dias: 30, acrescimo: 30 }));
await gravarEm('owner', L, { inicio: horas(24 * 40), dias: 30, acrescimo: 30, porUid: 'adm', em: horas(24 * 40) });
await conferir('vencida: somar no antigo', false, gravarEm(ADMIN, L, { porUid: 'adm', dias: 60, acrescimo: 30 }, ['porUid', 'dias', 'acrescimo'], ['em']));
await conferir('vencida: recomeçar agora', true, liberar(SEGUNDO, { dias: 30, acrescimo: 30, porUid: 'adm2' }));
await conferir('aluno ler a própria liberação', true, lerEm(ANA_EMAIL, L));
await conferir('outro aluno ler a liberação', false, lerEm(BIA, L));
await conferir('aluno listar liberações', false, listar(ANA_EMAIL, 'liberacoes'));
await conferir('aluno gravar assinatura pelo app', false, gravarEm(ANA_EMAIL, 'assinaturas/ana', { status: 'ativa' }));

// Última conversa com o Tutor.
const TUTOR = 'users/ana/estado/tutor';
const mensagens = (n) => Array.from({ length: n }, (_, i) => ({ role: i % 2 ? 'model' : 'user', text: `m${i}` }));
const conversar = (token, lista, caminho = TUTOR) => gravarEm(token, caminho, { mensagens: lista }, undefined, ['atualizadoEm']);
await conferir('salvar a conversa', true, conversar(ANA, mensagens(2)));
await conferir('salvar 10 mensagens', true, conversar(ANA, mensagens(10)));
await conferir('salvar 11 mensagens', false, conversar(ANA, mensagens(11)));
await conferir('mensagem com 8000 caracteres', true, conversar(ANA, [{ role: 'user', text: 'x'.repeat(8000) }]));
await conferir('mensagem com 8001 caracteres', false, conversar(ANA, [{ role: 'user', text: 'x'.repeat(8001) }]));
await conferir('última mensagem inválida', false, conversar(ANA, [...mensagens(9), { role: 'model', text: 1 }]));
await conferir('papel inventado', false, conversar(ANA, [{ role: 'system', text: 'oi' }]));
await conferir('campo a mais na mensagem', false, conversar(ANA, [{ role: 'user', text: 'oi', uid: 'bia' }]));
await conferir('campo a mais na conversa', false, gravarEm(ANA, TUTOR, { mensagens: mensagens(2), extra: 1 }, undefined, ['atualizadoEm']));
await conferir('conversa sem hora do servidor', false, gravarEm(ANA, TUTOR, { mensagens: mensagens(2), atualizadoEm: horas(1) }));
await conferir('outro documento em estado', false, conversar(ANA, mensagens(2), 'users/ana/estado/outro'));
await conferir('ler a própria conversa', true, lerEm(ANA, TUTOR));
await conferir('outro aluno ler a conversa', false, lerEm(BIA, TUTOR));
await conferir('outro aluno gravar a conversa', false, conversar(BIA, mensagens(2)));
await conferir('admin ler a conversa', false, lerEm(ADMIN, TUTOR));
await conferir('sem login ler a conversa', false, lerEm(null, TUTOR));

// Biblioteca de vídeos.
const VIDEO = { titulo: 'Sepse no adulto', area: 'clinica-medica', tipo: 'aula', youtubeId: 'abcDEF123_-', publicado: true };
const salvarVideo = (token, dados, caminho = 'biblioteca/v1') => gravarEm(token, caminho, dados, undefined, ['atualizadoEm']);
const publicados = (token) => chamar(token, 'POST', `${BASE}:runQuery`, { structuredQuery: { from: [{ collectionId: 'biblioteca' }],
  where: { fieldFilter: { field: { fieldPath: 'publicado' }, op: 'EQUAL', value: valor(true) } } } });
await conferir('admin cadastrar vídeo', true, salvarVideo(ADMIN, VIDEO));
await conferir('admin cadastrar vídeo com assunto', true, salvarVideo(ADMIN, { ...VIDEO, assunto: 'Choque séptico' }, 'biblioteca/v3'));
await conferir('admin cadastrar rascunho', true, salvarVideo(ADMIN, { ...VIDEO, publicado: false }, 'biblioteca/v2'));
await conferir('aluno ler vídeo publicado', true, lerEm(ANA, 'biblioteca/v1'));
await conferir('aluno ler rascunho', false, lerEm(ANA, 'biblioteca/v2'));
await conferir('admin ler rascunho', true, lerEm(ADMIN, 'biblioteca/v2'));
await conferir('sem login ler vídeo', false, lerEm(null, 'biblioteca/v1'));
await conferir('aluno listar publicados', true, publicados(ANA));
await conferir('aluno listar sem filtro', false, listar(ANA, 'biblioteca'));
await conferir('aluno cadastrar vídeo', false, salvarVideo(ANA, VIDEO, 'biblioteca/v9'));
await conferir('editor cadastrar vídeo', false, salvarVideo(EDITOR, VIDEO, 'biblioteca/v9'));
await conferir('id do YouTube inválido', false, salvarVideo(ADMIN, { ...VIDEO, youtubeId: 'curto' }, 'biblioteca/v9'));
await conferir('área inventada', false, salvarVideo(ADMIN, { ...VIDEO, area: 'dermatologia' }, 'biblioteca/v9'));
await conferir('tipo inventado', false, salvarVideo(ADMIN, { ...VIDEO, tipo: 'podcast' }, 'biblioteca/v9'));
await conferir('campo a mais no vídeo', false, salvarVideo(ADMIN, { ...VIDEO, url: 'https://exemplo.com' }, 'biblioteca/v9'));
await conferir('vídeo sem hora do servidor', false, gravarEm(ADMIN, 'biblioteca/v9', { ...VIDEO, atualizadoEm: horas(1) }));
await conferir('aluno excluir vídeo', false, apagarEm(ANA, 'biblioteca/v1'));
await conferir('admin excluir vídeo', true, apagarEm(ADMIN, 'biblioteca/v2'));

// Exclusão pelo próprio aluno.
const ANA_AGORA = login('ana', { auth_time: AGORA });
const DELA = ['users/ana/questoes/q1', T1, S1, 'users/ana/revisoes/f1', DIA, TUTOR, 'users/ana'];
for (const caminho of DELA) {
  await conferir(`excluir ${caminho} com login antigo`, false, apagarEm(ANA, caminho));
  await conferir(`outro aluno excluir ${caminho}`, false, apagarEm(login('bia', { auth_time: AGORA }), caminho));
  await conferir(`excluir ${caminho} com login recente`, true, apagarEm(ANA_AGORA, caminho));
}
await conferir('excluir assinatura com login recente', false, apagarEm(ANA_AGORA, 'assinaturas/ana'));

console.log(falhas ? `\n${falhas} falha(s)` : '\nTodas as regras passaram');
process.exitCode = falhas ? 1 : 0;
