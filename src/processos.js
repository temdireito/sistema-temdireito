// Processos e casos: uma pasta por processo, com incidentes vinculados ao principal.
import { esc } from "./ui.js";
import { ajustarPrazoInterno, carregarFeriados, formatarData } from "./pop.js";
import { SQL_ULTIMO } from "./impulso.js";
import { clienteSugerido, idDoCampoCliente, nomeDoAutor, normalizarNome, opcoesClientesDatalist } from "./clientes.js";

export const CORES_ETIQUETA = { padrao: "Bege", ocre: "Ocre", roxo: "Roxo", vermelha: "Vermelho", azul: "Azul" };

// Etiquetas vêm do banco: as iniciais e as criadas pelo escritório.
export async function listarEtiquetas(db) {
  const { results } = await db.prepare("SELECT nome, cor FROM etiquetas ORDER BY nome").all();
  return results;
}

export function normalizarEtiqueta(v) {
  return String(v || "").trim().toLowerCase().replace(/\s+/g, " ").slice(0, 40);
}

export const MOTIVOS_ENCERRAMENTO = [
  "Acordo cumprido",
  "Sentença/acórdão cumprido e valores levantados",
  "Desistência",
  "Extinção sem resolução do mérito",
  "Improcedência transitada em julgado",
  "Arquivamento definitivo",
  "Outro",
];

export function tagsHtml(lista, cores = {}) {
  return (lista || [])
    .map((e) => `<span class="tag ${cores[e] && cores[e] !== "padrao" ? (cores[e] === "azul" ? "" : cores[e]) : ""}" ${cores[e] === "azul" ? 'style="background:var(--azul);color:#fff"' : ""}>${esc(e)}</span>`)
    .join("");
}

export function mapaCores(etiquetas) {
  return Object.fromEntries(etiquetas.map((e) => [e.nome, e.cor]));
}

export async function aplicarEtiquetas(db, numero, novas) {
  if (!numero || !novas?.length) return;
  const p = await db.prepare("SELECT etiquetas FROM processos WHERE numero = ?").bind(numero).first();
  if (!p) return;
  const atuais = JSON.parse(p.etiquetas || "[]");
  const validas = new Set((await listarEtiquetas(db)).map((e) => e.nome));
  const uniao = [...new Set([...atuais, ...novas.filter((e) => validas.has(e))])];
  if (uniao.length !== atuais.length) {
    await db.prepare("UPDATE processos SET etiquetas = ? WHERE numero = ?").bind(JSON.stringify(uniao), numero).run();
  }
}

export function soDigitos(v) {
  return String(v || "").replace(/\D/g, "");
}

// Casos extrajudiciais não têm número CNJ: recebem código interno "99-000001".
export async function novoNumeroCaso(db) {
  const r = await db.prepare("SELECT MAX(CAST(substr(numero, 3) AS INTEGER)) m FROM processos WHERE tipo = 'caso'").first();
  const n = String((r?.m || 0) + 1).padStart(6, "0");
  return { numero: `99${n}`, mascara: `99-${n}` };
}

function mascara(n) {
  const d = soDigitos(n);
  if (d.length === 8 && d.startsWith("99")) return `99-${d.slice(2)}`;
  return d.length === 20 ? `${d.slice(0, 7)}-${d.slice(7, 9)}.${d.slice(9, 13)}.${d.slice(13, 14)}.${d.slice(14, 16)}.${d.slice(16)}` : d;
}

// ---------------- Lista ----------------

export async function telaProcessos(env, url) {
  const busca = (url.searchParams.get("q") || "").trim();
  const etiqueta = url.searchParams.get("etiqueta") || "";
  const status = url.searchParams.get("status") || "ativo";
  const semCliente = url.searchParams.get("sem_cliente") === "1";
  const tipoF = ["processo", "caso"].includes(url.searchParams.get("tipo")) ? url.searchParams.get("tipo") : "";
  let sql = `SELECT p.*, c.nome AS cliente_nome,
             (SELECT COUNT(*) FROM processos i WHERE i.principal = p.numero) AS incidentes,
             (SELECT COUNT(*) FROM publicacoes x WHERE x.processo = p.numero) AS pubs
             FROM processos p LEFT JOIN clientes c ON c.id = p.cliente_id WHERE 1=1`;
  const params = [];
  if (status !== "todos") {
    sql += " AND p.status = ?";
    params.push(status);
  }
  if (semCliente) sql += " AND p.cliente_id IS NULL AND p.principal IS NULL";
  if (tipoF) { sql += " AND COALESCE(p.tipo,'processo') = ?"; params.push(tipoF); }
  if (busca) {
    sql += " AND (p.numero LIKE ? OR p.titulo LIKE ? OR p.polo_ativo LIKE ? OR c.nome LIKE ?)";
    const d = soDigitos(busca);
    params.push(`%${d || busca}%`, `%${busca}%`, `%${busca}%`, `%${busca}%`);
  }
  if (etiqueta) {
    sql += " AND p.etiquetas LIKE ?";
    params.push(`%"${etiqueta}"%`);
  }
  sql += " ORDER BY p.ultima_mov DESC LIMIT 300";
  const { results } = await env.DB.prepare(sql).bind(...params).all();
  const tot = await env.DB.prepare(
    "SELECT SUM(status='ativo') AS ativos, SUM(status='encerrado') AS encerrados, COUNT(*) AS todos, SUM(tipo='caso') AS casos FROM processos"
  ).first();

  const etiquetasBanco = await listarEtiquetas(env.DB);
  const cores = mapaCores(etiquetasBanco);
  const linhas = results
    .map((p) => {
      const tags = JSON.parse(p.etiquetas || "[]");
      return `<tr>
        <td><a href="/processos/${esc(p.numero)}"><strong>${esc(p.titulo || "Partes não identificadas")}</strong></a><br>
          <span class="meta">${esc(p.numero_mascara || mascara(p.numero))}${p.principal ? ` · incidente de <a href="/processos/${esc(p.principal)}">${esc(mascara(p.principal))}</a>` : ""}</span>
          <div>${p.tipo === "caso" ? '<span class="tag" style="background:var(--azul);color:#fff">caso</span>' : ""}${tagsHtml(tags, cores)}${p.status === "encerrado" ? '<span class="tag vermelha">encerrado</span>' : ""}</div></td>
        <td>${p.cliente_nome ? `<a href="/clientes/${p.cliente_id}">${esc(p.cliente_nome)}</a>` : '<span class="meta">sem cliente</span>'}</td>
        <td>${esc(p.classe || "")}<br><span class="meta">${esc(p.tribunal || "")} · ${esc(p.orgao || "")}</span></td>
        <td class="n">${p.incidentes || 0}</td>
        <td>${esc(formatarData(p.ultima_mov))}</td></tr>`;
    })
    .join("");

  const q = (extra) => `/processos?${new URLSearchParams({ status, ...(etiqueta ? { etiqueta } : {}), ...extra })}`;
  const filtrosEtiqueta = etiquetasBanco.map(({ nome: e }) =>
    `<a href="${q({ etiqueta: e })}" class="${etiqueta === e ? "ativo" : ""}">${esc(e)}</a>`
  ).join("");

  const msg = url.searchParams.get("msg");
  return `${msg ? `<div class="aviso">${esc(msg)}</div>` : ""}<form method="get" class="linha" style="margin:0 0 14px">
      <input type="hidden" name="status" value="${esc(status)}">
      <label style="flex:1">Buscar por número, cliente ou parte<input name="q" value="${esc(busca)}" placeholder="Ex.: 4240656 ou nome do cliente"></label>
      <button>Buscar</button>
      <a href="#novo" class="tag" style="padding:8px 12px">+ Nova pasta</a>
    </form>
    <form method="post" action="/processos/preencher-partes" style="margin:-6px 0 12px"><button class="claro" title="Lê as publicações e preenche autor, parte contrária e cliente (autor pessoa física x plataforma)">Preencher partes e clientes pelas publicações</button></form>
    <div class="filtros">
      <a href="/processos?status=ativo" class="${status === "ativo" && !semCliente ? "ativo" : ""}">Ativos (${tot?.ativos || 0})</a>
      <a href="/processos?status=encerrado" class="${status === "encerrado" ? "ativo" : ""}">Encerrados (${tot?.encerrados || 0})</a>
      <a href="/processos?status=todos&tipo=caso" class="${tipoF === "caso" ? "ativo" : ""}">Casos (${tot?.casos || 0})</a>
      <a href="/processos?status=todos" class="${status === "todos" ? "ativo" : ""}">Todos (${tot?.todos || 0})</a>
      <a href="/processos?status=ativo&sem_cliente=1" class="${semCliente ? "ativo" : ""}">Sem cliente</a>
    </div>
    <div class="filtros">${filtrosEtiqueta}${etiqueta ? `<a href="/processos?status=${esc(status)}">limpar etiqueta</a>` : ""}</div>
    <div class="painel"><table>
      <tr><th>Título / processo</th><th>Cliente</th><th>Ação / foro</th><th style="text-align:right">Incidentes</th><th>Últ. mov.</th></tr>
      ${linhas || '<tr><td colspan="5" class="vazio">Nenhum processo nesta lista.</td></tr>'}
    </table></div>
    <div class="painel" id="novo"><h2>Nova pasta</h2><div class="sub">Processo que ainda não teve publicação no DJEN, ou caso (sem número, acompanhado à mão)</div>
      <form class="linha" method="post" action="/processos/novo">
        <label>Tipo<select name="tipo" onchange="var c=this.value==='caso';var n=this.form.numero;n.required=!c;n.parentNode.style.display=c?'none':''"><option value="processo">Processo judicial</option><option value="caso">Caso</option></select></label>
        <label>Número do processo<input name="numero" required></label>
        <label style="flex:1">Título (cliente x parte contrária)<input name="titulo"></label>
        <label>Classe<input name="classe" placeholder="Ex.: Procedimento Comum Cível"></label>
        <label>Vara/órgão<input name="orgao"></label>
        <button class="ocre">Criar pasta</button>
      </form></div>`;
}

export async function criarPasta(env, form, usuario) {
  if (form.get("tipo") === "caso") {
    const c = await novoNumeroCaso(env.DB);
    await env.DB.prepare("INSERT INTO processos (numero, numero_mascara, titulo, classe, tipo, ultima_mov, criado_por, observacoes) VALUES (?, ?, ?, ?, 'caso', date('now'), ?, ?)")
      .bind(c.numero, c.mascara, str(form, "titulo") || "Caso", str(form, "classe") || "Caso", usuario?.email || null, str(form, "orgao")).run();
    return c.numero;
  }
  const numero = soDigitos(form.get("numero"));
  if (!numero) return null;
  await env.DB.prepare(
    `INSERT INTO processos (numero, numero_mascara, titulo, classe, orgao, tribunal, ultima_mov, criado_por)
     VALUES (?, ?, ?, ?, ?, ?, date('now'), ?)
     ON CONFLICT(numero) DO UPDATE SET titulo = COALESCE(titulo, excluded.titulo)`
  ).bind(numero, mascara(numero), str(form, "titulo"), str(form, "classe"), str(form, "orgao"),
    numero.length === 20 && numero.slice(13, 16) === "826" ? "TJSP" : null, usuario?.email || null).run();
  return numero;
}

function str(form, nome) {
  const v = String(form.get(nome) || "").trim();
  return v || null;
}

// ---------------- Pasta ----------------

const TIPOS_ATIVIDADE = {
  prazo: { rotulo: "Prazo", quadro: "prazos", coluna: "A fazer" },
  tarefa: { rotulo: "Tarefa", quadro: "tarefas", coluna: "A fazer" },
  audiencia: { rotulo: "Audiência", quadro: "audiencias", coluna: "Agendada" },
  evento: { rotulo: "Evento", quadro: "eventos", coluna: "Agendado" },
};
const FINAIS_PASTA = ["Protocolado", "Distribuída", "Realizada", "Realizado", "Concluída"];
const ROTULO_QUADRO = { prazos: "PRAZO", iniciais: "INICIAL", audiencias: "AUDIÊNCIA", eventos: "EVENTO" };

const CSS_PASTA = `
.inline-edit{display:inline-block;margin-left:8px;font-size:13px}.inline-edit summary{cursor:pointer;color:var(--ocre);text-decoration:underline;display:inline}
.inline-edit form{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:6px}.inline-edit input{min-width:280px;padding:5px 8px}

.cab{background:#fff;border:1px solid var(--linha);border-radius:10px;padding:18px 20px;margin-bottom:16px;display:flex;gap:20px;align-items:flex-start;flex-wrap:wrap}
.cab .info{flex:1;min-width:260px;font-size:14px;line-height:1.7}
.cab .info b{color:var(--cinza);font-weight:400;display:inline-block;min-width:96px}
.mais{position:relative}
.mais summary{list-style:none;background:var(--ocre);color:#fff;border-radius:8px;padding:9px 16px;cursor:pointer;font-weight:500;font-size:15px;margin:0}
.mais summary::-webkit-details-marker{display:none}
.mais .menu{position:absolute;right:0;top:44px;background:#fff;border:1px solid var(--linha);border-radius:10px;box-shadow:0 8px 24px rgba(8,51,67,.15);padding:6px 0;width:230px;z-index:5}
.mais .menu a{display:block;padding:8px 16px;color:var(--azul);text-decoration:none;font-size:14px}
.mais .menu a:hover{background:var(--fundo)}
.mais .menu hr{border:0;border-top:1px solid var(--linha);margin:6px 0}
.abas{display:flex;gap:4px;border-bottom:1px solid var(--linha);margin-bottom:16px}
.abas a{padding:10px 16px;text-decoration:none;color:var(--cinza);border-bottom:3px solid transparent;font-size:15px}
.abas a.ativo{color:var(--azul);border-bottom-color:var(--ocre);font-weight:500}
.abas .cont{background:var(--azul);color:#fff;border-radius:9px;font-size:11px;padding:1px 6px;margin-left:4px}
dl.dados{display:grid;grid-template-columns:160px 1fr;gap:8px 12px;margin:0;font-size:14px}
dl.dados dt{color:var(--cinza)}
dl.dados dd{margin:0}
.ativ{display:grid;grid-template-columns:90px 1fr;gap:8px;padding:10px 0;border-bottom:1px solid #f0ece4;font-size:14px}
.ativ .tipo{font-size:11px;font-weight:500;letter-spacing:.05em;color:var(--ocre)}
.ativ.feita{opacity:.55}
.ativ.atrasada .tipo{color:var(--alerta)}
.hist{display:grid;grid-template-columns:90px 22px 1fr;gap:6px;padding:9px 0;border-bottom:1px solid #f0ece4;font-size:14px}
.hist .q{color:var(--cinza);font-size:13px}
.hist .ic{color:var(--ocre)}
`;

function formAtividade(p, tipo, usuarios, eu, oculto) {
  const t = TIPOS_ATIVIDADE[tipo];
  const quando = tipo === "audiencia" || tipo === "evento";
  return `<div class="painel" id="novo-${tipo}"><h2>Novo(a) ${t.rotulo.toLowerCase()}</h2>
    <form class="linha" method="post" action="/processos/${esc(p.numero)}/atividade">${oculto}
      <input type="hidden" name="tipo" value="${tipo}">
      <label style="flex:1 1 100%">Descrição<input name="titulo" required placeholder="${tipo === "audiencia" ? "Audiência de conciliação" : tipo === "prazo" ? "Ex.: Réplica" : "Ex.: acompanhar liminar"}"></label>
      <label>Responsável<select name="responsavel">${usuarios.map((u) => `<option value="${esc(u.email)}" ${u.email === eu ? "selected" : ""}>${esc(u.nome)}</option>`).join("")}</select></label>
      <label>${quando ? "Data" : "Prazo interno"}<input type="date" name="data" required></label>
      ${quando ? '<label>Hora<input type="time" name="hora"></label>' : ""}
      ${tipo === "prazo" ? '<label>Prazo legal<input type="date" name="prazo_legal"></label><label style="flex-direction:row;align-items:center;gap:4px;color:var(--azul)"><input type="checkbox" name="validacao" value="1">Exige validação</label>' : ""}
      <label style="flex:1 1 100%">Observações<input name="observacoes"></label>
      <button class="ocre">Criar ${t.rotulo.toLowerCase()}</button>
    </form></div>`;
}

function formHistorico(p, tipo, oculto) {
  const rot = { manual: "Histórico manual", atendimento: "Atendimento", documento: "Documento ou link" }[tipo];
  return `<div class="painel" id="novo-${tipo}"><h2>${rot}</h2>
    <form class="linha" method="post" action="/processos/${esc(p.numero)}/historico">${oculto}
      <input type="hidden" name="tipo" value="${tipo}">
      <label style="flex:1 1 100%">Título<input name="titulo" required placeholder="${tipo === "documento" ? "Ex.: Contrato de honorários" : tipo === "atendimento" ? "Ex.: Ligação com o cliente" : "Ex.: Petição de emenda protocolada"}"></label>
      <label>Data<input type="date" name="data" value="${new Date().toISOString().slice(0, 10)}"></label>
      ${tipo === "documento" ? '<label style="flex:1">Link (Google Drive, tribunal etc.)<input name="link" type="url" placeholder="https://"></label>' : ""}
      <label style="flex:1 1 100%">${tipo === "atendimento" ? "Resumo da conversa" : "Detalhes"}<input name="texto"></label>
      <button class="ocre">Salvar</button>
    </form></div>`;
}

export async function telaProcesso(env, numero, usuarios, usuario, podeEditar, aba = "resumo", novo = "") {
  // Todos, exceto somente leitura: etiquetas, encerrar, vincular incidentes, histórico/comentários e atividades.
  const podeOperar = usuario.papel !== "leitura";
  const p = await env.DB.prepare("SELECT * FROM processos WHERE numero = ?").bind(numero).first();
  if (!p) return null;
  const nomes = Object.fromEntries(usuarios.map((u) => [u.email, u.nome]));
  const cliente = p.cliente_id ? await env.DB.prepare("SELECT * FROM clientes WHERE id = ?").bind(p.cliente_id).first() : null;
  const sugerido = await clienteSugerido(env.DB, p);
  const { results: clientesLista } = podeEditar ? await env.DB.prepare("SELECT id, nome FROM clientes ORDER BY nome").all() : { results: [] };
  const raiz = p.principal || p.numero;
  const { results: familia } = await env.DB.prepare(
    "SELECT * FROM processos WHERE principal = ? OR numero = ? ORDER BY numero = ? DESC, criado_em"
  ).bind(raiz, raiz, raiz).all();
  const numeros = familia.map((f) => f.numero);
  const marcas = numeros.map(() => "?").join(",");
  // Cada processo tem atividades e histórico próprios; o vínculo só indica a "mãe" e os "filhotes".
  const { results: pubs } = await env.DB.prepare(
    "SELECT * FROM publicacoes WHERE processo = ? ORDER BY data_disponibilizacao DESC LIMIT 200"
  ).bind(p.numero).all();
  // Colaboradores veem somente as atividades atribuídas a eles.
  const soMinhas = usuario.papel !== "admin";
  const { results: tarefas } = await env.DB.prepare(
    `SELECT * FROM tarefas WHERE REPLACE(REPLACE(REPLACE(COALESCE(processo,''),'-',''),'.',''),' ','') = ?
     ${soMinhas ? "AND responsavel = ?" : ""} ORDER BY prazo_interno IS NULL, prazo_interno`
  ).bind(p.numero, ...(soMinhas ? [usuario.email] : [])).all();
  const { results: hist } = await env.DB.prepare(
    "SELECT * FROM historicos WHERE processo = ? ORDER BY COALESCE(data, criado_em) DESC"
  ).bind(p.numero).all();
  const { results: movs } = await env.DB.prepare("SELECT * FROM movimentos WHERE processo = ? ORDER BY data DESC LIMIT 400").bind(p.numero).all();
  // Apenas um lembrete do que está aberto nos processos vinculados (sem misturar as atividades).
  const { results: abertasVinc } = await env.DB.prepare(
    `SELECT REPLACE(REPLACE(REPLACE(COALESCE(processo,''),'-',''),'.',''),' ','') num, COUNT(*) n, MIN(prazo_interno) prox
     FROM tarefas WHERE REPLACE(REPLACE(REPLACE(COALESCE(processo,''),'-',''),'.',''),' ','') IN (${marcas})
       AND coluna NOT IN ('Protocolado','Distribuída','Realizada','Realizado','Concluída') ${soMinhas ? "AND responsavel = ?" : ""} GROUP BY 1`
  ).bind(...numeros, ...(soMinhas ? [usuario.email] : [])).all();
  const vinc = Object.fromEntries(abertasVinc.map((r) => [r.num, r]));
  const idsTarefas = tarefas.map((t) => t.id);
  const { results: evs } = idsTarefas.length
    ? await env.DB.prepare(`SELECT e.*, t.peca, t.titulo FROM eventos e JOIN tarefas t ON t.id = e.tarefa_id WHERE e.tarefa_id IN (${idsTarefas.map(() => "?").join(",")}) ORDER BY e.id DESC`).bind(...idsTarefas).all()
    : { results: [] };

  const hoje = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
  const ult = (await env.DB.prepare(`SELECT ${SQL_ULTIMO} AS u FROM processos p WHERE p.numero = ?`).bind(p.numero).first())?.u;
  const diasParado = ult ? Math.floor((Date.parse(hoje) - Date.parse(ult)) / 86400000) : null;
  const tags = JSON.parse(p.etiquetas || "[]");
  const etiquetasBanco = await listarEtiquetas(env.DB);
  const cores = mapaCores(etiquetasBanco);
  const volta = `/processos/${p.numero}?aba=${aba}`;
  const oculto = `<input type="hidden" name="volta" value="${esc(volta)}">`;
  const abertas = tarefas.filter((t) => !FINAIS_PASTA.includes(t.coluna));
  const criador = p.criado_por ? nomes[p.criado_por] || p.criado_por : "captura automática (DJEN)";

  // ---- cabeçalho ----
  const menuMais = podeOperar
    ? `<details class="mais"><summary>+ Adicionar</summary><div class="menu">
        <a href="?aba=${aba}&novo=tarefa#novo-tarefa">Tarefa</a>
        <a href="?aba=${aba}&novo=evento#novo-evento">Evento</a>
        ${podeEditar ? `<a href="?aba=${aba}&novo=prazo#novo-prazo">Prazo</a>` : ""}
        <a href="?aba=${aba}&novo=audiencia#novo-audiencia">Audiência</a>
        <a href="?aba=${aba}&novo=manual#novo-manual">Histórico manual</a>
        <hr>
        <a href="?aba=${aba}&novo=atendimento#novo-atendimento">Atendimento</a>
        <a href="?aba=${aba}&novo=documento#novo-documento">Documento ou link</a>
        <hr>
        <a href="?aba=resumo#incidentes">Recurso ou desdobramento</a>
        <a href="#etiquetas-pasta" onclick="var d=document.getElementById('etiquetas-pasta');if(d)d.open=true">Etiquetas</a>
        <a href="?aba=dados">${podeEditar ? "Editar dados" : "Encerrar ou reabrir"}</a>
      </div></details>`
    : "";

  const cabecalho = `<style>${CSS_PASTA}</style>
    <div class="cab"><div class="info">
      <div><b>${p.tipo === "caso" ? "Caso" : "Processo"}</b> ${esc(p.numero_mascara || mascara(p.numero))}${p.tipo === "caso" ? ' <span class="tag" style="background:var(--azul);color:#fff">caso</span>' : ""}${p.link_tribunal ? ` · <a href="${esc(p.link_tribunal)}" target="_blank" rel="noopener">abrir no tribunal</a>` : ""}</div>
      <div><b>Cliente</b> ${cliente ? `<a href="/clientes/${cliente.id}">${esc(cliente.nome)}</a>` : '<span class="meta">não vinculado</span>'}
        ${cliente && p.cliente_origem === "automatico" ? `<span class="tag ocre" title="Vinculado automaticamente pela regra: autor pessoa física x plataforma">automático · conferir</span>${podeEditar
          ? `<form method="post" action="/processos/${esc(p.numero)}/cliente" style="display:inline;margin-left:4px">${oculto}<input type="hidden" name="cliente_id" value="${cliente.id}"><button class="claro" style="padding:2px 8px;font-size:12px">Confirmar</button></form>` : ""}` : ""}
        ${podeEditar ? `<details class="inline-edit"><summary>${cliente ? "trocar" : "vincular"}</summary>
          <form method="post" action="/processos/${esc(p.numero)}/cliente">${oculto}${opcoesClientesDatalist(clientesLista)}
            <input name="cliente" list="lista-clientes" required placeholder="Digite o nome: escolha da lista ou cadastre novo" value="${!cliente && p.polo_ativo ? esc(nomeDoAutor(p.polo_ativo)) : ""}">
            <button class="ocre">Salvar</button>
            <span class="meta">Se o nome não estiver cadastrado, o cliente é criado e vinculado.</span></form></details>` : ""}</div>
      ${p.polo_passivo || p.polo_ativo ? `<div><b>Partes</b> ${esc(p.polo_ativo || "?")} <span class="meta">x</span> ${esc(p.polo_passivo || "?")}</div>` : ""}
      <div><b>Status</b> ${p.status === "encerrado" ? `<span class="tag vermelha">encerrado</span> ${esc(formatarData(p.encerrado_em))}` : `Ativo${p.principal ? " · incidente" : ""}`}</div>
      <div><b>Responsável</b> ${podeEditar
        ? `<form method="post" action="/processos/${esc(p.numero)}/responsavel" style="display:inline">${oculto}<select name="responsavel" onchange="this.form.submit()" style="padding:3px 6px">
            <option value="">não definido</option>${usuarios.map((u) => `<option value="${esc(u.email)}" ${u.email === p.responsavel ? "selected" : ""}>${esc(u.nome)}</option>`).join("")}</select></form>`
        : esc(nomes[p.responsavel] || "não definido")}</div>
      <div><b>Criado por</b> ${esc(criador)}</div>
      ${ult ? `<div><b>Último movimento</b> ${esc(formatarData(ult))}${diasParado >= 30 && p.status !== "encerrado" ? ` <span class="tag vermelha">parado há ${diasParado} dias</span>` : ` <span class="meta">(${diasParado} dia${diasParado === 1 ? "" : "s"})</span>`}</div>` : ""}
      <div style="margin-top:6px"><b>Etiquetas</b> ${tagsHtml(tags, cores) || '<span class="meta">nenhuma</span>'}
        ${podeOperar ? `<details class="inline-edit" id="etiquetas-pasta"><summary>🏷 ${tags.length ? "editar" : "adicionar"}</summary>
          <form method="post" action="/processos/${esc(p.numero)}/etiquetas">${oculto}
            <div style="display:flex;flex-wrap:wrap;gap:8px;max-width:640px">${etiquetasBanco.map(({ nome: e }) => `<label style="display:flex;gap:4px;align-items:center;flex-direction:row"><input type="checkbox" name="e" value="${esc(e)}" ${tags.includes(e) ? "checked" : ""}>${tagsHtml([e], cores)}</label>`).join("")}</div>
            <input name="novas" placeholder="Nova etiqueta (separe várias por vírgula)">
            <button class="ocre">Salvar etiquetas</button></form></details>` : ""}</div>
    </div>${menuMais}</div>
    ${!cliente && sugerido && podeEditar ? `<div class="aviso">Cliente provável: <strong>${esc(sugerido.nome)}</strong> (mesmo nome do autor).
        <form method="post" action="/processos/${esc(p.numero)}/cliente" style="display:inline;margin-left:8px">${oculto}
        <input type="hidden" name="cliente_id" value="${sugerido.id}"><button class="ocre" style="padding:4px 10px">Confirmar cliente</button></form></div>`
      : !cliente && p.polo_ativo && podeEditar ? `<div class="aviso">Processo sem cliente.
        <form method="post" action="/processos/${esc(p.numero)}/criar-cliente" style="display:inline;margin-left:8px">${oculto}
        <button class="claro" style="padding:4px 10px">Cadastrar "${esc(nomeDoAutor(p.polo_ativo))}" como cliente</button></form>
        ou vincule na aba <a href="?aba=dados">Dados</a>.</div>` : ""}
    <div class="abas">
      <a href="?aba=resumo" class="${aba === "resumo" ? "ativo" : ""}">Resumo</a>
      <a href="?aba=atividades" class="${aba === "atividades" ? "ativo" : ""}">Atividades<span class="cont">${abertas.length}</span></a>
      <a href="?aba=historico" class="${aba === "historico" ? "ativo" : ""}">Histórico</a>
      ${podeOperar ? `<a href="?aba=dados" class="${aba === "dados" ? "ativo" : ""}">Dados e encerramento</a>` : ""}
    </div>
    ${novo && TIPOS_ATIVIDADE[novo] && podeOperar && (novo !== "prazo" || podeEditar) ? formAtividade(p, novo, usuarios, usuario.email, oculto) : ""}
    ${novo && ["manual", "atendimento", "documento"].includes(novo) && podeOperar ? formHistorico(p, novo, oculto) : ""}`;

  // ---- blocos reutilizáveis ----
  const linhaAtividade = (t) => {
    const feita = FINAIS_PASTA.includes(t.coluna);
    const atrasada = !feita && t.prazo_interno && t.prazo_interno < hoje;
    return `<div class="ativ ${feita ? "feita" : ""} ${atrasada ? "atrasada" : ""}">
      <div class="tipo">${esc(ROTULO_QUADRO[t.quadro] || "TAREFA")}${t.tipo === "tarefa" ? "<br>TAREFA" : ""}</div>
      <div><a href="/tarefas/${t.id}" style="text-decoration:none"><strong>${t.prazo_interno ? esc(formatarData(t.prazo_interno)) + (t.hora ? " " + esc(t.hora) : "") + " · " : ""}${esc(t.peca || t.titulo)}</strong></a>
        <div class="meta">${esc(nomes[t.responsavel] || "")} · ${esc(t.coluna)}${atrasada ? " · atrasada" : ""}${t.exige_validacao ? (t.aprovada_por ? " · aprovada" : " · valida o sócio") : ""}</div></div></div>`;
  };

  const historicoItens = [
    ...pubs.map((x) => {
      const ia = x.ia_json ? JSON.parse(x.ia_json) : null;
      return { data: x.data_disponibilizacao, ic: '<span title="Publicação (diário / intimação)">📄</span>', html: `<strong>${esc(x.tipo_comunicacao || "Publicação")} no DJEN</strong> · ${esc(x.processo_mascara || "")}<br>${ia ? esc(ia.resumo) : x.sigiloso ? "Processo sigiloso: teor no sistema do tribunal." : "Ainda não classificada."}<details><summary>Teor</summary><pre>${esc(x.texto)}</pre></details>` };
    }),
    ...movs.map((m) => ({
      data: m.data.slice(0, 10),
      ic: '<span title="Andamento automático do tribunal (DataJud/CNJ)">☁️</span>',
      html: `<strong>${esc(m.nome)}</strong> <span class="meta">andamento automático${m.data.length > 10 ? " · " + esc(m.data.slice(11, 16)) : ""}${m.grau ? " · " + esc(m.grau) : ""}</span>${m.complemento ? "<br>" + esc(m.complemento) : ""}${m.orgao ? `<div class="meta">${esc(m.orgao)}</div>` : ""}`,
    })),
    ...hist.map((h) => ({
      data: h.data || String(h.criado_em).slice(0, 10),
      ic: h.tipo === "atendimento" ? "☎" : h.tipo === "documento" ? "📎" : "✎",
      html: `<strong>${esc(h.titulo)}</strong>${h.tipo !== "manual" ? ` <span class="tag">${esc(h.tipo)}</span>` : ""}${h.texto ? "<br>" + esc(h.texto) : ""}${h.link ? `<br><a href="${esc(h.link)}" target="_blank" rel="noopener">${esc(h.link)}</a>` : ""}<div class="meta">${esc(nomes[h.usuario] || h.usuario || "")}</div>`,
    })),
    ...evs.map((e) => ({
      data: String(e.em).slice(0, 10),
      ic: e.acao === "aprovou" ? "✔" : "●",
      html: `<strong>${e.acao === "criada" ? "Atividade criada" : e.acao === "aprovou" ? "Peça aprovada" : "Atividade movida para " + esc(e.para)}</strong> (${esc(nomes[e.usuario] || e.usuario || "")}) · ${esc(e.peca || e.titulo || "")}`,
    })),
  ].sort((a, b) => String(b.data).localeCompare(String(a.data)));
  const renderHist = (lista) =>
    lista.map((h) => `<div class="hist"><div class="q">${esc(formatarData(h.data))}</div><div class="ic">${h.ic}</div><div>${h.html}</div></div>`).join("");

  // Sugestões de incidentes
  let sugestoes = [];
  if (p.cliente_id || p.polo_ativo) {
    const { results } = await env.DB.prepare(
      `SELECT numero, numero_mascara, classe FROM processos
       WHERE principal IS NULL AND numero NOT IN (${marcas}) AND (${p.cliente_id ? "cliente_id = ?" : "0"} OR polo_ativo LIKE ?) LIMIT 10`
    ).bind(...numeros, ...(p.cliente_id ? [p.cliente_id] : []), `%${nomeDoAutor(p.polo_ativo) || "@@@"}%`).all();
    sugestoes = results;
  }
  const listaFamilia = familia
    .map((f) => {
      const ehRaiz = f.numero === raiz;
      const ehEste = f.numero === p.numero;
      const v = vinc[f.numero];
      return `<div class="item" ${ehEste ? 'style="background:var(--fundo);border-radius:6px;padding:6px 8px"' : ""}><a href="/processos/${esc(f.numero)}"><strong>${esc(f.classe || "Processo")}</strong></a>
        ${ehEste ? '<span class="tag" style="background:var(--azul);color:#fff">você está aqui</span>' : ""}
        ${ehRaiz ? '<span class="tag ocre">principal</span>' : `<span class="tag">${f.vinculo_origem === "automatico" ? "vínculo automático" : "incidente"}</span>`}
        ${f.status === "encerrado" ? '<span class="tag vermelha">encerrado</span>' : ""}
        ${podeOperar && !ehRaiz ? `<form method="post" action="/processos/${esc(f.numero)}/desvincular" style="display:inline;margin-left:6px">${oculto}<button class="claro" style="padding:3px 8px;font-size:12px">Desvincular</button></form>` : ""}
        <div class="quando">${esc(f.numero_mascara || mascara(f.numero))} · ${esc(f.orgao || "")}
          ${!ehEste && v ? ` · <a href="/processos/${esc(f.numero)}?aba=atividades">${v.n} ${v.n === 1 ? "atividade aberta" : "atividades abertas"}${v.prox ? ", próxima em " + esc(formatarData(v.prox)) : ""}</a>` : ""}</div></div>`;
    })
    .join("");
  const blocoIncidentes = `<div class="painel" id="incidentes"><h2>Recursos e desdobramentos</h2><div class="sub">Processo principal e incidentes. Atividades e histórico de cada um ficam na própria pasta</div>
    ${listaFamilia}
    ${podeOperar ? `${!p.principal ? `<form class="linha" method="post" action="/processos/${esc(raiz)}/adicionar-incidente">${oculto}
        <label style="flex:1">Adicionar incidente a este processo<input name="incidente" placeholder="número do incidente"></label><button class="ocre">Adicionar incidente</button></form>` : ""}
      <form class="linha" method="post" action="/processos/${esc(p.numero)}/vincular-principal">${oculto}
        <label style="flex:1">${p.principal ? "Trocar o processo principal" : "Este processo é incidente de outro? Informe o principal"}<input name="principal" placeholder="número do processo principal"></label><button class="claro">Vincular ao principal</button></form>
      ${sugestoes.length ? `<div class="sub" style="margin-top:12px">Possíveis processos relacionados (mesmo cliente ou autor). Confira antes de vincular</div>
        ${sugestoes.map((s) => `<div class="item">${esc(s.classe || "")} · <a href="/processos/${esc(s.numero)}">${esc(s.numero_mascara || mascara(s.numero))}</a>
          <form method="post" action="/processos/${esc(raiz)}/adicionar-incidente" style="display:inline;margin-left:6px">${oculto}<input type="hidden" name="incidente" value="${esc(s.numero)}"><button class="claro" style="padding:3px 8px;font-size:12px">Vincular como incidente</button></form></div>`).join("")}` : ""}` : ""}
  </div>`;

  const docs = hist.filter((h) => h.tipo === "documento");
  const atends = hist.filter((h) => h.tipo === "atendimento");
  const ultimoResumo = pubs.find((x) => x.ia_json);

  let conteudo = "";
  if (aba === "atividades") {
    conteudo = `<div class="painel"><h2>Atividades do processo</h2><div class="sub">Prazos, tarefas, audiências e eventos do principal e dos incidentes</div>
      ${tarefas.map(linhaAtividade).join("") || '<p class="vazio">Nenhuma atividade. Use o botão + Adicionar.</p>'}</div>`;
  } else if (aba === "historico") {
    conteudo = `<div class="painel"><h2>Histórico completo</h2><div class="sub">📄 publicações · ☁️ andamentos automáticos do tribunal (DataJud/CNJ, processos públicos, sem o teor) · ✎ registros da equipe${p.datajud_sync_em ? ` · andamentos atualizados em ${esc(formatarData(String(p.datajud_sync_em).slice(0, 10)))}` : ""}</div>
      ${renderHist(historicoItens) || '<p class="vazio">Sem histórico.</p>'}</div>`;
  } else if (aba === "dados" && podeOperar) {
    conteudo = await abaDados(env, p, cliente, usuarios, tags, oculto, etiquetasBanco, podeEditar);
  } else {
    conteudo = `<div class="grade">
      <div>
        <div class="painel"><h2>Dados do processo</h2><div class="sub">Resumo da pasta</div>
          <dl class="dados">
            <dt>Ação</dt><dd>${esc(p.classe || "")}</dd>
            <dt>Número</dt><dd>${esc(p.numero_mascara || mascara(p.numero))}</dd>
            <dt>Juízo</dt><dd>${esc(p.orgao || "")} ${p.tribunal ? "· " + esc(p.tribunal) : ""}</dd>
            ${p.polo_ativo ? `<dt>Polo ativo</dt><dd>${esc(p.polo_ativo)}</dd><dt>Polo passivo</dt><dd>${esc(p.polo_passivo || "")}</dd>` : ""}
            <dt>Conta afetada</dt><dd>${esc([p.plataforma, p.conta_afetada].filter(Boolean).join(" · ") || "")}</dd>
            <dt>Valor da causa</dt><dd>${esc(p.valor_causa || "")}</dd>
            <dt>Val. condenação</dt><dd>${esc(p.valor_condenacao || "")}</dd>
            <dt>Distribuído em</dt><dd>${esc(formatarData(p.data_distribuicao))}</dd>
            ${ultimoResumo ? `<dt>Último ato</dt><dd>${esc(JSON.parse(ultimoResumo.ia_json).resumo)}</dd>` : ""}
            ${p.observacoes ? `<dt>Observações</dt><dd>${esc(p.observacoes)}</dd>` : ""}
          </dl></div>
        <div class="painel"><h2>Últimos históricos</h2><div class="sub"><a href="?aba=historico">Ver histórico completo</a></div>${renderHist(historicoItens.slice(0, 6)) || '<p class="vazio">Sem histórico.</p>'}</div>
        ${blocoIncidentes}
      </div>
      <div>
        <div class="painel"><h2>Próximas atividades</h2><div class="sub"><a href="?aba=${aba}&novo=tarefa#novo-tarefa">+ adicionar</a></div>${abertas.slice(0, 8).map(linhaAtividade).join("") || '<p class="vazio">Nenhuma atividade aberta.</p>'}</div>
        <div class="painel"><h2>Documentos</h2><div class="sub"><a href="?aba=${aba}&novo=documento#novo-documento">+ adicionar documento ou link</a></div>
          ${docs.map((d) => `<div class="item"><a href="${esc(d.link || "#")}" target="_blank" rel="noopener">${esc(d.titulo)}</a><div class="quando">${esc(formatarData(d.data))}</div></div>`).join("") || '<p class="vazio">Ainda sem documentos neste processo.</p>'}</div>
        <div class="painel"><h2>Atendimentos</h2><div class="sub"><a href="?aba=${aba}&novo=atendimento#novo-atendimento">+ adicionar atendimento</a></div>
          ${atends.map((a) => `<div class="item"><strong>${esc(a.titulo)}</strong>${a.texto ? "<br>" + esc(a.texto) : ""}<div class="quando">${esc(formatarData(a.data))} · ${esc(nomes[a.usuario] || "")}</div></div>`).join("") || '<p class="vazio">Ainda sem atendimentos neste processo.</p>'}</div>
      </div>
    </div>`;
  }

  return { titulo: p.titulo || p.numero_mascara || mascara(p.numero), corpo: cabecalho + conteudo };
}

async function abaDados(env, p, cliente, usuarios, tags, oculto, etiquetasBanco, podeEditar = true) {
  const { results: clientes } = await env.DB.prepare("SELECT id, nome FROM clientes ORDER BY nome").all();
  return `<div class="grade"><div>
    ${podeEditar ? `<div class="painel"><h2>Dados do processo</h2><div class="sub">Informações da pasta</div>
      ${opcoesClientesDatalist(clientes)}
      <form class="linha" method="post" action="/processos/${esc(p.numero)}/editar">${oculto}
        <label style="flex:1 1 100%">Título (cliente x parte contrária)<input name="titulo" value="${esc(p.titulo || "")}"></label>
        <label style="flex:1 1 100%">Cliente (digite para buscar)<input name="cliente" list="lista-clientes" value="${cliente ? esc(cliente.nome) + " #" + cliente.id : ""}" placeholder="nome do cliente cadastrado"></label>
        <label>Plataforma<select name="plataforma">${["", "Instagram", "Facebook", "WhatsApp", "Google", "YouTube", "TikTok", "X", "Outra"]
          .map((o) => `<option ${o === (p.plataforma || "") ? "selected" : ""}>${o}</option>`).join("")}</select></label>
        <label>Conta afetada (@ ou link)<input name="conta_afetada" value="${esc(p.conta_afetada || "")}"></label>
        <label>Valor da causa<input name="valor_causa" value="${esc(p.valor_causa || "")}" placeholder="R$"></label>
        <label>Valor da condenação<input name="valor_condenacao" value="${esc(p.valor_condenacao || "")}" placeholder="R$"></label>
        <label>Distribuição<input type="date" name="data_distribuicao" value="${esc(p.data_distribuicao || "")}"></label>
        <label>Responsável<select name="responsavel"><option value=""></option>${usuarios
          .map((u) => `<option value="${esc(u.email)}" ${u.email === p.responsavel ? "selected" : ""}>${esc(u.nome)}</option>`).join("")}</select></label>
        <label style="flex:1 1 100%">Link no tribunal<input name="link_tribunal" type="url" value="${esc(p.link_tribunal || "")}" placeholder="https://eproc..."></label>
        <label style="flex:1 1 100%">Observações<input name="observacoes" value="${esc(p.observacoes || "")}"></label>
        <button>Salvar dados</button>
      </form></div>` : ""}
    <div class="painel"><h2>Etiquetas</h2><div class="sub">A IA adiciona as que identifica; aqui você corrige ou cria novas</div>
      <form class="linha" method="post" action="/processos/${esc(p.numero)}/etiquetas">${oculto}
        ${etiquetasBanco.map(({ nome: e }) => `<label style="flex-direction:row;align-items:center;gap:4px;color:var(--azul)"><input type="checkbox" name="e" value="${esc(e)}" ${tags.includes(e) ? "checked" : ""}>${esc(e)}</label>`).join("")}
        <label style="flex:1 1 100%">Nova etiqueta (separe várias por vírgula)<input name="novas" placeholder="Ex.: tutela recursal, perícia, acordo em negociação"></label>
        <button class="claro">Atualizar etiquetas</button>
      </form></div>
  </div><div>
    <div class="painel"><h2>${p.status === "encerrado" ? "Processo encerrado" : "Encerrar processo"}</h2>
    ${p.status === "encerrado"
      ? `<p>Encerrado em ${esc(formatarData(p.encerrado_em))} · ${esc(p.motivo_encerramento || "")}</p>
         <form method="post" action="/processos/${esc(p.numero)}/reabrir">${oculto}<button class="claro">Reabrir processo</button></form>`
      : `<div class="sub">Tarefas abertas continuam no kanban até serem concluídas</div>
         <form class="linha" method="post" action="/processos/${esc(p.numero)}/encerrar">${oculto}
           <label>Motivo<select name="motivo">${MOTIVOS_ENCERRAMENTO.map((m) => `<option>${m}</option>`).join("")}</select></label>
           <label>Data<input type="date" name="data" value="${new Date().toISOString().slice(0, 10)}"></label>
           <label style="flex:1 1 100%">Observação<input name="obs"></label>
           <button style="background:var(--alerta)">Encerrar processo</button>
         </form>`}</div>
  </div></div>`;
}

export async function criarAtividade(env, usuario, numero, form) {
  const tipo = String(form.get("tipo") || "tarefa");
  const t = TIPOS_ATIVIDADE[tipo] || TIPOS_ATIVIDADE.tarefa;
  const titulo = String(form.get("titulo") || "").trim();
  const data = str(form, "data");
  if (!titulo || !data) return null;
  const p = await env.DB.prepare("SELECT numero_mascara FROM processos WHERE numero = ?").bind(numero).first();
  const legal = str(form, "prazo_legal");
  const prazo = t.quadro === "prazos" ? ajustarPrazoInterno(data, legal, await carregarFeriados(env.DB)) : data;
  const res = await env.DB.prepare(
    `INSERT INTO tarefas (quadro, coluna, titulo, peca, processo, responsavel, prazo_interno, prazo_legal,
      exige_validacao, observacoes, criada_por, tipo, hora) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(t.quadro, t.coluna, titulo, titulo, p?.numero_mascara || mascara(numero), str(form, "responsavel") || usuario.email,
    prazo, legal, form.get("validacao") ? 1 : 0, str(form, "observacoes"), usuario.email, tipo, str(form, "hora")).run();
  return res.meta.last_row_id;
}

export async function criarHistorico(env, usuario, numero, form) {
  const titulo = String(form.get("titulo") || "").trim();
  if (!titulo) return;
  const tipo = ["manual", "atendimento", "documento"].includes(String(form.get("tipo"))) ? String(form.get("tipo")) : "manual";
  const link = str(form, "link");
  await env.DB.prepare("INSERT INTO historicos (processo, tipo, titulo, texto, link, data, usuario) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(numero, tipo, titulo, str(form, "texto"), link && /^https?:\/\//.test(link) ? link : null, str(form, "data"), usuario.email).run();
}

// ---------------- Ações ----------------

export async function editarProcesso(env, numero, form) {
  const clienteId = idDoCampoCliente(form.get("cliente"));
  await env.DB.prepare(
    `UPDATE processos SET titulo = ?, cliente_id = ?, plataforma = ?, conta_afetada = ?, valor_causa = ?, valor_condenacao = ?,
       data_distribuicao = ?, responsavel = ?, link_tribunal = ?, observacoes = ? WHERE numero = ?`
  ).bind(str(form, "titulo"), clienteId, str(form, "plataforma"), str(form, "conta_afetada"), str(form, "valor_causa"),
    str(form, "valor_condenacao"), str(form, "data_distribuicao"), str(form, "responsavel"),
    /^https?:\/\//.test(String(form.get("link_tribunal") || "")) ? str(form, "link_tribunal") : null, str(form, "observacoes"), numero).run();
}

async function garantirPasta(env, numero) {
  await env.DB.prepare("INSERT OR IGNORE INTO processos (numero, numero_mascara) VALUES (?, ?)").bind(numero, mascara(numero)).run();
}

export async function vincularPrincipal(env, numero, principalBruto) {
  const principal = soDigitos(principalBruto);
  if (!principal || principal === numero) return;
  await garantirPasta(env, principal);
  // Se o informado for incidente de outro, sobe para o principal dele.
  const alvo = await env.DB.prepare("SELECT principal FROM processos WHERE numero = ?").bind(principal).first();
  const raiz = alvo?.principal || principal;
  await env.DB.batch([
    env.DB.prepare("UPDATE processos SET principal = ?, vinculo_origem = 'manual' WHERE numero = ?").bind(raiz, numero),
    // Incidentes que estavam pendurados neste processo passam para o novo principal.
    env.DB.prepare("UPDATE processos SET principal = ? WHERE principal = ?").bind(raiz, numero),
  ]);
}

export async function adicionarIncidente(env, principal, incidenteBruto) {
  const incidente = soDigitos(incidenteBruto);
  if (!incidente || incidente === principal) return;
  await garantirPasta(env, incidente);
  await vincularPrincipal(env, incidente, principal);
  const p = await env.DB.prepare("SELECT cliente_id FROM processos WHERE numero = ?").bind(principal).first();
  if (p?.cliente_id) {
    await env.DB.prepare("UPDATE processos SET cliente_id = COALESCE(cliente_id, ?) WHERE numero = ?").bind(p.cliente_id, incidente).run();
  }
}

export async function desvincular(env, numero) {
  await env.DB.prepare("UPDATE processos SET principal = NULL, vinculo_origem = NULL WHERE numero = ?").bind(numero).run();
}

// Aceita "Nome #id" da lista; se vier só o nome, usa o cadastro de mesmo nome ou cria um novo.
export async function vincularClientePorCampo(env, numero, valor) {
  let id = idDoCampoCliente(valor);
  const nome = String(valor || "").replace(/#\d+\s*$/, "").trim();
  if (!id && nome) {
    const existe = await env.DB.prepare("SELECT id FROM clientes WHERE nome_normalizado = ?").bind(normalizarNome(nome)).first();
    id = existe?.id || (await env.DB.prepare("INSERT INTO clientes (nome, nome_normalizado) VALUES (?, ?)").bind(nome.slice(0, 150), normalizarNome(nome)).run()).meta.last_row_id;
  }
  await definirCliente(env, numero, id);
}

export async function definirResponsavel(env, numero, email) {
  const u = email ? await env.DB.prepare("SELECT email FROM usuarios WHERE email = ? AND ativo = 1").bind(email).first() : null;
  await env.DB.prepare("UPDATE processos SET responsavel = ? WHERE numero = ?").bind(u?.email || null, numero).run();
}

export async function definirCliente(env, numero, clienteId) {
  if (!clienteId) return;
  await env.DB.prepare("UPDATE processos SET cliente_id = ?, cliente_origem = 'manual' WHERE numero = ? OR principal = ?").bind(clienteId, numero, numero).run();
}

export async function encerrar(env, numero, form) {
  const motivo = [str(form, "motivo"), str(form, "obs")].filter(Boolean).join(" · ");
  await env.DB.prepare("UPDATE processos SET status = 'encerrado', encerrado_em = ?, motivo_encerramento = ? WHERE numero = ?")
    .bind(str(form, "data") || new Date().toISOString().slice(0, 10), motivo, numero).run();
}

export async function reabrir(env, numero) {
  await env.DB.prepare("UPDATE processos SET status = 'ativo', encerrado_em = NULL, motivo_encerramento = NULL WHERE numero = ?").bind(numero).run();
}

export async function salvarEtiquetas(env, numero, form) {
  const novas = String(form.get("novas") || "").split(",").map(normalizarEtiqueta).filter(Boolean);
  if (novas.length) {
    await env.DB.batch(novas.map((n) => env.DB.prepare("INSERT OR IGNORE INTO etiquetas (nome) VALUES (?)").bind(n)));
  }
  const validas = new Set((await listarEtiquetas(env.DB)).map((e) => e.nome));
  const lista = [...new Set([...form.getAll("e").map(String), ...novas])].filter((e) => validas.has(e));
  await env.DB.prepare("UPDATE processos SET etiquetas = ? WHERE numero = ?").bind(JSON.stringify(lista), numero).run();
}
