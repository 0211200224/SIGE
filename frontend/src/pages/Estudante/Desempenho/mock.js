// Dados de DEMONSTRAÇÃO da ficha de desempenho (1.ª fase). Têm exactamente o
// mesmo formato que a API real vai devolver, por isso a troca é só a fonte:
//   notas      -> lista solta como em /estudante/notas
//   frequencia -> por mês
//   pareceres  -> frases escolhidas pelo professor (ids de utils/frasesAvaliacao)
//   historico  -> anos anteriores

const D = { 1: 'Português', 2: 'Inglês', 3: 'Matemática', 4: 'Física', 5: 'Química', 6: 'Biologia', 7: 'História', 8: 'Geografia' }

// id da disciplina -> trimestre -> [acs1, acs2, ap]; o 3.º trimestre está em curso (só ACS 1).
const NOTAS = {
  1: { 1: [15, 16, 15], 2: [16, 16, 17], 3: [16, null, null] },
  2: { 1: [17, 16, 18], 2: [18, 17, 18], 3: [18, null, null] },
  3: { 1: [11, 12, 11], 2: [14, 15, 14], 3: [16, null, null] },
  4: { 1: [13, 12, 13], 2: [11, 10, 11], 3: [10, null, null] },
  5: { 1: [12, 13, 12], 2: [14, 14, 13], 3: [15, null, null] },
  6: { 1: [16, 15, 16], 2: [17, 17, 18], 3: [17, null, null] },
  7: { 1: [9, 10, 8], 2: [11, 12, 11], 3: [13, null, null] },
  8: { 1: [13, 14, 14], 2: [13, 12, 13], 3: [12, null, null] },
}

const notas = []
for (const id of Object.keys(D).map(Number)) {
  for (const t of [1, 2, 3]) {
    const [acs1, acs2, ap] = NOTAS[id][t]
    ;[['acs1', acs1], ['acs2', acs2], ['ap', ap]].forEach(([tipo, valor]) => {
      if (valor !== null) notas.push({ disciplina_id: id, disciplina_nome: D[id], trimestre: t, tipo, valor })
    })
  }
}

export const MOCK_DESEMPENHO = {
  demo: true,
  aluno: { nome: 'Ana Beatriz Macuácua', numero: 'LVS-2026-014', classe: '10.ª Classe', turma: '10.ª A', ano: '2026', escola: 'Liceu Valério Samuel', foto: null },
  trimestreActual: 3,
  notas,
  frequencia: [
    { mes: 'Fev', aulas: 44, faltas_inj: 1, faltas_just: 1 },
    { mes: 'Mar', aulas: 52, faltas_inj: 0, faltas_just: 2 },
    { mes: 'Abr', aulas: 40, faltas_inj: 2, faltas_just: 1 },
    { mes: 'Mai', aulas: 54, faltas_inj: 1, faltas_just: 0 },
    { mes: 'Jun', aulas: 48, faltas_inj: 0, faltas_just: 1 },
  ],
  pareceres: [
    { disciplina_id: 1, professor: 'Prof. Celeste Matavele', trimestre: 2, data: '2026-06-12', frases: ['part_activa', 'dom_expressao', 'aut_organizado'] },
    { disciplina_id: 2, professor: 'Prof. Hélder Sitoe', trimestre: 2, data: '2026-06-12', frases: ['dom_excelente', 'part_lider', 'rec_desafios'] },
    { disciplina_id: 3, professor: 'Prof. Armando Chongo', trimestre: 2, data: '2026-06-13', frases: ['esf_evolucao', 'esf_dedicado', 'rec_manter'] },
    { disciplina_id: 4, professor: 'Prof. Nuro Ismael', trimestre: 2, data: '2026-06-13', frases: ['dom_bases', 'esf_irregular', 'rec_apoio'] },
    { disciplina_id: 5, professor: 'Prof. Lídia Mabunda', trimestre: 2, data: '2026-06-14', frases: ['esf_evolucao', 'aut_autonomo'] },
    { disciplina_id: 6, professor: 'Prof. Lídia Mabunda', trimestre: 2, data: '2026-06-14', frases: ['dom_raciocinio', 'comp_exemplar', 'aut_organizado'] },
    { disciplina_id: 7, professor: 'Prof. Zeca Mussá', trimestre: 2, data: '2026-06-14', frases: ['esf_evolucao', 'part_regular', 'rec_estudo'] },
    { disciplina_id: 8, professor: 'Prof. Zeca Mussá', trimestre: 2, data: '2026-06-14', frases: ['comp_distrai', 'esf_pode_mais', 'rec_estudo'] },
  ],
  historico: [
    { ano: '2024', classe: '8.ª Classe', turma: '8.ª B', media: 13, resultado: 'Aprovado' },
    { ano: '2025', classe: '9.ª Classe', turma: '9.ª A', media: 14, resultado: 'Aprovado' },
  ],
}
