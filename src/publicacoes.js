// Publicações: lista com indicadores e filtros, e página de tratamento no padrão do Astrea.
// Fluxo: abrir a publicação → adicionar tratamentos (prazos, audiências, tarefas, eventos, histórico) → Concluir.
import { esc } from "./ui.js";
import { QUADROS, ROTULO_QUADRO, ajustarPrazoInterno, diasInternosDoLegal, carregarFeriados, diaUtilAnterior, formatarData, listarPecas, proximoDiaUtil, regraDaPeca, somarDiasUteis, SEM_PROVIDENCIA, VERIFICAR_SIGILOSO } from "./pop.js";
import { registrarEvento } from "./db.js";
import { aplicarRotinaCalculo } from "./tarefas.js";
import { tagsHtml, mapaCores, listarEtiquetas } from "./processos.js";

const STATUS = { nova: ["Não tratada", "#E3A91B"], confirmada: ["Tratada", "#1F7FB8"], sem_providencia: ["Descartada", "#C0392B"] };
const UF_TRIB = { TJDFT: "DF" };
export const ufDoTribunal = (t) => (t ? UF_TRIB[t] || (/^TJ[A-Z]{2}$/.test(t) ? t.slice(2) : /^TRT\d+$|^TRF\d$|^ST[JF]$|^TST$/.test(t) ? "Federal" : t) : "");
const CSS = `
.pub-kpi{display:flex;gap:0;background:#EEF1F2;border-radius:10px;padding:14px 18px;align-items:center;flex-wrap:wrap;margin-bottom:14px}
.pub-kpi .k{display:flex;gap:8px;align-items:baseline;padding:0 22px;border-right:1px solid #d6dcde}
.pub-kpi .k b{font-size:24px;font-weight:500}.pub-kpi .k span{font-size:12px;text-transform:uppercase;letter-spacing:.05em;color:var(--cinza)}
.mini{display:flex;gap:3px;align-items:flex-end;height:42px;margin-left:auto}
.mini div{width:14px;display:flex;flex-direction:column-reverse;gap:1px}.mini small{display:block;text-align:center;font-size:10px;color:var(--cinza)}
table.pubs{width:100%;border-collapse:collapse;background:#fff;font-size:14px}
table.pubs th{text-align:left;font-size:12px;text-transform:uppercase;color:var(--cinza);font-weight:500;padding:10px;border-bottom:1px solid var(--linha)}
table.pubs td{padding:12px 10px;border-bottom:1px solid #f0ece4;vertical-align:top}
.st{display:inline-block;padding:2px 8px;border-radius:4px;font-size:11px;font-weight:600;color:#fff;text-transform:uppercase}
.filtros-pub{display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end;background:#fff;border:1px solid var(--linha);border-radius:10px;padding:12px;margin-bottom:12px}
.filtros-pub label{display:flex;flex-direction:column;font-size:12px;color:var(--cinza);gap:3px}
.filtros-pub input,.filtros-pub select{padding:6px 8px;border:1px solid var(--linha);border-radius:6px;font:inherit;font-size:13px}
.pub-det{display:grid;grid-template-columns:1fr 380px;gap:18px}
.caixa{background:#fff;border:1px solid var(--linha);border-radius:10px;padding:18px 20px}
.caixa pre{white-space:pre-wrap;font-family:inherit;font-size:14px;line-height:1.55;max-height:none}
.ftrat{display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end}.ftrat label{display:flex;flex-direction:column;font-size:12px;color:var(--cinza);gap:3px}.ftrat input,.ftrat select{padding:6px 8px;border:1px solid var(--linha);border-radius:6px;font:inherit;font-size:14px}
.trat{display:flex;gap:8px;align-items:flex-start;padding:8px 0;border-bottom:1px solid #f0ece4;font-size:14px}
@media (max-width:1000px){.pub-det{grid-template-columns:1fr}}
`;

function hojeSP() { return new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10); }
const iso = (d) => d.toISOString().slice(0, 10);

// ---------- Lista ----------
export async function telaListaPublicacoes(env, usuario, url, usuarios) {
  const db = env.DB;
  const g = (k) => (url.searchParams.get(k) || "").trim();
  const hoje = hojeSP();
  const f = { q: g("q"), uf: g("uf"), status: g("status") || (url.searchParams.has("status") ? "" : "nova"), tipo: g("tipo"), vinc: g("vinc"), ini: g("ini"), fim: g("fim"), resp: g("resp") };

  const kpi = await db.prepare(
    `SELECT SUM(status='nova' AND data_disponibilizacao = ?) nh, SUM(status='confirmada' AND date(confirmada_em,'-3 hours') = ?) th,
       SUM(status='sem_providencia' AND date(confirmada_em,'-3 hours') = ?) dh, SUM(status='nova') n FROM publicacoes`).bind(hoje, hoje, hoje).first();
  const ini30 = iso(new Date(Date.parse(hoje) - 29 * 86400000));
  const { results: porDia } = await db.prepare(
    "SELECT data_disponibilizacao d, SUM(status='nova') nova, SUM(status='confirmada') trat, SUM(status='sem_providencia') desc FROM publicacoes WHERE data_disponibilizacao >= ? GROUP BY 1"
  ).bind(ini30).all();
  const pd = Object.fromEntries(porDia.map((r) => [r.d, r]));
  const dias30 = Array.from({ length: 30 }, (_, i) => iso(new Date(Date.parse(ini30) + i * 86400000)));
  const max = Math.max(1, ...porDia.map((r) => r.nova + r.trat + r.desc));
  const barra = (d, alt, larg, rotulo) => {
    const r = pd[d] || { nova: 0, trat: 0, desc: 0 };
    const h = (v) => Math.round((v / max) * alt);
    return `<div title="${formatarData(d)}: ${r.nova + r.trat + r.desc} (não tratadas ${r.nova}, tratadas ${r.trat}, descartadas ${r.desc})" style="width:${larg}px;display:flex;flex-direction:column-reverse;gap:1px;align-items:stretch">
      <div style="height:${h(r.trat)}px;background:#1F7FB8;border-radius:2px"></div><div style="height:${h(r.desc)}px;background:#C0392B;border-radius:2px"></div><div style="height:${h(r.nova)}px;background:#E3A91B;border-radius:2px"></div>
      ${rotulo ? `<small style="font-size:10px;color:var(--cinza);text-align:center">${rotulo}</small>` : ""}</div>`;
  };
  const sem = ["d", "s", "t", "q", "q", "s", "s"];
  const mini = `<div class="mini" style="gap:4px">${dias30.slice(-7).map((d) => barra(d, 32, 14, sem[new Date(d + "T12:00:00Z").getUTCDay()])).join("")}</div>`;
  const grafico30 = `<details style="margin-bottom:12px"><summary class="meta">Publicações e intimações por dia (30 dias)</summary>
    <div style="display:flex;gap:3px;align-items:flex-end;height:150px;background:#fff;border:1px solid var(--linha);border-radius:10px;padding:12px">${dias30.map((d, i) => barra(d, 110, 18, i % 3 === 0 ? d.slice(8) + "/" + d.slice(5, 7) : "")).join("")}</div>
    <div class="meta" style="margin-top:4px"><span style="color:#E3A91B">■</span> não tratadas <span style="color:#1F7FB8">■</span> tratadas <span style="color:#C0392B">■</span> descartadas · passe o mouse sobre a barra para ver os números</div></details>`;

  let sql = `SELECT p.*, pr.titulo ptitulo, pr.cliente_id, pr.responsavel presp, pr.principal,
      (SELECT COUNT(*) FROM tarefas t WHERE t.publicacao_id = p.id) trats
    FROM publicacoes p LEFT JOIN processos pr ON pr.numero = p.processo WHERE 1=1`;
  const prm = [];
  if (f.status) { sql += " AND p.status = ?"; prm.push(f.status); }
  if (f.uf) { sql += " AND (p.tribunal = ? OR p.tribunal = ?)"; prm.push("TJ" + f.uf, f.uf === "DF" ? "TJDFT" : "TJ" + f.uf); }
  if (f.tipo) { sql += " AND p.tipo_comunicacao = ?"; prm.push(f.tipo); }
  if (f.vinc === "sim") sql += " AND pr.cliente_id IS NOT NULL";
  if (f.vinc === "nao") sql += " AND (pr.numero IS NULL OR pr.cliente_id IS NULL)";
  if (f.ini) { sql += " AND p.data_disponibilizacao >= ?"; prm.push(f.ini); }
  if (f.fim) { sql += " AND p.data_disponibilizacao <= ?"; prm.push(f.fim); }
  if (f.resp) { sql += " AND pr.responsavel = ?"; prm.push(f.resp); }
  if (f.q) {
    const d = f.q.replace(/\D/g, "");
    sql += " AND (p.texto LIKE ? OR p.processo LIKE ? OR pr.titulo LIKE ?)";
    prm.push(`%${f.q}%`, `%${d || f.q}%`, `%${f.q}%`);
  }
  const { results } = await db.prepare(sql + " ORDER BY p.data_disponibilizacao DESC, p.sigiloso DESC LIMIT 300").bind(...prm).all();
  const { results: tribs } = await db.prepare("SELECT DISTINCT tribunal FROM publicacoes WHERE tribunal IS NOT NULL").all();
  const ufs = [...new Set(tribs.map((t) => ufDoTribunal(t.tribunal)).filter(Boolean))].sort();
  const { results: tiposR } = await db.prepare("SELECT DISTINCT tipo_comunicacao t FROM publicacoes WHERE tipo_comunicacao IS NOT NULL").all();
  const nomes = Object.fromEntries(usuarios.map((u) => [u.email, u.nome]));
  const ultima = await db.prepare("SELECT * FROM execucoes ORDER BY id DESC LIMIT 1").first();

  const sel = (nome, opcoes, atual) => `<select name="${nome}">${opcoes.map(([v, r]) => `<option value="${esc(v)}" ${v === atual ? "selected" : ""}>${esc(r)}</option>`).join("")}</select>`;
  const filtros = `<form method="get" class="filtros-pub">
    <label style="flex:1 1 220px">Processo ou termo<input name="q" value="${esc(f.q)}" placeholder="Número, nome ou palavra do teor"></label>
    <label>Estado${sel("uf", [["", "Todos"], ...ufs.map((u) => [u, u])], f.uf)}</label>
    <label>Status${sel("status", [["", "Todos"], ["nova", "Não tratada"], ["confirmada", "Tratada"], ["sem_providencia", "Descartada"]], f.status)}</label>
    <label>Tipo${sel("tipo", [["", "Todos"], ...tiposR.map((t) => [t.t, t.t])], f.tipo)}</label>
    <label>Vinculada a processo com cliente${sel("vinc", [["", "Todas"], ["sim", "Sim"], ["nao", "Não (cadastrar)"]], f.vinc)}</label>
    <label>Divulgada de<input type="date" name="ini" value="${esc(f.ini)}"></label><label>até<input type="date" name="fim" value="${esc(f.fim)}"></label>
    <label>Responsável do processo${sel("resp", [["", "Todos"], ...usuarios.map((u) => [u.email, u.nome])], f.resp)}</label>
    <button class="ocre">Aplicar</button> <a href="/publicacoes?status=">Limpar</a></form>`;

  const linhas = results.map((p) => {
    const [rot, cor] = STATUS[p.status] || ["?", "#999"];
    const vinc = p.cliente_id || p.principal;
    return `<tr>
      <td style="white-space:nowrap">${formatarData(p.data_disponibilizacao)}<div class="meta">Publicado em ${formatarData(p.data_publicacao)}</div></td>
      <td>${esc(p.tipo_comunicacao || "")}<div class="meta">${esc(p.meio || "Diário (DJEN)")}</div></td>
      <td><a href="/processos/${esc(p.processo)}"><strong>${esc(p.processo_mascara || p.processo || "")}</strong></a>
        <div>${p.ptitulo ? esc(p.ptitulo) : '<span class="meta">Partes não identificadas</span>'}</div>
        <div class="meta">Responsável: ${esc(nomes[p.presp] || "não definido")}</div>
        ${vinc ? "" : `<div><a href="/processos/${esc(p.processo)}" style="color:var(--alerta);font-size:12px">⚠ Sem cliente vinculado: cadastrar</a></div>`}
        ${p.sigiloso ? '<span class="tag vermelha">sigiloso</span>' : ""}</td>
      <td>${esc(p.tribunal || "")} <span class="meta">· ${esc(ufDoTribunal(p.tribunal))}</span><div class="meta">${esc(p.orgao || "")}</div></td>
      <td><span class="st" style="background:${cor}">${rot}</span>${p.trats ? `<div class="meta">${p.trats} tratamento(s)</div>` : ""}</td>
      <td style="text-align:right"><a href="/publicacoes/${esc(p.id)}" class="botao-pasta" style="display:inline-block;background:var(--azul);color:#fff;padding:7px 12px;border-radius:6px;text-decoration:none;white-space:nowrap">Acessar publicação</a></td></tr>`;
  }).join("");

  return `<style>${CSS}</style>
    <div class="pub-kpi">
      <div class="k"><b>${kpi?.nh || 0}</b><span>Não tratadas de hoje</span></div>
      <div class="k"><b style="color:#1F7FB8">${kpi?.th || 0}</b><span>Tratadas hoje</span></div>
      <div class="k"><b style="color:var(--alerta)">${kpi?.dh || 0}</b><span>Descartadas hoje</span></div>
      <div class="k" style="border:0"><b style="color:var(--ocre)"><a href="/publicacoes?status=nova" style="color:inherit;text-decoration:none">${kpi?.n || 0}</a></b><span>Não tratadas</span></div>
      ${mini}
    </div>
    ${grafico30}
    <div class="meta" style="margin-bottom:8px">${ultima ? `Última busca no DJEN: ${esc(String(ultima.inicio).slice(0, 16))} UTC · ${esc(ultima.resultado)}` : "Nenhuma busca feita ainda."}
      ${usuario.papel === "admin" ? `<form method="post" action="/captura" style="display:inline;margin-left:8px"><button class="claro" style="padding:3px 10px">Buscar no DJEN agora</button></form>` : ""}</div>
    ${filtros}
    <div class="meta" style="margin:6px 0">Mostrando ${results.length} publicação(ões)${results.length === 300 ? " (limite de 300; refine os filtros)" : ""} · <a href="/publicacoes/exportar?${esc(url.searchParams.toString())}">Baixar planilha (CSV)</a></div>
    <table class="pubs"><tr><th>Divulgado em</th><th>Tipo</th><th>Processo</th><th>Diário</th><th>Status</th><th></th></tr>
    ${linhas || '<tr><td colspan="6" class="vazio">Nenhuma publicação com esses filtros.</td></tr>'}</table>`;
}

export async function exportarPublicacoes(env, url) {
  const { results } = await env.DB.prepare(
    `SELECT p.data_disponibilizacao, p.data_publicacao, p.tribunal, p.orgao, p.processo_mascara, p.tipo_comunicacao, p.status, pr.titulo
     FROM publicacoes p LEFT JOIN processos pr ON pr.numero = p.processo ORDER BY p.data_disponibilizacao DESC LIMIT 5000`).all();
  const c = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const linhas = [["Divulgação", "Publicação", "Tribunal", "Estado", "Órgão", "Processo", "Partes", "Tipo", "Status"].map(c).join(";"),
    ...results.map((r) => [formatarData(r.data_disponibilizacao), formatarData(r.data_publicacao), r.tribunal, ufDoTribunal(r.tribunal), r.orgao, r.processo_mascara, r.titulo, r.tipo_comunicacao, (STATUS[r.status] || [r.status])[0]].map(c).join(";"))];
  return new Response("﻿" + linhas.join("\r\n"), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="publicacoes.csv"' } });
}

// ---------- Página da publicação ----------
export async function telaPublicacao(env, usuario, id, usuarios, podeLer, novo) {
  const db = env.DB;
  const p = await db.prepare("SELECT * FROM publicacoes WHERE id = ?").bind(id).first();
  if (!p) return null;
  const proc = p.processo ? await db.prepare("SELECT * FROM processos WHERE numero = ?").bind(p.processo).first() : null;
  const cliente = proc?.cliente_id ? await db.prepare("SELECT nome FROM clientes WHERE id = ?").bind(proc.cliente_id).first() : null;
  const { results: trats } = await db.prepare("SELECT * FROM tarefas WHERE publicacao_id = ? ORDER BY id").bind(id).all();
  const pend = proc ? await db.prepare(`SELECT COUNT(*) n FROM tarefas WHERE replace(replace(processo,'-',''),'.','') = ? AND coluna NOT IN ('Protocolado','Distribuída','Realizada','Realizado','Concluída')`).bind(proc.numero).first() : null;
  const ia = p.ia_json ? JSON.parse(p.ia_json) : null;
  const nomes = Object.fromEntries(usuarios.map((u) => [u.email, u.nome]));
  const etqs = proc ? JSON.parse(proc.etiquetas || "[]") : [];
  const cores = mapaCores(await listarEtiquetas(db));
  const [rot, cor] = STATUS[p.status] || ["?", "#999"];
  const aberta = p.status === "nova";
  const pecas = await listarPecas(db);
  const sugerida = ia?.peca_sugerida && ia.peca_sugerida !== SEM_PROVIDENCIA ? ia.peca_sugerida : "";
  const regraSug = regraDaPeca(sugerida, pecas);
  const feriados = await carregarFeriados(db);
  const prazoSug = regraSug?.dias && p.data_publicacao ? somarDiasUteis(p.data_publicacao, regraSug.dias, feriados, false) : "";
  const respPadrao = (() => { const l = String(regraSug?.responsavel || "").split(",").filter((e) => e && e !== "leitor" && nomes[e]); return l[0] || usuario.email; })();
  const optU = (sel) => usuarios.map((u) => `<option value="${esc(u.email)}" ${u.email === sel ? "selected" : ""}>${esc(u.nome)}</option>`).join("");
  const dl = `<datalist id="lista-pecas">${pecas.map((x) => `<option value="${esc(x.nome)}"></option>`).join("")}</datalist>`;

  const formTrat = (tipo) => {
    if (tipo === "liminar") {
      const ray = usuarios.find((u) => /rayanny/i.test(u.email))?.email || usuario.email;
      return `<form method="post" action="/publicacoes/${esc(id)}/tratamento" class="caixa" style="margin-bottom:14px"><input type="hidden" name="tipo" value="liminar">
        <h3 style="margin:0 0 6px">Kit liminar deferida</h3>
        <p class="meta" style="margin:0 0 8px">Cria: (1) envio da decisão à Dra. Vanessa (D+1, quem leu a publicação); (2) Cumprimento Provisório (D+10 úteis); (3) manifestação sobre o cumprimento no dia útil seguinte ao fim do prazo dado ao réu. Também marca a etiqueta "liminar deferida" no processo.</p>
        <div class="ftrat">
          <label>Responsável pelo cumprimento provisório<select name="resp_cumprimento">${optU(ray)}</select></label>
          <label>Data-limite para o réu cumprir<input type="date" name="data_limite" required title="Último dia do prazo fixado pelo juiz para a obrigação de fazer"></label>
          <label>Responsável pela manifestação<select name="resp_manifestacao">${optU(usuarios.find((u) => /amanda/i.test(u.email))?.email || usuario.email)}</select></label>
          <button class="ocre">Adicionar</button> <a href="/publicacoes/${esc(id)}">Cancelar</a></div></form>`;
    }
    const rotTipo = { prazo: "Prazo", audiencia: "Audiência", tarefa: "Tarefa", evento: "Evento", historico: "Histórico manual", kit: "Kit audiência" }[tipo];
    if (tipo === "historico") return `<form method="post" action="/publicacoes/${esc(id)}/tratamento" class="caixa" style="margin-bottom:14px"><input type="hidden" name="tipo" value="historico">
      <h3 style="margin:0 0 8px">Adicionar histórico manual</h3><div class="ftrat"><label style="flex:1">Título<input name="titulo" required></label>
      <label style="flex:1 1 100%">Texto<input name="texto"></label><button class="ocre">Adicionar</button> <a href="/publicacoes/${esc(id)}">Cancelar</a></div></form>`;
    return `<form method="post" action="/publicacoes/${esc(id)}/tratamento" class="caixa" style="margin-bottom:14px"><input type="hidden" name="tipo" value="${tipo}">
      <h3 style="margin:0 0 8px">Adicionar ${rotTipo.toLowerCase()}</h3>
      ${tipo === "kit" ? '<p class="meta" style="margin:0 0 8px">Cria a audiência, a tarefa de orientar o cliente ou contratar correspondente, o pedido de cancelamento e a réplica (1 dia útil antes da audiência).</p>' : ""}
      <div class="ftrat">
        ${tipo === "kit" ? "" : `<label style="flex:1 1 280px">${tipo === "prazo" ? "Peça / providência" : "Descrição"}<input name="peca" ${tipo === "prazo" ? 'list="lista-pecas"' : ""} required value="${tipo === "prazo" ? esc(sugerida) : tipo === "audiencia" ? "Audiência" : ""}"></label>
        <label>Responsável<select name="responsavel">${optU(tipo === "prazo" ? respPadrao : usuario.email)}</select></label>`}
        ${tipo === "prazo" ? `<label title="Ex.: 15 para contestação/apelação, 5 para embargos de declaração">Prazo legal em dias úteis<input type="number" min="1" max="120" name="dias_legais" style="width:110px" placeholder="ex.: 15"></label>
          <label>ou data fatal<input type="date" name="prazo_legal"></label><label>Protocolar até (sugerido)<input type="date" name="data" value="${esc(prazoSug)}"></label>` : ""}
        ${tipo === "audiencia" || tipo === "kit" ? `<label>Data da audiência<input type="date" name="data" required></label><label>Hora<input type="time" name="hora"></label>` : ""}
        ${tipo === "tarefa" || tipo === "evento" ? `<label>Data<input type="date" name="data" required></label><label>Hora<input type="time" name="hora"></label>` : ""}
        ${tipo === "kit" ? "" : '<label style="flex:1 1 100%">Observações<input name="observacoes"></label>'}
        <button class="ocre">Adicionar</button> <a href="/publicacoes/${esc(id)}">Cancelar</a></div>
      ${tipo === "prazo" && regraSug ? `<div class="meta">POP: ${esc(regraSug.nome)} · ${regraSug.dias ? `D+${regraSug.dias} úteis` : "sem prazo automático"}${regraSug.validacao ? " · valida Dr. Diego" : ""}. Regra interna: manifestação em até 1/3 do prazo legal (15 dias → 5; 5 dias → 2), contado do dia seguinte à publicação, sem suspensão no recesso, e nunca depois do dia útil anterior ao fatal.</div>` : ""}
    </form>`;
  };

  const barra = `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:12px">
    <span class="st" style="background:${cor}">${rot}</span>
    <span style="margin-left:auto"></span>
    <a href="/publicacoes">Voltar</a>
    ${aberta && podeLer ? `<details class="mais" style="position:relative"><summary class="ocre" style="background:var(--azul);color:#fff;padding:8px 14px;border-radius:6px;cursor:pointer;list-style:none">Tratamentos ▾</summary>
        <div style="position:absolute;right:0;top:40px;background:#fff;border:1px solid var(--linha);border-radius:8px;box-shadow:0 8px 20px rgba(0,0,0,.12);z-index:5;min-width:220px">
        ${[["prazo", "Adicionar prazo"], ["audiencia", "Adicionar audiência"], ["tarefa", "Adicionar tarefa"], ["evento", "Adicionar evento"], ["historico", "Adicionar histórico manual"], ["kit", "Kit audiência (4 providências)"], ["liminar", "Kit liminar deferida (3 providências)"]]
          .map(([k, r]) => `<a href="/publicacoes/${esc(id)}?novo=${k}" style="display:block;padding:9px 14px;text-decoration:none;color:var(--azul)">${r}</a>`).join("")}</div></details>
      <form method="post" action="/publicacoes/${esc(id)}/sem-providencia" style="margin:0"><button class="claro" style="color:var(--alerta);border-color:var(--alerta)" ${trats.length ? 'title="Esta publicação já tem tratamentos" disabled' : ""}>Descartar</button></form>
      <form method="post" action="/publicacoes/${esc(id)}/concluir" style="margin:0"><button class="claro" style="border-color:var(--azul);color:var(--azul)" ${trats.length ? "" : 'disabled title="Adicione ao menos um tratamento antes de concluir"'}>Concluir</button></form>` : ""}
  </div>`;

  const esquerda = `<div class="caixa">
      <h2 style="margin:0 0 10px;font-size:17px">${esc(p.tribunal || "")} · Diário de Justiça Eletrônico Nacional</h2>
      <dl class="dados" style="display:grid;grid-template-columns:170px 1fr;gap:6px 12px;font-size:14px;margin:0 0 12px">
        <dt>Órgão</dt><dd style="margin:0">${esc(p.orgao || "")}</dd>
        <dt>Divulgado em</dt><dd style="margin:0"><strong>${formatarData(p.data_disponibilizacao)}</strong> · publicado em <strong>${formatarData(p.data_publicacao)}</strong></dd>
        <dt>Processo</dt><dd style="margin:0">${esc(p.processo_mascara || p.processo || "")}</dd>
        <dt>Tipo</dt><dd style="margin:0">${esc(p.tipo_comunicacao || "")} · ${esc(p.meio || "Diário (DJEN)")}</dd>
        <dt>Classe</dt><dd style="margin:0">${esc(p.classe || "")}</dd>
        <dt>Estado</dt><dd style="margin:0">${esc(ufDoTribunal(p.tribunal))}</dd>
      </dl>
      ${ia ? `<div style="background:#F7F3EA;border-radius:8px;padding:10px 12px;margin-bottom:12px;font-size:14px"><strong>Resumo da IA:</strong> ${esc(ia.resumo || "")}
        <div class="meta" style="margin-top:4px">Sugestão: ${esc(ia.peca_sugerida || "")}${ia.motivo ? " · " + esc(ia.motivo) : ""}</div>
        ${ia.foge_do_pedido === true ? '<div class="alerta">A DECISÃO PODE FUGIR DO PEDIDO. Conferir o dispositivo palavra por palavra.</div>' : ""}</div>`
        : `<form method="post" action="/publicacoes/${esc(id)}/classificar" style="margin-bottom:10px"><button class="claro">Classificar com IA agora</button>${p.ia_erro ? ` <span class="meta" style="color:var(--alerta)">Última falha da IA: ${esc(p.ia_erro)}</span>` : ""}</form>`}
      <pre>${esc(p.texto || (p.sigiloso ? "Processo sigiloso: o teor está disponível apenas no sistema do tribunal." : ""))}</pre></div>`;

  const direita = `<div>
    <div class="caixa" style="margin-bottom:14px"><div class="meta" style="text-transform:uppercase;letter-spacing:.05em">Processo</div>
      ${proc ? `<a href="/processos/${esc(proc.numero)}" style="font-size:15px">${esc(proc.titulo || proc.numero_mascara || proc.numero)}</a>
        <div style="margin:6px 0">${tagsHtml(etqs, cores)}</div>
        <dl style="display:grid;grid-template-columns:110px 1fr;gap:4px 10px;font-size:13px;margin:0">
          <dt class="meta">Processo</dt><dd style="margin:0">${esc(proc.numero_mascara || proc.numero)}</dd>
          <dt class="meta">Cliente</dt><dd style="margin:0">${cliente ? esc(cliente.nome) : `<a href="/processos/${esc(proc.numero)}" style="color:var(--alerta)">não vinculado: cadastrar</a>`}</dd>
          <dt class="meta">Status</dt><dd style="margin:0">${proc.status === "encerrado" ? "Encerrado" : "Ativo"}${proc.principal ? " · incidente" : ""}</dd>
          <dt class="meta">Responsável</dt><dd style="margin:0">${esc(nomes[proc.responsavel] || "não definido")}</dd>
          <dt class="meta">Ação</dt><dd style="margin:0">${esc(proc.classe || "")}</dd>
          <dt class="meta">Órgão</dt><dd style="margin:0">${esc(proc.orgao || "")}</dd>
        </dl>
        <div style="display:flex;justify-content:space-between;margin-top:10px;font-size:13px"><a href="/processos/${esc(proc.numero)}?aba=atividades">Atividades pendentes <span class="tag" style="background:var(--azul);color:#fff">${pend?.n || 0}</span></a><a href="/processos/${esc(proc.numero)}?aba=historico">Ver histórico</a></div>`
        : '<p class="meta">Publicação sem processo identificado.</p>'}
    </div>
    <div class="caixa"><div class="meta" style="text-transform:uppercase;letter-spacing:.05em">Tratamentos desta publicação</div>
      ${trats.map((t) => `<div class="trat"><span class="tag">${esc(ROTULO_QUADRO[t.quadro] || t.quadro)}</span><div style="flex:1"><a href="/tarefas/${t.id}">${esc(t.peca || t.titulo)}</a>
        <div class="meta">${esc(nomes[t.responsavel] || "")} · ${t.quadro === "audiencias" ? "audiência em" : t.quadro === "prazos" ? "protocolar até" : "data"} ${formatarData(t.prazo_interno)}${t.hora ? " " + esc(t.hora) : ""}${t.prazo_legal ? ` · fatal ${formatarData(t.prazo_legal)}` : ""}</div></div>
        ${aberta && podeLer ? `<form method="post" action="/publicacoes/${esc(id)}/remover-tratamento" style="margin:0"><input type="hidden" name="tarefa" value="${t.id}"><button class="claro" style="padding:2px 8px" title="Remover">✕</button></form>` : ""}</div>`).join("")
        || `<p class="meta">${aberta ? "Nenhum tratamento ainda. Use o botão Tratamentos e depois Concluir." : "Sem tratamentos."}</p>`}
      ${!aberta ? `<div class="meta" style="margin-top:8px">${p.status === "confirmada" ? "Concluída" : "Descartada"} por ${esc(nomes[p.confirmada_por] || p.confirmada_por || "")} em ${esc(String(p.confirmada_em || "").slice(0, 16))} UTC</div>` : ""}
    </div></div>`;

  return { titulo: "Publicação", corpo: `<style>${CSS}</style>${dl}${barra}${aberta && podeLer && novo ? formTrat(novo) : ""}<div class="pub-det">${esquerda}${direita}</div>` };
}

// ---------- Ações ----------
export async function adicionarTratamento(env, usuario, id, form, criarHistorico) {
  const db = env.DB;
  const pub = await db.prepare("SELECT * FROM publicacoes WHERE id = ?").bind(id).first();
  if (!pub || pub.status !== "nova") return "Publicação já concluída ou descartada.";
  const tipo = String(form.get("tipo") || "");
  const proc = pub.processo_mascara || pub.processo;
  const s = (k) => String(form.get(k) || "").trim();
  const data = /^\d{4}-\d{2}-\d{2}$/.test(s("data")) ? s("data") : null;
  const hora = /^\d{2}:\d{2}$/.test(s("hora")) ? s("hora") : null;
  const feriados = await carregarFeriados(db);
  const pecas = await listarPecas(db, true);

  if (tipo === "historico") {
    if (!pub.processo) return "Publicação sem processo.";
    await criarHistorico(env, usuario, pub.processo, form);
    return null;
  }
  const criar = async (quadro, peca, resp, interno, legal, horaX, obs, validacao) => {
    const coluna = QUADROS[quadro].colunas[0];
    const r = await db.prepare(
      `INSERT INTO tarefas (quadro, coluna, titulo, peca, processo, publicacao_id, responsavel, prazo_interno, prazo_legal, hora, exige_validacao, observacoes, criada_por)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(quadro, coluna, `${peca} · ${proc || ""}`, peca, proc, id, resp, interno, legal, horaX, validacao ? 1 : 0, obs || null, usuario.email).run();
    await registrarEvento(db, r.meta.last_row_id, usuario.email, "criada", null, coluna);
    if (quadro === "prazos") await aplicarRotinaCalculo(db, r.meta.last_row_id, usuario.email);
  };
  // Prazo: POP, dia útil anterior ao fatal e vínculo com a audiência já lançada nesta publicação.
  const prazo = async (peca, resp, legalIn, internoIn, obs, diasLegais = null) => {
    let regra = regraDaPeca(peca, pecas);
    if (!regra && peca !== VERIFICAR_SIGILOSO) {
      await db.prepare("INSERT OR IGNORE INTO pecas (nome, responsavel, dias, validacao, pendente, criado_por) VALUES (?, 'leitor', NULL, 1, 1, ?)").bind(peca.slice(0, 120), usuario.email).run();
      regra = { nome: peca, dias: null, validacao: true };
    }
    let legal = legalIn;
    if (!legal && /antes da audi[eê]ncia|cancelamento de audi[eê]ncia/i.test(peca)) {
      const aud = await db.prepare("SELECT prazo_interno FROM tarefas WHERE publicacao_id = ? AND quadro = 'audiencias' ORDER BY id DESC").bind(id).first();
      if (aud?.prazo_interno) legal = aud.prazo_interno;
    }
    let interno = internoIn;
    if (!interno && regra?.dias && pub.data_publicacao) interno = somarDiasUteis(pub.data_publicacao, regra.dias, feriados);
    interno = ajustarPrazoInterno(interno, legal, feriados);
    if (!interno) return `"${peca}": informe o prazo legal ou a data de protocolo (sem prazo automático no POP).`;
    await criar("prazos", peca, resp, interno, legal, null, obs, regra?.validacao);
    return null;
  };

  if (tipo === "prazo") {
    if (!s("peca")) return "Informe a peça.";
    const diasL = /^\d{1,3}$/.test(s("dias_legais")) ? Number(s("dias_legais")) : null;
    return prazo(s("peca"), s("responsavel") || usuario.email, /^\d{4}-\d{2}-\d{2}$/.test(s("prazo_legal")) ? s("prazo_legal") : null, data, s("observacoes"), diasL);
  }
  if (tipo === "audiencia" || tipo === "tarefa" || tipo === "evento") {
    if (!s("peca") || !data) return "Informe a descrição e a data.";
    await criar(tipo === "audiencia" ? "audiencias" : tipo === "evento" ? "eventos" : "tarefas", s("peca"), s("responsavel") || usuario.email, data, null, hora, s("observacoes"));
    return null;
  }
  if (tipo === "liminar") {
    const limite = /^\d{4}-\d{2}-\d{2}$/.test(s("data_limite")) ? s("data_limite") : null;
    if (!limite) return "Informe a data-limite fixada pelo juiz para o réu cumprir.";
    const e1 = await prazo("Protocolo Liminar (envio da decisão à Dra. Vanessa)", usuario.email, null, null, "Enviar a decisão liminar à Dra. Vanessa");
    const e2 = await prazo("Cumprimento Provisório", s("resp_cumprimento") || usuario.email, null, null, null);
    await criar("prazos", "Manifestação sobre o cumprimento da liminar", s("resp_manifestacao") || usuario.email, proximoDiaUtil(limite, feriados, false), null, null,
      `Prazo do réu para cumprir a obrigação de fazer terminou em ${formatarData(limite)}: informar cumprimento ou descumprimento.`, false);
    if (pub.processo) {
      const pr = await db.prepare("SELECT etiquetas FROM processos WHERE numero = ?").bind(pub.processo).first();
      if (pr) {
        const e = JSON.parse(pr.etiquetas || "[]");
        if (!e.includes("liminar deferida")) await db.prepare("UPDATE processos SET etiquetas = ? WHERE numero = ?").bind(JSON.stringify([...e, "liminar deferida"]), pub.processo).run();
      }
    }
    return e1 || e2;
  }
  if (tipo === "kit") {
    if (!data) return "Informe a data da audiência.";
    const resp = (nome) => { const r = regraDaPeca(nome, pecas); const l = String(r?.responsavel || "").split(",").filter((e) => e && e !== "leitor"); return l[0] || usuario.email; };
    await criar("audiencias", "Audiência", usuario.email, data, null, hora, null);
    await criar("tarefas", "Orientar cliente sobre a audiência / contratar advogado correspondente", usuario.email, diaUtilAnterior(data, feriados, false), null, null, null);
    const e1 = await prazo("Cancelamento de audiência JEC", resp("Cancelamento de audiência JEC"), data, null, null);
    const e2 = await prazo("Réplica JEC (1 dia útil antes da audiência)", resp("Réplica JEC (1 dia útil antes da audiência)"), data, null, null);
    return e1 || e2;
  }
  return "Tipo de tratamento inválido.";
}

export async function removerTratamento(env, usuario, id, form) {
  const t = await env.DB.prepare("SELECT * FROM tarefas WHERE id = ? AND publicacao_id = ?").bind(Number(form.get("tarefa")), id).first();
  const pub = await env.DB.prepare("SELECT status FROM publicacoes WHERE id = ?").bind(id).first();
  if (!t || pub?.status !== "nova") return;
  await env.DB.batch([
    env.DB.prepare("DELETE FROM tarefa_itens WHERE tarefa_id = ?").bind(t.id),
    env.DB.prepare("DELETE FROM eventos WHERE tarefa_id = ?").bind(t.id),
    env.DB.prepare("DELETE FROM tarefas WHERE id = ?").bind(t.id),
  ]);
}

export async function concluirPublicacao(env, usuario, id) {
  const n = await env.DB.prepare("SELECT COUNT(*) n FROM tarefas WHERE publicacao_id = ?").bind(id).first();
  if (!n?.n) return "Adicione ao menos um tratamento antes de concluir, ou descarte a publicação.";
  await env.DB.prepare("UPDATE publicacoes SET status = 'confirmada', confirmada_por = ?, confirmada_em = datetime('now') WHERE id = ? AND status = 'nova'").bind(usuario.email, id).run();
  return null;
}
