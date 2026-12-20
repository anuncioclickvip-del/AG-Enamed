// Login com Google (Firebase Auth), sempre por popup.

const SDK = 'https://www.gstatic.com/firebasejs/13.5.1';
const LIMITE_MS = 12000;

// Identificação pública do app Web. Não é segredo: quem protege os dados são as regras do Firestore.
const firebaseConfig = {
  apiKey: 'AIzaSyB6ZcREs5Sx26wQteyDB-fmgUBhjGfHIXY',
  authDomain: 'ag-enamed.firebaseapp.com',
  projectId: 'ag-enamed',
  storageBucket: 'ag-enamed.firebasestorage.app',
  messagingSenderId: '946901353409',
  appId: '1:946901353409:web:b0799bfe6c700e8b5aa540',
};

const ERROS = {
  'limite': 'O login demorou demais para carregar. Verifique sua internet e tente de novo.',
  'auth/popup-blocked': 'O navegador bloqueou a janela do Google. Toque em Entrar novamente ou permita popups para este site.',
  'auth/popup-closed-by-user': 'A janela do Google foi fechada antes de concluir. Toque em Entrar para tentar de novo.',
  'auth/network-request-failed': 'Sem conexão com o Google. Verifique sua internet e tente de novo.',
  'auth/operation-not-supported-in-this-environment': 'Este navegador não permite o login do Google. Abra o site no Chrome ou no Safari.',
  'auth/web-storage-unsupported': 'O navegador está bloqueando o armazenamento. Permita cookies para este site e tente de novo.',
  'auth/user-disabled': 'Esta conta foi desativada. Fale com o suporte.',
};

const $ = (id) => document.getElementById(id);
const modal = $('login');
const entrar = $('login-entrar');
const sair = $('login-sair');
const aviso = $('login-status');

let tentativa = 0; // identifica a tentativa atual; as antigas são ignoradas
let firebase = null;

// Carrega antes do clique: o popup só é permitido logo após o toque do usuário.
function carregar() {
  firebase ??= Promise.all([import(`${SDK}/firebase-app.js`), import(`${SDK}/firebase-auth.js`)])
    .then(([{ initializeApp }, sdk]) => {
      const auth = sdk.getAuth(initializeApp(firebaseConfig));
      auth.languageCode = 'pt-BR';
      sdk.onAuthStateChanged(auth, mostrarConta);
      return { auth, sdk };
    })
    .catch((erro) => {
      firebase = null;
      throw erro;
    });
  return firebase;
}

function mostrarConta(user) {
  const nome = user?.displayName || user?.email || '';
  $('conta-nome').textContent = user ? nome.split(' ')[0] : 'Entrar';
  $('conta').setAttribute('aria-label', user ? `Conta de ${nome}` : 'Entrar');
  mostrarEmail(user?.email ?? '');
  import('./conta.js').then(({ registrarAcesso }) => registrarAcesso(user)).catch((erro) => console.error('Acesso', erro));
  $('login-titulo').textContent = user ? 'Sua conta' : 'Entrar no AG-Enamed';
  $('login-conta').textContent = user ? [user.displayName, user.email].filter(Boolean).join(' · ') : '';
  $('login-conta').hidden = !user;
  $('login-nota').hidden = Boolean(user);
  entrar.hidden = Boolean(user);
  sair.hidden = !user;
  if (user) {
    tentativa++;
    esperar(false);
    modal.close();
  }
}

function mostrarEmail(email) {
  const linha = $('conta-email');
  if (!linha) return; // index.html antigo, ainda em cache
  linha.textContent = email;
  linha.title = email; // e-mail longo aparece cortado
  linha.hidden = !email;
}

function esperar(ativo, texto = '') {
  entrar.disabled = ativo;
  entrar.classList.toggle('esperando', ativo);
  entrar.textContent = ativo ? 'Aguarde…' : 'Entrar';
  aviso.textContent = texto;
}

export function abrirLogin(texto = '') {
  aviso.textContent = texto;
  if (!modal.open) modal.showModal();
  carregar().catch(() => {}); // a falha é mostrada quando a pessoa clicar em Entrar
}

// Comprovante de login enviado ao Worker, ou null se ninguém entrou.
export function obterToken() {
  const ler = async () => {
    const { auth } = await carregar();
    await auth.authStateReady();
    return auth.currentUser ? auth.currentUser.getIdToken() : null;
  };
  let relogio;
  const limite = new Promise((_, falhar) => {
    relogio = setTimeout(() => falhar(new Error('Tempo esgotado ao conferir o login')), LIMITE_MS);
  });
  return Promise.race([ler(), limite]).finally(() => clearTimeout(relogio));
}

$('conta').addEventListener('click', () => abrirLogin());
$('login-fechar').addEventListener('click', () => modal.close());
modal.addEventListener('close', () => {
  tentativa++;
  esperar(false);
});

entrar.addEventListener('click', async () => {
  const atual = ++tentativa;
  esperar(true, 'Abrindo o login do Google…');
  let janelaAberta = false;

  // Nunca trava: depois do limite o botão volta. Se a janela do Google ainda estiver aberta, ela continua valendo.
  const relogio = setTimeout(() => {
    if (atual !== tentativa) return;
    if (!janelaAberta) tentativa++;
    esperar(false, janelaAberta
      ? 'Ainda aguardando o Google. Conclua na janela aberta ou toque em Entrar para abrir outra.'
      : ERROS.limite);
  }, LIMITE_MS);

  try {
    const { auth, sdk } = await carregar();
    if (atual !== tentativa) return;
    janelaAberta = true;
    const google = new sdk.GoogleAuthProvider();
    google.setCustomParameters({ prompt: 'select_account' });
    await sdk.signInWithPopup(auth, google); // o sucesso chega por onAuthStateChanged
  } catch (erro) {
    if (atual !== tentativa) return;
    console.error('Login', erro);
    esperar(false, ERROS[erro.code] ?? (janelaAberta
      ? 'Não foi possível entrar. Tente de novo em instantes.'
      : 'Não foi possível carregar o login. Verifique sua internet e recarregue a página.'));
  } finally {
    clearTimeout(relogio);
  }
});

sair.addEventListener('click', async () => {
  sair.disabled = true;
  try {
    const { auth, sdk } = await carregar();
    await sdk.signOut(auth);
    modal.close();
  } catch (erro) {
    console.error('Sair', erro);
    aviso.textContent = 'Não foi possível sair. Tente de novo.';
  } finally {
    sair.disabled = false;
  }
});

carregar().catch(() => {}); // restaura a sessão salva
