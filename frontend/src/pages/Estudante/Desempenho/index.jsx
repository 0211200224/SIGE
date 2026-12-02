import { useEffect, useMemo, useState } from 'react'
import {
  ResponsiveContainer, RadarChart, PolarGrid, PolarAngleAxis, PolarRadiusAxis, Radar,
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, BarChart, Bar, ReferenceLine, AreaChart, Area,
} from 'recharts'
import { MOCK_DESEMPENHO } from './mock'
import { api } from '../../../services/api'
import EmptyState from '../../../components/ui/EmptyState'
import { analisar, COR, corTendencia, corNotaHex } from './analise'
import { CATEGORIA_POR_ID } from '../../../utils/frasesAvaliacao'

// ── Pequenos blocos reutilizáveis ───────────────────────────────────────────
const fmtPct = (v) => (v === null || v === undefined ? '—' : `${v > 0 ? '+' : ''}${v}%`)
const iniciais = (nome = '') => nome.split(' ').filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase()
const ICONE_TEND = { sobe: 'arrow_upward', desce: 'arrow_downward', estavel: 'trending_flat', novo: 'fiber_new' }
const TOM = {
  positivo: 'bg-green-50 text-green-700 border-green-200',
  atencao: 'bg-amber-50 text-amber-800 border-amber-200',
  neutro: 'bg-slate-50 text-slate-600 border-slate-200',
}
const TOM_ICON = { positivo: 'check_circle', atencao: 'error', neutro: 'info' }

function Cartao({ className = '', children }) {
  return <section className={`bg-white rounded-2xl border border-outline-variant shadow-sm p-5 sm:p-6 ${className}`}>{children}</section>
}
function Titulo({ icon, titulo, sub }) {
  return (
    <div className="flex items-start gap-3 mb-4">
      <span className="w-9 h-9 rounded-xl bg-primary/8 text-primary flex items-center justify-center shrink-0" style={{ background: 'rgba(3,22,53,.07)' }}>
        <span className="material-symbols-outlined text-[20px]">{icon}</span>
      </span>
      <div>
        <h2 className="font-bold text-on-surface leading-tight">{titulo}</h2>
        {sub && <p className="text-xs text-on-surface-variant mt-0.5">{sub}</p>}
      </div>
    </div>
  )
}
function Variacao({ v, grande }) {
  const t = v === null ? 'novo' : v >= 3 ? 'sobe' : v <= -3 ? 'desce' : 'estavel'
  const cor = corTendencia(t)
  return (
    <span className={`inline-flex items-center gap-0.5 font-bold rounded-full ${grande ? 'text-sm px-2.5 py-1' : 'text-[11px] px-2 py-0.5'}`}
      style={{ color: cor, background: `${cor}1a` }}>
      <span className={`material-symbols-outlined ${grande ? 'text-[16px]' : 'text-[13px]'}`}>{ICONE_TEND[t]}</span>
      {v === null ? 'Novo' : fmtPct(v)}
    </span>
  )
}

// Anel de progresso (valor 0-20 ou percentagem)
function Anel({ pct, cor, tamanho = 170, espessura = 14, children }) {
  const r = (tamanho - espessura) / 2
  const c = 2 * Math.PI * r
  const id = `g${Math.round(pct)}${cor.replace('#', '')}`
  return (
    <div className="relative shrink-0" style={{ width: tamanho, height: tamanho }}>
      <svg width={tamanho} height={tamanho} className="-rotate-90">
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={cor} stopOpacity=".55" />
            <stop offset="100%" stopColor={cor} />
          </linearGradient>
        </defs>
        <circle cx={tamanho / 2} cy={tamanho / 2} r={r} fill="none" stroke="rgba(255,255,255,.14)" strokeWidth={espessura} />
        <circle cx={tamanho / 2} cy={tamanho / 2} r={r} fill="none" stroke={`url(#${id})`} strokeWidth={espessura} strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(100, Math.max(0, pct)) / 100)} style={{ transition: 'stroke-dashoffset 1s ease' }} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">{children}</div>
    </div>
  )
}

// ── Ecrã: carrega os dados reais do aluno (ou, com ?demo, os de demonstração) ─
export default function EstudanteDesempenho() {
  const [dados, setDados] = useState(null)
  const [erro, setErro] = useState('')

  useEffect(() => {
    if (new URLSearchParams(window.location.search).has('demo')) { setDados(MOCK_DESEMPENHO); return }
    api.get('/estudante/desempenho')
      .then(r => {
        const d = r.data
        // O trimestre em curso é o mais avançado que já tem alguma nota.
        setDados({ ...d, trimestreActual: Math.max(1, ...d.notas.map(n => Number(n.trimestre))) })
      })
      .catch(() => setErro('Não foi possível carregar a ficha de desempenho.'))
  }, [])

  if (erro) return <div className="p-6 max-w-3xl mx-auto"><EmptyState icon="error" title="Ficha indisponível" description={erro} action={null} /></div>
  if (!dados) {
    return (
      <div className="flex justify-center items-center min-h-[60vh]">
        <span className="material-symbols-outlined animate-spin text-primary text-4xl">progress_activity</span>
      </div>
    )
  }
  if (!dados.notas.length) {
    return <div className="p-6 max-w-3xl mx-auto"><EmptyState icon="insights" title="Ainda sem notas lançadas" description="A ficha de desempenho aparece assim que os professores lançarem as primeiras notas." action={null} /></div>
  }
  return <Ficha dados={dados} />
}

function Ficha({ dados }) {
  const A = useMemo(() => analisar(dados), [dados])
  const { aluno } = dados
  const [selecionada, setSelecionada] = useState('geral')

  const serieEvolucao = useMemo(() => {
    const disc = A.disciplinas.find(d => String(d.id) === String(selecionada))
    return A.porTrimestre.map(t => ({
      rotulo: t.rotulo,
      geral: t.media,
      disciplina: disc ? disc.trimestres[t.trimestre].media_trimestral : null,
    }))
  }, [A, selecionada])
  const disciplinaSel = A.disciplinas.find(d => String(d.id) === String(selecionada))

  const corAssid = A.frequencia.assiduidade >= 90 ? COR.verde : A.frequencia.assiduidade >= 75 ? COR.laranja : COR.vermelho
  const pctMedia = A.mediaGeral !== null ? (A.mediaGeral / 20) * 100 : 0
  const variacoesOrdenadas = [...A.disciplinas].filter(d => d.variacao !== null).sort((a, b) => b.variacao - a.variacao)

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-5">
      {dados.demo && (
        <div className="flex items-center gap-2 text-xs bg-amber-50 border border-amber-200 text-amber-800 rounded-xl px-4 py-2">
          <span className="material-symbols-outlined text-[16px]">science</span>
          <span><b>Dados de demonstração.</b> Esta ficha mostra um aluno fictício para apresentar a funcionalidade; com notas reais, é preenchida automaticamente.</span>
        </div>
      )}

      {/* ═══ FICHA DO ALUNO ═══ */}
      <section className="rounded-3xl text-white p-5 sm:p-8 shadow-lg relative overflow-hidden"
        style={{ background: 'linear-gradient(135deg,#031635 0%,#1a2b4b 55%,#2a4a86 120%)' }}>
        <div className="absolute -right-24 -top-24 w-72 h-72 rounded-full opacity-20 blur-3xl" style={{ background: A.nivel.cor }} />
        <div className="absolute -left-16 -bottom-24 w-64 h-64 rounded-full opacity-10 blur-3xl bg-sky-400" />
        <div className="relative grid grid-cols-1 lg:grid-cols-[auto_1fr_auto] gap-6 lg:gap-10 items-center">
          {/* Identidade */}
          <div className="flex lg:flex-col items-center lg:items-start gap-4">
            <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl flex items-center justify-center text-3xl font-black shrink-0 border-2"
              style={{ background: 'rgba(255,255,255,.1)', borderColor: A.nivel.cor }}>
              {aluno.foto ? <img src={aluno.foto} alt={aluno.nome} className="w-full h-full object-cover rounded-2xl" /> : iniciais(aluno.nome)}
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-widest text-white/60">Ficha do aluno</p>
              <h1 className="text-xl sm:text-2xl font-black leading-tight">{aluno.nome}</h1>
              <p className="text-sm text-white/70 mt-0.5">{aluno.classe} · Turma {aluno.turma} · {aluno.ano}</p>
              <p className="text-[11px] text-white/50 font-mono mt-0.5">{aluno.numero} · {aluno.escola}</p>
            </div>
          </div>

          {/* Nível + estatísticas */}
          <div className="order-3 lg:order-none">
            <div className="inline-flex items-center gap-2 rounded-full px-4 py-1.5 font-bold text-sm mb-2" style={{ background: `${A.nivel.cor}33`, color: '#fff', border: `1px solid ${A.nivel.cor}` }}>
              <span className="material-symbols-outlined text-[18px]">{A.nivel.icon}</span>Nível: {A.nivel.nome}
            </div>
            <p className="text-sm text-white/75 mb-4 max-w-md">{A.nivel.texto}</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {[
                { l: 'Aproveitamento', v: `${Math.round(pctMedia)}%`, i: 'school' },
                { l: 'Assiduidade', v: A.frequencia.assiduidade === null ? '—' : `${A.frequencia.assiduidade}%`, i: 'event_available' },
                { l: 'Disciplinas positivas', v: `${A.aprovadas}/${A.totalComNota}`, i: 'task_alt' },
                { l: 'Evolução do trimestre', v: fmtPct(A.variacaoGeral), i: 'show_chart', cor: A.variacaoGeral === null ? null : A.variacaoGeral >= 0 ? '#4ade80' : '#fb7185' },
              ].map(s => (
                <div key={s.l} className="rounded-2xl p-3 bg-white/8 border border-white/10" style={{ background: 'rgba(255,255,255,.07)' }}>
                  <span className="material-symbols-outlined text-[18px] text-white/60">{s.i}</span>
                  <p className="text-xl font-black leading-none mt-1" style={s.cor ? { color: s.cor } : undefined}>{s.v}</p>
                  <p className="text-[11px] text-white/60 mt-1 leading-tight">{s.l}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Média geral */}
          <div className="justify-self-center">
            <Anel pct={pctMedia} cor={A.nivel.cor} tamanho={176}>
              <span className="text-[11px] uppercase tracking-widest text-white/60">Média geral</span>
              <span className="text-5xl font-black leading-none mt-0.5">{A.mediaGeral !== null ? A.mediaGeral.toFixed(1).replace('.', ',') : '—'}</span>
              <span className="text-xs text-white/60 mt-1">de 20 valores</span>
            </Anel>
          </div>
        </div>
      </section>

      {/* ═══ ATRIBUTOS ═══ */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
        <Cartao className="lg:col-span-3">
          <Titulo icon="radar" titulo="Mapa de habilidades" sub="A média de cada disciplina no último trimestre concluído, comparada com o trimestre anterior (escala 0–20)" />
          <div className="h-[340px]">
            <ResponsiveContainer width="100%" height="100%">
              <RadarChart data={A.radar} outerRadius="72%">
                <PolarGrid stroke="#e2e8f0" />
                <PolarAngleAxis dataKey="disciplina" tick={{ fontSize: 12, fill: '#44474e', fontWeight: 600 }} />
                <PolarRadiusAxis angle={90} domain={[0, 20]} tickCount={5} tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} />
                <Radar name="Trimestre anterior" dataKey="anterior" stroke="#94a3b8" fill="#94a3b8" fillOpacity={0.12} strokeDasharray="5 4" />
                <Radar name="Último trimestre" dataKey="actual" stroke={COR.azul} strokeWidth={2.5} fill={COR.azul} fillOpacity={0.32} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12 }} />
              </RadarChart>
            </ResponsiveContainer>
          </div>
        </Cartao>

        <Cartao className="lg:col-span-2">
          <Titulo icon="military_tech" titulo="Atributos por área" sub="Força do aluno em cada grande área do saber" />
          <div className="space-y-4">
            {A.areas.map(a => (
              <div key={a.id}>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="flex items-center gap-2 text-sm font-semibold text-on-surface">
                    <span className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: `${a.cor}1f`, color: a.cor }}>
                      <span className="material-symbols-outlined text-[16px]">{a.icon}</span>
                    </span>
                    {a.nome}
                  </span>
                  <span className="flex items-center gap-2">
                    <Variacao v={a.variacao} />
                    <span className="text-sm font-black tabular-nums w-12 text-right" style={{ color: a.cor }}>{a.pct}%</span>
                  </span>
                </div>
                <div className="h-3 rounded-full bg-slate-100 overflow-hidden">
                  <div className="h-full rounded-full" style={{ width: `${a.pct}%`, background: `linear-gradient(90deg,${a.cor}99,${a.cor})`, transition: 'width 1s ease' }} />
                </div>
                <p className="text-[11px] text-on-surface-variant mt-1">{a.disciplinas.join(' · ')} — média {a.media.toFixed(1).replace('.', ',')}</p>
              </div>
            ))}
          </div>
        </Cartao>
      </div>

      {/* ═══ EVOLUÇÃO ═══ */}
      <Cartao>
        <Titulo icon="monitoring" titulo="Evolução ao longo do ano" sub="Escolha uma disciplina para ver os avanços e recaídas face à média geral" />
        <div className="flex gap-2 flex-wrap mb-4">
          {[{ id: 'geral', nome: 'Média geral' }, ...A.disciplinas.map(d => ({ id: d.id, nome: d.nome }))].map(o => (
            <button key={o.id} onClick={() => setSelecionada(String(o.id))}
              className={`text-xs px-3 py-1.5 rounded-full border font-semibold transition-colors ${String(selecionada) === String(o.id) ? 'bg-primary text-on-primary border-primary' : 'border-outline-variant text-on-surface-variant hover:border-primary/50'}`}>
              {o.nome}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          <div className="lg:col-span-3 h-[280px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={serieEvolucao} margin={{ top: 10, right: 16, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#eef2f7" />
                <XAxis dataKey="rotulo" tick={{ fontSize: 12 }} />
                <YAxis domain={[0, 20]} ticks={[0, 5, 10, 15, 20]} tick={{ fontSize: 11 }} />
                <ReferenceLine y={10} stroke={COR.vermelho} strokeDasharray="4 4" label={{ value: 'Mínimo 10', fontSize: 10, fill: COR.vermelho, position: 'insideBottomRight' }} />
                <Tooltip formatter={(v) => (v === null ? '—' : String(v).replace('.', ','))} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Line type="monotone" dataKey="geral" name="Média geral" stroke={disciplinaSel ? '#94a3b8' : COR.azul} strokeWidth={disciplinaSel ? 2 : 3.5}
                  strokeDasharray={disciplinaSel ? '5 4' : undefined} dot={{ r: disciplinaSel ? 3 : 5 }} connectNulls />
                {disciplinaSel && (
                  <Line type="monotone" dataKey="disciplina" name={disciplinaSel.nome} stroke={COR.verde} strokeWidth={3.5} dot={{ r: 5 }} connectNulls />
                )}
              </LineChart>
            </ResponsiveContainer>
          </div>

          <div className="lg:col-span-2">
            <p className="text-xs font-semibold text-on-surface-variant uppercase tracking-wide mb-2">Variação face ao trimestre anterior</p>
            <div className="space-y-2">
              {variacoesOrdenadas.map(d => (
                <div key={d.id} className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-on-surface w-24 truncate">{d.nome}</span>
                  <div className="flex-1 h-2.5 rounded-full bg-slate-100 overflow-hidden">
                    <div className="h-full rounded-full" style={{ width: `${Math.min(100, Math.max(6, Math.abs(d.variacao) * 2.5))}%`, background: corTendencia(d.tendencia) }} />
                  </div>
                  <span className="w-[70px] flex justify-end"><Variacao v={d.variacao} /></span>
                </div>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2.5 mt-4">
              {A.maiorAvanco && A.maiorAvanco.variacao > 0 && (
                <div className="rounded-xl p-3 border border-green-200 bg-green-50">
                  <p className="text-[10px] uppercase font-bold text-green-700 flex items-center gap-1"><span className="material-symbols-outlined text-[14px]">rocket_launch</span>Maior avanço</p>
                  <p className="font-black text-green-800 text-sm mt-0.5">{A.maiorAvanco.nome}</p>
                  <p className="text-xs text-green-700">{A.maiorAvanco.anterior} → {A.maiorAvanco.ultima} ({fmtPct(A.maiorAvanco.variacao)})</p>
                </div>
              )}
              {A.maiorQueda && A.maiorQueda.variacao < 0 && (
                <div className="rounded-xl p-3 border border-red-200 bg-red-50">
                  <p className="text-[10px] uppercase font-bold text-red-700 flex items-center gap-1"><span className="material-symbols-outlined text-[14px]">warning</span>Maior recaída</p>
                  <p className="font-black text-red-800 text-sm mt-0.5">{A.maiorQueda.nome}</p>
                  <p className="text-xs text-red-700">{A.maiorQueda.anterior} → {A.maiorQueda.ultima} ({fmtPct(A.maiorQueda.variacao)})</p>
                </div>
              )}
            </div>
          </div>
        </div>
      </Cartao>

      {/* ═══ PONTOS FORTES / A MELHORAR ═══ */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <Cartao className="border-green-200" >
          <Titulo icon="emoji_events" titulo="Pontos fortes" sub="Onde o aluno se destaca" />
          <div className="space-y-2.5">
            {A.fortes.length === 0 && <p className="text-sm text-on-surface-variant">Ainda sem disciplinas acima de 14 valores.</p>}
            {A.fortes.map((d, i) => (
              <div key={d.id} className="flex items-center gap-3 rounded-xl bg-green-50 border border-green-100 p-3">
                <span className="w-8 h-8 rounded-full bg-green-600 text-white font-black text-sm flex items-center justify-center">{i + 1}</span>
                <div className="flex-1 min-w-0">
                  <p className="font-bold text-green-900 text-sm">{d.nome}</p>
                  <p className="text-xs text-green-700">Média {d.ultima} ({d.pct}%){d.variacao !== null && d.variacao > 0 ? ` · cresceu ${d.variacao}% no trimestre` : ''}</p>
                </div>
                <span className="text-2xl font-black text-green-700 tabular-nums">{d.ultima}</span>
              </div>
            ))}
            {A.tagsPositivas.length > 0 && (
              <div className="pt-2">
                <p className="text-[11px] uppercase font-bold text-on-surface-variant mb-1.5">Segundo os professores</p>
                <div className="flex flex-wrap gap-1.5">
                  {A.tagsPositivas.map(t => (
                    <span key={t.id} className={`text-xs px-2.5 py-1 rounded-full border font-semibold ${TOM.positivo}`}>{t.tag}{t.vezes > 1 ? ` ×${t.vezes}` : ''}</span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </Cartao>

        <Cartao className="border-amber-200">
          <Titulo icon="flag" titulo="A melhorar" sub="Onde vale a pena concentrar esforço" />
          <div className="space-y-2.5">
            {A.fracas.length === 0 && <p className="text-sm text-on-surface-variant">Sem disciplinas em dificuldade. Excelente!</p>}
            {A.fracas.map(d => (
              <div key={d.id} className="flex items-center gap-3 rounded-xl bg-amber-50 border border-amber-100 p-3">
                <span className="w-8 h-8 rounded-full bg-amber-500 text-white flex items-center justify-center"><span className="material-symbols-outlined text-[18px]">priority_high</span></span>
                <div className="flex-1 min-w-0">
                  <p className="font-bold text-amber-900 text-sm">{d.nome}</p>
                  <p className="text-xs text-amber-800">
                    {d.ultima < 10 ? 'Abaixo do mínimo de 10' : `Média ${d.ultima}`}
                    {d.variacao !== null && d.variacao <= -8 ? ` · recuou ${Math.abs(d.variacao)}% face ao trimestre anterior` : ''}
                  </p>
                </div>
                <span className="text-2xl font-black text-amber-700 tabular-nums">{d.ultima}</span>
              </div>
            ))}
            {A.tagsAtencao.length > 0 && (
              <div className="pt-2">
                <p className="text-[11px] uppercase font-bold text-on-surface-variant mb-1.5">Segundo os professores</p>
                <div className="flex flex-wrap gap-1.5">
                  {A.tagsAtencao.map(t => (
                    <span key={t.id} className={`text-xs px-2.5 py-1 rounded-full border font-semibold ${TOM.atencao}`}>{t.tag}{t.vezes > 1 ? ` ×${t.vezes}` : ''}</span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </Cartao>
      </div>

      {/* ═══ DETALHE POR DISCIPLINA ═══ */}
      <div>
        <div className="flex items-center gap-2 mb-3 px-1">
          <span className="material-symbols-outlined text-primary">menu_book</span>
          <h2 className="font-bold text-on-surface text-lg">Relatório por disciplina</h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {A.disciplinas.map(d => {
            const area = A.areas.find(a => a.id === d.area)
            const cor = area?.cor || '#64748b'
            const tri = d.ultimoTrimestre ? d.trimestres[d.ultimoTrimestre] : null
            return (
              <article key={d.id} className="bg-white rounded-2xl border border-outline-variant shadow-sm overflow-hidden">
                <div className="h-1.5" style={{ background: cor }} />
                <div className="p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="font-black text-on-surface text-lg leading-tight">{d.nome}</h3>
                      <p className="text-xs text-on-surface-variant mt-0.5">{area?.nome}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-3xl font-black leading-none tabular-nums" style={{ color: corNotaHex(d.ultima) }}>{d.ultima ?? '—'}</p>
                      <div className="mt-1"><Variacao v={d.variacao} /></div>
                    </div>
                  </div>

                  {/* Trajecto por trimestre */}
                  <div className="flex items-center gap-2 mt-4">
                    {[1, 2, 3].map((t, i) => {
                      const m = d.trimestres[t].media_trimestral
                      const emCurso = !m && d.trimestres[t].acs1 !== null
                      return (
                        <div key={t} className="flex items-center gap-2 flex-1">
                          <div className="flex-1 rounded-xl text-center py-2 border" style={{ borderColor: m !== null ? `${corNotaHex(m)}55` : '#e2e8f0', background: m !== null ? `${corNotaHex(m)}12` : '#f8fafc' }}>
                            <p className="text-[10px] text-on-surface-variant font-semibold">{t}.º Trim.</p>
                            <p className="font-black text-base tabular-nums" style={{ color: corNotaHex(m) }}>{m ?? (emCurso ? '…' : '—')}</p>
                            {emCurso && <p className="text-[9px] text-on-surface-variant">em curso</p>}
                          </div>
                          {i < 2 && <span className="material-symbols-outlined text-slate-300 text-[16px]">chevron_right</span>}
                        </div>
                      )
                    })}
                  </div>

                  {/* Avaliações do último trimestre */}
                  {tri && (
                    <div className="mt-4">
                      <p className="text-[11px] uppercase font-bold text-on-surface-variant mb-1.5">Avaliações do {d.ultimoTrimestre}.º trimestre</p>
                      <div className="grid grid-cols-3 gap-2 items-end h-24">
                        {[['ACS 1', tri.acs1], ['ACS 2', tri.acs2], ['AP', tri.ap]].map(([rot, v]) => (
                          <div key={rot} className="flex flex-col items-center justify-end h-full">
                            <span className="text-xs font-black tabular-nums mb-1" style={{ color: corNotaHex(v) }}>{v ?? '—'}</span>
                            <div className="w-full rounded-t-lg" style={{ height: `${v !== null ? Math.max(6, (v / 20) * 100) : 6}%`, background: v !== null ? `linear-gradient(180deg,${corNotaHex(v)},${corNotaHex(v)}88)` : '#e2e8f0' }} />
                            <span className="text-[10px] text-on-surface-variant font-semibold mt-1">{rot}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Parecer do professor (frases escolhidas pelo professor) */}
                  {d.parecer && (
                    <div className="mt-4 rounded-xl bg-slate-50 border border-slate-200 p-3">
                      <p className="text-[11px] uppercase font-bold text-on-surface-variant flex items-center gap-1 mb-1.5">
                        <span className="material-symbols-outlined text-[14px]">rate_review</span>Parecer do professor
                      </p>
                      <ul className="space-y-1.5">
                        {d.parecer.itens.map(f => (
                          <li key={f.id} className="flex items-start gap-2 text-[13px] text-on-surface">
                            <span className="material-symbols-outlined text-[16px] mt-px shrink-0" style={{ color: f.tom === 'positivo' ? COR.verde : f.tom === 'atencao' ? COR.laranja : '#64748b' }}>{TOM_ICON[f.tom]}</span>
                            <span>{f.texto}</span>
                          </li>
                        ))}
                      </ul>
                      <p className="text-[11px] text-on-surface-variant mt-2">{d.parecer.professor} · {d.parecer.trimestre}.º trimestre</p>
                    </div>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      </div>

      {/* ═══ FREQUÊNCIA ═══ */}
      <Cartao>
        <Titulo icon="event_available" titulo="Assiduidade" sub="Presenças e faltas mês a mês" />
        <div className="grid grid-cols-1 lg:grid-cols-[auto_1fr] gap-6 items-center">
          <div className="flex lg:flex-col items-center gap-4 justify-center">
            <div className="relative">
              <svg width="150" height="150" className="-rotate-90">
                <circle cx="75" cy="75" r="62" fill="none" stroke="#eef2f7" strokeWidth="14" />
                <circle cx="75" cy="75" r="62" fill="none" stroke={corAssid} strokeWidth="14" strokeLinecap="round"
                  strokeDasharray={2 * Math.PI * 62} strokeDashoffset={2 * Math.PI * 62 * (1 - (A.frequencia.assiduidade || 0) / 100)} />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-3xl font-black" style={{ color: corAssid }}>{A.frequencia.assiduidade ?? '—'}%</span>
                <span className="text-[11px] text-on-surface-variant">assiduidade</span>
              </div>
            </div>
            <div className="text-xs space-y-1 text-on-surface-variant">
              <p><b className="text-on-surface">{A.frequencia.aulas}</b> aulas</p>
              <p><b style={{ color: COR.vermelho }}>{A.frequencia.faltas_inj}</b> faltas injustificadas</p>
              <p><b style={{ color: COR.laranja }}>{A.frequencia.faltas_just}</b> faltas justificadas</p>
              <p className="text-[11px]">Mínimo exigido: 75%</p>
            </div>
          </div>
          <div className="h-[220px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={A.frequencia.meses} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#eef2f7" vertical={false} />
                <XAxis dataKey="mes" tick={{ fontSize: 12 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="faltas_just" name="Justificadas" stackId="f" fill={COR.laranja} radius={[0, 0, 0, 0]} />
                <Bar dataKey="faltas_inj" name="Injustificadas" stackId="f" fill={COR.vermelho} radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </Cartao>

      {/* ═══ PERFIL DESCRITO PELOS PROFESSORES ═══ */}
      {A.tags.length > 0 && (
        <Cartao>
          <Titulo icon="psychology_alt" titulo="Perfil do aluno" sub="Características que os professores mais referem" />
          <div className="flex flex-wrap gap-2">
            {A.tags.map(t => (
              <span key={t.id} className={`inline-flex items-center gap-1.5 text-sm px-3.5 py-1.5 rounded-full border font-semibold ${TOM[t.tom]}`}>
                <span className="material-symbols-outlined text-[16px]">{CATEGORIA_POR_ID[t.cat]?.icon || 'label'}</span>
                {t.tag}{t.vezes > 1 && <span className="text-[11px] opacity-70">×{t.vezes}</span>}
              </span>
            ))}
          </div>
        </Cartao>
      )}

      {/* ═══ HISTÓRICO ═══ */}
      <Cartao>
        <Titulo icon="history_edu" titulo="Percurso académico" sub="Média final de cada ano lectivo" />
        <div className={`grid grid-cols-1 gap-6 ${A.serieHistorico.length > 1 ? 'lg:grid-cols-2' : ''}`}>
          {A.serieHistorico.length > 1 && <div className="h-[220px]">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={A.serieHistorico} margin={{ top: 10, right: 16, left: -16, bottom: 0 }}>
                <defs>
                  <linearGradient id="gHist" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={COR.azul} stopOpacity=".45" />
                    <stop offset="100%" stopColor={COR.azul} stopOpacity="0" />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#eef2f7" />
                <XAxis dataKey="rotulo" tick={{ fontSize: 12 }} />
                <YAxis domain={[0, 20]} ticks={[0, 5, 10, 15, 20]} tick={{ fontSize: 11 }} />
                <ReferenceLine y={10} stroke={COR.vermelho} strokeDasharray="4 4" />
                <Tooltip />
                <Area type="monotone" dataKey="media" name="Média" stroke={COR.azul} strokeWidth={3} fill="url(#gHist)" dot={{ r: 5, fill: COR.azul }} />
              </AreaChart>
            </ResponsiveContainer>
          </div>}
          <ol className="relative border-l-2 border-slate-200 ml-3 space-y-4">
            {[...A.historico.map(h => ({ ...h })), { ano: dados.aluno.ano, classe: dados.aluno.classe, turma: dados.aluno.turma, media: A.mediaGeral, resultado: 'Em curso', actual: true }].map(h => (
              <li key={h.ano} className="ml-5">
                <span className="absolute -left-[9px] w-4 h-4 rounded-full border-2 border-white" style={{ background: h.actual ? COR.azul : COR.verde }} />
                <div className="rounded-xl border border-outline-variant p-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-bold text-on-surface text-sm">{h.ano} · {h.classe}</p>
                    <p className="text-xs text-on-surface-variant">Turma {h.turma}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-xl font-black tabular-nums" style={{ color: corNotaHex(h.media) }}>{h.media !== null ? String(h.media).replace('.', ',') : '—'}</p>
                    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${h.actual ? 'bg-blue-50 text-blue-700' : 'bg-green-50 text-green-700'}`}>{h.resultado}</span>
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </Cartao>

      <p className="text-[11px] text-center text-on-surface-variant pb-2">
        Médias calculadas pela regra da escola (ACS 1, ACS 2 e AP). As análises são geradas automaticamente a partir das notas; os pareceres são escritos pelos professores.
      </p>
    </div>
  )
}
