// Modelo do certificado da 6.ª Classe: textos de cada escola, disciplinas,
// regra de cálculo e escrita por extenso.

// Cabeçalho e assinaturas próprios de cada escola (pela sigla). Os nomes podem
// ser alterados no ecrã antes de imprimir.
const MODELOS = {
  CADA: {
    cabecalho: 'CENTRO DE APOIO E DESENVOLVIMENTO DA APRENDIZAGEM – PAULO SAMUEL',
    morada: 'Bairro de Lucheringo – expansão/pista de atletismo',
    email: 'jvpsamuelson@gmail.com',
    lema: 'Qualidade e Eficiência Pedagógica',
    logo: '/certificados/cada-logo.jpg',
    gestora: 'Fátima M. V. Samuel',
    cargoGestora: 'gestora',
    adjunto: 'dr. Paulino Manuel',
    directora: 'MSc. Fátima Samuel',
    cargoDirectora: 'A DIRECTORA',
  },
}

export const modeloDa = (escola = {}) => MODELOS[(escola.sigla || '').toUpperCase()] || {
  cabecalho: (escola.nome || '').toUpperCase(),
  morada: [escola.localizacao, escola.cidade].filter(Boolean).join(' – '),
  email: escola.email || '', lema: '', logo: null,
  gestora: '', cargoGestora: 'director(a)', adjunto: '', directora: '', cargoDirectora: 'O (A) DIRECTOR (A)',
}

// Disciplinas na ordem em que saem no certificado; `exame` = tem exame final.
export const DISCIPLINAS = [
  { nome: 'Português', exame: true },
  { nome: 'Matemática', exame: true },
  { nome: 'Ciências Sociais', exame: true },
  { nome: 'Ciências Naturais', exame: true },
  { nome: 'Inglês', exame: false },
  { nome: 'Educação Visual e Ofícios', exame: false },
  { nome: 'Educação Física', exame: false },
]

export const valido = (v) => v !== '' && v !== null && v !== undefined && Number(v) >= 0 && Number(v) <= 20

// Regra da escola: com exame, (2 x frequência + exame) / 3; sem exame, a
// própria frequência. Sempre arredondado às unidades.
export const notaFinal = (freq, exame) => {
  if (!valido(freq)) return null
  return Math.round(valido(exame) ? (2 * Number(freq) + Number(exame)) / 3 : Number(freq))
}

export const classificacao = (finais) =>
  finais.length && finais.every(f => f !== null) ? Math.round(finais.reduce((s, f) => s + f, 0) / finais.length) : null

const ATE_VINTE = ['Zero', 'Um', 'Dois', 'Três', 'Quatro', 'Cinco', 'Seis', 'Sete', 'Oito', 'Nove', 'Dez',
  'Onze', 'Doze', 'Treze', 'Catorze', 'Quinze', 'Dezasseis', 'Dezassete', 'Dezoito', 'Dezanove', 'Vinte']
const DEZENAS = { 2: 'Vinte', 3: 'Trinta', 4: 'Quarenta', 5: 'Cinquenta', 6: 'Sessenta', 7: 'Setenta', 8: 'Oitenta', 9: 'Noventa' }
export const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']

export const notaExtenso = (n) => ATE_VINTE[n] || ''
export const anoExtenso = (ano) => {
  const resto = Number(ano) - 2000
  if (!(resto >= 0 && resto < 100)) return String(ano)
  if (resto === 0) return 'Dois Mil'
  const txt = resto <= 20 ? ATE_VINTE[resto] : `${DEZENAS[Math.floor(resto / 10)]}${resto % 10 ? ` e ${ATE_VINTE[resto % 10]}` : ''}`
  return `Dois Mil e ${txt}`
}
