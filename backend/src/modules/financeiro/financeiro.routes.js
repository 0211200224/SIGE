const express = require('express')
const router = express.Router()
const ctrl = require('./financeiro.controller')
const authMiddleware = require('../../middleware/auth')
const tenantMiddleware = require('../../middleware/tenant')
const requireRole = require('../../middleware/role')

router.use(authMiddleware, tenantMiddleware)

router.get('/stats', ctrl.obterStats)
router.get('/resumo-periodo', ctrl.resumoPeriodo)
router.get('/resumo', ctrl.resumo)

// Configuração fiscal (IVA)
router.get('/configuracao-iva', ctrl.obterConfiguracaoIva)
router.put('/configuracao-iva', ctrl.atualizarConfiguracaoIva)
router.put('/configuracao-vencimento', ctrl.atualizarDiaVencimentoPadrao)

// Planos de Mensalidades (geracao automatica de cobrancas)
router.get('/planos-propinas', ctrl.listarPlanosPropinas)
router.post('/planos-propinas', ctrl.criarPlanoPropinas)
router.put('/planos-propinas/:id', ctrl.atualizarPlanoPropinas)
router.post('/planos-propinas/:id/gerar', ctrl.gerarCobrancasDoPlano)

// Despesas e resultado
const soFinanceiro = requireRole('financeiro', 'director')
router.get('/despesas', soFinanceiro, ctrl.listarDespesas)
router.get('/despesas/resumo', soFinanceiro, ctrl.resumoDespesas)
router.post('/despesas', soFinanceiro, ctrl.criarDespesa)
router.patch('/despesas/:id/anular', soFinanceiro, ctrl.anularDespesa)

// Taxas (tipos de cobrança)
router.get('/taxas', ctrl.listarTaxas)
router.post('/taxas', ctrl.criarTaxa)
router.put('/taxas/:id', ctrl.atualizarTaxa)
router.delete('/taxas/:id', ctrl.desactivarTaxa)

// Cobranças
router.get('/cobrancas', ctrl.listarCobrancas)
router.post('/cobrancas', ctrl.criarCobranca)
router.post('/cobrancas/gerar-turma', ctrl.gerarCobrancasTurma)
router.delete('/cobrancas/:id', ctrl.cancelarCobranca)
router.patch('/cobrancas/:id/multa', ctrl.aplicarMulta)

// Contas de Alunos
router.get('/contas', ctrl.listarContas)
router.get('/contas/aluno/:alunoId', ctrl.obterContaAluno)

// Pagamentos
router.get('/pagamentos', ctrl.listarPagamentos)
router.post('/pagamentos', ctrl.registarPagamento)
router.patch('/pagamentos/:id/analisar', ctrl.moverParaAnalise)
router.patch('/pagamentos/:id/confirmar', ctrl.confirmarPagamento)
router.patch('/pagamentos/:id/rejeitar', ctrl.rejeitarPagamento)
router.patch('/pagamentos/:id/anular', ctrl.anularPagamento)
router.put('/pagamentos/:id/aprovar', ctrl.aprovarPagamento)
router.put('/pagamentos/:id/rejeitar', ctrl.rejeitarPagamento)

// Recibos
router.get('/recibos', ctrl.listarRecibos)
router.get('/recibos/:id', ctrl.obterRecibo)

// Dívidas
router.get('/dividas', ctrl.listarDividas)

// Bolsas
router.get('/bolsas', ctrl.listarBolsas)
router.post('/bolsas', ctrl.criarBolsa)
router.patch('/bolsas/:id/decidir', ctrl.decidirBolsa)

// Fecho Financeiro
router.get('/fechos', ctrl.listarFechos)
router.post('/fechos', ctrl.realizarFecho)

// Relatórios
router.get('/relatorios/:tipo', ctrl.obterRelatorio)

module.exports = router
