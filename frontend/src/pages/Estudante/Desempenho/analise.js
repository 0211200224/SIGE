// Transforma os dados em bruto (notas, frequência, pareceres, histórico) em
// tudo o que a ficha mostra. Funções puras: servem tanto para os dados de
// demonstração como para os reais -- as médias seguem sempre a regra única
// da escola (utils/avaliacao.js) e as análises são feitas por regras sobre
// as notas, nunca por IA.
import { agruparPorDisciplina, mediaAnual, temValor } from '../../../utils/avaliacao'
import { FRASE_POR_ID } from '../../../utils/frasesAvaliacao'

export const COR = { verde: '#008a17', vermelho: '#e24d4e', laranja: '#f59e0b', azul: '#257de0', roxo: '#7c3aed' }

// Áreas de competência: o atributo "tipo jogador" de cada grupo de disciplinas.
export const AREAS = {
  linguas: { nome: 'Línguas e Comunicação', curto: 'Línguas', cor: COR.azul, icon: 'translate' },
  exactas: { nome: 'Ciências Exactas', curto: 'Exactas', cor: COR.roxo, icon: 'calculate' },
  naturais: { nome: 'Ciências Naturais', curto: 'Naturais', cor: COR.verde, icon: 'biotech' },
  humanas: { nome: 'Humanidades', curto: 'Humanidades', cor: COR.laranja, icon: 'public' },
  outras: { nome: 'Outras áreas', curto: 'Outras', cor: '#64748b', icon: 'category' },
}
const norm = (s = '') => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
export const areaDe = (nome) => {
  const n = norm(nome)
  if (/portugu|ingles|frances|lingua|literatura/.test(n)) return 'linguas'
  if (/matematica|fisica|informatica|estatistica/.test(n)) return 'exactas'
  if (/quimica|biologia|ciencias|geologia/.test(n)) return 'naturais'
  if (/historia|geografia|filosofia|sociologia|educacao civica/.test(n)) return 'humanas'
  return 'outras'
}

export const NIVEIS = [
  { min: 16, id: 'destaque', nome: 'Destaque', cor: COR.verde, icon: 'workspace_premium', texto: 'Desempenho excepcional, bem acima do esperado.' },
  { min: 13, id: 'solido', nome: 'Sólido', cor: COR.azul, icon: 'verified', texto: 'Desempenho consistente e seguro na maioria das áreas.' },
  { min: 10, id: 'desenvolvimento', nome: 'Em Desenvolvimento', cor: COR.laranja, icon: 'trending_up', texto: 'Cumpre os mínimos e tem margem clara para crescer.' },
  { min: 0, id: 'apoio', nome: 'Precisa de Apoio', cor: COR.vermelho, icon: 'support', texto: 'Precisa de acompanhamento para recuperar.' },
]
export const nivelDe = (media) => NIVEIS.find(n => (media ?? 0) >= n.min) || NIVEIS[NIVEIS.length - 1]

const r1 = (v) => Math.round(v * 10) / 10
const media = (arr) => { const v = arr.filter(x => x !== null && x !== undefined); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null }
const variacaoPct = (actual, anterior) => (temValor(actual) && temValor(anterior) && Number(anterior) > 0 ? Math.round(((actual - anterior) / anterior) * 100) : null)
const tendenciaDe = (v) => (v === null ? 'novo' : v >= 3 ? 'sobe' : v <= -3 ? 'desce' : 'estavel')

export function analisar(dados) {
  const { notas = [], frequencia = [], pareceres = [], historico = [], trimestreActual = 1 } = dados

  // ── Disciplinas ─────────────────────────────────────────────────────────
  const disciplinas = agruparPorDisciplina(notas).map(d => {
    const concluidos = [1, 2, 3].filter(t => temValor(d.trimestres[t].media_trimestral))
    const ult = concluidos[concluidos.length - 1]
    const ant = concluidos[concluidos.length - 2]
    const ultima = ult ? d.trimestres[ult].media_trimestral : null
    const anterior = ant ? d.trimestres[ant].media_trimestral : null
    const variacao = variacaoPct(ultima, anterior)
    const emCurso = d.trimestres[trimestreActual] && !temValor(d.trimestres[trimestreActual].media_trimestral) ? d.trimestres[trimestreActual] : null
    const parecer = pareceres.filter(p => p.disciplina_id === d.disciplina_id).sort((a, b) => b.trimestre - a.trimestre)[0] || null
    return {
      ...d, id: d.disciplina_id, area: areaDe(d.nome),
      ultimoTrimestre: ult || null, ultima, anterior, variacao, tendencia: tendenciaDe(variacao),
      pct: ultima !== null ? Math.round((ultima / 20) * 100) : null,
      emCurso, parecer: parecer && { ...parecer, itens: parecer.frases.map(id => FRASE_POR_ID[id]).filter(Boolean) },
    }
  })

  // ── Visão geral ─────────────────────────────────────────────────────────
  const mediaGeral = (() => { const m = media(disciplinas.map(d => d.media_anual)); return m === null ? null : r1(m) })()
  const nivel = nivelDe(mediaGeral)
  const porTrimestre = [1, 2, 3].map(t => {
    const m = media(disciplinas.map(d => d.trimestres[t].media_trimestral))
    return { trimestre: t, rotulo: `${t}.º Trim.`, media: m === null ? null : r1(m) }
  })
  const concl = porTrimestre.filter(t => t.media !== null)
  const variacaoGeral = concl.length >= 2 ? variacaoPct(concl[concl.length - 1].media, concl[concl.length - 2].media) : null
  const comNota = disciplinas.filter(d => d.media_anual !== null)
  const aprovadas = comNota.filter(d => d.media_anual >= 10).length
  const pctAprovadas = comNota.length ? Math.round((aprovadas / comNota.length) * 100) : null

  // ── Áreas (atributos) ───────────────────────────────────────────────────
  const areas = Object.keys(AREAS).map(id => {
    const ds = disciplinas.filter(d => d.area === id && d.ultima !== null)
    if (!ds.length) return null
    const m = media(ds.map(d => d.ultima))
    const a = media(ds.map(d => d.anterior))
    return { id, ...AREAS[id], media: r1(m), pct: Math.round((m / 20) * 100), variacao: variacaoPct(m, a), disciplinas: ds.map(d => d.nome) }
  }).filter(Boolean)

  // ── Pontos fortes / a melhorar / avanços e recaídas ─────────────────────
  const ordenadas = [...disciplinas].filter(d => d.ultima !== null).sort((a, b) => b.ultima - a.ultima)
  const fortes = ordenadas.filter(d => d.ultima >= 14).slice(0, 3)
  const fracas = [...ordenadas].reverse().filter(d => d.ultima < 12 || (d.variacao !== null && d.variacao <= -8)).slice(0, 3)
  const comVar = disciplinas.filter(d => d.variacao !== null)
  const maiorAvanco = [...comVar].sort((a, b) => b.variacao - a.variacao)[0]
  const maiorQueda = [...comVar].sort((a, b) => a.variacao - b.variacao)[0]

  // ── Frequência ──────────────────────────────────────────────────────────
  const meses = frequencia.map(m => ({
    ...m, faltas: m.faltas_inj + m.faltas_just,
    assiduidade: m.aulas ? Math.round(((m.aulas - m.faltas_inj - m.faltas_just) / m.aulas) * 100) : null,
  }))
  const totAulas = meses.reduce((s, m) => s + m.aulas, 0)
  const totInj = meses.reduce((s, m) => s + m.faltas_inj, 0)
  const totJust = meses.reduce((s, m) => s + m.faltas_just, 0)
  const assiduidade = totAulas ? Math.round(((totAulas - totInj - totJust) / totAulas) * 100) : null

  // ── Perfil descrito pelos professores ───────────────────────────────────
  const contagem = {}
  pareceres.forEach(p => p.frases.forEach(id => {
    const f = FRASE_POR_ID[id]
    if (f && f.tag) contagem[id] = { ...f, vezes: (contagem[id]?.vezes || 0) + 1 }
  }))
  const tags = Object.values(contagem).sort((a, b) => b.vezes - a.vezes)
  const tagsPositivas = tags.filter(t => t.tom === 'positivo')
  const tagsAtencao = tags.filter(t => t.tom === 'atencao')

  // ── Histórico ───────────────────────────────────────────────────────────
  const hist = [...historico]
  const serieHistorico = [...hist.map(h => ({ rotulo: h.ano, media: h.media })), ...(mediaGeral !== null ? [{ rotulo: 'Agora', media: mediaGeral }] : [])]

  // ── Radar: trimestre anterior vs mais recente por disciplina ────────────
  const radar = disciplinas.filter(d => d.ultima !== null).map(d => ({ disciplina: d.nome, actual: d.ultima, anterior: d.anterior ?? d.ultima }))

  return {
    disciplinas, mediaGeral, nivel, porTrimestre, variacaoGeral, aprovadas, totalComNota: comNota.length, pctAprovadas,
    areas, fortes, fracas, maiorAvanco, maiorQueda,
    frequencia: { meses, aulas: totAulas, faltas_inj: totInj, faltas_just: totJust, assiduidade },
    tags, tagsPositivas, tagsAtencao, historico: hist, serieHistorico, radar,
  }
}

export const corTendencia = (t) => (t === 'sobe' ? COR.verde : t === 'desce' ? COR.vermelho : '#64748b')
export const corNotaHex = (v) => (v === null || v === undefined ? '#94a3b8' : v >= 14 ? COR.verde : v >= 10 ? COR.azul : COR.vermelho)
export { mediaAnual }
