// Testa firestore.rules no emulador. Só fala com localhost, nunca com o Firestore real.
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
const ANA = login('ana');
const BIA = login('bia');
const ADMIN = login('adm', { email: 'anuncioclickvip@gmail.com', email_verified: true });
const ADMIN_FALSO = login('x', { email: 'anuncioclickvip@gmail.com', email_verified: false });

const valor = (v) => {
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'number') return { integerValue: String(v) };
  if (typeof v === 'boolean') return { booleanValue: v };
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

// Publicação de questões.
const questao = { area: 'pediatria', enunciado: '...', status: 'rascunho' };
const revisao = { status: 'revisada', revisor: 'Dra. Teste', licenca: 'autoral' };
const CAMPOS_REVISAO = ['status', 'revisor', 'licenca'];
await conferir('aluno criar questão', false, gravarEm(ANA, 'questoes/q1', questao));
await conferir('admin criar rascunho', true, gravarEm(ADMIN, 'questoes/q1', questao));
await conferir('admin criar questão já revisada', false, gravarEm(ADMIN, 'questoes/q9', { ...questao, ...revisao }, undefined, ['revisadaEm']));
await conferir('admin gravar gabarito do rascunho', true, gravarEm(ADMIN, 'gabaritos/q1', { correta: 'B' }));
await conferir('aluno ler rascunho', false, lerEm(ANA, 'questoes/q1'));
await conferir('publicar sem revisor', false, gravarEm(ADMIN, 'questoes/q1', { status: 'revisada', licenca: 'autoral' }, ['status', 'licenca'], ['revisadaEm']));
await conferir('publicar com revisor, licença e data', true, gravarEm(ADMIN, 'questoes/q1', revisao, CAMPOS_REVISAO, ['revisadaEm']));
await conferir('mudar questão publicada', false, gravarEm(ADMIN, 'questoes/q1', { enunciado: 'outro' }, ['enunciado']));
await conferir('mudar gabarito publicado', false, gravarEm(ADMIN, 'gabaritos/q1', { correta: 'C' }));
await conferir('aluno ler questão revisada', true, lerEm(ANA, 'questoes/q1'));
await conferir('sem login ler questão', false, lerEm(null, 'questoes/q1'));
await conferir('aluno listar revisadas', true, listar(ANA, 'questoes', 'revisada'));
await conferir('aluno listar sem filtrar', false, listar(ANA, 'questoes'));

// Treino.
const T1 = 'users/ana/tentativas/t1';
const tentativa = { questaoId: 'q1', resposta: 'B', segundos: 40 };
await conferir('ler gabarito antes de responder', false, lerEm(ANA, 'gabaritos/q1'));
await conferir('favoritar sem responder', true, gravarEm(ANA, 'users/ana/questoes/q1', { favorita: true }, ['favorita']));
await conferir('favorita não libera gabarito', false, lerEm(ANA, 'gabaritos/q1'));
await conferir('gravar tentativa', true, gravarEm(ANA, T1, tentativa, undefined, ['em']));
await conferir('tentativa com alternativa E', false, gravarEm(ANA, 'users/ana/tentativas/t2', { ...tentativa, resposta: 'E' }, undefined, ['em']));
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
const sessao = { simuladoId: 's1', n: 1, tipo: 'simulado', versao: 1, respostas: {}, tempos: {}, estado: 'andamento' };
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

console.log(falhas ? `\n${falhas} falha(s)` : '\nTodas as regras passaram');
process.exitCode = falhas ? 1 : 0;
