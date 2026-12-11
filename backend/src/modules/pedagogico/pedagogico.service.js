const db = require('../../config/database')
const { listarAlunos } = require('../secretaria/secretaria.service')
const { SQL_TEM_PORTAL } = require('../../utils/portais')
const { TIPOS_AVALIACAO, calcularTrimestre } = require('../../utils/avaliacao')

// ─── HELPERS ──────────────────────────────────────────────────────────────────
const tid = (tenantId) => tenantId

// ─── STATS DASHBOARD ─────────────────────────────────────────────────────────
const obterStats = async (tenantId) => {
  await fecharPeriodosVencidos(tenantId)
  const [classes, turmas, disciplinas, professores, atribuicoes, periodos, avaliacoes, resultados] = await Promise.all([
    db.query('SELECT COUNT(*) n FROM grade_levels WHERE escola_id = ? AND activo = 1', [tenantId]),
    db.query('SELECT COUNT(*) n FROM class_groups WHERE escola_id = ? AND activo = 1', [tenantId]),
    db.query('SELECT COUNT(*) n FROM subjects WHERE escola_id = ? AND activo = 1', [tenantId]),
    db.query(`SELECT COUNT(*) n FROM utilizadores u WHERE u.escola_id = ? AND u.activo = 1 AND ${SQL_TEM_PORTAL}`, [tenantId, ['professor'], ['professor']]),
    db.query('SELECT COUNT(*) n FROM teaching_assignments WHERE escola_id = ? AND activo = 1', [tenantId]),
    db.query("SELECT COUNT(*) n FROM periodos_lectivos WHERE escola_id = ? AND status = 'aberto'", [tenantId]),
    db.query("SELECT COUNT(*) n FROM avaliacoes WHERE escola_id = ? AND status = 'activa'", [tenantId]),
    db.query("SELECT COUNT(*) n FROM resultados_finais WHERE escola_id = ? AND situacao = 'pendente'", [tenantId]),
  ])
  return {
    total_classes: classes.rows[0].n,
    total_turmas: turmas.rows[0].n,
    total_disciplinas: disciplinas.rows[0].n,
    total_professores: professores.rows[0].n,
    total_atribuicoes: atribuicoes.rows[0].n,
    periodos_abertos: periodos.rows[0].n,
    avaliacoes_activas: avaliacoes.rows[0].n,
    resultados_pendentes: resultados.rows[0].n,
  }
}

// ─── CLASSES (grade_levels) ───────────────────────────────────────────────────
const listarClasses = async (tenantId, incluirInativos = false) => {
  const sql = incluirInativos
    ? 'SELECT * FROM grade_levels WHERE escola_id = ? ORDER BY activo DESC, ordem ASC'
    : 'SELECT * FROM grade_levels WHERE escola_id = ? AND activo = 1 ORDER BY ordem ASC'
  const r = await db.query(sql, [tenantId])
  return r.rows
}

const criarClasse = async (tenantId, dados) => {
  const { nome, ordem, nivel_ensino } = dados
  const r = await db.query(
    'INSERT INTO grade_levels (escola_id, nome, ordem, nivel_ensino) VALUES (?, ?, ?, ?)',
    [tenantId, nome, parseInt(ordem), nivel_ensino || 'Secundário']
  )
  const f = await db.query('SELECT * FROM grade_levels WHERE id = ?', [r.rows[0].insertId])
  return f.rows[0]
}

const atualizarClasse = async (tenantId, id, dados) => {
  const permitidos = ['nome', 'ordem', 'nivel_ensino', 'activo']
  const filtrado = Object.fromEntries(Object.entries(dados).filter(([k]) => permitidos.includes(k)))
  if (!Object.keys(filtrado).length) return
  const campos = Object.keys(filtrado).map(k => `${k} = ?`).join(', ')
  await db.query(`UPDATE grade_levels SET ${campos} WHERE id = ? AND escola_id = ?`, [...Object.values(filtrado), id, tenantId])
  const f = await db.query('SELECT * FROM grade_levels WHERE id = ?', [id])
  return f.rows[0]
}

const removerClasse = async (tenantId, id) => {
  await db.query('UPDATE grade_levels SET activo = 0 WHERE id = ? AND escola_id = ?', [id, tenantId])
}

// ─── SALAS ────────────────────────────────────────────────────────────────────
const listarSalas = async (tenantId, incluirInativos = false) => {
  const sql = incluirInativos
    ? 'SELECT * FROM salas WHERE escola_id = ? ORDER BY activo DESC, nome ASC'
    : 'SELECT * FROM salas WHERE escola_id = ? AND activo = 1 ORDER BY nome ASC'
  const r = await db.query(sql, [tenantId])
  return r.rows
}

const criarSala = async (tenantId, dados) => {
  const { codigo, nome, tipo, capacidade } = dados
  const r = await db.query(
    'INSERT INTO salas (escola_id, codigo, nome, tipo, capacidade) VALUES (?, ?, ?, ?, ?)',
    [tenantId, codigo || null, nome, tipo || 'Sala de Aula', parseInt(capacidade) || 40]
  )
  const f = await db.query('SELECT * FROM salas WHERE id = ?', [r.rows[0].insertId])
  return f.rows[0]
}

const atualizarSala = async (tenantId, id, dados) => {
  const permitidos = ['codigo', 'nome', 'tipo', 'capacidade', 'activo']
  const filtrado = Object.fromEntries(Object.entries(dados).filter(([k]) => permitidos.includes(k)))
  if (!Object.keys(filtrado).length) return
  const campos = Object.keys(filtrado).map(k => `${k} = ?`).join(', ')
  await db.query(`UPDATE salas SET ${campos} WHERE id = ? AND escola_id = ?`, [...Object.values(filtrado), id, tenantId])
  const f = await db.query('SELECT * FROM salas WHERE id = ?', [id])
  return f.rows[0]
}

const removerSala = async (tenantId, id) => {
  await db.query('UPDATE salas SET activo = 0 WHERE id = ? AND escola_id = ?', [id, tenantId])
}

// ─── TURMAS ───────────────────────────────────────────────────────────────────
const listarTurmas = async (tenantId, incluirInativos = false) => {
  const r = await db.query(
    `SELECT cg.*, gl.nome AS classe_nome, gl.nivel_ensino,
            s.nome AS sala_nome,
            COUNT(am.id) AS total_alunos
     FROM class_groups cg
     LEFT JOIN grade_levels gl ON cg.grade_level_id = gl.id
     LEFT JOIN salas s ON cg.room_id = s.id
     LEFT JOIN aluno_matriculas am ON am.class_group_id = cg.id AND am.status NOT IN ('cancelado')
       AND am.aluno_id NOT IN (SELECT id FROM alunos WHERE status IN ('inactivo','transferido','desistente'))
     WHERE cg.escola_id = ? ${incluirInativos ? '' : 'AND cg.activo = 1'}
     GROUP BY cg.id, gl.id, gl.nome, gl.nivel_ensino, s.nome
     ORDER BY cg.activo DESC, gl.ordem ASC, cg.nome ASC`,
    [tenantId]
  )
  return r.rows
}

const criarTurma = async (tenantId, dados) => {
  const { grade_level_id, room_id, nome, turno, capacidade, ano_lectivo, professor_director_id } = dados
  const r = await db.query(
    `INSERT INTO class_groups (escola_id, grade_level_id, room_id, nome, turno, capacidade, ano_lectivo, professor_director_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [tenantId, grade_level_id, room_id || null, nome, turno || 'Manhã', parseInt(capacidade) || 40, ano_lectivo || await anoDaEscola(tenantId), professor_director_id || null]
  )
  const id = r.rows[0].insertId
  const f = await db.query(
    `SELECT cg.*, gl.nome AS classe_nome, s.nome AS sala_nome
     FROM class_groups cg LEFT JOIN grade_levels gl ON cg.grade_level_id = gl.id LEFT JOIN salas s ON cg.room_id = s.id
     WHERE cg.id = ?`, [id]
  )
  return f.rows[0]
}

const atualizarTurma = async (tenantId, id, dados) => {
  const permitidos = ['nome','turno','capacidade','ano_lectivo','room_id','grade_level_id','professor_director_id','activo']
  const filtrado = Object.fromEntries(Object.entries(dados).filter(([k]) => permitidos.includes(k)))
  if (!Object.keys(filtrado).length) return
  const campos = Object.keys(filtrado).map(k => `${k} = ?`).join(', ')
  await db.query(`UPDATE class_groups SET ${campos} WHERE id = ? AND escola_id = ?`, [...Object.values(filtrado), id, tenantId])
  const f = await db.query(`SELECT cg.*, gl.nome AS classe_nome FROM class_groups cg LEFT JOIN grade_levels gl ON cg.grade_level_id = gl.id WHERE cg.id = ?`, [id])
  return f.rows[0]
}

const removerTurma = async (tenantId, id) => {
  await db.query('UPDATE class_groups SET activo = 0 WHERE id = ? AND escola_id = ?', [id, tenantId])
}

// ─── DISCIPLINAS ──────────────────────────────────────────────────────────────
const listarDisciplinas = async (tenantId) => {
  // classes_nomes agrega, por disciplina, todas as classes ligadas via
  // planos_curriculares (uma disciplina pode servir varias classes) — o
  // JOIN a grade_levels directo em subjects.grade_level_id fica so como
  // referencia legada/principal (classe_nome), para dados criados antes
  // desta funcionalidade existir.
  const r = await db.query(
    `SELECT s.*, gl.nome AS classe_nome,
            STRING_AGG(DISTINCT gl2.nome, ', ' ORDER BY gl2.nome) AS classes_nomes,
            ARRAY_AGG(DISTINCT pc.grade_level_id) FILTER (WHERE pc.grade_level_id IS NOT NULL) AS classes_ids
     FROM subjects s
     LEFT JOIN grade_levels gl ON s.grade_level_id = gl.id
     LEFT JOIN planos_curriculares pc ON pc.subject_id = s.id
     LEFT JOIN grade_levels gl2 ON gl2.id = pc.grade_level_id
     WHERE s.escola_id = ? AND s.activo = 1
     GROUP BY s.id, gl.nome
     ORDER BY s.nome ASC`,
    [tenantId]
  )
  return r.rows
}

const criarDisciplina = async (tenantId, dados) => {
  const { nome, codigo, grade_level_id, grade_level_ids, carga_horaria } = dados
  const cargaFinal = parseInt(carga_horaria) || 4
  // Aceita uma unica classe (grade_level_id, retrocompat) ou varias
  // (grade_level_ids) — uma disciplina pode ser leccionada em mais do
  // que uma classe.
  const ids = Array.isArray(grade_level_ids) && grade_level_ids.length
    ? [...new Set(grade_level_ids.map(Number).filter(Boolean))]
    : (grade_level_id ? [Number(grade_level_id)] : [])

  const r = await db.query(
    'INSERT INTO subjects (escola_id, nome, codigo, grade_level_id, carga_horaria) VALUES (?, ?, ?, ?, ?)',
    [tenantId, nome, codigo || null, ids[0] || null, cargaFinal]
  )
  const subjectId = r.rows[0].insertId

  for (const glId of ids) {
    await db.query(
      `INSERT INTO planos_curriculares (escola_id, grade_level_id, subject_id, carga_horaria)
       VALUES (?, ?, ?, ?)`,
      [tenantId, glId, subjectId, cargaFinal]
    )
  }

  const f = await db.query('SELECT s.*, gl.nome AS classe_nome FROM subjects s LEFT JOIN grade_levels gl ON s.grade_level_id = gl.id WHERE s.id = ?', [subjectId])
  return f.rows[0]
}

const atualizarDisciplina = async (tenantId, id, dados) => {
  const permitidos = ['nome','codigo','grade_level_id','carga_horaria','activo']
  const filtrado = Object.fromEntries(Object.entries(dados).filter(([k]) => permitidos.includes(k)))
  if (!Object.keys(filtrado).length) return
  const campos = Object.keys(filtrado).map(k => `${k} = ?`).join(', ')
  await db.query(`UPDATE subjects SET ${campos} WHERE id = ? AND escola_id = ?`, [...Object.values(filtrado), id, tenantId])
  const f = await db.query('SELECT s.*, gl.nome AS classe_nome FROM subjects s LEFT JOIN grade_levels gl ON s.grade_level_id = gl.id WHERE s.id = ?', [id])
  return f.rows[0]
}

const removerDisciplina = async (tenantId, id) => {
  await db.query('UPDATE subjects SET activo = 0 WHERE id = ? AND escola_id = ?', [id, tenantId])
}

// ─── ATRIBUIÇÕES ──────────────────────────────────────────────────────────────
const listarAtribuicoes = async (tenantId, { ano_lectivo } = {}) => {
  let where = 'ta.escola_id = ? AND ta.activo = 1'
  const params = [tenantId]
  if (ano_lectivo) { where += ' AND ta.ano_lectivo = ?'; params.push(ano_lectivo) }
  const r = await db.query(
    `SELECT ta.*,
            u.nome AS professor_nome, u.email AS professor_email,
            cg.nome AS turma_nome, cg.turno, cg.ano_lectivo AS turma_ano,
            gl.nome AS classe_nome,
            s.nome AS disciplina_nome, s.codigo AS disciplina_codigo
     FROM teaching_assignments ta
     JOIN utilizadores u ON ta.professor_id = u.id
     JOIN class_groups cg ON ta.class_group_id = cg.id
     JOIN grade_levels gl ON cg.grade_level_id = gl.id
     JOIN subjects s ON ta.subject_id = s.id
     WHERE ${where}
     ORDER BY gl.ordem ASC, cg.nome ASC, s.nome ASC`,
    params
  )
  return r.rows
}

const criarAtribuicao = async (tenantId, dados) => {
  const { professor_id, class_group_id, subject_id, ano_lectivo, carga_horaria } = dados
  const existe = await db.query(
    'SELECT id FROM teaching_assignments WHERE escola_id = ? AND professor_id = ? AND class_group_id = ? AND subject_id = ? AND ano_lectivo = ? AND activo = 1',
    [tenantId, professor_id, class_group_id, subject_id, ano_lectivo]
  )
  if (existe.rows.length) throw new Error('Esta atribuição já existe')
  const r = await db.query(
    'INSERT INTO teaching_assignments (escola_id, professor_id, class_group_id, subject_id, ano_lectivo, carga_horaria) VALUES (?, ?, ?, ?, ?, ?)',
    [tenantId, professor_id, class_group_id, subject_id, ano_lectivo, carga_horaria || 4]
  )
  const f = await db.query(
    `SELECT ta.*, u.nome AS professor_nome, cg.nome AS turma_nome, s.nome AS disciplina_nome
     FROM teaching_assignments ta
     JOIN utilizadores u ON ta.professor_id = u.id JOIN class_groups cg ON ta.class_group_id = cg.id JOIN subjects s ON ta.subject_id = s.id
     WHERE ta.id = ?`,
    [r.rows[0].insertId]
  )
  return f.rows[0]
}

const atualizarAtribuicao = async (tenantId, id, dados) => {
  const permitidos = ['carga_horaria']
  const filtrado = Object.fromEntries(Object.entries(dados).filter(([k]) => permitidos.includes(k)))
  if (!Object.keys(filtrado).length) return
  const campos = Object.keys(filtrado).map(k => `${k} = ?`).join(', ')
  await db.query(`UPDATE teaching_assignments SET ${campos} WHERE id = ? AND escola_id = ?`, [...Object.values(filtrado), id, tenantId])
  const f = await db.query(`SELECT ta.*, u.nome AS professor_nome, cg.nome AS turma_nome, s.nome AS disciplina_nome FROM teaching_assignments ta JOIN utilizadores u ON ta.professor_id = u.id JOIN class_groups cg ON ta.class_group_id = cg.id JOIN subjects s ON ta.subject_id = s.id WHERE ta.id = ?`, [id])
  return f.rows[0]
}

const removerAtribuicao = async (tenantId, id) => {
  await db.query('UPDATE teaching_assignments SET activo = 0 WHERE id = ? AND escola_id = ?', [id, tenantId])
}

// Inclui quem tem "professor" como portal adicional (ex: um funcionário da
// secretaria que também lecciona) -- senão não podia receber turmas.
const listarProfessores = async (tenantId) => {
  const r = await db.query(
    `SELECT u.id, u.nome, u.email FROM utilizadores u
     WHERE u.escola_id = ? AND u.activo = 1 AND ${SQL_TEM_PORTAL} ORDER BY u.nome ASC`,
    [tenantId, ['professor'], ['professor']]
  )
  return r.rows
}

// Lista TODOS os professores cadastrados pelo RH (tabela funcionarios), tenham ou não
// acesso ao sistema, com a respectiva situação de acesso e as turmas atribuídas
// (só é possível atribuir turmas a quem já tem acesso, porque teaching_assignments
// referencia utilizadores.id).
const listarProfessoresCompleto = async (tenantId) => {
  const r = await db.query(
    `SELECT f.id AS funcionario_id, f.nome, f.email, f.telefone, f.estado,
            c.nome AS cargo_nome, d.nome AS departamento_nome,
            u.id AS utilizador_id, u.codigo AS utilizador_codigo, u.activo AS utilizador_activo,
            COUNT(DISTINCT ta.id) AS total_turmas,
            STRING_AGG(DISTINCT cg.nome, ', ' ORDER BY cg.nome) AS turmas_nomes
     FROM funcionarios f
     LEFT JOIN cargos c ON f.cargo_id = c.id
     LEFT JOIN departamentos d ON f.departamento_id = d.id
     LEFT JOIN utilizadores u ON f.utilizador_id = u.id
     LEFT JOIN teaching_assignments ta ON ta.professor_id = u.id AND ta.activo = 1
     LEFT JOIN class_groups cg ON ta.class_group_id = cg.id
     WHERE f.escola_id = ? AND f.role = 'professor'
     GROUP BY f.id, c.nome, d.nome, u.id, u.codigo, u.activo
     ORDER BY f.nome ASC`,
    [tenantId]
  )
  return r.rows
}

// ─── PERÍODOS LECTIVOS ────────────────────────────────────────────────────────
// Fecho automático: a data_fim e' a previsao de encerramento do lancamento de
// notas, por isso o periodo fecha-se sozinho quando essa data passa -- nunca
// inferido para o lado contrario (reabrir e' sempre uma decisao humana). Se o
// Pedagogico reabrir deliberadamente um periodo cuja data_fim ja passou, isso
// fica registado em reaberto_em e essa decisao e' respeitada (nao volta a
// fechar sozinho); edita a data_fim para um valor futuro reactiva o fecho
// automatico normalmente.
const fecharPeriodosVencidos = async (tenantId) => {
  await db.query(
    `UPDATE periodos_lectivos
     SET status = 'fechado'
     WHERE escola_id = ? AND status = 'aberto' AND data_fim IS NOT NULL AND data_fim < CURRENT_DATE
       AND (reaberto_em IS NULL OR reaberto_em::date < data_fim)`,
    [tenantId]
  )
}

const listarPeriodos = async (tenantId, { ano_lectivo } = {}) => {
  await fecharPeriodosVencidos(tenantId)
  let where = 'escola_id = ?'
  const params = [tenantId]
  if (ano_lectivo) { where += ' AND ano_lectivo = ?'; params.push(ano_lectivo) }
  const r = await db.query(`SELECT * FROM periodos_lectivos WHERE ${where} ORDER BY ano_lectivo DESC, tipo ASC`, params)
  return r.rows
}

const criarPeriodo = async (tenantId, dados) => {
  const { nome, ano_lectivo, tipo, data_inicio, data_fim, nota_minima, frequencia_minima } = dados
  if (!data_inicio || !data_fim) {
    const err = new Error('Data de início e data de fim são obrigatórias — a data de fim determina o fecho automático do período.')
    err.status = 400
    throw err
  }
  const r = await db.query(
    `INSERT INTO periodos_lectivos (escola_id, nome, ano_lectivo, tipo, data_inicio, data_fim, nota_minima, frequencia_minima)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [tenantId, nome, ano_lectivo, tipo || '1_trimestre', data_inicio, data_fim, nota_minima || 10.0, frequencia_minima || 75.0]
  )
  const f = await db.query('SELECT * FROM periodos_lectivos WHERE id = ?', [r.rows[0].insertId])
  return f.rows[0]
}

const atualizarPeriodo = async (tenantId, id, dados) => {
  const permitidos = ['nome','data_inicio','data_fim','nota_minima','frequencia_minima']
  const filtrado = Object.fromEntries(Object.entries(dados).filter(([k]) => permitidos.includes(k)))
  if (!Object.keys(filtrado).length) return
  if (('data_inicio' in filtrado && !filtrado.data_inicio) || ('data_fim' in filtrado && !filtrado.data_fim)) {
    const err = new Error('Data de início e data de fim são obrigatórias.')
    err.status = 400
    throw err
  }
  const campos = Object.keys(filtrado).map(k => `${k} = ?`).join(', ')
  await db.query(`UPDATE periodos_lectivos SET ${campos} WHERE id = ? AND escola_id = ? AND status = 'aberto'`, [...Object.values(filtrado), id, tenantId])
  const f = await db.query('SELECT * FROM periodos_lectivos WHERE id = ?', [id])
  return f.rows[0]
}

// Fecho manual -- disponivel em qualquer momento, antes ou depois da
// data_fim prevista; nunca retirado ao Pedagogico mesmo com o fecho
// automatico activo.
const fecharPeriodo = async (tenantId, id) => {
  const p = await db.query('SELECT * FROM periodos_lectivos WHERE id = ? AND escola_id = ?', [id, tenantId])
  if (!p.rows.length) throw new Error('Período não encontrado')
  if (p.rows[0].status === 'fechado') throw new Error('Período já está fechado')
  await db.query("UPDATE periodos_lectivos SET status = 'fechado', reaberto_em = NULL WHERE id = ? AND escola_id = ?", [id, tenantId])
  return { message: 'Período fechado com sucesso' }
}

const reabrirPeriodo = async (tenantId, id) => {
  await db.query("UPDATE periodos_lectivos SET status = 'aberto', reaberto_em = NOW() WHERE id = ? AND escola_id = ?", [id, tenantId])
  return { message: 'Período reaberto' }
}

// ─── ANO LECTIVO ─────────────────────────────────────────────────────────────
// Quem fecha o ano é o Pedagógico. Ao encerrar: as turmas desse ano ficam
// inactivas (nunca apagadas), os alunos saem delas (o histórico fica em
// aluno_matriculas) e a escola passa ao ano seguinte. Sem turma, o aluno não
// recebe cobranças novas até voltar a ser matriculado; as dívidas mantêm-se.
const anoDaEscola = async (tenantId) => {
  const r = await db.query('SELECT ano_lectivo FROM escolas WHERE id = ?', [tenantId])
  return String(r.rows[0]?.ano_lectivo || '')
}

const estadoAnoLectivo = async (tenantId) => {
  await fecharPeriodosVencidos(tenantId)
  const ano = await anoDaEscola(tenantId)
  const [turmas, alunos, abertos] = await Promise.all([
    db.query('SELECT COUNT(*) AS n FROM class_groups WHERE escola_id = ? AND activo = 1 AND ano_lectivo <= ?', [tenantId, ano]),
    db.query(
      `SELECT COUNT(*) AS n FROM alunos a JOIN class_groups cg ON cg.id = a.class_group_id
       WHERE a.escola_id = ? AND cg.ano_lectivo <= ? AND a.status IN ('activo','suspenso')`, [tenantId, ano]),
    db.query("SELECT nome FROM periodos_lectivos WHERE escola_id = ? AND status = 'aberto' AND ano_lectivo <= ? ORDER BY tipo", [tenantId, ano]),
  ])
  return {
    ano,
    proximo: /^\d{4}$/.test(ano) ? String(Number(ano) + 1) : null,
    turmas: Number(turmas.rows[0].n),
    alunos: Number(alunos.rows[0].n),
    periodos_abertos: abertos.rows.map(p => p.nome),
  }
}

const encerrarAnoLectivo = async (tenantId, { ano } = {}) => {
  const estado = await estadoAnoLectivo(tenantId)
  const erro = (msg) => Object.assign(new Error(msg), { status: 409 })
  // O ano vem do pedido para um duplo clique não encerrar dois anos seguidos.
  if (String(ano) !== estado.ano) throw erro(`O ano lectivo em curso é ${estado.ano}. Actualize a página.`)
  if (!estado.proximo) throw erro('O ano lectivo da escola não está no formato esperado (ex: 2026).')
  if (estado.periodos_abertos.length) throw erro(`Feche primeiro os períodos abertos: ${estado.periodos_abertos.join(', ')}.`)

  const client = await db.pool.connect()
  try {
    await client.query('BEGIN')
    // Garante o histórico de quem está numa turma sem registo de matrícula.
    await client.query(
      `INSERT INTO aluno_matriculas (escola_id, aluno_id, class_group_id, ano_lectivo, status)
       SELECT a.escola_id, a.id, cg.id, cg.ano_lectivo, 'activo'
       FROM alunos a JOIN class_groups cg ON cg.id = a.class_group_id
       WHERE a.escola_id = $1 AND cg.ano_lectivo <= $2 AND a.status IN ('activo','suspenso')
         AND NOT EXISTS (SELECT 1 FROM aluno_matriculas m WHERE m.aluno_id = a.id AND m.class_group_id = cg.id AND m.status <> 'cancelado')`,
      [tenantId, estado.ano])
    await client.query(
      `UPDATE alunos SET class_group_id = NULL
       WHERE escola_id = $1 AND class_group_id IN (SELECT id FROM class_groups WHERE escola_id = $1 AND ano_lectivo <= $2)`,
      [tenantId, estado.ano])
    await client.query('UPDATE class_groups SET activo = 0 WHERE escola_id = $1 AND ano_lectivo <= $2', [tenantId, estado.ano])
    await client.query('UPDATE escolas SET ano_lectivo = $2 WHERE id = $1', [tenantId, estado.proximo])
    await client.query('COMMIT')
  } catch (err) {
    await client.query('ROLLBACK')
    throw err
  } finally {
    client.release()
  }
  return { encerrado: estado.ano, ano: estado.proximo, turmas: estado.turmas, alunos: estado.alunos }
}

// ─── PLANOS CURRICULARES ──────────────────────────────────────────────────────
const listarPlanosCurriculares = async (tenantId, { grade_level_id, ano_lectivo } = {}) => {
  let where = 'pc.escola_id = ?'
  const params = [tenantId]
  if (grade_level_id) { where += ' AND pc.grade_level_id = ?'; params.push(grade_level_id) }
  if (ano_lectivo) { where += ' AND pc.ano_lectivo = ?'; params.push(ano_lectivo) }
  const r = await db.query(
    `SELECT pc.*, gl.nome AS classe_nome, s.nome AS disciplina_nome, s.codigo AS disciplina_codigo
     FROM planos_curriculares pc
     JOIN grade_levels gl ON pc.grade_level_id = gl.id
     JOIN subjects s ON pc.subject_id = s.id
     WHERE ${where}
     ORDER BY gl.ordem ASC, s.nome ASC`,
    params
  )
  return r.rows
}

const criarPlanoCurricular = async (tenantId, dados) => {
  const { grade_level_id, subject_id, tipo, carga_horaria, ano_lectivo } = dados
  const r = await db.query(
    `INSERT INTO planos_curriculares (escola_id, grade_level_id, subject_id, tipo, carga_horaria, ano_lectivo)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (escola_id, grade_level_id, subject_id, ano_lectivo) DO UPDATE SET tipo = EXCLUDED.tipo, carga_horaria = EXCLUDED.carga_horaria`,
    [tenantId, grade_level_id, subject_id, tipo || 'obrigatoria', carga_horaria || 4, ano_lectivo || null]
  )
  const f = await db.query(
    `SELECT pc.*, gl.nome AS classe_nome, s.nome AS disciplina_nome FROM planos_curriculares pc
     JOIN grade_levels gl ON pc.grade_level_id = gl.id JOIN subjects s ON pc.subject_id = s.id
     WHERE pc.id = ? OR (pc.escola_id = ? AND pc.grade_level_id = ? AND pc.subject_id = ?)`,
    [r.rows[0].insertId || 0, tenantId, grade_level_id, subject_id]
  )
  return f.rows[0]
}

const removerPlanoCurricular = async (tenantId, id) => {
  await db.query('DELETE FROM planos_curriculares WHERE id = ? AND escola_id = ?', [id, tenantId])
}

// ─── AVALIAÇÕES ───────────────────────────────────────────────────────────────
const listarAvaliacoes = async (tenantId, { periodo_id, class_group_id, subject_id } = {}) => {
  let where = 'a.escola_id = ?'
  const params = [tenantId]
  if (periodo_id) { where += ' AND a.periodo_id = ?'; params.push(periodo_id) }
  if (class_group_id) { where += ' AND a.class_group_id = ?'; params.push(class_group_id) }
  if (subject_id) { where += ' AND a.subject_id = ?'; params.push(subject_id) }
  const r = await db.query(
    `SELECT a.*,
            s.nome AS disciplina_nome,
            cg.nome AS turma_nome,
            p.nome AS periodo_nome, p.tipo AS periodo_tipo
     FROM avaliacoes a
     LEFT JOIN subjects s ON a.subject_id = s.id
     LEFT JOIN class_groups cg ON a.class_group_id = cg.id
     LEFT JOIN periodos_lectivos p ON a.periodo_id = p.id
     WHERE ${where}
     ORDER BY a.data_programada ASC, a.nome ASC`,
    params
  )
  return r.rows
}

const criarAvaliacao = async (tenantId, dados) => {
  const { nome, tipo, subject_id, class_group_id, periodo_id, peso, data_programada } = dados
  const r = await db.query(
    `INSERT INTO avaliacoes (escola_id, nome, tipo, subject_id, class_group_id, periodo_id, peso, data_programada)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [tenantId, nome, tipo || 'teste', subject_id || null, class_group_id || null, periodo_id || null, peso || 100, data_programada || null]
  )
  const f = await db.query(
    `SELECT a.*, s.nome AS disciplina_nome, cg.nome AS turma_nome, p.nome AS periodo_nome
     FROM avaliacoes a LEFT JOIN subjects s ON a.subject_id = s.id LEFT JOIN class_groups cg ON a.class_group_id = cg.id LEFT JOIN periodos_lectivos p ON a.periodo_id = p.id
     WHERE a.id = ?`,
    [r.rows[0].insertId]
  )
  return f.rows[0]
}

const atualizarAvaliacao = async (tenantId, id, dados) => {
  const permitidos = ['nome','tipo','subject_id','class_group_id','periodo_id','peso','data_programada','status']
  const filtrado = Object.fromEntries(Object.entries(dados).filter(([k]) => permitidos.includes(k)))
  if (!Object.keys(filtrado).length) return
  const campos = Object.keys(filtrado).map(k => `${k} = ?`).join(', ')
  await db.query(`UPDATE avaliacoes SET ${campos} WHERE id = ? AND escola_id = ?`, [...Object.values(filtrado), id, tenantId])
  const f = await db.query(`SELECT a.*, s.nome AS disciplina_nome, cg.nome AS turma_nome FROM avaliacoes a LEFT JOIN subjects s ON a.subject_id = s.id LEFT JOIN class_groups cg ON a.class_group_id = cg.id WHERE a.id = ?`, [id])
  return f.rows[0]
}

const removerAvaliacao = async (tenantId, id) => {
  await db.query('DELETE FROM avaliacoes WHERE id = ? AND escola_id = ?', [id, tenantId])
}

// ─── VALIDAÇÃO DE NOTAS ───────────────────────────────────────────────────────
const listarValidacaoNotas = async (tenantId, { class_group_id, disciplina_id, trimestre } = {}) => {
  await fecharPeriodosVencidos(tenantId)
  let where = 'n.escola_id = ?'
  const params = [tenantId]
  if (class_group_id) { where += ' AND n.turma_id = ?'; params.push(class_group_id) }
  else where += ' AND n.ano_lectivo = (SELECT e.ano_lectivo FROM escolas e WHERE e.id = n.escola_id)'
  if (disciplina_id) { where += ' AND n.disciplina_id = ?'; params.push(disciplina_id) }
  if (trimestre) { where += ' AND n.trimestre = ?'; params.push(trimestre) }

  const r = await db.query(
    `SELECT n.turma_id, n.disciplina_id, n.trimestre,
            cg.nome AS turma_nome, s.nome AS disciplina_nome,
            COUNT(DISTINCT n.aluno_id) AS total_alunos_com_notas,
            COUNT(n.id) AS total_notas,
            -- media/min/max sobre a Media do trimestre de cada aluno (regra ACS/AP)
            (SELECT ROUND(AVG(v.media_trimestral), 1) FROM v_notas_trimestrais v WHERE v.escola_id = n.escola_id
               AND v.turma_id = n.turma_id AND v.disciplina_id = n.disciplina_id AND v.trimestre = n.trimestre) AS media_turma,
            (SELECT MIN(v.media_trimestral) FROM v_notas_trimestrais v WHERE v.escola_id = n.escola_id
               AND v.turma_id = n.turma_id AND v.disciplina_id = n.disciplina_id AND v.trimestre = n.trimestre) AS nota_min,
            (SELECT MAX(v.media_trimestral) FROM v_notas_trimestrais v WHERE v.escola_id = n.escola_id
               AND v.turma_id = n.turma_id AND v.disciplina_id = n.disciplina_id AND v.trimestre = n.trimestre) AS nota_max,
            (SELECT COUNT(*) FROM v_notas_trimestrais v WHERE v.escola_id = n.escola_id AND v.media_trimestral IS NOT NULL
               AND v.turma_id = n.turma_id AND v.disciplina_id = n.disciplina_id AND v.trimestre = n.trimestre) AS alunos_com_media,
            l.id AS lancamento_id, COALESCE(l.estado, 'aberto') AS lancamento_estado,
            l.submetido_em, up.nome AS submetido_por_nome,
            ta.professor_id, prof.nome AS professor_nome
     FROM notas n
     LEFT JOIN subjects s ON n.disciplina_id = s.id
     LEFT JOIN class_groups cg ON n.turma_id = cg.id
     LEFT JOIN lancamentos_notas l ON l.escola_id = n.escola_id AND l.class_group_id = n.turma_id
       AND l.subject_id = n.disciplina_id AND l.trimestre = n.trimestre
     LEFT JOIN utilizadores up ON l.submetido_por = up.id
     LEFT JOIN teaching_assignments ta ON ta.escola_id = n.escola_id AND ta.class_group_id = n.turma_id
       AND ta.subject_id = n.disciplina_id AND ta.activo = 1
     LEFT JOIN utilizadores prof ON ta.professor_id = prof.id
     WHERE ${where}
     GROUP BY n.escola_id, n.turma_id, n.disciplina_id, n.trimestre, cg.nome, s.nome,
              l.id, l.estado, l.submetido_em, up.nome, ta.professor_id, prof.nome
     ORDER BY n.trimestre ASC, s.nome ASC`,
    params
  )
  return r.rows
}

// Pauta completa de uma turma/disciplina/trimestre -- usada para o
// Pedagógico expandir uma linha da Validação de Notas e ver o lançamento
// inteiro (todos os alunos, todos os tipos de nota lançados pelo professor,
// média individual), em vez de apenas o agregado da turma. `tipos` traz as
// colunas a desenhar (dinâmicas, porque o professor define-as livremente).
const obterPautaValidacao = async (tenantId, { class_group_id, disciplina_id, trimestre }) => {
  const alunos = await db.query(
    `SELECT a.id, a.nome, a.numero_matricula
     FROM aluno_matriculas am JOIN alunos a ON am.aluno_id = a.id
     WHERE am.class_group_id = ? AND a.escola_id = ? AND am.status NOT IN ('cancelado') AND a.status NOT IN ('inactivo','transferido','desistente')
     ORDER BY a.nome ASC`,
    [class_group_id, tenantId]
  )

  const notas = await db.query(
    `SELECT v.aluno_id, v.acs1, v.acs2, v.ap FROM v_notas_trimestrais v
     WHERE v.escola_id = ? AND v.turma_id = ? AND v.disciplina_id = ? AND v.trimestre = ?`,
    [tenantId, class_group_id, disciplina_id, trimestre]
  )

  // Colunas fixas da regra de avaliacao: ACS 1, ACS 2, AP (+ medias calculadas)
  const porAluno = Object.fromEntries(notas.rows.map(n => [n.aluno_id, calcularTrimestre(n)]))
  const alunosComNotas = alunos.rows.map(a => {
    const t = porAluno[a.id] || calcularTrimestre({})
    return { ...a, notas: { acs1: t.acs1, acs2: t.acs2, ap: t.ap }, media_acs: t.media_acs, media: t.media_trimestral }
  })

  return { tipos: TIPOS_AVALIACAO, alunos: alunosComNotas }
}

// Devolve o lançamento a reabrir explicitamente ao Pedagógico -- nunca o
// próprio professor. Regista quem reabriu e porquê, para fiscalização.
const reabrirLancamentoNotas = async (tenantId, id, userId, motivo) => {
  const r = await db.query('SELECT id FROM lancamentos_notas WHERE id = ? AND escola_id = ?', [id, tenantId])
  if (!r.rows[0]) throw new Error('Lançamento não encontrado')
  await db.query(
    `UPDATE lancamentos_notas SET estado = 'aberto', reaberto_em = NOW(), reaberto_por = ?, motivo_reabertura = ?
     WHERE id = ? AND escola_id = ?`,
    [userId, motivo || null, id, tenantId]
  )
  const f = await db.query('SELECT * FROM lancamentos_notas WHERE id = ?', [id])
  return f.rows[0]
}

const _reabrirPorIds = async (tenantId, userId, ids, motivo) => {
  if (!ids.length) return { reabertos: 0 }
  await db.query(
    `UPDATE lancamentos_notas SET estado = 'aberto', reaberto_em = NOW(), reaberto_por = ?, motivo_reabertura = ?
     WHERE escola_id = ? AND id = ANY(?)`,
    [userId, motivo || null, tenantId, ids]
  )
  return { reabertos: ids.length }
}

// Reabertura em massa: todos os lançamentos submetidos de um trimestre (e,
// opcionalmente, um ano lectivo específico) de uma só vez -- para quando o
// Pedagógico quer reabrir o trimestre inteiro em vez de turma a turma.
const reabrirLancamentosEmMassa = async (tenantId, userId, { trimestre, ano_lectivo, motivo }) => {
  if (!trimestre) throw new Error('Trimestre é obrigatório')
  let where = "l.escola_id = ? AND l.trimestre = ? AND l.estado = 'submetido'"
  const params = [tenantId, trimestre]
  if (ano_lectivo) { where += ' AND cg.ano_lectivo = ?'; params.push(ano_lectivo) }
  const alvo = await db.query(
    `SELECT l.id FROM lancamentos_notas l JOIN class_groups cg ON l.class_group_id = cg.id WHERE ${where}`,
    params
  )
  return _reabrirPorIds(tenantId, userId, alvo.rows.map(r => r.id), motivo)
}

// Reabertura por professor: todas as turmas/disciplinas que esse professor
// lecciona (teaching_assignments) num trimestre (e ano lectivo, opcional) que
// estejam submetidas -- sem ter de reabrir uma a uma na Validação de Notas.
const reabrirLancamentosPorProfessor = async (tenantId, userId, { professor_id, trimestre, ano_lectivo, motivo }) => {
  if (!professor_id) throw new Error('Professor é obrigatório')
  if (!trimestre) throw new Error('Trimestre é obrigatório')
  let where = "ta.escola_id = ? AND ta.professor_id = ? AND ta.activo = 1 AND l.trimestre = ? AND l.estado = 'submetido'"
  const params = [tenantId, professor_id, trimestre]
  if (ano_lectivo) { where += ' AND ta.ano_lectivo = ?'; params.push(ano_lectivo) }
  const alvo = await db.query(
    `SELECT DISTINCT l.id FROM teaching_assignments ta
     JOIN lancamentos_notas l ON l.class_group_id = ta.class_group_id AND l.subject_id = ta.subject_id AND l.escola_id = ta.escola_id
     WHERE ${where}`,
    params
  )
  return _reabrirPorIds(tenantId, userId, alvo.rows.map(r => r.id), motivo)
}

const obterNotasAluno = async (tenantId, alunoId, { class_group_id, trimestre } = {}) => {
  let where = 'n.escola_id = ? AND n.aluno_id = ?'
  const params = [tenantId, alunoId]
  if (class_group_id) { where += ' AND n.turma_id = ?'; params.push(class_group_id) }
  else where += ' AND n.ano_lectivo = (SELECT e.ano_lectivo FROM escolas e WHERE e.id = n.escola_id)'
  if (trimestre) { where += ' AND n.trimestre = ?'; params.push(trimestre) }
  const r = await db.query(
    `SELECT n.*, s.nome AS disciplina_nome, a.nome AS aluno_nome
     FROM notas n LEFT JOIN subjects s ON n.disciplina_id = s.id JOIN alunos a ON n.aluno_id = a.id
     WHERE ${where} ORDER BY s.nome ASC, n.trimestre ASC`,
    params
  )
  return r.rows
}

// ─── FREQUÊNCIA ───────────────────────────────────────────────────────────────
const obterFrequencia = async (tenantId, { class_group_id, disciplina_id } = {}) => {
  let where = 'p.escola_id = ?'
  const params = [tenantId]
  if (class_group_id) { where += ' AND p.turma_id = ?'; params.push(class_group_id) }
  if (disciplina_id) { where += ' AND p.disciplina_id = ?'; params.push(disciplina_id) }

  const r = await db.query(
    `SELECT p.turma_id, p.disciplina_id, p.aluno_id,
            a.nome AS aluno_nome,
            s.nome AS disciplina_nome,
            COUNT(*) AS total_aulas,
            SUM(p.presente) AS presencas,
            SUM(CASE WHEN p.presente = 0 THEN 1 ELSE 0 END) AS faltas,
            SUM(p.justificada) AS faltas_justificadas,
            ROUND((SUM(p.presente) / COUNT(*)) * 100, 1) AS taxa_presenca
     FROM presencas p
     JOIN alunos a ON p.aluno_id = a.id
     LEFT JOIN subjects s ON p.disciplina_id = s.id
     WHERE ${where}
     GROUP BY p.turma_id, p.disciplina_id, p.aluno_id, a.nome, s.nome
     ORDER BY s.nome ASC, a.nome ASC`,
    params
  )
  return r.rows
}

// ─── CONSELHOS DE CLASSE ──────────────────────────────────────────────────────
const listarConselhos = async (tenantId, { class_group_id, periodo_id } = {}) => {
  let where = 'cc.escola_id = ?'
  const params = [tenantId]
  if (class_group_id) { where += ' AND cc.class_group_id = ?'; params.push(class_group_id) }
  if (periodo_id) { where += ' AND cc.periodo_id = ?'; params.push(periodo_id) }
  const r = await db.query(
    `SELECT cc.*,
            cg.nome AS turma_nome,
            gl.nome AS classe_nome,
            p.nome AS periodo_nome,
            u.nome AS criado_por_nome
     FROM conselhos_classe cc
     JOIN class_groups cg ON cc.class_group_id = cg.id
     JOIN grade_levels gl ON cg.grade_level_id = gl.id
     LEFT JOIN periodos_lectivos p ON cc.periodo_id = p.id
     LEFT JOIN utilizadores u ON cc.criado_por = u.id
     WHERE ${where}
     ORDER BY cc.criado_em DESC`,
    params
  )
  return r.rows
}

const criarConselho = async (tenantId, userId, dados) => {
  const { class_group_id, periodo_id, data, observacoes, decisoes, alunos_risco, origem } = dados
  const r = await db.query(
    `INSERT INTO conselhos_classe (escola_id, class_group_id, periodo_id, data, observacoes, decisoes, alunos_risco, criado_por, origem)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [tenantId, class_group_id, periodo_id || null, data || null, observacoes || null, decisoes || null, alunos_risco || null, userId, origem || null]
  )
  const f = await db.query(
    `SELECT cc.*, cg.nome AS turma_nome, p.nome AS periodo_nome
     FROM conselhos_classe cc JOIN class_groups cg ON cc.class_group_id = cg.id LEFT JOIN periodos_lectivos p ON cc.periodo_id = p.id
     WHERE cc.id = ?`,
    [r.rows[0].insertId]
  )
  return f.rows[0]
}

const atualizarConselho = async (tenantId, id, dados) => {
  const permitidos = ['data','observacoes','decisoes','alunos_risco','status']
  const filtrado = Object.fromEntries(Object.entries(dados).filter(([k]) => permitidos.includes(k)))
  if (!Object.keys(filtrado).length) return
  const campos = Object.keys(filtrado).map(k => `${k} = ?`).join(', ')
  await db.query(`UPDATE conselhos_classe SET ${campos} WHERE id = ? AND escola_id = ?`, [...Object.values(filtrado), id, tenantId])
  const f = await db.query('SELECT cc.*, cg.nome AS turma_nome FROM conselhos_classe cc JOIN class_groups cg ON cc.class_group_id = cg.id WHERE cc.id = ?', [id])
  return f.rows[0]
}

// ─── RESULTADOS FINAIS ────────────────────────────────────────────────────────
const calcularResultados = async (tenantId, { class_group_id, periodo_id }) => {
  if (!class_group_id || !periodo_id) throw new Error('Turma e período são obrigatórios')

  const periodo = await db.query('SELECT * FROM periodos_lectivos WHERE id = ? AND escola_id = ?', [periodo_id, tenantId])
  if (!periodo.rows.length) throw new Error('Período não encontrado')
  const p = periodo.rows[0]

  // Matriculas validas = todas excepto canceladas (o fluxo actual grava
  // 'activo'; antes so se procurava 'matriculado' e nenhum aluno entrava).
  const alunos = await db.query(
    `SELECT am.aluno_id, a.nome FROM aluno_matriculas am JOIN alunos a ON am.aluno_id = a.id
     WHERE am.class_group_id = ? AND am.escola_id = ? AND am.status NOT IN ('cancelado') AND a.status NOT IN ('inactivo','transferido','desistente')`,
    [class_group_id, tenantId]
  )

  // Periodo de trimestre -> media do trimestre (por disciplina); exame/recurso
  // -> media anual. A media do aluno e a media dessas medias por disciplina,
  // arredondada as unidades (regra unica em utils/avaliacao.js).
  const trimestre = { '1_trimestre': 1, '2_trimestre': 2, '3_trimestre': 3 }[p.tipo] || null

  let processados = 0
  for (const al of alunos.rows) {
    const notasRes = trimestre
      ? await db.query(
          'SELECT ROUND(AVG(media_trimestral)) AS media FROM v_notas_trimestrais WHERE escola_id = ? AND aluno_id = ? AND turma_id = ? AND trimestre = ? AND media_trimestral IS NOT NULL',
          [tenantId, al.aluno_id, class_group_id, trimestre])
      : await db.query(
          'SELECT ROUND(AVG(media_anual)) AS media FROM v_medias_anuais WHERE escola_id = ? AND aluno_id = ? AND turma_id = ?',
          [tenantId, al.aluno_id, class_group_id])
    const freqRes = await db.query(
      // *100.0 antes de dividir: SUM/COUNT de inteiros e divisao inteira em Postgres (dava sempre 0 ou 100)
      `SELECT ROUND(SUM(presente) * 100.0 / NULLIF(COUNT(*), 0), 1) AS taxa FROM presencas WHERE escola_id = ? AND aluno_id = ? AND turma_id = ?`,
      [tenantId, al.aluno_id, class_group_id]
    )
    // o driver pg devolve numeric como texto. null = sem dados: sem medias
    // concluidas o aluno fica 'pendente' (nunca reprovado por falta de notas
    // lancadas); sem presencas registadas o criterio de frequencia nao se
    // aplica (antes contava como 0% e reprovava toda a gente).
    const media = notasRes.rows[0].media === null ? null : Number(notasRes.rows[0].media)
    const freq = freqRes.rows[0].taxa === null ? null : Number(freqRes.rows[0].taxa)
    const nm = Number(p.nota_minima)
    let situacao = 'pendente'
    if (freq !== null && freq < Number(p.frequencia_minima)) situacao = 'reprovado'
    else if (media !== null) {
      if (media >= nm) situacao = 'aprovado'
      else if (media >= nm - 3) situacao = 'exame'
      else situacao = 'reprovado'
    }
    await db.query(
      `INSERT INTO resultados_finais (escola_id, aluno_id, class_group_id, periodo_id, media_final, frequencia_pct, situacao)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (escola_id, aluno_id, class_group_id, periodo_id) DO UPDATE SET media_final = EXCLUDED.media_final, frequencia_pct = EXCLUDED.frequencia_pct, situacao = EXCLUDED.situacao`,
      [tenantId, al.aluno_id, class_group_id, periodo_id, media, freq, situacao]
    )
    processados++
  }
  return { processados, total: alunos.rows.length }
}

const listarResultados = async (tenantId, { class_group_id, periodo_id, situacao } = {}) => {
  let where = 'rf.escola_id = ?'
  const params = [tenantId]
  if (class_group_id) { where += ' AND rf.class_group_id = ?'; params.push(class_group_id) }
  if (periodo_id) { where += ' AND rf.periodo_id = ?'; params.push(periodo_id) }
  if (situacao) { where += ' AND rf.situacao = ?'; params.push(situacao) }
  const r = await db.query(
    `SELECT rf.*,
            a.nome AS aluno_nome, a.numero_matricula,
            cg.nome AS turma_nome,
            p.nome AS periodo_nome, p.tipo AS periodo_tipo
     FROM resultados_finais rf
     JOIN alunos a ON rf.aluno_id = a.id
     JOIN class_groups cg ON rf.class_group_id = cg.id
     JOIN periodos_lectivos p ON rf.periodo_id = p.id
     WHERE ${where}
     ORDER BY a.nome ASC`,
    params
  )
  return r.rows
}

// ─── RELATÓRIOS ───────────────────────────────────────────────────────────────
const obterRelatorio = async (tenantId, tipo, { class_group_id, periodo_id, disciplina_id, ano_lectivo } = {}) => {
  if (tipo === 'desempenho_turma') {
    const r = await db.query(
      `SELECT cg.nome AS turma, gl.nome AS classe,
              COUNT(DISTINCT rf.aluno_id) AS total_alunos,
              ROUND(AVG(rf.media_final), 1) AS media_geral,
              SUM(CASE WHEN rf.situacao = 'aprovado' THEN 1 ELSE 0 END) AS aprovados,
              SUM(CASE WHEN rf.situacao = 'reprovado' THEN 1 ELSE 0 END) AS reprovados,
              SUM(CASE WHEN rf.situacao = 'exame' THEN 1 ELSE 0 END) AS exame,
              ROUND(SUM(CASE WHEN rf.situacao = 'aprovado' THEN 1 ELSE 0 END)/COUNT(*)*100, 1) AS taxa_aprovacao
       FROM resultados_finais rf
       JOIN class_groups cg ON rf.class_group_id = cg.id
       JOIN grade_levels gl ON cg.grade_level_id = gl.id
       WHERE rf.escola_id = ?
       ${periodo_id ? 'AND rf.periodo_id = ?' : ''}
       GROUP BY cg.id, cg.nome, gl.nome
       ORDER BY taxa_aprovacao DESC`,
      periodo_id ? [tenantId, periodo_id] : [tenantId]
    )
    return r.rows
  }

  if (tipo === 'desempenho_disciplina') {
    const r = await db.query(
      // Sobre a Media do trimestre de cada aluno (regra ACS/AP), nunca sobre notas soltas
      `SELECT s.nome AS disciplina,
              COUNT(v.media_trimestral) AS total_notas,
              ROUND(AVG(v.media_trimestral), 1) AS media,
              MIN(v.media_trimestral) AS nota_min,
              MAX(v.media_trimestral) AS nota_max,
              SUM(CASE WHEN v.media_trimestral >= 10 THEN 1 ELSE 0 END) AS acima_media
       FROM v_notas_trimestrais v
       JOIN subjects s ON v.disciplina_id = s.id
       WHERE v.escola_id = ? AND v.media_trimestral IS NOT NULL AND v.ano_lectivo = (SELECT e.ano_lectivo FROM escolas e WHERE e.id = v.escola_id)
       GROUP BY s.id, s.nome
       ORDER BY media DESC`,
      [tenantId]
    )
    return r.rows
  }

  if (tipo === 'frequencia_geral') {
    const r = await db.query(
      `SELECT cg.nome AS turma,
              a.nome AS aluno,
              COUNT(*) AS total_aulas,
              SUM(p.presente) AS presencas,
              ROUND((SUM(p.presente)/COUNT(*))*100, 1) AS taxa_presenca
       FROM presencas p
       JOIN alunos a ON p.aluno_id = a.id
       JOIN class_groups cg ON p.turma_id = cg.id
       WHERE p.escola_id = ?
       ${class_group_id ? 'AND p.turma_id = ?' : ''}
       GROUP BY cg.id, cg.nome, a.id, a.nome
       ORDER BY taxa_presenca ASC`,
      class_group_id ? [tenantId, class_group_id] : [tenantId]
    )
    return r.rows
  }

  if (tipo === 'taxa_aprovacao') {
    const r = await db.query(
      `SELECT p.nome AS periodo, p.tipo,
              COUNT(*) AS total,
              SUM(CASE WHEN rf.situacao = 'aprovado' THEN 1 ELSE 0 END) AS aprovados,
              SUM(CASE WHEN rf.situacao = 'reprovado' THEN 1 ELSE 0 END) AS reprovados,
              SUM(CASE WHEN rf.situacao = 'exame' THEN 1 ELSE 0 END) AS exame,
              ROUND(SUM(CASE WHEN rf.situacao = 'aprovado' THEN 1 ELSE 0 END)/COUNT(*)*100, 1) AS taxa
       FROM resultados_finais rf
       JOIN periodos_lectivos p ON rf.periodo_id = p.id
       WHERE rf.escola_id = ?
       GROUP BY p.id, p.nome, p.tipo
       ORDER BY p.criado_em DESC`,
      [tenantId]
    )
    return r.rows
  }

  return []
}

// ─── RANKING ──────────────────────────────────────────────────────────────────
const obterRanking = async (tenantId, { class_group_id, periodo_id } = {}) => {
  // Com trimestre: media das Medias do trimestre por disciplina; sem
  // trimestre: media das medias anuais. Sempre arredondada as unidades.
  let where = 'v.escola_id = ?'
  const params = [tenantId]
  if (class_group_id) { where += ' AND v.turma_id = ?'; params.push(class_group_id) }
  else where += ' AND v.ano_lectivo = (SELECT e.ano_lectivo FROM escolas e WHERE e.id = v.escola_id)'
  const trimestral = !!periodo_id
  if (trimestral) { where += ' AND v.trimestre = ? AND v.media_trimestral IS NOT NULL'; params.push(periodo_id) }
  const col = trimestral ? 'v.media_trimestral' : 'v.media_anual'
  const r = await db.query(
    `SELECT a.nome AS aluno, a.numero_matricula,
            COUNT(DISTINCT v.disciplina_id) AS total_disciplinas,
            ROUND(AVG(${col})) AS media,
            MAX(${col}) AS nota_max,
            MIN(${col}) AS nota_min
     FROM ${trimestral ? 'v_notas_trimestrais' : 'v_medias_anuais'} v
     JOIN alunos a ON v.aluno_id = a.id
     WHERE ${where}
     GROUP BY a.id, a.nome, a.numero_matricula
     ORDER BY media DESC, a.nome ASC
     LIMIT 50`,
    params
  )
  return r.rows
}

// ─── CERTIFICADOS ─────────────────────────────────────────────────────────────
// Junta tudo o que o certificado precisa: identificação do aluno, escola e as
// médias anuais por disciplina de cada ano lectivo que o aluno tem no sistema.
const dadosCertificado = async (tenantId, alunoId) => {
  const [a, e, m] = await Promise.all([
    db.query(
      `SELECT id, nome, genero, TO_CHAR(data_nascimento, 'YYYY-MM-DD') AS data_nascimento,
              naturalidade, nome_pai, nome_mae, ano_lectivo, numero_matricula, status
       FROM alunos WHERE id = ? AND escola_id = ?`, [alunoId, tenantId]),
    db.query('SELECT nome, sigla, localizacao, cidade, provincia, email FROM escolas WHERE id = ?', [tenantId]),
    db.query(
      `SELECT v.ano_lectivo AS ano, g.nome AS classe, s.nome AS disciplina, v.media_anual AS media, v.trimestres_concluidos
       FROM v_medias_anuais v
       JOIN subjects s ON s.id = v.disciplina_id
       JOIN class_groups cg ON cg.id = v.turma_id
       JOIN grade_levels g ON g.id = cg.grade_level_id
       WHERE v.escola_id = ? AND v.aluno_id = ?
       ORDER BY v.ano_lectivo DESC, s.nome`, [tenantId, alunoId]),
  ])
  if (!a.rows[0]) { const err = new Error('Aluno não encontrado'); err.status = 404; throw err }
  return { aluno: a.rows[0], escola: e.rows[0] || {}, medias: m.rows }
}

// Alunos para certificado: um registo por aluno e ano lectivo, com o resumo
// das notas desse ano. `classe` (ordem) limita à classe do modelo da escola.
const alunosParaCertificado = async (tenantId, classe) => {
  const params = [tenantId, tenantId]
  if (classe) params.push(Number(classe))
  const r = await db.query(
    `WITH notas_ano AS (
       SELECT aluno_id, turma_id, ano_lectivo, MIN(trimestres_concluidos) AS trimestres, ROUND(AVG(media_anual), 1) AS media
       FROM v_medias_anuais WHERE escola_id = ?
       GROUP BY aluno_id, turma_id, ano_lectivo
     )
     SELECT a.id, a.nome, a.numero_matricula, am.ano_lectivo AS ano, g.nome AS classe, cg.nome AS turma,
            n.trimestres, n.media
     FROM aluno_matriculas am
     JOIN alunos a ON a.id = am.aluno_id
     JOIN class_groups cg ON cg.id = am.class_group_id
     JOIN grade_levels g ON g.id = cg.grade_level_id
     LEFT JOIN notas_ano n ON n.aluno_id = am.aluno_id AND n.turma_id = am.class_group_id AND n.ano_lectivo = am.ano_lectivo
     WHERE am.escola_id = ? AND am.status <> 'cancelado'${classe ? ' AND g.ordem = ?' : ''}
     ORDER BY a.nome`, params)
  return r.rows
}

module.exports = {
  estadoAnoLectivo, encerrarAnoLectivo,
  dadosCertificado, alunosParaCertificado,
  obterStats,
  listarClasses, criarClasse, atualizarClasse, removerClasse,
  listarSalas, criarSala, atualizarSala, removerSala,
  listarTurmas, criarTurma, atualizarTurma, removerTurma,
  listarDisciplinas, criarDisciplina, atualizarDisciplina, removerDisciplina,
  listarAtribuicoes, criarAtribuicao, atualizarAtribuicao, removerAtribuicao,
  listarProfessores, listarProfessoresCompleto,
  listarPeriodos, criarPeriodo, atualizarPeriodo, fecharPeriodo, reabrirPeriodo, fecharPeriodosVencidos,
  listarPlanosCurriculares, criarPlanoCurricular, removerPlanoCurricular,
  listarAvaliacoes, criarAvaliacao, atualizarAvaliacao, removerAvaliacao,
  listarValidacaoNotas, obterPautaValidacao, reabrirLancamentoNotas, reabrirLancamentosEmMassa, reabrirLancamentosPorProfessor, obterNotasAluno,
  listarAlunos,
  obterFrequencia,
  listarConselhos, criarConselho, atualizarConselho,
  calcularResultados, listarResultados,
  obterRelatorio,
  obterRanking,
}
