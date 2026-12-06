// Captura de comunicações no DJEN (consulta pública, sem login).
import { carregarFeriados, proximoDiaUtil } from "./pop.js";

const API = "https://comunicaapi.pje.jus.br/api/v1/comunicacao";

function limparHtml(html) {
  return String(html || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&([a-z]+);/gi, (m, nome) => ENTIDADES[nome] ?? m)
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}

const ENTIDADES = {
  aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú",
  Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú",
  atilde: "ã", otilde: "õ", Atilde: "Ã", Otilde: "Õ",
  acirc: "â", ecirc: "ê", ocirc: "ô", Acirc: "Â", Ecirc: "Ê", Ocirc: "Ô",
  ccedil: "ç", Ccedil: "Ç", agrave: "à", Agrave: "À", ordm: "º", ordf: "ª",
};

async function buscarTodas(parametros) {
  const itens = [];
  for (let pagina = 1; pagina <= 10; pagina++) {
    const url = `${API}?${new URLSearchParams({ ...parametros, pagina, itensPorPagina: 100 })}`;
    const resp = await fetch(url, { headers: { Accept: "application/json" } });
    if (!resp.ok) throw new Error(`DJEN respondeu ${resp.status}`);
    const dados = await resp.json();
    const lote = dados.items || [];
    itens.push(...lote);
    if (lote.length < 100) break;
  }
  return itens;
}

function hoje() {
  return new Date().toISOString().slice(0, 10);
}

function diasAtras(n) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

// Busca por OAB e por nome, unifica pelo id e grava as novas. Devolve quantas entraram.
export async function capturarDjen(env, diasParaTras = 4) {
  const periodo = { dataDisponibilizacaoInicio: diasAtras(diasParaTras), dataDisponibilizacaoFim: hoje() };
  const [porOab, porNome] = await Promise.all([
    buscarTodas({ numeroOab: env.OAB_NUMERO, ufOab: env.OAB_UF, ...periodo }),
    buscarTodas({ nomeAdvogado: env.NOME_ADVOGADO, ...periodo }),
  ]);
  const unicas = new Map();
  for (const item of [...porOab, ...porNome]) unicas.set(String(item.id), item);

  const feriados = await carregarFeriados(env.DB);
  const ins = env.DB.prepare(
    `INSERT OR IGNORE INTO publicacoes
     (id, data_disponibilizacao, data_publicacao, tribunal, processo, processo_mascara,
      tipo_comunicacao, orgao, classe, texto, sigiloso, partes, meio)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const upProc = env.DB.prepare(
    `INSERT INTO processos (numero, numero_mascara, titulo, polo_ativo, polo_passivo, tribunal, orgao, classe, ultima_mov)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(numero) DO UPDATE SET
       numero_mascara = COALESCE(excluded.numero_mascara, numero_mascara),
       titulo = COALESCE(titulo, excluded.titulo),
       polo_ativo = COALESCE(polo_ativo, excluded.polo_ativo),
       polo_passivo = COALESCE(polo_passivo, excluded.polo_passivo),
       tribunal = COALESCE(excluded.tribunal, tribunal),
       orgao = COALESCE(excluded.orgao, orgao),
       classe = COALESCE(excluded.classe, classe),
       ultima_mov = MAX(COALESCE(ultima_mov, ''), COALESCE(excluded.ultima_mov, ''))`
  );
  const lote = [];
  for (const item of unicas.values()) {
    const texto = limparHtml(item.texto);
    const sigiloso = /processo sigiloso/i.test(texto.slice(0, 80)) ? 1 : 0;
    const disp = item.data_disponibilizacao;
    const dest = Array.isArray(item.destinatarios) ? item.destinatarios : [];
    const ativo = dest.filter((d) => d.polo === "A").map((d) => d.nome).join(", ") || null;
    const passivo = dest.filter((d) => d.polo === "P").map((d) => d.nome).join(", ") || null;
    if (item.numero_processo) {
      lote.push(
        upProc.bind(
          String(item.numero_processo),
          item.numeroprocessocommascara || null,
          ativo && passivo ? `${ativo} x ${passivo}` : null,
          ativo,
          passivo,
          item.siglaTribunal || null,
          item.nomeOrgao || null,
          item.nomeClasse || null,
          disp || null
        )
      );
    }
    lote.push(
      ins.bind(
        String(item.id),
        disp,
        disp ? proximoDiaUtil(disp, feriados, false) : null,
        item.siglaTribunal || null,
        item.numero_processo || null,
        item.numeroprocessocommascara || null,
        item.tipoComunicacao || null,
        item.nomeOrgao || null,
        item.nomeClasse || null,
        texto.slice(0, 60000),
        sigiloso,
        JSON.stringify(dest.map((d) => ({ nome: d.nome, polo: d.polo }))),
        item.meiocompleto || (item.meio === "D" ? "Diário de Justiça Eletrônico Nacional" : item.meio === "E" ? "Plataforma de Editais" : item.meio || null)
      )
    );
  }
  const contar = async () => (await env.DB.prepare("SELECT COUNT(*) AS n FROM publicacoes").first())?.n || 0;
  const antes = await contar();
  for (let i = 0; i < lote.length; i += 50) {
    await env.DB.batch(lote.slice(i, i + 50));
  }
  const novas = (await contar()) - antes;
  await vincularIncidentes(env.DB);
  return { encontradas: unicas.size, novas };
}

// Vincula incidente ao processo principal quando a publicação menciona
// expressamente o processo de origem. Sem menção expressa, nada é vinculado.
const CNJ = /(\d{7})-?(\d{2})\.?(\d{4})\.?(\d)\.?(\d{2})\.?(\d{4})/g;
export async function vincularIncidentes(db) {
  const { results } = await db.prepare(
    `SELECT p.processo, p.texto FROM publicacoes p JOIN processos r ON r.numero = p.processo
     WHERE r.principal IS NULL AND p.texto IS NOT NULL`
  ).all();
  const upd = db.prepare("UPDATE processos SET principal = ?, vinculo_origem = 'automatico' WHERE numero = ? AND principal IS NULL");
  const lote = [];
  for (const { processo, texto } of results) {
    const t = String(texto);
    for (const m of t.matchAll(CNJ)) {
      const numero = m.slice(1).join("");
      if (numero === processo) continue;
      const antes = t.slice(Math.max(0, m.index - 80), m.index).toLowerCase();
      if (/origem|principal|processo de refer|depend|autos n|originári/.test(antes)) {
        lote.push(upd.bind(numero, processo));
        break;
      }
    }
  }
  for (let i = 0; i < lote.length; i += 50) await db.batch(lote.slice(i, i + 50));
}
