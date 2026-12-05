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
      tipo_comunicacao, orgao, classe, texto, sigiloso)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const lote = [];
  for (const item of unicas.values()) {
    const texto = limparHtml(item.texto);
    const sigiloso = /processo sigiloso/i.test(texto.slice(0, 80)) ? 1 : 0;
    const disp = item.data_disponibilizacao;
    lote.push(
      ins.bind(
        String(item.id),
        disp,
        disp ? proximoDiaUtil(disp, feriados) : null,
        item.siglaTribunal || null,
        item.numero_processo || null,
        item.numeroprocessocommascara || null,
        item.tipoComunicacao || null,
        item.nomeOrgao || null,
        item.nomeClasse || null,
        texto.slice(0, 60000),
        sigiloso
      )
    );
  }
  let novas = 0;
  for (let i = 0; i < lote.length; i += 50) {
    const res = await env.DB.batch(lote.slice(i, i + 50));
    novas += res.reduce((s, r) => s + (r.meta?.changes || 0), 0);
  }
  return { encontradas: unicas.size, novas };
}
