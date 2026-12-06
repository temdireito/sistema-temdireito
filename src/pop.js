// Regras do POP "Abertura de prazos e tarefas" (versão de 10/11/2026).
// dias = D+N em dias úteis. responsavel = e-mail; "leitor" = quem confirmou a publicação.

const AMANDA = "amanda.silva@temdireito.com";
const JOAO = "joao.santanna@temdireito.com";
const RAYANNY = "rayanny.aires@temdireito.com";
const DIEGO = "juridico@temdireito.com";
const VANESSA = "vanessabasilzanini@gmail.com";
const MAYANE = "mayane.kern@temdireito.com";

export const PECAS = [
  // 1º grau (seção 5)
  { nome: "Emenda Inicial", responsavel: AMANDA, dias: 1, validacao: true },
  { nome: "Especificação de Provas", responsavel: AMANDA, dias: 1, validacao: false },
  { nome: "Protocolo Liminar (envio da decisão à Dra. Vanessa)", responsavel: "leitor", dias: 1, validacao: false },
  { nome: "Manifestação e-mail inseguro / link enviado", responsavel: AMANDA, dias: 1, validacao: false },
  { nome: "Descumprimento + Majoração/Fixação", responsavel: AMANDA, dias: 1, validacao: false },
  { nome: "Prosseguimento do feito", responsavel: AMANDA, dias: 1, validacao: false },
  { nome: "Réplica", responsavel: AMANDA, dias: 5, validacao: true },
  { nome: "Indicação de novo e-mail", responsavel: AMANDA, dias: 5, validacao: false },
  { nome: "Cumprimento Provisório", responsavel: RAYANNY, dias: 10, validacao: false },
  // Recursais (seções 6 e 7)
  { nome: "Embargos de Declaração", responsavel: JOAO, dias: 2, validacao: true },
  { nome: "Embargos de Declaração contra liminar indeferida", responsavel: JOAO, dias: 1, validacao: true },
  { nome: "Contrarrazões de ED", responsavel: JOAO, dias: 2, validacao: true },
  { nome: "Agravo de Instrumento", responsavel: JOAO, dias: 5, validacao: true },
  { nome: "Contraminuta ao Agravo", responsavel: JOAO, dias: 5, validacao: true },
  { nome: "Apelação", responsavel: `${JOAO},${MAYANE}`, dias: 5, validacao: true },
  { nome: "Contrarrazões de Apelação", responsavel: JOAO, dias: 5, validacao: true },
  { nome: "Recurso Inominado", responsavel: JOAO, dias: 5, validacao: true },
  { nome: "Memoriais", responsavel: JOAO, dias: 5, validacao: true },
  // Cumprimento de sentença (seção 9)
  { nome: "Resposta à Impugnação ao Cumprimento", responsavel: JOAO, dias: 5, validacao: true },
  { nome: "Pedido de Bloqueio / Penhora", responsavel: JOAO, dias: 5, validacao: true },
  { nome: "Manifestação no Cumprimento de Sentença", responsavel: JOAO, dias: 5, validacao: false },
  { nome: "Cumprimento Definitivo", responsavel: JOAO, dias: 16, validacao: true },
  // Outras rotinas
  { nome: "Ofício de cumprimento (Dra. Vanessa)", responsavel: VANESSA, dias: 5, validacao: false },
  { nome: "Elaborar MLE / verificar MLE ou alvará", responsavel: DIEGO, dias: 1, validacao: false },
  { nome: "Cancelamento de audiência JEC", responsavel: "leitor", dias: 5, validacao: false },
  { nome: "Réplica JEC (1 dia útil antes da audiência)", responsavel: JOAO, dias: null, validacao: true },
  { nome: "Análise do Dr. Diego (decisão não listada)", responsavel: DIEGO, dias: 1, validacao: false },
];

export const SEM_PROVIDENCIA = "Sem providência (apenas ciência)";
export const VERIFICAR_SIGILOSO = "Verificar teor no sistema do tribunal (sigiloso)";

// Peças incluídas a pedido do escritório, com regra (responsável e prazo) ainda a definir no POP.
export const PECAS_NOVAS = [
  "Recurso Especial", "Agravo em Recurso Especial", "Agravo Interno", "Recurso Extraordinário", "Agravo em Recurso Extraordinário",
  "Contrarrazões de Recurso Especial", "Contraminuta de Agravo Interno", "Pedido de Penhora", "Petição simples / manifestação",
];

// Lista viva de peças (tabela pecas). Inclui as criadas pela equipe, mesmo pendentes de regra.
export async function listarPecas(db, todas = false) {
  const { results } = await db.prepare(`SELECT * FROM pecas ${todas ? "" : "WHERE ativo = 1"} ORDER BY ordem, nome`).all();
  return results.map((r) => ({ ...r, validacao: !!r.validacao }));
}

export function regraDaPeca(nome, lista = PECAS) {
  return lista.find((p) => p.nome === nome) || null;
}

export const ROTULO_QUADRO = { prazos: "Prazo", iniciais: "Inicial", audiencias: "Audiência", eventos: "Evento", tarefas: "Tarefa" };

export const QUADROS = {
  prazos: { titulo: "Prazos", colunas: ["A fazer", "Em andamento", "Revisão", "Protocolado"] },
  iniciais: { titulo: "Iniciais", colunas: ["Elaborar inicial", "Revisão", "Distribuir/ajuizar", "Distribuída"] },
  audiencias: { titulo: "Audiências", colunas: ["Agendada", "Preparação", "Realizada"] },
  eventos: { titulo: "Eventos", colunas: ["Agendado", "Realizado"] },
  tarefas: { titulo: "Tarefas", colunas: ["A fazer", "Em andamento", "Concluída"] },
};

// ---------- Dias úteis ----------

function iso(d) {
  return d.toISOString().slice(0, 10);
}

function emRecesso(d) {
  // Suspensão de prazos de 20/12 a 20/01 (CPC, art. 220). CONFERIR regras do TJSP.
  const m = d.getUTCMonth() + 1;
  const dia = d.getUTCDate();
  return (m === 12 && dia >= 20) || (m === 1 && dia <= 20);
}

export async function carregarFeriados(db) {
  const { results } = await db.prepare("SELECT data FROM feriados").all();
  return new Set(results.map((r) => r.data));
}

// recesso = true: conta como prazo legal (recesso de 20/12 a 20/01 suspende).
// recesso = false: prazos internos do escritório (o recesso não suspende; só fins de semana e feriados).
export function ehDiaUtil(d, feriados, recesso = true) {
  const sem = d.getUTCDay();
  if (sem === 0 || sem === 6) return false;
  if (feriados.has(iso(d))) return false;
  if (recesso && emRecesso(d)) return false;
  return true;
}

export function proximoDiaUtil(dataIso, feriados, recesso = true) {
  const d = new Date(dataIso + "T12:00:00Z");
  do {
    d.setUTCDate(d.getUTCDate() + 1);
  } while (!ehDiaUtil(d, feriados, recesso));
  return iso(d);
}

export function diaUtilAnterior(dataIso, feriados, recesso = true) {
  const d = new Date(dataIso + "T12:00:00Z");
  do {
    d.setUTCDate(d.getUTCDate() - 1);
  } while (!ehDiaUtil(d, feriados, recesso));
  return iso(d);
}

// Regra do escritório: todo prazo é protocolado até o dia útil anterior ao prazo legal.
export function dataProtocolo(prazoLegal, feriados) {
  return prazoLegal ? diaUtilAnterior(prazoLegal, feriados, false) : null;
}

// Prazo interno final: o menor entre o interno informado (ou do POP) e o dia útil anterior ao legal.
export function ajustarPrazoInterno(prazoInterno, prazoLegal, feriados) {
  const limite = dataProtocolo(prazoLegal, feriados);
  if (!limite) return prazoInterno || null;
  return !prazoInterno || prazoInterno > limite ? limite : prazoInterno;
}

// Regra do escritório: manifestação interna em até 1/3 do prazo legal, arredondado para cima
// (15 dias → 5; 5 dias → 2), contado em dias úteis a partir do dia seguinte à publicação.
export function diasInternosDoLegal(diasLegais) {
  const n = Number(diasLegais);
  return n > 0 ? Math.max(1, Math.ceil(n / 3)) : null;
}

// Workflow do prazo: segue as colunas na ordem, sem pular etapas para frente.
export function podeIrPara(quadroChave, origem, destino) {
  if (quadroChave !== "prazos") return true;
  const cols = QUADROS.prazos.colunas;
  return cols.indexOf(destino) <= cols.indexOf(origem) + 1;
}

export function somarDiasUteis(dataIso, n, feriados, recesso = true) {
  const d = new Date(dataIso + "T12:00:00Z");
  let contados = 0;
  while (contados < n) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (ehDiaUtil(d, feriados, recesso)) contados++;
  }
  return iso(d);
}

export function formatarData(dataIso) {
  if (!dataIso) return "";
  const [a, m, d] = dataIso.slice(0, 10).split("-");
  return `${d}/${m}/${a}`;
}
