// Registro de uso em users/{uid}: acessos (.conta) e perguntas ao Tutor (.consultas).
// Só contagens: o texto das perguntas não é salvo. Os limites seguem firestore.rules.

const SDK = 'https://www.gstatic.com/firebasejs/13.5.1'; // mesma versão de login.js

let registrado = ''; // uid cujo acesso já foi contado nesta página

async function abrirFirestore() {
  const [{ getApp }, { getAuth }, sdk] = await Promise.all([
    import(`${SDK}/firebase-app.js`),
    import(`${SDK}/firebase-auth.js`),
    import(`${SDK}/firebase-firestore.js`),
  ]);
  return { sdk, db: sdk.getFirestore(getApp()), auth: getAuth(getApp()) };
}

export function hoje() {
  const d = new Date();
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
}

// Só o admin consegue listar a equipe: a resposta das regras diz se a conta é isenta.
async function contaIsenta(sdk, db) {
  try {
    await sdk.getDocsFromServer(sdk.query(sdk.collection(db, 'equipe'), sdk.limit(1)));
    return true;
  } catch (erro) {
    if (erro.code === 'permission-denied') return false;
    throw erro;
  }
}

// Engrenagem do cabeçalho: só para quem as regras reconhecem como admin.
function mostrarEngrenagem(admin) {
  const engrenagem = document.getElementById('admin-engrenagem'); // não existe no index.html antigo
  if (engrenagem) engrenagem.hidden = !admin;
}

// Sair no cabeçalho. Entrar continua no botão da conta, que mostra "Entrar" sem login.
function mostrarSair(logado) {
  const botao = document.getElementById('topo-sair'); // não existe no index.html antigo
  if (!botao) return;
  botao.hidden = !logado;
  if (botao.dataset.pronto) return;
  botao.dataset.pronto = '1';
  botao.addEventListener('click', async () => {
    botao.disabled = true;
    try {
      const [{ getApp }, { getAuth, signOut }] = await Promise.all([
        import(`${SDK}/firebase-app.js`),
        import(`${SDK}/firebase-auth.js`),
      ]);
      await signOut(getAuth(getApp())); // login.js atualiza o cabeçalho pela mudança de conta
    } catch (erro) {
      console.error('Sair', erro);
      alert('Não foi possível sair. Tente de novo.');
    } finally {
      botao.disabled = false;
    }
  });
}

// Chamado por login.js a cada mudança de conta. Conta uma entrada por página aberta.
export async function registrarAcesso(user) {
  mostrarSair(Boolean(user));
  if (!user?.email) {
    registrado = '';
    mostrarEngrenagem(false);
    return;
  }
  if (registrado === user.uid) return;
  registrado = user.uid;
  try {
    const { sdk, db } = await abrirFirestore();
    const ref = sdk.doc(db, 'users', user.uid);
    const [doc, isento] = await Promise.all([sdk.getDocFromServer(ref), contaIsenta(sdk, db)]);
    mostrarEngrenagem(isento);
    const antes = doc.data()?.conta ?? {};
    const dia = hoje();
    await sdk.setDoc(ref, {
      conta: {
        email: user.email,
        isento,
        ultimoAcesso: sdk.serverTimestamp(),
        acessos: (antes.acessos ?? 0) + 1,
        dia,
        acessosHoje: antes.dia === dia ? antes.acessosHoje + 1 : 1,
      },
    }, { merge: true });
  } catch (erro) {
    if (registrado === user.uid) registrado = ''; // tenta de novo na próxima mudança de conta
    throw erro;
  }
}

// Chamado por chat.js depois de cada resposta do Tutor.
export async function contarConsulta() {
  const { sdk, db, auth } = await abrirFirestore();
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const ref = sdk.doc(db, 'users', uid);
  const antes = (await sdk.getDocFromServer(ref)).data()?.consultas ?? {};
  const dia = hoje();
  await sdk.setDoc(ref, {
    consultas: {
      dia,
      hoje: antes.dia === dia ? antes.hoje + 1 : 1,
      total: (antes.total ?? 0) + 1,
      ultimaEm: sdk.serverTimestamp(),
    },
  }, { merge: true });
}
