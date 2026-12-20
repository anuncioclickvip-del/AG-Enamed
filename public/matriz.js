// Matriz de Referência Comum para a Avaliação da Formação Médica (Portaria Inep nº 478/2025).
// Competências: as 12 avaliadas na prova teórica, segundo o manual do Enamed (Inep, setembro de 2026).
// As chaves ficam gravadas nas questões: não renomear. Matriz nova entra com outro id.

export const MATRIZ = {
  id: 'inep-478-2025',
  areas: {
    'clinica-medica': 'Clínica Médica',
    'cirurgia-geral': 'Cirurgia Geral',
    'ginecologia-obstetricia': 'Ginecologia e Obstetrícia',
    'pediatria': 'Pediatria',
    'medicina-familia-comunidade': 'Medicina da Família e Comunidade',
    'saude-mental': 'Saúde Mental',
    'saude-coletiva': 'Saúde Coletiva',
  },
  competencias: {
    'equidade': 'Promoção da equidade e respeito à diversidade',
    'diagnostico': 'Diagnóstico clínico e propedêutica',
    'exames': 'Solicitação e interpretação de exames complementares',
    'terapeutica': 'Planejamento terapêutico',
    'urgencias': 'Diagnóstico e tratamento de urgências e emergências',
    'intervencao-coletiva': 'Intervenção coletiva e planejamento em saúde',
    'educacao-promocao': 'Educação e promoção à saúde',
    'politicas-sus': 'Conhecimento das políticas de saúde e do SUS',
    'registro': 'Registro e documentos médicos',
    'etica': 'Ética e sigilo médico',
    'evidencias': 'Educação permanente e análise crítica da literatura',
    'tecnologias': 'Incorporação de novas tecnologias',
  },
  // Urgência e emergência é contexto de atuação, não área de formação.
  contextos: {
    'atencao-primaria': 'Atenção Primária',
    'urgencia-emergencia': 'Urgência e Emergência',
    'materno-infantil': 'Materno Infantil',
    'psicossocial': 'Atenção Psicossocial',
    'doencas-cronicas': 'Doenças Crônicas',
    'reabilitacao': 'Reabilitação',
  },
  // Nomes resumidos dos 21 conteúdos do art. 8º, na ordem da portaria.
  conteudos: {
    'bases-moleculares': 'Bases moleculares e celulares',
    'processos-fisiologicos': 'Processos fisiológicos no ciclo de vida',
    'determinantes': 'Determinantes do processo saúde-doença-cuidado',
    'etica-bioetica': 'Ética, bioética, relação médico-paciente e segurança de dados',
    'direitos-humanos': 'Direitos humanos e inclusão',
    'semiologia': 'Semiologia médica',
    'comunicacao': 'Habilidades de comunicação',
    'documentacao': 'Registro e documentação médica',
    'propedeutica-diagnostico': 'Propedêutica e diagnóstico',
    'terapeutica': 'Terapêutica',
    'prognostico-prevencao': 'Prognóstico e prevenção',
    'reabilitacao': 'Reabilitação física e psicossocial',
    'promocao-educacao': 'Promoção e educação em saúde',
    'politicas-sus': 'Políticas de saúde e SUS',
    'planejamento-gestao': 'Planejamento e gestão de serviços de saúde',
    'epidemiologia': 'Epidemiologia, indicadores e sistemas de informação',
    'vigilancia': 'Vigilância em saúde e controle de doenças e agravos',
    'ambiental-ocupacional': 'Saúde ambiental e ocupacional',
    'trabalho-equipe': 'Liderança colaborativa e trabalho em equipe interprofissional',
    'metodologia-evidencias': 'Metodologia científica e medicina baseada em evidências',
    'tecnologias-informacao': 'Tecnologias de comunicação e informação',
  },
};
