// Agenda: prazos, tarefas, audiências e eventos, com filtros, inclusão rápida e relatório.
import { esc } from "./ui.js";
import { QUADROS, ROTULO_QUADRO, formatarData } from "./pop.js";
import { listarEtiquetas } from "./processos.js";

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const COR = { prazos: "var(--azul)", iniciais: "var(--ocre)", audiencias: "var(--roxo)", eventos: "var(--cinza)", tarefas: "#3B8D5A" };
const STATUS = { aconcluir: "A concluir", concluidas: "Concluídas", atrasadas: "Atrasadas", todas: "Todas" };
const LIMITE_DIA = 4;

export const CSS_AGENDA = `
.barra{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px}
.barra select,.barra input{padding:7px 10px;border:1px solid var(--linha);border-radius:6px;background:#fff;font:inherit;font-size:13px;text-transform:uppercase;letter-spacing:.03em;color:var(--azul)}
.barra input[type=search]{text-transform:none;letter-spacing:0;min-width:200px}
.barra .dir{margin-left:auto;display:flex;gap:6px}
.barra .ico{padding:7px 11px;border:1px solid var(--linha);border-radius:6px;background:#fff;text-decoration:none;color:var(--azul);font-size:14px;cursor:pointer}
.barra .mais-novo{background:var(--azul);color:#fff;border-color:var(--azul);font-size:16px;font-weight:500}
.navmes{display:flex;align-items:center;gap:10px;margin-bottom:10px}
.navmes strong{font-size:18px;text-transform:capitalize;margin-right:auto}
.cal{display:grid;grid-template-columns:repeat(7,1fr);gap:6px}
.cal .dsem{font-size:12px;color:var(--cinza);text-transform:uppercase;text-align:center;padding:4px}
.cal .dia{background:#fff;border:1px solid var(--linha);border-radius:8px;min-height:110px;padding:6px;font-size:12px;position:relative}
.cal .dia.fora{opacity:.45}
.cal .dia.hoje{border:2px solid var(--ocre)}
.cal .dia.feriado{background:#F7F3EA}
.cal .n{font-weight:500;font-size:13px;margin-bottom:4px;display:flex;justify-content:space-between;align-items:center}
.cal .n a{text-decoration:none;color:inherit}
.cal .add{visibility:hidden;border:0;background:var(--fundo);border-radius:4px;cursor:pointer;color:var(--azul);padding:0 6px;font-size:14px}
.cal .dia:hover .add{visibility:visible}
.cal .ev{display:block;color:#fff;border-radius:4px;padding:2px 5px;margin-bottom:3px;text-decoration:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cal .ev.atrasada{outline:2px solid var(--alerta)}
.cal .ev.feita{opacity:.5;text-decoration:line-through}
.cal .vermais{font-size:12px;color:var(--azul)}
.legenda{display:flex;gap:14px;font-size:13px;margin-bottom:12px;flex-wrap:wrap}
.legenda span::before{content:"";display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:5px;background:var(--c)}
dialog.novo{border:0;border-radius:12px;padding:20px 22px;width:min(640px,94vw);box-shadow:0 20px 60px rgba(8,51,67,.35)}
dialog.novo h2{margin:0 0 12px}
@media (max-width:900px){.cal{grid-template-columns:1fr}.cal .dsem{display:none}.barra .dir{margin-left:0}}
`;

const iso = (d) => d.toISOString().slice(0, 10);

function lerFiltros(url, usuario, admin, hoje) {
  const g = (k) => url.searchParams.get(k) || "";
  return {
    resp: admin ? g("responsavel") : usuario.email,
    status: STATUS[g("status")] ? g("status") : "aconcluir",
    quadro: QUADROS[g("quadro")] ? g("quadro") : "",
    etiqueta: g("etiqueta"),
    q: g("q").trim().slice(0, 80),
    hoje,
  };
}

function qsFiltros(f, admin) {
  const p = new URLSearchParams();
  if (admin && f.resp) p.set("responsavel", f.resp);
  if (f.status !== "aconcluir") p.set("status", f.status);
  if (f.quadro) p.set("quadro", f.quadro);
  if (f.etiqueta) p.set("etiqueta", f.etiqueta);
  if (f.q) p.set("q", f.q);
  return p;
}

const SQL_FINAL = "(" + Object.entries(QUADROS).map(([k, q]) => `(t.quadro = '${k}' AND t.coluna = '${q.colunas.at(-1)}')`).join(" OR ") + ")";

async function buscarItens(env, f, inicio, fim) {
  let sql = "SELECT t.* FROM tarefas t WHERE t.prazo_interno IS NOT NULL";
  const p = [];
  if (f.status === "atrasadas") {
    sql += ` AND NOT ${SQL_FINAL} AND t.prazo_interno < ? AND t.prazo_interno <= ?`;
    p.push(f.hoje, fim);
  } else {
    sql += " AND t.prazo_interno BETWEEN ? AND ?";
    p.push(inicio, fim);
    if (f.status === "aconcluir") sql += ` AND NOT ${SQL_FINAL}`;
    if (f.status === "concluidas") sql += ` AND ${SQL_FINAL}`;
  }
  if (f.resp) { sql += " AND t.responsavel = ?"; p.push(f.resp); }
  if (f.quadro) { sql += " AND t.quadro = ?"; p.push(f.quadro); }
  if (f.etiqueta) {
    const padrao = `%${JSON.stringify(f.etiqueta)}%`;
    sql += ` AND (t.etiquetas LIKE ? OR EXISTS (SELECT 1 FROM processos pr WHERE pr.numero = replace(replace(replace(t.processo,'-',''),'.',''),' ','') AND pr.etiquetas LIKE ?))`;
    p.push(padrao, padrao);
  }
  if (f.q) {
    const termo = `%${f.q}%`;
    sql += " AND (t.titulo LIKE ? OR t.peca LIKE ? OR t.processo LIKE ? OR t.observacoes LIKE ? OR replace(replace(t.processo,'-',''),'.','') LIKE ?)";
    p.push(termo, termo, termo, termo, `%${f.q.replace(/\D/g, "") || "~"}%`);
  }
  const { results } = await env.DB.prepare(sql + " ORDER BY t.prazo_interno, t.hora IS NULL, t.hora, t.quadro, t.id").bind(...p).all();
  return results;
}

const ehFinal = (t) => QUADROS[t.quadro] && t.coluna === QUADROS[t.quadro].colunas.at(-1);

export async function telaAgenda(env, usuario, url, usuarios, hoje, admin, editor) {
  const f = lerFiltros(url, usuario, admin, hoje);
  const nomes = Object.fromEntries(usuarios.map((u) => [u.email, u.nome]));
  const vista = ["semana", "dia"].includes(url.searchParams.get("vista")) ? url.searchParams.get("vista") : "mes";
  const diaRef = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get("dia") || "") ? url.searchParams.get("dia")
    : /^\d{4}-\d{2}$/.test(url.searchParams.get("mes") || "") ? url.searchParams.get("mes") + "-01" : hoje;
  const [ano, mes] = diaRef.split("-").map(Number);

  let gradeInicio, gradeFim;
  if (vista === "mes") {
    const inicio = new Date(Date.UTC(ano, mes - 1, 1));
    gradeInicio = new Date(inicio);
    gradeInicio.setUTCDate(1 - inicio.getUTCDay());
    const fimMes = new Date(Date.UTC(ano, mes, 0));
    gradeFim = new Date(fimMes);
    gradeFim.setUTCDate(fimMes.getUTCDate() + (6 - fimMes.getUTCDay()));
  } else if (vista === "semana") {
    gradeInicio = new Date(diaRef + "T00:00:00Z");
    gradeInicio.setUTCDate(gradeInicio.getUTCDate() - gradeInicio.getUTCDay());
    gradeFim = new Date(gradeInicio);
    gradeFim.setUTCDate(gradeFim.getUTCDate() + 6);
  } else {
    gradeInicio = new Date(diaRef + "T00:00:00Z");
    gradeFim = new Date(gradeInicio);
  }
  const ini = iso(gradeInicio), fim = iso(gradeFim);

  const itens = await buscarItens(env, f, ini, fim);
  const { results: fer } = await env.DB.prepare("SELECT * FROM feriados WHERE data BETWEEN ? AND ?").bind(ini, fim).all();
  const feriados = Object.fromEntries(fer.map((x) => [x.data, x.descricao]));
  const etiquetas = await listarEtiquetas(env.DB);

  // Atrasadas fora da grade aparecem no dia de hoje, para não sumirem da tela.
  const porDia = {};
  for (const t of itens) {
    const dia = t.prazo_interno < ini && f.status === "atrasadas" ? (hoje >= ini && hoje <= fim ? hoje : ini) : t.prazo_interno;
    (porDia[dia] ||= []).push(t);
  }

  const filtrosQs = qsFiltros(f, admin);
  const link = (extra) => {
    const p = new URLSearchParams(filtrosQs);
    for (const [k, v] of Object.entries(extra)) p.set(k, v);
    return "/agenda?" + p.toString();
  };

  let celulas = vista === "dia" ? "" : ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"].map((d) => `<div class="dsem">${d}</div>`).join("");
  for (let d = new Date(gradeInicio); d <= gradeFim; d.setUTCDate(d.getUTCDate() + 1)) {
    const dia = iso(d);
    const lista = porDia[dia] || [];
    const mostrar = vista === "mes" ? lista.slice(0, LIMITE_DIA) : lista;
    const evs = mostrar.map((t) => {
      const feita = ehFinal(t);
      const atrasada = !feita && t.prazo_interno < hoje;
      return `<a class="ev ${atrasada ? "atrasada" : ""} ${feita ? "feita" : ""}" style="background:${COR[t.quadro]}" href="/tarefas/${t.id}"
        title="${esc(ROTULO_QUADRO[t.quadro])}: ${esc(t.peca || t.titulo)} · ${esc(t.processo || "")} · ${esc(nomes[t.responsavel] || "")}${atrasada ? " · atrasada desde " + esc(formatarData(t.prazo_interno)) : ""}">
        ${t.hora ? esc(t.hora) + " " : ""}${esc(t.peca || t.titulo)}${vista !== "mes" && t.processo ? " · " + esc(t.processo) : ""} · ${esc((nomes[t.responsavel] || "").split(" ").pop())}</a>`;
    }).join("");
    const resto = lista.length - mostrar.length;
    const classes = [vista === "mes" && d.getUTCMonth() + 1 !== mes ? "fora" : "", dia === hoje ? "hoje" : "", feriados[dia] ? "feriado" : ""].join(" ");
    celulas += `<div class="dia ${classes}"><div class="n"><a href="${link({ vista: "dia", dia })}">${vista === "dia" ? formatarData(dia) : d.getUTCDate()}</a>
      ${feriados[dia] ? `<span class="meta" title="${esc(feriados[dia])}">feriado</span>` : ""}
      ${usuario.papel !== "leitura" ? `<button type="button" class="add" data-dia="${dia}" title="Incluir neste dia">+</button>` : ""}</div>
      ${evs}${resto > 0 ? `<a class="vermais" href="${link({ vista: "dia", dia })}">+ mais ${resto}</a>` : ""}</div>`;
  }

  const desloca = (dias) => { const x = new Date(diaRef + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + dias); return iso(x); };
  const antMes = iso(new Date(Date.UTC(ano, mes - 2, 1))), proxMes = iso(new Date(Date.UTC(ano, mes, 1)));
  const titulo = vista === "mes" ? `${MESES[mes - 1]} de ${ano}` : vista === "semana" ? `Semana de ${formatarData(ini)} a ${formatarData(fim)}` : formatarData(diaRef);
  const anterior = vista === "mes" ? antMes : desloca(vista === "semana" ? -7 : -1);
  const proximo = vista === "mes" ? proxMes : desloca(vista === "semana" ? 7 : 1);

  const sel = (nome, opcoes, atual) => `<select name="${nome}" onchange="this.form.submit()">${opcoes.map(([v, r]) => `<option value="${esc(v)}" ${v === atual ? "selected" : ""}>${esc(r)}</option>`).join("")}</select>`;
  const relQs = new URLSearchParams(filtrosQs);
  relQs.set("inicio", f.status === "atrasadas" ? "" : ini);
  relQs.set("fim", fim);

  const podeAtribuir = ["admin", "advogado"].includes(usuario.papel);
  const tipos = Object.entries(QUADROS).filter(([k]) => k !== "prazos" || editor);
  const dialogo = usuario.papel === "leitura" ? "" : `<dialog class="novo" id="novo-item"><h2>Incluir na agenda</h2>
    <form class="linha" method="post" action="/tarefas">
      <input type="hidden" name="volta" value="${esc(url.pathname + url.search)}">
      <label>Tipo<select name="quadro" id="novo-quadro">${tipos.map(([k]) => `<option value="${k}" ${k === "tarefas" ? "selected" : ""}>${esc(ROTULO_QUADRO[k])}</option>`).join("")}</select></label>
      <label style="flex:1 1 300px">Título<input name="titulo" required placeholder="Ex.: Alvará/MLE, Audiência JEC, ligar para o cliente"></label>
      <label class="so-prazo">Prazo legal (fatal)<input type="date" name="prazo_legal" id="novo-legal"></label>
      <label><span id="rot-data">Data</span><input type="date" name="prazo_interno" id="novo-data" value="${esc(diaRef)}"></label>
      <label>Hora<input type="time" name="hora"></label>
      <label style="flex:1 1 220px">Processo<input name="processo" placeholder="opcional"></label>
      ${podeAtribuir ? `<label>Responsável<select name="responsavel">${usuarios.map((u) => `<option value="${esc(u.email)}" ${u.email === usuario.email ? "selected" : ""}>${esc(u.nome)}</option>`).join("")}</select></label>` : ""}
      <p class="so-prazo meta" style="flex:1 1 100%;margin:0">Prazo: o protocolo fica no dia útil anterior ao prazo legal. Se a data informada for posterior, o sistema ajusta.</p>
      <label class="so-prazo" style="flex-direction:row;align-items:center;gap:4px"><input type="checkbox" name="exige_validacao" value="1">Exige validação do Dr. Diego</label>
      <label style="flex:1 1 100%">Observações<input name="observacoes" placeholder="opcional"></label>
      <button class="ocre">Incluir</button> <button type="button" class="claro" onclick="this.closest('dialog').close()">Cancelar</button>
    </form></dialog>
    <script>
    (function(){var d=document.getElementById("novo-item"),q=document.getElementById("novo-quadro");
    function ajusta(){var p=q.value==="prazos";document.querySelectorAll(".so-prazo").forEach(function(e){e.style.display=p?"":"none"});
    document.getElementById("rot-data").textContent=p?"Protocolar até":"Data";document.getElementById("novo-legal").required=p;document.getElementById("novo-data").required=!p}
    q.addEventListener("change",ajusta);ajusta();
    document.querySelectorAll("[data-novo]").forEach(function(b){b.addEventListener("click",function(){d.showModal()})});
    document.querySelectorAll(".cal .add").forEach(function(b){b.addEventListener("click",function(){document.getElementById("novo-data").value=b.dataset.dia;d.showModal()})});})();
    </script>`;

  return `<style>${CSS_AGENDA}</style>
    <form method="get" class="barra">
      <input type="hidden" name="dia" value="${esc(diaRef)}">
      ${sel("vista", [["mes", "Por mês"], ["semana", "Por semana"], ["dia", "Por dia"]], vista)}
      ${admin ? sel("responsavel", [["", "Todos responsáveis"], ...usuarios.map((u) => [u.email, u.nome])], f.resp) : ""}
      ${sel("status", Object.entries(STATUS).map(([k, v]) => [k, v]), f.status)}
      ${sel("quadro", [["", "Todos os tipos"], ...Object.keys(QUADROS).map((k) => [k, ROTULO_QUADRO[k] + "s"])], f.quadro)}
      ${sel("etiqueta", [["", "🏷 Todas etiquetas"], ...etiquetas.map((e) => [e.nome, e.nome])], f.etiqueta)}
      <input type="search" name="q" value="${esc(f.q)}" placeholder="🔍 Título, processo ou observação">
      <span class="dir">
        <a class="ico" href="${esc(url.pathname + url.search)}" title="Atualizar">↻</a>
        <a class="ico" href="/agenda/relatorio?${esc(relQs.toString())}" title="Gerar relatório do período e filtros atuais">📄 Relatório</a>
        ${usuario.papel !== "leitura" ? `<button type="button" class="ico mais-novo" data-novo title="Incluir prazo, tarefa, audiência ou evento">+</button>` : ""}
      </span>
    </form>
    <div class="navmes">
      <strong>${esc(titulo)}</strong>
      <a class="ico" href="${link({ vista, dia: hoje })}">Hoje</a>
      <a class="ico" href="${link({ vista, dia: anterior })}" title="Anterior">‹</a>
      <a class="ico" href="${link({ vista, dia: proximo })}" title="Próximo">›</a>
      <span class="meta">${itens.length} ${itens.length === 1 ? "item" : "itens"}${f.status === "atrasadas" ? " atrasados (exibidos em hoje quando anteriores ao período)" : ""}</span>
    </div>
    <div class="legenda">${Object.keys(QUADROS).map((k) => `<span style="--c:${COR[k]}">${ROTULO_QUADRO[k]}s</span>`).join("")}<span style="--c:var(--alerta)">Contorno vermelho: atrasada</span></div>
    <div class="cal" style="${vista === "dia" ? "grid-template-columns:1fr" : ""}">${celulas}</div>
    ${dialogo}`;
}

// Relatório do período e filtros: resumo por responsável e lista detalhada, com impressão e CSV.
export async function relatorioAgenda(env, usuario, url, usuarios, hoje, admin) {
  const f = lerFiltros(url, usuario, admin, hoje);
  const nomes = Object.fromEntries(usuarios.map((u) => [u.email, u.nome]));
  const valida = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || "") ? v : "");
  const fim = valida(url.searchParams.get("fim")) || hoje;
  const inicio = valida(url.searchParams.get("inicio")) || (f.status === "atrasadas" ? "0000-01-01" : fim.slice(0, 8) + "01");
  const itens = await buscarItens(env, f, inicio, fim);
  const situacao = (t) => (ehFinal(t) ? "Concluída" : t.prazo_interno < hoje ? "Atrasada" : "A concluir");

  if (url.searchParams.get("formato") === "csv") {
    const c = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const linhas = [["Data", "Hora", "Tipo", "Título", "Processo", "Responsável", "Coluna", "Situação", "Prazo legal", "Concluída em"].map(c).join(";"),
      ...itens.map((t) => [formatarData(t.prazo_interno), t.hora, ROTULO_QUADRO[t.quadro], t.peca || t.titulo, t.processo, nomes[t.responsavel] || t.responsavel,
        t.coluna, situacao(t), formatarData(t.prazo_legal), t.concluida_em ? String(t.concluida_em).slice(0, 10).split("-").reverse().join("/") : ""].map(c).join(";"))];
    return new Response("﻿" + linhas.join("\r\n"), {
      headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="relatorio-agenda-${inicio}-a-${fim}.csv"` },
    });
  }

  const porResp = {};
  for (const t of itens) {
    const r = (porResp[t.responsavel || "—"] ||= { total: 0, Concluída: 0, "A concluir": 0, Atrasada: 0 });
    r.total++;
    r[situacao(t)]++;
  }
  const tot = { total: itens.length, Concluída: 0, "A concluir": 0, Atrasada: 0 };
  for (const t of itens) tot[situacao(t)]++;

  const filtrosTxt = [
    f.status !== "todas" ? STATUS[f.status] : "",
    f.resp ? nomes[f.resp] || f.resp : admin ? "todos os responsáveis" : "",
    f.quadro ? ROTULO_QUADRO[f.quadro] + "s" : "",
    f.etiqueta ? "etiqueta " + f.etiqueta : "",
    f.q ? `busca "${f.q}"` : "",
  ].filter(Boolean).join(" · ");
  const csvQs = new URLSearchParams(url.searchParams);
  csvQs.set("formato", "csv");
  const voltaQs = qsFiltros(f, admin);
  voltaQs.set("dia", inicio === "0000-01-01" ? hoje : inicio);

  const corpo = `<style>
    @media print{nav.lateral,.nao-imprimir{display:none!important}main{padding:0!important}.painel{box-shadow:none;border:0}}
    table.rel{width:100%;border-collapse:collapse;font-size:13px}table.rel th{background:var(--azul);color:#fff;text-align:left;padding:7px}
    table.rel td{padding:6px 7px;border-bottom:1px solid var(--linha)}td.atr{color:var(--alerta);font-weight:500}td.ok{color:#3B8D5A}
  </style>
  <form method="get" class="linha nao-imprimir">
    ${[...qsFiltros(f, admin)].map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join("")}
    <label>De<input type="date" name="inicio" value="${inicio === "0000-01-01" ? "" : esc(inicio)}"></label>
    <label>Até<input type="date" name="fim" value="${esc(fim)}"></label>
    <button class="claro">Atualizar período</button>
    <button type="button" class="ocre" onclick="window.print()">Imprimir / salvar PDF</button>
    <a href="/agenda/relatorio?${esc(csvQs.toString())}">Baixar planilha (CSV)</a>
    <a href="/agenda?${esc(voltaQs.toString())}">Voltar à agenda</a>
  </form>
  <div class="painel"><h2>Período: ${inicio === "0000-01-01" ? "até" : esc(formatarData(inicio)) + " a"} ${esc(formatarData(fim))}</h2>
    <div class="sub">${esc(filtrosTxt || "sem filtros")} · gerado em ${esc(formatarData(hoje))} por ${esc(usuario.nome)}</div>
    <div class="kpis">
      <div class="kpi"><div class="num">${tot.total}</div><div>Total</div></div>
      <div class="kpi"><div class="num">${tot.Concluída}</div><div>Concluídas</div></div>
      <div class="kpi"><div class="num">${tot["A concluir"]}</div><div>A concluir</div></div>
      <div class="kpi vermelho"><div class="num">${tot.Atrasada}</div><div>Atrasadas</div></div>
    </div>
    <h2 style="margin-top:16px">Por responsável</h2>
    <table class="rel"><tr><th>Responsável</th><th>Total</th><th>Concluídas</th><th>A concluir</th><th>Atrasadas</th></tr>
      ${Object.entries(porResp).sort((a, b) => b[1].total - a[1].total).map(([e, r]) => `<tr><td>${esc(nomes[e] || e)}</td><td>${r.total}</td><td>${r.Concluída}</td><td>${r["A concluir"]}</td><td class="${r.Atrasada ? "atr" : ""}">${r.Atrasada}</td></tr>`).join("") || '<tr><td colspan="5">Nada no período.</td></tr>'}
    </table>
    <h2 style="margin-top:16px">Itens</h2>
    <table class="rel"><tr><th>Data</th><th>Tipo</th><th>Título</th><th>Processo</th><th>Responsável</th><th>Coluna</th><th>Situação</th></tr>
      ${itens.map((t) => { const s = situacao(t); return `<tr><td>${esc(formatarData(t.prazo_interno))}${t.hora ? " " + esc(t.hora) : ""}</td><td>${esc(ROTULO_QUADRO[t.quadro])}</td>
        <td><a href="/tarefas/${t.id}">${esc(t.peca || t.titulo)}</a></td><td>${esc(t.processo || "")}</td><td>${esc(nomes[t.responsavel] || t.responsavel || "")}</td>
        <td>${esc(t.coluna)}</td><td class="${s === "Atrasada" ? "atr" : s === "Concluída" ? "ok" : ""}">${s}</td></tr>`; }).join("") || '<tr><td colspan="7">Nada no período.</td></tr>'}
    </table></div>`;
  return { subtitulo: `${itens.length} itens`, corpo };
}
