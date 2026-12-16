const db = require('../../config/database')
const { verificarRepetido } = require('./periodicidade')
const iva = require('./ivaEngine')
const { registarAuditoria } = require('../../utils/auditoria')
const { notificarPapeis } = require('../../utils/notificacoes')

const fmt2 = (v) => parseFloat(parseFloat(v || 0).toFixed(2))

// ─── CONFIGURAÇÃO FISCAL (IVA) ─────────────────────────────────────────────────
const obterConfiguracaoIva = async (tenantId) => {
  const r = await db.query('SELECT * FROM financeiro_configuracao WHERE escola_id = ?', [tenantId])
  if (r.rows[0]) return r.rows[0]
  // Por omissão: IVA desligado, sem taxa definida -- nunca activo por defeito.
  await db.query(
    `INSERT INTO financeiro_configuracao (escola_id, iva_activo, taxa_iva, iva_fonte)
     VALUES (?, 0, NULL, NULL) ON CONFLICT (escola_id) DO NOTHING`,
    [tenantId]
  )
  return { escola_id: tenantId, iva_activo: 0, taxa_iva: null, iva_fonte: null, dia_vencimento_mensalidade: 20 }
}

// Dia do mes por omissao para as cobrancas geradas automaticamente pelos
// Planos de Mensalidades, quando o proprio plano nao define o seu dia. Por
// omissao dia 20 -- com tolerancia fixa at ao dia 5 do mes seguinte antes de
// contar como divida (ver marcarCobrancasVencidas).
// Campo em separado de atualizarConfiguracaoIva para nao arriscar apagar um
// valor ja configurado sempre que a pagina de IVA gravar sem o enviar.
const atualizarDiaVencimentoPadrao = async (tenantId, dia) => {
  const diaFinal = Number(dia) >= 1 && Number(dia) <= 28 ? Number(dia) : 20
  await obterConfiguracaoIva(tenantId) // garante que a linha existe
  await db.query(
    'UPDATE financeiro_configuracao SET dia_vencimento_mensalidade = ? WHERE escola_id = ?',
    [diaFinal, tenantId]
  )
  return obterConfiguracaoIva(tenantId)
}

// Nunca inferido so no momento da leitura: o status fica sempre correcto na
// base de dados, para qualquer relatorio/portal que leia "vencido"
// directamente (sem repetir esta logica) poder confiar nele.
//
// Janela de cobranca: a mensalidade de um mes abre no "dia_vencimento" (por
// omissao dia 20) e so e considerada divida depois do dia 5 do mes seguinte
// -- os primeiros 5 dias desse mes seguinte sao sempre tolerancia, mesmo que
// o plano tenha um dia_vencimento diferente de 20 (ex: dia_vencimento=28 em
// Fevereiro continua com tolerancia at ao dia 5 de Marco, nunca cobra a
// tolerancia a partir do proprio dia_vencimento).
const marcarCobrancasVencidas = async (tenantId) => {
  await db.query(
    `UPDATE cobrancas SET status = 'vencido'
     WHERE escola_id = ? AND status = 'pendente' AND data_vencimento IS NOT NULL
       AND CURRENT_DATE > (date_trunc('month', data_vencimento) + INTERVAL '1 month 4 days')::date`,
    [tenantId]
  )
}

const atualizarContaAlunoCobrado = async (tenantId, alunoId, anoLectivo, valor) => {
  if (!(valor > 0)) return
  await db.query(
    `INSERT INTO contas_alunos (escola_id, aluno_id, ano_lectivo, total_cobrado)
     VALUES (?, ?, ?, ?)
     ON CONFLICT (escola_id, aluno_id, ano_lectivo) DO UPDATE SET total_cobrado = contas_alunos.total_cobrado + EXCLUDED.total_cobrado`,
    [tenantId, alunoId, anoLectivo, fmt2(valor)]
  )
}

const atualizarConfiguracaoIva = async (tenantId, dados) => {
  const { iva_activo, taxa_iva, iva_fonte } = dados
  await db.query(
    `INSERT INTO financeiro_configuracao (escola_id, iva_activo, taxa_iva, iva_fonte)
     VALUES (?, ?, ?, ?)
     ON CONFLICT (escola_id) DO UPDATE SET
       iva_activo = EXCLUDED.iva_activo,
       taxa_iva = EXCLUDED.taxa_iva,
       iva_fonte = EXCLUDED.iva_fonte`,
    [tenantId, iva_activo ? 1 : 0, taxa_iva !== undefined && taxa_iva !== '' ? fmt2(taxa_iva) : null, iva_fonte || null]
  )
  return obterConfiguracaoIva(tenantId)
}

// ─── STATS / RESUMO ───────────────────────────────────────────────────────────
const obterStats = async (tenantId) => {
  await marcarCobrancasVencidas(tenantId)
  const [pg, cb, bolsas, fechos] = await Promise.all([
    db.query(`SELECT
       SUM(CASE WHEN estado IN ('pendente') THEN 1 ELSE 0 END) AS pendentes,
       SUM(CASE WHEN estado = 'em_analise' THEN 1 ELSE 0 END) AS em_analise,
       SUM(CASE WHEN estado IN ('confirmado','aprovado') AND anulado = 0 THEN 1 ELSE 0 END) AS confirmados,
       SUM(CASE WHEN estado = 'rejeitado' THEN 1 ELSE 0 END) AS rejeitados,
       SUM(CASE WHEN anulado = 1 THEN 1 ELSE 0 END) AS anulados,
       COALESCE(SUM(CASE WHEN estado IN ('confirmado','aprovado') AND anulado = 0 THEN valor ELSE 0 END), 0) AS total_recebido
     FROM pagamentos WHERE escola_id = ?`, [tenantId]),
    db.query(`SELECT COALESCE(SUM(valor - valor_pago),0) AS divida_total, COUNT(*) AS devedores
     FROM cobrancas WHERE escola_id = ? AND status IN ('pendente','vencido','parcial')`, [tenantId]),
    db.query(`SELECT COUNT(*) n FROM bolsas WHERE escola_id = ? AND status = 'pendente'`, [tenantId]),
    db.query(`SELECT COUNT(*) n FROM fechos_financeiros WHERE escola_id = ? AND status = 'aberto'`, [tenantId]),
  ])
  return {
    ...pg.rows[0],
    ...cb.rows[0],
    bolsas_pendentes: bolsas.rows[0].n,
    fechos_abertos: fechos.rows[0].n,
  }
}

// Resumo de um período (um mês, ou o ano civil inteiro quando não há mês).
//   Recebido  = dinheiro que entrou no período (data do pagamento).
//   Facturado = cobranças referentes ao período (mês de referência; sem ele,
//               data de vencimento ou de criação), mesmo que pagas depois.
// Nada é apagado de períodos anteriores: só deixam de se somar ao actual.
const REF_COBRANCA = "COALESCE(c.mes_referencia, to_char(COALESCE(c.data_vencimento, c.criado_em), 'YYYY-MM'))"
const resumoPeriodo = async (tenantId, { ano, mes } = {}) => {
  await marcarCobrancasVencidas(tenantId)
  const hoje = new Date()
  const a = /^\d{4}$/.test(String(ano || '')) ? Number(ano) : hoje.getFullYear()
  const m = Number(mes) >= 1 && Number(mes) <= 12 ? Number(mes) : null
  const chave = (y, mm) => (mm ? `${y}-${String(mm).padStart(2, '0')}` : `${y}`)
  const actual = chave(a, m)
  const anterior = m ? (m === 1 ? chave(a - 1, 12) : chave(a, m - 1)) : chave(a - 1, null)

  const totais = async (periodo) => {
    const [rec, fac, desp, sal] = await Promise.all([
      db.query(
        `SELECT COALESCE(SUM(valor),0) AS total, COUNT(*) AS n FROM pagamentos
         WHERE escola_id = ? AND estado IN ('confirmado','aprovado') AND anulado = 0
           AND to_char(COALESCE(data_pagamento, criado_em), 'YYYY-MM') LIKE ?`,
        [tenantId, `${periodo}%`]),
      db.query(
        `SELECT COALESCE(SUM(c.valor),0) AS total,
                COALESCE(SUM(c.valor_pago),0) AS pago,
                COALESCE(SUM(CASE WHEN c.status = 'vencido' THEN c.valor - c.valor_pago ELSE 0 END),0) AS vencido,
                COALESCE(SUM(CASE WHEN c.status IN ('pendente','parcial') THEN c.valor - c.valor_pago ELSE 0 END),0) AS por_vencer
         FROM cobrancas c
         WHERE c.escola_id = ? AND c.status NOT IN ('cancelado','isento') AND ${REF_COBRANCA} LIKE ?`,
        [tenantId, `${periodo}%`]),
      db.query(
        `SELECT COALESCE(SUM(valor),0) AS total FROM despesas
         WHERE escola_id = ? AND anulado = 0 AND to_char(data_despesa, 'YYYY-MM') LIKE ?`,
        [tenantId, `${periodo}%`]),
      db.query(
        `SELECT COALESCE(SUM(COALESCE(total_bruto,0) + COALESCE(total_inss_entidade,0)),0) AS total FROM folha_pagamento
         WHERE escola_id = ? AND estado IN ('processado','pago') AND (ano::text || '-' || lpad(mes::text, 2, '0')) LIKE ?`,
        [tenantId, `${periodo}%`]),
    ])
    const f = fac.rows[0]
    const despesas = Number(desp.rows[0].total), salarios = Number(sal.rows[0].total)
    return {
      despesas, salarios, resultado: Math.round((Number(rec.rows[0].total) - despesas - salarios) * 100) / 100,
      recebido: Number(rec.rows[0].total), num_pagamentos: Number(rec.rows[0].n),
      facturado: Number(f.total), facturado_pago: Number(f.pago),
      facturado_vencido: Number(f.vencido), facturado_por_vencer: Number(f.por_vencer),
    }
  }

  const [doPeriodo, doAnterior, doAno, divida, anos] = await Promise.all([
    totais(actual),
    totais(anterior),
    totais(String(a)),
    db.query(
      `SELECT COALESCE(SUM(c.valor - c.valor_pago),0) AS total,
              COALESCE(SUM(CASE WHEN ${REF_COBRANCA} < ? THEN c.valor - c.valor_pago ELSE 0 END),0) AS anteriores,
              COUNT(DISTINCT c.aluno_id) AS devedores
       FROM cobrancas c WHERE c.escola_id = ? AND c.status IN ('pendente','vencido','parcial')`,
      [`${hoje.getFullYear()}-01`, tenantId]),
    db.query(
      `SELECT DISTINCT LEFT(ref, 4) AS ano FROM (
         SELECT to_char(COALESCE(data_pagamento, criado_em), 'YYYY') AS ref FROM pagamentos WHERE escola_id = ?
         UNION SELECT ${REF_COBRANCA} FROM cobrancas c WHERE c.escola_id = ?
       ) x WHERE ref IS NOT NULL`,
      [tenantId, tenantId]),
  ])

  const d = divida.rows[0]
  return {
    ano: a, mes: m,
    periodo: doPeriodo, anterior: doAnterior, total_ano: doAno,
    divida: {
      total: Number(d.total), anteriores: Number(d.anteriores),
      deste_ano: Number(d.total) - Number(d.anteriores), devedores: Number(d.devedores),
    },
    anos: [...new Set([...anos.rows.map(r => Number(r.ano)), hoje.getFullYear()])].sort((x, y) => y - x),
  }
}

// ─── TAXAS (tipos de cobrança) ─────────────────────────────────────────────────
const listarTaxas = async (tenantId) => {
  const r = await db.query(
    `SELECT t.*, gl.nome AS classe_nome FROM taxas t
     LEFT JOIN grade_levels gl ON t.grade_level_id = gl.id
     WHERE t.escola_id = ? AND (t.activo = 1 OR t.activo IS NULL)
     ORDER BY t.nome ASC`,
    [tenantId]
  )
  return r.rows
}

const criarTaxa = async (tenantId, dados) => {
  const { nome, categoria, valor, valor_variavel, periodicidade, grade_level_id, descricao, obrigatoria, sujeito_iva } = dados
  const r = await db.query(
    `INSERT INTO taxas (escola_id, nome, categoria, valor, valor_variavel, periodicidade, grade_level_id, descricao, obrigatoria, sujeito_iva, activo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    [tenantId, nome, categoria || 'academico', fmt2(valor), valor_variavel ? 1 : 0, periodicidade || 'mensal', grade_level_id || null, descricao || null, obrigatoria ? 1 : 0, sujeito_iva || 'a_confirmar']
  )
  const f = await db.query(`SELECT t.*, gl.nome AS classe_nome FROM taxas t LEFT JOIN grade_levels gl ON t.grade_level_id = gl.id WHERE t.id = ?`, [r.rows[0].insertId])
  return f.rows[0]
}

const atualizarTaxa = async (tenantId, id, dados) => {
  const permitidos = ['nome','categoria','valor','valor_variavel','periodicidade','grade_level_id','descricao','obrigatoria','activo','sujeito_iva']
  const filtrado = Object.fromEntries(Object.entries(dados).filter(([k]) => permitidos.includes(k)))
  if (!Object.keys(filtrado).length) return
  const campos = Object.keys(filtrado).map(k => `${k} = ?`).join(', ')
  await db.query(`UPDATE taxas SET ${campos} WHERE id = ? AND escola_id = ?`, [...Object.values(filtrado), id, tenantId])
  const f = await db.query(`SELECT t.*, gl.nome AS classe_nome FROM taxas t LEFT JOIN grade_levels gl ON t.grade_level_id = gl.id WHERE t.id = ?`, [id])
  return f.rows[0]
}

const desactivarTaxa = async (tenantId, id) => {
  await db.query('UPDATE taxas SET activo = 0 WHERE id = ? AND escola_id = ?', [id, tenantId])
}

// ─── COBRANÇAS ────────────────────────────────────────────────────────────────
const listarCobrancas = async (tenantId, { aluno_id, taxa_id, status, mes_referencia } = {}) => {
  await marcarCobrancasVencidas(tenantId)
  let where = 'c.escola_id = ?'
  const params = [tenantId]
  if (aluno_id) { where += ' AND c.aluno_id = ?'; params.push(aluno_id) }
  if (taxa_id) { where += ' AND c.taxa_id = ?'; params.push(taxa_id) }
  if (status) { where += ' AND c.status = ?'; params.push(status) }
  if (mes_referencia) { where += ' AND c.mes_referencia = ?'; params.push(mes_referencia) }
  const r = await db.query(
    `SELECT c.*, a.nome AS aluno_nome, a.numero_matricula, t.nome AS taxa_nome, cg.nome AS turma_nome
     FROM cobrancas c
     JOIN alunos a ON c.aluno_id = a.id
     LEFT JOIN taxas t ON c.taxa_id = t.id
     LEFT JOIN class_groups cg ON a.class_group_id = cg.id
     WHERE ${where} ORDER BY c.data_vencimento ASC, c.criado_em DESC`, params
  )
  return r.rows
}

const criarCobranca = async (tenantId, dados) => {
  const { aluno_id, taxa_id, valor, mes_referencia, data_vencimento } = dados
  // Sem mes_referencia, nenhum pagamento (que sempre indica um mes) consegue
  // encontrar esta cobranca por aluno+taxa+mes -- ficava "invisivel" para
  // sempre em divida, por mais que se pagasse (cada pagamento gerava a sua
  // propria cobranca nova, nunca esta).
  if (!mes_referencia) throw new Error('Mês de referência é obrigatório')
  let valorFinal = fmt2(valor)
  if (!valorFinal && taxa_id) {
    const t = await db.query('SELECT valor FROM taxas WHERE id = ? AND escola_id = ?', [taxa_id, tenantId])
    valorFinal = fmt2(t.rows[0]?.valor || 0)
  }
  const r = await db.query(
    `INSERT INTO cobrancas (escola_id, aluno_id, taxa_id, valor, mes_referencia, data_vencimento) VALUES (?, ?, ?, ?, ?, ?)`,
    [tenantId, aluno_id, taxa_id || null, valorFinal, mes_referencia || null, data_vencimento || null]
  )
  // update conta
  await atualizarContaAlunoCobrado(tenantId, aluno_id, mes_referencia?.substring(0,4) || String(new Date().getFullYear()), valorFinal)
  const f = await db.query(`SELECT c.*, a.nome AS aluno_nome, t.nome AS taxa_nome FROM cobrancas c JOIN alunos a ON c.aluno_id = a.id LEFT JOIN taxas t ON c.taxa_id = t.id WHERE c.id = ?`, [r.rows[0].insertId])
  return f.rows[0]
}

const gerarCobrancasTurma = async (tenantId, { class_group_id, taxa_id, mes_referencia, data_vencimento }) => {
  const alunos = await db.query(`SELECT id FROM alunos WHERE escola_id = ? AND class_group_id = ? AND status = 'activo'`, [tenantId, class_group_id])
  const taxa = await db.query('SELECT valor FROM taxas WHERE id = ? AND escola_id = ?', [taxa_id, tenantId])
  if (!taxa.rows[0]) throw new Error('Taxa não encontrada')
  const valor = fmt2(taxa.rows[0].valor)
  let criados = 0
  for (const a of alunos.rows) {
    const existe = await db.query("SELECT id FROM cobrancas WHERE aluno_id = ? AND taxa_id = ? AND mes_referencia = ? AND status != 'cancelado'", [a.id, taxa_id, mes_referencia])
    if (!existe.rows[0]) {
      await db.query('INSERT INTO cobrancas (escola_id, aluno_id, taxa_id, valor, mes_referencia, data_vencimento) VALUES (?,?,?,?,?,?)', [tenantId, a.id, taxa_id, valor, mes_referencia || null, data_vencimento || null])
      await atualizarContaAlunoCobrado(tenantId, a.id, mes_referencia?.substring(0,4) || String(new Date().getFullYear()), valor)
      criados++
    }
  }
  return { criados, total_alunos: alunos.rows.length }
}

// ─── PLANOS DE MENSALIDADES (geracao automatica e rigida de cobrancas) ────────
// Um plano por classe+ano lectivo. Gera "meses_cobrados" cobrancas (10 por
// omissao; a escola pode subir para 11 nas classes que tambem cobram o mes de
// exame) a partir de "mes_inicio", todas no mesmo "dia_vencimento" -- nunca
// datas escolhidas a mao cobranca a cobranca.
const listarPlanosPropinas = async (tenantId) => {
  const r = await db.query(
    `SELECT pp.*, gl.nome AS classe_nome, t.nome AS taxa_nome
     FROM planos_propinas pp
     LEFT JOIN grade_levels gl ON pp.grade_level_id = gl.id
     LEFT JOIN taxas t ON pp.taxa_id = t.id
     WHERE pp.escola_id = ?
     ORDER BY pp.ano_lectivo DESC, gl.nome ASC`,
    [tenantId]
  )
  return r.rows
}

// Valida e normaliza a lista de meses sem cobrança: só aceita meses dentro
// do próprio período do plano (mes_inicio..fim) -- um mês fora do período já
// não gera cobrança por si só, não há necessidade de o listar aqui.
const _normalizarMesesExcluidos = (mesesExcluidos, inicio, fim) => {
  if (!Array.isArray(mesesExcluidos)) return []
  return [...new Set(mesesExcluidos.map(Number))].filter(m => m >= inicio && m <= fim)
}

const criarPlanoPropinas = async (tenantId, dados) => {
  const { nome, grade_level_id, ano_lectivo, taxa_id, meses_cobrados, mes_inicio, dia_vencimento, meses_excluidos } = dados
  if (!ano_lectivo) throw new Error('Ano lectivo é obrigatório')
  if (!grade_level_id) throw new Error('Classe é obrigatória')
  if (!taxa_id) throw new Error('Tipo de cobrança (propina) é obrigatório')

  const existe = await db.query(
    "SELECT id FROM planos_propinas WHERE escola_id = ? AND grade_level_id = ? AND ano_lectivo = ? AND activo = 1",
    [tenantId, grade_level_id, ano_lectivo]
  )
  if (existe.rows[0]) throw new Error('Já existe um plano de mensalidades activo para esta classe neste ano lectivo')

  const taxa = await db.query('SELECT valor, nome FROM taxas WHERE id = ? AND escola_id = ?', [taxa_id, tenantId])
  if (!taxa.rows[0]) throw new Error('Tipo de cobrança não encontrado')

  const meses = Number(meses_cobrados) === 11 ? 11 : 10
  const inicio = Number(mes_inicio) >= 1 && Number(mes_inicio) <= 12 ? Number(mes_inicio) : 1
  if (inicio + meses - 1 > 12) throw new Error('O plano ultrapassa Dezembro — reveja o mês de início ou o número de meses')
  const excluidos = _normalizarMesesExcluidos(meses_excluidos, inicio, inicio + meses - 1)

  const r = await db.query(
    `INSERT INTO planos_propinas (escola_id, nome, grade_level_id, ano_lectivo, taxa_id, valor, meses_cobrados, mes_inicio, meses_excluidos, dia_vencimento, activo)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    [tenantId, nome || taxa.rows[0].nome, grade_level_id, ano_lectivo, taxa_id, fmt2(taxa.rows[0].valor), meses, inicio, excluidos, dia_vencimento || null]
  )
  const f = await db.query(
    `SELECT pp.*, gl.nome AS classe_nome, t.nome AS taxa_nome FROM planos_propinas pp
     LEFT JOIN grade_levels gl ON pp.grade_level_id = gl.id LEFT JOIN taxas t ON pp.taxa_id = t.id WHERE pp.id = ?`,
    [r.rows[0].insertId]
  )
  return f.rows[0]
}

const atualizarPlanoPropinas = async (tenantId, id, dados) => {
  const atual = await db.query('SELECT * FROM planos_propinas WHERE id = ? AND escola_id = ?', [id, tenantId])
  if (!atual.rows[0]) throw new Error('Plano não encontrado')
  const p = atual.rows[0]
  const meses = dados.meses_cobrados !== undefined ? (Number(dados.meses_cobrados) === 11 ? 11 : 10) : p.meses_cobrados
  const inicio = dados.mes_inicio !== undefined ? Number(dados.mes_inicio) : p.mes_inicio
  if (inicio + meses - 1 > 12) throw new Error('O plano ultrapassa Dezembro — reveja o mês de início ou o número de meses')
  const excluidos = dados.meses_excluidos !== undefined
    ? _normalizarMesesExcluidos(dados.meses_excluidos, inicio, inicio + meses - 1)
    : p.meses_excluidos
  await db.query(
    `UPDATE planos_propinas SET nome = ?, meses_cobrados = ?, mes_inicio = ?, meses_excluidos = ?, dia_vencimento = ?, activo = ?
     WHERE id = ? AND escola_id = ?`,
    [dados.nome ?? p.nome, meses, inicio, excluidos, dados.dia_vencimento !== undefined ? (dados.dia_vencimento || null) : p.dia_vencimento,
     dados.activo !== undefined ? (dados.activo ? 1 : 0) : p.activo, id, tenantId]
  )
  const f = await db.query(
    `SELECT pp.*, gl.nome AS classe_nome, t.nome AS taxa_nome FROM planos_propinas pp
     LEFT JOIN grade_levels gl ON pp.grade_level_id = gl.id LEFT JOIN taxas t ON pp.taxa_id = t.id WHERE pp.id = ?`,
    [id]
  )
  return f.rows[0]
}

const _diaVencimentoDoPlano = async (tenantId, plano) => {
  if (plano.dia_vencimento) return plano.dia_vencimento
  const cfg = await obterConfiguracaoIva(tenantId)
  return cfg.dia_vencimento_mensalidade || 20
}

// Gera as cobrancas de UM aluno para um plano, a partir de "mesMinimo"
// (nunca meses anteriores -- ex: um aluno matriculado a meio do ano nao deve
// mensalidades de antes de entrar). Idempotente: nunca duplica uma cobranca
// ja existente para o mesmo aluno+taxa+mes.
const gerarCobrancasPlanoParaAluno = async (tenantId, plano, alunoId, mesMinimo = 1) => {
  const dia = Math.min(await _diaVencimentoDoPlano(tenantId, plano), 28) // evita erro em Fevereiro
  const fimMes = plano.mes_inicio + plano.meses_cobrados - 1
  const inicioReal = Math.max(plano.mes_inicio, mesMinimo)
  const excluidos = new Set((plano.meses_excluidos || []).map(Number))
  let criados = 0
  for (let mes = inicioReal; mes <= fimMes; mes++) {
    if (excluidos.has(mes)) continue // mês marcado como "sem cobrança" neste plano
    const mesRef = `${plano.ano_lectivo}-${String(mes).padStart(2, '0')}`
    const existe = await db.query(
      "SELECT id FROM cobrancas WHERE aluno_id = ? AND taxa_id = ? AND mes_referencia = ? AND status != 'cancelado'",
      [alunoId, plano.taxa_id, mesRef]
    )
    if (existe.rows[0]) continue
    const vencimento = `${plano.ano_lectivo}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`
    await db.query(
      'INSERT INTO cobrancas (escola_id, aluno_id, taxa_id, valor, mes_referencia, data_vencimento) VALUES (?,?,?,?,?,?)',
      [tenantId, alunoId, plano.taxa_id, plano.valor, mesRef, vencimento]
    )
    await atualizarContaAlunoCobrado(tenantId, alunoId, plano.ano_lectivo, plano.valor)
    criados++
  }
  return criados
}

// Backfill em lote: gera as cobrancas de todos os alunos ja matriculados na
// classe do plano (botao "Gerar Cobranças" na UI, usado ao activar um plano
// novo para alunos que ja estavam matriculados antes dele existir).
const gerarCobrancasDoPlano = async (tenantId, planoId) => {
  const p = await db.query('SELECT * FROM planos_propinas WHERE id = ? AND escola_id = ?', [planoId, tenantId])
  if (!p.rows[0]) throw new Error('Plano não encontrado')
  const plano = p.rows[0]
  if (!plano.activo) throw new Error('Plano está inactivo')

  const alunos = await db.query(
    `SELECT DISTINCT a.id FROM alunos a
     JOIN class_groups cg ON a.class_group_id = cg.id
     WHERE a.escola_id = ? AND cg.grade_level_id = ? AND a.status = 'activo' AND a.ano_lectivo = ?`,
    [tenantId, plano.grade_level_id, plano.ano_lectivo]
  )
  let totalCriadas = 0
  for (const a of alunos.rows) {
    totalCriadas += await gerarCobrancasPlanoParaAluno(tenantId, plano, a.id, plano.mes_inicio)
  }
  return { alunos: alunos.rows.length, cobrancas_criadas: totalCriadas }
}

// Chamado pela Secretaria ao matricular um aluno (ver secretaria.service.js:
// criarMatricula). Se ja existir um plano de mensalidades activo para a
// classe+ano lectivo, gera de imediato as cobrancas desse aluno a partir do
// mes corrente (nunca meses anteriores a matricula). Nunca lanca erro para o
// chamador -- a matricula em si nunca deve falhar por causa da parte
// financeira; sem plano configurado, simplesmente fica sem cobrancas
// automaticas (o Financeiro pode sempre gerar/lançar à mão depois).
const gerarCobrancasParaAluno = async (tenantId, alunoId, gradeLevelId, anoLectivo) => {
  try {
    if (!gradeLevelId || !anoLectivo) return
    const p = await db.query(
      "SELECT * FROM planos_propinas WHERE escola_id = ? AND grade_level_id = ? AND ano_lectivo = ? AND activo = 1",
      [tenantId, gradeLevelId, anoLectivo]
    )
    if (!p.rows[0]) return
    const mesAtual = new Date().getMonth() + 1
    await gerarCobrancasPlanoParaAluno(tenantId, p.rows[0], alunoId, mesAtual)
  } catch (err) {
    console.error('Erro ao gerar cobranças automáticas para aluno', alunoId, err.message)
  }
}

// Cancelar uma cobranca tem de reverter a sua contribuicao para
// contas_alunos.total_cobrado -- sem isto ficava uma "divida fantasma" para
// sempre: o valor foi somado ao total_cobrado quando a cobranca foi criada,
// mas nunca retirado ao ser cancelada, por isso nenhum pagamento a
// conseguia saldar (o saldo so volta a zero quando o cobrado tambem desce).
// Nunca cancela uma cobranca que ja tenha pagamentos ligados -- isso tem de
// passar primeiro por anular o(s) pagamento(s), que ja sabe repor
// correctamente o total_pago e o estado da cobranca.
const cancelarCobranca = async (tenantId, id) => {
  const c = await db.query('SELECT aluno_id, valor, valor_pago, mes_referencia, status FROM cobrancas WHERE id = ? AND escola_id = ?', [id, tenantId])
  if (!c.rows[0]) throw new Error('Cobrança não encontrada')
  if (c.rows[0].status === 'cancelado') return
  if (Number(c.rows[0].valor_pago) > 0) {
    throw new Error('Esta cobrança já tem pagamento(s) associado(s) -- anule o(s) pagamento(s) antes de a cancelar.')
  }
  await db.query("UPDATE cobrancas SET status = 'cancelado' WHERE id = ? AND escola_id = ?", [id, tenantId])
  await db.query(
    `UPDATE contas_alunos SET total_cobrado = GREATEST(0, total_cobrado - ?) WHERE escola_id = ? AND aluno_id = ? AND ano_lectivo = ?`,
    [fmt2(c.rows[0].valor), tenantId, c.rows[0].aluno_id, c.rows[0].mes_referencia?.substring(0, 4) || String(new Date().getFullYear())]
  )
}

// Multa por atraso: decisao manual do Financeiro (se aplica e quanto). Nunca
// automatica -- fica ao criterio de quem gere as cobrancas, cobranca a cobranca.
const aplicarMulta = async (tenantId, userId, id, multaValor, motivo) => {
  const c = await db.query('SELECT id FROM cobrancas WHERE id = ? AND escola_id = ?', [id, tenantId])
  if (!c.rows.length) throw new Error('Cobrança não encontrada')
  await db.query(
    `UPDATE cobrancas SET multa_valor = ?, multa_motivo = ?, multa_aplicada_por = ?, multa_aplicada_em = NOW()
     WHERE id = ? AND escola_id = ?`,
    [fmt2(multaValor), motivo || null, userId, id, tenantId]
  )
  const f = await db.query(
    `SELECT c.*, a.nome AS aluno_nome, t.nome AS taxa_nome FROM cobrancas c JOIN alunos a ON c.aluno_id = a.id LEFT JOIN taxas t ON c.taxa_id = t.id WHERE c.id = ?`,
    [id]
  )
  return f.rows[0]
}

// ─── CONTAS DE ALUNOS ─────────────────────────────────────────────────────────
// contas_alunos só guarda totais agregados (cobrado/pago/saldo), sem
// distinguir uma cobrança em atraso de uma parcial ou só pendente dentro do
// prazo -- daqui vinha a confusão de "dívida" sem se perceber a situação
// real. Junta-se por isso um resumo por estado das cobranças desse aluno
// no ano, para dar uma situação clara (Em Atraso > Parcial > Pendente >
// Em Dia), sempre a partir das mesmas cobrancas usadas em Dívidas.
const listarContas = async (tenantId, { ano_lectivo, mes_referencia, taxa_id, class_group_id, grade_level_id } = {}) => {
  await marcarCobrancasVencidas(tenantId)
  const ano = ano_lectivo || String(new Date().getFullYear())
  let where = 'ca.escola_id = ?'
  const params = [tenantId]
  if (ano_lectivo) { where += ' AND ca.ano_lectivo = ?'; params.push(ano_lectivo) }
  if (class_group_id) { where += ' AND a.class_group_id = ?'; params.push(class_group_id) }
  if (grade_level_id) { where += ' AND cg.grade_level_id = ?'; params.push(grade_level_id) }
  // Filtrar por mes/tipo mostra so os alunos com pelo menos uma cobranca
  // nesse mes/tipo -- o total cobrado/pago da conta continua a ser o do
  // ano (mes_cobrado/mes_pago abaixo e que ficam especificos do filtro).
  if (mes_referencia) { where += ' AND EXISTS (SELECT 1 FROM cobrancas c3 WHERE c3.aluno_id = a.id AND c3.escola_id = ca.escola_id AND c3.mes_referencia = ?)'; params.push(mes_referencia) }
  if (taxa_id) { where += ' AND EXISTS (SELECT 1 FROM cobrancas c4 WHERE c4.aluno_id = a.id AND c4.escola_id = ca.escola_id AND c4.taxa_id = ?)'; params.push(taxa_id) }
  // Com filtro de tipo, a situacao do aluno e os valores filtro_* contam so
  // as cobrancas desse tipo (ex.: so Transporte), no mes filtrado ou no ano.
  const taxaCond = taxa_id ? ' AND c.taxa_id = ?' : ''
  const taxaP = taxa_id ? [taxa_id] : []
  // Cobrancas sem mes de referencia (taxas avulsas: transporte, AT, provas,
  // fardamento... -- incluindo as importadas dos backups) contam no ano da
  // data de vencimento ou, sem ela, da data de criacao. Sem isto ficavam
  // fora do ano e o filtro por tipo dava 0,00 em tudo menos mensalidades.
  const ANO_COBR = "COALESCE(c.mes_referencia, to_char(COALESCE(c.data_vencimento, c.criado_em), 'YYYY-MM'))"
  const MES_COBR = "COALESCE(c.mes_referencia, to_char(c.data_vencimento, 'YYYY-MM'))"
  const periodoCond = mes_referencia ? ` AND ${MES_COBR} = ?` : ` AND ${ANO_COBR} LIKE ?`
  const periodoP = mes_referencia ? [mes_referencia] : [`${ano}%`]
  const r = await db.query(
    `SELECT ca.*,
            a.nome AS aluno_nome, a.numero_matricula, a.status AS aluno_status,
            cg.nome AS turma_nome, gl.nome AS classe_nome,
            (SELECT COUNT(*) FROM cobrancas c WHERE c.aluno_id = a.id AND c.escola_id = ? AND c.status = 'vencido' AND ${ANO_COBR} LIKE ?${taxaCond}) AS num_atrasadas,
            (SELECT COUNT(*) FROM cobrancas c WHERE c.aluno_id = a.id AND c.escola_id = ? AND c.status = 'parcial' AND ${ANO_COBR} LIKE ?${taxaCond}) AS num_parciais,
            (SELECT COUNT(*) FROM cobrancas c WHERE c.aluno_id = a.id AND c.escola_id = ? AND c.status = 'pendente' AND ${ANO_COBR} LIKE ?${taxaCond}) AS num_pendentes,
            (SELECT COALESCE(SUM(c.valor),0) FROM cobrancas c WHERE c.aluno_id = a.id AND c.escola_id = ? AND c.status <> 'cancelado'${periodoCond}${taxaCond}) AS filtro_cobrado,
            (SELECT COALESCE(SUM(c.valor_pago),0) FROM cobrancas c WHERE c.aluno_id = a.id AND c.escola_id = ? AND c.status <> 'cancelado'${periodoCond}${taxaCond}) AS filtro_pago,
            -- Cobrado/pago especificos do mes filtrado (vazio/0 quando nao
            -- ha filtro de mes) -- para responder directamente a "quanto
            -- cobrou e pagou este aluno neste mes", sem depender do total
            -- do ano inteiro.
            (SELECT COALESCE(SUM(c.valor),0) FROM cobrancas c WHERE c.aluno_id = a.id AND c.escola_id = ? AND c.mes_referencia = ?) AS mes_cobrado,
            (SELECT COALESCE(SUM(c.valor_pago),0) FROM cobrancas c WHERE c.aluno_id = a.id AND c.escola_id = ? AND c.mes_referencia = ?) AS mes_pago
     FROM contas_alunos ca
     JOIN alunos a ON ca.aluno_id = a.id
     LEFT JOIN class_groups cg ON a.class_group_id = cg.id
     LEFT JOIN grade_levels gl ON cg.grade_level_id = gl.id
     WHERE ${where}
     ORDER BY ca.saldo_devedor DESC, a.nome ASC`,
    [tenantId, `${ano}%`, ...taxaP, tenantId, `${ano}%`, ...taxaP, tenantId, `${ano}%`, ...taxaP,
     tenantId, ...periodoP, ...taxaP, tenantId, ...periodoP, ...taxaP,
     tenantId, mes_referencia || '', tenantId, mes_referencia || '', ...params]
  )
  return r.rows
}

const obterContaAluno = async (tenantId, alunoId, { ano_lectivo } = {}) => {
  await marcarCobrancasVencidas(tenantId)
  const ano = ano_lectivo || String(new Date().getFullYear())
  const [conta, cobrancas, pagamentos] = await Promise.all([
    db.query(`SELECT ca.*, a.nome AS aluno_nome, a.numero_matricula FROM contas_alunos ca JOIN alunos a ON ca.aluno_id = a.id WHERE ca.escola_id = ? AND ca.aluno_id = ? AND ca.ano_lectivo = ?`, [tenantId, alunoId, ano]),
    db.query(
      `SELECT c.*, t.nome AS taxa_nome,
              CASE WHEN c.status = 'vencido' AND c.data_vencimento IS NOT NULL
                   THEN GREATEST(0, CURRENT_DATE - (date_trunc('month', c.data_vencimento) + INTERVAL '1 month 4 days')::date)
                   ELSE 0 END AS dias_atraso
       FROM cobrancas c
       LEFT JOIN taxas t ON c.taxa_id = t.id
       WHERE c.escola_id = ? AND c.aluno_id = ? AND (c.mes_referencia LIKE ? OR c.mes_referencia IS NULL)
       ORDER BY c.criado_em DESC`,
      [tenantId, alunoId, `${ano}%`]
    ),
    db.query(`SELECT p.*, t.nome AS taxa_nome FROM pagamentos p LEFT JOIN taxas t ON p.taxa_id = t.id WHERE p.escola_id = ? AND p.aluno_id = ? AND (p.mes_referencia LIKE ? OR p.mes_referencia IS NULL) ORDER BY p.data_pagamento DESC NULLS LAST, p.criado_em DESC, p.id DESC`, [tenantId, alunoId, `${ano}%`]),
  ])
  return {
    conta: conta.rows[0] || null,
    cobrancas: cobrancas.rows,
    pagamentos: pagamentos.rows,
  }
}

// ─── PAGAMENTOS ───────────────────────────────────────────────────────────────
const listarPagamentos = async (tenantId, { estado, aluno_id, mes_referencia, taxa_id, class_group_id, grade_level_id } = {}) => {
  let where = 'p.escola_id = ?'
  const params = [tenantId]
  if (estado) {
    if (estado === 'confirmado') { where += " AND p.estado IN ('confirmado','aprovado') AND p.anulado = 0"; }
    else if (estado === 'anulado') { where += ' AND p.anulado = 1' }
    else { where += ' AND p.estado = ?'; params.push(estado) }
  }
  if (aluno_id) { where += ' AND p.aluno_id = ?'; params.push(aluno_id) }
  if (mes_referencia) { where += ' AND p.mes_referencia = ?'; params.push(mes_referencia) }
  if (taxa_id) { where += ' AND p.taxa_id = ?'; params.push(taxa_id) }
  if (class_group_id) { where += ' AND a.class_group_id = ?'; params.push(class_group_id) }
  if (grade_level_id) { where += ' AND cg.grade_level_id = ?'; params.push(grade_level_id) }
  const r = await db.query(
    `SELECT p.*, a.nome AS aluno_nome, a.numero_matricula, t.nome AS taxa_nome,
            cg.nome AS turma_nome, gl.nome AS classe_nome, u.nome AS aprovado_por_nome
     FROM pagamentos p
     JOIN alunos a ON p.aluno_id = a.id
     LEFT JOIN taxas t ON p.taxa_id = t.id
     LEFT JOIN class_groups cg ON a.class_group_id = cg.id
     LEFT JOIN grade_levels gl ON cg.grade_level_id = gl.id
     LEFT JOIN utilizadores u ON p.aprovado_por = u.id
     WHERE ${where}
     -- data do pagamento (calendario), nunca a data de registo no sistema
     ORDER BY p.data_pagamento DESC NULLS LAST, p.criado_em DESC, p.id DESC`,
    params
  )
  return r.rows
}

// Recalcula o status de uma cobranca a partir da soma de pagamentos
// confirmados (nao anulados) ligados a ela -- nunca um "pago"/"parcial"
// gravado directamente a partir de um unico pagamento, para que anular um
// pagamento (total ou parcial) reponha sempre o status correcto sem
// duplicar esta logica. 'parcial' == ja recebeu algo mas nao cobre o valor
// total -- nunca e promovido a 'vencido' por marcarCobrancasVencidas.
const _recalcularStatusCobranca = async (tenantId, cobrancaId) => {
  const atual = await db.query('SELECT valor, status FROM cobrancas WHERE id = ? AND escola_id = ?', [cobrancaId, tenantId])
  if (!atual.rows[0]) return
  if (['cancelado', 'isento'].includes(atual.rows[0].status)) return // nunca sobrepor uma decisao manual destas
  const soma = await db.query(
    `SELECT COALESCE(SUM(valor),0) AS total FROM pagamentos
     WHERE cobranca_id = ? AND escola_id = ? AND anulado = 0 AND estado IN ('confirmado','aprovado')`,
    [cobrancaId, tenantId]
  )
  const totalPago = Number(soma.rows[0].total)
  const valorTotal = Number(atual.rows[0].valor)
  const novoStatus = totalPago <= 0 ? 'pendente' : totalPago >= valorTotal ? 'pago' : 'parcial'
  await db.query('UPDATE cobrancas SET status = ?, valor_pago = ? WHERE id = ? AND escola_id = ?', [novoStatus, fmt2(totalPago), cobrancaId, tenantId])
}

const proximoNumeroRecibo = async (tenantId) => {
  const seq = await db.query("SELECT COUNT(*) AS n FROM pagamentos WHERE escola_id = ? AND estado IN ('confirmado','aprovado')", [tenantId])
  const num = String(Number(seq.rows[0].n) + 1).padStart(5, '0')
  const ano = new Date().getFullYear()
  return `REC-${ano}-${num}`
}

// Um pagamento registado pelo Financeiro ja e o dinheiro recebido -- fica
// confirmado de imediato, com recibo emitido no mesmo pedido. O antigo fluxo
// "pendente -> em analise -> confirmar" (ainda disponivel via
// moverParaAnalise/confirmarPagamento, para eventuais registos antigos) so
// gerava retrabalho: duas pessoas a validar o que a primeira ja tinha a
// certeza de ter recebido.
const registarPagamento = async (tenantId, userId, dados) => {
  const { aluno_id, taxa_id, valor, data_pagamento, metodo, referencia, numero_comprovativo, mes_referencia, observacoes, comprovativo_url } = dados
  let { cobranca_id } = dados
  if (!aluno_id || !valor) throw new Error('Aluno e valor são obrigatórios')
  if (!taxa_id) throw new Error('Tipo de cobrança é obrigatório')
  // "Pago em" é o dia em que o dinheiro foi entregue (pode ser anterior ao dia do
  // registo); sem ele assume-se hoje. Nunca no futuro.
  const hoje = new Date().toISOString().split('T')[0]
  const dataPag = data_pagamento || hoje
  if (dataPag > hoje) throw new Error('A data de pagamento não pode ser futura')

  // Decomposição de IVA "congelada" no momento do registo -- nunca
  // recalculada depois, mesmo que a taxa ou a configuração da escola mudem.
  const [taxa, cfgIva] = await Promise.all([
    db.query('SELECT nome, valor, valor_variavel, periodicidade, sujeito_iva FROM taxas WHERE id = ? AND escola_id = ?', [taxa_id, tenantId]),
    obterConfiguracaoIva(tenantId),
  ])
  if (!taxa.rows[0]) throw new Error('Tipo de cobrança não encontrado')
  const decomposicaoIva = iva.calcularIva({
    valor,
    sujeitoIva: taxa.rows[0]?.sujeito_iva,
    ivaActivo: cfgIva.iva_activo,
    taxaIva: cfgIva.taxa_iva,
  })

  // Nunca o mesmo pagamento duas vezes no mesmo período (mês, ano, etc.).
  await verificarRepetido({ tenantId, alunoId: aluno_id, taxa: taxa.rows[0], taxaId: taxa_id, valor, mesReferencia: mes_referencia, dataPagamento: dataPag })

  // Ligação automática à cobrança em aberto -- não é preciso escolher à mão
  // qual cobrança este pagamento resolve, desde que aluno+taxa+mês
  // coincidam com uma cobrança pendente/vencida/parcial.
  if (!cobranca_id && mes_referencia) {
    const match = await db.query(
      "SELECT id FROM cobrancas WHERE escola_id = ? AND aluno_id = ? AND taxa_id = ? AND mes_referencia = ? AND status IN ('pendente','vencido','parcial')",
      [tenantId, aluno_id, taxa_id, mes_referencia]
    )
    if (match.rows[0]) cobranca_id = match.rows[0].id
  }
  // Sem coincidência exacta de mês (ex: uma cobrança lançada à mão sem mês
  // de referência preenchido, ou um mês escrito de forma diferente): liga-se
  // à cobrança em aberto mais antiga deste aluno+taxa, em vez de criar uma
  // cobrança nova a par da já existente -- essa já existente ficava por
  // pagar para sempre, mesmo pagando repetidamente (nunca se alinhava com
  // nenhum pagamento, cada um gerava a sua própria cobrança nova).
  if (!cobranca_id && !taxa.rows[0].valor_variavel) {
    const abertaAntiga = await db.query(
      `SELECT id FROM cobrancas WHERE escola_id = ? AND aluno_id = ? AND taxa_id = ? AND status IN ('pendente','vencido','parcial')
         ${mes_referencia ? 'AND mes_referencia IS NULL' : ''}
       ORDER BY data_vencimento ASC NULLS LAST, id ASC LIMIT 1`,
      [tenantId, aluno_id, taxa_id]
    )
    if (abertaAntiga.rows[0]) cobranca_id = abertaAntiga.rows[0].id
  }

  // Nunca aceitar mais do que o valor configurado da cobrança -- um valor a
  // mais teria de ser outra cobrança (ex: multa à parte), nunca "encostado"
  // a esta. Pagar menos é permitido (fica 'parcial', ver
  // _recalcularStatusCobranca); só pagar mais é recusado. Taxas marcadas
  // valor_variavel (ex: doação, multa) não têm limite -- são precisamente
  // para valores que não seguem uma tabela fixa.
  if (!taxa.rows[0].valor_variavel) {
    let limite = fmt2(taxa.rows[0].valor)
    if (cobranca_id) {
      const c = await db.query('SELECT valor, valor_pago FROM cobrancas WHERE id = ? AND escola_id = ?', [cobranca_id, tenantId])
      if (c.rows[0]) limite = fmt2(Number(c.rows[0].valor) - Number(c.rows[0].valor_pago))
    }
    if (fmt2(valor) > limite + 0.01) {
      throw new Error(`O valor desta cobrança é ${limite.toFixed(2)} MT. Não é possível registar um valor superior — para outro encargo, use um tipo de cobrança separado.`)
    }
  }

  // Sem cobrança para ligar (nenhuma pendente/vencida/parcial a coincidir
  // com aluno+taxa+mês) e a taxa é de valor fixo: cria-se a cobrança agora,
  // com o valor de tabela -- nunca se perde a noção de "falta pagar X"
  // só porque o pagamento não nasceu de uma cobrança já gerada (ex: plano
  // de mensalidades ainda não gerou nada para este mês). Sem isto, pagar
  // menos do que o valor da taxa ficava sem nenhum registo de dívida, em
  // vez de aparecer como parcial nas Dívidas e no recibo.
  if (!cobranca_id && !taxa.rows[0].valor_variavel) {
    const nova = await db.query(
      'INSERT INTO cobrancas (escola_id, aluno_id, taxa_id, valor, mes_referencia) VALUES (?, ?, ?, ?, ?)',
      [tenantId, aluno_id, taxa_id, fmt2(taxa.rows[0].valor), mes_referencia || null]
    )
    cobranca_id = nova.rows[0].insertId
    await atualizarContaAlunoCobrado(tenantId, aluno_id, mes_referencia?.substring(0, 4) || String(new Date().getFullYear()), taxa.rows[0].valor)
  }

  const numero_recibo = await proximoNumeroRecibo(tenantId)

  const r = await db.query(
    `INSERT INTO pagamentos
      (escola_id, aluno_id, taxa_id, cobranca_id, valor, data_pagamento, metodo, referencia, numero_comprovativo, mes_referencia, observacoes, comprovativo_url, estado,
       numero_recibo, aprovado_por, aprovado_em, iva_aplicado, taxa_iva_aplicada, valor_base_tributavel, valor_iva)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmado', ?, ?, NOW(), ?, ?, ?, ?)`,
    [tenantId, aluno_id, taxa_id || null, cobranca_id || null, fmt2(valor), dataPag, metodo || 'Dinheiro', referencia || null, numero_comprovativo || null, mes_referencia || null, observacoes || null, comprovativo_url || null,
     numero_recibo, userId,
     decomposicaoIva.iva_aplicado, decomposicaoIva.taxa_iva_aplicada, decomposicaoIva.valor_base_tributavel, decomposicaoIva.valor_iva]
  )
  if (cobranca_id) {
    await _recalcularStatusCobranca(tenantId, cobranca_id)
  }
  await db.query(
    `INSERT INTO contas_alunos (escola_id, aluno_id, ano_lectivo, total_pago)
     VALUES (?, ?, ?, ?)
     ON CONFLICT (escola_id, aluno_id, ano_lectivo) DO UPDATE SET total_pago = contas_alunos.total_pago + EXCLUDED.total_pago`,
    [tenantId, aluno_id, mes_referencia?.substring(0,4) || String(new Date().getFullYear()), fmt2(valor)]
  )
  const f = await db.query(`SELECT p.*, a.nome AS aluno_nome, t.nome AS taxa_nome FROM pagamentos p JOIN alunos a ON p.aluno_id = a.id LEFT JOIN taxas t ON p.taxa_id = t.id WHERE p.id = ?`, [r.rows[0].insertId])
  const pagamento = f.rows[0]

  await registarAuditoria(tenantId, userId, 'financeiro', 'registar_pagamento',
    `Pagamento de ${fmt2(valor)} MT (${pagamento.taxa_nome || 'cobrança'}) registado para ${pagamento.aluno_nome}.`)
  await notificarPapeis(tenantId, ['director', 'financeiro'], {
    titulo: 'Pagamento recebido',
    mensagem: `${pagamento.aluno_nome} pagou ${fmt2(valor)} MT (${pagamento.taxa_nome || 'cobrança'})${mes_referencia ? ` — ${mes_referencia}` : ''}.`,
    tipo: 'pagamento',
    modulo: 'financeiro',
    url: `/financeiro/aluno/${aluno_id}`,
  })

  return pagamento
}

// Anulação de um pagamento já confirmado (ex: registo enganado, valor
// errado) -- nunca apagado (mantém-se no histórico com o motivo), reverte
// contas_alunos.total_pago e recalcula o status da cobrança associada (pode
// voltar a 'pendente', ou a 'parcial' se ainda restarem outros pagamentos
// válidos ligados a ela). É a válvula de escape agora que o registo já não
// passa por uma fase pendente de aprovação.
const anularPagamento = async (tenantId, userId, id, motivo) => {
  const p = await db.query("SELECT * FROM pagamentos WHERE id = ? AND escola_id = ?", [id, tenantId])
  if (!p.rows.length) throw new Error('Pagamento não encontrado')
  const pag = p.rows[0]
  if (!['confirmado', 'aprovado'].includes(pag.estado)) throw new Error('Só é possível anular um pagamento confirmado')
  if (Number(pag.anulado)) throw new Error('Este pagamento já foi anulado')
  if (!motivo || !motivo.trim()) throw new Error('Indique o motivo da anulação')

  await db.query(
    `UPDATE pagamentos SET anulado = 1, anulado_motivo = ?, anulado_por = ?, anulado_em = NOW() WHERE id = ? AND escola_id = ?`,
    [motivo.trim(), userId, id, tenantId]
  )
  await db.query(
    `UPDATE contas_alunos SET total_pago = GREATEST(0, total_pago - ?) WHERE escola_id = ? AND aluno_id = ? AND ano_lectivo = ?`,
    [fmt2(pag.valor), tenantId, pag.aluno_id, pag.mes_referencia?.substring(0, 4) || String(new Date().getFullYear())]
  )
  if (pag.cobranca_id) {
    await _recalcularStatusCobranca(tenantId, pag.cobranca_id)
  }
  const f = await db.query('SELECT p.*, a.nome AS aluno_nome FROM pagamentos p JOIN alunos a ON p.aluno_id = a.id WHERE p.id = ?', [id])
  await registarAuditoria(tenantId, userId, 'financeiro', 'anular_pagamento',
    `Pagamento de ${fmt2(pag.valor)} MT de ${f.rows[0]?.aluno_nome} anulado. Motivo: ${motivo.trim()}`)
  return f.rows[0]
}

const moverParaAnalise = async (tenantId, userId, id) => {
  const p = await db.query("SELECT * FROM pagamentos WHERE id = ? AND escola_id = ?", [id, tenantId])
  if (!p.rows.length) throw new Error('Pagamento não encontrado')
  if (p.rows[0].estado !== 'pendente') throw new Error('Apenas pagamentos pendentes podem ser enviados para análise')
  await db.query(`UPDATE pagamentos SET estado = 'em_analise', analisado_por = ?, analisado_em = NOW() WHERE id = ? AND escola_id = ?`, [userId, id, tenantId])
  const f = await db.query('SELECT p.*, a.nome AS aluno_nome FROM pagamentos p JOIN alunos a ON p.aluno_id = a.id WHERE p.id = ?', [id])
  return f.rows[0]
}

const confirmarPagamento = async (tenantId, userId, id) => {
  const p = await db.query("SELECT * FROM pagamentos WHERE id = ? AND escola_id = ?", [id, tenantId])
  if (!p.rows.length) throw new Error('Pagamento não encontrado')
  if (!['pendente','em_analise'].includes(p.rows[0].estado)) throw new Error('Pagamento já foi processado')

  const seq = await db.query("SELECT COUNT(*) AS n FROM pagamentos WHERE escola_id = ? AND estado IN ('confirmado','aprovado')", [tenantId])
  const num = String(Number(seq.rows[0].n) + 1).padStart(5, '0')
  const ano = new Date().getFullYear()
  const numero_recibo = `REC-${ano}-${num}`

  await db.query(
    `UPDATE pagamentos SET estado = 'confirmado', numero_recibo = ?, aprovado_por = ?, aprovado_em = NOW()
     WHERE id = ? AND escola_id = ?`,
    [numero_recibo, userId, id, tenantId]
  )

  // update conta aluno
  await db.query(
    `INSERT INTO contas_alunos (escola_id, aluno_id, ano_lectivo, total_pago)
     VALUES (?, ?, ?, ?)
     ON CONFLICT (escola_id, aluno_id, ano_lectivo) DO UPDATE SET total_pago = contas_alunos.total_pago + EXCLUDED.total_pago`,
    [tenantId, p.rows[0].aluno_id, p.rows[0].mes_referencia?.substring(0,4) || String(ano), fmt2(p.rows[0].valor)]
  )

  const f = await db.query('SELECT p.*, a.nome AS aluno_nome FROM pagamentos p JOIN alunos a ON p.aluno_id = a.id WHERE p.id = ?', [id])
  return f.rows[0]
}

const rejeitarPagamento = async (tenantId, id, motivo) => {
  const p = await db.query("SELECT estado FROM pagamentos WHERE id = ? AND escola_id = ?", [id, tenantId])
  if (!p.rows.length) throw new Error('Pagamento não encontrado')
  if (p.rows[0].estado === 'confirmado') throw new Error('Não é possível rejeitar um pagamento confirmado')
  await db.query(
    `UPDATE pagamentos SET estado = 'rejeitado', motivo_rejeicao = ? WHERE id = ? AND escola_id = ?`,
    [motivo || 'Sem motivo especificado', id, tenantId]
  )
  const f = await db.query('SELECT p.*, a.nome AS aluno_nome FROM pagamentos p JOIN alunos a ON p.aluno_id = a.id WHERE p.id = ?', [id])
  return f.rows[0]
}

// ─── RECIBOS ──────────────────────────────────────────────────────────────────
const listarRecibos = async (tenantId, { aluno_id, mes_referencia } = {}) => {
  let where = "p.escola_id = ? AND p.estado IN ('confirmado','aprovado') AND p.anulado = 0"
  const params = [tenantId]
  if (aluno_id) { where += ' AND p.aluno_id = ?'; params.push(aluno_id) }
  if (mes_referencia) { where += ' AND p.mes_referencia = ?'; params.push(mes_referencia) }
  const r = await db.query(
    `SELECT p.*, a.nome AS aluno_nome, a.numero_matricula, t.nome AS taxa_nome,
            cg.nome AS turma_nome, u.nome AS aprovado_por_nome
     FROM pagamentos p
     JOIN alunos a ON p.aluno_id = a.id
     LEFT JOIN taxas t ON p.taxa_id = t.id
     LEFT JOIN class_groups cg ON a.class_group_id = cg.id
     LEFT JOIN utilizadores u ON p.aprovado_por = u.id
     WHERE ${where}
     ORDER BY p.data_pagamento DESC NULLS LAST, p.criado_em DESC, p.id DESC`,
    params
  )
  return r.rows
}

const obterRecibo = async (tenantId, id) => {
  const r = await db.query(
    `SELECT p.*, a.nome AS aluno_nome, a.numero_matricula, t.nome AS taxa_nome,
            cg.nome AS turma_nome, gl.nome AS classe_nome,
            u.nome AS aprovado_por_nome,
            -- Estado actual da cobranca ligada (apos este pagamento ter sido
            -- aplicado) -- permite ao recibo avisar se este pagamento foi
            -- parcial ou se ainda falta algo, mesmo quando ha varios
            -- pagamentos para a mesma cobranca.
            c.valor AS cobranca_valor, c.valor_pago AS cobranca_valor_pago, c.status AS cobranca_status
     FROM pagamentos p
     JOIN alunos a ON p.aluno_id = a.id
     LEFT JOIN taxas t ON p.taxa_id = t.id
     LEFT JOIN class_groups cg ON a.class_group_id = cg.id
     LEFT JOIN grade_levels gl ON cg.grade_level_id = gl.id
     LEFT JOIN utilizadores u ON p.aprovado_por = u.id
     LEFT JOIN cobrancas c ON p.cobranca_id = c.id
     WHERE p.id = ? AND p.escola_id = ? AND p.estado IN ('confirmado','aprovado') AND p.anulado = 0`,
    [id, tenantId]
  )
  if (!r.rows.length) throw new Error('Recibo não encontrado')
  return r.rows[0]
}

// ─── DÍVIDAS ──────────────────────────────────────────────────────────────────
// dias_atraso conta a partir do fim da janela de tolerância (dia 5 do mês
// seguinte ao vencimento), não do próprio dia de vencimento -- ver
// marcarCobrancasVencidas. taxa/mes/id "mais antiga" identificam a cobrança
// mais antiga em dívida deste aluno, para o botão "Pagar" ir direito a ela
// (ver registarPagamento, que liga o pagamento à cobrança por aluno+taxa+mês).
const listarDividas = async (tenantId) => {
  await marcarCobrancasVencidas(tenantId)
  const r = await db.query(
    `SELECT a.id AS aluno_id, a.nome AS aluno_nome, a.numero_matricula, a.status AS aluno_status,
            cg.nome AS turma_nome, gl.nome AS classe_nome,
            COUNT(c.id) AS num_cobrancas,
            COUNT(*) FILTER (WHERE c.status = 'parcial') AS num_parciais,
            COUNT(*) FILTER (WHERE c.status = 'vencido') AS num_vencidas,
            SUM(c.valor - c.valor_pago) AS total_divida,
            SUM(c.multa_valor) AS total_multas,
            SUM((c.valor - c.valor_pago) + c.multa_valor) AS total_geral,
            MIN(c.data_vencimento) AS vencimento_mais_antigo,
            -- so conta atraso a partir de cobrancas realmente 'vencido' --
            -- uma 'parcial' nunca entra aqui, mesmo que a data de
            -- vencimento original ja tenha passado ha muito.
            COALESCE(GREATEST(0, (CURRENT_DATE - (date_trunc('month', MIN(c.data_vencimento) FILTER (WHERE c.status = 'vencido')) + INTERVAL '1 month 4 days')::date)), 0) AS dias_atraso,
            ARRAY_AGG(c.mes_referencia ORDER BY c.mes_referencia) FILTER (WHERE c.mes_referencia IS NOT NULL) AS meses_em_divida,
            (SELECT c2.taxa_id FROM cobrancas c2 WHERE c2.aluno_id = a.id AND c2.escola_id = ? AND c2.status IN ('pendente','vencido','parcial')
               ORDER BY c2.data_vencimento ASC NULLS LAST, c2.id ASC LIMIT 1) AS taxa_id_mais_antiga,
            (SELECT c2.mes_referencia FROM cobrancas c2 WHERE c2.aluno_id = a.id AND c2.escola_id = ? AND c2.status IN ('pendente','vencido','parcial')
               ORDER BY c2.data_vencimento ASC NULLS LAST, c2.id ASC LIMIT 1) AS mes_mais_antigo,
            -- valor ainda em falta especificamente dessa cobranca mais antiga
            -- (nunca o preco de tabela da taxa) -- e o que o botao Pagar deve
            -- pre-preencher, para nao ultrapassar o limite validado em
            -- registarPagamento quando ja houver um pagamento parcial.
            (SELECT c2.valor - c2.valor_pago FROM cobrancas c2 WHERE c2.aluno_id = a.id AND c2.escola_id = ? AND c2.status IN ('pendente','vencido','parcial')
               ORDER BY c2.data_vencimento ASC NULLS LAST, c2.id ASC LIMIT 1) AS valor_restante_mais_antiga
     FROM cobrancas c
     JOIN alunos a ON c.aluno_id = a.id
     LEFT JOIN class_groups cg ON a.class_group_id = cg.id
     LEFT JOIN grade_levels gl ON cg.grade_level_id = gl.id
     WHERE c.escola_id = ? AND c.status IN ('pendente','vencido','parcial')
     GROUP BY a.id, a.nome, a.numero_matricula, a.status, cg.nome, gl.nome
     ORDER BY total_geral DESC`,
    [tenantId, tenantId, tenantId, tenantId]
  )
  return r.rows
}

// ─── BOLSAS ───────────────────────────────────────────────────────────────────
const listarBolsas = async (tenantId, { aluno_id, status } = {}) => {
  let where = 'b.escola_id = ?'
  const params = [tenantId]
  if (aluno_id) { where += ' AND b.aluno_id = ?'; params.push(aluno_id) }
  if (status) { where += ' AND b.status = ?'; params.push(status) }
  const r = await db.query(
    `SELECT b.*, a.nome AS aluno_nome, a.numero_matricula, cg.nome AS turma_nome,
            u.nome AS aprovado_por_nome
     FROM bolsas b
     JOIN alunos a ON b.aluno_id = a.id
     LEFT JOIN class_groups cg ON a.class_group_id = cg.id
     LEFT JOIN utilizadores u ON b.aprovado_por = u.id
     WHERE ${where}
     ORDER BY b.criado_em DESC`,
    params
  )
  return r.rows
}

const criarBolsa = async (tenantId, dados) => {
  const { aluno_id, tipo, desconto_pct, valor_fixo, motivo, ano_lectivo } = dados
  const r = await db.query(
    `INSERT INTO bolsas (escola_id, aluno_id, tipo, desconto_pct, valor_fixo, motivo, ano_lectivo)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [tenantId, aluno_id, tipo || 'parcial', desconto_pct || null, valor_fixo || null, motivo || null, ano_lectivo || null]
  )
  const f = await db.query(`SELECT b.*, a.nome AS aluno_nome FROM bolsas b JOIN alunos a ON b.aluno_id = a.id WHERE b.id = ?`, [r.rows[0].insertId])
  return f.rows[0]
}

const decidirBolsa = async (tenantId, userId, id, decisao, motivo) => {
  if (!['aprovada','rejeitada'].includes(decisao)) throw new Error('Decisão inválida')
  await db.query(
    `UPDATE bolsas SET status = ?, aprovado_por = ?, aprovado_em = NOW() ${decisao === 'rejeitada' && motivo ? ', motivo = ?' : ''}
     WHERE id = ? AND escola_id = ?`,
    decisao === 'rejeitada' && motivo ? [decisao, userId, motivo, id, tenantId] : [decisao, userId, id, tenantId]
  )
  const f = await db.query(`SELECT b.*, a.nome AS aluno_nome FROM bolsas b JOIN alunos a ON b.aluno_id = a.id WHERE b.id = ?`, [id])
  return f.rows[0]
}

// ─── FECHO FINANCEIRO ─────────────────────────────────────────────────────────
const listarFechos = async (tenantId) => {
  const r = await db.query(`SELECT * FROM fechos_financeiros WHERE escola_id = ? ORDER BY mes_referencia DESC`, [tenantId])
  return r.rows
}

const realizarFecho = async (tenantId, userId, { mes_referencia, observacoes }) => {
  const existe = await db.query('SELECT id, status FROM fechos_financeiros WHERE escola_id = ? AND mes_referencia = ?', [tenantId, mes_referencia])
  if (existe.rows.length && existe.rows[0].status === 'fechado') throw new Error('Este mês já está fechado')
  await marcarCobrancasVencidas(tenantId)

  const [recebido, cobrado, divida, devedores, ivaApurado] = await Promise.all([
    db.query(`SELECT COALESCE(SUM(valor),0) AS total FROM pagamentos WHERE escola_id = ? AND mes_referencia = ? AND estado IN ('confirmado','aprovado') AND anulado = 0`, [tenantId, mes_referencia]),
    db.query(`SELECT COALESCE(SUM(valor),0) AS total FROM cobrancas WHERE escola_id = ? AND mes_referencia = ?`, [tenantId, mes_referencia]),
    db.query(`SELECT COALESCE(SUM(valor - valor_pago),0) AS total FROM cobrancas WHERE escola_id = ? AND mes_referencia = ? AND status IN ('pendente','vencido','parcial')`, [tenantId, mes_referencia]),
    db.query(`SELECT COUNT(DISTINCT aluno_id) AS n FROM cobrancas WHERE escola_id = ? AND mes_referencia = ? AND status IN ('pendente','vencido','parcial')`, [tenantId, mes_referencia]),
    db.query(`SELECT COALESCE(SUM(valor_iva),0) AS total FROM pagamentos WHERE escola_id = ? AND mes_referencia = ? AND estado IN ('confirmado','aprovado') AND anulado = 0 AND iva_aplicado = 1`, [tenantId, mes_referencia]),
  ])

  const dados = {
    total_recebido: fmt2(recebido.rows[0].total),
    total_cobrado: fmt2(cobrado.rows[0].total),
    total_divida: fmt2(divida.rows[0].total),
    total_iva: fmt2(ivaApurado.rows[0].total),
    num_pagamentos: 0,
    num_devedores: devedores.rows[0].n,
    status: 'fechado',
    fechado_em: new Date(),
    fechado_por: userId,
    observacoes: observacoes || null,
  }

  await db.query(
    `INSERT INTO fechos_financeiros (escola_id, mes_referencia, total_recebido, total_cobrado, total_divida, total_iva, num_devedores, status, fechado_em, fechado_por, observacoes)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'fechado', NOW(), ?, ?)
     ON CONFLICT (escola_id, mes_referencia) DO UPDATE SET total_recebido = EXCLUDED.total_recebido, total_cobrado = EXCLUDED.total_cobrado, total_divida = EXCLUDED.total_divida, total_iva = EXCLUDED.total_iva, status = 'fechado', fechado_em = NOW(), fechado_por = EXCLUDED.fechado_por`,
    [tenantId, mes_referencia, dados.total_recebido, dados.total_cobrado, dados.total_divida, dados.total_iva, dados.num_devedores, userId, dados.observacoes]
  )

  const f = await db.query('SELECT * FROM fechos_financeiros WHERE escola_id = ? AND mes_referencia = ?', [tenantId, mes_referencia])
  return f.rows[0]
}

// ─── RELATÓRIOS ───────────────────────────────────────────────────────────────
const obterRelatorio = async (tenantId, tipo, { mes_referencia, ano_lectivo } = {}) => {
  if (tipo === 'receita_mensal') {
    const r = await db.query(
      `SELECT mes_referencia, COALESCE(SUM(valor),0) AS total
       FROM pagamentos
       WHERE escola_id = ? AND estado IN ('confirmado','aprovado') AND anulado = 0 ${mes_referencia ? 'AND mes_referencia LIKE ?' : ''}
       GROUP BY mes_referencia ORDER BY mes_referencia ASC`,
      mes_referencia ? [tenantId, `${mes_referencia.substring(0,4)}%`] : [tenantId]
    )
    return r.rows
  }
  if (tipo === 'dividas_por_classe') {
    const r = await db.query(
      `SELECT gl.nome AS classe, COUNT(DISTINCT c.aluno_id) AS alunos, COALESCE(SUM(c.valor - c.valor_pago),0) AS total_divida
       FROM cobrancas c
       JOIN alunos a ON c.aluno_id = a.id
       LEFT JOIN class_groups cg ON a.class_group_id = cg.id
       LEFT JOIN grade_levels gl ON cg.grade_level_id = gl.id
       WHERE c.escola_id = ? AND c.status IN ('pendente','vencido','parcial')
       GROUP BY gl.id, gl.nome ORDER BY total_divida DESC`,
      [tenantId]
    )
    return r.rows
  }
  if (tipo === 'pagantes_mes') {
    const r = await db.query(
      `SELECT a.nome AS aluno, a.numero_matricula, cg.nome AS turma,
              SUM(p.valor) AS total_pago, COUNT(p.id) AS num_pagamentos
       FROM pagamentos p
       JOIN alunos a ON p.aluno_id = a.id
       LEFT JOIN class_groups cg ON a.class_group_id = cg.id
       WHERE p.escola_id = ? AND p.estado IN ('confirmado','aprovado') AND p.anulado = 0 ${mes_referencia ? 'AND p.mes_referencia = ?' : ''}
       GROUP BY a.id, a.nome, a.numero_matricula, cg.nome ORDER BY total_pago DESC`,
      mes_referencia ? [tenantId, mes_referencia] : [tenantId]
    )
    return r.rows
  }
  if (tipo === 'inadimplentes') {
    const r = await db.query(
      `SELECT a.nome AS aluno, a.numero_matricula, cg.nome AS turma, gl.nome AS classe,
              COUNT(c.id) AS meses_divida, SUM(c.valor - c.valor_pago) AS total_divida
       FROM cobrancas c
       JOIN alunos a ON c.aluno_id = a.id
       LEFT JOIN class_groups cg ON a.class_group_id = cg.id
       LEFT JOIN grade_levels gl ON cg.grade_level_id = gl.id
       WHERE c.escola_id = ? AND c.status IN ('pendente','vencido','parcial')
       GROUP BY a.id, a.nome, a.numero_matricula, cg.nome, gl.nome ORDER BY total_divida DESC`,
      [tenantId]
    )
    return r.rows
  }
  if (tipo === 'receita_por_categoria') {
    const r = await db.query(
      `SELECT t.categoria,
              COALESCE(SUM(p.valor),0) AS total_recebido,
              COUNT(p.id) AS num_pagamentos
       FROM pagamentos p
       JOIN taxas t ON p.taxa_id = t.id
       WHERE p.escola_id = ? AND p.estado IN ('confirmado','aprovado') AND p.anulado = 0
       ${mes_referencia ? 'AND p.mes_referencia LIKE ?' : ''}
       GROUP BY t.categoria ORDER BY total_recebido DESC`,
      mes_referencia ? [tenantId, `${mes_referencia.substring(0,4)}%`] : [tenantId]
    )
    return r.rows
  }
  if (tipo === 'receita_por_tipo') {
    const r = await db.query(
      `SELECT t.nome AS tipo_cobranca, t.categoria,
              COALESCE(SUM(p.valor),0) AS total_recebido,
              COUNT(p.id) AS num_pagamentos
       FROM pagamentos p
       JOIN taxas t ON p.taxa_id = t.id
       WHERE p.escola_id = ? AND p.estado IN ('confirmado','aprovado') AND p.anulado = 0
       ${mes_referencia ? 'AND p.mes_referencia LIKE ?' : ''}
       GROUP BY t.id, t.nome, t.categoria ORDER BY total_recebido DESC`,
      mes_referencia ? [tenantId, `${mes_referencia.substring(0,4)}%`] : [tenantId]
    )
    return r.rows
  }
  if (tipo === 'pendentes_por_categoria') {
    const r = await db.query(
      `SELECT t.categoria,
              COUNT(c.id) AS num_cobrancas,
              COUNT(DISTINCT c.aluno_id) AS num_alunos,
              COALESCE(SUM(c.valor - c.valor_pago),0) AS total_pendente
       FROM cobrancas c
       LEFT JOIN taxas t ON c.taxa_id = t.id
       WHERE c.escola_id = ? AND c.status IN ('pendente','vencido','parcial')
       GROUP BY t.categoria ORDER BY total_pendente DESC`,
      [tenantId]
    )
    return r.rows
  }
  if (tipo === 'resumo_anual') {
    const r = await db.query(
      `SELECT
         COALESCE(SUM(CASE WHEN estado IN ('confirmado','aprovado') AND anulado = 0 THEN valor ELSE 0 END),0) AS total_recebido,
         SUM(CASE WHEN estado IN ('confirmado','aprovado') AND anulado = 0 THEN 1 ELSE 0 END) AS pagamentos_confirmados,
         SUM(CASE WHEN estado = 'pendente' THEN 1 ELSE 0 END) AS pagamentos_pendentes,
         SUM(CASE WHEN estado = 'rejeitado' THEN 1 ELSE 0 END) AS pagamentos_rejeitados,
         COUNT(DISTINCT aluno_id) AS alunos_pagantes
       FROM pagamentos WHERE escola_id = ?`,
      [tenantId]
    )
    const d = await db.query(
      `SELECT COALESCE(SUM(valor - valor_pago),0) AS total_divida, COUNT(DISTINCT aluno_id) AS inadimplentes
       FROM cobrancas WHERE escola_id = ? AND status IN ('pendente','vencido','parcial')`,
      [tenantId]
    )
    return [{ ...r.rows[0], ...d.rows[0] }]
  }
  // IVA arrecadado por mês -- só considera pagamentos confirmados com
  // iva_aplicado=1 (snapshot gravado em registarPagamento). Mesmo padrão de
  // agrupamento/filtro por ano de "receita_mensal".
  if (tipo === 'iva_apurado') {
    const r = await db.query(
      `SELECT mes_referencia,
              COUNT(*) FILTER (WHERE iva_aplicado = 1) AS num_pagamentos,
              COALESCE(SUM(CASE WHEN iva_aplicado = 1 THEN valor_base_tributavel ELSE 0 END), 0) AS total_base,
              COALESCE(SUM(CASE WHEN iva_aplicado = 1 THEN valor_iva ELSE 0 END), 0) AS total_iva,
              COALESCE(SUM(CASE WHEN iva_aplicado = 1 THEN valor ELSE 0 END), 0) AS total_bruto
       FROM pagamentos
       WHERE escola_id = ? AND estado IN ('confirmado','aprovado') AND anulado = 0 ${mes_referencia ? 'AND mes_referencia LIKE ?' : ''}
       GROUP BY mes_referencia ORDER BY mes_referencia ASC`,
      mes_referencia ? [tenantId, `${mes_referencia.substring(0,4)}%`] : [tenantId]
    )
    return r.rows
  }
  // Situacao de cada aluno num mes concreto: pagou, esta pendente/vencido (com
  // dias de atraso) ou nem sequer tem cobranca gerada nesse mes -- para dar ao
  // Financeiro controlo claro de quem pagou e quem nao pagou por mes.
  if (tipo === 'situacao_mensal') {
    const mes = mes_referencia || new Date().toISOString().substring(0, 7)
    const r = await db.query(
      `SELECT a.id AS aluno_id, a.nome AS aluno_nome, a.numero_matricula,
              cg.nome AS turma_nome, gl.nome AS classe_nome,
              c.id AS cobranca_id, c.taxa_id, c.mes_referencia, c.valor, c.valor_pago, c.multa_valor, c.status AS cobranca_status,
              c.data_vencimento, t.nome AS taxa_nome,
              -- 'parcial' nunca conta como atraso -- um pagamento parcial e
              -- sinal de boa-fe, nao de divida em atraso (ver _recalcularStatusCobranca).
              CASE WHEN c.status IN ('pendente','vencido') AND c.data_vencimento IS NOT NULL
                        AND CURRENT_DATE > (date_trunc('month', c.data_vencimento) + INTERVAL '1 month 4 days')::date
                   THEN (CURRENT_DATE - (date_trunc('month', c.data_vencimento) + INTERVAL '1 month 4 days')::date) ELSE 0 END AS dias_atraso
       FROM alunos a
       LEFT JOIN class_groups cg ON a.class_group_id = cg.id
       LEFT JOIN grade_levels gl ON cg.grade_level_id = gl.id
       LEFT JOIN cobrancas c ON c.aluno_id = a.id AND c.escola_id = a.escola_id
         AND c.mes_referencia = ? AND c.status != 'cancelado'
       LEFT JOIN taxas t ON c.taxa_id = t.id
       WHERE a.escola_id = ? AND a.status = 'activo'
       ORDER BY dias_atraso DESC, a.nome ASC`,
      [mes, tenantId]
    )
    return r.rows
  }
  return []
}

module.exports = {
  obterStats,
  obterConfiguracaoIva, atualizarConfiguracaoIva, atualizarDiaVencimentoPadrao,
  listarTaxas, criarTaxa, atualizarTaxa, desactivarTaxa,
  listarCobrancas, criarCobranca, gerarCobrancasTurma, cancelarCobranca, aplicarMulta,
  listarContas, obterContaAluno, resumoPeriodo,
  listarPagamentos, registarPagamento, moverParaAnalise, confirmarPagamento, rejeitarPagamento, anularPagamento,
  listarRecibos, obterRecibo,
  listarDividas,
  listarBolsas, criarBolsa, decidirBolsa,
  listarFechos, realizarFecho,
  obterRelatorio,
  listarPlanosPropinas, criarPlanoPropinas, atualizarPlanoPropinas, gerarCobrancasDoPlano, gerarCobrancasParaAluno,
  marcarCobrancasVencidas,
}
