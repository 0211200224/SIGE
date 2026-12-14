import { useCallback, useEffect, useState } from 'react'
import { api } from '../../../services/api'
import { useToast } from '../../../contexts/ToastContext'
import PageHeader from '../../../components/ui/PageHeader'
import Resultado, { MESES, fmtMT } from './Resultado'

const CATEGORIAS = {
  material: 'Material escolar e de escritório', agua_energia: 'Água e energia', comunicacoes: 'Comunicações e internet',
  renda: 'Renda', manutencao: 'Manutenção e obras', transporte: 'Transporte e combustível', alimentacao: 'Alimentação',
  impostos: 'Impostos e taxas', servicos: 'Serviços contratados', outra: 'Outra',
}
const inp = 'w-full px-3 py-2.5 rounded-xl border border-outline-variant text-sm focus:border-primary outline-none bg-white'
const lbl = 'block text-xs font-semibold text-on-surface-variant mb-1'
const hoje = () => new Date().toISOString().slice(0, 10)
const vazio = () => ({ descricao: '', categoria: 'material', valor: '', data_despesa: hoje(), metodo: 'Dinheiro', beneficiario: '', numero_documento: '', observacoes: '' })

export default function Despesas() {
  const toast = useToast()
  const agora = new Date()
  const [ano, setAno] = useState(agora.getFullYear())
  const [mes, setMes] = useState(agora.getMonth() + 1)
  const [lista, setLista] = useState([])
  const [form, setForm] = useState(null)
  const [anular, setAnular] = useState(null)
  const [motivo, setMotivo] = useState('')
  const [aGuardar, setAGuardar] = useState(false)
  const [versao, setVersao] = useState(0)

  const carregar = useCallback(() => {
    api.get(`/financeiro/despesas?ano=${ano}${mes ? `&mes=${mes}` : ''}`).then(setLista).catch(err => toast.error(err.message))
  }, [ano, mes])
  useEffect(() => { carregar() }, [carregar])

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))
  const depois = (msg) => { toast.success(msg); setForm(null); setAnular(null); setMotivo(''); setVersao(v => v + 1); carregar() }

  const guardar = async (e) => {
    e.preventDefault(); setAGuardar(true)
    try { await api.post('/financeiro/despesas', form); depois('Despesa registada.') }
    catch (err) { toast.error(err.message) } finally { setAGuardar(false) }
  }
  const confirmarAnulacao = async (e) => {
    e.preventDefault()
    try { await api.patch(`/financeiro/despesas/${anular.id}/anular`, { motivo }); depois('Despesa anulada.') }
    catch (err) { toast.error(err.message) }
  }

  const total = lista.filter(d => !Number(d.anulado)).reduce((s, d) => s + Number(d.valor), 0)

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-5">
      <PageHeader title="Despesas e Resultado" subtitle="O que a instituição gastou e o que sobra do que recebeu"
        action={
          <button onClick={() => setForm(vazio())} className="flex items-center gap-2 bg-primary text-on-primary px-4 py-2.5 rounded-lg text-sm font-medium shadow-sm">
            <span className="material-symbols-outlined text-[18px]">add</span>Registar Despesa
          </button>
        }
      />

      <div className="flex gap-3 flex-wrap">
        <select value={mes} onChange={e => setMes(Number(e.target.value))} className={`${inp} !w-auto`}>
          <option value={0}>Todo o ano</option>
          {MESES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
        </select>
        <select value={ano} onChange={e => setAno(Number(e.target.value))} className={`${inp} !w-auto`}>
          {Array.from({ length: 5 }, (_, i) => agora.getFullYear() - i).map(a => <option key={a}>{a}</option>)}
        </select>
      </div>

      <Resultado key={`${ano}-${versao}`} ano={ano} mes={mes || null} tabela />
      <p className="text-[11px] text-on-surface-variant">Os salários entram sozinhos a partir das folhas processadas ou pagas — não os registe aqui outra vez.</p>

      <div className="bg-white rounded-xl border border-outline-variant shadow-sm overflow-x-auto">
        <div className="px-4 py-3 flex justify-between border-b border-outline-variant text-sm">
          <b>Despesas registadas</b><span>Total: <b>{fmtMT(total)}</b></span>
        </div>
        {lista.length === 0 ? <p className="text-sm text-on-surface-variant text-center py-10">Sem despesas neste período.</p> : (
          <table className="w-full text-sm">
            <tbody className="divide-y divide-outline-variant/50">
              {lista.map(d => (
                <tr key={d.id} className={Number(d.anulado) ? 'opacity-50' : ''}>
                  <td className="px-4 py-2.5 whitespace-nowrap text-xs text-on-surface-variant">{d.data.split('-').reverse().join('/')}</td>
                  <td className="px-4 py-2.5">
                    <p className={`font-medium ${Number(d.anulado) ? 'line-through' : ''}`}>{d.descricao}</p>
                    <p className="text-xs text-on-surface-variant">
                      {CATEGORIAS[d.categoria] || d.categoria} · {d.metodo}{d.beneficiario ? ` · ${d.beneficiario}` : ''}{d.numero_documento ? ` · doc. ${d.numero_documento}` : ''}
                      {d.registado_por_nome ? ` · por ${d.registado_por_nome}` : ''}{Number(d.anulado) ? ` · Anulada: ${d.anulado_motivo}` : ''}
                    </p>
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono whitespace-nowrap">{fmtMT(d.valor)}</td>
                  <td className="px-4 py-2.5 text-right">
                    {!Number(d.anulado) && <button onClick={() => setAnular(d)} className="text-xs text-red-600 hover:underline">Anular</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {form && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <form onSubmit={guardar} className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6 max-h-[90vh] overflow-y-auto space-y-3">
            <h3 className="font-semibold">Registar Despesa</h3>
            <div><label className={lbl}>Descrição *</label><input required className={inp} value={form.descricao} onChange={e => set('descricao', e.target.value)} placeholder="Ex: Factura de energia" /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className={lbl}>Valor (MT) *</label><input required type="number" min="0.01" step="0.01" className={inp} value={form.valor} onChange={e => set('valor', e.target.value)} /></div>
              <div><label className={lbl}>Data *</label><input required type="date" max={hoje()} className={inp} value={form.data_despesa} onChange={e => set('data_despesa', e.target.value)} /></div>
              <div><label className={lbl}>Categoria</label>
                <select className={inp} value={form.categoria} onChange={e => set('categoria', e.target.value)}>
                  {Object.entries(CATEGORIAS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select></div>
              <div><label className={lbl}>Método</label>
                <select className={inp} value={form.metodo} onChange={e => set('metodo', e.target.value)}>
                  {['Dinheiro', 'Transferência', 'M-Pesa', 'e-Mola', 'Cheque', 'POS'].map(m => <option key={m}>{m}</option>)}
                </select></div>
              <div><label className={lbl}>Pago a</label><input className={inp} value={form.beneficiario} onChange={e => set('beneficiario', e.target.value)} /></div>
              <div><label className={lbl}>Nº factura/recibo</label><input className={inp} value={form.numero_documento} onChange={e => set('numero_documento', e.target.value)} /></div>
            </div>
            <div><label className={lbl}>Observações</label><textarea rows={2} className={inp} value={form.observacoes} onChange={e => set('observacoes', e.target.value)} /></div>
            <div className="flex justify-end gap-3">
              <button type="button" onClick={() => setForm(null)} className="px-4 py-2 text-sm rounded-xl border border-outline-variant">Cancelar</button>
              <button type="submit" disabled={aGuardar} className="px-4 py-2 text-sm rounded-xl bg-primary text-on-primary font-semibold disabled:opacity-60">{aGuardar ? 'A guardar...' : 'Guardar'}</button>
            </div>
          </form>
        </div>
      )}

      {anular && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <form onSubmit={confirmarAnulacao} className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6 space-y-3">
            <h3 className="font-semibold">Anular despesa</h3>
            <p className="text-sm text-on-surface-variant">{anular.descricao} — {fmtMT(anular.valor)}. Fica no registo, mas deixa de contar.</p>
            <input required autoFocus className={inp} value={motivo} onChange={e => setMotivo(e.target.value)} placeholder="Motivo da anulação" />
            <div className="flex justify-end gap-3">
              <button type="button" onClick={() => setAnular(null)} className="px-4 py-2 text-sm rounded-xl border border-outline-variant">Cancelar</button>
              <button type="submit" className="px-4 py-2 text-sm rounded-xl bg-red-600 text-white font-semibold">Anular</button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
