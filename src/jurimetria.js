// Jurimetria da carteira: como cada vara, juiz e câmara decide nos processos do escritório.
// Fontes: etiquetas dos processos (Astrea + IA) e dados extraídos das publicações do DJEN.
import { esc } from "./ui.js";

const semAcento = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// "Juízo Titular II - 21ª Vara Cível - Foro Central Cível" e "21ª Vara Civel · Sao Paulo" viram a mesma vara.
export function chaveVara(orgao) {
  let s = String(orgao || "").replace(/^Ju[ií]zo (Titular|Auxiliar)\s*\w*\s*-\s*/i, "").replace(/\s*·.*$/, "").trim();
  const k = semAcento(s).replace(/\s+/g, " ");
  const m = k.match(/(\d+)\s*[ªaº°o]?\s*vara (civel|civil|do juizado especial civel|juizado especial civel)/);
  const foro = (k.match(/foro (regional )?([^-·]+?)(?: civel)?$/) || [])[2] || (k.match(/foro (.+)/) || [])[1] || "";
  if (m) return { chave: `${m[1]}vc|${foro.trim() || "central"}`, nome: s };
  return { chave: k.slice(0, 80) || "nao informado", nome: s || "Não informado" };
}

const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);
const fmtPct = (v) => (v === null ? "—" : `${v}%`);
const moeda = (v) => (v === null || v === undefined || Number.isNaN(v) ? "—" : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }));
function mediana(arr) {
  const a = arr.filter((x) => typeof x === "number" && x > 0).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}
const barra = (v, cor = "#1F7FB8") => (v === null ? "" : `<div style="height:6px;background:#EEE9DF;border-radius:3px;margin-top:3px"><div style="width:${v}%;height:6px;background:${cor};border-radius:3px"></div></div>`);

const PLAT = [["facebook", /facebook|instagram|whatsapp|meta/i], ["google", /google|youtube/i], ["microsoft", /microsoft/i], ["tiktok", /tik\s?tok|bytedance/i]];

export async function telaJurimetria(env, url, admin) {
  const db = env.DB;
  const plat = PLAT.some(([k]) => k === url.searchParams.get("plat")) ? url.searchParams.get("plat") : "";
  const minimo = Math.max(1, Math.min(50, Number(url.searchParams.get("min")) || 3));
  const reTipo = plat ? PLAT.find(([k]) => k === plat)[1] : null;

  // A) Liminares por vara, pelas etiquetas dos processos de conhecimento (sem incidentes e sem casos).
  const { results: procs } = await db.prepare(
    `SELECT numero, orgao, etiquetas, polo_ativo, polo_passivo, classe FROM processos
     WHERE principal IS NULL AND COALESCE(tipo,'processo') = 'processo' AND substr(numero, 17) != '0000'`
  ).all();
  const varas = {};
  for (const p of procs) {
    if (reTipo && !reTipo.test(`${p.polo_ativo || ""} ${p.polo_passivo || ""}`)) continue;
    if (/cumprimento|agravo|apela|execu/i.test(p.classe || "")) continue;
    const { chave, nome } = chaveVara(p.orgao);
    const v = (varas[chave] ||= { nome, n: 0, def: 0, indef: 0, multa: 0, semMulta: 0, rec: 0, naoRec: 0 });
    v.n++;
    const e = JSON.parse(p.etiquetas || "[]").map(semAcento);
    if (e.includes("liminar deferida")) v.def++;
    if (e.includes("liminar indeferida")) v.indef++;
    if (e.some((x) => x === "multa fixada" || x === "multa majorada" || x === "com multa")) v.multa++;
    if (e.includes("sem multa")) v.semMulta++;
    if (e.includes("conta recuperada")) v.rec++;
    if (e.includes("conta nao recuperada")) v.naoRec++;
  }
  const lista = Object.values(varas).filter((v) => v.def + v.indef >= minimo).sort((a, b) => b.n - a.n);
  const tot = Object.values(varas).reduce((t, v) => { for (const k of ["n", "def", "indef", "multa", "semMulta", "rec", "naoRec"]) t[k] += v[k]; return t; }, { n: 0, def: 0, indef: 0, multa: 0, semMulta: 0, rec: 0, naoRec: 0 });

  const tabelaVaras = `<div style="overflow-x:auto"><table class="jt"><tr><th style="text-align:left">Vara</th><th>Processos</th><th>Liminar deferida</th><th>Indeferida</th><th>% deferimento</th><th>Com multa</th><th>Sem multa</th><th>% com multa</th><th>Conta recuperada</th><th>Não recuperada</th></tr>
    <tr style="background:#F7F3EA;font-weight:600"><td style="text-align:left">Carteira inteira</td><td>${tot.n}</td><td>${tot.def}</td><td>${tot.indef}</td><td>${fmtPct(pct(tot.def, tot.def + tot.indef))}</td><td>${tot.multa}</td><td>${tot.semMulta}</td><td>${fmtPct(pct(tot.multa, tot.multa + tot.semMulta))}</td><td>${tot.rec}</td><td>${tot.naoRec}</td></tr>
    ${lista.map((v) => { const pd = pct(v.def, v.def + v.indef), pm = pct(v.multa, v.multa + v.semMulta);
      return `<tr><td style="text-align:left">${esc(v.nome)}</td><td>${v.n}</td><td>${v.def}</td><td>${v.indef}</td>
        <td style="min-width:90px">${fmtPct(pd)}${barra(pd)}</td><td>${v.multa}</td><td>${v.semMulta}</td><td style="min-width:90px">${fmtPct(pm)}${barra(pm, "#D98324")}</td><td>${v.rec}</td><td>${v.naoRec}</td></tr>`; }).join("") || '<tr><td colspan="10">Sem varas com amostra suficiente.</td></tr>'}
  </table></div>`;

  // B) Decisões extraídas das publicações.
  const { results: pubs } = await db.prepare(
    `SELECT p.orgao, p.jur_json, p.data_disponibilizacao, pr.polo_ativo, pr.polo_passivo FROM publicacoes p
     LEFT JOIN processos pr ON pr.numero = p.processo WHERE p.jur_json IS NOT NULL`
  ).all();
  const cob = await db.prepare("SELECT COUNT(*) total, SUM(jur_json IS NOT NULL) feitas, SUM(jur_json IS NULL AND sigiloso = 0 AND texto IS NOT NULL) faltam FROM publicacoes").first();
  const dec = [];
  for (const p of pubs) {
    let d; try { d = JSON.parse(p.jur_json); } catch { continue; }
    if (!d || d.erro) continue;
    if (reTipo && !reTipo.test(`${p.polo_ativo || ""} ${p.polo_passivo || ""}`)) continue;
    dec.push({ ...d, orgao: p.orgao });
  }
  const liminares = dec.filter((d) => d.tipo === "liminar" && d.resultado);
  const sentencas = dec.filter((d) => d.tipo === "sentenca" && d.resultado);
  const acordaos = dec.filter((d) => (d.tipo === "acordao" || d.tipo === "decisao_monocratica") && d.resultado && /provido/.test(d.resultado));

  // Por magistrado (1º grau): liminares e valores.
  const porJuiz = {};
  for (const d of [...liminares, ...sentencas]) {
    const nome = String(d.magistrado || "").trim();
    if (!nome) continue;
    const j = (porJuiz[semAcento(nome)] ||= { nome, vara: chaveVara(d.orgao).nome, def: 0, indef: 0, proc: 0, improc: 0, parc: 0, multas: [], danos: [], conv: 0 });
    if (d.tipo === "liminar") { if (/^deferida|parcialmente deferida/.test(d.resultado)) j.def++; else if (d.resultado === "indeferida") j.indef++; }
    if (d.tipo === "sentenca") { if (d.resultado === "procedente") j.proc++; else if (d.resultado === "improcedente") j.improc++; else if (d.resultado === "parcialmente procedente") j.parc++; }
    if (d.multa_diaria) j.multas.push(Number(d.multa_diaria));
    if (d.dano_moral) j.danos.push(Number(d.dano_moral));
    if (d.converteu_perdas_danos) j.conv++;
  }
  const juizes = Object.values(porJuiz).filter((j) => j.def + j.indef + j.proc + j.improc + j.parc >= minimo).sort((a, b) => (b.def + b.indef + b.proc + b.improc + b.parc) - (a.def + a.indef + a.proc + a.improc + a.parc));
  const tabelaJuizes = `<div style="overflow-x:auto"><table class="jt"><tr><th style="text-align:left">Magistrado</th><th style="text-align:left">Vara</th><th>Liminares def./indef.</th><th>% deferimento</th><th>Sentenças proc./parc./improc.</th><th>Multa diária (mediana)</th><th>Dano moral (mediana)</th><th>Conversão em perdas e danos</th></tr>
    ${juizes.map((j) => { const pd = pct(j.def, j.def + j.indef);
      return `<tr><td style="text-align:left">${esc(j.nome)}</td><td style="text-align:left">${esc(j.vara)}</td><td>${j.def} / ${j.indef}</td><td style="min-width:90px">${fmtPct(pd)}${barra(pd)}</td>
        <td>${j.proc} / ${j.parc} / ${j.improc}</td><td>${moeda(mediana(j.multas))}</td><td>${moeda(mediana(j.danos))}</td><td>${j.conv}</td></tr>`; }).join("") || '<tr><td colspan="8">Ainda sem decisões suficientes extraídas das publicações.</td></tr>'}
  </table></div>`;

  // Por câmara (2º grau): resultado dos recursos e a favor de quem.
  const porCamara = {};
  for (const d of acordaos) {
    const nome = String(d.orgao || "Não informado").trim();
    const c = (porCamara[semAcento(nome)] ||= { nome, prov: 0, desprov: 0, parc: 0, fav: 0, contra: 0, danos: [] });
    if (d.resultado === "provido") c.prov++; else if (d.resultado === "desprovido") c.desprov++; else c.parc++;
    if (d.favoravel_cliente === true) c.fav++; else if (d.favoravel_cliente === false) c.contra++;
    if (d.dano_moral) c.danos.push(Number(d.dano_moral));
  }
  const camaras = Object.values(porCamara).filter((c) => c.prov + c.desprov + c.parc >= minimo).sort((a, b) => (b.prov + b.desprov + b.parc) - (a.prov + a.desprov + a.parc));
  const tabelaCamaras = `<div style="overflow-x:auto"><table class="jt"><tr><th style="text-align:left">Órgão julgador</th><th>Recursos</th><th>Provido</th><th>Parcial</th><th>Desprovido</th><th>% a favor do cliente</th><th>Dano moral (mediana)</th></tr>
    ${camaras.map((c) => { const t = c.prov + c.desprov + c.parc, pf = pct(c.fav, c.fav + c.contra);
      return `<tr><td style="text-align:left">${esc(c.nome)}</td><td>${t}</td><td>${c.prov}</td><td>${c.parc}</td><td>${c.desprov}</td><td style="min-width:90px">${fmtPct(pf)}${barra(pf, "#00b894")}</td><td>${moeda(mediana(c.danos))}</td></tr>`; }).join("") || '<tr><td colspan="7">Ainda sem acórdãos suficientes extraídos das publicações.</td></tr>'}
  </table></div>`;

  const todasMultas = dec.map((d) => Number(d.multa_diaria)).filter((x) => x > 0);
  const todosDanos = dec.map((d) => Number(d.dano_moral)).filter((x) => x > 0);
  const resumo = `<div class="nums">
    <div><div class="r">Liminares extraídas</div><div class="v">${liminares.length}</div><div class="meta">${fmtPct(pct(liminares.filter((d) => /deferida/.test(d.resultado) && d.resultado !== "indeferida").length, liminares.length))} deferidas</div></div>
    <div><div class="r">Multa diária</div><div class="v">${moeda(mediana(todasMultas))}</div><div class="meta">mediana de ${todasMultas.length}${todasMultas.length ? ` · de ${moeda(Math.min(...todasMultas))} a ${moeda(Math.max(...todasMultas))}` : ""}</div></div>
    <div><div class="r">Sentenças extraídas</div><div class="v">${sentencas.length}</div><div class="meta">${fmtPct(pct(sentencas.filter((d) => d.resultado !== "improcedente").length, sentencas.length))} procedentes ou parciais</div></div>
    <div><div class="r">Dano moral</div><div class="v">${moeda(mediana(todosDanos))}</div><div class="meta">mediana de ${todosDanos.length}${todosDanos.length ? ` · de ${moeda(Math.min(...todosDanos))} a ${moeda(Math.max(...todosDanos))}` : ""}</div></div>
    <div><div class="r">Recursos julgados</div><div class="v">${acordaos.length}</div><div class="meta">${fmtPct(pct(acordaos.filter((d) => d.favoravel_cliente === true).length, acordaos.filter((d) => d.favoravel_cliente !== null).length))} a favor do cliente</div></div>
  </div>`;

  const filtros = `<form method="get" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:0 0 14px">
    <input type="hidden" name="aba" value="jurimetria">
    <select name="plat" onchange="this.form.submit()"><option value="">Todas as partes contrárias</option>${PLAT.map(([k]) => `<option value="${k}" ${k === plat ? "selected" : ""}>${k[0].toUpperCase() + k.slice(1)}</option>`).join("")}</select>
    <select name="min" onchange="this.form.submit()">${[1, 3, 5, 10].map((n) => `<option value="${n}" ${n === minimo ? "selected" : ""}>Amostra mínima: ${n}</option>`).join("")}</select>
  </form>`;

  const cobertura = `<div class="aviso">Base: ${tot.n} processos de conhecimento (etiquetas do Astrea e da IA) e ${cob?.feitas || 0} de ${cob?.total || 0} publicações com dados de decisão extraídos.
    ${cob?.faltam ? `Faltam ${cob.faltam} publicações. ${admin ? `<form method="post" action="/jurimetria/extrair" style="display:inline"><button class="claro" style="padding:3px 10px">Analisar mais 40 publicações</button></form>` : ""}` : ""}
    Os valores e o "a favor de quem" vêm da leitura da IA sobre o texto publicado: use como tendência e confira a decisão antes de citar.</div>`;

  return `<style>table.jt{border-collapse:collapse;width:100%;font-size:13px}table.jt th,table.jt td{padding:7px 8px;border-bottom:1px solid var(--linha);text-align:center}
    table.jt th{background:var(--fundo);color:var(--azul);font-weight:500;white-space:nowrap}</style>
    ${filtros}${cobertura}
    <div class="ind" style="margin-bottom:18px"><h2>Panorama das decisões</h2><div class="sub">Extraído das publicações dos processos do escritório</div>${resumo}</div>
    <div class="ind" style="margin-bottom:18px"><h2>Liminares por vara</h2><div class="sub">Processos de conhecimento. Ordem: varas com mais processos. Vara aparece com pelo menos ${minimo} liminar(es) classificada(s).</div>${tabelaVaras}</div>
    <div class="ind" style="margin-bottom:18px"><h2>Por magistrado (1º grau)</h2><div class="sub">Liminares, sentenças e valores fixados, segundo as publicações</div>${tabelaJuizes}</div>
    <div class="ind"><h2>Por câmara e turma (recursos)</h2><div class="sub">Resultado dos recursos e a favor de quem, segundo as publicações</div>${tabelaCamaras}</div>`;
}
