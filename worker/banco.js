// Banco de questões gerado por IA (Etapa 1). O Worker grava em questoes/{id} e gabaritos/{id}
// com status em_revisao: só uma pessoa da equipe publica, pela Área editorial. Nada aqui publica.
// Grava com uma service account própria (segredo FIREBASE_SA_JSON), que não passa pelas
// firestore.rules: por isso este arquivo só escreve em questoes, gabaritos e banco_meta.

const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/models';
const FIRESTORE = 'https://firestore.googleapis.com/v1';
const DOCS = 'projects/ag-enamed/databases/(default)/documents';
const TIMEOUT_MS = 90000;

// Limites de custo por execução.
const POR_AREA = 2; // questões pedidas por área
const MAX_CHAMADAS = 15; // chamadas ao Gemini: 5 com busca + 10 às cegas
const MAX_TEMAS = 30; // temas recentes guardados por área
const INTERVALO_MANUAL_MS = 60 * 60 * 1000; // rota manual: 1 hora entre gerações da mesma área

// Mesmas chaves de public/matriz.js (o Worker não importa public/). O teste confere.
// Saúde Mental fica fora da geração automática por enquanto.
export const AREAS_DO_BANCO = {
  'clinica-medica': 'Clínica Médica',
  'pediatria': 'Pediatria',
  'ginecologia-obstetricia': 'Ginecologia e Obstetrícia',
  'cirurgia-geral': 'Cirurgia Geral',
  'medicina-familia-comunidade': 'Medicina da Família e Comunidade',
  'saude-coletiva': 'Saúde Coletiva',
};
export const COMPETENCIAS = ['equidade', 'diagnostico', 'exames', 'terapeutica', 'urgencias', 'intervencao-coletiva',
  'educacao-promocao', 'politicas-sus', 'registro', 'etica', 'evidencias', 'tecnologias'];
export const CONTEXTOS = ['atencao-primaria', 'urgencia-emergencia', 'materno-infantil', 'psicossocial',
  'doencas-cronicas', 'reabilitacao'];
export const DIFICULDADES = ['facil', 'media', 'dificil'];

const LETRAS = ['A', 'B', 'C', 'D'];
const CHAVES = ['assunto', 'subtema', 'dificuldade', 'competencia', 'contexto', 'enunciado', 'alternativas',
  'correta', 'explicacoes', 'fonte'];

// 5 grandes áreas, 20% cada. A quinta alterna MFC e Saúde Coletiva, um dia cada.
export function areasDoDia(agora = Date.now()) {
  const quinta = Math.floor(agora / 86400000) % 2 ? 'saude-coletiva' : 'medicina-familia-comunidade';
  return ['clinica-medica', 'pediatria', 'ginecologia-obstetricia', 'cirurgia-geral', quinta];
}

const PROMPT_GERADOR = `Você é professor de Medicina e elabora questões inéditas no padrão da prova teórica do ENAMED (Inep), com base nas diretrizes brasileiras vigentes. Use a busca na web para confirmar condutas, critérios diagnósticos e doses na fonte oficial (Ministério da Saúde, PCDT, CONITEC, SBC, SBP, FEBRASGO, CBC, SBPT, AMIB e outras sociedades brasileiras).

Regras de cada questão:
- Enunciado em caso clínico completo e fictício: idade, sexo, queixa e tempo de evolução, antecedentes relevantes, exame físico e, quando couber, exames complementares. Nada de pergunta de decoreba solta. Termine com uma pergunta objetiva, terminada em "?".
- Exatamente 4 alternativas (A, B, C, D), plausíveis, no mesmo formato e com tamanho parecido, e uma única correta. Não use "todas as anteriores" nem "nenhuma das anteriores". Varie a letra da correta entre as questões.
- Explicação de cada alternativa: a da correta começa com "Correta." e as outras três com "Incorreta.", cada uma com pelo menos duas frases explicando o porquê e citando a diretriz.
- Fonte: órgão ou sociedade, documento e ano (ex.: "Ministério da Saúde, PCDT de ..., 2024"). Nunca invente documento, ano, dose ou critério: se não confirmar na busca, troque de tema.
- Sem nomes de pessoas reais, marcas comerciais ou dados identificáveis.

Responda só com um objeto JSON, sem texto antes ou depois, neste formato:
{"questoes":[{"assunto":"tema principal","subtema":"recorte do tema","dificuldade":"facil|media|dificil","competencia":"chave","contexto":"chave","enunciado":"...","alternativas":{"A":"...","B":"...","C":"...","D":"..."},"correta":"A|B|C|D","explicacoes":{"A":"...","B":"...","C":"...","D":"..."},"fonte":"..."}]}`;

const PROMPT_RESOLVER = 'Você é estudante de Medicina fazendo a prova do ENAMED. Leia a questão e responda só com a letra da alternativa correta (A, B, C ou D), sem explicação.';

function pedido(area, temas) {
  return `Elabore ${POR_AREA} questões de ${AREAS_DO_BANCO[area]}, com temas diferentes entre si e dificuldades variadas.
"competencia" deve ser uma destas chaves: ${COMPETENCIAS.join(', ')}.
"contexto" deve ser uma destas chaves: ${CONTEXTOS.join(', ')}.
Não repita estes temas recentes: ${temas.length ? temas.join('; ') : 'nenhum'}.`;
}

/* Validação: sem rede, para poder testar. Devolve o motivo do descarte, ou null se passou. */

export const normalizar = (texto) => String(texto).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/\s+/g, ' ').trim();

const texto = (t, min, max) => typeof t === 'string' && t.trim().length >= min && t.length <= max;
const porLetra = (m, min, max) => m && typeof m === 'object' && !Array.isArray(m)
  && Object.keys(m).length === 4 && LETRAS.every((l) => texto(m[l], min, max));

const IDADE = /\b\d{1,3}\s*(anos?|mes(es)?|m[eê]s|dias?|semanas?|horas?)\b/i;
const SEXO = /(masculino|feminino|homem|mulher|menino|menina|gestante|pu[eé]rpera|primigesta|secundigesta|mult[ií]para|nul[ií]para|prim[ií]para|lactente|rec[eé]m-nascid[oa])/i;
const GENERICA = /\b(todas|nenhuma) (as|das) (alternativas )?(anteriores|acima)\b/i;

// fontes: links https:// do groundingMetadata da busca.
export function validarQuestao(q, fontes) {
  if (!q || typeof q !== 'object' || Array.isArray(q)) return 'formato';
  const chaves = Object.keys(q);
  if (chaves.length !== CHAVES.length || !CHAVES.every((c) => chaves.includes(c))) return 'chaves';
  if (!texto(q.assunto, 3, 160) || !texto(q.subtema, 3, 160)) return 'assunto';
  if (!DIFICULDADES.includes(q.dificuldade)) return 'dificuldade';
  if (!COMPETENCIAS.includes(q.competencia)) return 'competencia';
  if (!CONTEXTOS.includes(q.contexto)) return 'contexto';
  if (!texto(q.enunciado, 300, 3000)) return 'enunciado-tamanho';
  if (!IDADE.test(q.enunciado)) return 'enunciado-sem-idade';
  if (!SEXO.test(q.enunciado)) return 'enunciado-sem-sexo';
  if (!q.enunciado.trim().endsWith('?')) return 'enunciado-sem-pergunta';
  if (!porLetra(q.alternativas, 1, 500)) return 'alternativas';
  if (new Set(LETRAS.map((l) => normalizar(q.alternativas[l]))).size !== 4) return 'alternativas-repetidas';
  if (LETRAS.some((l) => GENERICA.test(q.alternativas[l]))) return 'alternativas-genericas';
  if (!LETRAS.includes(q.correta)) return 'correta';
  if (!porLetra(q.explicacoes, 80, 5000)) return 'explicacoes';
  // Exatamente uma correta: a do gabarito.
  const coerente = LETRAS.every((l) => q.explicacoes[l].trim().startsWith(l === q.correta ? 'Correta.' : 'Incorreta.'));
  if (!coerente) return 'explicacoes-incoerentes';
  if (!texto(q.fonte, 10, 300) || !/\b(19|20)\d{2}\b/.test(q.fonte)) return 'fonte';
  if (!Array.isArray(fontes) || !fontes.some((u) => typeof u === 'string' && u.startsWith('https://'))) return 'sem-link-oficial';
  return null;
}

// Texto do Gemini → objeto. Aceita o JSON cercado por ```json.
export function extrairJson(resposta) {
  const inicio = resposta.indexOf('{');
  const fim = resposta.lastIndexOf('}');
  if (inicio < 0 || fim < inicio) throw new Error('sem JSON');
  return JSON.parse(resposta.slice(inicio, fim + 1));
}

/* Gemini */

const falha = (motivo) => Object.assign(new Error(motivo), { motivo });

function chamarGemini(env, modelo, payload) {
  return fetch(`${GEMINI_URL}/${modelo}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

// Com busca na web obrigatória: sem busca, a área é pulada (não usa o modelo reserva).
async function gerar(env, modelo, area, temas) {
  const resposta = await chamarGemini(env, modelo, {
    systemInstruction: { parts: [{ text: PROMPT_GERADOR }] },
    contents: [{ role: 'user', parts: [{ text: pedido(area, temas) }] }],
    tools: [{ google_search: {} }],
  });
  if (!resposta.ok) {
    await resposta.body?.cancel();
    throw falha(`gemini-${resposta.status}`);
  }
  const candidato = (await resposta.json()).candidates?.[0];
  const conteudo = (candidato?.content?.parts ?? []).map((p) => p.text ?? '').join('');
  // Só links https:// reais da busca; nenhum link escrito pelo modelo é usado.
  const fontes = [...new Set((candidato?.groundingMetadata?.groundingChunks ?? [])
    .map((c) => c?.web?.uri).filter((u) => typeof u === 'string' && u.startsWith('https://')))];
  if (!fontes.length) throw falha('sem-busca');
  let dados;
  try {
    dados = extrairJson(conteudo);
  } catch {
    throw falha('json-invalido');
  }
  if (!Array.isArray(dados?.questoes)) throw falha('json-invalido');
  return { questoes: dados.questoes, fontes };
}

// Outro modelo, sem busca, só com enunciado e alternativas. Devolve a letra ou null.
async function resolverAsCegas(env, modelo, q) {
  const resposta = await chamarGemini(env, modelo, {
    systemInstruction: { parts: [{ text: PROMPT_RESOLVER }] },
    contents: [{ role: 'user', parts: [{ text: `${q.enunciado}\n\n${LETRAS.map((l) => `${l}) ${q.alternativas[l]}`).join('\n')}` }] }],
  });
  if (!resposta.ok) {
    await resposta.body?.cancel();
    return null;
  }
  const candidato = (await resposta.json()).candidates?.[0];
  const conteudo = (candidato?.content?.parts ?? []).map((p) => p.text ?? '').join('');
  return /^[\s*("'`]*([ABCD])\b/i.exec(conteudo)?.[1]?.toUpperCase() ?? null;
}

/* Firestore pela API REST, com a service account */

const base64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const erroPublico = (mensagem, status) => Object.assign(new Error(mensagem), { publico: mensagem, status });

let tokenSA = null; // { token, expiraEm }, reaproveitado enquanto a instância vive

async function tokenServiceAccount(env) {
  if (tokenSA && tokenSA.expiraEm > Date.now() + 60000) return tokenSA.token;
  let conta;
  try {
    conta = JSON.parse(env.FIREBASE_SA_JSON ?? '');
  } catch {
    conta = null;
  }
  if (typeof conta?.client_email !== 'string' || typeof conta?.private_key !== 'string') {
    throw erroPublico('A gravação do banco de questões ainda não foi configurada.', 500);
  }
  const agora = Math.floor(Date.now() / 1000);
  const parte = (o) => base64url(new TextEncoder().encode(JSON.stringify(o)));
  const corpo = `${parte({ alg: 'RS256', typ: 'JWT' })}.${parte({
    iss: conta.client_email,
    scope: 'https://www.googleapis.com/auth/datastore',
    aud: 'https://oauth2.googleapis.com/token',
    iat: agora,
    exp: agora + 3600,
  })}`;
  const der = Uint8Array.from(atob(conta.private_key.replace(/-----[^-]+-----|\s/g, '')), (c) => c.charCodeAt(0));
  const chave = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const assinatura = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', chave, new TextEncoder().encode(corpo)));
  const resposta = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${corpo}.${base64url(assinatura)}` }),
    signal: AbortSignal.timeout(15000),
  });
  if (!resposta.ok) {
    await resposta.body?.cancel();
    throw new Error(`OAuth ${resposta.status}`);
  }
  const { access_token: token, expires_in: segundos } = await resposta.json();
  tokenSA = { token, expiraEm: Date.now() + Number(segundos) * 1000 };
  return token;
}

function valor(v) {
  if (typeof v === 'string') return { stringValue: v };
  if (Number.isInteger(v)) return { integerValue: String(v) };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(valor) } };
  return { mapValue: { fields: campos(v) } };
}
const campos = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, valor(v)]));

function lerValor(v) {
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('booleanValue' in v) return v.booleanValue;
  if ('arrayValue' in v) return (v.arrayValue.values ?? []).map(lerValor);
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields ?? {}).map(([k, x]) => [k, lerValor(x)]));
  return null;
}

async function firestore(env, metodo, caminho, corpo) {
  return fetch(`${FIRESTORE}/${caminho}`, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await tokenServiceAccount(env)}` },
    body: corpo && JSON.stringify(corpo),
    signal: AbortSignal.timeout(15000),
  });
}

// banco_meta/estado: { areas: { [area]: { temas: [texto], ultimaEm: ms } } }. O app não lê nem grava.
async function lerMeta(env) {
  const resposta = await firestore(env, 'GET', `${DOCS}/banco_meta/estado`);
  if (resposta.status === 404) return {};
  if (!resposta.ok) {
    await resposta.body?.cancel();
    throw new Error(`Firestore meta ${resposta.status}`);
  }
  const { fields = {} } = await resposta.json();
  return fields.areas ? lerValor(fields.areas) : {};
}

async function gravarMeta(env, meta) {
  const resposta = await firestore(env, 'POST', `${DOCS}:commit`, {
    writes: [{ update: { name: `${DOCS}/banco_meta/estado`, fields: { areas: valor(meta) } } }],
  });
  if (!resposta.ok) {
    await resposta.body?.cancel();
    throw new Error(`Firestore meta ${resposta.status}`);
  }
}

export async function hashEnunciado(enunciado) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(normalizar(enunciado))));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 24);
}

// Questão e gabarito juntos (tudo ou nada). exists: false recusa enunciado repetido.
// Devolve false se já existia.
async function gravarQuestao(env, area, q, fontes, geradaPor) {
  const id = `ia-${await hashEnunciado(q.enunciado)}`;
  const hoje = new Date().toISOString().slice(0, 10);
  const questao = {
    status: 'em_revisao',
    matriz: 'inep-478-2025',
    area,
    competencia: q.competencia,
    contexto: q.contexto,
    assunto: q.assunto.trim(),
    subtema: q.subtema.trim(),
    dificuldade: q.dificuldade,
    enunciado: q.enunciado.trim(),
    alternativas: Object.fromEntries(LETRAS.map((l) => [l, q.alternativas[l].trim()])),
    origem: `Gerada por IA (Gemini) com busca na web em ${hoje}. Revisar antes de aprovar.`,
    licenca: 'Conteúdo original do AG-Enamed, gerado por IA e revisado pela equipe antes da publicação.',
    autorUid: 'gerador-ia',
    geradaPor,
    versaoSchema: 1,
  };
  const gabarito = {
    correta: q.correta,
    explicacoes: Object.fromEntries(LETRAS.map((l) => [l, q.explicacoes[l].trim()])),
    referencias: [q.fonte.trim(), ...fontes.slice(0, 5)],
  };
  const resposta = await firestore(env, 'POST', `${DOCS}:commit`, {
    writes: [
      {
        update: { name: `${DOCS}/questoes/${id}`, fields: campos(questao) },
        currentDocument: { exists: false },
        updateTransforms: [{ fieldPath: 'criadaEm', setToServerValue: 'REQUEST_TIME' }],
      },
      { update: { name: `${DOCS}/gabaritos/${id}`, fields: campos(gabarito) }, currentDocument: { exists: false } },
    ],
  });
  if (resposta.ok) return true;
  const erro = await resposta.text();
  if (resposta.status === 409 || /ALREADY_EXISTS|FAILED_PRECONDITION/.test(erro)) return false;
  throw new Error(`Firestore ${resposta.status}`);
}

/* Lote */

// areas: chaves de AREAS_DO_BANCO; sem areas, as 5 grandes áreas do dia (cron).
// modelo: o do Tutor, com busca; reserva: o modelo sem busca, usado para resolver às cegas.
// Devolve { geradas, descartadas: [{ area, motivo }] }. O log não leva o texto das questões.
export async function gerarLote(env, { areas = areasDoDia(), geradaPor, modelo, reserva }) {
  const meta = await lerMeta(env); // também confere a service account antes de gastar o Gemini
  const resultado = { geradas: 0, descartadas: [] };
  const descartar = (area, motivo) => resultado.descartadas.push({ area, motivo });
  let chamadas = 0;

  for (const area of areas) {
    const estado = { temas: [], ultimaEm: 0, ...meta[area] };
    if (geradaPor === 'admin' && Date.now() - estado.ultimaEm < INTERVALO_MANUAL_MS) {
      throw erroPublico('Esta área foi gerada há menos de 1 hora. Tente mais tarde.', 429);
    }
    if (chamadas + 1 + POR_AREA > MAX_CHAMADAS) break;
    chamadas++;

    let gerado;
    try {
      gerado = await gerar(env, modelo, area, estado.temas);
    } catch (erro) {
      descartar(area, erro.motivo ?? (erro.name === 'TimeoutError' ? 'gemini-tempo' : 'gemini-falhou'));
      continue;
    }
    estado.ultimaEm = Date.now(); // só conta quando o Gemini respondeu
    meta[area] = estado;
    for (const q of gerado.questoes.slice(0, POR_AREA)) {
      const motivo = validarQuestao(q, gerado.fontes);
      if (motivo) {
        descartar(area, motivo);
        continue;
      }
      chamadas++;
      const letra = await resolverAsCegas(env, reserva, q).catch(() => null);
      if (letra !== q.correta) {
        descartar(area, letra ? 'cegas-divergente' : 'cegas-indisponivel');
        continue;
      }
      let gravou;
      try {
        gravou = await gravarQuestao(env, area, q, gerado.fontes, geradaPor);
      } catch (erro) {
        console.error('Banco gravação', erro.message);
        descartar(area, 'firestore-falhou');
        continue;
      }
      if (gravou) {
        resultado.geradas++;
        estado.temas = [q.assunto.trim(), ...estado.temas].slice(0, MAX_TEMAS);
      } else {
        descartar(area, 'duplicada');
      }
    }
  }

  try {
    await gravarMeta(env, meta);
  } catch (erro) {
    console.error('Banco meta', erro.message); // as questões já gravadas ficam
  }
  return resultado;
}
