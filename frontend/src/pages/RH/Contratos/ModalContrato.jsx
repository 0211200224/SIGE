import { useState } from 'react'
import { api } from '../../../services/api'
import { HorasMensaisInput, horasMensaisDe } from '../cargaHoraria'

export const TIPOS_CONTRATO = ['efectivo', 'termo_certo', 'termo_incerto', 'prestacao_servicos', 'estagio']
// A escola paga por dia trabalhado, por hora trabalhada ou salário mensal fixo.
export const REGIMES_SALARIAIS = [
  { v: 'diario', l: 'Diário (valor por dia trabalhado)' },
  { v: 'horario', l: 'Por hora (valor por hora trabalhada)' },
  { v: 'mensal', l: 'Mensal (salário fixo)' },
]
export const LABEL_VALOR = { mensal: 'Salário Mensal (MT) *', diario: 'Valor por Dia (MT) *', horario: 'Valor por Hora (MT) *' }
export const contratoInputCls = 'w-full px-3 py-2.5 rounded-xl border border-outline-variant text-sm focus:border-primary outline-none bg-white'
export const contratoLabelCls = 'block text-xs font-semibold text-on-surface-variant mb-1 uppercase tracking-wide'

const dia = (d) => (d ? String(d).slice(0, 10) : '')
const hoje = () => new Date().toISOString().slice(0, 10)

// Um só formulário para os três casos, aberto de qualquer ecrã:
//   modo 'criar'   - novo contrato (se não vier funcionarioId, mostra a escolha do funcionário)
//   modo 'renovar' - novo contrato a partir de um existente
//   modo 'editar'  - corrigir os dados do contrato existente (datas, valor, horas, tipo...)
export default function ModalContrato({ modo = 'criar', funcionarioId, funcionarios, base, onClose, onSaved }) {
  const editando = modo === 'editar'
  const renovando = modo === 'renovar'
  const [funcId, setFuncId] = useState(funcionarioId || base?.funcionario_id || '')
  const [form, setForm] = useState({
    tipo: base?.tipo || '',
    data_inicio: editando ? dia(base?.data_inicio) : hoje(),
    data_fim: editando ? dia(base?.data_fim) : '',
    regime_salarial: base?.regime_salarial || 'diario',
    salario: base?.salario || '',
    horas_semanais: base?.horas_semanais || '40',
    horas_mensais: base ? horasMensaisDe(base) : '',
    observacoes: editando ? (base?.observacoes || '') : '',
  })
  const [saving, setSaving] = useState(false)
  const [erro, setErro] = useState('')

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!editando && !renovando && !funcId) return setErro('Seleccione o funcionário.')
    if (!form.tipo) return setErro('Seleccione o tipo de contrato.')
    if (!form.data_inicio) return setErro('A data de início é obrigatória.')
    if (!form.salario) return setErro('O salário é obrigatório.')
    if (form.regime_salarial === 'horario' && !(parseFloat(form.horas_mensais) > 0)) return setErro('Indique as horas por mês do contrato (ex: 16, 20 ou 30).')
    setSaving(true)
    setErro('')
    try {
      if (editando) await api.put(`/rh/contratos/${base.id}`, form)
      else if (renovando) await api.post(`/rh/contratos/${base.id}/renovar`, form)
      else await api.post('/rh/contratos', { funcionario_id: funcId, ...form })
      onSaved()
      onClose()
    } catch (err) { setErro(err.message) } finally { setSaving(false) }
  }

  const titulo = editando ? 'Editar Contrato' : renovando ? 'Renovar Contrato' : 'Criar Contrato'

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-semibold text-on-surface">{titulo}</h3>
          <button onClick={onClose}><span className="material-symbols-outlined text-on-surface-variant">close</span></button>
        </div>
        {base?.funcionario_nome && <p className="text-xs text-on-surface-variant mb-3">Funcionário: <b>{base.funcionario_nome}</b></p>}
        {erro && <p className="text-sm text-red-600 bg-red-50 px-3 py-2 rounded-lg mb-3">{erro}</p>}
        <form onSubmit={handleSubmit} className="space-y-4">
          {!editando && !renovando && !funcionarioId && (
            <div>
              <label className={contratoLabelCls}>Funcionário *</label>
              <select value={funcId} onChange={e => setFuncId(e.target.value)} className={contratoInputCls}>
                <option value="">Seleccionar</option>
                {(funcionarios || []).map(f => <option key={f.id} value={f.id}>{f.nome}</option>)}
              </select>
            </div>
          )}
          <div>
            <label className={contratoLabelCls}>Tipo de Contrato *</label>
            <select value={form.tipo} onChange={e => set('tipo', e.target.value)} className={contratoInputCls}>
              <option value="">Seleccionar</option>
              {TIPOS_CONTRATO.map(t => <option key={t} value={t}>{t.replace(/_/g, ' ')}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={contratoLabelCls}>Data de Início *</label>
              <input type="date" value={form.data_inicio} onChange={e => set('data_inicio', e.target.value)} className={contratoInputCls} />
            </div>
            <div>
              <label className={contratoLabelCls}>Data de Término</label>
              <input type="date" value={form.data_fim} onChange={e => set('data_fim', e.target.value)} className={contratoInputCls} />
            </div>
          </div>
          <div>
            <label className={contratoLabelCls}>Regime Salarial</label>
            <select value={form.regime_salarial} onChange={e => set('regime_salarial', e.target.value)} className={contratoInputCls}>
              {REGIMES_SALARIAIS.map(r => <option key={r.v} value={r.v}>{r.l}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={contratoLabelCls}>
                {LABEL_VALOR[form.regime_salarial] || LABEL_VALOR.mensal}
              </label>
              <input type="number" min="0" step="0.01" value={form.salario} onChange={e => set('salario', e.target.value)} className={contratoInputCls} />
            </div>
            {form.regime_salarial === 'mensal' && (
              <div>
                <label className={contratoLabelCls}>Horas Semanais</label>
                <input type="number" min="1" max="60" value={form.horas_semanais} onChange={e => set('horas_semanais', e.target.value)} className={contratoInputCls} />
              </div>
            )}
          </div>
          {form.regime_salarial === 'horario' && (
            <HorasMensaisInput value={form.horas_mensais} onChange={v => set('horas_mensais', v)} valorHora={form.salario}
              labelCls={contratoLabelCls} inputCls={contratoInputCls} />
          )}
          <div>
            <label className={contratoLabelCls}>Observações</label>
            <textarea rows={2} value={form.observacoes} onChange={e => set('observacoes', e.target.value)} placeholder="Opcional"
              className={`${contratoInputCls} resize-none`} />
          </div>
          <div className="flex gap-3 justify-end pt-1">
            <button type="button" onClick={onClose}
              className="px-4 py-2 text-sm rounded-xl border border-outline-variant hover:bg-surface-bright">Cancelar</button>
            <button type="submit" disabled={saving}
              className="px-4 py-2 text-sm rounded-xl bg-primary text-on-primary font-semibold disabled:opacity-60">
              {saving ? 'A guardar...' : editando ? 'Guardar alterações' : titulo}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
