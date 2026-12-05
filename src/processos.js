// Processos e casos: uma pasta por processo, com incidentes vinculados ao principal.
import { esc } from "./ui.js";
import { formatarData } from "./pop.js";

export const ETIQUETAS_PROCESSO = [
  "liminar deferida",
  "liminar indeferida",
  "multa fixada",
  "multa majorada",
  "sem multa",
  "conta recuperada",
  "conta hackeada",
  "conta desativada",
  "direito digital",
  "sentença",
  "acórdão",
  "cumprimento de sentença",
];

const COR = {
  "liminar deferida": "roxo",
  "liminar indeferida": "vermelha",
  "multa fixada": "ocre",
  "multa majorada": "ocre",
  "sem multa": "vermelha",
  "conta recuperada": "ocre",
};

export function tagsHtml(lista) {
  return (lista || []).map((e) => `<span class="tag ${COR[e] || ""}">${esc(e)}</span>`).join("");
}

export async function aplicarEtiquetas(db, numero, novas) {
  if (!numero || !novas?.length) return;
  const p = await db.prepare("SELECT etiquetas FROM processos WHERE numero = ?").bind(numero).first();
  if (!p) return;
  const atuais = JSON.parse(p.etiquetas || "[]");
  const uniao = [...new Set([...atuais, ...novas.filter((e) => ETIQUETAS_PROCESSO.includes(e))])];
  if (uniao.length !== atuais.length) {
    await db.prepare("UPDATE processos SET etiquetas = ? WHERE numero = ?").bind(JSON.stringify(uniao), numero).run();
  }
}

function soDigitos(v) {
  return String(v || "").replace(/\D/g, "");
}

export async function telaProcessos(env, url) {
  const busca = (url.searchParams.get("q") || "").trim();
  const etiqueta = url.searchParams.get("etiqueta") || "";
  let sql = `SELECT p.*, (SELECT COUNT(*) FROM processos i WHERE i.principal = p.numero) AS incidentes,
             (SELECT COUNT(*) FROM publicacoes x WHERE x.processo = p.numero) AS pubs
             FROM processos p WHERE 1=1`;
  const params = [];
  if (busca) {
    sql += " AND (p.numero LIKE ? OR p.titulo LIKE ? OR p.polo_ativo LIKE ? OR p.polo_passivo LIKE ?)";
    const d = soDigitos(busca);
    params.push(`%${d || busca}%`, `%${busca}%`, `%${busca}%`, `%${busca}%`);
  }
  if (etiqueta) {
    sql += " AND p.etiquetas LIKE ?";
    params.push(`%"${etiqueta}"%`);
  }
  sql += " ORDER BY p.ultima_mov DESC LIMIT 300";
  const { results } = await env.DB.prepare(sql).bind(...params).all();
  const total = (await env.DB.prepare("SELECT COUNT(*) AS n FROM processos").first())?.n || 0;

  const linhas = results
    .map((p) => {
      const tags = JSON.parse(p.etiquetas || "[]");
      return `<tr>
        <td><a href="/processos/${esc(p.numero)}"><strong>${esc(p.titulo || "Partes não identificadas")}</strong></a><br>
          <span class="meta">${esc(p.numero_mascara || p.numero)}${p.principal ? ` · incidente de <a href="/processos/${esc(p.principal)}">${esc(p.principal)}</a>` : ""}</span>
          <div>${tagsHtml(tags)}</div></td>
        <td>${esc(p.classe || "")}<br><span class="meta">${esc(p.tribunal || "")} · ${esc(p.orgao || "")}</span></td>
        <td class="n">${p.incidentes || 0}</td>
        <td class="n">${p.pubs || 0}</td>
        <td>${esc(formatarData(p.ultima_mov))}</td></tr>`;
    })
    .join("");

  const filtrosEtiqueta = ETIQUETAS_PROCESSO.map(
    (e) => `<a href="/processos?etiqueta=${encodeURIComponent(e)}" class="${etiqueta === e ? "ativo" : ""}">${esc(e)}</a>`
  ).join("");

  return `<form method="get" class="linha" style="margin:0 0 14px">
      <label style="flex:1">Buscar por número, cliente ou parte<input name="q" value="${esc(busca)}" placeholder="Ex.: 4240656 ou nome do cliente"></label>
      <button>Buscar</button>
    </form>
    <div class="filtros"><a href="/processos" class="${!etiqueta ? "ativo" : ""}">Todos (${total})</a>${filtrosEtiqueta}</div>
    <div class="painel"><table>
      <tr><th>Título / processo</th><th>Ação / foro</th><th style="text-align:right">Incidentes</th><th style="text-align:right">Publicações</th><th>Últ. mov.</th></tr>
      ${linhas || '<tr><td colspan="5" class="vazio">Nenhum processo. As pastas são criadas automaticamente a cada busca no DJEN.</td></tr>'}
    </table></div>`;
}

export async function telaProcesso(env, numero, nomes, podeEditar) {
  const p = await env.DB.prepare("SELECT * FROM processos WHERE numero = ?").bind(numero).first();
  if (!p) return null;
  const principal = p.principal
    ? await env.DB.prepare("SELECT * FROM processos WHERE numero = ?").bind(p.principal).first()
    : null;
  const raiz = p.principal || p.numero;
  const { results: familia } = await env.DB.prepare(
    "SELECT * FROM processos WHERE principal = ? OR numero = ? ORDER BY criado_em"
  ).bind(raiz, raiz).all();
  const numeros = familia.map((f) => f.numero);
  const marcas = numeros.map(() => "?").join(",");
  const { results: pubs } = await env.DB.prepare(
    `SELECT * FROM publicacoes WHERE processo IN (${marcas}) ORDER BY data_disponibilizacao DESC LIMIT 100`
  ).bind(...numeros).all();
  const { results: tarefas } = await env.DB.prepare(
    `SELECT * FROM tarefas WHERE REPLACE(REPLACE(REPLACE(COALESCE(processo,''),'-',''),'.',''),' ','') IN (${marcas})
     ORDER BY prazo_interno IS NULL, prazo_interno`
  ).bind(...numeros).all();
  const tags = JSON.parse(p.etiquetas || "[]");

  const ultimoResumo = pubs.find((x) => x.ia_json);
  const resumo = ultimoResumo ? JSON.parse(ultimoResumo.ia_json).resumo : "";

  const listaFamilia = familia
    .map((f) => `<div class="item"><a href="/processos/${esc(f.numero)}"><strong>${esc(f.classe || "Processo")}</strong></a>
      ${f.numero === raiz ? '<span class="tag">principal</span>' : f.vinculo_origem === "automatico" ? '<span class="tag">vínculo automático</span>' : '<span class="tag">vínculo manual</span>'}
      <div class="quando">${esc(f.numero_mascara || f.numero)} · ${esc(f.orgao || "")}</div></div>`)
    .join("");

  const linhaTempo = pubs
    .map((x) => {
      const ia = x.ia_json ? JSON.parse(x.ia_json) : null;
      return `<div class="item"><div class="quando">${esc(formatarData(x.data_disponibilizacao))} · ${esc(x.tipo_comunicacao || "")} · ${esc(x.processo_mascara || "")}</div>
        ${ia ? esc(ia.resumo) : x.sigiloso ? "Processo sigiloso: teor no sistema do tribunal." : "Ainda não classificada."}
        <details><summary>Teor</summary><pre>${esc(x.texto)}</pre></details></div>`;
    })
    .join("");

  const listaTarefas = tarefas
    .map((t) => `<div class="item"><strong>${esc(t.peca || t.titulo)}</strong> · ${esc(t.coluna)}
      <div class="quando">${esc(nomes[t.responsavel] || "")}${t.prazo_interno ? " · prazo interno " + esc(formatarData(t.prazo_interno)) : ""}</div></div>`)
    .join("");

  const edicao = podeEditar
    ? `<div class="painel"><h2>Editar pasta</h2>
      <form class="linha" method="post" action="/processos/${esc(p.numero)}/editar">
        <label style="flex:1">Título (cliente x parte contrária)<input name="titulo" value="${esc(p.titulo || "")}"></label>
        <label>Processo principal (se for incidente)<input name="principal" value="${esc(p.principal || "")}" placeholder="somente números"></label>
        <button>Salvar</button>
      </form>
      <form class="linha" method="post" action="/processos/${esc(p.numero)}/etiquetas">
        ${ETIQUETAS_PROCESSO.map((e) => `<label style="flex-direction:row;align-items:center;gap:4px;color:var(--azul)"><input type="checkbox" name="e" value="${esc(e)}" ${tags.includes(e) ? "checked" : ""}>${esc(e)}</label>`).join("")}
        <button class="claro">Atualizar etiquetas</button>
      </form></div>`
    : "";

  return {
    titulo: p.titulo || p.numero_mascara || p.numero,
    corpo: `<div class="painel">
        <div class="meta">${esc(p.numero_mascara || p.numero)} · ${esc(p.tribunal || "")} · ${esc(p.orgao || "")} · ${esc(p.classe || "")}</div>
        <div>${tagsHtml(tags)}</div>
        ${p.polo_ativo ? `<p><strong>Polo ativo:</strong> ${esc(p.polo_ativo)}<br><strong>Polo passivo:</strong> ${esc(p.polo_passivo || "")}</p>` : ""}
        ${principal ? `<p>Incidente vinculado ao principal <a href="/processos/${esc(principal.numero)}">${esc(principal.numero_mascara || principal.numero)}</a>.</p>` : ""}
        ${resumo ? `<p><strong>Último ato:</strong> ${esc(resumo)}</p>` : ""}
      </div>
      <div class="grade">
        <div>
          <div class="painel"><h2>Linha do tempo</h2><div class="sub">Publicações do principal e dos incidentes</div>${linhaTempo || '<p class="vazio">Sem publicações.</p>'}</div>
        </div>
        <div>
          <div class="painel"><h2>Principal e incidentes</h2><div class="sub">Agravos, apelação, cumprimentos e execuções</div>${listaFamilia}</div>
          <div class="painel"><h2>Tarefas</h2><div class="sub">Do principal e dos incidentes</div>${listaTarefas || '<p class="vazio">Nenhuma tarefa.</p>'}</div>
          ${edicao}
        </div>
      </div>`,
  };
}

export async function editarProcesso(env, numero, form) {
  const titulo = String(form.get("titulo") || "").trim() || null;
  const principal = soDigitos(form.get("principal")) || null;
  await env.DB.prepare(
    "UPDATE processos SET titulo = ?, principal = ?, vinculo_origem = CASE WHEN ? IS NULL THEN NULL ELSE 'manual' END WHERE numero = ?"
  ).bind(titulo, principal === numero ? null : principal, principal, numero).run();
  if (principal && principal !== numero) {
    await env.DB.prepare("INSERT OR IGNORE INTO processos (numero) VALUES (?)").bind(principal).run();
  }
}

export async function salvarEtiquetas(env, numero, form) {
  const lista = form.getAll("e").map(String).filter((e) => ETIQUETAS_PROCESSO.includes(e));
  await env.DB.prepare("UPDATE processos SET etiquetas = ? WHERE numero = ?").bind(JSON.stringify(lista), numero).run();
}
