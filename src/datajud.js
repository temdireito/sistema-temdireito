// Andamentos automáticos pela API Pública do DataJud (CNJ): movimentos dos processos públicos.
// Não traz o teor das decisões (isso continua vindo pelo DJEN) e não inclui processos sigilosos.
const URL_BASE = "https://api-publica.datajud.cnj.jus.br/";
// Chave pública divulgada pelo CNJ (a mesma para todos). Pode ser trocada em Administração se o CNJ mudar.
export const CHAVE_PADRAO = "cDZHYzlZa0JadVREZDJCendQbXY6SkJlTzNjLV9TRENyQk1RdnFKZGRQdw==";

const UF_TR = { "01": "ac", "02": "al", "03": "ap", "04": "am", "05": "ba", "06": "ce", "07": "dft", "08": "es", "09": "go", "10": "ma", "11": "mt", "12": "ms", "13": "mg",
  "14": "pa", "15": "pb", "16": "pr", "17": "pe", "18": "pi", "19": "rj", "20": "rn", "21": "rs", "22": "ro", "23": "rr", "24": "sc", "25": "se", "26": "sp", "27": "to" };

export function aliasDataJud(numero) {
  const n = String(numero || "").replace(/\D/g, "");
  if (n.length !== 20) return null;
  const j = n[13], tr = n.slice(14, 16);
  if (j === "8") return UF_TR[tr] ? `api_publica_tj${UF_TR[tr]}` : null;
  if (j === "4") return `api_publica_trf${Number(tr)}`;
  if (j === "5") return `api_publica_trt${Number(tr)}`;
  if (j === "3") return "api_publica_stj";
  if (j === "6") return UF_TR[tr] ? `api_publica_tre-${UF_TR[tr]}` : null;
  return null;
}

async function chave(db) {
  const r = await db.prepare("SELECT valor FROM config WHERE chave = 'datajud_chave'").first();
  return r?.valor || CHAVE_PADRAO;
}

export async function buscarMovimentos(db, numero) {
  const alias = aliasDataJud(numero);
  if (!alias) return { erro: "tribunal não atendido" };
  const resp = await fetch(`${URL_BASE}${alias}/_search`, {
    method: "POST",
    headers: { Authorization: `APIKey ${await chave(db)}`, "content-type": "application/json" },
    body: JSON.stringify({ query: { match: { numeroProcesso: String(numero).replace(/\D/g, "") } }, size: 10 }),
  });
  if (!resp.ok) return { erro: `DataJud respondeu ${resp.status}` };
  const d = await resp.json();
  const hits = d?.hits?.hits || [];
  const movs = [];
  let orgao = null;
  for (const h of hits) {
    const s = h._source || {};
    orgao ||= s.orgaoJulgador?.nome || null;
    for (const m of s.movimentos || []) {
      const compl = (m.complementosTabelados || []).map((c) => [c.descricao ? c.descricao.replace(/_/g, " ") : null, c.nome].filter(Boolean).join(": ")).filter(Boolean).join("; ");
      movs.push({ data: String(m.dataHora || "").slice(0, 19), codigo: m.codigo || 0, nome: m.nome || "Movimento", complemento: compl || null, grau: s.grau || null, orgao: m.orgaoJulgador?.nomeOrgao || s.orgaoJulgador?.nome || null });
    }
  }
  return { movs, orgao, encontrado: hits.length > 0 };
}

export async function sincronizarDataJud(env, limite = 150) {
  const db = env.DB;
  const { results: procs } = await db.prepare(
    `SELECT numero FROM processos WHERE COALESCE(status,'ativo') = 'ativo' AND COALESCE(tipo,'processo') = 'processo' AND length(numero) = 20
     ORDER BY datajud_sync_em IS NOT NULL, datajud_sync_em LIMIT ?`
  ).bind(limite).all();
  let atualizados = 0, novos = 0, semDados = 0, falhas = 0;
  const ins = db.prepare("INSERT OR IGNORE INTO movimentos (processo, data, codigo, nome, complemento, grau, orgao) VALUES (?, ?, ?, ?, ?, ?, ?)");
  for (let i = 0; i < procs.length; i += 5) {
    const lote = procs.slice(i, i + 5);
    const res = await Promise.all(lote.map(async (p) => {
      try { return [p.numero, await buscarMovimentos(db, p.numero)]; } catch (e) { return [p.numero, { erro: e.message }]; }
    }));
    for (const [numero, r] of res) {
      if (r.erro && r.erro !== "tribunal não atendido") falhas++;
      if (r.movs?.length) {
        const antes = (await db.prepare("SELECT COUNT(*) n FROM movimentos WHERE processo = ?").bind(numero).first())?.n || 0;
        const st = r.movs.map((m) => ins.bind(numero, m.data, m.codigo, m.nome, m.complemento, m.grau, m.orgao));
        for (let k = 0; k < st.length; k += 80) await db.batch(st.slice(k, k + 80));
        const depois = (await db.prepare("SELECT COUNT(*) n FROM movimentos WHERE processo = ?").bind(numero).first())?.n || 0;
        novos += depois - antes;
        const ultimo = r.movs.map((m) => m.data.slice(0, 10)).sort().at(-1);
        await db.prepare("UPDATE processos SET ultima_mov = MAX(COALESCE(ultima_mov,''), ?), orgao = COALESCE(orgao, ?) WHERE numero = ?").bind(ultimo, r.orgao, numero).run();
        atualizados++;
      } else if (!r.erro) semDados++;
      await db.prepare("UPDATE processos SET datajud_sync_em = datetime('now') WHERE numero = ?").bind(numero).run();
    }
  }
  return { consultados: procs.length, atualizados, novos, semDados, falhas };
}
