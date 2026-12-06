// Situação financeira SIMULADA do aluno de demonstração (apresentação aos
// encarregados). Existe só no portal desse aluno: nada é gravado nas
// finanças, por isso a receita, as dívidas e a numeração de recibos da
// escola ficam intactas. Apagar este ficheiro quando o aluno demo for apagado.

const ALUNO_DEMO = { escolaId: 6, alunoId: 667 }
const ehAlunoDemo = (tenantId, alunoId) => Number(tenantId) === ALUNO_DEMO.escolaId && Number(alunoId) === ALUNO_DEMO.alunoId

const MENSALIDADE = 2085
const TRANSPORTE = 2081
const AVISO = 'Recibo SIMULADO para demonstração — não comprova qualquer pagamento.'

// [taxa, valor, mês de referência, data do pagamento, método]
const PAGOS = [
  ['Matrícula', 1375, null, '2026-01-20', 'banco'],
  ['Mensalidade', MENSALIDADE, '2026-02', '2026-02-08', 'mpesa'],
  ['Mensalidade', MENSALIDADE, '2026-03', '2026-03-06', 'mpesa'],
  ['Fato de treino', 1550, null, '2026-03-12', 'numerario'],
  ['Mensalidade', MENSALIDADE, '2026-04', '2026-04-09', 'emola'],
  ['Mensalidade', MENSALIDADE, '2026-05', '2026-05-07', 'mpesa'],
  ['Mensalidade', MENSALIDADE, '2026-06', '2026-06-05', 'mpesa'],
  ['Mensalidade', MENSALIDADE, '2026-07', '2026-07-08', 'banco'],
  ['Mensalidade', MENSALIDADE, '2026-08', '2026-08-07', 'mpesa'],
  ['Mensalidade', MENSALIDADE, '2026-09', '2026-09-09', 'mpesa'],
  ['Transporte escolar', TRANSPORTE, '2026-10', '2026-10-06', 'emola'],
]

// [taxa, valor, já pago, mês de referência, vencimento]
const POR_PAGAR = [
  ['Mensalidade', MENSALIDADE, 0, '2026-10', '2026-10-10'],
  ['Transporte escolar', TRANSPORTE, 1000, '2026-11', '2026-11-10'],
  ['Provas finais', 340, 0, null, '2026-12-15'],
]

const recibos = () => PAGOS.map(([taxa_nome, valor, mes_referencia, data_pagamento, metodo], i) => ({
  id: `demo-${i + 1}`, numero_recibo: `DEMO-2026-${String(i + 1).padStart(4, '0')}`,
  taxa_nome, valor, mes_referencia, data_pagamento, metodo, estado: 'confirmado', observacoes: AVISO,
}))

const financeiroDemo = () => {
  const hoje = new Date()
  const cobrancasPendentes = POR_PAGAR.map(([taxa_nome, valor, valor_pago, mes_referencia, data_vencimento], i) => {
    const dias = Math.max(0, Math.floor((hoje - new Date(data_vencimento)) / 86400000))
    const status = valor_pago > 0 ? 'parcial' : dias > 0 ? 'vencido' : 'pendente'
    return { id: `demo-c${i + 1}`, taxa_nome, valor, valor_pago, mes_referencia, data_vencimento, status, dias_atraso: status === 'vencido' ? dias : 0 }
  })
  const restante = (c) => c.valor - c.valor_pago
  return {
    cobrancasPendentes,
    recibos: recibos(),
    totalDivida: cobrancasPendentes.reduce((s, c) => s + restante(c), 0),
    totalEmAtraso: cobrancasPendentes.filter(c => c.status === 'vencido').reduce((s, c) => s + restante(c), 0),
  }
}

const reciboDemo = (perfil, id) => {
  const r = recibos().find(x => x.id === id)
  return r && {
    ...r, aluno_nome: perfil?.nome, numero_matricula: perfil?.numero_matricula,
    turma_nome: perfil?.turma_nome, classe_nome: perfil?.classe,
  }
}

module.exports = { ehAlunoDemo, financeiroDemo, reciboDemo }
