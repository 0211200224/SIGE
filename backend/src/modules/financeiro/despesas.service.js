// Despesas da instituição e resultado (recebido - despesas - salários).
const db = require('../../config/database')
const { registarAuditoria } = require('../../utils/auditoria')

const CATEGORIAS = ['material', 'agua_energia', 'comunicacoes', 'renda', 'manutencao', 'transporte', 'alimentacao', 'impostos', 'servicos', 'outra']
const fmt2 = (v) => Math.round((parseFloat(v) || 0) * 100) / 100
const erro = (msg, status = 400) => Object.assign(new Error(msg), { status })
const hoje = () => new Date().toISOString().slice(0, 10)

const listar = async (tenantId, { ano, mes } = {}) => {
  let where = 'd.escola_id = ?'
  const params = [tenantId]
  if (ano) {
    where += " AND to_char(d.data_despesa, 'YYYY-MM') LIKE ?"
    params.push(mes ? `${ano}-${String(mes).padStart(2, '0')}` : `${ano}-%`)
  }
  const r = await db.query(
    `SELECT d.*, to_char(d.data_despesa, 'YYYY-MM-DD') AS data, u.nome AS registado_por_nome
     FROM despesas d LEFT JOIN utilizadores u ON u.id = d.criado_por
     WHERE ${where} ORDER BY d.data_despesa DESC, d.id DESC`,
    params
  )
  return r.rows
}

const criar = async (tenantId, userId, dados) => {
  const { descricao, categoria, valor, data_despesa, metodo, beneficiario, numero_documento, observacoes } = dados
  if (!String(descricao || '').trim()) throw erro('Descreva a despesa.')
  if (!(fmt2(valor) > 0)) throw erro('Indique o valor da despesa.')
  if (!data_despesa) throw erro('Indique a data da despesa.')
  if (data_despesa > hoje()) throw erro('A data da despesa não pode ser futura.')
  const r = await db.query(
    `INSERT INTO despesas (escola_id, descricao, categoria, valor, data_despesa, metodo, beneficiario, numero_documento, observacoes, criado_por)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [tenantId, String(descricao).trim(), CATEGORIAS.includes(categoria) ? categoria : 'outra', fmt2(valor), data_despesa,
     metodo || 'Dinheiro', beneficiario || null, numero_documento || null, observacoes || null, userId]
  )
  await registarAuditoria(tenantId, userId, 'financeiro', 'registar_despesa', `Despesa de ${fmt2(valor)} MT: ${descricao}`)
  return { id: r.rows[0].insertId }
}

// Nunca se apaga: a despesa fica anulada, com motivo, e deixa de contar.
const anular = async (tenantId, userId, id, motivo) => {
  if (!String(motivo || '').trim()) throw erro('Indique o motivo da anulação.')
  const r = await db.query(
    'UPDATE despesas SET anulado = 1, anulado_motivo = ?, anulado_por = ?, anulado_em = NOW() WHERE id = ? AND escola_id = ? AND anulado = 0 RETURNING descricao, valor',
    [String(motivo).trim(), userId, id, tenantId]
  )
  if (!r.rows[0]) throw erro('Despesa não encontrada ou já anulada.', 404)
  await registarAuditoria(tenantId, userId, 'financeiro', 'anular_despesa', `Despesa anulada (${r.rows[0].valor} MT, ${r.rows[0].descricao}): ${motivo}`)
  return { message: 'Despesa anulada' }
}

// Mês a mês: facturado (cobranças do mês), recebido (pela data do pagamento),
// despesas registadas e salários das folhas processadas/pagas.
const resumo = async (tenantId, { ano } = {}) => {
  const a = String(ano || new Date().getFullYear())
  const [fact, rec, desp, sal] = await Promise.all([
    db.query(`SELECT mes_referencia AS m, SUM(valor) AS v FROM cobrancas WHERE escola_id = ? AND status <> 'cancelado' AND mes_referencia LIKE ? GROUP BY 1`, [tenantId, `${a}-%`]),
    db.query(`SELECT to_char(COALESCE(data_pagamento, criado_em), 'YYYY-MM') AS m, SUM(valor) AS v FROM pagamentos
              WHERE escola_id = ? AND estado IN ('confirmado','aprovado') AND anulado = 0 AND to_char(COALESCE(data_pagamento, criado_em), 'YYYY') = ? GROUP BY 1`, [tenantId, a]),
    db.query(`SELECT to_char(data_despesa, 'YYYY-MM') AS m, SUM(valor) AS v FROM despesas WHERE escola_id = ? AND anulado = 0 AND to_char(data_despesa, 'YYYY') = ? GROUP BY 1`, [tenantId, a]),
    db.query(`SELECT mes, SUM(COALESCE(total_bruto,0) + COALESCE(total_inss_entidade,0)) AS v FROM folha_pagamento WHERE escola_id = ? AND ano = ? AND estado IN ('processado','pago') GROUP BY 1`, [tenantId, Number(a)]),
  ])
  const mapa = (r) => Object.fromEntries(r.rows.map(x => [x.m, fmt2(x.v)]))
  const f = mapa(fact), re = mapa(rec), d = mapa(desp)
  const s = Object.fromEntries(sal.rows.map(x => [Number(x.mes), fmt2(x.v)]))
  const meses = Array.from({ length: 12 }, (_, i) => {
    const k = `${a}-${String(i + 1).padStart(2, '0')}`
    const linha = { mes: i + 1, facturado: f[k] || 0, recebido: re[k] || 0, despesas: d[k] || 0, salarios: s[i + 1] || 0 }
    linha.resultado = fmt2(linha.recebido - linha.despesas - linha.salarios)
    return linha
  })
  const total = meses.reduce((t, m) => {
    for (const c of ['facturado', 'recebido', 'despesas', 'salarios', 'resultado']) t[c] = fmt2(t[c] + m[c])
    return t
  }, { facturado: 0, recebido: 0, despesas: 0, salarios: 0, resultado: 0 })
  return { ano: a, meses, total }
}

module.exports = { listar, criar, anular, resumo, CATEGORIAS }
