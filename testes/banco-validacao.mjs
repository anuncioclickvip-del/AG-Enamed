// Testa a validação do gerador de questões (worker/banco.js), sem rede e sem Gemini.
// Rode com: node testes/banco-validacao.mjs
// Os exemplos abaixo existem só neste teste: nunca vão para o app nem para o Firestore.
import assert from 'node:assert/strict';
import { MATRIZ } from '../public/matriz.js';
import {
  AREAS_DO_BANCO, COMPETENCIAS, CONTEXTOS, areasDoDia, extrairJson, hashEnunciado, normalizar, validarQuestao,
} from '../worker/banco.js';

let total = 0;
const teste = (nome, fn) => {
  total++;
  try {
    fn();
  } catch (erro) {
    console.error(`FALHOU: ${nome}`);
    throw erro;
  }
};

const FONTES = ['https://vertexaisearch.cloud.google.com/grounding-api-redirect/exemplo'];
const explicacao = (inicio) => `${inicio} Texto de exemplo do teste com mais de oitenta caracteres, para conferir só o formato da explicação.`;

function valida(mudar = () => {}) {
  const q = {
    assunto: 'Tema de teste',
    subtema: 'Subtema de teste',
    dificuldade: 'media',
    competencia: 'diagnostico',
    contexto: 'atencao-primaria',
    enunciado: `Paciente do sexo feminino, 54 anos, procura a unidade de saúde com queixa de exemplo há três semanas. ${'Texto de exemplo do teste para completar o tamanho mínimo do enunciado. '.repeat(4)}Qual é a conduta mais adequada?`,
    alternativas: { A: 'Opção um', B: 'Opção dois', C: 'Opção três', D: 'Opção quatro' },
    correta: 'B',
    explicacoes: { A: explicacao('Incorreta.'), B: explicacao('Correta.'), C: explicacao('Incorreta.'), D: explicacao('Incorreta.') },
    fonte: 'Ministério da Saúde, documento de exemplo, 2024',
  };
  mudar(q);
  return q;
}

/* Listas iguais às de public/matriz.js */

teste('áreas existem na matriz, sem Saúde Mental', () => {
  for (const [chave, nome] of Object.entries(AREAS_DO_BANCO)) assert.equal(MATRIZ.areas[chave], nome);
  assert.ok(!('saude-mental' in AREAS_DO_BANCO));
});
teste('competências iguais às da matriz', () => assert.deepEqual(COMPETENCIAS, Object.keys(MATRIZ.competencias)));
teste('contextos iguais aos da matriz', () => assert.deepEqual(CONTEXTOS, Object.keys(MATRIZ.contextos)));
teste('5 grandes áreas por dia, a quinta alterna MFC e Saúde Coletiva', () => {
  const dia = 86400000;
  const [hoje, amanha] = [areasDoDia(10 * dia), areasDoDia(11 * dia)];
  assert.equal(hoje.length, 5);
  assert.deepEqual(hoje.slice(0, 4), ['clinica-medica', 'pediatria', 'ginecologia-obstetricia', 'cirurgia-geral']);
  assert.deepEqual(new Set([hoje[4], amanha[4]]), new Set(['medicina-familia-comunidade', 'saude-coletiva']));
  for (const area of hoje) assert.ok(area in AREAS_DO_BANCO);
});

/* Validação */

teste('questão completa passa', () => assert.equal(validarQuestao(valida(), FONTES), null));
teste('não é objeto', () => {
  for (const q of [null, 'texto', []]) assert.equal(validarQuestao(q, FONTES), 'formato');
});

const casos = [
  ['chave a mais', (q) => { q.extra = 'x'; }, 'chaves'],
  ['chave faltando', (q) => { delete q.subtema; }, 'chaves'],
  ['dificuldade fora da lista', (q) => { q.dificuldade = 'impossivel'; }, 'dificuldade'],
  ['competência fora da matriz', (q) => { q.competencia = 'outra'; }, 'competencia'],
  ['contexto fora da matriz', (q) => { q.contexto = 'outro'; }, 'contexto'],
  ['enunciado curto (decoreba)', (q) => { q.enunciado = 'Qual a dose de X?'; }, 'enunciado-tamanho'],
  ['enunciado sem idade', (q) => { q.enunciado = q.enunciado.replace('54 anos', 'adulta'); }, 'enunciado-sem-idade'],
  ['enunciado sem sexo', (q) => { q.enunciado = q.enunciado.replace('do sexo feminino', 'adulto'); }, 'enunciado-sem-sexo'],
  ['enunciado sem pergunta', (q) => { q.enunciado = q.enunciado.replace(/\?$/, '.'); }, 'enunciado-sem-pergunta'],
  ['5 alternativas', (q) => { q.alternativas.E = 'Opção cinco'; }, 'alternativas'],
  ['alternativa vazia', (q) => { q.alternativas.C = ' '; }, 'alternativas'],
  ['alternativas repetidas', (q) => { q.alternativas.D = 'opção  UM'; }, 'alternativas-repetidas'],
  ['"todas as anteriores"', (q) => { q.alternativas.D = 'Todas as anteriores'; }, 'alternativas-genericas'],
  ['"nenhuma das alternativas acima"', (q) => { q.alternativas.A = 'Nenhuma das alternativas acima'; }, 'alternativas-genericas'],
  ['gabarito fora de A–D', (q) => { q.correta = 'E'; }, 'correta'],
  ['explicação curta', (q) => { q.explicacoes.A = 'Incorreta.'; }, 'explicacoes'],
  ['duas corretas', (q) => { q.explicacoes.C = explicacao('Correta.'); }, 'explicacoes-incoerentes'],
  ['nenhuma correta', (q) => { q.explicacoes.B = explicacao('Incorreta.'); }, 'explicacoes-incoerentes'],
  ['comentário diverge do gabarito', (q) => { q.correta = 'A'; }, 'explicacoes-incoerentes'],
  ['fonte sem ano', (q) => { q.fonte = 'Ministério da Saúde, documento de exemplo'; }, 'fonte'],
];
for (const [nome, mudar, motivo] of casos) {
  teste(nome, () => assert.equal(validarQuestao(valida(mudar), FONTES), motivo));
}
teste('sem link da busca', () => assert.equal(validarQuestao(valida(), []), 'sem-link-oficial'));
teste('link http não vale', () => assert.equal(validarQuestao(valida(), ['http://exemplo.gov.br']), 'sem-link-oficial'));

/* JSON e duplicidade */

teste('extrai JSON cercado por ```json', () => {
  assert.deepEqual(extrairJson('```json\n{"questoes":[]}\n```'), { questoes: [] });
  assert.throws(() => extrairJson('sem json'));
});
teste('normalizar ignora acento, caixa e espaços', () => assert.equal(normalizar('  Ação   RÁPIDA '), 'acao rapida'));

const [h1, h2, h3] = await Promise.all([
  hashEnunciado('Paciente de 54 anos, sexo feminino?'),
  hashEnunciado('  paciente de 54 ANOS,   sexo feminino? '),
  hashEnunciado('Paciente de 55 anos, sexo feminino?'),
]);
teste('mesmo enunciado normalizado gera o mesmo id', () => {
  assert.match(h1, /^[0-9a-f]{24}$/);
  assert.equal(h1, h2);
  assert.notEqual(h1, h3);
});

console.log(`banco-validacao: ${total} testes passaram.`);
