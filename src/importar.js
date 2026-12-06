// Importação da planilha de processos exportada do Astrea (.xlsx), lida direto no servidor.
import { normalizarNome } from "./clientes.js";
import { ehPlataforma } from "./partes.js";
import { novoNumeroCaso } from "./processos.js";

const FACEBOOK = "FACEBOOK SERVIÇOS ONLINE DO BRASIL LTDA.";

// ---------- Leitura mínima de .xlsx (zip + XML) ----------
async function inflar(bytes) {
  const ds = new DecompressionStream("deflate-raw");
  const stream = new Blob([bytes]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function lerZip(buf) {
  const b = new Uint8Array(buf), dv = new DataView(buf);
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("Arquivo não é um .xlsx válido.");
  const total = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const arquivos = {};
  for (let k = 0; k < total; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const metodo = dv.getUint16(p + 10, true), tam = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const nome = new TextDecoder().decode(b.slice(p + 46, p + 46 + nl));
    arquivos[nome] = { metodo, tam, local };
    p += 46 + nl + el + cl;
  }
  return async (nome) => {
    const a = arquivos[nome];
    if (!a) return null;
    const ini = a.local + 30 + dv.getUint16(a.local + 26, true) + dv.getUint16(a.local + 28, true);
    const dados = b.slice(ini, ini + a.tam);
    return new TextDecoder().decode(a.metodo === 8 ? await inflar(dados) : dados);
  };
}

const desesc = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n)).replace(/&amp;/g, "&");
const colIdx = (ref) => [...ref.replace(/\d/g, "")].reduce((s, ch) => s * 26 + ch.charCodeAt(0) - 64, 0) - 1;

export async function lerPlanilha(buf) {
  const ler = await lerZip(buf);
  const ss = await ler("xl/sharedStrings.xml");
  const compart = ss ? [...ss.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => desesc([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join(""))) : [];
  const xml = (await ler("xl/worksheets/sheet1.xml")) || "";
  const linhas = [];
  for (const r of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const linha = [];
    for (const c of r[1].matchAll(/<c r="([A-Z]+\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const tipo = (c[2].match(/t="(\w+)"/) || [])[1];
      const corpo = c[3] || "";
      let v = (corpo.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
      if (tipo === "s") v = compart[Number(v)];
      else if (tipo === "inlineStr") v = desesc([...corpo.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join(""));
      else if (v !== undefined) v = desesc(v);
      linha[colIdx(c[1])] = v ?? null;
    }
    linhas.push(linha);
  }
  const cab = (linhas.shift() || []).map((h) => String(h || "").trim());
  return linhas.filter((l) => l.some((x) => x !== null && x !== undefined && x !== "")).map((l) => Object.fromEntries(cab.map((h, i) => [h, l[i] ?? null])));
}

// ---------- Normalização ----------
const soDig = (s) => String(s || "").replace(/\D/g, "");
const mascaraCNJ = (n) => `${n.slice(0, 7)}-${n.slice(7, 9)}.${n.slice(9, 13)}.${n.slice(13, 14)}.${n.slice(14, 16)}.${n.slice(16, 20)}`;
const TRIBUNAIS = { "8.26": "TJSP", "8.04": "TJAM", "8.15": "TJPB", "8.16": "TJPR", "8.19": "TJRJ", "8.13": "TJMG", "8.08": "TJES", "8.06": "TJCE", "8.05": "TJBA", "8.17": "TJPE", "8.10": "TJMA", "8.07": "TJDFT", "8.21": "TJRS", "8.24": "TJSC", "8.09": "TJGO", "8.11": "TJMT", "8.12": "TJMS" };
function data(v) {
  if (!v) return null;
  const s = String(v).trim();
  let m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  if (/^\d+(\.\d+)?$/.test(s)) return new Date(Date.UTC(1899, 11, 30) + Number(s) * 86400000).toISOString().slice(0, 10);
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? m[0] : null;
}
const valor = (v) => (!v || /^R\$\s*0,00$/.test(String(v).trim()) ? null : String(v).trim());
const normPlataforma = (n) => (/facebook|instagram|whatsapp|meta platforms/i.test(n) ? FACEBOOK : n);
const ehAdvogado = (n) => /advogad|oab|charlyson|cutrim|vanessa basil/i.test(n);

function separarCpf(nome) {
  const cpf = (String(nome || "").match(/\d{3}\.?\d{3}\.?\d{3}-?\d{2}/) || [])[0] || null;
  const limpo = String(nome || "").replace(/\s*[-–]?\s*CPF:?\s*[\d.\-/]+/i, "").replace(/\s+/g, " ").trim();
  return { nome: limpo, cpf };
}

// "NOME (Réu), OUTRO (Advogado)" → [{nome, papel}]
function envolvidos(txt) {
  return String(txt || "").split(/,(?![^()]*\))/).map((p) => {
    const m = p.trim().match(/^(.*?)\s*\(([^)]*)\)\s*$/);
    return { nome: (m ? m[1] : p).trim(), papel: m ? m[2].trim() : "" };
  }).filter((e) => e.nome && !ehAdvogado(e.nome + " " + e.papel));
}

const MAPA_ETQ = { "liminar deferida": "liminar deferida", "liminar indeferida": "liminar indeferida", "com multa": "multa fixada", "sem multa": "sem multa", "conta recuperada": "conta recuperada" };
function etiquetaSistema(e) {
  const t = e.trim();
  const k = t.toLowerCase();
  if (MAPA_ETQ[k]) return MAPA_ETQ[k];
  return t === t.toUpperCase() && t.length > 4 ? k : t;
}

const PAPEL_PASSIVO = /^(r[ée]u|requerid|reclamad|agravad|apelad|executad|embargad|recorrid)/i;
const INCIDENTE = /cumprimento|agravo|apela|execu|embargos|recurso|incidente|carta|liquida/i;

// ---------- Importação ----------
export async function importarAstrea(db, linhas) {
  const rel = { lidas: linhas.length, novos: 0, atualizados: 0, clientes: 0, mesclados: 0, vinculados: 0, ignorados: [] };
  const diego = await db.prepare("SELECT email FROM usuarios WHERE valida_pecas = 1 AND ativo = 1 ORDER BY papel, email LIMIT 1").first();
  const { results: usuarios } = await db.prepare("SELECT email, nome FROM usuarios WHERE ativo = 1").all();
  const respPadrao = diego?.email || null;
  const resp = (nome) => respPadrao || respPorNome(nome);
  const respPorNome = (nome) => {
    if (!nome) return null;
    if (/diego/i.test(nome)) return diego?.email || null;
    const u = usuarios.find((x) => normalizarNome(x.nome).split(" ")[0] === normalizarNome(nome).split(" ")[0]);
    return u?.email || null;
  };
  const { results: cli } = await db.prepare("SELECT id, nome_normalizado FROM clientes").all();
  const mapaCli = new Map(cli.map((c) => [c.nome_normalizado, c.id]));
  const { results: existentes } = await db.prepare("SELECT numero, etiquetas FROM processos").all();
  const existe = new Map(existentes.map((e) => [e.numero, JSON.parse(e.etiquetas || "[]")]));
  const novasEtq = new Set();
  const vistos = new Map();

  for (const r of linhas) {
    const n = soDig(r["Número"]);
    if (r["Tipo"] === "Caso" || !n || n.length !== 20) {
      // Caso extrajudicial (ou número fora do padrão CNJ): cadastrado como caso, com código interno.
      const titulo = String(r["Título"] || r["Cliente"] || "Caso").trim();
      const ja = await db.prepare("SELECT numero FROM processos WHERE tipo = 'caso' AND titulo = ?").bind(titulo).first();
      if (ja) { rel.casosExistentes = (rel.casosExistentes || 0) + 1; continue; }
      const { nome: cl, cpf: cpfC } = separarCpf(r["Cliente"]);
      let cid = null;
      if (cl && !ehPlataforma(cl)) {
        const chave = normalizarNome(cl);
        cid = mapaCli.get(chave);
        if (!cid) { cid = (await db.prepare("INSERT INTO clientes (nome, nome_normalizado, cpf, observacoes) VALUES (?, ?, ?, 'Importado do Astrea.')").bind(cl.slice(0, 150), chave, cpfC).run()).meta.last_row_id; mapaCli.set(chave, cid); rel.clientes++; }
      }
      const c = await novoNumeroCaso(db);
      const obs = [n && n.length !== 20 ? `Número informado no Astrea (fora do padrão CNJ, conferir): ${r["Número"]}` : null, r["Objeto"], r["Observações"]].filter(Boolean).join(" | ") || null;
      const etq = String(r["Etiquetas"] || "").split(",").map((e) => e.trim()).filter(Boolean).map(etiquetaSistema);
      etq.forEach((e) => novasEtq.add(e));
      const criadoC = data(r["Data de Criação"]);
      await db.prepare(`INSERT INTO processos (numero, numero_mascara, titulo, classe, tipo, cliente_id, cliente_origem, etiquetas, observacoes, responsavel, status, criado_em, criado_por)
        VALUES (?, ?, ?, ?, 'caso', ?, 'manual', ?, ?, ?, 'ativo', COALESCE(?, datetime('now')), 'importação Astrea')`)
        .bind(c.numero, c.mascara, titulo, r["Ação"] || "Caso", cid, JSON.stringify(etq), obs, resp(r["Responsável"]), criadoC ? `${criadoC} 12:00:00` : null).run();
      rel.casos = (rel.casos || 0) + 1;
      continue;
    }
    if (vistos.has(n)) rel.mesclados++;

    // Cliente e parte contrária
    let { nome: cliente, cpf } = separarCpf(r["Cliente"]);
    const outros = envolvidos(r["Outros envolvidos"]);
    let papel = String(r["Papel do cliente"] || "Autor");
    let plataformaCliente = null;
    if (cliente && ehPlataforma(cliente)) {
      plataformaCliente = normPlataforma(cliente);
      // Astrea com a plataforma no campo Cliente: o cliente real é a pessoa entre os envolvidos.
      const pessoa = outros.find((e) => !ehPlataforma(e.nome));
      if (pessoa) { cliente = separarCpf(pessoa.nome).nome; papel = pessoa.papel || "Agravado"; }
      else cliente = null;
    }
    const contraria = outros.find((e) => ehPlataforma(e.nome)) || outros.find((e) => normalizarNome(e.nome) !== normalizarNome(cliente || ""));
    const nomeContraria = plataformaCliente || (contraria ? normPlataforma(contraria.nome) : null);
    const clienteNoPassivo = PAPEL_PASSIVO.test(papel);
    const ativo = clienteNoPassivo ? nomeContraria : cliente;
    const passivo = clienteNoPassivo ? cliente : nomeContraria;

    let clienteId = null;
    if (cliente) {
      const chave = normalizarNome(cliente);
      clienteId = mapaCli.get(chave);
      if (!clienteId) {
        clienteId = (await db.prepare("INSERT INTO clientes (nome, nome_normalizado, cpf, observacoes) VALUES (?, ?, ?, ?)")
          .bind(cliente.slice(0, 150), chave, cpf, "Importado do Astrea.").run()).meta.last_row_id;
        mapaCli.set(chave, clienteId);
        rel.clientes++;
      } else if (cpf) {
        await db.prepare("UPDATE clientes SET cpf = COALESCE(cpf, ?) WHERE id = ?").bind(cpf, clienteId).run();
      }
    }

    const etqs = String(r["Etiquetas"] || "").split(",").map((e) => e.trim()).filter(Boolean).map(etiquetaSistema);
    etqs.forEach((e) => novasEtq.add(e));
    const juntas = [...new Set([...(existe.get(n) || []), ...(vistos.get(n) || []), ...etqs])];
    vistos.set(n, juntas);
    const orgao = [r["Vara"], r["Foro"] && !String(r["Vara"] || "").includes(r["Foro"]) ? r["Foro"] : null].filter(Boolean).join(" · ") || null;
    const obs = [r["Objeto"], r["Observações"], r["Pasta"] ? `Pasta Astrea: ${r["Pasta"]}` : null].filter(Boolean).join(" | ") || null;
    const criado = data(r["Data de Criação"]);
    const enc = data(r["Data de Encerramento"]);
    const link = /^https?:\/\//.test(String(r["URL do Processo"] || "")) ? String(r["URL do Processo"]) : null;

    if (!existe.has(n) && !rel._criados?.has(n)) rel.novos++;
    else if (existe.has(n)) rel.atualizados++;
    (rel._criados ||= new Set()).add(n);

    await db.prepare(
      `INSERT INTO processos (numero, numero_mascara, titulo, polo_ativo, polo_passivo, tribunal, orgao, classe, etiquetas, cliente_id, cliente_origem,
         valor_causa, valor_condenacao, data_distribuicao, responsavel, link_tribunal, observacoes, status, encerrado_em, criado_em, criado_por, ultima_mov)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual', ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')), 'importação Astrea', ?)
       ON CONFLICT(numero) DO UPDATE SET
         titulo = COALESCE(excluded.titulo, titulo), polo_ativo = COALESCE(excluded.polo_ativo, polo_ativo), polo_passivo = COALESCE(excluded.polo_passivo, polo_passivo),
         tribunal = COALESCE(tribunal, excluded.tribunal), orgao = COALESCE(excluded.orgao, orgao), classe = COALESCE(excluded.classe, classe),
         etiquetas = excluded.etiquetas,
         cliente_id = CASE WHEN excluded.cliente_id IS NOT NULL AND (cliente_id IS NULL OR COALESCE(cliente_origem,'automatico') = 'automatico') THEN excluded.cliente_id ELSE cliente_id END,
         cliente_origem = CASE WHEN excluded.cliente_id IS NOT NULL AND (cliente_id IS NULL OR COALESCE(cliente_origem,'automatico') = 'automatico') THEN 'manual' ELSE cliente_origem END,
         valor_causa = COALESCE(valor_causa, excluded.valor_causa), valor_condenacao = COALESCE(valor_condenacao, excluded.valor_condenacao),
         data_distribuicao = COALESCE(data_distribuicao, excluded.data_distribuicao), responsavel = COALESCE(responsavel, excluded.responsavel),
         link_tribunal = COALESCE(link_tribunal, excluded.link_tribunal), observacoes = COALESCE(observacoes, excluded.observacoes),
         status = CASE WHEN excluded.encerrado_em IS NOT NULL THEN 'encerrado' ELSE status END,
         encerrado_em = COALESCE(encerrado_em, excluded.encerrado_em),
         criado_em = MIN(criado_em, excluded.criado_em),
         ultima_mov = MAX(COALESCE(ultima_mov, ''), COALESCE(excluded.ultima_mov, ''))`
    ).bind(n, mascaraCNJ(n), r["Título"] || null, ativo, passivo, TRIBUNAIS[`${n[13]}.${n.slice(14, 16)}`] || null, orgao, r["Ação"] || null,
      JSON.stringify(juntas), clienteId, valor(r["Valor da causa"]), valor(r["Valor da condenação"]), data(r["Data de distribuição"]), resp(r["Responsável"]),
      link, obs, enc ? "encerrado" : "ativo", enc, criado ? `${criado} 12:00:00` : null, data(r["Data do último histórico"])).run();
  }
  if (respPadrao) await db.prepare("UPDATE processos SET responsavel = ? WHERE responsavel IS NULL").bind(respPadrao).run();
  for (const e of novasEtq) await db.prepare("INSERT OR IGNORE INTO etiquetas (nome, cor) VALUES (?, 'padrao')").bind(e).run();

  // Vínculo mãe/filhotes: se o cliente tem um único processo de conhecimento, os incidentes dele são ligados a esse.
  const { results: procs } = await db.prepare("SELECT numero, classe, cliente_id, principal FROM processos WHERE cliente_id IS NOT NULL AND COALESCE(tipo,'processo') = 'processo'").all();
  const porCliente = {};
  for (const p of procs) (porCliente[p.cliente_id] ||= []).push(p);
  const upd = db.prepare("UPDATE processos SET principal = ?, vinculo_origem = 'automatico' WHERE numero = ? AND principal IS NULL");
  const lote = [];
  for (const lista of Object.values(porCliente)) {
    const ehInc = (p) => INCIDENTE.test(p.classe || "") || p.numero.slice(16) === "0000";
    const maes = lista.filter((p) => !ehInc(p) && !p.principal);
    if (maes.length !== 1) continue;
    for (const p of lista) if (p.numero !== maes[0].numero && ehInc(p) && !p.principal) lote.push(upd.bind(maes[0].numero, p.numero));
  }
  for (let i = 0; i < lote.length; i += 50) await db.batch(lote.slice(i, i + 50));
  rel.vinculados = lote.length;
  delete rel._criados;
  return rel;
}
