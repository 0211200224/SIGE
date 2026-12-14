// Controlo de pagamentos repetidos: cada tipo de cobrança só se paga uma vez
// por período (o pagamento parcial continua a ser possível até completar o
// valor). 'avulsa' e os tipos de valor variável não têm limite.
const db = require('../../config/database')

const NOMES = { semanal: 'nesta semana', mensal: 'neste mês', trimestral: 'neste trimestre', anual: 'neste ano', 'única': '(pagamento único)' }

const condicaoPeriodo = (periodicidade, ref, data) => {
  const [ano, mes] = ref.split('-').map(Number)
  if (periodicidade === 'semanal') return { sql: " AND date_trunc('week', COALESCE(data_pagamento, criado_em)) = date_trunc('week', ?::date)", params: [data] }
  if (periodicidade === 'mensal') return { sql: ' AND mes_referencia = ?', params: [ref] }
  if (periodicidade === 'trimestral') {
    const ini = Math.floor((mes - 1) / 3) * 3 + 1
    return { sql: ' AND mes_referencia IN (?, ?, ?)', params: [0, 1, 2].map(i => `${ano}-${String(ini + i).padStart(2, '0')}`) }
  }
  if (periodicidade === 'anual') return { sql: " AND COALESCE(mes_referencia, to_char(COALESCE(data_pagamento, criado_em), 'YYYY-MM')) LIKE ?", params: [`${ano}-%`] }
  return { sql: '', params: [] } // única: conta todos os pagamentos deste tipo
}

const verificarRepetido = async ({ tenantId, alunoId, taxa, taxaId, valor, mesReferencia, dataPagamento }) => {
  const periodicidade = taxa.periodicidade || 'mensal'
  if (taxa.valor_variavel || !NOMES[periodicidade]) return
  const ref = mesReferencia || dataPagamento.slice(0, 7)
  const { sql, params } = condicaoPeriodo(periodicidade, ref, dataPagamento)
  const pago = await db.query(
    `SELECT COALESCE(SUM(valor),0) AS total, string_agg(numero_recibo, ', ') AS recibos FROM pagamentos
     WHERE escola_id = ? AND aluno_id = ? AND taxa_id = ? AND anulado = 0 AND estado <> 'rejeitado'${sql}`,
    [tenantId, alunoId, taxaId, ...params]
  )
  const ja = Number(pago.rows[0].total)
  if (!(ja > 0)) return
  // O devido no período é o da cobrança desse mês (com bolsa ou multa), se
  // existir; senão o valor de tabela.
  const c = await db.query(
    "SELECT MAX(valor) AS v FROM cobrancas WHERE escola_id = ? AND aluno_id = ? AND taxa_id = ? AND mes_referencia = ? AND status <> 'cancelado'",
    [tenantId, alunoId, taxaId, ref]
  )
  const devido = Number(c.rows[0]?.v ?? taxa.valor)
  if (ja + Number(valor) <= devido + 0.01) return
  const falta = Math.max(0, devido - ja)
  throw Object.assign(new Error(
    `"${taxa.nome}" já foi paga ${NOMES[periodicidade]}${periodicidade === 'mensal' ? ` (${ref})` : ''} — recibo ${pago.rows[0].recibos || 's/n'}.` +
    (falta > 0.01 ? ` Falta apenas ${falta.toFixed(2)} MT.` : ' Não é possível pagar outra vez.')
  ), { status: 409 })
}

module.exports = { verificarRepetido }
