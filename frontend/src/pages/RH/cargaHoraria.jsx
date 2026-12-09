import { useEffect, useState } from 'react'
import { api } from '../../services/api'

// Contrato por hora: a carga horária é o TOTAL DE HORAS POR MÊS (ex: 16, 20
// ou 30). As faltas, em horas, descontam desse total na folha.
const HORAS_COMUNS = [16, 20, 30]

// Contratos antigos só têm o horário por dia da semana (chaves ISO 1..7):
// converte-o num total mensal aproximado para pré-preencher a edição.
export const horasMensaisDe = (ct) => {
  const hm = parseFloat(ct?.horas_mensais)
  if (hm > 0) return String(hm)
  let h = ct?.horario_semanal
  if (typeof h === 'string') { try { h = JSON.parse(h) } catch { h = null } }
  const semana = h ? ['1', '2', '3', '4', '5', '6', '7'].reduce((s, k) => s + (parseFloat(h[k]) || 0), 0) : 0
  return semana > 0 ? String(Math.round(semana * 4.33)) : ''
}

export function HorasMensaisInput({ value, onChange, valorHora, labelCls, inputCls }) {
  const horas = parseFloat(value) || 0
  return (
    <div>
      <label className={labelCls}>Horas por mês do contrato *</label>
      <input type="number" min="1" max="744" step="0.5" value={value ?? ''} placeholder="Ex: 20"
        onChange={e => onChange(e.target.value)} className={inputCls} />
      <div className="flex gap-1.5 mt-1.5">
        {HORAS_COMUNS.map(h => (
          <button type="button" key={h} onClick={() => onChange(String(h))}
            className={`px-2.5 py-1 rounded-lg text-xs border ${horas === h ? 'bg-primary text-on-primary border-primary' : 'border-outline-variant hover:bg-surface-bright'}`}>
            {h} h
          </button>
        ))}
      </div>
      <p className="text-[11px] text-on-surface-variant mt-1">
        Total de horas que o funcionário dá por mês.
        {parseFloat(valorHora) > 0 && horas > 0 && <> Salário previsto ≈ <b>{(parseFloat(valorHora) * horas).toLocaleString('pt-MZ', { minimumFractionDigits: 2 })} MT</b>/mês.</>}
        {' '}Na folha: horas do contrato − horas de faltas injustificadas.
      </p>
    </div>
  )
}

// Para o registo de faltas: pergunta ao backend o regime do funcionário na
// data e, se for por hora, o total de horas mensais e as que já faltou.
export function usePrevistoFalta(funcionarioId, data) {
  const [previsto, setPrevisto] = useState(null)
  useEffect(() => {
    setPrevisto(null)
    if (!funcionarioId || !data) return
    let vivo = true
    api.get(`/rh/faltas/previsto?funcionario_id=${funcionarioId}&data=${data}`)
      .then(r => { if (vivo) setPrevisto(r?.data || null) })
      .catch(() => { if (vivo) setPrevisto(null) })
    return () => { vivo = false }
  }, [funcionarioId, data])
  return previsto
}

// Campo "Horas em falta" -- só aparece para funcionários por hora.
export function CampoHorasFalta({ previsto, value, onChange, labelCls, inputCls }) {
  if (!previsto || previsto.regime_salarial !== 'horario') return null
  const mensal = Number(previsto.horas_mensais) || 0
  if (!(mensal > 0)) {
    return <p className="text-xs text-red-600 bg-red-50 px-3 py-2 rounded-lg">O contrato deste funcionário (por hora) não tem as horas mensais. Actualize o contrato antes de registar a falta.</p>
  }
  const ja = Number(previsto.horas_ja_em_falta) || 0
  return (
    <div>
      <label className={labelCls}>Horas em falta *</label>
      <input type="number" min="0.5" max={Math.max(0.5, mensal - ja)} step="0.5" value={value ?? ''} placeholder="Ex: 1 ou 2"
        onChange={e => onChange(e.target.value)} className={inputCls} required />
      <p className="text-[11px] text-on-surface-variant mt-1">
        Funcionário por hora: <b>{mensal} h</b> por mês no contrato{ja > 0 && <>, já com <b>{ja} h</b> de falta este mês</>}.
        As horas em falta são subtraídas ao total na folha.
      </p>
    </div>
  )
}
