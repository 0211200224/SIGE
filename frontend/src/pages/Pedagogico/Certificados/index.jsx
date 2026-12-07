import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../../../services/api'
import { useAuth } from '../../../contexts/AuthContext'
import PageHeader from '../../../components/ui/PageHeader'
import EmptyState from '../../../components/ui/EmptyState'
import { modeloDa } from './modelo'

const campoCls = 'rounded-xl border border-outline-variant px-4 py-2.5 text-sm outline-none focus:border-primary bg-white'
const semAcentos = (t) => (t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

// Elegível: três trimestres lançados em todas as disciplinas e média positiva.
const situacao = (a) => {
  if (a.media === null) return { elegivel: false, texto: 'sem notas no sistema' }
  if (Number(a.trimestres) < 3) return { elegivel: false, texto: 'faltam trimestres' }
  if (Number(a.media) < 9.5) return { elegivel: false, texto: 'média negativa' }
  return { elegivel: true, texto: 'elegível' }
}

export default function Certificados() {
  const { escola } = useAuth()
  const temModelo = Boolean(modeloDa(escola))
  const [alunos, setAlunos] = useState(null)
  const [erro, setErro] = useState('')
  const [busca, setBusca] = useState('')
  const [ano, setAno] = useState('')
  const [classe, setClasse] = useState('')
  const [ver, setVer] = useState('elegiveis')

  useEffect(() => {
    if (!escola) return
    api.get(`/pedagogico/certificados${temModelo ? '?classe=6' : ''}`).then(({ data }) => {
      setAlunos(data)
      // Abre no ano mais recente que já tem alunos elegíveis.
      const anos = (lista) => lista.map(a => a.ano).sort().reverse()
      setAno(anos(data.filter(a => situacao(a).elegivel))[0] || anos(data)[0] || '')
    }).catch(e => setErro(e.message))
  }, [escola, temModelo])

  if (erro) return <p className="p-6 text-sm text-red-600">{erro}</p>
  if (!alunos) return <div className="flex justify-center py-16"><span className="material-symbols-outlined animate-spin text-primary text-3xl">progress_activity</span></div>

  const anos = [...new Set(alunos.map(a => a.ano))].sort().reverse()
  const classes = [...new Set(alunos.map(a => a.classe))].sort()
  const doAno = alunos.filter(a => a.ano === ano && (!classe || a.classe === classe))
  const totalElegiveis = doAno.filter(a => situacao(a).elegivel).length
  const q = semAcentos(busca.trim())
  // A pesquisa procura em todo o ano, independentemente do separador.
  const lista = doAno.filter(a => q
    ? semAcentos(a.nome).includes(q) || semAcentos(a.numero_matricula).includes(q)
    : !temModelo || ver === 'todos' || situacao(a).elegivel === (ver === 'elegiveis'))

  return (
    <div className="p-4 sm:p-6 max-w-4xl mx-auto">
      <PageHeader title="Certificados" subtitle={temModelo ? 'Certificado da 6.ª Classe — clique no aluno para analisar e gerar' : 'Alunos por classe'} />

      {!temModelo && (
        <p className="text-sm bg-amber-50 border border-amber-200 text-amber-900 rounded-xl px-4 py-3 mb-4">
          O modelo de certificado desta escola ainda não foi disponibilizado. A emissão fica activa assim que o modelo for entregue.
        </p>
      )}

      <div className="flex flex-wrap gap-3 mb-4">
        <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Pesquisar por nome ou número" aria-label="Pesquisar aluno"
          className={`${campoCls} flex-1 min-w-[200px]`} />
        <select value={ano} onChange={e => setAno(e.target.value)} aria-label="Ano lectivo" className={campoCls}>
          {anos.map(a => <option key={a} value={a}>Ano {a}</option>)}
        </select>
        {!temModelo && (
          <select value={classe} onChange={e => setClasse(e.target.value)} aria-label="Classe" className={campoCls}>
            <option value="">Todas as classes</option>
            {classes.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        )}
      </div>

      {temModelo && !q && (
        <div className="flex flex-wrap gap-2 mb-4">
          {[['elegiveis', 'Elegíveis', totalElegiveis], ['outros', 'Por confirmar', doAno.length - totalElegiveis], ['todos', 'Todos', doAno.length]].map(([v, rotulo, n]) => (
            <button key={v} onClick={() => setVer(v)}
              className={`px-4 py-2 rounded-full text-sm font-medium border ${ver === v ? 'bg-primary text-on-primary border-primary' : 'bg-white border-outline-variant text-on-surface'}`}>
              {rotulo} ({n})
            </button>
          ))}
        </div>
      )}

      {lista.length === 0 ? (
        <EmptyState icon="person_search" title="Nenhum aluno nesta lista" description="Mude o ano, o separador ou a pesquisa." />
      ) : (
        <div className="bg-white rounded-xl border border-outline-variant divide-y divide-outline-variant">
          {lista.map(a => {
            const s = situacao(a)
            const linha = (
              <>
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-sm text-on-surface truncate">{a.nome}</p>
                  <p className="text-xs text-on-surface-variant">{a.numero_matricula} · {a.classe} · {a.turma}</p>
                </div>
                {temModelo && (
                  <span className={`text-xs font-medium px-2 py-0.5 rounded-full flex-shrink-0 ${s.elegivel ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-800'}`}>
                    {a.media !== null && `média ${Number(a.media)} · `}{s.texto}
                  </span>
                )}
              </>
            )
            return temModelo ? (
              <Link key={`${a.id}-${a.turma}`} to={`/pedagogico/certificados/${a.id}?ano=${a.ano}`} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-container-low">
                {linha}
                <span className="material-symbols-outlined text-on-surface-variant">chevron_right</span>
              </Link>
            ) : (
              <div key={`${a.id}-${a.turma}`} className="flex items-center gap-3 px-4 py-3">{linha}</div>
            )
          })}
        </div>
      )}
    </div>
  )
}
