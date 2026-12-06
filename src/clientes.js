// Cadastro de clientes e vínculo com os processos.
import { esc } from "./ui.js";
import { formatarData } from "./pop.js";

export function normalizarNome(v) {
  return String(v || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Primeiro nome do polo ativo (o autor), que é o nosso cliente.
export function nomeDoAutor(poloAtivo) {
  return String(poloAtivo || "").split(",")[0].trim();
}

// Cliente com o mesmo nome do autor. Sugestão: só vincula quando alguém confirma.
export async function clienteSugerido(db, processo) {
  if (processo.cliente_id || !processo.polo_ativo) return null;
  const nome = normalizarNome(nomeDoAutor(processo.polo_ativo));
  if (!nome) return null;
  return db.prepare("SELECT * FROM clientes WHERE nome_normalizado = ? LIMIT 1").bind(nome).first();
}

export function opcoesClientesDatalist(clientes) {
  return `<datalist id="lista-clientes">${clientes
    .map((c) => `<option value="${esc(c.nome)} #${c.id}"></option>`)
    .join("")}</datalist>`;
}

export function idDoCampoCliente(valor) {
  const m = String(valor || "").match(/#(\d+)\s*$/);
  return m ? Number(m[1]) : null;
}

export async function telaClientes(env, url) {
  const busca = (url.searchParams.get("q") || "").trim();
  let sql = `SELECT c.*, (SELECT COUNT(*) FROM processos p WHERE p.cliente_id = c.id) AS acoes,
             (SELECT COUNT(*) FROM processos p WHERE p.cliente_id = c.id AND p.status = 'ativo') AS ativas
             FROM clientes c`;
  const params = [];
  if (busca) {
    sql += " WHERE c.nome_normalizado LIKE ? OR c.cpf LIKE ? OR c.email LIKE ?";
    params.push(`%${normalizarNome(busca)}%`, `%${busca}%`, `%${busca}%`);
  }
  sql += " ORDER BY c.nome LIMIT 300";
  const { results } = await env.DB.prepare(sql).bind(...params).all();
  const semCliente = (await env.DB.prepare("SELECT COUNT(*) AS n FROM processos WHERE cliente_id IS NULL AND principal IS NULL").first())?.n || 0;

  const linhas = results
    .map((c) => `<tr><td><a href="/clientes/${c.id}"><strong>${esc(c.nome)}</strong></a><br><span class="meta">${esc(c.cpf || "")} ${esc(c.email || "")}</span></td>
      <td>${esc(c.telefone || "")}</td><td>${esc(c.cidade_uf || "")}</td>
      <td class="n">${c.ativas || 0}</td><td class="n">${c.acoes || 0}</td></tr>`)
    .join("");

  return `<div class="grade">
    <div>
      <form method="get" class="linha" style="margin:0 0 14px">
        <label style="flex:1">Buscar cliente por nome, CPF ou e-mail<input name="q" value="${esc(busca)}"></label><button>Buscar</button>
      </form>
      <div class="painel"><table>
        <tr><th>Cliente</th><th>Telefone</th><th>Cidade/UF</th><th style="text-align:right">Ativas</th><th style="text-align:right">Ações</th></tr>
        ${linhas || '<tr><td colspan="5" class="vazio">Nenhum cliente cadastrado.</td></tr>'}
      </table></div>
    </div>
    <div>
      <div class="painel"><h2>Novo cliente</h2><div class="sub">Depois de cadastrado, o sistema sugere o vínculo com os processos em que ele é autor</div>
        <form class="linha" method="post" action="/clientes">
          <label style="flex:1 1 100%">Nome completo<input name="nome" required></label>
          <label>CPF<input name="cpf"></label>
          <label>Telefone<input name="telefone"></label>
          <label>E-mail<input name="email" type="email"></label>
          <label>Cidade/UF<input name="cidade_uf"></label>
          <label style="flex:1 1 100%">Observações<input name="observacoes"></label>
          <button class="ocre">Cadastrar</button>
        </form></div>
      <div class="painel"><h2>Processos sem cliente</h2><div class="sub">Processos principais ainda não vinculados</div>
        <p><strong>${semCliente}</strong> processo(s). <a href="/processos?sem_cliente=1">Ver lista</a></p>
        <form method="post" action="/clientes/vincular-automatico"><button class="claro">Vincular automaticamente quando o nome do autor for idêntico ao do cliente</button></form>
      </div>
    </div>
  </div>`;
}

export async function criarCliente(env, form) {
  const nome = String(form.get("nome") || "").trim();
  if (!nome) return null;
  const res = await env.DB.prepare(
    "INSERT INTO clientes (nome, nome_normalizado, cpf, telefone, email, cidade_uf, observacoes) VALUES (?, ?, ?, ?, ?, ?, ?)"
  )
    .bind(nome, normalizarNome(nome), campo(form, "cpf"), campo(form, "telefone"), campo(form, "email"),
      campo(form, "cidade_uf"), campo(form, "observacoes"))
    .run();
  return res.meta.last_row_id;
}

function campo(form, nome) {
  const v = String(form.get(nome) || "").trim();
  return v || null;
}

export async function editarCliente(env, id, form) {
  const nome = String(form.get("nome") || "").trim();
  if (!nome) return;
  await env.DB.prepare(
    "UPDATE clientes SET nome = ?, nome_normalizado = ?, cpf = ?, telefone = ?, email = ?, cidade_uf = ?, observacoes = ? WHERE id = ?"
  )
    .bind(nome, normalizarNome(nome), campo(form, "cpf"), campo(form, "telefone"), campo(form, "email"),
      campo(form, "cidade_uf"), campo(form, "observacoes"), id)
    .run();
}

// Vincula processos cujo autor tem exatamente o mesmo nome (normalizado) de um cliente.
export async function vincularAutomatico(env) {
  const { results: clientes } = await env.DB.prepare("SELECT id, nome_normalizado FROM clientes").all();
  const mapa = new Map(clientes.map((c) => [c.nome_normalizado, c.id]));
  const { results: procs } = await env.DB.prepare(
    "SELECT numero, polo_ativo FROM processos WHERE cliente_id IS NULL AND polo_ativo IS NOT NULL"
  ).all();
  const upd = env.DB.prepare("UPDATE processos SET cliente_id = ? WHERE numero = ?");
  const lote = [];
  for (const p of procs) {
    const id = mapa.get(normalizarNome(nomeDoAutor(p.polo_ativo)));
    if (id) lote.push(upd.bind(id, p.numero));
  }
  for (let i = 0; i < lote.length; i += 50) await env.DB.batch(lote.slice(i, i + 50));
  return lote.length;
}

export async function telaCliente(env, id) {
  const c = await env.DB.prepare("SELECT * FROM clientes WHERE id = ?").bind(id).first();
  if (!c) return null;
  const { results: procs } = await env.DB.prepare(
    `SELECT p.*, (SELECT COUNT(*) FROM processos i WHERE i.principal = p.numero) AS incidentes
     FROM processos p WHERE p.cliente_id = ? ORDER BY p.status, p.ultima_mov DESC`
  ).bind(id).all();
  const { results: possiveis } = await env.DB.prepare(
    "SELECT numero, numero_mascara, titulo, classe FROM processos WHERE cliente_id IS NULL AND polo_ativo LIKE ? LIMIT 20"
  ).bind(`%${c.nome.split(" ")[0]}%${c.nome.split(" ").slice(-1)[0]}%`).all();

  const linhas = procs
    .map((p) => `<tr><td><a href="/processos/${esc(p.numero)}"><strong>${esc(p.titulo || p.numero_mascara || p.numero)}</strong></a><br>
      <span class="meta">${esc(p.numero_mascara || p.numero)}${p.principal ? " · incidente" : ""}</span></td>
      <td>${esc(p.classe || "")}</td><td class="n">${p.incidentes || 0}</td>
      <td>${p.status === "ativo" ? '<span class="tag">ativo</span>' : '<span class="tag vermelha">encerrado</span>'}</td>
      <td>${esc(formatarData(p.ultima_mov))}</td></tr>`)
    .join("");

  const sugestoes = possiveis
    .map((p) => `<div class="item"><a href="/processos/${esc(p.numero)}">${esc(p.titulo || p.numero_mascara)}</a> · ${esc(p.classe || "")}
      <form method="post" action="/processos/${esc(p.numero)}/cliente" style="display:inline;margin-left:8px">
        <input type="hidden" name="cliente_id" value="${c.id}"><input type="hidden" name="volta" value="/clientes/${c.id}">
        <button class="claro" style="padding:3px 8px;font-size:12px">Vincular a este cliente</button></form></div>`)
    .join("");

  return {
    titulo: c.nome,
    corpo: `<div class="kpis">
        <div class="kpi"><div class="num">${procs.length}</div><div class="rot">Processos vinculados</div></div>
        <div class="kpi ocre"><div class="num">${procs.filter((p) => p.status === "ativo").length}</div><div class="rot">Ativos</div></div>
        <div class="kpi"><div class="num">${procs.filter((p) => !p.principal).length}</div><div class="rot">Ações principais</div></div>
      </div>
      <div class="grade">
        <div>
          <div class="painel"><h2>Ações do cliente</h2><div class="sub">Principais e incidentes</div>
            <table><tr><th>Processo</th><th>Classe</th><th style="text-align:right">Incidentes</th><th>Situação</th><th>Últ. mov.</th></tr>
            ${linhas || '<tr><td colspan="5" class="vazio">Nenhum processo vinculado.</td></tr>'}</table></div>
          <div class="painel"><h2>Possíveis processos deste cliente</h2><div class="sub">Autor com nome parecido, ainda sem cliente. Confira antes de vincular</div>
            ${sugestoes || '<p class="vazio">Nenhuma sugestão.</p>'}
            <form class="linha" method="post" action="/clientes/${c.id}/vincular-numero">
              <label style="flex:1">Vincular processo pelo número<input name="numero" placeholder="somente números ou com pontuação"></label>
              <button class="claro">Vincular</button></form>
          </div>
        </div>
        <div class="painel"><h2>Dados do cliente</h2><div class="sub">Contato com o cliente: sempre pela Dra. Vanessa</div>
          <form class="linha" method="post" action="/clientes/${c.id}/editar">
            <label style="flex:1 1 100%">Nome completo<input name="nome" value="${esc(c.nome)}" required></label>
            <label>CPF<input name="cpf" value="${esc(c.cpf || "")}"></label>
            <label>Telefone<input name="telefone" value="${esc(c.telefone || "")}"></label>
            <label>E-mail<input name="email" value="${esc(c.email || "")}"></label>
            <label>Cidade/UF<input name="cidade_uf" value="${esc(c.cidade_uf || "")}"></label>
            <label style="flex:1 1 100%">Observações<input name="observacoes" value="${esc(c.observacoes || "")}"></label>
            <button>Salvar</button>
          </form></div>
      </div>`,
  };
}
