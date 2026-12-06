// Captura das intimações eletrônicas pendentes no eproc do TJSP, com o login do advogado.
// Lê só a lista "Processos pendentes de citação/intimação". Segundo a própria tela do eproc,
// listar e consultar o processo pelo número NÃO abre o prazo. A rotina nunca aciona "Abrir Prazo".
// Credenciais: segredos da Cloudflare cadastrados pelo próprio advogado
// (EPROC_TJSP_USUARIO, EPROC_TJSP_SENHA, EPROC_TJSP_TOTP). Nunca ficam no banco nem no código.

export const SISTEMAS = [
  { id: "eproc_tjsp", nome: "eproc TJSP (1º e 2º grau)", segredos: ["EPROC_TJSP_USUARIO", "EPROC_TJSP_SENHA", "EPROC_TJSP_TOTP"], pronto: false },
  { id: "pje", nome: "PJe (TJs, TRFs, TRTs)", segredos: [], pronto: false },
];

export function segredosConfigurados(env, sistema) {
  return sistema.segredos.length > 0 && sistema.segredos.every((s) => !!env[s]);
}

// Código TOTP (RFC 6238) a partir da semente em base32, para a etapa de 2FA do login.
export async function codigoTotp(semente, agora = Date.now()) {
  const alfa = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const limpo = String(semente).toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = "";
  for (const c of limpo) bits += alfa.indexOf(c).toString(2).padStart(5, "0");
  const bytes = new Uint8Array(Math.floor(bits.length / 8));
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(bits.slice(i * 8, i * 8 + 8), 2);
  const contador = new ArrayBuffer(8);
  new DataView(contador).setBigUint64(0, BigInt(Math.floor(agora / 30000)));
  const chave = await crypto.subtle.importKey("raw", bytes, { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const h = new Uint8Array(await crypto.subtle.sign("HMAC", chave, contador));
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1000000).padStart(6, "0");
}

const limpar = (s) => String(s || "").replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/[ \t]+/g, " ").trim();

// Lê a tabela da lista de pendentes. Colunas: [check] Processo | Classe | Assunto | Evento e Prazo | Data envio | Início | Final
export function lerPendentes(html) {
  const linhas = [];
  const trs = String(html).split(/<tr\b/i).slice(1);
  for (const tr of trs) {
    const tds = tr.split(/<td\b[^>]*>/i).slice(1).map((t) => t.replace(/<\/td>[\s\S]*$/i, ""));
    if (tds.length < 7) continue;
    const num = (tds[1].match(/\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}/) || [])[0];
    if (!num) continue;
    const txtProc = limpar(tds[1]);
    const juizo = (txtProc.match(/Juízo:\s*(\S+)/) || [])[1] || null;
    const partes = txtProc.split("\n").map((s) => s.trim()).filter((s) => s && !/^Juízo|^Cadastrar Lembrete|^\(|^\d{7}-/.test(s));
    const evento = limpar(tds[4]).split("\n");
    linhas.push({
      processo: num.replace(/\D/g, ""),
      mascara: num,
      juizo,
      partes: partes.join(" "),
      classe: limpar(tds[2]),
      assunto: limpar(tds[3]),
      evento: evento[0] || "",
      prazo: evento.slice(1).join(" ").trim(),
      envio: limpar(tds[5]),
      inicio: limpar(tds[6]),
      final: limpar(tds[7] || ""),
    });
  }
  return linhas;
}

const dataIso = (br) => { const m = String(br).match(/(\d{2})\/(\d{2})\/(\d{4})/); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };

export async function gravarPendentes(db, linhas, grau = "1º grau") {
  let novas = 0;
  for (const l of linhas) {
    const envio = dataIso(l.envio) || new Date().toISOString().slice(0, 10);
    const id = `eproc:${l.processo}:${l.envio.replace(/\D/g, "")}`;
    const tipo = /-\s*(.+)$/.test(l.evento) ? `Intimação pendente: ${l.evento.replace(/^.*-\s*/, "")}` : "Intimação pendente (eproc)";
    const texto = [
      `Aviso antecipado do eproc TJSP (${grau}). O teor sai na publicação do DJEN.`,
      `Evento: ${l.evento}${l.prazo ? ` · prazo ${l.prazo}` : ""}`,
      `Situação: ${l.inicio || "aguardando"}${l.final ? ` até ${l.final}` : ""}`,
      `Classe: ${l.classe} · Assunto: ${l.assunto}`,
      l.juizo ? `Juízo: ${l.juizo}` : "",
      `Partes: ${l.partes}`,
      `Enviada em ${l.envio}`,
    ].filter(Boolean).join("\n");
    const resumo = JSON.stringify({ resumo: `${l.evento}${l.prazo ? ` (${l.prazo})` : ""}. Aguarda publicação no DJEN, quando o teor e o prazo legal aparecem.` });
    const r = await db.prepare(
      `INSERT OR IGNORE INTO publicacoes (id, data_disponibilizacao, tribunal, processo, processo_mascara, tipo_comunicacao, orgao, classe, texto, partes, meio, ia_json)
       VALUES (?, ?, 'TJSP', ?, ?, ?, ?, ?, ?, ?, '☁️ eproc · intimação pendente', ?)`
    ).bind(id, envio, l.processo, l.mascara, tipo, l.juizo, l.classe, texto, l.partes, resumo).run();
    if (r.meta?.changes) novas++;
  }
  return novas;
}

// Login no eproc com usuário, senha e 2FA. A etapa depende da tela de entrada do tribunal,
// que ainda precisa ser mapeada; até lá a rotina informa que não está pronta e não tenta nada.
export async function capturarEproc(env) {
  const s = SISTEMAS.find((x) => x.id === "eproc_tjsp");
  if (!segredosConfigurados(env, s)) return { erro: "Segredos do eproc ainda não cadastrados na Cloudflare." };
  if (!s.pronto) return { erro: "Etapa de login ainda não mapeada (falta ver a tela de entrada do eproc)." };
  return { erro: "não implementado" };
}
