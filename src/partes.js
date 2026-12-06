// Preenche autor, parte contrária e cliente a partir das publicações.
// Regra do escritório: somos autores em ~95% das ações, o cliente costuma ser pessoa física
// e o réu/executado costuma ser plataforma digital. O vínculo automático fica marcado para conferência.
import { normalizarNome } from "./clientes.js";

const FACEBOOK = "FACEBOOK SERVIÇOS ONLINE DO BRASIL LTDA.";
const PLATAFORMAS = [
  { re: /facebook|instagram|\bmeta platforms\b|whatsapp/i, padrao: FACEBOOK },
  { re: /google|youtube/i },
  { re: /microsoft|linkedin|hotmail|outlook/i },
  { re: /tik\s?tok|bytedance/i },
  { re: /twitter|\bx brasil\b|x corp/i },
  { re: /kwai|joyo/i },
  { re: /mercado\s?livre|mercado\s?pago/i },
  { re: /apple computer|apple do brasil/i },
];

const EMPRESA = /\b(ltda|s\.?\s?a\.?|s\/a|eireli|epp|me|inc|llc|corp|banco|associa|condom|instituto|minist[eé]rio|estado d|munic[ií]pio|fazenda|uni[aã]o|companhia|cia|servi[cç]os|com[eé]rcio|empresa|cooperativa|funda[cç][aã]o|igreja|sindicato|partido|seguradora|holding|telecom|pagamentos|internet)\b/i;

export const ehPlataforma = (nome) => PLATAFORMAS.some((p) => p.re.test(nome || ""));

export function ehPessoaFisica(nome) {
  const n = String(nome || "").trim();
  if (!n || ehPlataforma(n) || EMPRESA.test(n) || /\d/.test(n)) return false;
  const palavras = n.split(/\s+/).filter((w) => /^[\p{L}'.]+$/u.test(w));
  return palavras.length >= 2 && palavras.length <= 9;
}

function nomePlataforma(trecho) {
  const p = PLATAFORMAS.find((x) => x.re.test(trecho || ""));
  if (!p) return null;
  if (p.padrao) return p.padrao;
  const t = String(trecho).replace(/\s+/g, " ").trim();
  return t.length <= 90 ? t : (t.match(p.re) || [t])[0];
}

const ROT_ATIVO = "Requerentes?|Autor(?:a|es|as)?|Exequentes?|Exeqte|Reqte|Reclamantes?|Agravantes?|Apelantes?|Embargantes?|Impetrantes?|Recorrentes?|Promoventes?|Demandantes?|Interessad[oa]";
const ROT_PASSIVO = "Requerid[oa]s?|Reqd[oa]|R[ée]u|R[ée]|Executad[oa]s?|Exectd[oa]|Reclamad[oa]s?|Agravad[oa]s?|Apelad[oa]s?|Embargad[oa]s?|Impetrad[oa]s?|Recorrid[oa]s?|Promovid[oa]s?|Demandad[oa]s?";
const FIM = "(?=\\s+[-–]\\s|\\n|;|\\(|\\s+Adv|\\s+Vistos|\\s+(?:" + ROT_ATIVO + "|" + ROT_PASSIVO + ")\\s*:|$)";

function rotulado(texto, rot) {
  const m = texto.match(new RegExp(`\\b(?:${rot})\\s*:\\s*([^\\n;()]{3,150}?)${FIM}`, "i"));
  return m ? m[1].replace(/\s+e outr[oa]s?$/i, "").trim().replace(/[.,]$/, "") : null;
}

// Cabeçalho do DJE/TJSP: "Processo X - Classe - Assunto - AUTOR - RÉU - Vistos..."
function porCabecalho(texto) {
  const seg = texto.slice(0, 700).split(/\s+[-–]\s+/).map((s) => s.trim());
  const i = seg.findIndex((s) => s.length < 120 && ehPlataforma(s));
  if (i < 0) return {};
  if (i > 0 && ehPessoaFisica(seg[i - 1])) return { ativo: seg[i - 1], passivo: seg[i] };
  if (ehPessoaFisica(seg[i + 1] || "")) return { ativo: seg[i], passivo: seg[i + 1] };
  return { passivo: seg[i] };
}

export function extrairPartes(texto, partesJson) {
  let ativo = null, passivo = null;
  try {
    const dest = JSON.parse(partesJson || "[]");
    ativo = dest.filter((d) => d.polo === "A").map((d) => d.nome).join(", ") || null;
    passivo = dest.filter((d) => d.polo === "P").map((d) => d.nome).join(", ") || null;
  } catch {}
  const t = String(texto || "");
  ativo ||= rotulado(t, ROT_ATIVO);
  passivo ||= rotulado(t, ROT_PASSIVO);
  if (!ativo || !passivo) {
    const c = porCabecalho(t);
    ativo ||= c.ativo || null;
    passivo ||= c.passivo || null;
  }
  // Sem polo passivo identificado, mas com plataforma citada: ela é a provável parte contrária.
  if (!passivo && ativo && !ehPlataforma(ativo)) passivo = nomePlataforma((t.slice(0, 1500).match(/[^\n.;]{0,60}(facebook|instagram|whatsapp|meta platforms|google|youtube|microsoft|tik\s?tok|bytedance|twitter|kwai)[^\n.;-]{0,60}/i) || [])[0]);
  if (passivo && ehPlataforma(passivo)) passivo = nomePlataforma(passivo);
  if (ativo && ehPlataforma(ativo)) ativo = nomePlataforma(ativo);
  return { ativo, passivo };
}

// Quem é o cliente: o autor pessoa física (regra geral) ou, se o autor for plataforma/empresa, o réu pessoa física.
export function definirLados(ativo, passivo) {
  const primeiro = (s) => String(s || "").split(",")[0].trim();
  const a = primeiro(ativo), p = primeiro(passivo);
  if (ehPessoaFisica(a)) return { cliente: a, contraria: p || null };
  if (a && (ehPlataforma(a) || EMPRESA.test(a)) && ehPessoaFisica(p)) return { cliente: p, contraria: a };
  return { cliente: null, contraria: null };
}

export async function preencherPartesEClientes(db, limite = 400) {
  const { results: procs } = await db.prepare(
    `SELECT numero, polo_ativo, polo_passivo, cliente_id, titulo, principal FROM processos
     WHERE (polo_ativo IS NULL OR polo_passivo IS NULL OR cliente_id IS NULL) AND COALESCE(status,'ativo') = 'ativo'
     ORDER BY ultima_mov DESC LIMIT ?`
  ).bind(limite).all();
  if (!procs.length) return { partes: 0, clientes: 0 };
  const nums = procs.map((p) => p.numero);
  const pubs = {};
  for (let i = 0; i < nums.length; i += 80) {
    const fatia = nums.slice(i, i + 80);
    const { results } = await db.prepare(
      `SELECT processo, partes, substr(texto, 1, 2000) AS texto FROM publicacoes WHERE processo IN (${fatia.map(() => "?").join(",")}) ORDER BY data_disponibilizacao DESC`
    ).bind(...fatia).all();
    for (const r of results) (pubs[r.processo] ||= []).push(r);
  }
  const { results: cli } = await db.prepare("SELECT id, nome_normalizado FROM clientes").all();
  const mapa = new Map(cli.map((c) => [c.nome_normalizado, c.id]));
  const principais = new Map();
  const comPrincipal = procs.filter((p) => p.principal).map((p) => p.principal);
  for (let i = 0; i < comPrincipal.length; i += 80) {
    const f = comPrincipal.slice(i, i + 80);
    const { results } = await db.prepare(`SELECT numero, cliente_id FROM processos WHERE numero IN (${f.map(() => "?").join(",")})`).bind(...f).all();
    for (const r of results) principais.set(r.numero, r.cliente_id);
  }

  let nPartes = 0, nClientes = 0;
  for (const p of procs) {
    let ativo = p.polo_ativo, passivo = p.polo_passivo;
    for (const pub of pubs[p.numero] || []) {
      if (ativo && passivo) break;
      const e = extrairPartes(pub.texto, pub.partes);
      ativo ||= e.ativo;
      passivo ||= e.passivo;
    }
    if (passivo && ehPlataforma(passivo)) passivo = nomePlataforma(passivo);
    const mudouPartes = ativo !== p.polo_ativo || passivo !== p.polo_passivo;

    let clienteId = p.cliente_id, origem = null;
    const { cliente, contraria } = definirLados(ativo, passivo);
    if (!clienteId && p.principal && principais.get(p.principal)) {
      clienteId = principais.get(p.principal);
      origem = "automatico";
    } else if (!clienteId && cliente) {
      const chave = normalizarNome(cliente);
      clienteId = mapa.get(chave);
      if (!clienteId) {
        clienteId = (await db.prepare("INSERT INTO clientes (nome, nome_normalizado, observacoes) VALUES (?, ?, ?)")
          .bind(cliente.slice(0, 150), chave, "Cadastro automático a partir das publicações. Conferir dados.").run()).meta.last_row_id;
        mapa.set(chave, clienteId);
      }
      origem = "automatico";
    }
    const titulo = p.titulo || (cliente && contraria ? `${cliente} x ${contraria}` : ativo && passivo ? `${ativo.split(",")[0]} x ${passivo.split(",")[0]}` : null);
    if (mudouPartes || origem || titulo !== p.titulo) {
      await db.prepare(
        `UPDATE processos SET polo_ativo = ?, polo_passivo = ?, titulo = ?, cliente_id = COALESCE(cliente_id, ?),
           cliente_origem = CASE WHEN cliente_id IS NULL AND ? IS NOT NULL THEN ? ELSE cliente_origem END WHERE numero = ?`
      ).bind(ativo, passivo, titulo, clienteId, clienteId, origem, p.numero).run();
      if (mudouPartes) nPartes++;
      if (origem) nClientes++;
    }
  }
  return { partes: nPartes, clientes: nClientes };
}
