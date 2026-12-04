import { useEffect, useState } from 'react'

// Convite para instalar o SIGE como aplicação (PWA).
// Android/computador: se o browser der o evento beforeinstallprompt, instala-se
// com um toque. O Chrome nem sempre o dá (ex.: primeira visita), por isso no
// telemóvel mostra-se então a instrução do menu. iPhone/iPad: instrução.

// O evento pode chegar antes de o React montar, por isso é guardado logo aqui.
let pedido = null
const ouvintes = new Set()
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  pedido = e
  ouvintes.forEach((f) => f(e))
})

const CHAVE = 'sige_instalar_dispensado'
const DIAS_ATE_VOLTAR = 7
const instalada = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true
const ehIOS = () => /iphone|ipad|ipod/i.test(window.navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const ehAndroid = () => /android/i.test(window.navigator.userAgent)
const dispensadoRecentemente = () => {
  try { return Date.now() - Number(localStorage.getItem(CHAVE) || 0) < DIAS_ATE_VOLTAR * 86400000 } catch { return false }
}

export default function InstalarApp() {
  const [evento, setEvento] = useState(pedido)
  const [fechado, setFechado] = useState(() => instalada() || dispensadoRecentemente())

  // Tempo para o browser enviar o convite antes de mostrar a instrução manual.
  const [semConvite, setSemConvite] = useState(false)

  useEffect(() => {
    const t = setTimeout(() => setSemConvite(true), 4000)
    return () => clearTimeout(t)
  }, [])

  useEffect(() => {
    const instalou = () => setFechado(true)
    ouvintes.add(setEvento)
    if (pedido) setEvento(pedido)
    window.addEventListener('appinstalled', instalou)
    return () => { ouvintes.delete(setEvento); window.removeEventListener('appinstalled', instalou) }
  }, [])

  const ios = ehIOS()
  const manualAndroid = !evento && semConvite && ehAndroid()
  if (fechado || (!evento && !ios && !manualAndroid)) return null

  const dispensar = () => {
    try { localStorage.setItem(CHAVE, String(Date.now())) } catch { /* sem armazenamento */ }
    setFechado(true)
  }
  const instalar = async () => {
    evento.prompt()
    const { outcome } = await evento.userChoice
    pedido = null
    if (outcome === 'accepted') setFechado(true)
    else dispensar()
  }

  return (
    <div className="fixed bottom-4 left-4 right-4 sm:left-auto sm:w-96 z-[60] bg-white border border-outline-variant rounded-2xl shadow-xl p-4 flex items-start gap-3 print:hidden">
      <img src="/icon-192.png" alt="" className="w-11 h-11 rounded-xl shrink-0" />
      <div className="flex-1 min-w-0">
        <p className="font-bold text-sm text-on-surface">Instalar o SIGE</p>
        {ios ? (
          <p className="text-xs text-on-surface-variant mt-0.5">
            No Safari, toque em <b>Partilhar</b> <span className="material-symbols-outlined text-[14px] align-middle">ios_share</span> e depois em <b>Adicionar ao ecrã principal</b>.
          </p>
        ) : manualAndroid ? (
          <p className="text-xs text-on-surface-variant mt-0.5">
            No menu <b>⋮</b> do navegador, toque em <b>Instalar aplicação</b> ou <b>Adicionar ao ecrã principal</b>.
          </p>
        ) : (
          <>
            <p className="text-xs text-on-surface-variant mt-0.5">Fica com um ícone no ecrã e entra sem escrever o endereço.</p>
            <button onClick={instalar} className="mt-2 inline-flex items-center gap-1.5 bg-primary text-on-primary text-sm font-semibold px-4 py-2 rounded-lg">
              <span className="material-symbols-outlined text-[18px]">download</span>Instalar
            </button>
          </>
        )}
      </div>
      <button onClick={dispensar} aria-label="Fechar" className="text-on-surface-variant hover:text-on-surface">
        <span className="material-symbols-outlined text-[18px]">close</span>
      </button>
    </div>
  )
}
