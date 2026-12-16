import { useEffect, useState } from 'react'
import { api } from '../../services/api'

const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']
const OCULTO = '••••••'
const fmtReal = (v) => `${Number(v || 0).toLocaleString('pt-MZ', { minimumFractionDigits: 2 })} MT`

export const nomePeriodo = (ano, mes) => (mes ? `${MESES[mes - 1]} ${ano}` : `Ano ${ano}`)

// Por omissão o mês actual: em cada mês (e ano) novo o painel recomeça sozinho.
export function useResumoPeriodo() {
  const hoje = new Date()
  const [periodo, setPeriodo] = useState({ ano: hoje.getFullYear(), mes: hoje.getMonth() + 1 })
  const [resumo, setResumo] = useState(null)
  const [erro, setErro] = useState('')

  useEffect(() => {
    let vivo = true
    setResumo(null); setErro('')
    api.get(`/financeiro/resumo-periodo?ano=${periodo.ano}${periodo.mes ? `&mes=${periodo.mes}` : ''}`)
      .then(r => { if (vivo) setResumo(r) })
      .catch(() => { if (vivo) setErro('Não foi possível carregar os valores deste período.') })
    return () => { vivo = false }
  }, [periodo.ano, periodo.mes])

  return { periodo, setPeriodo, resumo, erro }
}

function Comparacao({ actual, anterior, rotulo, fmt }) {
  if (!anterior) return <span>{rotulo}: {fmt(0)}</span>
  const v = Math.round(((actual - anterior) / anterior) * 100)
  return (
    <span>
      <b className={v >= 0 ? 'text-green-700' : 'text-red-600'}>{v >= 0 ? '▲' : '▼'} {Math.abs(v)}%</b> · {rotulo}: {fmt(anterior)}
    </span>
  )
}

function Cartao({ titulo, valor, cor, icon, children }) {
  return (
    <div className="bg-white rounded-2xl border border-outline-variant shadow-sm p-4 min-w-0">
      <p className="flex items-center gap-1.5 text-xs font-semibold text-on-surface-variant uppercase">
        <span className={`material-symbols-outlined text-[18px] ${cor}`}>{icon}</span>{titulo}
      </p>
      <p className={`text-2xl font-bold mt-1 break-words ${cor}`}>{valor}</p>
      <div className="text-xs text-on-surface-variant mt-1 space-y-0.5">{children}</div>
    </div>
  )
}

// `privado`: os valores só aparecem depois de carregar no olho (usado no painel
// do director). Sem `privado`, mostra sempre (portal do Financeiro).
export default function ResumoPeriodo({ periodo, setPeriodo, resumo, erro, privado = false, ver = true, setVer }) {
  const fmt = (v) => (privado && !ver ? OCULTO : fmtReal(v))
  const hoje = new Date()
  const anos = resumo?.anos || [...new Set([periodo.ano, hoje.getFullYear()])]
  const rotuloAnterior = periodo.mes ? 'mês anterior' : 'ano anterior'
  const selectCls = 'rounded-lg border border-outline-variant px-3 py-1.5 text-sm bg-white outline-none focus:border-primary'
  const esteMes = periodo.ano === hoje.getFullYear() && periodo.mes === hoje.getMonth() + 1
  const esteAno = periodo.ano === hoje.getFullYear() && !periodo.mes

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h2 className="text-sm font-semibold text-on-surface uppercase tracking-wide flex items-center gap-2">
          Finanças — {nomePeriodo(periodo.ano, periodo.mes)}
          {privado && (
            <button onClick={() => setVer(v => !v)} title={ver ? 'Ocultar valores' : 'Mostrar valores'} aria-label={ver ? 'Ocultar valores' : 'Mostrar valores'}
              className="p-1 rounded-lg text-on-surface-variant hover:bg-surface-container normal-case">
              <span className="material-symbols-outlined text-[20px]">{ver ? 'visibility_off' : 'visibility'}</span>
            </button>
          )}
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          {[['Este mês', esteMes, hoje.getMonth() + 1], ['Este ano', esteAno, null]].map(([l, activo, mes]) => (
            <button key={l} onClick={() => setPeriodo({ ano: hoje.getFullYear(), mes })}
              className={`text-xs px-3 py-1.5 rounded-full border font-semibold ${activo ? 'bg-primary text-on-primary border-primary' : 'border-outline-variant text-on-surface-variant'}`}>
              {l}
            </button>
          ))}
          <select value={periodo.mes || ''} onChange={e => setPeriodo(p => ({ ...p, mes: Number(e.target.value) || null }))} className={selectCls}>
            <option value="">Ano inteiro</option>
            {MESES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </select>
          <select value={periodo.ano} onChange={e => setPeriodo(p => ({ ...p, ano: Number(e.target.value) }))} className={selectCls}>
            {anos.map(a => <option key={a} value={a}>{a}</option>)}
          </select>
        </div>
      </div>

      {erro ? (
        <p className="text-sm text-red-600 bg-red-50 rounded-xl px-4 py-3">{erro}</p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Cartao titulo="Recebido" icon="payments" cor="text-green-700" valor={resumo ? fmt(resumo.periodo.recebido) : '…'}>
            {resumo && <>
              <p><Comparacao fmt={fmt} actual={resumo.periodo.recebido} anterior={resumo.anterior.recebido} rotulo={rotuloAnterior} /></p>
              {periodo.mes && <p>No ano {periodo.ano}: <b>{fmt(resumo.total_ano.recebido)}</b></p>}
            </>}
          </Cartao>
          <Cartao titulo="Facturado" icon="receipt_long" cor="text-blue-700" valor={resumo ? fmt(resumo.periodo.facturado) : '…'}>
            {resumo && <>
              <p><Comparacao fmt={fmt} actual={resumo.periodo.facturado} anterior={resumo.anterior.facturado} rotulo={rotuloAnterior} /></p>
              {periodo.mes && <p>No ano {periodo.ano}: <b>{fmt(resumo.total_ano.facturado)}</b></p>}
            </>}
          </Cartao>
          <Cartao titulo={`Resultado (${periodo.mes ? 'mês' : 'ano'})`} icon="account_balance" cor={resumo && resumo.periodo.resultado < 0 ? 'text-red-700' : 'text-emerald-700'} valor={resumo ? fmt(resumo.periodo.resultado) : '…'}>
            {resumo && <>
              <p>Recebido {fmt(resumo.periodo.recebido)} − despesas {fmt(resumo.periodo.despesas)} − salários {fmt(resumo.periodo.salarios)}</p>
              {resumo.anterior.resultado > 0 && <p><Comparacao fmt={fmt} actual={resumo.periodo.resultado} anterior={resumo.anterior.resultado} rotulo={rotuloAnterior} /></p>}
              {periodo.mes && <p>No ano {periodo.ano}: <b>{fmt(resumo.total_ano.resultado)}</b></p>}
            </>}
          </Cartao>
          <Cartao titulo="Dívida em aberto" icon="money_off" cor="text-red-600" valor={resumo ? fmt(resumo.divida.total) : '…'}>
            {resumo && <>
              <p>Deste ano: {fmt(resumo.divida.deste_ano)}</p>
              <p>De anos anteriores: {fmt(resumo.divida.anteriores)}</p>
              <p>{resumo.divida.devedores} aluno(s) com dívida</p>
            </>}
          </Cartao>
        </div>
      )}
    </div>
  )
}
