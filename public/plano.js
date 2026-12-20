// Plano do dia na conta do aluno: users/{uid}.tarefas = { [id]: tarefa }.
// Cada alteração grava só as tarefas que mudaram, para um aparelho não apagar o que outro salvou.

import { obterToken } from './login.js?v=2';

const SDK = 'https://www.gstatic.com/firebasejs/13.5.1'; // mesma versão de login.js

// aoReceber(lista, salvar, semConexao): tarefas da conta, na entrada e a cada mudança.
// aoSair(): ninguém conectado, ou conta inacessível. aoFalhar(): uma gravação foi recusada.
export async function conectarConta({ aoReceber, aoSair, aoFalhar }) {
  await obterToken().catch(() => {}); // garante que login.js já iniciou o Firebase
  const [{ getApp }, { getAuth, onAuthStateChanged }, sdk] = await Promise.all([
    import(`${SDK}/firebase-app.js`),
    import(`${SDK}/firebase-auth.js`),
    import(`${SDK}/firebase-firestore.js`),
  ]);
  const db = sdk.getFirestore(getApp());
  let encerrar = () => {};

  onAuthStateChanged(getAuth(getApp()), (user) => {
    encerrar();
    encerrar = () => {};
    aoSair();
    if (!user) return;

    const ref = sdk.doc(db, 'users', user.uid);
    let gravadas = {};
    let pronta = false;

    const salvar = (lista) => {
      const atuais = Object.fromEntries(lista.map((t) => [t.id, t]));
      const mudancas = {};
      for (const [id, t] of Object.entries(atuais)) {
        if (JSON.stringify(t) !== JSON.stringify(gravadas[id])) mudancas[id] = { ...t };
      }
      for (const id of Object.keys(gravadas)) {
        if (!atuais[id]) mudancas[id] = sdk.deleteField();
      }
      if (!Object.keys(mudancas).length) return Promise.resolve(true);
      gravadas = structuredClone(atuais);
      return sdk.setDoc(ref, { tarefas: mudancas }, { merge: true }).then(() => true, (erro) => {
        console.error('Plano', erro);
        aoFalhar();
        return false;
      });
    };

    encerrar = sdk.onSnapshot(ref, { includeMetadataChanges: true }, (doc) => {
      // Antes da primeira resposta do servidor, "vazio" pode ser só falta de conexão.
      if (!pronta && doc.metadata.fromCache) return;
      pronta = true;
      const lista = aoReceber(Object.values(doc.data()?.tarefas ?? {}), salvar, doc.metadata.fromCache);
      gravadas = structuredClone(Object.fromEntries(lista.map((t) => [t.id, t])));
    }, (erro) => {
      console.error('Plano', erro);
      aoSair();
    });
  });
}
