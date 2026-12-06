import { garantirEsquema, registrarEvento } from "./db.js";
import { usuarioLogado } from "./auth.js";
import { capturarDjen } from "./djen.js";
import { classificar, classificarPendentes, extrairJurimetriaPendentes } from "./ia.js";
import {
  listarPecas,
  QUADROS,
  SEM_PROVIDENCIA,
  VERIFICAR_SIGILOSO,
  carregarFeriados,
  formatarData,
  regraDaPeca,
  somarDiasUteis,
  ajustarPrazoInterno,
  diaUtilAnterior,
  proximoDiaUtil,
  podeIrPara,
} from "./pop.js";
import { esc, pagina, paginaErro, paginaModal, redirecionar } from "./ui.js";
import {
  adicionarIncidente, aplicarEtiquetas, criarAtividade, criarHistorico, criarPasta, definirCliente, definirResponsavel, desvincular, vincularClientePorCampo,
  editarProcesso, encerrar, reabrir, salvarEtiquetas, soDigitos, telaProcesso, telaProcessos, vincularPrincipal,
} from "./processos.js";
import { criarCliente, editarCliente, nomeDoAutor, telaCliente, telaClientes, vincularAutomatico } from "./clientes.js";
import { relatorioAgenda, telaAgenda } from "./agenda.js";
import { alterarTarefa, aplicarRotinaCalculo, baixarArquivo, comentar, itemTarefa, telaTarefa } from "./tarefas.js";
import { preencherPartesEClientes } from "./partes.js";
import { telaIndicadores } from "./indicadores.js";
import { gerarTarefasImpulso, salvarConfig } from "./impulso.js";
import { sincronizarDataJud } from "./datajud.js";
import { lerPendentes, gravarPendentes } from "./eproc.js";
import { importarAstrea, lerPlanilha } from "./importar.js";
import { pesquisar, telaJurisprudencia } from "./jurisprudencia.js";
import { adicionarTratamento, concluirPublicacao, exportarPublicacoes, removerTratamento, telaListaPublicacoes, telaPublicacao } from "./publicacoes.js";
import { rotuloPerfil, salvarPeca, salvarEtiquetaAdmin, salvarUsuario, sincronizarCloudflare, telaAdmin } from "./admin.js";

const PODE_LER = (u) => u.le_publicacoes === 1 || u.papel === "admin";
const ADMIN = (u) => u.papel === "admin";
const EDITOR = (u) => u.papel === "admin" || u.papel === "advogado" || u.le_publicacoes === 1;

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

const FINAIS = Object.fromEntries(Object.entries(QUADROS).map(([k, q]) => [k, q.colunas[q.colunas.length - 1]]));
const SQL_ABERTA = `coluna != CASE quadro ${Object.entries(FINAIS).map(([k, c]) => `WHEN '${k}' THEN '${c}'`).join(" ")} END`;

async function contadores(env, usuario) {
  const hoje = hojeSP();
  const pubs = PODE_LER(usuario)
    ? (await env.DB.prepare("SELECT COUNT(*) AS n FROM publicacoes WHERE status = 'nova'").first())?.n
    : 0;
  const filtro = ADMIN(usuario) ? "" : " AND responsavel = ?";
  const params = ADMIN(usuario) ? [hoje] : [hoje, usuario.email];
  const atr = (
    await env.DB.prepare(`SELECT COUNT(*) AS n FROM tarefas WHERE ${SQL_ABERTA} AND prazo_interno < ?${filtro}`)
      .bind(...params)
      .first()
  )?.n;
  return { publicacoes: pubs || "", atrasadas: atr || "" };
}

// ---------------- Área de trabalho ----------------

async function telaInicio(env, usuario) {
  const hoje = hojeSP();
  const admin = ADMIN(usuario);
  const usuarios = await listaUsuarios(env.DB);
  const nomes = Object.fromEntries(usuarios.map((u) => [u.email, u.nome]));
  const filtro = admin ? "" : " AND responsavel = ?";
  const p = admin ? [] : [usuario.email];

  const k = await env.DB.prepare(
    `SELECT
       SUM(CASE WHEN ${SQL_ABERTA} THEN 1 ELSE 0 END) AS abertas,
       SUM(CASE WHEN ${SQL_ABERTA} AND prazo_interno < ? THEN 1 ELSE 0 END) AS atrasadas,
       SUM(CASE WHEN ${SQL_ABERTA} AND prazo_interno = ? THEN 1 ELSE 0 END) AS hoje,
       SUM(CASE WHEN coluna = 'Revisão' AND exige_validacao = 1 AND aprovada_por IS NULL THEN 1 ELSE 0 END) AS validar,
       SUM(CASE WHEN concluida_em >= date('now','-30 day') THEN 1 ELSE 0 END) AS concluidas30
     FROM tarefas WHERE 1=1${filtro}`
  ).bind(hoje, hoje, ...p).first();
  const pubs = (await env.DB.prepare("SELECT COUNT(*) AS n FROM publicacoes WHERE status = 'nova'").first())?.n || 0;

  const kpi = (n, rot, cor = "") => `<div class="kpi ${cor}"><div class="num">${n || 0}</div><div class="rot">${rot}</div></div>`;
  const kpis = `<div class="kpis">
    ${PODE_LER(usuario) ? kpi(pubs, "Publicações a confirmar", "roxo") : ""}
    ${kpi(k?.abertas, admin ? "Tarefas abertas no escritório" : "Minhas tarefas abertas")}
    ${kpi(k?.atrasadas, "Atrasadas", "vermelho")}
    ${kpi(k?.hoje, "Vencem hoje", "ocre")}
    ${admin ? kpi(k?.validar, "Aguardando validação do Dr. Diego") : ""}
    ${kpi(k?.concluidas30, "Concluídas nos últimos 30 dias")}
  </div>`;

  // Por colaborador (administradores)
  let porColab = "";
  if (admin) {
    const { results } = await env.DB.prepare(
      `SELECT responsavel,
         SUM(CASE WHEN ${SQL_ABERTA} THEN 1 ELSE 0 END) AS abertas,
         SUM(CASE WHEN ${SQL_ABERTA} AND prazo_interno < ? THEN 1 ELSE 0 END) AS atrasadas,
         SUM(CASE WHEN ${SQL_ABERTA} AND prazo_interno = ? THEN 1 ELSE 0 END) AS hoje,
         SUM(CASE WHEN concluida_em >= date('now','-30 day') THEN 1 ELSE 0 END) AS concluidas
       FROM tarefas GROUP BY responsavel`
    ).bind(hoje, hoje).all();
    const por = Object.fromEntries(results.map((r) => [r.responsavel, r]));
    const linhas = usuarios
      .map((u) => {
        const r = por[u.email] || { abertas: 0, atrasadas: 0, hoje: 0, concluidas: 0 };
        const total = (r.concluidas || 0) + (r.atrasadas || 0) || 1;
        return `<tr><td>${esc(u.nome)}</td><td class="n">${r.abertas || 0}</td>
          <td class="n ${r.atrasadas ? "verm" : ""}">${r.atrasadas || 0}</td><td class="n">${r.hoje || 0}</td>
          <td class="n">${r.concluidas || 0}</td>
          <td><div class="barra"><span style="width:${(100 * (r.concluidas || 0)) / total}%;background:var(--azul)"></span><span style="width:${(100 * (r.atrasadas || 0)) / total}%;background:var(--alerta)"></span></div></td></tr>`;
      })
      .join("");
    porColab = `<div class="painel"><h2>Por colaborador</h2><div class="sub">Abertas, atrasadas e concluídas nos últimos 30 dias</div>
      <table><tr><th>Colaborador</th><th style="text-align:right">Abertas</th><th style="text-align:right">Atrasadas</th>
      <th style="text-align:right">Hoje</th><th style="text-align:right">Concluídas</th><th>Concluídas × atrasadas</th></tr>${linhas}</table></div>`;
  }

  // Próximos prazos
  const { results: proximas } = await env.DB.prepare(
    `SELECT * FROM tarefas WHERE ${SQL_ABERTA}${filtro} ORDER BY prazo_interno IS NULL, prazo_interno LIMIT 12`
  ).bind(...p).all();
  const listaProx = proximas
    .map((t) => {
      const cl = t.prazo_interno && t.prazo_interno < hoje ? "atrasada" : t.prazo_interno === hoje ? "hoje" : "";
      return `<div class="item ${cl}"><a href="/tarefas/${t.id}"><strong>${esc(t.peca || t.titulo)}</strong></a> · ${esc(t.processo || "")}
        <div class="quando">${t.prazo_interno ? "Prazo interno " + esc(formatarData(t.prazo_interno)) : "Sem prazo"} · ${esc(nomes[t.responsavel] || "")} · ${esc(t.coluna)}</div></div>`;
    })
    .join("");

  // Atividades do escritório
  const { results: evs } = await env.DB.prepare(
    `SELECT e.*, t.peca, t.titulo, t.processo FROM eventos e LEFT JOIN tarefas t ON t.id = e.tarefa_id
     ${admin ? "" : "WHERE t.responsavel = ? OR e.usuario = ?"} ORDER BY e.id DESC LIMIT 15`
  ).bind(...(admin ? [] : [usuario.email, usuario.email])).all();
  const verbo = (e) =>
    e.acao === "criada" ? "criou" : e.acao === "aprovou" ? "aprovou" : `moveu para ${e.para}`;
  const listaEv = evs
    .map((e) => `<div class="item"><strong>${esc(nomes[e.usuario] || e.usuario)}</strong> ${esc(verbo(e))}
      <em>${esc(e.peca || e.titulo || "")}</em> ${esc(e.processo || "")}<div class="quando">${esc(formatarData(e.em))} ${esc(String(e.em).slice(11, 16))} UTC</div></div>`)
    .join("");

  const corpo = `${kpis}
    ${porColab}
    <div class="grade">
      <div class="painel"><h2>${admin ? "Próximos prazos do escritório" : "Meus próximos prazos"}</h2><div class="sub">Ordenados pelo prazo interno</div>
        ${listaProx || '<p class="vazio">Nenhuma tarefa aberta.</p>'}</div>
      <div class="painel"><h2>Atividades do escritório</h2><div class="sub">Últimas movimentações</div>
        ${listaEv || '<p class="vazio">Nenhuma atividade ainda.</p>'}</div>
    </div>`;
  return pagina({
    titulo: `Olá, ${usuario.nome}`,
    subtitulo: "A gente resolve.",
    usuario,
    ativo: "inicio",
    corpo,
    contadores: await contadores(env, usuario),
  });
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
  const pecas = await listarPecas(env.DB);
  // Carga atual de prazos abertos por pessoa, para sugerir o fixo com a pauta mais leve.
  const { results: cargaR } = await env.DB.prepare(`SELECT responsavel r, COUNT(*) n FROM tarefas WHERE quadro = 'prazos' AND coluna != 'Protocolado' GROUP BY 1`).all();
  const carga = Object.fromEntries(cargaR.map((x) => [x.r, x.n]));
  const nomesU = Object.fromEntries(usuarios.map((u) => [u.email, u.nome]));
  const fixos = (regra) => String(regra?.responsavel || "").split(",").map((e) => e.trim()).filter(Boolean);
  const datalistPecas = `<datalist id="lista-pecas">${[...pecas.map((x) => x.nome), SEM_PROVIDENCIA, VERIFICAR_SIGILOSO].map((n) => `<option value="${esc(n)}"></option>`).join("")}</datalist>`;

  const cards = results
    .map((p) => {
      const ia = p.ia_json ? JSON.parse(p.ia_json) : null;
      const sugerida = ia?.peca_sugerida || "";
      const regra = regraDaPeca(sugerida, pecas);
      const lista = fixos(regra).map((e) => (e === "leitor" ? usuario.email : e)).filter((e) => nomesU[e]);
      const responsavelPadrao = lista.length ? [...lista].sort((a, b) => (carga[a] || 0) - (carga[b] || 0))[0] : usuario.email;
      const dicaFixos = lista.length ? `Fixo(s) no POP: ${lista.map((e) => `${esc(nomesU[e])} (${carga[e] || 0} abertos)`).join(", ")}. Pode trocar para adequar a pauta.` : "";
      const prazoPadrao = regra && regra.dias && p.data_publicacao ? somarDiasUteis(p.data_publicacao, regra.dias, feriados, false) : "";
      const etiquetas = (ia?.etiquetas || []).map((e) => `<span class="tag">${esc(e)}</span>`).join("");
      const statusTag =
        p.status === "confirmada"
          ? `<span class="tag ocre">confirmada</span>`
          : p.status === "sem_providencia"
          ? `<span class="tag">sem providência</span>`
          : "";

      const linhaProv = (tipo, peca, resp, prazoSug) => `<div class="prov" style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end;border-left:3px solid var(--ocre);padding:6px 0 6px 10px;margin:6px 0">
          <label>Tipo<select name="tipo[]">${[["prazo", "Prazo"], ["audiencia", "Audiência"], ["tarefa", "Tarefa"]].map(([v, r]) => `<option value="${v}" ${v === tipo ? "selected" : ""}>${r}</option>`).join("")}</select></label>
          <label style="flex:1 1 260px">Peça / providência<input name="peca[]" list="lista-pecas" value="${esc(peca)}" placeholder="Escolha da lista ou digite uma nova"></label>
          <label>Responsável<select name="responsavel[]">${opcoesUsuarios(usuarios, resp)}</select></label>
          <label>Prazo legal (fatal)<input type="date" name="prazo_legal[]"></label>
          <label><span class="rot-data">${tipo === "audiencia" ? "Data da audiência" : "Protocolar até (sugerido)"}</span><input type="date" name="prazo_interno[]" value="${esc(prazoSug)}"></label>
          <label>Hora<input type="time" name="hora[]"></label>
          <button type="button" class="claro rem-prov" title="Remover esta providência">✕</button></div>`;
      const formulario =
        p.status === "nova" && podeLer
          ? `<form method="post" action="/publicacoes/${esc(p.id)}/confirmar" class="form-prov">
              ${dicaFixos ? `<div class="meta" style="font-size:12px">${dicaFixos}</div>` : ""}
              <div class="provs">${linhaProv("prazo", sugerida, responsavelPadrao, prazoPadrao)}</div>
              <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px">
                <button type="button" class="claro add-prov">+ Outra providência</button>
                <button type="button" class="claro kit-aud" title="Audiência, orientar cliente ou contratar correspondente, pedido de cancelamento e réplica">+ Kit audiência</button>
                <button class="ocre">Confirmar e criar</button>
              </div>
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
        <div><a href="/processos/${esc(p.processo)}"><strong>${esc(p.processo_mascara || p.processo)}</strong></a> · ${esc(p.classe)} · ${esc(p.tipo_comunicacao)}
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

  const corpo = `
    <div class="aviso">Prazos calculados pelo sistema são <strong>sugeridos</strong> e devem ser conferidos.
    Contagem em dias úteis a partir da data de publicação, com feriados de referência do TJSP e recesso de 20/12 a 20/01.</div>
    <div class="filtros">
      <a href="/publicacoes?filtro=novas" class="${filtro !== "todas" ? "ativo" : ""}">A confirmar (${contagem?.n || 0})</a>
      <a href="/publicacoes?filtro=todas" class="${filtro === "todas" ? "ativo" : ""}">Todas</a>
      ${ADMIN(usuario) ? `<form method="post" action="/captura" style="margin:0"><button>Buscar no DJEN agora</button></form>` : ""}
      <span class="meta">${contagem?.sem_ia ? `${contagem.sem_ia} aguardando classificação da IA · ` : ""}
      ${ultima ? `Última busca: ${esc(ultima.inicio)} UTC · ${esc(ultima.resultado)}` : "Nenhuma busca feita ainda."}</span>
    </div>
    ${datalistPecas}
    <script>
    (function(){
      var resp=${JSON.stringify(Object.fromEntries(pecas.map((x) => [x.nome, (fixos(x).map((e) => (e === "leitor" ? usuario.email : e)).filter((e) => nomesU[e]).sort((a, b) => (carga[a] || 0) - (carga[b] || 0))[0]) || usuario.email])))};
      var KIT=[["audiencia","Audiência"],["tarefa","Orientar cliente sobre a audiência / contratar advogado correspondente"],["prazo","Cancelamento de audiência JEC"],["prazo","Réplica JEC (1 dia útil antes da audiência)"]];
      function nova(form,tipo,peca){var base=form.querySelector('.prov');var n=base.cloneNode(true);n.querySelectorAll('input').forEach(function(i){i.value=''});
        n.querySelector('[name="tipo[]"]').value=tipo;n.querySelector('[name="peca[]"]').value=peca;if(resp[peca])n.querySelector('[name="responsavel[]"]').value=resp[peca];
        ajusta(n);form.querySelector('.provs').appendChild(n);}
      function ajusta(l){var a=l.querySelector('[name="tipo[]"]').value==='audiencia';l.querySelector('.rot-data').textContent=a?'Data da audiência':'Protocolar até (sugerido)';}
      document.addEventListener('click',function(e){var f=e.target.closest('.form-prov');if(!f)return;
        if(e.target.classList.contains('add-prov'))nova(f,'prazo','');
        if(e.target.classList.contains('kit-aud'))KIT.forEach(function(k){nova(f,k[0],k[1])});
        if(e.target.classList.contains('rem-prov')){var ls=f.querySelectorAll('.prov');if(ls.length>1)e.target.closest('.prov').remove();}});
      document.addEventListener('change',function(e){var l=e.target.closest('.prov');if(!l)return;
        if(e.target.name==='tipo[]')ajusta(l);
        if(e.target.name==='peca[]'&&resp[e.target.value])l.querySelector('[name="responsavel[]"]').value=resp[e.target.value];});
    })();
    </script>
    <p class="meta">Use "+ Outra providência" quando a publicação pedir mais de uma ação, e "+ Kit audiência" para criar de uma vez a audiência, a orientação ao cliente, o pedido de cancelamento e a réplica. Peça que não está na lista: digite o nome. Ela é criada e fica em suspenso em Administração para definir responsável e prazo do POP.</p>
    ${cards || '<p class="vazio">Nenhuma publicação nesta lista.</p>'}`;
  return pagina({ titulo: "Publicações", subtitulo: "Captura diária do DJEN", usuario, ativo: "publicacoes", corpo, contadores: await contadores(env, usuario) });
}

async function confirmarPublicacao(env, usuario, id, form) {
  if (!PODE_LER(usuario)) return paginaErro("Somente quem lê as publicações pode confirmar.");
  const pub = await env.DB.prepare("SELECT * FROM publicacoes WHERE id = ?").bind(id).first();
  if (!pub || pub.status !== "nova") return redirecionar("/publicacoes");
  const col = (k) => form.getAll(k).map((v) => String(v || "").trim());
  const tipos = col("tipo[]"), pecasF = col("peca[]"), resps = col("responsavel[]"), legais = col("prazo_legal[]"), internos = col("prazo_interno[]"), horas = col("hora[]");
  const linhas = pecasF.map((peca, i) => ({ tipo: ["prazo", "audiencia", "tarefa"].includes(tipos[i]) ? tipos[i] : "prazo", peca, resp: resps[i] || usuario.email,
    legal: /^\d{4}-\d{2}-\d{2}$/.test(legais[i]) ? legais[i] : null, interno: /^\d{4}-\d{2}-\d{2}$/.test(internos[i]) ? internos[i] : "", hora: /^\d{2}:\d{2}$/.test(horas[i]) ? horas[i] : null }))
    .filter((l) => l.peca);
  if (!linhas.length) return paginaErro("Informe ao menos uma providência.", 400);
  if (linhas.length === 1 && linhas[0].peca === SEM_PROVIDENCIA) return marcarSemProvidencia(env, usuario, id);

  const feriados = await carregarFeriados(env.DB);
  const pecas = await listarPecas(env.DB, true);
  const audiencia = linhas.find((l) => l.tipo === "audiencia" && l.interno);
  const erros = [];
  for (const l of linhas) {
    if (l.peca === SEM_PROVIDENCIA) { erros.push('"Sem providência" não pode ser combinada com outras providências.'); continue; }
    if (l.tipo === "audiencia") { if (!l.interno) erros.push(`Informe a data da audiência (${l.peca}).`); continue; }
    if (l.tipo === "tarefa") { l.interno ||= audiencia ? diaUtilAnteriorDe(audiencia.interno, feriados) : proximoUtil(feriados); continue; }
    let regra = regraDaPeca(l.peca, pecas);
    if (!regra && l.peca !== VERIFICAR_SIGILOSO) {
      await env.DB.prepare("INSERT OR IGNORE INTO pecas (nome, responsavel, dias, validacao, pendente, criado_por) VALUES (?, 'leitor', NULL, 1, 1, ?)")
        .bind(l.peca.slice(0, 120), usuario.email).run();
      regra = { nome: l.peca, responsavel: "leitor", dias: null, validacao: true };
    }
    l.regra = regra;
    // Providência vinculada à audiência (ex.: réplica JEC 1 dia útil antes): o fatal é a data da audiência.
    if (!l.legal && audiencia && /antes da audi[eê]ncia|cancelamento de audi[eê]ncia/i.test(l.peca)) l.legal = audiencia.interno;
    if (!l.interno && regra?.dias && pub.data_publicacao) l.interno = somarDiasUteis(pub.data_publicacao, regra.dias, feriados, false);
    l.interno = ajustarPrazoInterno(l.interno, l.legal, feriados);
    if (!l.interno) erros.push(`"${l.peca}": informe o prazo legal ou a data de protocolo (sem prazo automático no POP).`);
  }
  if (erros.length) return paginaErro(erros.join(" "), 400);

  const proc = pub.processo_mascara || pub.processo;
  for (const l of linhas) {
    const quadro = l.tipo === "audiencia" ? "audiencias" : l.tipo === "tarefa" ? "tarefas" : "prazos";
    const coluna = QUADROS[quadro].colunas[0];
    const res = await env.DB.prepare(
      `INSERT INTO tarefas (quadro, coluna, titulo, peca, processo, publicacao_id, responsavel, prazo_interno, prazo_legal, hora, exige_validacao, criada_por)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(quadro, coluna, `${l.peca} · ${proc || ""}`, l.peca, proc, pub.id, l.resp, l.interno, l.legal, l.hora,
      quadro === "prazos" && l.regra?.validacao ? 1 : 0, usuario.email).run();
    await registrarEvento(env.DB, res.meta.last_row_id, usuario.email, "criada", null, coluna);
    if (quadro === "prazos") await aplicarRotinaCalculo(env.DB, res.meta.last_row_id, usuario.email);
  }
  await env.DB.prepare("UPDATE publicacoes SET status = 'confirmada', confirmada_por = ?, confirmada_em = datetime('now') WHERE id = ?")
    .bind(usuario.email, id).run();
  return redirecionar("/publicacoes");
}

const diaUtilAnteriorDe = (d, f) => diaUtilAnterior(d, f, false);
const proximoUtil = (f) => proximoDiaUtil(hojeSP(), f, false);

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
      await aplicarEtiquetas(env.DB, pub.processo, r.etiquetas);
    } catch (e) {
      await env.DB.prepare("UPDATE publicacoes SET ia_erro = ? WHERE id = ?").bind(String(e.message).slice(0, 300), id).run();
    }
  }
  return redirecionar(`/publicacoes/${encodeURIComponent(id)}`);
}

async function rodarCaptura(env, origem, limiteIa) {
  let resultado;
  try {
    const c = await capturarDjen(env);
    const ia = await classificarPendentes(env, limiteIa);
    const pt = await preencherPartesEClientes(env.DB);
    resultado = `${c.encontradas} encontradas, ${c.novas} novas, ${ia.classificadas} classificadas pela IA, ${pt.partes} processos com partes preenchidas, ${pt.clientes} clientes vinculados`;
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
              ? `<form method="post" action="/tarefas/${t.id}/aprovar"><input type="hidden" name="volta" value="${esc(url.pathname + url.search)}"><button class="ocre">Aprovar peça</button></form>`
              : "";
          return `<div class="tarefa ${classe}">
            <a href="/tarefas/${t.id}" style="text-decoration:none"><strong>${esc(t.peca || t.titulo)}</strong></a><br>
            ${esc(t.processo || "")}
            <div class="meta">${esc(nomes[t.responsavel] || t.responsavel || "sem responsável")}
              ${t.prazo_interno ? ` · ${chave === "prazos" ? "protocolar até" : "prazo interno"} ${esc(formatarData(t.prazo_interno))}` : ""}
              ${t.prazo_legal ? ` · legal ${esc(formatarData(t.prazo_legal))}` : ""}</div>
            ${t.exige_validacao ? (t.aprovada_por ? '<span class="tag ocre">aprovada pelo Dr. Diego</span>' : '<span class="tag">valida Dr. Diego</span>') : ""}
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
    usuario.papel !== "leitura" && (chave !== "prazos" || EDITOR(usuario))
      ? `<details><summary>+ Nova tarefa neste quadro</summary>
        <form class="linha" method="post" action="/tarefas">
          <input type="hidden" name="quadro" value="${chave}">
          <label>Título<input name="titulo" required placeholder="${chave === "iniciais" ? "Inicial · nome do cliente" : chave === "audiencias" ? "Audiência JEC · cliente" : "Descrição"}"></label>
          <label>Processo<input name="processo" placeholder="opcional"></label>
          <label>Responsável<select name="responsavel">${opcoesUsuarios(usuarios, usuario.email)}</select></label>
          <label>${chave === "audiencias" ? "Data da audiência" : "Prazo interno"}<input type="date" name="prazo_interno"></label>
          <label>Observações<input name="observacoes" placeholder="opcional"></label>
          <button class="ocre">Criar</button>
        </form></details>`
      : "";

  const corpo = `
    <div class="filtros">${filtro}</div>
    ${nova}
    <div class="kanban" style="grid-template-columns:repeat(${quadro.colunas.length},1fr)">${colunas}</div>`;
  return pagina({ titulo: quadro.titulo, subtitulo: "Gestão kanban", usuario, ativo: chave, corpo, contadores: await contadores(env, usuario) });
}

async function moverTarefa(env, usuario, id, form) {
  const t = await env.DB.prepare("SELECT * FROM tarefas WHERE id = ?").bind(id).first();
  const volta = String(form.get("volta") || "/kanban");
  if (!t) return redirecionar(volta);
  if (!ADMIN(usuario) && t.responsavel !== usuario.email) return paginaErro("Você só pode mover as suas tarefas.");
  const quadro = QUADROS[t.quadro];
  const destino = String(form.get("coluna") || "");
  if (!quadro.colunas.includes(destino)) return redirecionar(volta);
  if (!podeIrPara(t.quadro, t.coluna, destino)) return paginaErro("O prazo segue as colunas na ordem: A fazer, Em andamento, Revisão e Protocolado.", 400);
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
  const chave = QUADROS[form.get("quadro")] ? String(form.get("quadro")) : "tarefas";
  const volta = String(form.get("volta") || "");
  const destino = volta.startsWith("/") && !volta.startsWith("//") ? volta : `/kanban?quadro=${chave}`;
  if (chave === "prazos" && !EDITOR(usuario)) return paginaErro("Somente quem lê publicações ou os advogados abrem prazos.");
  const titulo = String(form.get("titulo") || "").trim();
  if (!titulo) return redirecionar(destino);
  const data = (k) => (/^\d{4}-\d{2}-\d{2}$/.test(form.get(k) || "") ? String(form.get(k)) : null);
  const hora = /^\d{2}:\d{2}$/.test(form.get("hora") || "") ? String(form.get("hora")) : null;
  // Estagiário só cria para si; admin e advogado atribuem a qualquer um.
  const responsavel = ["admin", "advogado"].includes(usuario.papel) ? String(form.get("responsavel") || usuario.email) : usuario.email;
  const validacao = chave === "prazos" && form.get("exige_validacao") ? 1 : 0;
  const legal = data("prazo_legal");
  const interno = chave === "prazos" ? ajustarPrazoInterno(data("prazo_interno"), legal, await carregarFeriados(env.DB)) : data("prazo_interno");
  const res = await env.DB.prepare(
    `INSERT INTO tarefas (quadro, coluna, titulo, peca, processo, responsavel, prazo_interno, hora, prazo_legal, exige_validacao, observacoes, criada_por)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(chave, QUADROS[chave].colunas[0], titulo, titulo, String(form.get("processo") || "").trim() || null, responsavel,
      interno, hora, legal, validacao, String(form.get("observacoes") || "").trim() || null, usuario.email)
    .run();
  await registrarEvento(env.DB, res.meta.last_row_id, usuario.email, "criada", null, QUADROS[chave].colunas[0]);
  await aplicarRotinaCalculo(env.DB, res.meta.last_row_id, usuario.email);
  return redirecionar(destino);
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
      if (url.pathname === "/uso") {
        // Conta no máximo 1 minuto a cada 50 s por pessoa, mesmo com várias abas abertas.
        const agora = Date.now();
        const r = await env.DB.prepare("INSERT INTO uso_ultimo (email, ts) VALUES (?, ?) ON CONFLICT(email) DO UPDATE SET ts = excluded.ts WHERE uso_ultimo.ts <= ?")
          .bind(usuario.email, agora, agora - 50000).run();
        if (r.meta.changes) {
          const sp = new Date(agora - 3 * 3600_000);
          await env.DB.prepare("INSERT INTO uso (email, dia, hora, minutos) VALUES (?, ?, ?, 1) ON CONFLICT(email, dia, hora) DO UPDATE SET minutos = minutos + 1")
            .bind(usuario.email, sp.toISOString().slice(0, 10), sp.getUTCHours()).run();
        }
        return new Response(null, { status: 204 });
      }
      if (usuario.papel === "leitura") return paginaErro("Seu perfil é somente leitura.");
      const form = await request.formData().catch(() => new FormData());
      let m;
      if (url.pathname === "/jurisprudencia") {
        try {
          const id = await pesquisar(env, usuario, form);
          return redirecionar(`/jurisprudencia?id=${id}`);
        } catch (e) {
          return redirecionar(`/jurisprudencia?erro=${encodeURIComponent(e.message)}`);
        }
      }
      if (url.pathname === "/jurimetria/extrair") {
        if (!ADMIN(usuario)) return paginaErro("Somente administradores.");
        await extrairJurimetriaPendentes(env, 40);
        return redirecionar("/indicadores?aba=jurimetria");
      }
      if (url.pathname === "/admin/eproc-lista") {
        if (!ADMIN(usuario)) return paginaErro("Somente administradores.");
        const arq = form.get("arquivo");
        if (!arq || typeof arq === "string") return redirecionar(`/admin?msg=${encodeURIComponent("Envie o arquivo .html da lista.")}#tribunais`);
        const bytes = new Uint8Array(await arq.arrayBuffer());
        let html = new TextDecoder("utf-8").decode(bytes);
        if (/charset=["']?(iso-8859-1|windows-1252)/i.test(html.slice(0, 3000)) || html.includes("\ufffd")) html = new TextDecoder("windows-1252").decode(bytes);
        const linhas = lerPendentes(html);
        const novas = await gravarPendentes(env.DB, linhas, String(form.get("grau") || "1º grau"));
        return redirecionar(`/admin?msg=${encodeURIComponent(`Lista do eproc: ${linhas.length} intimações lidas, ${novas} novas em Publicações (☁️).`)}#tribunais`);
      }
      if (url.pathname === "/admin/datajud") {
        if (!ADMIN(usuario)) return paginaErro("Somente administradores.");
        const novaChave = String(form.get("chave") || "").trim();
        if (novaChave) await env.DB.prepare("INSERT INTO config (chave, valor) VALUES ('datajud_chave', ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor").bind(novaChave.slice(0, 200)).run();
        let msg = novaChave ? "Chave pública do DataJud atualizada." : "";
        if (form.get("rodar")) {
          const d = await sincronizarDataJud(env, 40);
          msg += ` Andamentos: ${d.consultados} processos consultados, ${d.atualizados} com andamentos, ${d.novos} andamentos novos, ${d.semDados} sem dados no DataJud, ${d.falhas} falhas.`;
        }
        return redirecionar(`/admin?msg=${encodeURIComponent(msg.trim())}#datajud`);
      }
      if (url.pathname === "/admin/impulso") {
        if (!ADMIN(usuario)) return paginaErro("Somente administradores.");
        let msg = await salvarConfig(env.DB, form);
        if (form.get("rodar")) { const r = await gerarTarefasImpulso(env, hojeSP()); msg += ` ${r.criadas} tarefa(s) criada(s) agora.${r.aviso ? " " + r.aviso : ""}`; }
        return redirecionar(`/admin?msg=${encodeURIComponent(msg)}#impulso`);
      }
      if (url.pathname === "/admin/peca") {
        if (!ADMIN(usuario)) return paginaErro("Somente administradores.");
        return redirecionar(`/admin?msg=${encodeURIComponent(await salvarPeca(env, form, usuario))}#pecas`);
      }
      if (url.pathname === "/admin/importar-astrea") {
        if (!ADMIN(usuario)) return paginaErro("Somente administradores.");
        const arq = form.get("arquivo");
        if (!arq || typeof arq !== "object" || !arq.size) return redirecionar("/admin?msg=" + encodeURIComponent("Selecione a planilha."));
        let msg;
        try {
          const linhas = await lerPlanilha(await arq.arrayBuffer());
          const r = await importarAstrea(env.DB, linhas);
          const pt = await preencherPartesEClientes(env.DB, 400);
          msg = `Importação concluída: ${r.lidas} linhas lidas, ${r.novos} processos novos, ${r.atualizados} já existentes completados, ${r.clientes} clientes criados, ${r.mesclados} linhas repetidas mescladas, ${r.vinculados} incidentes vinculados ao principal (vínculo automático, conferir), ${r.casos || 0} casos cadastrados${r.casosExistentes ? ` (${r.casosExistentes} já existiam)` : ""}.${pt.partes ? ` ${pt.partes} processos tiveram partes completadas pelas publicações.` : ""}`
            + (r.ignorados.length ? `\nNão importados (${r.ignorados.length}):\n- ${r.ignorados.join("\n- ")}` : "");
        } catch (e) {
          msg = `Falha na importação: ${e.message}`;
        }
        return redirecionar(`/admin?msg=${encodeURIComponent(msg.slice(0, 3000))}`);
      }
      if (["/admin/usuario", "/admin/sincronizar", "/admin/etiqueta"].includes(url.pathname)) {
        if (!ADMIN(usuario)) return paginaErro("Somente administradores.");
        const msg =
          url.pathname === "/admin/usuario" ? await salvarUsuario(env, form, usuario)
          : url.pathname === "/admin/etiqueta" ? await salvarEtiquetaAdmin(env, form)
          : await sincronizarCloudflare(env);
        return redirecionar(`/admin?msg=${encodeURIComponent(msg)}`);
      }
      if ((m = url.pathname.match(/^\/publicacoes\/([^/]+)\/confirmar$/))) return confirmarPublicacao(env, usuario, m[1], form);
      if ((m = url.pathname.match(/^\/publicacoes\/([^/]+)\/(tratamento|remover-tratamento|concluir)$/))) {
        if (!PODE_LER(usuario)) return paginaErro("Somente quem lê as publicações pode tratá-las.");
        const pid = decodeURIComponent(m[1]);
        let erro = null;
        if (m[2] === "tratamento") erro = await adicionarTratamento(env, usuario, pid, form, criarHistorico);
        if (m[2] === "remover-tratamento") await removerTratamento(env, usuario, pid, form);
        if (m[2] === "concluir") { erro = await concluirPublicacao(env, usuario, pid); if (!erro) return redirecionar("/publicacoes"); }
        return redirecionar(`/publicacoes/${encodeURIComponent(pid)}${erro ? `?erro=${encodeURIComponent(erro)}` : ""}`);
      }
      if ((m = url.pathname.match(/^\/publicacoes\/([^/]+)\/sem-providencia$/))) return marcarSemProvidencia(env, usuario, m[1]);
      if ((m = url.pathname.match(/^\/publicacoes\/([^/]+)\/classificar$/))) return classificarUma(env, usuario, m[1]);
      if ((m = url.pathname.match(/^\/tarefas\/(\d+)\/mover$/))) return moverTarefa(env, usuario, Number(m[1]), form);
      if ((m = url.pathname.match(/^\/tarefas\/(\d+)\/aprovar$/))) return aprovarTarefa(env, usuario, Number(m[1]), form);
      if ((m = url.pathname.match(/^\/tarefas\/(\d+)\/comentar$/))) {
        const erro = await comentar(env, usuario, Number(m[1]), form);
        if (erro) return paginaErro(erro, 400);
        return redirecionar(`/tarefas/${m[1]}?aba=comentarios${form.get("modal") ? "&modal=1" : ""}`);
      }
      if ((m = url.pathname.match(/^\/tarefas\/(\d+)\/(alterar|item)$/))) {
        const erro = m[2] === "alterar" ? await alterarTarefa(env, usuario, Number(m[1]), form) : await itemTarefa(env, usuario, Number(m[1]), form);
        if (erro) return paginaErro(erro, 400);
        const volta = String(form.get("volta") || "");
        return redirecionar(volta.startsWith(`/tarefas/${m[1]}`) ? volta : `/tarefas/${m[1]}`);
      }
      if (url.pathname === "/tarefas") return criarTarefa(env, usuario, form);
      const volta = String(form.get("volta") || "");
      const editor = EDITOR(usuario);
      if ((m = url.pathname.match(/^\/processos\/(\d+)\/(editar|etiquetas|cliente|responsavel|criar-cliente|vincular-principal|adicionar-incidente|desvincular|encerrar|reabrir|atividade|historico)$/))) {
        const [, num, acao] = m;
        // Estagiários e demais perfis (exceto somente leitura) também operam a pasta nestes pontos.
        const operar = ["etiquetas", "encerrar", "reabrir", "vincular-principal", "adicionar-incidente", "desvincular", "historico", "atividade"].includes(acao);
        if (!editor && !operar) return paginaErro("Sem permissão.");
        if (acao === "atividade" && form.get("tipo") === "prazo" && !editor) return paginaErro("Somente quem lê publicações ou os advogados abrem prazos.");
        if (acao === "editar") await editarProcesso(env, num, form);
        if (acao === "etiquetas") await salvarEtiquetas(env, num, form);
        if (acao === "cliente") {
          if (form.get("cliente_id")) await definirCliente(env, num, Number(form.get("cliente_id")));
          else await vincularClientePorCampo(env, num, form.get("cliente"));
        }
        if (acao === "responsavel") await definirResponsavel(env, num, String(form.get("responsavel") || ""));
        if (acao === "criar-cliente") {
          const p = await env.DB.prepare("SELECT polo_ativo FROM processos WHERE numero = ?").bind(num).first();
          const f = new FormData();
          f.set("nome", nomeDoAutor(p?.polo_ativo));
          const id = await criarCliente(env, f);
          if (id) await definirCliente(env, num, id);
        }
        if (acao === "vincular-principal") await vincularPrincipal(env, num, form.get("principal"));
        if (acao === "adicionar-incidente") await adicionarIncidente(env, num, form.get("incidente"));
        if (acao === "desvincular") await desvincular(env, num);
        if (acao === "encerrar") await encerrar(env, num, form);
        if (acao === "reabrir") await reabrir(env, num);
        if (acao === "atividade") {
          const id = await criarAtividade(env, usuario, num, form);
          if (id) { await registrarEvento(env.DB, id, usuario.email, "criada", null, "nova"); await aplicarRotinaCalculo(env.DB, id, usuario.email); }
        }
        if (acao === "historico") await criarHistorico(env, usuario, num, form);
        return redirecionar(volta.startsWith("/") ? volta.replace(/[?&]novo=[^&#]*/, "") : `/processos/${num}`);
      }
      if (url.pathname === "/processos/preencher-partes") {
        if (!editor) return paginaErro("Sem permissão.");
        let total = { partes: 0, clientes: 0 };
        for (let i = 0; i < 4; i++) {
          const r = await preencherPartesEClientes(env.DB, 400);
          total.partes += r.partes; total.clientes += r.clientes;
          if (!r.partes && !r.clientes) break;
        }
        return redirecionar(`/processos?msg=${encodeURIComponent(`${total.partes} processos com partes preenchidas e ${total.clientes} clientes vinculados automaticamente. Confira os marcados como "automático".`)}`);
      }
      if (url.pathname === "/processos/novo") {
        if (!editor) return paginaErro("Sem permissão.");
        const num = await criarPasta(env, form, usuario);
        return redirecionar(num ? `/processos/${num}` : "/processos");
      }
      if (url.pathname === "/clientes") {
        if (!editor) return paginaErro("Sem permissão.");
        const id = await criarCliente(env, form);
        return redirecionar(id ? `/clientes/${id}` : "/clientes");
      }
      if (url.pathname === "/clientes/vincular-automatico") {
        if (!editor) return paginaErro("Sem permissão.");
        await vincularAutomatico(env);
        return redirecionar("/clientes");
      }
      if ((m = url.pathname.match(/^\/clientes\/(\d+)\/(editar|vincular-numero)$/))) {
        if (!editor) return paginaErro("Sem permissão.");
        const id = Number(m[1]);
        if (m[2] === "editar") await editarCliente(env, id, form);
        if (m[2] === "vincular-numero") {
          const num = soDigitos(form.get("numero"));
          if (num) {
            await env.DB.prepare("INSERT OR IGNORE INTO processos (numero) VALUES (?)").bind(num).run();
            await definirCliente(env, num, id);
          }
        }
        return redirecionar(`/clientes/${id}`);
      }
      if (url.pathname === "/captura") {
        if (!ADMIN(usuario)) return paginaErro("Somente administradores.");
        await rodarCaptura(env, `manual: ${usuario.email}`, 5);
        return redirecionar("/publicacoes");
      }
      return paginaErro("Ação não encontrada.", 404);
    }

    if (url.pathname === "/") return telaInicio(env, usuario);
    let mp;
    if (url.pathname === "/publicacoes") {
      const usuarios = await listaUsuarios(env.DB);
      const corpo = await telaListaPublicacoes(env, usuario, url, usuarios);
      return pagina({ titulo: "Publicações", subtitulo: "Captura diária do DJEN", usuario, ativo: "publicacoes", corpo, contadores: await contadores(env, usuario) });
    }
    if (url.pathname === "/publicacoes/exportar") return exportarPublicacoes(env, url);
    if ((mp = url.pathname.match(/^\/publicacoes\/([^/]+)$/))) {
      const usuarios = await listaUsuarios(env.DB);
      const r = await telaPublicacao(env, usuario, decodeURIComponent(mp[1]), usuarios, PODE_LER(usuario), ["prazo", "audiencia", "tarefa", "evento", "historico", "kit", "liminar"].includes(url.searchParams.get("novo")) ? url.searchParams.get("novo") : "");
      if (!r) return paginaErro("Publicação não encontrada.", 404);
      const erro = url.searchParams.get("erro");
      return pagina({ titulo: r.titulo, subtitulo: "Tratamento da publicação", usuario, ativo: "publicacoes", corpo: (erro ? `<div class="alerta">${esc(erro.slice(0, 400))}</div>` : "") + r.corpo, contadores: await contadores(env, usuario) });
    }
    if (url.pathname === "/kanban") return telaKanban(env, usuario, url);
    if (url.pathname === "/processos") {
      const corpo = await telaProcessos(env, url);
      return pagina({ titulo: "Processos e casos", subtitulo: "Uma pasta por processo", usuario, ativo: "processos", corpo, contadores: await contadores(env, usuario) });
    }
    if ((mp = url.pathname.match(/^\/processos\/(\d+)$/))) {
      const usuarios = await listaUsuarios(env.DB);
      const r = await telaProcesso(env, mp[1], usuarios, usuario, EDITOR(usuario),
        url.searchParams.get("aba") || "resumo", url.searchParams.get("novo") || "");
      if (!r) return paginaErro("Processo não encontrado.", 404);
      return pagina({ titulo: r.titulo, subtitulo: "Pasta do processo", usuario, ativo: "processos", corpo: r.corpo, contadores: await contadores(env, usuario) });
    }
    if ((mp = url.pathname.match(/^\/tarefas\/(\d+)$/))) {
      const usuarios = await listaUsuarios(env.DB);
      const nomes = Object.fromEntries(usuarios.map((u) => [u.email, u.nome]));
      const modal = url.searchParams.get("modal") === "1";
      const r = await telaTarefa(env, usuario, Number(mp[1]), url.searchParams.get("aba") || "atividades", nomes, modal, hojeSP());
      if (r.erro) return paginaErro(r.erro, 404);
      if (modal) return paginaModal({ titulo: "", corpo: r.corpo });
      return pagina({ titulo: r.rotulo, subtitulo: "Prazo ou tarefa", usuario, ativo: "prazos", corpo: r.corpo, contadores: await contadores(env, usuario) });
    }
    if ((mp = url.pathname.match(/^\/arquivos\/(\d+)$/))) {
      const r = await baixarArquivo(env, usuario, Number(mp[1]));
      if (r === "proibido") return paginaErro("Sem permissão para este arquivo.");
      return r || paginaErro("Arquivo não encontrado.", 404);
    }
    if (url.pathname === "/admin") {
      if (!ADMIN(usuario)) return paginaErro("Somente administradores.");
      const corpo = await telaAdmin(env, (url.searchParams.get("msg") || "").slice(0, 3000));
      return pagina({ titulo: "Administração", subtitulo: "Equipe, perfis e acesso", usuario, ativo: "admin", corpo, contadores: await contadores(env, usuario) });
    }
    if (url.pathname === "/clientes") {
      const corpo = await telaClientes(env, url);
      return pagina({ titulo: "Clientes", subtitulo: "Cadastro e ações de cada cliente", usuario, ativo: "clientes", corpo, contadores: await contadores(env, usuario) });
    }
    if ((mp = url.pathname.match(/^\/clientes\/(\d+)$/))) {
      const r = await telaCliente(env, Number(mp[1]));
      if (!r) return paginaErro("Cliente não encontrado.", 404);
      return pagina({ titulo: r.titulo, subtitulo: "Ficha do cliente", usuario, ativo: "clientes", corpo: r.corpo, contadores: await contadores(env, usuario) });
    }
    if (url.pathname === "/jurisprudencia") {
      const erro = url.searchParams.get("erro");
      const corpo = (erro ? `<div class="alerta">${esc(erro.slice(0, 300))}</div>` : "") + await telaJurisprudencia(env, url, usuario);
      return pagina({ titulo: "Jurisprudência", subtitulo: "Pesquisa e jurimetria nas bases públicas dos tribunais", usuario, ativo: "jurisprudencia", corpo, contadores: await contadores(env, usuario) });
    }
    if (url.pathname === "/indicadores") {
      const usuarios = await listaUsuarios(env.DB);
      const corpo = await telaIndicadores(env, url, usuario, usuarios, hojeSP());
      return pagina({ titulo: "Indicadores", subtitulo: "Desempenho do escritório e da equipe", usuario, ativo: "indicadores", corpo, contadores: await contadores(env, usuario) });
    }
    if (url.pathname === "/conta") {
      const corpo = `<div class="painel"><h2>Minha conta</h2>
        <dl class="dados" style="display:grid;grid-template-columns:170px 1fr;gap:8px 12px">
          <dt>Nome</dt><dd>${esc(usuario.nome)}</dd>
          <dt>E-mail de acesso</dt><dd>${esc(usuario.email)}</dd>
          <dt>Perfil</dt><dd>${esc(rotuloPerfil(usuario.papel))}</dd>
          <dt>Lê publicações</dt><dd>${usuario.le_publicacoes ? "sim" : "não"}</dd>
          <dt>Valida peças</dt><dd>${usuario.valida_pecas ? "sim" : "não"}</dd>
        </dl>
        <p class="meta" style="margin-top:14px">Para entrar, acesse o endereço do sistema, informe este e-mail e digite o código de 6 dígitos que chega na caixa de entrada. Não há senha.
        ${ADMIN(usuario) ? "Nome, perfil e permissões da equipe são alterados em Administração." : "Para alterar nome ou perfil, fale com um administrador."}</p>
        <div class="filtros" style="margin-top:12px">${ADMIN(usuario) ? '<a href="/admin">Administração</a>' : ""}
          <a href="/cdn-cgi/access/logout" style="background:var(--alerta);color:#fff;border-color:var(--alerta)">Sair do sistema</a></div></div>`;
      return pagina({ titulo: "Minha conta", subtitulo: "Dados de acesso e saída", usuario, ativo: "conta", corpo, contadores: await contadores(env, usuario) });
    }
    if (url.pathname === "/agenda/relatorio") {
      const usuarios = await listaUsuarios(env.DB);
      const r = await relatorioAgenda(env, usuario, url, usuarios, hojeSP(), ADMIN(usuario));
      if (r instanceof Response) return r;
      return pagina({ titulo: "Relatório da agenda", subtitulo: r.subtitulo, usuario, ativo: "agenda", corpo: r.corpo, contadores: await contadores(env, usuario) });
    }
    if (url.pathname === "/agenda") {
      const usuarios = await listaUsuarios(env.DB);
      const corpo = await telaAgenda(env, usuario, url, usuarios, hojeSP(), ADMIN(usuario), EDITOR(usuario));
      return pagina({ titulo: "Agenda", subtitulo: "Prazos, tarefas e audiências", usuario, ativo: "agenda", corpo, contadores: await contadores(env, usuario) });
    }
    return paginaErro("Página não encontrada.", 404);
  },

  async scheduled(_evento, env, ctx) {
    await garantirEsquema(env.DB);
    await rodarCaptura(env, "agendada", 150);
    try {
      const d = await sincronizarDataJud(env, 200);
      await env.DB.prepare("INSERT INTO execucoes (origem, resultado) VALUES ('datajud', ?)").bind(`${d.consultados} consultados, ${d.atualizados} com andamentos, ${d.novos} andamentos novos, ${d.semDados} sem dados, ${d.falhas} falhas`).run();
    } catch (e) {
      await env.DB.prepare("INSERT INTO execucoes (origem, resultado) VALUES ('datajud', ?)").bind(`FALHA: ${String(e.message).slice(0, 200)}`).run();
    }
    try {
      const r = await gerarTarefasImpulso(env, hojeSP());
      if (r.criadas) await env.DB.prepare("INSERT INTO execucoes (origem, resultado) VALUES ('impulso', ?)").bind(`${r.criadas} tarefas de processo parado criadas`).run();
    } catch (e) {
      await env.DB.prepare("INSERT INTO execucoes (origem, resultado) VALUES ('impulso', ?)").bind(`FALHA: ${String(e.message).slice(0, 200)}`).run();
    }
  },
};
