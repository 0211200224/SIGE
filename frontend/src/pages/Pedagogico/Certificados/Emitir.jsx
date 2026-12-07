import { useEffect, useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { api } from '../../../services/api'
import Folha from './Folha'
import { DISCIPLINAS, modeloDa, notaFinal, classificacao, valido } from './modelo'

const campoCls = 'w-full rounded-lg border border-outline-variant px-3 py-2 text-sm outline-none focus:border-primary bg-white'

function Campo({ rotulo, valor, onChange, ...p }) {
  return (
    <label className="block">
      <span className="block text-xs font-medium text-on-surface-variant mb-1">{rotulo}</span>
      <input {...p} value={valor || ''} onChange={e => onChange(e.target.value)} className={campoCls} />
    </label>
  )
}

export default function CertificadoEmitir() {
  const { alunoId } = useParams()
  const anoPedido = useSearchParams()[0].get('ano')
  const [dados, setDados] = useState(null)
  const [erro, setErro] = useState('')
  const [form, setForm] = useState(null)
  const [assin, setAssin] = useState(null)

  useEffect(() => {
    setForm(null); setErro('')
    api.get(`/pedagogico/certificados/${alunoId}`).then(({ data }) => {
      const modelo = modeloDa(data.escola)
      if (!modelo) { setErro('O modelo de certificado desta escola ainda não foi disponibilizado.'); return }
      const a = data.aluno
      // Ano do certificado: o mais recente em que o aluno tem notas da 6.ª.
      const anos = [...new Set(data.medias.filter(x => x.classe.startsWith('6')).map(x => x.ano))]
      setDados({ ...data, anos })
      setAssin({ ...modelo, secretaria: '' })
      setForm({
        nome: a.nome, genero: a.genero || '', data_nascimento: a.data_nascimento || '',
        natural: '', distrito: '', provincia: a.naturalidade || '',
        nome_pai: a.nome_pai || '', nome_mae: a.nome_mae || '',
        ano: anoPedido || anos[0] || a.ano_lectivo || String(new Date().getFullYear()), pauta: '', notas: {},
      })
    }).catch(e => setErro(e.message))
  }, [alunoId, anoPedido])

  const medias = useMemo(() => Object.fromEntries(
    (dados?.medias || []).filter(x => x.ano === form?.ano && x.classe.startsWith('6')).map(x => [x.disciplina, x])
  ), [dados, form?.ano])

  if (erro) return <p className="p-6 text-sm text-red-600">{erro}</p>
  if (!form) return <div className="flex justify-center py-16"><span className="material-symbols-outlined animate-spin text-primary text-3xl">progress_activity</span></div>

  const set = (k) => (v) => setForm(f => ({ ...f, [k]: v }))
  const setNota = (disc, k, v) => setForm(f => ({ ...f, notas: { ...f.notas, [disc]: { ...f.notas[disc], [k]: v } } }))

  // O que o professor lançou aparece já preenchido; a secretaria pode corrigir.
  const linhas = DISCIPLINAS.map(d => {
    const freq = form.notas[d.nome]?.freq ?? (medias[d.nome] ? String(Number(medias[d.nome].media)) : '')
    const exame = form.notas[d.nome]?.exame ?? ''
    return { ...d, freq, ex: exame, final: notaFinal(freq, exame), incompleta: medias[d.nome] && Number(medias[d.nome].trimestres_concluidos) < 3 }
  })
  const cf = classificacao(linhas.map(l => l.final))

  const faltam = [
    !form.genero && 'sexo', !form.data_nascimento && 'data de nascimento', !form.natural && 'naturalidade', !form.distrito && 'distrito',
    !form.provincia && 'província', !form.nome_pai && 'nome do pai', !form.nome_mae && 'nome da mãe', !form.pauta && 'número da pauta',
    cf === null && 'notas de todas as disciplinas', !assin.gestora && 'nome do director',
    linhas.some(l => (l.freq !== '' && !valido(l.freq)) || (l.ex !== '' && !valido(l.ex))) && 'notas entre 0 e 20',
    linhas.some(l => l.exame && l.ex === '') && 'notas de exame',
  ].filter(Boolean)

  return (
    <div className="p-4 sm:p-6 print:p-0">
      <style>{`@media print { @page { size: A4 portrait; margin: 0 } body { background: #fff } .folha-certificado { zoom: 1 !important } }`}</style>

      <div className="print:hidden max-w-5xl mx-auto mb-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link to="/pedagogico/certificados" className="flex items-center gap-1 text-sm text-on-surface-variant hover:text-primary">
            <span className="material-symbols-outlined text-[18px]">arrow_back</span>Outro aluno
          </Link>
          <button onClick={() => window.print()} disabled={faltam.length > 0}
            className="flex items-center gap-2 bg-primary text-on-primary px-5 py-2.5 rounded-xl text-sm font-semibold disabled:opacity-50">
            <span className="material-symbols-outlined text-[18px]">print</span>Imprimir / Guardar PDF
          </button>
        </div>
        {faltam.length > 0 && (
          <p className="text-xs bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-4 py-3">
            <b>Para imprimir falta:</b> {faltam.join(', ')}.
          </p>
        )}

        <div className="bg-white rounded-xl border border-outline-variant p-4">
          <p className="text-sm font-semibold mb-3">Dados do aluno — confirme com o documento de identificação</p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Campo rotulo="Nome completo" valor={form.nome} onChange={set('nome')} />
            <label className="block">
              <span className="block text-xs font-medium text-on-surface-variant mb-1">Sexo</span>
              <select value={form.genero} onChange={e => set('genero')(e.target.value)} className={campoCls}>
                <option value="">Escolher</option><option value="F">Feminino</option><option value="M">Masculino</option>
              </select>
            </label>
            <Campo rotulo="Data de nascimento" type="date" valor={form.data_nascimento} onChange={set('data_nascimento')} />
            <Campo rotulo="Natural de" valor={form.natural} onChange={set('natural')} />
            <Campo rotulo="Distrito" valor={form.distrito} onChange={set('distrito')} />
            <Campo rotulo="Província" valor={form.provincia} onChange={set('provincia')} />
            <Campo rotulo="Nome do pai" valor={form.nome_pai} onChange={set('nome_pai')} />
            <Campo rotulo="Nome da mãe" valor={form.nome_mae} onChange={set('nome_mae')} />
            <div className="grid grid-cols-2 gap-3">
              <Campo rotulo="Ano lectivo" type="number" valor={form.ano} onChange={v => setForm(f => ({ ...f, ano: v, notas: {} }))} />
              <Campo rotulo="Pauta N.º" valor={form.pauta} onChange={set('pauta')} />
            </div>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-outline-variant p-4 overflow-x-auto">
          <p className="text-sm font-semibold">Notas</p>
          <p className="text-xs text-on-surface-variant mb-3">
            A média de frequência vem do sistema quando existe. Com exame, nota final = (2 × frequência + exame) ÷ 3. <b>Confira sempre com a pauta.</b>
          </p>
          <table className="w-full text-sm">
            <thead><tr className="text-xs text-on-surface-variant text-left">
              <th className="py-1">Disciplina</th><th className="px-2">Frequência</th><th className="px-2">Exame</th><th className="px-2">Final</th>
            </tr></thead>
            <tbody>
              {linhas.map(l => (
                <tr key={l.nome} className="border-t border-outline-variant">
                  <td className="py-1.5">{l.nome}{l.incompleta && <span className="block text-[11px] text-amber-700">no sistema faltam trimestres</span>}</td>
                  <td className="px-2"><input type="number" min="0" max="20" step="0.25" value={l.freq} onChange={e => setNota(l.nome, 'freq', e.target.value)} aria-label={`Frequência de ${l.nome}`} className={`${campoCls} w-24`} /></td>
                  <td className="px-2">{l.exame
                    ? <input type="number" min="0" max="20" step="0.25" value={l.ex} onChange={e => setNota(l.nome, 'exame', e.target.value)} aria-label={`Exame de ${l.nome}`} className={`${campoCls} w-24`} />
                    : <span className="text-xs text-on-surface-variant">sem exame</span>}</td>
                  <td className="px-2 font-bold tabular-nums">{l.final ?? '—'}</td>
                </tr>
              ))}
              <tr className="border-t-2 border-outline-variant font-bold"><td className="py-2" colSpan={3}>Classificação final</td><td className="px-2">{cf ?? '—'}</td></tr>
            </tbody>
          </table>
        </div>

        <div className="bg-white rounded-xl border border-outline-variant p-4">
          <p className="text-sm font-semibold mb-3">Assinaturas</p>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <Campo rotulo="Quem certifica" valor={assin.gestora} onChange={v => setAssin(a => ({ ...a, gestora: v }))} />
            <Campo rotulo="Secretaria (opcional)" valor={assin.secretaria} onChange={v => setAssin(a => ({ ...a, secretaria: v }))} />
            <Campo rotulo="Adj. Pedagógico" valor={assin.adjunto} onChange={v => setAssin(a => ({ ...a, adjunto: v }))} />
            <Campo rotulo="Director(a)" valor={assin.directora} onChange={v => setAssin(a => ({ ...a, directora: v }))} />
          </div>
        </div>
      </div>

      <div className="overflow-x-auto print:overflow-visible">
        <div className="mx-auto w-max shadow-lg print:shadow-none">
          <Folha m={assin} d={{ ...form, secretaria: assin.secretaria, disciplinas: linhas, classificacao: cf }} />
        </div>
      </div>
    </div>
  )
}
