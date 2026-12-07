import { anoExtenso, notaExtenso, MESES } from './modelo'

const SCRIPT = "'Monotype Corsiva', 'Apple Chancery', 'Lucida Calligraphy', cursive"

// A folha A4 do certificado, fiel ao modelo em papel da escola.
export default function Folha({ m, d }) {
  const fem = d.genero === 'F'
  const [ano, mes, dia] = (d.data_nascimento || '--').split('-')
  const falta = (v, rotulo) => v || <span style={{ background: '#fde68a' }}>[{rotulo}]</span>
  const linha = { borderTop: '2px dashed #000', flex: 1, alignSelf: 'center', margin: '0 4px' }

  return (
    <div className="folha-certificado" style={{ width: '210mm', height: '296mm', background: '#fff', color: '#000', padding: '13mm 11mm', boxSizing: 'border-box', fontFamily: "'Times New Roman', Times, serif", WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}>
      <div style={{ position: 'relative', border: '1px solid #555', height: '100%', padding: '3mm 2mm', boxSizing: 'border-box', overflow: 'hidden' }}>
        {m.logo && <img src={m.logo} alt="" style={{ position: 'absolute', top: '36%', left: '50%', width: '165mm', transform: 'translateX(-50%)', opacity: 0.17, pointerEvents: 'none' }} />}

        <div style={{ position: 'relative' }}>
          {/* Cabeçalho */}
          <div style={{ display: 'flex', alignItems: 'flex-end', borderBottom: '1px solid #16a34a', marginLeft: '9mm', minHeight: '18mm' }}>
            {m.logo && <img src={m.logo} alt="" style={{ width: '31mm', height: '19mm', objectFit: 'contain' }} />}
            <p style={{ flex: 1, textAlign: 'center', fontFamily: SCRIPT, fontStyle: 'italic', fontWeight: 700, fontSize: '10.3pt', color: '#16a34a', margin: 0 }}>{m.cabecalho}</p>
          </div>
          <p style={{ textAlign: 'center', fontStyle: 'italic', fontSize: '10.5pt', margin: '1.5mm 0 0' }}>
            {m.morada}{m.email && <>: E – mail: <span style={{ color: '#1d4ed8', textDecoration: 'underline' }}>{m.email}</span></>}
          </p>
          {m.lema && <p style={{ textAlign: 'center', fontFamily: SCRIPT, fontStyle: 'italic', color: '#dc2626', fontSize: '11pt', margin: '1mm 0 0' }}>“{m.lema}”</p>}

          {/* Título */}
          <svg viewBox="0 0 520 150" style={{ display: 'block', width: '102mm', margin: '2mm auto 1mm' }} aria-label="Certificado">
            <defs>
              <linearGradient id="ouro" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#4a1d02" /><stop offset="45%" stopColor="#a16207" /><stop offset="100%" stopColor="#facc15" />
              </linearGradient>
            </defs>
            <text x="264" y="128" textAnchor="middle" textLength="500" lengthAdjust="spacingAndGlyphs" fontFamily="Impact, 'Arial Black', sans-serif" fontSize="128" fill="#a89060" opacity="0.7">CERTIFICADO</text>
            <text x="258" y="122" textAnchor="middle" textLength="500" lengthAdjust="spacingAndGlyphs" fontFamily="Impact, 'Arial Black', sans-serif" fontSize="128" fill="url(#ouro)" stroke="#d6a419" strokeWidth="1.5">CERTIFICADO</text>
          </svg>

          {/* Texto */}
          <div style={{ fontSize: '11.5pt' }}>
            <div style={{ display: 'flex' }}>
              <span><b style={{ textDecoration: 'underline' }}>{falta(m.gestora, 'gestor(a)')}</b>, {m.cargoGestora} da Instituição supra citada.</span>
              <span style={linha} />
            </div>
            <p style={{ margin: '3mm 0 0', lineHeight: 2.25, textAlign: 'justify' }}>
              Certifico, em cumprimento de despacho exarado em requerimento que fica arquivado nesta Secretaria, que{' '}
              <b style={{ color: '#16a34a', fontFamily: SCRIPT, fontStyle: 'italic', fontSize: '16pt' }}>{d.nome}</b>,{' '}
              {fem ? 'nascida' : 'nascido'} aos <b>{falta(d.data_nascimento ? dia : '', 'data de nascimento')}</b>
              {d.data_nascimento && <> de <b>{MESES[Number(mes) - 1]}</b> de <b>{ano}</b></>}, Natural de <b>{falta(d.natural, 'naturalidade')}</b>, Distrito de <b>{falta(d.distrito, 'distrito')}</b>,
              Província de <b>{falta(d.provincia, 'província')}</b>, {fem ? 'Filha' : 'Filho'} de <b>{falta(d.nome_pai, 'nome do pai')}</b> e de <b>{falta(d.nome_mae, 'nome da mãe')}</b>,
              concluiu nesta escola, no ano lectivo de {anoExtenso(d.ano)} a <b style={{ textDecoration: 'underline' }}>6ª Classe</b>, no Curso Diurno e obteve os seguintes resultados finais:
            </p>

            <div style={{ margin: '2mm 22mm 3mm' }}>
              {d.disciplinas.map(x => (
                <div key={x.nome} style={{ display: 'flex', fontWeight: 700, margin: '3.6mm 0' }}>
                  <span>{x.nome}</span><span style={linha} />
                  <span style={{ minWidth: '46mm' }}>{x.final === null ? falta('', 'nota') : `${x.final} (${notaExtenso(x.final)} Valores)`}</span>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex' }}>
              <span>Classificação Final de <b>{d.classificacao === null ? falta('', 'notas') : `${notaExtenso(d.classificacao)} Valores`}</b></span>
              <span style={linha} />
              <b>({d.classificacao ?? '—'})</b>
              <span style={linha} />
            </div>
            <div style={{ display: 'flex', marginTop: '1.5mm' }}>
              <span>Consta do livro <b style={{ textDecoration: 'underline' }}>Pauta N° {falta(d.pauta, 'número')} Arquivado nesta Secretaria da Escola</b></span>
              <span style={linha} />
            </div>
            <p style={{ margin: '1.5mm 0 0', lineHeight: 2.1, textAlign: 'justify' }}>
              E por ser verdade passo o presente Certificado que assino e vai autenticado com o carimbo a tinta óleo desta instituição.
            </p>

            <div style={{ display: 'flex', justifyContent: 'space-between', textAlign: 'center', marginTop: '3mm' }}>
              {[['A SECRETARIA', d.secretaria], ['O ADJ. PEDAGÓGICO', m.adjunto], [m.cargoDirectora, m.directora]].map(([cargo, nome]) => (
                <div key={cargo} style={{ width: '31%' }}>
                  <b>{cargo}</b>
                  <div style={{ borderBottom: '1.5px solid #000', height: '10mm', margin: '0 2mm' }} />
                  <p style={{ margin: '4mm 0 0', fontWeight: 700 }}>/{nome || '.................................'}/</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
