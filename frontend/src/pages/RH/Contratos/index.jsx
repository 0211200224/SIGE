import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api } from '../../../services/api'
import PageHeader from '../../../components/ui/PageHeader'
import ModalContrato from './ModalContrato'

const ESTADO_CLS = {
  activo: 'bg-green-100 text-green-700',
  expirado: 'bg-orange-100 text-orange-700',
  rescindido: 'bg-red-100 text-red-700',
  renovado: 'bg-gray-100 text-gray-500',
}
const REGIME = { mensal: 'Mensal', diario: 'Diário', horario: 'Por hora' }
const fmt = (v) => parseFloat(v || 0).toLocaleString('pt-MZ', { minimumFractionDigits: 2 })
const fmtData = (d) => (d ? new Date(d).toLocaleDateString('pt-MZ') : '—')
const horas = (c) => {
  if (c.regime_salarial !== 'horario') return '—'
  return parseFloat(c.horas_mensais) > 0 ? `${parseFloat(c.horas_mensais)} h/mês` : 'por definir'
}

// Acesso directo a todos os contratos, sem passar pelo cadastro do funcionário.
// Também recebe ligações de outros ecrãs:
//   ?editar=ID  abre logo a edição desse contrato (ex: "Corrigir" na folha)
//   ?novo=ID    abre logo a criação de contrato para esse funcionário
export default function Contratos() {
  const [params, setParams] = useSearchParams()
  const [contratos, setContratos] = useState([])
  const [funcionarios, setFuncionarios] = useState([])
  const [loading, setLoading] = useState(true)
  const [busca, setBusca] = useState('')
  const [estado, setEstado] = useState('')
  const [modal, setModal] = useState(null) // { modo, base?, funcionarioId? }

  const carregar = () =>
    Promise.all([api.get('/rh/contratos'), api.get('/rh/funcionarios')])
      .then(([c, f]) => { setContratos(c.data); setFuncionarios(f.data) })
      .catch(() => {})
      .finally(() => setLoading(false))

  useEffect(() => { carregar() }, [])

  // Abre a edição/criação pedida na ligação (uma vez, quando os dados chegam).
  useEffect(() => {
    if (loading) return
    const editar = params.get('editar')
    const novo = params.get('novo')
    if (editar) {
      const ct = contratos.find(c => String(c.id) === editar)
      if (ct) setModal({ modo: 'editar', base: ct })
    } else if (novo) {
      setModal({ modo: 'criar', funcionarioId: novo })
    }
    if (editar || novo) setParams({}, { replace: true })
  }, [loading])

  const lista = useMemo(() => {
    const q = busca.trim().toLowerCase()
    return contratos.filter(c =>
      (!estado || c.estado === estado) &&
      (!q || (c.funcionario_nome || '').toLowerCase().includes(q)))
  }, [contratos, busca, estado])

  const comContrato = new Set(contratos.filter(c => c.estado === 'activo').map(c => c.funcionario_id))
  const semContrato = funcionarios.filter(f => f.estado === 'activo' && !comContrato.has(f.id))

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto">
      <PageHeader
        title="Contratos"
        subtitle="Todos os contratos da escola — edite, renove ou crie sem passar pelo cadastro"
        action={
          <button onClick={() => setModal({ modo: 'criar' })}
            className="flex items-center gap-2 bg-primary text-on-primary px-4 py-2.5 rounded-lg text-sm font-medium shadow-sm hover:-translate-y-0.5 transition-all">
            <span className="material-symbols-outlined text-[18px]">add</span>
            Novo Contrato
          </button>
        }
      />

      {modal && (
        <ModalContrato
          modo={modal.modo}
          base={modal.base}
          funcionarioId={modal.funcionarioId}
          funcionarios={funcionarios.filter(f => f.estado === 'activo')}
          onClose={() => setModal(null)}
          onSaved={carregar}
        />
      )}

      {semContrato.length > 0 && (
        <div className="mb-5 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-sm text-amber-800">
          <p className="font-semibold mb-1">{semContrato.length} funcionário(s) activo(s) sem contrato activo (não entram na folha):</p>
          <div className="flex flex-wrap gap-2">
            {semContrato.map(f => (
              <button key={f.id} onClick={() => setModal({ modo: 'criar', funcionarioId: String(f.id) })}
                className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 text-xs hover:bg-amber-100">
                {f.nome} — criar contrato
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="flex gap-3 mb-5 flex-wrap">
        <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Pesquisar funcionário..."
          className="px-3 py-2.5 rounded-xl border border-outline-variant bg-surface text-sm focus:border-primary outline-none w-full sm:w-72" />
        <select value={estado} onChange={e => setEstado(e.target.value)}
          className="px-3 py-2.5 rounded-xl border border-outline-variant bg-surface text-sm focus:border-primary outline-none">
          <option value="">Todos os estados</option>
          {Object.keys(ESTADO_CLS).map(e => <option key={e} value={e} className="capitalize">{e}</option>)}
        </select>
      </div>

      {loading ? (
        <div className="flex justify-center py-16"><span className="material-symbols-outlined animate-spin text-primary text-3xl">progress_activity</span></div>
      ) : lista.length === 0 ? (
        <div className="text-center py-16 text-on-surface-variant bg-white rounded-xl border border-outline-variant">
          <span className="material-symbols-outlined text-5xl mb-3 block">description</span>
          <p className="font-medium">Nenhum contrato encontrado</p>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-outline-variant overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-surface-bright border-b border-outline-variant">
                <tr>
                  {['Funcionário', 'Tipo', 'Regime', 'Valor (MT)', 'Horas', 'Período', 'Estado', ''].map(h => (
                    <th key={h} className="text-left px-4 py-3 font-semibold text-on-surface-variant text-xs uppercase tracking-wide whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/50">
                {lista.map(c => (
                  <tr key={c.id} className="hover:bg-surface-bright/60 transition-colors">
                    <td className="px-4 py-3 font-medium text-on-surface">
                      <Link to={`/rh/funcionarios/${c.funcionario_id}`} className="hover:text-primary">{c.funcionario_nome}</Link>
                    </td>
                    <td className="px-4 py-3 text-on-surface-variant capitalize">{c.tipo?.replace(/_/g, ' ')}</td>
                    <td className="px-4 py-3 text-on-surface-variant">{REGIME[c.regime_salarial] || c.regime_salarial}</td>
                    <td className="px-4 py-3 tabular-nums">{fmt(c.salario)}</td>
                    <td className="px-4 py-3 text-on-surface-variant whitespace-nowrap">{horas(c)}</td>
                    <td className="px-4 py-3 text-xs text-on-surface-variant whitespace-nowrap">{fmtData(c.data_inicio)} — {c.data_fim ? fmtData(c.data_fim) : 'Indeterminado'}</td>
                    <td className="px-4 py-3">
                      <span className={`px-2.5 py-1 rounded-full text-xs font-semibold capitalize ${ESTADO_CLS[c.estado] || 'bg-gray-100 text-gray-600'}`}>{c.estado}</span>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-right space-x-3">
                      {['activo', 'expirado'].includes(c.estado) && (
                        <button onClick={() => setModal({ modo: 'editar', base: c })} className="text-xs font-medium text-primary hover:underline">Editar</button>
                      )}
                      {['activo', 'expirado'].includes(c.estado) && (
                        <button onClick={() => setModal({ modo: 'renovar', base: c })} className="text-xs font-medium text-blue-600 hover:underline">Renovar</button>
                      )}
                      <Link to={`/rh/contratos/${c.id}/documento`} className="text-xs font-medium text-on-surface-variant hover:underline">Imprimir</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
