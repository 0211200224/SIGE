// Catálogo de frases pré-definidas com que o professor descreve o aluno
// (opcional, para além das notas). Fonte única: o portal do professor escolhe
// frases daqui e a ficha de desempenho do estudante mostra-as. Cada frase
// tem um id estável (é o id que se grava na base de dados, nunca o texto),
// para se poder corrigir a redacção sem perder o histórico.
//
// tom: 'positivo' (ponto forte), 'atencao' (a melhorar) ou 'neutro'.

export const CATEGORIAS_FRASES = [
  { id: 'participacao', nome: 'Participação', icon: 'record_voice_over' },
  { id: 'comportamento', nome: 'Comportamento', icon: 'diversity_3' },
  { id: 'esforco', nome: 'Esforço e Empenho', icon: 'bolt' },
  { id: 'dominio', nome: 'Domínio dos Conteúdos', icon: 'psychology' },
  { id: 'autonomia', nome: 'Autonomia e Organização', icon: 'task_alt' },
  { id: 'recomendacao', nome: 'Recomendações', icon: 'tips_and_updates' },
]

export const FRASES = [
  // Participação
  { id: 'part_activa', cat: 'participacao', tom: 'positivo', tag: 'Participativo', texto: 'Participa activamente nas aulas e coloca questões pertinentes.' },
  { id: 'part_regular', cat: 'participacao', tom: 'neutro', tag: 'Participação regular', texto: 'Participa quando solicitado.' },
  { id: 'part_pouca', cat: 'participacao', tom: 'atencao', tag: 'Pouco participativo', texto: 'Participa pouco; deve ser incentivado a intervir mais nas aulas.' },
  { id: 'part_lider', cat: 'participacao', tom: 'positivo', tag: 'Espírito de liderança', texto: 'Demonstra espírito de liderança nos trabalhos de grupo.' },
  // Comportamento
  { id: 'comp_exemplar', cat: 'comportamento', tom: 'positivo', tag: 'Comportamento exemplar', texto: 'Comportamento exemplar, respeitando colegas e professores.' },
  { id: 'comp_colaborativo', cat: 'comportamento', tom: 'positivo', tag: 'Colaborativo', texto: 'Colabora com os colegas e ajuda quem tem mais dificuldades.' },
  { id: 'comp_distrai', cat: 'comportamento', tom: 'atencao', tag: 'Distrai-se', texto: 'Distrai-se com facilidade durante as aulas.' },
  { id: 'comp_conversa', cat: 'comportamento', tom: 'atencao', tag: 'Conversa em aula', texto: 'Conversa em excesso, o que afecta o seu rendimento e o dos colegas.' },
  // Esforço e empenho
  { id: 'esf_dedicado', cat: 'esforco', tom: 'positivo', tag: 'Dedicado', texto: 'Mostra grande dedicação e empenho em todas as tarefas.' },
  { id: 'esf_evolucao', cat: 'esforco', tom: 'positivo', tag: 'Em evolução', texto: 'Tem vindo a melhorar de forma consistente ao longo do trimestre.' },
  { id: 'esf_irregular', cat: 'esforco', tom: 'atencao', tag: 'Rendimento irregular', texto: 'Rendimento irregular; alterna bons e maus momentos.' },
  { id: 'esf_pode_mais', cat: 'esforco', tom: 'atencao', tag: 'Pode render mais', texto: 'Tem capacidade para mais; deve empenhar-se mais.' },
  // Domínio dos conteúdos
  { id: 'dom_excelente', cat: 'dominio', tom: 'positivo', tag: 'Domínio excelente', texto: 'Domina os conteúdos com facilidade e aplica-os com segurança.' },
  { id: 'dom_raciocinio', cat: 'dominio', tom: 'positivo', tag: 'Raciocínio rápido', texto: 'Revela bom raciocínio e rapidez na resolução de problemas.' },
  { id: 'dom_bases', cat: 'dominio', tom: 'atencao', tag: 'Bases frágeis', texto: 'Apresenta lacunas nas bases; precisa de consolidar conteúdos anteriores.' },
  { id: 'dom_expressao', cat: 'dominio', tom: 'atencao', tag: 'Expressão a melhorar', texto: 'Deve melhorar a expressão escrita e oral.' },
  // Autonomia e organização
  { id: 'aut_organizado', cat: 'autonomia', tom: 'positivo', tag: 'Organizado', texto: 'É organizado e entrega os trabalhos dentro do prazo.' },
  { id: 'aut_autonomo', cat: 'autonomia', tom: 'positivo', tag: 'Autónomo', texto: 'Trabalha com autonomia e procura aprofundar os temas.' },
  { id: 'aut_prazos', cat: 'autonomia', tom: 'atencao', tag: 'Falha prazos', texto: 'Falha frequentemente a entrega dos trabalhos nos prazos.' },
  { id: 'aut_material', cat: 'autonomia', tom: 'atencao', tag: 'Material em falta', texto: 'Aparece com frequência sem o material necessário.' },
  // Recomendações
  { id: 'rec_estudo', cat: 'recomendacao', tom: 'atencao', tag: 'Reforçar o estudo', texto: 'Recomenda-se reforçar o estudo em casa, com revisões regulares.' },
  { id: 'rec_apoio', cat: 'recomendacao', tom: 'atencao', tag: 'Apoio extra', texto: 'Recomenda-se apoio extra / explicações nesta disciplina.' },
  { id: 'rec_manter', cat: 'recomendacao', tom: 'positivo', tag: 'Manter o ritmo', texto: 'Recomenda-se manter o ritmo de trabalho actual.' },
  { id: 'rec_desafios', cat: 'recomendacao', tom: 'positivo', tag: 'Pronto para desafios', texto: 'Está preparado para desafios adicionais (olimpíadas, projectos).' },
]

export const FRASE_POR_ID = Object.fromEntries(FRASES.map(f => [f.id, f]))
export const CATEGORIA_POR_ID = Object.fromEntries(CATEGORIAS_FRASES.map(c => [c.id, c]))
