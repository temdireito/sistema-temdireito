import { garantirEsquema, registrarEvento } from "./db.js";
import { usuarioLogado } from "./auth.js";
import { capturarDjen } from "./djen.js";
import { classificar, classificarPendentes } from "./ia.js";
import {
  PECAS,
  QUADROS,
  SEM_PROVIDENCIA,
  VERIFICAR_SIGILOSO,
  carregarFeriados,
  formatarData,
  regraDaPeca,
  somarDiasUteis,
} from "./pop.js";
import { esc, pagina, paginaErro, redirecionar } from "./ui.js";

const PODE_LER = (u) => u.le_publicacoes === 1 || u.papel === "admin";
const ADMIN = (u) => u.papel === "admin";

function hojeSP() {
  return new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
}

async function listaUsuarios(db) {
  const { results } = await db.prepare("SELECT * FROM usuarios WHERE ativo = 1 ORDER BY papel, nome").all();
  return results;
}

function opcoesUsuarios(usuarios, selecionado) {
  return usuarios
    .map((u) => `<option value="${esc(u.email)}" ${u.email === selecionado ? "selected" : ""}>${esc(u.nome)}</option>`)
    .join("");
}

// ---------------- Publicações ----------------

async function telaPublicacoes(env, usuario, url) {
  const filtro = url.searchParams.get("filtro") || "novas";
  const where = filtro === "todas" ? "1=1" : "status = 'nova'";
  const { results } = await env.DB.prepare(
    `SELECT * FROM publicacoes WHERE ${where} ORDER BY sigiloso DESC, data_disponibilizacao DESC LIMIT 200`
  ).all();
  const contagem = await env.DB.prepare(
    "SELECT COUNT(*) AS n, SUM(CASE WHEN ia_json IS NULL THEN 1 ELSE 0 END) AS sem_ia FROM publicacoes WHERE status = 'nova'"
  ).first();
  const ultima = await env.DB.prepare("SELECT * FROM execucoes ORDER BY id DESC LIMIT 1").first();
  const feriados = await carregarFeriados(env.DB);
  const usuarios = await listaUsuarios(env.DB);
  const podeLer = PODE_LER(usuario);

  const cards = results
    .map((p) => {
      const ia = p.ia_json ? JSON.parse(p.ia_json) : null;
      const sugerida = ia?.peca_sugerida || "";
      const regra = regraDaPeca(sugerida);
      const responsavelPadrao = regra ? (regra.responsavel === "leitor" ? usuario.email : regra.responsavel) : usuario.email;
      const prazoPadrao = regra && regra.dias && p.data_publicacao ? somarDiasUteis(p.data_publicacao, regra.dias, feriados) : "";
      const etiquetas = (ia?.etiquetas || []).map((e) => `<span class="tag">${esc(e)}</span>`).join("");
      const statusTag =
        p.status === "confirmada"
          ? `<span class="tag laranja">confirmada</span>`
          : p.status === "sem_providencia"
          ? `<span class="tag">sem providência</span>`
          : "";
      const opcoesPeca = [...PECAS.map((x) => x.nome), SEM_PROVIDENCIA, VERIFICAR_SIGILOSO]
        .map((n) => `<option ${n === sugerida ? "selected" : ""}>${esc(n)}</option>`)
        .join("");

      const formulario =
        p.status === "nova" && podeLer
          ? `<form class="linha" method="post" action="/publicacoes/${esc(p.id)}/confirmar">
              <label>Peça / providência<select name="peca">${opcoesPeca}</select></label>
              <label>Responsável<select name="responsavel">${opcoesUsuarios(usuarios, responsavelPadrao)}</select></label>
              <label>Prazo interno (sugerido)<input type="date" name="prazo_interno" value="${esc(prazoPadrao)}"></label>
              <label>Prazo legal (se souber)<input type="date" name="prazo_legal"></label>
              <button class="laranja">Confirmar e criar tarefa</button>
            </form>
            <form class="linha" method="post" action="/publicacoes/${esc(p.id)}/sem-providencia">
              <button class="claro">Marcar como sem providência</button>
            </form>`
          : "";

      const botaoIa =
        !ia && p.status === "nova" && podeLer
          ? `<form class="linha" method="post" action="/publicacoes/${esc(p.id)}/classificar"><button class="claro">Classificar com IA agora</button></form>`
          : "";

      return `<div class="card ${p.sigiloso ? "sigiloso" : ""}">
        <div class="meta">${esc(formatarData(p.data_disponibilizacao))} (disponibilização) · publicação ${esc(formatarData(p.data_publicacao))}
          · <strong>${esc(p.tribunal)}</strong> · ${esc(p.orgao)}</div>
        <div><strong>${esc(p.processo_mascara || p.processo)}</strong> · ${esc(p.classe)} · ${esc(p.tipo_comunicacao)}
          ${p.sigiloso ? '<span class="tag vermelha">sigiloso</span>' : ""} ${statusTag}</div>
        ${ia ? `<p>${esc(ia.resumo)}</p><div>${etiquetas}</div>
          <div class="meta">Sugestão da IA: <strong>${esc(sugerida)}</strong>${ia.motivo ? " · " + esc(ia.motivo) : ""}</div>` : ""}
        ${ia?.foge_do_pedido === true ? `<div class="alerta">A DECISÃO PODE FUGIR DO PEDIDO. Conferir o dispositivo palavra por palavra.</div>` : ""}
        ${ia?.alerta ? `<div class="alerta">${esc(ia.alerta)}</div>` : ""}
        ${p.ia_erro ? `<div class="meta">Falha na IA: ${esc(p.ia_erro)}</div>` : ""}
        <details><summary>Ver teor da publicação</summary><pre>${esc(p.texto)}</pre></details>
        ${botaoIa}${formulario}
      </div>`;
    })
    .join("");

  const corpo = `<h1>Publicações</h1>
    <div class="aviso">Prazos calculados pelo sistema são <strong>sugeridos</strong> e devem ser conferidos.
    Contagem em dias úteis a partir da data de publicação, com feriados de referência do TJSP e recesso de 20/12 a 20/01.</div>
    <div class="filtros">
      <a href="/publicacoes?filtro=novas" class="${filtro !== "todas" ? "ativo" : ""}">A confirmar (${contagem?.n || 0})</a>
      <a href="/publicacoes?filtro=todas" class="${filtro === "todas" ? "ativo" : ""}">Todas</a>
      ${ADMIN(usuario) ? `<form method="post" action="/captura" style="margin:0"><button>Buscar no DJEN agora</button></form>` : ""}
      <span class="meta">${contagem?.sem_ia ? `${contagem.sem_ia} aguardando classificação da IA · ` : ""}
      ${ultima ? `Última busca: ${esc(ultima.inicio)} UTC · ${esc(ultima.resultado)}` : "Nenhuma busca feita ainda."}</span>
    </div>
    ${cards || '<p class="vazio">Nenhuma publicação nesta lista.</p>'}`;
  return pagina({ titulo: "Publicações", usuario, ativo: "publicacoes", corpo });
}

async function confirmarPublicacao(env, usuario, id, form) {
  if (!PODE_LER(usuario)) return paginaErro("Somente quem lê as publicações pode confirmar.");
  const pub = await env.DB.prepare("SELECT * FROM publicacoes WHERE id = ?").bind(id).first();
  if (!pub || pub.status !== "nova") return redirecionar("/publicacoes");

  const peca = String(form.get("peca") || "");
  if (peca === SEM_PROVIDENCIA) return marcarSemProvidencia(env, usuario, id);

  const regra = regraDaPeca(peca);
  const responsavel = String(form.get("responsavel") || usuario.email);
  let prazoInterno = String(form.get("prazo_interno") || "");
  const prazoLegal = String(form.get("prazo_legal") || "") || null;
  if (!prazoInterno && regra?.dias && pub.data_publicacao) {
    prazoInterno = somarDiasUteis(pub.data_publicacao, regra.dias, await carregarFeriados(env.DB));
  }
  if (!prazoInterno) return paginaErro("Informe o prazo interno: esta providência não tem prazo automático no POP.", 400);
  // POP: o prazo interno nunca pode ser posterior ao prazo legal.
  if (prazoLegal && prazoInterno > prazoLegal) prazoInterno = prazoLegal;

  const titulo = `${peca} · ${pub.processo_mascara || pub.processo || ""}`;
  const res = await env.DB.prepare(
    `INSERT INTO tarefas (quadro, coluna, titulo, peca, processo, publicacao_id, responsavel,
      prazo_interno, prazo_legal, exige_validacao, criada_por)
     VALUES ('prazos', 'A fazer', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(titulo, peca, pub.processo_mascara || pub.processo, pub.id, responsavel, prazoInterno, prazoLegal,
      regra?.validacao ? 1 : 0, usuario.email)
    .run();
  await env.DB.prepare(
    "UPDATE publicacoes SET status = 'confirmada', confirmada_por = ?, confirmada_em = datetime('now') WHERE id = ?"
  )
    .bind(usuario.email, id)
    .run();
  await registrarEvento(env.DB, res.meta.last_row_id, usuario.email, "criada", null, "A fazer");
  return redirecionar("/publicacoes");
}

async function marcarSemProvidencia(env, usuario, id) {
  if (!PODE_LER(usuario)) return paginaErro("Somente quem lê as publicações pode marcar.");
  await env.DB.prepare(
    "UPDATE publicacoes SET status = 'sem_providencia', confirmada_por = ?, confirmada_em = datetime('now') WHERE id = ? AND status = 'nova'"
  )
    .bind(usuario.email, id)
    .run();
  return redirecionar("/publicacoes");
}

async function classificarUma(env, usuario, id) {
  if (!PODE_LER(usuario)) return paginaErro("Sem permissão.");
  const pub = await env.DB.prepare("SELECT * FROM publicacoes WHERE id = ?").bind(id).first();
  if (pub) {
    try {
      const r = await classificar(env, pub);
      await env.DB.prepare("UPDATE publicacoes SET ia_json = ?, ia_erro = NULL WHERE id = ?").bind(JSON.stringify(r), id).run();
    } catch (e) {
      await env.DB.prepare("UPDATE publicacoes SET ia_erro = ? WHERE id = ?").bind(String(e.message).slice(0, 300), id).run();
    }
  }
  return redirecionar("/publicacoes");
}

async function rodarCaptura(env, origem, limiteIa) {
  let resultado;
  try {
    const c = await capturarDjen(env);
    const ia = await classificarPendentes(env, limiteIa);
    resultado = `${c.encontradas} encontradas, ${c.novas} novas, ${ia.classificadas} classificadas pela IA`;
  } catch (e) {
    resultado = `FALHA: ${e.message}`;
  }
  await env.DB.prepare("INSERT INTO execucoes (origem, resultado) VALUES (?, ?)").bind(origem, resultado.slice(0, 300)).run();
  return resultado;
}

// ---------------- Kanban ----------------

async function telaKanban(env, usuario, url) {
  const chave = QUADROS[url.searchParams.get("quadro")] ? url.searchParams.get("quadro") : "prazos";
  const quadro = QUADROS[chave];
  const filtroResp = ADMIN(usuario) ? url.searchParams.get("responsavel") || "" : usuario.email;
  const usuarios = await listaUsuarios(env.DB);
  const nomes = Object.fromEntries(usuarios.map((u) => [u.email, u.nome]));

  let sql = "SELECT * FROM tarefas WHERE quadro = ?";
  const params = [chave];
  if (filtroResp) {
    sql += " AND responsavel = ?";
    params.push(filtroResp);
  }
  sql += " ORDER BY prazo_interno IS NULL, prazo_interno, id";
  const { results } = await env.DB.prepare(sql).bind(...params).all();
  const hoje = hojeSP();
  const ultima = quadro.colunas[quadro.colunas.length - 1];

  const colunas = quadro.colunas
    .map((col, i) => {
      const tarefas = results.filter((t) => t.coluna === col);
      const cards = tarefas
        .map((t) => {
          const aberta = t.coluna !== ultima;
          const classe = aberta && t.prazo_interno ? (t.prazo_interno < hoje ? "atrasada" : t.prazo_interno === hoje ? "hoje" : "") : "";
          const podeMover = ADMIN(usuario) || t.responsavel === usuario.email;
          const anterior = quadro.colunas[i - 1];
          const proxima = quadro.colunas[i + 1];
          const bloqueada = proxima === ultima && chave === "prazos" && t.exige_validacao && !t.aprovada_por;
          const mover = (destino, rotulo) =>
            `<form method="post" action="/tarefas/${t.id}/mover"><input type="hidden" name="coluna" value="${esc(destino)}"><input type="hidden" name="volta" value="${esc(url.pathname + url.search)}"><button class="claro">${rotulo}</button></form>`;
          const aprovar =
            usuario.valida_pecas && t.exige_validacao && !t.aprovada_por && t.coluna === "Revisão"
              ? `<form method="post" action="/tarefas/${t.id}/aprovar"><input type="hidden" name="volta" value="${esc(url.pathname + url.search)}"><button class="laranja">Aprovar peça</button></form>`
              : "";
          return `<div class="tarefa ${classe}">
            <strong>${esc(t.peca || t.titulo)}</strong><br>
            ${esc(t.processo || "")}
            <div class="meta">${esc(nomes[t.responsavel] || t.responsavel || "sem responsável")}
              ${t.prazo_interno ? ` · prazo interno ${esc(formatarData(t.prazo_interno))}` : ""}
              ${t.prazo_legal ? ` · legal ${esc(formatarData(t.prazo_legal))}` : ""}</div>
            ${t.exige_validacao ? (t.aprovada_por ? '<span class="tag laranja">aprovada pelo Dr. Diego</span>' : '<span class="tag">valida Dr. Diego</span>') : ""}
            ${t.observacoes ? `<div class="meta">${esc(t.observacoes)}</div>` : ""}
            <div class="acoes">
              ${podeMover && anterior ? mover(anterior, "← " + anterior) : ""}
              ${podeMover && proxima && !bloqueada ? mover(proxima, proxima + " →") : ""}
              ${bloqueada ? '<span class="meta">Aguardando aprovação para seguir</span>' : ""}
              ${aprovar}
            </div>
          </div>`;
        })
        .join("");
      return `<div class="coluna"><h2>${esc(col)} <span>${tarefas.length}</span></h2>${cards || '<p class="vazio">Vazio</p>'}</div>`;
    })
    .join("");

  const filtro = ADMIN(usuario)
    ? `<form method="get" class="linha" style="margin:0"><input type="hidden" name="quadro" value="${chave}">
        <label>Responsável<select name="responsavel" onchange="this.form.submit()"><option value="">Todos</option>${opcoesUsuarios(usuarios, filtroResp)}</select></label></form>`
    : `<span class="meta">Você vê apenas as suas tarefas.</span>`;

  const nova =
    chave !== "prazos" || ADMIN(usuario)
      ? `<details><summary>+ Nova tarefa neste quadro</summary>
        <form class="linha" method="post" action="/tarefas">
          <input type="hidden" name="quadro" value="${chave}">
          <label>Título<input name="titulo" required placeholder="${chave === "iniciais" ? "Inicial · nome do cliente" : chave === "audiencias" ? "Audiência JEC · cliente" : "Descrição"}"></label>
          <label>Processo<input name="processo" placeholder="opcional"></label>
          <label>Responsável<select name="responsavel">${opcoesUsuarios(usuarios, usuario.email)}</select></label>
          <label>${chave === "audiencias" ? "Data da audiência" : "Prazo interno"}<input type="date" name="prazo_interno"></label>
          <label>Observações<input name="observacoes" placeholder="opcional"></label>
          <button class="laranja">Criar</button>
        </form></details>`
      : "";

  const corpo = `<h1>${esc(quadro.titulo)}</h1>
    <div class="filtros">${filtro}</div>
    ${nova}
    <div class="kanban" style="grid-template-columns:repeat(${quadro.colunas.length},1fr)">${colunas}</div>`;
  return pagina({ titulo: quadro.titulo, usuario, ativo: chave, corpo });
}

async function moverTarefa(env, usuario, id, form) {
  const t = await env.DB.prepare("SELECT * FROM tarefas WHERE id = ?").bind(id).first();
  const volta = String(form.get("volta") || "/kanban");
  if (!t) return redirecionar(volta);
  if (!ADMIN(usuario) && t.responsavel !== usuario.email) return paginaErro("Você só pode mover as suas tarefas.");
  const quadro = QUADROS[t.quadro];
  const destino = String(form.get("coluna") || "");
  if (!quadro.colunas.includes(destino)) return redirecionar(volta);
  const ultima = quadro.colunas[quadro.colunas.length - 1];
  if (t.quadro === "prazos" && destino === ultima && t.exige_validacao && !t.aprovada_por) {
    return paginaErro("Esta peça exige aprovação do Dr. Diego antes do protocolo.", 400);
  }
  await env.DB.prepare("UPDATE tarefas SET coluna = ?, concluida_em = ? WHERE id = ?")
    .bind(destino, destino === ultima ? new Date().toISOString() : null, id)
    .run();
  await registrarEvento(env.DB, id, usuario.email, "moveu", t.coluna, destino);
  return redirecionar(volta);
}

async function aprovarTarefa(env, usuario, id, form) {
  if (!usuario.valida_pecas) return paginaErro("Somente o Dr. Diego aprova peças.");
  await env.DB.prepare("UPDATE tarefas SET aprovada_por = ?, aprovada_em = datetime('now') WHERE id = ?")
    .bind(usuario.email, id)
    .run();
  await registrarEvento(env.DB, id, usuario.email, "aprovou");
  return redirecionar(String(form.get("volta") || "/kanban"));
}

async function criarTarefa(env, usuario, form) {
  const chave = QUADROS[form.get("quadro")] ? String(form.get("quadro")) : "prazos";
  if (chave === "prazos" && !ADMIN(usuario)) return paginaErro("Tarefas de prazo nascem das publicações.");
  const titulo = String(form.get("titulo") || "").trim();
  if (!titulo) return redirecionar(`/kanban?quadro=${chave}`);
  const res = await env.DB.prepare(
    `INSERT INTO tarefas (quadro, coluna, titulo, peca, processo, responsavel, prazo_interno, observacoes, criada_por)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(chave, QUADROS[chave].colunas[0], titulo, titulo, String(form.get("processo") || "") || null,
      String(form.get("responsavel") || usuario.email), String(form.get("prazo_interno") || "") || null,
      String(form.get("observacoes") || "") || null, usuario.email)
    .run();
  await registrarEvento(env.DB, res.meta.last_row_id, usuario.email, "criada", null, QUADROS[chave].colunas[0]);
  return redirecionar(`/kanban?quadro=${chave}`);
}

// ---------------- Roteador ----------------

export default {
  async fetch(request, env) {
    await garantirEsquema(env.DB);
    const url = new URL(request.url);

    const login = await usuarioLogado(request, env);
    if (login.erro) return paginaErro(login.erro, 401);
    const usuario = login.usuario;

    if (request.method === "POST") {
      // Bloqueia envio de formulários vindos de outros sites.
      const origem = request.headers.get("Origin");
      if (origem && origem !== url.origin) return paginaErro("Origem não permitida.", 403);
      const form = await request.formData();
      let m;
      if ((m = url.pathname.match(/^\/publicacoes\/([^/]+)\/confirmar$/))) return confirmarPublicacao(env, usuario, m[1], form);
      if ((m = url.pathname.match(/^\/publicacoes\/([^/]+)\/sem-providencia$/))) return marcarSemProvidencia(env, usuario, m[1]);
      if ((m = url.pathname.match(/^\/publicacoes\/([^/]+)\/classificar$/))) return classificarUma(env, usuario, m[1]);
      if ((m = url.pathname.match(/^\/tarefas\/(\d+)\/mover$/))) return moverTarefa(env, usuario, Number(m[1]), form);
      if ((m = url.pathname.match(/^\/tarefas\/(\d+)\/aprovar$/))) return aprovarTarefa(env, usuario, Number(m[1]), form);
      if (url.pathname === "/tarefas") return criarTarefa(env, usuario, form);
      if (url.pathname === "/captura") {
        if (!ADMIN(usuario)) return paginaErro("Somente administradores.");
        await rodarCaptura(env, `manual: ${usuario.email}`, 5);
        return redirecionar("/publicacoes");
      }
      return paginaErro("Ação não encontrada.", 404);
    }

    if (url.pathname === "/" ) return redirecionar("/publicacoes");
    if (url.pathname === "/publicacoes") return telaPublicacoes(env, usuario, url);
    if (url.pathname === "/kanban") return telaKanban(env, usuario, url);
    return paginaErro("Página não encontrada.", 404);
  },

  async scheduled(_evento, env, ctx) {
    await garantirEsquema(env.DB);
    await rodarCaptura(env, "agendada", 150);
  },
};
