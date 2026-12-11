import { useEffect, useRef } from 'react'

// Carrega ao abrir e volta a carregar quando a janela/app volta a estar visível
// e de minuto a minuto, para o ecrã acompanhar o que a escola regista (a app
// instalada pode ficar dias aberta). A actualização é silenciosa.
export function useAoVivo(carregar, intervalo = 60000) {
  const ref = useRef(carregar)
  ref.current = carregar
  useEffect(() => {
    ref.current()
    const actualizar = () => { if (document.visibilityState === 'visible') ref.current() }
    const t = setInterval(actualizar, intervalo)
    window.addEventListener('focus', actualizar)
    document.addEventListener('visibilitychange', actualizar)
    return () => {
      clearInterval(t)
      window.removeEventListener('focus', actualizar)
      document.removeEventListener('visibilitychange', actualizar)
    }
  }, [intervalo])
}
