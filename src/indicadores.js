// Indicadores: visão geral do escritório, gestão estratégica e indicadores pessoais.
// Gráficos em SVG gerados no servidor, com rótulos visíveis, legenda e tabela para conferência.
import { esc } from "./ui.js";
import { QUADROS, ROTULO_QUADRO, formatarData } from "./pop.js";
import { telaJurimetria } from "./jurimetria.js";

// Cores validadas (contraste entre si e para daltonismo); textos sempre na tinta do sistema.
const C = { azul: "#1F7FB8", ocre: "#D98324", critico: "#D64545", atencao: "#E3A91B", grade: "#E3DED3", tinta: "#083343", cinza: "#788887" };
const SQL_FINAL = "(" + Object.entries(QUADROS).map(([k, q]) => `(quadro = '${k}' AND coluna = '${q.colunas.at(-1)}')`).join(" OR ") + ")";
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

const CSS = `
.ind-grade{display:grid;grid-template-columns:repeat(auto-fit,minmax(460px,1fr));gap:18px}
.ind{background:#fff;border:1px solid var(--linha);border-radius:10px;padding:18px 20px}
.ind h2{margin:0 0 4px;font-size:17px}
.ind .sub{color:var(--cinza);font-size:13px;margin-bottom:12px}
.ind form{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 12px}
.ind select{padding:6px 10px;border:1px solid var(--linha);border-radius:6px;background:var(--fundo);font:inherit;font-size:13px}
.nums{display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:12px}
.nums .r{font-size:13px;color:var(--cinza)}.nums .v{font-size:28px;color:var(--tinta)}.nums .v.verm{color:var(--alerta)}
.var{font-size:12px}.var.sobe{color:#2E7D4F}.var.desce{color:var(--alerta)}
.leg{display:flex;gap:14px;flex-wrap:wrap;font-size:12px;color:var(--tinta);margin-top:6px}
.leg i{display:inline-block;width:11px;height:11px;border-radius:2px;margin-right:5px;vertical-align:-1px}
.leg i.tr{height:0;border-top:2px dashed;border-radius:0;width:16px;vertical-align:3px}
.ind details{margin-top:8px;font-size:13px}.ind details table{width:100%;border-collapse:collapse}
.ind details td,.ind details th{padding:4px 6px;border-bottom:1px solid var(--linha);text-align:left}
svg.graf{width:100%;height:auto;font-family:inherit}
svg.graf text{fill:${C.tinta};font-size:13px}
svg.graf .alvo:hover+.real,svg.graf .real:hover{opacity:.85}
table.prod{border-collapse:collapse;font-size:13px;width:100%}table.prod th,table.prod td{padding:6px 7px;border-bottom:1px solid var(--linha)}
table.prod th{background:var(--fundo);font-weight:500;color:var(--azul);white-space:nowrap}
.abas-ind{display:flex;gap:6px;border-bottom:1px solid var(--linha);margin-bottom:18px}
.abas-ind a{padding:10px 14px;text-decoration:none;color:var(--cinza);border-bottom:3px solid transparent}
.abas-ind a.ativo{color:var(--azul);border-bottom-color:var(--ocre);font-weight:500}
@media (max-width:700px){.ind-grade{grid-template-columns:1fr}}
`;

const iso = (d) => d.toISOString().slice(0, 10);
const somaDias = (dia, n) => { const d = new Date(dia + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const curto = (nome) => { const p = String(nome || "—").split(" "); return p.length > 1 ? `${p[0]} ${p.at(-1)[0]}.` : p[0]; };
const passo = (max) => { const alvo = Math.max(1, max / 4); const m = 10 ** Math.floor(Math.log10(alvo)); return Math.max(1, [1, 2, 5, 10].map((k) => k * m).find((k) => k >= alvo) || m); };

function legenda(itens) {
  return `<div class="leg">${itens.map(([nome, cor, tr]) => `<span><i class="${tr ? "tr" : ""}" style="${tr ? `border-color:${cor}` : `background:${cor}`}"></i>${esc(nome)}</span>`).join("")}</div>`;
}

function tabela(cab, linhas) {
  return `<details><summary>Ver tabela</summary><table><tr>${cab.map((c) => `<th>${esc(c)}</th>`).join("")}</tr>${linhas
    .map((l) => `<tr>${l.map((v) => `<td>${esc(String(v))}</td>`).join("")}</tr>`).join("")}</table></details>`;
}

// Barras verticais empilhadas. dados: [{rotulo, segs:[{nome, valor, cor}]}]
function barrasEmpilhadas(dados) {
  const W = 640, H = 280, mE = 34, mB = 36, mT = 20, area = H - mB - mT;
  const max = Math.max(1, ...dados.map((d) => d.segs.reduce((s, x) => s + x.valor, 0)));
  const p = passo(max), topo = Math.ceil(max / p) * p;
  const larg = (W - mE) / Math.max(dados.length, 1), bw = Math.min(56, larg * 0.55);
  let svg = "";
  for (let v = 0; v <= topo; v += p) {
    const y = mT + area - (v / topo) * area;
    svg += `<line x1="${mE}" x2="${W}" y1="${y}" y2="${y}" stroke="${C.grade}"/><text x="${mE - 6}" y="${y + 4}" text-anchor="end">${v}</text>`;
  }
  dados.forEach((d, i) => {
    const x = mE + i * larg + (larg - bw) / 2;
    let base = mT + area;
    const total = d.segs.reduce((s, x) => s + x.valor, 0);
    d.segs.filter((s) => s.valor > 0).forEach((s, k, arr) => {
      const h = (s.valor / topo) * area;
      const ultimo = k === arr.length - 1;
      const y = base - h;
      const r = ultimo ? Math.min(4, h / 2) : 0;
      svg += `<path d="M${x},${base - 1}V${y + r}${r ? `Q${x},${y} ${x + r},${y}H${x + bw - r}Q${x + bw},${y} ${x + bw},${y + r}` : `H${x + bw}`}V${base - 1}Z" fill="${s.cor}"><title>${esc(d.rotulo)} · ${esc(s.nome)}: ${s.valor}</title></path>`;
      if (h >= 16) svg += `<text x="${x + bw / 2}" y="${y + h / 2 + 4}" text-anchor="middle" style="fill:#fff;font-weight:500">${s.valor}</text>`;
      base = y - 2;
    });
    svg += `<text x="${x + bw / 2}" y="${base - 4}" text-anchor="middle" style="font-weight:600;font-size:12px">${total}</text>`;
    svg += `<text x="${x + bw / 2}" y="${H - 12}" text-anchor="middle">${esc(curto(d.rotulo))}</text>`;
  });
  return `<svg class="graf" viewBox="0 0 ${W} ${H}" role="img">${svg}</svg>`;
}

// Barras horizontais. dados: [{rotulo, valor}]
function barrasHorizontais(dados, cor = C.azul) {
  const W = 640, linha = 32, mE = 150, mD = 46, H = Math.max(1, dados.length) * linha + 26;
  const max = Math.max(1, ...dados.map((d) => d.valor));
  const p = passo(max), topo = Math.ceil(max / p) * p;
  const area = W - mE - mD;
  let svg = "";
  for (let v = 0; v <= topo; v += p) {
    const x = mE + (v / topo) * area;
    svg += `<line x1="${x}" x2="${x}" y1="0" y2="${H - 22}" stroke="${C.grade}"/><text x="${x}" y="${H - 6}" text-anchor="middle">${v}</text>`;
  }
  dados.forEach((d, i) => {
    const y = i * linha + 6, w = (d.valor / topo) * area, h = linha - 12;
    svg += `<text x="${mE - 8}" y="${y + h / 2 + 4}" text-anchor="end">${esc(d.rotulo.length > 22 ? curto(d.rotulo) : d.rotulo)}</text>`;
    if (w > 0) svg += `<path d="M${mE},${y}H${mE + w - Math.min(4, w)}Q${mE + w},${y} ${mE + w},${y + 4}V${y + h - 4}Q${mE + w},${y + h} ${mE + w - Math.min(4, w)},${y + h}H${mE}Z" fill="${cor}"><title>${esc(d.rotulo)}: ${d.valor}</title></path>`;
    svg += `<text x="${mE + w + 6}" y="${y + h / 2 + 4}" style="font-weight:600">${d.valor}</text>`;
  });
  return `<svg class="graf" viewBox="0 0 ${W} ${H}" role="img">${svg}</svg>`;
}

// Linhas diárias. series: [{nome, cor, valores, tracejado}], dias: ['YYYY-MM-DD']
function linhas(series, dias, W = 640) {
  const H = 240, mE = 34, mB = 30, mT = 14, area = H - mB - mT;
  const max = Math.max(1, ...series.flatMap((s) => s.valores));
  const p = passo(max), topo = Math.ceil(max / p) * p;
  const dx = (W - mE - 10) / Math.max(dias.length - 1, 1);
  const X = (i) => mE + i * dx, Y = (v) => mT + area - (v / topo) * area;
  let svg = "";
  for (let v = 0; v <= topo; v += p) svg += `<line x1="${mE}" x2="${W - 10}" y1="${Y(v)}" y2="${Y(v)}" stroke="${C.grade}"/><text x="${mE - 6}" y="${Y(v) + 4}" text-anchor="end">${v}</text>`;
  const cada = Math.ceil(dias.length / 10);
  dias.forEach((d, i) => { if (i % cada === 0 || i === dias.length - 1) svg += `<text x="${X(i)}" y="${H - 10}" text-anchor="middle">${d.slice(8, 10)}/${d.slice(5, 7)}</text>`; });
  for (const s of series) {
    svg += `<polyline fill="none" stroke="${s.cor}" stroke-width="2" ${s.tracejado ? 'stroke-dasharray="5 4"' : ""} stroke-linejoin="round" points="${s.valores.map((v, i) => `${X(i)},${Y(v)}`).join(" ")}"/>`;
  }
  // Camada de leitura: coluna invisível por dia com todos os valores no tooltip.
  dias.forEach((d, i) => {
    svg += `<rect x="${X(i) - dx / 2}" y="${mT}" width="${Math.max(dx, 6)}" height="${area}" fill="transparent"><title>${formatarData(d)}\n${series.map((s) => `${s.nome}: ${s.valores[i]}`).join("\n")}</title></rect>`;
  });
  const ult = dias.length - 1;
  for (const s of series) if (s.valores[ult] > 0) svg += `<circle cx="${X(ult)}" cy="${Y(s.valores[ult])}" r="4" fill="${s.cor}" stroke="#fff" stroke-width="2"/>`;
  return `<svg class="graf" viewBox="0 0 ${W} ${H}" role="img">${svg}</svg>`;
}

function seletor(nome, opcoes, atual, ocultos) {
  return `<select name="${nome}" onchange="this.form.submit()">${opcoes.map(([v, r]) => `<option value="${v}" ${String(v) === String(atual) ? "selected" : ""}>${esc(r)}</option>`).join("")}</select>`;
}
function formFiltros(url, campos, inner) {
  const manter = [...url.searchParams].filter(([k]) => !campos.includes(k));
  return `<form method="get">${manter.map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join("")}${inner}</form>`;
}
const cartao = (titulo, sub, corpo, ancora) => `<div class="ind" id="${ancora}"><h2>${esc(titulo)}</h2><div class="sub">${esc(sub)}</div>${corpo}</div>`;
const num = (v, max) => (v === undefined ? 0 : Math.max(0, Math.min(max, Number(v) || 0)));

function diasEntre(inicio, fim) {
  const r = [];
  for (let d = inicio; d <= fim; d = somaDias(d, 1)) r.push(d);
  return r;
}

// ---------------- Visão geral ----------------
async function visaoGeral(env, url, usuarios, hoje) {
  const db = env.DB;
  const g = (k, pad) => url.searchParams.get(k) || pad;
  const nomes = Object.fromEntries(usuarios.map((u) => [u.email, u.nome]));

  // 1. Atrasadas por tipo
  const { results: atr } = await db.prepare(`SELECT quadro, COUNT(*) n FROM tarefas WHERE NOT ${SQL_FINAL} AND prazo_interno < ? GROUP BY quadro`).bind(hoje).all();
  const atrM = Object.fromEntries(atr.map((r) => [r.quadro, r.n]));
  const c1 = cartao("Atividades atrasadas do escritório", "Itens abertos com data de protocolo ou execução já vencida, para reorganizar prioridades.",
    `<div class="nums">${Object.keys(QUADROS).map((k) => `<div><div class="r">${ROTULO_QUADRO[k]}s</div><div class="v ${atrM[k] ? "verm" : ""}"><a href="/agenda?status=atrasadas&quadro=${k}" style="color:inherit;text-decoration:none">${atrM[k] || 0}</a></div></div>`).join("")}</div>`, "atrasadas");

  // 2. Movimentação
  const movP = num(g("mov_p", 30), 365) || 30;
  const desde = somaDias(hoje, -movP);
  const mov = await db.prepare(`SELECT SUM(CASE WHEN ultima_mov >= ? THEN 1 ELSE 0 END) com, SUM(CASE WHEN ultima_mov IS NULL OR ultima_mov < ? THEN 1 ELSE 0 END) sem FROM processos WHERE COALESCE(status,'ativo') = 'ativo'`).bind(desde, desde).first();
  const c2 = cartao("Movimentação dos processos do escritório", "Processos ativos com e sem publicação no período, para identificar novidades ou situações atípicas.",
    formFiltros(url, ["mov_p"], seletor("mov_p", [[7, "Últimos 7 dias"], [30, "Últimos 30 dias"], [90, "Últimos 90 dias"], [180, "Últimos 180 dias"]], movP)) +
    `<div class="nums"><div><div class="r">Com movimentação</div><div class="v">${mov?.com || 0}</div></div><div><div class="r">Sem movimentação</div><div class="v">${mov?.sem || 0}</div></div></div>`, "movimentacao");

  // 3. Últimos 3 meses
  const tipo = ["ativos", "cadastrados", "encerrados"].includes(g("proc_tipo")) ? g("proc_tipo") : "ativos";
  const [a, m] = hoje.split("-").map(Number);
  const meses = [2, 1, 0].map((k) => { const d = new Date(Date.UTC(a, m - 1 - k, 1)); return { ini: iso(d), fim: iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0))), nome: MESES[d.getUTCMonth()] }; });
  const vals = [];
  for (const mm of meses) {
    const fimRef = mm.fim > hoje ? hoje : mm.fim;
    const sql = tipo === "ativos"
      ? "SELECT COUNT(*) n FROM processos WHERE date(criado_em) <= ? AND (COALESCE(status,'ativo') = 'ativo' OR encerrado_em > ?)"
      : tipo === "cadastrados" ? "SELECT COUNT(*) n FROM processos WHERE date(criado_em) BETWEEN ? AND ?" : "SELECT COUNT(*) n FROM processos WHERE encerrado_em BETWEEN ? AND ?";
    const r = await db.prepare(sql).bind(...(tipo === "ativos" ? [fimRef, fimRef] : [mm.ini, fimRef])).first();
    vals.push(r?.n || 0);
  }
  const c3 = cartao("Processos do escritório", "Ativos, cadastrados ou encerrados nos últimos 3 meses, para acompanhar o histórico trimestral.",
    formFiltros(url, ["proc_tipo"], seletor("proc_tipo", [["ativos", "Processos ativos"], ["cadastrados", "Processos cadastrados"], ["encerrados", "Processos encerrados"]], tipo)) +
    `<div class="nums">${meses.map((mm, i) => {
      const ant = vals[i - 1];
      const pct = i > 0 && ant ? ((vals[i] - ant) / ant) * 100 : null;
      return `<div><div class="r" style="text-transform:capitalize">${mm.nome}</div><div class="v">${vals[i].toLocaleString("pt-BR")}</div>${pct === null ? "" : `<div class="var ${pct >= 0 ? "sobe" : "desce"}">${pct >= 0 ? "▲ +" : "▼ "}${pct.toFixed(1).replace(".", ",")}% <span class="meta">vs. mês anterior</span></div>`}</div>`;
    }).join("")}</div><p class="meta" style="margin-top:8px">Base: data de cadastro no sistema. Antes da importação do Astrea, os meses anteriores ficam subestimados.</p>`, "processos");

  // 4. Movimentação por responsável
  const rmP = num(g("rmov_p", 30), 365) || 30;
  const rdesde = somaDias(hoje, -rmP);
  const { results: rmov } = await db.prepare(
    `SELECT COALESCE(responsavel,'') r, SUM(CASE WHEN ultima_mov >= ? THEN 1 ELSE 0 END) com, SUM(CASE WHEN ultima_mov IS NULL OR ultima_mov < ? THEN 1 ELSE 0 END) sem
     FROM processos WHERE COALESCE(status,'ativo') = 'ativo' GROUP BY 1`).bind(rdesde, rdesde).all();
  const rmovM = Object.fromEntries(rmov.map((r) => [r.r, r]));
  const listaR = [...usuarios.map((u) => [u.email, u.nome]), ["", "Sem responsável"]];
  const dRmov = listaR.map(([e, n]) => ({ rotulo: n, segs: [{ nome: "Com movimentação", valor: rmovM[e]?.com || 0, cor: C.azul }, { nome: "Sem movimentação", valor: rmovM[e]?.sem || 0, cor: C.ocre }] }));
  const c4 = cartao("Movimentação dos processos por responsável", "Com e sem publicação no período, para repriorizar esforços entre os responsáveis.",
    formFiltros(url, ["rmov_p"], seletor("rmov_p", [[7, "Últimos 7 dias"], [30, "Últimos 30 dias"], [90, "Últimos 90 dias"]], rmP)) +
    barrasEmpilhadas(dRmov) + legenda([["Com movimentação", C.azul], ["Sem movimentação", C.ocre]]) +
    tabela(["Responsável", "Com", "Sem"], dRmov.map((d) => [d.rotulo, d.segs[0].valor, d.segs[1].valor])), "mov-resp");

  // 5. A concluir por responsável
  const cp = ["semana", "proxsemana", "mes", "30", "todas"].includes(g("conc_p")) ? g("conc_p") : "proxsemana";
  const dow = new Date(hoje + "T12:00:00Z").getUTCDay();
  const fimSemana = somaDias(hoje, 6 - dow);
  const limite = cp === "semana" ? fimSemana : cp === "proxsemana" ? somaDias(fimSemana, 7) : cp === "mes" ? iso(new Date(Date.UTC(a, m, 0))) : cp === "30" ? somaDias(hoje, 30) : "9999-12-31";
  const { results: conc } = await db.prepare(
    `SELECT COALESCE(responsavel,'') r, SUM(CASE WHEN prazo_interno < ? THEN 1 ELSE 0 END) atr, SUM(CASE WHEN prazo_interno = ? THEN 1 ELSE 0 END) hj,
       SUM(CASE WHEN prazo_interno > ? AND prazo_interno <= ? THEN 1 ELSE 0 END) prox
     FROM tarefas WHERE NOT ${SQL_FINAL} AND prazo_interno IS NOT NULL GROUP BY 1`).bind(hoje, hoje, hoje, limite).all();
  const concM = Object.fromEntries(conc.map((r) => [r.r, r]));
  const dConc = usuarios.map((u) => ({ rotulo: u.nome, segs: [
    { nome: "Atrasadas", valor: concM[u.email]?.atr || 0, cor: C.critico },
    { nome: "Vencem hoje", valor: concM[u.email]?.hj || 0, cor: C.atencao },
    { nome: "A vencer no período", valor: concM[u.email]?.prox || 0, cor: C.azul }] }));
  const c5 = cartao("Atividades a concluir por responsável", "Atrasadas, de hoje e a vencer no período, para reorganizar as demandas quando necessário.",
    formFiltros(url, ["conc_p"], seletor("conc_p", [["semana", "Esta semana"], ["proxsemana", "Até a próxima semana"], ["mes", "Este mês"], ["30", "Próximos 30 dias"], ["todas", "Todas as datas"]], cp)) +
    barrasEmpilhadas(dConc) + legenda([["Atrasadas", C.critico], ["Vencem hoje", C.atencao], ["A vencer no período", C.azul]]) +
    tabela(["Responsável", "Atrasadas", "Hoje", "A vencer"], dConc.map((d) => [d.rotulo, ...d.segs.map((s) => s.valor)])), "a-concluir");

  // 6. Distribuição de processos ativos
  const { results: dist } = await db.prepare("SELECT COALESCE(responsavel,'') r, COUNT(*) n FROM processos WHERE COALESCE(status,'ativo') = 'ativo' GROUP BY 1").all();
  const distM = Object.fromEntries(dist.map((r) => [r.r, r.n]));
  const dDist = listaR.map(([e, n]) => ({ rotulo: n, valor: distM[e] || 0 }));
  const c6 = cartao("Distribuição de processos ativos por responsável", "Quantidade hoje, para avaliar a necessidade de redistribuir a demanda.",
    barrasHorizontais(dDist) + tabela(["Responsável", "Processos ativos"], dDist.map((d) => [d.rotulo, d.valor])), "distribuicao");

  // 7. Concluídas por dia
  const fp = num(g("feitas_p", 30), 180) || 30;
  const fr = g("feitas_resp", "");
  const fq = QUADROS[g("feitas_q")] ? g("feitas_q") : "";
  const dias = diasEntre(somaDias(hoje, -(fp - 1)), hoje);
  let sqlF = `SELECT date(concluida_em, '-3 hours') d, COUNT(*) n FROM tarefas WHERE concluida_em IS NOT NULL AND date(concluida_em, '-3 hours') >= ?`;
  const pf = [dias[0]];
  if (fr) { sqlF += " AND responsavel = ?"; pf.push(fr); }
  if (fq) { sqlF += " AND quadro = ?"; pf.push(fq); }
  const { results: feitas } = await db.prepare(sqlF + " GROUP BY 1").bind(...pf).all();
  const fM = Object.fromEntries(feitas.map((r) => [r.d, r.n]));
  const serieF = dias.map((d) => fM[d] || 0);
  const totalF = serieF.reduce((s, v) => s + v, 0);
  const c7 = cartao("Atividades concluídas", "Concluídas por dia no período, para analisar a produtividade dos responsáveis.",
    formFiltros(url, ["feitas_p", "feitas_resp", "feitas_q"],
      seletor("feitas_p", [[7, "Últimos 7 dias"], [30, "Últimos 30 dias"], [90, "Últimos 90 dias"]], fp) +
      seletor("feitas_resp", [["", "Todos os responsáveis"], ...usuarios.map((u) => [u.email, u.nome])], fr) +
      seletor("feitas_q", [["", "Todas as atividades"], ...Object.keys(QUADROS).map((k) => [k, ROTULO_QUADRO[k] + "s"])], fq)) +
    `<div class="meta" style="margin-bottom:4px">${totalF} concluídas · média ${(totalF / dias.length).toFixed(1).replace(".", ",")} por dia${fr ? " · " + esc(nomes[fr] || fr) : ""}</div>` +
    linhas([{ nome: "Concluídas", cor: C.azul, valores: serieF }], dias) +
    tabela(["Dia", "Concluídas"], dias.map((d, i) => [formatarData(d), serieF[i]]).filter((l) => l[1])), "concluidas");

  // 8. Cadastrados e encerrados
  const cdp = num(g("cad_p", 30), 365) || 30;
  const diasC = diasEntre(somaDias(hoje, -(cdp - 1)), hoje);
  const { results: cad } = await db.prepare("SELECT date(criado_em, '-3 hours') d, COUNT(*) n FROM processos WHERE date(criado_em, '-3 hours') >= ? GROUP BY 1").bind(diasC[0]).all();
  const { results: enc } = await db.prepare("SELECT encerrado_em d, COUNT(*) n FROM processos WHERE encerrado_em >= ? GROUP BY 1").bind(diasC[0]).all();
  const cadM = Object.fromEntries(cad.map((r) => [r.d, r.n])), encM = Object.fromEntries(enc.map((r) => [r.d, r.n]));
  const sCad = diasC.map((d) => cadM[d] || 0), sEnc = diasC.map((d) => encM[d] || 0);
  const c8 = cartao("Processos cadastrados e encerrados", "Por dia no período, para analisar a sazonalidade das demandas.",
    formFiltros(url, ["cad_p"], seletor("cad_p", [[30, "Últimos 30 dias"], [90, "Últimos 90 dias"], [180, "Últimos 180 dias"]], cdp)) +
    linhas([{ nome: "Cadastrados", cor: C.azul, valores: sCad }, { nome: "Encerrados", cor: C.ocre, valores: sEnc, tracejado: true }], diasC, 1300) +
    legenda([["Cadastrados", C.azul], ["Encerrados", C.ocre, true]]) +
    tabela(["Dia", "Cadastrados", "Encerrados"], diasC.map((d, i) => [formatarData(d), sCad[i], sEnc[i]]).filter((l) => l[1] || l[2])), "cadastrados");

  // 9. Produtividade diária: concluídas no dia em que de fato foram concluídas, separando as atrasadas.
  const pp = num(g("prod_p", 14), 60) || 14;
  const diasP = diasEntre(somaDias(hoje, -(pp - 1)), hoje).reverse();
  const { results: prod } = await db.prepare(
    `SELECT responsavel r, date(concluida_em, '-3 hours') d, COUNT(*) n,
       SUM(CASE WHEN prazo_interno IS NOT NULL AND date(concluida_em, '-3 hours') > prazo_interno THEN 1 ELSE 0 END) atr
     FROM tarefas WHERE concluida_em IS NOT NULL AND date(concluida_em, '-3 hours') >= ? GROUP BY 1, 2`).bind(diasP.at(-1)).all();
  const pM = {};
  for (const x of prod) pM[`${x.r}|${x.d}`] = x;
  const detR = g("det_resp", ""), detD = /^\d{4}-\d{2}-\d{2}$/.test(g("det_dia", "")) ? g("det_dia") : "";
  const linkDet = (r, d) => { const q = new URLSearchParams(url.searchParams); q.set("det_resp", r); d ? q.set("det_dia", d) : q.delete("det_dia"); return `/indicadores?${q}#produtividade`; };
  const celula = (r, d) => {
    const x = pM[`${r}|${d}`];
    if (!x) return `<td style="color:var(--linha);text-align:center">·</td>`;
    return `<td style="text-align:center"><a href="${esc(linkDet(r, d))}" style="text-decoration:none;color:var(--tinta);font-weight:600">${x.n}</a>${x.atr ? `<div style="color:var(--alerta);font-size:11px">${x.atr} atras.</div>` : ""}</td>`;
  };
  const CAT = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17"];
  const escolhidos = url.searchParams.getAll("prod_u").filter((e) => usuarios.some((u) => u.email === e));
  const sel = escolhidos.length ? usuarios.filter((u) => escolhidos.includes(u.email)) : usuarios;
  const diasAsc = [...diasP].reverse();
  const series = sel.length <= 6
    ? sel.map((u, i) => ({ nome: u.nome, cor: CAT[usuarios.indexOf(u) % 6], valores: diasAsc.map((d) => pM[`${u.email}|${d}`]?.n || 0) }))
    : [{ nome: "Todos", cor: CAT[0], valores: diasAsc.map((d) => sel.reduce((s, u) => s + (pM[`${u.email}|${d}`]?.n || 0), 0)) }];
  const comparar = `<form method="get" style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin:0 0 10px">
      ${[...url.searchParams].filter(([k]) => !["prod_u", "det_resp", "det_dia"].includes(k)).map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join("")}
      <span class="meta">Comparar:</span>
      ${usuarios.map((u) => `<label style="display:flex;gap:4px;align-items:center;font-size:13px;flex-direction:row"><input type="checkbox" name="prod_u" value="${esc(u.email)}" ${escolhidos.includes(u.email) ? "checked" : ""}>${esc(u.nome)}</label>`).join("")}
      <button class="claro" style="padding:4px 10px">Aplicar</button>
      ${escolhidos.length ? `<a href="${esc((() => { const q = new URLSearchParams(url.searchParams); q.delete("prod_u"); return "/indicadores?" + q; })())}#produtividade">todos</a>` : '<span class="meta">(nenhum marcado = todos)</span>'}
    </form>`;
  const grafProd = linhas(series, diasAsc, 1300) + (series.length > 1 ? legenda(series.map((x) => [x.nome, x.cor])) : `<div class="meta">${sel.length > 6 ? "Soma de todos os colaboradores. Marque até 6 para comparar linha a linha." : esc(series[0]?.nome || "")}</div>`);
  const tabelaProd = `<div style="overflow-x:auto"><table class="prod"><tr><th style="text-align:left">Colaborador</th><th>Total</th><th>No prazo</th><th>Atrasadas</th><th>Média/dia útil</th>${diasP
      .map((d) => `<th>${d.slice(8, 10)}/${d.slice(5, 7)}<div class="meta" style="font-weight:400">${["dom", "seg", "ter", "qua", "qui", "sex", "sáb"][new Date(d + "T12:00:00Z").getUTCDay()]}</div></th>`).join("")}</tr>
    ${sel.map((u) => {
      const ls = diasP.map((d) => pM[`${u.email}|${d}`]).filter(Boolean);
      const tot = ls.reduce((s, x) => s + x.n, 0), at = ls.reduce((s, x) => s + x.atr, 0);
      const uteis = diasP.filter((d) => ![0, 6].includes(new Date(d + "T12:00:00Z").getUTCDay())).length || 1;
      return `<tr><td style="text-align:left;white-space:nowrap"><a href="${esc(linkDet(u.email, ""))}">${esc(u.nome)}</a></td><td style="text-align:center;font-weight:600">${tot}</td>
        <td style="text-align:center">${tot - at}</td><td style="text-align:center;${at ? "color:var(--alerta);font-weight:600" : ""}">${at}</td>
        <td style="text-align:center">${(tot / uteis).toFixed(1).replace(".", ",")}</td>${diasP.map((d) => celula(u.email, d)).join("")}</tr>`;
    }).join("")}</table></div>`;
  let detalhe = "";
  if (detR) {
    let sqlD = `SELECT id, quadro, peca, titulo, processo, prazo_interno, prazo_legal, date(concluida_em, '-3 hours') dc, time(concluida_em, '-3 hours') hc
      FROM tarefas WHERE responsavel = ? AND concluida_em IS NOT NULL`;
    const pd = [detR];
    if (detD) { sqlD += " AND date(concluida_em, '-3 hours') = ?"; pd.push(detD); } else { sqlD += " AND date(concluida_em, '-3 hours') >= ?"; pd.push(diasP.at(-1)); }
    const { results: itens } = await db.prepare(sqlD + " ORDER BY concluida_em DESC LIMIT 300").bind(...pd).all();
    const atraso = (t) => (t.prazo_interno && t.dc > t.prazo_interno ? Math.round((new Date(t.dc) - new Date(t.prazo_interno)) / 86400000) : 0);
    detalhe = `<div style="margin-top:14px;border-top:2px solid var(--ocre);padding-top:10px">
      <strong>${esc(nomes[detR] || detR)}</strong> · ${detD ? `concluídas em ${formatarData(detD)}` : `concluídas nos últimos ${pp} dias`} · ${itens.length} itens,
      <span style="color:var(--alerta)">${itens.filter(atraso).length} concluídas depois da data</span>
      <a href="${esc((() => { const q = new URLSearchParams(url.searchParams); q.delete("det_resp"); q.delete("det_dia"); return "/indicadores?" + q; })())}#produtividade" style="margin-left:8px">fechar</a>
      <table class="prod" style="margin-top:8px"><tr><th style="text-align:left">Concluída em</th><th style="text-align:left">Tipo</th><th style="text-align:left">Atividade</th><th style="text-align:left">Processo</th><th>Data prevista</th><th>Prazo legal</th><th>Situação</th></tr>
      ${itens.map((t) => { const a = atraso(t); const fatal = t.prazo_legal && t.dc > t.prazo_legal;
        return `<tr><td style="text-align:left">${formatarData(t.dc)} ${esc(String(t.hc || "").slice(0, 5))}</td><td style="text-align:left">${esc(ROTULO_QUADRO[t.quadro] || t.quadro)}</td>
          <td style="text-align:left"><a href="/tarefas/${t.id}">${esc(t.peca || t.titulo)}</a></td><td style="text-align:left">${esc(t.processo || "")}</td>
          <td>${esc(formatarData(t.prazo_interno)) || "—"}</td><td>${esc(formatarData(t.prazo_legal)) || "—"}</td>
          <td style="${a ? "color:var(--alerta);font-weight:600" : "color:#2E7D4F"}">${a ? `${a} ${a === 1 ? "dia" : "dias"} de atraso${fatal ? " · após o fatal" : ""}` : "no prazo"}</td></tr>`; }).join("") || '<tr><td colspan="7">Nada concluído.</td></tr>'}
      </table></div>`;
  }
  const c9 = cartao("Conclusões por dia (protocolos e tarefas)", "Atividades concluídas no dia em que foram de fato concluídas, contadas para o responsável. Em vermelho, as concluídas depois da data prevista. Clique no número para ver o detalhe.",
    formFiltros(url, ["prod_p", "det_resp", "det_dia"], seletor("prod_p", [[7, "Últimos 7 dias"], [14, "Últimos 14 dias"], [30, "Últimos 30 dias"]], pp)) + comparar + grafProd + tabelaProd + detalhe, "produtividade");

  // 10. Entregas para revisão: produção de quem elabora a peça (o protocolo é feito por outra pessoa).
  const ep = num(g("ent_p", 14), 60) || 14;
  const diasE = diasEntre(somaDias(hoje, -(ep - 1)), hoje).reverse();
  const { results: evE } = await db.prepare(
    `SELECT e.tarefa_id, e.acao, e.de, e.para, e.usuario, e.em, date(e.em, '-3 hours') d, t.responsavel, t.prazo_interno, t.peca, t.titulo, t.processo, t.id
     FROM eventos e JOIN tarefas t ON t.id = e.tarefa_id
     WHERE t.quadro = 'prazos' AND ((e.acao = 'moveu' AND e.para = 'Revisão') OR (e.de = 'Revisão' AND e.para IN ('A fazer','Em andamento')))
     ORDER BY e.tarefa_id, e.id`).all();
  const entregas = [];
  const contador = {};
  for (const e of evE) {
    if (e.para === "Revisão") {
      contador[e.tarefa_id] = (contador[e.tarefa_id] || 0) + 1;
      entregas.push({ ...e, tipo: "entrega", n: contador[e.tarefa_id], atrasada: e.prazo_interno && e.d > e.prazo_interno });
    } else entregas.push({ ...e, tipo: "devolucao" });
  }
  const noPeriodo = entregas.filter((e) => e.d >= diasE.at(-1));
  const quem = (e) => e.responsavel || e.usuario;
  const porU = {};
  for (const e of noPeriodo) {
    const u = (porU[quem(e)] ||= { prim: 0, re: 0, dev: 0, atr: 0, dia: {} });
    if (e.tipo === "entrega") { e.n === 1 ? u.prim++ : u.re++; if (e.atrasada && e.n === 1) u.atr++; u.dia[e.d] = (u.dia[e.d] || 0) + 1; }
    else u.dev++;
  }
  // Aprovadas de primeira: tarefas com 1ª entrega no período que nunca foram devolvidas.
  const devolvidas = new Set(entregas.filter((e) => e.tipo === "devolucao").map((e) => e.tarefa_id));
  const primeiras = noPeriodo.filter((e) => e.tipo === "entrega" && e.n === 1);
  const semCorrecao = {};
  for (const e of primeiras) { const k = quem(e); semCorrecao[k] = semCorrecao[k] || { t: 0, ok: 0 }; semCorrecao[k].t++; if (!devolvidas.has(e.tarefa_id)) semCorrecao[k].ok++; }
  const linkE = (r, d) => { const q = new URLSearchParams(url.searchParams); q.set("ent_resp", r); d ? q.set("ent_dia", d) : q.delete("ent_dia"); return `/indicadores?${q}#entregas`; };
  const tabelaE = `<div style="overflow-x:auto"><table class="prod"><tr><th style="text-align:left">Colaborador</th><th>1ª entrega</th><th>Reentregas (após correção)</th><th>Devolvidas para correção</th><th>Aprovadas sem correção</th><th>1ª entrega atrasada</th>${diasE
      .map((d) => `<th>${d.slice(8, 10)}/${d.slice(5, 7)}<div class="meta" style="font-weight:400">${["dom", "seg", "ter", "qua", "qui", "sex", "sáb"][new Date(d + "T12:00:00Z").getUTCDay()]}</div></th>`).join("")}</tr>
    ${usuarios.map((u) => { const x = porU[u.email] || { prim: 0, re: 0, dev: 0, atr: 0, dia: {} }; const sc = semCorrecao[u.email];
      return `<tr><td style="text-align:left;white-space:nowrap"><a href="${esc(linkE(u.email, ""))}">${esc(u.nome)}</a></td><td style="text-align:center;font-weight:600">${x.prim}</td><td style="text-align:center">${x.re}</td>
        <td style="text-align:center;${x.dev ? "color:var(--alerta);font-weight:600" : ""}">${x.dev}</td><td style="text-align:center">${sc ? `${sc.ok} de ${sc.t} (${Math.round((sc.ok / sc.t) * 100)}%)` : "—"}</td>
        <td style="text-align:center;${x.atr ? "color:var(--alerta);font-weight:600" : ""}">${x.atr}</td>
        ${diasE.map((d) => x.dia[d] ? `<td style="text-align:center"><a href="${esc(linkE(u.email, d))}" style="text-decoration:none;color:var(--tinta);font-weight:600">${x.dia[d]}</a></td>` : '<td style="color:var(--linha);text-align:center">·</td>').join("")}</tr>`;
    }).join("")}</table></div>`;
  const eR = g("ent_resp", ""), eD = /^\d{4}-\d{2}-\d{2}$/.test(g("ent_dia", "")) ? g("ent_dia") : "";
  let detalheE = "";
  if (eR) {
    const itens = noPeriodo.filter((e) => quem(e) === eR && (!eD || e.d === eD)).reverse();
    detalheE = `<div style="margin-top:14px;border-top:2px solid var(--ocre);padding-top:10px"><strong>${esc(nomes[eR] || eR)}</strong> · ${eD ? formatarData(eD) : `últimos ${ep} dias`} · ${itens.length} movimentos
      <a href="${esc((() => { const q = new URLSearchParams(url.searchParams); q.delete("ent_resp"); q.delete("ent_dia"); return "/indicadores?" + q; })())}#entregas" style="margin-left:8px">fechar</a>
      <table class="prod" style="margin-top:8px"><tr><th style="text-align:left">Quando</th><th style="text-align:left">Movimento</th><th style="text-align:left">Peça</th><th style="text-align:left">Processo</th><th>Protocolar até</th><th>Situação</th></tr>
      ${itens.map((e) => `<tr><td style="text-align:left">${formatarData(e.d)} ${esc(String(e.em || "").slice(11, 16))} UTC</td>
        <td style="text-align:left">${e.tipo === "devolucao" ? '<span style="color:var(--alerta)">Devolvida para correção</span>' : e.n === 1 ? "1ª entrega para revisão" : `Reentrega nº ${e.n - 1} (após correção)`}</td>
        <td style="text-align:left"><a href="/tarefas/${e.id}">${esc(e.peca || e.titulo)}</a></td><td style="text-align:left">${esc(e.processo || "")}</td><td>${esc(formatarData(e.prazo_interno)) || "—"}</td>
        <td>${e.tipo === "entrega" ? (e.atrasada ? '<span style="color:var(--alerta);font-weight:600">entregue após a data</span>' : '<span style="color:#2E7D4F">no prazo</span>') : ""}</td></tr>`).join("") || '<tr><td colspan="6">Nada no período.</td></tr>'}
      </table></div>`;
  }
  const c10 = cartao("Entregas para revisão (prazos)", "Produção de quem elabora a peça: conta quando o prazo vai para Revisão. Reentregas são as peças enviadas de novo depois de devolvidas para correção.",
    formFiltros(url, ["ent_p", "ent_resp", "ent_dia"], seletor("ent_p", [[7, "Últimos 7 dias"], [14, "Últimos 14 dias"], [30, "Últimos 30 dias"]], ep)) + tabelaE + detalheE, "entregas");

  const cUso = await cartaoUso(env, url, usuarios, hoje);
  return `${c10}<div style="height:18px"></div>${c9}<div style="height:18px"></div>${cUso}<div style="height:18px"></div><div class="ind-grade">${c1}${c2}</div><div style="height:18px"></div>${c3}<div style="height:18px"></div>
    <div class="ind-grade">${c5}${c6}</div><div style="height:18px"></div><div class="ind-grade">${c4}${c7}</div><div style="height:18px"></div>${c8}`;
}

// ---------------- Tempo de uso do sistema ----------------
async function cartaoUso(env, url, usuarios, hoje, soEmail = null) {
  const per = Math.max(1, Math.min(90, Number(url.searchParams.get("uso_p")) || 7));
  const ini = somaDias(hoje, -(per - 1));
  const { results } = await env.DB.prepare(`SELECT email, dia, hora, minutos FROM uso WHERE dia >= ?${soEmail ? " AND email = ?" : ""}`).bind(...(soEmail ? [ini, soEmail] : [ini])).all();
  const lista = soEmail ? usuarios.filter((u) => u.email === soEmail) : usuarios;
  const H = Array.from({ length: 18 }, (_, i) => i + 6); // 6h às 23h
  const dados = lista.map((u) => {
    const meus = results.filter((r) => r.email === u.email);
    const total = meus.reduce((s, r) => s + r.minutos, 0);
    const dias = new Set(meus.map((r) => r.dia));
    const porHora = Object.fromEntries(H.map((h) => [h, meus.filter((r) => r.hora === h).reduce((s, r) => s + r.minutos, 0)]));
    const porDia = {};
    for (const r of meus) (porDia[r.dia] ||= []).push(r.hora);
    const ini = Object.values(porDia).map((hs) => Math.min(...hs)), fim = Object.values(porDia).map((hs) => Math.max(...hs));
    const media = (a) => (a.length ? Math.round(a.reduce((s, x) => s + x, 0) / a.length) : null);
    const pico = Object.entries(porHora).sort((a, b) => b[1] - a[1])[0];
    return { u, total, dias: dias.size, porHora, inicio: media(ini), fim: media(fim), pico: pico && pico[1] ? Number(pico[0]) : null };
  });
  const maxH = Math.max(1, ...dados.flatMap((d) => Object.values(d.porHora)));
  const hm = (m) => (m ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}` : "0h00");
  const cor = (m) => (m ? `rgba(31,127,184,${0.15 + 0.85 * (m / maxH)})` : "#F4F1EA");
  const tabela = `<div style="overflow-x:auto"><table class="prod"><tr><th style="text-align:left">Colaborador</th><th>Tempo no período</th><th>Dias com uso</th><th>Média por dia</th><th>Início típico</th><th>Fim típico</th><th>Hora de pico</th>
      ${H.map((h) => `<th style="padding:4px 2px;font-size:11px">${h}h</th>`).join("")}</tr>
    ${dados.map((d) => `<tr><td style="text-align:left;white-space:nowrap">${esc(d.u.nome)}</td><td style="text-align:center;font-weight:600">${hm(d.total)}</td><td style="text-align:center">${d.dias}</td>
      <td style="text-align:center">${hm(d.dias ? Math.round(d.total / d.dias) : 0)}</td><td style="text-align:center">${d.inicio !== null ? d.inicio + "h" : "—"}</td><td style="text-align:center">${d.fim !== null ? d.fim + 1 + "h" : "—"}</td>
      <td style="text-align:center">${d.pico !== null ? d.pico + "h–" + (d.pico + 1) + "h" : "—"}</td>
      ${H.map((h) => `<td title="${esc(d.u.nome)} · ${h}h–${h + 1}h: ${hm(d.porHora[h])} no período" style="background:${cor(d.porHora[h])};padding:0;min-width:22px;border:1px solid #fff"></td>`).join("")}</tr>`).join("")}
  </table></div>`;
  return cartao(soEmail ? "Meu tempo de uso do sistema" : "Tempo de uso do sistema por colaborador",
    "Minutos com o sistema aberto e em uso (aba visível e com interação nos últimos 2 minutos). Mede presença no sistema, não produtividade. A cor mostra em quais horários cada pessoa mais usa.",
    formFiltros(url, ["uso_p"], seletor("uso_p", [[1, "Hoje"], [7, "Últimos 7 dias"], [30, "Últimos 30 dias"], [90, "Últimos 90 dias"]], per)) + tabela, "uso");
}

// ---------------- Gestão estratégica ----------------
const PLATAFORMAS = [["Facebook / Instagram / WhatsApp", /facebook|instagram|whatsapp|meta platforms/i], ["Google / YouTube", /google|youtube/i], ["Microsoft", /microsoft|linkedin/i],
  ["TikTok", /tik\s?tok|bytedance/i], ["X / Twitter", /twitter|x corp|x brasil/i], ["Kwai", /kwai|joyo/i]];

async function estrategica(env, url, hoje) {
  const db = env.DB;
  const { results: procs } = await db.prepare("SELECT polo_ativo, polo_passivo, etiquetas FROM processos WHERE COALESCE(status,'ativo') = 'ativo'").all();
  const porPlat = {}, porEtq = {};
  for (const p of procs) {
    const txt = `${p.polo_ativo || ""} ${p.polo_passivo || ""}`;
    const pl = (PLATAFORMAS.find(([, re]) => re.test(txt)) || [txt.trim() ? "Outras partes" : "Partes não identificadas"])[0];
    porPlat[pl] = (porPlat[pl] || 0) + 1;
    for (const e of JSON.parse(p.etiquetas || "[]")) porEtq[e] = (porEtq[e] || 0) + 1;
  }
  const dPlat = Object.entries(porPlat).sort((a, b) => b[1] - a[1]).map(([rotulo, valor]) => ({ rotulo, valor }));
  const dEtq = Object.entries(porEtq).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([rotulo, valor]) => ({ rotulo, valor }));

  const pp = num(url.searchParams.get("pub_p") || 30, 180) || 30;
  const dias = diasEntre(somaDias(hoje, -(pp - 1)), hoje);
  const { results: pubs } = await db.prepare("SELECT data_disponibilizacao d, COUNT(*) n FROM publicacoes WHERE data_disponibilizacao >= ? GROUP BY 1").bind(dias[0]).all();
  const pM = Object.fromEntries(pubs.map((r) => [r.d, r.n]));
  const sPub = dias.map((d) => pM[d] || 0);
  const uteis = dias.filter((d) => ![0, 6].includes(new Date(d + "T12:00:00Z").getUTCDay())).length || 1;

  // Pontualidade dos prazos protocolados: no dia de protocolo, depois dele mas antes do fatal, ou após o fatal.
  const pon = await db.prepare(
    `SELECT SUM(CASE WHEN date(concluida_em, '-3 hours') <= prazo_interno THEN 1 ELSE 0 END) ok,
       SUM(CASE WHEN date(concluida_em, '-3 hours') > prazo_interno AND (prazo_legal IS NULL OR date(concluida_em, '-3 hours') <= prazo_legal) THEN 1 ELSE 0 END) tarde,
       SUM(CASE WHEN prazo_legal IS NOT NULL AND date(concluida_em, '-3 hours') > prazo_legal THEN 1 ELSE 0 END) fora, COUNT(*) n
     FROM tarefas WHERE quadro = 'prazos' AND coluna = 'Protocolado' AND concluida_em IS NOT NULL AND date(concluida_em, '-3 hours') >= ?`).bind(somaDias(hoje, -90)).first();
  const pct = (v) => (pon?.n ? `${Math.round(((v || 0) / pon.n) * 100)}%` : "—");

  const c1 = cartao("Processos ativos por parte contrária", "Plataformas identificadas no polo passivo ou ativo dos processos ativos.",
    barrasHorizontais(dPlat) + tabela(["Parte contrária", "Processos"], dPlat.map((d) => [d.rotulo, d.valor])), "plataformas");
  const c2 = cartao("Processos ativos por etiqueta", "As 12 etiquetas mais usadas nos processos ativos.",
    (dEtq.length ? barrasHorizontais(dEtq, C.ocre) : '<p class="vazio">Nenhuma etiqueta aplicada ainda.</p>') + tabela(["Etiqueta", "Processos"], dEtq.map((d) => [d.rotulo, d.valor])), "etiquetas");
  const c3 = cartao("Publicações recebidas", "Volume diário capturado no DJEN, para dimensionar a equipe de leitura.",
    formFiltros(url, ["pub_p"], seletor("pub_p", [[30, "Últimos 30 dias"], [90, "Últimos 90 dias"], [180, "Últimos 180 dias"]], pp)) +
    `<div class="meta" style="margin-bottom:4px">${sPub.reduce((s, v) => s + v, 0)} publicações · média ${(sPub.reduce((s, v) => s + v, 0) / uteis).toFixed(1).replace(".", ",")} por dia útil</div>` +
    linhas([{ nome: "Publicações", cor: C.azul, valores: sPub }], dias) + tabela(["Dia", "Publicações"], dias.map((d, i) => [formatarData(d), sPub[i]]).filter((l) => l[1])), "publicacoes");
  const c4 = cartao("Pontualidade dos protocolos (90 dias)", "Regra do escritório: protocolar até o dia útil anterior ao prazo legal.",
    `<div class="nums"><div><div class="r">Protocolados</div><div class="v">${pon?.n || 0}</div></div>
      <div><div class="r">Até a data de protocolo</div><div class="v">${pon?.ok || 0} <span class="meta">${pct(pon?.ok)}</span></div></div>
      <div><div class="r">Depois da data, antes do fatal</div><div class="v" style="color:${(pon?.tarde || 0) ? "#9A6A00" : "inherit"}">${pon?.tarde || 0} <span class="meta">${pct(pon?.tarde)}</span></div></div>
      <div><div class="r">Após o prazo legal</div><div class="v ${(pon?.fora || 0) ? "verm" : ""}">${pon?.fora || 0} <span class="meta">${pct(pon?.fora)}</span></div></div></div>
      <p class="meta" style="margin-top:8px">Considera a data em que o cartão foi movido para Protocolado.</p>`, "pontualidade");
  return `<div class="ind-grade">${c1}${c2}</div><div style="height:18px"></div><div class="ind-grade">${c3}${c4}</div>`;
}

// ---------------- Indicadores pessoais ----------------
async function pessoais(env, url, usuario, usuarios, hoje, admin) {
  const db = env.DB;
  const quem = admin && url.searchParams.get("pessoa") ? url.searchParams.get("pessoa") : usuario.email;
  const nome = (usuarios.find((u) => u.email === quem) || usuario).nome;
  const r = await db.prepare(
    `SELECT SUM(CASE WHEN NOT ${SQL_FINAL} AND prazo_interno < ? THEN 1 ELSE 0 END) atr,
       SUM(CASE WHEN NOT ${SQL_FINAL} AND prazo_interno = ? THEN 1 ELSE 0 END) hj,
       SUM(CASE WHEN NOT ${SQL_FINAL} AND prazo_interno > ? AND prazo_interno <= ? THEN 1 ELSE 0 END) sem,
       SUM(CASE WHEN concluida_em IS NOT NULL AND date(concluida_em, '-3 hours') >= ? THEN 1 ELSE 0 END) feitas,
       SUM(CASE WHEN concluida_em IS NOT NULL AND date(concluida_em, '-3 hours') >= ? AND prazo_interno IS NOT NULL AND date(concluida_em, '-3 hours') <= prazo_interno THEN 1 ELSE 0 END) noprazo,
       SUM(CASE WHEN quadro = 'prazos' AND coluna = 'Revisão' THEN 1 ELSE 0 END) revisao
     FROM tarefas WHERE responsavel = ?`).bind(hoje, hoje, hoje, somaDias(hoje, 7), somaDias(hoje, -29), somaDias(hoje, -29), quem).first();
  const dias = diasEntre(somaDias(hoje, -29), hoje);
  const { results: f } = await db.prepare("SELECT date(concluida_em, '-3 hours') d, COUNT(*) n FROM tarefas WHERE responsavel = ? AND concluida_em IS NOT NULL AND date(concluida_em, '-3 hours') >= ? GROUP BY 1").bind(quem, dias[0]).all();
  const fM = Object.fromEntries(f.map((x) => [x.d, x.n]));
  const serie = dias.map((d) => fM[d] || 0);
  const { results: tipos } = await db.prepare("SELECT quadro, COUNT(*) n FROM tarefas WHERE responsavel = ? AND concluida_em IS NOT NULL AND date(concluida_em, '-3 hours') >= ? GROUP BY quadro").bind(quem, dias[0]).all();
  const escolha = admin ? `<form method="get" class="linha" style="margin:0 0 14px"><input type="hidden" name="aba" value="pessoais">${seletor("pessoa", usuarios.map((u) => [u.email, u.nome]), quem)}</form>` : "";
  return `${escolha}<div class="ind-grade">
    ${cartao(`Situação de ${nome}`, "Hoje", `<div class="nums">
      <div><div class="r">Atrasadas</div><div class="v ${r?.atr ? "verm" : ""}">${r?.atr || 0}</div></div>
      <div><div class="r">Vencem hoje</div><div class="v">${r?.hj || 0}</div></div>
      <div><div class="r">Próximos 7 dias</div><div class="v">${r?.sem || 0}</div></div>
      <div><div class="r">Prazos em revisão</div><div class="v">${r?.revisao || 0}</div></div></div>`, "situacao")}
    ${cartao("Produção nos últimos 30 dias", "Atividades concluídas e pontualidade", `<div class="nums">
      <div><div class="r">Concluídas</div><div class="v">${r?.feitas || 0}</div></div>
      <div><div class="r">Concluídas até a data</div><div class="v">${r?.feitas ? Math.round(((r.noprazo || 0) / r.feitas) * 100) + "%" : "—"}</div></div>
      ${tipos.map((t) => `<div><div class="r">${ROTULO_QUADRO[t.quadro] || t.quadro}s</div><div class="v">${t.n}</div></div>`).join("")}</div>`, "producao")}
    </div><div style="height:18px"></div>
    <div style="height:18px"></div>${await cartaoUso(env, url, usuarios, hoje, quem)}<div style="height:18px"></div>
    ${cartao("Concluídas por dia", "Últimos 30 dias", linhas([{ nome: "Concluídas", cor: C.azul, valores: serie }], dias) + tabela(["Dia", "Concluídas"], dias.map((d, i) => [formatarData(d), serie[i]]).filter((l) => l[1])), "por-dia")}`;
}

export async function telaIndicadores(env, url, usuario, usuarios, hoje) {
  const gestor = ["admin", "advogado"].includes(usuario.papel);
  const aba = gestor && ["geral", "estrategica", "jurimetria", "pessoais"].includes(url.searchParams.get("aba")) ? url.searchParams.get("aba") : gestor ? "geral" : "pessoais";
  const ativos = usuarios.filter((u) => u.papel !== "leitura");
  const conteudo = aba === "geral" ? await visaoGeral(env, url, ativos, hoje)
    : aba === "estrategica" ? await estrategica(env, url, hoje)
    : aba === "jurimetria" ? await telaJurimetria(env, url, usuario.papel === "admin")
    : await pessoais(env, url, usuario, ativos, hoje, gestor);
  const hora = new Date().toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
  const abas = gestor ? `<div class="abas-ind">
      <a href="/indicadores?aba=geral" class="${aba === "geral" ? "ativo" : ""}">Visão geral</a>
      <a href="/indicadores?aba=estrategica" class="${aba === "estrategica" ? "ativo" : ""}">Gestão estratégica</a>
      <a href="/indicadores?aba=jurimetria" class="${aba === "jurimetria" ? "ativo" : ""}">Jurimetria da carteira</a>
      <a href="/indicadores?aba=pessoais" class="${aba === "pessoais" ? "ativo" : ""}">Indicadores pessoais</a>
      <a href="${esc(url.pathname + url.search)}" style="margin-left:auto" title="Recalcular">↻ Atualizado às ${hora}</a></div>` : "";
  return `<style>${CSS}</style>${abas}${conteudo}`;
}
