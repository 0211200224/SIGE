import PortalLayout from '../../components/portal/PortalLayout'

const ITEMS = [
  { path: '/pedagogico', icon: 'dashboard', label: 'Visão Geral', end: true },
  { section: 'Estrutura Escolar' },
  { path: '/pedagogico/classes', icon: 'category', label: 'Classes' },
  { path: '/pedagogico/salas', icon: 'meeting_room', label: 'Salas' },
  { path: '/pedagogico/turmas', icon: 'class', label: 'Turmas' },
  { section: 'Currículo' },
  { path: '/pedagogico/disciplinas', icon: 'menu_book', label: 'Disciplinas' },
  { path: '/pedagogico/planos', icon: 'list_alt', label: 'Planos Curriculares' },
  { section: 'Docência' },
  { path: '/pedagogico/professores', icon: 'person', label: 'Professores' },
  { path: '/pedagogico/atribuicoes', icon: 'assignment_ind', label: 'Distribuição Docente' },
  { path: '/pedagogico/periodos', icon: 'date_range', label: 'Períodos Lectivos' },
  { section: 'Controlo Académico' },
  { path: '/pedagogico/alunos', icon: 'groups', label: 'Alunos' },
  { path: '/pedagogico/matriculas', icon: 'assignment', label: 'Matrículas' },
  { path: '/pedagogico/validacao-notas', icon: 'fact_check', label: 'Validação de Notas' },
  { path: '/pedagogico/frequencia', icon: 'how_to_reg', label: 'Frequência' },
  { path: '/pedagogico/conselhos', icon: 'groups', label: 'Conselhos de Classe' },
  { path: '/pedagogico/resultados', icon: 'emoji_events', label: 'Resultados Finais' },
  { path: '/pedagogico/certificados', icon: 'workspace_premium', label: 'Certificados' },
  { section: 'Análise' },
  { path: '/pedagogico/ranking', icon: 'leaderboard', label: 'Ranking' },
  { path: '/pedagogico/relatorios', icon: 'bar_chart', label: 'Relatórios' },
]

export default function PedagogicoLayout() {
  return (
    <PortalLayout
      title="Pedagógico"
      icon="school"
      items={ITEMS}
    />
  )
}
