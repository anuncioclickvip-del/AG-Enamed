// Cadastro e perfil acadêmico: users/{uid}.perfil. Os limites seguem firestore.rules.

import { abrirLogin, obterToken } from './login.js?v=2';

const SDK = 'https://www.gstatic.com/firebasejs/13.5.1'; // mesma versão de login.js
const ESPERA_MS = 12000;

const $ = (id) => document.getElementById(id);
const form = $('perfil-form');
const campo = {
  nome: $('perfil-nome'),
  instituicao: $('perfil-instituicao'),
  periodo: $('perfil-periodo'),
  anoConclusao: $('perfil-conclusao'),
  objetivo: $('perfil-objetivo'),
  horasSemana: $('perfil-horas'),
  fezEnamed: $('perfil-enamed'),
};
const TEXTOS = ['nome', 'instituicao', 'objetivo'];
const NUMEROS = ['periodo', 'anoConclusao', 'horasSemana'];

function mostrar({ texto = '', formulario = false, entrar = false }) {
  $('perfil-status').textContent = texto;
  form.hidden = !formulario;
  $('perfil-entrar').hidden = !entrar;
}

function preencher(perfil) {
  form.reset();
  for (const nome of [...TEXTOS, ...NUMEROS]) campo[nome].value = perfil[nome] ?? '';
  campo.fezEnamed.value = perfil.fezEnamed ? 'sim' : 'nao';
}

function ler() {
  const perfil = { fezEnamed: campo.fezEnamed.value === 'sim' };
  for (const nome of TEXTOS) perfil[nome] = campo[nome].value.trim();
  for (const nome of NUMEROS) perfil[nome] = Number(campo[nome].value);
  return perfil;
}

async function iniciar() {
  await obterToken().catch(() => {}); // garante que login.js já iniciou o Firebase
  const [{ getApp }, { getAuth, onAuthStateChanged }, sdk] = await Promise.all([
    import(`${SDK}/firebase-app.js`),
    import(`${SDK}/firebase-auth.js`),
    import(`${SDK}/firebase-firestore.js`),
  ]);
  const auth = getAuth(getApp());
  const db = sdk.getFirestore(getApp());
  const daConta = (uid) => auth.currentUser?.uid === uid; // a pessoa pode trocar de conta durante a espera

  onAuthStateChanged(auth, async (user) => {
    form.reset(); // nunca deixa na tela os dados da conta anterior
    if (!user) {
      mostrar({ texto: 'Entre com sua conta Google para preencher o seu perfil.', entrar: true });
      return;
    }
    mostrar({ texto: 'Carregando o seu perfil…' });
    try {
      const perfil = (await sdk.getDoc(sdk.doc(db, 'users', user.uid))).data()?.perfil;
      if (!daConta(user.uid)) return;
      preencher(perfil ?? { nome: user.displayName });
      mostrar({
        texto: perfil ? '' : 'Você ainda não salvou o seu perfil.',
        formulario: true,
      });
    } catch (erro) {
      console.error('Perfil', erro);
      if (daConta(user.uid)) {
        mostrar({ texto: 'Não foi possível carregar o seu perfil. Verifique sua internet e recarregue a página.' });
      }
    }
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    const perfil = ler();
    const vazio = TEXTOS.find((nome) => !perfil[nome]); // só espaços passa pelo `required`
    if (vazio) {
      $('perfil-status').textContent = 'Preencha todos os campos do perfil.';
      campo[vazio].focus();
      return;
    }

    const botao = form.querySelector('button');
    const avisar = (texto) => { if (daConta(uid)) $('perfil-status').textContent = texto; };
    botao.disabled = true;
    avisar('Salvando…');
    // Sem internet, a gravação fica esperando em vez de falhar.
    const relogio = setTimeout(() => {
      avisar('Sem conexão: mantenha a página aberta para salvar o seu perfil.');
      botao.disabled = false;
    }, ESPERA_MS);
    try {
      await sdk.setDoc(sdk.doc(db, 'users', uid), {
        perfil: { ...perfil, atualizadoEm: sdk.serverTimestamp() },
      }, { merge: true });
      avisar('Perfil salvo na sua conta.');
    } catch (erro) {
      console.error('Perfil', erro);
      avisar('Não foi possível salvar o seu perfil. Tente de novo.');
    } finally {
      clearTimeout(relogio);
      botao.disabled = false;
    }
  });
}

// O index.html antigo, ainda em cache, não tem esta tela.
if (form) {
  $('perfil-entrar').addEventListener('click', () => abrirLogin());
  iniciar().catch((erro) => {
    console.error('Perfil', erro);
    mostrar({ texto: 'Não foi possível carregar o seu perfil. Verifique sua internet e recarregue a página.' });
  });
}
