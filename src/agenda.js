// Agenda mensal: prazos internos, tarefas e audiências.
import { esc } from "./ui.js";

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const COR = { prazos: "var(--azul)", iniciais: "var(--ocre)", audiencias: "var(--roxo)", eventos: "var(--cinza)" };
const ROTULO = { prazos: "Prazo", iniciais: "Inicial", audiencias: "Audiência", eventos: "Evento" };

export const CSS_AGENDA = `
.cal{display:grid;grid-template-columns:repeat(7,1fr);gap:6px}
.cal .dsem{font-size:12px;color:var(--cinza);text-transform:uppercase;text-align:center;padding:4px}
.cal .dia{background:#fff;border:1px solid var(--linha);border-radius:8px;min-height:110px;padding:6px;font-size:12px}
.cal .dia.fora{opacity:.45}
.cal .dia.hoje{border:2px solid var(--ocre)}
.cal .dia.feriado{background:#F7F3EA}
.cal .n{font-weight:500;font-size:13px;margin-bottom:4px;display:flex;justify-content:space-between}
.cal .ev{display:block;color:#fff;border-radius:4px;padding:2px 5px;margin-bottom:3px;text-decoration:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cal .ev.atrasada{outline:2px solid var(--alerta)}
.legenda{display:flex;gap:14px;font-size:13px;margin-bottom:12px;flex-wrap:wrap}
.legenda span::before{content:"";display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:5px;background:var(--c)}
@media (max-width:900px){.cal{grid-template-columns:1fr}.cal .dsem{display:none}}
`;

export async function telaAgenda(env, usuario, url, usuarios, hoje, admin) {
  const mesParam = /^\d{4}-\d{2}$/.test(url.searchParams.get("mes") || "") ? url.searchParams.get("mes") : hoje.slice(0, 7);
  const [ano, mes] = mesParam.split("-").map(Number);
  const resp = admin ? url.searchParams.get("responsavel") || "" : usuario.email;
  const nomes = Object.fromEntries(usuarios.map((u) => [u.email, u.nome]));

  const vista = ["semana", "dia"].includes(url.searchParams.get("vista")) ? url.searchParams.get("vista") : "mes";
  const diaRef = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get("dia") || "") ? url.searchParams.get("dia") : hoje;
  const iso = (d) => d.toISOString().slice(0, 10);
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

  let sql = "SELECT * FROM tarefas WHERE prazo_interno BETWEEN ? AND ?";
  const params = [iso(gradeInicio), iso(gradeFim)];
  if (resp) {
    sql += " AND responsavel = ?";
    params.push(resp);
  }
  const { results } = await env.DB.prepare(sql + " ORDER BY quadro, id").bind(...params).all();
  const { results: fer } = await env.DB.prepare("SELECT * FROM feriados WHERE data BETWEEN ? AND ?").bind(...params.slice(0, 2)).all();
  const feriados = Object.fromEntries(fer.map((f) => [f.data, f.descricao]));

  const porDia = {};
  for (const t of results) (porDia[t.prazo_interno] ||= []).push(t);

  let celulas = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"].map((d) => `<div class="dsem">${d}</div>`).join("");
  for (let d = new Date(gradeInicio); d <= gradeFim; d.setUTCDate(d.getUTCDate() + 1)) {
    const dia = iso(d);
    const evs = (porDia[dia] || [])
      .map((t) => {
        const finalizada = ["Protocolado", "Distribuída", "Realizada", "Realizado"].includes(t.coluna);
        const atrasada = !finalizada && dia < hoje;
        return `<a class="ev ${atrasada ? "atrasada" : ""}" style="background:${COR[t.quadro]};${finalizada ? "opacity:.5;text-decoration:line-through" : ""}"
          href="/kanban?quadro=${t.quadro}" title="${esc(ROTULO[t.quadro])}: ${esc(t.peca || t.titulo)} · ${esc(t.processo || "")} · ${esc(nomes[t.responsavel] || "")}">
          ${t.hora ? esc(t.hora) + " " : ""}${esc(t.peca || t.titulo)} · ${esc((nomes[t.responsavel] || "").split(" ").pop())}</a>`;
      })
      .join("");
    const classes = [
      vista === "mes" && d.getUTCMonth() + 1 !== mes ? "fora" : "",
      dia === hoje ? "hoje" : "",
      feriados[dia] ? "feriado" : "",
    ].join(" ");
    celulas += `<div class="dia ${classes}"><div class="n"><span>${d.getUTCDate()}</span>${
      feriados[dia] ? `<span class="meta" title="${esc(feriados[dia])}">feriado</span>` : ""
    }</div>${evs}</div>`;
  }

  const ant = new Date(Date.UTC(ano, mes - 2, 1)).toISOString().slice(0, 7);
  const prox = new Date(Date.UTC(ano, mes, 1)).toISOString().slice(0, 7);
  const filtroResp = resp && admin ? `&responsavel=${encodeURIComponent(resp)}` : "";
  const q = (m) => `/agenda?mes=${m}${filtroResp}`;
  const desloca = (dias) => {
    const d = new Date(diaRef + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() + dias);
    return iso(d);
  };
  const qv = (v, dia) => `/agenda?vista=${v}&dia=${dia}${filtroResp}`;
  const filtro = admin
    ? `<form method="get" class="linha" style="margin:0"><input type="hidden" name="mes" value="${mesParam}"><input type="hidden" name="vista" value="${vista}"><input type="hidden" name="dia" value="${diaRef}">
        <label>Responsável<select name="responsavel" onchange="this.form.submit()"><option value="">Todos</option>${usuarios
          .map((u) => `<option value="${esc(u.email)}" ${u.email === resp ? "selected" : ""}>${esc(u.nome)}</option>`)
          .join("")}</select></label></form>`
    : "";

  return `<style>${CSS_AGENDA}</style>
    <div class="filtros">
      <a href="/agenda?mes=${mesParam}${filtroResp}" class="${vista === "mes" ? "ativo" : ""}">Mês</a>
      <a href="${qv("semana", diaRef)}" class="${vista === "semana" ? "ativo" : ""}">Semana</a>
      <a href="${qv("dia", diaRef)}" class="${vista === "dia" ? "ativo" : ""}">Dia</a>
      <span style="width:12px"></span>
      ${vista === "mes"
        ? `<a href="${q(ant)}">← ${MESES[(mes + 10) % 12]}</a>
           <strong style="font-size:18px;text-transform:capitalize">${MESES[mes - 1]} de ${ano}</strong>
           <a href="${q(prox)}">${MESES[mes % 12]} →</a>`
        : `<a href="${qv(vista, desloca(vista === "semana" ? -7 : -1))}">← anterior</a>
           <strong style="font-size:18px">${vista === "semana" ? `Semana de ${iso(gradeInicio).split("-").reverse().join("/")}` : diaRef.split("-").reverse().join("/")}</strong>
           <a href="${qv(vista, desloca(vista === "semana" ? 7 : 1))}">próxima →</a>`}
      <a href="${vista === "mes" ? "/agenda" : qv(vista, hoje)}">Hoje</a>
      ${filtro}
    </div>
    <div class="legenda">
      <span style="--c:var(--azul)">Prazos</span><span style="--c:var(--ocre)">Iniciais</span>
      <span style="--c:var(--roxo)">Audiências</span><span style="--c:var(--cinza)">Eventos</span><span style="--c:var(--alerta)">Contorno vermelho: atrasada</span>
    </div>
    <div class="cal" style="${vista === "dia" ? "grid-template-columns:1fr" : ""}">${vista === "dia" ? celulas.replace(/<div class="dsem">[^<]*<\/div>/g, "") : celulas}</div>`;
}
