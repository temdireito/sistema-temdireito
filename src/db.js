import { PECAS, PECAS_NOVAS } from "./pop.js";
// Estrutura do banco D1 e dados iniciais.
// As tabelas são criadas na primeira requisição (CREATE TABLE IF NOT EXISTS),
// para não depender de comando manual de migração.

const ESQUEMA = [
  `CREATE TABLE IF NOT EXISTS usuarios (
    email TEXT PRIMARY KEY,
    nome TEXT NOT NULL,
    papel TEXT NOT NULL,              -- admin | estagiario
    le_publicacoes INTEGER NOT NULL DEFAULT 0,
    valida_pecas INTEGER NOT NULL DEFAULT 0,
    ativo INTEGER NOT NULL DEFAULT 1
  )`,
  `CREATE TABLE IF NOT EXISTS publicacoes (
    id TEXT PRIMARY KEY,              -- id da comunicação no DJEN
    data_disponibilizacao TEXT NOT NULL,
    data_publicacao TEXT,
    tribunal TEXT,
    processo TEXT,
    processo_mascara TEXT,
    tipo_comunicacao TEXT,
    orgao TEXT,
    classe TEXT,
    texto TEXT,
    sigiloso INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'nova',   -- nova | confirmada | sem_providencia
    ia_json TEXT,
    ia_erro TEXT,
    confirmada_por TEXT,
    confirmada_em TEXT,
    criada_em TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_pub_status ON publicacoes(status, data_disponibilizacao)`,
  `CREATE TABLE IF NOT EXISTS tarefas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    quadro TEXT NOT NULL,             -- prazos | iniciais | audiencias
    coluna TEXT NOT NULL,
    titulo TEXT NOT NULL,
    peca TEXT,
    processo TEXT,
    publicacao_id TEXT,
    responsavel TEXT,
    prazo_interno TEXT,
    prazo_legal TEXT,
    exige_validacao INTEGER NOT NULL DEFAULT 0,
    aprovada_por TEXT,
    aprovada_em TEXT,
    observacoes TEXT,
    criada_por TEXT,
    criada_em TEXT NOT NULL DEFAULT (datetime('now')),
    concluida_em TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_tarefas_quadro ON tarefas(quadro, coluna)`,
  `CREATE TABLE IF NOT EXISTS eventos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tarefa_id INTEGER,
    usuario TEXT,
    acao TEXT NOT NULL,
    de TEXT,
    para TEXT,
    em TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS processos (
    numero TEXT PRIMARY KEY,          -- somente dígitos
    numero_mascara TEXT,
    titulo TEXT,
    polo_ativo TEXT,
    polo_passivo TEXT,
    tribunal TEXT,
    orgao TEXT,
    classe TEXT,
    etiquetas TEXT NOT NULL DEFAULT '[]',
    principal TEXT,                   -- número do processo principal, se for incidente
    vinculo_origem TEXT,              -- automatico | manual
    observacoes TEXT,
    ultima_mov TEXT,
    criado_em TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_proc_principal ON processos(principal)`,
  `CREATE TABLE IF NOT EXISTS clientes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nome TEXT NOT NULL,
    nome_normalizado TEXT NOT NULL,
    cpf TEXT,
    telefone TEXT,
    email TEXT,
    cidade_uf TEXT,
    observacoes TEXT,
    criado_em TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_clientes_nome ON clientes(nome_normalizado)`,
  `CREATE TABLE IF NOT EXISTS historicos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    processo TEXT NOT NULL,
    tipo TEXT NOT NULL,               -- manual | atendimento | documento
    titulo TEXT NOT NULL,
    texto TEXT,
    link TEXT,
    data TEXT,
    usuario TEXT,
    criado_em TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_hist_proc ON historicos(processo)`,
  `CREATE TABLE IF NOT EXISTS etiquetas (
    nome TEXT PRIMARY KEY,
    cor TEXT NOT NULL DEFAULT 'padrao',   -- padrao | ocre | roxo | vermelha | azul
    criada_em TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS pecas (
    nome TEXT PRIMARY KEY,
    responsavel TEXT,                 -- e-mail ou "leitor"
    dias INTEGER,
    validacao INTEGER NOT NULL DEFAULT 0,
    ativo INTEGER NOT NULL DEFAULT 1,
    pendente INTEGER NOT NULL DEFAULT 0,  -- criada pela equipe, regra a definir
    ordem INTEGER NOT NULL DEFAULT 500,
    criado_por TEXT,
    criado_em TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS jurisprudencia_pesquisas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    pergunta TEXT NOT NULL,
    termos TEXT,
    tribunal TEXT,
    filtros TEXT,
    total INTEGER,
    resultado TEXT,
    criado_por TEXT,
    criado_em TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS uso (
    email TEXT NOT NULL,
    dia TEXT NOT NULL,
    hora INTEGER NOT NULL,
    minutos INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (email, dia, hora)
  )`,
  `CREATE TABLE IF NOT EXISTS movimentos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    processo TEXT NOT NULL,
    data TEXT NOT NULL,
    codigo INTEGER,
    nome TEXT,
    complemento TEXT,
    grau TEXT,
    orgao TEXT,
    criado_em TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (processo, data, codigo, nome)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_mov_proc ON movimentos(processo, data)`,
  `CREATE TABLE IF NOT EXISTS config (chave TEXT PRIMARY KEY, valor TEXT)`,
  `CREATE TABLE IF NOT EXISTS uso_ultimo (email TEXT PRIMARY KEY, ts INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS tarefa_itens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tarefa_id INTEGER NOT NULL,
    tipo TEXT NOT NULL,               -- atividade | checklist
    texto TEXT NOT NULL,
    responsavel TEXT,
    data TEXT,
    feito INTEGER NOT NULL DEFAULT 0,
    feito_por TEXT,
    feito_em TEXT,
    criado_por TEXT,
    criado_em TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_itens_tarefa ON tarefa_itens(tarefa_id)`,
  `CREATE TABLE IF NOT EXISTS comentarios (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tarefa_id INTEGER NOT NULL,
    usuario TEXT,
    texto TEXT,
    arquivo_id INTEGER,
    para_validacao INTEGER NOT NULL DEFAULT 0,
    criado_em TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_coment_tarefa ON comentarios(tarefa_id)`,
  `CREATE TABLE IF NOT EXISTS arquivos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nome TEXT NOT NULL,
    tipo TEXT,
    tamanho INTEGER,
    partes INTEGER NOT NULL DEFAULT 1,
    usuario TEXT,
    criado_em TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS arquivo_partes (
    arquivo_id INTEGER NOT NULL,
    ordem INTEGER NOT NULL,
    dados BLOB NOT NULL,
    PRIMARY KEY (arquivo_id, ordem)
  )`,
  `CREATE TABLE IF NOT EXISTS feriados (
    data TEXT PRIMARY KEY,
    descricao TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS execucoes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    origem TEXT,
    inicio TEXT NOT NULL DEFAULT (datetime('now')),
    resultado TEXT
  )`,
];

const USUARIOS = [
  ["juridico@temdireito.com", "Dr. Diego", "admin", 1, 1],
  ["vanessabasilzanini@gmail.com", "Dra. Vanessa", "admin", 0, 0],
  ["amanda.silva@temdireito.com", "Amanda", "estagiario", 0, 0],
  ["mayane.kern@temdireito.com", "Mayane", "estagiario", 1, 0],
  ["joao.santanna@temdireito.com", "João", "estagiario", 0, 0],
  ["rayanny.aires@temdireito.com", "Rayanny", "estagiario", 0, 0],
];

// Base inicial de feriados. CONFERIR com o calendário oficial do TJSP:
// a tabela é editável e deve ser atualizada uma vez por ano.
const FERIADOS = [
  ["2026-01-01", "Confraternização Universal"],
  ["2026-01-25", "Aniversário de São Paulo (capital)"],
  ["2026-02-16", "Carnaval"],
  ["2026-02-17", "Carnaval"],
  ["2026-04-03", "Sexta-feira Santa"],
  ["2026-04-21", "Tiradentes"],
  ["2026-05-01", "Dia do Trabalho"],
  ["2026-06-04", "Corpus Christi"],
  ["2026-07-09", "Revolução Constitucionalista (SP)"],
  ["2026-09-07", "Independência"],
  ["2026-10-12", "Nossa Senhora Aparecida"],
  ["2026-11-02", "Finados"],
  ["2026-11-15", "Proclamação da República"],
  ["2026-11-20", "Dia da Consciência Negra"],
  ["2026-12-25", "Natal"],
  ["2027-01-01", "Confraternização Universal"],
  ["2027-01-25", "Aniversário de São Paulo (capital)"],
  ["2027-02-08", "Carnaval"],
  ["2027-02-09", "Carnaval"],
  ["2027-03-26", "Sexta-feira Santa"],
  ["2027-04-21", "Tiradentes"],
  ["2027-05-01", "Dia do Trabalho"],
  ["2027-05-27", "Corpus Christi"],
  ["2027-07-09", "Revolução Constitucionalista (SP)"],
  ["2027-09-07", "Independência"],
  ["2027-10-12", "Nossa Senhora Aparecida"],
  ["2027-11-02", "Finados"],
  ["2027-11-15", "Proclamação da República"],
  ["2027-11-20", "Dia da Consciência Negra"],
  ["2027-12-25", "Natal"],
];

let pronto = false;

export async function garantirEsquema(db) {
  if (pronto) return;
  await db.batch(ESQUEMA.map((sql) => db.prepare(sql)));
  const insUsuario = db.prepare(
    "INSERT OR IGNORE INTO usuarios (email, nome, papel, le_publicacoes, valida_pecas) VALUES (?, ?, ?, ?, ?)"
  );
  const insPeca = db.prepare("INSERT OR IGNORE INTO pecas (nome, responsavel, dias, validacao, ordem, pendente) VALUES (?, ?, ?, ?, ?, ?)");
  await db.batch([
    ...PECAS.map((p, i) => insPeca.bind(p.nome, p.responsavel, p.dias, p.validacao ? 1 : 0, i * 10, 0)),
    ...PECAS_NOVAS.map((n, i) => insPeca.bind(n, "leitor", null, 1, 400 + i, 1)),
  ]);
  await db.prepare("INSERT OR IGNORE INTO pecas (nome, responsavel, dias, validacao, ordem, pendente) VALUES ('Manifestação sobre o cumprimento da liminar', 'amanda.silva@temdireito.com', NULL, 0, 35, 0)").run();
  // Apelação: João e Mayane como fixos (só se ninguém alterou a regra ainda).
  await db.prepare("UPDATE pecas SET responsavel = ? WHERE nome = 'Apelação' AND responsavel = ?")
    .bind(PECAS.find((p) => p.nome === "Apelação").responsavel, PECAS.find((p) => p.nome === "Apelação").responsavel.split(",")[0]).run();
  const insEtiqueta = db.prepare("INSERT OR IGNORE INTO etiquetas (nome, cor) VALUES (?, ?)");
  const ETIQUETAS_INICIAIS = [
    ["liminar deferida", "roxo"], ["liminar indeferida", "vermelha"], ["multa fixada", "ocre"],
    ["multa majorada", "ocre"], ["sem multa", "vermelha"], ["conta recuperada", "ocre"],
    ["conta hackeada", "padrao"], ["conta desativada", "padrao"], ["direito digital", "padrao"],
    ["sentença", "padrao"], ["acórdão", "padrao"], ["cumprimento de sentença", "padrao"],
    ["transferência / MLE / alvará", "azul"], ["audiência", "padrao"],
  ];
  const insFeriado = db.prepare("INSERT OR IGNORE INTO feriados (data, descricao) VALUES (?, ?)");
  await db.batch([
    ...USUARIOS.map((u) => insUsuario.bind(...u)),
    ...FERIADOS.map((f) => insFeriado.bind(...f)),
    ...ETIQUETAS_INICIAIS.map((e) => insEtiqueta.bind(...e)),
  ]);
  const colunasNovas = [
    "ALTER TABLE publicacoes ADD COLUMN partes TEXT",
    "ALTER TABLE processos ADD COLUMN cliente_id INTEGER",
    "ALTER TABLE processos ADD COLUMN status TEXT NOT NULL DEFAULT 'ativo'",
    "ALTER TABLE processos ADD COLUMN encerrado_em TEXT",
    "ALTER TABLE processos ADD COLUMN motivo_encerramento TEXT",
    "ALTER TABLE processos ADD COLUMN plataforma TEXT",
    "ALTER TABLE processos ADD COLUMN conta_afetada TEXT",
    "ALTER TABLE processos ADD COLUMN valor_causa TEXT",
    "ALTER TABLE processos ADD COLUMN data_distribuicao TEXT",
    "ALTER TABLE processos ADD COLUMN responsavel TEXT",
    "ALTER TABLE processos ADD COLUMN link_tribunal TEXT",
    "ALTER TABLE processos ADD COLUMN valor_condenacao TEXT",
    "ALTER TABLE processos ADD COLUMN criado_por TEXT",
    "ALTER TABLE processos ADD COLUMN cliente_origem TEXT",
    "ALTER TABLE publicacoes ADD COLUMN jur_json TEXT",
    "ALTER TABLE publicacoes ADD COLUMN meio TEXT",
    "ALTER TABLE processos ADD COLUMN datajud_sync_em TEXT",
    "ALTER TABLE processos ADD COLUMN tipo TEXT NOT NULL DEFAULT 'processo'",
    "ALTER TABLE tarefas ADD COLUMN tipo TEXT",
    "ALTER TABLE tarefas ADD COLUMN hora TEXT",
    "ALTER TABLE tarefas ADD COLUMN etiquetas TEXT NOT NULL DEFAULT '[]'",
  ];
  for (const sql of colunasNovas) {
    try {
      await db.prepare(sql).run();
    } catch {}
  }
  // Peças que exigem cálculo atualizado: marcação inicial, feita só quando a coluna nasce.
  try {
    await db.prepare("ALTER TABLE pecas ADD COLUMN exige_calculo INTEGER NOT NULL DEFAULT 0").run();
    await db.prepare(`UPDATE pecas SET exige_calculo = 1 WHERE nome IN ('Cumprimento Definitivo', 'Resposta à Impugnação ao Cumprimento',
      'Pedido de Bloqueio / Penhora', 'Pedido de Penhora', 'Manifestação no Cumprimento de Sentença')`).run();
  } catch {}
  // Cria a pasta de cada processo que já tem publicação.
  await db.prepare(
    `INSERT OR IGNORE INTO processos (numero, numero_mascara, tribunal, orgao, classe, ultima_mov)
     SELECT processo, MAX(processo_mascara), MAX(tribunal), MAX(orgao), MAX(classe), MAX(data_disponibilizacao)
     FROM publicacoes WHERE processo IS NOT NULL GROUP BY processo`
  ).run();
  pronto = true;
}

export async function registrarEvento(db, tarefaId, usuario, acao, de = null, para = null) {
  await db
    .prepare("INSERT INTO eventos (tarefa_id, usuario, acao, de, para) VALUES (?, ?, ?, ?, ?)")
    .bind(tarefaId, usuario, acao, de, para)
    .run();
}
