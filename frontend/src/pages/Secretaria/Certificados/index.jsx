import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { api } from '../../../services/api'
import PageHeader from '../../../components/ui/PageHeader'
import EmptyState from '../../../components/ui/EmptyState'

export default function Certificados() {
  const base = '/' + useLocation().pathname.split('/')[1]
  const [busca, setBusca] = useState('')
  const [alunos, setAlunos] = useState([])
  const [aProcurar, setAProcurar] = useState(false)

  useEffect(() => {
    if (busca.trim().length < 3) { setAlunos([]); setAProcurar(false); return }
    setAProcurar(true)
    let vivo = true
    const t = setTimeout(() => {
      api.get(`/secretaria/alunos?search=${encodeURIComponent(busca.trim())}`)
        .then(r => { if (vivo) setAlunos((r.data || []).slice(0, 30)) })
        .catch(() => { if (vivo) setAlunos([]) })
        .finally(() => { if (vivo) setAProcurar(false) })
    }, 350)
    return () => { vivo = false; clearTimeout(t) }
  }, [busca])

  return (
    <div className="p-4 sm:p-6 max-w-4xl mx-auto">
      <PageHeader title="Certificados" subtitle="Certificado da 6.ª Classe — procure o aluno, confirme os dados e imprima" />
      <input autoFocus value={busca} onChange={e => setBusca(e.target.value)} placeholder="Nome ou número do aluno (mín. 3 letras)"
        className="w-full rounded-xl border border-outline-variant px-4 py-3 text-sm outline-none focus:border-primary bg-white mb-4" />

      {busca.trim().length < 3 ? (
        <EmptyState icon="workspace_premium" title="Procure um aluno" description="Também aparecem os alunos que já concluíram." />
      ) : aProcurar ? (
        <p className="text-sm text-on-surface-variant">A procurar…</p>
      ) : alunos.length === 0 ? (
        <EmptyState icon="person_search" title="Nenhum aluno encontrado" description="Verifique o nome." />
      ) : (
        <div className="bg-white rounded-xl border border-outline-variant divide-y divide-outline-variant">
          {alunos.map(a => (
            <Link key={a.id} to={`${base}/certificados/${a.id}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-surface-container-low">
              <div className="min-w-0">
                <p className="font-medium text-sm text-on-surface truncate">{a.nome}</p>
                <p className="text-xs text-on-surface-variant">
                  {a.numero_matricula} · {a.status === 'concluido' ? `concluído (${a.ano_lectivo})` : a.classe_nome || 'sem turma'}
                </p>
              </div>
              <span className="material-symbols-outlined text-on-surface-variant">chevron_right</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
