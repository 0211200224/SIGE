import { useEffect, useState } from 'react'
import { api } from '../../services/api'

// Carga horária prevista de um contrato por hora: horas por dia da semana
// (chaves ISO 1 = segunda ... 7 = domingo), igual ao backend.
export const DIAS_SEMANA = [
  { k: '1', l: 'Seg' }, { k: '2', l: 'Ter' }, { k: '3', l: 'Qua' }, { k: '4', l: 'Qui' },
  { k: '5', l: 'Sex' }, { k: '6', l: 'Sáb' }, { k: '7', l: 'Dom' },
]
export const HORARIO_VAZIO = { 1: '', 2: '', 3: '', 4: '', 5: '', 6: '', 7: '' }

export const lerHorario = (v) => {
  if (!v) return { ...HORARIO_VAZIO }
  let obj = v
  if (typeof v === 'string') { try { obj = JSON.parse(v) } catch { return { ...HORARIO_VAZIO } } }
  const out = { ...HORARIO_VAZIO }
  DIAS_SEMANA.forEach(({ k }) => { const h = parseFloat(obj?.[k]); out[k] = h > 0 ? String(h) : '' })
  return out
}
export const totalSemana = (h) => DIAS_SEMANA.reduce((s, { k }) => s + (parseFloat(h?.[k]) || 0), 0)

export function CargaHorariaInput({ value, onChange, valorHora, labelCls, inputCls }) {
  const total = totalSemana(value)
  const mensal = total * 4.33
  return (
    <div>
      <label className={labelCls}>Carga horária prevista (horas por dia) *</label>
      <div className="grid grid-cols-7 gap-1.5">
        {DIAS_SEMANA.map(({ k, l }) => (
          <div key={k} className="text-center">
            <span className="block text-[11px] font-semibold text-on-surface-variant mb-0.5">{l}</span>
            <input type="number" min="0" max="24" step="0.5" value={value?.[k] ?? ''} placeholder="0"
              onChange={e => onChange({ ...value, [k]: e.target.value })}
              className={`${inputCls} !px-1 text-center`} />
          </div>
        ))}
      </div>
      <p className="text-[11px] text-on-surface-variant mt-1">
        Total: <b>{total} h/semana</b> (≈ {Math.round(mensal)} h/mês).
        {parseFloat(valorHora) > 0 && total > 0 && <> Salário previsto ≈ <b>{(parseFloat(valorHora) * mensal).toLocaleString('pt-MZ', { minimumFractionDigits: 2 })} MT</b>/mês.</>}
        {' '}Na folha: horas previstas no mês − horas de faltas injustificadas.
      </p>
    </div>
  )
}

// Para o registo de faltas: pergunta ao backend o regime do funcionário na
// data e, se for por hora, as horas que estavam previstas nesse dia.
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
  const prev = Number(previsto.horas_previstas) || 0
  if (!previsto.horario_semanal) {
    return <p className="text-xs text-red-600 bg-red-50 px-3 py-2 rounded-lg">O contrato deste funcionário (por hora) não tem a carga horária por dia. Actualize o contrato antes de registar a falta.</p>
  }
  if (prev <= 0) {
    return <p className="text-xs text-amber-700 bg-amber-50 px-3 py-2 rounded-lg">Funcionário por hora sem horas previstas neste dia da semana — não há falta a registar.</p>
  }
  const opcoes = []
  for (let h = 0.5; h <= prev + 1e-9; h += 0.5) opcoes.push(Math.round(h * 10) / 10)
  if (!opcoes.includes(prev)) opcoes.push(prev)
  return (
    <div>
      <label className={labelCls}>Horas em falta</label>
      <select value={value === '' || value === undefined ? String(prev) : String(value)} onChange={e => onChange(e.target.value)} className={inputCls}>
        {opcoes.map(h => <option key={h} value={String(h)}>{h} h{h === prev ? ' (dia inteiro)' : ''}</option>)}
      </select>
      <p className="text-[11px] text-on-surface-variant mt-1">Funcionário por hora: <b>{prev} h</b> previstas neste dia pelo contrato.</p>
    </div>
  )
}
