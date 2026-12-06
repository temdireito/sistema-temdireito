// Página da tarefa/prazo: detalhes, comentários com anexo, publicação relacionada e histórico.
import { esc } from "./ui.js";
import { QUADROS, ROTULO_QUADRO, ajustarPrazoInterno, carregarFeriados, dataProtocolo, formatarData, podeIrPara } from "./pop.js";
import { listarEtiquetas, normalizarEtiqueta, tagsHtml } from "./processos.js";
import { registrarEvento } from "./db.js";

const TAMANHO_PARTE = 900_000; // abaixo do limite de tamanho de valor do D1
const TAMANHO_MAXIMO = 10 * 1024 * 1024;
const EXTENSOES = { docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", doc: "application/msword", pdf: "application/pdf" };

const CSS_TAREFA = `
.abas{display:flex;gap:4px;border-bottom:1px solid var(--linha);margin-bottom:16px}
.abas a{padding:10px 16px;text-decoration:none;color:var(--cinza);border-bottom:3px solid transparent;font-size:15px}
.abas a.ativo{color:var(--azul);border-bottom-color:var(--ocre);font-weight:500}
.abas .cont{background:var(--azul);color:#fff;border-radius:9px;font-size:11px;padding:1px 6px;margin-left:4px}
dl.dados{display:grid;grid-template-columns:170px 1fr;gap:8px 12px;margin:0;font-size:14px}
dl.dados dt{color:var(--cinza)}
dl.dados dd{margin:0}
.coment{border-bottom:1px solid #f0ece4;padding:12px 0}
.coment .quem{font-size:13px;color:var(--cinza)}
.anexo{display:inline-block;margin-top:6px;padding:6px 10px;border:1px solid var(--linha);border-radius:6px;background:var(--fundo);text-decoration:none}
.hist{display:grid;grid-template-columns:130px 1fr;gap:6px;padding:9px 0;border-bottom:1px solid #f0ece4;font-size:14px}
.hist .q{color:var(--cinza);font-size:13px}
.ficha{border-left:6px solid var(--azul);padding-left:16px}
.ficha.atrasada{border-left-color:var(--alerta)}
.ficha.concluida{border-left-color:#3B8D5A}
.topo{display:flex;align-items:center;justify-content:space-between}
.topo .rotulo{font-size:13px;text-transform:uppercase;letter-spacing:.06em;color:var(--cinza)}
.icones{display:flex;gap:6px;align-items:center}
.icones>a,.icones summary{text-decoration:none;font-size:17px;padding:4px 7px;border-radius:6px;cursor:pointer;list-style:none;color:var(--azul)}
.icones>a:hover,.icones summary:hover{background:var(--fundo)}
.mais{position:relative}.mais>div{position:absolute;right:0;top:32px;background:#fff;border:1px solid var(--linha);border-radius:8px;box-shadow:0 8px 20px rgba(0,0,0,.12);z-index:5;min-width:210px}
.mais>div a{display:block;padding:9px 14px;text-decoration:none;color:var(--azul);font-size:14px}.mais>div a:hover{background:var(--fundo)}
.titulo-t{display:flex;align-items:center;gap:10px;font-size:20px;font-weight:500;margin:6px 0 10px;flex-wrap:wrap}
.riscado{text-decoration:line-through;color:var(--cinza)}
button.check,span.check{width:22px;height:22px;border:2px solid var(--cinza);border-radius:4px;background:#fff;padding:0;display:inline-flex;align-items:center;justify-content:center;font-size:14px;color:#fff;cursor:pointer;flex:none}
.check.feito{background:#3B8D5A;border-color:#3B8D5A}
dl.cab{display:grid;grid-template-columns:150px 1fr;gap:6px 12px;margin:0;font-size:14px}
dl.cab dt{color:var(--cinza)}dl.cab dd{margin:0}
dl.cab dd.verm{color:var(--alerta);font-weight:500}
dl.cab dd.inline{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
dl.cab select{padding:3px 6px;font-size:14px}
a.copiar{color:var(--azul);text-decoration:underline;cursor:copy;font-family:monospace;font-size:14px}
.copiado{color:#3B8D5A;font-size:12px}
.botao-pasta{display:inline-block;background:var(--azul);color:#fff;padding:7px 14px;border-radius:6px;text-decoration:none;font-size:14px}
.item-t{display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid #f0ece4;font-size:14px}
.item-t.feito .txt{text-decoration:line-through;color:var(--cinza)}
.etq-grade{display:flex;flex-wrap:wrap;gap:8px}.etq{flex-direction:row!important;align-items:center;gap:4px}
@media (max-width:700px){dl.cab{grid-template-columns:1fr}}
`;

export function podeVerTarefa(usuario, t) {
  return usuario.papel === "admin" || t.responsavel === usuario.email || t.criada_por === usuario.email;
}

function quando(v) {
  if (!v) return "";
  const s = String(v).replace("T", " ");
  return `${formatarData(s.slice(0, 10))} ${s.slice(11, 16)}`;
}

export const ehFinal = (t) => QUADROS[t.quadro] && t.coluna === QUADROS[t.quadro].colunas.at(-1);

function podeEditarTarefa(usuario, t) {
  return ["admin", "advogado"].includes(usuario.papel) || t.responsavel === usuario.email;
}
const podeReatribuir = (usuario) => ["admin", "advogado"].includes(usuario.papel) || usuario.le_publicacoes === 1;

const DIAS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
function dataLonga(d) {
  if (!d) return "sem data";
  const dt = new Date(d + "T12:00:00Z");
  return `${DIAS[dt.getUTCDay()]}, ${formatarData(d)}`;
}

export async function telaTarefa(env, usuario, id, aba, nomes, modal = false, hoje = "") {
  const t = await env.DB.prepare("SELECT * FROM tarefas WHERE id = ?").bind(id).first();
  if (!t) return { erro: "Tarefa não encontrada." };
  if (!podeVerTarefa(usuario, t)) return { erro: "Você só pode abrir as tarefas atribuídas a você." };

  const pub = t.publicacao_id ? await env.DB.prepare("SELECT * FROM publicacoes WHERE id = ?").bind(t.publicacao_id).first() : null;
  const numero = String(t.processo || "").replace(/\D/g, "");
  const proc = numero ? await env.DB.prepare("SELECT * FROM processos WHERE numero = ?").bind(numero).first() : null;
  const { results: coments } = await env.DB.prepare(
    `SELECT c.*, a.nome AS arquivo_nome, a.tamanho AS arquivo_tamanho FROM comentarios c
     LEFT JOIN arquivos a ON a.id = c.arquivo_id WHERE c.tarefa_id = ? ORDER BY c.id`
  ).bind(id).all();
  const { results: itens } = await env.DB.prepare("SELECT * FROM tarefa_itens WHERE tarefa_id = ? ORDER BY feito, data IS NULL, data, id").bind(id).all();
  const { results: evs } = await env.DB.prepare("SELECT * FROM eventos WHERE tarefa_id = ? ORDER BY id").bind(id).all();
  const { results: usuarios } = await env.DB.prepare("SELECT email, nome FROM usuarios WHERE ativo = 1 ORDER BY nome").all();
  const etiquetasCad = await listarEtiquetas(env.DB);
  const cores = Object.fromEntries(etiquetasCad.map((e) => [e.nome, e.cor]));

  const quadro = QUADROS[t.quadro];
  const final = ehFinal(t);
  const atrasada = !final && t.prazo_interno && hoje && t.prazo_interno < hoje;
  const editar = podeEditarTarefa(usuario, t) && usuario.papel !== "leitura";
  const bloqueada = t.quadro === "prazos" && t.exige_validacao && !t.aprovada_por;
  const base = `/tarefas/${t.id}`;
  const m = modal ? "&modal=1" : "";
  const hid = (a = aba) => `<input type="hidden" name="volta" value="${base}?aba=${a}${m}">`;
  const acao = (nome, extra = "") => `<form method="post" action="${base}/alterar" style="display:inline">${hid()}<input type="hidden" name="acao" value="${nome}">${extra}`;
  const etqs = JSON.parse(t.etiquetas || "[]");
  const limiteProt = t.quadro === "prazos" && t.prazo_legal ? dataProtocolo(t.prazo_legal, await carregarFeriados(env.DB)) : null;
  const etqsProc = proc ? JSON.parse(proc.etiquetas || "[]") : [];

  // Cabeçalho no padrão do Astrea: ícones, conclusão, dados clicáveis.
  const icones = `<div class="icones">
    ${editar ? `<a href="?aba=atividades${m}#novo" title="Adicionar atividade">＋</a>` : ""}
    <a href="?aba=outros${m}#etiquetas" title="Etiquetas">🏷</a>
    <a href="https://wa.me/?text=${encodeURIComponent(`${ROTULO_QUADRO[t.quadro]}: ${t.peca || t.titulo}\nData: ${formatarData(t.prazo_interno) || "sem data"}\nProcesso: ${t.processo || "sem processo"}\nResponsável: ${nomes[t.responsavel] || t.responsavel || ""}`)}" target="_blank" rel="noopener" title="Enviar resumo pelo WhatsApp">💬</a>
    ${editar ? `<a href="?aba=editar${m}" title="Editar">✏️</a>` : ""}
    <details class="mais"><summary title="Mais opções">⋮</summary><div>
      ${numero ? `<a href="/processos/${esc(numero)}" target="_top">Abrir pasta do processo</a>` : ""}
      ${modal ? `<a href="${base}?aba=${aba}" target="_top">Abrir em tela cheia</a>` : `<a href="/kanban?quadro=${t.quadro}">Ver no quadro</a>`}
      <a href="/agenda?vista=dia&dia=${esc(t.prazo_interno || hoje)}" target="_top">Ver na agenda</a>
    </div></details>
  </div>`;

  const podeConcluir = final || (!bloqueada && podeIrPara(t.quadro, t.coluna, quadro.colunas.at(-1)));
  const motivoNao = bloqueada ? "Aguardando aprovação do Dr. Diego" : "O prazo precisa passar por Em andamento e Revisão antes do protocolo";
  const conclui = editar && podeConcluir
    ? `${acao(final ? "reabrir" : "concluir")}<button class="check ${final ? "feito" : ""}" title="${final ? "Reabrir" : "Concluir"}">${final ? "✓" : ""}</button></form>`
    : `<span class="check ${final ? "feito" : ""}" style="opacity:.45;cursor:not-allowed" title="${esc(motivoNao)}">${final ? "✓" : ""}</span>`;

  const selColuna = editar
    ? `${acao("coluna")}<select name="coluna" onchange="this.form.submit()">${quadro.colunas
        .map((c) => `<option ${c === t.coluna ? "selected" : ""} ${(c === quadro.colunas.at(-1) && bloqueada) || !podeIrPara(t.quadro, t.coluna, c) ? "disabled" : ""}>${esc(c)}</option>`).join("")}</select></form>`
    : esc(t.coluna);
  const selQuadro = editar
    ? `${acao("quadro")}<select name="quadro" onchange="this.form.submit()">${Object.entries(QUADROS)
        .map(([k, q]) => `<option value="${k}" ${k === t.quadro ? "selected" : ""}>${esc(q.titulo)}</option>`).join("")}</select></form>`
    : esc(quadro.titulo);
  const selResp = editar && podeReatribuir(usuario)
    ? `${acao("responsavel")}<select name="responsavel" onchange="this.form.submit()">${usuarios
        .map((u) => `<option value="${esc(u.email)}" ${u.email === t.responsavel ? "selected" : ""}>${esc(u.nome)}</option>`).join("")}</select></form>`
    : esc(nomes[t.responsavel] || t.responsavel || "");

  const partes = proc && (proc.polo_ativo || proc.polo_passivo)
    ? `${esc(proc.polo_ativo || "")} x ${esc(proc.polo_passivo || "")}${proc.classe ? " | " + esc(proc.classe) : ""}`
    : esc(proc?.titulo || t.processo || "");

  const cabecalho = `<div class="topo"><span class="rotulo">${esc(ROTULO_QUADRO[t.quadro])}</span>${icones}</div>
    <div class="titulo-t">${conclui}<span class="${final ? "riscado" : ""}">${esc(t.peca || t.titulo)}</span>
      ${tagsHtml(etqs, cores)}</div>
    <dl class="cab">
      <dt>${t.quadro === "prazos" ? "Protocolar até" : "Data"}</dt><dd class="${atrasada ? "verm" : ""}">${esc(dataLonga(t.prazo_interno))}${t.hora ? " às " + esc(t.hora) : ""}${atrasada ? " · atrasada" : ""}</dd>
      ${t.quadro === "prazos" ? `<dt>Prazo legal</dt><dd>${t.prazo_legal ? `${esc(dataLonga(t.prazo_legal))} <span class="meta">· protocolo no dia útil anterior</span>${limiteProt && t.prazo_interno > limiteProt ? ` <span class="tag vermelha">data de protocolo após ${esc(formatarData(limiteProt))}</span>` : ""}` : '<span class="meta">não informado</span>'}</dd>` : ""}
      ${numero ? `<dt>Processo</dt><dd><a href="/processos/${esc(numero)}" target="_top">${partes}</a></dd>
      <dt>Número do processo</dt><dd><a href="#" class="copiar" data-numero="${esc(t.processo)}" title="Clique para copiar">${esc(t.processo)}</a> <span class="copiado"></span></dd>` : ""}
      <dt>Quadro Kanban</dt><dd class="inline">${selQuadro} <span class="meta">Coluna:</span> ${selColuna}</dd>
      <dt>Responsável</dt><dd>${selResp}</dd>
      <dt>Criado por</dt><dd class="meta">${esc(nomes[t.criada_por] || t.criada_por || "sistema")} em ${esc(quando(t.criada_em))} UTC</dd>
      ${t.exige_validacao ? `<dt>Validação</dt><dd>${t.aprovada_por ? `aprovada por ${esc(nomes[t.aprovada_por] || t.aprovada_por)}` : `exige aprovação do Dr. Diego ${usuario.valida_pecas
        ? `<form method="post" action="${base}/aprovar" style="display:inline">${hid()}<button class="ocre">Aprovar peça</button></form>` : ""}`}</dd>` : ""}
    </dl>
    ${t.quadro === "prazos" && t.coluna === "Revisão" && (usuario.valida_pecas || ["admin", "advogado"].includes(usuario.papel))
      ? `<details class="inline-edit" style="margin:4px 0 8px"><summary style="color:var(--alerta)">↩ Devolver para correção</summary>
          <form method="post" action="${base}/alterar">${hid("comentarios")}<input type="hidden" name="acao" value="devolver">
            <input name="motivo" required placeholder="O que precisa ser corrigido" style="min-width:320px"><button class="claro">Devolver</button></form></details>` : ""}
    ${numero ? `<div style="margin:6px 0 12px"><a class="botao-pasta" href="/processos/${esc(numero)}" target="_top">📁 Abrir pasta do processo</a></div>` : ""}`;

  const nAtiv = itens.filter((x) => x.tipo === "atividade").length;
  const nCheck = itens.filter((x) => x.tipo === "checklist").length;
  const abaLink = (k, rot, n) => `<a href="?aba=${k}${m}" class="${aba === k ? "ativo" : ""}">${rot}${n ? `<span class="cont">${n}</span>` : ""}</a>`;
  const abas = `<div class="abas">${abaLink("atividades", "Atividades", nAtiv)}${abaLink("checklists", "Checklists", nCheck)}${abaLink("comentarios", "Comentários", coments.length)}${
    pub ? abaLink("publicacao", "Publicação") : ""}${abaLink("outros", "Outros")}${abaLink("historico", "Histórico de alterações")}</div>`;

  const listaItens = (tipo) =>
    itens.filter((x) => x.tipo === tipo).map((x) => `<div class="item-t ${x.feito ? "feito" : ""}">
      ${editar ? `<form method="post" action="${base}/item" style="display:inline">${hid()}<input type="hidden" name="acao" value="alternar"><input type="hidden" name="item" value="${x.id}"><button class="check ${x.feito ? "feito" : ""}">${x.feito ? "✓" : ""}</button></form>` : `<span class="check ${x.feito ? "feito" : ""}">${x.feito ? "✓" : ""}</span>`}
      <span class="txt">${esc(x.texto)}</span>
      <span class="meta">${x.responsavel ? esc(nomes[x.responsavel] || x.responsavel) : ""}${x.data ? " · " + esc(formatarData(x.data)) : ""}${x.feito ? ` · feito por ${esc(nomes[x.feito_por] || x.feito_por || "")}` : ""}</span>
      ${editar ? `<form method="post" action="${base}/item" style="display:inline;margin-left:auto">${hid()}<input type="hidden" name="acao" value="excluir"><input type="hidden" name="item" value="${x.id}"><button class="claro" title="Remover">✕</button></form>` : ""}
    </div>`).join("");

  let conteudo;
  if (aba === "checklists") {
    conteudo = `<div class="painel"><h2>Checklist</h2><div class="sub">Itens de conferência antes de concluir</div>
      ${listaItens("checklist") || '<p class="vazio">Nenhum item.</p>'}
      ${editar ? `<form class="linha" method="post" action="${base}/item">${hid()}<input type="hidden" name="tipo" value="checklist"><input type="hidden" name="acao" value="criar">
        <label style="flex:1">Novo item<input name="texto" required placeholder="Ex.: conferir folhas citadas"></label><button class="ocre">Adicionar</button></form>` : ""}</div>`;
  } else if (aba === "comentarios") {
    const lista = coments
      .map((c) => `<div class="coment"><div class="quem"><strong>${esc(nomes[c.usuario] || c.usuario)}</strong> · ${esc(quando(c.criado_em))} UTC
        ${c.para_validacao ? ' <span class="tag ocre">enviado para validação</span>' : ""}</div>
        ${c.texto ? `<div>${esc(c.texto)}</div>` : ""}
        ${c.arquivo_id ? `<a class="anexo" href="/arquivos/${c.arquivo_id}">📎 ${esc(c.arquivo_nome)} (${Math.ceil((c.arquivo_tamanho || 0) / 1024)} KB)</a>` : ""}</div>`)
      .join("");
    conteudo = `<div class="painel"><h2>Comentários</h2><div class="sub">Converse sobre a peça e anexe a minuta em .docx para validação</div>
      ${lista || '<p class="vazio">Nenhum comentário ainda.</p>'}
      ${usuario.papel !== "leitura" ? `<form class="linha" method="post" action="${base}/comentar" enctype="multipart/form-data">${modal ? '<input type="hidden" name="modal" value="1">' : ""}
        <label style="flex:1 1 100%">Comentário<input name="texto" placeholder="Ex.: minuta pronta, conferir o pedido de majoração"></label>
        <label>Anexo (.docx, .doc ou .pdf, até 10 MB)<input type="file" name="arquivo" accept=".docx,.doc,.pdf"></label>
        ${t.exige_validacao && !t.aprovada_por ? '<label style="flex-direction:row;align-items:center;gap:4px;color:var(--azul)"><input type="checkbox" name="para_validacao" value="1" checked>Enviar para validação (move para Revisão)</label>' : ""}
        <button class="ocre">Enviar</button>
      </form>` : ""}</div>`;
  } else if (aba === "publicacao" && pub) {
    const ia = pub.ia_json ? JSON.parse(pub.ia_json) : null;
    conteudo = `<div class="painel"><h2>Publicação relacionada</h2><div class="sub">Intimação que originou este prazo</div>
      <dl class="dados">
        <dt>Disponibilização</dt><dd>${esc(formatarData(pub.data_disponibilizacao))}</dd>
        <dt>Publicação</dt><dd>${esc(formatarData(pub.data_publicacao))}</dd>
        <dt>Tribunal / órgão</dt><dd>${esc(pub.tribunal || "")} · ${esc(pub.orgao || "")}</dd>
        <dt>Processo</dt><dd><a href="/processos/${esc(pub.processo)}" target="_top">${esc(pub.processo_mascara || pub.processo)}</a></dd>
        <dt>Classe / tipo</dt><dd>${esc(pub.classe || "")} · ${esc(pub.tipo_comunicacao || "")}</dd>
        ${ia ? `<dt>Resumo da IA</dt><dd>${esc(ia.resumo)}</dd><dt>Sugestão da IA</dt><dd>${esc(ia.peca_sugerida)}${ia.motivo ? " · " + esc(ia.motivo) : ""}</dd>` : ""}
        <dt>Confirmada por</dt><dd>${esc(nomes[pub.confirmada_por] || pub.confirmada_por || "")} ${pub.confirmada_em ? "em " + esc(quando(pub.confirmada_em)) + " UTC" : ""}</dd>
      </dl>
      ${ia?.foge_do_pedido === true ? '<div class="alerta">A DECISÃO PODE FUGIR DO PEDIDO. Conferir o dispositivo palavra por palavra.</div>' : ""}
      <h2 style="margin-top:16px">Inteiro teor</h2>
      <pre style="max-height:none">${esc(pub.texto || (pub.sigiloso ? "Processo sigiloso: teor disponível apenas no sistema do tribunal." : ""))}</pre></div>`;
  } else if (aba === "outros") {
    conteudo = `<div class="painel"><h2>Outros dados</h2>
      <dl class="dados">
        <dt>Peça / atividade</dt><dd>${esc(t.peca || t.titulo)}</dd>
        <dt>Prazo legal</dt><dd>${esc(formatarData(t.prazo_legal)) || "não informado"}</dd>
        <dt>Validação</dt><dd>${t.exige_validacao ? (t.aprovada_por ? `aprovada em ${esc(quando(t.aprovada_em))} UTC` : "exige validação do sócio") : "não exige"}</dd>
        ${t.concluida_em ? `<dt>Concluída em</dt><dd>${esc(quando(t.concluida_em))} UTC</dd>` : ""}
        ${t.observacoes ? `<dt>Observações</dt><dd>${esc(t.observacoes)}</dd>` : ""}
        ${pub ? `<dt>Origem</dt><dd>Publicação de ${esc(formatarData(pub.data_disponibilizacao))} · <a href="?aba=publicacao${m}">ver inteiro teor</a></dd>` : ""}
        ${etqsProc.length ? `<dt>Etiquetas do processo</dt><dd>${tagsHtml(etqsProc, cores)}</dd>` : ""}
      </dl>
      <h2 id="etiquetas" style="margin-top:16px">Etiquetas desta tarefa</h2>
      ${editar ? `${acao("etiquetas")}<div class="etq-grade">${etiquetasCad
        .map((e) => `<label class="etq"><input type="checkbox" name="etiqueta" value="${esc(e.nome)}" ${etqs.includes(e.nome) ? "checked" : ""}>${tagsHtml([e.nome], cores)}</label>`).join("")}</div>
        <label style="margin-top:8px">Novas etiquetas (separadas por vírgula)<input name="novas" placeholder="Ex.: urgente, cliente VIP"></label>
        <button class="ocre" style="margin-top:8px">Salvar etiquetas</button></form>` : tagsHtml(etqs, cores) || '<p class="vazio">Sem etiquetas.</p>'}
    </div>`;
  } else if (aba === "editar" && editar) {
    conteudo = `<div class="painel"><h2>Editar</h2>
      <form class="linha" method="post" action="${base}/alterar">${hid("atividades")}<input type="hidden" name="acao" value="editar">
        <label style="flex:1 1 100%">Título<input name="titulo" required value="${esc(t.peca || t.titulo)}"></label>
        ${t.quadro === "prazos" ? `<label>Prazo legal (fatal)<input type="date" name="prazo_legal" value="${esc(t.prazo_legal || "")}"></label>` : ""}
        <label>${t.quadro === "prazos" ? "Protocolar até" : "Data"}<input type="date" name="prazo_interno" value="${esc(t.prazo_interno || "")}"></label>
        <label>Hora<input type="time" name="hora" value="${esc(t.hora || "")}"></label>
        ${t.quadro === "prazos" ? '<p class="meta" style="flex:1 1 100%;margin:0">Com prazo legal, o protocolo é ajustado para o dia útil anterior, se a data informada for posterior.</p>' : `<label>Prazo legal<input type="date" name="prazo_legal" value="${esc(t.prazo_legal || "")}"></label>`}
        <label style="flex:1">Processo<input name="processo" value="${esc(t.processo || "")}"></label>
        <label style="flex:1 1 100%">Observações<input name="observacoes" value="${esc(t.observacoes || "")}"></label>
        ${t.quadro === "prazos" && usuario.valida_pecas ? `<label style="flex-direction:row;align-items:center;gap:4px"><input type="checkbox" name="exige_validacao" value="1" ${t.exige_validacao ? "checked" : ""}>Exige validação do Dr. Diego</label>` : ""}
        <button class="ocre">Salvar</button>
      </form></div>`;
  } else if (aba === "historico") {
    const rot = (e) =>
      e.acao === "criada" ? "registrou a criação"
      : e.acao === "aprovou" ? "aprovou a peça"
      : e.acao === "comentou" ? "comentou"
      : e.acao === "anexou" ? `anexou ${esc(e.para || "arquivo")}`
      : e.acao === "concluiu" ? "concluiu"
      : e.acao === "devolveu" ? "devolveu para correção (voltou para Em andamento)"
      : e.acao === "reabriu" ? `reabriu (voltou para ${esc(e.para || "")})`
      : e.acao === "alterou" ? `alterou ${esc(e.de || "")}: ${esc(e.para || "")}`
      : e.acao === "item" ? esc(e.para || "")
      : `moveu de ${esc(e.de || "")} para ${esc(e.para || "")}`;
    const linhas = [
      `<div class="hist"><div class="q">${esc(quando(t.criada_em))} UTC</div><div><strong>Aberta por ${esc(nomes[t.criada_por] || t.criada_por || "sistema")}</strong>${pub ? " a partir da publicação de " + esc(formatarData(pub.data_disponibilizacao)) : ""}</div></div>`,
      ...evs.map((e) => `<div class="hist"><div class="q">${esc(quando(e.em))} UTC</div><div><strong>${esc(nomes[e.usuario] || e.usuario || "")}</strong> ${rot(e)}</div></div>`),
    ].join("");
    conteudo = `<div class="painel"><h2>Histórico de alterações</h2><div class="sub">Quem abriu, quando, e cada alteração</div>${linhas}</div>`;
  } else {
    conteudo = `<div class="painel"><h2>Atividades</h2><div class="sub">Etapas para cumprir ${t.quadro === "prazos" ? "o prazo" : "a tarefa"}</div>
      ${listaItens("atividade") || `<p class="vazio">${esc(ROTULO_QUADRO[t.quadro])} ainda sem atividades.</p>`}
      ${editar && t.quadro === "prazos" && !itens.some((x) => x.texto.startsWith("Elaborar cálculo atualizado"))
        ? `${acao("rotina_calculo")}<button class="claro" style="margin:8px 0">＋ Incluir rotina de cálculo atualizado e custas</button></form>` : ""}
      ${editar ? `<form id="novo" class="linha" method="post" action="${base}/item">${hid("atividades")}<input type="hidden" name="tipo" value="atividade"><input type="hidden" name="acao" value="criar">
        <label style="flex:1 1 260px">Nova atividade<input name="texto" required placeholder="Ex.: levantar folhas da intimação pessoal"></label>
        <label>Responsável<select name="responsavel">${usuarios.map((u) => `<option value="${esc(u.email)}" ${u.email === t.responsavel ? "selected" : ""}>${esc(u.nome)}</option>`).join("")}</select></label>
        <label>Data<input type="date" name="data"></label>
        <button class="ocre">Adicionar atividade</button></form>` : ""}</div>`;
  }

  const script = `<script>document.querySelectorAll(".copiar").forEach(function(a){a.addEventListener("click",function(e){e.preventDefault();
    var n=a.dataset.numero,ok=function(){a.nextElementSibling.textContent="copiado ✓";setTimeout(function(){a.nextElementSibling.textContent=""},1800)};
    if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(n).then(ok,function(){fallback()})}else fallback();
    function fallback(){var x=document.createElement("textarea");x.value=n;document.body.appendChild(x);x.select();document.execCommand("copy");x.remove();ok()}})});</script>`;

  return {
    titulo: t.peca || t.titulo,
    rotulo: ROTULO_QUADRO[t.quadro],
    corpo: `<style>${CSS_TAREFA}</style><div class="ficha ${atrasada ? "atrasada" : final ? "concluida" : ""}">${cabecalho}${abas}${conteudo}</div>${script}`,
  };
}

// Alterações feitas pelo cabeçalho: concluir, coluna, quadro, responsável, etiquetas e edição.
export async function alterarTarefa(env, usuario, id, form) {
  const t = await env.DB.prepare("SELECT * FROM tarefas WHERE id = ?").bind(id).first();
  if (!t || !podeVerTarefa(usuario, t) || !podeEditarTarefa(usuario, t)) return "Você não pode alterar esta tarefa.";
  const acao = String(form.get("acao") || "");
  const quadro = QUADROS[t.quadro];
  const ultima = quadro.colunas.at(-1);
  const bloqueada = t.quadro === "prazos" && t.exige_validacao && !t.aprovada_por;
  const ev = (a, de, para) => registrarEvento(env.DB, id, usuario.email, a, de, para);

  const ordem = "O prazo segue as colunas na ordem: A fazer, Em andamento, Revisão e Protocolado.";
  if (acao === "concluir") {
    if (bloqueada) return "Esta peça exige aprovação do Dr. Diego antes de concluir.";
    if (!podeIrPara(t.quadro, t.coluna, ultima)) return ordem;
    await env.DB.prepare("UPDATE tarefas SET coluna = ?, concluida_em = datetime('now') WHERE id = ?").bind(ultima, id).run();
    await ev("concluiu", t.coluna, ultima);
  } else if (acao === "reabrir") {
    const volta = quadro.colunas.at(-2) || quadro.colunas[0];
    await env.DB.prepare("UPDATE tarefas SET coluna = ?, concluida_em = NULL WHERE id = ?").bind(volta, id).run();
    await ev("reabriu", t.coluna, volta);
  } else if (acao === "coluna") {
    const destino = String(form.get("coluna") || "");
    if (!quadro.colunas.includes(destino) || destino === t.coluna) return null;
    if (destino === ultima && bloqueada) return "Esta peça exige aprovação do Dr. Diego antes de concluir.";
    if (!podeIrPara(t.quadro, t.coluna, destino)) return ordem;
    await env.DB.prepare("UPDATE tarefas SET coluna = ?, concluida_em = ? WHERE id = ?").bind(destino, destino === ultima ? new Date().toISOString() : null, id).run();
    await ev("moveu", t.coluna, destino);
  } else if (acao === "rotina_calculo") {
    await aplicarRotinaCalculo(env.DB, id, usuario.email, true);
  } else if (acao === "devolver") {
    if (t.quadro !== "prazos" || t.coluna !== "Revisão") return "Só é possível devolver um prazo que está em Revisão.";
    const motivo = String(form.get("motivo") || "").trim();
    if (!motivo) return "Informe o que precisa ser corrigido.";
    await env.DB.prepare("UPDATE tarefas SET coluna = 'Em andamento', aprovada_por = NULL, aprovada_em = NULL WHERE id = ?").bind(id).run();
    await env.DB.prepare("INSERT INTO comentarios (tarefa_id, usuario, texto, para_validacao) VALUES (?, ?, ?, 0)").bind(id, usuario.email, `Devolvido para correção: ${motivo}`).run();
    await ev("devolveu", "Revisão", "Em andamento");
  } else if (acao === "quadro") {
    const novo = String(form.get("quadro") || "");
    if (!QUADROS[novo] || novo === t.quadro) return null;
    await env.DB.prepare("UPDATE tarefas SET quadro = ?, coluna = ?, concluida_em = NULL WHERE id = ?").bind(novo, QUADROS[novo].colunas[0], id).run();
    await ev("alterou", "quadro", `${quadro.titulo} → ${QUADROS[novo].titulo}`);
  } else if (acao === "responsavel") {
    if (!podeReatribuir(usuario)) return "Somente administradores, advogados e quem lê as publicações reatribuem tarefas.";
    const novo = String(form.get("responsavel") || "");
    const u = await env.DB.prepare("SELECT email, nome FROM usuarios WHERE email = ? AND ativo = 1").bind(novo).first();
    if (!u || novo === t.responsavel) return null;
    await env.DB.prepare("UPDATE tarefas SET responsavel = ? WHERE id = ?").bind(novo, id).run();
    await ev("alterou", "responsável", `${t.responsavel || "ninguém"} → ${u.nome}`);
  } else if (acao === "etiquetas") {
    const marcadas = form.getAll("etiqueta").map(String);
    const novas = String(form.get("novas") || "").split(",").map(normalizarEtiqueta).filter(Boolean);
    for (const n of novas) await env.DB.prepare("INSERT OR IGNORE INTO etiquetas (nome, cor) VALUES (?, 'padrao')").bind(n).run();
    const lista = [...new Set([...marcadas, ...novas])];
    await env.DB.prepare("UPDATE tarefas SET etiquetas = ? WHERE id = ?").bind(JSON.stringify(lista), id).run();
    await ev("alterou", "etiquetas", lista.join(", ") || "nenhuma");
  } else if (acao === "editar") {
    const titulo = String(form.get("titulo") || "").trim();
    if (!titulo) return "Informe o título.";
    const legal = /^\d{4}-\d{2}-\d{2}$/.test(form.get("prazo_legal") || "") ? form.get("prazo_legal") : null;
    let data = /^\d{4}-\d{2}-\d{2}$/.test(form.get("prazo_interno") || "") ? form.get("prazo_interno") : null;
    if (t.quadro === "prazos") data = ajustarPrazoInterno(data, legal, await carregarFeriados(env.DB));
    const hora = /^\d{2}:\d{2}$/.test(form.get("hora") || "") ? form.get("hora") : null;
    const validacao = t.quadro === "prazos" && usuario.valida_pecas ? (form.get("exige_validacao") ? 1 : 0) : t.exige_validacao;
    const mud = [];
    if (titulo !== (t.peca || t.titulo)) mud.push(`título → ${titulo}`);
    if (data !== t.prazo_interno) mud.push(`data ${formatarData(t.prazo_interno) || "vazia"} → ${formatarData(data) || "vazia"}`);
    if (hora !== (t.hora || null)) mud.push(`hora → ${hora || "vazia"}`);
    if (legal !== t.prazo_legal) mud.push(`prazo legal → ${formatarData(legal) || "vazio"}`);
    await env.DB.prepare("UPDATE tarefas SET titulo = ?, peca = ?, prazo_interno = ?, hora = ?, prazo_legal = ?, processo = ?, observacoes = ?, exige_validacao = ? WHERE id = ?")
      .bind(titulo, titulo, data, hora, legal, String(form.get("processo") || "").trim() || null, String(form.get("observacoes") || "").trim() || null, validacao, id).run();
    if (mud.length) await ev("alterou", "dados", mud.join("; "));
  }
  return null;
}

export async function itemTarefa(env, usuario, id, form) {
  const t = await env.DB.prepare("SELECT * FROM tarefas WHERE id = ?").bind(id).first();
  if (!t || !podeVerTarefa(usuario, t) || !podeEditarTarefa(usuario, t)) return "Você não pode alterar esta tarefa.";
  const acao = String(form.get("acao") || "");
  if (acao === "criar") {
    const texto = String(form.get("texto") || "").trim();
    const tipo = form.get("tipo") === "checklist" ? "checklist" : "atividade";
    if (!texto) return null;
    const data = /^\d{4}-\d{2}-\d{2}$/.test(form.get("data") || "") ? form.get("data") : null;
    await env.DB.prepare("INSERT INTO tarefa_itens (tarefa_id, tipo, texto, responsavel, data, criado_por) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(id, tipo, texto.slice(0, 300), String(form.get("responsavel") || "") || null, data, usuario.email).run();
    await registrarEvento(env.DB, id, usuario.email, "item", null, `adicionou ${tipo === "checklist" ? "item de checklist" : "atividade"}: ${texto.slice(0, 120)}`);
    return null;
  }
  const item = await env.DB.prepare("SELECT * FROM tarefa_itens WHERE id = ? AND tarefa_id = ?").bind(Number(form.get("item")), id).first();
  if (!item) return null;
  if (acao === "alternar") {
    await env.DB.prepare("UPDATE tarefa_itens SET feito = ?, feito_por = ?, feito_em = ? WHERE id = ?")
      .bind(item.feito ? 0 : 1, item.feito ? null : usuario.email, item.feito ? null : new Date().toISOString(), item.id).run();
    await registrarEvento(env.DB, id, usuario.email, "item", null, `${item.feito ? "desmarcou" : "marcou como feito"}: ${item.texto.slice(0, 120)}`);
  } else if (acao === "excluir") {
    await env.DB.prepare("DELETE FROM tarefa_itens WHERE id = ?").bind(item.id).run();
    await registrarEvento(env.DB, id, usuario.email, "item", null, `removeu: ${item.texto.slice(0, 120)}`);
  }
  return null;
}

export async function comentar(env, usuario, id, form) {
  const t = await env.DB.prepare("SELECT * FROM tarefas WHERE id = ?").bind(id).first();
  if (!t || !podeVerTarefa(usuario, t)) return "Sem permissão.";
  const texto = String(form.get("texto") || "").trim() || null;
  const arquivo = form.get("arquivo");
  let arquivoId = null;
  if (arquivo && typeof arquivo === "object" && arquivo.size > 0) {
    const ext = String(arquivo.name || "").split(".").pop().toLowerCase();
    if (!EXTENSOES[ext]) return "Formato não aceito. Envie .docx, .doc ou .pdf.";
    if (arquivo.size > TAMANHO_MAXIMO) return "Arquivo acima de 10 MB.";
    const bytes = new Uint8Array(await arquivo.arrayBuffer());
    const partes = Math.ceil(bytes.length / TAMANHO_PARTE);
    const nome = String(arquivo.name).replace(/[^\p{L}\p{N} ._-]/gu, "_").slice(0, 150);
    const res = await env.DB.prepare("INSERT INTO arquivos (nome, tipo, tamanho, partes, usuario) VALUES (?, ?, ?, ?, ?)")
      .bind(nome, EXTENSOES[ext], bytes.length, partes, usuario.email).run();
    arquivoId = res.meta.last_row_id;
    const ins = env.DB.prepare("INSERT INTO arquivo_partes (arquivo_id, ordem, dados) VALUES (?, ?, ?)");
    for (let k = 0; k < partes; k++) {
      await ins.bind(arquivoId, k, bytes.slice(k * TAMANHO_PARTE, (k + 1) * TAMANHO_PARTE)).run();
    }
    await registrarEvento(env.DB, id, usuario.email, "anexou", null, nome);
  }
  if (!texto && !arquivoId) return "Escreva um comentário ou anexe um arquivo.";
  const paraValidacao = form.get("para_validacao") && t.exige_validacao && !t.aprovada_por ? 1 : 0;
  await env.DB.prepare("INSERT INTO comentarios (tarefa_id, usuario, texto, arquivo_id, para_validacao) VALUES (?, ?, ?, ?, ?)")
    .bind(id, usuario.email, texto, arquivoId, paraValidacao).run();
  if (texto) await registrarEvento(env.DB, id, usuario.email, "comentou");
  if (paraValidacao && t.quadro === "prazos" && t.coluna !== "Revisão") {
    await env.DB.prepare("UPDATE tarefas SET coluna = 'Revisão' WHERE id = ?").bind(id).run();
    await registrarEvento(env.DB, id, usuario.email, "moveu", t.coluna, "Revisão");
  }
  return null;
}

export async function baixarArquivo(env, usuario, id) {
  const a = await env.DB.prepare("SELECT * FROM arquivos WHERE id = ?").bind(id).first();
  if (!a) return null;
  const c = await env.DB.prepare("SELECT t.* FROM comentarios c JOIN tarefas t ON t.id = c.tarefa_id WHERE c.arquivo_id = ?").bind(id).first();
  if (c && !podeVerTarefa(usuario, c)) return "proibido";
  const { results } = await env.DB.prepare("SELECT dados FROM arquivo_partes WHERE arquivo_id = ? ORDER BY ordem").bind(id).all();
  const pedacos = results.map((r) => (r.dados instanceof ArrayBuffer ? new Uint8Array(r.dados) : Uint8Array.from(r.dados)));
  const total = pedacos.reduce((s, p) => s + p.length, 0);
  const saida = new Uint8Array(total);
  let pos = 0;
  for (const p of pedacos) {
    saida.set(p, pos);
    pos += p.length;
  }
  return new Response(saida, {
    headers: {
      "content-type": a.tipo || "application/octet-stream",
      "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(a.nome)}`,
    },
  });
}

// Rotina de cálculo: toda manifestação que exige cálculo atualizado recebe a atividade de cálculo
// e um checklist para cobrar as custas pagas no principal e em cada incidente (execução, agravos, apelação).
export async function aplicarRotinaCalculo(db, tarefaId, usuario, forcar = false) {
  const t = await db.prepare("SELECT * FROM tarefas WHERE id = ?").bind(tarefaId).first();
  if (!t || t.quadro !== "prazos") return false;
  if (!forcar) {
    const peca = await db.prepare("SELECT exige_calculo FROM pecas WHERE nome = ?").bind(t.peca || "").first();
    if (!peca?.exige_calculo) return false;
  }
  const ja = await db.prepare("SELECT 1 FROM tarefa_itens WHERE tarefa_id = ? AND texto LIKE 'Elaborar cálculo atualizado%'").bind(tarefaId).first();
  if (ja) return false;
  const numero = String(t.processo || "").replace(/\D/g, "");
  const proc = numero ? await db.prepare("SELECT numero, principal FROM processos WHERE numero = ?").bind(numero).first() : null;
  const raiz = proc?.principal || proc?.numero || numero;
  const { results: familia } = raiz
    ? await db.prepare("SELECT numero, numero_mascara, classe, principal FROM processos WHERE numero = ? OR principal = ? ORDER BY principal IS NOT NULL, criado_em").bind(raiz, raiz).all()
    : { results: [] };
  const ins = db.prepare("INSERT INTO tarefa_itens (tarefa_id, tipo, texto, responsavel, data, criado_por) VALUES (?, ?, ?, ?, ?, ?)");
  const lote = [ins.bind(tarefaId, "atividade", "Elaborar cálculo atualizado (correção monetária, juros, multa, honorários e art. 523 do CPC, se cabível)", t.responsavel, t.prazo_interno, usuario)];
  for (const f of familia.length ? familia : [{ numero_mascara: t.processo, classe: "Processo", principal: null }]) {
    lote.push(ins.bind(tarefaId, "checklist", `Levantar custas pagas: ${f.classe || "Processo"} ${f.numero_mascara || f.numero || ""}${f.principal ? "" : " (principal)"}`, null, null, usuario));
  }
  lote.push(ins.bind(tarefaId, "checklist", "Conferir guias e comprovantes: custas iniciais, preparo, diligências de oficial e taxas", null, null, usuario));
  lote.push(ins.bind(tarefaId, "checklist", "Incluir todas as custas pagas no cálculo e no pedido", null, null, usuario));
  await db.batch(lote);
  await registrarEvento(db, tarefaId, usuario, "item", null, `incluiu a rotina de cálculo atualizado e custas (${familia.length || 1} processo(s))`);
  return true;
}
