const db = require('../../config/database')
const { fecharPeriodosVencidos } = require('../pedagogico/pedagogico.service')
const { TIPOS_AVALIACAO, TIPOS_VALIDOS, NOTA_MIN, NOTA_MAX, temValor, calcularTrimestre } = require('../../utils/avaliacao')

// Turmas e disciplinas atribuídas ao professor
const minhasTurmas = async (tenantId, professorId) => {
  const r = await db.query(
    `SELECT ta.id AS atribuicao_id, ta.ano_lectivo,
            cg.id AS turma_id, cg.nome AS turma_nome, cg.turno, cg.capacidade,
            gl.nome AS classe_nome,
            s.id AS disciplina_id, s.nome AS disciplina_nome, s.codigo AS disciplina_codigo,
            (SELECT COUNT(*) FROM aluno_matriculas am WHERE am.class_group_id = cg.id AND am.status NOT IN ('cancelado') AND am.aluno_id NOT IN (SELECT id FROM alunos WHERE status IN ('inactivo','transferido','desistente'))) AS total_alunos
     FROM teaching_assignments ta
     JOIN class_groups cg ON ta.class_group_id = cg.id
     JOIN grade_levels gl ON cg.grade_level_id = gl.id
     JOIN subjects s ON ta.subject_id = s.id
     WHERE ta.escola_id = ? AND ta.professor_id = ? AND ta.activo = 1 AND cg.activo = 1
     ORDER BY cg.nome ASC, s.nome ASC`,
    [tenantId, professorId])
  return r.rows
}

// Alunos de uma turma
const alunosDaTurma = async (tenantId, turmaId) => {
  const r = await db.query(
    `SELECT a.id, a.nome, a.numero_matricula, a.genero, am.status AS matricula_status
     FROM aluno_matriculas am
     JOIN alunos a ON am.aluno_id = a.id
     WHERE am.class_group_id = ? AND a.escola_id = ? AND am.status NOT IN ('cancelado') AND a.status NOT IN ('inactivo','transferido','desistente')
     ORDER BY a.nome ASC`,
    [turmaId, tenantId])
  return r.rows
}

// ─── NOTAS ───────────────────────────────────────────────────────────────────

const listarNotas = async (tenantId, { turma_id, disciplina_id, trimestre }) => {
  let where = 'n.escola_id = ?'
  const params = [tenantId]
  if (turma_id) { where += ' AND n.turma_id = ?'; params.push(turma_id) }
  if (disciplina_id) { where += ' AND n.disciplina_id = ?'; params.push(disciplina_id) }
  if (trimestre) { where += ' AND n.trimestre = ?'; params.push(trimestre) }

  const r = await db.query(
    `SELECT n.*, a.nome AS aluno_nome, a.numero_matricula, s.nome AS disciplina_nome
     FROM notas n
     JOIN alunos a ON n.aluno_id = a.id
     LEFT JOIN subjects s ON n.disciplina_id = s.id
     WHERE ${where}
     ORDER BY a.nome ASC, n.tipo ASC`,
    params)
  return r.rows
}

const TIPO_PERIODO_POR_TRIMESTRE = { 1: '1_trimestre', 2: '2_trimestre', 3: '3_trimestre' }

// Verifica se o lancamento de notas esta disponivel para esta combinacao
// (turma, disciplina, trimestre): 1) o periodo lectivo correspondente tem de
// estar 'aberto' (controlado pelo Pedagogico); 2) nao pode ja ter sido
// submetido pelo professor (lancamentos_notas). Nunca inferido — se nao
// houver periodo lectivo criado para este trimestre/ano, considera-se
// fechado (o Pedagogico ainda nao habilitou), nunca aberto por omissao.
const obterEstadoLancamento = async (tenantId, { turma_id, disciplina_id, trimestre }) => {
  await fecharPeriodosVencidos(tenantId)
  const turma = await db.query('SELECT ano_lectivo FROM class_groups WHERE id = ? AND escola_id = ?', [turma_id, tenantId])
  const anoLectivo = turma.rows[0]?.ano_lectivo || null
  const tipoPeriodo = TIPO_PERIODO_POR_TRIMESTRE[trimestre]

  let periodo = null
  if (anoLectivo && tipoPeriodo) {
    const r = await db.query(
      'SELECT id, nome, status FROM periodos_lectivos WHERE escola_id = ? AND ano_lectivo = ? AND tipo = ?',
      [tenantId, anoLectivo, tipoPeriodo])
    periodo = r.rows[0] || null
  }
  const periodoAberto = periodo?.status === 'aberto'

  const lanc = await db.query(
    'SELECT * FROM lancamentos_notas WHERE escola_id = ? AND class_group_id = ? AND subject_id = ? AND trimestre = ?',
    [tenantId, turma_id, disciplina_id, trimestre])
  const submetido = lanc.rows[0]?.estado === 'submetido'

  return {
    periodo_encontrado: !!periodo,
    periodo_nome: periodo?.nome || null,
    periodo_aberto: periodoAberto,
    submetido,
    submetido_em: lanc.rows[0]?.submetido_em || null,
    disponivel: periodoAberto && !submetido,
  }
}

const submeterNotas = async (tenantId, professorId, { turma_id, disciplina_id, trimestre }) => {
  const estado = await obterEstadoLancamento(tenantId, { turma_id, disciplina_id, trimestre })
  if (!estado.periodo_aberto) throw new Error('O período lectivo deste trimestre não está aberto para lançamento — contacte o Pedagógico.')
  if (estado.submetido) throw new Error('Estas notas já foram submetidas anteriormente.')

  await db.query(
    `INSERT INTO lancamentos_notas (escola_id, class_group_id, subject_id, trimestre, estado, submetido_em, submetido_por)
     VALUES (?, ?, ?, ?, 'submetido', NOW(), ?)
     ON CONFLICT (escola_id, class_group_id, subject_id, trimestre) DO UPDATE SET
       estado = 'submetido', submetido_em = NOW(), submetido_por = EXCLUDED.submetido_por,
       reaberto_em = NULL, reaberto_por = NULL, motivo_reabertura = NULL`,
    [tenantId, turma_id, disciplina_id, trimestre, professorId]
  )
  return { submetido: true }
}

const lancarNotasLote = async (tenantId, professorId, { turma_id, disciplina_id, trimestre, notas }) => {
  const estado = await obterEstadoLancamento(tenantId, { turma_id, disciplina_id, trimestre })
  if (estado.submetido) {
    const err = new Error('Notas já submetidas — peça ao Pedagógico para reabrir este lançamento antes de editar.')
    err.status = 403
    throw err
  }
  if (!estado.periodo_aberto) {
    const err = new Error(estado.periodo_encontrado
      ? 'O período lectivo deste trimestre está fechado — o lançamento de notas não está disponível.'
      : 'O Pedagógico ainda não abriu o período lectivo deste trimestre — o lançamento de notas não está disponível.')
    err.status = 403
    throw err
  }

  // notas = [{ aluno_id, tipo, valor, observacoes }] -- tipo sempre um dos
  // fixos da regra de avaliacao (acs1, acs2, ap); valor 0..20 ou vazio.
  for (const nota of notas || []) {
    const tipo = String(nota.tipo || '').toLowerCase()
    if (!TIPOS_VALIDOS.includes(tipo)) {
      const err = new Error(`Tipo de avaliação inválido: "${nota.tipo}". Use apenas ACS 1, ACS 2 e AP.`); err.status = 400; throw err
    }
    if (temValor(nota.valor) && (Number(nota.valor) < NOTA_MIN || Number(nota.valor) > NOTA_MAX)) {
      const err = new Error(`Nota fora da escala (${NOTA_MIN}–${NOTA_MAX}): ${nota.valor}`); err.status = 400; throw err
    }
    nota.tipo = tipo
  }

  const resultados = []
  let removidas = 0
  for (const nota of notas || []) {
    const existe = await db.query(
      'SELECT id FROM notas WHERE escola_id = ? AND aluno_id = ? AND disciplina_id = ? AND turma_id = ? AND trimestre = ? AND LOWER(tipo) = ?',
      [tenantId, nota.aluno_id, disciplina_id, turma_id, trimestre, nota.tipo])

    // Celula esvaziada pelo professor: a nota deixa de existir (antes era
    // ignorada e a nota antiga ficava para sempre na pauta).
    if (!temValor(nota.valor)) {
      if (existe.rows[0]) {
        await db.query('DELETE FROM notas WHERE id = ? AND escola_id = ?', [existe.rows[0].id, tenantId])
        removidas++
      }
      continue
    }

    if (existe.rows[0]) {
      await db.query(
        'UPDATE notas SET valor = ?, observacoes = ? WHERE id = ?',
        [parseFloat(nota.valor), nota.observacoes || null, existe.rows[0].id])
      resultados.push(existe.rows[0].id)
    } else {
      const r = await db.query(
        'INSERT INTO notas (escola_id, aluno_id, disciplina_id, turma_id, trimestre, tipo, valor, observacoes) VALUES (?,?,?,?,?,?,?,?)',
        [tenantId, nota.aluno_id, disciplina_id, turma_id, trimestre, nota.tipo, parseFloat(nota.valor), nota.observacoes || null])
      resultados.push(r.rows[0].insertId)
    }
  }
  return { guardado: resultados.length, removidas }
}

// ─── PARECERES (observações com frases pré-definidas) ───────────────────────
// Trabalho extra opcional do professor: em vez de escrever, clica nas frases
// que observa no aluno. Grava-se o id da frase (catálogo no frontend) e a
// ficha de Desempenho do estudante lê estes registos.

const MAX_FRASES = 24

const verificarAtribuicao = async (tenantId, professorId, turma_id, disciplina_id) => {
  const r = await db.query(
    'SELECT 1 FROM teaching_assignments WHERE escola_id = ? AND professor_id = ? AND class_group_id = ? AND subject_id = ? AND activo = 1',
    [tenantId, professorId, turma_id, disciplina_id])
  if (!r.rows[0]) {
    const err = new Error('Esta turma/disciplina não lhe está atribuída.'); err.status = 403; throw err
  }
}

const listarPareceres = async (tenantId, professorId, { turma_id, disciplina_id, trimestre }) => {
  await verificarAtribuicao(tenantId, professorId, turma_id, disciplina_id)
  const r = await db.query(
    `SELECT p.aluno_id, p.frases FROM pareceres_aluno p
     JOIN aluno_matriculas am ON am.aluno_id = p.aluno_id AND am.class_group_id = ?
     WHERE p.escola_id = ? AND p.disciplina_id = ? AND p.trimestre = ?`,
    [turma_id, tenantId, disciplina_id, trimestre])
  return r.rows.map(x => ({ aluno_id: x.aluno_id, frases: Array.isArray(x.frases) ? x.frases : JSON.parse(x.frases || '[]') }))
}

const guardarPareceresLote = async (tenantId, professorId, { turma_id, disciplina_id, trimestre, pareceres }) => {
  await verificarAtribuicao(tenantId, professorId, turma_id, disciplina_id)
  const estado = await obterEstadoLancamento(tenantId, { turma_id, disciplina_id, trimestre })
  if (!estado.disponivel) {
    const err = new Error('Lançamento bloqueado (submetido ou período fechado) — não é possível alterar as observações.')
    err.status = 403; throw err
  }
  const prof = await db.query('SELECT nome FROM utilizadores WHERE id = ? AND escola_id = ?', [professorId, tenantId])
  const nomeProf = prof.rows[0]?.nome || null
  const doTurma = new Set((await alunosDaTurma(tenantId, turma_id)).map(a => a.id))

  let guardados = 0, removidos = 0
  for (const p of pareceres || []) {
    if (!doTurma.has(Number(p.aluno_id))) continue
    const frases = [...new Set((Array.isArray(p.frases) ? p.frases : []).filter(f => typeof f === 'string' && /^[a-z_]{3,30}$/.test(f)))].slice(0, MAX_FRASES)
    if (!frases.length) {
      const d = await db.query(
        'DELETE FROM pareceres_aluno WHERE escola_id = ? AND aluno_id = ? AND disciplina_id = ? AND trimestre = ? RETURNING id',
        [tenantId, p.aluno_id, disciplina_id, trimestre])
      removidos += d.rows.length
      continue
    }
    await db.query(
      `INSERT INTO pareceres_aluno (escola_id, aluno_id, disciplina_id, trimestre, professor_id, professor_nome, frases)
       VALUES (?, ?, ?, ?, ?, ?, ?::jsonb)
       ON CONFLICT (escola_id, aluno_id, disciplina_id, trimestre) DO UPDATE SET
         professor_id = EXCLUDED.professor_id, professor_nome = EXCLUDED.professor_nome,
         frases = EXCLUDED.frases, atualizado_em = NOW()`,
      [tenantId, p.aluno_id, disciplina_id, trimestre, professorId, nomeProf, JSON.stringify(frases)])
    guardados++
  }
  return { guardados, removidos }
}

// ─── PRESENÇAS ───────────────────────────────────────────────────────────────

const listarPresencas = async (tenantId, { turma_id, disciplina_id, data }) => {
  let where = 'p.escola_id = ?'
  const params = [tenantId]
  if (turma_id) { where += ' AND p.turma_id = ?'; params.push(turma_id) }
  if (disciplina_id) { where += ' AND p.disciplina_id = ?'; params.push(disciplina_id) }
  if (data) { where += ' AND p.data = ?'; params.push(data) }

  const r = await db.query(
    `SELECT p.*, a.nome AS aluno_nome, a.numero_matricula
     FROM presencas p JOIN alunos a ON p.aluno_id = a.id
     WHERE ${where}
     ORDER BY a.nome ASC`, params)
  return r.rows
}

const registarPresencas = async (tenantId, professorId, { turma_id, disciplina_id, data, presencas }) => {
  // presencas = [{ aluno_id, presente, justificada, observacao }]
  for (const p of presencas) {
    const existe = await db.query(
      'SELECT id FROM presencas WHERE escola_id = ? AND turma_id = ? AND disciplina_id = ? AND data = ? AND aluno_id = ?',
      [tenantId, turma_id, disciplina_id, data, p.aluno_id])

    if (existe.rows[0]) {
      await db.query(
        'UPDATE presencas SET presente = ?, justificada = ?, observacao = ?, professor_id = ? WHERE id = ?',
        [p.presente ? 1 : 0, p.justificada ? 1 : 0, p.observacao || null, professorId, existe.rows[0].id])
    } else {
      await db.query(
        'INSERT INTO presencas (escola_id, turma_id, disciplina_id, data, professor_id, aluno_id, presente, justificada, observacao) VALUES (?,?,?,?,?,?,?,?,?)',
        [tenantId, turma_id, disciplina_id, data, professorId, p.aluno_id, p.presente ? 1 : 0, p.justificada ? 1 : 0, p.observacao || null])
    }
  }
  return { registado: presencas.length }
}

// Estatísticas de presença por aluno numa turma/disciplina
const estatisticasPresenca = async (tenantId, { turma_id, disciplina_id }) => {
  const r = await db.query(
    `SELECT a.id AS aluno_id, a.nome AS aluno_nome, a.numero_matricula,
            COUNT(p.id) AS total_aulas,
            SUM(p.presente) AS presentes,
            SUM(CASE WHEN p.presente = 0 AND p.justificada = 0 THEN 1 ELSE 0 END) AS faltas,
            SUM(CASE WHEN p.presente = 0 AND p.justificada = 1 THEN 1 ELSE 0 END) AS faltas_justificadas,
            ROUND(SUM(p.presente) / COUNT(p.id) * 100, 1) AS pct_presenca
     FROM aluno_matriculas am
     JOIN alunos a ON am.aluno_id = a.id
     LEFT JOIN presencas p ON p.aluno_id = a.id AND p.turma_id = am.class_group_id
       ${disciplina_id ? 'AND p.disciplina_id = ?' : ''}
     WHERE am.class_group_id = ? AND a.escola_id = ? AND am.status NOT IN ('cancelado') AND a.status NOT IN ('inactivo','transferido','desistente')
     GROUP BY a.id, a.nome, a.numero_matricula
     ORDER BY a.nome ASC`,
    disciplina_id ? [disciplina_id, turma_id, tenantId] : [turma_id, tenantId])
  return r.rows
}

// ─── PAUTA ───────────────────────────────────────────────────────────────────

const obterPauta = async (tenantId, { turma_id, disciplina_id, trimestre }) => {
  const alunos = await db.query(
    `SELECT a.id, a.nome, a.numero_matricula
     FROM aluno_matriculas am JOIN alunos a ON am.aluno_id = a.id
     WHERE am.class_group_id = ? AND a.escola_id = ? AND am.status NOT IN ('cancelado') AND a.status NOT IN ('inactivo','transferido','desistente')
     ORDER BY a.nome ASC`,
    [turma_id, tenantId])

  const notas = await db.query(
    `SELECT v.aluno_id, v.acs1, v.acs2, v.ap, v.media_acs, v.media_trimestral FROM v_notas_trimestrais v
     WHERE v.escola_id = ? AND v.turma_id = ? AND v.disciplina_id = ? AND v.trimestre = ?`,
    [tenantId, turma_id, disciplina_id, trimestre])

  const turmaInfo = await db.query(
    `SELECT cg.nome AS turma_nome, gl.nome AS classe_nome, s.nome AS disciplina_nome
     FROM class_groups cg JOIN grade_levels gl ON cg.grade_level_id = gl.id, subjects s
     WHERE cg.id = ? AND cg.escola_id = ? AND s.id = ?`,
    [turma_id, tenantId, disciplina_id])

  // Medias vindas da vista (regra unica: Media ACS e Media do trimestre)
  const porAluno = Object.fromEntries(notas.rows.map(n => [n.aluno_id, calcularTrimestre(n)]))

  const pautas = alunos.rows.map(a => {
    const t = porAluno[a.id] || calcularTrimestre({})
    return {
      ...a,
      notas: { acs1: t.acs1, acs2: t.acs2, ap: t.ap },
      media_acs: t.media_acs,
      media: t.media_trimestral,
    }
  })

  return { info: turmaInfo.rows[0] || {}, trimestre, tipos: TIPOS_AVALIACAO, alunos: pautas }
}

module.exports = {
  minhasTurmas,
  alunosDaTurma,
  listarNotas,
  lancarNotasLote,
  obterEstadoLancamento,
  submeterNotas,
  listarPresencas,
  registarPresencas,
  estatisticasPresenca,
  obterPauta,
  listarPareceres,
  guardarPareceresLote,
}
