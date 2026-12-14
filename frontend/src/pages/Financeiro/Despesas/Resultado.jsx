import { useState } from 'react'
import { api } from '../../../services/api'
import { useAoVivo } from '../../../hooks/useAoVivo'

export const MESES = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro']
export const fmtMT = (v) => Number(v || 0).toLocaleString('pt-MZ', { minimumFractionDigits: 2 }) + ' MT'

function Cartao({ titulo, valor, nota, cor }) {
  return (
    <div className="bg-white rounded-xl border border-outline-variant p-4 shadow-sm min-w-0">
      <p className="text-xs text-on-surface-variant">{titulo}</p>
      <p className={`text-lg font-bold break-words ${cor}`}>{fmtMT(valor)}</p>
      {nota && <p className="text-[11px] text-on-surface-variant mt-0.5">{nota}</p>}
    </div>
  )
}

// Facturado, recebido, despesas e o que sobra — do mês e do ano. `versao`
// obriga a recarregar depois de registar ou anular uma despesa.
export default function Resultado({ ano, mes, tabela = false }) {
  const [dados, setDados] = useState(null)
  useAoVivo(() => api.get(`/financeiro/despesas/resumo?ano=${ano}`).then(setDados).catch(() => {}))
  if (!dados || String(dados.ano) !== String(ano)) return null

  const blocos = [
    ...(mes ? [{ titulo: `${MESES[mes - 1]} de ${ano}`, v: dados.meses[mes - 1] }] : []),
    { titulo: `Ano de ${ano}`, v: dados.total },
  ]
  return (
    <div className="space-y-4">
      {blocos.map(({ titulo, v }) => (
        <div key={titulo}>
          <h3 className="text-sm font-semibold text-on-surface mb-2">{titulo}</h3>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Cartao titulo="Facturado" valor={v.facturado} cor="text-on-surface" />
            <Cartao titulo="Recebido" valor={v.recebido} cor="text-blue-700" />
            <Cartao titulo="Despesas + salários" valor={v.despesas + v.salarios} cor="text-red-600"
              nota={`Despesas ${fmtMT(v.despesas)} · Salários ${fmtMT(v.salarios)}`} />
            <Cartao titulo="Resultado (recebido − gastos)" valor={v.resultado} cor={v.resultado >= 0 ? 'text-green-700' : 'text-red-700'} />
          </div>
        </div>
      ))}
      {tabela && (
        <div className="bg-white rounded-xl border border-outline-variant overflow-x-auto shadow-sm">
          <table className="w-full text-sm">
            <thead className="bg-surface-bright border-b border-outline-variant text-xs uppercase text-on-surface-variant">
              <tr>{['Mês', 'Facturado', 'Recebido', 'Despesas', 'Salários', 'Resultado'].map((h, i) => <th key={h} className={`px-4 py-2.5 ${i ? 'text-right' : 'text-left'}`}>{h}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/50 tabular-nums">
              {dados.meses.filter(m => m.facturado || m.recebido || m.despesas || m.salarios).map(m => (
                <tr key={m.mes}>
                  <td className="px-4 py-2">{MESES[m.mes - 1]}</td>
                  {['facturado', 'recebido', 'despesas', 'salarios'].map(c => <td key={c} className="px-4 py-2 text-right whitespace-nowrap">{fmtMT(m[c])}</td>)}
                  <td className={`px-4 py-2 text-right font-semibold whitespace-nowrap ${m.resultado >= 0 ? 'text-green-700' : 'text-red-700'}`}>{fmtMT(m.resultado)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
