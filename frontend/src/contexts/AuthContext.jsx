import { createContext, useContext, useState, useEffect } from 'react'
import { api } from '../services/api'

const AuthContext = createContext(null)

const ROLE_HOME = {
  director: '/diretor',
  secretaria: '/secretaria',
  professor: '/professor',
  financeiro: '/financeiro',
  rh: '/rh',
  pedagogico: '/pedagogico',
  aluno: '/estudante',
  super_admin: '/admin',
}

// Portais a que a conta tem acesso: o principal + adicionais concedidos pelo
// Diretor. Sessões antigas (antes desta funcionalidade) só têm `role`.
export const portaisDe = (user) => (user?.portais?.length ? user.portais : (user?.role ? [user.role] : []))

// Com mais de um portal, a entrada é o ecrã de escolha; com um só, vai
// directo ao portal (comportamento de sempre).
export const homeDe = (user) => (portaisDe(user).length > 1 ? '/portais' : (ROLE_HOME[user?.role] || '/'))

// A sessão vive só enquanto a janela/app está aberta (sessionStorage) e termina
// sozinha após este tempo sem uso: ao voltar a abrir a app, pede-se a senha.
const INACTIVIDADE_MS = 15 * 60 * 1000

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [escola, setEscola] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    // Sessões antigas guardadas no aparelho de forma permanente: apagam-se,
    // para ninguém entrar sem senha.
    localStorage.removeItem('sige_token')
    localStorage.removeItem('sige_user')
    const token = sessionStorage.getItem('sige_token')
    const savedUser = sessionStorage.getItem('sige_user')
    if (token && savedUser) {
      const parsedUser = JSON.parse(savedUser)
      setUser(parsedUser)
      fetchEscola(parsedUser.escola_id)
      actualizarPortais(parsedUser)
    }
    setLoading(false)
  }, [])

  // Vai buscar os portais actuais ao servidor: um portal concedido ou
  // retirado pelo Diretor (ou um acesso temporário que expirou) reflecte-se
  // sem ser preciso sair e voltar a entrar.
  const actualizarPortais = async (base) => {
    try {
      const r = await api.get('/auth/me')
      if (!r.data) return
      if (r.data.activo === 0) { logout(); return }
      const actualizado = { ...base, portais: r.data.portais, role: r.data.role }
      sessionStorage.setItem('sige_user', JSON.stringify(actualizado))
      setUser(actualizado)
    } catch {}
  }

  const fetchEscola = async (escolaId) => {
    if (!escolaId) return
    try {
      const res = await api.get(`/escolas/${escolaId}`)
      setEscola(res.data)
    } catch {}
  }

  const login = async (codigo, password) => {
    const res = await api.post('/auth/login', { codigo, password })
    const { token, user: userData, primeiro_login, portal_entrada } = res.data
    sessionStorage.setItem('sige_token', token)
    sessionStorage.setItem('sige_user', JSON.stringify(userData))
    setUser(userData)
    await fetchEscola(userData.escola_id)
    return { user: userData, primeiro_login, portal_entrada }
  }

  const logout = () => {
    sessionStorage.removeItem('sige_token')
    sessionStorage.removeItem('sige_user')
    sessionStorage.removeItem('sige_actividade')
    setUser(null)
    setEscola(null)
  }

  const refreshEscola = () => {
    if (user?.escola_id) fetchEscola(user.escola_id)
  }

  // Termina a sessão após INACTIVIDADE_MS sem rato, teclado ou toque (também
  // quando o telemóvel esteve bloqueado: verifica-se ao voltar à janela).
  useEffect(() => {
    if (!user) return
    const marcar = () => sessionStorage.setItem('sige_actividade', String(Date.now()))
    const verificar = () => {
      const ultima = Number(sessionStorage.getItem('sige_actividade')) || Date.now()
      if (Date.now() - ultima > INACTIVIDADE_MS) { logout(); window.location.assign('/login') }
    }
    verificar(); marcar()
    const eventos = ['pointerdown', 'keydown', 'scroll', 'touchstart']
    eventos.forEach(e => window.addEventListener(e, marcar, { passive: true }))
    document.addEventListener('visibilitychange', verificar)
    const t = setInterval(verificar, 30000)
    return () => {
      eventos.forEach(e => window.removeEventListener(e, marcar))
      document.removeEventListener('visibilitychange', verificar)
      clearInterval(t)
    }
  }, [user])

  const roleHome = (role) => ROLE_HOME[role] || '/'
  const temPortal = (portal) => portaisDe(user).includes(portal)

  return (
    <AuthContext.Provider value={{ user, escola, loading, login, logout, refreshEscola, roleHome, temPortal }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}

export { ROLE_HOME }
